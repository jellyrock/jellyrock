/**
 * Hardware-free gate on the run record: the hour-boundary predicate, the
 * per-run-kind directory split, the append/read/reset round-trip, the run ledger,
 * the printed summary, and the begin/end lifecycle that resolves where all of it
 * lands.
 *
 * These are the parts a device run cannot check for you. The hour-crossing flag in
 * particular is a claim about a fixture that resets on the hour. If it were only
 * ever eyeballed, the one time it mattered would be the run where it was wrong,
 * and the whole point is to attribute a failure nobody was watching.
 *
 * `.test.js` (Vitest, `npm run test:scripts`, no device), distinct from the
 * `.spec.js` files under `tests/rta/specs/`, which drive real hardware.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { gitSafeEnv, GIT_REPO_ENV_VARS } from './_helpers/git-env.js';
import {
  crossesHourBoundary,
  appendJsonLine,
  readFailures,
  readRuns,
  resetFailures,
  runDir,
  summarizeRun,
  formatRunSummary,
  HOURLY_RESET_NOTE,
  RUN_OUTCOMES,
  SAMPLE_OUTCOMES,
  FAILURE_KINDS,
  BLOCKING_KINDS,
  isUnknownKind,
  markRecorded,
  isRecordedFailure,
  wasBlocked,
  rtaRunOutcome,
  foldAssertions,
  recordAssertion,
  readAssertions,
  foldResolutions,
  foldImages,
  recordImages,
  readImages,
  resetImages,
  recordTiming,
  readTimings,
  resetTimings,
  foldTimings,
} from '../../../scripts/run-record.js';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/**
 * Failure-kind slugs as LITERALS in the RECORD-SHAPE tests below, on purpose.
 *
 * The record round-trip, the ledger and the summary all treat `kind` as an opaque
 * string: that is the point of the module split (`decisions.md` ->
 * `run-record-per-run-kind`), and what lets the Rooibos runner share this record
 * without dragging the RTA harness in. Spelling them out keeps those tests honest
 * about handling ANY slug, including one this file has never heard of.
 *
 * That is a statement about the record's plumbing, not about the registry. The
 * registry itself now LIVES in `run-record.js`: it grew a second producer
 * (`tests/rta/lib/jellyfin.js`, a pure REST helper that must not import the device
 * client to reach it), so it moved to the module both sides can import. Its own
 * invariants are gated below, beside the definition; `FAILURE_KINDS` is imported for
 * those, which costs nothing now that reaching it no longer means loading
 * `roku-test-automation`.
 */
const WAIT_FOR_TIMEOUT = 'wait-for-timeout';
const WAIT_FOCUSED_TIMEOUT = 'wait-focused-timeout';
const GRID_LOAD_TIMEOUT = 'grid-load-timeout';
const DETAIL_ROW_NOT_FOUND = 'detail-row-not-found';

let tmpDir;
let file;

const recordFailure = (entry, target) => appendJsonLine(target, entry);

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-diag-'));
  file = path.join(tmpDir, 'nested', 'failures.jsonl');
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('crossesHourBoundary', () => {
  it('flags a run that straddles the top of the hour', () => {
    // The shape that motivates this: a ~13-minute suite starting after ~:46 has
    // the demo server's top-of-hour reset land mid-run, changing the server's own
    // content and any state the run created through the app.
    expect(crossesHourBoundary('2026-08-10T14:52:00Z', '2026-08-10T15:04:00Z')).toBe(true);
  });

  it('does not flag a long run that stays inside one hour', () => {
    expect(crossesHourBoundary('2026-08-10T14:01:00Z', '2026-08-10T14:59:59Z')).toBe(false);
  });

  it('flags a run ending exactly on the hour boundary', () => {
    expect(crossesHourBoundary('2026-08-10T14:59:00Z', '2026-08-10T15:00:00Z')).toBe(true);
  });

  it('does not flag #800 s window, which never crossed :00', () => {
    // 15:45–15:52 UTC: the run whose red is still unattributed. If this said
    // true it would hand that investigation a cause it does not have.
    expect(crossesHourBoundary('2026-08-10T15:45:00Z', '2026-08-10T15:52:00Z')).toBe(false);
  });

  it('returns false rather than throwing on an unparseable instant', () => {
    expect(crossesHourBoundary(undefined, '2026-08-10T15:00:00Z')).toBe(false);
    expect(crossesHourBoundary('2026-08-10T14:00:00Z', 'not-a-date')).toBe(false);
  });
});

describe('runDir — one directory per run kind', () => {
  // `writeRunMeta` is a full overwrite, so a shared path meant any device run
  // destroyed the previous one's record. These assertions ARE that guarantee.
  it('gives each device entry point its own directory', () => {
    const dirs = ['test:rta', 'capture-screenshots', 'demo', 'run-roku-tests'].map(runDir);
    expect(new Set(dirs).size).toBe(4);
  });

  it('keeps the Rooibos runner out of a path named for the RTA harness', () => {
    expect(runDir('run-roku-tests')).toBe(path.join('out', 'device'));
    expect(runDir('run-roku-tests')).not.toContain('rta');
  });

  it('shares one directory between the suite and its watch mode', () => {
    // Same records, same consumer: only the summary differs.
    expect(runDir('test:rta:tdd')).toBe(runDir('test:rta'));
  });

  it('gives an UNMAPPED run kind its own directory rather than aliasing onto rta', () => {
    // A default of `out/rta` would silently reintroduce the exact clobber the
    // split removes, and it would do so for the case nobody tested.
    const dir = runDir('some:new/runner');
    expect(dir).not.toBe(runDir('test:rta'));
    expect(dir).toBe(path.join('out', 'run-some-new-runner'));
  });
});

describe('the failure record round-trip', () => {
  it('creates the directory and appends one line per failure', () => {
    recordFailure({ kind: 'detail-row-not-found', at: '2026-08-10T15:02:00Z' }, file);
    recordFailure({ kind: 'wait-for-timeout', at: '2026-08-10T15:03:00Z' }, file);
    const read = readFailures(file);
    expect(read.map((f) => f.kind)).toEqual(['detail-row-not-found', 'wait-for-timeout']);
  });

  it('reads back an empty list when no run has written anything', () => {
    expect(readFailures(file)).toEqual([]);
  });

  it('skips a truncated final line instead of losing the whole file', () => {
    // What a SIGKILLed child leaves behind: the parent still needs the records
    // that did land.
    recordFailure({ kind: 'wait-for-timeout' }, file);
    fs.appendFileSync(file, '{"kind":"half-writ');
    expect(readFailures(file).map((f) => f.kind)).toEqual(['wait-for-timeout']);
  });

  it('reset drops a previous run s records', () => {
    recordFailure({ kind: 'stale' }, file);
    resetFailures(file);
    expect(readFailures(file)).toEqual([]);
  });

  it('reset is a no-op when there is nothing to clear', () => {
    expect(() => resetFailures(file)).not.toThrow();
  });
});

describe('the run ledger lives outside the build output directory', () => {
  // THE regression gate for a bug that shipped invisibly: the ledger was under
  // `out/`, and every `build*` npm script a device run uses opens with
  // `npx rimraf build/ out/`. `npm run test:rta` builds first, so the file was deleted
  // immediately before each run that was meant to append to it. The documented N-run
  // baseline would have ended with exactly one line, and nothing would have said so.

  // `DEVICE_STATE_IN_CHECKOUT=1` makes `LEDGER_ROOT` the RELATIVE path `.device-runs`,
  // so anything in here that opens a run resolves it against `process.cwd()` and
  // writes into the real checkout's ledger. Any block that calls `beginRun` needs its
  // own cwd: the lifecycle describe below chdir's for the same reason. Not optional
  // even where a case looks read-only: `close()` is what appends, and it is easy to
  // add a case that opens a run to reach the path it wants to assert on.
  let cwd;
  beforeEach(() => {
    cwd = process.cwd();
    process.chdir(tmpDir);
    process.env.DEVICE_STATE_IN_CHECKOUT = '1';
  });
  afterEach(() => {
    process.chdir(cwd);
    delete process.env.DEVICE_STATE_IN_CHECKOUT;
  });

  const buildScriptsWipeOut = () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    return Object.entries(pkg.scripts)
      .filter(([name]) => name.startsWith('build'))
      .filter(([, body]) => /rimraf[^&|]*\bout\//.test(body))
      .map(([name]) => name);
  };

  it('is not under out/, which every build script deletes', async () => {
    const { runsLedgerPath: ledgerPath } = await import('../../../scripts/run-record.js');
    expect(ledgerPath().startsWith(`out${path.sep}`)).toBe(false);
  });

  it('documents the reason: build scripts really do rimraf out/', () => {
    // Pinned against package.json rather than asserted in prose, so the day a
    // build stops wiping `out/` this says so instead of silently over-protecting.
    expect(buildScriptsWipeOut().length).toBeGreaterThan(0);
    expect(buildScriptsWipeOut()).toContain('build');
  });

  it('keeps the per-run files OUT of out/, because a concurrent wipe is not harmless', async () => {
    // This asserted the opposite until 2026-08-23, on the reasoning that the per-run
    // files "are truncated at open anyway, so a preceding wipe costs nothing". True of
    // ONE run at a time, and false the moment two overlap, which the locking model
    // permits, because the device lock is keyed per DEVICE and two runs from one
    // checkout against two Rokus both acquire cleanly.
    //
    // What that cost, both arms visible in the ledger: a `.177` run (21:04 to 21:24) and
    // a `.178` run (21:18 to 21:37) overlapped, the `.178` run hit a real failure at 21:19,
    // the `.177` run closed first and folded that failure into ITS summary, and the run
    // that actually failed closed with `failures: []`: a passing row carrying someone
    // else's failure, and a failed run with no device dump at all.
    const { failuresPath: fp } = await import('../../../scripts/run-record.js');
    expect(fp().startsWith(`out${path.sep}`)).toBe(false);
  });

  it('scopes the per-run files by device, so two devices cannot share one record', async () => {
    // Resolved through `beginRun`, because that is the branch that derives the durable
    // path. A bare call has no run to record against and lands in a throwaway dir
    // (see the test below). Two runs, two devices, two record directories: the whole
    // point, since the device LOCK is per-device and lets them overlap.
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.resetModules();
    const mod = await import('../../../scripts/run-record.js');
    const prevRecord = process.env.RTA_RECORD_DIR;
    delete process.env.RTA_RECORD_DIR;
    try {
      const a = mod.beginRun({
        serverResetsHourly: false,
        lock: { meta: { deviceKey: 'device-a' } },
        run: 'test:rta',
      });
      const aDir = a.recordDir;
      a.close();
      const b = mod.beginRun({
        serverResetsHourly: false,
        lock: { meta: { deviceKey: 'device-b' } },
        run: 'test:rta',
      });
      expect(b.recordDir).not.toBe(aDir);
      expect(aDir).toContain('device-a');
      b.close();
    } finally {
      if (prevRecord !== undefined) process.env.RTA_RECORD_DIR = prevRecord;
      vi.restoreAllMocks();
    }
  });

  it('writes NOWHERE durable when there is no run to record against', async () => {
    // Records belong to a run. Before they moved out of `out/`, a stray write was
    // swept by the next `npm run build`; moving them removed that sweep, and it bit
    // at once: two intermediate states in one session left 124 stray directories
    // under `.device-runs/`, named after test tmpdirs, that had to be hand-cleaned.
    // A fresh module: `beginRun` sets `activeRecordDir` as module state, and a
    // neighbouring test that opens a run would otherwise decide this one's answer.
    vi.resetModules();
    const mod = await import('../../../scripts/run-record.js');
    const prev = process.env.RTA_RECORD_DIR;
    delete process.env.RTA_RECORD_DIR;
    try {
      expect(mod.recordDir().startsWith(os.tmpdir())).toBe(true);
      expect(mod.recordDir()).not.toContain('.device-runs');
    } finally {
      if (prev !== undefined) process.env.RTA_RECORD_DIR = prev;
    }
  });

  it('keeps ONE ledger per run kind, not one per device — a baseline reads across them', async () => {
    const mod = await import('../../../scripts/run-record.js');
    const prev = process.env.RTA_DEVICE_KEY;
    try {
      process.env.RTA_DEVICE_KEY = 'device-a';
      const a = mod.runsLedgerPath();
      process.env.RTA_DEVICE_KEY = 'device-b';
      expect(mod.runsLedgerPath()).toBe(a);
    } finally {
      if (prev === undefined) delete process.env.RTA_DEVICE_KEY;
      else process.env.RTA_DEVICE_KEY = prev;
    }
  });
});

