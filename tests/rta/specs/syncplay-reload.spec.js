/**
 * A reload in place while following a SyncPlay group (a gear pick or a version switch here; an
 * audio or subtitle change and a retry take the same path, `VideoPlayerView.reloadInPlace()`)
 * rejoins the group where it was, with no correction from the server (decision
 * `syncplay-reload-reports-its-start`):
 * - while the group plays, the server accepts this member's Ready, so it sends no Seek, and the
 *   group plays on with this member inside the drift thresholds;
 * - while the group is paused, the reload keeps the group's pause: the node ends paused, and the
 *   group's Unpause plays it on in sync;
 * - a second pick while the first reload loads keeps the first one's start: the node reads 0 until
 *   the reloaded stream's first frame, which no reload may save as its start;
 * - a version switch carries the position into the other version.
 * `syncPlayManager.sync.groupSeeks` counts the group's Seek commands, so a correction shows as a
 * count that moved, which no poll can miss. A Roku that cannot seek exactly lands short of a paused
 * group and asks it to come there (`syncPlayConverge.landingAsk`): that Seek is its own, counted in
 * `landingSeeks` and left out.
 * A second member of the same account, over REST, creates the group and ignores the wait; the
 * group needs the server's push channel to the Roku, so the suite skips on a server without one.
 * The version switch needs an episode with two versions (the `Version Episodes` fixture on a local
 * 12.0 or later server) and skips without one.
 */
import { afterAll, beforeAll, it, expect } from 'vitest';
import { arrange, arrangeVideoSeek } from '../lib/arrange.js';
import { RTA_CONFIG } from '../config.js';
import {
  authenticate,
  authenticateForPush,
  commandChannelAvailable,
  getJson,
  tokenHeader,
} from '../lib/jellyfin.js';
import { home, videoPlayer } from '../lib/screens/index.js';
import {
  listGroups,
  longMovieIds,
  serverDeviceName,
  syncPlay,
  syncPlayManager,
} from '../lib/syncPlayFixture.js';
import { fieldIs, see } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];
const GROUP_NAME = 'RTA reload party';

let session;
let member;
let pushAvailable;
let seedStarted = false;
let heroId;

const player = (field) => videoPlayer.itemField(heroId, field);
/** The group's Seeks this member did not ask for. One read, so both counts are of one moment. */
const correctiveSeeks = async () => {
  const sync = await syncPlayManager.read('sync');
  expect(typeof sync?.groupseeks, 'the group Seek count was read').toBe('number');
  expect(typeof sync?.landingseeks, 'the short landing Seek count was read').toBe('number');
  return sync.groupseeks - sync.landingseeks;
};
const readyAfter = (count) =>
  fieldIs('syncPlayManager.sync.readiesSent', (value) => value > count, { from: 'global' });
const groupStateIs = (state) =>
  fieldIs('syncPlayManager.groupState', (value) => value === state, { from: 'global' });
const repeatModeIs = (mode) =>
  fieldIs('syncPlayManager.sync.repeatMode', (value) => value === mode, { from: 'global' });

const pickPlaybackCap = () =>
  arrange('#osd.playbackCapsPick', { field: 'maxBitrateMbps', value: 120 }, { from: 'scene' });

const readiesSent = async () => {
  const count = await syncPlayManager.read('sync.readiesSent');
  expect(typeof count, 'the Ready count was read').toBe('number');
  return count;
};

/** The first episode with two versions or more, and its versions' ids: a version to switch to. */
async function multiVersionEpisode(who) {
  const query = new URLSearchParams({
    UserId: who.userId,
    IncludeItemTypes: 'Episode',
    Recursive: 'true',
    Fields: 'MediaSources',
    Limit: '200',
  });
  const data = await getJson(`${who.serverUrl}/Items?${query}`, tokenHeader(who.token));
  const episode = (data?.Items ?? []).find((i) => (i.MediaSources ?? []).length > 1);
  return episode ? { id: episode.Id, sourceIds: episode.MediaSources.map((s) => s.Id) } : undefined;
}

