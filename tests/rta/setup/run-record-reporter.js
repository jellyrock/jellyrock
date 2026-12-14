// Vitest reporter: writes each spec file's and each test's duration, and each failure no throw
// site recorded, to the run record.
//
// It records per file, as each file ends, so an interrupted or blocked run keeps what it
// measured (Vitest's built-in JSON reporter writes only at the end). `diagnostic().duration`
// covers the module's tests and hooks. A timing record must never fail a run, so any error
// is logged as one warning and swallowed. Failure records are written per file for the same
// reason: an interrupted run keeps the records of the files that finished. A throw site that
// already wrote a record marks its error (`markRecorded`), and this reporter skips that one.
import path from 'node:path';
import {
  FAILURE_KINDS,
  isRecordedFailure,
  recordFailure,
  recordTiming,
} from '../../../scripts/run-record.js';
import { CASE_STATES, safeSkipNote } from '../../../scripts/lib/rta-execution.js';

const MESSAGE_LIMIT = 500;
const clip = (message) => {
  const text = String(message ?? '');
  return text.length > MESSAGE_LIMIT ? `${text.slice(0, MESSAGE_LIMIT)}…` : text;
};

/**
 * One record for each failure in a finished spec file that no throw site recorded:
 * a failed case, a suite whose hook threw, or a file that failed to load.
 */
export function failureRecords(testModule, file, at = new Date().toISOString()) {
  const records = [];
  const add = (kind, test, errors = []) => {
    if (errors.some(isRecordedFailure)) return;
    const [error] = errors;
    records.push({ at, kind, test, file, message: clip(error?.message), error: error?.name });
  };
  for (const error of testModule.errors()) add(FAILURE_KINDS.SUITE_FAILED, undefined, [error]);
  for (const suite of testModule.children.allSuites()) {
    const errors = suite.errors();
    if (errors.length) add(FAILURE_KINDS.SUITE_FAILED, suite.fullName, errors);
  }
  for (const test of testModule.children.allTests()) {
    const { state, errors } = test.result();
    if (state === 'failed') add(FAILURE_KINDS.TEST_FAILED, test.fullName, errors);
  }
  return records;
}

export default class RunRecordReporter {
  onInit(vitest) {
    this.root = vitest.config.root;
  }

  onTestModuleEnd(testModule) {
    try {
      const name = path.relative(process.cwd(), testModule.moduleId);
      const entries = [
        {
          kind: 'file',
          name,
          ms: Math.round(testModule.diagnostic().duration),
          state: testModule.state(),
        },
      ];
      for (const test of testModule.children.allTests()) {
        entries.push({
          kind: 'test',
          file: name,
          name: test.fullName,
          ms: Math.round(test.diagnostic()?.duration ?? 0),
          state: test.result().state,
        });
      }
      for (const entry of entries) recordTiming(entry);
    } catch (error) {
      console.warn('[rta] run-record reporter: could not record timings:', error?.message ?? error);
    }
    try {
      const file = path.relative(process.cwd(), testModule.moduleId).split(path.sep).join('/');
      for (const record of failureRecords(testModule, file)) recordFailure(record);
    } catch (error) {
      console.warn(
        '[rta] run-record reporter: could not record failures:',
        error?.message ?? error,
      );
    }
  }

  onTestRunEnd(modules, _errors, reason) {
    const id = process.env.RTA_EXECUTION_ID;
    if (!id) return;
    try {
      const specs = modules.map((module) => {
        const counts = Object.fromEntries(CASE_STATES.map((state) => [state, 0]));
        const notes = new Set();
        for (const test of module.children.allTests()) {
          const { state, note } = test.result();
          if (!CASE_STATES.includes(state)) throw new Error('unknown test case state');
          counts[state]++;
          const safeNote = state === 'skipped' && safeSkipNote(note);
          if (safeNote) notes.add(safeNote);
        }
        return {
          path: path
            .relative(this.root ?? process.cwd(), module.moduleId)
            .split(path.sep)
            .join('/'),
          counts,
          notes: [...notes].sort(),
        };
      });
      recordTiming({ kind: 'execution', id, reason, specs });
    } catch {
      console.warn('[rta] run-record reporter: could not record the terminal execution result.');
    }
  }
}
