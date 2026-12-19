/**
 * The restore an RTA entry point hands off on a stop: `scripts/rta-restore.js --takeover`
 * runs this outside the entry point's process tree, so a stop that kills the entry point
 * cannot cut it short. `rta-run.js` hands off while Vitest's group stops (`waitGroup`);
 * `capture-screenshots.js` and the demo runner drive the device from their own process, so
 * they hand off and exit, and the helper waits for that process (`waitOwner`).
 *
 * Every process, device and clock call comes in through `deps`, so the decisions here
 * (whose snapshot to take, how long to wait for the device's last writer, who reports and
 * who frees the lock) are testable without a device.
 */

// Vitest's own SIGINT handling, or an entry point's exit after its hand-off, usually finishes
// well inside this. Past it, the writer is killed: a restore must never run while a worker or
// the entry point can still write the registry.
export const GROUP_EXIT_WAIT_MS = 15_000;
// SIGKILL cannot be caught, so this only covers the kernel tearing the group down.
export const GROUP_KILL_WAIT_MS = 3_000;
const POLL_MS = 100;

/**
 * The recovery sentence for a failed restore. When the app crashed before the restore reached
 * the registry, the exact recovery is a fix and a `test:rta` rerun, which restores the
 * snapshot first. Without a crash, `rta:restore` is the recovery.
 *
 * @param {boolean} appCrashed Whether the run recorded an app crash.
 */
export const restoreRecovery = (appCrashed) =>
  appCrashed
    ? 'The app crashed, so the restore cannot reach the registry through this build. ' +
      'Fix the crash, then run `npm run test:rta` again: it puts the device back before it starts.'
    : 'Recover: npm run rta:restore';

/**
 * The argv after `rta-restore.js` for a hand-off, so every caller builds the same flags.
 *
 * @param {object} o
 * @param {number} o.owner The entry point's pid, which owns the snapshot.
 * @param {number} [o.waitGroup] Vitest's process group, for `rta-run.js`.
 * @param {boolean} [o.waitOwner] Wait for the owner itself to exit, for an entry point that
 *   drives the device from its own process.
 * @param {boolean} o.releaseLock Whether the owner holds the device lock.
 * @param {string} [o.lockStartedAt] The lock holder's `startedAt`. With the owner's pid it
 *   names the holder, so the helper frees the lock only while the owner still holds it.
 * @param {boolean} [o.relaunch] The run recorded an app crash, so the helper relaunches the app
 *   before it restores.
 */
export function takeoverArgs({
  owner,
  waitGroup,
  waitOwner = false,
  releaseLock,
  lockStartedAt,
  relaunch = false,
}) {
  return [
    '--takeover',
    `--owner=${owner}`,
    ...(waitOwner ? ['--wait-owner'] : [`--wait-group=${waitGroup}`]),
    ...(releaseLock ? ['--release-lock', `--lock-started=${lockStartedAt}`] : []),
    ...(relaunch ? ['--relaunch'] : []),
  ];
}

// A missing or low id turns the signals into something else: `kill(-0)` reaches this
// helper's own group, and `kill(-1)` every process the user owns. Returns the error line.
function badArgs({ owner, waitGroup, waitOwner, releaseLock, lockStartedAt }) {
  if ((waitGroup !== undefined) === Boolean(waitOwner)) {
    return '[rta-restore] pass exactly one of --wait-group=<pgid> and --wait-owner.';
  }
  // Without the holder's start time the helper cannot tell its owner's lock from the next run's.
  if (releaseLock && !lockStartedAt) {
    return "[rta-restore] --release-lock needs --lock-started=<iso>, the lock holder's start time.";
  }
  const pids = [['--owner', owner]];
  if (!waitOwner) pids.push(['--wait-group', waitGroup]);
  for (const [name, pid] of pids) {
    if (!Number.isInteger(pid) || pid <= 1) {
      return `[rta-restore] ${name} must be a process id above 1, not ${pid}.`;
    }
  }
  return null;
}

