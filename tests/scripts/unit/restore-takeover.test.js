/**
 * Gate on the decisions the restore helper makes after an entry point hands off: it takes
 * only the owner's snapshot, never restores while Vitest or the owner can still write the
 * registry, and reports and frees the lock only once the owner is gone. Every process, device and
 * clock call is a fake, so the 15 s wait costs nothing here.
 */
import { describe, it, expect } from 'vitest';
import {
  runTakeover,
  onTakeoverCrash,
  takeoverArgs,
  takeoverWithoutSnapshot,
  launchIfAbsent,
  restoreRecovery,
  GROUP_EXIT_WAIT_MS,
} from '../../../scripts/lib/restore-takeover.js';

const OWNER = 4242;
const GROUP = 5151;
const STARTED = '2026-12-18T22:00:00.000Z';
const SNAPSHOT = { file: '/tmp/registry-test.json', values: { JellyRock: { a: '1' } } };

/**
 * Fakes for `deps`. `groupExitsAt` is the fake time Vitest's group exits (Infinity: never,
 * until killed). `ownerExitsAt`, when set, is the fake time the owner exits, and replaces the
 * fixed `ownerAlive`; `ownerSurvivesKill` keeps it alive through a kill. `calls` records each
 * call in order, so a test can check what ran before what.
 */
function fakes({
  groupExitsAt = 0,
  ownerAlive = false,
  ownerExitsAt,
  ownerSurvivesKill = false,
  adoptThrows = null,
  restoreThrows = null,
  ensureThrows = null,
} = {}) {
  let clock = 0;
  let killed = false;
  let ownerKilled = false;
  const calls = [];
  const lines = { log: [], error: [] };
  const deps = {
    adopt: (owner, file) => {
      calls.push(['adopt', owner, file]);
      if (adoptThrows) throw new Error(adoptThrows);
    },
    groupGone: () => killed || clock >= groupExitsAt,
    killGroup: (pgid) => {
      calls.push(['killGroup', pgid, clock]);
      killed = true;
    },
    ensureChannel: async () => {
      calls.push(['ensureChannel', clock]);
      if (ensureThrows) throw new Error(ensureThrows);
    },
    restore: async (values) => {
      calls.push(['restore', values, clock]);
      if (restoreThrows) throw new Error(restoreThrows);
    },
    relaunch: async () => calls.push(['relaunch']),
    killOwner: (pid) => {
      calls.push(['killOwner', pid, clock]);
      ownerKilled = !ownerSurvivesKill;
    },
    ownerAlive: (pid) => {
      calls.push(['ownerAlive', pid]);
      if (ownerExitsAt === undefined) return ownerAlive;
      return !ownerKilled && clock < ownerExitsAt;
    },
    release: async () => calls.push(['release']),
    sleep: async (ms) => {
      clock += ms;
    },
    now: () => clock,
    log: (line) => lines.log.push(line),
    error: (line) => lines.error.push(line),
  };
  const names = () => calls.map((c) => c[0]);
  return { deps, calls, lines, names };
}

const run = (deps, { releaseLock = true, crashed } = {}) =>
  runTakeover({
    owner: OWNER,
    crashed,
    waitGroup: GROUP,
    releaseLock,
    lockStartedAt: STARTED,
    snapshot: SNAPSHOT,
    deps,
  });