/**
 * Reload the stream with a gear pick, the reload a viewer can make on any item (a cap too high
 * to change how it plays), and wait for the reloaded stream's Ready to reach the server and the
 * group to leave the wait the reload's Buffering put it in. A group command can answer that
 * Buffering before the Ready goes out (a Pause to a paused group), so the wait is on this
 * member's own count of Readies, then on the group's state.
 */
async function reloadAndWaitForGroup(groupStateAfter) {
  const sessionBefore = await player('PlaySessionId');
  expect(sessionBefore, 'the previous play session was read').toBeTruthy();
  const readiesBefore = await readiesSent();
  await pickPlaybackCap();
  await see(
    videoPlayer.playSessionIs(heroId, (v) => Boolean(v) && v !== sessionBefore),
    {
      timeout: 30000,
      interval: 500,
      label: 'the stream reloaded by the gear pick',
    },
  );
  await see(readyAfter(readiesBefore), {
    timeout: 30000,
    label: "the reload's Ready sent",
  });
  await see(groupStateIs(groupStateAfter), {
    timeout: 15000,
    label: `the group ${groupStateAfter} again after the reload's Ready`,
  });
}

/** Within `syncPlayPlayback.SETTLE_CORRECTION_MS` ahead and `SKIP_TO_SYNC_MIN_MS` behind. */
const expectInSync = (label) =>
  see(
    fieldIs(
      'syncPlayManager.sync.playbackDiffMs',
      (v) => typeof v === 'number' && v >= -150 && v <= 400,
      { from: 'global' },
    ),
    { timeout: 20000, label },
  );

beforeAll(async () => {
  session = await authenticateForPush(RTA_CONFIG.server, serverDeviceName);
  pushAvailable = await commandChannelAvailable(session);
  if (!pushAvailable) return;
  member = await authenticate(RTA_CONFIG.server, { role: 'member' });
  [heroId = ''] = await longMovieIds(session);
  expect(heroId, 'a movie of ten minutes or more to play').toBeTruthy();
  await syncPlay(member, 'Leave').catch(() => {});
  seedStarted = true;
  await home.arrive({ session, locale: LOCALE, label: 'syncplay-reload' });

  await syncPlay(member, 'New', { GroupName: GROUP_NAME });
  // The REST member never reports Ready: without this the group waits on it for good.
  await syncPlay(member, 'SetIgnoreWait', { IgnoreWait: true });
  const groupId = (await listGroups(member)).find((g) => g.GroupName === GROUP_NAME)?.GroupId;
  expect(groupId, 'the member created the group').toBeTruthy();
  await syncPlayManager.join(groupId);
  await see(
    fieldIs('#overhang.#cluster.#syncplayIcon.isActive', (v) => v === true, { from: 'scene' }),
    {
      timeout: 20000,
      label: 'the Roku in the group',
    },
  );
  await syncPlay(member, 'SetNewQueue', {
    PlayingQueue: [heroId],
    PlayingItemPosition: 0,
    StartPositionTicks: 0,
  });
  await see(fieldIs('syncPlayManager.sync.playingItemId', Boolean, { from: 'global' }), {
    timeout: 30000,
    label: "the group's queue reached the Roku",
  });
  await videoPlayer.mediaPlaying("the group's item", 90000);
  await see(videoPlayer.playing(heroId), {
    timeout: 60000,
    label: 'the node playing after the group Unpause',
  });
  await expectInSync('this member in sync before the reloads');
});

afterAll(async () => {
  if (seedStarted) {
    await videoPlayer.stop().catch(() => {});
    await syncPlayManager.leave().catch(() => {});
  }
  if (member) await syncPlay(member, 'Leave').catch(() => {});
});

it('a reload while the group plays rejoins it with no correction from the server', async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  const seeksBefore = await correctiveSeeks();
  await reloadAndWaitForGroup('Playing');
  expect(
    await correctiveSeeks(),
    "the server accepted the reload's Ready: no corrective Seek",
  ).toBe(seeksBefore);
  await see(videoPlayer.playing(heroId), {
    timeout: 15000,
    label: 'the node playing on after the reload',
  });
  expect(await syncPlayManager.read('following'), 'still following the group').toBe(true);
  await expectInSync('this member back in sync after the reload');
});

