/**
 * The cluster's SyncPlay icon is the membership's state and its control. Outside a group it
 * is at rest and opens the groups to join (a New group row last); OK on a group's row joins
 * it and the icon turns active (colorSecondary); the icon then opens a confirm naming the group,
 * whose Leave Group leaves and puts the icon back to rest. A second member of the same account, over REST,
 * creates the group the Roku joins, so the row's text is checked against a known name.
 * While in a group, Play on a movie goes to the group (decision `syncplay-play-handed-to-group`):
 * the Roku posts the queue, the server answers every member with it, and the Roku's player
 * mounts from that answer.
 * A membership the app exit left behind is remembered in the registry and ended at the next
 * launch (decision `syncplay-stale-membership-at-launch`).
 * On a server with no push channel to the Roku (https without the companion plugin, which is what
 * the default public demo is) a join could never be followed, so the icon is shown disabled with
 * no dot, and OK explains the plugin need instead of opening the menu.
 *
 * The cases run in order, and most start from the state the one before left. One failure can fail
 * every case after it (often as `halted by its Back`), so read the first failure.
 */
import { afterAll, beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { arrange } from '../lib/arrange.js';
import {
  appSession,
  authenticate,
  authenticateForPush,
  commandChannelAvailable,
  firstMovie,
  getHero,
  getJson,
  getLibraries,
  libraryIdFor,
  playOnSession,
  tokenHeader,
} from '../lib/jellyfin.js';
import { home, overlayDialog, syncPlayMenu, videoPlayer } from '../lib/screens/index.js';
import { fieldIs, focusIn, Key, press as pressFor, read, see, toast } from '../lib/verbs.js';
import {
  getPlaybackCaps,
  listGroups,
  savedGroup,
  serverDeviceName,
  setPlaybackCaps,
  signedInName,
  startMovieQueue,
  syncPlay,
  syncPlayManager,
} from '../lib/syncPlayFixture.js';
import { hardRelaunch } from '../lib/driver.js';
import { failRequests } from '../lib/failRequests.js';
import { recordAssertion } from '../../../scripts/run-record.js';

const LOCALE = RTA_CONFIG.languages[0];
const GROUP_NAME = 'RTA watch party';
const toastShown = (message, options) =>
  see(toast(message), { timeout: 15000, interval: 250, ...options });
const iconActiveIs = (predicate) =>
  fieldIs('#overhang.#cluster.#syncplayIcon.isActive', predicate, { from: 'scene' });
const badgeIs = (predicate) =>
  fieldIs('#overhang.#cluster.#syncplayIcon.hasBadge', predicate, { from: 'scene' });
const inGroupIs = (predicate) => fieldIs('syncPlayManager.inGroup', predicate, { from: 'global' });
const followingStopped = fieldIs('syncPlayManager.following', (v) => v === false, {
  from: 'global',
});
const waitCountIs = (count) =>
  fieldIs('#appWaitHost.openWaits', (v) => v && Object.keys(v).length === count, { from: 'scene' });
const heldRequestsIs = (count) =>
  fieldIs('rtaHeldRequests', (v) => v === count, { from: 'global' });
const screenType = async () => (await read({ type: 'subtype()' })).type;
const haltToast = () =>
  `No longer following ${GROUP_NAME}. Pick Resume with Group in the SyncPlay menu to catch up.`;
// The icon's on-state (`JROverhangIcon.isActive`, read at `#overhang.#cluster.#syncplayIcon.isActive`):
// its glyph is drawn in colorSecondary while in a group. The waits spell the keyPath out, so the
// wait-justified lint can check it.
const isActive = (v) => v === true;
const isInactive = (v) => v === false;
// The icon's badge (`JROverhangIcon.hasBadge`, read at `#overhang.#cluster.#syncplayIcon.hasBadge`):
// a colorSecondary dot while a group exists to join and the Roku is in none.
const hasBadge = (v) => v === true;
const noBadge = (v) => v === false;
// The icon's disabled flag (`JROverhangIcon.isDisabled`, read at
// `#overhang.#cluster.#syncplayIcon.isDisabled`): set while the server has no push channel.
const isDisabled = (v) => v === true;

let session;
let member;
let pushAvailable;
let pushLandingVerified = false;
// The movie-details walk (`startPlayback`): the libraries and the hero movie's tile index.
let ctx;

beforeAll(async () => {
  session = await authenticateForPush(RTA_CONFIG.server, serverDeviceName);
  // Group and enabled-menu cases need push. The disabled-icon case only needs Home.
  pushAvailable = await commandChannelAvailable(session);
  if (pushAvailable) {
    member = await authenticate(RTA_CONFIG.server, { role: 'member' });
    const libraries = await getLibraries(session);
    const moviesId = libraryIdFor(libraries, 'movies');
    const hero = await getHero(session, moviesId);
    // A server without the configured hero title is walked to its first movie, so the id and the
    // tile are that movie's: an empty id would make moviesOtherThanHero() return the group's own
    // video, and tile 0 can be a collection on a library that groups its movies.
    const fallback = hero.id ? hero : await firstMovie(session, { parentId: moviesId });
    const heroId = fallback.id;
    expect(heroId, 'a movie in the movies library for the group to play').toBeTruthy();
    ctx = { heroIndex: fallback.index, heroId, session, libraries };
    // A group a previous run left behind would double the rows this spec counts.
    await syncPlay(member, 'Leave').catch(() => {});
  }
  await home.arrive({ session, locale: LOCALE, label: 'syncplay-menu' });
  pushLandingVerified = pushAvailable;
});

afterAll(async () => {
  // Both members out, so the next run's row count starts from the server's own groups.
  if (pushLandingVerified) {
    await syncPlayManager.leave().catch(() => {});
  }
  if (member) await syncPlay(member, 'Leave').catch(() => {});
});

/**
 * `count` movies other than the hero, by SortName, from every library: a cast names its items, so
 * they need no grid, and the hero's own library can hold too few.
 */
async function moviesOtherThanHero(count) {
  const query = new URLSearchParams({
    userId: session.userId,
    IncludeItemTypes: 'Movie',
    Recursive: 'true',
    // A library that groups movies into collections answers with the BoxSet itself, which the
    // group cannot follow, so ask for the movies inside collections.
    CollapseBoxSetItems: 'false',
    SortBy: 'SortName',
    Limit: String(count + 1),
  });
  const res = await getJson(`${session.serverUrl}/Items?${query}`, tokenHeader(session.token));
  for (const item of res.Items) {
    expect(
      item.Type,
      `the server returned "${item.Name}" (${item.Id}) as a ${item.Type}, not a Movie: the group cannot follow it`,
    ).toBe('Movie');
  }
  const ids = res.Items.map((i) => i.Id).filter((id) => id !== ctx.heroId);
  expect(ids.length, `the server holds ${count} movies besides the hero`).toBeGreaterThanOrEqual(
    count,
  );
  return ids.slice(0, count);
}

it('without a push channel the icon is disabled and has no dot; OK explains the plugin need and Back returns to the icon', async (testCtx) => {
  if (pushAvailable)
    testCtx.skip('the server has a push channel to this Roku, so the icon is enabled');
  // The status settles once the receiver's probe answers, so the icon may appear after Home.
  await see(fieldIs('#overhang.#cluster.#syncplayIcon.isDisabled', isDisabled, { from: 'scene' }), {
    label: 'the icon is shown disabled: no push channel',
    timeout: 30000,
  });
  expect(noBadge(await syncPlayMenu.iconField('hasBadge')), 'a disabled icon carries no dot').toBe(
    true,
  );

  await syncPlayMenu.focusIcon();
  await pressFor(Key.Ok, {
    causes: fieldIs('#jrDialog.message', (m) => typeof m === 'string' && m.includes('HTTPS'), {
      from: 'scene',
    }),
    label: 'the alert names the HTTPS plugin need',
    timeout: 10000,
  });
  expect(await syncPlayManager.read('inGroup'), 'no group was joined').toBe(false);

  await pressFor(Key.Back, {
    causes: overlayDialog.closed,
    label: 'the plugin alert dismissed',
    timeout: 10000,
  });
  await see(syncPlayMenu.iconFocused, {
    timeout: 8000,
    interval: 250,
    label: 'the icon again after Back',
  });
});

it('outside a group the icon is at rest and the menu ends with New group; Back returns to the icon', async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip('the SyncPlay menu is not offered without a push channel (the icon is disabled)');
  await syncPlayMenu.focusIcon();
  expect(
    isInactive(await syncPlayMenu.iconField('isActive')),
    'the icon is not active outside a group',
  ).toBe(true);
  expect(await syncPlayManager.read('inGroup')).toBe(false);

  const groupsBefore = await listGroups(session);
  await syncPlayMenu.open();
  const titles = await syncPlayMenu.rows(groupsBefore.length + 1, 'no group of our own');
  expect(titles[titles.length - 1], 'the last row creates a group').toBe('New group');

  await pressFor(Key.Back, {
    causes: overlayDialog.closed,
    label: 'SyncPlay menu dismissed',
    timeout: 10000,
  });
  await see(syncPlayMenu.iconFocused, {
    timeout: 8000,
    interval: 250,
    label: 'the icon again after Back',
  });
});

