/**
 * A stress tool for the SyncPlay player tracker: it repeats one input that races the node's own
 * seek and counts how each round ends. It is skipped unless `RTA_STRESS_ROUNDS` is set, so a
 * normal `test:rta` run pays nothing for it.
 *
 * Run it (the group needs the server's push channel to the Roku, as `syncplay-controls.spec.js`):
 *   RTA_STRESS_ROUNDS=40 RTA_STRESS_CASE=scrub npm run test:rta -- syncplay-stress
 * `RTA_STRESS_CASE` picks the input, `scrub` by default:
 * - `scrub`: three Right presses, then OK on the trick-play bar;
 * - `double-ok`: the same, with a second OK 300 ms after the first;
 * - `replay-twice`: two Replay presses 300 ms apart;
 * - `member-seeks`: two Seeks from the other member 300 ms apart, to different targets;
 * - `late-seek`: a scrub whose Seek request is answered late (`RTA_STRESS_LATE_MS`, 5500 by
 *   default). The server gets the request at once, so the group's own Seek is not late.
 * - `seek-at-fallback`: a scrub whose Seek request is refused, so the bar closes by its own
 *   fallback seek 5 s after OK, and a Seek from the other member posted the moment that seek is
 *   seen in flight. A round also counts as `raced` (the group's Seek was taken while the fallback
 *   seek was in flight) or `missed`, and the node must end at the member's target.
 * - `mix`: a seeded order of many inputs (`RTA_STRESS_SEED`, 1 by default), with the member
 *   checked at rest with the group after each. Its steps and the rest check are in
 *   `../lib/soak-mix.js`, and `docs/dev/syncplay-soak.md` says how to read its record.
 *   `RTA_STRESS_STEPS=key-pause,member-unpause,scrub` runs exactly those mix steps in that order
 *   instead of the seeded pick (`RTA_STRESS_ROUNDS` is then the list's length, and not needed).
 *   Each name must be in `MIX_STEPS` and start in the state the step before it ended in, from a
 *   playing group, or the run fails before it starts.
 *   `RTA_STRESS_RECORD=<file>` names the mix record's path instead of the default
 *   `.device-runs/` file, so a wrapper (`npm run syncplay:soak`) knows where it is.
 *   With `RTA_TRANSCODE_VIDEO` set, the group's second item is that video in place of the
 *   second movie.
 *
 * One pass of a race proves little: a wedge that shows in one round of twenty is a real find, and
 * twenty clean rounds are not a pass. Count rounds, and read the summary line, not the verdict.
 * Each round ends in exactly one of:
 * - `ok`: the node plays and the group is Playing;
 * - `frozen`: at the end of the settle window the node is not playing and the group is not
 *   Playing (the node usually reads `buffering`). The round logs what it saw, then recovers with
 *   a seek to the node's own position. Any frozen round fails the test;
 * - `paused`: the group is Paused (a Pause that raced the input). It is reported, not failed. The
 *   round resumes the group with a member Unpause and waits for the OSD to close, so one Pause
 *   cannot count as many rounds (it once read as 28 of 40).
 */
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import { arrange, arrangeVideoSeek } from '../lib/arrange.js';
import { RTA_CONFIG } from '../config.js';
import { authenticate, authenticateForPush, commandChannelAvailable } from '../lib/jellyfin.js';
import { failRequests } from '../lib/failRequests.js';
import { home, videoPlayer } from '../lib/screens/index.js';
import {
  longMovieIds,
  newGroup,
  serverDeviceName,
  syncPlay,
  syncPlayManager,
  transcodeVideoId,
  uniqueGroupName,
} from '../lib/syncPlayFixture.js';
import { fieldIs, Key, press, see } from '../lib/verbs.js';
import {
  MIX_STEPS,
  atRest,
  nextStep,
  parseStepList,
  seededRandom,
  slowSummary,
  stuckSummary,
} from '../lib/soak-mix.js';

