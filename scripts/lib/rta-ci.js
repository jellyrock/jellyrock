import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { FULL_COMMIT_ID, validateMap } from '../rta-selection.js';
import { REQUIRED_FIXTURE_CASES } from '../../tests/rta/lib/fixture-contract.js';
import { CASE_STATES } from './rta-execution.js';
import { git } from './git-safe.cjs';
import { RTA_SPEC_DIR } from '../../tests/rta/areas.js';
import {
  assertBuildPreservesSnapshots,
  ciAttemptDir,
  defaultCiStateRoot,
  privateStateRoot,
  safeDeviceHost,
} from './device-state-path.cjs';

// The `rta` job's `timeout-minutes` in the workflow (a test pins the two together).
export const CI_JOB_MS = 135 * 60 * 1000;
// What the suite leaves for registry restore, the report and stopping the test server.
export const CI_RESERVE_MS = 15 * 60 * 1000;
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
const EARLY_STOP_REASONS = ['startup', 'device-loss', 'device-control'];
const CASE_LIST_LIMIT = 50;
const SCREENS_SPEC = 'tests/rta/specs/screens.spec.js';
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

// An allowlist, because the host must never set run controls such as
// RTA_CI_REPORT, RTA_STATE_ROOT, RTA_NO_DEPLOY or RTA_SKIP_LOCK.
export const FIXTURE_ENV_KEYS = Object.freeze([
  'RTA_SERVER_URL',
  'RTA_SERVER_USER',
  'RTA_SERVER_PASS',
  'RTA_PICKER_USER',
  'RTA_SCREENSHOT_USER',
  'RTA_SCREENSHOT_PASS',
  'RTA_HERO_MOVIE',
  'RTA_SEEK_SECONDS',
  'RTA_TRICKPLAY_MOVIE',
  'RTA_TRICKPLAY_SEEK_SECONDS',
  'RTA_AUDIO_FLAC_TRACK',
  'RTA_AUDIO_MP3_TRACK',
  'RTA_PROGRAMS_QUERY',
  'RTA_SEARCH_QUERY',
  'RTA_SPARSE_HINTS_QUERY',
]);

export function parseFixtureEnv(input) {
  const values = {};
  const ignored = [];
  const seen = new Set();
  input.split('\n').forEach((line, index) => {
    if (line.trim() === '' || line.startsWith('#')) return;
    const match = /^(RTA_[A-Z0-9_]+)='([^'\r\n]*)'$/.exec(line);
    if (!match) throw new Error(`Fixture env line ${index + 1} is not KEY='value'.`);
    const [, key, value] = match;
    if (seen.has(key)) throw new Error(`Fixture env key ${key} appears twice.`);
    seen.add(key);
    if (FIXTURE_ENV_KEYS.includes(key)) values[key] = value;
    else ignored.push(key);
  });
  validateFixtureEnv(values);
  return { values, ignored };
}