it('New group opens the keyboard with the default name; a typed name names the group, and a cleared one keeps the default', async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip('the SyncPlay menu is not offered without a push channel (the icon is disabled)');
  expect(await syncPlayManager.read('inGroup'), 'outside a group').toBe(false);
  // LabelSyncPlayDefaultGroupName with the signed-in user's name, as JRScene builds it.
  const defaultName = `${await signedInName()}'s group`;

  // The OS keyboard's own keys are Roku's; the app's part starts at its OK
  // (JRKeyboardDialog.buttonSelected), so the name is set and OK pressed through ODC.
  async function createFromMenu(text, label) {
    // The case before, and the creation before, leave the focus on the icon; the walk to it
    // starts only from Home's first row.
    await syncPlayMenu.focusIcon();
    await syncPlayMenu.open();
    const titles = await syncPlayMenu.rows((await listGroups(session)).length + 1, label);
    await syncPlayMenu.focusRow(titles.length - 1, `${label}: New group focused`);
    await pressFor(Key.Ok, {
      causes: fieldIs('dialog.subtype()', (v) => v === 'JRKeyboardDialog', { from: 'scene' }),
      timeout: 10000,
      label: `${label}: the name keyboard`,
    });
    expect(await syncPlayMenu.keyboardName(), `${label}: the default name is prefilled`).toBe(
      defaultName,
    );
    await arrange('dialog.text', text, { from: 'scene' });
    await arrange('dialog.buttonSelected', 0, { from: 'scene' });
    await see(inGroupIs(isActive), {
      timeout: 20000,
      label: `${label}: in the new group`,
    });
    const name = await syncPlayManager.read('groupName');
    await syncPlayManager.leave();
    await see(inGroupIs(isInactive), {
      timeout: 20000,
      label: `${label}: left again`,
    });
    return name;
  }

  expect(await createFromMenu('RTA named party', 'a typed name')).toBe('RTA named party');
  expect(await createFromMenu('   ', 'a cleared name')).toBe(defaultName);
});