describe('runTakeover', () => {
  it("refuses a snapshot the runner doesn't own, touching nothing else", async () => {
    const f = fakes({ adoptThrows: 'its owner is pid 1, not 4242' });
    expect(await run(f.deps)).toBe(1);
    expect(f.names()).toEqual(['adopt']);
    expect(f.lines.error.join('\n')).toMatch(/\[rta-restore\].*owner is pid 1/);
  });

  it.each([
    ['owner', 0],
    ['owner', Number.NaN],
    ['waitGroup', 0],
    ['waitGroup', 1],
    ['waitGroup', Number.NaN],
  ])('refuses %s %s, touching nothing', async (field, value) => {
    const f = fakes();
    const args = {
      owner: OWNER,
      waitGroup: GROUP,
      releaseLock: true,
      lockStartedAt: STARTED,
      snapshot: SNAPSHOT,
    };
    expect(await runTakeover({ ...args, [field]: value, deps: f.deps })).toBe(1);
    expect(f.names()).toEqual([]);
    expect(f.lines.error.join('\n')).toMatch(/\[rta-restore\].*process id above 1/);
  });

  it('adopts the snapshot by the runner pid and file before anything else', async () => {
    const f = fakes();
    await run(f.deps);
    expect(f.calls[0]).toEqual(['adopt', OWNER, SNAPSHOT.file]);
  });

  it('waits for Vitest to exit, then restores without killing it', async () => {
    const f = fakes({ groupExitsAt: 2_000 });
    expect(await run(f.deps)).toBe(0);
    expect(f.names()).not.toContain('killGroup');
    const restore = f.calls.find((c) => c[0] === 'restore');
    expect(restore[1]).toEqual(SNAPSHOT.values);
    expect(restore[2]).toBeGreaterThanOrEqual(2_000);
  });

  it('kills a group still running after the wait, and restores only after the kill', async () => {
    const f = fakes({ groupExitsAt: Infinity });
    expect(await run(f.deps)).toBe(0);
    const kill = f.calls.find((c) => c[0] === 'killGroup');
    expect(kill[1]).toBe(GROUP);
    expect(kill[2]).toBeGreaterThanOrEqual(GROUP_EXIT_WAIT_MS);
    expect(f.names()).toContain('killGroup');
    expect(f.names()).toContain('restore');
    expect(f.names().indexOf('killGroup')).toBeLessThan(f.names().indexOf('restore'));
  });

  it('leaves the report and the lock to a runner that is still alive', async () => {
    const f = fakes({ ownerAlive: true });
    expect(await run(f.deps)).toBe(0);
    expect(f.names()).not.toContain('release');
    expect(f.lines.log).toEqual([]);
  });

  it('reports and frees the lock itself when the runner is gone', async () => {
    const f = fakes({ ownerAlive: false });
    expect(await run(f.deps)).toBe(0);
    expect(f.names()).toContain('release');
    expect(f.lines.log.join('\n')).toMatch(/\[rta-restore\] device registry restored/);
  });

  it('keeps the lock when the runner held none', async () => {
    const f = fakes({ ownerAlive: false });
    await run(f.deps, { releaseLock: false });
    expect(f.names()).not.toContain('release');
  });

  it('checks the runner only after the restore, so a runner killed mid-restore is seen', async () => {
    const f = fakes();
    await run(f.deps);
    expect(f.names()).toContain('ownerAlive');
    expect(f.names()).toContain('restore');
    expect(f.names().indexOf('ownerAlive')).toBeGreaterThan(f.names().indexOf('restore'));
  });

  it('prints a failed restore even while the runner is alive, and still relaunches', async () => {
    const f = fakes({ ownerAlive: true, restoreThrows: 'restoreRegistry failed after 3 attempts' });
    expect(await run(f.deps)).toBe(1);
    expect(f.names()).toContain('relaunch');
    expect(f.lines.error.join('\n')).toMatch(/failed after 3 attempts/);
    expect(f.lines.error.join('\n')).not.toMatch(/Recover/);
  });

  it('tells a lone operator how to recover from a failed restore, and frees the lock', async () => {
    const f = fakes({ ownerAlive: false, restoreThrows: 'nope' });
    expect(await run(f.deps)).toBe(1);
    expect(f.lines.error.join('\n')).toMatch(/Recover: npm run rta:restore/);
    expect(f.names()).toContain('release');
  });

  it('after a recorded crash, tells a lone operator to fix the crash and rerun test:rta', async () => {
    const f = fakes({ ownerAlive: false, restoreThrows: 'nope' });
    expect(await run({ ...f.deps }, { crashed: true })).toBe(1);
    const out = f.lines.error.join('\n');
    expect(out).toContain('npm run test:rta');
    expect(out).not.toContain('npm run rta:restore');
  });
});

