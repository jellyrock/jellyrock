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
 * count that moved, which no poll can miss.
 * A second member of the same account, over REST, creates the group and ignores the wait; the
 * group needs the server's push channel to the Roku, so the suite skips on a server without one.
 * The version switch needs an episode with two versions (the `Version Episodes` fixture on a local
 * 12.0 or later server) and skips without one.
 */
import { afterAll, beforeAll, it, expect } from 'vitest';
import { odc } from 'roku-test-automation';
import { RTA_CONFIG } from '../config.js';
import {
  authenticate,
  authenticateForPush,
  commandChannelAvailable,
  getJson,
  postJson,
  tokenHeader,
} from '../lib/jellyfin.js';
import { seedHome, assertSeedTookEffect } from '../lib/seed.js';
import { hardRelaunch } from '../lib/driver.js';
import { getGlobalVal, readPlayer, stopPlayback, waitFor, waitMediaPlaying } from '../lib/steps.js';

const LOCALE = RTA_CONFIG.languages[0];
const GROUP_NAME = 'RTA reload party';

let session;
let member;
let pushAvailable;
let seedStarted = false;
let heroId;

const syncPlay = (who, action, body = {}) =>
  postJson(
    `${who.serverUrl}/SyncPlay/${action}`,
    { ...tokenHeader(who.token), 'Content-Type': 'application/json' },
    body,
  );
const listGroups = (who) => getJson(`${who.serverUrl}/SyncPlay/List`, tokenHeader(who.token));
const managerCall = (funcName, ...funcParams) =>
  odc.callFunc(
    { base: 'global', keyPath: 'syncPlayManager', funcName, funcParams },
    { timeout: 10000 },
  );
const player = () => readPlayer(heroId);
const groupSeeks = () => getGlobalVal('syncPlayManager.sync.groupSeeks');

/** The first movie of ten minutes or more, by SortName: long enough to reload partway in. */
async function longMovieId(who) {
  const query = new URLSearchParams({
    UserId: who.userId,
    IncludeItemTypes: 'Movie',
    Recursive: 'true',
    SortBy: 'SortName',
    SortOrder: 'Ascending',
    Fields: 'RunTimeTicks',
    Limit: '50',
  });
  const data = await getJson(`${who.serverUrl}/Items?${query}`, tokenHeader(who.token));
  return (data?.Items ?? []).find((i) => (i.RunTimeTicks ?? 0) >= 10 * 60 * 10_000_000)?.Id;
}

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
  const sessionBefore = await player()('PlaySessionId');
  const readiesBefore = await getGlobalVal('syncPlayManager.sync.readiesSent');
  await odc.setValue({
    base: 'scene',
    keyPath: '#osd.playbackCapsPick',
    value: { field: 'maxBitrateMbps', value: 120 },
  });
  await waitFor('PlaySessionId', (v) => Boolean(v) && v !== sessionBefore, {
    read: player(),
    timeout: 30000,
    interval: 500,
    label: 'the stream reloaded by the gear pick',
  });
  await waitFor('syncPlayManager.sync.readiesSent', (v) => v > readiesBefore, {
    read: getGlobalVal,
    timeout: 30000,
    label: "the reload's Ready sent",
  });
  await waitFor('syncPlayManager.groupState', (v) => v === groupStateAfter, {
    read: getGlobalVal,
    timeout: 15000,
    label: `the group ${groupStateAfter} again after the reload's Ready`,
  });
}

/** Within `syncPlayPlayback.SETTLE_CORRECTION_MS` ahead and `SKIP_TO_SYNC_MIN_MS` behind. */
const expectInSync = (label) =>
  waitFor(
    'syncPlayManager.sync.playbackDiffMs',
    (v) => typeof v === 'number' && v >= -150 && v <= 400,
    { read: getGlobalVal, timeout: 20000, label },
  );

