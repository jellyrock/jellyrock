/**
 * A group that really waits on its other member. The other SyncPlay specs drive the group with a
 * member that ignores the wait, so the group never waits on anyone but this Roku. Here the other
 * member has its own session socket (`openMember`) and honors the wait, as a second player does:
 * - this Roku is ready first after a group Seek, waits for the other member, and both play;
 * - the same in a paused group, which stays paused until a member plays it;
 * - the other member stalls as the group plays, the group waits for it, and both play on;
 * - a restart sent twice under RepeatOne while this Roku stands ready is loaded once;
 * - the other member never reports ready, and the server's limit starts the group without it;
 * - this Roku cannot load the group's new queue and stops following, and the group it kept waiting
 *   plays on without it.
 * Its first case needs no Roku: it fails when a recording of the simulator's server
 * (`npm run syncplay:record-server`) is older than the server the run talks to.
 * The rest of the suite skips on a server with no push channel to the Roku (https without the companion
 * plugin).
 */
import { afterAll, beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import {
  authenticate,
  authenticateForPush,
  commandChannelAvailable,
  sessionDeviceId,
} from '../lib/jellyfin.js';
import { failRequests } from '../lib/failRequests.js';
import { home, videoPlayer } from '../lib/screens/index.js';
import {
  longMovieIds,
  newGroup,
  recordedServerVersions,
  recordingsAgainst,
  serverDeviceName,
  syncPlayManager,
  uniqueGroupName,
} from '../lib/syncPlayFixture.js';
import { openMember, TICKS_PER_MS } from '../lib/syncPlayMember.js';
import { fieldIs, see } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];
const GROUP_NAME = uniqueGroupName('RTA wait party');
const MEMBER_ROLE = 'wait-member';
// `syncPlayPlayback.SETTLE_CORRECTION_MS` and `SKIP_TO_SYNC_MIN_MS`: inside them nothing corrects.
const AHEAD_BAR_MS = 150;
const BEHIND_BAR_MS = 400;
// How long the other member stays not ready: long enough that a Roku that played on would show.
const OTHER_READY_AFTER_MS = 4000;
// The server ends a wait after this long (`WaitingGroupState`, from 12.1), and never before 12.1.
const SERVER_WAIT_LIMIT_MS = 30000;
const SEEK_STEP_MS = 60000;
// A group freed by this Roku's halt plays well inside the server's limit on a wait.
const FREED_WITHIN_MS = 15000;

let session;
let member;
let pushAvailable;
let seedStarted = false;
let heroId;
/** Every request the other member sent, and every command and state update its socket received. */
const rows = [];

const playerState = () => videoPlayer.itemField(heroId, 'state');
const playerPosition = () => videoPlayer.itemField(heroId, 'position');
const groupState = () => syncPlayManager.read('groupState');
const waitGroup = (state) =>
  see(
    fieldIs('syncPlayManager.groupState', (s) => s === state, { from: 'global' }),
    { timeout: 15000, label: `the group ${state}` },
  );
const waitPaused = () =>
  see(videoPlayer.paused(heroId), { timeout: 30000, label: 'the node paused for the wait' });
const waitPlaying = () =>
  see(videoPlayer.playing(heroId), { timeout: 15000, label: 'the node playing' });
const readCount = async (field) => {
  const count = await syncPlayManager.read(field);
  expect(typeof count, `${field} was read`).toBe('number');
  return count;
};
const commandTime = () => readCount('sync.lastCommand.emittedatms');
/** The group's `Unpause` newer than `before` reached this Roku. */
const waitUnpauseAfter = (before, timeout = 30000) =>
  see(
    fieldIs(
      'syncPlayManager.sync.lastCommand',
      (c) =>
        c?.command === 'Unpause' && typeof c.emittedatms === 'number' && c.emittedatms > before,
      { from: 'global' },
    ),
    { timeout, label: "the group's Unpause after the wait" },
  );
const waitReadyAfter = (before) =>
  see(
    fieldIs('syncPlayManager.sync.readiesSent', (v) => typeof v === 'number' && v > before, {
      from: 'global',
    }),
    { timeout: 30000, label: "this Roku's Ready for the wait" },
  );