const CASE = process.env.RTA_STRESS_CASE || 'scrub';
// A chosen order for the mix case. The list is the whole run, so its length is the step count and
// `RTA_STRESS_ROUNDS` is not needed. A bad list throws here, before anything touches the device.
const STEP_LIST = process.env.RTA_STRESS_STEPS ? parseStepList(process.env.RTA_STRESS_STEPS) : null;
if (STEP_LIST && CASE !== 'mix') throw new Error('RTA_STRESS_STEPS needs RTA_STRESS_CASE=mix');
const ROUNDS = STEP_LIST ? STEP_LIST.length : Number(process.env.RTA_STRESS_ROUNDS || 0);
const LATE_MS = Number(process.env.RTA_STRESS_LATE_MS || 5500);
const SEED = Number(process.env.RTA_STRESS_SEED || 1);
const CASES = [
  'scrub',
  'double-ok',
  'replay-twice',
  'member-seeks',
  'late-seek',
  'seek-at-fallback',
  'mix',
];
const SCRUB_CASES = new Set(['scrub', 'double-ok', 'late-seek', 'lost-seek', 'seek-at-fallback']);
const REPLAY_CASES = new Set(['replay', 'replay-twice']);
// How long a mix step's end state must hold before the step counts as settled: three position
// notifications while playing, so a correction the resume's first readings start is seen.
const MIX_STABLE_MS = 1500;
// How often a mix step is sampled. Every sample is seven reads the app answers on its render
// thread, so `RTA_STRESS_POLL_MS` lets a run check that the sampling is not what it measures.
const MIX_POLL_MS = Number(process.env.RTA_STRESS_POLL_MS || 100);
const MIX_DWELL_PLAYING_MS = 5000;
const MIX_DWELL_PAUSED_MS = 3000;
const MIX_WINDOW_MS = 20000;
// A lost request is sent again only after its limit, and a lost Seek leaves the bar to its own
// fallback and this member to a catch-up.
const MIX_LOST_WINDOW_MS = 30000;
// A step that loads an item: the stream's start sets it, not the device.
const MIX_LOAD_WINDOW_MS = 90000;
const MIX_LOAD_STEPS = new Set(['item-step', 'halt-refollow']);
const MIX_RECOVER_WINDOW_MS = 90000;
const LOCALE = RTA_CONFIG.languages[0];
// `npm run syncplay:probe` finds the group by this text, the start of its name.
const GROUP_NAME = uniqueGroupName('RTA stress party');
const GAP_MS = 300;
const COMMAND_WINDOW_MS = 4000;
const SETTLE_WINDOW_MS = 12000;
// The bar's fallback seek starts 5 s after OK (`groupSeekFallbackTimer`): how long a
// `seek-at-fallback` round waits to see it and then the group's Seek.
const FALLBACK_WINDOW_MS = 12000;
const SEEK_IN_FLIGHT = new Set(['seeking', 'landing']);
// How far ahead the member's Seek of `seek-at-fallback` goes, and how far from it the node may
// end: the fallback seek lands where the scrub began, well outside that.
const RACE_SEEK_AHEAD_SECONDS = 30;
const RACE_TARGET_SLACK_SECONDS = 5;
// Far enough in that the next round's targets stay inside the film, and early enough that a
// Replay has room to go back.
const FAR_IN_SECONDS = 450;
const RESET_SECONDS = 60;
const REPLAY_FLOOR_SECONDS = 60;
const MID_FILM_SECONDS = 200;
const ticksAt = (seconds) => Math.round(seconds * 10_000_000);

let session;
let member;
let pushAvailable;
let seedStarted = false;
let heroId;
// The mix's second item, and the item the player node is stamped with now: an item step moves it.
let nextId;
let playingId;

const player = () => (field) => videoPlayer.itemField(playingId, field);
const playerState = () => player()('state');
const playerPosition = () => player()('position');
const osdVisible = () => player()('#osd.visible');
const barVisible = () => player()('trickPlayBar.visible');
// The viewer's own paths into the player and the gear, as `syncplay-controls.spec.js` drives them.
const playerCall = (command) => videoPlayer.transport(playingId, command, { timeout: 10000 });
const pickTimeOffset = (ms) =>
  arrange(`#${playingId}.#osd.syncPlayPick`, { kind: 'timeOffset', value: ms }, { from: 'scene' });
const resetTimeOffset = () =>
  arrange('user.settings.playbackSyncPlayTimeOffsetMs', 0, { from: 'global' });
// The offsets a pick step walks through, each far enough from the last to start a correction.
const OFFSET_PICKS_MS = [300, 0, -300, 0];
let offsetPicks = 0;
const lastEmitted = () => syncPlayManager.read('sync.lastCommand.emittedAtMs');
const groupState = () => syncPlayManager.read('groupState');
/** The gap between the two inputs of a pair is the race being exercised. */
const gap = () => sleep(GAP_MS);