beforeAll(async () => {
  session = await authenticateForPush(RTA_CONFIG.server, () =>
    getGlobalVal('device.serverDeviceName'),
  );
  pushAvailable = await commandChannelAvailable(session);
  if (!pushAvailable) return;
  member = await authenticate(RTA_CONFIG.server, { role: 'member' });
  heroId = (await longMovieId(session)) ?? '';
  expect(heroId, 'a movie of ten minutes or more to play').toBeTruthy();
  await syncPlay(member, 'Leave').catch(() => {});
  seedStarted = true;
  const expectedServer = await seedHome(session, LOCALE);
  await hardRelaunch();
  await assertSeedTookEffect(expectedServer, 'syncplay-reload');

  await syncPlay(member, 'New', { GroupName: GROUP_NAME });
  // The REST member never reports Ready: without this the group waits on it for good.
  await syncPlay(member, 'SetIgnoreWait', { IgnoreWait: true });
  const groupId = (await listGroups(member)).find((g) => g.GroupName === GROUP_NAME)?.GroupId;
  expect(groupId, 'the member created the group').toBeTruthy();
  await managerCall('join', groupId);
  await waitFor('#overhang.#cluster.#syncplayIcon.isActive', (v) => v === true, {
    timeout: 20000,
    label: 'the Roku in the group',
  });
  await syncPlay(member, 'SetNewQueue', {
    PlayingQueue: [heroId],
    PlayingItemPosition: 0,
    StartPositionTicks: 0,
  });
  await waitFor('syncPlayManager.sync.playingItemId', (v) => Boolean(v), {
    read: getGlobalVal,
    timeout: 30000,
    label: "the group's queue reached the Roku",
  });
  await waitMediaPlaying("the group's item", 90000);
  await waitFor('state', (s) => s === 'playing', {
    read: player(),
    timeout: 60000,
    label: 'the node playing after the group Unpause',
  });
  await expectInSync('this member in sync before the reloads');
});

afterAll(async () => {
  if (seedStarted) {
    await stopPlayback().catch(() => {});
    await managerCall('leave').catch(() => {});
  }
  if (member) await syncPlay(member, 'Leave').catch(() => {});
});

it('a reload while the group plays rejoins it with no correction from the server', async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  const seeksBefore = await groupSeeks();
  await reloadAndWaitForGroup('Playing');
  expect(await groupSeeks(), "the server accepted the reload's Ready: no corrective Seek").toBe(
    seeksBefore,
  );
  await waitFor('state', (s) => s === 'playing', {
    read: player(),
    timeout: 15000,
    label: 'the node playing on after the reload',
  });
  expect(await getGlobalVal('syncPlayManager.following'), 'still following the group').toBe(true);
  await expectInSync('this member back in sync after the reload');
});

