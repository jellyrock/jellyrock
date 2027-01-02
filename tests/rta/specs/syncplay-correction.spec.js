/**
 * After a resume a member off the group's position corrects itself (phase F of the SyncPlay
 * project):
 * - a member ahead of the group holds where it is and lands in step;
 * - a member behind it seeks past the group, holds and lands in step;
 * - a member's own stall recovery keeps its place, since the group waited for it;
 * - a start the server dates past the longest wait of a member ahead is waited for;
 * - the viewer's Pause during a correction's seek or hold pauses the group and stays paused;
 * - another member's Pause during a hold brings up the OSD;
 * - a resume that seeks reports no stall to the group;
 * - a member out of step past the limit tells the viewer once, and one inside it says nothing;
 * - a correction whose seek would run off the item is skipped, so the player does not jump back;
 * - the drift reads unknown once a group command or a leave has made it meaningless;
 * - a group Pause, a group Seek and a group Unpause that never reach this member are found again:
 *   the member asks where the group is and ends in step.
 * The **SyncPlay Time Offset** setting makes the drift on demand: the offset moves this member's
 * clock, so a node that started early under an offset reads ahead once the offset goes back to 0,
 * and an offset raised once the node plays reads behind. Nothing else on a local server drifts past
 * the threshold every time. A second member of the same account, over REST, drives the group and
 * ignores the wait, as in `syncplay-controls.spec.js`. The suite skips on a server with no push
 * channel to the Roku (https without the companion plugin).
 */
import { afterAll, afterEach, beforeAll, it, expect } from 'vitest';
import { arrange } from '../lib/arrange.js';
import { RTA_CONFIG } from '../config.js';
import { authenticate, authenticateForPush, commandChannelAvailable } from '../lib/jellyfin.js';
import { home, syncPlayMenu, videoPlayer } from '../lib/screens/index.js';
import {
  inboxGapCount,
  longMovieIds,
  newGroup,
  seekBudget,
  serverDeviceName,
  syncPlay,
  syncPlayManager,
  uniqueGroupName,
} from '../lib/syncPlayFixture.js';
import { fieldFrom, fieldIs, Key, press, see, toast } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];
const GROUP_NAME = uniqueGroupName('RTA correction party');
// `syncPlayPlayback.SETTLE_CORRECTION_MS`, the bar for a member ahead, and `SKIP_TO_SYNC_MIN_MS`,
// the bar for a member behind: past them the manager corrects.
const THRESHOLD_MS = 150;
const BEHIND_THRESHOLD_MS = 400;
// Under one notification interval, so the second of the two readings the check counts always
// falls after the Unpause's `When` on the clock the offset no longer moves.
const AHEAD_OFFSET_MS = 400;
// Well past the threshold, since a resume can start a few hundred ms ahead on its own.
const BEHIND_OFFSET_MS = 1000;
// Past the Unpause's own lead by more than `SKIP_TO_SYNC_MIN_MS`, so every resume seeks. The lead
// can reach most of a second, which is why `BEHIND_OFFSET_MS` does not always do it.
const RESUME_SEEKS_OFFSET_MS = 2000;
// Pause and unpause rounds in a row. Before the pause position was reckoned, each round left this
// member 50 to 115 ms further ahead, so a hold correction ran by the second or third (Stick 4K,
// 2026-11-10).
const PAUSE_ROUNDS = 5;
// Where the drift must sit after those rounds: inside the hold's bar with room to spare. Twelve
// such rounds settled within 13 ms on a remote member's pause (same device and date).
const PAUSE_ROUND_DRIFT_MS = 100;
// The server dates a start twice the highest ping a member reported ahead. This one dates it 10 s
// ahead, past `aheadWaitMaxMs` in `syncPlayConverge.defaultPolicy()` (6 s).
const SLOW_LINK_PING_MS = 5000;
// What the server counts for a member that never reported a ping (`Group.DefaultPing`).
const SERVER_DEFAULT_PING_MS = 500;

let session;
let member;
let pushAvailable;
let seedStarted = false;
let heroId;

const setOffset = (value) =>
  arrange('user.settings.playbackSyncPlayTimeOffsetMs', value, { from: 'global' });