// The result is printed and kept in a file in the gitignored `.device-runs/` folder, named for the
// case, so it outlives the terminal. The path is printed.
const outFile = path.join(process.cwd(), '.device-runs', `syncplay-stress-${CASE}.log`);
const note = (line) => {
  console.log(line);
  fs.appendFileSync(outFile, `${line}\n`);
};

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};

/** Brings the position back to a range the step can act in; true when it had to seek. */
async function resetPosition(before, name = CASE) {
  let target = null;
  if (before > FAR_IN_SECONDS) target = RESET_SECONDS;
  else if (REPLAY_CASES.has(name) && before < REPLAY_FLOOR_SECONDS) target = MID_FILM_SECONDS;
  if (target === null) return false;
  await syncPlay(member, 'Seek', { PositionTicks: ticksAt(target) });
  await see(
    videoPlayer.positionIs(playingId, (v) => typeof v === 'number' && Math.abs(v - target) < 20),
    {
      timeout: 30000,
      label: 'the position reset by the member Seek',
    },
  );
  await see(videoPlayer.playing(playingId), {
    timeout: 30000,
    label: 'playing again after the position reset',
  });
  await see(
    fieldIs('syncPlayManager.groupState', (s) => s === 'Playing', { from: 'global' }),
    {
      timeout: 30000,
      label: 'the group playing after the position reset',
    },
  );
  return true;
}

/**
 * Drives one input. Returns the time of the OK press for the scrub cases, else null.
 * @param {number} before the node's position, in seconds
 * @param {string} name the case, or the mix step
 */
async function act(before, name = CASE) {
  if (SCRUB_CASES.has(name)) {
    await videoPlayer.openScrub(playingId);
    if (name === 'late-seek') {
      await failRequests([{ prefix: 'syncPlaySeek', kind: 'slow', ms: LATE_MS, times: 1 }]);
    }
    // The server refuses the Seek once, so no group command comes back and the bar closes by its
    // own fallback, as in `syncplay-controls.spec.js`.
    if (name === 'lost-seek' || name === 'seek-at-fallback') {
      await failRequests([{ prefix: 'syncPlaySeek', kind: 'http', status: 403, times: 1 }]);
    }
    return videoPlayer.submitScrub({ repeatAfterMs: name === 'double-ok' ? GAP_MS : undefined });
  }
  if (name === 'replay-twice') {
    await videoPlayer.replayTwice(GAP_MS);
  } else if (name === 'member-seeks') {
    await syncPlay(member, 'Seek', { PositionTicks: ticksAt(before + 30) });
    await gap();
    await syncPlay(member, 'Seek', { PositionTicks: ticksAt(before + 60) });
  } else if (name === 'member-seek' || name === 'member-seek-paused' || name === 'lost-ready') {
    // The Ready this member owes after the group's Seek gets no answer once: the group waits on
    // it until it is sent again.
    if (name === 'lost-ready') {
      await failRequests([{ prefix: 'syncPlayReady', kind: 'timeout', times: 1 }]);
    }
    await syncPlay(member, 'Seek', { PositionTicks: ticksAt(before + 30) });
  } else if (name === 'member-pause') {
    await syncPlay(member, 'Pause');
  } else if (name === 'member-unpause') {
    await syncPlay(member, 'Unpause');
  } else if (name === 'key-pause' || name === 'key-resume') {
    await videoPlayer.togglePlayback();
  } else if (name === 'replay') {
    await videoPlayer.replay();
  } else if (name === 'offset-pick') {
    await pickTimeOffset(OFFSET_PICKS_MS[offsetPicks++ % OFFSET_PICKS_MS.length]);
  } else if (name === 'item-step') {
    await stepItem();
  } else if (name === 'halt-refollow') {
    await haltAndFollowAgain();
  }
  // The dwell steps drive nothing.
  return null;
}

/**
 * The race of `seek-at-fallback`. Samples the manager until the bar's fallback seek is in flight
 * (the tracker is seeking with the bar still up, and no group Seek has come), posts the member's
 * Seek at once, and samples on until the manager has taken it. The round raced when the sample
 * before that one still showed a seek in flight. Not a `waitFor`: a window that ends is a round
 * to count as missed.
 * @param {number} okAt the time of the OK press
 * @param {number} targetSeconds where the member's Seek goes
 * @param {number} seeksBefore the manager's count of group Seeks before the round
 */
