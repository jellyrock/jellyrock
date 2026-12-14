import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import RunRecordReporter from './run-record-reporter.js';
import { readFailures, readTimings } from '../../../scripts/run-record.js';

let dir;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-timing-'));
  vi.stubEnv('RTA_RECORD_DIR', dir);
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

const fakeModule = (overrides = {}) => ({
  moduleId: path.join(process.cwd(), 'tests/rta/specs/home.spec.js'),
  diagnostic: () => ({ duration: 1234.4 }),
  state: () => 'passed',
  errors: () => [],
  children: {
    allSuites: () => [],
    allTests: () => [
      {
        fullName: 'home > a',
        diagnostic: () => ({ duration: 10.6 }),
        result: () => ({ state: 'passed' }),
      },
      { fullName: 'home > b', diagnostic: () => undefined, result: () => ({ state: 'skipped' }) },
    ],
  },
  ...overrides,
});

describe('run-record reporter', () => {
  it('records case counts and de-duplicates audited skip notes', () => {
    vi.stubEnv('RTA_EXECUTION_ID', 'test-execution');
    const skip = (note) => ({ result: () => ({ state: 'skipped', note }) });
    const noCommandChannel =
      'the server has no command channel to this Roku (https without the companion plugin)';
    const noPushMenu =
      'the SyncPlay menu is not offered without a push channel (the icon is disabled)';
    new RunRecordReporter().onTestRunEnd(
      [
        fakeModule({
          children: {
            allTests: () => [
              skip(noCommandChannel),
              skip(noCommandChannel),
              skip(noPushMenu),
              skip(`${noCommandChannel}: https://example.invalid`),
              skip('unknown fixture at https://example.invalid'),
              { result: () => ({ state: 'passed' }) },
            ],
          },
        }),
      ],
      [],
      'passed',
    );
    expect(readTimings(path.join(dir, 'timings.jsonl'))).toEqual([
      {
        kind: 'execution',
        id: 'test-execution',
        reason: 'passed',
        specs: [
          {
            path: 'tests/rta/specs/home.spec.js',
            counts: { passed: 1, failed: 0, skipped: 5, pending: 0 },
            notes: ['runtime skip reason withheld', noPushMenu, noCommandChannel],
          },
        ],
      },
    ]);
  });

  it('records one file line and one line per test', () => {
    new RunRecordReporter().onTestModuleEnd(fakeModule());
    const read = readTimings(path.join(dir, 'timings.jsonl'));
    expect(read).toHaveLength(3);
    expect(read[0]).toEqual({
      kind: 'file',
      name: path.join('tests', 'rta', 'specs', 'home.spec.js'),
      ms: 1234,
      state: 'passed',
    });
    expect(read[1]).toMatchObject({ kind: 'test', file: read[0].name, name: 'home > a', ms: 11 });
    expect(read[2]).toMatchObject({ kind: 'test', ms: 0, state: 'skipped' });
  });

  const failedCase = (errors, fullName = 'grp > plain expect') => ({
    fullName,
    diagnostic: () => undefined,
    result: () => ({ state: 'failed', errors }),
  });
  const failures = () => readFailures(path.join(dir, 'failures.jsonl'));
  const moduleWith = (overrides) =>
    fakeModule({ children: { allSuites: () => [], allTests: () => [], ...overrides } });

  it('records a failed case', () => {
    new RunRecordReporter().onTestModuleEnd(
      moduleWith({
        allTests: () => [failedCase([{ name: 'AssertionError', message: 'expected 1 to be 2' }])],
      }),
    );
    expect(failures()).toEqual([
      expect.objectContaining({
        kind: 'test-failed',
        test: 'grp > plain expect',
        file: 'tests/rta/specs/home.spec.js',
        message: 'expected 1 to be 2',
        error: 'AssertionError',
      }),
    ]);
  });

  it('skips a failure a throw site recorded', () => {
    new RunRecordReporter().onTestModuleEnd(
      moduleWith({
        allTests: () => [
          failedCase([{ name: 'Error', message: 'x', rtaFailureKind: 'wait-for-timeout' }]),
        ],
      }),
    );
    expect(failures()).toEqual([]);
  });

  it('records a suite whose hook threw', () => {
    new RunRecordReporter().onTestModuleEnd(
      moduleWith({
        allSuites: () => [
          { fullName: 'hookgrp', errors: () => [{ name: 'Error', message: 'hook broke' }] },
        ],
        allTests: () => [
          {
            fullName: 'hookgrp > a',
            diagnostic: () => undefined,
            result: () => ({ state: 'skipped' }),
          },
        ],
      }),
    );
    expect(failures()).toEqual([
      expect.objectContaining({ kind: 'suite-failed', test: 'hookgrp', message: 'hook broke' }),
    ]);
  });

  it('records a spec file that failed to load', () => {
    new RunRecordReporter().onTestModuleEnd(
      fakeModule({
        errors: () => [{ name: 'Error', message: 'Cannot find module' }],
        children: { allSuites: () => [], allTests: () => [] },
      }),
    );
    const [record, ...rest] = failures();
    expect(rest).toEqual([]);
    expect(record).toMatchObject({ kind: 'suite-failed', message: 'Cannot find module' });
    expect(record.test).toBeUndefined();
  });

  it('writes nothing for a passing file', () => {
    new RunRecordReporter().onTestModuleEnd(fakeModule());
    expect(failures()).toEqual([]);
  });

  it('cuts a long message', () => {
    new RunRecordReporter().onTestModuleEnd(
      moduleWith({ allTests: () => [failedCase([{ name: 'Error', message: 'a'.repeat(600) }])] }),
    );
    expect(failures()[0].message).toBe(`${'a'.repeat(500)}…`);
  });

  it('keeps timing records when the failure write throws', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const module = fakeModule();
    module.children.allSuites = () => {
      throw new Error('boom');
    };
    expect(() => new RunRecordReporter().onTestModuleEnd(module)).not.toThrow();
    expect(readTimings(path.join(dir, 'timings.jsonl'))).toHaveLength(3);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('could not record failures'),
      expect.anything(),
    );
    warn.mockRestore();
  });

  it('records nothing and does not throw when the module cannot be read', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const reporter = new RunRecordReporter();
    expect(() =>
      reporter.onTestModuleEnd(
        fakeModule({
          diagnostic: () => {
            throw new Error('boom');
          },
        }),
      ),
    ).not.toThrow();
    expect(readTimings(path.join(dir, 'timings.jsonl'))).toEqual([]);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('[rta] run-record reporter:'),
      expect.anything(),
    );
    warn.mockRestore();
  });
});
