/**
 * The entry point for every RTA run: deploy, snapshot the device registry, run
 * Vitest as a CHILD, then restore, including when you Ctrl-C.
 *
 *   npm run test:rta            build + deploy + run (a direct `node scripts/rta-run.js` builds too)
 *   npm run test:rta:fast       skip the deploy (RTA_NO_DEPLOY=1)
 *   npm run test:rta:capture    also dump per-screen PNGs (RTA_CAPTURE=1)
 *   npm run test:rta:tdd        watch mode
 *
 * ## Why a parent process, and not Vitest's globalSetup
 *
 * The registry lifecycle cannot live inside Vitest. Two reasons, one measured
 * and one structural:
 *
 *  - **Measured** on `.178` 2026-08-10: with the lifecycle in the specs'
 *    `beforeAll`/`afterAll`, SIGINT ~15 s into `npm run test:rta` left the
 *    device signed into `demo.jellyfin.org` as the demo user, with no restore
 *    output at all. `afterAll` does not run on a terminated process, and
 *    this is the reported "RTA signed my device into the demo server" bug,
 *    reproduced on demand.
 *  - **Structural**: moving the arming up to `globalSetup` does not fix that.
 *    Vitest's reporter installs its own `SIGINT` handler that calls
 *    `process.exit()` on a 1 ms timer (the reporter's `addCleanupListeners()`),
 *    and a restore takes tens of seconds: write, cold restart, verify. Any async
 *    handler inside the Vitest process is racing an exit it cannot win.
 *
 * A parent that owns Vitest as a child has neither problem: the interrupt stops
 * the CHILD, and the parent (which nothing else is trying to exit) waits for the
 * restore to finish before exiting itself. Verified on `.178` 2026-08-10:
 * SIGINT mid-suite restored the full registry to 0 differences.
 *
 * The restore itself runs in a helper (`scripts/rta-restore.js --takeover`) started
 * outside this process's tree. A tool that stops a task signals every descendant, then
 * kills them about a second later, which is far shorter than a restore, so a restore
 * running in this process or in a child of it is cut off.
 *
 * `globalSetup` still runs, but only to refuse a bare `vitest` invocation that
 * would bypass this file and leave a device stranded.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { constants } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { probeFixture } from './lib/fixture-probe.js';
import { isThisMachine, probeHost } from './lib/host-probe.js';
import { startConsoleCapture, keepFailedConsole, readAppCrashes } from './lib/console-capture.js';
import {
  interruptGate,
  onStopOnce,
  relayJobControl,
  signalGroup,
  spawnOutsideTree,
} from './lib/process-group.js';
import { stopBeforeSuite, crashedAtLaunch, reportAppCrashes } from './lib/rta-early-exit.js';
import { takeoverArgs, restoreRecovery } from './lib/restore-takeover.js';
import { isProcessAlive } from './lib/process-liveness.cjs';
import { loadKnownFailures } from './lib/known-failures.js';
import {
  ciContext,
  formatCiReport,
  publicNames,
  requirePreSuiteProof,
  suiteVerdict,
  validateSuiteInputs,
  CI_RESERVE_MS,
  waitForCiSuite,
  writeCiReport,
} from './lib/rta-ci.js';
import {
  AFFECTED_VARIANT,
  assessExecution,
  buildStepsBeforeDeploy,
  executionArgs,
  printsSkipNotes,
  specTimes,
  summarizeFailure,
} from './lib/rta-execution.js';
import { REQUIRED_FIXTURE_CASES } from '../tests/rta/lib/fixture-contract.js';
import { probeFile } from '../tests/rta/areas.js';
import {
  DEFAULT_BASE,
  FULL_COMMIT_ID,
  describeSelection,
  liveChanges,
  replayChanges,
  selectSpecs,
  validateMap,
} from './rta-selection.js';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
  // Help must not take the device, build or deploy. Vitest's own help runs with no RTA config.
  console.log(
    'Usage: npm run test:rta | test:rta:fast | test:rta:capture | test:rta:tdd | test:rta:affected | rta:probe -- <name>',
  );
  console.log('Arguments after -- go to Vitest. Its options follow.');
  console.log('More: docs/dev/rta-tests.md\n');
  const help = spawnSync(
    process.execPath,
    [path.join(repoRoot, 'node_modules', 'vitest', 'vitest.mjs'), '--help'],
    { cwd: repoRoot, stdio: 'inherit' },
  );
  process.exit(help.status ?? 1);
}
const affected = args[0] === '--affected';
// `npm run rta:probe -- <name>`: one throwaway probe in tests/rta/probes/, run as a spec is.
const probe = args[0] === '--probe';
let probePath;
if (probe) {
  try {
    probePath = probeFile(args[1]);
  } catch (err) {
    console.error(`[rta] ${err.message}`);
    process.exit(1);
  }
  if (!fs.existsSync(path.join(repoRoot, probePath))) {
    console.error(
      `[rta] no probe at ${probePath}. Copy tests/rta/probes/example.probe.js there to start one.`,
    );
    process.exit(1);
  }
  if (args.includes('--ci-full')) {
    console.error('[rta] a probe never runs as the CI suite.');
    process.exit(1);
  }
}
const ciRequested = args.includes('--ci-full');
let ci;
const setupStarted = performance.now();
if (ciRequested) {
  try {
    validateSuiteInputs(args, process.env);
    if (fs.realpathSync(repoRoot) !== process.cwd()) {
      throw new Error('Start RTA CI from the checkout.');
    }
    if (fs.lstatSync(path.join(repoRoot, '.env'), { throwIfNoEntry: false })) {
      throw new Error('RTA CI does not use a checkout environment file.');
    }
    const endBy = Number(process.env.RTA_CI_END_BY);
    if (
      !/^\d+$/.test(process.env.RTA_CI_END_BY ?? '') ||
      !Number.isSafeInteger(endBy) ||
      endBy - CI_RESERVE_MS - Date.now() <= 0
    ) {
      throw new Error('RTA CI has no time left for the suite.');
    }
    const context = ciContext(process.env, repoRoot);
    const phaseTimes = requirePreSuiteProof(context.attemptDir);
    const { specs } = validateMap(repoRoot);
    process.env.RTA_STATE_ROOT = context.root;
    process.umask(0o077);
    ci = {
      ...context,
      phaseTimes,
      expectedSpecs: [...specs.keys()],
      requiredCases: REQUIRED_FIXTURE_CASES,
      suiteStopBy: endBy - CI_RESERVE_MS,
    };
  } catch {
    console.error(
      '[rta] CI setup refused. Check the attempt, fixture, spec map and registry recovery.',
    );
    process.exit(1);
  }
}

function parseAffected(args) {
  if (
    args[0] === '--replay' &&
    args.length > 1 &&
    args.slice(1).every((id) => FULL_COMMIT_ID.test(id))
  ) {
    return { replay: args.slice(1) };
  }
  const dryRun = args.includes('--dry-run');
  const rest = args.filter((arg) => arg !== '--dry-run');
  if (
    args.length - rest.length <= 1 &&
    (!rest.length ||
      (rest.length === 2 && rest[0] === '--base' && rest[1] && !rest[1].startsWith('-')))
  ) {
    return { dryRun, base: rest[1] ?? DEFAULT_BASE };
  }
  console.error(
    '[rta] Usage: test:rta:affected -- [--dry-run] [--base <ref>] | --replay <full commit ID>...',
  );
  process.exit(1);
}

function selectionFor(input) {
  return input.reason
    ? { scope: 'full', reason: input.reason }
    : selectSpecs(repoRoot, input.paths);
}

let selected;
if (affected) {
  const options = parseAffected(args.slice(1));
  if (options.replay) {
    let subset = 0;
    let none = 0;
    for (const id of options.replay) {
      const selection = selectionFor(replayChanges(repoRoot, id));
      if (selection.scope === 'subset') subset++;
      if (selection.scope === 'none') none++;
      console.log(`[rta] ${id} ${describeSelection(selection)}`);
    }
    console.log(
      `[rta] replay total: ${options.replay.length}; subset: ${subset}; none: ${none}; full: ${options.replay.length - subset - none}`,
    );
    // Replay output is also consumed through a pipe, where writes are asynchronous.
    await new Promise((resolve) => process.stdout.write('', resolve));
    process.exit(0);
  }
  const changes = liveChanges(repoRoot, options.base);
  const selection = selectionFor(changes);
  console.log(
    `[rta] affected base ${changes.base ?? '(unresolved)'}; ${describeSelection(selection)}`,
  );
  if (selection.scope === 'none') {
    await new Promise((resolve) => process.stdout.write('', resolve));
    process.exit(0);
  }
  if (options.dryRun) {
    await new Promise((resolve) => process.stdout.write('', resolve));
    process.exit(0);
  }
  selected = selection.specs;
}
const watch = !affected && args.includes('--watch');
const passthrough = ci
  ? []
  : affected
    ? (selected ?? [])
    : (probe ? args.slice(2) : args).filter((arg) => arg !== '--watch');
const runName = watch ? 'test:rta:tdd' : 'test:rta';

const [
  { setupRtaEnv, deployRtaBuild, relaunch, checkRemoteKeys },
  { snapshotRegistry, readSnapshotFile, readStrandedSnapshot },
  { earlyStopForInvocation },
  { RTA_CONFIG, ServerSettingError, serverResetsHourly },
  {
    beginRun,
    FAILURE_KINDS,
    recordFailure,
    readFailures,
    readRuns,
    readTimings,
    recordFixtureReading,
    recordHostReading,
    RUN_OUTCOMES,
    rtaRunOutcome,
  },
  { acquireDeviceLock },
  { ledgerFor, headMatcher, readPooledRuns, reportSpecHistory, specHistory, specSamples },
] = await Promise.all([
  import('../tests/rta/lib/driver.js'),
  import('../tests/rta/lib/registry.js'),
  import('../tests/rta/setup/early-stop-reporter.js'),
  import('../tests/rta/config.js'),
  import('./run-record.js'),
  import('./device-lock.js'),
  import('./flake-baseline.js'),
]);

// Read the server before anything takes the device, so a run with none set refuses here.
let server;
try {
  server = RTA_CONFIG.server;
} catch (error) {
  if (!(error instanceof ServerSettingError)) throw error;
  console.error(error.message);
  process.exit(1);
}

if (affected && process.env.RTA_NO_DEPLOY === '1') {
  console.error('[rta] test:rta:affected requires deploying the current checkout.');
  process.exit(1);
}
setupRtaEnv(); // throws if ROKU_IP / ROKU_PASSWORD are missing: fail before touching anything

if (affected) {
  // The run kind keeps records in the existing RTA ledger, even when run directly.
  process.env.npm_lifecycle_event = AFFECTED_VARIANT;
}

// A helper can survive a canceled CI job. Check its snapshot before taking the device.
if (ci) readStrandedSnapshot();

// Claim the device BEFORE the deploy. Acquisition is one API call, the deploy is
// minutes, so a contended run fails in about a second instead of after a build,
// which is the difference between an agent being able to react and not.
const lock = await acquireDeviceLock({ what: runName });
if (ci && lock.degraded) {
  console.error('[rta] CI could not establish the device lock state.');
  process.exit(1);
}

// A throw anywhere below this line exits the module without reaching any of the
// three `lock.release()` calls, leaving the device claimed by a dead process until
// the lease expires. Measured 2026-08-12: `npm run test:rta` against the CI device
// threw a 401 out of `deployRtaBuild()` (that device's dev password is a CI secret)
// and `npm run device:status` then reported the device held by a pid that no longer
// existed, for the full 15-minute lease. The deploy is the most failure-prone step
// here and it sits between the claim and every release.
//
// This is the lock's counterpart to `run-record.js`'s process-exit net, and it needs
// its own hook rather than sharing that one: releasing is an API call, and nothing
// can await inside a `process.on('exit')` handler.
//
// A rejection out of top-level await surfaces as `uncaughtException`, not
// `unhandledRejection` (verified on Node 22.17). Hook both rather than depend on
// which. `process.exit` still runs the record's exit net, so the run folds as
// `crashed` on the way out.
//
// Declared before the hook and assigned at the spawn below, rather than `const`
// there: the handler has to be able to kill the child, and the crash this exists for
// (the deploy 401) happens BEFORE the spawn, so a `const` declared later would make
// the handler's own reference a TDZ `ReferenceError` on exactly that path.
// (Initialized rather than bare, so the pre-spawn state is a value the handler
// tests rather than an absence, and so `prefer-const` reads the spawn as the
// reassignment it is.)
let child = null;
// The restore helper's pid once `handOff()` has started it. Declared here for the same
// reason as `child`: the crash handler below reads it.
let helperPid = null;
// Whether the run recorded an app crash: the restore helper then relaunches the app first.
let appCrashed = false;
// The run record, for the same reason: the handlers below read it, and a stop or crash
// before `beginRun` finds it `null`.
let run = null;
// The device console's path, for the crash handler. `null` until the capture starts.
let consoleFile = null;
// Until the spawn below there is no child and no restore to run, so a stop only has to free
// the lock. Without this the default signal action exits and leaves the device claimed by a
// dead pid until the lease expires.
const stopBeforeSpawn = onStopOnce(
  ['SIGINT', 'SIGTERM', 'SIGHUP'],
  (signal) =>
    stopBeforeSuite({
      run,
      releaseLock: () => lock.release(),
      exit: process.exit,
      log: console.log,
      signal,
    }),
  {
    onAbandon: () => {
      console.log(
        '[rta] second interrupt: leaving without releasing the lock; it frees when its lease expires.',
      );
      process.exit(130);
    },
  },
);
for (const event of ['uncaughtException', 'unhandledRejection']) {
  process.on(event, async (err) => {
    let launchCrashed = false;
    console.error(`\n[rta] ${event}: stopping the run.\n${err?.stack || err?.message || err}`);
    // An app that crashed at launch is a build that cannot start: count it failed, not
    // crashed. Any other crash is left to the exit net. Never let this block the release below.
    try {
      if (run && consoleFile) {
        const crashes = readAppCrashes(consoleFile);
        if (crashedAtLaunch(crashes)) {
          launchCrashed = true;
          reportAppCrashes({ crashes, consoleFile, record: recordFailure, log: console.log });
          run.close(RUN_OUTCOMES.FAILED);
        }
      }
    } catch {
      /* the release path below must run */
    }
    // Kill the child FIRST, then release. Releasing admits the next contender, and a
    // Vitest that outlives its parent keeps driving the device. Measured 2026-08-10:
    // an orphan re-seeded the demo server underneath three restore attempts. Handing
    // a live orphan and a free lock to the next run is strictly worse than the dead
    // lock this hook was added to prevent. `undefined` before the spawn, which is the
    // path the 401 takes.
    if (child) {
      // Cancel this run's normal continuation BEFORE the kill, or the kill WAKES it:
      // the main flow is parked on `child.on('exit')`, and a SIGKILL settles that
      // promise. Measured 2026-08-12 while dogfooding this hook: the woken flow read
      // the signal as exit 130, folded the run `failed` (winning the idempotent close
      // against this handler's `crashed`), and started the registry restore, racing
      // the `process.exit` below. Removing the listener leaves the promise
      // permanently unsettled, which is exactly right: on this path the handler owns
      // the exit, and the record's net gets to label the run for what it was.
      child.removeAllListeners('exit');
      signalGroup(child, 'SIGKILL');
      // A helper already started keeps restoring outside this process. Without one, it is
      // the trade the second-interrupt path makes: the registry is left as the suite had
      // it, and the snapshot on disk is the repair.
      console.log(
        isProcessAlive(helperPid)
          ? `[rta] the restore helper (pid ${helperPid}) is still restoring the device, and frees it when done.`
          : `[rta] the device is left dirty. ${restoreRecovery(launchCrashed)}`,
      );
    }
    // A live helper frees the lock itself once this process is gone (`runTakeover`).
    // Freeing it here too would admit the next run mid-restore. The helper's later release
    // then leaves that run's lock, since it frees only this run's, but the restore would
    // already have raced that run's deploy.
    if (!isProcessAlive(helperPid)) await lock.release().catch(() => {});
    process.exit(1);
  });
}

