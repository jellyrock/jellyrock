/**
 * The run ledger's READER: turn N recorded runs into a flake rate you can defend.
 *
 *   npm run flake-baseline                                  describe the ledger
 *   npm run flake-baseline -- --commit HEAD --device <key>  compute a rate
 *   npm run flake-baseline -- --run run-roku-tests          the Rooibos ledger
 *
 * ## Why this is code and not a snippet in the docs
 *
 * It was a snippet, in two places, and it was WRONG in three different ways inside
 * one PR cycle: it filtered `variant === 'test:rta'` while the protocol says to use
 * `test:rta:fast` for runs 2..N (so it selected exactly the first run and reported a
 * one-sample baseline); it counted `outcome !== 'passed'` as a failure while the run
 * summary told the operator to exclude a crashed run; and the copy in the project
 * plan still carried the second bug after the doc copy was fixed. Every one of those
 * produced a plausible-looking number rather than an error.
 *
 * None of them were bugs in the ledger. They were bugs in a recipe a human retypes,
 * which is the shape of work that belongs in a script: one correct output for a
 * given input, run ~10 times per baseline series, and regression-testable. The docs
 * now explain WHY the filter is what it is and point here for the filter itself.
 *
 * ## Why the exclusions are output, not a silent `filter`
 *
 * The selection is strict on purpose (six keys, and a run must satisfy all of
 * them), so the ordinary failure is selecting FEWER runs than you think, or none.
 * A bare `filter` reports that as a small number or a `NaN`, both of which read as
 * an answer. Every excluded row is therefore counted and attributed, and a
 * zero-sample selection refuses to produce a rate at all.
 */
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import { readRuns, runDir, RUN_OUTCOMES, SAMPLE_OUTCOMES } from './run-record.js';
import { AFFECTED_VARIANT } from './lib/rta-execution.js';

/**
 * The variants that measure the same thing for a FLAKE rate.
 *
 * The protocol is one `test:rta` followed by `test:rta:fast` for runs 2..N, so that
 * the series measures one binary instead of N rebuilds of it. That means the
 * series spans two variant names by construction, and an equality filter on either
 * one silently reports a fraction of the runs taken. They are not interchangeable
 * for a DURATION comparison: `:fast` skips the deploy and is tens of seconds shorter.
 */
export const FLAKE_VARIANTS = ['test:rta', 'test:rta:fast'];

/** The ledger a run kind appends to, derived from `runDir`, never a second mapping. */
export const ledgerFor = (run) =>
  path.join('.device-runs', path.basename(runDir(run)), 'runs.jsonl');

/**
 * Partition a ledger into the runs a baseline may count and the runs it may not.
 *
 * Every criterion is optional: omit one and it does not filter, which is what lets
 * the same function back both the describe mode and the rate mode. Each excluded row
 * is attributed to exactly ONE reason, first match wins, ordered from "not this
 * series at all" to "this series, but not usable evidence", so the counts sum to
 * the rows read and a reader can see which criterion is doing the work.
 */