const playerState = () => videoPlayer.itemField(heroId, 'state');
const playerPosition = () => videoPlayer.itemField(heroId, 'position');
const waitLastCommand = (name) =>
  see(
    fieldIs('syncPlayManager.sync.lastCommand.command', (v) => v === name, { from: 'global' }),
    {
      timeout: 15000,
      label: `the group's ${name} at this member`,
    },
  );
const waitDriftInside = () =>
  see(
    fieldIs(
      'syncPlayManager.sync.playbackDiffMs',
      (v) => typeof v === 'number' && v >= -THRESHOLD_MS && v <= BEHIND_THRESHOLD_MS,
      { from: 'global' },
    ),
    {
      timeout: 20000,
      label: "this member's drift from the group inside the correction thresholds",
    },
  );
const osdVisible = () => videoPlayer.itemField(heroId, '#osd.visible');
const waitGroup = (state) =>
  see(
    fieldIs('syncPlayManager.groupState', (s) => s === state, { from: 'global' }),
    {
      timeout: 15000,
      label: `the group ${state}`,
    },
  );
const waitPaused = () =>
  see(videoPlayer.paused(heroId), {
    timeout: 10000,
    label: "the node paused on the group's pause",
  });
const waitPlaying = () =>
  see(videoPlayer.playing(heroId), {
    timeout: 15000,
    label: 'the node playing',
  });
/** The player's phase once a correction's seek is out, or undefined if none went out. */
async function correctionSeekOut() {
  const t0 = Date.now();
  while (Date.now() - t0 < 5000) {
    const phase = await syncPlayManager.read('sync.trackerPhase');
    if (phase === 'seeking' || phase === 'landing') return phase;
  }
  return undefined;
}
const slowSeeks = async () => {
  const count = await syncPlayManager.read('sync.slowSeeks');
  expect(typeof count, 'the slow-seek count was read').toBe('number');
  return count;
};
// `m.global.rtaSyncPlaySeekBudgetMs` (RTA builds only): the member's next seek of its own gets this
// landing budget, once. Far under any real seek, so that seek outlasts it. Lowering the app's own
// `SEEK_SETTLE_MS` is no substitute: it shortens the budget of the group's seeks, and a catch-up
// takes its lead as its budget instead.
const SHORT_SEEK_BUDGET_MS = 200;
const armSlowSeek = () =>
  arrange('rtaSyncPlaySeekBudgetMs', SHORT_SEEK_BUDGET_MS, { from: 'global' });
// `m.global.rtaSyncPlayOutOfStepLimitMs` (RTA builds only): how long this member may be out of step
// before the viewer is told. Over the wait for an ordinary resume's first reading, which counts as out
// of step, and under a forced correction, which lands a lead of 3 s ahead and waits for the group.
const SHORT_OUT_OF_STEP_LIMIT_MS = 1500;
const outOfStepNotices = async () => {
  const count = await syncPlayManager.read('sync.outOfStepNotices');
  expect(typeof count, 'the out of step notice count was read').toBe('number');
  return count;
};
// `m.global.rtaSyncPlayDropCommand` (RTA builds only): the manager loses the next group command of
// this kind, once, and sets the field back to ''. Without `rtaSyncPlayDropAsGap` the command arrives
// and is not applied, as when the server's push never reached this member: only the state update
// behind it shows the loss. With it the command's entry leaves the inbox, which then skips a number,
// as when a frame is lost between the receiver and the manager.
async function loseNext(command, { asGap = false } = {}) {
  await arrange('rtaSyncPlayDropAsGap', asGap, { from: 'global' });
  await arrange('rtaSyncPlayDropCommand', command, { from: 'global' });
}
const waitLost = (command) =>
  see(
    fieldIs('rtaSyncPlayDropCommand', (v) => v === '', { from: 'global' }),
    { timeout: 15000, label: `the group's ${command} lost at this member` },
  );
// `m.global.rtaSyncPlayInboxGaps` (RTA builds only): how often the manager found a skipped number.
const inboxGaps = async () => {
  const count = await inboxGapCount();
  expect(typeof count, 'the count of inbox gaps was read').toBe('number');
  return count;
};
// Under the server's own limit on a wait (30 s from 12.1, `DefaultGroupWaitTimeout`): a group that
// plays again only at that limit was freed by the server, not by this member's ask.
const ASK_ANSWERED_WITHIN_MS = 15000;
const readiesSent = async () => {
  const count = await syncPlayManager.read('sync.readiesSent');
  expect(typeof count, 'the count of Ready reports was read').toBe('number');
  return count;
};
const commandAfter = (name, before, timeout = 30000) =>
  see(
    fieldIs(
      'syncPlayManager.sync.lastCommand',
      (c) => c?.command === name && typeof c.emittedatms === 'number' && c.emittedatms > before,
      { from: 'global' },
    ),
    { timeout, label: `the group's ${name}, sent again, at this member` },
  );