// Build this checkout before the deploy, so a run never sideloads a Rooibos test build or an
// older build left in `build/`. It runs after the lock and the stop handlers above, so a stop
// or a crash during the build frees the lock, and a contended run is refused before it builds.
const buildSteps = buildStepsBeforeDeploy({ ci, noDeploy: process.env.RTA_NO_DEPLOY === '1' });
if (buildSteps.length) console.log('[rta] building this checkout before the deploy ...');
for (const script of buildSteps) {
  const result = await new Promise((resolve, reject) => {
    const step = spawn('npm', ['run', script], { cwd: repoRoot, stdio: 'inherit' });
    step.once('error', reject);
    step.once('close', (code, signal) => resolve({ code, signal }));
  }).catch(async (error) => {
    console.error(`[rta] Could not start npm run ${script}: ${error.message}`);
    await lock.release();
    process.exit(1);
  });
  if (result.signal) {
    console.error(`[rta] npm run ${script} stopped by ${result.signal}`);
    await lock.release();
    process.exit(128 + constants.signals[result.signal]);
  }
  if (result.code !== 0) {
    console.error(`[rta] npm run ${script} failed: refusing to deploy a stale build/.`);
    await lock.release();
    process.exit(result.code ?? 1);
  }
}

// A host reading, only for a server on this machine (a remote server's host says nothing about it).
// It never refuses and never fails a run. No token is available here, so no server is asked (an
// unauthenticated request would only be refused and logged) and the two server fields
// read null; `npm run syncplay:soak` signs in and reads them.
async function recordHost(phase) {
  let local = false;
  try {
    local = isThisMachine(server.url);
  } catch {
    // a malformed server URL is the fixture probe's to report
  }
  if (!local) return;
  recordHostReading(
    await probeHost({
      transcodeDir: process.env.RTA_TRANSCODE_DIR,
      phase,
    }),
  );
}

