import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import RunRecordReporter from './run-record-reporter.js';
import { readTimings } from '../../../scripts/run-record.js';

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
  children: {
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
