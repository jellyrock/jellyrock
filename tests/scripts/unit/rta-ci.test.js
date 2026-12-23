import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import {
  CI_JOB_MS,
  CI_RESERVE_MS,
  ciContext,
  fixtureProof,
  formatCiReport,
  formatCiSummary,
  FIXTURE_ENV_KEYS,
  jobWindow,
  nightlyStop,
  parseFixtureEnv,
  publicNames,
  readCiReport,
  readCiVerdict,
  requirePreSuiteProof,
  suiteVerdict,
  validateFixtureEnv,
  validateSuiteInputs,
  waitForCiSuite,
  writeCiReport,
} from '../../../scripts/lib/rta-ci.js';
import {
  ciAttemptDir,
  defaultCiStateRoot,
  privateStateRoot,
} from '../../../scripts/lib/device-state-path.cjs';
import { git } from '../../../scripts/lib/git-safe.cjs';
import {
  readSnapshotFile,
  readStrandedSnapshot,
  restoreRegistry,
  snapshotRegistry,
  writeSnapshotFile,
} from '../../rta/lib/registry.js';

const deviceHost = 'roku.example.test';
const driver = vi.hoisted(() => ({
  read: vi.fn(),
  write: vi.fn(),
  delete: vi.fn(),
  relaunch: vi.fn(),
  reachable: vi.fn(),
}));
vi.mock('../../rta/lib/driver.js', () => ({
  device: { getCurrentDeviceConfig: () => ({ host: 'roku.example.test' }) },
  odc: {
    readRegistry: driver.read,
    writeRegistry: driver.write,
    deleteRegistrySections: driver.delete,
  },
  hardRelaunch: driver.relaunch,
  ensureOdcReachable: driver.reachable,
  withTimeout: (read) => read,
}));

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const identity = { commit: 'a'.repeat(40), runId: '999', attempt: '2' };
const sentinel = 'synthetic-private-fixture-sentinel';
const coverage = { specs: 3, passed: 8, skipped: 2, required: 4, requiredPassed: 4 };
const elapsedMs = { install: 3, preflight: 4, build: 5, setup: 6, suite: 7, restore: 8 };
const completed = {
  execution: { exitCode: 0, coverage },
  restored: true,
  lockReleased: true,
  elapsedMs,
};
const fixture = {
  RTA_SERVER_URL: 'http://fixture.example.test',
  RTA_SERVER_USER: 'synthetic',
  RTA_SERVER_PASS: sentinel,
  ROKU_IP: deviceHost,
  ROKU_PASSWORD: sentinel,
};

let temp;
let checkout;
let state;
let attempt;
let file;
beforeEach(() => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-ci-test-'));
  checkout = path.join(temp, 'checkout');
  fs.mkdirSync(checkout);
  state = path.join(temp, 'state');
  attempt = ciAttemptDir(state, identity.runId, identity.attempt);
  file = path.join(temp, 'report.json');
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(temp, { recursive: true, force: true });
});

function checkoutEnvironment() {
  git(checkout, ['init', '-q']);
  git(checkout, [
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.test',
    'commit',
    '--allow-empty',
    '-qm',
    'test',
  ]);
  const head = git(checkout, ['rev-parse', 'HEAD']).trim();
  return {
    GITHUB_ACTIONS: 'true',
    GITHUB_RUN_ID: identity.runId,
    GITHUB_RUN_ATTEMPT: identity.attempt,
    GITHUB_SHA: head,
    RTA_STATE_ROOT: state,
    RUNNER_TEMP: temp,
    RTA_CI_REPORT: path.join(temp, 'rta-verdict-999-2.json'),
  };
}

it('refuses an old or abbreviated commit before the runner can use the fixture', () => {
  const env = checkoutEnvironment();
  expect(ciContext(env, checkout)).toMatchObject({
    identity: { ...identity, commit: env.GITHUB_SHA },
    attemptDir: attempt,
  });
  expect(() => ciContext({ ...env, GITHUB_SHA: identity.commit }, checkout)).toThrow(
    /does not match/,
  );
  expect(() => ciContext({ ...env, GITHUB_SHA: env.GITHUB_SHA.slice(0, 8) }, checkout)).toThrow(
    /full Actions/,
  );
  expect(() => ciContext({ ...env, RTA_CI_REPORT: file }, checkout)).toThrow(/report path/);
});

it('requires explicit fixture inputs and accepts a blank password only by opt-in', () => {
  expect(() => validateFixtureEnv(fixture)).not.toThrow();
  expect(() =>
    validateFixtureEnv({ ...fixture, RTA_SERVER_PASS: undefined, RTA_CI_PASSWORDLESS: 'true' }),
  ).toThrow(/password/);
  expect(() => validateFixtureEnv({ ...fixture, RTA_SERVER_PASS: '' })).toThrow(/password/);
  expect(() =>
    validateFixtureEnv({ ...fixture, RTA_SERVER_PASS: '', RTA_CI_PASSWORDLESS: 'true' }),
  ).not.toThrow();
  for (const env of [
    { RTA_SERVER_URL: '' },
    { RTA_SERVER_USER: '' },
    { RTA_SERVER_URL: `http://${sentinel}:@fixture.example.test` },
  ]) {
    expect(() => validateFixtureEnv({ ...fixture, ...env })).toThrow(
      'RTA CI requires an explicit fixture URL and account.',
    );
  }
});

it('refuses filters, watch, no-deploy, capture and bench flags', () => {
  expect(() => validateSuiteInputs(['--ci-full'], fixture)).not.toThrow();
  for (const arg of ['--watch', '--affected', '-t', 'screens.spec.js']) {
    expect(() => validateSuiteInputs(['--ci-full', arg], fixture)).toThrow(/unfiltered suite/);
  }
  for (const flag of [
    'RTA_NO_DEPLOY',
    'RTA_CAPTURE',
    'RTA_BENCH',
    'RTA_STRESS_ROUNDS',
    'RTA_CONSOLE_LOG',
  ]) {
    expect(() => validateSuiteInputs(['--ci-full'], { ...fixture, [flag]: '1' })).toThrow(
      /unfiltered suite/,
    );
  }
});