// The slow seeks a landed group Seek has answered (`landGroupSeek`). The count starts at zero with
// the app, which `beforeAll` relaunches.
let slowSeeksAnswered = 0;
/**
 * Has the other member seek the group, and waits for the Unpause that follows this Roku's landing.
 * After a seek that never landed (`lastSeekGaveUp`) the member stops correcting by seeking until
 * another seek lands, and the group can ask for that one. A seek that landed late does not stop it.
 */
async function landGroupSeek() {
  const before = await syncPlayManager.read('sync.lastCommand.emittedatms');
  const at = await playerPosition();
  expect(typeof before, 'the previous command time was read').toBe('number');
  expect(typeof at, 'the position before the group seek was read').toBe('number');
  const target = at > 120 ? at - 60 : at + 60;
  await syncPlay(member, 'Seek', { PositionTicks: Math.round(target * 10_000_000) });
  await see(
    fieldIs(
      'syncPlayManager.sync.lastCommand',
      (c) =>
        c?.command === 'Unpause' && typeof c.emittedatms === 'number' && c.emittedatms > before,
      { from: 'global' },
    ),
    { timeout: 30000, label: "the group's Unpause after its Seek landed here" },
  );
  await waitPlaying();
  slowSeeksAnswered = await slowSeeks();
}
/** One resume that reads behind the group: the phase of the correction's seek, or undefined. */
async function resumeBehind() {
  await setOffset(0);
  await syncPlay(member, 'Pause');
  await waitPaused();
  await syncPlay(member, 'Unpause');
  await waitLastCommand('Unpause');
  await waitPlaying();
  await setOffset(BEHIND_OFFSET_MS);
  return correctionSeekOut();
}
/**
 * Plays on from a resume, reading behind the group, until a correction's seek is out. Two
 * notifications decide the check, so an offset raised after the second leaves it spent: resume
 * again rather than fail on that timing. A slow seek since the last group Seek is answered first:
 * the slow count cannot say whether it landed, and after one that never did no correction seeks.
 */
async function forceCorrectionSeek() {
  for (let attempt = 0; attempt < 4; attempt++) {
    if ((await slowSeeks()) > slowSeeksAnswered) await landGroupSeek();
    if (await resumeBehind()) return;
  }
  throw new Error('no correction went out in four resumes');
}
/**
 * The node held for a correction: past its seek, paused, the group still playing. A hold is what
 * the seek left of the lead, so it can be a pulse too short for `waitFor`: this reads as fast as the
 * device answers, and resumes again when the seek took all of it.
 */
async function forceCorrectionHold() {
  for (let attempt = 0; attempt < 4; attempt++) {
    await forceCorrectionSeek();
    const t0 = Date.now();
    while (Date.now() - t0 < 5000) {
      if ((await playerState()) === 'paused') return;
    }
  }
  throw new Error('no correction held the node in four tries');
}
/** The node stays paused through more than a correction's lead: nothing resumes it. */
async function expectStaysPaused() {
  const t0 = Date.now();
  while (Date.now() - t0 < 3500) expect(await playerState(), 'still paused').toBe('paused');
}
/** After a correction: the drift inside the thresholds, and the node moving and still playing. */
async function expectBackInStep() {
  await waitDriftInside();
  await waitPlaying();
  const before = await playerPosition();
  expect(typeof before, 'the earlier position was read').toBe('number');
  await see(
    videoPlayer.positionIs(heroId, (p) => p > before + 1),
    {
      timeout: 5000,
      label: 'the node still moving',
    },
  );
  await waitDriftInside();
  expect(await playerState(), 'the node still playing').toBe('playing');
}

