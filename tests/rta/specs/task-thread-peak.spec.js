/**
 * How close does the app actually get to Roku's 100-thread cap?
 *
 * ## This is the PRIMARY defense against a Task-thread fan-out, not a measurement
 *
 * `launchTask()` queues a launch above 50 live threads and refuses only past the
 * queue's cap (ADR 0041), but a store build strips `roku-log` and excludes
 * `#if debug`, so a refusal has no channel to report on. It can only degrade silently. A pre-ship gate names the culprit instead, which is why ADR 0031
 * calls this the primary defense and the runtime ceiling the backstop.
 *
 * ⚠️ It fires at RELEASE PREP, not per-PR. `rta-functional-tests.yml` triggers only on
 * `push: release-*.*.*` and `workflow_dispatch`, because there is one physical device
 * shared with Rooibos and manual work. So a fan-out regression is caught already-merged,
 * and possibly stacked with other work. That is a chosen trade, recorded in ADR 0031.
 *
 * ## What it reads
 *
 * `m.global.taskLedger`, which `launchTask()` maintains in every build, so there is no
 * conditional hook that could be missing. `tracked` is returned alongside `live`
 * regardless, because "the ledger recorded nothing" and "the app runs no Task threads"
 * are opposite findings that a bare `live` of 0 would conflate, and the bound below
 * would pass on either.
 *
 * ## Sampling
 *
 * Polled concurrently with a scripted journey rather than read at the end: the peak
 * is a transient during screen loads, and a reading taken once everything settles
 * measures the persistent floor instead, a different (and much smaller) number.
 */
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { beforeAll, afterAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate, getLibraries } from '../lib/jellyfin.js';
import { seedHome, assertSeedTookEffect } from '../lib/seed.js';
import { hardRelaunch } from '../lib/driver.js';
import { benchField, mountTaskLedgerBench } from '../lib/bench.js';
import { home, itemDetails } from '../lib/screens/index.js';
import { Key, press } from '../lib/verbs.js';

const SAMPLE_MS = 120;

let ctx;
let bench;
const samples = [];

async function sample(label) {
  const v = await bench.call('liveCount', { timeout: 10000 }).catch(() => null);
  if (!v) return null;
  const live = benchField(v, 'live');
  const tracked = benchField(v, 'tracked');
  if (typeof live === 'number') samples.push({ label, live, tracked, t: Date.now() });
  return live;
}

/** Poll until stopped. Returns a stop function. */
function startPolling(labelRef) {
  let stop = false;
  const done = (async () => {
    while (!stop) {
      await sample(labelRef.current);
      await sleep(SAMPLE_MS);
    }
  })();
  return async () => {
    stop = true;
    await done;
  };
}

beforeAll(async () => {
  const session = await authenticate(RTA_CONFIG.server);
  ctx = { libraries: await getLibraries(session) };

  // SEED, don't inherit. Without this the spec silently depends on whatever server
  // the device was last signed into by another run. It would pass against the wrong
  // fixture and report a peak for a library nobody chose.
  const expectedServer = await seedHome(session, RTA_CONFIG.languages[0]);
  await hardRelaunch({ reason: 'seed' }); // never plain relaunch: only hardRelaunch confirms the cold start
  await assertSeedTookEffect(expectedServer, 'task-thread peak');
  await home.settled();
  bench = await mountTaskLedgerBench({ id: 'taskThreadPeak' });
});

afterAll(async () => {
  await bench?.remove();
});

