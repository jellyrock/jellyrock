/**
 * Copy the Roku debug console (TCP port 8085) into a file for the length of a run.
 *
 * A failed RTA run used to leave no console behind, so seeing one meant a rerun with
 * a terminal attached. This is an instrument: it reports and never decides. A refused
 * or dropped connection logs one line and the run goes on, and nothing here throws.
 *
 * The file holds whatever the app printed, which includes auth tokens. It stays in the
 * private device state root or the gitignored `.device-runs/`, and is never pasted
 * anywhere public.
 */
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

export const CONSOLE_PORT = 8085;
export const CONSOLE_CAPTURE_GAP = '[rta] console capture disconnected';
export const CONSOLE_RUN_STARTS = '[rta] console capture: this run starts';
// Chosen limits, not measurements. The device replays its recent output as one burst right
// after a socket connects, so the replay is over once no data has arrived for the quiet
// period. The cap bounds the wait from the moment the capture starts, so a console that
// never goes quiet, never connects or drops mid-replay cannot hold the run back.
const REPLAY_QUIET_MS = 300;
const REPLAY_CAP_MS = 3000;
const RECONNECT_DELAY_MS = 1000;
export const MAX_RECONNECTS = 20;
export const KEEP_SERVER_CONSOLES = 12;
// A chosen limit, not a measurement: enough failed runs to compare, few enough to stay small.
export const KEEP_FAILED_CONSOLES = 5;

/**
 * @param {number} attempt - 1 for the first reconnect
 * @returns {number|null} delay in ms, or null once the budget is spent
 */
export function reconnectDelay(attempt) {
  return attempt > MAX_RECONNECTS ? null : RECONNECT_DELAY_MS;
}

/**
 * Names to delete so only the newest `keep` remain.
 *
 * @param {Array<{name: string, mtimeMs: number}>} entries
 * @param {number} [keep]
 * @returns {string[]}
 */
export function consolesToPrune(entries, keep = KEEP_SERVER_CONSOLES) {
  return [...entries]
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(keep)
    .map((e) => e.name);
}

/**
 * Delete the oldest files in `dir` whose names match `pattern` (default `console-*.log`),
 * keeping the newest `keep`. Never throws.
 */
export function pruneConsoles(dir, keep = KEEP_SERVER_CONSOLES, pattern = /^console-.*\.log$/) {
  try {
    const entries = fs
      .readdirSync(dir)
      .filter((n) => pattern.test(n))
      .map((name) => ({ name, mtimeMs: fs.statSync(path.join(dir, name)).mtimeMs }));
    for (const name of consolesToPrune(entries, keep))
      fs.rmSync(path.join(dir, name), { force: true });
  } catch {
    // Housekeeping only.
  }
}

/**
 * Copy a failed run's console to `console-failed-<UTC time>.log` beside it, so the next
 * run's overwrite of `file` does not lose it, then keep only the newest `keep` copies.
 * Never throws.
 *
 * @param {string} file - the run's console file
 * @param {object} [opts]
 * @param {Date} [opts.now]
 * @param {number} [opts.keep]
 * @returns {string|null} the kept path, or null when there was nothing to copy
 */
export function keepFailedConsole(file, { now = new Date(), keep = KEEP_FAILED_CONSOLES } = {}) {
  try {
    const stamp = now
      .toISOString()
      .replace(/\.\d+Z$/, 'Z')
      .replace(/:/g, '-');
    const dir = path.dirname(file);
    const kept = path.join(dir, `console-failed-${stamp}.log`);
    fs.copyFileSync(file, kept);
    fs.chmodSync(kept, 0o600);
    pruneConsoles(dir, keep, /^console-failed-.*\.log$/);
    return kept;
  } catch {
    return null;
  }
}

const RUNTIME_ERROR = /\(runtime error (&h[0-9a-f]+)\) in (pkg:\/\S+)/i;
const APP_EXIT = /\[scrpt\.ctx\.run\.exit\] UI: Exiting '(.*)', id '([^']*)', (EXIT_[A-Z_]+)/;

/**
 * The app exit a console line reports, or null. The OS prints one
 * `[scrpt.ctx.run.exit]` line when an app ends, naming its title, its id and the exit
 * code (`EXIT_USER_NAV` for Home or Back, `EXIT_SYSTEM_KILL` when the OS ends it). Never
 * throws.
 *
 * @param {unknown} line
 * @returns {{title: string, id: string, code: string} | null}
 */
export function appExitLine(line) {
  const m = APP_EXIT.exec(typeof line === 'string' ? line : '');
  return m ? { title: m[1], id: m[2], code: m[3] } : null;
}

