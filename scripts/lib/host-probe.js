/**
 * What the machine under a soak was doing, read before and after it, and what that means.
 *
 * ## Why this exists
 *
 * A SyncPlay soak judges a build by seek timings against a Jellyfin server on this machine,
 * so anything on the machine that slows the server shows up as the build's fault. A
 * transcode folder left full by a leak slowed a day of soaks, and stray busy loops and the
 * server's own scheduled tasks are the same shape. Nothing read the host, so each slow run
 * was argued from memory.
 *
 * ## What it decides
 *
 * `refusals()` lists causes with measured harm; a soak must not start while one holds.
 * `marks()` labels a finished run with causes that may have skewed it. A marked run is kept.
 *
 * ## Why it cannot throw and cannot hang
 *
 * Like `fixture-probe.js`, `probeHost()` resolves on every path inside its timeout and uses
 * plain `node:http`, never the RTA request helpers, which record failures that change a run's
 * verdict. An instrument must not change what it measures.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';

/**
 * A process at or above this share of one core (top's reading over its last half second)
 * marks a run.
 * It only labels a run: no measured harm stands behind this figure yet.
 */
export const CPU_HOG_PCPU = 90;

/**
 * Commands that belong to a soak: the server and its encoder. A hog with one of these
 * names is the work, not a stray load. The soak's own Node processes are not listed: both
 * readings are taken while the test run is not running, and the soak itself is then waiting
 * for `top`. So a Node hog, which `top` names `node-MainThread`, is another program, such as
 * a test suite in another checkout. The `load` mark likewise only labels a run (a 1-minute
 * load average at or above the core count), with no measured harm behind it yet.
 */
export const SOAK_OWN_COMMANDS = ['jellyfin', 'ffmpeg'];

/**
 * Files the server keeps in its own transcode folder, which are not a stream's leftovers.
 * Jellyfin from 10.11 on creates an empty `.jellyfin-transcode` there and creates it again
 * after it is deleted, so counting it would refuse every start and mark every run.
 */
export const TRANSCODE_MARKER_FILES = ['.jellyfin-transcode'];

/** "1 file", "2 files". */
const filesText = (n) => `${n} ${n === 1 ? 'file' : 'files'}`;

/**
 * Whether a server URL's host is this machine.
 *
 * @param {string} serverUrl
 * @param {ReturnType<typeof os.networkInterfaces>} interfaces
 */
export function isThisMachine(serverUrl, interfaces = os.networkInterfaces()) {
  const host = new URL(serverUrl).hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost') return true;
  return Object.values(interfaces)
    .flat()
    .some((i) => i?.address === host);
}

/**
 * The busiest processes out of the last frame of `top -b -n 2 -d 0.5 -o %CPU -w 512`, so
 * the figures are the load now and not ps's lifetime average. Columns are found from the
 * frame's header row. A command may hold spaces, so it is the rest of the row.
 *
 * @param {string} text
 * @param {number} [limit]
 * @returns {Array<{ pid: number, pcpu: number, comm: string }> | null} null when the frame
 *   has no header with PID, %CPU and COMMAND columns
 */
export function parseTop(text, limit = 5) {
  const frames = String(text).split(/^top - /m);
  const lines = frames[frames.length - 1].split('\n');
  const at = lines.findIndex((l) => /^\s*PID\s/.test(l));
  if (at < 0) return null;
  const header = lines[at].trim().split(/\s+/);
  const pidAt = header.indexOf('PID');
  const cpuAt = header.indexOf('%CPU');
  const cmdAt = header.indexOf('COMMAND');
  if (pidAt < 0 || cpuAt < 0 || cmdAt < 0) return null;
  const rows = [];
  for (const line of lines.slice(at + 1)) {
    const cols = line.trim().split(/\s+/);
    const pid = Number(cols[pidAt]);
    const pcpu = Number(cols[cpuAt]);
    if (!Number.isInteger(pid) || !Number.isFinite(pcpu) || cols.length <= cmdAt) continue;
    const comm = cols.slice(cmdAt).join(' ');
    // The probe's own `top` is among the busiest rows while it runs.
    if (comm !== 'top') rows.push({ pid, pcpu, comm });
  }
  return rows.slice(0, limit);
}

/**
 * The sessions playing something, from a `GET /Sessions` body.
 *
 * @param {unknown} body
 * @returns {Array<{ client: string, deviceName: string }>}
 */
export function parseSessions(body) {
  if (!Array.isArray(body)) return [];
  return body
    .filter((s) => s?.NowPlayingItem)
    .map((s) => ({ client: String(s.Client ?? ''), deviceName: String(s.DeviceName ?? '') }));
}