async function raceFallback(okAt, targetSeconds, seeksBefore) {
  let sentAt = null;
  let posting = null;
  let priorPhase = null;
  while (Date.now() - okAt < FALLBACK_WINDOW_MS) {
    const [sync, bar] = await Promise.all([syncPlayManager.read('sync'), barVisible()]);
    // ODC lowercases a whole record's keys.
    const phase = sync?.trackerphase;
    if (typeof sync?.groupseeks === 'number' && sync.groupseeks > seeksBefore) {
      const postError = await posting;
      return {
        raced: sentAt !== null && !postError && SEEK_IN_FLIGHT.has(priorPhase),
        sentAt,
        takenAt: Date.now() - okAt,
        postError,
      };
    }
    if (sentAt === null && phase === 'seeking' && bar === true) {
      sentAt = Date.now() - okAt;
      posting = syncPlay(member, 'Seek', { PositionTicks: ticksAt(targetSeconds) }).then(
        () => null,
        (err) => err.message,
      );
    }
    priorPhase = phase;
  }
  return { raced: false, sentAt, takenAt: null, postError: await posting };
}

/** Samples until the bar closes: ms after OK, or null if it is still up when the cap passes. */
async function barClosedAfter(okAt) {
  while (Date.now() - okAt < SETTLE_WINDOW_MS) {
    if ((await barVisible()) === false) return Date.now() - okAt;
    await sleep(50);
  }
  return null;
}

/**
 * Waits for the group's answer, then for the node and the group to play, and classifies the
 * round. Not a `waitFor`: it has three outcomes, and the window ending is a result, not an error.
 */
async function settle(lastCmd) {
  const commandWindow = (CASE === 'late-seek' ? LATE_MS : 0) + COMMAND_WINDOW_MS;
  const sent = Date.now();
  while (Date.now() - sent < commandWindow && (await lastEmitted()) === lastCmd) await sleep(100);
  const answered = (await lastEmitted()) !== lastCmd;
  const start = Date.now();
  let state = '';
  let group = '';
  while (Date.now() - start < SETTLE_WINDOW_MS) {
    state = (await playerState()) ?? '';
    group = (await groupState()) ?? '';
    if (state === 'playing' && group === 'Playing')
      return { outcome: 'ok', answered, state, group };
    await sleep(300);
  }
  return { outcome: group === 'Paused' ? 'paused' : 'frozen', answered, state, group };
}

async function recoverFrozen(round, seen) {
  const position = await playerPosition();
  const phase = await syncPlayManager.read('sync.trackerPhase').catch(() => '?');
  const buffering = await player()('bufferingStatus');
  note(
    `round ${round} frozen: state=${seen.state} group=${seen.group} phase=${phase} ` +
      `position=${position} bufferingStatus=${JSON.stringify(buffering)}`,
  );
  await arrangeVideoSeek(heroId, position);
  await see(videoPlayer.playing(playingId), {
    timeout: 20000,
    label: 'the node playing after the seek to its own position',
  }).catch(() => note(`round ${round}: the node did not recover`));
}

async function resumePaused() {
  await syncPlay(member, 'Unpause');
  await see(videoPlayer.playing(playingId), {
    timeout: 20000,
    label: "the node playing on the member's Unpause",
  });
  await see(videoPlayer.osdIs(playingId, false), {
    timeout: 15000,
    label: 'the OSD closed before the next round',
  });
}

/**
 * The id the player node carries for the group's playing item: the movie at that place in the
 * playlist this run queued. `sync.playingItemId` cannot say, since it is the playlist entry's id,
 * not the movie's.
 */
const nodeIdAt = (playingItemIndex) => [heroId, nextId][playingItemIndex];

/**
 * Steps the group to its other item from the player, and follows the player node to it. A step
 * that does not arrive is left for the settle window to count, so the waits here do not throw.
 */
async function stepItem() {
  const from = await syncPlayManager.read('sync.playingItemId');
  const index = await syncPlayManager.read('sync.playingItemIndex');
  expect(from, 'the earlier group playlist entry was read').toBeTruthy();
  expect([0, 1], 'the earlier group playlist index was read').toContain(index);
  await playerCall(index === 0 ? 'next' : 'previous');
  const hasMoved = await see(
    fieldIs('syncPlayManager.sync.playingItemId', (v) => Boolean(v) && v !== from, {
      from: 'global',
    }),
    { timeout: 20000, label: "the group's playing item moved by the step" },
  ).then(
    () => true,
    () => false,
  );
  if (hasMoved) playingId = nodeIdAt(index === 0 ? 1 : 0);
}

/**
 * Back halts this member with the player closed; it then follows again by the function the
 * menu's Resume with Group calls. Back closes an open OSD first, so the press waits for it to be
 * down. As in `stepItem`, a wait that fails leaves the outcome to the settle window.
 */