it('requires a passing preflight report and fresh phase files before the suite', () => {
  const report = {
    checks: [
      'configuration',
      'sign-in',
      'passwordless-visible-user',
      'logout',
      'screenshot-sign-in',
      'screenshot-logout',
    ].map((check) => ({ check, status: 'pass', extra: sentinel })),
  };
  expect(fixtureProof({ checks: [] })).toBe(false);
  expect(fixtureProof(report)).toBe(true);
  for (const { check: name } of report.checks) {
    const checks = report.checks.filter(({ check }) => check !== name);
    expect(fixtureProof({ checks }), `no ${name}`).toBe(false);
  }
  for (const status of ['missing', 'error']) {
    const checks = [...report.checks, { check: 'library', status }];
    expect(fixtureProof({ checks })).toBe(false);
  }
  fs.mkdirSync(attempt, { recursive: true });
  expect(() => requirePreSuiteProof(attempt)).toThrow(/missing successful/);
  fs.writeFileSync(path.join(attempt, 'preflight.json'), JSON.stringify(report));
  for (const phase of ['install', 'preflight', 'build']) {
    fs.writeFileSync(path.join(attempt, `${phase}.seconds`), '3\n');
  }
  expect(requirePreSuiteProof(attempt)).toEqual({ install: 3000, preflight: 3000, build: 3000 });
  fs.writeFileSync(path.join(attempt, 'preflight.json'), sentinel);
  expect(() => requirePreSuiteProof(attempt)).toThrow(
    'RTA CI is missing successful install, fixture preflight or build evidence.',
  );
});

it('projects only public fields and refuses stale, noncanonical or incomplete success', () => {
  const input = { ...completed, error: sentinel, coverage: { ...coverage, name: sentinel } };
  const report = formatCiReport(identity, { ...input, verdict: suiteVerdict(input) });
  expect(report).toEqual({
    version: 3,
    ...identity,
    verdict: 'passed',
    coverage,
    restored: true,
    lockReleased: true,
    elapsedMs,
    failures: null,
    specTimes: [],
  });
  writeCiReport(file, report);
  expect(fs.readFileSync(file, 'utf8')).not.toContain(sentinel);
  expect(readCiVerdict(file, identity)).toBe('passed');
  expect(readCiVerdict(file, { ...identity, attempt: '3' })).toBe('unverified');
  expect(readCiVerdict(file, { ...identity, commit: 'b'.repeat(40) })).toBe('unverified');
  expect(readCiVerdict(file, { ...identity, runId: '998' })).toBe('unverified');
  writeCiReport(file, { ...report, error: sentinel });
  expect(readCiVerdict(file, identity)).toBe('unverified');
  expect(() => formatCiReport(identity, { ...report, restored: false })).toThrow(
    /verified recovery/,
  );
  expect(() => formatCiReport(identity, { ...report, lockReleased: false })).toThrow(
    /verified recovery/,
  );
  expect(() =>
    formatCiReport(identity, { ...report, coverage: { ...coverage, requiredPassed: 3 } }),
  ).toThrow(/complete coverage/);
});

const names = publicNames(repo);
const specs = (name) => `tests/rta/specs/${name}.spec.js`;
it('reads a version 2 report written before spec times', () => {
  const v2 = {
    version: 2,
    ...identity,
    verdict: 'passed',
    coverage,
    restored: true,
    lockReleased: true,
    elapsedMs,
    failures: null,
  };
  writeCiReport(file, v2);
  expect(readCiReport(file, identity)).toEqual(v2);
  expect(readCiReport(file, identity)).not.toHaveProperty('specTimes');
  writeCiReport(file, { ...v2, specTimes: [] });
  expect(readCiVerdict(file, identity)).toBe('unverified');
});

it('publishes spec times only for public spec files and never fails a pass on them', () => {
  const counts = { passed: 2, failed: 0, skipped: 1, pending: 0 };
  const report = formatCiReport(
    identity,
    {
      ...completed,
      coverage,
      verdict: suiteVerdict(completed),
      specTimes: [
        { path: specs('dialogs'), ms: 1200, ...counts },
        { path: 'scripts/private.js', ms: 5, ...counts },
        { path: specs('screens'), ms: -1, ...counts },
        { path: 'tests/rta/specs/../x.spec.js', ms: 5, ...counts },
      ],
    },
    { names },
  );
  expect(report.specTimes).toEqual([{ path: specs('dialogs'), ms: 1200, ...counts }]);
  const bad = formatCiReport(
    identity,
    { ...completed, coverage, verdict: 'passed', specTimes: 'not an array' },
    { names },
  );
  expect(bad.specTimes).toEqual([]);
  expect(bad.verdict).toBe('passed');
});

it('reads a version 3 report naming a spec the checkout no longer has', () => {
  const gone = specs('renamed-away');
  const counts = { passed: 1, failed: 0, skipped: 0, pending: 0 };
  const stub = { ...names, isSpec: (p) => p === gone || names.isSpec(p) };
  const report = formatCiReport(
    identity,
    {
      ...completed,
      coverage,
      verdict: suiteVerdict(completed),
      specTimes: [{ path: gone, ms: 7, ...counts }],
    },
    { names: stub },
  );
  writeCiReport(file, report);
  const read = readCiReport(file, identity);
  expect(read.verdict).toBe('passed');
  expect(read.specTimes).toEqual([{ path: gone, ms: 7, ...counts }]);
});

const redRun = (failures) => ({
  ...completed,
  verdict: 'suite-failed',
  coverage: { ...coverage, requiredPassed: 1 },
  failures,
});

