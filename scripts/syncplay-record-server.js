/**
 * What a real Jellyfin server sends two SyncPlay members, saved as the files the simulator's
 * server is checked against.
 *
 *   JELLYROCK_RTA_ENV=<file> npm run syncplay:record-server                 record every scenario
 *   JELLYROCK_RTA_ENV=<file> npm run syncplay:record-server -- --only <name>   record one
 *
 * ## Why this exists
 *
 * The simulator's server (`serverHandle()` in `tests/source/shared/syncPlaySim.bs`) is a model of
 * Jellyfin's group states, written by hand. This tool plays each scenario with two scripted
 * members and writes what each sent and received to
 * `tests/source/mocks/syncplay/server-transcripts/`. `syncPlaySimServer.spec.bs` replays those
 * files into the model. Record again after a Jellyfin release the app will support, and after a
 * change to the model.
 *
 * ## What it needs
 *
 * - The server runs on this machine. The members' clock stands in for the server's on a step with
 *   no command, so any other server is refused (`isThisMachine()`).
 * - `RTA_SERVER_URL`, `RTA_SERVER_USER` and `RTA_SERVER_PASS` name the server, as for the RTA
 *   suite. The server needs one movie longer than five minutes. No Roku.
 * - Nothing on the server is changed: each scenario makes its own group and leaves it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import './lib/load-env.cjs';
import { isThisMachine } from './lib/host-probe.js';
import { buildTranscript, validateTranscript } from './lib/syncplay-transcript.js';
import { resolveServer } from '../tests/rta/config.js';
import {
  authenticate,
  firstMovie,
  getJson,
  postJson,
  sessionDeviceId,
  tokenHeader,
} from '../tests/rta/lib/jellyfin.js';

const OUT_DIR = path.join(import.meta.dirname, '../tests/source/mocks/syncplay/server-transcripts');

const TICKS_PER_MS = 10000;
/** Where every group starts. Every position a scenario uses stays between 30 s and 300 s. */
const START_MS = 60000;
const SEEK_MS = 120000;
/** After each request, so the frames it caused are all in before the next step. */
const AFTER_REQUEST_MS = 600;
/**
 * The ping each member reports unless its scenario names others (`pings`), which is the one the
 * simulator assumes. A `null` there is a member that reports none: the server counts it as 500 ms.
 */
const PING_MS = 10;
const DEFAULT_PINGS = Object.freeze({ a: PING_MS, b: PING_MS });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** One scripted member: its session, its socket, and everything it sends and receives. */
async function openMember(server, name, log) {
  const role = `syncplay-record-${name}`;
  const session = await authenticate(server, { role });
  const headers = { ...tokenHeader(session.token), 'Content-Type': 'application/json' };
  const ws = new WebSocket(
    `${session.serverUrl.replace(/^http/, 'ws')}/socket?ApiKey=${session.token}&deviceId=${sessionDeviceId(role)}`,
  );
  const keepAlive = () => ws.send(JSON.stringify({ MessageType: 'KeepAlive' }));
  const member = { name, session, playlistItemId: null };
  ws.onmessage = (event) => {
    const at = Date.now();
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    const data = message.Data;
    if (message.MessageType === 'ForceKeepAlive') keepAlive();
    if (message.MessageType === 'SyncPlayCommand') {
      log({
        kind: 'command',
        at,
        who: name,
        command: data.Command,
        positionMs: data.PositionTicks / TICKS_PER_MS,
        whenMs: Date.parse(data.When),
        emittedMs: Date.parse(data.EmittedAt),
      });
    }
    if (message.MessageType !== 'SyncPlayGroupUpdate') return;
    if (data.Type === 'PlayQueue') {
      member.playlistItemId = data.Data.Playlist[data.Data.PlayingItemIndex]?.PlaylistItemId;
    }
    if (data.Type === 'StateUpdate') {
      log({ kind: 'state', at, who: name, state: data.Data.State, reason: data.Data.Reason });
    }
  };
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('the session socket did not open'));
  });
  const timer = setInterval(keepAlive, 20000);

  member.post = (action, body = {}) =>
    postJson(`${session.serverUrl}/SyncPlay/${action}`, headers, body);
  member.close = () => {
    clearInterval(timer);
    ws.close();
  };
  /** A request a scenario makes: logged, sent, then given time to take effect. */
  member.ask = async (request, { positionMs, isPlaying } = {}) => {
    const row = { kind: 'sent', at: Date.now(), who: name, request };
    const body = {};
    if (positionMs !== undefined) {
      row.positionMs = Math.round(positionMs);
      body.PositionTicks = row.positionMs * TICKS_PER_MS;
    }
    if (isPlaying !== undefined) {
      row.isPlaying = isPlaying;
      row.whenMs = row.at;
      body.When = new Date(row.at).toISOString();
      body.IsPlaying = isPlaying;
      body.PlaylistItemId = member.playlistItemId;
    }
    log(row);
    await member.post(request, body);
    await sleep(AFTER_REQUEST_MS);
  };
  return member;
}