it("a reload while the group is paused keeps the pause, and the group's Unpause plays it on in sync", async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  // A failure below would leave the group paused, and every case after would fail for that.
  testCtx.onTestFailed(() => syncPlay(member, 'Unpause').catch(() => {}));
  await syncPlay(member, 'Pause');
  await see(videoPlayer.paused(heroId), {
    timeout: 10000,
    label: "the node paused on the group's pause",
  });
  const seeksBefore = await correctiveSeeks();
  await reloadAndWaitForGroup('Paused');
  await see(videoPlayer.paused(heroId), {
    timeout: 15000,
    label: 'the reloaded node held paused with the group',
  });
  expect(
    await correctiveSeeks(),
    "the server accepted the reload's Ready: no corrective Seek",
  ).toBe(seeksBefore);
  await syncPlay(member, 'Unpause');
  await see(videoPlayer.playing(heroId), {
    timeout: 15000,
    label: "the node playing on the group's unpause",
  });
  await expectInSync('this member in sync after the unpause');
});

it('a second pick while the first reload loads reloads from where the stream was, not from 0', async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  // The picks need a stream partway in, so that a reload from 0 can be told from one that kept
  // its place: wait for it rather than count on the case before having left it there.
  const positionBefore = await see(
    videoPlayer.positionIs(heroId, (v) => typeof v === 'number' && v > 5),
    {
      timeout: 30000,
      label: 'the stream partway in before the picks',
    },
  );
  const seeksBefore = await correctiveSeeks();
  const readiesBefore = await readiesSent();
  await pickPlaybackCap();
  // The second pick has to land while the first reload's node reads 0 and has not played:
  // that is the moment a pick used to save 0 as the start.
  await see(
    videoPlayer.positionIs(heroId, (v) => typeof v === 'number' && v < 1),
    {
      timeout: 15000,
      interval: 100,
      label: "the first reload's node reading 0 before its first frame",
    },
  );
  const stateAtSecondPick = await player('state');
  expect(typeof stateAtSecondPick, 'the state before the second pick was read').toBe('string');
  expect(
    ['playing', 'paused'],
    'the first reload had not played when the second pick landed',
  ).not.toContain(stateAtSecondPick);
  await pickPlaybackCap();
  await see(readyAfter(readiesBefore), {
    timeout: 30000,
    label: "the reloads' Ready sent",
  });
  await see(groupStateIs('Playing'), {
    timeout: 15000,
    label: "the group Playing again after the reloads' Ready",
  });
  const playStart = await player('content.PlayStart');
  expect(
    Math.abs(playStart - positionBefore),
    `the second reload started at ${playStart} s, not near ${positionBefore} s`,
  ).toBeLessThanOrEqual(5);
  expect(
    await correctiveSeeks(),
    "the server accepted the reloads' Ready: no corrective Seek",
  ).toBe(seeksBefore);
  await expectInSync('this member in sync after the two picks');
});