/**
 * The BrightScript runtime errors in a captured console, one per matching line. The
 * `BrightScript Micro Debugger.` banner is not a crash signal: it also appears when the
 * harness exits the app. Never throws.
 *
 * Only lines after this run's first launch line count (none gives `[]`). The capture opens
 * before the deploy, so the previous app's launch line and crash can replay into the first
 * lines. When the text holds a `CONSOLE_RUN_STARTS` marker, that launch line is the first
 * `------ Running dev` line after the marker. A console written before the marker existed
 * has none, so its first `------ Running dev` line is the launch.
 *
 * `endedBy` says what followed the crash: `'exit'` (a `[scrpt.ctx.run.exit]` line) or
 * `'relaunch'` (a `------ Running dev` line), whichever came first, else `null`, which
 * means the crash took down the app instance still running when the capture ended.
 *
 * @param {unknown} text
 * @returns {Array<{error: string, code: string, location: string, endedBy: 'exit'|'relaunch'|null}>}
 */
export function findAppCrashes(text) {
  if (typeof text !== 'string' || text === '') return [];
  const all = text.split(/\r?\n/);
  const marker = all.findIndex((l) => l.includes(CONSOLE_RUN_STARTS));
  const from = marker + 1;
  const launch = all.findIndex((l, i) => i >= from && l.includes('------ Running dev'));
  if (launch === -1) return [];
  const lines = all.slice(launch + 1);
  const crashes = [];
  lines.forEach((line, i) => {
    const m = RUNTIME_ERROR.exec(line);
    if (!m) return;
    let endedBy = null;
    for (let j = i + 1; j < lines.length; j += 1) {
      if (appExitLine(lines[j])) {
        endedBy = 'exit';
        break;
      }
      if (lines[j].includes('------ Running dev')) {
        endedBy = 'relaunch';
        break;
      }
    }
    crashes.push({
      error: line.trim().slice(0, 300),
      code: m[1].toLowerCase(),
      location: m[2],
      endedBy,
    });
  });
  return crashes;
}

/** The app crashes in a saved console file; `[]` when it cannot be read. */
export function readAppCrashes(file) {
  try {
    return findAppCrashes(fs.readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
}

/**
 * @param {object} opts
 * @param {string} opts.host
 * @param {string} opts.file - where the console is written (emptied, then appended)
 * @param {(host: string, port: number) => import('node:net').Socket} [opts.connect]
 * @param {(msg: string) => void} [opts.log]
 * @returns {{ close: () => void, file: string, ready: Promise<void> }} `ready` never rejects: it
 *   resolves once the marker is written, after the replay goes quiet or the cap passes,
 *   counted from the start of the capture
 */
export function startConsoleCapture({
  host,
  file,
  connect = (h, p) => net.connect({ host: h, port: p }),
  log = console.log,
}) {
  let closed = false;
  let attempt = 0;
  let socket = null;
  let timer = null;
  let announced = false;

  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '', { mode: 0o600 });
  } catch (e) {
    log(`[rta] console capture off: cannot write ${file} (${e.message})`);
    return { close() {}, file, ready: Promise.resolve() };
  }

  let markerWritten = false;
  let quietTimer = null;
  let capTimer = null;
  let resolveReady;
  const ready = new Promise((r) => {
    resolveReady = r;
  });

  function finishReady() {
    clearTimeout(quietTimer);
    clearTimeout(capTimer);
    if (!markerWritten) {
      markerWritten = true;
      append(`\n${CONSOLE_RUN_STARTS}\n`);
    }
    resolveReady();
  }

  // The cap is ref'd on purpose: the quiet timer and the reconnect timer are unref'd, so with
  // the socket gone nothing else keeps Node alive, and an unsettled `await ready` would exit
  // the process with code 13.
  capTimer = setTimeout(finishReady, REPLAY_CAP_MS);

  const armQuiet = () => {
    clearTimeout(quietTimer);
    quietTimer = setTimeout(finishReady, REPLAY_QUIET_MS);
    quietTimer.unref?.();
  };

  const complain = (why) => {
    if (announced) return;
    announced = true;
    log(`[rta] console capture: ${why}; the run goes on`);
  };

  function append(chunk) {
    try {
      fs.appendFileSync(file, chunk);
    } catch {
      // A full disk must not fail the run.
    }
  }

  function open() {
    if (closed) return;
    let s;
    try {
      s = connect(host, CONSOLE_PORT);
    } catch (e) {
      complain(`cannot connect (${e.message})`);
      finishReady();
      return;
    }
    socket = s;
    s.on('connect', () => {
      attempt = 0;
      if (markerWritten) return;
      armQuiet();
    });
    s.on('data', (chunk) => {
      append(chunk);
      if (!markerWritten && quietTimer) armQuiet();
    });
    s.on('error', (e) => {
      complain(`connection error (${e.code || e.message})`);
      if (!attempt && !quietTimer) finishReady();
    });
    s.on('close', () => {
      if (closed) return;
      // A reconnect can replay old lines. Mark the gap before appending them.
      append(`\n${CONSOLE_CAPTURE_GAP}\n`);
      attempt += 1;
      const delay = reconnectDelay(attempt);
      if (delay === null) return complain('gave up reconnecting');
      timer = setTimeout(open, delay);
      timer.unref?.();
    });
  }

  open();

  return {
    file,
    ready,
    close() {
      closed = true;
      finishReady();
      clearTimeout(timer);
      socket?.destroy();
    },
  };
}