async function haltAndFollowAgain() {
  const isDown = await see(videoPlayer.osdIs(playingId, false), {
    timeout: 15000,
    label: 'the OSD down before Back, so Back reaches the player',
  }).then(
    () => true,
    () => false,
  );
  if (!isDown) return;
  const hasHalted = await press(Key.Back, {
    causes: fieldIs('syncPlayManager.following', (v) => v === false, { from: 'global' }),
    timeout: 15000,
    label: 'this member halted by Back',
  }).then(
    () => true,
    () => false,
  );
  if (hasHalted) await syncPlayManager.resumeFollowing();
}

/** One reading of everything a mix step is judged on. ODC lowercases a whole record's keys. */
async function snapshot() {
  const [state, position, osd, bar, group, following, sync] = await Promise.all([
    playerState(),
    playerPosition(),
    osdVisible(),
    barVisible(),
    groupState(),
    syncPlayManager.read('following'),
    syncPlayManager.read('sync'),
  ]);
  return {
    at: Date.now(),
    state,
    position,
    osd,
    bar,
    group,
    following,
    drift: sync?.playbackdiffms,
    correcting: sync?.correctioninflight,
    phase: sync?.trackerphase,
    corrections: sync?.correctionsdone,
    groupSeeks: sync?.groupseeks,
    readies: sync?.readiessent,
    unreachable: sync?.unreachablenotices,
    stuck: sync?.stuckseeks,
    slow: sync?.slowseeks,
    pauseLandedMs: sync?.pauselandedms,
    resumeLagMs: sync?.resumelagms,
    resumeLagSampleMs: sync?.resumelagsamplems,
    resumeLagKind: sync?.resumelagkind,
    resumeLagKept: sync?.resumelagkept,
    resumeLagDropped: sync?.resumelagdropped,
    loads: sync?.loadcount,
    itemIndex: sync?.playingitemindex,
    itemId: sync?.playingitemid,
    readAs: playingId,
    offsetMs: sync?.extraoffsetms,
  };
}

/**
 * Samples until the member has been at rest in `expected` for `stableMs`, or the window ends.
 * Not a `waitFor`: the window ending is a result to count (`frozen`), and the samples on the way
 * are the measurement (how long the node was not playing, every drift reading).
 */
async function settleMix(expected, startedAt, windowMs, stableMs = MIX_STABLE_MS) {
  const drifts = [];
  // Every reading of the window, kept only for a frozen step: a rare fault has to be read from
  // the run that caught it.
  const trail = [];
  let notPlayingMs = 0;
  let restSince = null;
  let last = null;
  let s = null;
  while (Date.now() - startedAt < windowMs) {
    s = await snapshot();
    if (last && last.state !== 'playing') notPlayingMs += s.at - last.at;
    if (typeof s.drift === 'number') drifts.push([s.at - startedAt, s.drift]);
    trail.push({ ...s, at: s.at - startedAt });
    if (atRest(s, expected)) {
      restSince ??= s.at;
      if (s.at - restSince >= stableMs) {
        return { outcome: 'ok', settleMs: restSince - startedAt, notPlayingMs, drifts, end: s };
      }
    } else {
      restSince = null;
    }
    last = s;
    await sleep(MIX_POLL_MS);
  }
  return { outcome: 'frozen', settleMs: null, notPlayingMs, drifts, end: s, trail };
}

/** Puts a frozen mix run back to a playing group in step; false when that does not settle. */
async function recoverMix() {
  await failRequests([]).catch(() => {});
  if ((await syncPlayManager.read('following')) === false) {
    await syncPlayManager.resumeFollowing().catch(() => {});
  }
  playingId = nodeIdAt(await syncPlayManager.read('sync.playingItemIndex')) ?? playingId;
  if ((await groupState()) !== 'Playing') await syncPlay(member, 'Unpause').catch(() => {});
  await syncPlay(member, 'Seek', { PositionTicks: ticksAt(RESET_SECONDS) }).catch(() => {});
  return (await settleMix('playing', Date.now(), MIX_RECOVER_WINDOW_MS)).outcome === 'ok';
}