it("a reload while the group is paused keeps the pause, and the group's Unpause plays it on in sync", async (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
  await syncPlay(member, 'Pause');
  await waitFor('state', (s) => s === 'paused', {
    read: player(),
    timeout: 10000,
    label: "the node paused on the group's pause",
  });
  const seeksBefore = await groupSeeks();
  await reloadAndWaitForGroup('Paused');
  await waitFor('state', (s) => s === 'paused', {
    read: player(),
    timeout: 15000,
    label: 'the reloaded node held paused with the group',
  });
  expect(await groupSeeks(), "the server accepted the reload's Ready: no corrective Seek").toBe(
    seeksBefore,
  );
  await syncPlay(member, 'Unpause');
  await waitFor('state', (s) => s === 'playing', {
    read: player(),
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
  const positionBefore = await waitFor('position', (v) => typeof v === 'number' && v > 5, {
    read: player(),
    timeout: 30000,
    label: 'the stream partway in before the picks',
  });
  const seeksBefore = await groupSeeks();
  const readiesBefore = await getGlobalVal('syncPlayManager.sync.readiesSent');
  const pick = () =>
    odc.setValue({
      base: 'scene',
      keyPath: '#osd.playbackCapsPick',
      value: { field: 'maxBitrateMbps', value: 120 },
    });
  await pick();
  // The second pick has to land while the first reload's node reads 0 and has not played:
  // that is the moment a pick used to save 0 as the start.
  await waitFor('position', (v) => typeof v === 'number' && v < 1, {
    read: player(),
    timeout: 15000,
    interval: 100,
    label: "the first reload's node reading 0 before its first frame",
  });
  const stateAtSecondPick = await player()('state');
  expect(
    ['playing', 'paused'],
    'the first reload had not played when the second pick landed',
  ).not.toContain(stateAtSecondPick);
  await pick();
  await waitFor('syncPlayManager.sync.readiesSent', (v) => v > readiesBefore, {
    read: getGlobalVal,
    timeout: 30000,
    label: "the reloads' Ready sent",
  });
  await waitFor('syncPlayManager.groupState', (v) => v === 'Playing', {
    read: getGlobalVal,
    timeout: 15000,
    label: "the group Playing again after the reloads' Ready",
  });
  const playStart = await player()('content.PlayStart');
  expect(
    Math.abs(playStart - positionBefore),
    `the second reload started at ${playStart} s, not near ${positionBefore} s`,
  ).toBeLessThanOrEqual(5);
  expect(await groupSeeks(), "the server accepted the reloads' Ready: no corrective Seek").toBe(
    seeksBefore,
  );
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
    await waitFor('state', (s) => s === 'playing', {
      read: player(),
      timeout: 30000,
      label: `playing ${label}`,
    });
    await waitFor('syncPlayManager.sync.trackerPhase', (v) => v === 'ready', {
      read: getGlobalVal,
      timeout: 20000,
      label: `the tracker ready ${label}`,
    });
    await waitFor('syncPlayManager.sync.correctionInFlight', (v) => v === false, {
      read: getGlobalVal,
      timeout: 20000,
      label: `no correction in flight ${label}`,
    });
    await expectInSync(`this member in sync ${label}`);
  };
  for (let attempt = 1; attempt <= 3 && !established; attempt++) {
    await settled(`before falling behind (attempt ${attempt})`);
    // Enough stream behind the node to seek back into: the steps before may leave it near its start.
    await waitFor('position', (v) => typeof v === 'number' && v > behindBy + 4, {
      read: player(),
      timeout: 20000,
      label: 'the stream far enough in to fall behind',
    });
    groupPositionBefore = await player()('position');
    const correctionsBefore = await getGlobalVal('syncPlayManager.sync.correctionsDone');
    await odc.setValue({
      base: 'scene',
      keyPath: `#${heroId}.seek`,
      value: groupPositionBefore - behindBy,
    });
    await waitFor(
      'position',
      (v) => typeof v === 'number' && v < groupPositionBefore - behindBy + 1.5,
      {
        read: player(),
        timeout: 10000,
        interval: 100,
        label: 'the node behind the group',
      },
    );
    // Both facts at once: still behind, and the correction has not run since the seek.
    const position = await player()('position');
    const corrections = await getGlobalVal('syncPlayManager.sync.correctionsDone');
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
  const seeksBefore = await groupSeeks();
  const readiesBefore = await getGlobalVal('syncPlayManager.sync.readiesSent');
  await odc.setValue({
    base: 'scene',
    keyPath: '#osd.playbackCapsPick',
    value: { field: 'maxBitrateMbps', value: 120 },
  });
  await waitFor('syncPlayManager.sync.readiesSent', (v) => v > readiesBefore, {
    read: getGlobalVal,
    timeout: 30000,
    label: "the reload's Ready sent",
  });
  await waitFor('syncPlayManager.groupState', (v) => v === 'Playing', {
    read: getGlobalVal,
    timeout: 15000,
    label: "the group Playing again after the reload's Ready",
  });
  // The group played on through the seek and the pick, so at the pick it was past the position
  // before; the node was `behindBy` less, minus the wait's margin. A start at the node's position
  // reads under groupPositionBefore - 2; one at the group's reads at or past it.
  const playStart = await player()('content.PlayStart');
  expect(
    playStart,
    `the reload started at ${playStart} s, behind where the group was (${groupPositionBefore} s at the seek)`,
  ).toBeGreaterThanOrEqual(groupPositionBefore - 1);
  expect(await groupSeeks(), "the server accepted the reload's Ready: no corrective Seek").toBe(
    seeksBefore,
  );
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
  await waitFor('syncPlayManager.sync.repeatMode', (v) => v === 'RepeatOne', {
    read: getGlobalVal,
    timeout: 15000,
    label: "the group's RepeatOne reached this Roku",
  });
  await waitFor('state', (s) => s === 'playing', {
    read: player(),
    timeout: 30000,
    label: 'playing before the reload',
  });
  const positionBefore = await player()('position');
  expect(positionBefore, 'the stream partway in before the reload').toBeGreaterThan(5);
  const playingItemId = await getGlobalVal('syncPlayManager.sync.playingItemId');
  const loadsBefore = await getGlobalVal('syncPlayManager.sync.loadCount');
  const seeksBefore = await groupSeeks();
  await odc.setValue({
    base: 'scene',
    keyPath: '#osd.playbackCapsPick',
    value: { field: 'maxBitrateMbps', value: 120 },
  });
  // The step goes out while the reload's load is in flight: the tracker is loading from the
  // reload's start, partway in, which is the load the restart must replace.
  expect(
    await getGlobalVal('syncPlayManager.sync.trackerPhase'),
    'the reload loading when the step is sent',
  ).toBe('loading');
  await syncPlay(member, 'NextItem', { PlaylistItemId: playingItemId });
  // Absorbed, the step owes no load and this count stays; the restart's load moves it.
  await waitFor('syncPlayManager.sync.loadCount', (v) => v > loadsBefore, {
    read: getGlobalVal,
    timeout: 30000,
    interval: 100,
    label: "the restart's load performed over the reload",
  });
  await waitFor('state', (s) => s === 'playing', {
    read: player(),
    timeout: 60000,
    label: 'playing after the restart',
  });
  await waitFor('position', (v) => typeof v === 'number' && v < 30 && v < positionBefore - 5, {
    read: player(),
    timeout: 30000,
    label: 'the item playing from its start',
  });
  expect(await groupSeeks(), "the restart's Ready was accepted: no corrective Seek").toBe(
    seeksBefore,
  );
  expect(await getGlobalVal('syncPlayManager.sync.playingItemId'), 'the same item').toBe(
    playingItemId,
  );
  expect(await getGlobalVal('syncPlayManager.following'), 'still following').toBe(true);
  await syncPlay(member, 'SetRepeatMode', { Mode: 'RepeatNone' });
  await waitFor('syncPlayManager.sync.repeatMode', (v) => v === 'RepeatNone', {
    read: getGlobalVal,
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
  const episodePlayer = readPlayer(episode.id);
  await syncPlay(member, 'SetNewQueue', {
    PlayingQueue: [episode.id],
    PlayingItemPosition: 0,
    StartPositionTicks: 0,
  });
  await waitFor('state', (s) => s === 'playing', {
    read: episodePlayer,
    timeout: 60000,
    label: "the group's episode playing after the group Unpause",
  });
  await waitFor('position', (v) => typeof v === 'number' && v > 8, {
    read: episodePlayer,
    timeout: 30000,
    label: 'the episode partway in',
  });
  const sourceBefore = String(await episodePlayer('mediaSourceId')).toLowerCase();
  const target = episode.sourceIds.find((id) => id.toLowerCase() !== sourceBefore);
  expect(target, 'a version other than the one playing').toBeTruthy();
  const positionBefore = await episodePlayer('position');
  const sessionBefore = await episodePlayer('PlaySessionId');
  const seeksBefore = await groupSeeks();
  const readiesBefore = await getGlobalVal('syncPlayManager.sync.readiesSent');
  await odc.setValue({ base: 'scene', keyPath: `#${episode.id}.mediaSourceId`, value: target });
  await waitFor('PlaySessionId', (v) => Boolean(v) && v !== sessionBefore, {
    read: episodePlayer,
    timeout: 30000,
    interval: 500,
    label: 'the other version loaded',
  });
  await waitFor('syncPlayManager.sync.readiesSent', (v) => v > readiesBefore, {
    read: getGlobalVal,
    timeout: 30000,
    label: "the switch's Ready sent",
  });
  await waitFor('syncPlayManager.groupState', (v) => v === 'Playing', {
    read: getGlobalVal,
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
  expect(await groupSeeks(), "the server accepted the switch's Ready: no corrective Seek").toBe(
    seeksBefore,
  );
  await expectInSync('this member in sync after the version switch');
});
