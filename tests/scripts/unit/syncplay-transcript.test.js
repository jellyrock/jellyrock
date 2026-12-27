/**
 * The pure half of `npm run syncplay:record-server`. See `scripts/lib/syncplay-transcript.js`.
 */
import { describe, expect, it } from 'vitest';

import { buildTranscript, validateTranscript } from '../../../scripts/lib/syncplay-transcript.js';

const T0 = 1_000_000;
const scenario = { name: 'pause-then-play', expect: 'match', me: 'a' };

const command = (at, who, name, positionMs, whenMs = at, emittedMs = at) => ({
  kind: 'command',
  at: T0 + at,
  who,
  command: name,
  positionMs,
  whenMs: T0 + whenMs,
  emittedMs: T0 + emittedMs,
});
const state = (at, who, name, reason) => ({
  kind: 'state',
  at: T0 + at,
  who,
  state: name,
  reason,
});
const sent = (at, who, request, more = {}) => ({
  kind: 'sent',
  at: T0 + at,
  who,
  request,
  ...more,
});

const setup = [
  command(1000, 'a', 'Unpause', 60000.4, 1500),
  { kind: 'start', at: T0 + 6000, state: 'Playing' },
];

const build = (rows) =>
  buildTranscript({
    scenario,
    pings: { a: 10, b: null },
    serverVersion: '12.4.0',
    recorded: '2026-12-24',
    t0: T0,
    rows,
  });

describe('buildTranscript', () => {
  it('takes the start from the last command before the scripted part', () => {
    expect(build(setup).start).toEqual({
      state: 'Playing',
      positionMs: 60000,
      activityMs: 1500,
      pings: { a: 10, b: null },
    });
  });

  it('dates a request by the first command emitted for it, else by when it was sent', () => {
    const { steps } = build([
      ...setup,
      sent(7000, 'b', 'Pause'),
      state(7010, 'a', 'Paused', 'Pause'),
      command(7012, 'a', 'Pause', 65500, 7005, 7006),
      command(7011, 'b', 'Pause', 65500, 7005, 7004),
      sent(8000, 'b', 'Pause'),
      state(8010, 'a', 'Paused', 'Pause'),
    ]);
    expect(steps.map((step) => step.atMs)).toEqual([7004, 8000]);
  });

  it('gives each step the frames received until the next one, per member in arrival order', () => {
    const { steps } = build([
      ...setup,
      sent(7000, 'a', 'Buffering', { positionMs: 65000.6, isPlaying: false, whenMs: T0 + 6999 }),
      state(7010, 'a', 'Waiting', 'Buffer'),
      command(7011, 'b', 'Pause', 66000, 7005, 7005),
      state(7012, 'b', 'Waiting', 'Buffer'),
      sent(9000, 'a', 'Ready', { positionMs: 66000, isPlaying: false, whenMs: T0 + 8999 }),
      command(9010, 'a', 'Unpause', 66000, 9500, 9004),
    ]);
    expect(steps[0]).toEqual({
      atMs: 7005,
      from: 'a',
      request: 'Buffering',
      positionMs: 65001,
      isPlaying: false,
      whenMs: 6999,
      frames: {
        a: [{ kind: 'state', state: 'Waiting', reason: 'Buffer' }],
        b: [
          { kind: 'command', command: 'Pause', positionMs: 66000, whenMs: 7005 },
          { kind: 'state', state: 'Waiting', reason: 'Buffer' },
        ],
      },
    });
    expect(steps[1].frames).toEqual({
      a: [{ kind: 'command', command: 'Unpause', positionMs: 66000, whenMs: 9500 }],
      b: [],
    });
  });

  it('writes a wait as its own step', () => {
    const { steps } = build([
      ...setup,
      { kind: 'wait', at: T0 + 7000, waitMs: 35000 },
      command(37000, 'a', 'Unpause', 66000, 37500, 36990),
    ]);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ atMs: 7000, waitMs: 35000, firedAtMs: 36990 });
    expect(steps[0]).not.toHaveProperty('request');
    expect(steps[0].frames.a).toHaveLength(1);
  });

  it('gives a wait with no command no firedAtMs', () => {
    const { steps } = build([
      ...setup,
      { kind: 'wait', at: T0 + 7000, waitMs: 35000 },
      state(37000, 'a', 'Paused', 'Pause'),
    ]);
    expect(steps[0]).not.toHaveProperty('firedAtMs');
  });

  it('refuses a frame that arrives before the first step', () => {
    expect(() => build([...setup, state(7000, 'a', 'Paused', 'Pause')])).toThrow(/first step/);
  });
});

describe('validateTranscript', () => {
  const valid = () =>
    build([...setup, sent(7000, 'b', 'Pause'), { kind: 'wait', at: T0 + 8000, waitMs: 10 }]);

  it('accepts a whole transcript', () => {
    expect(validateTranscript(valid())).toEqual([]);
  });

  it.each([
    ['a missing field', (t) => delete t.me, 'file: no me'],
    ['a missing start field', (t) => delete t.start.activityMs, 'start: no activityMs'],
    ['no pings', (t) => delete t.start.pings, 'start: no pings'],
    ['a member with no ping entry', (t) => delete t.start.pings.b, 'start pings: no b'],
    ['an unknown expect', (t) => (t.expect = 'maybe'), 'not match or differs'],
    ['a differs with no why', (t) => (t.expect = 'differs'), 'needs a why'],
    ['an empty step', (t) => delete t.steps[1].waitMs, 'neither a request nor a waitMs'],
    ['a report with no When', (t) => (t.steps[0].request = 'Ready'), 'step 0: no whenMs'],
    ['a URL', (t) => (t.why = 'see http://example.test'), 'file.why: looks like'],
    ['an IP address', (t) => (t.why = 'at 10.0.0.1'), 'file.why: looks like'],
    ['an id', (t) => (t.name = '0123456789abcdef0123456789abcdef'), 'file.name: looks like'],
  ])('reports %s', (_, breakIt, problem) => {
    const transcript = valid();
    breakIt(transcript);
    expect(validateTranscript(transcript).join('\n')).toContain(problem);
  });
});
