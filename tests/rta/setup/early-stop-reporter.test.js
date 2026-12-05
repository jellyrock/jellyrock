import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFailures, rtaRunOutcome } from '../../../scripts/run-record.js';
import EarlyStopReporter, { earlyStopForInvocation } from './early-stop-reporter.js';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const answered = { 'device-id': 'synthetic' };
const tick = () => new Promise((resolve) => setImmediate(resolve));
const spec = (moduleId, state = 'failed') => ({ moduleId, state: () => state });

function testCase(state, moduleId = 'a', remainingCases = []) {
  return {
    result: () => ({ state }),
    module: {
      moduleId,
      children: { allTests: () => remainingCases.map((state) => ({ result: () => ({ state }) })) },
    },
  };
}

let recordDir;
let context;
let consoleLog;

beforeEach(() => {
  recordDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-early-stop-'));
  vi.stubEnv('RTA_RUNNER', '1');
  vi.stubEnv('RTA_EARLY_STOP', '1');
  vi.stubEnv('RTA_RECORD_DIR', recordDir);
  vi.stubEnv('ROKU_IP', 'synthetic.invalid');
  context = { cancelCurrentRun: vi.fn().mockResolvedValue(undefined) };
  consoleLog = vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(recordDir, { recursive: true, force: true });
});

function start(readDeviceInfo, modules = ['a', 'b', 'c', 'd']) {
  const reporter = new EarlyStopReporter({ readDeviceInfo });
  reporter.onInit(context);
  reporter.onTestRunStart(modules.map((id) => spec(id)));
  context.cancelCurrentRun.mockImplementation(async () => {
    reporter.onTestRunEnd([], [], 'interrupted');
  });
  return reporter;
}

const markers = () => readFailures(path.join(recordDir, 'failures.jsonl'));