async function waitUntil(gone, ms, deps) {
  const end = deps.now() + ms;
  while (!gone() && deps.now() < end) await deps.sleep(POLL_MS);
}

/**
 * Waits for the owner process to exit, and kills it past the wait. Resolves to whether it
 * is gone: the device's last writer must be gone before anything restores or frees it.
 */
async function waitForOwnerExit(owner, deps) {
  const gone = () => !deps.ownerAlive(owner);
  await waitUntil(gone, GROUP_EXIT_WAIT_MS, deps);
  if (!gone()) {
    deps.killOwner(owner);
    await waitUntil(gone, GROUP_KILL_WAIT_MS, deps);
  }
  if (gone()) return true;
  deps.error(`[rta-restore] pid ${owner} is still running after a kill; leaving the device.`);
  deps.error('[rta-restore] Recover once it is gone: npm run rta:restore');
  return false;
}

/**
 * Takes over the owner's snapshot, waits for the device's last writer to exit, starts the
 * channel if it is closed, restores the registry and relaunches the channel. Resolves to the
 * exit code.
 *
 * The last writer is Vitest's group (`waitGroup`) for `rta-run.js`, or the owner itself
 * (`waitOwner`) for an entry point that drives the device from its own process.
 *
 * Whoever is still running reports the result: the runner when it is alive (it waits on
 * this helper and reads the snapshot), this helper when the runner is gone. The same
 * check decides who frees the device lock. A failed restore's detail is printed either
 * way, since only this process has it.
 *
 * @param {object} o
 * @param {number} o.owner The entry point's pid, which must own the snapshot now.
 * @param {number} [o.waitGroup] Vitest's process group.
 * @param {boolean} [o.waitOwner] Wait for the owner itself instead of a group.
 * @param {boolean} o.releaseLock Whether the owner held the device lock.
 * @param {string} [o.lockStartedAt] The lock holder's start time, required with `releaseLock`;
 *   `deps.release()` frees the lock only while that holder has it.
 * @param {boolean} [o.crashed] The run recorded an app crash: the failure line then names the
 *   fix-and-rerun recovery.
 * @param {{ file: string, values: object }} o.snapshot
 * @param {object} o.deps `adopt(owner, file)`, `groupGone(pgid)`, `killGroup(pgid)`,
 *   `killOwner(pid)`, `ensureChannel()` (see `launchIfAbsent()`), `restore(values)`,
 *   `relaunch()`, `ownerAlive(pid)`, `release()`, `sleep(ms)`, `now()`, `log(line)`,
 *   `error(line)`.
 */
export async function runTakeover({
  owner,
  waitGroup,
  waitOwner,
  releaseLock,
  lockStartedAt,
  crashed = false,
  snapshot,
  deps,
}) {
  const bad = badArgs({ owner, waitGroup, waitOwner, releaseLock, lockStartedAt });
  if (bad) {
    deps.error(bad);
    return 1;
  }

  try {
    deps.adopt(owner, snapshot.file);
  } catch (e) {
    deps.error(`[rta-restore] ${e.message}`);
    return 1;
  }

  if (waitOwner) {
    if (!(await waitForOwnerExit(owner, deps))) return 1;
  } else {
    const gone = () => deps.groupGone(waitGroup);
    await waitUntil(gone, GROUP_EXIT_WAIT_MS, deps);
    if (!gone()) {
      deps.killGroup(waitGroup);
      await waitUntil(gone, GROUP_KILL_WAIT_MS, deps);
    }
  }

  // A stop can land while the app is closed (mid cold start), and the restore needs the
  // on-device component. A failed launch still goes on: the restore reports its own failure.
  try {
    await deps.ensureChannel();
  } catch (e) {
    deps.error(`[rta-restore] could not start the channel: ${e.message}`);
  }

  let ok = false;
  try {
    await deps.restore(snapshot.values);
    ok = true;
  } catch (e) {
    deps.error(`[rta-restore] ${e.message}`);
  }
  await deps.relaunch().catch(() => {});

  const runnerGone = !deps.ownerAlive(owner);
  if (runnerGone) {
    if (ok) deps.log('[rta-restore] device registry restored: left as found.');
    else deps.error(`[rta-restore] the restore failed. ${restoreRecovery(crashed)}`);
  }
  if (releaseLock && runnerGone) await releaseQuietly(deps);
  return ok ? 0 : 1;
}

