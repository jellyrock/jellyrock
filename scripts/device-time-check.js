/**
 * Is this run's device test time slower than `main`'s?
 *
 *   node scripts/device-time-check.js --run <runs.jsonl> --baseline <dir> [--summary <file>]
 *
 * It compares each Rooibos suite with its slowest time in the newest few clean, passed
 * `test:all` runs from `main` on the same device. A total alone flags added tests and
 * hides one suite doubling, so a suite is slow when it is both a few seconds and a
 * quarter over that time, and the total counts only the suites present on both sides.
 *
 * Merging a slower PR accepts its time: the first `main` run that has it raises the
 * bar, so the next PR answers only for what it adds. The summary also compares with the
 * median of the older runs and never flags on it, so a slow creep stays in view.
 *
 * The run record is untrusted: suite names come from the PR's code. The Markdown
 * escapes them, and the CI job prints the output inside `stop-commands`.
 */
import fs from 'node:fs';
import path from 'node:path';

import { selectBaseline } from './flake-baseline.js';
import { readRuns, RUN_OUTCOMES } from './run-record.js';

/** The runs a PR is held to. */
export const NEWEST_RUNS = 3;
/** The runs the creep report takes its medians over, and the fewest a suite needs. */
export const BASELINE_RUNS = 10;
export const MIN_MEDIAN_RUNS = 5;
export const SUITE_FLOOR_MS = 3000;
export const SUITE_RATIO = 1.25;
export const TOTAL_RATIO = 1.1;
export const VARIANT = 'test:all';

/** The last `test:all` line of a ledger, or `null`. */
export function candidateRun(runs) {
  const found = runs.filter((r) => r.variant === VARIANT);
  return found.length ? found[found.length - 1] : null;
}

/** The newest clean, passed, unscoped `test:all` runs on the candidate's device. */
export function baselineRuns(runs, candidate) {
  return selectBaseline(runs, { deviceKey: candidate.deviceKey, variants: [VARIANT] })
    .samples.filter((r) => r.outcome === RUN_OUTCOMES.PASSED)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, BASELINE_RUNS);
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

/** Each suite's times over the runs that have it. */
function suiteTimes(runs) {
  const times = new Map();
  for (const t of runs.flatMap((r) => r.timings ?? [])) {
    if (!times.has(t.name)) times.set(t.name, []);
    times.get(t.name).push(t.ms);
  }
  return times;
}

const isSlow = (ms, base) => ms >= base + SUITE_FLOOR_MS && ms >= base * SUITE_RATIO;

/** @param baseline - `main`'s runs, newest first, as `baselineRuns()` returns them */
export function compareTimes(candidate, baseline) {
  if (baseline.length < NEWEST_RUNS)
    return { status: 'no-baseline', baselineCount: baseline.length };

  const newest = suiteTimes(baseline.slice(0, NEWEST_RUNS));
  const older = suiteTimes(baseline);

  const slowSuites = [];
  const creptSuites = [];
  const newSuites = [];
  const shared = { ms: 0, mainMs: 0 };
  for (const t of candidate.timings ?? []) {
    if (!newest.has(t.name)) {
      newSuites.push(t);
      continue;
    }
    const mainMs = Math.max(...newest.get(t.name));
    shared.ms += t.ms;
    shared.mainMs += mainMs;
    if (isSlow(t.ms, mainMs)) {
      slowSuites.push({ name: t.name, ms: t.ms, mainMs });
      continue;
    }
    const all = older.get(t.name);
    if (all.length >= MIN_MEDIAN_RUNS && isSlow(t.ms, median(all)))
      creptSuites.push({ name: t.name, ms: t.ms, medianMs: median(all) });
  }
  const totalSlower = shared.ms >= shared.mainMs * TOTAL_RATIO;

  return {
    status: slowSuites.length || totalSlower ? 'slower' : 'ok',
    baselineCount: baseline.length,
    newestBaseline: baseline[0].startedAt,
    shared,
    totalSlower,
    slowSuites: slowSuites.sort((a, b) => b.ms - b.mainMs - (a.ms - a.mainMs)),
    creptSuites: creptSuites.sort((a, b) => b.ms - b.medianMs - (a.ms - a.medianMs)),
    newSuites: newSuites.sort((a, b) => b.ms - a.ms),
  };
}