describe('RTA early stop policy', () => {
  it('enables full runs only and is off without the runner opt-in', async () => {
    expect(earlyStopForInvocation(false, [])).toBe(true);
    expect(earlyStopForInvocation(true, [])).toBe(false);
    expect(earlyStopForInvocation(false, ['syncplay-menu'])).toBe(false);
    expect(earlyStopForInvocation(false, ['-t', 'menu'])).toBe(false);
    const read = vi.fn().mockResolvedValue(answered);
    for (const [runner, enabled] of [
      ['', '1'],
      ['1', '0'],
      ['1', ''],
    ]) {
      vi.stubEnv('RTA_RUNNER', runner);
      vi.stubEnv('RTA_EARLY_STOP', enabled);
      const reporter = start(read);
      for (const id of ['a', 'b', 'c']) await reporter.onTestModuleEnd(spec(id));
    }
    expect(read).not.toHaveBeenCalled();
    expect(context.cancelCurrentRun).not.toHaveBeenCalled();
  });

  it('counts distinct failed specs, ignores skips, and stops even when ECP answers', async () => {
    const read = vi.fn().mockResolvedValue(answered);
    const reporter = start(read, ['a', 'b', 'c', 'skip', 'd']);
    for (let i = 0; i < 4; i++) reporter.onTestCaseResult(testCase('failed'));
    await reporter.onTestModuleEnd(spec('a'));
    await reporter.onTestModuleEnd(spec('a'));
    reporter.onTestCaseResult(testCase('skipped', 'skip'));
    await reporter.onTestModuleEnd(spec('skip', 'skipped'));
    await reporter.onTestModuleEnd(spec('b'));
    expect(read).not.toHaveBeenCalled();
    await reporter.onTestModuleEnd(spec('c'));
    expect(read).toHaveBeenCalledTimes(1);
    expect(context.cancelCurrentRun).toHaveBeenCalledExactlyOnceWith('test-failure');
    expect(markers()).toMatchObject([
      { kind: 'rta-stopped-early', reason: 'startup', ecp: ['answered'] },
    ]);
    expect(consoleLog).toHaveBeenCalledWith(expect.stringContaining('ECP answered'));
  });

  it('does not apply the startup cutoff once a case passed', async () => {
    const read = vi.fn();
    const reporter = start(read);
    await reporter.onTestModuleEnd(spec('a'));
    await reporter.onTestModuleEnd(spec('b'));
    reporter.onTestCaseResult(testCase('passed', 'c'));
    await reporter.onTestModuleEnd(spec('c'));
    expect(read).not.toHaveBeenCalled();
    expect(context.cancelCurrentRun).not.toHaveBeenCalled();
  });

  it('drops a startup check if a case passes while ECP is pending', async () => {
    const reading = Promise.withResolvers();
    const reporter = start(() => reading.promise);
    await reporter.onTestModuleEnd(spec('a'));
    await reporter.onTestModuleEnd(spec('b'));
    const checking = reporter.onTestModuleEnd(spec('c'));
    reporter.onTestCaseResult(testCase('passed', 'd'));
    reading.resolve(answered);
    await checking;
    expect(markers()).toEqual([]);
    expect(context.cancelCurrentRun).not.toHaveBeenCalled();
  });

  it.each([
    [{}, answered, false],
    [{}, {}, true],
  ])('checks for two missed ECP readings after a pass (%j, %j)', async (first, second, stops) => {
    const read = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const reporter = start(read);
    reporter.onTestCaseResult(testCase('passed'));
    reporter.onTestCaseResult(testCase('failed'));
    reporter.onTestCaseResult(testCase('failed'));
    await tick();
    expect(read).toHaveBeenCalledTimes(2);
    expect(context.cancelCurrentRun).toHaveBeenCalledTimes(stops ? 1 : 0);
    expect(markers()).toMatchObject(
      stops ? [{ reason: 'device-loss', ecp: ['no-answer', 'no-answer'] }] : [],
    );
  });

  it('stays running on the first valid ECP response', async () => {
    const read = vi.fn().mockResolvedValue(answered);
    const reporter = start(read);
    reporter.onTestCaseResult(testCase('passed'));
    reporter.onTestCaseResult(testCase('failed'));
    await tick();
    expect(read).toHaveBeenCalledTimes(1);
    expect(context.cancelCurrentRun).not.toHaveBeenCalled();
  });

  it('bounds both unanswered requests before cancelling', async () => {
    vi.useFakeTimers();
    const read = vi.fn(() => new Promise(() => {}));
    const reporter = start(read);
    reporter.onTestCaseResult(testCase('passed'));
    reporter.onTestCaseResult(testCase('failed'));
    await vi.advanceTimersToNextTimerAsync();
    expect(read).toHaveBeenCalledTimes(2);
    expect(context.cancelCurrentRun).not.toHaveBeenCalled();
    await vi.advanceTimersToNextTimerAsync();
    expect(context.cancelCurrentRun).toHaveBeenCalledExactlyOnceWith('test-failure');
  });

  it.each(['new pass', 'run end', 'final module end'])(
    'discards a stale check after %s',
    async (event) => {
      const reading = Promise.withResolvers();
      const read = vi
        .fn()
        .mockRejectedValueOnce(new Error('synthetic loss'))
        .mockReturnValueOnce(reading.promise);
      const reporter = start(read, ['a', 'b']);
      reporter.onTestCaseResult(testCase('passed'));
      reporter.onTestCaseResult(testCase('failed'));
      await tick();
      expect(read).toHaveBeenCalledTimes(2);
      if (event === 'new pass') reporter.onTestCaseResult(testCase('passed', 'b'));
      if (event === 'run end') reporter.onTestRunEnd();
      if (event === 'final module end') {
        await reporter.onTestModuleEnd(spec('a'));
        await reporter.onTestModuleEnd(spec('b'));
      }
      reading.resolve({});
      await tick();
      expect(markers()).toEqual([]);
      expect(context.cancelCurrentRun).not.toHaveBeenCalled();
    },
  );

  it('leaves the natural verdict alone on the third failure when it is the last spec', async () => {
    const read = vi.fn();
    const reporter = start(read, ['a', 'b', 'c']);
    for (const id of ['a', 'b', 'c']) await reporter.onTestModuleEnd(spec(id));
    expect(read).not.toHaveBeenCalled();
    expect(context.cancelCurrentRun).not.toHaveBeenCalled();
  });

  it('does not probe after the final case of the final module', async () => {
    const read = vi.fn();
    const reporter = start(read, ['a']);
    reporter.onTestCaseResult(testCase('passed'));
    reporter.onTestCaseResult(testCase('failed'));
    await tick();
    expect(read).not.toHaveBeenCalled();
  });

  it('keeps the natural failed outcome if Vitest rejects cancellation', async () => {
    const reporter = start(() => Promise.resolve(answered));
    context.cancelCurrentRun.mockRejectedValue(new Error('synthetic cancellation rejection'));
    for (const id of ['a', 'b', 'c']) await reporter.onTestModuleEnd(spec(id));
    await tick();
    expect(markers()).toEqual([]);
    expect(rtaRunOutcome(1, false, markers())).toBe('failed');
  });

  it('keeps the natural failed outcome when the run finishes before cancellation takes effect', async () => {
    const cancellation = Promise.withResolvers();
    const reporter = start(() => Promise.resolve(answered));
    context.cancelCurrentRun.mockReturnValue(cancellation.promise);
    for (const id of ['a', 'b', 'c']) await reporter.onTestModuleEnd(spec(id));
    expect(markers()).toEqual([]);
    reporter.onTestRunEnd([], [], 'failed');
    cancellation.resolve();
    await tick();
    expect(rtaRunOutcome(1, false, markers())).toBe('failed');
  });
});