async function releaseQuietly(deps) {
  try {
    await deps.release();
  } catch (e) {
    deps.error(`[rta-restore] could not release the device lock: ${e.message}`);
  }
}

/**
 * `deps.ensureChannel()`'s decision: launch the channel only when nothing listens on the
 * on-device component's port. No boot wait here: the restore's first read already waits,
 * bounded, for the component, and a hand-off at the end of every run should not pay a
 * fixed sleep when the app is up.
 *
 * @param {object} o
 * @param {() => Promise<boolean>} o.resident Whether the component answers (`odcIsResident`).
 * @param {() => Promise<unknown>} o.launch Launches the dev channel.
 * @param {boolean} [o.crashed] The run recorded an app crash. A crashed app stays resident,
 *   stopped in the debugger, holding the component's port without answering it, so it
 *   launches without asking.
 */
export async function launchIfAbsent({ resident, launch, crashed = false }) {
  if (crashed || !(await resident())) await launch();
}

/**
 * A hand-off that finds no snapshot: the owner finished its own restore right before the
 * stop. `rta-run.js` waits on this helper and frees its own lock, so a group hand-off
 * only exits. An owner hand-off still holds the lock nobody else will free, so the helper
 * waits for the owner to be gone and frees it. Resolves to the exit code.
 *
 * @param {object} o
 * @param {number} o.owner
 * @param {number} [o.waitGroup]
 * @param {boolean} [o.waitOwner]
 * @param {boolean} o.releaseLock
 * @param {string} [o.lockStartedAt]
 * @param {object} o.deps `ownerAlive(pid)`, `killOwner(pid)`, `release()`, `sleep(ms)`,
 *   `now()`, `log(line)`, `error(line)`.
 */
export async function takeoverWithoutSnapshot({
  owner,
  waitGroup,
  waitOwner,
  releaseLock,
  lockStartedAt,
  deps,
}) {
  const bad = badArgs({ owner, waitGroup, waitOwner, releaseLock, lockStartedAt });
  if (bad) {
    deps.error(bad);
    return 1;
  }
  if (!waitOwner) return 0;
  deps.log('[rta-restore] nothing to restore: the run had already put the device back.');
  if (!(await waitForOwnerExit(owner, deps))) return 1;
  if (releaseLock) await releaseQuietly(deps);
  return 0;
}

/**
 * Reports a crash of the helper and frees the device lock. A reset ODC socket (the app
 * restarting under it) raises an `error` event outside the await chain, so no `catch` in
 * `runTakeover()` sees it. Resolves to exit code 1.
 *
 * @param {object} o
 * @param {string} o.event `uncaughtException` or `unhandledRejection`.
 * @param {unknown} o.err
 * @param {number} o.owner The runner's pid.
 * @param {boolean} o.releaseLock Whether the runner held the device lock.
 * @param {boolean} [o.crashed] The run recorded an app crash.
 * @param {object} o.deps `snapshotLeft()`, `ownerAlive(pid)`, `release()`, `log(line)`, `error(line)`.
 */
export async function onTakeoverCrash({ event, err, owner, releaseLock, crashed = false, deps }) {
  deps.error(`[rta-restore] ${event}: ${err?.message || err}`);
  if (deps.snapshotLeft()) {
    deps.error(`[rta-restore] the restore failed. ${restoreRecovery(crashed)}`);
  } else {
    deps.log('[rta-restore] device registry restored: left as found.');
  }
  if (releaseLock && !deps.ownerAlive(owner)) {
    try {
      await deps.release();
    } catch (e) {
      deps.error(`[rta-restore] could not release the device lock: ${e.message}`);
    }
  }
  return 1;
}