/** What a scenario reads of the group as it goes. */
function groupView(rows) {
  const lastCommand = (who, command) =>
    rows.findLast((r) => r.kind === 'command' && r.who === who && r.command === command);
  return {
    /** Where a playing group is now: the last `Unpause`, moving at one second a second. */
    lineMs() {
      const unpause = lastCommand('a', 'Unpause');
      return unpause.positionMs + (Date.now() - unpause.whenMs);
    },
    /** The position of the last `Pause` a member received. */
    pauseMs: (who) => lastCommand(who, 'Pause').positionMs,
    async wait(ms) {
      rows.push({ kind: 'wait', at: Date.now(), waitMs: ms });
      await sleep(ms);
    },
  };
}

const buffering = (member, positionMs) => member.ask('Buffering', { positionMs, isPlaying: false });
const ready = (member, positionMs, isPlaying = false) =>
  member.ask('Ready', { positionMs, isPlaying });
const seek = (member, positionMs) => member.ask('Seek', { positionMs });

/** A stall of this member as the group plays: its picture stopped a second ago. */
const stall = (member, group) => buffering(member, group.lineMs() - 1000);

/**
 * A pause and a play by the other member, then this member's stall and its recovery 300 ms behind
 * the point. With a ping of 10 ms that recovery is past twice the highest ping, so the server
 * dates the start by it (`stall-and-recover-playing`). The scenarios that share this run have a
 * higher ping, so the server dates both starts by the ping.
 */
async function playThenRecover(a, b, group) {
  await b.ask('Pause');
  await b.ask('Unpause');
  await sleep(2000);
  await stall(a, group);
  await sleep(3000);
  await ready(a, group.pauseMs('b') - 300, true);
}

// --- what a recording has to hold, per step, for its scenario to have happened ---

const framesOf = (steps, who) => steps.flatMap((step) => step.frames[who]);
const commandsOf = (steps, who) => framesOf(steps, who).filter((f) => f.kind === 'command');
const got = (frames, command) => frames.some((f) => f.command === command);
const gotState = (frames, state, reason) =>
  frames.some((f) => f.kind === 'state' && f.state === state && f.reason === reason);

/** How far ahead of its step the server dated each `Unpause` the member got. */
const unpauseLeads = (steps, who) =>
  steps.flatMap((step) =>
    step.frames[who].filter((f) => f.command === 'Unpause').map((f) => f.whenMs - step.atMs),
  );
const near = (value, target) => Math.abs(value - target) <= 20;

/** Whether the member got these commands in this order, others between them allowed. */
const inOrder = (steps, who, names) => {
  let next = 0;
  for (const frame of commandsOf(steps, who)) if (frame.command === names[next]) next++;
  return next === names.length;
};