it('publishes only case names the checkout proves public', () => {
  const required =
    'Favorites: People failing alone shows its failed tile while the other rows load';
  const literal = 'item description opens the overview overlay; back restores focus to it';
  const failures = {
    stoppedEarly: 'device-loss',
    notRun: 3,
    specs: [
      { path: specs('dialogs'), passed: 2, failed: 1, skipped: 0, pending: 0, note: sentinel },
      { path: `tests/rta/specs/${sentinel}.spec.js`, passed: 0, failed: 1, skipped: 0, pending: 0 },
    ],
    cases: [
      { spec: specs('dialogs'), name: literal },
      { spec: specs('screens'), name: 'screen "settings" loads' },
      { spec: specs('screens'), name: `screen "${sentinel}" loads` },
      { spec: specs('syncplay-stress'), name: `repeats ${sentinel} and no round freezes the node` },
      { spec: specs('dialogs'), name: `${literal}\n${sentinel}` },
      { spec: `tests/rta/specs/${sentinel}.spec.js`, name: sentinel },
    ],
    missingRequired: [{ spec: specs('home-failure'), name: required }],
    error: sentinel,
  };
  const report = formatCiReport(identity, redRun(failures), { names });
  expect(report.failures).toEqual({
    stoppedEarly: 'device-loss',
    notRun: 3,
    specs: [{ path: specs('dialogs'), passed: 2, failed: 1, skipped: 0, pending: 0 }],
    cases: [
      { spec: specs('dialogs'), name: literal },
      { spec: specs('screens'), name: 'screen "settings" loads' },
      { spec: specs('screens'), name: null },
      { spec: specs('syncplay-stress'), name: null },
      { spec: specs('dialogs'), name: null },
    ],
    missingRequired: [{ spec: specs('home-failure'), name: required }],
    omittedCases: 0,
  });
  writeCiReport(file, report);
  expect(fs.readFileSync(file, 'utf8')).not.toContain(sentinel);
  expect(readCiVerdict(file, identity, { names })).toBe('suite-failed');

  // A report edited to carry a name the source does not prove is not approved for upload.
  const forged = structuredClone(report);
  forged.failures.cases[2].name = `screen "${sentinel}" loads`;
  writeCiReport(file, forged);
  expect(readCiVerdict(file, identity, { names })).toBe('unverified');
  // Nor is a pass that carries failures.
  expect(() =>
    formatCiReport(identity, { ...completed, verdict: 'passed', failures }, { names }),
  ).toThrow(/complete coverage/);
});

it('caps the published case lists and counts what it left out', () => {
  const literal = 'item description opens the overview overlay; back restores focus to it';
  const cases = Array.from({ length: 53 }, () => ({ spec: specs('dialogs'), name: literal }));
  const report = formatCiReport(identity, redRun({ cases, missingRequired: [] }), { names });
  expect(report.failures.cases).toHaveLength(50);
  expect(report.failures.omittedCases).toBe(3);
  writeCiReport(file, report);
  // Projecting the capped report again changes nothing, so the verifier accepts it.
  expect(readCiReport(file, identity, { names })).toEqual(report);
});

it('writes a job summary of a red run from the verified report only', () => {
  const report = formatCiReport(
    identity,
    redRun({
      stoppedEarly: 'startup',
      notRun: 52,
      specs: [{ path: specs('dialogs'), passed: 0, failed: 2, skipped: 0, pending: 0 }],
      cases: [
        {
          spec: specs('sign-in-waits'),
          name: 'Back during a user pick returns to the picker, and the late answer is dropped',
        },
        {
          spec: specs('syncplay-stress'),
          name: `repeats ${sentinel} and no round freezes the node`,
        },
      ],
      missingRequired: [],
    }),
    { names },
  );
  const summary = formatCiSummary(report);
  expect(summary).toContain('Stopped early: three spec files failed before any case passed.');
  expect(summary).toContain('Spec files that never finished: 52.');
  expect(summary).toContain('| tests/rta/specs/dialogs.spec.js | 0 | 2 | 0 | 0 |');
  expect(summary).toContain(
    '- sign-in-waits.spec.js: Back during a user pick returns to the picker, and the late answer is dropped',
  );
  expect(summary).toContain('- syncplay-stress.spec.js: (name withheld)');
  expect(summary).not.toContain(sentinel);
  expect(
    formatCiSummary(formatCiReport(identity, { ...completed, coverage, verdict: 'passed' })),
  ).toBe('');
});

it.each([
  [{ execution: { exitCode: 9 } }, 'suite-failed'],
  [{ execution: { exitCode: 1, outcome: 'crashed' } }, 'coverage-failed'],
  [{ interrupted: true }, 'interrupted'],
  [{ timedOut: true }, 'timed-out'],
  [{ restored: false }, 'restore-failed'],
  [{ lockReleased: false }, 'lock-release-failed'],
  [{}, 'passed'],
])('makes the expected suite verdict for %o', (changes, verdict) => {
  expect(suiteVerdict({ ...completed, ...changes })).toBe(verdict);
});