beforeAll(async () => {
  session = await authenticateForPush(RTA_CONFIG.server, serverDeviceName);
  pushAvailable = await commandChannelAvailable(session);
  if (!pushAvailable) return;
  member = await authenticate(RTA_CONFIG.server, { role: 'member' });
  // Long enough that the end-of-item case's 30 s jump back is plain to see.
  [heroId = ''] = await longMovieIds(session);
  expect(heroId, 'a movie of ten minutes or more to play').toBeTruthy();
  await syncPlay(member, 'Leave').catch(() => {});
  seedStarted = true;
  await home.arrive({ session, locale: LOCALE, label: 'syncplay-correction' });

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
  await videoPlayer.mediaPlaying("the group's item", 90000);
  await waitLastCommand('Unpause');
  await waitPlaying();
});

afterAll(async () => {
  if (seedStarted) {
    await setOffset(0).catch(() => {});
    await videoPlayer.stop().catch(() => {});
    await syncPlayManager.leave().catch(() => {});
  }
  if (member) await syncPlay(member, 'Leave').catch(() => {});
});

// A failed case must not leave the next one reading a drift it did not ask for.
afterEach(async () => {
  if (seedStarted) await setOffset(0).catch(() => {});
});

const skipWithoutPush = (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
};

it('a group pause leaves the drift unknown, and a member ahead of the group lands in step', async (testCtx) => {
  skipWithoutPush(testCtx);
  await setOffset(AHEAD_OFFSET_MS);
  await syncPlay(member, 'Pause');
  await waitPaused();
  await see(
    fieldFrom('syncPlayManager.sync.playbackDiffMs', Boolean, syncPlayManager.driftIsUnknown),
    { timeout: 5000, label: 'the drift unknown while the group is paused' },
  );
  await syncPlay(member, 'Unpause');
  await waitLastCommand('Unpause');
  // The offset stays until the node plays, so it resumes early by the offset: the comparison
  // places the resume on the clock again at every event, and would resume on time if the offset
  // were taken back before then.
  await waitPlaying();
  const correctionsBefore = await syncPlayManager.read('sync.correctionsDone');
  expect(typeof correctionsBefore, 'the previous correction count was read').toBe('number');
  await setOffset(0);
  // The member now sits ahead of the group by the offset. The comparison holds it at its first
  // reading, before a drift that large is ever published, so the case waits for the correction
  // itself and then for the member in step.
  await see(
    fieldIs('syncPlayManager.sync.correctionsDone', (v) => v > correctionsBefore, {
      from: 'global',
    }),
    {
      timeout: 15000,
      label: 'the correction for the member ahead of the group, run to its end',
    },
  );
  await expectBackInStep();
});

it('a member behind the group lands in step', async (testCtx) => {
  skipWithoutPush(testCtx);
  // The drift past the threshold shows only until the seek is written, when the offset lands after
  // the resume's first reading. The seek's own phase lasts, and the helper resumes again when the
  // two readings were spent first.
  await forceCorrectionSeek();
  await expectBackInStep();
  await setOffset(0);
});

/**
 * One group pause and unpause, then the member settled: played on long enough for the check's two
 * readings, any correction they started run to its end, and the tracker back at rest. Without the
 * gate the next Pause lands inside a correction's seek, whose jump also satisfies a wait on the
 * position alone, and the rounds then measure the corrections they caused.
 */
async function pauseRound() {
  await syncPlay(member, 'Pause');
  await waitPaused();
  await syncPlay(member, 'Unpause');
  await waitLastCommand('Unpause');
  await waitPlaying();
  const from = await playerPosition();
  expect(typeof from, 'the earlier position was read').toBe('number');
  await see(
    videoPlayer.positionIs(heroId, (p) => p > from + 1.5),
    {
      timeout: 10000,
      label: 'the node playing on after the round',
    },
  );
  await see(
    fieldIs('syncPlayManager.sync.correctionInFlight', (v) => v === false, { from: 'global' }),
    {
      timeout: 15000,
      label: 'no correction under way after the round',
    },
  );
  await see(
    fieldIs('syncPlayManager.sync.trackerPhase', (v) => v === 'ready', { from: 'global' }),
    {
      timeout: 10000,
      label: 'the tracker at rest after the round',
    },
  );
  await waitPlaying();
  await waitDriftInside();
}