export function selectBaseline(runs, { commit, deviceKey, variants } = {}) {
  const wanted = variants ? new Set(variants) : undefined;
  const excluded = {
    otherCommit: 0,
    otherDevice: 0,
    otherVariant: 0,
    dirty: 0,
    scoped: 0,
    nonSample: 0,
  };
  const nonSampleOutcomes = {};
  const scopedArgs = [];
  const samples = [];

  for (const r of runs) {
    if (commit !== undefined && r.commit !== commit) excluded.otherCommit++;
    else if (deviceKey !== undefined && r.deviceKey !== deviceKey) excluded.otherDevice++;
    else if (r.variant === AFFECTED_VARIANT || (wanted && !wanted.has(r.variant))) {
      excluded.otherVariant++;
    }
    // A dirty tree is excluded rather than recorded-and-mixed because `dirty: true`
    // carries no content hash: two dirty runs are not provably the same code, which
    // is the one thing a baseline's `commit` key exists to establish.
    else if (r.dirty) excluded.dirty++;
    // A run that forwarded ANY argument to the test runner did not run the suite this
    // rate is about. Sits between `dirty` and `nonSample` because that is the
    // progression: wrong code, then wrong SUITE, then no verdict.
    //
    // ANY argument, not a list of the scope-narrowing ones. Vitest 4.1.10 narrows on
    // eight (positional filters, `-t`, `--dir`, `--shard`, `--changed`, `--exclude`,
    // `--project`, `--tagsFilter`) and the set moves between majors, so an allowlist
    // here would quietly stop matching and count a one-test run as a clean suite,
    // silently, which is the failure `runnerArgs` was added to close. The conservative
    // rule fails the other way: a purely non-narrowing flag costs a sample, LOUDLY,
    // with the args printed beside the count. (It also catches `--bail`, which
    // truncates execution without narrowing intent, which an allowlist would not have.)
    //
    // Not overridable, on purpose. The recovery for a lost sample is to re-run
    // without the flag; the recovery for a wrong number nobody questioned is nothing.
    // This file's own header is a list of three selection recipes that each produced a
    // plausible number rather than an error, and a fourth knob is a fourth chance.
    //
    // An ABSENT `runnerArgs` is a line written before the key existed and counts as
    // unscoped. Checked rather than assumed: every one of the 26 lines in
    // `.device-runs/rta/runs.jsonl` on 2026-09-07 was a full suite (1239–1390 s, plus
    // one 31 s `interrupted` and two `blocked`, all already non-samples), so no
    // historical line is being silently admitted. This is the opposite reading from
    // `outcome`, where absent means unknown and therefore not a sample: there the
    // population was mixed.
    else if (r.runnerArgs?.length) {
      excluded.scoped++;
      scopedArgs.push(r.runnerArgs.join(' '));
    } else if (!SAMPLE_OUTCOMES.has(r.outcome)) {
      excluded.nonSample++;
      const key = r.outcome ?? 'unrecorded';
      nonSampleOutcomes[key] = (nonSampleOutcomes[key] || 0) + 1;
    } else samples.push(r);
  }

  const failed = samples.filter((r) => r.outcome === RUN_OUTCOMES.FAILED).length;
  return {
    samples,
    passed: samples.length - failed,
    failed,
    // `null`, never `NaN`: an empty selection is the ordinary outcome of an
    // over-tight filter, and `0/0` printed as a percentage reads like a result.
    rate: samples.length ? failed / samples.length : null,
    excluded,
    nonSampleOutcomes,
    // Distinct, in first-seen order: the operator needs to know WHICH filter cost them
    // a sample, and a series carries few distinct arg sets. De-duplicated because three
    // takes of the same `-t` should read as one reason, not three.
    scopedArgs: [...new Set(scopedArgs)],
  };
}

/** P(X <= k) for X ~ Binomial(n, p), summed iteratively so no factorial overflows. */
function binomialCdf(k, n, p) {
  if (p <= 0) return 1;
  if (p >= 1) return k >= n ? 1 : 0;
  let term = (1 - p) ** n; // i = 0
  let sum = term;
  for (let i = 1; i <= k; i++) {
    term *= ((n - i + 1) / i) * (p / (1 - p));
    sum += term;
  }
  return Math.min(1, sum);
}

/**
 * The one-sided Clopper–Pearson upper bound on the true flake probability.
 *
 * This exists because the interesting result is the one the point estimate cannot
 * express: **a clean series does not measure a 0% flake rate.** Six green runs bound
 * the per-run probability at 39%, ten at 26%, thirty at 10%. So "0/8, we fixed it"
 * is a claim the data does not support, and no affordable N makes it one. Reporting
 * the bound beside the estimate is what keeps a green series honest, and it is also
 * why a single RED run is worth so much more than one more green one.
 *
 * Solved by bisection on `binomialCdf`, which is monotone decreasing in `p`; exact
 * to ~1e-30 in 100 halvings, and `n` here is single digits.
 */