it('requests one graceful stop at the deadline and cannot publish a pass after recovery', async () => {
  privateStateRoot(state, checkout, { create: true });
  fs.mkdirSync(attempt, { recursive: true });
  vi.stubEnv('RTA_STATE_ROOT', state);
  vi.stubEnv('GITHUB_RUN_ID', identity.runId);
  vi.stubEnv('GITHUB_RUN_ATTEMPT', identity.attempt);
  vi.stubEnv('RTA_CI_RESTORE_ID', 'deadline-receipt');
  const registry = { Test: { token: sentinel } };
  const snapshot = writeSnapshotFile(registry);
  driver.read.mockResolvedValue({ values: registry });
  const child = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    process.on('SIGINT', () => process.exit(0));
    process.stdout.write('ready\\n');
    setInterval(() => {}, 1000);
  `,
    ],
    { stdio: ['ignore', 'pipe', 'ignore'] },
  );
  try {
    await once(child.stdout, 'data');
    const stop = vi.fn(() => {
      expect(driver.relaunch).not.toHaveBeenCalled();
      return child.kill('SIGINT');
    });
    const result = await waitForCiSuite(child, stop, 20);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(result.exitCode).toBe(0);
    await restoreRegistry(registry);
    expect(driver.relaunch).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(snapshot)).toBe(false);
    const restored = fs.readFileSync(path.join(attempt, 'restored'), 'utf8') === 'deadline-receipt';
    expect(restored).toBe(true);
    const outcome = { ...completed, execution: result, timedOut: result.timedOut, restored };
    const verdict = suiteVerdict(outcome);
    expect(verdict).toBe('timed-out');
    expect(readCiVerdict(file, identity)).toBe('unverified');
    writeCiReport(file, formatCiReport(identity, { ...outcome, verdict }));
    expect(readCiVerdict(file, identity)).toBe('timed-out');
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
  }
});

it('clears the deadline when the suite exits normally', async () => {
  vi.useFakeTimers();
  try {
    const child = new EventEmitter();
    const stop = vi.fn();
    const result = waitForCiSuite(child, stop, 20);
    child.emit('exit', 0, null);
    await expect(result).resolves.toEqual({ exitCode: 0, timedOut: false });
    await vi.advanceTimersByTimeAsync(40);
    expect(stop).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it('uses one private XDG root from two checkouts and honors an explicit override', () => {
  const shared = defaultCiStateRoot({ XDG_STATE_HOME: temp });
  const other = path.join(temp, 'second-checkout');
  fs.mkdirSync(other);
  expect(privateStateRoot(shared, checkout, { create: true })).toBe(shared);
  expect(privateStateRoot(shared, other)).toBe(shared);
  expect(defaultCiStateRoot({ HOME: temp })).toBe(
    path.join(temp, '.local', 'state', 'jellyrock', 'rta-ci'),
  );
  expect(privateStateRoot(state, checkout, { create: true })).toBe(state);
  expect(fs.statSync(state).mode & 0o777).toBe(0o700);
  expect(() => privateStateRoot(path.join(checkout, 'state'), checkout)).toThrow(/separate/);
  expect(() => privateStateRoot('state', checkout)).toThrow(/absolute/);
  const readable = path.join(temp, 'shared');
  fs.mkdirSync(readable, { mode: 0o755 });
  expect(() => privateStateRoot(readable, checkout)).toThrow(/private/);
  const link = path.join(temp, 'link');
  fs.symlinkSync(checkout, link);
  expect(() => privateStateRoot(path.join(link, 'state'), checkout)).toThrow(/separate/);
});

it('discovers each legacy location and refuses ambiguity before touching either snapshot', () => {
  const helper = new URL('../../../scripts/lib/device-state-path.cjs', import.meta.url);
  const run = (source) =>
    spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
    import { findSnapshot, assertBuildPreservesSnapshots } from ${JSON.stringify(helper.href)};
    import assert from 'node:assert/strict';
    ${source}
  `,
      ],
      { cwd: checkout, env: { RTA_STATE_ROOT: state }, encoding: 'utf8' },
    );
  const snapshot = `registry-${deviceHost}.json`;
  fs.mkdirSync(path.join(checkout, 'out/rta'), { recursive: true });
  fs.writeFileSync(path.join(checkout, 'out/rta', snapshot), sentinel);
  expect(
    run(
      `assert.match(findSnapshot('${deviceHost}'), /out\\/rta/); assert.throws(assertBuildPreservesSnapshots);`,
    ).status,
  ).toBe(0);
  fs.mkdirSync(path.join(checkout, '.device-runs'));
  fs.renameSync(
    path.join(checkout, 'out/rta', snapshot),
    path.join(checkout, '.device-runs', snapshot),
  );
  expect(
    run(
      `assert.match(findSnapshot('${deviceHost}'), /\\.device-runs/); assertBuildPreservesSnapshots();`,
    ).status,
  ).toBe(0);
  privateStateRoot(state, checkout, { create: true });
  fs.writeFileSync(path.join(state, snapshot), 'another synthetic snapshot');
  const result = run(`findSnapshot('${deviceHost}')`);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Multiple registry snapshots');
  expect(result.stderr).not.toContain(sentinel);
  expect(fs.readFileSync(path.join(checkout, '.device-runs', snapshot), 'utf8')).toBe(sentinel);
  expect(fs.readFileSync(path.join(state, snapshot), 'utf8')).toBe('another synthetic snapshot');
});

it.each([
  ['a scalar', 'invalid'],
  ['a null registry', null],
  ['an array registry', []],
  ['an array section', { Test: [] }],
  ['a null section', { Test: null }],
  ['a scalar section', { Test: 'invalid' }],
])('rejects malformed initial registry values with %s before writing', async (_label, values) => {
  privateStateRoot(state, checkout, { create: true });
  vi.stubEnv('RTA_STATE_ROOT', state);
  driver.read.mockResolvedValue({ values });
  await expect(snapshotRegistry()).rejects.toThrow('Invalid registry data for snapshot.');
  expect(() => writeSnapshotFile(values)).toThrow('Invalid registry data for snapshot.');
  expect(fs.readdirSync(state)).toEqual([]);
  expect(driver.write).not.toHaveBeenCalled();
  expect(driver.delete).not.toHaveBeenCalled();
  expect(driver.relaunch).not.toHaveBeenCalled();
});

it('snapshots an empty registry under the private state root', async () => {
  privateStateRoot(state, checkout, { create: true });
  vi.stubEnv('RTA_STATE_ROOT', state);
  driver.read.mockResolvedValue({ values: {} });
  await expect(snapshotRegistry()).resolves.toEqual({});
  expect(readSnapshotFile()?.values).toEqual({});
  expect(driver.write).not.toHaveBeenCalled();
  expect(driver.delete).not.toHaveBeenCalled();
});

it('checks recovery ownership before takeover without touching the device or snapshot', () => {
  privateStateRoot(state, checkout, { create: true });
  vi.stubEnv('RTA_STATE_ROOT', state);
  expect(readStrandedSnapshot()).toBeNull();

  const file = writeSnapshotFile({});
  const liveSnapshot = fs.readFileSync(file, 'utf8');
  expect(() => readStrandedSnapshot()).toThrow(/STILL RUNNING/);
  expect(fs.readFileSync(file, 'utf8')).toBe(liveSnapshot);

  const exited = spawnSync(process.execPath, ['-e', '']);
  expect(exited.status).toBe(0);
  const stranded = { ...JSON.parse(liveSnapshot), ownerPid: exited.pid };
  const serialized = JSON.stringify(stranded);
  fs.writeFileSync(file, serialized);
  expect(readStrandedSnapshot()).toEqual({ ...stranded, file });
  expect(fs.readFileSync(file, 'utf8')).toBe(serialized);

  for (const operation of Object.values(driver)) expect(operation).not.toHaveBeenCalled();
});