it('pause rounds leave this member in step, with no correction', async (testCtx) => {
  skipWithoutPush(testCtx);
  await setOffset(0);
  // The round before the count: whatever the last case left (an offset taken back a moment ago) is put
  // right by this Unpause, its seek or its correction.
  await pauseRound();
  const before = await syncPlayManager.read('sync.correctionsDone');
  expect(typeof before, 'the corrections count is published').toBe('number');
  for (let round = 0; round < PAUSE_ROUNDS; round++) await pauseRound();
  const drift = await syncPlayManager.read('sync.playbackDiffMs');
  expect(await syncPlayManager.read('sync.correctionsDone'), 'no correction ran').toBe(before);
  expect(typeof drift, 'the drift is read').toBe('number');
  expect(Math.abs(drift), 'the drift after the rounds').toBeLessThan(PAUSE_ROUND_DRIFT_MS);
});

it('a start the server dates far ahead is waited for, and the member plays with the group', async (testCtx) => {
  skipWithoutPush(testCtx);
  await setOffset(0);
  // The app compares a paused node with the start only once it has read where the node stands. A
  // node paused before its first reading resumes on the start's time whatever the comparison does,
  // so this case would pass with the comparison broken.
  await waitDriftInside();
  const told = await outOfStepNotices();
  await syncPlay(member, 'Pause');
  await waitPaused();
  const stoppedAt = await playerPosition();
  expect(typeof stoppedAt, 'the position before the start was read').toBe('number');
  try {
    await syncPlay(member, 'Ping', { Ping: SLOW_LINK_PING_MS });
    await syncPlay(member, 'Unpause');
    await waitLastCommand('Unpause');
    const heardAt = Date.now();
    const start = await syncPlayManager.read('sync.lastCommand');
    const leadMs = start.whenms - start.emittedatms;
    expect(leadMs, 'the server dated the start by the ping').toBeGreaterThan(
      2 * SLOW_LINK_PING_MS - 500,
    );
    // The last 2 s are left out: the command took time to arrive, and a resume is written early by
    // the lag the player model learned.
    let reads = 0;
    while (Date.now() - heardAt < leadMs - 2000) {
      expect(await playerState(), 'paused until the start').toBe('paused');
      reads++;
    }
    expect(reads, 'the state read during the wait').toBeGreaterThan(0);
    const waitedAt = await playerPosition();
    expect(Math.abs(waitedAt - stoppedAt), 'seconds moved during the wait').toBeLessThan(1);
    await waitPlaying();
    await expectBackInStep();
    expect(await outOfStepNotices(), 'nothing told to the viewer').toBe(told);
  } finally {
    await syncPlay(member, 'Ping', { Ping: SERVER_DEFAULT_PING_MS }).catch(() => {});
  }
});

it("the viewer's Play key during a correction's seek pauses the group at the landing, and a second press plays on", async (testCtx) => {
  skipWithoutPush(testCtx);
  // Three rounds: the press can land while the node still reads `playing` or once it buffers.
  for (let round = 0; round < 3; round++) {
    await forceCorrectionSeek();
    await videoPlayer.togglePlayback();
    await setOffset(0);
    await waitGroup('Paused');
    await waitPaused();
    expect(await osdVisible(), 'the OSD up, as for any pause on the Play key').toBe(true);
    await expectStaysPaused();
    expect(await syncPlayManager.read('following'), 'still following').toBe(true);
    await press(Key.Play, {
      causes: fieldIs('syncPlayManager.groupState', (s) => s === 'Playing', { from: 'global' }),
      timeout: 15000,
      label: 'the group Playing',
    });
    await waitPlaying();
    await waitDriftInside();
  }
});

it("the viewer's Play key during a correction's hold means pause: the group pauses and nothing resumes it", async (testCtx) => {
  skipWithoutPush(testCtx);
  await forceCorrectionHold();
  await videoPlayer.togglePlayback();
  await setOffset(0);
  await waitGroup('Paused');
  expect(await osdVisible(), 'the OSD up').toBe(true);
  await expectStaysPaused();
  await syncPlay(member, 'Unpause');
  await waitGroup('Playing');
  await waitPlaying();
  await waitDriftInside();
});

it("another member's Pause during a correction's hold brings up the OSD", async (testCtx) => {
  skipWithoutPush(testCtx);
  await forceCorrectionHold();
  await syncPlay(member, 'Pause');
  await setOffset(0);
  await see(videoPlayer.osdIs(heroId, true), {
    timeout: 5000,
    label: 'the OSD up on the group pause',
  });
  await syncPlay(member, 'Unpause');
  await waitGroup('Playing');
  await waitPlaying();
  await waitDriftInside();
});