// Opens the run record: stamps the wall-clock origin and clears the previous
// run's failure records. The origin matters rather than being decorative: the
// demo server resets on the hour, so a suite starting after roughly 46 minutes
// past the hour has that reset land MID-RUN and fail as an unrelated-looking nav
// timeout. (A full pass measured 13.6 min and 13.7 min on `.177` on 2026-08-11,
// which puts the threshold 13.7 minutes before the hour.) The Vitest child reads
// the origin back to stamp each failure; the close reports the window.
//
// `cumulative` is declared HERE rather than at the fold, because the fold is not
// always ours to make: the process-exit net in `run-record.js` closes a run the
// entry point never got to close (the abandon path below), and it can only know a
// watch session spans many iterations if the OPEN said so.
//
// `runnerArgs` is what makes a SCOPED run readable as one. Everything this file
// forwards to Vitest narrows what ran (`-t`, a spec filter, `--shard`), and none of
// it shows up in `variant`, so before this a `test:rta:fast -- -t "…"` appended a line
// a flake baseline could not tell from a full suite. `--watch` is left out of it on
// purpose: this file consumes that one itself, and it is already recorded as `cumulative`.
const known = loadKnownFailures();
for (const warning of known.warnings) console.warn(`[rta] ${warning}`);
run = beginRun({
  knownFailures: known.entries,
  lock,
  run: runName,
  cumulative: watch,
  serverResetsHourly: serverResetsHourly(server),
  runnerArgs: passthrough,
  attemptDir: ci?.attemptDir,
});