describe('runTakeover, waiting for the owner', () => {
  const runOwner = (deps, { releaseLock = true } = {}) =>
    runTakeover({
      owner: OWNER,
      waitOwner: true,
      releaseLock,
      lockStartedAt: STARTED,
      snapshot: SNAPSHOT,
      deps,
    });

  it('waits for the owner to exit, then restores, reports and frees the lock', async () => {
    const f = fakes({ ownerExitsAt: 2_000 });
    expect(await runOwner(f.deps)).toBe(0);
    expect(f.names()).not.toContain('killOwner');
    const restore = f.calls.find((c) => c[0] === 'restore');
    expect(restore[2]).toBeGreaterThanOrEqual(2_000);
    expect(f.names()).toContain('release');
    expect(f.names()).toContain('restore');
    expect(f.names().indexOf('release')).toBeGreaterThan(f.names().indexOf('restore'));
    expect(f.lines.log.join('\n')).toMatch(/device registry restored: left as found/);
  });

  it('kills an owner still alive after the wait, and restores only after the kill', async () => {
    const f = fakes({ ownerExitsAt: Infinity });
    expect(await runOwner(f.deps)).toBe(0);
    expect(f.names()).toContain('killOwner');
    const kill = f.calls.find((c) => c[0] === 'killOwner');
    expect(kill[1]).toBe(OWNER);
    expect(kill[2]).toBeGreaterThanOrEqual(GROUP_EXIT_WAIT_MS);
    expect(f.names()).toContain('restore');
    expect(f.names().indexOf('killOwner')).toBeLessThan(f.names().indexOf('restore'));
    expect(f.names()).not.toContain('killGroup');
  });

  it('never restores or frees the lock while the owner survives the kill', async () => {
    const f = fakes({ ownerExitsAt: Infinity, ownerSurvivesKill: true });
    expect(await runOwner(f.deps)).toBe(1);
    expect(f.names()).toContain('killOwner');
    expect(f.names()).not.toContain('restore');
    expect(f.names()).not.toContain('release');
    expect(f.lines.error.join('\n')).toMatch(/still running after a kill/);
  });

  it.each([
    ['both modes', { waitGroup: GROUP, waitOwner: true }],
    ['neither mode', {}],
  ])('refuses %s, touching nothing', async (_, modes) => {
    const f = fakes();
    expect(
      await runTakeover({
        owner: OWNER,
        releaseLock: true,
        lockStartedAt: STARTED,
        snapshot: SNAPSHOT,
        ...modes,
        deps: f.deps,
      }),
    ).toBe(1);
    expect(f.names()).toEqual([]);
    expect(f.lines.error.join('\n')).toMatch(/exactly one of --wait-group=<pgid> and --wait-owner/);
  });

  it('still refuses a low owner pid', async () => {
    const f = fakes();
    expect(
      await runTakeover({
        owner: 1,
        waitOwner: true,
        releaseLock: true,
        lockStartedAt: STARTED,
        snapshot: SNAPSHOT,
        deps: f.deps,
      }),
    ).toBe(1);
    expect(f.names()).toEqual([]);
  });
});

describe('takeoverWithoutSnapshot', () => {
  it('waits for an owner that restored itself, then frees its lock', async () => {
    const f = fakes({ ownerExitsAt: 1_000 });
    expect(
      await takeoverWithoutSnapshot({
        owner: OWNER,
        waitOwner: true,
        releaseLock: true,
        lockStartedAt: STARTED,
        deps: f.deps,
      }),
    ).toBe(0);
    expect(f.names()).toContain('release');
    expect(f.names()).not.toContain('killOwner');
  });

  it('keeps the lock while the owner survives the kill', async () => {
    const f = fakes({ ownerExitsAt: Infinity, ownerSurvivesKill: true });
    expect(
      await takeoverWithoutSnapshot({
        owner: OWNER,
        waitOwner: true,
        releaseLock: true,
        lockStartedAt: STARTED,
        deps: f.deps,
      }),
    ).toBe(1);
    expect(f.names()).not.toContain('release');
  });

  it('keeps the lock when the owner held none', async () => {
    const f = fakes({ ownerExitsAt: 0 });
    await takeoverWithoutSnapshot({
      owner: OWNER,
      waitOwner: true,
      releaseLock: false,
      deps: f.deps,
    });
    expect(f.names()).not.toContain('release');
  });

  it("leaves a group hand-off's lock to the runner, which is waiting on this helper", async () => {
    const f = fakes({ ownerAlive: true });
    expect(
      await takeoverWithoutSnapshot({
        owner: OWNER,
        waitGroup: GROUP,
        releaseLock: true,
        lockStartedAt: STARTED,
        deps: f.deps,
      }),
    ).toBe(0);
    expect(f.names()).toEqual([]);
  });
});