// A reload starts where the group is, not where this node was (syncPlayHooks.reloadStart), and its
// Ready names where the server paused the group (syncPlayPlayback.groupPauseAnchorTicks): a member
// that fell behind comes back with one load, no corrective Seek, and the correction's usual gap.
// The node is put behind with a seek written on it alone (the group hears nothing). The drift
// correction is a live actor in that window, so the step establishes both facts the pick needs,
// the node behind and no correction since the seek, and gives up on the setup after three tries
// instead of passing by chance (tests/rta/CLAUDE.md, the north star).
it('a reload on a member that fell behind starts where the group is, not where the node was', async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  const behindBy = 4;
  let groupPositionBefore;
  let established = false;
  // The node must be settled before the seek: playing, its tracker ready, no correction armed or
  // in flight (a correction's seek over the step's own leaves the node stuck buffering), in sync.
  const settled = async (label) => {
    await see(videoPlayer.playing(heroId), {
      timeout: 30000,
      label: `playing ${label}`,
    });
    await see(
      fieldIs('syncPlayManager.sync.trackerPhase', (v) => v === 'ready', { from: 'global' }),
      {
        timeout: 20000,
        label: `the tracker ready ${label}`,
      },
    );
    await see(
      fieldIs('syncPlayManager.sync.correctionInFlight', (v) => v === false, { from: 'global' }),
      {
        timeout: 20000,
        label: `no correction in flight ${label}`,
      },
    );
    await expectInSync(`this member in sync ${label}`);
  };
  for (let attempt = 1; attempt <= 3 && !established; attempt++) {
    await settled(`before falling behind (attempt ${attempt})`);
    // Enough stream behind the node to seek back into: the steps before may leave it near its start.
    await see(
      videoPlayer.positionIs(heroId, (v) => typeof v === 'number' && v > behindBy + 4),
      {
        timeout: 20000,
        label: 'the stream far enough in to fall behind',
      },
    );
    groupPositionBefore = await player('position');
    expect(typeof groupPositionBefore, 'the position before the seek was read').toBe('number');
    const correctionsBefore = await syncPlayManager.read('sync.correctionsDone');
    expect(typeof correctionsBefore, 'the earlier correction count was read').toBe('number');
    await arrangeVideoSeek(heroId, groupPositionBefore - behindBy);
    await see(
      videoPlayer.positionIs(
        heroId,
        (v) => typeof v === 'number' && v < groupPositionBefore - behindBy + 1.5,
      ),
      {
        timeout: 10000,
        interval: 100,
        label: 'the node behind the group',
      },
    );
    // Both facts at once: still behind, and the correction has not run since the seek.
    const position = await player('position');
    const corrections = await syncPlayManager.read('sync.correctionsDone');
    established =
      position < groupPositionBefore - behindBy + 2 && corrections === correctionsBefore;
    if (!established) {
      // The correction won this time: let the node settle and set it behind again.
      await settled(`after the correction (attempt ${attempt})`);
    }
  }
  expect(
    established,
    'setup not established: the node behind the group with no correction since the seek',
  ).toBe(true);
  const seeksBefore = await correctiveSeeks();
  const readiesBefore = await readiesSent();
  await pickPlaybackCap();
  await see(readyAfter(readiesBefore), {
    timeout: 30000,
    label: "the reload's Ready sent",
  });
  await see(groupStateIs('Playing'), {
    timeout: 15000,
    label: "the group Playing again after the reload's Ready",
  });
  // The group played on through the seek and the pick, so at the pick it was past the position
  // before; the node was `behindBy` less, minus the wait's margin. A start at the node's position
  // reads under groupPositionBefore - 2; one at the group's reads at or past it.
  const playStart = await player('content.PlayStart');
  expect(
    playStart,
    `the reload started at ${playStart} s, behind where the group was (${groupPositionBefore} s at the seek)`,
  ).toBeGreaterThanOrEqual(groupPositionBefore - 1);
  expect(
    await correctiveSeeks(),
    "the server accepted the reload's Ready: no corrective Seek",
  ).toBe(seeksBefore);
  await expectInSync('this member in sync after the reload');
});