export function flakeUpperBound(failures, n, confidence = 0.95) {
  if (!n) return null;
  if (failures >= n) return 1;
  const alpha = 1 - confidence;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (binomialCdf(failures, n, mid) > alpha) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

const pct = (x) => `${(x * 100).toFixed(1)}%`;

/** `a ×2   b ×1`, commonest first: one describe-mode row per filter key. */
function tally(runs, valueOf) {
  const counts = {};
  for (const r of runs) {
    const k = valueOf(r) ?? '(unrecorded)';
    counts[k] = (counts[k] || 0) + 1;
  }
  return (
    Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `${k} ×${n}`)
      .join('   ') || '(none)'
  );
}

/**
 * What is IN the ledger, for before a series has been named.
 *
 * One row per selection key, because the keys are exactly what the operator has to
 * supply and the ledger records a device as a HASH, so without this, learning the
 * value to filter on means running `device:status` against each Roku in turn.
 */
export function describeLedger(runs) {
  return [
    `  variant     ${tally(runs, (r) => r.variant)}`,
    `  device      ${tally(runs, (r) => r.deviceKey)}`,
    `  commit      ${tally(runs, (r) => r.commit)}`,
    `  outcome     ${tally(runs, (r) => r.outcome)}`,
    `  tree        ${tally(runs, (r) => (r.dirty == null ? null : r.dirty ? 'dirty' : 'clean'))}`,
    // WHAT each run ran, which `variant` cannot say. See `runnerArgs` in
    // `summarizeRun`. `(unrecorded)` here is a line from before the key existed, not a
    // run that declared nothing; the rate mode counts those as full suites, and this
    // row is where that assumption is visible rather than buried.
    `  scope       ${tally(runs, (r) =>
      r.runnerArgs === undefined
        ? null
        : r.runnerArgs.length
          ? r.runnerArgs.join(' ')
          : 'full suite',
    )}`,
    // Not a selection key like the rows above: you cannot filter on it, and the
    // rate mode warns rather than excludes. It is here because it is the one
    // property of a run that invalidates a series without changing any of them.
    `  hour        ${tally(runs, (r) =>
      r.serverResetsHourly === false
        ? 'no reset'
        : r.crossedHourBoundary == null
          ? null
          : r.crossedHourBoundary
            ? 'crossed :00'
            : 'inside one hour',
    )}`,
  ];
}

/**
 * How many of a selection ran across the demo server's hourly reset. A sample whose server
 * does not reset (`serverResetsHourly: false`) counts toward neither number.
 *
 * Counted over SAMPLES, not over the whole ledger: a run excluded for a dirty tree
 * or a wrong commit cannot contaminate a rate it is not in.
 *
 * `crossedHourBoundary` is written by `summarizeRun` on every close, so an absent
 * value means a hand-edited or truncated line rather than a run that did not cross.
 * Counted separately for that reason: treating unknown as `false` is precisely the
 * "silently assume the good case" move this whole field exists to prevent.
 */
export function hourCrossings(samples) {
  let crossed = 0;
  let unknown = 0;
  for (const r of samples) {
    if (r.serverResetsHourly === false) continue;
    if (r.crossedHourBoundary === true) crossed++;
    else if (r.crossedHourBoundary == null) unknown++;
  }
  return { crossed, unknown };
}

/**
 * The variants whose spec files each ran in full: the run-to-run series and the affected
 * subset. An allowlist, so a new variant (a probe, a capture) stays out until someone
 * decides it measures the same thing.
 */
export const SPEC_VARIANTS = [...FLAKE_VARIANTS, AFFECTED_VARIANT];

/** Every checkout of this repo (`git worktree list`), the main clone first. */
export function listCheckouts(git = (args) => execFileSync('git', args, { encoding: 'utf8' })) {
  return git(['worktree', 'list', '--porcelain'])
    .split('\n')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => line.slice('worktree '.length));
}

/**
 * One ledger read from every checkout, since each keeps its own. A run seen twice (a
 * copied ledger) counts once: no two runs share a device and a start time.
 */
