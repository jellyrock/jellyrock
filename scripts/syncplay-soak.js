/**
 * The kept SyncPlay soak runner: one 300-step `mix` soak of `syncplay-stress`, guarded by a
 * reading of the host it runs on.
 *
 *   npm run syncplay:soak -- run --label <name> --out <dir> [--rounds 300] [--seed 1] [--steps-file <file>]
 *   npm run syncplay:soak -- pair --base <ref> --out <dir> [run's options]
 *   npm run syncplay:soak -- analyze <run folder>…
 *
 * ## Why this exists
 *
 * Every tightness change is judged by this soak against a Jellyfin server on this machine, and
 * anything on the machine that slows the server shows up as the build's fault. A transcode
 * folder left full by a leak slowed a day of soaks. `run` reads the host first and refuses to
 * start on a cause with measured harm (`refusals()` in `lib/host-probe.js`); after the soak it
 * labels the run with causes that may have skewed it (`marks()`). A marked run is kept.
 *
 * The runner wraps `syncplay-stress` as it is, so earlier records stay comparable. It runs the
 * spec unchanged and only names where the console and the record go (`RTA_CONSOLE_LOG`,
 * `RTA_STRESS_RECORD`). It never touches the app, and it never deletes anything in the transcode
 * folder.
 */
import { spawn, execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import './lib/load-env.cjs';
import { resolveServer } from '../tests/rta/config.js';
import { authenticate, postJson, tokenHeader } from '../tests/rta/lib/jellyfin.js';
import { isThisMachine, marks, probeHost, refusals } from './lib/host-probe.js';
import { isLockRefusal } from './rta-servers.js';

/** The role this tool signs in under, so its server session never collides with a suite's. */
const ROLE = 'syncplay-soak';

/** How long a non-empty transcode folder is given to empty (the server removes a stopped stream's files a moment later). */
const TRANSCODE_SETTLE_MS = 30000;
const TRANSCODE_POLL_MS = 5000;

/**
 * A reading once the server has had time to remove a stopped stream's files: while the
 * transcode folder holds files and the settle time has not passed, wait and read again.
 * Used for both readings, so a `leftover-transcode` mark means files that outlived the wait.
 * When `stopped` turns true (a signal came in), the last reading is returned at once.
 *
 * @param {() => Promise<{ transcodeFiles: number | null }>} read
 * @param {(ms: number) => Promise<void>} wait
 * @param {() => boolean} [stopped]
 */
export async function settledReading(read, wait, stopped = () => false) {
  let reading = await read();
  for (
    let waited = 0;
    reading.transcodeFiles > 0 && waited < TRANSCODE_SETTLE_MS && !stopped();
    waited += TRANSCODE_POLL_MS
  ) {
    await wait(TRANSCODE_POLL_MS);
    reading = await read();
  }
  return reading;
}

/** The device lock is retried this often, this many times, as the throwaway wrappers did. */
const LOCK_RETRY_MS = 60000;
const LOCK_TRIES = 30;

const RUN_OPTIONS = {
  label: { type: 'string' },
  out: { type: 'string' },
  rounds: { type: 'string', default: '300' },
  seed: { type: 'string', default: '1' },
  'steps-file': { type: 'string' },
};

/** A steps file is one comma list; whitespace around each step is dropped. */
export function parseStepsFile(text) {
  return text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .join(',');
}

function buildOptions(values, readFile) {
  if (!values.out) throw new Error('--out <dir> is needed');
  const whole = (name) => {
    const n = Number(values[name]);
    if (!Number.isInteger(n) || n < 1)
      throw new Error(`--${name} needs a whole number, not "${values[name]}"`);
    return n;
  };
  return {
    label: values.label,
    out: values.out,
    rounds: whole('rounds'),
    seed: whole('seed'),
    steps: values['steps-file'] ? parseStepsFile(readFile(values['steps-file'])) : undefined,
  };
}

const readText = (f) => fs.readFileSync(f, 'utf8');

/**
 * The `run` options, from its arguments.
 *
 * @param {string[]} argv
 * @param {(file: string) => string} [readFile]
 */
export function runOptions(argv, readFile = readText) {
  const { values } = parseArgs({ args: argv, options: RUN_OPTIONS });
  if (!values.label) throw new Error('run needs --label <name>');
  return buildOptions(values, readFile);
}

/**
 * The `pair` options: `run`'s, minus the label, plus the base ref.
 *
 * @param {string[]} argv
 * @param {(file: string) => string} [readFile]
 */
export function pairOptions(argv, readFile = readText) {
  const { values } = parseArgs({
    args: argv,
    options: { ...RUN_OPTIONS, base: { type: 'string' } },
  });
  if (!values.base) throw new Error('pair needs --base <ref>');
  return { base: values.base, ...buildOptions({ ...values, label: 'pair' }, readFile) };
}

/**
 * Whether `pair` goes on to the branch run. A base run that ended non-zero (a frozen step)
 * is still a result, so only a refusal, an interruption or a missing record stops the pair.
 *
 * @param {{ code: number, hasRecord: boolean, interrupted: boolean }} base
 */
export function shouldRunBranch({ code, hasRecord, interrupted }) {
  return !interrupted && code !== 3 && hasRecord;
}

/**
 * Whether `pair` may start, from the tree's state. Returns the refusal, or null.
 *
 * @param {{ porcelain: string, branch: string }} git - `git status --porcelain` and `git branch --show-current`
 */
export function pairRefusal({ porcelain, branch }) {
  if (porcelain.trim())
    return 'The working tree is dirty. Commit or stash first: pair switches commits.';
  if (!branch.trim())
    return 'HEAD is detached. Switch to a branch first: pair needs one to come back to.';
  return null;
}

/**
 * The record a checkout that does not know `RTA_STRESS_RECORD` wrote to the default place: the
 * newest file of this seed that was written at or after the attempt began.
 *
 * @param {Array<{ name: string, mtimeMs: number }>} candidates - the files of `.device-runs/`
 * @param {number} seed
 * @param {number} startedMs - when the attempt that ran was spawned
 * @returns {string | null} the file name, or null
 */
export function defaultRecordName(candidates, seed, startedMs) {
  const own = new RegExp(`^syncplay-stress-mix-seed${seed}-.*\\.jsonl$`);
  const found = candidates
    .filter((c) => own.test(c.name) && c.mtimeMs >= startedMs)
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  return found.length ? found[0].name : null;
}

/**
 * Whether a run folder may be written. A folder that already holds anything is refused: the
 * runner never deletes a run, and a second run into it would mix two runs' files.
 *
 * @param {string[] | null} entries - the folder's entries, or null when it does not exist
 * @param {string} dir - the folder, for the message
 * @returns {string | null} the refusal, or null
 */
export function outFolderRefusal(entries, dir) {
  if (!entries || !entries.length) return null;
  return `The run folder ${dir} already holds files. The runner never deletes a run: pick another --out or --label, or remove the folder yourself.`;
}

/**
 * Whether `--out` may hold a run. The device console has auth tokens in it, so a folder inside
 * the repository must be one git ignores.
 *
 * @param {{ insideRepo: boolean, ignored: boolean }} where
 * @returns {string | null} the refusal, or null
 */
export function outFolderTrackedRefusal({ insideRepo, ignored }) {
  if (!insideRepo || ignored) return null;
  return 'The --out folder is inside the repository and git does not ignore it. A run keeps the device console, which holds auth tokens. Use a folder outside the repository, or one git ignores such as .device-runs/.';
}

/**
 * What one attempt at the device lock does next, from the host reading's refusals.
 * A busy host is refused at once, unless the device lock already turned this run away: then
 * the host is read again after the wait, since the soak that held the lock may have left
 * something behind.
 *
 * @param {{ reasons: string[], sawLockRefusal: boolean }} state
 * @returns {'run' | 'wait' | 'refuse'}
 */
export function attemptStep({ reasons, sawLockRefusal }) {
  if (!reasons.length) return 'run';
  return sawLockRefusal ? 'wait' : 'refuse';
}

/**
 * The refusal for a server that did not answer or turned the sign-in down. It names the
 * status or the error code, never the request or the password.
 *
 * @param {{ status?: number | null, cause?: { code?: string }, code?: string }} err
 */
export function signInRefusal(err) {
  const why = err?.status ?? err?.cause?.code ?? err?.code ?? 'no reason given';
  return `The server did not answer or turned the sign-in down (${why}). Check RTA_SERVER_URL, RTA_SERVER_USER and RTA_SERVER_PASS.`;
}

/** Python's `round`: halves go to the even neighbor. `analyze.py` used it for its percentile index. */
function pyRound(x) {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

function pct(values, p) {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b);
  return v[Math.min(v.length - 1, pyRound((p / 100) * (v.length - 1)))];
}

const WROTE = /comparison wrote (\w+) owner (\w+) driftMs (-?\d+|unknown) byPick (\w+)/g;

/**
 * The hold, chain and catch-up figures out of a device console, as `analyze.py` counted them.
 * The console has no timestamps, so a hold's length is its written drift.
 *
 * @param {string} text
 */
export function parseConsole(text) {
  const holds = [];
  const chains = [];
  let run = 0;
  let picks = 0;
  let seeks = 0;
  for (const m of text.matchAll(WROTE)) {
    const [, kind, owner, drift, by] = m;
    if (kind === 'pause' && owner === 'hold') {
      if (by === 'true') {
        picks++;
        continue;
      }
      if (drift !== 'unknown') holds.push(-Number(drift));
      run++;
    } else if (kind === 'resume' && owner === 'hold') {
      // a resume ends nothing
    } else if (kind === 'seek' && (owner === 'catchUp' || owner === 'catchup')) {
      seeks++;
    } else if (kind !== 'resume') {
      if (run) chains.push(run);
      run = 0;
    }
  }
  if (run) chains.push(run);
  const spent = text.split('holds did not bring the member in step').length - 1;
  return { holds, chains, picks, seeks, spent };
}

/** The steps of a record, in order, without the resets and the lines that are not steps. */
function recordSteps(recordText) {
  return recordText
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l))
    .filter((s) => 'step' in s && s.step !== 'reset');
}