it('keeps recovery evidence on failed verification and issues a receipt only after a verified read', async () => {
  privateStateRoot(state, checkout, { create: true });
  fs.mkdirSync(attempt, { recursive: true });
  vi.stubEnv('RTA_STATE_ROOT', state);
  vi.stubEnv('GITHUB_RUN_ID', identity.runId);
  vi.stubEnv('GITHUB_RUN_ATTEMPT', identity.attempt);
  vi.stubEnv('RTA_CI_RESTORE_ID', 'synthetic-receipt-id');
  const saved = {};
  const snapshot = writeSnapshotFile(saved);
  const receipt = path.join(attempt, 'restored');
  expect(() => writeSnapshotFile({ fixture: { token: sentinel } })).toThrow(/EEXIST/);
  expect(fs.statSync(snapshot).mode & 0o777).toBe(0o600);
  expect(readSnapshotFile()?.values).toEqual(saved);
  await expect(snapshotRegistry()).rejects.toThrow(/STILL RUNNING/);
  expect(driver.read).not.toHaveBeenCalled();
  driver.read
    .mockResolvedValueOnce({ values: saved })
    .mockRejectedValueOnce(new Error('read failed'));
  await expect(restoreRegistry(saved)).rejects.toThrow('read failed');
  expect(fs.existsSync(snapshot)).toBe(true);
  expect(fs.existsSync(receipt)).toBe(false);
  driver.read.mockResolvedValue({ values: saved });
  await restoreRegistry(saved);
  expect(fs.existsSync(snapshot)).toBe(false);
  expect(fs.readFileSync(receipt, 'utf8')).toBe('synthetic-receipt-id');
});

const workflow = parse(
  fs.readFileSync(path.join(repo, '.github/workflows/rta-functional-tests.yml'), 'utf8'),
);
const summaryScript = workflow.jobs.verdict.steps.find(
  (step) => step.name === 'Report the attempt verdict',
).run;

it('runs the workflow preflight shell against synthetic output and withholds private diagnostics', () => {
  const preflightScript = workflow.jobs.rta.steps.find(({ id }) => id === 'preflight').run;
  for (const dependency of [
    'scripts/lib/rta-ci.js',
    'scripts/lib/rta-execution.js',
    'scripts/lib/device-state-path.cjs',
    'scripts/lib/git-safe.cjs',
    'scripts/rta-selection.js',
    'tests/rta/areas.js',
    'tests/rta/lib/fixture-contract.js',
  ]) {
    const destination = path.join(checkout, dependency);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(repo, dependency), destination);
  }
  fs.writeFileSync(path.join(checkout, 'package.json'), JSON.stringify({ type: 'module' }));
  privateStateRoot(state, checkout, { create: true });
  fs.mkdirSync(attempt, { recursive: true, mode: 0o700 });
  const bin = path.join(temp, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, 'npm'),
    `#!/bin/bash
    printf '%s\\n' '{"checks":[{"check":"configuration","status":"pass"}]}'
    printf '%s\\n' '${sentinel}' >&2
  `,
    { mode: 0o700 },
  );
  const env = { ...checkoutEnvironment(), PATH: `${bin}:${process.env.PATH}` };
  const run = (inputs) =>
    spawnSync('bash', ['-e', '-o', 'pipefail', '-c', preflightScript], {
      cwd: checkout,
      env: { ...env, ...inputs },
      encoding: 'utf8',
    });
  const noFixture = run({});
  expect(noFixture.status).toBe(1);
  expect(fs.existsSync(path.join(attempt, 'preflight.json'))).toBe(false);
  const invalidReport = run(fixture);
  expect(invalidReport.status).toBe(1);
  expect(invalidReport.stderr).toContain('RTA CI refused the requested step.');
  expect(invalidReport.stderr).not.toContain(sentinel);
  expect(invalidReport.stdout).not.toContain(sentinel);
  expect(fs.existsSync(path.join(attempt, 'preflight.seconds'))).toBe(false);
  expect(JSON.parse(fs.readFileSync(path.join(attempt, 'preflight.json'), 'utf8'))).toEqual({
    checks: [{ check: 'configuration', status: 'pass' }],
  });
  expect(fs.readFileSync(path.join(attempt, 'preflight.log'), 'utf8').trim()).toBe(sentinel);
});