it('a second OK while the group list loads is ignored: one wait, and the screen comes back', async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip('the SyncPlay menu is not offered without a push channel (the icon is disabled)');
  await syncPlayMenu.focusIcon();
  const groupsBefore = await listGroups(session);
  // The list answers late, so the second press lands while the first one's fetch is in flight.
  await failRequests([{ prefix: 'syncPlayGroups', kind: 'slow', ms: 2000 }]);
  try {
    await syncPlayMenu.openWithTwoPresses();
    const waits = await syncPlayMenu.openWaits();
    expect(Object.keys(waits), 'one wait for two presses').toHaveLength(1);

    await syncPlayMenu.rows(groupsBefore.length + 1, 'the list after the slow answer');
  } finally {
    await failRequests([]);
  }
  await pressFor(Key.Back, {
    causes: overlayDialog.closed,
    label: 'SyncPlay menu dismissed',
    timeout: 10000,
  });
  await see(waitCountIs(0), {
    // Far inside the wait's own time limit, so the limit cannot be what ended it.
    timeout: 10000,
    label: 'no wait left open after the menu closed',
  });
  expect(await syncPlayMenu.screenOpacity(), 'the screen is not left hidden by a wait').toBe(1);
});

it('while the group list loads the screen stays in view and the wait holds the keys; Back cancels it and no menu opens', async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip('the SyncPlay menu is not offered without a push channel (the icon is disabled)');
  await syncPlayMenu.focusIcon();
  // The list answers late, so the wait is open long enough to read the screen and press Back.
  await failRequests([{ prefix: 'syncPlayGroups', kind: 'slow', ms: 2000 }]);
  try {
    await pressFor(Key.Ok, {
      causes: waitCountIs(1),
      timeout: 5000,
      label: 'the list fetch holds one wait',
    });
    // The slowed answer is on a pool slot now, so it is still ahead when Back lands.
    await see(heldRequestsIs(1), {
      timeout: 5000,
      interval: 100,
      label: 'the slowed list answer is held',
    });

    // One batch: the wait neither hides the screen nor the overhang, and it holds the focus.
    const [screenOpacity, overhangOpacity] = await Promise.all([
      syncPlayMenu.screenOpacity(),
      syncPlayMenu.overhangOpacity(),
    ]);
    const focusedId = await syncPlayMenu.focusedNodeId();
    expect(screenOpacity, 'the screen stays in view during the fetch').toBe(1);
    expect(overhangOpacity, 'the overhang stays in view during the fetch').toBe(1);
    expect(focusedId, 'the wait host holds the keys, not the icon').toBe('appWaitHost');

    await pressFor(Key.Back, {
      causes: waitCountIs(0),
      // Far inside the wait's own time limit, so the limit cannot be what ended it.
      timeout: 5000,
      label: 'Back ended the wait',
    });
    await see(syncPlayMenu.iconFocused, {
      timeout: 5000,
      interval: 250,
      label: 'the icon again after Back cancelled the wait',
    });

    // The late answer is delivered once the slot is given back; it must open nothing.
    await see(heldRequestsIs(0), {
      timeout: 10000,
      interval: 250,
      label: 'the late list answer arrived',
    });
    expect(await overlayDialog.closed.met(), 'the cancelled fetch opened no menu').toBe(true);
  } finally {
    await failRequests([]);
  }
  expect(await syncPlayMenu.screenOpacity(), 'the screen is in view').toBe(1);
  expect(await syncPlayMenu.iconFocused.met(), 'the icon still holds the focus').toBe(true);
});

it('OK on a group joins it and makes the icon active; the icon then offers Leave Group, which leaves', async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  await syncPlay(member, 'New', { GroupName: GROUP_NAME });
  const groups = await listGroups(member);
  const index = groups.findIndex((g) => g.GroupName === GROUP_NAME);
  expect(index, 'the member created the group').toBeGreaterThanOrEqual(0);

  await see(syncPlayMenu.iconFocused, {
    timeout: 8000,
    interval: 250,
    label: 'the icon before the join',
  });
  await syncPlayMenu.open();
  const titles = await syncPlayMenu.rows(groups.length + 1, 'one group to join');
  expect(titles[index], 'the row names the group and its member').toContain(GROUP_NAME);
  expect(titles[index]).toContain(RTA_CONFIG.server.username);
  // The menu's own read of the list feeds the badge too, so it shows under the dialog.
  await see(badgeIs(hasBadge), {
    label: 'the icon carries the dot once the list names a group',
    timeout: 10000,
  });

  await syncPlayMenu.focusRow(index, 'the group row focused');
  await pressFor(Key.Ok, {
    causes: overlayDialog.closed,
    label: 'join menu closed',
    timeout: 10000,
  });
  await see(iconActiveIs(isActive), {
    label: 'the icon turns active on the join',
    timeout: 20000,
  });
  await toastShown(`Joined ${GROUP_NAME}.`, { label: 'the joined toast' });
  expect(await syncPlayManager.read('inGroup')).toBe(true);
  expect(await syncPlayManager.read('groupName')).toBe(GROUP_NAME);
  expect(
    noBadge(await syncPlayMenu.iconField('hasBadge')),
    'in a group the tint replaces the dot',
  ).toBe(true);

  await see(syncPlayMenu.iconFocused, {
    timeout: 8000,
    interval: 250,
    label: 'the icon after the join',
  });
  await syncPlayMenu.open();
  // In a group the menu is one list in every state: Leave Group alone while following.
  const [leave] = await syncPlayMenu.rows(1, 'the in-group menu');
  expect(leave).toBe('Leave Group');
  const title = await syncPlayMenu.title();
  expect(title, 'the menu is named after the group, with its members').toContain(GROUP_NAME);
  expect(title).toContain(session.username);

  await pressFor(Key.Ok, {
    causes: overlayDialog.closed,
    label: 'leave menu closed',
    timeout: 10000,
  });
  await see(iconActiveIs(isInactive), {
    label: 'the icon goes back to rest on the leave',
    timeout: 20000,
  });
  await toastShown(`Left ${GROUP_NAME}.`, { label: 'the left toast' });
  expect(await syncPlayManager.read('inGroup')).toBe(false);
  // Leaving reads the list again, and the member's group is still there to join.
  await see(badgeIs(hasBadge), {
    label: 'the dot comes back on the leave: the member still holds the group',
    timeout: 10000,
  });
});

