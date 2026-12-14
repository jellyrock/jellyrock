import { defineConfig } from 'vitest/config';
import { rtaInclude } from './tests/rta/areas.js';
import { RUN_RECORD_REPORTER } from './scripts/lib/rta-execution.js';
import PathSequencer from './tests/rta/setup/spec-sequencer.js';

// Dedicated config for the on-device RTA functional tests. Kept separate from
// vitest.config.js (Node-side scripts tests) so `npm run test:scripts` never
// tries to drive a device, and so these can have device-appropriate settings:
// serial execution against ONE device, long timeouts, and a once-per-run deploy.
export default defineConfig({
  test: {
    include: rtaInclude(process.env),
    globals: false,
    globalSetup: ['tests/rta/setup/global-setup.js'], // deploy once (main process)
    setupFiles: ['tests/rta/setup/env-setup.js'], // RTA env per worker
    // A test must have room to reach its OWN timeout: a wait that gives up throws through
    // `diagnosedError` and reports the device state it saw, whereas a Vitest timeout reports
    // nothing at all, so the budget here has to stay clear of the worst-case gate chain, or
    // the suite loses its best diagnostic exactly when it needs it. `screen "settings"` is the
    // longest: hardRelaunch 140s (exit 10 + port 30 + scene 10 + first view 45 + Home rows 20
    // + list 5 + rows settle 20) + waitHome 65s (45s login + 20s rows) + walkHomeToFirstRow
    // 10s + overhang focus 15s + version label 20s + 1s settle = ~251s. The OSD playback wait
    // alone is ~90s. Re-do this arithmetic when a gate's timeout moves.
    // That sum is a REAL bound as of the `nextTickMs` fix in `lib/steps.js`: `waitFor` and
    // `waitFocused` used to sleep a full poll interval after deciding to give up, so each
    // gate in the chain could overshoot its stated timeout by its own interval and the true
    // worst case sat above this arithmetic rather than at it.
    testTimeout: 300_000,
    // deploy + boot in globalSetup/beforeAll. The longest hook chain is a beforeAll that
    // restarts and then waits for Home (`task-thread-peak`, `task-ledger-screen-cost`):
    // hardRelaunch 140s + waitHome 65s + server reads = ~210s.
    hookTimeout: 240_000,
    // One real device: everything must run serially. `poolOptions` was removed in
    // Vitest 4 and these top-level options replace it. `minWorkers` was removed in
    // Vitest 5: it resolves but nothing reads it, so do not re-add it; the serial
    // guarantee here is `fileParallelism: false` + `maxWorkers: 1`.
    fileParallelism: false,
    maxWorkers: 1,
    // Spec files run in path order (see spec-sequencer.js).
    sequence: { concurrent: false, sequencer: PathSequencer },
    // Writes each spec file's and test's duration, and each failure no throw site recorded, to the run record as the file ends.
    reporters: ['default', RUN_RECORD_REPORTER, './tests/rta/setup/early-stop-reporter.js'],
  },
});
