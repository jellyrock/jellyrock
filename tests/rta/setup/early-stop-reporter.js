import { fetchDeviceInfo } from '../../../scripts/device-lock.js';
import { FAILURE_KINDS, recordFailure } from '../../../scripts/run-record.js';
import { withTimeout } from '../lib/timeout.js';

const STARTUP_FAILED_SPECS = 3;
const ECP_TIMEOUT_MS = 5000;

export const earlyStopForInvocation = (watch, passthrough) => !watch && passthrough.length === 0;

export default class EarlyStopReporter {
  #remaining = new Set();
  #failedSpecs = 0;
  #passes = 0;
  #checking = false;
  #stopping = false;
  #interrupted = false;
  #lastCase;

  constructor({ readDeviceInfo = fetchDeviceInfo } = {}) {
    this.readDeviceInfo = readDeviceInfo;
  }

  onInit(vitest) {
    this.vitest = vitest;
    this.enabled = process.env.RTA_RUNNER === '1' && process.env.RTA_EARLY_STOP === '1';
  }

  onTestRunStart(specifications) {
    if (this.enabled) this.#remaining = new Set(specifications.map((spec) => spec.moduleId));
  }

  onTestCaseResult(testCase) {
    if (!this.enabled) return;
    const { state } = testCase.result();
    this.#lastCase = testCase;
    if (state === 'passed') this.#passes++;
    if (state === 'failed' && this.#passes > 0) void this.#check('device-loss');
  }

  async onTestModuleEnd(module) {
    if (!this.#remaining.delete(module.moduleId) || module.state() !== 'failed') return;
    this.#failedSpecs++;
    // Hold the next serial spec only for the bounded startup reading.
    if (this.#passes === 0 && this.#failedSpecs === STARTUP_FAILED_SPECS) {
      await this.#check('startup');
    }
  }

  onTestRunEnd(_modules, _errors, reason) {
    this.#remaining.clear();
    this.#interrupted = reason === 'interrupted';
  }

  #hasWork() {
    if (this.#remaining.size === 0) return false;
    const module = this.#lastCase?.module;
    if (this.#remaining.size > 1 || !this.#remaining.has(module?.moduleId)) return true;
    for (const test of module.children.allTests()) {
      if (test.result().state === 'pending') return true;
    }
    return false;
  }

  async #ecpAnswered() {
    try {
      const info = await withTimeout(
        this.readDeviceInfo(process.env.ROKU_IP),
        ECP_TIMEOUT_MS,
        'ECP device-info timed out',
      );
      return Boolean(info?.['device-id']);
    } catch {
      return false;
    }
  }

  async #check(reason) {
    const passesBefore = this.#passes;
    const stillCurrent = () =>
      this.#passes === passesBefore && !this.vitest.isCancelling && this.#hasWork();
    if (this.#checking || this.#stopping || !stillCurrent()) return;
    this.#checking = true;
    try {
      const first = await this.#ecpAnswered();
      if (!stillCurrent()) return;

      let message;
      const ecp = [first ? 'answered' : 'no-answer'];
      if (reason === 'startup') {
        message =
          `Stopping early: ${STARTUP_FAILED_SPECS} spec files failed before any case passed. ` +
          (first ? 'ECP answered.' : 'ECP device-info did not answer.') +
          ' The cause is unknown.';
      } else {
        if (first || (await this.#ecpAnswered()) || !stillCurrent()) return;
        ecp.push('no-answer');
        message =
          'Stopping early: a case failed after a pass, and two ECP device-info checks did not answer.';
      }

      this.#stopping = true;
      console.log(`[rta] ${message}`);
      // Vitest waits for the run inside this promise, including reporter hooks.
      void this.vitest.cancelCurrentRun('test-failure').then(
        () => {
          if (!this.#interrupted) return;
          recordFailure({
            kind: FAILURE_KINDS.RTA_STOPPED_EARLY,
            at: new Date().toISOString(),
            reason,
            ecp,
            message,
          });
        },
        () => console.warn('[rta] Vitest rejected the early-stop cancellation request.'),
      );
    } finally {
      this.#checking = false;
    }
  }
}