describe('the run ledger', () => {
  // The accumulator that makes an N-run baseline a read instead of N manual
  // copies. The run record is per-run and truncating, this one is not.
  it('accumulates one entry per run and survives a truncated line', () => {
    const ledger = path.join(tmpDir, 'runs.jsonl');
    appendJsonLine(ledger, summarizeRun({ startedAt: 'a', endedAt: 'b', run: 'test:rta' }));
    appendJsonLine(ledger, summarizeRun({ startedAt: 'c', endedAt: 'd', run: 'test:rta' }));
    fs.appendFileSync(ledger, '{"run":"half-writ');
    expect(readRuns(ledger).map((r) => r.startedAt)).toEqual(['a', 'c']);
  });
});

describe('the run lifecycle — where a run s records actually land', () => {
  // The rest of this file passes explicit file paths, which means the mechanism
  // that CHOOSES those paths had no gate: a regression in `getRunDir`'s precedence
  // would silently send a screenshots run's records into `out/rta/` (the exact
  // clobber the per-kind split exists to remove) with every other test still
  // green. These exercise the real relative-path resolution by chdir'ing into a
  // temp root, and re-import the module per case so the module-level run state
  // (active directory, start-time cache, close guard) cannot leak between them.
  const LOCK = { meta: { locked: true, mode: 'test', degraded: false } };
  let cwd;
  let maxListeners;

  const fresh = () => {
    vi.resetModules();
    return import('../../../scripts/run-record.js');
  };

  // Each `fresh()` mints a NEW module instance whose `netArmed` starts false, so
  // every one arms its own `process.on('exit')` net on the single real process,
  // and past ten of them Node warns about a listener leak. That warning is an
  // artifact of the harness, not of the module: production loads `run-record.js`
  // once per process and `netArmed` holds it to exactly one listener. Raised (and
  // restored) here rather than worked around in the module, so a genuine leak
  // warning elsewhere still means something.
  beforeAll(() => {
    maxListeners = process.getMaxListeners();
    process.setMaxListeners(maxListeners + 40);
  });
  afterAll(() => process.setMaxListeners(maxListeners));

  // In-checkout state, so each case's records land under its own temp root, never in the
  // per-user folder the other test files share.
  beforeEach(() => {
    cwd = process.cwd();
    process.chdir(tmpDir);
    delete process.env.RTA_RUN_DIR;
    process.env.DEVICE_STATE_IN_CHECKOUT = '1';
  });
  afterEach(() => {
    process.chdir(cwd);
    delete process.env.RTA_RUN_DIR;
    delete process.env.DEVICE_STATE_IN_CHECKOUT;
  });

  describe('getRunDir precedence', () => {
    it('falls back to out/rta for a bare read with no lifecycle', async () => {
      const { getRunDir } = await fresh();
      expect(getRunDir()).toBe(path.join('out', 'rta'));
    });

    it('takes RTA_RUN_DIR next — the only channel a spawned child has', async () => {
      // The Vitest child is a separate process and cannot inherit module state, so
      // if this stops being read the suite's failure records go to the fallback.
      process.env.RTA_RUN_DIR = path.join('out', 'screenshots');
      const { getRunDir } = await fresh();
      expect(getRunDir()).toBe(path.join('out', 'screenshots'));
    });

    it('lets beginRun override both, and hands the child the same directory', async () => {
      process.env.RTA_RUN_DIR = path.join('out', 'stale-from-an-outer-run');
      const { beginRun, getRunDir, runDir: dirFor } = await fresh();
      const run = beginRun({ serverResetsHourly: false, lock: LOCK, run: 'capture-screenshots' });
      expect(getRunDir()).toBe(dirFor('capture-screenshots'));
      // What the parent passes into `spawn` must be what the parent later reads.
      expect(run.env.RTA_RUN_DIR).toBe(getRunDir());
      run.close();
    });
  });

  describe('beginRun: a runner states whether its server resets hourly', () => {
    it('refuses a run that does not say', async () => {
      const { beginRun } = await fresh();
      expect(() => beginRun({ lock: LOCK, run: 'test:rta' })).toThrow(TypeError);
      expect(() => beginRun({ lock: LOCK, run: 'test:rta' })).toThrow(/serverResetsHourly/);
    });

    it('refuses a value that is not a boolean', async () => {
      const { beginRun } = await fresh();
      expect(() => beginRun({ lock: LOCK, run: 'test:rta', serverResetsHourly: 'yes' })).toThrow(
        /serverResetsHourly/,
      );
    });

    it('a run that drives no server never warns of the reset', async () => {
      const { beginRun, runServerResetsHourly } = await fresh();
      const run = beginRun({ lock: LOCK, run: 'run-roku-tests', serverResetsHourly: false });
      const text = formatRunSummary(
        summarizeRun({
          run: 'run-roku-tests',
          startedAt: '2026-08-10T14:52:00Z',
          endedAt: '2026-08-10T15:04:00Z',
          failures: [],
          serverResetsHourly: runServerResetsHourly(),
        }),
      ).join('\n');
      expect(text).not.toContain(HOURLY_RESET_NOTE);
      run.close();
    });
  });

  describe('beginRun', () => {
    it('stamps an origin that runStartedAt reads back', async () => {
      // The child stamps every failure against this, so a record that cannot be
      // read back cannot be placed relative to the hourly reset.
      const { beginRun, runStartedAt } = await fresh();
      const run = beginRun({ serverResetsHourly: false, lock: LOCK, run: 'test:rta' });
      expect(runStartedAt()).toBe(run.startedAt);
      run.close();
    });

    it('survives the run directory being deleted mid-run, as `--deploy` deletes it', async () => {
      // The regression: `run-meta.json` lived under `out/`, and `measure --deploy` runs
      // `npm run build` AFTER opening the run, which starts with `rimraf build/ out/`.
      // `runProvenance()` then read a file that no longer existed and degraded every
      // field to null, so a `--deploy` measurement series published no commit, no dirty
      // flag, no deviceKey and no startedAt.
      //
      // Deleting the whole directory is the honest reproduction: `rimraf out/` does not
      // politely remove one file.
      const { beginRun, runProvenance, getRunDir } = await fresh();
      const run = beginRun({ serverResetsHourly: false, lock: LOCK, run: 'measure' });

      // NOTHING may read provenance before the delete. An earlier draft of this test
      // took a `before` snapshot to compare against, which warmed the very cache the
      // fix installs, so it passed with the fix REMOVED. The read has to be the first
      // one of the run, exactly as it is in `measure.js`.
      fs.rmSync(getRunDir(), { recursive: true, force: true });

      const after = runProvenance();
      expect(after.run).toBe('measure');
      expect(after.startedAt).toBe(run.startedAt);
      // `commit` / `dirty` are not asserted, on purpose: `fresh()` runs in a temp cwd
      // where git resolves nothing, so they are legitimately null here. `run` and
      // `startedAt` are set by `beginRun` itself, so they isolate the cache from the
      // environment, and they are two of the four fields that were null in production.
      expect(after.variant).not.toBeUndefined();
      run.close();
    });

    it('clears the previous run s failures, so a fold sees only this run', async () => {
      const { beginRun, failuresPath, recordFailure, readFailures } = await fresh();
      const first = beginRun({ serverResetsHourly: false, lock: LOCK, run: 'test:rta' });
      recordFailure({ kind: WAIT_FOR_TIMEOUT, at: '2026-08-10T14:10:00Z' });
      expect(readFailures(failuresPath())).toHaveLength(1);
      vi.spyOn(console, 'log').mockImplementation(() => {});
      first.close();
      vi.restoreAllMocks();

      const second = beginRun({ serverResetsHourly: false, lock: LOCK, run: 'test:rta' });
      expect(readFailures(failuresPath())).toEqual([]);
      second.close();
    });

    it('re-opens the origin for a second run rather than serving a cached one', async () => {
      // `runStartedAt` caches; a stale cache would stamp run 2's failures with run
      // 1's window, which is precisely the attribution the record exists for.
      //
      // The clock is FAKED because the two opens otherwise land in the same
      // millisecond and mint an identical ISO string, which makes the assertion
      // pass whether the cache was invalidated or not. (Measured: the real-clock
      // version failed 7 of 8 runs.)
      const { beginRun, runStartedAt } = await fresh();
      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date('2026-08-10T14:00:00Z'));
        const first = beginRun({ serverResetsHourly: false, lock: LOCK, run: 'test:rta' });
        expect(runStartedAt()).toBe(first.startedAt);
        first.close();

        vi.setSystemTime(new Date('2026-08-10T15:30:00Z'));
        const second = beginRun({ serverResetsHourly: false, lock: LOCK, run: 'test:rta' });
        expect(second.startedAt).not.toBe(first.startedAt);
        expect(runStartedAt()).toBe(second.startedAt);
        second.close();
      } finally {
        vi.useRealTimers();
      }
    });

    it('stamps `cumulative` into the OPEN s record, where a child can read it', async () => {
      // Asserted BEFORE any close, because that is the whole point: the closed
      // summary also carries `cumulative`, but a spawned child needs it WHILE the
      // run is in flight. It is what tells the child its origin belongs to a
      // session rather than an iteration. Without it, every failure past the
      // first hour of a watch session is stamped as post-reset.
      const { beginRun, runIsCumulative } = await fresh();
      const run = beginRun({
        serverResetsHourly: false,
        lock: LOCK,
        run: 'test:rta:tdd',
        cumulative: true,
      });
      expect(runIsCumulative()).toBe(true);
      const meta = JSON.parse(fs.readFileSync(path.join(run.recordDir, 'run-meta.json'), 'utf8'));
      expect(meta.cumulative).toBe(true);
      run.close();
    });

    it('leaves an ordinary run s record unchanged — no cumulative key at all', async () => {
      // Omitted rather than written false, matching `summarizeRun`. A single run is
      // the common case and its record should not grow a field to say so.
      const { beginRun, runIsCumulative } = await fresh();
      const run = beginRun({ serverResetsHourly: false, lock: LOCK, run: 'test:rta' });
      expect(runIsCumulative()).toBe(false);
      const meta = JSON.parse(fs.readFileSync(path.join(run.recordDir, 'run-meta.json'), 'utf8'));
      expect(meta).not.toHaveProperty('cumulative');
      run.close();
    });

    it('stamps `serverResetsHourly: false` into the open, and a run that says it resets is stamped true', async () => {
      const { beginRun, runServerResetsHourly } = await fresh();
      const priv = beginRun({ lock: LOCK, run: 'test:rta', serverResetsHourly: false });
      expect(runServerResetsHourly()).toBe(false);
      const meta = JSON.parse(fs.readFileSync(path.join(priv.recordDir, 'run-meta.json'), 'utf8'));
      expect(meta.serverResetsHourly).toBe(false);
      priv.close();
      const plain = beginRun({ lock: LOCK, run: 'test:rta', serverResetsHourly: true });
      expect(runServerResetsHourly()).toBe(true);
      const plainMeta = JSON.parse(
        fs.readFileSync(path.join(plain.recordDir, 'run-meta.json'), 'utf8'),
      );
      expect(plainMeta.serverResetsHourly).toBe(true);
      plain.close();
    });

    it('re-reads `cumulative` for a second run rather than serving a cached one', async () => {
      // `runStartedAt` and `runIsCumulative` share one cached parse, so an
      // invalidation bug would strand the FLAG as well as the origin, and a watch
      // session opened after a normal run would silently stamp its failures.
      const { beginRun, runIsCumulative } = await fresh();
      beginRun({ serverResetsHourly: false, lock: LOCK, run: 'test:rta' }).close();
      expect(runIsCumulative()).toBe(false);
      const watch = beginRun({
        serverResetsHourly: false,
        lock: LOCK,
        run: 'test:rta:tdd',
        cumulative: true,
      });
      expect(runIsCumulative()).toBe(true);
      watch.close();
    });
  });

  describe('endRun', () => {
    it('folds the failures into run-meta and appends one ledger line', async () => {
      const { beginRun, recordFailure, readRuns: ledger, runsLedgerPath } = await fresh();
      const run = beginRun({ serverResetsHourly: false, lock: LOCK, run: 'run-roku-tests' });
      recordFailure({ kind: WAIT_FOR_TIMEOUT, at: '2026-08-10T14:10:00Z' });
      vi.spyOn(console, 'log').mockImplementation(() => {});
      const summary = run.close();
      vi.restoreAllMocks();

      expect(summary.failures).toHaveLength(1);
      const meta = JSON.parse(fs.readFileSync(path.join(run.recordDir, 'run-meta.json'), 'utf8'));
      expect(meta.failures).toHaveLength(1);
      expect(meta.locked).toBe(true); // lock provenance survives the fold
      expect(ledger(runsLedgerPath())).toHaveLength(1);
    });

    it('is idempotent, so the exit net cannot double-count a closed run', async () => {
      // `beginRun` arms a process-exit net; an entry point that also closes
      // explicitly would otherwise append the same run to the ledger twice, and an
      // N-run baseline cannot absorb a miscount it has no way to see.
      const { beginRun, readRuns: ledger, runsLedgerPath } = await fresh();
      const run = beginRun({ serverResetsHourly: false, lock: LOCK, run: 'test:rta' });
      const first = run.close();
      const second = run.close();

      expect(second).toBe(first); // the same summary object, not a fresh fold
      expect(ledger(runsLedgerPath())).toHaveLength(1);
    });

    it('carries the open s cumulative flag, so an abandoned watch session is labelled', async () => {
      // Watch mode declares `cumulative` at the OPEN because the exit net may be
      // what closes it, and the net only knows what `beginRun` was told.
      const { beginRun, readRuns: ledger, runsLedgerPath } = await fresh();
      const run = beginRun({
        serverResetsHourly: false,
        lock: LOCK,
        run: 'test:rta:tdd',
        cumulative: true,
      });
      run.close(); // the handle carries it: no caller restates it, none can get it wrong
      expect(ledger(runsLedgerPath())[0].cumulative).toBe(true);
    });
  });

  describe('invocation provenance — what lets a baseline SELECT its runs', () => {
    // Without these a ledger of N runs cannot tell a full `test:rta` from a
    // `test:rta:fast` (no deploy) or a `test:rta:capture` (extra per-screen PNG
    // work), nor `test:unit` from `test:all`: they share a run kind. The
    // documented alternative was "remember to `rm` the ledger first", which is
    // exactly the kind of human bookkeeping this file exists to remove.
    it('records the npm script that produced the run, not just the run kind', async () => {
      const { beginRun, readRuns: ledger, runsLedgerPath } = await fresh();
      process.env.npm_lifecycle_event = 'test:rta:fast';
      try {
        beginRun({ serverResetsHourly: false, lock: LOCK, run: 'test:rta' }).close();
        const [line] = ledger(runsLedgerPath());
        expect(line.run).toBe('test:rta'); // the shared record directory
        expect(line.variant).toBe('test:rta:fast'); // ...and what actually ran
      } finally {
        delete process.env.npm_lifecycle_event;
      }
    });

    it('falls back to the run kind when the script was invoked by hand', async () => {
      const { beginRun, readRuns: ledger, runsLedgerPath } = await fresh();
      delete process.env.npm_lifecycle_event;
      beginRun({ serverResetsHourly: false, lock: LOCK, run: 'test:rta' }).close();
      expect(ledger(runsLedgerPath())[0].variant).toBe('test:rta');
    });

    it('records what the run FORWARDED to its test runner, which variant cannot say', async () => {
      // `rta-run.js` forwards its passthrough to Vitest, so a `-t` run appends a line
      // identical in every other filter key to a full suite. Hit live 2026-08-12:
      // three targeted single-screen runs each wrote a line `flake-baseline` would
      // have counted as a clean sample.
      const { beginRun, readRuns: ledger, runsLedgerPath } = await fresh();
      beginRun({
        serverResetsHourly: false,
        lock: LOCK,
        run: 'test:rta',
        runnerArgs: ['-t', 'moviesLibraryGenres'],
      }).close();
      expect(ledger(runsLedgerPath())[0].runnerArgs).toEqual(['-t', 'moviesLibraryGenres']);
    });

    it('always emits the key, as `[]`, for a run that forwarded nothing', async () => {
      // A SELECTION key, so it follows the four around it and not the "omitted when
      // empty" rule `assertions` / `recoveries` / `fixture` use. `[]` is a positive
      // statement (this run declared no filter), where an absent key would mean
      // "written before this existed", and a key that vanishes at its default is how
      // a row gets silently mis-selected.
      const { beginRun, readRuns: ledger, runsLedgerPath } = await fresh();
      beginRun({ serverResetsHourly: false, lock: LOCK, run: 'test:rta' }).close();
      const [line] = ledger(runsLedgerPath());
      expect(line).toHaveProperty('runnerArgs');
      expect(line.runnerArgs).toEqual([]);
    });

    it('records the device the run drove, off the lock', async () => {
      // The ledger is the only record that survives the next run, and `run-meta.json`
      // is not a fallback for this: it is per-run, and the next run on that device
      // overwrites it. So if the device is not on the ledger line it is nowhere.
      const { beginRun, readRuns: ledger, runsLedgerPath } = await fresh();
      const lock = { meta: { ...LOCK.meta, deviceKey: 'ac4701ca4a5d8a0b' } };
      beginRun({ serverResetsHourly: false, lock, run: 'test:rta' }).close();
      expect(ledger(runsLedgerPath())[0].deviceKey).toBe('ac4701ca4a5d8a0b');
    });

    it('reports a null device rather than inventing one on the degraded lock path', async () => {
      // `acquireDeviceLock` degrades to an unlocked run under `RTA_SKIP_LOCK=1`, or in CI
      // when the device cannot be identified over ECP, and that meta carries no
      // `deviceKey`. Such a run really IS of unknown provenance, which is the
      // honest thing for a baseline to see, and a reason to exclude it.
      const { beginRun, readRuns: ledger, runsLedgerPath } = await fresh();
      const degraded = { meta: { locked: false, mode: 'degraded', degraded: true } };
      beginRun({ serverResetsHourly: false, lock: degraded, run: 'test:rta' }).close();
      expect(ledger(runsLedgerPath())[0].deviceKey).toBeNull();
    });

    it('records the lock state on the ledger line, off the lock', async () => {
      // `run-meta.json` is overwritten each run and no workflow uploads it, so the
      // ledger line is the only place the lock provenance can survive.
      const { beginRun, readRuns: ledger, runsLedgerPath } = await fresh();
      const lock = { meta: { locked: true, mode: 'publisher', degraded: false } };
      beginRun({ serverResetsHourly: false, lock, run: 'test:rta' }).close();
      expect(ledger(runsLedgerPath())[0]).toMatchObject({
        locked: true,
        mode: 'publisher',
        degraded: false,
      });
    });

    it('records a degraded lock as unlocked and degraded', async () => {
      const { beginRun, readRuns: ledger, runsLedgerPath } = await fresh();
      const degraded = { meta: { locked: false, mode: 'degraded', degraded: true } };
      beginRun({ serverResetsHourly: false, lock: degraded, run: 'test:rta' }).close();
      expect(ledger(runsLedgerPath())[0]).toMatchObject({
        locked: false,
        mode: 'degraded',
        degraded: true,
      });
    });

    it('records why a degraded lock ran unlocked', async () => {
      const { beginRun, readRuns: ledger, runsLedgerPath } = await fresh();
      const reason = 'RTA_SKIP_LOCK=1 was set explicitly';
      beginRun({
        serverResetsHourly: false,
        lock: { meta: { locked: false, mode: 'degraded', degraded: true, reason } },
        run: 'test:rta',
      }).close();
      expect(ledger(runsLedgerPath())[0].lockReason).toBe(reason);
    });

    it('records null lock state, not a claim of a held lock, when the run has no lock meta', () => {
      const summary = summarizeRun({ startedAt: 'a', endedAt: 'b', run: 'test:rta' });
      expect(summary.lockReason).toBeNull();
      expect(summary.locked).toBeNull();
      expect(summary.mode).toBeNull();
      expect(summary.degraded).toBeNull();
    });

    it('reports nulls rather than failing the run when git cannot answer', async () => {
      // These cases chdir into a temp dir that is not a git checkout, so this is
      // the real unavailable path, not a mock. Bookkeeping must never fail a
      // device run, and an export/tarball checkout is a fine place to run one.
      const { beginRun, readRuns: ledger, runsLedgerPath } = await fresh();
      expect(() =>
        beginRun({ serverResetsHourly: false, lock: LOCK, run: 'test:rta' }).close(),
      ).not.toThrow();
      const [line] = ledger(runsLedgerPath());
      expect(line.commit).toBeNull();
      expect(line.dirty).toBeNull();
      expect(line.tree).toBeNull();
    });

    /**
     * Run one `beginRun`/`close()` with `git status --porcelain` answering
     * `statusOut`, and return the ledger line. The other git calls answer by
     * command: `rev-parse --git-path` names an index that does not exist, any other
     * `rev-parse` gives a short SHA, `add` gives nothing and `write-tree` gives a tree.
     *
     * PARTIALLY mocked: `device-lock.js` (which `run-record.js` imports) promisifies
     * `execFile` at module load, so replacing the whole of `node:child_process`
     * breaks the import chain rather than the function under test.
     */
    const withGit = async (statusOut) => {
      vi.resetModules();
      vi.doMock('node:child_process', async (importOriginal) => ({
        ...(await importOriginal()),
        execFileSync: (_cmd, args) => {
          if (args[0] === 'rev-parse' && args.includes('--git-path'))
            return path.join(os.tmpdir(), 'no-such-index');
          if (args[0] === 'rev-parse') return 'deadbee\n';
          if (args[0] === 'add') return '';
          if (args[0] === 'write-tree') return 'abc123tree\n';
          return statusOut;
        },
      }));
      try {
        const {
          beginRun,
          readRuns: ledger,
          runsLedgerPath,
        } = await import('../../../scripts/run-record.js');
        beginRun({ serverResetsHourly: false, lock: LOCK, run: 'test:rta' }).close();
        return ledger(runsLedgerPath())[0];
      } finally {
        vi.doUnmock('node:child_process');
        vi.resetModules();
      }
    };

    it('stamps the commit and a dirty tree when git does answer', async () => {
      // Mocked because the real answer depends on the checkout the tests run in,
      // and "is the working tree dirty right now" is not something a unit test can
      // pin. What IS pinned: both values reach the ledger line, and a non-empty
      // `status --porcelain` reads as dirty.
      expect(await withGit(' M scripts/run-record.js\n')).toMatchObject({
        commit: 'deadbee',
        dirty: true,
        tree: 'abc123tree',
      });
    });

    it('counts an UNTRACKED file as dirty — it still gets compiled in', async () => {
      // `--porcelain` keeps its default untracked handling on purpose: an untracked
      // `.bs` under `source/` lands in the build like any other file, so ignoring
      // untracked files would report `dirty: false` for a run HEAD does not
      // describe. Ignored paths (`out/`, `.device-runs/`) never appear here.
      expect((await withGit('?? source/newThing.bs\n')).dirty).toBe(true);
    });

    it('reports a clean tree as false, not as unknown', async () => {
      // `dirty: false` is a claim ("HEAD describes what ran"); `null` is the
      // absence of one. Collapsing them would let an unanswerable git report as a
      // clean baseline.
      expect((await withGit('\n')).dirty).toBe(false);
    });

    describe('the tree a run tested', () => {
      const saved = {};
      beforeEach(() => {
        // A hook in a linked worktree exports GIT_DIR, which would send the fixture's
        // git calls at the real repository. See _helpers/git-env.js.
        for (const k of GIT_REPO_ENV_VARS) {
          saved[k] = process.env[k];
          delete process.env[k];
        }
      });
      afterEach(() => {
        for (const k of GIT_REPO_ENV_VARS) {
          if (saved[k] === undefined) delete process.env[k];
          else process.env[k] = saved[k];
        }
      });

      const makeRepo = () => {
        const cwd = fs.mkdtempSync(path.join(tmpDir, 'repo-'));
        const git = (...args) =>
          execFileSync('git', args, { cwd, env: gitSafeEnv(), encoding: 'utf8' });
        git('init', '-q');
        git('config', 'user.email', 'test@example.com');
        git('config', 'user.name', 'Test');
        fs.writeFileSync(path.join(cwd, '.gitignore'), '.device-runs/\nout/\n');
        fs.writeFileSync(path.join(cwd, 'a.txt'), 'a\n');
        git('add', '-A');
        git('commit', '-qm', 'init');
        process.chdir(cwd);
        return { cwd, git };
      };

      const runOnce = async () => {
        const { beginRun, readRuns: ledger, runsLedgerPath } = await fresh();
        beginRun({ serverResetsHourly: false, lock: LOCK, run: 'test:rta' }).close();
        return ledger(runsLedgerPath())[0];
      };

      it("records the tree of a clean checkout as HEAD's tree", async () => {
        const { git } = makeRepo();
        const line = await runOnce();
        expect(line.dirty).toBe(false);
        expect(line.tree).toBe(git('rev-parse', 'HEAD^{tree}').trim());
      });

      it('records a dirty tree as the tree its commit will have', async () => {
        const { cwd, git } = makeRepo();
        fs.writeFileSync(path.join(cwd, 'b.txt'), 'b\n');
        const line = await runOnce();
        expect(line.dirty).toBe(true);
        expect(line.tree).not.toBe(git('rev-parse', 'HEAD^{tree}').trim());
        git('add', 'b.txt');
        git('commit', '-qm', 'b');
        expect(git('rev-parse', 'HEAD^{tree}').trim()).toBe(line.tree);
      });

      it('hashes the tree without touching the real index', async () => {
        const { cwd, git } = makeRepo();
        fs.writeFileSync(path.join(cwd, 'b.txt'), 'b\n');
        fs.writeFileSync(path.join(cwd, 'a.txt'), 'changed\n');
        const before = git('status', '--porcelain');
        await runOnce();
        expect(git('status', '--porcelain')).toBe(before);
        expect(before).toBe(' M a.txt\n?? b.txt\n');
      });
    });

    it('is resolved at the OPEN, so the exit net folds it too', async () => {
      // Provenance is captured in `beginRun` and closed over, exactly as
      // `cumulative` is above: the handle's `close()` and the process-exit net
      // fold the SAME args object, so a run abandoned to a signal handler carries
      // what an explicit close would. Capturing it at the open is also what keeps a
      // git subprocess off the exit path, where only synchronous work is legal.
      const { beginRun, readRuns: ledger, runsLedgerPath } = await fresh();
      process.env.npm_lifecycle_event = 'screenshots:capture';
      try {
        const run = beginRun({ serverResetsHourly: false, lock: LOCK, run: 'capture-screenshots' });
        delete process.env.npm_lifecycle_event; // gone by close time; the open already read it
        run.close();
        expect(ledger(runsLedgerPath())[0].variant).toBe('screenshots:capture');
      } finally {
        delete process.env.npm_lifecycle_event;
      }
    });
  });

  it('writeRunMeta refuses an implicit directory', async () => {
    // The default this used to carry was `out/rta`: an alias onto one known run
    // kind, which is the clobber the split removes. A silent no-op would be worse
    // than a throw: it loses the record it exists to write.
    const { writeRunMeta } = await import('../../../scripts/device-lock.js');
    expect(() => writeRunMeta(LOCK.meta, { run: 'test:rta' })).toThrow(TypeError);
  });
});