export const SCENARIOS = [
  {
    name: 'pause-then-play',
    expect: 'match',
    me: 'a',
    async run(a, b) {
      await b.ask('Pause');
      await a.ask('Pause');
      await b.ask('Unpause');
      await a.ask('Unpause');
    },
    mustSee: (steps) => inOrder(steps, 'a', ['Pause', 'Unpause', 'Unpause']),
  },
  {
    name: 'seek-while-playing',
    expect: 'match',
    me: 'a',
    async run(a, b) {
      await seek(b, SEEK_MS);
      await ready(b, SEEK_MS);
      await ready(a, SEEK_MS);
    },
    mustSee: (steps) => inOrder(steps, 'a', ['Seek', 'Unpause']),
  },
  {
    name: 'seek-while-paused',
    expect: 'match',
    me: 'a',
    startsPaused: true,
    async run(a, b) {
      await seek(b, SEEK_MS);
      await ready(b, SEEK_MS);
      await ready(a, SEEK_MS);
    },
    mustSee: (steps) =>
      inOrder(steps, 'a', ['Seek', 'Pause']) && gotState(framesOf(steps, 'a'), 'Paused', 'Ready'),
  },
  {
    name: 'stall-and-recover-paused',
    expect: 'match',
    me: 'a',
    async run(a, b, group) {
      await stall(a, group);
      await sleep(3000);
      await ready(a, group.pauseMs('b'));
    },
    mustSee: (steps) =>
      got(framesOf(steps, 'a'), 'Unpause') && gotState(framesOf(steps, 'a'), 'Playing', 'Ready'),
  },
  {
    name: 'stall-and-recover-playing',
    expect: 'match',
    me: 'a',
    async run(a, b, group) {
      await stall(a, group);
      await sleep(3000);
      await ready(a, group.pauseMs('b') - 300, true);
    },
    mustSee: (steps) =>
      gotState(steps[1].frames.a, 'Playing', 'Ready') && !got(steps[1].frames.a, 'Unpause'),
  },
  {
    name: 'stall-in-paused-group',
    expect: 'match',
    me: 'a',
    startsPaused: true,
    async run(a, b, group) {
      const point = group.pauseMs('a');
      await buffering(a, point);
      await ready(a, point);
    },
    mustSee: (steps) => inOrder(steps, 'a', ['Pause', 'Pause']),
  },
  {
    name: 'pause-in-wait-from-playing',
    expect: 'match',
    me: 'a',
    async run(a, b, group) {
      await stall(a, group);
      await sleep(6000);
      await b.ask('Pause');
      await ready(a, group.pauseMs('b'));
    },
    mustSee: (steps) => {
      const point = steps[0].frames.b.find((f) => f.command === 'Pause')?.positionMs;
      const end = commandsOf(steps, 'a').findLast((f) => f.command === 'Pause')?.positionMs;
      return end - point > 5000;
    },
  },
  {
    name: 'ready-off-the-point',
    expect: 'match',
    me: 'a',
    async run(a, b, group) {
      await stall(a, group);
      const off = group.pauseMs('b') - 5000;
      await ready(a, off);
      await b.ask('Pause');
      await ready(a, off);
    },
    mustSee: (steps) =>
      [steps[1], steps[3]].every(
        (step) => got(step.frames.a, 'Seek') && gotState(step.frames.a, 'Waiting', 'Ready'),
      ),
  },
  {
    name: 'ready-outside-a-wait',
    expect: 'match',
    me: 'a',
    async run(a, b, group) {
      await ready(a, group.lineMs(), true);
      await b.ask('Pause');
      await ready(a, group.pauseMs('a'));
    },
    mustSee: (steps) => inOrder(steps, 'a', ['Unpause', 'Pause', 'Pause']),
  },
  {
    name: 'play-in-wait-due-to-play',
    expect: 'match',
    me: 'a',
    async run(a, b, group) {
      await stall(a, group);
      await b.ask('Unpause');
      await stall(a, group);
    },
    mustSee: (steps) =>
      got(steps[1].frames.a, 'Unpause') &&
      gotState(steps[1].frames.a, 'Playing', 'Unpause') &&
      steps[2].frames.a.length === 0,
  },
  {
    name: 'play-in-wait-due-to-pause',
    expect: 'match',
    me: 'a',
    async run(a, b, group) {
      await stall(a, group);
      const point = group.pauseMs('b');
      await b.ask('Pause');
      await b.ask('Unpause');
      await ready(a, point);
    },
    mustSee: (steps) => gotState(framesOf(steps, 'a'), 'Waiting', 'Unpause'),
  },
  {
    name: 'wait-limit-due-to-play',
    expect: 'match',
    me: 'a',
    async run(a, b, group) {
      await stall(a, group);
      await group.wait(35000);
    },
    mustSee: (steps) => got(steps[1].frames.a, 'Unpause'),
  },
  {
    name: 'wait-limit-due-to-pause',
    expect: 'match',
    me: 'a',
    async run(a, b, group) {
      await stall(a, group);
      await b.ask('Pause');
      await group.wait(35000);
    },
    mustSee: (steps) =>
      got(steps[2].frames.a, 'Pause') &&
      steps[2].frames.a.some((f) => f.kind === 'state' && f.state === 'Paused'),
  },
  {
    name: 'ready-before-the-other',
    expect: 'match',
    me: 'a',
    async run(a, b) {
      await seek(b, SEEK_MS);
      await ready(a, SEEK_MS);
      await ready(b, SEEK_MS);
    },
    mustSee: (steps) => got(steps[1].frames.a, 'Pause'),
  },
  {
    name: 'other-member-stalls',
    expect: 'match',
    me: 'b',
    async run(a, b, group) {
      await stall(a, group);
      await sleep(3000);
      await ready(a, group.pauseMs('b'));
    },
    mustSee: (steps) => got(steps[0].frames.b, 'Pause'),
  },
  {
    name: 'start-delay-other-never-pinged',
    expect: 'match',
    me: 'a',
    pings: { a: PING_MS, b: null },
    run: playThenRecover,
    mustSee: (steps) => {
      const leads = unpauseLeads(steps, 'a');
      return leads.length === 2 && leads.every((lead) => near(lead, 1000));
    },
  },
  {
    name: 'start-delay-high-ping',
    expect: 'match',
    me: 'a',
    pings: { a: PING_MS, b: 400 },
    run: playThenRecover,
    mustSee: (steps) => {
      const leads = unpauseLeads(steps, 'a');
      return leads.length === 2 && leads.every((lead) => near(lead, 800));
    },
  },
];