it('the dot clears once the list has no group left to join', async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  await syncPlay(member, 'Leave');
  const remaining = await listGroups(session);
  await see(syncPlayMenu.iconFocused, {
    timeout: 8000,
    interval: 250,
    label: 'the icon before the menu',
  });
  await syncPlayMenu.open();
  await syncPlayMenu.rows(remaining.length + 1, 'the groups left, then New group');
  await pressFor(Key.Back, {
    causes: overlayDialog.closed,
    label: 'SyncPlay menu dismissed',
    timeout: 10000,
  });
  // Another client's group on a shared server keeps the dot, rightly.
  const expected = remaining.length > 0 ? hasBadge : noBadge;
  await see(badgeIs(expected), {
    label: `the dot matches the ${remaining.length} group(s) left`,
    timeout: 10000,
  });
});

it('Play on a movie while in a group goes to the group, whose answer starts the player', async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  await syncPlay(member, 'New', { GroupName: GROUP_NAME });
  // The REST member never reports Ready: without this the group waits on it for good, and
  // the Roku's player would sit paused at the start.
  await syncPlay(member, 'SetIgnoreWait', { IgnoreWait: true });
  const group = (await listGroups(member)).find((g) => g.GroupName === GROUP_NAME);
  expect(group, 'the member created the group').toBeTruthy();

  // The menu's join is the test above; this one joins directly and checks the icon agrees.
  await syncPlayManager.join(group.GroupId);
  await see(iconActiveIs(isActive), {
    label: 'the icon turns active on the direct join',
    timeout: 20000,
  });

  // The movie walk starts in Home's rows: from the icon, Down returns focus there. The icon walk
  // presses nothing when the case before left focus on the icon, and lets this case run alone.
  await syncPlayMenu.focusIcon();
  await pressFor(Key.Down, {
    causes: home.content,
    label: 'back in Home content before the movie walk',
  });
  await home.playHeroMovie(ctx);
  await toastShown(`Playing this for ${GROUP_NAME}.`, { label: 'the hand-off toast' });
  // The group's PlayQueue answer, not the press, is what mounts the player.
  await see(videoPlayer.open, {
    timeout: 30000,
    interval: 250,
    label: 'the player mounted from the group answer',
  });
  await videoPlayer.mediaPlaying("the group's item", 60000);
  expect(await syncPlayManager.read('following'), 'the Roku follows the group').toBe(true);
  expect(
    await syncPlayManager.read('sync.playingItemId'),
    'the group has a playing item',
  ).toBeTruthy();
  const after = (await listGroups(member)).find((g) => g.GroupId === group.GroupId);
  expect(after?.State, 'the group left Idle for the queue the Roku posted').not.toBe('Idle');

  // Back halts: the member stays in the group, the player closes, and the viewer is told.
  await videoPlayer.stop();
  await toastShown(haltToast(), { label: 'the halted toast' });
  expect(await syncPlayManager.read('inGroup')).toBe(true);
  expect(await syncPlayManager.read('following')).toBe(false);
});

it('while halted the menu offers Resume with Group, which opens the player following at the group position', async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  // The case above leaves the Roku halted in the group, the group still on its movie.
  expect(await syncPlayManager.read('following'), 'halted by its Back').toBe(false);
  // The walk to the icon starts from Home.
  await home.backOutOfPlayer();
  await home.settled();
  await syncPlayMenu.focusIcon();
  await syncPlayMenu.open();
  expect(
    await syncPlayMenu.rows(2, 'the halted menu: Resume with Group, then Leave Group'),
  ).toEqual(['Resume with Group', 'Leave Group']);
  const resumePressedAt = await syncPlayMenu.resumeWithGroup();
  await see(videoPlayer.open, {
    timeout: 30000,
    interval: 250,
    label: 'the player mounted from the resume',
  });
  await toastShown(`Following ${GROUP_NAME} again.`, { label: 'the following-again toast' });
  await videoPlayer.mediaPlaying("the group's item, resumed", 60000);
  expect(await syncPlayManager.read('following')).toBe(true);
  // The group kept playing while this member was halted. A load that starts partway in reads 0 at
  // its first playing (playback.md), and a fixed mark fails when the group itself is near its
  // start, so "at the group position" is the member in step with a playing group. The 45 s budget
  // covers one restarted load: it restarts once for the re-encode cap.
  await see(
    fieldIs('syncPlayManager.groupState', (s) => s === 'Playing', { from: 'global' }),
    {
      timeout: 45000,
      label: 'the group playing, for the resumed member to catch up to',
    },
  );
  // `syncPlayPlayback.SETTLE_CORRECTION_MS` ahead and `SKIP_TO_SYNC_MIN_MS` behind: past them
  // the manager corrects, so within them is in step with the group.
  await see(
    fieldIs(
      'syncPlayManager.sync.playbackDiffMs',
      (v) => typeof v === 'number' && v >= -150 && v <= 400,
      { from: 'global' },
    ),
    {
      timeout: 45000,
      label: "this member's drift from the group inside the correction thresholds",
    },
  );
  // The gates above pass on a join of any length inside their budgets, so the time from the
  // press to in step goes in the run's ledger line, where a series of runs shows it growing.
  recordAssertion({ name: 'resumeWithGroupJoinMs', verified: Date.now() - resumePressedAt });
  const resumed = (field) => videoPlayer.itemField(ctx.heroId, field);
  expect(await resumed('state'), 'playing, in step with the group').toBe('playing');
  const position = await resumed('position');
  expect(typeof position, 'a position was read').toBe('number');
  expect(position, 'resumed past zero').toBeGreaterThan(0);

  // Back halts again, leaving the state the next case starts from.
  await videoPlayer.stop();
  await toastShown(haltToast(), {
    label: 'the halted toast after the resume',
  });
  expect(await syncPlayManager.read('following')).toBe(false);
});

