// Vitest reporter: writes each spec file's and each test's duration to the run record.
//
// It records per file, as each file ends, so an interrupted or blocked run keeps what it
// measured (Vitest's built-in JSON reporter writes only at the end). `diagnostic().duration`
// covers the module's tests and hooks. A timing record must never fail a run, so any error
// is logged as one warning and swallowed.
import path from 'node:path';
import { recordTiming } from '../../../scripts/run-record.js';

export default class TimingReporter {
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
      console.warn('[rta] timing reporter: could not record timings:', error?.message ?? error);
    }
  }
}
