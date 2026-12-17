/**
 * Vitest setupFiles: runs in EACH test worker before the specs. Configures the
 * RTA client singletons from .env (the device host/password). globalSetup runs
 * in the main process, so the worker needs its own env setup to talk to the device.
 *
 * It also times the clients and records, per test and per file, how the time splits by
 * step category (see [`step-timing.js`](../lib/step-timing.js)).
 */
import path from 'node:path';
import { afterAll, afterEach, beforeEach, expect } from 'vitest';
import { ecp, odc } from 'roku-test-automation';
import { setupRtaEnv } from '../lib/driver.js';
import {
  diffSnapshot,
  instrumentClient,
  setLaunchRecorder,
  stepClock,
} from '../lib/step-timing.js';
import { invalidateLaunch } from '../lib/launch.js';
import { recordTiming } from '../../../scripts/run-record.js';

setupRtaEnv();
instrumentClient(odc, 'odc');
instrumentClient(ecp, 'ecp');
setLaunchRecorder((entry) => {
  const state = expect.getState();
  recordTiming({
    kind: 'launch',
    file: path.relative(process.cwd(), state.testPath ?? ''),
    name: state.currentTestName ?? null,
    ...entry,
  });
});

const fileStart = stepClock.snapshot();
let testStart = stepClock.snapshot();

function record(scope, name, since) {
  try {
    const diff = diffSnapshot(stepClock.snapshot(), since);
    const file = path.relative(process.cwd(), expect.getState().testPath ?? '');
    recordTiming({
      kind: 'steps',
      scope,
      file,
      name: scope === 'file' ? file : name,
      steps: diff.ms,
      calls: diff.calls,
      sites: diff.sites,
    });
  } catch (err) {
    console.warn(`[rta] step timing: ${err?.message ?? err}`);
  }
}

beforeEach(() => {
  testStart = stepClock.snapshot();
});
afterEach((context) => {
  record('test', expect.getState().currentTestName, testStart);
  if (context?.task?.result?.state === 'fail') invalidateLaunch('the previous test failed');
});
afterAll(() => record('file', '', fileStart));