describe('the process-exit net — the fold nobody calls', () => {
  /**
   * These need a REAL process exit, so they run in a subprocess.
   *
   * `armCloseOnExit` is the fold an entry point has on any exit it did not close
   * itself: a stop before `capture-screenshots` or `demos` takes its snapshot ends in
   * `process.exit()` with the run still open, and so does any path that throws.
   * In-process that mechanism cannot be exercised at all: emitting `exit` by hand
   * proves the listener is attached, not that Node runs it on a real exit, and
   * `process.exit()` inside Vitest would take the runner down with it.
   *
   * The suite was already ACCOMMODATING this net (see the `setMaxListeners` bump
   * above) without ever exercising it, which is the shape of an untested mechanism
   * hiding behind tests that merely tolerate it.
   */
  const runRecord = pathToFileURL(path.join(repoRoot, 'scripts', 'run-record.js')).href;

  /** Run `body` in a fresh node process rooted at the temp dir, and read its ledger back. */
  const inSubprocess = (body, { exitCode = 0, open = {} } = {}) => {
    const probe = path.join(tmpDir, 'probe.mjs');
    const opts = { lock: LOCK, run: 'test:rta', serverResetsHourly: false, ...open };
    fs.writeFileSync(
      probe,
      `import { beginRun } from ${JSON.stringify(runRecord)};\n` +
        `const run = beginRun(${JSON.stringify(opts)});\n` +
        `${body}\n`,
    );
    const result = spawnSync(process.execPath, [probe], {
      cwd: tmpDir,
      encoding: 'utf8',
      // The provenance the fold must carry across, whichever path does the folding, and
      // in-checkout state so the ledger lands under the temp root.
      env: { ...process.env, npm_lifecycle_event: 'test:rta:fast', DEVICE_STATE_IN_CHECKOUT: '1' },
    });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(exitCode);
    const ledger = path.join(tmpDir, '.device-runs', 'rta', 'runs.jsonl');
    const lines = fs.existsSync(ledger)
      ? fs.readFileSync(ledger, 'utf8').split('\n').filter(Boolean)
      : [];
    return { lines: lines.map((l) => JSON.parse(l)), stdout: result.stdout };
  };

  // The lock shape `beginRun` is handed in production: see the lifecycle block above.
  const LOCK = { meta: { locked: true, mode: 'test', degraded: false } };

  it('folds a run whose entry point exited without closing it', () => {
    // The interrupt path, reproduced: open a run, then leave the way a signal
    // handler does. Nothing in the process calls `close()`.
    const { lines } = inSubprocess('process.exit(0);');
    expect(lines).toHaveLength(1);
    expect(lines[0].run).toBe('test:rta');
  });

  it('carries the open s provenance into a fold it never made', () => {
    // The net folds `closeArgs`, captured at the open. If it ever re-derived them
    // instead, this is where it would show: `npm_lifecycle_event` is read once, at
    // `beginRun`, and a baseline filters on the result.
    const { lines } = inSubprocess('process.exit(0);');
    expect(lines[0].variant).toBe('test:rta:fast');
  });

  it('carries the open s runnerArgs, so a SCOPED run that crashed still reads as scoped', () => {
    // Same argument as `variant` above, on the key that says what actually ran. A
    // crashed run is already excluded from a baseline as a non-sample, but the net
    // also folds the INTERRUPT path, and an operator who Ctrl-Cs a `-t` debugging run
    // must not leave a line that reads like an abandoned full suite.
    const { lines } = inSubprocess('process.exit(0);', {
      open: { runnerArgs: ['-t', 'moviesLibraryGenres'] },
    });
    expect(lines[0].runnerArgs).toEqual(['-t', 'moviesLibraryGenres']);
  });

  it('folds on an uncaught throw too, not only on an explicit exit', () => {
    // `capture-screenshots`'s error path reaches `process.exit(1)` from a `.catch`,
    // but a throw from anywhere else still has to leave the run recorded.
    const { lines } = inSubprocess("throw new Error('take blew up');", { exitCode: 1 });
    expect(lines).toHaveLength(1);
  });

  it('does not double-count a run the entry point already closed', () => {
    // The counterpart to the in-process idempotency test: that one proves the guard,
    // this one proves the guard is what the REAL exit path hits. A second ledger line
    // per run is a miscount an N-run baseline has no way to see.
    const { lines } = inSubprocess('run.close();\nprocess.exit(0);');
    expect(lines).toHaveLength(1);
  });

  it('persists an RTA early stop as a distinct non-sample', () => {
    const { lines, stdout } = inSubprocess(
      `const { recordFailure, FAILURE_KINDS, rtaRunOutcome, readFailures } =
        await import(${JSON.stringify(pathToFileURL(path.join(repoRoot, 'scripts/run-record.js')).href)});
      recordFailure({ kind: FAILURE_KINDS.RTA_STOPPED_EARLY, reason: 'startup' });
      run.close(rtaRunOutcome(1, false, readFailures()));
      process.exit(1);`,
      { exitCode: 1 },
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      outcome: 'stopped-early',
      unknownKinds: [],
      failures: [{ kind: 'rta-stopped-early', reason: 'startup' }],
    });
    expect(SAMPLE_OUTCOMES.has(lines[0].outcome)).toBe(false);
    expect(stdout).toContain('Rerun a focused spec');
  });

  it('prioritizes Ctrl-C and preserves the normal RTA verdicts', () => {
    const stopped = { kind: FAILURE_KINDS.RTA_STOPPED_EARLY };
    const blocked = { kind: FAILURE_KINDS.SERVER_REQUEST_FAILED };
    expect(rtaRunOutcome(1, true, [stopped, blocked])).toBe('interrupted');
    expect(rtaRunOutcome(0, false, [stopped, blocked])).toBe('passed');
    expect(rtaRunOutcome(1, false, [stopped, blocked])).toBe('stopped-early');
    expect(rtaRunOutcome(1, false, [blocked])).toBe('blocked');
    expect(rtaRunOutcome(1, false, [])).toBe('failed');
  });

  it('labels a run nobody closed `crashed`, so it cannot pass as a clean pass', () => {
    // The measured case this exists for: `npm run test:rta` against the CI device
    // threw out of the deploy on a 401 and appended `durationMs: 621, failures: []`
    // (a line the documented baseline recipe (`variant`/`commit`/`dirty`/
    // `deviceKey`) selected), on a run where no test ever executed.
    const { lines } = inSubprocess("throw new Error('deploy 401');", { exitCode: 1 });
    expect(lines[0].outcome).toBe('crashed');
    // The point of the field: BOTH runs fold with an empty failure list, so this is
    // the only thing separating them.
    expect(lines[0].failures).toEqual([]);
  });

  it('distinguishes a crashed run from a passed one, though both record no failures', () => {
    // Both subprocesses append to the one ledger in this test's temp dir (which is
    // the ledger's whole contract), so the second run is the LAST line, not line 0.
    const crashed = inSubprocess("throw new Error('deploy 401');", { exitCode: 1 }).lines[0];
    const passed = inSubprocess("run.close('passed');\nprocess.exit(0);").lines.at(-1);
    expect([crashed.failures.length, passed.failures.length]).toEqual([0, 0]);
    expect([crashed.outcome, passed.outcome]).toEqual(['crashed', 'passed']);
  });

  it('does not relabel a run the entry point closed as an outcome of its own', () => {
    // The net must not overwrite an intended `interrupted` with `crashed`: the
    // abandon path in `rta-run.js` closes explicitly for exactly that reason.
    const { lines } = inSubprocess("run.close('interrupted');\nprocess.exit(130);", {
      exitCode: 130,
    });
    expect(lines).toHaveLength(1);
    expect(lines[0].outcome).toBe('interrupted');
  });

  it('announces a crashed run on the terminal, where silence used to hide it', () => {
    // A run with no failures printed NOTHING, which is how the 621 ms line above
    // reached the ledger unnoticed.
    const { stdout } = inSubprocess("throw new Error('deploy 401');", { exitCode: 1 });
    expect(stdout).toContain('run crashed');
  });

  it('prints the summary from the net, so an abandoned run still says what it saw', () => {
    // The net's `console.log` is the only narration an interrupted run gets. (It is
    // synchronous on Linux/CI for pipes; `exit-net-summary-lost-on-macos-pipe` in
    // tech-debt.md covers the macOS caveat, which is why the durable ledger line
    // above is asserted separately rather than through this.)
    const { stdout } = inSubprocess(
      `const { recordFailure } = await import(${JSON.stringify(runRecord)});\n` +
        `recordFailure({ at: new Date().toISOString(), kind: 'wait-for-timeout', label: 'home rows' });\n` +
        'process.exit(0);',
    );
    expect(stdout).toContain('[rta]');
    expect(stdout).toContain('home rows');
  });
});

