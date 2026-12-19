/**
 * Gate on what a stop does to an entry point that drives the device from its own process
 * (`capture-screenshots.js`, the demo runner): before the snapshot it frees the lock and
 * exits; once a restore is pending it closes the run, hands the restore to a helper that
 * keeps the lock, and exits. No real signal, spawn or exit happens here.
 */
import { describe, it, expect } from 'vitest';
import { createStopHandler } from '../../../scripts/lib/restore-on-stop.js';
import { RUN_OUTCOMES } from '../../../scripts/run-record.js';

const PID = 4242;
const HELPER = 9191;
const STARTED = '2026-12-18T22:00:00.000Z';

function fakes({ pending = true, held = true, spawnThrows = null } = {}) {
  let clock = 0;
  const calls = [];
  const lines = { log: [], error: [] };
  const lock = {
    held,
    meta: { holder: { pid: PID, startedAt: STARTED } },
    release: async () => calls.push(['release']),
  };
  const run = { close: (outcome) => calls.push(['close', outcome]) };
  const deps = {
    pid: PID,
    now: () => clock,
    spawnHelper: (args) => {
      calls.push(['spawn', args]);
      if (spawnThrows) throw new Error(spawnThrows);
      return HELPER;
    },
    exit: (code) => calls.push(['exit', code]),
    log: (line) => lines.log.push(line),
    error: (line) => lines.error.push(line),
  };
  const handler = createStopHandler({
    name: 'capture',
    lock,
    run,
    restorePending: () => pending,
    deps,
  });
  const names = () => calls.map((c) => c[0]);
  return { handler, calls, lines, names, tick: (ms) => (clock += ms) };
}

describe('createStopHandler', () => {
  it('with a restore pending: closes interrupted, hands off once, keeps the lock, exits 130', async () => {
    const f = fakes();
    await f.handler('SIGINT');
    expect(f.calls).toEqual([
      ['close', RUN_OUTCOMES.INTERRUPTED],
      [
        'spawn',
        [
          '--takeover',
          `--owner=${PID}`,
          '--wait-owner',
          '--release-lock',
          `--lock-started=${STARTED}`,
        ],
      ],
      ['exit', 130],
    ]);
    expect(f.names()).not.toContain('release');
    expect(f.lines.log.join('\n')).toMatch(
      new RegExp(`helper \\(pid ${HELPER}\\).*kill ${HELPER}, then npm run rta:restore`),
    );
  });

  it('passes no --release-lock when the run holds no lock', async () => {
    const f = fakes({ held: false });
    await f.handler('SIGTERM');
    const spawn = f.calls.find((c) => c[0] === 'spawn');
    expect(spawn[1]).not.toContain('--release-lock');
  });

  it('with nothing pending: releases the lock, then exits 130, and starts no helper', async () => {
    const f = fakes({ pending: false });
    await f.handler('SIGINT');
    expect(f.calls).toEqual([['release'], ['exit', 130]]);
  });

  it('starts one helper for a stop npm delivers twice', async () => {
    const f = fakes();
    const first = f.handler('SIGINT');
    f.tick(10);
    await f.handler('SIGINT');
    await first;
    expect(f.calls.filter((c) => c[0] === 'spawn')).toHaveLength(1);
    expect(f.calls.filter((c) => c[0] === 'exit')).toHaveLength(1);
  });

  it('exits on a later stop without waiting on a release that hangs', async () => {
    const f = fakes({ pending: false });
    f.handler('SIGINT'); // its release never settles in this test's view
    f.tick(1_000);
    await f.handler('SIGINT');
    expect(f.calls.filter((c) => c[0] === 'exit')).toHaveLength(2);
    expect(f.lines.log.join('\n')).toMatch(/second SIGINT: leaving without releasing/);
  });

  it('frees the lock and names the repair when the helper cannot start', async () => {
    const f = fakes({ spawnThrows: 'spawn ENOENT' });
    await f.handler('SIGINT');
    expect(f.names()).toEqual(['close', 'spawn', 'release', 'exit']);
    expect(f.lines.error.join('\n')).toMatch(/could not start the restore helper: spawn ENOENT/);
    expect(f.lines.error.join('\n')).toMatch(/Recover: npm run rta:restore/);
  });
});
