import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { startVitest } from 'vitest/node';
import RunRecordReporter from '../../rta/setup/run-record-reporter.js';
import { readTimings } from '../../../scripts/run-record.js';
import {
  assessExecution,
  buildStepsBeforeDeploy,
  executionArgs,
  printsSkipNotes,
  specTimes,
  summarizeFailure,
  RUN_RECORD_REPORTER,
} from '../../../scripts/lib/rta-execution.js';

const file = 'tests/rta/specs/example.spec.js';
const report = (counts = {}, extra = {}) => ({
  kind: 'execution',
  id: 'current',
  reason: 'passed',
  specs: [
    {
      path: file,
      counts: { passed: 1, skipped: 1, failed: 0, pending: 0, ...counts },
      notes: ['server has no Live TV guide programs'],
    },
  ],
  ...extra,
});
const assess = (records, options = {}) =>
  assessExecution(records, { id: 'current', exitCode: 0, ...options });

it('accepts mixed skips and real passes', () => {
  expect(assess([report()], { selected: [file] })).toMatchObject({ exitCode: 0 });
});

it('marks a completed run with only skipped cases as blocked', () => {
  expect(assess([report({ passed: 0 })])).toMatchObject({ outcome: 'blocked', exitCode: 1 });
});

it.each(
  [
    [],
    [report({}, { id: 'stale' })],
    [report({ skipped: '1' })],
    [report({ passed: 0, skipped: 0 })],
    [report({ pending: 1 })],
    [report({ failed: 1 })],
    [report({}, { reason: 'interrupted' })],
    [report({}, { reason: 'failed' })],
    [report(), report()],
  ].map((records) => [records]),
)('rejects an untrustworthy terminal result %#', (records) => {
  expect(assess(records)).toMatchObject({ outcome: 'crashed', exitCode: 1 });
});

it('rejects a mismatch between selected and executed files', () => {
  expect(assess([report()], { selected: [file, 'tests/rta/specs/other.spec.js'] })).toMatchObject({
    outcome: 'crashed',
    exitCode: 1,
  });
});

const optIn = 'tests/rta/specs/opt-in.spec.js';
const ci = { expectedSpecs: [file, optIn], requiredCases: { [file]: ['required'] } };
const result = (name, state, spec = file) => ({ kind: 'test', file: spec, name, state });
const terminal = (passed = 2, skipped = 0) => {
  const execution = report({ passed, skipped });
  execution.specs.push({
    path: optIn,
    counts: { passed: 0, skipped: 1, failed: 0, pending: 0 },
    notes: [],
  });
  return execution;
};
const ordinary = result('ordinary', 'passed');
const required = result('required', 'passed');
const optional = result('opt-in case', 'skipped', optIn);

it('proves the full inventory, including a module whose opt-in case skips', () => {
  expect(assess([ordinary, required, optional, terminal()], { ci })).toMatchObject({
    exitCode: 0,
    coverage: { specs: 2, passed: 2, skipped: 1, required: 1, requiredPassed: 1 },
  });
});

it.each([
  ['missing required case', [ordinary, optional, terminal(1)]],
  ['duplicate required case', [required, required, optional, terminal()]],
  [
    'ordinary case passes while required case skips',
    [ordinary, { ...required, state: 'skipped' }, optional, terminal(1, 1)],
  ],
  ['inconsistent case counts', [ordinary, required, optional, terminal(1, 1)]],
  ['missing opt-in module', [ordinary, required, report({ passed: 2, skipped: 0 })]],
  ['missing terminal report', [ordinary, required, optional]],
  ['stale terminal report', [ordinary, required, optional, { ...terminal(), id: 'stale' }]],
  [
    'mixed terminal reports',
    [ordinary, required, optional, terminal(), { ...terminal(), id: 'stale' }],
  ],
  ['duplicate terminal report', [ordinary, required, optional, terminal(), terminal()]],
])('rejects CI evidence: %s', (_label, records) => {
  expect(assess(records, { ci })).toMatchObject({ exitCode: 1, outcome: 'crashed' });
});

it.each([{ exitCode: 7 }, { exitCode: 130, interrupting: true }, { exitCode: 1 }, { watch: true }])(
  'preserves the existing outcome path for %o',
  (options) => {
    expect(assess([], options)).toEqual({ exitCode: options.exitCode ?? 0 });
  },
);