/**
 * One run's figures: steps, resting offsets of the playing steps (+ behind, - ahead), holds.
 *
 * @param {string} label
 * @param {string} recordText - `record.jsonl`
 * @param {string} consoleText - the device console
 * @param {string[] | null} runMarks - from `host.json`, or null when there is none
 */
export function analyzeRun(label, recordText, consoleText, runMarks) {
  const steps = recordSteps(recordText);
  const ends = steps
    .filter((s) => s.to === 'playing' && s.outcome === 'ok' && typeof s.end?.drift === 'number')
    .map((s) => s.end.drift);
  const n = ends.length || 1;
  const { holds, chains, picks, seeks, spent } = parseConsole(consoleText);
  const notPlayingS = steps.reduce((sum, s) => sum + (s.notPlayingMs || 0), 0) / 1000;
  const count = (f) => ends.filter(f).length;
  const share = (f) => `${Math.floor((100 * count(f)) / n)}%`;
  const fmt = (v) => (v === null ? 'None' : String(v));
  const marksText = runMarks === null ? 'unknown' : runMarks.length ? runMarks.join('; ') : 'none';
  return [
    label,
    steps.length,
    steps.filter((s) => s.outcome === 'ok').length,
    ends.length,
    '|',
    share((x) => Math.abs(x) <= 30),
    share((x) => Math.abs(x) <= 50),
    '|',
    count((x) => x < -30),
    count((x) => x < -50),
    count((x) => x > 30),
    count((x) => x > 50),
    '|',
    holds.length,
    `${fmt(pct(holds, 50))}/${fmt(pct(holds, 95))}/${fmt(holds.length ? Math.max(...holds) : null)}`,
    chains.filter((c) => c > 1).length,
    chains.length ? Math.max(...chains) : 0,
    spent,
    picks,
    '|',
    seeks,
    '|',
    pyRound(notPlayingS),
    '|',
    `marks: ${marksText}`,
  ].join(' ');
}