describe('the run outcome — whether the suite actually ran', () => {
  const at = { startedAt: '2026-08-12T01:07:47Z', endedAt: '2026-08-12T01:07:48Z' };

  it('records the outcome it was given', () => {
    expect(summarizeRun({ ...at, outcome: RUN_OUTCOMES.FAILED }).outcome).toBe('failed');
  });

  it('reports null rather than assuming a pass when the entry point did not say', () => {
    // Same argument as the other four filter keys: absent would mean "you have to
    // know the convention", and the convention a reader would guess is "passed".
    expect(summarizeRun(at).outcome).toBeNull();
  });

  it('speaks up for a red run that captured no failure records', () => {
    // The specs assert with plain `expect()` as well as through the diagnosed throw
    // sites, so a truly red suite can fold with `failures: []`. Reading
    // the empty list as the outcome would score it green and print nothing.
    const lines = formatRunSummary(
      { ...at, run: 'test:rta', failures: [], outcome: RUN_OUTCOMES.FAILED },
      'x.jsonl',
    );
    expect(lines.join('\n')).toContain('run failed');
  });

  it('stays silent on a clean pass — silence is still the clean-run signal', () => {
    expect(
      formatRunSummary(
        { ...at, run: 'test:rta', failures: [], outcome: RUN_OUTCOMES.PASSED },
        'x.jsonl',
      ),
    ).toEqual([]);
  });

  it('tells the operator a crashed run is not a sample, rather than just naming it', () => {
    const lines = formatRunSummary(
      { ...at, run: 'test:rta', failures: [], outcome: RUN_OUTCOMES.CRASHED },
      'x.jsonl',
    );
    expect(lines.join('\n')).toContain('NOT a sample');
  });

  it('does not claim a crashed run executed nothing — it cannot know that', () => {
    // The deploy-401 that motivated this field ran no suite, but that is not general:
    // `capture-screenshots` can die on locale 5 of 5, and `demos` runs no suite at all.
    // All the record actually knows is that nobody closed the run.
    for (const run of ['test:rta', 'capture-screenshots', 'demo']) {
      const text = formatRunSummary(
        { ...at, run, failures: [], outcome: RUN_OUTCOMES.CRASHED },
        'x.jsonl',
      ).join('\n');
      expect(text).not.toMatch(/ran no suite/);
    }
  });

  it('keeps the operator advice consistent with the documented flake formula', () => {
    // These two disagreed on first cut: the doc counted `outcome !== 'passed'` as a
    // failure while this summary told the operator to exclude a crashed run. Same
    // shape of quiet miscount as the `variant === 'test:rta'` trap.
    const advice = (outcome) =>
      formatRunSummary({ ...at, run: 'test:rta', failures: [], outcome }, 'x.jsonl').join('\n');
    // A sample: counts, stays in the population.
    expect(advice(RUN_OUTCOMES.FAILED)).toContain('it counts');
    // Not samples: leave the population entirely, in BOTH directions.
    for (const o of [RUN_OUTCOMES.CRASHED, RUN_OUTCOMES.INTERRUPTED]) {
      expect(advice(o)).toContain('drop it from the population');
      expect(advice(o)).not.toMatch(/counts/);
    }
  });

  it('partitions the outcomes into samples and non-samples', () => {
    // The set the doc's filter recipe imports, so the two cannot drift.
    expect([...SAMPLE_OUTCOMES].sort()).toEqual(['failed', 'passed']);
    expect(SAMPLE_OUTCOMES.has(RUN_OUTCOMES.CRASHED)).toBe(false);
    expect(SAMPLE_OUTCOMES.has(RUN_OUTCOMES.INTERRUPTED)).toBe(false);
    // `blocked` is the one that would do damage if it leaked into the population:
    // unlike the other two it LOOKS like a sample from outside (a suite ran, tests
    // failed, non-zero exit), so nothing downstream would question it.
    expect(SAMPLE_OUTCOMES.has(RUN_OUTCOMES.BLOCKED)).toBe(false);
  });

  it('tells a blocked run neither that it was stopped nor that nobody closed it', () => {
    // Both existing non-sample clauses are FALSE of `blocked`: its entry point closed
    // it on purpose, and no operator interrupted it. Same overclaim the
    // `interrupted` case above already cost us once: a shared clause may only assert
    // what every member of the set actually did.
    const advice = formatRunSummary(
      { ...at, run: 'test:rta', failures: [], outcome: RUN_OUTCOMES.BLOCKED },
      'x.jsonl',
    ).join('\n');
    expect(advice).not.toMatch(/Nobody closed it|You stopped it/);
    expect(advice).toContain('precondition');
    expect(advice).toContain('drop it from the population');
    expect(advice).not.toMatch(/it counts/);
  });

  it('does not assert a CAUSE that only one producer can have had', () => {
    // The clause used to say a fixture request had failed. True while the RTA suite
    // was its only producer; false as soon as `measure.js` began blocking a run for
    // being pointed at the wrong server, where nothing failed at all. A shared
    // clause may only assert what every producer's record supports, the same rule
    // the `interrupted` and `crashed` wordings were already corrected under.
    const advice = formatRunSummary(
      { ...at, run: 'measure', failures: [], outcome: RUN_OUTCOMES.BLOCKED },
      'x.jsonl',
    ).join('\n');
    expect(advice).not.toMatch(/A request to the fixture server failed/);
    expect(advice).toMatch(/says nothing about the app/);
  });

  describe('assertion records — how much an assertion actually checked', () => {
    it('folds records into a name -> verified map', () => {
      expect(
        foldAssertions([
          { name: 'moviesLibraryGenres', verified: 12 },
          { name: 'someOtherScreen', verified: 3 },
        ]),
      ).toEqual({ moviesLibraryGenres: 12, someOtherScreen: 3 });
    });

    it('keeps the LAST count for a repeated name', () => {
      // Watch mode asserts the same screen once per iteration. The useful number is
      // the current one, not the first, and definitely not their sum.
      expect(
        foldAssertions([
          { name: 'moviesLibraryGenres', verified: 12 },
          { name: 'moviesLibraryGenres', verified: 4 },
        ]),
      ).toEqual({ moviesLibraryGenres: 4 });
    });

    it('keeps a zero — the count that matters most', () => {
      // `verified: 0` is the whole point of recording these: an assertion that has
      // decayed to checking nothing. A truthiness filter would drop exactly it.
      expect(foldAssertions([{ name: 'x', verified: 0 }])).toEqual({ x: 0 });
    });

    it('ignores malformed records rather than throwing', () => {
      // Bookkeeping must never fail the run it is bookkeeping about.
      expect(
        foldAssertions([null, {}, { name: 'x' }, { verified: 1 }, { name: 'y', verified: '3' }]),
      ).toEqual({});
      expect(foldAssertions(undefined)).toEqual({});
    });

    it('leaves no `assertions` key in the LEDGER LINE when nothing recorded one', () => {
      // Asserted on the serialized line, not the object: the field is set to
      // `undefined` (matching `cumulative` / `what` / `outcomeUnknown` beside it),
      // so the property exists but `JSON.stringify` drops it. And the ledger line
      // is what has to stay comparable with entries written before this field.
      const s = summarizeRun({ ...at, run: 'test:rta', outcome: RUN_OUTCOMES.PASSED });
      expect(JSON.parse(JSON.stringify(s))).not.toHaveProperty('assertions');
    });

    it('carries the map onto the summary when there is one', () => {
      const s = summarizeRun({
        ...at,
        run: 'test:rta',
        outcome: RUN_OUTCOMES.PASSED,
        assertions: { moviesLibraryGenres: 12 },
      });
      expect(s.assertions).toEqual({ moviesLibraryGenres: 12 });
    });

    it('carries host readings onto the summary and leaves no key when there are none', () => {
      const reading = { phase: 'start', transcodeFiles: 0 };
      const s = summarizeRun({
        ...at,
        run: 'test:rta',
        outcome: RUN_OUTCOMES.PASSED,
        host: [reading],
      });
      expect(s.host).toEqual([reading]);
      const none = summarizeRun({ ...at, run: 'test:rta', outcome: RUN_OUTCOMES.PASSED });
      expect(JSON.parse(JSON.stringify(none))).not.toHaveProperty('host');
    });

    it('round-trips through its own file, separate from failures', () => {
      // The two streams must not share a file: these are written by assertions that
      // PASSED, and folding them into `failures.jsonl` would confuse both readers.
      const aFile = path.join(tmpDir, 'assertions.jsonl');
      recordAssertion({ name: 'moviesLibraryGenres', verified: 7 }, aFile);
      recordAssertion({ name: 'moviesLibraryGenres', verified: 9 }, aFile);
      expect(foldAssertions(readAssertions(aFile))).toEqual({ moviesLibraryGenres: 9 });
      // ...and the failures file is untouched by any of it.
      expect(readFailures(file)).toEqual([]);
    });
  });

  describe('FAILURE_KINDS — the registry, gated beside its definition', () => {
    // Moved here with the registry itself. Two ways a bucket goes wrong and they
    // need different guards: two names for one class SPLITS the count (covered at
    // runtime by `kindUnknown`), one name for two classes MERGES it: invisible in
    // review and invisible at runtime, because both sites look perfectly valid.
    const entries = Object.entries(FAILURE_KINDS);

    it('maps every name to a distinct slug', () => {
      const slugs = entries.map(([, slug]) => slug);
      expect(new Set(slugs).size).toBe(slugs.length);
    });

    it('uses kebab-case slugs throughout', () => {
      // Consistency is what lets the baseline group without normalising; a one-off
      // `detail_row` would aggregate as its own bucket forever.
      for (const [name, slug] of entries) {
        expect(slug, `${name} -> "${slug}"`).toMatch(/^[a-z]+(-[a-z]+)*$/);
      }
    });

    it('is frozen, so a typo cannot quietly add a member at runtime', () => {
      expect(Object.isFrozen(FAILURE_KINDS)).toBe(true);
    });

    it('recognises its own members and rejects anything else', () => {
      for (const slug of Object.values(FAILURE_KINDS)) expect(isUnknownKind(slug)).toBe(false);
      expect(isUnknownKind('detail-rows-missing')).toBe(true);
      // A typo'd property reads as undefined: it must not pass as registered.
      expect(isUnknownKind(FAILURE_KINDS.DETAIL_ROW_NOT_FOND)).toBe(true);
      expect(isUnknownKind(undefined)).toBe(true);
    });

    it('keeps every BLOCKING_KIND a registered member', () => {
      // A blocking kind that is not in the registry would be flagged `kindUnknown`
      // by the very summary that is meant to explain the blocked run.
      for (const slug of BLOCKING_KINDS) expect(isUnknownKind(slug)).toBe(false);
    });
  });

  describe('wasBlocked — telling a broken dependency from a broken app', () => {
    it('is false for an ordinary red run, so a real failure still counts', () => {
      // The direction that matters most: this must never turn app failures into
      // non-samples, or the baseline stops measuring anything.
      expect(wasBlocked([])).toBe(false);
      expect(wasBlocked([{ kind: FAILURE_KINDS.GRID_LOAD_TIMEOUT }])).toBe(false);
      expect(wasBlocked(undefined)).toBe(false);
    });

    it('is true when a fixture request failed', () => {
      expect(wasBlocked([{ kind: FAILURE_KINDS.SERVER_REQUEST_FAILED }])).toBe(true);
    });

    it('is true when a dependency failure sits ALONGSIDE app failures', () => {
      // The observed shape on 2026-08-12, and why `blocked` outranks `failed`: the
      // dead session came first and the content assertion that went red was
      // downstream of it. A run carrying both cannot be used as evidence either way.
      expect(
        wasBlocked([
          { kind: FAILURE_KINDS.SERVER_REQUEST_FAILED },
          { kind: FAILURE_KINDS.DETAIL_ROW_NOT_FOUND },
        ]),
      ).toBe(true);
    });
  });

  it('does not tell an interrupted run nobody closed it — an entry point did', () => {
    // `interrupted` is only ever written by an explicit `close()` (rta-run's abandon
    // path, run-roku-tests' `done(130)`); the exit net writes `crashed` and nothing
    // else. So "its entry point never closed it" (true of a crash by definition)
    // is false here. The shared clause may only claim the missing verdict.
    const advice = (outcome) =>
      formatRunSummary({ ...at, run: 'test:rta', failures: [], outcome }, 'x.jsonl').join('\n');
    expect(advice(RUN_OUTCOMES.INTERRUPTED)).not.toMatch(/never closed it|[Nn]obody closed it/);
    expect(advice(RUN_OUTCOMES.INTERRUPTED)).toContain('never reached a verdict');
    // The crash keeps the claim that IS true of it: that is the definition of the
    // value, not a guess about what it managed to run.
    expect(advice(RUN_OUTCOMES.CRASHED)).toContain('Nobody closed it');
    expect(advice(RUN_OUTCOMES.CRASHED)).toContain('never reached a verdict');
  });
});