it("a halted member's Play on the group's own video catches up at the group's position; Back during its load plays nothing", async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  // The case above leaves the Roku halted in the group, the group still on the hero movie.
  expect(await syncPlayManager.read('following'), 'halted by its Back').toBe(false);
  await home.backOutOfPlayer();
  await home.settled();
  // The server answers SetPlaylistItem for the playing entry by starting the video over for every
  // member, so this press reaches no one: it loads the group's item where the group is. Nothing
  // answers a dialog here, so the player mounting proves nothing asked.
  const emittedBefore = await syncPlayManager.read('sync.lastCommand.emittedAtMs');
  expect(typeof emittedBefore, "the group's last command before the press was read").toBe('number');
  await home.playHeroMovie(ctx);
  await toastShown(`Following ${GROUP_NAME} again.`, { label: 'the following-again toast' });
  await see(videoPlayer.open, {
    timeout: 30000,
    interval: 250,
    label: 'the player mounted from the catch-up',
  });
  await videoPlayer.mediaPlaying("the group's item, caught up", 60000);
  expect(await syncPlayManager.read('following')).toBe(true);
  // The group starts again once the load reports ready, from the position it plays at. The case
  // above halted the Roku past 5 s with the group playing on; a restart answers from 0.
  await see(
    fieldIs('syncPlayManager.sync.lastCommand.emittedAtMs', (v) => v > emittedBefore, {
      from: 'global',
    }),
    {
      timeout: 30000,
      label: "the group's command after the catch-up's load",
    },
  );
  const [command, positionTicks] = await Promise.all([
    syncPlayManager.read('sync.lastCommand.command'),
    syncPlayManager.read('sync.lastCommand.positionTicks'),
  ]);
  expect(command, "the group's answer to the load").toBe('Unpause');
  expect(
    Number(positionTicks) / 10_000_000,
    'the group goes on from where it was, not from the start',
  ).toBeGreaterThan(5);
  await videoPlayer.stop();
  await toastShown(haltToast(), { label: 'the halted toast after the catch-up' });

  // Back while the catch-up's item is still being fetched: held here, so Back lands first. The
  // member halts again when the fetch answers, and nothing plays.
  await home.backOutOfPlayer();
  await home.settled();
  await failRequests([{ prefix: 'syncplay-queue-', kind: 'slow', ms: 8000, times: 1 }]);
  await home.playHeroMovie(ctx);
  await toastShown(`Following ${GROUP_NAME} again.`, { label: 'the second catch-up began' });
  await syncPlayMenu.cancelCatchUp();
  await see(followingStopped, {
    timeout: 20000,
    label: 'halted again once the held fetch answered',
  });
  await see(waitCountIs(0), {
    timeout: 10000,
    label: 'no start left open after Back',
  });
  expect(await screenType(), 'nothing played after Back').toBe('ItemDetails');
});

it("a halted member's play led by the group's video catches up and adds the rest right after it", async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  // The case above leaves the Roku halted in the group, the group still on the hero alone.
  expect(await syncPlayManager.read('following'), 'halted by its Back').toBe(false);
  expect(await syncPlayManager.read('sync.playlistCount'), 'the hero alone').toBe(1);
  // The group's video, read off the details screen the case above left open. It is the movie the
  // walk opened, so it also checks ctx.heroId names that movie on a server without the hero title.
  expect(await screenType(), "on the details screen of the group's video").toBe('ItemDetails');
  const { groupVideo } = await read({ groupVideo: 'itemContent.id' });
  expect(groupVideo, "the group's video id was read").toBeTruthy();
  expect(groupVideo, 'ctx.heroId is the movie the walk opened').toBe(ctx.heroId);
  const other = (await moviesOtherThanHero(2)).find((id) => id !== groupVideo);
  // A Play All whose first video is the group's: the demo library has no collection that starts
  // with the hero, so the queue a launcher would build is set as one would, and started the way
  // every launcher ends (QueueManager.playQueue).
  await startMovieQueue(groupVideo, other);
  // The catch-up toast comes first and this one replaces it, so only this one is waited for:
  // it shows once the server's QueueNext update holds the added video.
  await toastShown(`Added 1 more video up next for ${GROUP_NAME}.`, {
    timeout: 30000,
    label: 'the added video, told once the group took it',
  });
  expect(await syncPlayManager.read('sync.playlistCount'), 'the other movie added').toBe(2);
  await see(videoPlayer.open, {
    timeout: 30000,
    interval: 250,
    label: 'the player mounted from the catch-up',
  });
  await videoPlayer.mediaPlaying("the group's item, caught up", 60000);
  expect(await syncPlayManager.read('following')).toBe(true);
  // Back halts again, leaving the state the next cases start from.
  await videoPlayer.stop();
  await toastShown(haltToast(), { label: 'the halted toast after the catch-up with additions' });
});