// A Roku that refuses remote keys (Control by mobile apps off) still answers every query, so
// the suite would only fail case by case on a Home press it thinks was lost. One checked press
// here stops the run before the deploy. A device that does not answer at all is left to the
// deploy, which reports it its own way.
try {
  await checkRemoteKeys();
} catch (error) {
  if (error.code === 'RTA_REMOTE_KEYS_REFUSED') {
    console.error(`[rta] ${error.message}`);
    recordFailure({
      kind: FAILURE_KINDS.RTA_STOPPED_EARLY,
      at: new Date().toISOString(),
      reason: 'device-control',
      message: error.message,
    });
    run.close(RUN_OUTCOMES.STOPPED_EARLY);
    // Again after the run summary, whose generic stopped-early advice (rerun a focused spec)
    // does not apply: nothing ran, and nothing will until the setting changes.
    console.error(`[rta] ${error.message}`);
    const lockReleased = (await lock.release()) === true;
    if (ci) {
      writeCiReport(
        ci.reportPath,
        formatCiReport(
          ci.identity,
          {
            verdict: 'suite-failed',
            coverage: null,
            // No snapshot was taken, so the registry is as found.
            restored: true,
            lockReleased,
            elapsedMs: {
              ...ci.phaseTimes,
              setup: Math.round(performance.now() - setupStarted),
              suite: 0,
              restore: 0,
            },
            failures: {
              stoppedEarly: 'device-control',
              notRun: ci.expectedSpecs.length,
              specs: [],
              cases: [],
              missingRequired: [],
            },
            specTimes: [],
          },
          { names: publicNames(repoRoot) },
        ),
      );
    }
    process.exit(1);
  }
  console.log(`[rta] remote-key check skipped: ${error.message}`);
}

