/**
 * The ledger's reader. See `scripts/flake-baseline.js`.
 *
 * These gates exist because every version of this logic that lived as a DOC SNIPPET
 * was wrong: `variant === 'test:rta'` selected only the first run of a series, and
 * `outcome !== 'passed'` counted a crashed run as a failure. Both produced a
 * plausible number rather than an error, which is the whole reason the selection
 * moved into code, so the cases that used to be prose caveats are asserted here.
 */
import { describe, expect, it } from 'vitest';

import {
  FLAKE_VARIANTS,
  describeLedger,
  flakeUpperBound,
  ledgerFor,
  hourCrossings,
  reportBaseline,
  selectBaseline,
} from '../../../scripts/flake-baseline.js';

/** A ledger row with everything a baseline needs, overridable per case. */
const row = (over = {}) => ({
  run: 'test:rta',
  variant: 'test:rta',
  commit: 'abc1234',
  dirty: false,
  deviceKey: 'dev-a',
  outcome: 'passed',
  // `summarizeRun` writes this on every close, so a complete ledger line always
  // carries it. Cases that need an ABSENT flag delete it explicitly, below.
  crossedHourBoundary: false,
  // Likewise always written, and `[]` rather than absent BECAUSE it is a selection
  // key. See `runnerArgs` in `summarizeRun`.
  runnerArgs: [],
  ...over,
});

/** A row from before the flag existed, or a hand-edited one. */
const rowWithoutHourFlag = () => {
  const r = row();
  delete r.crossedHourBoundary;
  return r;
};

/** A row written before `runnerArgs` existed: every line in the ledger until 2026-09-07. */
const rowWithoutRunnerArgs = () => {
  const r = row();
  delete r.runnerArgs;
  return r;
};

const CRITERIA = { commit: 'abc1234', deviceKey: 'dev-a', variants: FLAKE_VARIANTS };