it.each([
  [
    { RTA_JOB: 'skipped', RELEVANT: 'false', PATH_CHECK: 'success' },
    'not-run (could not read the run history)',
    1,
  ],
  [{ RTA_JOB: 'skipped', BOT_PUSH: 'true' }, 'not-run (could not read the run history)', 1],
  [
    { RTA_JOB: 'skipped', BOT_PUSH: 'true', STUB_NODE: 'carried' },
    `passed, carried from ${'b'.repeat(40)} (run 777)`,
    0,
  ],
  [{ RTA_JOB: 'skipped', RELEVANT: 'false', PATH_CHECK: 'failure' }, 'unverified', 1],
  [
    {
      RTA_JOB: 'skipped',
      RELEVANT: 'false',
      PATH_CHECK: 'success',
      GITHUB_EVENT_NAME: 'workflow_dispatch',
    },
    'unverified',
    1,
  ],
  [{ RTA_JOB: 'failure', PREFLIGHT: 'failure' }, 'preflight-failed', 1],
  [{ RTA_JOB: 'failure', PROOF: 'suite-failed' }, 'suite-failed', 1],
  [{ RTA_JOB: 'failure', PROOF: 'timed-out' }, 'timed-out', 1],
  [{ RTA_JOB: 'failure', PROOF: 'interrupted' }, 'interrupted', 1],
  [{ RTA_JOB: 'failure', PROOF: 'restore-failed' }, 'restore-failed', 1],
  [{ RTA_JOB: 'cancelled', PROOF: 'passed' }, 'unverified', 1],
  [{ RTA_JOB: 'success', PROOF: sentinel }, 'unverified', 1],
  [{ RTA_JOB: 'success', PROOF: 'passed' }, 'passed', 0],
])('summarizes the actual workflow verdict for %o', (changes, verdict, code) => {
  const { STUB_NODE, ...extra } = changes;
  let stubPath = process.env.PATH;
  if (STUB_NODE) {
    const bin = path.join(temp, 'stub-bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, 'node'), `#!/bin/sh\necho "carried ${'b'.repeat(40)} 777"\n`, {
      mode: 0o755,
    });
    stubPath = `${bin}:${stubPath}`;
  }
  const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', summaryScript], {
    cwd: repo,
    env: {
      PATH: stubPath,
      GITHUB_STEP_SUMMARY: file,
      GITHUB_EVENT_NAME: 'push',
      GITHUB_SHA: identity.commit,
      GITHUB_RUN_ID: identity.runId,
      GITHUB_RUN_ATTEMPT: identity.attempt,
      ...extra,
    },
    encoding: 'utf8',
  });
  expect(result.stderr).toBe('');
  expect(result.status).toBe(code);
  const summary = fs.readFileSync(file, 'utf8');
  expect(summary).toContain(`RTA: ${verdict} (commit ${identity.commit}, run 999, attempt 2)`);
  expect(summary).not.toContain(sentinel);
  expect(result.stdout).not.toContain(sentinel);
});

const seedText = () =>
  [
    '# Fixture values for the run',
    '# Written by the test server',
    ...FIXTURE_ENV_KEYS.map(
      (key) => `${key}='${key === 'RTA_SERVER_PASS' ? sentinel : 'v-' + key}'`,
    ),
    '',
  ].join('\n');
const seedValues = () =>
  Object.fromEntries(
    FIXTURE_ENV_KEYS.map((key) => [
      key,
      key === 'RTA_SERVER_PASS'
        ? sentinel
        : key === 'RTA_SERVER_URL'
          ? 'http://x.example.test'
          : `v-${key}`,
    ]),
  );
const seedWithUrl = () =>
  seedText().replace("RTA_SERVER_URL='v-RTA_SERVER_URL'", "RTA_SERVER_URL='http://x.example.test'");

it('parses a seed-shaped fixture env into its values', () => {
  const { values, ignored } = parseFixtureEnv(seedWithUrl());
  expect(values).toEqual(seedValues());
  expect(Object.keys(values)).toHaveLength(FIXTURE_ENV_KEYS.length);
  expect(ignored).toEqual([]);
});

it('refuses malformed fixture env lines without echoing a value', () => {
  const base = seedWithUrl();
  const bad = [
    `${base}RTA_EXTRA=${sentinel}\n`,
    `${base}RTA_EXTRA='${sentinel}\n${sentinel}'\n`,
    `${base}RTA_EXTRA='x'$(echo ${sentinel})\n`,
    `${base}RTA_SERVER_PASS='${sentinel}'\n`,
    `${base}RTA_EXTRA='a\r${sentinel}'\n`,
    `${base}RTA_EXTRA='a'${sentinel}'\n`,
  ];
  for (const input of bad) {
    let message = '';
    try {
      parseFixtureEnv(input);
    } catch (error) {
      message = error.message;
    }
    expect(message).not.toBe('');
    expect(message).not.toContain(sentinel);
  }
});

it('sends fixture keys outside the allowlist to ignored', () => {
  const { values, ignored } = parseFixtureEnv(
    `${seedWithUrl()}RTA_NO_DEPLOY='1'\nRTA_CI_REPORT='/x'\n`,
  );
  expect(ignored).toEqual(['RTA_NO_DEPLOY', 'RTA_CI_REPORT']);
  expect(values).not.toHaveProperty('RTA_NO_DEPLOY');
  expect(values).not.toHaveProperty('RTA_CI_REPORT');
});

it('refuses a fixture env with no password', () => {
  const text = seedWithUrl()
    .split('\n')
    .filter((line) => !line.startsWith('RTA_SERVER_PASS'))
    .join('\n');
  expect(() => parseFixtureEnv(text)).toThrow();
});

it('load-env writes the values to GITHUB_ENV and masks both passwords', () => {
  const file = path.join(temp, 'github-env');
  const result = spawnSync(process.execPath, ['scripts/lib/rta-ci.js', 'load-env'], {
    cwd: repo,
    env: { PATH: process.env.PATH, GITHUB_ENV: file },
    input: seedWithUrl(),
    encoding: 'utf8',
  });
  expect(result.status).toBe(0);
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  expect(lines).toHaveLength(FIXTURE_ENV_KEYS.length);
  expect(lines).toContain('RTA_SERVER_URL=http://x.example.test');
  expect(result.stdout.startsWith(`::add-mask::${sentinel}\n`)).toBe(true);
  expect(result.stdout).toContain('::add-mask::v-RTA_SCREENSHOT_PASS\n');
  expect(result.stdout.split('v-RTA_SCREENSHOT_PASS')).toHaveLength(2);
  expect(result.stdout.split(sentinel)).toHaveLength(2);
  expect(result.stderr).not.toContain(sentinel);
});

it('keeps the device-control stop and prints its cause in the job summary', () => {
  // The shape rta-run.js writes when the Roku refuses remote keys, before any spec ran.
  const report = formatCiReport(
    identity,
    {
      verdict: 'suite-failed',
      coverage: null,
      restored: true,
      lockReleased: true,
      elapsedMs: { setup: 1200, suite: 0, restore: 0 },
      failures: {
        stoppedEarly: 'device-control',
        notRun: 3,
        specs: [],
        cases: [],
        missingRequired: [],
      },
    },
    { names },
  );
  expect(report.failures.stoppedEarly).toBe('device-control');
  expect(report.failures.notRun).toBe(3);
  writeCiReport(file, report);
  expect(readCiVerdict(file, identity, { names })).toBe('suite-failed');
  const summary = formatCiSummary(report);
  expect(summary).toContain(
    'Stopped early: the Roku refused remote keys (ECP keypress answered 4xx); the usual cause is Control by mobile apps, so set Settings > System > Advanced system settings > Control by mobile apps to Enabled.',
  );
});

