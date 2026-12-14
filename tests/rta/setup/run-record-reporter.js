// Vitest reporter: writes each spec file's and each test's duration to the run record.
//
// It records per file, as each file ends, so an interrupted or blocked run keeps what it
// measured (Vitest's built-in JSON reporter writes only at the end). `diagnostic().duration`
// covers the module's tests and hooks. A timing record must never fail a run, so any error
// is logged as one warning and swallowed.
import path from 'node:path';
import { recordTiming } from '../../../scripts/run-record.js';
import { CASE_STATES, safeSkipNote } from '../../../scripts/lib/rta-execution.js';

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