// Take the fixture's pulse BEFORE the suite, and again after it. A red run against a
// degraded demo server is not a verdict on the app, and until this the record could not
// tell the two apart (see `scripts/lib/fixture-probe.js`). Awaited (it is bounded and
// costs one round trip) but never allowed to fail the run: `probeFixture` resolves on
// every path, and nothing here reads its result to decide anything.
recordFixtureReading(await probeFixture(server.url, { phase: 'start' }));
await recordHost('start');

// Copy the device console to a file for the whole run (the deploy included, so the new
// build's first lines are kept). `RTA_CONSOLE_LOG` lets a wrapper choose the path.
// Closed on every exit path: the socket must not outlive the process.
consoleFile = process.env.RTA_CONSOLE_LOG || path.join(run.recordDir, 'console.log');
const consoleCapture = startConsoleCapture({ host: process.env.ROKU_IP, file: consoleFile });
process.on('exit', () => consoleCapture.close());
// The marker must sit between the replayed console and this run's launch line.
await consoleCapture.ready;

if (process.env.RTA_NO_DEPLOY === '1') {
  console.log('[rta] RTA_NO_DEPLOY=1 — skipping deploy, using the already-sideloaded build');
  // The snapshot below is an ODC call, and the on-device component only answers
  // while the channel is running. The deploy path launches it for us; this one
  // has to. Safe before any seeding has happened.
  await relaunch();
} else {
  console.log('[rta] deploying RTA-enabled build (ENABLE_RTA) ...');
  await deployRtaBuild();
}

