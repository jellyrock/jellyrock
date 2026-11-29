/**
 * The entry point for every RTA run: deploy, snapshot the device registry, run
 * Vitest as a CHILD, then restore, including when you Ctrl-C.
 *
 *   npm run test:rta            build + deploy + run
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
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupRtaEnv, deployRtaBuild, relaunch } from '../tests/rta/lib/driver.js';
import { snapshotRegistry, readSnapshotFile } from '../tests/rta/lib/registry.js';
import { probeFixture } from './lib/fixture-probe.js';
import { isThisMachine, probeHost } from './lib/host-probe.js';
import { RTA_CONFIG } from '../tests/rta/config.js';
import {
  beginRun,
  readFailures,
  recordFixtureReading,
  recordHostReading,
  RUN_OUTCOMES,
  wasBlocked,
} from './run-record.js';
import { acquireDeviceLock } from './device-lock.js';
import { startConsoleCapture, keepFailedConsole } from './lib/console-capture.js';
import {
  interruptGate,
  onStopOnce,
  relayJobControl,
  signalGroup,
  spawnOutsideTree,
} from './lib/process-group.js';
import { isProcessAlive } from './lib/process-liveness.cjs';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const watch = process.argv.includes('--watch');
const passthrough = process.argv.slice(2).filter((a) => a !== '--watch');
const runName = watch ? 'test:rta:tdd' : 'test:rta';

setupRtaEnv(); // throws if ROKU_IP / ROKU_PASSWORD are missing: fail before touching anything

// Claim the device BEFORE the deploy. Acquisition is one API call, the deploy is
// minutes, so a contended run fails in about a second instead of after a build,
// which is the difference between an agent being able to react and not.
const lock = await acquireDeviceLock({ what: runName });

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
// Until the spawn below there is no child and no restore to run, so a stop only has to free
// the lock. Without this the default signal action exits and leaves the device claimed by a
// dead pid until the lease expires.
const stopBeforeSpawn = onStopOnce(
  ['SIGINT', 'SIGTERM', 'SIGHUP'],
  async (signal) => {
    console.log(`\n[rta] ${signal} before the suite started: releasing the device lock.`);
    await lock.release();
    process.exit(130);
  },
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
    console.error(`\n[rta] ${event}: stopping the run.\n${err?.stack || err?.message || err}`);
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
          : '[rta] the device is left dirty. Recover: npm run rta:restore',
      );
    }
    // A live helper frees the lock itself once this process is gone (`runTakeover`).
    // Freeing it here too would admit the next run mid-restore, and the helper's later
    // release, which does not check who holds the lock, would delete that run's lock.
    if (!isProcessAlive(helperPid)) await lock.release().catch(() => {});
    process.exit(1);
  });
}

// A host reading, only for a server on this machine (a remote server's host says nothing about it).
// It never refuses and never fails a run. No token is available here, so no server is asked (an
// unauthenticated request would only be refused and logged) and the two server fields
// read null; `npm run syncplay:soak` signs in and reads them.
async function recordHost(phase) {
  let local = false;
  try {
    local = isThisMachine(RTA_CONFIG.server.url);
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
const run = beginRun({ lock, run: runName, cumulative: watch, runnerArgs: passthrough });

// Take the fixture's pulse BEFORE the suite, and again after it. A red run against a
// degraded demo server is not a verdict on the app, and until this the record could not
// tell the two apart (see `scripts/lib/fixture-probe.js`). Awaited (it is bounded and
// costs one round trip) but never allowed to fail the run: `probeFixture` resolves on
// every path, and nothing here reads its result to decide anything.
recordFixtureReading(await probeFixture(RTA_CONFIG.server.url, { phase: 'start' }));
await recordHost('start');

// Copy the device console to a file for the whole run (the deploy included, so the new
// build's first lines are kept). `RTA_CONSOLE_LOG` lets a wrapper choose the path.
// Closed on every exit path: the socket must not outlive the process.
const consoleFile = process.env.RTA_CONSOLE_LOG || path.join(run.recordDir, 'console.log');
const consoleCapture = startConsoleCapture({ host: process.env.ROKU_IP, file: consoleFile });
process.on('exit', () => consoleCapture.close());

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

child = spawn(
  process.execPath,
  [
    path.join(repoRoot, 'node_modules', 'vitest', 'vitest.mjs'),
    ...(watch ? [] : ['run']),
    '--config',
    'vitest.rta.config.js',
    ...passthrough,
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
    env: { ...process.env, RTA_RUNNER: '1', ...run.env, RTA_CONSOLE_LOG: consoleFile },
  },
);
stopBeforeSpawn();
relayJobControl(child);

// Starts the restore helper once, outside this process's tree. It adopts the snapshot,
// waits for Vitest's group to exit, restores, and releases the lock if this process is gone.
function handOff() {
  if (helperPid) return helperPid;
  helperPid = spawnOutsideTree([
    path.join(repoRoot, 'scripts', 'rta-restore.js'),
    '--takeover',
    `--owner=${process.pid}`,
    `--wait-group=${child.pid}`,
    ...(lock.held ? ['--release-lock'] : []),
  ]);
  return helperPid;
}

let interrupting = false;
let abandoned = false;
const classifySignal = interruptGate();
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, async () => {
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
  });
}

const exitCode = await new Promise((resolve) => {
  child.on('exit', (code, signal) => resolve(signal ? 130 : (code ?? 0)));
});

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
// The child's exit code is the only account of whether the suite passed: only the
// throw sites that go through `diagnosedError()`, and a failed Jellyfin request, write
// failure records, and the specs also assert with plain `expect()`, so a red run can
// fold with an EMPTY failure list. Reading `failures` as the outcome would score that
// run green.
//
// The fixture's pulse again, taken before the close so the reading lands in this run's row
// rather than the next one's. A fixture that was fine at the start and sick at the end is
// the shape that most often reads as "the app broke halfway through".
recordFixtureReading(await probeFixture(RTA_CONFIG.server.url, { phase: 'end' }));
await recordHost('end');

// A RED run is then read once more, and only ever downgraded: if the child recorded a
// dependency failure, the run is `blocked` rather than `failed`: it never put the app
// on trial, so it leaves the baseline population instead of entering it as evidence.
// Narrow on purpose: a green run is never re-read (a suite that passed IS a verdict,
// whatever the fixture did along the way), and the check cannot promote a failure into
// a pass. See `RUN_OUTCOMES.BLOCKED` for why blocked outranks failed.
const redOutcome = wasBlocked(readFailures()) ? RUN_OUTCOMES.BLOCKED : RUN_OUTCOMES.FAILED;
run.close(
  interrupting ? RUN_OUTCOMES.INTERRUPTED : exitCode === 0 ? RUN_OUTCOMES.PASSED : redOutcome,
);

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
if (readSnapshotFile() === null) {
  console.log('[rta] device registry restored — left as found.');
} else {
  console.error('\n[rta] the device registry restore failed. Recover: npm run rta:restore');
  await lock.release();
  process.exit(1);
}

// Release only after the restore: the device is not actually free for the next
// contender until it has been put back the way we found it.
await lock.release();
process.exit(interrupting ? 130 : exitCode);