function loadEnv() {
  try {
    const { values, ignored } = parseFixtureEnv(fs.readFileSync(0, 'utf8'));
    if (!process.env.GITHUB_ENV) throw new Error('GITHUB_ENV is not set.');
    for (const secret of [values.RTA_SERVER_PASS, values.RTA_SCREENSHOT_PASS]) {
      if (secret) console.log(`::add-mask::${secret}`);
    }
    fs.appendFileSync(
      process.env.GITHUB_ENV,
      Object.entries(values)
        .map(([key, value]) => `${key}=${value}\n`)
        .join(''),
    );
    for (const key of ignored) console.error(`RTA CI ignored ${key} from the test server.`);
    console.log(`Loaded ${Object.keys(values).length} fixture values from the test server.`);
  } catch (error) {
    // The parser's messages hold a line number or a key name, never a value.
    console.error(error.message);
    throw error;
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
    [
      'configuration',
      'sign-in',
      'passwordless-visible-user',
      'logout',
      'screenshot-sign-in',
      'screenshot-logout',
    ].every((name) => checks.some(({ check }) => check === name))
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

function zoneOffsetMs(instantMs, timeZone) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(instantMs)
    .find(({ type }) => type === 'timeZoneName').value;
  const match = /^GMT(?:([+-])(\d{2}):(\d{2}))?$/.exec(name);
  if (!match) throw new Error(`Unreadable zone offset: ${name}`);
  if (!match[1]) return 0;
  return (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) * 60 * 1000;
}

/**
 * The epoch ms of `endTime` ("HH:MM") on `now`'s local date in `timeZone`. The offset
 * at `now` can differ from the one at the end time, so it is applied twice. When the
 * second result's own offset still disagrees (spring forward, where the end time does
 * not exist and the host's jobs come an hour early in absolute time) the earlier
 * instant is the stop. On the fall-back night the second result is the real 02:55.
 */
export function nightlyStop(now, endTime, timeZone) {
  const [hour, minute] = endTime.split(':').map(Number);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    })
      .formatToParts(now)
      .map(({ type, value }) => [type, Number(value)]),
  );
  const local = Date.UTC(parts.year, parts.month - 1, parts.day, hour, minute);
  const firstOffset = zoneOffsetMs(now, timeZone);
  const first = local - firstOffset;
  const secondOffset = zoneOffsetMs(first, timeZone);
  const second = local - secondOffset;
  if (zoneOffsetMs(second, timeZone) === secondOffset) return second;
  return Math.min(first, second);
}

/** When the job must be done by, and whether a nightly run starts too late for `needMs`. */
export function jobWindow({ night, jobStartedMs, nowMs, endTime, timeZone, needMs }) {
  let endBy = jobStartedMs + CI_JOB_MS;
  if (!night) return { endBy, late: false };
  endBy = Math.min(endBy, nightlyStop(nowMs, endTime, timeZone));
  return { endBy, late: endBy - nowMs < needMs };
}

function windowCommand(argv, env) {
  const fail = () => {
    console.error('RTA CI refused the window check. Check the job start, end time and zone.');
    process.exitCode = 2;
  };
  const need = argv[argv.indexOf('--need') + 1];
  const started = env.RTA_CI_JOB_STARTED;
  if (
    argv.indexOf('--need') < 0 ||
    !/^\d+$/.test(need ?? '') ||
    !/^\d+$/.test(started ?? '') ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(env.RTA_NIGHTLY_END ?? '') ||
    !['true', 'false'].includes(env.RTA_NIGHT) ||
    !env.RTA_NIGHTLY_TZ
  ) {
    return fail();
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: env.RTA_NIGHTLY_TZ });
  } catch {
    return fail();
  }
  // RTA_CI_NOW (epoch seconds) is for tests; the job never sets it.
  const nowMs = env.RTA_CI_NOW ? Number(env.RTA_CI_NOW) * 1000 : Date.now();
  if (!Number.isSafeInteger(nowMs)) return fail();
  const needMs = Number(need) * 60 * 1000;
  const { endBy, late } = jobWindow({
    night: env.RTA_NIGHT === 'true',
    jobStartedMs: Number(started) * 1000,
    nowMs,
    endTime: env.RTA_NIGHTLY_END,
    timeZone: env.RTA_NIGHTLY_TZ,
    needMs,
  });
  if (late) {
    console.log(
      `::warning::RTA night is late: ${Math.floor((endBy - nowMs) / 60000)} minutes left, ${need} needed.`,
    );
    process.exitCode = 1;
    return;
  }
  if (!env.GITHUB_ENV) return fail();
  fs.appendFileSync(env.GITHUB_ENV, `RTA_CI_END_BY=${endBy}\n`);
  console.log(`The job must end by ${new Date(endBy).toISOString()}.`);
}