await snapshotRegistry();

const executionId = watch ? '' : randomUUID();
const suiteStarted = performance.now();
child = spawn(
  process.execPath,
  [
    path.join(repoRoot, 'node_modules', 'vitest', 'vitest.mjs'),
    ...(watch ? [] : ['run']),
    '--config',
    'vitest.rta.config.js',
    ...executionArgs(passthrough, watch),
  ],
  // `run.env` carries RTA_RUN_DIR: the child is a separate process, so it cannot
  // inherit which directory this run's records belong in any other way.
  //
  // `detached` makes Vitest lead its own process group, so every signal below reaches
  // its forked workers too (`signalGroup`). A terminal Ctrl-C therefore reaches only this
  // process, which forwards it; without the group, a `kill <pid>` of this runner left the
  // worker running after the restore. Two things the terminal no longer does for Vitest
  // are done elsewhere: Ctrl-Z is relayed below, and a runner killed outright (SIGKILL,
  // nothing forwarded) is caught by the watchdog in `tests/rta/setup/global-setup.js`.
  {
    cwd: repoRoot,
    stdio: 'inherit',
    detached: true,
    env: {
      ...process.env,
      RTA_RUNNER: '1',
      RTA_PROBE_FILE: probePath ?? '',
      ...run.env,
      RTA_CONSOLE_LOG: consoleFile,
      RTA_EXECUTION_ID: executionId,
      RTA_EARLY_STOP: earlyStopForInvocation(watch, passthrough) ? '1' : '0',
    },
  },
);
stopBeforeSpawn();
relayJobControl(child);

// Starts the restore helper once, outside this process's tree. It adopts the snapshot,
// waits for Vitest's group to exit, restores, and releases the lock if this process is gone.
function handOff() {
  if (helperPid) return helperPid;
  helperPid = spawnOutsideTree(
    [
      path.join(repoRoot, 'scripts', 'rta-restore.js'),
      ...takeoverArgs({
        owner: process.pid,
        waitGroup: child.pid,
        releaseLock: lock.held,
        lockStartedAt: lock.meta?.holder?.startedAt,
        relaunch: appCrashed,
      }),
    ],
    ci ? { env: { ...process.env, RTA_CI_RESTORE_ID: executionId } } : undefined,
  );
  return helperPid;
}

