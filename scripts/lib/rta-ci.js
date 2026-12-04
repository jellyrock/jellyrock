import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { FULL_COMMIT_ID } from '../rta-selection.js';
import { git } from './git-safe.cjs';
import {
  assertBuildPreservesSnapshots,
  ciAttemptDir,
  defaultCiStateRoot,
  privateStateRoot,
  safeDeviceHost,
} from './device-state-path.cjs';

export const CI_SUITE_MS = 105 * 60 * 1000;
const VERDICTS = [
  'passed',
  'suite-failed',
  'coverage-failed',
  'timed-out',
  'interrupted',
  'restore-failed',
  'lock-release-failed',
];
const COVERAGE_FIELDS = ['specs', 'passed', 'skipped', 'required', 'requiredPassed'];
const PRE_SUITE_PHASES = ['install', 'preflight', 'build'];
const PHASES = [...PRE_SUITE_PHASES, 'setup', 'suite', 'restore'];
const isCount = (value) => Number.isSafeInteger(value) && value >= 0;
const text = (value) => typeof value === 'string' && value.trim().length > 0;

function validIdentity({ commit, runId, attempt }) {
  return (
    typeof commit === 'string' &&
    FULL_COMMIT_ID.test(commit) &&
    [runId, attempt].every((value) => typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value))
  );
}

export function ciContext(env, cwd) {
  const identity = {
    commit: env.GITHUB_SHA,
    runId: env.GITHUB_RUN_ID,
    attempt: env.GITHUB_RUN_ATTEMPT,
  };
  if (env.GITHUB_ACTIONS !== 'true' || !validIdentity(identity)) {
    throw new Error('RTA CI requires a full Actions checkout and attempt identity.');
  }
  if (git(cwd, ['rev-parse', 'HEAD']).trim() !== identity.commit) {
    throw new Error('RTA CI checkout does not match the Actions commit.');
  }
  const reportPath = env.RTA_CI_REPORT;
  const temporaryRoot = env.RUNNER_TEMP;
  if (
    !temporaryRoot ||
    !path.isAbsolute(temporaryRoot) ||
    reportPath !==
      path.join(temporaryRoot, `rta-verdict-${identity.runId}-${identity.attempt}.json`)
  ) {
    throw new Error('RTA CI requires the report path for this attempt in runner temp.');
  }
  const root = privateStateRoot(env.RTA_STATE_ROOT || defaultCiStateRoot(env), cwd);
  const attemptDir = ciAttemptDir(root, identity.runId, identity.attempt);
  if (
    privateStateRoot(path.dirname(attemptDir), cwd) !== path.dirname(attemptDir) ||
    privateStateRoot(attemptDir, cwd) !== attemptDir
  ) {
    throw new Error('Private attempt directories must stay under the state root.');
  }
  return { identity, root, attemptDir, reportPath };
}

export function validateFixtureEnv(env) {
  let url;
  try {
    if (text(env.RTA_SERVER_URL)) url = new URL(env.RTA_SERVER_URL);
  } catch {
    // The error from URL includes its input.
  }
  if (
    !url ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !text(env.RTA_SERVER_USER)
  ) {
    throw new Error('RTA CI requires an explicit fixture URL and account.');
  }
  if (
    typeof env.RTA_SERVER_PASS !== 'string' ||
    (env.RTA_SERVER_PASS === '' && env.RTA_CI_PASSWORDLESS !== 'true')
  ) {
    throw new Error('RTA CI requires a fixture password or explicit passwordless mode.');
  }
}

export function validateSuiteInputs(args, env) {
  validateFixtureEnv(env);
  if (
    args.length !== 1 ||
    args[0] !== '--ci-full' ||
    env.RTA_NO_DEPLOY === '1' ||
    env.RTA_BENCH === '1' ||
    env.RTA_CAPTURE ||
    env.RTA_STRESS_ROUNDS ||
    env.RTA_STRESS_STEPS ||
    env.RTA_CONSOLE_LOG ||
    env.RTA_SKIP_LOCK === '1'
  ) {
    throw new Error('RTA CI requires an unfiltered suite with deployment and private logs.');
  }
  if (!safeDeviceHost(env.ROKU_IP) || !text(env.ROKU_PASSWORD)) {
    throw new Error('RTA CI requires explicit device credentials.');
  }
}

export function fixtureProof(report) {
  const checks = report?.checks;
  return (
    Array.isArray(checks) &&
    checks.every((row) => typeof row?.check === 'string' && row.status === 'pass') &&
    new Set(checks.map(({ check }) => check)).size === checks.length &&
    ['configuration', 'sign-in', 'passwordless-visible-user', 'logout'].every((name) =>
      checks.some(({ check }) => check === name),
    )
  );
}