/**
 * The running tasks and every task's last end, from a `GET /ScheduledTasks` body.
 *
 * @param {unknown} body
 * @returns {{ runningTasks: string[], tasks: Array<{ name: string, endedAt: string | null }> }}
 */
export function parseTasks(body) {
  const list = Array.isArray(body) ? body : [];
  return {
    runningTasks: list.filter((t) => t?.State && t.State !== 'Idle').map((t) => String(t.Name)),
    tasks: list.map((t) => ({
      name: String(t?.Name ?? ''),
      endedAt: t?.LastExecutionResult?.EndTimeUtc ?? null,
    })),
  };
}

/** GET a JSON body from the server, resolving `{ ok, body | error }` on every path. */
function getJson(urlStr, token, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v) => {
      if (settled) return;
      settled = true;
      resolve(v);
    };
    let url;
    try {
      url = new URL(urlStr);
    } catch (e) {
      finish({ ok: false, error: `bad server url: ${e.message}` });
      return;
    }
    const mod = url.protocol === 'http:' ? http : https;
    const headers = token ? { Authorization: `MediaBrowser Token="${token}"` } : {};
    const req = mod.request(url, { method: 'GET', headers, timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('error', (e) => finish({ ok: false, error: e.message }));
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          finish({ ok: false, error: `status ${res.statusCode}` });
          return;
        }
        try {
          finish({ ok: true, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
        } catch (e) {
          finish({ ok: false, error: `bad body: ${e.message}` });
        }
      });
    });
    req.on('timeout', () => {
      req.destroy();
      finish({ ok: false, error: `no answer within ${timeoutMs}ms` });
    });
    req.on('error', (e) => finish({ ok: false, error: e.message }));
    req.end();
  });
}

/**
 * A path as one shell word, safe to paste: single quotes, an embedded single quote written
 * as `'\''`.
 *
 * @param {string} text
 */
export function shellQuote(text) {
  return `'${String(text).replaceAll("'", "'\\''")}'`;
}

/** Run a command, resolving its stdout or null; never throws. */
function run(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    try {
      execFile(cmd, args, { timeout: timeoutMs }, (err, stdout) => resolve(err ? null : stdout));
    } catch {
      resolve(null);
    }
  });
}

/**
 * One reading of the host. Resolves on every path and never throws.
 *
 * @param {{ serverUrl?: string, token?: string, transcodeDir?: string, phase?: string, timeoutMs?: number, exec?: (cmd: string, args: string[], timeoutMs: number) => Promise<string | null> }} [opts]
 *   `exec` runs the `top` and `timedatectl` commands; a test passes a fake.
 */
export async function probeHost({
  serverUrl,
  token,
  transcodeDir,
  phase = 'probe',
  timeoutMs = 10000,
  exec = run,
} = {}) {
  const reading = {
    phase,
    at: new Date().toISOString(),
    cores: os.cpus().length,
    loadAvg: os.loadavg(),
    memFreeMb: Math.round(os.freemem() / 1048576),
    topCpu: null,
    transcodeFiles: null,
    clockSynchronized: null,
    playingSessions: null,
    runningTasks: null,
    tasks: null,
  };

  const base = serverUrl ? (serverUrl.endsWith('/') ? serverUrl : `${serverUrl}/`) : '';
  const [topOut, clock, files, sessions, tasks] = await Promise.all([
    exec('top', ['-b', '-n', '2', '-d', '0.5', '-o', '%CPU', '-w', '512'], timeoutMs),
    exec('timedatectl', ['show', '-p', 'NTPSynchronized', '--value'], timeoutMs),
    transcodeDir
      ? fs.readdir(transcodeDir).then(
          (names) => ({ count: names.filter((n) => !TRANSCODE_MARKER_FILES.includes(n)).length }),
          (e) => ({ error: e.message }),
        )
      : Promise.resolve({ error: 'no transcode folder named' }),
    serverUrl ? getJson(`${base}Sessions`, token, timeoutMs) : Promise.resolve({ ok: false }),
    serverUrl ? getJson(`${base}ScheduledTasks`, token, timeoutMs) : Promise.resolve({ ok: false }),
  ]);

  const top = topOut ? parseTop(topOut) : null;
  if (top) reading.topCpu = top;
  else reading.cpuError = topOut ? 'top printed no PID, %CPU and COMMAND columns' : 'top failed';
  const clockText = clock?.trim();
  if (clockText === 'yes') reading.clockSynchronized = true;
  else if (clockText === 'no') reading.clockSynchronized = false;

  if (files.error === undefined) reading.transcodeFiles = files.count;
  else reading.transcodeError = files.error;

  if (sessions.ok) reading.playingSessions = parseSessions(sessions.body);
  else reading.serverError = sessions.error ?? 'no server named';
  if (tasks.ok) Object.assign(reading, parseTasks(tasks.body));
  else reading.serverError ??= tasks.error ?? 'no server named';

  return reading;
}