describe('an outcome nobody registered', () => {
  const at = { startedAt: '2026-08-12T01:07:47Z', endedAt: '2026-08-12T01:07:48Z' };

  it('records the value as given rather than correcting or dropping it', () => {
    // Never coerced: a guess is how a bad value becomes invisible. The flag rides
    // beside it so a reader does not have to know the vocabulary to spot one.
    const summary = summarizeRun({ ...at, outcome: 'pased' });
    expect(summary.outcome).toBe('pased');
    expect(summary.outcomeUnknown).toBe(true);
  });

  it('leaves an ordinary line unchanged', () => {
    // Omitted-when-false, matching `cumulative`, so no ledger line grows a field
    // that is false on every run anyone will ever take.
    for (const outcome of Object.values(RUN_OUTCOMES)) {
      expect(summarizeRun({ ...at, outcome })).not.toHaveProperty('outcomeUnknown', true);
    }
    expect(summarizeRun(at).outcomeUnknown).toBeUndefined();
  });

  it('warns on the terminal, the way an unregistered failure kind does', () => {
    const text = formatRunSummary(
      { ...summarizeRun({ ...at, run: 'test:rta', outcome: 'pased' }), run: 'test:rta' },
      'x.jsonl',
    ).join('\n');
    expect(text).toContain('⚠ unrecognized outcome `pased`');
    expect(text).toContain('RUN_OUTCOMES');
  });

  it('degrades to "not a sample" rather than to a pass', () => {
    // The fail-safe that makes the warning a convenience rather than the only
    // defence: a typo cannot reach the numerator OR the denominator.
    expect(SAMPLE_OUTCOMES.has('pased')).toBe(false);
  });
});