export function waitForCiSuite(child, stop, deadlineMs = CI_JOB_MS - CI_RESERVE_MS) {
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

/**
 * Which spec paths and case names a public report may carry. A case name is public only
 * when the checkout's own source proves it: it is on the audited required-case list, it
 * appears word for word in its spec file, or it is a `screens.spec.js` name built from a
 * screen the registry declares. A name built at run time from anything else (a fixture
 * value, an environment variable) fails all three and is withheld.
 */
export function publicNames(root) {
  const specs = validateMap(root).specs;
  const sources = new Map();
  const source = (file) => {
    if (!sources.has(file)) sources.set(file, fs.readFileSync(path.join(root, file), 'utf8'));
    return sources.get(file);
  };
  const isSpec = (file) => typeof file === 'string' && specs.has(file);
  return {
    isSpec,
    isPublic(spec, name) {
      if (
        !isSpec(spec) ||
        typeof name !== 'string' ||
        !name.trim() ||
        name.length > 300 ||
        /[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)
      ) {
        return false;
      }
      if (REQUIRED_FIXTURE_CASES[spec]?.includes(name) || source(spec).includes(name)) return true;
      const screen = spec === SCREENS_SPEC && /^screen "([A-Za-z]\w*)" loads$/.exec(name)?.[1];
      return Boolean(screen) && source('tests/rta/screens.js').includes(`name: '${screen}',`);
    },
  };
}

function projectCases(list, names) {
  return (Array.isArray(list) ? list : [])
    .filter((entry) => names.isSpec(entry?.spec))
    .map(({ spec, name }) => ({ spec, name: names.isPublic(spec, name) ? name : null }));
}

// A spec path is accepted by its shape, never by the spec files on disk where the report is
// read: a later rename must not make an old passed report unverified.
const SPEC_PATH = new RegExp(
  `^${RTA_SPEC_DIR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:[\\w-][\\w.-]*/)*[\\w-][\\w.-]*\\.spec\\.js$`,
);

function projectSpecTimes(entries) {
  return (Array.isArray(entries) ? entries : [])
    .filter(
      (entry) =>
        typeof entry?.path === 'string' && SPEC_PATH.test(entry.path) && isCount(entry?.ms),
    )
    .map((entry) => ({ path: entry.path, ms: entry.ms, ...selectCounts(entry, CASE_STATES) }));
}

function projectFailures(failures, names) {
  if (failures === null || typeof failures !== 'object' || Array.isArray(failures)) return null;
  const cases = projectCases(failures.cases, names);
  const missingRequired = projectCases(failures.missingRequired, names);
  return {
    stoppedEarly: EARLY_STOP_REASONS.includes(failures.stoppedEarly) ? failures.stoppedEarly : null,
    notRun: isCount(failures.notRun) ? failures.notRun : null,
    specs: (Array.isArray(failures.specs) ? failures.specs : [])
      .filter((spec) => names.isSpec(spec?.path))
      .map((spec) => ({ path: spec.path, ...selectCounts(spec, CASE_STATES) })),
    cases: cases.slice(0, CASE_LIST_LIMIT),
    missingRequired: missingRequired.slice(0, CASE_LIST_LIMIT),
    omittedCases:
      (isCount(failures.omittedCases) ? failures.omittedCases : 0) +
      Math.max(0, cases.length - CASE_LIST_LIMIT) +
      Math.max(0, missingRequired.length - CASE_LIST_LIMIT),
  };
}

// The report and its verifier both project fields. Nothing from runtime error
// strings, notes, paths or private fixture data can fill a public field, and a case
// name passes only the `publicNames()` proof against the checkout.
export function formatCiReport(
  identity,
  { verdict, coverage, restored, lockReleased, elapsedMs, failures = null, specTimes = [] },
  { names, version = 3 } = {},
) {
  if (!validIdentity(identity) || !VERDICTS.includes(verdict) || ![2, 3].includes(version)) {
    throw new Error('Invalid RTA CI result identity or verdict.');
  }
  const selected = selectCounts(coverage, COVERAGE_FIELDS);
  const phases = selectCounts(elapsedMs, PHASES);
  const failed =
    failures === null ? null : projectFailures(failures, names ?? publicNames(process.cwd()));
  if (
    verdict === 'passed' &&
    (failed !== null ||
      restored !== true ||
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
  const report = {
    version,
    commit: identity.commit,
    runId: identity.runId,
    attempt: identity.attempt,
    verdict,
    coverage: selected,
    restored: restored === true,
    lockReleased: lockReleased === true,
    elapsedMs: phases,
    failures: failed,
  };
  if (version === 3) report.specTimes = projectSpecTimes(specTimes);
  return report;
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

/** The verified report, or null when the file is not exactly what the projection writes. */
export function readCiReport(file, identity, options = undefined) {
  try {
    if (!fs.lstatSync(file).isFile()) return null;
    const raw = fs.readFileSync(file, 'utf8');
    const report = JSON.parse(raw);
    const projected = formatCiReport(identity, report, {
      ...options,
      version: report.version === 2 ? 2 : 3,
    });
    // Check the exact bytes before approving the file for upload. Even unused
    // fields, duplicate keys and trailing whitespace could carry private data.
    if (raw === `${JSON.stringify(projected, null, 2)}\n`) return projected;
  } catch {
    // A missing, stale or unreadable report supplies no evidence.
  }
  return null;
}

export function readCiVerdict(file, identity, options = undefined) {
  return readCiReport(file, identity, options)?.verdict ?? 'unverified';
}

const markdown = (value) => String(value).replace(/[\\`*_[\]<>|&#]/g, (char) => `\\${char}`);
const STOP_REASONS = {
  startup: 'three spec files failed before any case passed',
  'device-loss': 'a case failed after a pass and the Roku stopped answering ECP',
  'device-control':
    'the Roku refused remote keys (ECP keypress answered 4xx); the usual cause is Control by mobile apps, so set Settings > System > Advanced system settings > Control by mobile apps to Enabled',
};

/** The job summary for a verified report: what a red run got through and what failed. */
export function formatCiSummary(report) {
  const { verdict, coverage, failures } = report;
  if (verdict === 'passed') return '';
  const lines = ['### What the RTA run got through', ''];
  if (coverage.specs !== null) {
    lines.push(
      `- Spec files finished: ${coverage.specs}. Cases passed: ${coverage.passed}, skipped: ${coverage.skipped}.`,
      `- Required fixture cases passed: ${coverage.requiredPassed} of ${coverage.required}.`,
    );
  }
  if (failures?.stoppedEarly) {
    lines.push(`- Stopped early: ${STOP_REASONS[failures.stoppedEarly]}.`);
  }
  if (failures?.notRun) lines.push(`- Spec files that never finished: ${failures.notRun}.`);
  if (failures?.specs.length) {
    lines.push(
      '',
      '| Spec file | Passed | Failed | Skipped | Pending |',
      '| --- | --- | --- | --- | --- |',
    );
    for (const spec of failures.specs) {
      lines.push(
        `| ${markdown(spec.path)} | ${spec.passed} | ${spec.failed} | ${spec.skipped} | ${spec.pending} |`,
      );
    }
  }
  const caseLines = (title, list) => {
    if (!list?.length) return;
    lines.push('', `**${title}**`, '');
    for (const { spec, name } of list) {
      lines.push(
        `- ${markdown(path.basename(spec))}: ${name === null ? '(name withheld)' : markdown(name)}`,
      );
    }
  };
  caseLines('Failed cases', failures?.cases);
  caseLines('Required cases without a pass', failures?.missingRequired);
  if (failures?.omittedCases) lines.push('', `${failures.omittedCases} more cases not listed.`);
  return lines.length > 2 ? `${lines.join('\n')}\n` : '';
}

function main([command, ...rest]) {
  if (command === 'load-env') return loadEnv();
  if (command === 'window') return windowCommand(rest, process.env);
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
  if (command === 'summary') {
    const report = readCiReport(context.reportPath, context.identity);
    if (!report) throw new Error('No verified report.');
    process.stdout.write(formatCiSummary(report));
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