export const ANALYZE_HEADER =
  'label steps ok playing | within30 within50 | ahead>30 ahead>50 behind>30 behind>50 | holds holdMs(med/p95/max) chains>1 longest spent pickHolds | catchUps | notPlaying_s | marks';

/**
 * What `host.json` keeps about the server a run signed in to: its id and its Jellyfin version,
 * as the sign-in returned them. Never its address or its name.
 *
 * @param {{ serverId?: string, serverVersion?: string }} session
 */
export function serverIdentity(session) {
  return { id: session.serverId || null, version: session.serverVersion || null };
}

/**
 * What `run` writes to `host.json`. Of the session it keeps the server's identity only: the
 * token and the address stay out of the run folder.
 *
 * @param {{ label: string, commit: string, branch: string, session: object, start: object, end: object, marks: string[] }} run
 */
export function hostRecord({ label, commit, branch, session, start, end, marks: runMarks }) {
  return { label, commit, branch, server: serverIdentity(session), start, end, marks: runMarks };
}

/**
 * How a run was made, as far as its files say: its steps in order, the library's ids of its
 * films, and its server. `end.readAs` is the film; `end.itemId` is the group's playlist entry,
 * which is new in every run. A part the files do not hold is null, never a guess.
 *
 * @param {string} recordText - `record.jsonl`
 * @param {{ id?: string | null, version?: string | null } | null | undefined} server - from `host.json`
 */