it('Back during a catch-up whose item fetch then fails halts quietly, with no retry and no failure toast', async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  expect(await syncPlayManager.read('following'), 'halted by its Back').toBe(false);
  await home.backOutOfPlayer();
  await home.settled();
  // Both the fetch and its retry would fail: held open long enough for Back to land first.
  await failRequests([{ prefix: 'syncplay-queue-', kind: 'timeout', ms: 8000, times: 2 }]);
  await home.playHeroMovie(ctx);
  await toastShown(`Following ${GROUP_NAME} again.`, { label: 'the catch-up began' });
  await syncPlayMenu.cancelCatchUp();
  // The halt and any toast it carries are written in one call (haltFollowing), so the toast read
  // right after it is the one that halt left.
  await see(followingStopped, {
    timeout: 30000,
    label: 'halted again once the failed fetch answered',
  });
  expect(await syncPlayMenu.toastMessage(), 'no "Couldn\'t resume" toast after Back').toBe(
    `Following ${GROUP_NAME} again.`,
  );
  await failRequests([]);
  await see(waitCountIs(0), {
    timeout: 10000,
    label: 'no start left open after Back',
  });
  expect(await screenType(), 'nothing played after Back').toBe('ItemDetails');
});

it("a halted member's Play on the video of a group that stopped starts the group again: the player stays open", async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  // The case above leaves the Roku halted in the group, the group still on the hero movie.
  expect(await syncPlayManager.read('following'), 'halted by its Back').toBe(false);
  await home.backOutOfPlayer();
  await home.settled();
  // The server keeps the queue on a Stop and sends no state update, so the stopped group still
  // names the hero. A catch-up to it would load a player the idle server then stops again.
  await syncPlay(member, 'Stop');
  await see(
    fieldIs('syncPlayManager.sync.lastCommand.command', (v) => v === 'Stop', { from: 'global' }),
    {
      timeout: 20000,
      label: "the group's Stop recorded while halted",
    },
  );
  await home.playHeroMovie(ctx);
  await see(overlayDialog.open, {
    timeout: 20000,
    label: "the confirm dialog: the stopped group's play is asked like any other",
  });
  // Play for Everyone: the play is posted, and an idle group starts it for every member.
  await syncPlayMenu.focusPlayForEveryone();
  await pressFor(Key.Ok, {
    causes: videoPlayer.open,
    timeout: 30000,
    interval: 250,
    label: 'the player mounted from the group starting',
  });
  await videoPlayer.mediaPlaying('the stopped group, started again', 60000);
  expect(await syncPlayManager.read('following')).toBe(true);
  expect(await screenType(), 'the player did not close on a Stop').toBe('PlayerHostView');
  // Back halts again, leaving the state the next case starts from.
  await videoPlayer.stop();
  await toastShown(haltToast(), { label: 'the halted toast after the restart' });
});

it("a halted member's play asks first over its screen; Cancel keeps the group's playback, and another member's new playlist closes the question", async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  // The case above leaves the Roku halted in the group, the group on the hero, which a press
  // would only catch up to. Another member's pick moves the group on: its new playlist brings
  // this member back (as jellyfin-web does), and Back halts it again.
  expect(await syncPlayManager.read('following'), 'halted by its Back').toBe(false);
  const [pick] = await moviesOtherThanHero(1);
  await syncPlay(member, 'SetNewQueue', {
    PlayingQueue: [pick],
    PlayingItemPosition: 0,
    StartPositionTicks: 0,
  });
  await see(videoPlayer.open, {
    timeout: 30000,
    interval: 250,
    label: "the player mounted for the other member's first pick",
  });
  await videoPlayer.mediaPlaying("the other member's first pick", 60000);
  await videoPlayer.stop();
  await toastShown(haltToast(), { label: "the halted toast after the other member's first pick" });
  await home.backOutOfPlayer();
  await home.settled();
  await home.playHeroMovie(ctx);
  await see(overlayDialog.open, {
    timeout: 20000,
    label: "the confirm dialog for a halted member's play",
  });
  // Nothing loads while it asks (appWaits.pause): the details screen shows behind the dialog and
  // the spinner waits for the answer.
  expect(await screenType(), 'asked over the details screen').toBe('ItemDetails');
  expect(await syncPlayMenu.screenOpacity(), 'the details screen shows behind the dialog').toBe(1);
  expect(await syncPlayMenu.spinnerVisible(), 'no spinner while it asks').toBe(false);

  // Cancel has the focus: the group's playback stands, nothing plays, and the screen keeps the
  // remote.
  await pressFor(Key.Ok, {
    causes: overlayDialog.closed,
    label: 'the confirm closed by Cancel',
    timeout: 10000,
  });
  await see(focusIn('#buttons'), {
    label: 'the focus back on the details buttons',
    timeout: 10000,
    interval: 250,
  });
  expect(await screenType(), 'still on the details screen').toBe('ItemDetails');
  expect(await syncPlayManager.read('following'), 'still halted').toBe(false);
  expect(await syncPlayManager.read('playHeld'), 'nothing held').toBe(false);
  await see(waitCountIs(0), {
    timeout: 10000,
    label: 'no start left open after Cancel',
  });

  // Asked again, and another member starts something new before the answer: their pick stands,
  // the question closes, and this member follows the group into it.
  await pressFor(Key.Ok, {
    causes: overlayDialog.open,
    timeout: 20000,
    label: 'the confirm dialog for the second press',
  });
  await syncPlay(member, 'SetNewQueue', {
    PlayingQueue: [pick],
    PlayingItemPosition: 0,
    StartPositionTicks: 0,
  });
  await see(overlayDialog.closed, {
    label: "the confirm closed by the other member's pick",
    timeout: 20000,
  });
  await see(videoPlayer.open, {
    timeout: 30000,
    interval: 250,
    label: "the player mounted for the other member's pick",
  });
  expect(await syncPlayManager.read('following'), 'following the group again').toBe(true);
  await videoPlayer.mediaPlaying("the other member's pick", 60000);

  // Back halts again, leaving the state the next case starts from.
  await videoPlayer.stop();
  await toastShown(haltToast(), { label: 'the halted toast after the pick' });
});