const MIN = 60 * 1000;
const NIGHT_TZ = 'America/New_York';

it.each([
  ['a winter date', '2027-01-15T05:40:00Z', '2027-01-15T07:55:00Z'],
  ['a summer date', '2027-07-15T04:40:00Z', '2027-07-15T06:55:00Z'],
  ['the spring-forward night', '2027-03-14T05:40:00Z', '2027-03-14T06:55:00Z'],
  ['the fall-back night', '2027-11-07T04:40:00Z', '2027-11-07T07:55:00Z'],
])('nightlyStop() finds 02:55 Eastern on %s', (_name, start, stop) => {
  expect(new Date(nightlyStop(Date.parse(start), '02:55', NIGHT_TZ)).toISOString()).toBe(
    new Date(stop).toISOString(),
  );
});

const nightStart = Date.parse('2027-01-15T05:40:00Z'); // 00:40 EST
const nightly = (nowMs, needMs = 100 * MIN, night = true, jobStartedMs = nightStart) =>
  jobWindow({
    night,
    jobStartedMs,
    nowMs,
    endTime: '02:55',
    timeZone: NIGHT_TZ,
    needMs,
  });

it('jobWindow() ignores the night when not nightly', () => {
  const now = nightStart + 5 * MIN;
  expect(nightly(now, 100 * MIN, false)).toEqual({
    endBy: nightStart + CI_JOB_MS,
    late: false,
  });
  expect(nightly(Date.parse('2027-01-15T07:50:00Z'), 100 * MIN, false).late).toBe(false);
});

it('jobWindow() ends an on-time night at the nightly stop', () => {
  expect(nightly(nightStart + MIN)).toEqual({
    endBy: Date.parse('2027-01-15T07:55:00Z'),
    late: false,
  });
});

it('jobWindow() is late from 01:16 and on time at 01:15', () => {
  expect(nightly(Date.parse('2027-01-15T06:16:00Z')).late).toBe(true);
  expect(nightly(Date.parse('2027-01-15T06:15:00Z')).late).toBe(false);
});

it('jobWindow() is late after a long queue', () => {
  expect(nightly(Date.parse('2027-01-15T07:00:00Z')).late).toBe(true);
});

it('keeps the reserve inside the job limit', () => {
  expect(CI_RESERVE_MS).toBeLessThan(CI_JOB_MS);
});

const windowCli = (env) => {
  const githubEnv = path.join(temp, 'window-github-env');
  const result = spawnSync(process.execPath, ['scripts/lib/rta-ci.js', 'window', '--need', '100'], {
    cwd: repo,
    env: {
      PATH: process.env.PATH,
      GITHUB_ENV: githubEnv,
      RTA_NIGHT: 'true',
      RTA_NIGHTLY_END: '02:55',
      RTA_NIGHTLY_TZ: NIGHT_TZ,
      ...env,
    },
    encoding: 'utf8',
  });
  return { result, githubEnv };
};

it('the window command refuses a late night and writes nothing', () => {
  const { result, githubEnv } = windowCli({
    RTA_CI_JOB_STARTED: String(Date.parse('2027-01-15T07:00:00Z') / 1000),
    RTA_CI_NOW: String(Date.parse('2027-01-15T07:00:00Z') / 1000),
  });
  expect(result.status).toBe(1);
  expect(result.stdout).toContain('::warning::');
  expect(fs.existsSync(githubEnv)).toBe(false);
});

it('the window command writes one end time for an on-time night', () => {
  const started = Date.parse('2027-01-15T05:40:00Z') / 1000;
  const { result, githubEnv } = windowCli({
    RTA_CI_JOB_STARTED: String(started),
    RTA_CI_NOW: String(started + 60),
  });
  expect(result.status).toBe(0);
  expect(fs.readFileSync(githubEnv, 'utf8')).toBe(
    `RTA_CI_END_BY=${Date.parse('2027-01-15T07:55:00Z')}\n`,
  );
});

it('the window command exits 2 without a job start', () => {
  const { result } = windowCli({});
  expect(result.status).toBe(2);
});

it.each([[undefined], [''], ['TRUE'], ['1'], ['schedule']])(
  'the window command exits 2 when RTA_NIGHT is %o',
  (night) => {
    const started = String(Date.parse('2027-01-15T05:40:00Z') / 1000);
    const { result, githubEnv } = windowCli({
      RTA_CI_JOB_STARTED: started,
      RTA_CI_NOW: started,
      RTA_NIGHT: night,
    });
    expect(result.status).toBe(2);
    expect(fs.existsSync(githubEnv)).toBe(false);
  },
);

it('the window command does not hold a run that is not nightly to the night', () => {
  const started = String(Date.parse('2027-01-15T07:00:00Z') / 1000);
  const { result } = windowCli({
    RTA_CI_JOB_STARTED: started,
    RTA_CI_NOW: started,
    RTA_NIGHT: 'false',
  });
  expect(result.status).toBe(0);
});

const jobMinutes = (job) => workflow.jobs[job]['timeout-minutes'];

/** The home-server timer's `OnCalendar=` start, which dispatches the nightly. */
const timerCalendar = () => {
  const text = fs.readFileSync(path.join(repo, 'scripts/ci/systemd/rta-nightly.timer'), 'utf8');
  const [, time, zone] = /^OnCalendar=\*-\*-\* (\d\d:\d\d) (\S+)$/m.exec(text);
  return { time, zone };
};

const workflowText = fs.readFileSync(
  path.join(repo, '.github/workflows/rta-functional-tests.yml'),
  'utf8',
);
const NIGHT_FLAG = 'needs.check-skip.outputs.night';