describe('starting the channel before the restore', () => {
  it('runs after the group wait and before the restore', async () => {
    const f = fakes({ groupExitsAt: 2_000 });
    expect(await run(f.deps)).toBe(0);
    expect(f.names()).toContain('ensureChannel');
    expect(f.names()).toContain('restore');
    expect(f.names().indexOf('ensureChannel')).toBeLessThan(f.names().indexOf('restore'));
    expect(f.calls.find((c) => c[0] === 'ensureChannel')[1]).toBeGreaterThanOrEqual(2_000);
  });

  it('runs after the owner wait and before the restore', async () => {
    const f = fakes({ ownerExitsAt: 2_000 });
    await runTakeover({
      owner: OWNER,
      waitOwner: true,
      releaseLock: false,
      snapshot: SNAPSHOT,
      deps: f.deps,
    });
    expect(f.names()).toContain('ensureChannel');
    expect(f.names()).toContain('restore');
    expect(f.names().indexOf('ensureChannel')).toBeLessThan(f.names().indexOf('restore'));
    expect(f.calls.find((c) => c[0] === 'ensureChannel')[1]).toBeGreaterThanOrEqual(2_000);
  });

  it('is not reached while the owner survives the kill', async () => {
    const f = fakes({ ownerExitsAt: Infinity, ownerSurvivesKill: true });
    await runTakeover({
      owner: OWNER,
      waitOwner: true,
      releaseLock: false,
      snapshot: SNAPSHOT,
      deps: f.deps,
    });
    expect(f.names()).not.toContain('ensureChannel');
  });

  it('still restores when the probe or launch fails, and the restore reports its own result', async () => {
    const f = fakes({ ensureThrows: 'ECP launch refused' });
    expect(await run(f.deps)).toBe(0);
    expect(f.names()).toContain('restore');
    expect(f.lines.error.join('\n')).toMatch(/could not start the channel: ECP launch refused/);
    expect(f.lines.log.join('\n')).toMatch(/device registry restored/);
  });

  it('launches the channel when nothing is listening', async () => {
    const launched = [];
    await launchIfAbsent({ resident: async () => false, launch: async () => launched.push(1) });
    expect(launched).toHaveLength(1);
  });

  it('leaves a running channel alone', async () => {
    const launched = [];
    await launchIfAbsent({ resident: async () => true, launch: async () => launched.push(1) });
    expect(launched).toHaveLength(0);
  });

  it('relaunches a resident channel after a recorded crash, without asking', async () => {
    const launched = [];
    const asked = [];
    await launchIfAbsent({
      resident: async () => asked.push(1) && true,
      launch: async () => launched.push(1),
      crashed: true,
    });
    expect(launched).toHaveLength(1);
    expect(asked).toHaveLength(0);
  });

  it('passes a failed launch to its caller', async () => {
    await expect(
      launchIfAbsent({
        resident: async () => false,
        launch: async () => {
          throw new Error('ECP launch refused');
        },
      }),
    ).rejects.toThrow('ECP launch refused');
  });
});

describe('takeoverArgs', () => {
  it('builds the group form, naming the lock holder with --release-lock', () => {
    expect(
      takeoverArgs({ owner: OWNER, waitGroup: GROUP, releaseLock: true, lockStartedAt: STARTED }),
    ).toEqual([
      '--takeover',
      `--owner=${OWNER}`,
      `--wait-group=${GROUP}`,
      '--release-lock',
      `--lock-started=${STARTED}`,
    ]);
  });

  it('builds the owner form, with no lock flags when no lock is held', () => {
    expect(
      takeoverArgs({ owner: OWNER, waitOwner: true, releaseLock: false, lockStartedAt: STARTED }),
    ).toEqual(['--takeover', `--owner=${OWNER}`, '--wait-owner']);
  });

  it('adds --relaunch when the run recorded an app crash', () => {
    const args = takeoverArgs({
      owner: OWNER,
      waitGroup: GROUP,
      releaseLock: false,
      relaunch: true,
    });
    expect(args.at(-1)).toBe('--relaunch');
    expect(takeoverArgs({ owner: OWNER, waitGroup: GROUP, releaseLock: false })).not.toContain(
      '--relaunch',
    );
  });
});