it("a cast while the halted member's confirm is up asks about the cast instead, and the replaced question cancels nothing", async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  // The case above leaves the Roku halted in the group.
  expect(await syncPlayManager.read('following'), 'halted by its Back').toBe(false);
  await home.backOutOfPlayer();
  await home.settled();
  await home.playHeroMovie(ctx);
  await see(overlayDialog.is('syncplay-play-confirm'), {
    timeout: 20000,
    label: "the confirm dialog for the halted member's press",
  });
  // Marks the first dialog's id, so the wait below can tell the cast's dialog from it: both ask
  // the same question and share the id.
  await arrange('#jrDialog.dialogId', 'replaced-question', { from: 'scene' });

  // The cast's play is held in place of the press's: its start replaces the press's, which ends
  // the first hold and closes the first question, and the cast then asks its own. Nothing from
  // the first question may cancel the cast's play.
  // Not the first of moviesOtherThanHero: the group plays that one, and a cast of it would only
  // catch up.
  const [, cast] = await moviesOtherThanHero(2);
  const roku = await appSession(member, await serverDeviceName());
  await playOnSession(member, roku.Id, [cast]);
  await see(overlayDialog.is('syncplay-play-confirm'), {
    timeout: 30000,
    interval: 250,
    label: "the cast's own confirm dialog",
  });

  // Play for Everyone answers the cast's dialog. Had the replaced dialog's answer cancelled the
  // cast's play, that dialog would be gone and nothing would reach the group.
  await syncPlayMenu.focusPlayForEveryone();
  await pressFor(Key.Ok, { causes: overlayDialog.closed, label: 'the cast confirm closed' });
  await toastShown(`Playing this for ${GROUP_NAME}.`, { label: 'the cast handed over' });
  await see(videoPlayer.open, {
    timeout: 30000,
    interval: 250,
    label: "the player mounted from the group's answer to the cast",
  });
  await videoPlayer.mediaPlaying('the cast', 60000);
  expect(await syncPlayManager.read('following'), 'the answered cast follows').toBe(true);
  expect(await syncPlayManager.read('playHeld'), 'nothing left held').toBe(false);

  // Back halts again, leaving the state the next case starts from.
  await videoPlayer.stop();
  await toastShown(haltToast(), { label: 'the halted toast after the cast' });
});

it("a cast while halted asks first, and Cancel leaves the cast's details screen with the remote; confirmed, it follows the group again, and a cast over its player ends the start it opened", async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  // The case above leaves the Roku halted in the group, its player closed.
  expect(await syncPlayManager.read('inGroup'), 'in the group from the case above').toBe(true);
  expect(await syncPlayManager.read('following'), 'halted by its Back').toBe(false);
  const [first, second] = await moviesOtherThanHero(2);
  const roku = await appSession(member, await serverDeviceName());

  // Cancelled first, from Home: the cast plays nothing and the group's playback stands. A cast
  // opens its video's details screen on the way to the player (`JRScene.onDeepLinkResolved`), so
  // that screen is what the question is asked over and what keeps the remote, one Back from Home.
  await home.backOutOfPlayer();
  await home.settled();
  await playOnSession(member, roku.Id, [first]);
  await see(overlayDialog.open, {
    timeout: 20000,
    label: "the confirm dialog for a halted member's cast over Home",
  });
  await pressFor(Key.Ok, {
    causes: overlayDialog.closed,
    label: 'the cast confirm closed by Cancel',
    timeout: 10000,
  });
  await see(focusIn('#buttons'), {
    label: "the focus on the cast's details buttons after the cancelled cast",
    timeout: 10000,
    interval: 250,
  });
  expect(await screenType(), "on the cast's details screen, no player opened").toBe('ItemDetails');
  expect(await syncPlayManager.read('following'), 'still halted').toBe(false);
  expect(await syncPlayManager.read('playHeld'), 'nothing held').toBe(false);
  await see(waitCountIs(0), {
    timeout: 10000,
    label: 'no start left open after the cancelled cast',
  });
  await pressFor(Key.Back, {
    causes: home.content,
    label: "Home, one Back from the cancelled cast's details screen",
  });

  // Halted: the cast is held for the viewer's confirmation, as any halted member's play is, since
  // it replaces what the whole group is watching. Confirmed, it follows the group again and goes
  // to it as a new queue. The group's answer opens the player (applyQueue's launch branch), and
  // the follow the cast made holds after it.
  await playOnSession(member, roku.Id, [first]);
  await see(overlayDialog.open, {
    timeout: 20000,
    label: "the confirm dialog for a halted member's play",
  });
  // Cancel has the focus; Play for Everyone is to its right.
  await syncPlayMenu.focusPlayForEveryone();
  await pressFor(Key.Ok, { causes: overlayDialog.closed, label: 'the first cast confirm closed' });
  await toastShown(`Playing this for ${GROUP_NAME}.`, { label: 'the first cast handed over' });
  await see(videoPlayer.open, {
    timeout: 30000,
    interval: 250,
    label: "the player mounted from the group's answer to the first cast",
  });
  await videoPlayer.mediaPlaying('the first cast', 60000);
  expect(await syncPlayManager.read('following'), 'the answered cast keeps it following').toBe(
    true,
  );

  // Over the mounted player: the group's answer reloads it in place (the remount branch), and no
  // wait may outlive the reload. playingItemId moves when that answer arrives and holds, so it
  // proves the cast was handled before openWaits is read; the reloaded player takes the start
  // the cast opened (takePlaybackStart) and ends it once its stream holds.
  const before = await syncPlayManager.read('sync.playingItemId');
  expect(before, 'the group playlist entry before the cast was read').toBeTruthy();
  await playOnSession(member, roku.Id, [second]);
  await see(
    fieldIs('syncPlayManager.sync.playingItemId', (v) => Boolean(v) && v !== before, {
      from: 'global',
    }),
    {
      timeout: 30000,
      label: "the group's answer to the cast over the player",
    },
  );
  await see(waitCountIs(0), {
    // Far inside the start's own time limit, so the limit cannot be what ended it.
    timeout: 20000,
    label: 'no wait left open after the reload in place',
  });
  await videoPlayer.mediaPlaying('the cast over the player', 60000);
  expect(await screenType(), 'the player reloaded in place').toBe('PlayerHostView');
  expect(await syncPlayManager.read('following')).toBe(true);

  // The same video cast again, now the group's own: nothing reaches the group, since the server
  // would start it over for everyone, and the player is already on it, so nothing reloads it
  // either (a reload makes the Roku rebuffer, which pauses every member). The viewer is told.
  await see(
    videoPlayer.positionIs(second, (v) => typeof v === 'number' && v > 25),
    {
      timeout: 45000,
      interval: 500,
      label: 'the group well into the cast',
    },
  );
  const [loadsBefore, positionBefore] = await Promise.all([
    syncPlayManager.read('sync.loadCount'),
    videoPlayer.itemField(second, 'position'),
  ]);
  expect(typeof positionBefore, 'the position before the cast was read').toBe('number');
  expect(typeof loadsBefore, 'the load count before the cast was read').toBe('number');
  // A quality cap in the queue: a launch would clear it, so it proves the cast rewrote nothing.
  await setPlaybackCaps({ maxBitrateMbps: 7 });
  await playOnSession(member, roku.Id, [second]);
  await toastShown(`You're already watching this with ${GROUP_NAME}.`, {
    label: 'the already-watching toast',
  });
  await see(waitCountIs(0), {
    timeout: 20000,
    label: "no wait left open after the cast of the group's own video",
  });
  expect(await syncPlayManager.read('sync.loadCount'), 'the player was not reloaded').toBe(
    loadsBefore,
  );
  const { value: capsAfter } = await getPlaybackCaps();
  expect(
    capsAfter?.maxbitratembps ?? capsAfter?.maxBitrateMbps,
    'the cast left the queue alone',
  ).toBe(7);
  await setPlaybackCaps(null);
  expect(await screenType(), 'the player stays mounted').toBe('PlayerHostView');
  expect(await syncPlayManager.read('following')).toBe(true);
  await see(
    videoPlayer.positionIs(second, (v) => typeof v === 'number' && v > positionBefore),
    {
      timeout: 20000,
      interval: 500,
      label: 'the video playing on past the cast',
    },
  );
  await videoPlayer.mediaPlaying('the video after the cast of its own', 60000);

  await videoPlayer.stop();
});