let interrupting = false;
let abandoned = false;
const classifySignal = interruptGate();
async function requestStop(signal) {
  // Actions escalates cancellation signals. Keep the recovery helper running.
  if (ci && interrupting) return;
  const verdict = classifySignal();
  // The same stop delivered twice (see `interruptGate`): abandoning here would kill the
  // restore the first copy has started.
  if (verdict === 'repeat') return;
  if (verdict === 'abandon') {
    // Never trap someone in an un-killable process. The snapshot is on disk,
    // so abandoning here is recoverable rather than destructive. Kill the child
    // outright on the way out: a Vitest that outlives its parent keeps driving
    // the device (measured 2026-08-10: an orphaned run kept re-seeding the demo
    // server underneath three restore attempts), which is far worse than a
    // device left dirty, because it silently fights the recovery.
    console.log('\n[rta] second interrupt — abandoning restore. Recover: npm run rta:restore');
    // The kills below wake the main flow, which would judge the abandoned restore.
    abandoned = true;
    signalGroup(child, 'SIGKILL');
    if (helperPid) {
      try {
        process.kill(-helperPid, 'SIGKILL');
      } catch {
        /* already gone */
      }
    }
    // Fold before the exit rather than leaving it to the net, which would label
    // an operator's deliberate abandon `crashed`. The device is left dirty here;
    // the RECORD does not have to be wrong as well.
    run.close(RUN_OUTCOMES.INTERRUPTED);
    // Release even on the abandon path: the device is left dirty, but leaving
    // the LOCK behind too would wedge every other contender until the TTL
    // expires, for no benefit. `rta:restore` is the documented repair.
    await lock.release();
    process.exit(130);
  }
  interrupting = true;
  console.log(
    `\n[rta] ${signal} — stopping the suite, then restoring the device (~30s).` +
      ' Ctrl-C again to abandon.',
  );
  // Forward the signal we got, to the whole group: Vitest's worker is a grandchild.
  // SIGINT stays SIGINT so Vitest's own graceful handling still runs.
  signalGroup(child, signal);
  handOff();
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => requestStop(signal));
}

const { exitCode: childExitCode, timedOut } = ci
  ? await waitForCiSuite(
      child,
      () => {
        if (interrupting) return false;
        void requestStop('SIGINT');
        return true;
      },
      Math.max(0, ci.suiteStopBy - Date.now()),
    )
  : {
      exitCode: await new Promise((resolve) => {
        child.on('exit', (code, signal) => resolve(signal ? 130 : (code ?? 0)));
      }),
    };
const suiteEnded = performance.now();

const execution = assessExecution(
  !watch && childExitCode === 0 && !interrupting
    ? readTimings(undefined, { strict: Boolean(ci) })
    : [],
  { id: executionId, exitCode: childExitCode, interrupting, watch, selected, ci },
);
const { exitCode } = execution;
if (execution.message) console.error(`[rta] ${execution.message}`);
if (printsSkipNotes({ affected, probe, passthrough })) {
  const byNote = new Map();
  for (const { path, notes } of execution.unexecuted ?? []) {
    for (const note of notes.length ? notes : ['no runtime skip reason']) {
      if (!byNote.has(note)) byNote.set(note, []);
      byNote.get(note).push(path);
    }
  }
  for (const [note, paths] of byNote) {
    console.log(`[rta] No executed cases (${note}): ${paths.sort().join(', ')}`);
  }
}

// Fold the child's failure records into the run record, and say what they show.
// This is what `run-meta.json` has been missing: it was written by four entry
// points and read by nothing, so a degraded run's provenance (and now a
// failure's device state) only ever lived in a scrollback line. Explicit here,
// rather than left to the exit net, because ORDER matters on this path: folding
// before the restore is what makes the summary survive a restore that throws.
//
// In watch mode the record opened once at session start and folds once here, so
// the window spans every iteration rather than one run, which is why the open
// declared `cumulative` and the formatter drops the hour flag for it.
// The child exit code and execution result give the suite verdict. Failure records
// diagnose; they do not decide the verdict. A run can still go red with an empty list
// (an error outside every test), so reading `failures` as the outcome would score that
// run green.
//
// The fixture's pulse again, taken before the close so the reading lands in this run's row
// rather than the next one's. A fixture that was fine at the start and sick at the end is
// the shape that most often reads as "the app broke halfway through".
recordFixtureReading(await probeFixture(server.url, { phase: 'end' }));
await recordHost('end');

// A red run reads its console for app crashes; a passed run never does, since the harness's
// own exits can crash a closing app.
if (childExitCode !== 0 && !interrupting) {
  appCrashed =
    reportAppCrashes({
      crashes: readAppCrashes(consoleFile),
      record: recordFailure,
      log: console.log,
    }) > 0;
}