export function escapeCell(text) {
  return String(text)
    .replace(/[\r\n]+/g, ' ')
    .replace(/[|<>&`\\*_[\]]/g, (c) => `&#${c.charCodeAt(0)};`);
}

const sec = (ms) => (ms / 1000).toFixed(1);
const pct = (ms, base) => (base > 0 ? Math.round(((ms - base) / base) * 100) : 0);
const signed = (n) => `${n >= 0 ? '+' : ''}${n}`;

const suiteTable = (heading, suites, baseOf) => [
  '',
  `| Suite | This run | ${heading} | Change |`,
  '| --- | --- | --- | --- |',
  ...suites.map((s) => {
    const base = baseOf(s);
    return `| ${escapeCell(s.name)} | ${sec(s.ms)} s | ${sec(base)} s | +${sec(s.ms - base)} s (+${pct(s.ms, base)}%) |`;
  }),
];

export function formatSummary(result) {
  const lines = ['### Device test time against main', ''];
  if (result.status === 'no-baseline') {
    lines.push(
      `No baseline: ${result.baselineCount} clean passed \`test:all\` runs from \`main\` on this device, and the check needs ${NEWEST_RUNS}.`,
    );
    return `${lines.join('\n')}\n`;
  }
  const { shared } = result;
  lines.push(
    `Compared with the slowest of the newest ${NEWEST_RUNS} clean passed \`test:all\` runs from \`main\` on this device, the newest started ${result.newestBaseline}.`,
    '',
    `Suites in both: ${sec(shared.ms)} s against ${sec(shared.mainMs)} s on \`main\` (${signed(pct(shared.ms, shared.mainMs))}%).${result.totalSlower ? ' Slower than the 10% limit.' : ''}`,
  );
  if (result.slowSuites.length) {
    lines.push('', 'Suites at least 3 s and 25% slower than on `main`:');
    lines.push(...suiteTable('Slowest on main', result.slowSuites, (s) => s.mainMs));
  }
  if (result.creptSuites.length) {
    lines.push(
      '',
      `Not flagged: suites that far over their median across the newest ${result.baselineCount} runs. Most of the time is on \`main\` already.`,
    );
    lines.push(...suiteTable('Median', result.creptSuites, (s) => s.medianMs));
  }
  if (result.newSuites.length) {
    const total = result.newSuites.reduce((sum, t) => sum + t.ms, 0);
    lines.push(
      '',
      `Suites with no baseline (in none of those ${NEWEST_RUNS} runs), not compared: ${result.newSuites.length}, ${sec(total)} s in all.`,
      '',
    );
    for (const t of result.newSuites.slice(0, 5))
      lines.push(`- ${escapeCell(t.name)}: ${sec(t.ms)} s`);
  }
  if (result.status === 'ok' && !result.slowSuites.length && !result.newSuites.length) {
    lines.push('', 'No suite is slower than its limit.');
  }
  return `${lines.join('\n')}\n`;
}

function main(argv) {
  const arg = (name) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const runFile = arg('run');
  const baselineDir = arg('baseline');
  const summaryFile = arg('summary');
  if (!runFile || !baselineDir) {
    console.error(
      'usage: device-time-check.js --run <runs.jsonl> --baseline <dir> [--summary <file>]',
    );
    return 2;
  }
  if (!fs.existsSync(runFile)) {
    console.error(`device-time-check: cannot read ${runFile}`);
    return 2;
  }
  const candidate = candidateRun(readRuns(runFile));
  if (!candidate) {
    console.log('No test:all record in this run; nothing to compare.');
    return 0;
  }
  const baselineLedgers = fs.existsSync(baselineDir)
    ? fs
        .readdirSync(baselineDir)
        .map((d) => path.join(baselineDir, d, 'runs.jsonl'))
        .filter((f) => fs.existsSync(f))
    : [];
  const pooled = baselineLedgers.flatMap((f) => readRuns(f));
  const result = compareTimes(candidate, baselineRuns(pooled, candidate));
  const markdown = formatSummary(result);
  console.log(markdown);
  if (summaryFile) fs.appendFileSync(summaryFile, markdown);
  return result.status === 'slower' ? 1 : 0;
}

if (process.argv[1] && import.meta.url === `file://${path.resolve(process.argv[1])}`) {
  process.exit(main(process.argv.slice(2)));
}