it('keeps custom reporters and only appends the missing run-record reporter for one-shot runs', () => {
  expect(executionArgs(['--reporter', 'dot'], false)).toEqual([
    '--reporter',
    'dot',
    '--reporter',
    RUN_RECORD_REPORTER,
  ]);
  expect(executionArgs(['--reporters=json', file], false)).toEqual([
    '--reporters=json',
    file,
    '--reporter',
    RUN_RECORD_REPORTER,
  ]);
  expect(executionArgs(['--reporter', RUN_RECORD_REPORTER.slice(2)], false)).toEqual([
    '--reporter',
    RUN_RECORD_REPORTER.slice(2),
  ]);
  expect(executionArgs(['--reporter=dot'], true)).toEqual(['--reporter=dot']);
  expect(executionArgs([file], false)).toEqual([file]);
});

it.each([false, true])('reads Vitest runtime skips with mixed=%s', async (mixed) => {
  const root = mkdtempSync(path.join(tmpdir(), 'rta-execution-'));
  vi.stubEnv('RTA_RECORD_DIR', root);
  vi.stubEnv('RTA_EXECUTION_ID', 'current');
  const spec = path.join(root, 'offline.test.mjs');
  const vitest = fileURLToPath(import.meta.resolve('vitest'));
  writeFileSync(
    spec,
    `
    import { test, expect } from ${JSON.stringify(vitest)};
    test('skips at runtime', (ctx) => ctx.skip('server has no Live TV guide programs'));
    ${mixed ? "test('runs', () => expect(1).toBe(1));" : ''}
  `,
  );
  let runner;
  try {
    runner = await startVitest('test', [], {
      root,
      config: false,
      watch: false,
      reporters: [new RunRecordReporter()],
    });
    expect(runner.state.getUnhandledErrors()).toEqual([]);
    const records = readTimings(path.join(root, 'timings.jsonl'));
    const execution = records.filter((entry) => entry.kind === 'execution');
    expect(execution).toHaveLength(1);
    expect(execution[0]).toMatchObject({
      reason: 'passed',
      specs: [
        {
          counts: { passed: Number(mixed), skipped: 1, pending: 0, failed: 0 },
          notes: ['server has no Live TV guide programs'],
        },
      ],
    });
    expect(assess(records).exitCode).toBe(mixed ? 0 : 1);
  } finally {
    await runner?.close();
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  }
});

it('gets case records for a module containing only declared skips', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'rta-opt-in-'));
  vi.stubEnv('RTA_RECORD_DIR', root);
  vi.stubEnv('RTA_EXECUTION_ID', 'current');
  const vitest = fileURLToPath(import.meta.resolve('vitest'));
  const cases = {
    'required.test.mjs': "test('required case', () => {});",
    'opt-in.test.mjs': "test.skip('opt-in case', () => {});",
  };
  for (const [file, body] of Object.entries(cases)) {
    writeFileSync(
      path.join(root, file),
      `import { test } from ${JSON.stringify(vitest)};\n${body}`,
    );
  }
  let runner;
  try {
    runner = await startVitest('test', [], {
      root,
      config: false,
      watch: false,
      reporters: [new RunRecordReporter()],
    });
    const records = readTimings(path.join(root, 'timings.jsonl'));
    // The real runner sets Vitest's cwd to its configured root.
    for (const record of records.filter(({ kind }) => kind === 'test')) {
      record.file = path.relative(root, path.resolve(record.file));
    }
    expect(
      assess(records, {
        ci: {
          expectedSpecs: Object.keys(cases),
          requiredCases: { 'required.test.mjs': ['required case'] },
        },
      }),
    ).toMatchObject({ exitCode: 0, coverage: { specs: 2, passed: 1, skipped: 1 } });
  } finally {
    await runner?.close();
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  }
});