/** The last command of that name the other member's socket received. */
const otherLast = (command) => rows.findLast((r) => r.kind === 'command' && r.command === command);
/** Where the playing group is now, by the other member's last `Unpause`. */
function groupLineMs() {
  const unpause = otherLast('Unpause');
  expect(unpause, 'the other member received an Unpause').toBeTruthy();
  return unpause.positionMs + (Date.now() - unpause.whenMs);
}
/**
 * Where the server paused the group for a stall, as this Roku was told. The server sends that
 * `Pause` to every member but the one that stalled, so the other member's socket never sees it.
 */
async function groupPausePointMs(before) {
  const pause = await syncPlayManager.read('sync.lastCommand');
  expect(pause?.command, 'the server paused the group for the stall').toBe('Pause');
  expect(pause.emittedatms, 'the Pause is newer than the stall').toBeGreaterThan(before);
  expect(typeof pause.positionticks, "the Pause's point was read").toBe('number');
  return pause.positionticks / TICKS_PER_MS;
}
/** The other member's socket has told it the group's playlist item, which its `Ready` must name. */
async function waitPlaylistItem() {
  const t0 = Date.now();
  while (!member.playlistItemId && Date.now() - t0 < 15000) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  expect(member.playlistItemId, "the group's playlist item reached the other member").toBeTruthy();
}
/**
 * The other member is ready, as a loaded player is: at that point now, and at the point of each
 * Seek the group sends it from here on.
 */
const otherReady = (positionMs) => {
  member.answerSeeks(true);
  return member.ask('Ready', { positionMs, isPlaying: false });
};
/** The other member seeks the group and is loading: it answers nothing until it is ready. */
const otherSeeks = (positionMs) => {
  member.answerSeeks(false);
  return member.ask('Seek', { positionMs });
};
/** The other member stalls: it answers nothing until it is ready. */
const otherStalls = () => {
  member.answerSeeks(false);
  return member.ask('Buffering', { positionMs: groupLineMs() - 1000, isPlaying: false });
};
/**
 * Where the group's last Seek put it. This Roku may have moved the group again since the other
 * member's Seek: a seek that lands short asks the group to come to where it landed.
 */
function groupSeekPointMs() {
  const asked = rows.findLast((r) => r.kind === 'sent' && r.request === 'Seek');
  expect(asked, 'the other member asked for a Seek').toBeTruthy();
  const seek = otherLast('Seek');
  return seek && seek.at >= asked.at ? seek.positionMs : asked.positionMs;
}
/** The other member is ready at the group's seek point. Listening first, so no Seek is missed. */
const otherReadyAtSeekPoint = () => {
  member.answerSeeks(true);
  return otherReady(groupSeekPointMs());
};
/** This Roku stays paused in a waiting group for as long as the other member is not ready. */
async function expectHeldWhileOtherLoads() {
  const t0 = Date.now();
  let reads = 0;
  while (Date.now() - t0 < OTHER_READY_AFTER_MS) {
    expect(await playerState(), 'paused while the group waits').toBe('paused');
    expect(await groupState(), 'the group waits on the other member').toBe('Waiting');
    reads++;
  }
  expect(reads, 'the wait was read').toBeGreaterThan(0);
}
/** Playing, moving, and inside the bars past which the app would correct. */
async function expectPlayingInStep() {
  await waitPlaying();
  await see(
    fieldIs(
      'syncPlayManager.sync.playbackDiffMs',
      (v) => typeof v === 'number' && v >= -AHEAD_BAR_MS && v <= BEHIND_BAR_MS,
      { from: 'global' },
    ),
    { timeout: 20000, label: "this member's drift from the group inside the bars" },
  );
  const before = await playerPosition();
  expect(typeof before, 'the position was read').toBe('number');
  await see(
    videoPlayer.positionIs(heroId, (p) => p > before + 1),
    { timeout: 5000, label: 'the node still moving' },
  );
  expect(await syncPlayManager.read('following'), 'still following').toBe(true);
}
/** A point a minute from where this Roku stands, inside the item. */
async function seekTargetMs() {
  const at = await playerPosition();
  expect(typeof at, 'the position before the seek was read').toBe('number');
  return Math.round(at * 1000) + (at > 120 ? -SEEK_STEP_MS : SEEK_STEP_MS);
}
const nearMs = (targetMs) => (p) => typeof p === 'number' && Math.abs(p * 1000 - targetMs) < 5000;
const hasWaitLimit = () => {
  const [major, minor] = String(session.serverVersion).split('.').map(Number);
  return major > 12 || (major === 12 && minor >= 1);
};

