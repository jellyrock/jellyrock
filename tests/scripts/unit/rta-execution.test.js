import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';
import { startVitest } from 'vitest/node';
import TimingReporter from '../../rta/setup/timing-reporter.js';
import { readTimings } from '../../../scripts/run-record.js';
import {
  assessExecution,
  executionArgs,
  TIMING_REPORTER,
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

it.each([{ exitCode: 7 }, { exitCode: 130, interrupting: true }, { exitCode: 1 }, { watch: true }])(
  'preserves the existing outcome path for %o',
  (options) => {
    expect(assess([], options)).toEqual({ exitCode: options.exitCode ?? 0 });
  },
);

it('keeps custom reporters and only appends the missing timing reporter for one-shot runs', () => {
  expect(executionArgs(['--reporter', 'dot'], false)).toEqual([
    '--reporter',
    'dot',
    '--reporter',
    TIMING_REPORTER,
  ]);
  expect(executionArgs(['--reporters=json', file], false)).toEqual([
    '--reporters=json',
    file,
    '--reporter',
    TIMING_REPORTER,
  ]);
  expect(executionArgs(['--reporter', TIMING_REPORTER.slice(2)], false)).toEqual([
    '--reporter',
    TIMING_REPORTER.slice(2),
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
      reporters: [new TimingReporter()],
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