it('a resume that seeks reports no stall, so the group does not wait', async (testCtx) => {
  skipWithoutPush(testCtx);
  // Above the setting's range: a keypad cannot reach this, and it makes the seek happen.
  const phases = new Set();
  const groupStates = new Set();
  const sampleFor = async (ms) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      phases.add(await syncPlayManager.read('sync.trackerPhase'));
      groupStates.add(await syncPlayManager.read('groupState'));
    }
  };
  const slowBefore = await slowSeeks();
  await setOffset(RESUME_SEEKS_OFFSET_MS);
  // Sampled from the offset on: the comparison judges the drift at every reading and seeks at
  // once.
  await sampleFor(5000);
  for (let round = 0; round < 4; round++) {
    await syncPlay(member, 'Pause');
    await waitPaused();
    await syncPlay(member, 'Unpause');
    await sampleFor(8000);
  }
  await setOffset(0);
  expect(phases.has('seeking') || phases.has('landing'), 'a resume did seek').toBe(true);
  expect(groupStates.has('Playing'), 'the read saw the group').toBe(true);
  if ((await slowSeeks()) > slowBefore) {
    // A seek that outlasted its budget is a stall the group is told about, so it waits and then
    // plays on: the case checks the recovery instead of silence. The member seeks no more until a
    // group Seek lands, so that comes first.
    await landGroupSeek();
    await waitGroup('Playing');
    await waitDriftInside();
  } else {
    expect(phases.has('rebuffering'), 'no stall reported').toBe(false);
    expect(groupStates.has('Waiting'), 'the group never waited').toBe(false);
  }
});

// The slow path, made to happen: about one seek in a hundred outlasts its budget on its own, too
// few for a run to meet. `armSlowSeek` gives the correction's seek a budget it cannot make.
it('a correction seek that outlasts its budget holds the group once, and the member still corrects by a seek of its own after', async (testCtx) => {
  skipWithoutPush(testCtx);
  const slowBefore = await slowSeeks();
  const readiesBefore = await syncPlayManager.read('sync.readiesSent');
  expect(typeof readiesBefore, 'the Ready count was read').toBe('number');
  try {
    await armSlowSeek();
    await forceCorrectionSeek();
    await see(
      fieldIs('syncPlayManager.sync.slowSeeks', (v) => v > slowBefore, { from: 'global' }),
      {
        timeout: 15000,
        label: "the correction's seek counted as slow",
      },
    );
    expect(await seekBudget(), 'the short budget was used once').toBe(0);
    // The group heard of the stall and waited for this member's Ready.
    await see(
      fieldIs('syncPlayManager.sync.readiesSent', (v) => v > readiesBefore, { from: 'global' }),
      {
        timeout: 20000,
        label: "this member's Ready after its slow seek",
      },
    );
    await waitGroup('Playing');
    await waitPlaying();
    expect(await syncPlayManager.read('following'), 'still following').toBe(true);
    // Behind again, and a seek of its own goes out: one slow seek that landed is one sample of
    // what a seek takes here, not a reason to stop seeking (`syncPlayConverge.seeksTooSlow`).
    // A resume can spend its check before the offset is raised, so it is tried again, as
    // `forceCorrectionSeek` does, with no group Seek in between.
    let sought;
    for (let attempt = 0; attempt < 4 && !sought; attempt++) sought = await resumeBehind();
    expect(sought, 'a correction seek after a slow one').toBeTruthy();
  } finally {
    await arrange('rtaSyncPlaySeekBudgetMs', 0, { from: 'global' });
    await setOffset(0);
  }
  await waitGroup('Playing');
  await waitPlaying();
  await waitDriftInside();
});