describe('selecting a baseline series', () => {
  it('excludes affected runs even when they fell back to the full suite', () => {
    const legacy = rowWithoutRunnerArgs();
    const affected = row({ variant: 'test:rta:affected' });
    const selection = selectBaseline([legacy, affected]);
    expect(selection.samples).toEqual([legacy]);
    expect(selection.excluded.otherVariant).toBe(1);
  });

  it('never counts a probe run', () => {
    const probe = row({ variant: 'rta:probe' });
    const sel = selectBaseline([row(), probe], CRITERIA);
    expect(sel.samples).not.toContain(probe);
    expect(sel.samples).toHaveLength(1);
  });

  it('counts a rate over the runs that reached a verdict', () => {
    const runs = [row(), row(), row({ outcome: 'failed' }), row()];
    const sel = selectBaseline(runs, CRITERIA);
    expect([sel.samples.length, sel.passed, sel.failed]).toEqual([4, 3, 1]);
    expect(sel.rate).toBeCloseTo(0.25);
  });

  it('keeps the `:fast` runs, which ARE the series from run 2 onwards', () => {
    // The trap the recipe shipped with: the protocol is one `test:rta` then
    // `test:rta:fast` for runs 2..N, so an equality filter reports a one-sample
    // baseline from a six-run series and nothing says so.
    const runs = [row(), ...Array.from({ length: 5 }, () => row({ variant: 'test:rta:fast' }))];
    expect(selectBaseline(runs, CRITERIA).samples).toHaveLength(6);
  });

  it('drops a non-sample from the population rather than counting it red', () => {
    // The second recipe bug: `outcome !== 'passed'` made a deploy 401 a failure. A
    // crashed run is not evidence about the app in either direction.
    const runs = [row(), row(), row({ outcome: 'crashed' }), row({ outcome: 'interrupted' })];
    const sel = selectBaseline(runs, CRITERIA);
    expect(sel.rate).toBe(0); // 0 of 2 samples, not 2 of 4
    expect(sel.excluded.nonSample).toBe(2);
    expect(sel.nonSampleOutcomes).toEqual({ crashed: 1, interrupted: 1 });
  });

  it('treats an unrecorded outcome as a non-sample, not as a pass', () => {
    // Every ledger line written before the field existed, plus anything a future
    // entry point forgets to label. Assuming `passed` is the reading that hides a
    // real failure.
    const sel = selectBaseline([row({ outcome: null }), row()], CRITERIA);
    expect(sel.samples).toHaveLength(1);
    expect(sel.nonSampleOutcomes).toEqual({ unrecorded: 1 });
  });

  it('separates runs on another device, which the other keys cannot', () => {
    // `variant` and `commit` are identical across a baseline's runs BY
    // CONSTRUCTION, so they are exactly the two keys that cannot catch a stray run
    // on a second Roku.
    const sel = selectBaseline([row(), row({ deviceKey: 'dev-b' })], CRITERIA);
    expect(sel.samples).toHaveLength(1);
    expect(sel.excluded.otherDevice).toBe(1);
  });

  it('excludes a dirty tree, whose commit does not describe the code that ran', () => {
    const sel = selectBaseline([row(), row({ dirty: true })], CRITERIA);
    expect(sel.samples).toHaveLength(1);
    expect(sel.excluded.dirty).toBe(1);
  });

  it('excludes a scoped run, which did not run the suite the rate is about', () => {
    // The gap this key closes: a `-t` run appends a line identical in every OTHER
    // filter key to a full suite, so it joined the population as a clean sample. Hit
    // live 2026-08-12: three targeted single-screen runs, each of which would have
    // counted, and only a moved `HEAD` excluded them by accident.
    const sel = selectBaseline(
      [row(), row({ runnerArgs: ['-t', 'moviesLibraryGenres'] })],
      CRITERIA,
    );
    expect(sel.samples).toHaveLength(1);
    expect(sel.excluded.scoped).toBe(1);
  });

  it('excludes on ANY forwarded arg, not on a list of the narrowing ones', () => {
    // Vitest narrows on eight flags and the set moves between majors, so an allowlist
    // here would silently stop matching and count a one-test run as a clean suite. The
    // conservative rule fails the other way: loudly, costing a sample. `--bail` is the
    // case that shows the difference: it truncates execution without narrowing intent.
    const runs = [
      row({ runnerArgs: ['screens.spec.js'] }),
      row({ runnerArgs: ['--shard', '1/4'] }),
      row({ runnerArgs: ['--bail', '1'] }),
      row({ runnerArgs: ['--reporter=verbose'] }),
    ];
    expect(selectBaseline(runs, CRITERIA).excluded.scoped).toBe(4);
  });

  it('names the args, since scoped is the one exclusion an operator may dispute', () => {
    // They know what they typed. Printing it lets them confirm the exclusion in the
    // line, and keeps the word honest on the case where it over-claims.
    const text = reportBaseline(
      selectBaseline([row(), row({ runnerArgs: ['-t', 'moviesLibraryGenres'] })], CRITERIA),
    ).join('\n');
    expect(text).toContain('1 scoped run (-t moviesLibraryGenres)');
  });

  it('names each distinct filter once, not once per run that used it', () => {
    const sel = selectBaseline(
      [
        row({ runnerArgs: ['-t', 'foo'] }),
        row({ runnerArgs: ['-t', 'foo'] }),
        row({ runnerArgs: ['bar.spec.js'] }),
      ],
      CRITERIA,
    );
    expect(sel.excluded.scoped).toBe(3);
    expect(reportBaseline(sel).join('\n')).toContain('3 scoped run (-t foo, bar.spec.js)');
  });

  it('counts a line from before the key as a full suite, unlike an absent outcome', () => {
    // On purpose the OPPOSITE reading from `outcome`, where absent means unknown and
    // therefore not a sample. Checked rather than assumed: all 26 lines in
    // `.device-runs/rta/runs.jsonl` on 2026-09-07 were full suites (1239-1390 s, plus
    // one 31 s interrupted and two blocked, already non-samples), so nothing
    // historical is silently admitted, and treating them as unknown would instead
    // invalidate every baseline taken to date.
    const sel = selectBaseline([rowWithoutRunnerArgs(), rowWithoutRunnerArgs()], CRITERIA);
    expect(sel.samples).toHaveLength(2);
    expect(sel.excluded.scoped).toBe(0);
  });

  it('attributes every excluded row to exactly one reason', () => {
    // So the counts sum to what was read: a reader can tell "my filter is too
    // tight" from "the ledger is empty", and neither reads as a rate.
    const runs = [
      row(),
      row({ commit: 'other' }),
      row({ deviceKey: 'dev-b' }),
      row({ variant: 'test:rta:tdd' }),
      row({ dirty: true }),
      row({ runnerArgs: ['-t', 'one test'] }),
      row({ outcome: 'crashed' }),
    ];
    const sel = selectBaseline(runs, CRITERIA);
    const total = Object.values(sel.excluded).reduce((a, b) => a + b, 0);
    expect(total + sel.samples.length).toBe(runs.length);
    expect(sel.excluded).toEqual({
      otherCommit: 1,
      otherDevice: 1,
      otherVariant: 1,
      dirty: 1,
      scoped: 1,
      nonSample: 1,
    });
  });

  it('filters on nothing it was not given, so one function backs both modes', () => {
    expect(
      selectBaseline([row(), row({ commit: 'other', deviceKey: 'dev-b' })], {}).samples,
    ).toHaveLength(2);
  });
});