export function runMakeup(recordText, server) {
  const steps = recordSteps(recordText);
  const films = [...new Set(steps.map((s) => s.end?.readAs).filter(Boolean))].sort();
  return {
    steps: steps.map((s) => s.step),
    films: films.length ? films : null,
    server: server?.id && server?.version ? { id: server.id, version: server.version } : null,
  };
}

const short = (id) => String(id).slice(0, 8);

/** Each part two runs must share to be compared, with how it is keyed and how it is shown. */
const MAKEUP_PARTS = [
  {
    name: 'steps',
    value: (run) => run.steps,
    show: (steps) => `${steps.length} steps`,
  },
  {
    name: 'films',
    value: (run) => run.films,
    show: (films) => films.map(short).join(' and '),
  },
  {
    name: 'server',
    value: (run) => run.server,
    show: (server) => `Jellyfin ${server.version}, id ${short(server.id)}`,
  },
];

/**
 * The warnings for runs printed side by side: one line for each part (steps, films, server)
 * that differs between them, and one for each part some run does not record. A part a run does
 * not record is unknown, never the same. One run alone has nothing to differ from.
 *
 * @param {Array<{ name: string, steps: string[], films: string[] | null, server: { id: string, version: string } | null }>} runs
 * @returns {string[]}
 */
export function unlikeWarnings(runs) {
  if (runs.length < 2) return [];
  const lines = [];
  for (const part of MAKEUP_PARTS) {
    const groups = new Map();
    const unknown = [];
    for (const run of runs) {
      const value = part.value(run);
      if (value === null) {
        unknown.push(run.name);
        continue;
      }
      const key = JSON.stringify(value);
      if (!groups.has(key)) groups.set(key, { value, names: [] });
      groups.get(key).names.push(run.name);
    }
    if (groups.size > 1) {
      const sides = [...groups.values()].map(
        (g) => `${g.names.join(', ')} (${part.show(g.value)})`,
      );
      lines.push(`WARNING: not the same ${part.name}: ${sides.join(' | ')}`);
    }
    if (unknown.length)
      lines.push(`WARNING: ${part.name} unknown (not recorded) for: ${unknown.join(', ')}`);
  }
  return lines;
}

/** Read a run folder (`<out>/<label>`): its label, record, console and `host.json` (null when it has none). */
function readRunFolder(dir) {
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  let host = null;
  try {
    host = JSON.parse(read('host.json'));
  } catch {
    // no host.json: the run's marks and server are unknown
  }
  return {
    label: path.basename(path.resolve(dir)),
    recordText: read('record.jsonl'),
    consoleText: fs.readFileSync(path.join(dir, 'console.log'), 'latin1'),
    host,
  };
}