describe('the lock holder argument', () => {
  it('refuses --release-lock without the holder start time, touching nothing', async () => {
    const f = fakes();
    expect(
      await runTakeover({
        owner: OWNER,
        waitOwner: true,
        releaseLock: true,
        snapshot: SNAPSHOT,
        deps: f.deps,
      }),
    ).toBe(1);
    expect(f.names()).toEqual([]);
    expect(f.lines.error.join('\n')).toMatch(/--release-lock needs --lock-started=<iso>/);
  });

  it('refuses it in a hand-off with no snapshot too', async () => {
    const f = fakes();
    expect(
      await takeoverWithoutSnapshot({
        owner: OWNER,
        waitOwner: true,
        releaseLock: true,
        deps: f.deps,
      }),
    ).toBe(1);
    expect(f.names()).toEqual([]);
  });

  it('needs no start time without --release-lock', async () => {
    const f = fakes({ ownerExitsAt: 0 });
    expect(
      await runTakeover({
        owner: OWNER,
        waitOwner: true,
        releaseLock: false,
        snapshot: SNAPSHOT,
        deps: f.deps,
      }),
    ).toBe(0);
  });
});

describe('onTakeoverCrash', () => {
  const crash = (f, { snapshotLeft = true, releaseLock = true, release, crashed } = {}) =>
    onTakeoverCrash({
      event: 'uncaughtException',
      err: new Error('read ECONNRESET'),
      owner: OWNER,
      releaseLock,
      crashed,
      deps: { ...f.deps, snapshotLeft: () => snapshotLeft, ...(release && { release }) },
    });

  it('reports a failed restore and the recover command when the snapshot is left', async () => {
    const f = fakes();
    expect(await crash(f)).toBe(1);
    const out = f.lines.error.join('\n');
    expect(out).toMatch(/\[rta-restore\] uncaughtException: read ECONNRESET/);
    expect(out).toMatch(/the restore failed. Recover: npm run rta:restore/);
  });

  it('after a recorded crash, names the fix-and-rerun recovery', async () => {
    const f = fakes();
    expect(await crash(f, { crashed: true })).toBe(1);
    expect(f.lines.error.join('\n')).toContain('npm run test:rta');
  });

  it('reports the registry restored when the snapshot is gone', async () => {
    const f = fakes();
    expect(await crash(f, { snapshotLeft: false })).toBe(1);
    expect(f.lines.log.join('\n')).toMatch(/device registry restored: left as found/);
    expect(f.lines.error.join('\n')).not.toMatch(/Recover/);
  });

  it('frees the lock when the runner is gone and it held one', async () => {
    const f = fakes({ ownerAlive: false });
    await crash(f);
    expect(f.names()).toContain('release');
  });

  it('keeps the lock when the runner is alive', async () => {
    const f = fakes({ ownerAlive: true });
    await crash(f);
    expect(f.names()).not.toContain('release');
  });

  it('keeps the lock when the runner held none', async () => {
    const f = fakes({ ownerAlive: false });
    await crash(f, { releaseLock: false });
    expect(f.names()).not.toContain('release');
  });

  it('prints the could-not-release line and still resolves 1 when the release fails', async () => {
    const f = fakes({ ownerAlive: false });
    const release = async () => {
      throw new Error('busy');
    };
    expect(await crash(f, { release })).toBe(1);
    expect(f.lines.error.join('\n')).toMatch(/could not release the device lock: busy/);
  });
});

describe('restoreRecovery', () => {
  it('sends a crashed build to a fix and a test:rta rerun', () => {
    const out = restoreRecovery(true);
    expect(out).toContain('npm run test:rta');
    expect(out).not.toContain('rta:restore');
  });

  it('keeps rta:restore when no crash was recorded', () => {
    expect(restoreRecovery(false)).toBe('Recover: npm run rta:restore');
  });
});