/** Make the group, play the scenario and write its file. Throws when it did not happen. */
async function record(scenario, context) {
  const { a, b, movieId, serverVersion, rows } = context;
  const pings = scenario.pings ?? DEFAULT_PINGS;
  rows.length = 0;
  const t0 = Date.now();
  let transcript;
  try {
    const groupName = `syncplay-record-${t0}`;
    await a.post('New', { GroupName: groupName });
    await sleep(500);
    const groups = await getJson(
      `${a.session.serverUrl}/SyncPlay/List`,
      tokenHeader(a.session.token),
    );
    const found = groups.find((g) => g.GroupName === groupName);
    if (!found) throw new Error('the server does not list the group just made');
    await b.post('Join', { GroupId: found.GroupId });
    await sleep(500);
    // A member's ping lasts for its membership, so each new group starts with none reported.
    if (pings.a !== null) await a.post('Ping', { Ping: pings.a });
    if (pings.b !== null) await b.post('Ping', { Ping: pings.b });
    await a.post('SetNewQueue', {
      PlayingQueue: [movieId],
      PlayingItemPosition: 0,
      StartPositionTicks: START_MS * TICKS_PER_MS,
    });
    await sleep(1500);
    await ready(a, START_MS);
    await ready(b, START_MS);
    await sleep(1000);
    if (!rows.some((r) => r.kind === 'command' && r.command === 'Unpause')) {
      throw new Error('the group did not start by itself');
    }
    // Long enough that a report a second behind the line is still past the start.
    await sleep(4000);
    if (scenario.startsPaused) {
      await b.ask('Pause');
      await sleep(1000);
    }
    rows.push({
      kind: 'start',
      at: Date.now(),
      state: scenario.startsPaused ? 'Paused' : 'Playing',
    });
    await scenario.run(a, b, groupView(rows));
    transcript = buildTranscript({
      scenario,
      pings,
      serverVersion,
      recorded: new Date(t0).toISOString().slice(0, 10),
      t0,
      rows,
    });
  } finally {
    await a.post('Leave').catch(() => {});
    await b.post('Leave').catch(() => {});
    await sleep(500);
  }
  if (!scenario.mustSee(transcript.steps)) {
    for (const row of rows) console.error(JSON.stringify({ ...row, at: row.at - t0 }));
    throw new Error('the recording does not hold what the scenario is for');
  }
  const problems = validateTranscript(transcript);
  if (problems.length) throw new Error(problems.join('; '));
  fs.writeFileSync(
    path.join(OUT_DIR, `${scenario.name}.json`),
    `${JSON.stringify(transcript, null, 2)}\n`,
  );
}

async function main(argv) {
  const { values } = parseArgs({ args: argv, options: { only: { type: 'string' } } });
  const scenarios = SCENARIOS.filter((s) => !values.only || s.name === values.only);
  if (!scenarios.length) throw new Error(`no scenario is named "${values.only}"`);
  const server = resolveServer();
  if (!server) throw new Error('No server is set. Set RTA_SERVER_URL to a server running here.');
  if (!isThisMachine(server.url)) {
    throw new Error(
      `${server.url} is not this machine. The recorder takes this machine's clock as the ` +
        "server's, so set RTA_SERVER_URL to a server running here.",
    );
  }

  const rows = [];
  const log = (row) => rows.push(row);
  const a = await openMember(server, 'a', log);
  const b = await openMember(server, 'b', log);
  const failed = [];
  try {
    const info = await getJson(`${a.session.serverUrl}/System/Info/Public`, {});
    const movie = await firstMovie(a.session);
    if (!movie.id) throw new Error('the server has no movie');
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const context = { a, b, movieId: movie.id, serverVersion: info.Version, rows };
    for (const scenario of scenarios) {
      try {
        await record(scenario, context);
        console.log(`recorded ${scenario.name}`);
      } catch (e) {
        failed.push(scenario.name);
        console.error(`${scenario.name}: ${e.message}`);
      }
    }
  } finally {
    a.close();
    b.close();
  }
  if (failed.length) throw new Error(`not written: ${failed.join(', ')}`);
}

if (process.argv[1] && import.meta.url === `file://${path.resolve(process.argv[1])}`) {
  try {
    await main(process.argv.slice(2));
    process.exit(0);
  } catch (e) {
    console.error(`[syncplay:record-server] ${e.message}`);
    process.exit(1);
  }
}