const rowOf = (run) =>
  analyzeRun(run.label, run.recordText, run.consoleText, run.host ? (run.host.marks ?? []) : null);

/** Read a run folder (`<out>/<label>`) and return its analysis row. */
export function analyzeFolder(dir) {
  return rowOf(readRunFolder(dir));
}

/**
 * What `analyze` prints: the header, one row for each run folder, then the warnings. A warning
 * names a run by its folder as typed, since two folders can share a label.
 *
 * @param {string[]} dirs
 * @returns {string[]}
 */
export function analyzeLines(dirs) {
  if (!dirs.length) throw new Error('analyze needs at least one run folder');
  const runs = dirs.map((dir) => ({ dir, ...readRunFolder(dir) }));
  return [
    ANALYZE_HEADER,
    ...runs.map(rowOf),
    ...unlikeWarnings(
      runs.map((run) => ({ name: run.dir, ...runMakeup(run.recordText, run.host?.server) })),
    ),
  ];
}

function analyze(dirs) {
  for (const line of analyzeLines(dirs)) console.log(line);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Sleep `ms`, in slices, and return as soon as `stopped()` is true, so a signal ends a wait
 * within one slice instead of when the whole wait is over.
 *
 * @param {number} ms
 * @param {() => boolean} stopped
 * @param {{ slice?: number, wait?: (ms: number) => Promise<void> }} [opts]
 */
export async function sleepUnless(ms, stopped, { slice = 250, wait = sleep } = {}) {
  for (let left = ms; left > 0 && !stopped(); left -= slice) {
    await wait(Math.min(slice, left));
  }
}
const interruptibleSleep = (ms) => sleepUnless(ms, () => interrupted);
const git = (args) =>
  new Promise((resolve, reject) =>
    execFile('git', args, (err, stdout) => (err ? reject(err) : resolve(stdout.trim()))),
  );

/**
 * A signal never switches the checkout or exits under a running soak: the child (the RTA
 * runner) is still putting the device back, which takes a while. The handler flags the
 * interruption and forwards the signal; the run returns when the child closes.
 */
let interrupted = false;
let activeChild = null;
function onSignal(signal) {
  interrupted = true;
  activeChild?.kill(signal);
}

/** Run the soak child once, teeing its output to `logFile`; resolves `{ code, output }`. */
function runChild(env, logFile) {
  return new Promise((resolve) => {
    const log = fs.createWriteStream(logFile);
    let output = '';
    const child = spawn('npm', ['run', 'test:rta', '--', 'syncplay-stress'], {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const tee = (chunk) => {
      output += chunk;
      log.write(chunk);
    };
    activeChild = child;
    child.stdout.on('data', tee);
    child.stderr.on('data', tee);
    child.on('close', (code) => {
      activeChild = null;
      log.end(() => resolve({ code: code ?? 1, output }));
    });
  });
}

/** Where `--out` stands against the repository: inside it, and whether git ignores it. */
async function outFolderWhere(out) {
  const root = await git(['rev-parse', '--show-toplevel']);
  const rel = path.relative(root, path.resolve(out));
  const insideRepo = !rel.startsWith('..') && !path.isAbsolute(rel);
  if (!insideRepo) return { insideRepo, ignored: false };
  // A file below the folder, so a pattern for a folder matches though the folder is not made yet.
  const ignored = await new Promise((resolve, reject) =>
    execFile('git', ['check-ignore', '-q', path.join(rel, 'x')], (err) => {
      if (!err) resolve(true);
      else if (err.code === 1) resolve(false);
      else reject(err);
    }),
  );
  return { insideRepo, ignored };
}

const entriesOf = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir) : null);

/** Run one guarded soak. Resolves the exit code: the child's, or 3 for a refusal. */
export async function runSoak(options) {
  const env = process.env;
  const missing = ['RTA_SERVER_URL', 'RTA_SERVER_USER', 'RTA_TRANSCODE_DIR'].filter((k) => !env[k]);
  if (env.RTA_SERVER_PASS === undefined) missing.push('RTA_SERVER_PASS');
  if (missing.length) {
    console.error(`[syncplay:soak] Refusing to start: set ${missing.join(', ')}.`);
    return 3;
  }
  const server = resolveServer();
  if (!server || !isThisMachine(server.url)) {
    console.error(
      '[syncplay:soak] Refusing to start: the server is not on this machine, so its host cannot be read. Set RTA_SERVER_URL to a server running here.',
    );
    return 3;
  }
  const dir = path.resolve(options.out, options.label);
  const folderRefusal =
    outFolderTrackedRefusal(await outFolderWhere(options.out)) ??
    outFolderRefusal(entriesOf(dir), dir);
  if (folderRefusal) {
    console.error(`[syncplay:soak] Refusing to start: ${folderRefusal}`);
    return 3;
  }

  let session;
  try {
    session = await authenticate(server, { role: ROLE });
  } catch (e) {
    console.error(`[syncplay:soak] Refusing to start: ${signInRefusal(e)}`);
    return 3;
  }
  const probe = (phase) =>
    probeHost({
      serverUrl: session.serverUrl,
      token: session.token,
      transcodeDir: env.RTA_TRANSCODE_DIR,
      phase,
    });
  const stopped = () => interrupted;
  try {
    const recordFile = path.join(dir, 'record.jsonl');
    const childEnv = {
      RTA_STRESS_CASE: 'mix',
      RTA_STRESS_ROUNDS: String(options.rounds),
      RTA_STRESS_SEED: String(options.seed),
      RTA_STRESS_RECORD: recordFile,
      RTA_CONSOLE_LOG: path.join(dir, 'console.log'),
    };
    if (options.steps) childEnv.RTA_STRESS_STEPS = options.steps;

    // The host is read before every attempt: a soak that held the device lock may have left
    // files in the transcode folder by the time this one gets it.
    let start;
    let result;
    let sawLockRefusal = false;
    let spawnedAt = 0;
    for (let attempt = 1; attempt <= LOCK_TRIES; attempt++) {
      if (interrupted) break;
      start = await settledReading(() => probe('start'), interruptibleSleep, stopped);
      const reasons = refusals(start, env.RTA_TRANSCODE_DIR);
      const step = attemptStep({ reasons, sawLockRefusal });
      if (interrupted) break;
      if (step === 'refuse' || (step === 'wait' && attempt === LOCK_TRIES)) {
        console.error('[syncplay:soak] Refusing to start:');
        for (const r of reasons) console.error(`  - ${r}`);
        return 3;
      }
      if (step === 'wait') {
        console.error('[syncplay:soak] The server is still busy after the wait. Waiting again.');
        await interruptibleSleep(LOCK_RETRY_MS);
        continue;
      }
      fs.mkdirSync(dir, { recursive: true });
      spawnedAt = Date.now();
      result = await runChild(childEnv, path.join(dir, 'run.log'));
      sawLockRefusal = !interrupted && isLockRefusal(result.output);
      if (!sawLockRefusal) break;
      if (attempt < LOCK_TRIES) await interruptibleSleep(LOCK_RETRY_MS);
    }

    if (interrupted) {
      console.error(
        '[syncplay:soak] Interrupted: the soak child has stopped, and no host.json is written for this run.',
      );
      return 130;
    }
    if (sawLockRefusal) {
      console.error(
        `[syncplay:soak] Refusing to start: the device stayed in use through ${LOCK_TRIES} tries.`,
      );
      return 3;
    }

    let code = result.code;
    if (!fs.existsSync(recordFile)) {
      const defaults = '.device-runs';
      const names = fs.existsSync(defaults) ? fs.readdirSync(defaults) : [];
      const found = defaultRecordName(
        names.map((name) => ({ name, mtimeMs: fs.statSync(path.join(defaults, name)).mtimeMs })),
        options.seed,
        spawnedAt,
      );
      if (found) {
        fs.copyFileSync(path.join(defaults, found), recordFile);
        console.error(
          '[syncplay:soak] The checkout under test does not know RTA_STRESS_RECORD, so its record was found by name and time.',
        );
      }
    }
    if (!fs.existsSync(recordFile)) {
      console.error('[syncplay:soak] ERROR: the soak wrote no record file; nothing to analyze.');
      code ||= 1;
    }

    const end = await settledReading(() => probe('end'), interruptibleSleep, stopped);
    const runMarks = marks({ start, end });
    fs.writeFileSync(
      path.join(dir, 'host.json'),
      JSON.stringify(
        hostRecord({
          label: options.label,
          commit: await git(['rev-parse', 'HEAD']),
          branch: await git(['branch', '--show-current']),
          session,
          start,
          end,
          marks: runMarks,
        }),
        null,
        2,
      ),
    );
    console.log(
      runMarks.length
        ? `[syncplay:soak] marks: ${runMarks.join('; ')}`
        : '[syncplay:soak] marks: none',
    );
    return code;
  } finally {
    await postJson(`${session.serverUrl}/Sessions/Logout`, tokenHeader(session.token), {}).catch(
      () => {},
    );
  }
}

/** Soak `--base`, then the branch, on the same night; always back on the branch at the end. */
async function pair(argv) {
  const options = pairOptions(argv);
  const refusal = pairRefusal({
    porcelain: await git(['status', '--porcelain']),
    branch: await git(['branch', '--show-current']),
  });
  if (refusal) {
    console.error(`[syncplay:soak] ${refusal}`);
    return 3;
  }
  const folderRefusal =
    outFolderTrackedRefusal(await outFolderWhere(options.out)) ??
    outFolderRefusal(
      entriesOf(path.resolve(options.out, 'base')),
      path.resolve(options.out, 'base'),
    ) ??
    outFolderRefusal(
      entriesOf(path.resolve(options.out, 'branch')),
      path.resolve(options.out, 'branch'),
    );
  if (folderRefusal) {
    console.error(`[syncplay:soak] Refusing to start: ${folderRefusal}`);
    return 3;
  }
  const branch = await git(['branch', '--show-current']);
  const back = () => {
    try {
      execFileSync('git', ['switch', branch], { stdio: 'pipe' });
    } catch (e) {
      console.error(`[syncplay:soak] could not switch back to ${branch}: ${e.message}`);
    }
  };
  let baseCode;
  let branchCode = 0;
  try {
    await git(['switch', '--detach', options.base]);
    baseCode = await runSoak({ ...options, label: 'base' });
  } finally {
    back();
  }
  const hasRecord = fs.existsSync(path.join(options.out, 'base', 'record.jsonl'));
  if (shouldRunBranch({ code: baseCode, hasRecord, interrupted })) {
    branchCode = await runSoak({ ...options, label: 'branch' });
  } else {
    console.error(
      '[syncplay:soak] The base run was refused, interrupted or left no record, so the branch run is skipped.',
    );
  }
  const done = [path.join(options.out, 'base'), path.join(options.out, 'branch')].filter((d) =>
    fs.existsSync(path.join(d, 'record.jsonl')),
  );
  if (done.length) analyze(done);
  if (interrupted) return 130;
  return baseCode === 3 ? 3 : Math.max(baseCode, branchCode);
}

if (process.argv[1] && import.meta.url === `file://${path.resolve(process.argv[1])}`) {
  const [verb, ...rest] = process.argv.slice(2);
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  try {
    let code = 0;
    if (verb === 'run') code = await runSoak(runOptions(rest));
    else if (verb === 'pair') code = await pair(rest);
    else if (verb === 'analyze') analyze(rest);
    else {
      throw new Error(
        'usage: npm run syncplay:soak -- run --label <name> --out <dir> | pair --base <ref> --out <dir> | analyze <run folder>…',
      );
    }
    process.exit(code);
  } catch (e) {
    console.error(`[syncplay:soak] ${e.message}`);
    process.exit(1);
  }
}