describe('a selection that finds nothing', () => {
  it('reports no rate rather than NaN', () => {
    // `0/0` is the ordinary result of an over-tight filter, and as a percentage it
    // renders as a number, which is how an empty selection reads as an answer.
    const sel = selectBaseline([row({ dirty: true })], CRITERIA);
    expect(sel.rate).toBeNull();
    expect(sel.samples).toHaveLength(0);
  });

  it('says so in words, and does not print a percentage', () => {
    const text = reportBaseline(selectBaseline([row({ dirty: true })], CRITERIA)).join('\n');
    expect(text).toContain('no rate');
    expect(text).toContain('1 dirty tree');
    // No COMPUTED figure: the prose still says the words "not 0%", which is the
    // point being made rather than a result being reported.
    expect(text).not.toContain('flake rate');
    expect(text).not.toMatch(/=\s*[\d.]+%/);
  });
});

describe('the upper bound on a clean series', () => {
  // Derived here rather than copied from anywhere: a clean series of N runs bounds the
  // per-run flake probability, and no affordable N brings that bound near zero. This is
  // the claim a green baseline is allowed to make.
  it.each([
    [4, 0.53],
    [6, 0.39],
    [10, 0.26],
    [30, 0.1],
  ])('bounds %i clean runs at ~%f', (n, expected) => {
    expect(flakeUpperBound(0, n)).toBeCloseTo(expected, 2);
  });

  it('closed form for zero failures — 1 - 0.05^(1/n)', () => {
    // Cross-checks the bisection against the analytic answer it should reproduce.
    for (const n of [1, 5, 12, 40]) {
      expect(flakeUpperBound(0, n)).toBeCloseTo(1 - 0.05 ** (1 / n), 9);
    }
  });

  it('widens as failures appear, and is 1 when every run failed', () => {
    expect(flakeUpperBound(1, 10)).toBeGreaterThan(flakeUpperBound(0, 10));
    expect(flakeUpperBound(3, 3)).toBe(1);
  });

  it('has no bound to report without samples', () => {
    expect(flakeUpperBound(0, 0)).toBeNull();
  });

  it('refuses to let a clean series be reported as a measured zero', () => {
    const text = reportBaseline(
      selectBaseline(
        Array.from({ length: 6 }, () => row()),
        CRITERIA,
      ),
    ).join('\n');
    expect(text).toContain('0/6 = 0.0%');
    expect(text).toContain('95% upper bound 39.3%');
    expect(text).toContain('does not measure 0%');
  });
});