export function readPooledRuns(relative, checkouts = listCheckouts()) {
  const seen = new Set();
  const runs = [];
  for (const file of new Set(checkouts.map((checkout) => path.join(checkout, relative)))) {
    for (const r of readRuns(file)) {
      const key = `${r.deviceKey}|${r.startedAt}`;
      if (seen.has(key)) continue;
      seen.add(key);
      runs.push(r);
    }
  }
  return runs;
}

/**
 * A spec's clean runs on one device, newest first. A run counts when it reached a verdict on
 * a clean tree and the spec file passed or failed in it. `full` says whether the run ran the
 * whole file: a positional runner argument only picks files, while any flag can pick cases
 * inside one (`-t`). `args` keeps the exact arguments, so two runs compare as the same
 * selection only when they match.
 */
export function specSamples(runs, { spec, deviceKey }) {
  const samples = [];
  for (const r of runs) {
    if (r.deviceKey !== deviceKey || r.dirty !== false) continue;
    if (!SPEC_VARIANTS.includes(r.variant) || !SAMPLE_OUTCOMES.has(r.outcome)) continue;
    const entry = r.timings?.find((timing) => timing.name === spec);
    if (entry?.state !== 'passed' && entry?.state !== 'failed') continue;
    const tests =
      entry.state === 'failed'
        ? (r.failures ?? []).filter((f) => f.file === spec && f.test).map((f) => f.test)
        : [];
    samples.push({
      commit: r.commit,
      startedAt: r.startedAt,
      state: entry.state,
      args: (r.runnerArgs ?? []).join(' '),
      full: !r.runnerArgs?.some((arg) => arg.startsWith('-')),
      tests,
    });
  }
  return samples.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
}

/**
 * The spec file a `--spec` argument names: a whole repo-relative path or a whole file name,
 * never a longer name that merely ends with it (`page-settings.spec.js` is not
 * `home-page-settings.spec.js`).
 */
export function resolveSpec(runs, specArg) {
  return runs
    .flatMap((r) => r.timings ?? [])
    .map((timing) => timing.name)
    .find((name) => name === specArg || name?.endsWith(`/${specArg}`));
}

/** Whether a ledger commit (a short SHA) is the checked-out commit. */
export function headMatcher(git = (args) => execFileSync('git', args, { encoding: 'utf8' })) {
  const head = git(['rev-parse', 'HEAD']).trim();
  return (commit) => Boolean(commit) && head.startsWith(commit);
}

/**
 * What a spec's samples show: the full-file runs at this commit, and every commit where the
 * same arguments both passed and failed, newest first. A split is the proof of a flaky test
 * that needs no guess about which commits hold the same code: it is one commit.
 */
export function specHistory(samples, isHead) {
  const atHead = samples.filter((s) => s.full && isHead(s.commit));
  const groups = new Map();
  for (const s of samples) {
    const key = `${s.commit}|${s.args}`;
    const group = groups.get(key) ?? {
      commit: s.commit,
      args: s.args,
      passed: 0,
      failed: 0,
      samples: [],
    };
    group[s.state]++;
    group.samples.push(s);
    groups.set(key, group);
  }
  const splits = [...groups.values()].filter((group) => group.passed && group.failed);
  const failedTests = new Map();
  for (const s of new Set([...atHead, ...splits.flatMap((group) => group.samples)])) {
    for (const test of s.tests) failedTests.set(test, (failedTests.get(test) ?? 0) + 1);
  }
  return {
    atHead: { runs: atHead.length, failed: atHead.filter((s) => s.state === 'failed').length },
    splits: splits.map(({ commit, args, passed, failed, samples: grouped }) => ({
      commit,
      args,
      passed,
      failed,
      at: grouped[0].startedAt,
    })),
    failedTests: [...failedTests].sort((a, b) => b[1] - a[1]),
  };
}

/**
 * Lines for each spec's clean history. There is no rate across commits, because this repo
 * squash-merges and so no set of commits is known to hold the same code. A spec that passed
 * and failed at one commit with the same arguments needs no such guess: the code and the
 * selection were the same, so they did not decide the result. A spec that never failed folds
 * into one line so a red spec stays easy to find.
 */