it('decides the nightly once, and run-name repeats the same condition', () => {
  const output = workflow.jobs['check-skip'].outputs.night;
  const condition = /^\$\{\{ (.+) \}\}$/.exec(output)[1];
  expect(condition).toContain('inputs.nightly');
  expect(condition).toContain("github.ref == 'refs/heads/main'");
  expect(workflow['run-name']).toContain(`(${condition}) && 'RTA nightly'`);
});

it('reads the nightly flag everywhere the night matters', () => {
  expect(workflow.jobs.sweep.needs).toContain('check-skip');
  expect(workflow.jobs.sweep.if).toContain(`${NIGHT_FLAG} == 'true'`);
  for (const job of ['rta', 'sweep']) {
    const step = workflow.jobs[job].steps.find(({ id }) => id === 'window');
    expect(step.env?.RTA_NIGHT, job).toBe(`\${{ ${NIGHT_FLAG} }}`);
  }
  const verdictStep = workflow.jobs.verdict.steps.find(
    (step) => step.name === 'Report the attempt verdict',
  );
  expect(verdictStep.env.NIGHT).toBe(`\${{ ${NIGHT_FLAG} }}`);
  expect(workflowText).not.toContain("github.event_name == 'schedule'");
  expect(summaryScript).not.toContain('GITHUB_EVENT_NAME" == schedule');
});

it('pins the job limits and the zone to the workflow', () => {
  expect(CI_JOB_MS).toBe(jobMinutes('rta') * MIN);
  const need = workflow.jobs.sweep.steps
    .find(({ id }) => id === 'window')
    .run.match(/--need (\d+)/)[1];
  expect(Number(need) * MIN).toBe(jobMinutes('sweep') * MIN);
  expect(timerCalendar().zone).toBe(workflow.env.RTA_NIGHTLY_TZ);
  expect(workflow.on.schedule).toBeUndefined();
  // One copy of the night for every job: a job-level copy could drift from it.
  for (const [name, job] of Object.entries(workflow.jobs)) {
    expect(job.env?.RTA_NIGHTLY_END, name).toBeUndefined();
    expect(job.env?.RTA_NIGHTLY_TZ, name).toBeUndefined();
  }
});

it('reports a late night as the verdict', () => {
  const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', summaryScript], {
    cwd: repo,
    env: {
      PATH: process.env.PATH,
      GITHUB_STEP_SUMMARY: file,
      GITHUB_EVENT_NAME: 'workflow_dispatch',
      NIGHT: 'true',
      GITHUB_SHA: identity.commit,
      GITHUB_RUN_ID: identity.runId,
      GITHUB_RUN_ATTEMPT: identity.attempt,
      RTA_JOB: 'failure',
      WINDOW: 'failure',
      SWEEP: 'skipped',
    },
    encoding: 'utf8',
  });
  expect(result.status).toBe(1);
  const summary = fs.readFileSync(file, 'utf8');
  expect(summary).toContain('RTA: late (commit');
  expect(summary).toContain('Sweep: skipped');
});

it('reports a sweep that found too little time as late', () => {
  const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', summaryScript], {
    cwd: repo,
    env: {
      PATH: process.env.PATH,
      GITHUB_STEP_SUMMARY: file,
      GITHUB_EVENT_NAME: 'workflow_dispatch',
      NIGHT: 'true',
      GITHUB_SHA: identity.commit,
      GITHUB_RUN_ID: identity.runId,
      GITHUB_RUN_ATTEMPT: identity.attempt,
      RTA_JOB: 'success',
      PROOF: 'passed',
      WINDOW: 'success',
      SWEEP: 'failure',
      SWEEP_WINDOW: 'failure',
    },
    encoding: 'utf8',
  });
  expect(result.status).toBe(0);
  const summary = fs.readFileSync(file, 'utf8');
  expect(summary).toContain('RTA: passed (commit');
  expect(summary).toContain('Sweep: late');
});

it('prints no sweep line for a run that is not nightly', () => {
  const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', summaryScript], {
    cwd: repo,
    env: {
      PATH: process.env.PATH,
      GITHUB_STEP_SUMMARY: file,
      GITHUB_EVENT_NAME: 'workflow_dispatch',
      NIGHT: 'false',
      GITHUB_SHA: identity.commit,
      GITHUB_RUN_ID: identity.runId,
      GITHUB_RUN_ATTEMPT: identity.attempt,
      RTA_JOB: 'success',
      PROOF: 'passed',
      WINDOW: 'success',
      SWEEP: 'skipped',
    },
    encoding: 'utf8',
  });
  expect(result.status).toBe(0);
  const summary = fs.readFileSync(file, 'utf8');
  expect(summary).toContain('RTA: passed (commit');
  expect(summary).not.toContain('Sweep:');
});

it('keeps a canceled night off the device', () => {
  const { if: condition } = workflow.jobs.sweep;
  expect(condition).toContain('!cancelled()');
  expect(condition).not.toContain('always()');
});

it('stops the test server only when its start was not skipped', () => {
  const stop = workflow.jobs.rta.steps.find(({ name }) => name === 'Stop the test server');
  expect(stop.if).toContain('steps.server.outcome');
});

it('seals the private logs after the proof without letting either step fail the job', () => {
  const { steps } = workflow.jobs.rta;
  const proof = steps.findIndex(({ id }) => id === 'proof');
  const seal = steps.findIndex(({ id }) => id === 'seal');
  const upload = steps.findIndex(({ name }) => name === 'Upload the sealed logs');
  expect(proof).toBeGreaterThan(-1);
  expect(seal).toBeGreaterThan(-1);
  expect(upload).toBeGreaterThan(-1);
  expect(seal).toBeGreaterThan(proof);
  expect(upload).toBeGreaterThan(seal);
  for (const index of [seal, upload]) expect(steps[index]['continue-on-error']).toBe(true);
  expect(steps[upload].if).toContain("steps.seal.outcome == 'success'");
});