describe.skipIf(ROUNDS <= 0)('SyncPlay stress', () => {
  beforeAll(async () => {
    session = await authenticateForPush(RTA_CONFIG.server, serverDeviceName);
    pushAvailable = await commandChannelAvailable(session);
    if (!pushAvailable) return;
    member = await authenticate(RTA_CONFIG.server, { role: 'member' });
    // Ten minutes or more, found by order, never by name: the cases move 60 s ahead.
    [heroId, nextId] = await longMovieIds(session);
    // A server with a film built to transcode names it: the second item then takes that path.
    nextId = (await transcodeVideoId(session)) || nextId;
    expect(heroId, 'a movie of ten minutes or more to play').toBeTruthy();
    playingId = heroId;
    await syncPlay(member, 'Leave').catch(() => {});
    seedStarted = true;
    await home.arrive({ session, locale: LOCALE, label: 'syncplay-stress' });

    const { GroupId: groupId } = await newGroup(member, GROUP_NAME);
    await syncPlay(member, 'SetIgnoreWait', { IgnoreWait: true });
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
    await see(videoPlayer.playing(playingId), {
      timeout: 30000,
      label: 'the node playing',
    });
  }, 240000);

  afterAll(async () => {
    let closeError;
    if (seedStarted) {
      await failRequests([]).catch(() => {});
      await resetTimeOffset().catch(() => {});
      await videoPlayer.stop().catch(() => {});
      // Kept to throw after the group is left, so a failed close still cleans up the rest.
      closeError = await videoPlayer.closeAfterBack(playingId).then(
        () => null,
        (err) => err,
      );
      await syncPlayManager.leave().catch(() => {});
    }
    if (member) await syncPlay(member, 'Leave').catch(() => {});
    if (closeError) {
      console.error(`[STRESS] ${closeError.message}`);
      throw closeError;
    }
  });

  it.skipIf(CASE === 'mix')(
    `repeats ${CASE} and no round freezes the node`,
    async (testCtx) => {
      if (!pushAvailable)
        testCtx.skip(
          'the server has no command channel to this Roku (https without the companion plugin)',
        );
      expect(CASES, 'RTA_STRESS_CASE names a case').toContain(CASE);
      const counts = { ok: 0, frozen: 0, paused: 0 };
      // `seek-at-fallback` only: rounds that raced, and rounds that ended away from the target.
      const race = { raced: 0, missed: 0, offTarget: 0 };
      const isRace = CASE === 'seek-at-fallback';
      const barMs = [];
      let summary;
      fs.mkdirSync(path.dirname(outFile), { recursive: true });
      fs.writeFileSync(outFile, '');
      console.log(`[STRESS] writing ${outFile}`);
      try {
        for (let round = 0; round < ROUNDS; round++) {
          const before = (await playerPosition()) ?? 0;
          await resetPosition(before);
          const start = (await playerPosition()) ?? before;
          const lastCmd = await lastEmitted();
          const seeksBefore = isRace ? await syncPlayManager.read('sync.groupSeeks') : null;
          const okAt = await act(start);
          const target = start + RACE_SEEK_AHEAD_SECONDS;
          const raced = isRace ? await raceFallback(okAt, target, seeksBefore) : null;
          if (okAt !== null) {
            const closed = await barClosedAfter(okAt);
            if (closed !== null) barMs.push(closed);
          }
          const result = await settle(lastCmd);
          counts[result.outcome]++;
          let raceNote = '';
          if (raced) {
            race[raced.raced ? 'raced' : 'missed']++;
            // The group waits for this member's Ready, so the node is at the target or a little
            // past it by now. A node the fallback seek left alone is 30 s short.
            const position = (await playerPosition()) ?? -1;
            const elapsed = (Date.now() - okAt) / 1000;
            const isOnTarget =
              position >= target - RACE_TARGET_SLACK_SECONDS &&
              position <= target + elapsed + RACE_TARGET_SLACK_SECONDS;
            if (result.outcome === 'ok' && !isOnTarget) race.offTarget++;
            raceNote =
              ` ${raced.raced ? 'raced' : 'missed'} sent=${raced.sentAt}ms taken=${raced.takenAt}ms` +
              ` position=${position} target=${target.toFixed(1)}${isOnTarget ? '' : ' (off target)'}` +
              `${raced.postError ? ` (the member's Seek failed: ${raced.postError})` : ''}`;
          }
          note(
            `round ${round} ${CASE} ${result.outcome} state=${result.state} group=${result.group}` +
              `${result.answered ? '' : ' (no group command came)'}${raceNote}`,
          );
          if (result.outcome === 'frozen') await recoverFrozen(round, result);
          if (result.outcome === 'paused') await resumePaused();
        }
      } finally {
        await failRequests([]).catch(() => {});
        const bar = barMs.length
          ? ` bar min=${Math.min(...barMs)}ms median=${median(barMs)}ms max=${Math.max(...barMs)}ms`
          : '';
        summary =
          `SUMMARY case=${CASE} rounds=${ROUNDS} ok=${counts.ok} frozen=${counts.frozen} ` +
          `paused=${counts.paused}${bar}` +
          `${isRace ? ` raced=${race.raced} missed=${race.missed} offTarget=${race.offTarget}` : ''}`;
        note(summary);
      }
      // A run that counted no rounds is a finding, not a pass.
      expect(counts.ok + counts.frozen + counts.paused, summary).toBe(ROUNDS);
      expect(counts.frozen, summary).toBe(0);
      // A round that did not race tested nothing, and one that ended off the target lost the
      // group's Seek.
      expect(race.missed, summary).toBe(0);
      expect(race.offTarget, summary).toBe(0);
    },
    ROUNDS * 90000 + 60000,
  );

  it.skipIf(CASE !== 'mix')(
    `mixes ${ROUNDS} seeded steps (seed ${SEED}) and the member is at rest with the group after each`,
    async (testCtx) => {
      if (!pushAvailable)
        testCtx.skip(
          'the server has no command channel to this Roku (https without the companion plugin)',
        );
      // Every record names the engine, as the records did while the old engine ran as the soak's
      // control: the saved records and their readers key on it.
      const engine = 'comparison';
      // Named for its start time too: a second run of one seed must never replace the first's
      // record.
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const file =
        process.env.RTA_STRESS_RECORD ||
        path.join(
          process.cwd(),
          '.device-runs',
          `syncplay-stress-mix-seed${SEED}-${engine}-${stamp}.jsonl`,
        );
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, '');
      console.log(`[STRESS] writing ${file}`);
      const record = (entry) => fs.appendFileSync(file, `${JSON.stringify(entry)}\n`);
      const random = seededRandom(SEED);
      const counts = { ok: 0, frozen: 0, error: 0 };
      const frozenSteps = [];
      const stuckSteps = [];
      const slowSteps = [];
      const errorSteps = [];
      let state = 'playing';
      let summary;
      let hasStopped = false;

      /** Runs one step from where the member rests now, records it, and returns its outcome. */
      const runStep = async (index, name, expected, windowMs, stableMs, drive) => {
        const before = await snapshot();
        const startedAt = Date.now();
        await drive(before);
        const result = await settleMix(expected, startedAt, windowMs, stableMs);
        const end = result.end ?? {};
        // No step of the mix fails a request three times, so none may tell the viewer the group
        // cannot be reached: a notice here is a request whose result never counted.
        const toldUnreachable = (end.unreachable ?? 0) - (before.unreachable ?? 0);
        if (toldUnreachable > 0) result.outcome = 'frozen';
        // Counted, never failed: a seek stuck at a full buffer is Roku's player, and the app's
        // recovery can free it before the window closes.
        const stuckSeeks = (end.stuck ?? 0) - (before.stuck ?? 0);
        if (stuckSeeks > 0) stuckSteps.push({ label: `${index}:${name}`, count: stuckSeeks });
        // Counted, never failed: a seek that outlasted its budget is told to the group as a stall,
        // which is the app doing its job on a slow seek.
        const slowSeeks = (end.slow ?? 0) - (before.slow ?? 0);
        if (slowSeeks > 0) slowSteps.push({ label: `${index}:${name}`, count: slowSeeks });
        record({
          index,
          step: name,
          from: state,
          to: expected,
          engine,
          outcome: result.outcome,
          settleMs: result.settleMs,
          notPlayingMs: result.notPlayingMs,
          corrections: (end.corrections ?? 0) - (before.corrections ?? 0),
          groupSeeks: (end.groupSeeks ?? 0) - (before.groupSeeks ?? 0),
          readies: (end.readies ?? 0) - (before.readies ?? 0),
          toldUnreachable,
          stuckSeeks,
          slowSeeks,
          loads: (end.loads ?? 0) - (before.loads ?? 0),
          positionBefore: before.position,
          end,
          drifts: result.drifts,
          trail: result.trail,
          // On a frozen step, what each queued item's player node answers: a reader pointed at
          // the wrong node looks the same as a player that is gone.
          nodes:
            result.outcome === 'frozen'
              ? {
                  heroId,
                  nextId,
                  heroState: await videoPlayer.itemField(heroId, 'state'),
                  nextState: await videoPlayer.itemField(nextId, 'state'),
                }
              : undefined,
        });
        return result.outcome;
      };

      try {
        // The item steps need a second item in the group's playlist.
        expect(nextId, 'a second movie of ten minutes or more to queue').toBeTruthy();
        await syncPlay(member, 'Queue', { ItemIds: [nextId], Mode: 'Queue' });
        await see(
          fieldIs('syncPlayManager.sync.playlistCount', (v) => v === 2, { from: 'global' }),
          {
            timeout: 15000,
            label: "the second movie in the group's playlist",
          },
        );
        // The run starts from a member at rest, or its first step measures the start.
        expect(
          (await settleMix('playing', Date.now(), MIX_RECOVER_WINDOW_MS)).outcome,
          'the member at rest with the group before the first step',
        ).toBe('ok');
        for (let index = 0; index < ROUNDS && !hasStopped; index++) {
          const name = STEP_LIST ? STEP_LIST[index] : nextStep(random, state);
          const expected = MIX_STEPS[name].to;
          let outcome;
          // A throw inside a step (a wait that times out in `act`, `openTrickPlayBar`, `stepItem` and so
          // on) is this step's result, not the run's: it is recorded as `error`, the member is
          // recovered as after a frozen step, and the run goes on to the next step.
          try {
            if (STEP_LIST && MIX_STEPS[name].from !== state) {
              throw new Error(
                `step ${name} starts from ${MIX_STEPS[name].from}, but the group is ${state} ` +
                  'after the recovery of the step before it',
              );
            }
            if (state === 'playing') {
              const position = (await playerPosition()) ?? 0;
              if (await resetPosition(position, name)) {
                const reset = await runStep(
                  index,
                  'reset',
                  'playing',
                  MIX_WINDOW_MS,
                  MIX_STABLE_MS,
                  async () => {},
                );
                if (reset !== 'ok') frozenSteps.push(`${index}:reset`);
              }
            }
            let windowMs = MIX_WINDOW_MS;
            if (name === 'late-seek') windowMs += LATE_MS;
            if (name === 'lost-seek' || name === 'lost-ready') windowMs = MIX_LOST_WINDOW_MS;
            if (MIX_LOAD_STEPS.has(name)) windowMs = MIX_LOAD_WINDOW_MS;
            let stableMs = MIX_STABLE_MS;
            if (name === 'dwell-playing') stableMs = MIX_DWELL_PLAYING_MS;
            if (name === 'dwell-paused') stableMs = MIX_DWELL_PAUSED_MS;
            outcome = await runStep(index, name, expected, windowMs, stableMs, (before) =>
              act(before.position ?? 0, name),
            );
            await failRequests([]);
          } catch (error) {
            outcome = 'error';
            const message = error instanceof Error ? error.message : String(error);
            console.log(`[STRESS] step ${index} ${name} threw: ${message}`);
            record({
              index,
              step: name,
              from: state,
              to: expected,
              engine,
              outcome,
              error: message,
            });
            await failRequests([]).catch(() => {});
          }
          counts[outcome]++;
          state = expected;
          if (outcome === 'error') errorSteps.push(`${index}:${name}`);
          if (outcome === 'frozen') frozenSteps.push(`${index}:${name}`);
          if (outcome === 'frozen' || outcome === 'error') {
            state = 'playing';
            hasStopped = !(await recoverMix());
          }
        }
      } finally {
        await failRequests([]).catch(() => {});
        summary =
          `SUMMARY case=mix seed=${SEED} engine=${engine} steps=${ROUNDS} ok=${counts.ok} ` +
          `frozen=${counts.frozen}${frozenSteps.length ? ` at ${frozenSteps.join(' ')}` : ''} ` +
          `error=${counts.error}${errorSteps.length ? ` at ${errorSteps.join(' ')}` : ''} ` +
          `${stuckSummary(stuckSteps)} ${slowSummary(slowSteps)}` +
          `${hasStopped ? ' (stopped: the member did not recover)' : ''}`;
        console.log(summary);
        record({ summary });
      }
      // A run that counted no steps is a finding, not a pass.
      expect(counts.ok + counts.frozen + counts.error, summary).toBe(ROUNDS);
      expect(frozenSteps, summary).toEqual([]);
      expect(errorSteps, summary).toEqual([]);
    },
    // A step that waits longer than this allows (a long dwell) adds its wait here, or Vitest ends
    // the run partway.
    ROUNDS * 90000 + 120000,
  );
});