it("keeps peak live Task threads far below Roku's cap across a real journey", async () => {
  const labelRef = { current: 'boot' };
  const stopPolling = startPolling(labelRef);
  const phaseErrors = {};

  // Each phase runs independently and a failure is RECORDED rather than thrown. The
  // deliverable is the sample series, and losing every sample because the last
  // navigation step missed a focus gate is the worst possible trade. The first run
  // of this spec did exactly that.
  //
  // `itemDetails.sweepMovieExtras()` already chains home -> grid -> details -> extras, so
  // opening the grid or the details first double-navigates and times out.
  // Order matters: `home.moviesRoundTrip()` starts FROM home, and
  // `itemDetails.sweepMovieExtras()` ends on the library grid. Running the sweep first left the
  // seven-screens walk waiting for a focus on #homeRows that could never arrive.
  //
  // `search-round-trip` runs LAST, and that placement is the point rather than an
  // afterthought. Returning from /search restores focus to the overhang icon it was
  // launched from: correct app behaviour, and the wrong start state for any phase that
  // walks Home's rows. Run in the middle it broke `extras-sweep`; handing focus back with
  // presses then raced whatever the previous phase had left settling. Last, its end state
  // is nobody's precondition. It only needs Home to start from, and one Back off the grid
  // `extras-sweep` ends on provides that.
  //
  // It is here because search is the newest task-launching screen and was, until recently,
  // the worst-shaped one: typing fired a full SearchTask per debounce AND created a
  // SearchHintsTask node per keystroke, each blocking a thread inside fetchJson for up to
  // API_WAIT_MS. The hints path is now a render-thread fetchAsync that launches no thread
  // at all and the full search goes through launchTask, but nothing except this gate would
  // notice a regression back toward per-keystroke fan-out, because it costs no correctness
  // and fails no functional test until a device runs out of threads.
  const phases = [
    ['home-settled', async () => sleep(2000)],
    ['seven-screens', () => home.moviesRoundTrip({ ctx, details: 6 })],
    ['extras-sweep', () => itemDetails.sweepMovieExtras({ ctx })],
    [
      'search-round-trip',
      async () => {
        // The sweep ends the moment focus returns to the grid, where a Back sent before
        // NavigationEnd is dropped. The app counts that drop, and `press` re-sends it.
        await press(Key.Back, {
          causes: home.content,
          timeout: 20000,
          interval: 500,
          label: 'Back from the grid to Home',
        });
        await home.settled();
        await home.returnFromSearch();
      },
    ],
  ];

  try {
    for (const [label, fn] of phases) {
      labelRef.current = label;
      try {
        await fn();
      } catch (e) {
        phaseErrors[label] = String(e?.message ?? e).split('\n')[0];
      }
    }
  } finally {
    await stopPolling();

    const lives = samples.map((s) => s.live);
    const byLabel = {};
    for (const s of samples) byLabel[s.label] = Math.max(byLabel[s.label] ?? 0, s.live);
    const outFile = path.join(
      process.cwd(),
      '.device-runs',
      `task-thread-peak-${process.env.ROKU_IP ?? 'unknown'}.json`,
    );
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(
      outFile,
      JSON.stringify(
        {
          device: process.env.ROKU_IP ?? 'unknown',
          server: RTA_CONFIG.server.url,
          libraryCount: ctx?.libraries?.length ?? null,
          cap: 100,
          consoleWarnsAbove: 50,
          sampleCount: samples.length,
          peakLive: lives.length ? Math.max(...lives) : null,
          medianLive: lives.length
            ? [...lives].sort((a, b) => a - b)[Math.floor(lives.length / 2)]
            : null,
          maxTracked: samples.length ? Math.max(...samples.map((s) => s.tracked ?? 0)) : 0,
          peakByPhase: byLabel,
          phaseErrors,
          samples,
        },
        null,
        2,
      ),
    );
    console.log(`[PEAK] wrote ${outFile}`);
  }

  // THE JOURNEY HAS TO HAVE HAPPENED. Every number below is measured ACROSS the walk this
  // test is named for, so a phase that bailed early leaves a peak taken over an app that
  // sat still, and the bound would pass on it, reporting a green gate that gated nothing.
  //
  // That is not hypothetical. `.177`, 2026-09-08: both phases timed out returning to Home
  // (a swallowed Back, now guarded in the round trip `home.moviesRoundTrip()` runs), the test PASSED, and it recorded
  // `peakLive: 7` with `seven-screens: 7 / extras-sweep: 5`. The same test on the same
  // commit minutes later, with the journey actually running, measured 9 / 9 / 8, and
  // `docs/architecture/global-state.md` documents the real peak as 9-11, so the run that
  // proved nothing was also the one that looked BEST. A quiet 7 is the failure signature.
  //
  // Asserted HERE, after the `finally` above has written the sample series to disk, so the
  // deliverable survives the throw. That is the whole reason the phases record errors
  // instead of throwing (see `phaseErrors` above): losing every sample to one missed
  // focus gate is the worse trade, and it is not the trade this makes.
  expect(
    Object.entries(phaseErrors).map(([k, v]) => `${k}: ${v}`),
    'a journey phase did not complete, so the peak below was measured over an app that ' +
      'was not being driven. The measurement is void, not passing: see phaseErrors in ' +
      '.device-runs/task-thread-peak-*.json.',
  ).toEqual([]);

  // The ledger has to have RECORDED something for any of this to mean anything.
  // `tracked` 0 reads identically to a peak of 0: "not measured" vs "no threads"
  // are opposite findings and the bound below would pass on either.
  expect(
    Math.max(...samples.map((s) => s.tracked ?? 0)),
    'the task ledger recorded nothing, so a peak of 0 would mean "not measured", ' +
      'not "no threads". Check that launchTask() is still recording.',
  ).toBeGreaterThan(0);

  expect(samples.length, 'no samples were taken').toBeGreaterThan(10);

  // THE GATE: the reason this spec is permanent rather than a one-off measurement.
  //
  // `no-raw-run` and `no-task-fanout` are compile-time ratchets, and they cannot see
  // the one thing that actually kills the app: the AGGREGATE count. Their own
  // documented gaps are interprocedural (a loop calling a helper that launches
  // internally), plus many screens each launching a
  // bounded number that sum. This is the check that covers those.
  //
  // A BOUND, not a pin. Measured 2026-08-23 on `.177`: peak 7 against a 4-library
  // demo server and 11 against a 13-library real one, median 6. The count is
  // dominated by the fixed bootstrap set, not by screen activity, which is
  // `no-task-fanout` working. 30 is ~3x the observed peak, under Roku's own
  // 50-thread console warning, and under the runtime watermark of 50. It will move
  // with the fixture; it must not move with the app.
  //
  // If this fails, something started fanning out Task threads. Read `peakByPhase` in
  // the written JSON to see which part of the journey did it.
  const peak = Math.max(...samples.map((s) => s.live));
  expect(
    peak,
    `peak live Task threads hit ${peak} with ${ctx?.libraries?.length ?? 'an unknown number of'} ` +
      'libraries; read it against "The real peak" in docs/architecture/global-state.md. ' +
      'Roku caps an app at 100 and launchTask() refuses at 50, so this is a fan-out ' +
      'regression, not a tuning knob: see peakByPhase in .device-runs for the phase that did it.',
  ).toBeLessThan(30);
});