// A member really out for the app's own limit cannot be made on demand, so the limit is shortened and
// an ordinary correction outlasts it.
it('a member out of step past the limit tells the viewer once, and a correction inside the limit says nothing', async (testCtx) => {
  skipWithoutPush(testCtx);
  const before = await outOfStepNotices();
  try {
    await arrange('rtaSyncPlayOutOfStepLimitMs', SHORT_OUT_OF_STEP_LIMIT_MS, { from: 'global' });
    await forceCorrectionSeek();
    // The resumes on the way here told nobody, so the toast below is the correction's.
    expect(await outOfStepNotices(), 'nothing told before the correction').toBe(before);
    await see(toast(`Out of sync with ${GROUP_NAME}. Pause and play to line everyone up.`), {
      timeout: 15000,
      label: 'the toast that this member is out of step',
    });
    // The end of the message says what to do, so a toast that cuts it off says nothing useful.
    await see(
      fieldIs('#toastContainer.opacity', (v) => v === 1, { from: 'scene' }),
      { timeout: 3000, label: 'the toast drawn' },
    );
    expect(await syncPlayMenu.toastIsCut(), 'the message cut off').toBe(false);
    expect(await outOfStepNotices(), 'the viewer was told once').toBe(before + 1);
  } finally {
    await arrange('rtaSyncPlayOutOfStepLimitMs', 0, { from: 'global' });
    await setOffset(0);
  }
  await waitGroup('Playing');
  await waitPlaying();
  await waitDriftInside();
  // The same correction under the app's own limit: over long before it.
  const told = await outOfStepNotices();
  await forceCorrectionSeek();
  await expectBackInStep();
  expect(await outOfStepNotices(), 'nothing told inside the limit').toBe(told);
  await setOffset(0);
});

// A command the server sent and this member never had. The state update behind it contradicts the
// command the member holds, so the member asks where the group is with a Ready, and the server
// answers with the command again (`syncPlayGroup.stateChanged()` and `stateUpdated()`).
it('a group Pause that never arrives is asked for, and this member pauses with the group', async (testCtx) => {
  skipWithoutPush(testCtx);
  await setOffset(0);
  await pauseRound();
  const before = await syncPlayManager.read('sync.lastCommand.emittedatms');
  const readies = await readiesSent();
  try {
    await loseNext('Pause');
    await syncPlay(member, 'Pause');
    await waitLost('Pause');
    await waitGroup('Paused');
    await commandAfter('Pause', before);
    await waitPaused();
    expect(await readiesSent(), 'this member asked where the group is').toBeGreaterThan(readies);
    await expectStaysPaused();
  } finally {
    await arrange('rtaSyncPlayDropCommand', '', { from: 'global' }).catch(() => {});
  }
  await syncPlay(member, 'Unpause');
  await waitLastCommand('Unpause');
  await expectBackInStep();
});

it('a group Seek that never arrives is asked for, and this member lands where the group went', async (testCtx) => {
  skipWithoutPush(testCtx);
  await setOffset(0);
  await pauseRound();
  const before = await syncPlayManager.read('sync.lastCommand.emittedatms');
  const at = await playerPosition();
  expect(typeof at, 'the position before the group seek was read').toBe('number');
  const target = at > 180 ? at - 120 : at + 120;
  try {
    await loseNext('Seek');
    await syncPlay(member, 'Seek', { PositionTicks: Math.round(target * 10_000_000) });
    await waitLost('Seek');
    await commandAfter('Unpause', before, ASK_ANSWERED_WITHIN_MS);
    await see(
      videoPlayer.positionIs(heroId, (p) => typeof p === 'number' && Math.abs(p - target) < 30),
      { timeout: 20000, label: 'the node where the group sought to' },
    );
  } finally {
    await arrange('rtaSyncPlayDropCommand', '', { from: 'global' }).catch(() => {});
  }
  await expectBackInStep();
});

// A command lost between the receiver and the manager: the inbox skips a number, the manager
// forgets where the group is and asks (`SyncPlayManager.drainInbox()`, `syncPlayGroup.framesLost()`).
it('a group Unpause lost before the inbox is asked for, and this member plays with the group', async (testCtx) => {
  skipWithoutPush(testCtx);
  await setOffset(0);
  await pauseRound();
  await syncPlay(member, 'Pause');
  await waitPaused();
  const before = await syncPlayManager.read('sync.lastCommand.emittedatms');
  const readies = await readiesSent();
  const gaps = await inboxGaps();
  try {
    await loseNext('Unpause', { asGap: true });
    await syncPlay(member, 'Unpause');
    await waitLost('Unpause');
    await commandAfter('Unpause', before);
    await waitPlaying();
    // The state update behind the Unpause also shows the loss, so the count is what says the
    // skipped number itself was seen.
    expect(await inboxGaps(), 'the manager saw the skipped number').toBe(gaps + 1);
    expect(await readiesSent(), 'this member asked where the group is').toBeGreaterThan(readies);
  } finally {
    await arrange('rtaSyncPlayDropCommand', '', { from: 'global' }).catch(() => {});
    await arrange('rtaSyncPlayDropAsGap', false, { from: 'global' }).catch(() => {});
  }
  await expectBackInStep();
});