it('cancels the installed Vitest gracefully without losing failures or running the later file', () => {
  const reporterPath = fileURLToPath(new URL('./early-stop-reporter.js', import.meta.url));
  const vitestNode = path.join(repoRoot, 'node_modules/vitest/dist/node.js');
  const write = (name, text) => fs.writeFileSync(path.join(recordDir, name), text);
  write(
    'run.mjs',
    `
    import { BaseSequencer, startVitest } from ${JSON.stringify(vitestNode)};
    import Reporter from ${JSON.stringify(reporterPath)};
    class InOrder extends BaseSequencer {
      sort(files) { return [...files].sort((a, b) => a.moduleId.localeCompare(b.moduleId)); }
    }
    const vitest = await startVitest('test', [], {
      config: false, watch: false,
      globals: true, fileParallelism: false,
      sequence: { sequencer: InOrder },
      reporters: ['default', new Reporter({
        readDeviceInfo: () => new Promise((resolve) => setImmediate(() => resolve({ 'device-id': 'fake' }))),
      })],
      globalSetup: ['./global.mjs'],
    });
    await vitest?.close();
  `,
  );
  write('global.mjs', `export function teardown() { console.log('synthetic global cleanup'); }`);
  for (const name of ['a', 'b', 'c']) {
    write(
      `${name}.test.js`,
      `
      afterAll(() => console.log('synthetic ${name} cleanup'));
      it('fails in ${name}', () => { throw new Error('synthetic original ${name}'); });
    `,
    );
  }
  write('d.test.js', `it('unused', () => console.log('synthetic unused fixture ran'));`);
  const run = spawnSync(process.execPath, ['run.mjs'], {
    cwd: recordDir,
    env: process.env,
    encoding: 'utf8',
    timeout: 8000,
  });
  const output = run.stdout + run.stderr;
  expect(run.error).toBeUndefined();
  expect(run.status, output).toBe(1);
  expect(output).toContain('synthetic original c');
  expect(output).toContain('synthetic c cleanup');
  expect(output).toContain('synthetic global cleanup');
  expect(output).toContain('ECP answered');
  expect(output).not.toContain('synthetic unused fixture ran');
  expect(markers()).toMatchObject([{ kind: 'rta-stopped-early', reason: 'startup' }]);
});