describe('summarizeRun', () => {
  it('reports the window, the duration and the crossing', () => {
    const summary = summarizeRun({
      startedAt: '2026-08-10T14:52:00Z',
      endedAt: '2026-08-10T15:04:00Z',
      failures: [],
    });
    expect(summary.durationMs).toBe(12 * 60 * 1000);
    expect(summary.crossedHourBoundary).toBe(true);
  });

  it('never reports a negative duration', () => {
    const summary = summarizeRun({
      startedAt: '2026-08-10T15:04:00Z',
      endedAt: '2026-08-10T14:52:00Z',
      failures: [],
    });
    expect(summary.durationMs).toBe(0);
  });

  it('records which take a demo run was, since the ledger outlives run-meta.json', () => {
    // `run` is `demo` for every take, and run-meta.json is overwritten by the next
    // run, so the ledger line is the only surviving record of which choreography
    // this was. Measured case: five demo runs in one session, all reading `demo`.
    const summary = summarizeRun({
      startedAt: '2026-08-11T15:44:00Z',
      endedAt: '2026-08-11T15:46:00Z',
      run: 'demo',
      what: 'demo:server-switch',
    });
    expect(summary.what).toBe('demo:server-switch');
  });

  it('omits `what` when it would only repeat the run kind', () => {
    const summary = summarizeRun({
      startedAt: '2026-08-11T15:44:00Z',
      endedAt: '2026-08-11T15:46:00Z',
      run: 'test:rta',
      what: 'test:rta',
    });
    expect(summary.what).toBeUndefined();
  });

  it('carries the invocation and the code it ran against', () => {
    const summary = summarizeRun({
      startedAt: '2026-08-11T15:44:00Z',
      endedAt: '2026-08-11T15:46:00Z',
      run: 'test:rta',
      variant: 'test:rta:fast',
      commit: 'abc1234',
      dirty: true,
    });
    expect(summary).toMatchObject({ variant: 'test:rta:fast', commit: 'abc1234', dirty: true });
  });

  it('emits the four filter keys even when they are unknown', () => {
    // The contract that separates these from `what`: they are what a baseline
    // SELECTS on, so `runs.filter(r => r.variant === 'test:rta')` must never drop a
    // row because the field was omitted as redundant. `null` says unknown; missing
    // would require the reader to know a convention.
    const summary = summarizeRun({ startedAt: 'a', endedAt: 'b', run: 'test:rta' });
    expect(summary.variant).toBeNull();
    expect(summary.commit).toBeNull();
    expect(summary.dirty).toBeNull();
    expect(summary.tree).toBeNull();
    expect(summary.deviceKey).toBeNull();
    expect(Object.keys(summary)).toEqual(
      expect.arrayContaining(['variant', 'commit', 'dirty', 'tree', 'deviceKey']),
    );
  });

  it('records WHICH device the run drove', () => {
    // The baseline is specified on one device (`.200`) because the three Rokus on
    // this LAN are not interchangeable. `variant` and `commit` cannot separate a
    // stray `.177` run from that series (a baseline's whole point is that those
    // two are identical across its runs), so the device has to be its own key.
    const summary = summarizeRun({
      startedAt: 'a',
      endedAt: 'b',
      run: 'test:rta',
      deviceKey: 'ac4701ca4a5d8a0b',
    });
    expect(summary.deviceKey).toBe('ac4701ca4a5d8a0b');
  });

  it('keeps `variant` even when it equals the run kind — unlike `what`', () => {
    // A full `npm run test:rta` has variant === run. Omitting it there is exactly
    // the case that would break a filter, so the redundancy rule that governs
    // `what` does not apply here, on purpose.
    const summary = summarizeRun({
      startedAt: 'a',
      endedAt: 'b',
      run: 'test:rta',
      variant: 'test:rta',
      what: 'test:rta',
    });
    expect(summary.variant).toBe('test:rta');
    expect(summary.what).toBeUndefined();
  });

  it('collects the unregistered kinds, deduplicated', () => {
    const summary = summarizeRun({
      startedAt: '2026-08-10T14:02:00Z',
      endedAt: '2026-08-10T14:14:00Z',
      failures: [
        { kind: 'made-up', kindUnknown: true },
        { kind: 'made-up', kindUnknown: true },
        { kind: WAIT_FOR_TIMEOUT },
      ],
    });
    expect(summary.unknownKinds).toEqual(['made-up']);
  });
});

describe('serverResetsHourly in the run summary', () => {
  const base = {
    run: 'test:rta',
    startedAt: '2026-08-10T14:52:00Z',
    endedAt: '2026-08-10T15:04:00Z',
    failures: [
      {
        at: '2026-08-10T15:01:00Z',
        kind: 'made-up',
        test: 'screen "x" loads',
        afterHourBoundary: true,
        state: {},
      },
    ],
  };

  it('prints no hour line and no reset tag for a server that does not reset', () => {
    const text = formatRunSummary(summarizeRun({ ...base, serverResetsHourly: false })).join('\n');
    expect(text).not.toContain('crossed the top of the hour');
    expect(text).not.toContain('[AFTER the hourly reset]');
  });

  it('still prints both when the field is absent', () => {
    const text = formatRunSummary(summarizeRun(base)).join('\n');
    expect(text).toContain('crossed the top of the hour');
    expect(text).toContain('[AFTER the hourly reset]');
  });

  it('carries the field when it is a boolean and omits it when undefined', () => {
    expect(summarizeRun({ ...base, serverResetsHourly: false }).serverResetsHourly).toBe(false);
    expect(summarizeRun({ ...base, serverResetsHourly: true }).serverResetsHourly).toBe(true);
    expect(summarizeRun(base).serverResetsHourly).toBeUndefined();
  });
});

