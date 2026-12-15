/**
 * Is this run's device test time slower than `main`'s?
 *
 *   node scripts/device-time-check.js --run <runs.jsonl> --baseline <dir> [--summary <file>]
 *
 * It compares each Rooibos suite with its own median over the newest clean, passed
 * `test:all` runs from `main` on the same device. A total alone flags added tests and
 * hides one suite doubling, so a suite is slow when it is both a few seconds and a
 * quarter over its median, and the total counts only the suites present on both sides.
 *
 * The run record is untrusted: suite names come from the PR's code. The Markdown
 * escapes them, and the CI job prints the output inside `stop-commands`.
 */
import fs from 'node:fs';
import path from 'node:path';

import { selectBaseline } from './flake-baseline.js';
import { readRuns, RUN_OUTCOMES } from './run-record.js';

export const BASELINE_RUNS = 10;
export const MIN_BASELINE_RUNS = 5;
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

export function compareTimes(candidate, baseline) {
  if (baseline.length < MIN_BASELINE_RUNS)
    return { status: 'no-baseline', baselineCount: baseline.length };

  const samples = new Map();
  for (const run of baseline) {
    for (const t of run.timings ?? []) {
      if (!samples.has(t.name)) samples.set(t.name, []);
      samples.get(t.name).push(t.ms);
    }
  }
  const medians = new Map();
  for (const [name, values] of samples) {
    if (values.length >= MIN_BASELINE_RUNS) medians.set(name, median(values));
  }

  const slowSuites = [];
  const newSuites = [];
  const shared = { ms: 0, medianMs: 0 };
  for (const t of candidate.timings ?? []) {
    const known = medians.get(t.name);
    if (known === undefined) {
      newSuites.push(t);
      continue;
    }
    shared.ms += t.ms;
    shared.medianMs += known;
    const slow = t.ms >= known + SUITE_FLOOR_MS && t.ms >= known * SUITE_RATIO;
    if (slow) slowSuites.push({ name: t.name, ms: t.ms, medianMs: known });
  }
  const totalSlower = shared.ms >= shared.medianMs * TOTAL_RATIO;

  return {
    status: slowSuites.length || totalSlower ? 'slower' : 'ok',
    baselineCount: baseline.length,
    newestBaseline: baseline[0].startedAt,
    shared,
    totalSlower,
    slowSuites: slowSuites.sort((a, b) => b.ms - b.medianMs - (a.ms - a.medianMs)),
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

export function formatSummary(result) {
  const lines = ['### Device test time against main', ''];
  if (result.status === 'no-baseline') {
    lines.push(
      `No baseline: ${result.baselineCount} clean passed \`test:all\` runs from \`main\` on this device, and the check needs ${MIN_BASELINE_RUNS}.`,
    );
    return `${lines.join('\n')}\n`;
  }
  const { shared } = result;
  lines.push(
    `Compared with ${result.baselineCount} clean passed \`test:all\` runs from \`main\` on this device, the newest started ${result.newestBaseline}.`,
    '',
    `Suites in both: ${sec(shared.ms)} s against a median of ${sec(shared.medianMs)} s (${signed(pct(shared.ms, shared.medianMs))}%).${result.totalSlower ? ' Slower than the 10% limit.' : ''}`,
  );
  if (result.slowSuites.length) {
    lines.push(
      '',
      'Suites at least 3 s and 25% over their median:',
      '',
      '| Suite | This run | Median | Change |',
      '| --- | --- | --- | --- |',
    );
    for (const s of result.slowSuites) {
      lines.push(
        `| ${escapeCell(s.name)} | ${sec(s.ms)} s | ${sec(s.medianMs)} s | +${sec(s.ms - s.medianMs)} s (+${pct(s.ms, s.medianMs)}%) |`,
      );
    }
  }
  if (result.newSuites.length) {
    const total = result.newSuites.reduce((sum, t) => sum + t.ms, 0);
    lines.push(
      '',
      `Suites with no baseline (new in this run, or in under ${MIN_BASELINE_RUNS} baseline runs), not compared: ${result.newSuites.length}, ${sec(total)} s in all.`,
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