describe('describing a ledger nobody has filtered yet', () => {
  it('names the device keys, which are hashes a reader cannot guess', () => {
    const text = describeLedger([row(), row(), row({ deviceKey: 'dev-b' })]).join('\n');
    expect(text).toContain('dev-a ×2');
    expect(text).toContain('dev-b ×1');
  });

  it('labels a missing key rather than dropping the row from its tally', () => {
    const text = describeLedger([row({ commit: null, outcome: null })]).join('\n');
    expect(text.match(/\(unrecorded\)/g)).toHaveLength(2);
  });

  it('reads the tree state as words, since `dirty: false` is the useful one', () => {
    const text = describeLedger([row(), row({ dirty: true })]).join('\n');
    expect(text).toContain('clean ×1');
    expect(text).toContain('dirty ×1');
  });

  it('shows what each run ran, so a scoped line is visible before a series is named', () => {
    const text = describeLedger([row(), row({ runnerArgs: ['-t', 'genres'] })]).join('\n');
    expect(text).toContain('full suite ×1');
    expect(text).toContain('-t genres ×1');
  });

  it('distinguishes a pre-key line from one that declared no filter', () => {
    // `(unrecorded)` is where the rate mode's backfill assumption is visible rather
    // than buried: those lines are COUNTED as full suites, and a reader deserves to
    // see how many of them there are before trusting a number drawn from them.
    const text = describeLedger([rowWithoutRunnerArgs()]).join('\n');
    expect(text).toContain('(unrecorded) ×1');
    expect(text).not.toContain('full suite');
  });
});

describe('the hourly reset, which invalidates a series without changing any run', () => {
  const crossing = (n) => Array.from({ length: n }, () => row({ crossedHourBoundary: true }));
  const inside = (n) => Array.from({ length: n }, () => row({ crossedHourBoundary: false }));
  const rate = (runs) => reportBaseline(selectBaseline(runs, CRITERIA)).join('\n');

  it('counts crossings over the SAMPLES, not the whole ledger', () => {
    // A run excluded for a dirty tree cannot contaminate a rate it is not in.
    const runs = [...inside(2), row({ dirty: true, crossedHourBoundary: true })];
    expect(hourCrossings(selectBaseline(runs, CRITERIA).samples).crossed).toBe(0);
  });

  it('warns on the rate, naming the proportion the operator has to judge', () => {
    const text = rate([...crossing(3), ...inside(5)]);
    expect(text).toContain('3 of 8 samples crossed the top of the hour');
    expect(text).toContain('measures the fixture, not the app');
  });

  it('warns WITHOUT excluding — the population is untouched', () => {
    // Dropping them would shrink n and widen the bound without saying why.
    const sel = selectBaseline([...crossing(3), ...inside(5)], CRITERIA);
    expect(sel.samples).toHaveLength(8);
    expect(reportBaseline(sel).join('\n')).toContain('8 = 0.0%');
  });

  it('stays silent when no sample crossed — silence is the clean signal', () => {
    expect(rate(inside(4))).not.toMatch(/top of the hour/);
  });

  it('counts an ABSENT flag separately rather than reading it as "did not cross"', () => {
    // `summarizeRun` writes the field on every close, so absence means a hand-edited
    // or truncated line. Treating unknown as false is the assume-the-good-case move
    // this field exists to prevent.
    const { crossed, unknown } = hourCrossings([rowWithoutHourFlag(), row()]);
    expect([crossed, unknown]).toEqual([0, 1]);
    expect(rate([rowWithoutHourFlag(), ...inside(3)])).toContain('did not record the flag');
  });

  it('does not count a crossed sample whose server does not reset', () => {
    const { crossed, unknown } = hourCrossings([
      row({ crossedHourBoundary: true, serverResetsHourly: false }),
      row({ crossedHourBoundary: true }),
    ]);
    expect([crossed, unknown]).toEqual([1, 0]);
  });

  it('shows the split in describe mode, before a series has been named', () => {
    const text = describeLedger([...crossing(1), ...inside(2)]).join('\n');
    expect(text).toContain('crossed :00 ×1');
    expect(text).toContain('inside one hour ×2');
  });
});

describe('which ledger a run kind reads', () => {
  it('derives the path from the record module, with no second mapping', () => {
    expect(ledgerFor('test:rta')).toBe('.device-runs/rta/runs.jsonl');
    expect(ledgerFor('run-roku-tests')).toBe('.device-runs/device/runs.jsonl');
  });
});