describe('formatRunSummary', () => {
  /**
   * A summary for an RTA run. Every case names its run kind, because the `[tag]`
   * on each printed line is derived from it, and `endRun`, the only real caller,
   * always supplies one. A `run`-less summary is not a shape this receives.
   */
  const rta = (fields) => summarizeRun({ run: 'test:rta', ...fields });

  it('prints the tree of a run on uncommitted code', () => {
    const lines = formatRunSummary(
      rta({
        startedAt: 'a',
        endedAt: 'b',
        outcome: 'passed',
        commit: 'abc1234',
        dirty: true,
        tree: '2779af91998e5dd089f1ef3110b3a41ff991da2b',
      }),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('tested uncommitted code on abc1234 (tree 2779af9)');
    expect(lines[0]).toContain('prints 2779af9');
  });

  it('says nothing about the tree for a clean run', () => {
    expect(
      formatRunSummary(
        rta({
          startedAt: 'a',
          endedAt: 'b',
          outcome: 'passed',
          commit: 'abc1234',
          dirty: false,
          tree: '2779af91998e5dd089f1ef3110b3a41ff991da2b',
        }),
      ),
    ).toEqual([]);
  });

  it('says nothing about a clean run inside one hour', () => {
    // Silence on the happy path is the whole reason this can live in every run.
    expect(
      formatRunSummary(
        rta({
          startedAt: '2026-08-10T14:02:00Z',
          endedAt: '2026-08-10T14:14:00Z',
          failures: [],
        }),
      ),
    ).toEqual([]);
  });

  it('warns about an hour-crossing run even when every test passed', () => {
    // A green run that straddled the reset is still a run whose result was taken
    // against a fixture that changed underneath it.
    const lines = formatRunSummary(
      rta({
        startedAt: '2026-08-10T14:52:00Z',
        endedAt: '2026-08-10T15:04:00Z',
        failures: [],
      }),
    );
    expect(lines.join('\n')).toMatch(/crossed the top of the hour \(14:52→15:04 UTC\)/);
    expect(lines.join('\n')).toContain('user settings and watch history');
    expect(lines.join('\n')).toContain('re-run it inside one hour before debugging it');
  });

  it('prints a recorded test failure with its message, cut to the first line', () => {
    const text = formatRunSummary(
      rta({
        startedAt: '2026-08-10T14:02:00Z',
        endedAt: '2026-08-10T14:14:00Z',
        failures: [
          {
            kind: 'test-failed',
            test: 'grp > a',
            message: 'expected 1 to be 2\nmore',
            at: '2026-08-10T14:05:00Z',
          },
        ],
      }),
    ).join('\n');
    expect(text).toContain('1 failure(s) recorded in this run');
    expect(text).toContain('grp > a — test-failed');
    expect(text).toContain('expected 1 to be 2');
    expect(text).not.toContain('more');
  });

  it('tags each line with the RUN KIND, not with the RTA harness', () => {
    // This module is shared with the Rooibos runner, so a hardcoded `[rta]` would
    // print over `npm run test:unit`: the same "named for the other harness"
    // dishonesty the per-kind directory split removed, only in the output rather
    // than on disk. The tag is derived from the record directory's own name, so
    // there is no second mapping that can drift out of sync with `runDir`.
    const rooibos = formatRunSummary(
      summarizeRun({
        run: 'run-roku-tests',
        startedAt: '2026-08-10T14:52:00Z',
        endedAt: '2026-08-10T15:04:00Z',
        failures: [],
      }),
    ).join('\n');
    expect(rooibos).toContain('[device]');
    expect(rooibos).not.toContain('[rta]');

    // ...and the harness that IS rta still says so.
    const suite = formatRunSummary(
      rta({ startedAt: '2026-08-10T14:52:00Z', endedAt: '2026-08-10T15:04:00Z', failures: [] }),
    ).join('\n');
    expect(suite).toContain('[rta]');

    // Every run kind maps to a distinct tag, so a demo and a screenshot matrix
    // cannot be confused in a scrollback.
    const tagFor = (run) =>
      formatRunSummary(
        summarizeRun({
          run,
          startedAt: '2026-08-10T14:52:00Z',
          endedAt: '2026-08-10T15:04:00Z',
          failures: [],
        }),
      )[0].split(' ')[0];
    const tags = ['test:rta', 'capture-screenshots', 'demo', 'run-roku-tests'].map(tagFor);
    expect(new Set(tags).size).toBe(4);
  });

  it('drops the hour warning for a cumulative watch session', () => {
    // Watch mode resets once at session start and folds once at exit, so any
    // session over an hour trips the flag. A flag that always fires is noise, and
    // it would be noisiest in the mode where you are already watching the output.
    const lines = formatRunSummary(
      rta({
        startedAt: '2026-08-10T14:52:00Z',
        endedAt: '2026-08-10T18:04:00Z',
        failures: [],
        cumulative: true,
      }),
    );
    expect(lines).toEqual([]);
  });

  it('labels a cumulative failure list as the session, not the run', () => {
    const lines = formatRunSummary(
      rta({
        startedAt: '2026-08-10T14:52:00Z',
        endedAt: '2026-08-10T18:04:00Z',
        failures: [{ at: '2026-08-10T15:01:00Z', kind: WAIT_FOR_TIMEOUT }],
        cumulative: true,
      }),
    ).join('\n');
    expect(lines).toContain('this watch session');
    expect(lines).not.toContain('crossed the top of the hour');
  });

  it('names each failure with the state that was captured', () => {
    const lines = formatRunSummary(
      rta({
        startedAt: '2026-08-10T14:52:00Z',
        endedAt: '2026-08-10T15:04:00Z',
        failures: [
          {
            at: '2026-08-10T15:01:00Z',
            kind: DETAIL_ROW_NOT_FOUND,
            test: 'screen "seasonDetails" loads',
            afterHourBoundary: true,
            state: {
              // ItemDetails extends JRScreen, which has no `loadState`: that
              // field is BaseGridView's. A detail-screen record legitimately
              // carries none, and the shell fields are what answer instead.
              view: { subtype: 'ItemDetails' },
              focus: { subtype: 'ExtrasRowList' },
              shell: { isLoading: false, isRemoteDisabled: false },
            },
          },
        ],
      }),
    ).join('\n');
    expect(lines).toContain('screen "seasonDetails" loads');
    expect(lines).toContain('detail-row-not-found');
    expect(lines).toContain('view=ItemDetails');
    expect(lines).toContain('[AFTER the hourly reset]');
    expect(lines).not.toContain('loadState=');
  });

  it('surfaces a swallowed-input failure in the roll-up', () => {
    // `isRemoteDisabled` means JRScene.onKeyEvent was returning true for every key
    // we sent: the north-star failure mode, and the one a roll-up must not bury.
    const lines = formatRunSummary(
      rta({
        startedAt: '2026-08-10T14:02:00Z',
        endedAt: '2026-08-10T14:14:00Z',
        failures: [
          {
            at: '2026-08-10T14:10:00Z',
            kind: WAIT_FOCUSED_TIMEOUT,
            state: { shell: { isRemoteDisabled: true } },
          },
        ],
      }),
    ).join('\n');
    expect(lines).toContain('input=BLOCKED');
  });

  it('names the open dialog in the roll-up, with or without a title', () => {
    // Focus alone only says a dialog is up; the roll-up is what gets read after a run.
    const lines = formatRunSummary(
      rta({
        startedAt: '2026-08-10T14:02:00Z',
        endedAt: '2026-08-10T14:14:00Z',
        failures: [
          {
            at: '2026-08-10T14:10:00Z',
            kind: WAIT_FOCUSED_TIMEOUT,
            state: { dialog: { subtype: 'JRDialog', title: 'Watched' } },
          },
          {
            at: '2026-08-10T14:11:00Z',
            kind: WAIT_FOCUSED_TIMEOUT,
            state: { dialog: { subtype: 'QuickConnectDialog' } },
          },
          { at: '2026-08-10T14:12:00Z', kind: WAIT_FOCUSED_TIMEOUT, state: {} },
        ],
      }),
    );
    const failureLines = lines.filter((line) => line.includes(WAIT_FOCUSED_TIMEOUT));
    expect(failureLines).toHaveLength(3);
    expect(failureLines[0]).toContain('dialog=JRDialog("Watched")');
    expect(failureLines[1]).toMatch(/dialog=QuickConnectDialog( |$)/);
    expect(failureLines[2]).not.toContain('dialog=');
  });

  it('names the attempt for a screenshot retry, so a recovered screen reads as one', () => {
    const lines = formatRunSummary(
      rta({
        startedAt: '2026-08-10T14:02:00Z',
        endedAt: '2026-08-10T14:14:00Z',
        failures: [
          {
            at: '2026-08-10T14:10:00Z',
            kind: GRID_LOAD_TIMEOUT,
            context: { screen: 'en_US/moviesLibrary', attempt: 1, attempts: 3 },
          },
        ],
      }),
    ).join('\n');
    expect(lines).toContain('en_US/moviesLibrary');
    expect(lines).toContain('(attempt 1)');
  });

  it('names the demo take, the other label Vitest cannot supply', () => {
    // A demo failure carries neither a test name nor a screen, so without this it
    // printed a bare kind, which does not say which choreography was running.
    const lines = formatRunSummary(
      rta({
        startedAt: '2026-08-10T14:02:00Z',
        endedAt: '2026-08-10T14:14:00Z',
        failures: [
          {
            at: '2026-08-10T14:10:00Z',
            kind: WAIT_FOR_TIMEOUT,
            context: { take: 'browse-and-play' },
          },
        ],
      }),
    ).join('\n');
    expect(lines).toContain('browse-and-play');
  });

  it('warns loudly about an unregistered kind, where the operator will see it', () => {
    // The bucket-split guard. This line lands in the artifact a baseline operator
    // reads after every run, so a forked bucket announces itself at the moment it
    // would corrupt the number.
    const lines = formatRunSummary(
      rta({
        startedAt: '2026-08-10T14:02:00Z',
        endedAt: '2026-08-10T14:14:00Z',
        failures: [{ at: '2026-08-10T14:10:00Z', kind: 'detail-rows-missing', kindUnknown: true }],
      }),
    ).join('\n');
    expect(lines).toContain('unregistered failure kind(s): detail-rows-missing');
    expect(lines).toContain('FAILURE_KINDS');
  });

  it('still names a failure whose device state could not be read', () => {
    // An unreachable device is itself the finding: it must not format away.
    const lines = formatRunSummary(
      rta({
        startedAt: '2026-08-10T14:02:00Z',
        endedAt: '2026-08-10T14:14:00Z',
        failures: [{ at: '2026-08-10T14:10:00Z', kind: WAIT_FOR_TIMEOUT, label: 'home rows' }],
      }),
    ).join('\n');
    expect(lines).toContain('home rows');
    expect(lines).toContain('wait-for-timeout');
  });
});

describe('foldResolutions — coverage first, then the two defects', () => {
  const at = { startedAt: '2026-08-12T01:07:47Z', endedAt: '2026-08-12T01:07:48Z' };

  it('reports the audited COUNT even when nothing was wrong', () => {
    // The count is the first thing to read: "no anomalies" means nothing if the audit
    // only ever ran twice. A clean result is only interpretable next to its coverage.
    expect(
      foldResolutions([
        { id: 'homeRows', count: 1, presented: true },
        { id: 'jrDialog', count: 1, presented: true },
      ]),
    ).toEqual({ audited: 2, ambiguous: [], notPresented: [] });
  });

  it('separates a DUPLICATE from a NOT-PRESENTED read', () => {
    // They are different defects with different fixes. A shared list would merge them
    // the way a shared failure-kind slug merges two failure classes.
    const folded = foldResolutions([
      {
        id: 'buttons',
        count: 2,
        presented: true,
        subtypes: ['JRButtonGroup', 'JRButtons'],
        label: 'a',
      },
      { id: 'homeRows', count: 1, presented: false, hiddenAt: '#view', label: 'b' },
    ]);
    expect(folded.ambiguous).toEqual([
      { at: 'a (#buttons)', count: 2, subtypes: ['JRButtonGroup', 'JRButtons'] },
    ]);
    expect(folded.notPresented).toEqual([{ at: 'b (#homeRows)', hiddenAt: '#view' }]);
  });

  it('lists a site ONCE however many times it fired', () => {
    // A nav helper runs on ~30 navigations a suite. Thirty copies of one finding is a
    // wall to scroll past; the actionable question is WHICH read is wrong, not how often
    // the same one repeated.
    const folded = foldResolutions([
      { id: 'homeRows', count: 1, presented: false, hiddenAt: '#view', label: 'home rows' },
      { id: 'homeRows', count: 1, presented: false, hiddenAt: '#view', label: 'home rows' },
    ]);
    expect(folded.audited).toBe(2);
    expect(folded.notPresented).toHaveLength(1);
  });

  it('can report BOTH defects for one read', () => {
    const folded = foldResolutions([
      { id: 'buttons', count: 2, presented: false, hiddenAt: '#view', subtypes: ['A'], label: 'x' },
    ]);
    expect(folded.ambiguous).toHaveLength(1);
    expect(folded.notPresented).toHaveLength(1);
  });

  it('ignores malformed records rather than throwing', () => {
    // Bookkeeping must never fail the run it is bookkeeping about.
    expect(foldResolutions([null, {}, { count: 2 }])).toEqual({
      audited: 0,
      ambiguous: [],
      notPresented: [],
    });
    expect(foldResolutions(undefined)).toEqual({ audited: 0, ambiguous: [], notPresented: [] });
  });

  it('carries a truncation marker through, and does not count it as an audited read', () => {
    // `audited` is a COVERAGE claim, so it must not be possible to read a capped audit as
    // a complete one. The marker is a record on the same stream rather than a counter,
    // because the counter would live in a Vitest worker and the fold happens in the parent.
    const folded = foldResolutions([
      { id: 'homeRows', count: 1, presented: true },
      { truncated: true, budget: 200 },
      { id: 'osd', count: 1, presented: true },
    ]);
    expect(folded.audited).toBe(2);
    expect(folded.truncated).toBe(true);
  });

  it('omits `truncated` entirely when the audit ran to completion', () => {
    // Same rule as the optional keys around it: an ordinary line keeps the shape it had,
    // so older ledger entries stay comparable.
    expect(foldResolutions([{ id: 'homeRows', count: 1, presented: true }])).not.toHaveProperty(
      'truncated',
    );
  });

  it('leaves no `resolutions` key in the LEDGER LINE when the audit did not run', () => {
    // Asserted on the serialized line for the same reason `assertions` is: older ledger
    // entries have to stay comparable, and the audit is env-gated so most runs have none.
    const s = summarizeRun({ ...at, run: 'test:rta', outcome: RUN_OUTCOMES.PASSED });
    expect(JSON.parse(JSON.stringify(s))).not.toHaveProperty('resolutions');
  });

  it('carries a CLEAN audit onto the summary — zero anomalies is a result', () => {
    const s = summarizeRun({
      ...at,
      run: 'test:rta',
      outcome: RUN_OUTCOMES.PASSED,
      resolutions: { audited: 87, ambiguous: [], notPresented: [] },
    });
    expect(s.resolutions).toEqual({ audited: 87, ambiguous: [], notPresented: [] });
  });
});

describe('the image record', () => {
  const at = { startedAt: '2026-12-19T01:07:47Z', endedAt: '2026-12-19T01:07:48Z' };
  const clean = (name) => ({ name, settled: true, ms: 500, counted: 4, countedInCells: 3 });

  it('round-trips through record, read and reset', () => {
    recordImages(clean('home'), file);
    expect(readImages(file).map((r) => r.name)).toEqual(['home']);
    resetImages(file);
    expect(readImages(file)).toEqual([]);
  });

  it('folds the screen count first, then the unsettled and the imageless screens', () => {
    expect(
      foldImages([
        clean('home'),
        { name: 'movies', settled: false, ms: 8000, counted: 6, pending: [{ id: 'p' }] },
        { name: 'settings', settled: true, ms: 250, counted: 0, countedInCells: 0 },
        null,
        {},
      ]),
    ).toEqual({ screens: 3, unsettled: ['movies'], noImages: ['settings'] });
    expect(foldImages(undefined)).toEqual({ screens: 0, unsettled: [], noImages: [] });
  });

  it('leaves no `images` key in the ledger line when no screen test wrote a record', () => {
    const s = summarizeRun({ ...at, run: 'test:rta', outcome: RUN_OUTCOMES.PASSED });
    expect(JSON.parse(JSON.stringify(s))).not.toHaveProperty('images');
    const clean3 = foldImages([clean('a'), clean('b'), clean('c')]);
    expect(summarizeRun({ ...at, run: 'test:rta', images: clean3 }).images).toEqual(clean3);
  });

  it('prints both image lines on a passing run, naming screens and counts only', () => {
    const images = foldImages([
      clean('home'),
      { name: 'movies', settled: false, ms: 8000, counted: 6, pending: [{ uriPath: '/x.png' }] },
      { name: 'settings', settled: true, ms: 250, counted: 0 },
    ]);
    const text = formatRunSummary(
      summarizeRun({ ...at, run: 'test:rta', outcome: RUN_OUTCOMES.PASSED, images }),
    ).join('\n');
    expect(text).toContain('1 of 3 screen(s) did not settle their images in time: movies.');
    expect(text).toContain('1 of 3 screen(s) counted no image: settings.');
    expect(text).not.toContain('/x.png');
  });

  it('prints nothing for a clean image record', () => {
    const images = foldImages([clean('home'), clean('movies')]);
    expect(
      formatRunSummary(
        summarizeRun({ ...at, run: 'test:rta', outcome: RUN_OUTCOMES.PASSED, images }),
      ),
    ).toEqual([]);
  });
});

describe('the timing record', () => {
  it('round-trips through record, read and reset', () => {
    recordTiming({ kind: 'file', name: 'a.spec.js', ms: 5, state: 'passed' }, file);
    recordTiming({ kind: 'suite', name: 'S', ms: 7, state: null }, file);
    expect(readTimings(file).map((t) => t.name)).toEqual(['a.spec.js', 'S']);
    resetTimings(file);
    expect(readTimings(file)).toEqual([]);
  });

  it('folds file and suite entries apart from test entries, slowest first', () => {
    const { timings, testTimings } = foldTimings([
      { kind: 'file', name: 'a', ms: 10, state: 'passed' },
      { kind: 'suite', name: 'b', ms: 30, state: null },
      { kind: 'test', file: 'a', name: 't1', ms: 3, state: 'passed' },
      { kind: 'test', file: 'a', name: 't2', ms: 9, state: 'failed' },
    ]);
    expect(timings).toEqual([
      { name: 'b', ms: 30, state: null },
      { name: 'a', ms: 10, state: 'passed' },
    ]);
    expect(testTimings).toEqual([
      { file: 'a', name: 't2', ms: 9, state: 'failed' },
      { file: 'a', name: 't1', ms: 3, state: 'passed' },
    ]);
  });

  it('drops a malformed record', () => {
    const { timings, testTimings } = foldTimings([
      null,
      'x',
      { kind: 'file', name: 'a' },
      { kind: 'file', name: 'b', ms: Number.NaN },
      { kind: 'file', name: 'c', ms: 1, state: 'passed' },
    ]);
    expect(timings.map((t) => t.name)).toEqual(['c']);
    expect(testTimings).toEqual([]);
  });

  it('foldTimings returns steps records as stepTimings, in order, apart from timings', () => {
    const { timings, testTimings, stepTimings } = foldTimings([
      { kind: 'steps', scope: 'test', file: 'a', name: 't1', steps: { wait: 5 } },
      { kind: 'test', file: 'a', name: 't1', ms: 3, state: 'passed' },
      { kind: 'steps', scope: 'file', file: 'a', name: 'a', steps: { relaunch: 9 } },
      { kind: 'steps', scope: 'file', name: 'bad' },
    ]);
    expect(stepTimings).toEqual([
      { scope: 'test', file: 'a', name: 't1', steps: { wait: 5 } },
      { scope: 'file', file: 'a', name: 'a', steps: { relaunch: 9 } },
    ]);
    expect(timings).toEqual([]);
    expect(testTimings).toHaveLength(1);
  });

  it('foldTimings keeps calls and sites when they are objects', () => {
    const calls = { relaunch: 2 };
    const sites = { relaunch: { 'a.js:1': { ms: 5, calls: 2 } } };
    const { stepTimings } = foldTimings([
      { kind: 'steps', scope: 'test', file: 'a', name: 't', steps: { relaunch: 5 }, calls, sites },
      { kind: 'steps', scope: 'test', file: 'a', name: 'u', steps: {}, calls: 'x', sites: null },
    ]);
    expect(stepTimings[0]).toEqual({
      scope: 'test',
      file: 'a',
      name: 't',
      steps: { relaunch: 5 },
      calls,
      sites,
    });
    expect(stepTimings[1]).toEqual({ scope: 'test', file: 'a', name: 'u', steps: {} });
  });

  it('foldTimings returns launch records as launches, in order, apart from the rest', () => {
    const { timings, testTimings, stepTimings, launches } = foldTimings([
      { kind: 'launch', file: 'a', name: 't1', reused: false, reason: 'first test in the file' },
      { kind: 'test', file: 'a', name: 't1', ms: 3, state: 'passed' },
      { kind: 'launch', file: 'a', name: 't2', reused: true, reason: null, putBack: ['u/k'] },
      { kind: 'launch', file: 'a', name: 'bad' },
    ]);
    expect(launches).toEqual([
      { file: 'a', name: 't1', reused: false, reason: 'first test in the file' },
      { file: 'a', name: 't2', reused: true, reason: null, putBack: ['u/k'] },
    ]);
    expect(timings).toEqual([]);
    expect(stepTimings).toEqual([]);
    expect(testTimings).toHaveLength(1);
  });

  it('summarizeRun omits timings when empty and carries them when not', () => {
    const base = { startedAt: 'a', endedAt: 'b', run: 'test:rta' };
    expect(summarizeRun(base).timings).toBeUndefined();
    const timings = [{ name: 'a', ms: 1, state: 'passed' }];
    expect(summarizeRun({ ...base, timings }).timings).toEqual(timings);
  });
});

describe('known failures in the run summary', () => {
  const at = { startedAt: '2026-08-12T01:07:47Z', endedAt: '2026-08-12T01:07:48Z' };
  const knownFailures = [
    { ref: '#945', title: 'https://example.test/945', match: { test: 'known one' } },
  ];
  const failures = [
    { at: '2026-08-12T01:07:48Z', kind: 'wait-for-timeout', test: 'known one' },
    { at: '2026-08-12T01:07:48Z', kind: 'wait-for-timeout', test: 'new one' },
  ];

  it('stamps known on a matching failure and leaves the other unchanged', () => {
    const summary = summarizeRun({ ...at, outcome: RUN_OUTCOMES.FAILED, failures, knownFailures });
    expect(summary.failures[0].known).toEqual({
      ref: '#945',
      title: 'https://example.test/945',
    });
    expect(summary.failures[1]).toEqual(failures[1]);
    expect('known' in summary.failures[1]).toBe(false);
  });

  it('prints the known line under the failure and a count line', () => {
    const summary = summarizeRun({ ...at, outcome: RUN_OUTCOMES.FAILED, failures, knownFailures });
    const text = formatRunSummary({ ...summary, run: 'test:rta' }, 'x.jsonl').join('\n');
    expect(text).toContain('known: #945 (https://example.test/945)');
    expect(text).toContain(
      '1 of 2 captured failure(s) are listed in tests/rta/known-failures.json; 1 is not.',
    );
  });

  it('ends the count line without a "not" clause when every failure is listed', () => {
    const all = [{ ...knownFailures[0], match: { kind: 'wait-for-timeout', test: undefined } }];
    const listed = [
      { at: '2026-08-12T01:07:48Z', kind: 'wait-for-timeout', test: 'known one' },
      { at: '2026-08-12T01:07:48Z', kind: 'wait-for-timeout', test: 'known two' },
    ];
    const summary = summarizeRun({
      ...at,
      outcome: RUN_OUTCOMES.FAILED,
      failures: listed,
      knownFailures: all,
    });
    const text = formatRunSummary({ ...summary, run: 'test:rta' }, 'x.jsonl').join('\n');
    expect(text).toContain(
      '2 of 2 captured failure(s) are listed in tests/rta/known-failures.json.',
    );
    expect(text).not.toContain('is not');
  });

  it('prints nothing extra when no failure matches', () => {
    const summary = summarizeRun({ ...at, outcome: RUN_OUTCOMES.FAILED, failures });
    const text = formatRunSummary({ ...summary, run: 'test:rta' }, 'x.jsonl').join('\n');
    expect(text).not.toContain('known-failures.json');
    expect(text).not.toContain('known:');
  });
});

describe('markRecorded', () => {
  it('marks an error as recorded; a plain one or none is not', () => {
    expect(isRecordedFailure(markRecorded(new Error('x'), 'wait-for-timeout'))).toBe(true);
    expect(isRecordedFailure(new Error('x'))).toBe(false);
    expect(isRecordedFailure(undefined)).toBe(false);
  });
});