beforeAll(async () => {
  session = await authenticateForPush(RTA_CONFIG.server, serverDeviceName);
  pushAvailable = await commandChannelAvailable(session);
  if (!pushAvailable) return;
  const memberSession = await authenticate(RTA_CONFIG.server, { role: MEMBER_ROLE });
  member = await openMember(memberSession, {
    name: 'other',
    deviceId: sessionDeviceId(MEMBER_ROLE),
    log: (row) => rows.push(row),
  });
  [heroId = ''] = await longMovieIds(session);
  expect(heroId, 'a movie of ten minutes or more to play').toBeTruthy();
  await member.post('Leave').catch(() => {});
  seedStarted = true;
  await home.arrive({ session, locale: LOCALE, label: 'syncplay-wait' });

  const { GroupId: groupId } = await newGroup(memberSession, GROUP_NAME, (action, body) =>
    member.post(action, body),
  );
  await syncPlayManager.join(groupId);
  await see(
    fieldIs('#overhang.#cluster.#syncplayIcon.isActive', (v) => v === true, { from: 'scene' }),
    { timeout: 20000, label: 'the Roku in the group' },
  );
  await member.post('SetNewQueue', {
    PlayingQueue: [heroId],
    PlayingItemPosition: 0,
    StartPositionTicks: 0,
  });
  // The group starts once both members are ready: this Roku by itself, the other member here.
  await waitPlaylistItem();
  await otherReady(0);
  await videoPlayer.mediaPlaying("the group's item", 90000);
  await waitUnpauseAfter(0, 90000);
  await waitPlaying();
});

afterAll(async () => {
  if (seedStarted) {
    await videoPlayer.stop().catch(() => {});
    await syncPlayManager.leave().catch(() => {});
  }
  if (member) {
    await member.post('Leave').catch(() => {});
    member.close();
  }
});

const skipWithoutPush = (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
};

// No Roku takes part: a run is where this checkout's recordings meet the server's version.
it("no recording of the simulator's server is older than this server", (testCtx) => {
  const { verdict, message } = recordingsAgainst(session.serverVersion, recordedServerVersions());
  if (verdict === 'prerelease') testCtx.skip(message);
  expect(verdict, message).toBe('current');
});

it('this Roku is ready first after a group Seek: it waits for the other member, and both play', async (testCtx) => {
  skipWithoutPush(testCtx);
  await expectPlayingInStep();
  const before = await commandTime();
  const readies = await readCount('sync.readiesSent');
  const targetMs = await seekTargetMs();
  await otherSeeks(targetMs);
  await waitReadyAfter(readies);
  await waitPaused();
  await expectHeldWhileOtherLoads();
  await otherReadyAtSeekPoint();
  await waitUnpauseAfter(before);
  await see(videoPlayer.positionIs(heroId, nearMs(groupSeekPointMs())), {
    timeout: 15000,
    label: "this member at the group's seek point",
  });
  await expectPlayingInStep();
});

it('ready first in a paused group: the group stays paused until a member plays it', async (testCtx) => {
  skipWithoutPush(testCtx);
  await expectPlayingInStep();
  await member.ask('Pause');
  await waitGroup('Paused');
  await waitPaused();
  const before = await commandTime();
  const readies = await readCount('sync.readiesSent');
  const targetMs = await seekTargetMs();
  await otherSeeks(targetMs);
  await waitReadyAfter(readies);
  await otherReadyAtSeekPoint();
  await waitGroup('Paused');
  const t0 = Date.now();
  while (Date.now() - t0 < 3000) {
    expect(await playerState(), 'still paused in the paused group').toBe('paused');
  }
  expect(
    nearMs(groupSeekPointMs())(await playerPosition()),
    "paused at the group's seek point",
  ).toBe(true);
  await member.ask('Unpause');
  await waitUnpauseAfter(before);
  await expectPlayingInStep();
});

it('the other member stalls as the group plays: the group waits for it, and both play on', async (testCtx) => {
  skipWithoutPush(testCtx);
  await expectPlayingInStep();
  const before = await commandTime();
  await otherStalls();
  await waitGroup('Waiting');
  await waitPaused();
  await expectHeldWhileOtherLoads();
  await otherReady(await groupPausePointMs(before));
  await waitUnpauseAfter(before);
  await expectPlayingInStep();
});