export function reportSpecHistory(rows, { full = false } = {}) {
  const lines = ['Spec history: clean runs on this device, from every checkout of this repo'];
  let passedAtHead = 0;
  let noRun = 0;
  for (const { spec, history } of rows) {
    const { atHead, splits, failedTests } = history;
    if (!full && !atHead.failed && !splits.length) {
      if (atHead.runs) passedAtHead++;
      else noRun++;
      continue;
    }
    lines.push(path.basename(spec));
    lines.push(
      atHead.runs
        ? `  this commit   ${atHead.runs - atHead.failed} of ${atHead.runs} passed; 95% upper bound on the failure rate ${pct(flakeUpperBound(atHead.failed, atHead.runs))}`
        : '  this commit   no clean full-file run yet',
    );
    if (splits.length) {
      const [newest, ...others] = splits;
      lines.push(
        `  flaky         passed and failed at ${newest.commit.slice(0, 9)} on ${String(newest.at).slice(0, 10)} with the same arguments (${newest.passed} passed, ${newest.failed} failed)${
          others.length ? `, and at ${others.length} other commit(s)` : ''
        }`,
      );
      if (newest.args) lines.push(`                arguments: ${newest.args}`);
    }
    if (failedTests.length) {
      lines.push(
        `  failed tests  ${failedTests
          .slice(0, 3)
          .map(([test, count]) => `"${test}" ×${count}`)
          .join(' · ')}`,
      );
    }
  }
  if (passedAtHead) {
    lines.push(`${passedAtHead} other spec(s): passed every clean run at this commit, never split`);
  }
  if (noRun) lines.push(`${noRun} spec(s): no clean full-file run at this commit, never split`);
  lines.push('One spec on demand: npm run flake-baseline -- --spec <file> --device <key>');
  return lines;
}

/** Lines reporting a selected series: what counted, what did not, and the rate. */
export function reportBaseline(result) {
  const { samples, passed, failed, rate, excluded, nonSampleOutcomes, scopedArgs = [] } = result;
  const reasons = [
    [excluded.otherCommit, 'other commit'],
    [excluded.otherDevice, 'other device'],
    [excluded.otherVariant, 'other variant'],
    [excluded.dirty, 'dirty tree'],
    // The args are named, not only counted, because "scoped" is the ONE exclusion an
    // operator may believe is wrong: they know what they typed. Printing it lets them
    // confirm it in the line rather than re-reading the ledger, and it is also what
    // keeps the word honest on the case it over-claims: a run excluded for a purely
    // non-narrowing flag says so, right there.
    [excluded.scoped, `scoped run${scopedArgs.length ? ` (${scopedArgs.join(', ')})` : ''}`],
    [
      excluded.nonSample,
      `not a sample (${Object.entries(nonSampleOutcomes)
        .map(([k, n]) => `${n} ${k}`)
        .join(', ')})`,
    ],
  ]
    .filter(([n]) => n > 0)
    .map(([n, why]) => `${n} ${why}`);

  const lines = [
    `  samples     ${samples.length}${samples.length ? `   (${passed} passed, ${failed} failed)` : ''}`,
    `  excluded    ${Object.values(excluded).reduce((a, b) => a + b, 0)}${
      reasons.length ? `   ${reasons.join(' · ')}` : ''
    }`,
    '',
  ];

  if (rate === null) {
    lines.push(
      '  no rate — 0 runs selected. A rate over zero runs is not 0%; it is not a rate.',
      '  Widen the selection, or take the series: one `test:rta` then `test:rta:fast` for runs 2..N.',
    );
    return lines;
  }

  const bound = flakeUpperBound(failed, samples.length);
  lines.push(
    `  flake rate  ${failed}/${samples.length} = ${pct(rate)}   95% upper bound ${pct(bound)}`,
  );

  // Warned, never excluded, and printed BEFORE the clean-series note, because it
  // qualifies the number both of those lines are about.
  //
  // Not an exclusion because whether it invalidates the series depends on the
  // PROPORTION, which is a judgment the operator can only make with the count in
  // front of them: 1 of 8 is noise, 5 of 8 is measuring the fixture. Dropping them
  // silently would also shrink the population, which widens the bound without
  // saying why.
  //
  // This exists because everything above it is exact and this was not reported at
  // all: a series could carry a rate AND a 95% bound with no signal that most of it
  // straddled a reset. A confidence interval over a contaminated population
  // reads as rigor, which is worse than no tool.
  const { crossed, unknown } = hourCrossings(samples);
  if (crossed || unknown) {
    const parts = [];
    if (crossed) parts.push(`${crossed} of ${samples.length} samples crossed the top of the hour`);
    if (unknown) parts.push(`${unknown} did not record the flag (hand-edited line?)`);
    lines.push(
      `  ⚠ ${parts.join('; ')}.`,
      `  The demo server resets then, so those ran against a fixture that changed underneath`,
      `  them. NOT excluded — whether it matters is the proportion, which is a judgment only`,
      `  you can make: a rate drawn mostly from crossing runs measures the fixture, not the app.`,
    );
  }

  if (failed === 0) {
    // The instruction this replaces lived in a local planning note as a note-to-self,
    // which is the wrong place for the one conclusion a clean series most invites getting
    // wrong: it belongs in the output, where whoever reads the number reads it too.
    lines.push(
      `  A clean series BOUNDS the rate, it does not measure 0% — report "consistent with`,
      `  fixed, upper bound ${pct(bound)}", never a measured zero. One red run would say far more.`,
    );
  }
  return lines;
}