/**
 * Plain-word reasons a soak must not start, from the start reading. Empty means go.
 *
 * @param {Awaited<ReturnType<typeof probeHost>>} reading
 * @param {string} [transcodeDir]
 * @returns {string[]}
 */
export function refusals(reading, transcodeDir = '<the transcode folder>') {
  const reasons = [];
  if (reading.transcodeFiles === null || reading.transcodeFiles === undefined) {
    reasons.push(
      "The transcode folder is not named or cannot be read. Set RTA_TRANSCODE_DIR to the server's transcode folder.",
    );
  } else if (reading.transcodeFiles > 0) {
    reasons.push(
      `The transcode folder holds ${filesText(reading.transcodeFiles)}. A leftover file is a finding: look at what left it before clearing it. A full folder slowed soaks before. To clear it, run: find ${shellQuote(transcodeDir)} -mindepth 1 -delete`,
    );
  }
  if (reading.playingSessions === null || reading.playingSessions === undefined) {
    reasons.push(`The server did not answer (${reading.serverError ?? 'no reason given'}).`);
  } else if (reading.playingSessions.length > 0) {
    const who = reading.playingSessions.map((s) => `${s.client} on ${s.deviceName}`).join(', ');
    reasons.push(`Something is already playing on the server: ${who}.`);
  }
  return reasons;
}

/**
 * Labels for a finished run. A mark never refuses or discards anything.
 *
 * @param {{ start: Awaited<ReturnType<typeof probeHost>>, end: Awaited<ReturnType<typeof probeHost>> }} readings
 * @returns {string[]}
 */
export function marks({ start, end }) {
  const out = [];
  if (end.transcodeFiles > 0) {
    out.push(`leftover-transcode: ${filesText(end.transcodeFiles)} left after this run`);
  }

  const taskNames = new Set([...(start.runningTasks ?? []), ...(end.runningTasks ?? [])]);
  const from = Date.parse(start.at);
  const to = Date.parse(end.at);
  for (const t of [...(start.tasks ?? []), ...(end.tasks ?? [])]) {
    const ended = Date.parse(t.endedAt);
    if (Number.isFinite(ended) && ended >= from && ended <= to) taskNames.add(t.name);
  }
  if (taskNames.size) out.push(`server-task: ${[...taskNames].join(', ')}`);

  if (start.clockSynchronized === false || end.clockSynchronized === false) {
    out.push('clock-unsynchronized');
  }

  const hogs = new Set();
  for (const r of [start, end]) {
    for (const p of r.topCpu ?? []) {
      if (p.pcpu >= CPU_HOG_PCPU && !SOAK_OWN_COMMANDS.includes(p.comm)) {
        hogs.add(`${p.comm} (pid ${p.pid}, ${p.pcpu}%)`);
      }
    }
  }
  if (hogs.size) out.push(`cpu-hog: ${[...hogs].join(', ')}`);

  for (const r of [start, end]) {
    if (r.loadAvg?.[0] >= r.cores) {
      out.push(
        `load: 1-minute average ${r.loadAvg[0].toFixed(1)} on ${r.cores} cores at ${r.phase}`,
      );
      break;
    }
  }

  const unread = unreadReadings(start, end);
  if (unread.length) out.push(`unread: ${unread.join(', ')}`);
  return out;
}

/**
 * Each reading that could not be taken at either phase, once, with the reason when there is one.
 * Without this, a run with no marks could mean a host nobody managed to read.
 */
function unreadReadings(start, end) {
  const both = [start, end];
  const missing = (key) => both.some((r) => r[key] === null || r[key] === undefined);
  const reasonOf = (pick) => both.map(pick).find(Boolean);
  const named = (name, reason) => (reason ? `${name} (${reason})` : name);
  const out = [];
  if (both.some((r) => r.cpuError))
    out.push(
      named(
        'processes',
        reasonOf((r) => r.cpuError),
      ),
    );
  if (missing('clockSynchronized')) out.push('clock');
  if (missing('transcodeFiles'))
    out.push(
      named(
        'transcode folder',
        reasonOf((r) => r.transcodeError),
      ),
    );
  if (missing('playingSessions'))
    out.push(
      named(
        'sessions',
        reasonOf((r) => r.serverError),
      ),
    );
  if (missing('runningTasks'))
    out.push(
      named(
        'tasks',
        reasonOf((r) => r.serverError),
      ),
    );
  return out;
}