it("specTimes() takes each spec's time and case counts from the run's records", () => {
  const a = 'tests/rta/specs/a.spec.js';
  const b = 'tests/rta/specs/b.spec.js';
  const c = 'tests/rta/specs/c.spec.js';
  const d = 'tests/rta/specs/d.spec.js';
  const e = 'tests/rta/specs/e.spec.js';
  const records = [
    { kind: 'file', name: b, ms: 50, state: 'failed' },
    { kind: 'test', file: b, name: 'x', ms: 1, state: 'failed' },
    { kind: 'file', name: a, ms: 120, state: 'passed' },
    { kind: 'test', file: a, name: 'x', ms: 1, state: 'passed' },
    { kind: 'test', file: a, name: 'y', ms: 1, state: 'skipped' },
    { kind: 'file', name: 'tests/rta/specs/other.spec.js', ms: 9, state: 'passed' },
    { kind: 'file', name: c, ms: 1, state: 'passed' },
    { kind: 'file', name: c, ms: 2, state: 'passed' },
    null,
    { kind: 'file', name: d, ms: 'x', state: 'passed' },
  ];
  expect(specTimes(records, [a, b, c, d, e])).toEqual([
    { path: a, ms: 120, passed: 1, failed: 0, skipped: 1, pending: 0 },
    { path: b, ms: 50, passed: 0, failed: 1, skipped: 0, pending: 0 },
  ]);
});

it('summarizes a red run from the per-file and per-case records', () => {
  const other = 'tests/rta/specs/other.spec.js';
  const broken = 'tests/rta/specs/broken.spec.js';
  const never = 'tests/rta/specs/never.spec.js';
  const test = (name, state, spec = file) => ({ kind: 'test', file: spec, name, state });
  const summary = summarizeFailure(
    [
      { kind: 'file', name: file, state: 'failed' },
      test('required one', 'passed'),
      test('required two', 'failed'),
      test('a skip', 'skipped'),
      { kind: 'file', name: other, state: 'passed' },
      test('fine', 'passed', other),
      test('required elsewhere', 'passed', other),
      test('required elsewhere', 'passed', other),
      { kind: 'file', name: broken, state: 'failed' },
      test('ignored', 'passed', 'tests/rta/specs/unexpected.spec.js'),
      { kind: 'execution', id: 'current' },
    ],
    {
      expectedSpecs: [file, other, broken, never],
      requiredCases: {
        [file]: ['required one', 'required two'],
        [other]: ['required elsewhere'],
        [never]: ['never ran'],
      },
      stoppedEarly: 'startup',
    },
  );
  expect(summary).toEqual({
    coverage: { specs: 3, passed: 4, skipped: 1, required: 4, requiredPassed: 1 },
    failures: {
      stoppedEarly: 'startup',
      notRun: 1,
      specs: [
        { path: file, passed: 1, failed: 1, skipped: 1, pending: 0 },
        { path: broken, passed: 0, failed: 0, skipped: 0, pending: 0 },
      ],
      cases: [{ spec: file, name: 'required two' }],
      missingRequired: [
        { spec: file, name: 'required two' },
        { spec: other, name: 'required elsewhere' },
        { spec: never, name: 'never ran' },
      ],
    },
  });
});

describe('buildStepsBeforeDeploy', () => {
  it('checks the install and builds before a local deploy', () => {
    expect(buildStepsBeforeDeploy({ ci: null, noDeploy: false })).toEqual([
      'check:install',
      'build',
    ]);
  });

  it('builds nothing in CI, which builds in its own step', () => {
    expect(buildStepsBeforeDeploy({ ci: {}, noDeploy: false })).toEqual([]);
  });

  it('builds nothing when the run deploys nothing', () => {
    expect(buildStepsBeforeDeploy({ ci: null, noDeploy: true })).toEqual([]);
  });
});

describe('printsSkipNotes', () => {
  it('prints for a probe with no Vitest arguments', () => {
    expect(printsSkipNotes({ affected: false, probe: true, passthrough: [] })).toBe(true);
  });

  it('prints for an affected run', () => {
    expect(printsSkipNotes({ affected: true, probe: false, passthrough: [] })).toBe(true);
  });

  it('prints for a filtered run', () => {
    expect(printsSkipNotes({ affected: false, probe: false, passthrough: ['-t', 'x'] })).toBe(true);
  });

  it('stays quiet for a full run', () => {
    expect(printsSkipNotes({ affected: false, probe: false, passthrough: [] })).toBe(false);
  });
});
