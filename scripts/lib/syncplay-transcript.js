/**
 * The pure half of `npm run syncplay:record-server`: turns what two scripted SyncPlay members
 * sent and received into the JSON a Rooibos spec replays into the simulator's server, and
 * checks that file.
 *
 * Every time in a file is in whole milliseconds from the recording's start, and every position in
 * whole milliseconds of media.
 *
 * A wait step in which the server sent a command also has `firedAtMs`, when the server emitted
 * the first one.
 *
 * The raw rows, in the order they happened, each with an absolute `at` in milliseconds:
 *
 * - `{ kind: 'sent', at, who, request, positionMs?, isPlaying?, whenMs? }`
 * - `{ kind: 'wait', at, waitMs }`: the scenario sends nothing for that long
 * - `{ kind: 'command', at, who, command, positionMs, whenMs, emittedMs }`
 * - `{ kind: 'state', at, who, state, reason }`
 * - `{ kind: 'start', at, state }`: the setup is over and the scripted part begins
 */

const EXPECTATIONS = ['match', 'differs'];
const WITH_POSITION = ['Seek', 'Buffering', 'Ready'];
const REPORTS = ['Buffering', 'Ready'];
const PRIVATE_VALUE = [/(https?|wss?):\/\//i, /\b\d{1,3}(\.\d{1,3}){3}\b/, /\b[0-9a-f]{32}\b/i];

/**
 * @param {object} input
 * @param {{ name: string, expect: string, why?: string, followup?: string, me: string }} input.scenario
 * @param {{ a: number | null, b: number | null }} input.pings - the ping each member reported
 *   before the scripted part in ms, or `null` for a member that reported none
 * @param {string} input.serverVersion
 * @param {string} input.recorded - the day of the recording, `YYYY-MM-DD`
 * @param {number} input.t0 - the recording's start, absolute
 * @param {Array<Record<string, any>>} input.rows
 */
export function buildTranscript({ scenario, pings, serverVersion, recorded, t0, rows }) {
  const since = (at) => Math.round(at - t0);
  const startIndex = rows.findIndex((row) => row.kind === 'start');
  if (startIndex < 0) throw new Error('the rows have no start');
  const last = rows.slice(0, startIndex).findLast((row) => row.kind === 'command');
  if (!last) throw new Error('no command came before the start');

  const steps = [];
  const groups = [];
  for (const row of rows.slice(startIndex + 1)) {
    if (row.kind === 'sent' || row.kind === 'wait') {
      groups.push({ head: row, frames: [] });
    } else if (row.kind === 'command' || row.kind === 'state') {
      if (!groups.length) throw new Error('a frame arrived before the first step');
      groups[groups.length - 1].frames.push(row);
    }
  }

  for (const { head, frames } of groups) {
    const byMember = { a: [], b: [] };
    for (const row of frames) {
      byMember[row.who].push(
        row.kind === 'command'
          ? {
              kind: 'command',
              command: row.command,
              positionMs: Math.round(row.positionMs),
              whenMs: since(row.whenMs),
            }
          : { kind: 'state', state: row.state, reason: row.reason },
      );
    }
    if (head.kind === 'wait') {
      const fired = frames.filter((row) => row.kind === 'command').map((row) => row.emittedMs);
      steps.push({
        atMs: since(head.at),
        waitMs: head.waitMs,
        ...(fired.length ? { firedAtMs: since(Math.min(...fired)) } : {}),
        frames: byMember,
      });
      continue;
    }
    // The server's own clock for the request, when a command says it.
    const emitted = frames.filter((row) => row.kind === 'command').map((row) => row.emittedMs);
    steps.push({
      atMs: since(emitted.length ? Math.min(...emitted) : head.at),
      from: head.who,
      request: head.request,
      ...(head.positionMs === undefined ? {} : { positionMs: Math.round(head.positionMs) }),
      ...(head.isPlaying === undefined ? {} : { isPlaying: head.isPlaying }),
      ...(head.whenMs === undefined ? {} : { whenMs: since(head.whenMs) }),
      frames: byMember,
    });
  }

  return {
    name: scenario.name,
    server: serverVersion,
    recorded,
    expect: scenario.expect,
    why: scenario.why ?? '',
    followup: scenario.followup ?? '',
    me: scenario.me,
    start: {
      state: rows[startIndex].state,
      positionMs: Math.round(last.positionMs),
      activityMs: since(last.whenMs),
      pings: { a: pings.a, b: pings.b },
    },
    steps,
  };
}

/** Every string inside a value, with the path to it. */
function strings(value, path, found = []) {
  if (typeof value === 'string') found.push([path, value]);
  else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) strings(child, `${path}.${key}`, found);
  }
  return found;
}

/**
 * @param {any} transcript
 * @returns {string[]} the problems, empty when the transcript is valid
 */
export function validateTranscript(transcript) {
  const problems = [];
  const need = (object, keys, where) => {
    for (const key of keys) {
      if (object?.[key] === undefined) problems.push(`${where}: no ${key}`);
    }
  };
  need(
    transcript,
    ['name', 'server', 'recorded', 'expect', 'why', 'followup', 'me', 'start', 'steps'],
    'file',
  );
  need(transcript?.start, ['state', 'positionMs', 'activityMs', 'pings'], 'start');
  need(transcript?.start?.pings, ['a', 'b'], 'start pings');
  if (!EXPECTATIONS.includes(transcript?.expect)) {
    problems.push(`file: expect is "${transcript?.expect}", not match or differs`);
  }
  if (transcript?.expect === 'differs' && !transcript.why) {
    problems.push('file: a differs file needs a why');
  }
  for (const [index, step] of (transcript?.steps ?? []).entries()) {
    const where = `step ${index}`;
    need(step, ['atMs', 'frames'], where);
    need(step.frames, ['a', 'b'], `${where} frames`);
    if (step.request === undefined) {
      if (step.waitMs === undefined) problems.push(`${where}: neither a request nor a waitMs`);
      continue;
    }
    need(step, ['from'], where);
    if (WITH_POSITION.includes(step.request)) need(step, ['positionMs'], where);
    if (REPORTS.includes(step.request)) need(step, ['isPlaying', 'whenMs'], where);
  }
  for (const [path, value] of strings(transcript, 'file')) {
    if (PRIVATE_VALUE.some((pattern) => pattern.test(value))) {
      problems.push(`${path}: looks like an address or an id`);
    }
  }
  return problems;
}