// ── CLI ──────────────────────────────────────────────────────────────────────
if (process.argv[1] && import.meta.url === `file://${path.resolve(process.argv[1])}`) {
  const argv = process.argv.slice(2);
  const arg = (name) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };

  const run = arg('run') || 'test:rta';
  const deviceKey = arg('device');
  let commit = arg('commit');
  // `HEAD` resolved here rather than made the default: defaulting would mean the
  // no-argument invocation silently selects a series, and the no-argument
  // invocation's job is to show you what is in the ledger before you filter it.
  if (commit === 'HEAD') {
    commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  }

  const specArg = arg('spec');
  if (specArg !== undefined) {
    if (!deviceKey) {
      console.log('--spec needs --device <key>; device keys come from npm run device:status.');
      process.exit(1);
    }
    const pooled = readPooledRuns(ledgerFor(run));
    const spec = resolveSpec(pooled, specArg);
    const samples = spec ? specSamples(pooled, { spec, deviceKey }) : [];
    if (!samples.length) {
      console.log(`no clean run of ${specArg} on ${deviceKey}`);
      process.exit(0);
    }
    const rows = [{ spec, history: specHistory(samples, headMatcher()) }];
    for (const line of reportSpecHistory(rows, { full: true })) console.log(line);
    process.exit(0);
  }

  const file = ledgerFor(run);
  const runs = readRuns(file);
  console.log(`${file} — ${runs.length} line(s)`);

  if (!runs.length) {
    console.log('  empty — no run has closed against this ledger yet.');
  } else if (commit === undefined && deviceKey === undefined) {
    console.log('');
    for (const line of describeLedger(runs)) console.log(line);
    console.log('');
    console.log('  Name a series to get a rate:  --commit <sha|HEAD> --device <key>');
    console.log('  Device keys come from `npm run device:status`.');
  } else {
    // Defaulted only for the RTA ledger, whose two-variant protocol is a documented
    // trap. The Rooibos ledger carries `test:unit` / `test:integration` / `test:all`
    // (different SUITES, not one suite deployed two ways), so guessing a set there
    // would silently mix them. Left unfiltered instead, and named as such.
    const variants =
      arg('variant')?.split(',') ?? (run === 'test:rta' ? FLAKE_VARIANTS : undefined);
    console.log(
      `  selecting   commit ${commit ?? 'any'} · device ${deviceKey ?? 'any'} · variants ${
        variants ? variants.join(', ') : 'any'
      }`,
    );
    console.log('');
    for (const line of reportBaseline(selectBaseline(runs, { commit, deviceKey, variants })))
      console.log(line);
  }
}