// Only a nonzero child verdict needs the failure records to classify it.
const closed = run.close(
  (!interrupting && execution.outcome) ||
    rtaRunOutcome(exitCode, interrupting, childExitCode === 0 ? [] : readFailures()),
);

// Each spec's clean history, so a red spec reads as flaky or broken before anyone reruns it.
// Local runs only: CI keeps one private ledger of its own, and its job log carries no RTA output.
if (!ci && !watch && closed?.timings?.length) {
  try {
    const runs = process.env.RTA_STATE_ROOT ? readRuns() : readPooledRuns(ledgerFor('test:rta'));
    const specs = closed.timings
      .map((timing) => timing.name)
      .filter((name) => name.endsWith('.spec.js'));
    const samplesBySpec = specs.map((spec) => [
      spec,
      specSamples(runs, { spec, deviceKey: closed.deviceKey }),
    ]);
    const isHead = headMatcher();
    const rows = samplesBySpec.map(([spec, samples]) => ({
      spec,
      history: specHistory(samples, isHead),
    }));
    for (const line of reportSpecHistory(rows)) console.log(`[rta] ${line}`);
  } catch (error) {
    console.warn(`[rta] spec history skipped: ${error?.message ?? error}`);
  }
}

if (exitCode !== 0) {
  // The next run on this device overwrites console.log, so keep a copy of a red run's.
  // rta-servers.js sets RTA_CONSOLE_LOG and already keeps one file per server.
  const keptConsole = process.env.RTA_CONSOLE_LOG ? null : keepFailedConsole(consoleFile);
  console.log(
    `[rta] device console: ${keptConsole ?? consoleFile} (holds auth tokens, keep it private)`,
  );
}

handOff();
while (!abandoned && isProcessAlive(helperPid)) await new Promise((r) => setTimeout(r, 250));
// An abandon owns the exit; park so this flow neither reports nor releases a second time.
if (abandoned) await new Promise(() => {});
// The helper removes the snapshot only after a verified restore.
let restored;
if (ci) {
  try {
    restored =
      readSnapshotFile() === null &&
      fs.readFileSync(path.join(ci.attemptDir, 'restored'), 'utf8') === executionId;
  } catch {
    restored = false;
  }
} else {
  restored = readSnapshotFile() === null;
}
if (restored) {
  console.log('[rta] device registry restored — left as found.');
} else {
  console.error(`\n[rta] the device registry restore failed. ${restoreRecovery(appCrashed)}`);
  if (!ci) {
    await lock.release();
    process.exit(1);
  }
}

// Release only after the restore: the device is not actually free for the next
// contender until it has been put back the way we found it.
const released = await lock.release();
if (ci) {
  const lockReleased = released === true;
  // A red run publishes what it got through, so the cause can be read off the run page.
  const red = execution.exitCode !== 0 || interrupting || timedOut;
  const summary = red
    ? summarizeFailure(readTimings(), {
        expectedSpecs: ci.expectedSpecs,
        requiredCases: ci.requiredCases,
        stoppedEarly:
          readFailures().find((failure) => failure?.kind === FAILURE_KINDS.RTA_STOPPED_EARLY)
            ?.reason ?? null,
      })
    : null;
  let ciSpecTimes = [];
  try {
    ciSpecTimes = specTimes(readTimings(), ci.expectedSpecs);
  } catch {
    // Spec times are extra evidence and never fail the report.
  }
  const verdict = suiteVerdict({
    execution,
    interrupted: interrupting || childExitCode === 130,
    timedOut,
    restored,
    lockReleased,
  });
  writeCiReport(
    ci.reportPath,
    formatCiReport(
      ci.identity,
      {
        verdict,
        coverage: execution.coverage ?? summary?.coverage,
        restored,
        lockReleased,
        elapsedMs: {
          ...ci.phaseTimes,
          setup: Math.round(suiteStarted - setupStarted),
          suite: Math.round(suiteEnded - suiteStarted),
          restore: Math.round(performance.now() - suiteEnded),
        },
        failures: summary?.failures ?? null,
        specTimes: ciSpecTimes,
      },
      { names: publicNames(repoRoot) },
    ),
  );
  if (verdict !== 'passed') process.exit(interrupting ? 130 : exitCode || 1);
}
process.exit(interrupting ? 130 : exitCode);