it('joining a group that is already playing opens its item with the joined toast alone', async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  // Out of the group the cases above left it in, so this join is a fresh one.
  await syncPlayManager.leave();
  await see(iconActiveIs(isInactive), {
    label: 'the icon at rest before the join',
    timeout: 20000,
  });
  await syncPlay(member, 'Leave').catch(() => {});
  await syncPlay(member, 'New', { GroupName: GROUP_NAME });
  await syncPlay(member, 'SetIgnoreWait', { IgnoreWait: true });
  const [movie] = await moviesOtherThanHero(1);
  await syncPlay(member, 'SetNewQueue', {
    PlayingQueue: [movie],
    PlayingItemPosition: 0,
    StartPositionTicks: 0,
  });
  const group = (await listGroups(member)).find((g) => g.GroupName === GROUP_NAME);
  expect(group?.State, 'the group plays something before the Roku joins').not.toBe('Idle');

  // The server answers this join with GroupJoined and then the group's queue, before any
  // command (WaitingGroupState.SessionJoined): the queue's load is the join's, so Joined is
  // the one toast for it.
  await syncPlayManager.join(group.GroupId);
  await toastShown(`Joined ${GROUP_NAME}.`, { label: 'the joined toast' });
  await see(videoPlayer.open, {
    timeout: 30000,
    interval: 250,
    label: "the player mounted from the group's queue",
  });
  await videoPlayer.mediaPlaying("the group's item after the join", 60000);
  // The load's notice is written before the player opens, so by now any second toast would
  // have replaced the message.
  expect(await syncPlayMenu.toastMessage(), 'no second toast after Joined').toBe(
    `Joined ${GROUP_NAME}.`,
  );

  await videoPlayer.stop();
});

it('a membership the app exit left behind is remembered, and ended at the next launch', async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  await syncPlay(member, 'Leave').catch(() => {});
  await syncPlay(member, 'New', { GroupName: GROUP_NAME });
  const group = (await listGroups(member)).find((g) => g.GroupName === GROUP_NAME);
  expect(group, 'the member created the group').toBeTruthy();
  await syncPlayManager.join(group.GroupId);
  // The case before this one leaves the Roku in a group of the same name, with the icon active.
  // Only this group's id says this join arrived.
  const joinedId = group.GroupId.replaceAll('-', '');
  await see(
    fieldIs('syncPlayManager.groupId', (v) => v === joinedId, { from: 'global' }),
    {
      label: "this group's join reached the Roku",
      timeout: 20000,
    },
  );
  expect(await syncPlayMenu.iconField('isActive'), 'the icon is active').toBe(true);
  expect(
    await savedGroup(session.userId),
    'the registry remembers this group while in it',
  ).toContain(joinedId);

  // The app exit: nothing posts Leave. Home's first run then leaves whatever the registry
  // remembers, before Home finishes mounting, and forgets it.
  await hardRelaunch({ reason: 'under-test' });
  await home.settled();
  expect(
    await savedGroup(session.userId),
    'the registry forgets the group at the next launch',
  ).toBeUndefined();
  expect(await syncPlayManager.read('inGroup'), 'no membership in memory').toBe(false);
});
