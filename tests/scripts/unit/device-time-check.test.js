// scripts/device-time-check.js: the per-suite comparison of a PR's device test time
// with the slowest of `main`'s newest clean passed `test:all` runs.

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { baselineRuns, compareTimes, formatSummary } from '../../../scripts/device-time-check.js';

const SCRIPT = resolve(
  fileURLToPath(import.meta.url),
  '..',
  '..',
  '..',
  '..',
  'scripts',
  'device-time-check.js',
);

let seq = 0;
function run({ startedAt, timings = [], ...overrides } = {}) {
  seq++;
  return {
    variant: 'test:all',
    runnerArgs: [],
    dirty: false,
    deviceKey: 'dev',
    outcome: 'passed',
    startedAt: startedAt ?? `2026-12-${String(seq).padStart(2, '0')}T00:00:00Z`,
    timings,
    ...overrides,
  };
}

const suite = (name, ms) => ({ name, ms, state: 'passed' });
const baselineOf = (n, timings) => Array.from({ length: n }, () => run({ timings }));
/** One baseline run of suite A per value, newest first, as `baselineRuns()` returns them. */
const newestFirst = (...values) => values.map((ms) => run({ timings: [suite('A', ms)] }));

describe('compareTimes', () => {
  it('flags a suite at least 3 s and 25% over the newest runs', () => {
    const result = compareTimes(
      run({ timings: [suite('A', 37700)] }),
      baselineOf(5, [suite('A', 12300)]),
    );
    expect(result.slowSuites.map((s) => s.name)).toEqual(['A']);
    expect(result.status).toBe('slower');
  });

  it('does not flag a small suite whose jump stays under 3 s', () => {
    const result = compareTimes(
      run({ timings: [suite('A', 900), suite('B', 200000)] }),
      baselineOf(5, [suite('A', 237), suite('B', 200000)]),
    );
    expect(result.slowSuites).toEqual([]);
    expect(result.status).toBe('ok');
  });

  it('does not flag a long suite 3 s over but under 25%', () => {
    const result = compareTimes(
      run({ timings: [suite('A', 22500), suite('B', 200000)] }),
      baselineOf(5, [suite('A', 19300), suite('B', 200000)]),
    );
    expect(result.slowSuites).toEqual([]);
    expect(result.totalSlower).toBe(false);
    expect(result.status).toBe('ok');
  });

  it('flags the suites in both at 10% over the newest runs', () => {
    const names = Array.from({ length: 30 }, (_, i) => `S${i}`);
    const result = compareTimes(
      run({ timings: names.map((n) => suite(n, 2240)) }),
      baselineOf(
        5,
        names.map((n) => suite(n, 2000)),
      ),
    );
    expect(result.slowSuites).toEqual([]);
    expect(result.totalSlower).toBe(true);
    expect(result.status).toBe('slower');
  });

  it('lists a suite new in the run without flagging it', () => {
    const result = compareTimes(
      run({ timings: [suite('A', 1000), suite('N', 60000)] }),
      baselineOf(5, [suite('A', 1000)]),
    );
    expect(result.newSuites.map((s) => s.name)).toEqual(['N']);
    expect(result.status).toBe('ok');
    expect(result.shared.ms).toBe(1000);
  });

  it('reports no baseline under three runs', () => {
    const candidate = run({ timings: [suite('A', 1000)] });
    expect(compareTimes(candidate, baselineOf(2, [suite('A', 1000)])).status).toBe('no-baseline');
    expect(compareTimes(candidate, baselineOf(3, [suite('A', 1000)])).status).toBe('ok');
  });

  it('does not blame a PR for a slowdown already merged, from the first main run that has it', () => {
    const baseline = newestFirst(8900, 3900, 3900, 3900, 3900, 3900, 3900, 3900, 3900, 3900);
    expect(compareTimes(run({ timings: [suite('A', 9000)] }), baseline).status).toBe('ok');
  });

  it('flags a further slowdown on top of a merged one', () => {
    const baseline = newestFirst(8900, 3900, 3900, 3900, 3900);
    const result = compareTimes(run({ timings: [suite('A', 12000)] }), baseline);
    expect(result.slowSuites).toEqual([{ name: 'A', ms: 12000, mainMs: 8900 }]);
    expect(result.creptSuites).toEqual([]);
  });

  it('ignores a slow run older than the newest three', () => {
    const baseline = newestFirst(3900, 3900, 3900, 9000, 9000);
    expect(compareTimes(run({ timings: [suite('A', 9000)] }), baseline).status).toBe('slower');
  });

  it('compares a suite that only the newest main run has', () => {
    const baseline = [
      run({ timings: [suite('A', 1000), suite('N', 5000)] }),
      ...baselineOf(4, [suite('A', 1000)]),
    ];
    const result = compareTimes(run({ timings: [suite('A', 1000), suite('N', 60000)] }), baseline);
    expect(result.slowSuites.map((s) => s.name)).toEqual(['N']);
    expect(result.newSuites).toEqual([]);
  });

  it('reports a suite that crept up over the older runs without flagging it', () => {
    const baseline = newestFirst(6600, 6400, 4200, 3900, 3900, 3900, 3900, 3900, 3900, 3900);
    const result = compareTimes(run({ timings: [suite('A', 7000)] }), baseline);
    expect(result.status).toBe('ok');
    expect(result.creptSuites).toEqual([{ name: 'A', ms: 7000, medianMs: 3900 }]);
  });
});

