/**
 * What a stop does to an entry point that drives the device from its own process
 * (`capture-screenshots.js`, the demo runner). Before the registry snapshot it only frees
 * the lock. Once a restore is pending it hands the restore to `rta-restore.js --takeover`,
 * started outside this process's tree, and exits at once: a tool that stops a task kills
 * every descendant about a second after its first signal, far sooner than a restore ends.
 * The helper waits for this process to be gone, restores, and frees the lock.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { interruptGate, spawnOutsideTree } from './process-group.js';
import { takeoverArgs } from './restore-takeover.js';
import { RUN_OUTCOMES } from '../run-record.js';

const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
const RESTORE_SCRIPT = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'rta-restore.js',
);

/**
 * Returns the listener for one stop signal. Every process and clock call comes in through
 * `deps`, so its decisions are testable without a real signal or exit.
 *
 * @param {object} o
 * @param {string} o.name The log prefix (`capture`, `demo`).
 * @param {{ held: boolean, meta?: { holder?: { startedAt?: string } },
 *   release: () => Promise<unknown> }} o.lock
 * @param {{ close: (outcome: string) => unknown }} o.run The run record.
 * @param {() => boolean} o.restorePending True from the snapshot until this process's own
 *   restore succeeds.
 * @param {object} o.deps `pid`, `now()`, `spawnHelper(args)` (resolves to its pid),
 *   `exit(code)`, `log(line)`, `error(line)`.
 */
export function createStopHandler({ name, lock, run, restorePending, deps }) {
  // npm delivers a stop twice (see `interruptGate`); the copy must not start a second helper.
  const classify = interruptGate({ now: deps.now });
  return async (signal) => {
    const verdict = classify();
    if (verdict === 'repeat') return;
    if (verdict === 'abandon') {
      // Never trap anyone behind a release that hangs.
      deps.log(
        `[${name}] second ${signal}: leaving without releasing the lock; it frees when its lease expires.`,
      );
      deps.exit(130);
      return;
    }
    if (!restorePending()) {
      await lock.release();
      deps.exit(130);
      return;
    }
    // Closed here, since the exit net would label an operator's stop `crashed`.
    run.close(RUN_OUTCOMES.INTERRUPTED);
    let pid;
    try {
      pid = deps.spawnHelper(
        takeoverArgs({
          owner: deps.pid,
          waitOwner: true,
          releaseLock: lock.held,
          lockStartedAt: lock.meta?.holder?.startedAt,
        }),
      );
    } catch (e) {
      // No helper means nobody restores: free the lock so the next run repairs the device
      // from the snapshot on disk, as `rta:restore` does.
      deps.error(`[${name}] could not start the restore helper: ${e.message}`);
      deps.error(`[${name}] the device is left dirty. Recover: npm run rta:restore`);
      await lock.release();
      deps.exit(130);
      return;
    }
    // The lock stays held: the helper frees it once the restore ends, so no run takes the
    // device mid-restore.
    deps.log(
      `\n[${name}] ${signal}: the restore helper (pid ${pid}) restores the device and frees it (about 30 s).` +
        ` To abandon: kill ${pid}, then npm run rta:restore`,
    );
    deps.exit(130);
  };
}

/** Installs `createStopHandler()` on SIGINT, SIGTERM and SIGHUP with the real process calls. */
export function installRestoreOnStop({ name, lock, run, restorePending }) {
  const handler = createStopHandler({
    name,
    lock,
    run,
    restorePending,
    deps: {
      pid: process.pid,
      now: Date.now,
      spawnHelper: (args) => spawnOutsideTree([RESTORE_SCRIPT, ...args]),
      exit: (code) => process.exit(code),
      log: (line) => console.log(line),
      error: (line) => console.error(line),
    },
  });
  for (const signal of STOP_SIGNALS) process.on(signal, () => void handler(signal));
}
