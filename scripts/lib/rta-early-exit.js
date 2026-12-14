/**
 * What `rta-run.js` does when it stops or crashes before the suite finishes.
 *
 * The runner's main flow is top-level code that no test can import, so the decisions
 * live here as functions of their inputs.
 */
import { FAILURE_KINDS, RUN_OUTCOMES } from '../run-record.js';

/**
 * A stop signal before the suite started: fold the run `interrupted` (when one has
 * opened), free the device lock, and exit 130.
 *
 * @param {object} opts
 * @param {{ close: (outcome: string) => void }|null} opts.run - null before `beginRun`
 * @param {() => Promise<unknown>} opts.releaseLock
 * @param {(code: number) => void} opts.exit
 * @param {(msg: string) => void} opts.log
 * @param {string} opts.signal
 */
export async function stopBeforeSuite({ run, releaseLock, exit, log, signal }) {
  log(`\n[rta] ${signal} before the suite started: releasing the device lock.`);
  run?.close(RUN_OUTCOMES.INTERRUPTED);
  await releaseLock();
  exit(130);
}

/**
 * One failure record per distinct crash (`code` + `location`), first occurrence wins.
 *
 * @param {Array<{error: string, code: string, location: string, endedBy: string|null}>} crashes
 * @param {Date} [now]
 */
export function appCrashRecords(crashes, now = new Date()) {
  const seen = new Set();
  const records = [];
  for (const c of crashes || []) {
    const key = `${c.code} ${c.location}`;
    if (seen.has(key)) continue;
    seen.add(key);
    records.push({
      kind: FAILURE_KINDS.APP_CRASH,
      at: now.toISOString(),
      code: c.code,
      location: c.location,
      error: c.error,
      endedBy: c.endedBy,
    });
  }
  return records;
}

/** True when a crash took down the app instance still running when the capture ended. */
export const crashedAtLaunch = (crashes) => (crashes || []).some((c) => c.endedBy === null);

/**
 * Record and print each distinct app crash.
 *
 * @returns {number} how many records were written
 */
export function reportAppCrashes({ crashes, consoleFile, record, log }) {
  const records = appCrashRecords(crashes);
  for (const entry of records) {
    record(entry);
    const closed = entry.endedBy ? ' (the app was closed after it)' : '';
    log(`[rta] app crash: ${entry.error}${closed}`);
  }
  if (records.length > 0 && consoleFile) {
    log(`[rta] device console: ${consoleFile} (holds auth tokens, keep it private)`);
  }
  return records.length;
}