// Under RepeatOne each member's step restarts the group, and the server pauses a member that is
// ready before the others at the group's point, the item's start. A second restart then finds
// this Roku ready with a Pause newer than the first (syncPlayQueue.restartAbsorbed).
it('a restart sent again while this Roku stands ready is answered with a second Ready and no second load', async (testCtx) => {
  skipWithoutPush(testCtx);
  await expectPlayingInStep();
  await member.post('SetRepeatMode', { Mode: 'RepeatOne' });
  await see(
    fieldIs('syncPlayManager.sync.repeatMode', (v) => v === 'RepeatOne', { from: 'global' }),
    { timeout: 15000, label: "the group's RepeatOne reached this Roku" },
  );
  try {
    const before = await commandTime();
    const loads = await readCount('sync.loadCount');
    const readies = await readCount('sync.readiesSent');
    const playlistItemId = member.playlistItemId;
    await member.post('NextItem', { PlaylistItemId: playlistItemId });
    // This Roku has loaded the restart and said so. The group still waits on the other member.
    await waitReadyAfter(readies);
    const readiesAtStart = await readCount('sync.readiesSent');
    expect(await groupState(), 'the group waits on the other member').toBe('Waiting');
    await member.post('NextItem', { PlaylistItemId: playlistItemId });
    await waitReadyAfter(readiesAtStart);
    await otherReady(0);
    await waitUnpauseAfter(before, 90000);
    await see(
      videoPlayer.positionIs(heroId, (v) => typeof v === 'number' && v < 30),
      { timeout: 30000, label: 'the item playing from its start' },
    );
    await expectPlayingInStep();
    expect(
      (await readCount('sync.loadCount')) - loads,
      'the item was loaded once for the two restarts',
    ).toBe(1);
  } finally {
    await member.post('SetRepeatMode', { Mode: 'RepeatNone' }).catch(() => {});
  }
});

it("the other member never reports ready: the server's limit starts the group without it", async (testCtx) => {
  skipWithoutPush(testCtx);
  if (!hasWaitLimit())
    testCtx.skip(`a ${session.serverVersion} server has no limit on a wait (it came with 12.1)`);
  await expectPlayingInStep();
  const before = await commandTime();
  const stalledAt = Date.now();
  await otherStalls();
  await waitGroup('Waiting');
  await waitPaused();
  await waitUnpauseAfter(before, SERVER_WAIT_LIMIT_MS + 15000);
  expect(Date.now() - stalledAt, 'the group waited out most of the limit').toBeGreaterThan(
    SERVER_WAIT_LIMIT_MS - 5000,
  );
  await expectPlayingInStep();
});

it("this Roku cannot load the group's new queue and stops following: the group it kept waiting plays on without it", async (testCtx) => {
  skipWithoutPush(testCtx);
  await expectPlayingInStep();
  const [, secondId = ''] = await longMovieIds(session);
  expect(secondId, 'a second movie of ten minutes or more').toBeTruthy();
  const oldPlaylistItem = member.playlistItemId;
  const queuedAt = Date.now();
  try {
    // An answer with no items: the group's playing item is not in it, which no retry can fix.
    await failRequests([{ prefix: 'syncplay-queue-', kind: 'empty', times: 1 }]);
    await member.post('SetNewQueue', {
      PlayingQueue: [secondId],
      PlayingItemPosition: 0,
      StartPositionTicks: 0,
    });
    await expect
      .poll(() => member.playlistItemId, { timeout: 15000, interval: 100 })
      .not.toBe(oldPlaylistItem);
    // The other member is ready at once, so the only member the group can wait on is this Roku.
    await otherReady(0);
    await see(
      fieldIs('syncPlayManager.following', (v) => v === false, { from: 'global' }),
      { timeout: 20000, label: 'the Roku no longer following the queue it could not load' },
    );
  } finally {
    await failRequests([]);
  }
  // The server held the group for this Roku alone; its halt is what lets the group play.
  await expect
    .poll(() => otherLast('Unpause')?.at ?? 0, { timeout: FREED_WITHIN_MS, interval: 250 })
    .toBeGreaterThan(queuedAt);
  expect(await syncPlayManager.read('inGroup'), 'still a member').toBe(true);
});