// Under RepeatOne a NextItem on the same item restarts it for the group from its start, and the
// Roku absorbs a restart it is already loading (syncPlayQueue.restartAbsorbed). A reload in place
// is a load too, but from partway in: a restart that lands during it must not be absorbed, or this
// member plays on from where it was while the group starts over, until a corrective Seek drags it
// back (found reading #1344, 2026-11-09).
it('a same-item NextItem under RepeatOne during a reload restarts the item from its start', async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  await syncPlay(member, 'SetRepeatMode', { Mode: 'RepeatOne' });
  await see(repeatModeIs('RepeatOne'), {
    timeout: 15000,
    label: "the group's RepeatOne reached this Roku",
  });
  await see(videoPlayer.playing(heroId), {
    timeout: 30000,
    label: 'playing before the reload',
  });
  const positionBefore = await player('position');
  expect(positionBefore, 'the stream partway in before the reload').toBeGreaterThan(5);
  const playingItemId = await syncPlayManager.read('sync.playingItemId');
  expect(playingItemId, 'the earlier group playlist entry was read').toBeTruthy();
  const loadsBefore = await syncPlayManager.read('sync.loadCount');
  expect(typeof loadsBefore, 'the earlier load count was read').toBe('number');
  const seeksBefore = await correctiveSeeks();
  await pickPlaybackCap();
  // The step goes out while the reload's load is in flight: the tracker is loading from the
  // reload's start, partway in, which is the load the restart must replace.
  expect(
    await syncPlayManager.read('sync.trackerPhase'),
    'the reload loading when the step is sent',
  ).toBe('loading');
  await syncPlay(member, 'NextItem', { PlaylistItemId: playingItemId });
  // Absorbed, the step owes no load and this count stays; the restart's load moves it.
  await see(
    fieldIs('syncPlayManager.sync.loadCount', (v) => v > loadsBefore, { from: 'global' }),
    {
      timeout: 30000,
      interval: 100,
      label: "the restart's load performed over the reload",
    },
  );
  await see(videoPlayer.playing(heroId), {
    timeout: 60000,
    label: 'playing after the restart',
  });
  await see(
    videoPlayer.positionIs(
      heroId,
      (v) => typeof v === 'number' && v < 30 && v < positionBefore - 5,
    ),
    {
      timeout: 30000,
      label: 'the item playing from its start',
    },
  );
  expect(await correctiveSeeks(), "the restart's Ready was accepted: no corrective Seek").toBe(
    seeksBefore,
  );
  expect(await syncPlayManager.read('sync.playingItemId'), 'the same item').toBe(playingItemId);
  expect(await syncPlayManager.read('following'), 'still following').toBe(true);
  await syncPlay(member, 'SetRepeatMode', { Mode: 'RepeatNone' });
  await see(repeatModeIs('RepeatNone'), {
    timeout: 15000,
    label: 'repeat off again for the cases after',
  });
  await expectInSync('this member in sync after the restart');
});

it('a version switch carries the position into the other version, with no correction from the server', async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  const episode = await multiVersionEpisode(session);
  if (!episode) testCtx.skip('the server has no episode with two versions');
  const episodePlayer = (field) => videoPlayer.itemField(episode.id, field);
  await syncPlay(member, 'SetNewQueue', {
    PlayingQueue: [episode.id],
    PlayingItemPosition: 0,
    StartPositionTicks: 0,
  });
  await see(videoPlayer.playing(episode.id), {
    timeout: 60000,
    label: "the group's episode playing after the group Unpause",
  });
  await see(
    videoPlayer.positionIs(episode.id, (v) => typeof v === 'number' && v > 8),
    {
      timeout: 30000,
      label: 'the episode partway in',
    },
  );
  const sourceBefore = await episodePlayer('mediaSourceId');
  expect(sourceBefore, 'the current media source was read').toBeTruthy();
  const target = episode.sourceIds.find((id) => id.toLowerCase() !== sourceBefore.toLowerCase());
  expect(target, 'a version other than the one playing').toBeTruthy();
  const positionBefore = await episodePlayer('position');
  const sessionBefore = await episodePlayer('PlaySessionId');
  expect(typeof positionBefore, 'the position before the switch was read').toBe('number');
  expect(sessionBefore, 'the previous play session was read').toBeTruthy();
  const seeksBefore = await correctiveSeeks();
  const readiesBefore = await readiesSent();
  await arrange(`#${episode.id}.mediaSourceId`, target, { from: 'scene' });
  await see(
    videoPlayer.playSessionIs(episode.id, (v) => Boolean(v) && v !== sessionBefore),
    {
      timeout: 30000,
      interval: 500,
      label: 'the other version loaded',
    },
  );
  await see(readyAfter(readiesBefore), {
    timeout: 30000,
    label: "the switch's Ready sent",
  });
  await see(groupStateIs('Playing'), {
    timeout: 15000,
    label: "the group Playing again after the switch's Ready",
  });
  expect(
    String(await episodePlayer('mediaSourceId')).toLowerCase(),
    'the other version plays',
  ).toBe(target.toLowerCase());
  const playStart = await episodePlayer('content.PlayStart');
  expect(
    Math.abs(playStart - positionBefore),
    `the switch started at ${playStart} s, not near ${positionBefore} s`,
  ).toBeLessThanOrEqual(5);
  expect(
    await correctiveSeeks(),
    "the server accepted the switch's Ready: no corrective Seek",
  ).toBe(seeksBefore);
  await expectInSync('this member in sync after the version switch');
});