describe('baselineRuns', () => {
  it('takes only passed, clean, unscoped test:all runs on the same device, newest ten', () => {
    const good = Array.from({ length: 12 }, (_, i) =>
      run({ startedAt: `2026-11-${String(i + 1).padStart(2, '0')}T00:00:00Z` }),
    );
    const extras = [
      run({ outcome: 'failed' }),
      run({ dirty: true }),
      run({ runnerArgs: ['-t', 'x'] }),
      run({ deviceKey: 'other' }),
      run({ variant: 'test:unit:sweep' }),
      // Newer than every good run, so a filter that lets one through shows in the result.
    ].map((r) => ({ ...r, startedAt: '2026-12-31T00:00:00Z' }));
    const picked = baselineRuns([...good, ...extras], run());
    expect(picked).toHaveLength(10);
    expect(picked.map((r) => r.startedAt)).toEqual(
      good
        .map((r) => r.startedAt)
        .reverse()
        .slice(0, 10),
    );
  });
});

describe('formatSummary', () => {
  it('escapes a suite name in the summary table', () => {
    const name = 'a|b <script>`x`';
    const result = compareTimes(
      run({ timings: [suite(name, 37700)] }),
      baselineOf(5, [suite(name, 12300)]),
    );
    const md = formatSummary(result);
    expect(md).toContain('a&#124;b &#60;script&#62;&#96;x&#96;');
    expect(md).not.toContain('<script>');
  });
});

describe('formatSummary on a suite that crept up', () => {
  it('names it apart from the flagged ones, with its name escaped', () => {
    const at = (ms) => run({ timings: [suite('a|b', ms)] });
    const md = formatSummary(
      compareTimes(at(7000), [6600, 6400, 3900, 3900, 3900, 3900, 3900].map(at)),
    );
    expect(md).toContain('| a&#124;b | 7.0 s | 3.9 s | +3.1 s (+79%) |');
    expect(md).toContain('Not flagged');
    expect(md).not.toContain('| Slowest on main |');
  });
});

describe('the CLI', () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'device-time-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const ledger = (file, runs) =>
    writeFileSync(file, runs.map((r) => JSON.stringify(r)).join('\n') + '\n');
  function cli(candidate) {
    ledger(join(dir, 'run.jsonl'), candidate);
    for (let i = 0; i < 5; i++) {
      mkdirSync(join(dir, 'base', String(i)), { recursive: true });
      ledger(join(dir, 'base', String(i), 'runs.jsonl'), [run({ timings: [suite('A', 12300)] })]);
    }
    return spawnSync(
      'node',
      [
        SCRIPT,
        '--run',
        join(dir, 'run.jsonl'),
        '--baseline',
        join(dir, 'base'),
        '--summary',
        join(dir, 'summary.md'),
      ],
      { encoding: 'utf8' },
    );
  }

  it('exits 1 on a slower run and 0 on a matching one', () => {
    const slow = cli([run({ timings: [suite('A', 37700)] })]);
    expect(slow.status).toBe(1);
    expect(readFileSync(join(dir, 'summary.md'), 'utf8')).toContain(
      '### Device test time against main',
    );
    expect(cli([run({ timings: [suite('A', 12300)] })]).status).toBe(0);
  });

  it('exits 0 with no test:all record', () => {
    const r = cli([run({ variant: 'test:unit:sweep' })]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('No test:all record in this run; nothing to compare.');
  });
});