it('a correction whose seek would run off the item is skipped, with no jump back', async (testCtx) => {
  skipWithoutPush(testCtx);
  const duration = await videoPlayer.itemField(heroId, 'duration');
  expect(duration, 'the item duration was read').toBeGreaterThan(2.5);
  const start = duration - 2.5;
  await syncPlay(member, 'Seek', { PositionTicks: Math.round(start * 10_000_000) });
  await waitLastCommand('Seek');
  await waitLastCommand('Unpause');
  await setOffset(BEHIND_OFFSET_MS);
  const seen = [];
  const t0 = Date.now();
  while (Date.now() - t0 < 5000) {
    const position = await playerPosition();
    if (typeof position === 'number' && position > 0) seen.push(position);
  }
  await setOffset(0);
  expect(seen.length, 'the position read during the end of the item').toBeGreaterThan(0);
  expect(Math.min(...seen), 'no jump back from the end').toBeGreaterThan(start - 5);
});

// A queue update the server sent and this member never had. Every command after it names a playlist
// item the member does not hold, so after three in a row it joins the group again, for its queue
// (`syncPlayState.STALE_QUEUE_COMMANDS`, `SyncPlayManager.onUnknownItemCommand()`).
const LAST_SEEK_SECONDS = 180;
it('a new playlist that never arrives: three commands for its item later, this member joins the group again and plays it', async (testCtx) => {
  skipWithoutPush(testCtx);
  await setOffset(0);
  const [, nextId = ''] = await longMovieIds(session);
  expect(nextId, 'a second movie of ten minutes or more').toBeTruthy();
  const heldItem = await syncPlayManager.read('sync.playingItemId');
  expect(heldItem, "the group's playlist item this member holds").toBeTruthy();
  try {
    await loseNext('PlayQueue');
    await syncPlay(member, 'SetNewQueue', {
      PlayingQueue: [nextId],
      PlayingItemPosition: 0,
      StartPositionTicks: 0,
    });
    await waitLost('PlayQueue');
    expect(await syncPlayManager.read('sync.playingItemId'), 'still the old item').toBe(heldItem);
    for (const seconds of [60, 120, LAST_SEEK_SECONDS]) {
      await syncPlay(member, 'Seek', { PositionTicks: seconds * 10_000_000 });
    }
    await see(toast(`Reconnected to ${GROUP_NAME}.`), {
      timeout: 30000,
      interval: 250,
      label: 'the toast for the rejoin',
    });
  } finally {
    await arrange('rtaSyncPlayDropCommand', '', { from: 'global' }).catch(() => {});
  }
  await see(
    fieldIs(
      'syncPlayManager.sync.playingItemId',
      (v) => typeof v === 'string' && v !== '' && v !== heldItem,
      { from: 'global' },
    ),
    { timeout: 20000, label: "the group's new playlist item, held after the rejoin" },
  );
  // The last Seek left the group at 180 s: past it, the new item plays along with the group.
  await see(
    videoPlayer.positionIs(nextId, (p) => typeof p === 'number' && p > LAST_SEEK_SECONDS),
    { timeout: 90000, label: "the group's new item playing past the group's point" },
  );
  await waitGroup('Playing');
  // A new stream can resume ahead of the group and take one hold to come in step, so the node
  // may read paused for a moment here: in step first, then playing.
  await waitDriftInside();
  await see(videoPlayer.playing(nextId), { timeout: 15000, label: 'the new item playing' });
});

it('a leave leaves the drift unknown', async (testCtx) => {
  skipWithoutPush(testCtx);
  await syncPlayManager.leave();
  await see(
    fieldIs('#overhang.#cluster.#syncplayIcon.isActive', (v) => v === false, { from: 'scene' }),
    {
      timeout: 10000,
      label: 'this member out of the group',
    },
  );
  expect(await syncPlayManager.driftIsUnknown()).toBe(true);
});
