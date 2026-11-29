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
 * The runner wraps `syncplay-stress` as it is, so earlier records stay comparable. It never
 * touches the soak spec or the app, and it never deletes anything in the transcode folder.
 */
import { spawn, execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import './lib/load-env.cjs';
import { resolveServer } from '../tests/rta/config.js';
import { authenticate, postJson, tokenHeader } from '../tests/rta/lib/jellyfin.js';
import { isThisMachine, marks, probeHost, refusals } from './lib/host-probe.js';

/** The role this tool signs in under, so its server session never collides with a suite's. */
const ROLE = 'syncplay-soak';

/** How long a non-empty transcode folder is given to empty (the server removes a stopped stream's files a moment later). */
const TRANSCODE_SETTLE_MS = 30000;
const TRANSCODE_POLL_MS = 5000;

/**
 * A reading once the server has had time to remove a stopped stream's files: while the
 * transcode folder holds files and the settle time has not passed, wait and read again.
 * Used for both readings, so a `leftover-transcode` mark means files that outlived the wait.
 *
 * @param {() => Promise<{ transcodeFiles: number | null }>} read
 * @param {(ms: number) => Promise<void>} wait
 */
export async function settledReading(read, wait) {
  let reading = await read();
  for (
    let waited = 0;
    reading.transcodeFiles > 0 && waited < TRANSCODE_SETTLE_MS;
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

/**
 * One run's figures: steps, resting offsets of the playing steps (+ behind, - ahead), holds.
 *
 * @param {string} label
 * @param {string} recordText - `record.jsonl`
 * @param {string} consoleText - the device console
 * @param {string[] | null} runMarks - from `host.json`, or null when there is none
 */
export function analyzeRun(label, recordText, consoleText, runMarks) {
  const steps = recordText
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l))
    .filter((s) => 'step' in s && s.step !== 'reset');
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

/** Read a run folder (`<out>/<label>`) and return its analysis row. */
export function analyzeFolder(dir) {
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  let runMarks = null;
  try {
    runMarks = JSON.parse(read('host.json')).marks ?? [];
  } catch {
    // no host.json: the run's marks are unknown
  }
  const label = path.basename(path.resolve(dir));
  return analyzeRun(
    label,
    read('record.jsonl'),
    fs.readFileSync(path.join(dir, 'console.log'), 'latin1'),
    runMarks,
  );
}

function analyze(dirs) {
  if (!dirs.length) throw new Error('analyze needs at least one run folder');
  console.log(ANALYZE_HEADER);
  for (const dir of dirs) console.log(analyzeFolder(dir));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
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
    if (interrupted) child.kill('SIGTERM');
    child.stdout.on('data', tee);
    child.stderr.on('data', tee);
    child.on('close', (code) => {
      activeChild = null;
      log.end(() => resolve({ code: code ?? 1, output }));
    });
  });
}

function newestSince(dir, pattern, sinceMs) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => pattern.test(f))
    .map((f) => ({ f: path.join(dir, f), t: fs.statSync(path.join(dir, f)).mtimeMs }))
    .filter((x) => x.t >= sinceMs)
    .sort((a, b) => a.t - b.t)
    .map((x) => x.f);
}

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
  if (!isThisMachine(server.url)) {
    console.error(
      '[syncplay:soak] Refusing to start: the server is not on this machine, so its host cannot be read. Set RTA_SERVER_URL to a server running here.',
    );
    return 3;
  }

  const session = await authenticate(server, { role: ROLE });
  const probe = (phase) =>
    probeHost({
      serverUrl: session.serverUrl,
      token: session.token,
      transcodeDir: env.RTA_TRANSCODE_DIR,
      phase,
    });
  try {
    const start = await settledReading(() => probe('start'), sleep);
    const reasons = refusals(start, env.RTA_TRANSCODE_DIR);
    if (reasons.length) {
      console.error('[syncplay:soak] Refusing to start:');
      for (const r of reasons) console.error(`  - ${r}`);
      return 3;
    }

    const dir = path.join(options.out, options.label);
    fs.mkdirSync(dir, { recursive: true });
    const startedAt = Date.now();
    const childEnv = {
      RTA_STRESS_CASE: 'mix',
      RTA_STRESS_ROUNDS: String(options.rounds),
      RTA_STRESS_SEED: String(options.seed),
    };
    if (options.steps) childEnv.RTA_STRESS_STEPS = options.steps;

    let result;
    for (let attempt = 1; attempt <= LOCK_TRIES; attempt++) {
      result = await runChild(childEnv, path.join(dir, 'run.log'));
      if (interrupted || !result.output.includes('is in use by')) break;
      await sleep(LOCK_RETRY_MS);
    }

    if (interrupted) {
      console.error(
        '[syncplay:soak] Interrupted: the soak child has stopped, and no host.json is written for this run.',
      );
      return 130;
    }

    const records = newestSince(
      '.device-runs',
      new RegExp(`^syncplay-stress-mix-seed${options.seed}-.*\\.jsonl$`),
      startedAt,
    );
    let code = result.code;
    if (records.length) fs.copyFileSync(records.at(-1), path.join(dir, 'record.jsonl'));
    else {
      console.error('[syncplay:soak] ERROR: the soak wrote no record file; nothing to analyze.');
      code ||= 1;
    }
    const consoleRoot = path.join('.device-runs', 'rta', 'runs');
    for (const file of walk(consoleRoot).filter((f) => /^console.*\.log$/.test(path.basename(f)))) {
      if (fs.statSync(file).mtimeMs >= startedAt)
        fs.copyFileSync(file, path.join(dir, path.basename(file)));
    }

    const end = await settledReading(() => probe('end'), sleep);
    const runMarks = marks({ start, end });
    fs.writeFileSync(
      path.join(dir, 'host.json'),
      JSON.stringify(
        {
          label: options.label,
          commit: await git(['rev-parse', 'HEAD']),
          branch: await git(['branch', '--show-current']),
          start,
          end,
          marks: runMarks,
        },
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

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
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
