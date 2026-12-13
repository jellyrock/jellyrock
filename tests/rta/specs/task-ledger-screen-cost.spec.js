/**
 * What does the Task-thread ceiling actually add to opening ItemDetails?
 *
 * The bench answers "what does one recordTaskLaunch call cost" (555.7 us at ledger
 * depth 10 on a Stick 4K). Turning that into a screen cost needs the number of
 * launches that screen really performs. The figure floating around this project
 * is "38", which came from counting `launchTask()` CALL SITES in ExtrasRowList. A
 * call site is not a runtime launch. This measures the screen instead of multiplying.
 *
 * `#if perfTiming` accumulates elapsed microseconds and a launch count inside
 * `admitTaskLaunch`, the `cellLoadInstrumentUs` precedent, including its trap: the
 * roTimespan is cached, never created per call, because a fresh one costs ~22 us and
 * would dwarf what it is timing.
 *
 * Reported, not asserted. It is a cost reading whose value is the number; pinning it
 * would make it fail on any fixture but this one.
 */
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { beforeAll, afterAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate, getLibraries } from '../lib/jellyfin.js';
import { benchField as field, mountTaskLedgerBench } from '../lib/bench.js';
import { home, itemDetails } from '../lib/screens/index.js';

let ctx;
let bench;

async function call(funcName) {
  return bench.call(funcName, { timeout: 15000 });
}

beforeAll(async () => {
  const session = await authenticate(RTA_CONFIG.server);
  ctx = { libraries: await getLibraries(session) };
  await home.arrive({ session, locale: RTA_CONFIG.languages[0], label: 'ledger screen cost' });
  bench = await mountTaskLedgerBench({ id: 'ledgerCostBench' });
});

afterAll(async () => {
  await bench?.remove();
});

/**
 * OPT-IN. This is a measurement, not a gate: it reports numbers and asserts only that
 * the apparatus ran, so it has nothing to catch on a normal run. It stays in the suite
 * because re-deriving it costs a session, but it is not paid for on every `test:rta`:
 *
 *   RTA_BENCH=1 npm run test:rta
 *
 * Skipping the only `it` in the file skips its `beforeAll` too (verified on Vitest
 * 5.0.3, 2026-10-13: a file whose every test is skipped runs no hooks at all), which is the point.
 * This spec's `beforeAll` does a hardRelaunch + seedHome + waitHome, which is minutes
 * of device time for a run that would report nothing.
 */
const BENCH_ENABLED = process.env.RTA_BENCH === '1';

it.skipIf(!BENCH_ENABLED)('reports what the ceiling costs a real ItemDetails open', async () => {
  // COLD-START COST FIRST, before any reset. The launches in `setGlobalNodes()` and
  // `main.bs` run on the MAIN thread, and `m.global` is render-owned, so those pay the
  // OFF-thread price (~900 us at low depth) rather than the render-thread price the
  // ItemDetails figure below reports. That is ~3x per launch, on the cold-start path,
  // and nothing had measured it.
  const bootCost = await call('ledgerCost');
  const bootUs = field(bootCost, 'us');
  const bootLaunches = field(bootCost, 'launches');

  // Zero AT the grid, so the window covers only the details screen and its extras
  // rows, not Home's bootstrap launches, which would otherwise be charged to it.
  const wasReset = await call('resetLedgerCost');
  expect(wasReset, 'build carries no perfTiming ledger instrument').toBeTruthy();

  await itemDetails.arrive({ kind: 'movie', ctx });
  await sleep(3000); // let the extras rows finish launching

  const cost = await call('ledgerCost');
  const us = field(cost, 'us');
  const launches = field(cost, 'launches');
  const perLaunch = launches > 0 ? us / launches : 0;

  const outFile = path.join(
    process.cwd(),
    '.device-runs',
    `ledger-screen-cost-${process.env.ROKU_IP ?? 'unknown'}.json`,
  );
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(
    outFile,
    JSON.stringify(
      {
        device: process.env.ROKU_IP ?? 'unknown',
        server: RTA_CONFIG.server.url,
        screen: 'ItemDetails (movie, incl. extras rows)',
        coldStart: {
          note: 'app launch -> Home ready; includes the 7 MAIN-thread bootstrap launches',
          launches: bootLaunches,
          totalMs: Math.round((bootUs / 1000) * 100) / 100,
          perLaunchUs: bootLaunches > 0 ? Math.round((bootUs / bootLaunches) * 10) / 10 : 0,
        },
        launches,
        totalUs: us,
        totalMs: Math.round((us / 1000) * 100) / 100,
        perLaunchUs: Math.round(perLaunch * 10) / 10,
      },
      null,
      2,
    ),
  );

  // It must have RECORDED launches for the number to mean anything: 0 launches
  // would report 0 ms and read as "free" rather than "not measured".
  expect(launches, 'no launches were recorded during the ItemDetails open').toBeGreaterThan(0);
});