function checkFixtureProof(attemptDir) {
  const report = JSON.parse(fs.readFileSync(path.join(attemptDir, 'preflight.json'), 'utf8'));
  if (!fixtureProof(report)) throw new Error('No successful fixture preflight report.');
}

export function requirePreSuiteProof(attemptDir) {
  try {
    checkFixtureProof(attemptDir);
    return Object.fromEntries(
      PRE_SUITE_PHASES.map((phase) => {
        const raw = fs.readFileSync(path.join(attemptDir, `${phase}.seconds`), 'utf8').trim();
        const ms = Number(raw) * 1000;
        if (!/^\d+$/.test(raw) || !isCount(ms)) throw new Error();
        return [phase, ms];
      }),
    );
  } catch {
    throw new Error('RTA CI is missing successful install, fixture preflight or build evidence.');
  }
}

export function waitForCiSuite(child, stop, deadlineMs = CI_SUITE_MS) {
  return new Promise((resolve, reject) => {
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = stop() !== false;
    }, deadlineMs);
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      resolve({ exitCode: signal ? 130 : (code ?? 1), timedOut });
    });
  });
}

export function suiteVerdict({ execution, interrupted, timedOut, restored, lockReleased }) {
  if (!restored) return 'restore-failed';
  if (!lockReleased) return 'lock-release-failed';
  if (timedOut) return 'timed-out';
  if (interrupted) return 'interrupted';
  if (execution.outcome) return 'coverage-failed';
  return execution.exitCode === 0 ? 'passed' : 'suite-failed';
}

function selectCounts(source, fields) {
  return Object.fromEntries(
    fields.map((key) => [key, isCount(source?.[key]) ? source[key] : null]),
  );
}

// The report and its verifier both project fields. Nothing from runtime error
// strings, names, notes, paths or private fixture data can fill a public field.
export function formatCiReport(identity, { verdict, coverage, restored, lockReleased, elapsedMs }) {
  if (!validIdentity(identity) || !VERDICTS.includes(verdict)) {
    throw new Error('Invalid RTA CI result identity or verdict.');
  }
  const selected = selectCounts(coverage, COVERAGE_FIELDS);
  const phases = selectCounts(elapsedMs, PHASES);
  if (
    verdict === 'passed' &&
    (restored !== true ||
      lockReleased !== true ||
      !selected.specs ||
      !selected.required ||
      selected.required !== selected.requiredPassed ||
      selected.passed < selected.required ||
      Object.values(selected).includes(null) ||
      Object.values(phases).includes(null))
  ) {
    throw new Error('RTA CI success requires complete coverage and verified recovery.');
  }
  return {
    version: 1,
    commit: identity.commit,
    runId: identity.runId,
    attempt: identity.attempt,
    verdict,
    coverage: selected,
    restored: restored === true,
    lockReleased: lockReleased === true,
    elapsedMs: phases,
  };
}

export function writeCiReport(file, report) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(report, null, 2)}\n`, {
      mode: 0o600,
      flag: 'wx',
    });
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

export function readCiVerdict(file, identity) {
  try {
    if (!fs.lstatSync(file).isFile()) return 'unverified';
    const raw = fs.readFileSync(file, 'utf8');
    const report = JSON.parse(raw);
    const projected = formatCiReport(identity, report);
    // Check the exact bytes before approving the file for upload. Even unused
    // fields, duplicate keys and trailing whitespace could carry private data.
    if (raw === `${JSON.stringify(projected, null, 2)}\n`) return projected.verdict;
  } catch {
    // A missing, stale or unreadable report supplies no evidence.
  }
  return 'unverified';
}

function main([command]) {
  const context = ciContext(process.env, process.cwd());
  if (command === 'prepare') {
    if (fs.lstatSync(context.reportPath, { throwIfNoEntry: false }))
      throw new Error('Report path already exists.');
    privateStateRoot(context.root, process.cwd(), { create: true });
    fs.mkdirSync(path.dirname(context.attemptDir), { mode: 0o700, recursive: true });
    fs.mkdirSync(context.attemptDir, { mode: 0o700 });
    return;
  }
  if (command === 'verify') {
    const verdict = readCiVerdict(context.reportPath, context.identity);
    console.log(verdict);
    process.exitCode = verdict === 'unverified' ? 1 : 0;
    return;
  }
  if (command === 'check-fixture') {
    checkFixtureProof(context.attemptDir);
    return;
  }
  if (command === 'build') assertBuildPreservesSnapshots();
  else if (command === 'preflight') validateFixtureEnv(process.env);
  else if (command !== 'path') throw new Error('Invalid RTA CI command.');
  if (!fs.lstatSync(context.attemptDir).isDirectory())
    throw new Error('No private attempt directory.');
  console.log(context.attemptDir);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch {
    console.error(
      'RTA CI refused the requested step. Check the checkout, attempt, fixture and recovery configuration.',
    );
    process.exitCode = 1;
  }
}
