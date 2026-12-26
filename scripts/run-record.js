/**
 * The run record: what a device run leaves behind about itself.
 *
 * Every entry point that claims the device (`rta-run`, `capture-screenshots`,
 * `demo`, `run-roku-tests`, `measure`) opens with `beginRun` and closes with the
 * `close()` on the handle it returns. In between it may append failure records; the
 * close folds them in, appends the run to a ledger, and prints a summary.
 *
 * `close()` carries the lock, run kind, origin and watch-mode flag from the open,
 * so no caller restates them. `beginRun` also arms a `process.on('exit')` net that
 * closes a run whose entry point never got to. Some entry points hand their exit
 * to a signal handler ending in `process.exit()`, and that interrupt path cannot
 * fold itself. See `armCloseOnExit`.
 *
 * ## Why this is not in `tests/rta/lib/diagnostics.js`
 *
 * It started there, with the RTA failure capture. It does not belong there: the
 * Rooibos runner (`run-roku-tests.js`) wants the run window too. #800 went red on
 * `SessionManagement.spec.bs` -> "connects to Jellyfin stable demo server", a
 * ROOIBOS test hitting the same fixture, and re-deriving that is the stated
 * prerequisite for the flake baseline. Importing an RTA test lib from it would
 * also drag the whole `roku-test-automation` client into a runner that drives the
 * device over telnet and never touches ODC. So the record lives here, beside
 * `device-lock.js` (its other cross-tree sibling), and knows nothing about
 * devices; `diagnostics.js` owns the RTA-specific capture and imports this.
 *
 * ## Why the directory is per RUN KIND
 *
 * `writeRunMeta` is a full OVERWRITE and every entry point used to share
 * `out/rta/run-meta.json`. So a `npm run test:unit` between two RTA runs silently
 * destroyed the first one's record. That was survivable while the file held only
 * lock provenance. It is not now that it carries folded failure records and the
 * flake baseline reads them back.
 *
 * It also closes the standing "`run-roku-tests.js` is the Rooibos runner and
 * writes to a path named `rta/`" residual: it now writes under `device/`.
 *
 * ## The ledger
 *
 * `run-meta.json` is THIS run; `runs.jsonl` accumulates every run and is never
 * reset. The baseline aggregates N back-to-back suites, and without the ledger
 * that means "copy a file aside after each run, and lose the run if you forget
 * once": deterministic bookkeeping done by a human N times over.
 *
 * It lives under the device state root (`deviceStateRoot()`), not `out/`, because every
 * `build*` script a device run uses starts with `rimraf build/ out/`.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { writeRunMeta } from './device-lock.js';
import { matchFailure } from './lib/known-failures.js';
import { deviceStateRoot } from './lib/device-state-path.cjs';

/**
 * Run kind -> record directory, under `out/` and relative to cwd (every entry
 * point runs from the repo root).
 */
const RUN_DIRS = Object.freeze({
  'test:rta': 'rta',
  'test:rta:tdd': 'rta',
  'capture-screenshots': 'screenshots',
  demo: 'demo',
  'run-roku-tests': 'device',
  measure: 'measure',
});

/**
 * An UNMAPPED run kind gets its own sanitized directory rather than falling back
 * to `out/rta/`. A default that aliases onto a known kind is exactly the clobber
 * this split exists to remove, and it would come back silently.
 */
export function runDir(run) {
  const known = RUN_DIRS[run];
  if (known) return path.join('out', known);
  return path.join('out', `run-${String(run || 'unknown').replace(/[^a-zA-Z0-9._-]/g, '-')}`);
}

let activeRunDir;

/**
 * Resolve this process's record directory.
 *
 * Three sources, in order. `beginRun` sets it for an entry point that owns its own
 * run. A spawned child gets it through `RTA_RUN_DIR`, since a separate process cannot
 * inherit module state from the parent. The `out/rta` default keeps a bare READ
 * honest for anything driving the harness without a run lifecycle at all.
 *
 * That default is asymmetric with `writeRunMeta`, which refuses one: without a
 * lifecycle, only a read reaches it (`runsLedgerPath` from a test, say), so a wrong
 * guess here misfiles a read at worst. `writeRunMeta` writes for every entry point,
 * and it overwrites: a wrong guess there destroys a record instead of misfiling a
 * read. Precedence is pinned by tests; do not add a default to the write side.
 */
export function getRunDir() {
  return activeRunDir || process.env.RTA_RUN_DIR || path.join('out', 'rta');
}

let activeDeviceKey;

/**
 * WHERE this run's own records live: outside `out/`, and scoped to the DEVICE.
 *
 * ## Why not `out/<kind>/`, which is where these used to be
 *
 * The reasoning that put them there was "they are truncated at open anyway, so a
 * preceding wipe costs nothing". That is true of ONE run at a time and false the
 * moment two overlap, which the locking model explicitly permits: the device lock
 * is keyed per DEVICE, so two runs from one checkout against two Rokus both acquire
 * cleanly. Then each one's `npm run build` opens with `rimraf out/` and deletes
 * the OTHER's in-flight `failures.jsonl`, while both append to the same file in
 * between.
 *
 * Observed 2026-08-23, both arms in the ledger: a `.177` run (21:04 to 21:24) and a
 * `.178` run (21:18 to 21:37) overlapped; the `.178` run hit a real failure at 21:19,
 * the `.177` run closed first and folded that failure into ITS summary, and the run
 * that actually failed closed with `failures: []`. Net result was a `passed` ledger
 * row carrying someone else's failure and a failed run with no device dump at all,
 * the exact artifact every `diagnosedError` call site exists to guarantee.
 *
 * So the per-run files move next to the ledger, which is already outside `out/` for
 * a version of this same reason, and gain a device segment. The LEDGER itself stays
 * one file per run kind (`ledgerPath` below is not device-scoped, on purpose): an
 * N-run baseline reads across devices, and fragmenting it per device would make the
 * accumulator unreadable to answer the question it exists for.
 *
 * `RTA_DEVICE_KEY` is already carried to child processes: `beginRun` puts it there
 * so `sessionDeviceId` can keep two devices from authenticating as one client. That
 * is the same concurrency this fixes, one layer down, so the channel is reused
 * rather than duplicated. `shared` is the honest label when there is no key (the
 * degraded-lock path): one run without a device identity cannot collide with
 * another that also lacks one any worse than it already did.
 */
function deviceScope() {
  return activeDeviceKey || process.env.RTA_DEVICE_KEY || 'shared';
}

let activeRecordDir;

/**
 * The durable location for a run that OWNS its records. `beginRun` resolves this
 * once and hands it to the handle and the child.
 *
 * Split out from `recordDir` on purpose. `recordDir` answers "where do MY records
 * go", and for a process with no run that answer is "nowhere durable"; this answers
 * "where would a run's records go", which is a different question and the only one
 * `beginRun` is asking. Folding them cost a real bug in review: `beginRun` derived
 * its directory by calling `recordDir()`, so the moment that gained a no-run
 * fallback, every real run's records went to the throwaway path instead.
 */
function derivedRecordDir() {
  return path.join(deviceStateRoot(), path.basename(getRunDir()), 'runs', deviceScope());
}

/**
 * Resolve this process's record directory, on the same three-source precedence
 * `getRunDir` uses and for the same reasons: `beginRun` sets it for an entry point
 * that owns a run, `RTA_RECORD_DIR` is the only channel a spawned child (or a test
 * redirecting records into a tmpdir) has, and the derived default keeps a bare read
 * honest.
 *
 * It is a SEPARATE channel from `RTA_RUN_DIR` rather than a reuse of it, because
 * the two now answer different questions: `getRunDir()` is still "this run's
 * directory under `out/`", which the ledger reads for the run KIND, while this is
 * "where this run's records go" and must not be under `out/` at all.
 */
export function recordDir() {
  if (activeRecordDir) return activeRecordDir;
  if (process.env.RTA_RECORD_DIR) return process.env.RTA_RECORD_DIR;
  // NO RUN CONTEXT, so there is nothing to record against, and the write goes
  // somewhere throwaway rather than into the durable tree.
  //
  // Records belong to a RUN. `beginRun` sets the first branch and hands the second to
  // its child; a process with neither is a unit test, or someone poking at the module.
  // Before the records moved out of `out/`, such a write was swept by the next
  // `npm run build` and nobody noticed. Moving them here removed that sweep without
  // replacing it, and it bit immediately: two intermediate states during the same
  // session (2026-08-24) left 124 stray directories under `.device-runs/` (named after test
  // tmpdirs, because the derivation reads `basename(getRunDir())`), which had to be
  // hand-cleaned. That is the whole justification; it is not a hypothetical.
  //
  // A throwaway path rather than a refusal, so read/write stay symmetric: a caller
  // that writes and reads back in the same process still works, and the OS clears it.
  return path.join(os.tmpdir(), 'jellyrock-records-no-run', String(process.pid));
}

/** This run's failure records: one JSON line each, appended by the process that hit them. */
export const failuresPath = () => path.join(recordDir(), 'failures.jsonl');
const runMetaPath = () => path.join(recordDir(), 'run-meta.json');

/**
 * Root for the ACCUMULATING record, which is not under `out/`, on purpose.
 *
 * `out/` is the build output directory, and every `build*` npm script a device run
 * uses opens with `npx rimraf build/ out/`. Since `npm run test:rta` (and
 * `screenshots:capture`, and `test:unit`) build first, a ledger under `out/` was
 * deleted immediately before each run that was supposed to append to it, so the
 * documented N-run baseline would have ended with exactly ONE line. The per-run
 * files were once kept there on the reasoning that they are truncated at open anyway;
 * overlapping runs broke that, and they moved here too (see `deviceScope`). A file
 * whose contract is "never reset" could never live there.
 */
const activeLedgerRoot = () => activeAttemptDir ?? deviceStateRoot();

/**
 * The ACCUMULATOR: one line per completed run, never reset.
 *
 * Keyed off the run directory's own name, so it stays per-run-kind without
 * introducing a second mapping to keep in sync: `out/rta` -> `<state root>/rta`.
 */
export const runsLedgerPath = () => ledgerPath('runs.jsonl');

/**
 * Any other accumulating, never-reset artifact for this run kind.
 *
 * Exported so a new accumulator cannot accidentally be written under `out/`,
 * which is the mistake this whole split exists to prevent and which is very easy
 * to make: `beginRun` hands back a `dir`, that `dir` is the obvious place to put
 * a record, and it is wiped by the next `npm run build`. A caller that reaches
 * for this instead gets the surviving location and the per-run-kind separation
 * for free.
 */
export const ledgerPath = (filename) =>
  path.join(activeLedgerRoot(), path.basename(getRunDir()), filename);

/**
 * WHERE the measurement accumulator lives: pinned to the `measure` run kind rather than
 * to whichever kind the calling process happens to be.
 *
 * `ledgerPath` above reads `getRunDir()`, which is a property of the RUNNING PROCESS. That
 * is right for a run's own ledger and wrong for a shared accumulator, and the difference is
 * silent: `measure.js` calls `beginRun({run: 'measure'})` and lands in
 * `.device-runs/measure/`, while `measure-calibration.js` (which publishes the same kind
 * of record on a child's behalf and has no run of its own) landed in `.device-runs/rta/`.
 * Two published series went somewhere `measure:compare` does not read, under a summary
 * line naming the comparison to run next. Found by dogfooding the calibration 2026-08-17,
 * not by review.
 *
 * So the path is derived ONCE here, from the run kind that owns the file, and every
 * writer and reader imports it. `measure-compare.js` already derived it this way for
 * exactly this reason ("no second mapping to drift"); what was missing is that the
 * WRITERS were on the other derivation.
 */
export const measurementsLedgerPath = () =>
  path.join(deviceStateRoot(), path.basename(runDir('measure')), 'measurements.jsonl');

/**
 * Append one JSON line. Never throws: bookkeeping must not mask the thing it is
 * bookkeeping about.
 */
export function appendJsonLine(file, entry) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${JSON.stringify(entry)}\n`);
  } catch {
    // A record that fails the run would be worse than no record.
  }
}

/**
 * Read JSON lines back. A truncated final line (a killed process) is skipped, not fatal.
 *
 * Exported for the accumulators that are not the run ledger (`measurements.jsonl` is
 * read by `measure-compare.js`), so a second reader does not grow a second parser with
 * its own idea of what a half-written line means.
 */
export function readJsonLines(file, { strict = false } = {}) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const out = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      if (strict) return [];
      // A half-written line means the process died mid-append; the rest still counts.
    }
  }
  return out;
}

/**
 * Append one failure record to this run's file.
 *
 * `file` is a parameter so the hardware-free tests can exercise the real
 * append/read/reset round-trip against a temp path instead of clobbering a live
 * run's records.
 */
export function recordFailure(entry, file = failuresPath()) {
  appendJsonLine(file, entry);
}

/** The property a throw site sets on an error it has already written a failure record for. */
export const RECORDED_FAILURE = 'rtaFailureKind';

/** Mark `error` as recorded under `kind`, so the run-record reporter does not record it again. Returns `error`. */
export function markRecorded(error, kind) {
  error[RECORDED_FAILURE] = kind;
  return error;
}

/** True when a throw site already wrote a failure record for this (serialized) error. */
export const isRecordedFailure = (error) => typeof error?.[RECORDED_FAILURE] === 'string';

/** Drop any records left by a previous run, so a fold can only ever see this one's. */
export function resetFailures(file = failuresPath()) {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    // Nothing to clear, or the directory does not exist yet.
  }
}

/** Read back this run's failure records. */
export function readFailures(file = failuresPath()) {
  return readJsonLines(file);
}

/**
 * This run's ASSERTION records: how much each content assertion actually checked.
 *
 * A separate stream from `failures.jsonl` because these are written by assertions
 * that PASSED, and folding them into a file named for failures would make both
 * harder to read.
 *
 * ## Why record a passing assertion at all
 *
 * A content assertion's strength is invisible from its result. `assertGenreRowsOwnTheirItems`
 * verifies a subset relation over whatever the fixture happens to hold, so it can
 * check forty item-to-genre pairings or four and go green either way, and the day it
 * can check zero it goes red, having silently weakened for months first. That decay is
 * a shape this repo already expects: `tests/rta/CLAUDE.md` warns that "the demo library
 * is small and shrinks" and that an assertion keyed on content it never has "passes
 * forever while reading as coverage."
 *
 * Recording the count makes the weakening visible while it is still cheap to fix. It
 * is not an assertion or a threshold, on purpose: a floor here would fail runs over
 * fixture churn, which is the false-red this whole phase exists to remove. It is
 * provenance, in the same spirit as the measurement guard's tier 2: assert identity,
 * record everything else.
 */
export const assertionsPath = () => path.join(recordDir(), 'assertions.jsonl');

/** Append one assertion record. Same never-throws contract as `recordFailure`. */
export function recordAssertion(entry, file = assertionsPath()) {
  appendJsonLine(file, entry);
}

/** Drop the previous run's assertion records. */
export function resetAssertions(file = assertionsPath()) {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    // Nothing to clear, or the directory does not exist yet.
  }
}

/**
 * This run's RECOVERY records: a step the harness silently worked around.
 *
 * A third stream, and the split is the same one `assertionsPath` argues for: these
 * come from a step that SUCCEEDED, so folding them into a file named for failures
 * would make both harder to read, and they are not a measure of assertion strength
 * either.
 *
 * ## Why a recovery has to be recorded at all
 *
 * `navLibraryByType` backs out and retries when the wrong library opens. That retry
 * makes the suite reliable and, by the same act, makes the underlying event
 * invisible: a green run is then indistinguishable from one where nothing went
 * wrong, so "does this ever fire, and how often" cannot be answered. That is the
 * only question that decides whether the retry is a fix or a plaster over an app
 * bug. `tests/rta/lib/CLAUDE.md` already states the principle for `focusOverhangIcon`
 * ("a silent recovery tells you nothing next time").
 *
 * A `console.warn` is not enough for that question and this repo has already said
 * so in `tests/rta/lib/registry.js`: "A `console.warn` dies with the scrollback".
 * Answering "how often" needs accumulation ACROSS runs, which is what folding these
 * into the never-reset ledger buys; the summary line is what makes the operator
 * notice one at the time.
 */
export const recoveriesPath = () => path.join(recordDir(), 'recoveries.jsonl');

/** Append one recovery record. Same never-throws contract as `recordFailure`. */
export function recordRecovery(entry, file = recoveriesPath()) {
  appendJsonLine(file, entry);
}

/** Drop the previous run's recovery records. */
export function resetRecoveries(file = recoveriesPath()) {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    // Nothing to clear, or the directory does not exist yet.
  }
}

/** Read back this run's recovery records. */
export function readRecoveries(file = recoveriesPath()) {
  return readJsonLines(file);
}

/**
 * This run's TIMING records: how long each spec file (RTA), suite (Rooibos) and test took.
 *
 * A fifth stream, on the split the streams above argue for. Written as each file or suite
 * ends, never only at the close, so a run that is interrupted or blocked keeps what it
 * measured. Entry shape: `{ kind: 'file' | 'suite' | 'test', name, ms, state }`, plus
 * `file` on a `test`. `state` is the runner's word, or null when it gives none. Two more
 * kinds ride the same stream: `steps` (a test's or file's time per step category) and
 * `launch` (`{ file, name, label, reused, reason, cause, site, putBack }`, one per `startFrom`
 * reuse and one per cold start).
 */
export const timingsPath = () => path.join(recordDir(), 'timings.jsonl');

/** Append one timing record. Same never-throws contract as `recordFailure`. */
export function recordTiming(entry, file = timingsPath()) {
  appendJsonLine(file, entry);
}

/** Drop the previous run's timing records. */
export function resetTimings(file = timingsPath()) {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    // Nothing to clear, or the directory does not exist yet.
  }
}

/** Read back this run's timing records. */
export function readTimings(file = timingsPath(), options) {
  return readJsonLines(file, options);
}

/**
 * Split timing records into the ledger's `timings` (files and suites) and the per-test
 * `testTimings` that only `run-meta.json` carries, each slowest first, plus the per-step
 * `stepTimings` records and the `launches` records (whether `startFrom` reused the app or
 * restarted it, and why; they cover every cold start, not only `startFrom`'s), each in recorded
 * order. A record that is not an object or has no finite `ms` is dropped, and so is a launch
 * record with no boolean `reused`.
 */
export function foldTimings(records) {
  const timings = [];
  const testTimings = [];
  const stepTimings = [];
  const launches = [];
  for (const r of records || []) {
    if (r?.kind === 'launch') {
      if (typeof r.reused !== 'boolean') continue;
      const launch = { ...r };
      delete launch.kind;
      launches.push(launch);
      continue;
    }
    if (
      r?.kind === 'steps' &&
      r.steps &&
      typeof r.steps === 'object' &&
      typeof r.name === 'string'
    ) {
      const entry = { scope: r.scope, file: r.file, name: r.name, steps: r.steps };
      for (const key of ['calls', 'sites']) {
        if (r[key] && typeof r[key] === 'object') entry[key] = r[key];
      }
      stepTimings.push(entry);
      continue;
    }
    if (!r || typeof r !== 'object' || !Number.isFinite(r.ms)) continue;
    if (r.kind === 'test') {
      testTimings.push({ file: r.file, name: r.name, ms: r.ms, state: r.state ?? null });
    } else if (r.kind === 'file' || r.kind === 'suite') {
      timings.push({ name: r.name, ms: r.ms, state: r.state ?? null });
    }
  }
  timings.sort((a, b) => b.ms - a.ms);
  testTimings.sort((a, b) => b.ms - a.ms);
  return { timings, testTimings, stepTimings, launches };
}

/**
 * This run's RESOLUTION records: what a scene-rooted `#id` read actually resolved to.
 *
 * A fourth stream, on the split `assertionsPath` and `recoveriesPath` already argue for:
 * these are written by reads that SUCCEEDED, so a file named for failures would make
 * both harder to read, and they measure neither assertion strength nor a worked-around
 * step.
 *
 * ## What this is for
 *
 * `getVal('#homeRows…')` is `scene.findNode("homeRows")`: a recursive search of the
 * WHOLE scene, not of the screen the test is on. Two things can therefore go wrong
 * without anything going red, and they are different defects:
 *
 *   (a) Duplicate: several nodes carry the id, so which one answers is a property of
 *       tree order rather than of the test. `#buttons` is declared by several components.
 *   (b) Not presented: exactly one node carries it and it is in a view that is hidden
 *       behind the current one. Every route suspends with `suspendMode: "show"` and
 *       `JRScene` hides the covered view, but it stays IN the tree, so the read succeeds
 *       and describes a screen nobody is looking at.
 *
 * (b) is the one that has actually bitten: `waitHome()` passed from a library grid
 * because a scene-rooted `#homeRows` read found a SUSPENDED Home, and the same mechanism
 * ran across 30 more sites that named Home's row list by id (converted 2026-09-08; see
 * `tests/rta/lib/home-list.js`). A uniqueness check alone would have passed both: there
 * was only ever one `#homeRows`.
 *
 * Neither shows up in a result. A gate that reads the wrong node still goes green, which
 * is the whole defect class: succeeding for a reason nobody chose.
 *
 * ## Why RECORDED rather than asserted, for now
 *
 * Provenance and not a threshold, on `assertionsPath`'s reasoning: this runs
 * inside the wait path of the only per-PR feedback nav changes get, and a gate whose
 * precision has never been measured must not be able to red a healthy suite. Record
 * first, read what a full suite says, promote to a throw once the false-alarm rate is
 * known to be zero. `instrumentation must never move a verdict`: the same rule
 * `probeFixture` was built under.
 */
export const resolutionsPath = () => path.join(recordDir(), 'resolutions.jsonl');

/** Append one resolution record. Same never-throws contract as `recordFailure`. */
export function recordResolution(entry, file = resolutionsPath()) {
  appendJsonLine(file, entry);
}

/** Drop the previous run's resolution records. */
export function resetResolutions(file = resolutionsPath()) {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    // Nothing to clear, or the directory does not exist yet.
  }
}

/** Read back this run's resolution records. */
export function readResolutions(file = resolutionsPath()) {
  return readJsonLines(file);
}

/**
 * Collapse resolution records into a summary the ledger can carry.
 *
 * `audited` is the COVERAGE number and is the first thing to read: an anomaly count of
 * zero means nothing if the audit only ever ran twice. The two anomaly lists are keyed
 * by call site (`label`) rather than summed, because "which read is wrong" is the
 * actionable question and a count alone sends you looking for it by hand.
 */
export function foldResolutions(records) {
  const ambiguous = new Map();
  const notPresented = new Map();
  let audited = 0;
  // At least one worker hit `CENSUS_BUDGET` and stopped auditing, so `audited` is a FLOOR
  // rather than the population. Carried onto the ledger line because the raw records it
  // is derived from are reset by the next run (a fold may only ever see this run's), so
  // a marker that lived only in the stream would answer the question for about as long as
  // it took someone to run the suite again.
  let truncated = false;
  for (const r of records || []) {
    if (!r) continue;
    if (r.truncated) {
      truncated = true;
      continue;
    }
    if (typeof r.id !== 'string') continue;
    audited++;
    const at = `${r.label ?? r.keyPath} (#${r.id})`;
    if (r.count > 1) ambiguous.set(at, { at, count: r.count, subtypes: r.subtypes });
    if (r.presented === false) notPresented.set(at, { at, hiddenAt: r.hiddenAt });
  }
  return {
    audited,
    // Omitted when false, on the same grounds as the optional keys in `summarizeRun`: an
    // ordinary line stays the shape it was, and older entries stay comparable.
    ...(truncated ? { truncated: true } : {}),
    ambiguous: [...ambiguous.values()],
    notPresented: [...notPresented.values()],
  };
}

/**
 * This run's IMAGE records: whether each screen's images settled when its test opened it.
 *
 * A sixth stream, on the split the streams above argue for: a screen test writes one
 * whether its images settled or not, so a file named for failures would hide the clean
 * ones that make the count readable. Entry shape: `{ name, settled, ms, counted,
 * countedInCells, pending }`, from `settleImages()` in `tests/rta/lib/images.js`.
 * `pending` holds image paths, so this file stays in the sealed record and the summary
 * prints names and counts only.
 *
 * ## Why RECORDED rather than asserted, for now
 *
 * On `resolutionsPath`'s reasoning: a gate whose false-alarm rate has never been measured
 * must not be able to red a healthy nightly, and a gap in the check itself (an image the
 * walk cannot see, a slow fixture image) would do exactly that. Record first, read what
 * every screen reports, promote to a throw once the false-alarm rate is known to be zero.
 * The switch to a throw is not made yet.
 */
export const imagesPath = () => path.join(recordDir(), 'images.jsonl');

/** Append one image record. Same never-throws contract as `recordFailure`. */
export function recordImages(entry, file = imagesPath()) {
  appendJsonLine(file, entry);
}

/** Drop the previous run's image records. */
export function resetImages(file = imagesPath()) {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    // Nothing to clear, or the directory does not exist yet.
  }
}

/** Read back this run's image records. */
export function readImages(file = imagesPath()) {
  return readJsonLines(file);
}

/**
 * Collapse image records into a summary the ledger can carry.
 *
 * `screens` is the COVERAGE number and is the first thing to read, as `foldResolutions`
 * explains: no unsettled screen means nothing if only two screens were checked. The two
 * lists name the screens, because "which screen" is the question a count leaves open.
 */
export function foldImages(records) {
  const unsettled = new Set();
  const noImages = new Set();
  let screens = 0;
  for (const r of records || []) {
    if (!r || typeof r.name !== 'string') continue;
    screens++;
    if (r.settled !== true) unsettled.add(r.name);
    if (r.counted === 0) noImages.add(r.name);
  }
  return { screens, unsettled: [...unsettled], noImages: [...noImages] };
}

/** Read back this run's assertion records. */
export function readAssertions(file = assertionsPath()) {
  return readJsonLines(file);
}

/**
 * Collapse assertion records into `{ <name>: <verified> }` for the run summary.
 *
 * Last write wins per name, which matters for a watch-mode session where the same
 * screen is asserted many times: the useful number is the most recent, not the first
 * or a sum across iterations.
 */
export function foldAssertions(records) {
  const out = {};
  for (const r of records || []) {
    if (r && typeof r.name === 'string' && typeof r.verified === 'number') out[r.name] = r.verified;
  }
  return out;
}

/** Read back the run ledger: one entry per completed run. */
export function readRuns(file = runsLedgerPath()) {
  return readJsonLines(file);
}

let runMetaCache;

/**
 * What the entry point recorded about this run before starting work.
 *
 * This is `run-meta.json`'s reader. Before it existed the file was written by four
 * entry points and read by nothing, so a degraded or unlocked run was only ever
 * identifiable by a scrollback line. Read once and cached: the OPEN's fields do
 * not change while the run is in flight, and a spawned child re-reads nothing.
 *
 * Returns `{}` rather than null on a missing or unparseable file, so every reader
 * below is a plain property access.
 */
function runMeta() {
  if (runMetaCache !== undefined) return runMetaCache;
  try {
    runMetaCache = JSON.parse(fs.readFileSync(runMetaPath(), 'utf8'));
  } catch {
    runMetaCache = {};
  }
  return runMetaCache;
}

/** When this run began, per the record written before any work started. */
export function runStartedAt() {
  const meta = runMeta();
  return meta.startedAt || meta.writtenAt || null;
}

/**
 * False when the run's server was stamped as one that does not reset hourly (a private
 * server). A missing stamp reads as true: only a record written before every runner
 * stamped it carries none, since `beginRun()` now refuses a run that does not say.
 */
export function runServerResetsHourly() {
  return runMeta().serverResetsHourly !== false;
}

/**
 * True when the origin above belongs to a MANY-run window rather than one run:
 * watch mode, where the record opens once at session start.
 *
 * Stamped by `beginRun` into the OPEN's record, on purpose, rather than passed
 * to a child through its own environment variable: the child already reads this
 * file for the origin, so this costs no second channel and no second parse. It
 * also means a watch session ABANDONED before its fold still has a record saying
 * what it was: the closed summary's `cumulative` only exists once `endRun` runs.
 */
export function runIsCumulative() {
  return runMeta().cumulative === true;
}

/**
 * The OPEN's selection keys, for a record that is not the run ledger.
 *
 * `runs.jsonl` gets these stamped into every line by `endRun`, but an accumulator
 * written by an entry point itself (a measurement series, say) would otherwise
 * have to be joined against the ledger on a timestamp to learn what code it ran.
 * A join is a second thing to get right, and the ledger's own history is a
 * catalogue of what happens when a selection key is missing: `variant` and
 * `commit` are identical across a baseline BY CONSTRUCTION, so they are exactly
 * the keys that cannot separate a stray run, and `deviceKey` had to be added
 * later for that reason.
 *
 * Reads the same `run-meta.json` as the wrappers above, so there is no second
 * source and no second git invocation.
 */
export function runProvenance() {
  const meta = runMeta();
  return {
    run: meta.run ?? null,
    variant: meta.variant ?? null,
    commit: meta.commit ?? null,
    dirty: meta.dirty ?? null,
    tree: meta.tree ?? null,
    deviceKey: meta.deviceKey ?? null,
    startedAt: meta.startedAt ?? null,
  };
}

/**
 * What the hourly reset does, worded once for every message that warns about it: the run
 * summary below and each failure's message (tests/rta/lib/diagnostics.js). The advice is the
 * point: a failure past the reset is the known fixture problem, so nobody should debug it.
 */
export const HOURLY_RESET_NOTE =
  'the demo server resets then, wiping its user settings and watch history (favorites ' +
  'included) and any state this run created through the app. A failure past the reset is ' +
  'the known fixture problem, not the app: re-run it inside one hour before debugging it';

/**
 * True when the top of an hour falls between two instants.
 *
 * The demo server resets at the top of every hour, changing its own content
 * (playlists have come and gone) and any state a run created through the app (a
 * watched toggle, a resume point). A ~13-minute suite (measured at 13.6 min on 2026-08-11)
 * starting after roughly 46 minutes past the hour therefore has that change land MID-RUN, which
 * surfaces as an unrelated-looking nav timeout, never as an obvious fixture error.
 *
 * Epoch-hour flooring is UTC, which is correct for a top-of-hour reset regardless
 * of the server's own timezone: `:00` is the same instant in every whole-hour zone.
 */
export function crossesHourBoundary(fromIso, toIso) {
  const a = Date.parse(fromIso);
  const b = Date.parse(toIso);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  const HOUR = 3600_000;
  return Math.floor(a / HOUR) !== Math.floor(b / HOUR);
}

/**
 * The stable slugs a failure aggregates under. THE key Phase 3's flake baseline
 * groups by, which is why it is a closed set rather than string literals.
 *
 * Two ways a bucket goes wrong, and they need different guards: two names for one
 * class SPLITS the count (a new throw site inventing its own slug), and one name
 * for two classes MERGES it (a copy-pasted entry). The frozen object plus a
 * uniqueness assertion in the tests cover the second; `kindUnknown` covers the first.
 *
 * Add a member here BEFORE using it at a throw site, never an inline literal.
 *
 * Lives in the ledger module rather than beside the RTA capture that first needed
 * it, because it has two producers with nothing else in common:
 * `tests/rta/lib/diagnostics.js` (device state at a wait's throw site) and
 * `tests/rta/lib/jellyfin.js` (a fixture request that failed). The latter is a pure
 * REST helper: reaching a registry inside `diagnostics.js` would import the whole
 * device client into it. `diagnostics.js` re-exports these, so its own callers are
 * unaffected.
 */
export const FAILURE_KINDS = Object.freeze({
  WAIT_FOR_TIMEOUT: 'wait-for-timeout',
  WAIT_FOCUSED_TIMEOUT: 'wait-focused-timeout',
  HOME_LIBRARY_TILE_NOT_FOUND: 'home-library-tile-not-found',
  /**
   * Home was the active routed view, and NEITHER of its candidate row lists
   * (`HomeRows` / `FavoritesRows`) was in the scene to read.
   *
   * Its own slug rather than `wait-for-timeout` because the fix is different in kind: a
   * wait timeout says a field never reached a value, whereas this says the node that
   * field lives on is not there at all, so no amount of waiting on Home's content is
   * the answer. It is also the failure that used to be INVISIBLE: a hardcoded
   * `#homeRows.content.getChildCount()` resolved to `undefined` rather than throwing
   * (measured 8 ms on `.177`, 2026-09-07), a caller's `|| 0` read that as an empty Home,
   * and the run reported `home-library-tile-not-found`, blaming the tile.
   */
  HOME_LIST_ABSENT: 'home-list-absent',
  /**
   * A library tile WAS found and pressed, and a different library's grid opened.
   * Not folded into `home-library-tile-not-found`, on purpose: the tile was located
   * fine, so the two have different causes and different fixes, and a shared slug
   * would merge them in the flake baseline this registry keys.
   */
  LIBRARY_OPENED_MISMATCH: 'library-opened-mismatch',
  GRID_LOAD_TIMEOUT: 'grid-load-timeout',
  /**
   * The grid finished loading and showed its failure state (`loadState = "failed"`): the app
   * got no usable answer for the first page. Not a timeout: the app answered, promptly, that
   * it could not load, so it keeps its own slug.
   *
   * Not in `BLOCKING_KINDS`, on purpose, although a flaky fixture server is one cause: an
   * app that builds a query the server rejects (a 400 on every run) lands here too, and a
   * blocking kind would file that regression as a dependency outage. The app's warning log
   * line names the cause.
   */
  GRID_LOAD_FAILED: 'grid-load-failed',
  /**
   * The right library grid opened, and the tile pressed inside it produced a detail of
   * the WRONG kind: a Movie while navigating the Shows library, say.
   *
   * Not folded into `library-opened-mismatch`, on that entry's own
   * reasoning one level down: there the tile was located fine and the wrong GRID
   * opened; here the grid's identity checked out and its CONTENT had not caught up, so
   * the causes and the fixes differ and a shared slug would merge them in the flake
   * baseline this registry keys. Observed on `.178` 2026-09-06, where a recovered
   * tvshows nav opened a Movie detail and the failure surfaced ten seconds later as a
   * confirm dialog that never appeared (a Movie's watched button toggles without one).
   */
  DETAIL_TYPE_MISMATCH: 'detail-type-mismatch',
  /** A library tab, a folder or the TV guide loaded, and does not show what the server lists for it. */
  LISTING_MISMATCH: 'listing-mismatch',
  DETAIL_ROW_NOT_FOUND: 'detail-row-not-found',
  /**
   * A screen's readiness ledger never reported `settled` (`waitSettled`). Its own slug:
   * `wait-for-timeout` would merge it with every other plain field wait. A screen with
   * no ledger never settles, so it lands here too. The record's `readiness` field says which
   * fix applies: redeploy (a build without the hook, or with `readiness` off) or instrument
   * the screen (`readinessCause()` in `tests/rta/lib/steps.js`).
   */
  SCREEN_SETTLE_TIMEOUT: 'screen-settle-timeout',
  /**
   * A condition that had to hold stopped holding: `see(…, { for })` found it false inside its
   * window, or the invariant of `see(…, { while })` broke before the condition arrived.
   *
   * Its own slug because it is not a timeout: something happened that should not have, and the
   * fix is in what the app did, not in how long the wait was.
   */
  CONDITION_BROKE: 'condition-broke',
  /**
   * A named button was never reachable in `ItemDetails`' action-button group.
   * Its own slug rather than `wait-focused-timeout` because the two have
   * different causes and different fixes: this one means the group did not
   * CONTAIN the button (an absent feature, a permission, or a still-pending
   * async mutation of the group), while a focus timeout means it was there and
   * focus never landed on it. `button-row-model` in
   * tech-debt.md is the standing reason the group's membership is not stable.
   */
  DETAIL_BUTTON_NOT_FOUND: 'detail-button-not-found',
  MEDIA_PLAYER_NOT_STARTED: 'media-player-not-started',
  /**
   * A request to the fixture server did not answer usefully: a non-2xx, or a
   * transport error. Not an app failure: see `RUN_OUTCOMES.BLOCKED`.
   */
  SERVER_REQUEST_FAILED: 'server-request-failed',
  RTA_STOPPED_EARLY: 'rta-stopped-early',
  /** A batched device read did not come back as a batch. See `getActiveVals`. */
  BATCH_READ_FAILED: 'batch-read-failed',
  /** The Genres view never presented the rows an assertion needs to read. */
  GENRE_ROWS_NOT_READY: 'genre-rows-not-ready',
  /**
   * The Genres view presented rows, but not one item could be checked against the
   * server. Distinct from `not-ready` because the structure DID arrive, and, since
   * `/Genres` only lists genres that exist in the library, a populated view whose
   * rows verify nothing is a real signal rather than a thin fixture.
   */
  GENRE_ROWS_UNVERIFIED: 'genre-rows-unverified',
  /**
   * A screen loaded and the router's `viewTarget` did not show exactly one view. Every
   * route suspends with `"show"`, so only `JRScene`'s screen swap hides a covered view;
   * a second view showing means the swap did not run for it. See `assertOneScreenShowing`.
   */
  SCREENS_STACKED: 'screens-stacked',
  /**
   * The device console showed a BrightScript runtime error during the run. Written by
   * the runner from the console, one record per distinct `code` + `location`.
   *
   * Not in `BLOCKING_KINDS`: the app crashing is the build's fault.
   */
  APP_CRASH: 'app-crash',
  /**
   * The app ended before the run's result: the console printed its exit line with an exit
   * code (`EXIT_SYSTEM_KILL` when the OS ended it). Written by the Rooibos runner, with the
   * `code`, the cases that ended and the suite running.
   *
   * Not in `BLOCKING_KINDS`, as `APP_CRASH` is not: until a kill is shown to be the OS's
   * own fault, the run counts as the build's.
   */
  APP_EXITED: 'app-exited',
  /**
   * A case failed on an error no throw site recorded (a plain `expect`, a `TypeError`, a
   * Vitest timeout). Written by the run-record reporter, so it carries no device state,
   * only the test, the spec file and the error's message.
   */
  TEST_FAILED: 'test-failed',
  /**
   * A suite hook (`beforeAll`, `afterAll`) threw, or the spec file failed to load. Its
   * cases come back skipped with no error, so without this record nothing names the failure.
   */
  SUITE_FAILED: 'suite-failed',
});

const KNOWN_KINDS = new Set(Object.values(FAILURE_KINDS));

/** True for a slug that is not a registered member. See `FAILURE_KINDS`. */
export const isUnknownKind = (kind) => !KNOWN_KINDS.has(kind);

/**
 * The kinds that mean the run was never a fair test of the app. See
 * `RUN_OUTCOMES.BLOCKED`. Read by the entry point when it picks an outcome.
 */
export const BLOCKING_KINDS = new Set([FAILURE_KINDS.SERVER_REQUEST_FAILED]);

/** True when a run's folded failures include a dependency failure. */
export const wasBlocked = (failures) => (failures || []).some((f) => BLOCKING_KINDS.has(f?.kind));

/**
 * What became of a run, as distinct from what it DIAGNOSED.
 *
 * `failures` is the diagnostic record: the RTA throw sites that capture device
 * state. It is not an outcome, and reading it as one conflates three
 * different runs into the identical line `failures: []`:
 *
 *   1. the suite ran and passed;
 *   2. the suite ran and went red somewhere the diagnostics do not cover (a plain
 *      `expect()` in `tests/rta/specs/`, or a Vitest-level error);
 *   3. the suite never ran at all.
 *
 * (3) is not hypothetical: `npm run test:rta` against the CI device on 2026-08-12
 * threw out of `deployRtaBuild()` on a 401 (that device's dev password is a CI
 * secret, not the one in `.env`) and appended `durationMs: 621, failures: []`,
 * a line indistinguishable from a clean pass, on a clean commit, and the FIRST
 * one ever to satisfy the documented baseline selection recipe.
 *
 * A flake baseline's entire output is "how many of N runs were red", so the
 * ledger has to answer that directly instead of leaving it to be inferred from
 * the absence of records.
 */
export const RUN_OUTCOMES = Object.freeze({
  PASSED: 'passed',
  FAILED: 'failed',
  INTERRUPTED: 'interrupted',
  STOPPED_EARLY: 'stopped-early',
  /** Nobody closed the run: the entry point died before it got there. */
  CRASHED: 'crashed',
  /**
   * The suite ran and went red, but a DEPENDENCY failed it: a request to the
   * fixture server that never answered, or answered 401. The app was never on
   * trial, so the red says nothing about it.
   *
   * Distinct from `failed` because it is the difference between evidence and
   * noise, and the two are indistinguishable from the exit code alone: a 401
   * inside a helper surfaces as an ordinary assertion failure several frames
   * away from its cause. On 2026-08-12 an evicted session produced exactly that:
   * a red run whose visible failure was a content assertion, whose real cause
   * was a dead token, and which would have entered a flake baseline as an app
   * failure.
   *
   * It OUTRANKS `failed` when a run has both, on purpose: a broken dependency
   * is a plausible cause of whatever else went red in the same run, so the run
   * cannot be used as evidence either way. Both observed failures that day were
   * downstream of the same eviction.
   */
  BLOCKED: 'blocked',
});

/** Ctrl-C keeps priority over a reporter cancellation or a dependency failure. */
export function rtaRunOutcome(exitCode, interrupting, failures) {
  if (interrupting) return RUN_OUTCOMES.INTERRUPTED;
  if (exitCode === 0) return RUN_OUTCOMES.PASSED;
  if (failures.some((failure) => failure?.kind === FAILURE_KINDS.RTA_STOPPED_EARLY)) {
    return RUN_OUTCOMES.STOPPED_EARLY;
  }
  return wasBlocked(failures) ? RUN_OUTCOMES.BLOCKED : RUN_OUTCOMES.FAILED;
}

/**
 * The outcomes are not peers: they partition into two kinds, and a rate computed
 * without that split is wrong in both directions.
 *
 * A `passed` or `failed` run reached a suite verdict. Both count in the population,
 * and `failed` counts in the numerator. A `crashed`, `interrupted`, `blocked` or
 * `stopped-early` run lacks a full verdict suitable for that rate, so it counts
 * in neither. Its individual failures can still help diagnose what went wrong.
 *
 * `blocked` is the subtlest member and the reason this set is worth its own export.
 * A blocked run looks EXACTLY like a red one: the suite ran, tests
 * failed, the exit code is non-zero. Only the recorded cause separates them, which
 * is why the dependency failure has to be written down at the moment it happens
 * rather than inferred at the close.
 *
 * Exported because the aggregation lives with the reader, not here, and the doc's
 * filter recipe and this module's own operator advice have to agree on it. They did
 * not on first cut: the recipe counted `outcome !== 'passed'` as a failure while the
 * summary told the operator to exclude a crashed run: the same shape of quiet
 * miscount as the `variant === 'test:rta'` trap the ledger keys exist to prevent.
 *
 * Not `Object.freeze`d, on purpose, unlike `RUN_OUTCOMES` above: freezing a Set
 * seals its own properties and does nothing to its CONTENTS (`Object.freeze(new
 * Set(['a'])).add('b')` succeeds), so the call would read as a guarantee it does not
 * make. The test that pins the membership is the actual guard.
 */
export const SAMPLE_OUTCOMES = new Set([RUN_OUTCOMES.PASSED, RUN_OUTCOMES.FAILED]);

/**
 * Every value `outcome` is allowed to take. An unrecognized one is RECORDED as it
 * was given and flagged: never coerced, never thrown on.
 *
 * Not thrown on because of WHERE the check runs: the close is what reports that a
 * run died, so a throw there would destroy the record it exists to write, on exactly
 * the runs whose record matters most. Not coerced because a guess is how a bad value
 * becomes invisible. Flagging follows `unknownKinds`, the same problem one field
 * over: an unregistered value that would quietly split a baseline's buckets.
 *
 * It also degrades safely without any of that: an unknown value is not in
 * `SAMPLE_OUTCOMES`, so a typo drops the run from the population rather than
 * scoring it green.
 */
const KNOWN_OUTCOMES = new Set(Object.values(RUN_OUTCOMES));

/**
 * Fixture-health readings for the open run, kept in memory rather than in a `.jsonl`
 * beside the other streams.
 *
 * Those exist because the vitest CHILD writes them and the parent folds them at close.
 * These are taken by the parent itself, on either side of the child, so a file would be
 * a second copy of state one process already holds. The cost is that the exit net cannot
 * fold readings a crashed parent never handed over. That is acceptable for an
 * instrument, and stated here so the asymmetry does not read as an oversight.
 */
let fixtureReadings = [];

/** Record one fixture-health reading (see `scripts/lib/fixture-probe.js`). */
export function recordFixtureReading(reading) {
  if (reading) fixtureReadings.push(reading);
}

function resetFixtureReadings() {
  fixtureReadings = [];
}

/**
 * Host readings for the open run (see `scripts/lib/host-probe.js`), kept in memory for the
 * same reason as the fixture readings above. They only describe the machine a local server
 * runs on, and never decide anything here.
 */
let hostReadings = [];

/** Record one host reading. */
export function recordHostReading(reading) {
  if (reading) hostReadings.push(reading);
}

function resetHostReadings() {
  hostReadings = [];
}

// The ledger keeps what matched at the time, since the known-failures file changes later.
function withKnown(failure, knownFailures) {
  const entry = matchFailure(knownFailures, failure);
  return entry ? { ...failure, known: { ref: entry.ref, title: entry.title } } : failure;
}

/**
 * The whole-run view: the wall-clock window, whether it straddled a reset, the
 * outcome, and the failures.
 *
 * `cumulative` marks a window spanning MANY logical runs rather than one: watch
 * mode, where the reset happens once at session start and the fold once at exit.
 * The hour flag is meaningless there (any session over an hour trips it), and a
 * flag that always fires is one nobody reads, so the formatter drops it.
 */
export function summarizeRun({
  startedAt,
  endedAt,
  failures = [],
  knownFailures = [],
  assertions = {},
  recoveries = [],
  timings = [],
  resolutions = { audited: 0, ambiguous: [], notPresented: [] },
  images = { screens: 0, unsettled: [], noImages: [] },
  fixture = [],
  host = [],
  run,
  what,
  variant,
  runnerArgs = [],
  commit,
  dirty,
  tree,
  deviceKey,
  lockState = {},
  outcome,
  cumulative = false,
  serverResetsHourly,
}) {
  return {
    run,
    // What the lock holder called itself, when it says more than the run kind
    // does. `demo` is the run kind for every take, so without this the LEDGER
    // (the only record that survives the next run) cannot say which take a line
    // came from. Omitted when it would only repeat `run`.
    what: what && what !== run ? what : undefined,
    // The npm script that produced this run, the code it ran against, and the
    // DEVICE it drove. These four are what let a Phase-3 baseline SELECT its runs
    // instead of being told to `rm` the ledger first. See `codeState` and the
    // docs' ledger section.
    //
    // Always emitted, unlike `what` above, and that asymmetry is deliberate:
    // `what` is prose for a human reading a line, but these are FILTER KEYS. A key
    // that is absent when it equals some default silently drops rows from
    // `runs.filter(r => r.variant === 'test:rta')`, which is the same shape of
    // quiet miscount the ledger exists to prevent. `null` says "unknown"; missing
    // would say "you have to know the convention".
    variant: variant ?? null,
    // WHAT THE RUN ACTUALLY RAN, which `variant` cannot say. `rta-run.js` forwards
    // its own passthrough to Vitest, so `test:rta:fast -- -t "moviesLibraryGenres"`
    // runs ONE test and, before this key, wrote a line identical in every other
    // filter key to a full suite. Hit live on 2026-08-12: three targeted single-screen
    // runs each appended a line `flake-baseline` would have counted as a clean sample,
    // and only a moved `HEAD` excluded them, by accident rather than by design.
    //
    // The ARGS, verbatim, rather than a `scoped: true` we derive here. Vitest 4.1.10's
    // scope-narrowing surface is eight things (positional filters, `-t`, `--dir`,
    // `--shard`, `--changed`, `--exclude`, `--project`, `--tagsFilter`), and it MOVES
    // between majors (`--tagsFilter` is new in v4; `--related` is gone). An allowlist
    // here would be a list that silently stops matching, which is the exact failure
    // this key exists to close. Recording what was typed has no version coupling, and
    // leaves the policy with the reader that has to defend a number. See
    // `flake-baseline.js`, which excludes on ANY arg for that reason.
    //
    // Always emitted as an array, on the same grounds as the four keys around it and
    // not the "omitted when empty" rule `assertions` / `recoveries` /
    // `fixture` follow: those are instruments reporting what they saw, this is a
    // SELECTION key, and a selection key that vanishes at its default is how a row
    // gets silently mis-selected. `[]` is a positive statement ("this run declared no
    // filter"); ABSENT means a line written before this key existed.
    //
    // Operator-typed text landing in a never-reset file: `runs.jsonl` is gitignored
    // and must stay that way, the same contract `tests/rta/lib/diagnostics.js` states
    // for the identity fields it records.
    runnerArgs,
    commit: commit ?? null,
    dirty: dirty ?? null,
    // The hash of the code the run tested, so a reader can check a run against a
    // commit with `git rev-parse <commit>^{tree}`; `null` when git could not answer.
    tree: tree ?? null,
    // WHICH Roku. There are three on this LAN and they are not interchangeable:
    // the flake baseline is specified on `.200` because it is quiet and gates a
    // release. Without this key a `.177` run joins a `.200` series and NOTHING in
    // the line says so: `variant` and `commit` cannot separate them, because the
    // whole point of a baseline is that they are identical across its runs. That
    // is the ledger's own failure mode, applied to the measurement it exists for.
    //
    // The lock's key, not an address: `sha256(device-id)` truncated, so it is
    // stable across a DHCP lease change (an address is not) and it is already what
    // both parties agree on. Null on the degraded lock path, which never resolves
    // one. That is honest: the run really is of unknown provenance there.
    deviceKey: deviceKey ?? null,
    // The lock state the run held, off `acquireDeviceLock`'s `meta`. `run-meta.json`
    // is overwritten each run and no workflow uploads it, so this line is the only
    // place a degraded (unlocked) green stays identifiable. `null` when the run had
    // no lock meta: unknown, never a claim that a lock was held. `lockReason` says
    // why a degraded run had no lock; null when it held one.
    locked: lockState.locked ?? null,
    mode: lockState.mode ?? null,
    degraded: lockState.degraded ?? null,
    lockReason: lockState.reason ?? null,
    // The sixth filter key, and the only one that is about the run rather than the
    // invocation. `null` when the entry point did not say: honest, and the same
    // "missing would mean you have to know the convention" argument as the four
    // above. A baseline reads `outcome` over `SAMPLE_OUTCOMES`, never
    // `!failures.length`. See that set for why the values are not peers.
    outcome: outcome ?? null,
    // Recorded rather than corrected (see `KNOWN_OUTCOMES`). Omitted when false, so
    // an ordinary line is unchanged, matching `cumulative` below.
    outcomeUnknown: (outcome != null && !KNOWN_OUTCOMES.has(outcome)) || undefined,
    startedAt,
    endedAt,
    cumulative: cumulative || undefined,
    // Only stamped when the entry point knew its server, so an ordinary line is unchanged.
    serverResetsHourly: typeof serverResetsHourly === 'boolean' ? serverResetsHourly : undefined,
    durationMs: Math.max(0, Date.parse(endedAt) - Date.parse(startedAt)) || 0,
    crossedHourBoundary: crossesHourBoundary(startedAt, endedAt),
    unknownKinds: [...new Set(failures.filter((f) => f?.kindUnknown).map((f) => f.kind))],
    // How much each content assertion actually CHECKED. See `assertionsPath`.
    // Omitted entirely when nothing recorded one, so an ordinary line is unchanged
    // and older ledger entries stay comparable.
    assertions: Object.keys(assertions).length ? assertions : undefined,
    // How the FIXTURE SERVER was doing on either side of the run. Present so a red run
    // against a sick server is readable as such instead of re-argued from memory: the
    // third leg of "app vs. harness vs. fixture", which was the one with no instrument.
    // Omitted when empty, on the same grounds as `assertions` above.
    fixture: fixture.length ? fixture : undefined,
    // How the HOST was doing around the run, taken only when the server runs on this
    // machine. Omitted when empty, on the same grounds as `fixture`.
    host: host.length ? host : undefined,
    // Steps the harness worked around. Omitted when empty, on the same grounds as
    // `assertions` above: an ordinary line stays unchanged and older ledger entries
    // stay comparable. Present, it is what makes "how often does the retry fire"
    // a read over the ledger rather than a question nobody can answer.
    recoveries: recoveries.length ? recoveries : undefined,
    // How long each spec file or suite took, slowest first. Omitted when empty, like the
    // keys above. Per-test times stay in `run-meta.json`.
    timings: timings.length ? timings : undefined,
    // What the suite's scene-rooted `#id` reads actually resolved to. See
    // `resolutionsPath`. Omitted when the audit did not run (it is env-gated), on the
    // same grounds as the three above: an ordinary line stays unchanged and older ledger
    // entries stay comparable. `audited` is present whenever it DID run, including at
    // zero anomalies, because a clean result is only readable next to its coverage.
    resolutions: resolutions?.audited ? resolutions : undefined,
    // Whether each screen's images settled. See `imagesPath`. Omitted when no screen
    // test wrote a record, on the same grounds as `resolutions`.
    images: images?.screens ? images : undefined,
    failures: failures.map((f) => withKnown(f, knownFailures)),
  };
}

const clock = (iso) => (Number.isFinite(Date.parse(iso)) ? iso.slice(11, 16) : '??:??');

/**
 * Terminal lines for the end of a run. Returns [] when there is nothing to say.
 *
 * The `[…]` tag names the RUN KIND, not the RTA harness. This module is shared
 * with the Rooibos runner, so a hardcoded `[rta]` would print over `npm run
 * test:unit`: the same "writes under a path named for the other harness"
 * dishonesty the per-kind directory split removed, only in the output instead of
 * on disk. Derived from the run directory's own name so there is no second
 * mapping to keep in sync, exactly as `runsLedgerPath` does.
 */
export function formatRunSummary(summary, file = failuresPath()) {
  const { failures = [], startedAt, endedAt, crossedHourBoundary, cumulative, outcome } = summary;
  const resets = summary.serverResetsHourly !== false;
  const unknownKinds = summary.unknownKinds || [];
  const recoveries = summary.recoveries || [];
  const resolutions = summary.resolutions;
  const resolutionAnomalies =
    (resolutions?.ambiguous?.length ?? 0) + (resolutions?.notPresented?.length ?? 0);
  const images = summary.images;
  const unsettledImages = images?.unsettled ?? [];
  const noImages = images?.noImages ?? [];
  // Suppressed for a cumulative window. See `summarizeRun`.
  const flagHour = crossedHourBoundary && !cumulative && resets;
  // A run that died before it could run anything has no failures to report, which
  // is exactly why it printed NOTHING and slipped into the ledger unnoticed. Silence
  // is the right output for a clean run only.
  const flagOutcome = outcome && outcome !== RUN_OUTCOMES.PASSED;
  const flagDirty = summary.dirty === true;
  const flagUnknownOutcome = Boolean(summary.outcomeUnknown);
  if (
    !failures.length &&
    !flagHour &&
    !unknownKinds.length &&
    !flagOutcome &&
    !flagDirty &&
    !recoveries.length &&
    !resolutionAnomalies &&
    !unsettledImages.length &&
    !noImages.length
  )
    return [];
  const tag = `[${path.basename(runDir(summary.run))}]`;
  const window = `${clock(startedAt)}→${clock(endedAt)} UTC`;
  const lines = [];
  if (flagDirty) {
    const at = summary.commit ?? 'an unknown commit';
    lines.push(
      `${tag} tested uncommitted code on ${at}` +
        (summary.tree ? ` (tree ${summary.tree.slice(0, 7)})` : '') +
        `, so its result is not ${at}'s.` +
        (summary.tree
          ? ` It counts for a commit only when \`git rev-parse <commit>^{tree}\` prints ${summary.tree.slice(0, 7)}.`
          : ''),
    );
  }
  if (flagOutcome) {
    // What the operator is told has to match the aggregation the docs prescribe.
    // See SAMPLE_OUTCOMES. A `failed` run IS evidence and counts; a `crashed` or
    // `interrupted` one is not a sample at all and leaves the population.
    //
    // Each non-sample says HOW it failed to reach a verdict, and only what the
    // record can actually support. Two earlier cuts of this line overclaimed: "it
    // ran no suite" was true of the deploy 401 that motivated the field and false in
    // general (`capture-screenshots` can die on locale 5 of 5, and `demo` runs no
    // suite at all), and "its entry point never closed it" is true of `crashed`
    // (which is DEFINED by the exit net firing) but false of `interrupted`, which
    // only ever comes from an entry point closing explicitly on the abandon path.
    // What both share, and all the shared clause may claim, is the missing verdict.
    //
    // `blocked` needs its own clause: its entry point DID close it, and the operator DIDN'T stop it, so
    // both existing clauses are false of it. What it lacks is not an ending but a
    // fair trial, because a precondition underneath it did not hold.
    //
    // The clause is stated at THAT level, on purpose, rather than as "a fixture
    // request failed", which is how it was first written: true of the RTA suite,
    // which was its only producer, and false the moment a second one arrived.
    // `measure.js` blocks a run when the app is not on the server the measurement
    // declared: nothing failed, and the old wording asserted a cause that had not
    // happened. Same overclaiming this block's own history is a record of; the fix
    // is to say only what every producer's record supports.
    const why = {
      [RUN_OUTCOMES.INTERRUPTED]: 'You stopped it',
      [RUN_OUTCOMES.STOPPED_EARLY]: 'The full RTA suite stopped before completing',
      [RUN_OUTCOMES.BLOCKED]:
        'A precondition underneath it did not hold (a fixture request failed, or the ' +
        'device was not in the state the run requires), so its result says nothing about the app',
    };
    lines.push(
      `${tag} run ${outcome} (${window}) — recorded as \`outcome: "${outcome}"\` in the ledger. ` +
        (SAMPLE_OUTCOMES.has(outcome)
          ? 'It reached a verdict, so it counts: a rate over these runs reads `outcome`, never an empty failure list.'
          : `${why[outcome] ?? 'Nobody closed it'}, so it never reached a verdict ` +
            'about the app — it is NOT a sample: drop it from the population rather ' +
            'than counting it as a failure.') +
        (outcome === RUN_OUTCOMES.STOPPED_EARLY
          ? ' Rerun a focused spec after checking the original failures and the ECP response.'
          : ''),
    );
  }
  if (flagUnknownOutcome) {
    // Same shape as the unregistered-failure-kind warning below, for the same
    // reason: a value nobody registered splits a baseline's buckets, and the run
    // summary is the one artifact an operator reads after every run in a series.
    lines.push(
      `${tag} ⚠ unrecognized outcome \`${outcome}\` — recorded as given, not corrected. ` +
        'Use a `RUN_OUTCOMES` member (scripts/run-record.js); until then this run is ' +
        'not a sample and drops out of any baseline.',
    );
  }
  if (flagHour) {
    lines.push(`${tag} this run crossed the top of the hour (${window}): ${HOURLY_RESET_NOTE}.`);
  }
  if (recoveries.length) {
    // Printed even on a PASSING run, which is the whole point. A recovery leaves no
    // other trace at the time it happens: the step succeeded, the suite is green, and
    // without this line the operator's only signal is a ledger file nobody is prompted
    // to open. It does not change the outcome, on purpose; a run that recovered did
    // reach a verdict about the app, and reddening it would trade one wrong reading
    // for another.
    lines.push(
      `${tag} ${recoveries.length} step(s) recovered after going wrong in ${
        cumulative ? `this watch session (${window})` : 'this run'
      } — the suite worked around it, so this is the only notice you get.`,
    );
    for (const r of recoveries) {
      lines.push(`${tag}   ${clock(r.at)} ${r.what ?? r.kind ?? 'recovery'} — ${r.detail ?? ''}`);
    }
  }
  if (resolutionAnomalies) {
    // Printed on a PASSING run for the same reason a recovery is, and it is a sharper
    // case: a read that resolved to the wrong node leaves no trace at all. The gate
    // went green, so there is no failure, no retry, and nothing for the operator to
    // notice. Report-only by design (see `resolutionsPath`), so it states what it saw
    // and changes no verdict.
    lines.push(
      `${tag} ${resolutionAnomalies} scene-rooted read(s) did not resolve to what the ` +
        `call site names, out of ${resolutions.audited}${resolutions.truncated ? '+' : ''} ` +
        'audited. The suite is green either way — that is the defect, not the reassurance.',
    );
    if (resolutions.truncated) {
      // Said out loud rather than left to the `+`: the number above is where the audit
      // STOPPED, not the population, and a zero-anomaly result under a cap means nothing.
      lines.push(
        `${tag}   COVERAGE   at least one spec file hit RTA_AUDIT_BUDGET and stopped ` +
          'auditing — the count above is a floor, not a total. Raise RTA_AUDIT_BUDGET to ' +
          'audit the whole population.',
      );
    }
    for (const a of resolutions.ambiguous ?? []) {
      lines.push(
        `${tag}   AMBIGUOUS  ${a.at} — ${a.count} nodes carry the id [${(a.subtypes ?? []).join(', ')}]`,
      );
    }
    for (const n of resolutions.notPresented ?? []) {
      lines.push(`${tag}   OFF-SCREEN ${n.at} — hidden at ${n.hiddenAt}`);
    }
  }
  // Printed on a PASSING run, as a recovery is: the image gate is report-only for now (see
  // `imagesPath`), so this line is the only notice. Names and counts only, since the
  // records hold image paths and this output reaches a public CI log.
  if (unsettledImages.length) {
    lines.push(
      `${tag} ${unsettledImages.length} of ${images.screens} screen(s) did not settle their ` +
        `images in time: ${unsettledImages.join(', ')}. The run's images.jsonl names what ` +
        'stayed pending.',
    );
  }
  if (noImages.length) {
    lines.push(
      `${tag} ${noImages.length} of ${images.screens} screen(s) counted no image: ` +
        `${noImages.join(', ')}. One that shows images is a blind spot of the image check.`,
    );
  }
  if (failures.length) {
    const scope = cumulative ? `this watch session (${window})` : 'this run';
    lines.push(`${tag} ${failures.length} failure(s) recorded in ${scope} → ${file}`);
    for (const f of failures) {
      // `context` covers the two entry points Vitest cannot label: a screenshot
      // screen and a demo take. Without the take name a demo failure reads as a
      // bare kind, which does not say which choreography was running.
      const where =
        f.test || f.context?.screen || f.context?.take || f.label || f.kind || 'unknown';
      const attempt = f.context?.attempt ? ` (attempt ${f.context.attempt})` : '';
      const view = f.state?.view;
      const focus = f.state?.focus;
      const dialog = f.state?.dialog;
      lines.push(
        `${tag}   ${clock(f.at)} ${where}${attempt} — ${f.kind || 'failure'}` +
          (view?.subtype ? `; view=${view.subtype}` : '') +
          (view?.loadState ? ` loadState=${view.loadState}` : '') +
          (focus ? ` focus=${focus.subtype}` : '') +
          (dialog
            ? ` dialog=${dialog.subtype ?? '?'}${dialog.title ? `("${dialog.title}")` : ''}`
            : '') +
          (f.state?.shell?.isRemoteDisabled === true ? ' input=BLOCKED' : '') +
          (f.afterHourBoundary && resets ? ' [AFTER the hourly reset]' : '') +
          (f.message && !f.state ? `; ${String(f.message).split('\n')[0]}` : ''),
      );
      if (f.known) {
        lines.push(`${tag}     known: ${f.known.ref}${f.known.title ? ` (${f.known.title})` : ''}`);
      }
    }
    const knownCount = failures.filter((f) => f.known).length;
    if (knownCount) {
      const unlisted = failures.length - knownCount;
      lines.push(
        `${tag}   ${knownCount} of ${failures.length} captured failure(s) are listed in tests/rta/known-failures.json` +
          (unlisted > 0 ? `; ${unlisted} ${unlisted === 1 ? 'is' : 'are'} not.` : '.'),
      );
    }
  }
  // Surfaced HERE, not in a log nobody re-reads: this is the artifact an operator
  // reads after every one of the N baseline runs, so a split bucket announces
  // itself at the moment it would corrupt the number.
  if (unknownKinds.length) {
    lines.push(
      `${tag} ⚠ ${unknownKinds.length} unregistered failure kind(s): ${unknownKinds.join(', ')} — ` +
        "register them in the throwing harness's FAILURE_KINDS set (RTA's is " +
        'tests/rta/lib/diagnostics.js), or the flake baseline will aggregate these ' +
        'as separate buckets.',
    );
  }
  return lines;
}

/**
 * Which code this run actually ran against.
 *
 * `commit` alone would over-claim: during RTA work the tree is dirty far more often
 * than not, and a bare SHA on a modified tree asserts a reproducibility the run does
 * not have. So `dirty` rides with it, and a baseline that mixes the two can say so.
 *
 * `--porcelain` with its DEFAULT untracked handling, on purpose: an untracked
 * `.bs` under `source/` is compiled into the build like any other file, so ignoring
 * untracked files would report `dirty: false` for a run whose code HEAD does not
 * describe. Ignored paths are excluded by definition, so `out/` and `.device-runs/`
 * never trip it.
 *
 * Called from `beginRun`, never from `endRun`: the close runs inside a
 * `process.on('exit')` handler, and spawning a subprocess from there is a far worse
 * idea than paying for one git subprocess at the top of a multi-minute device run.
 *
 * `tree` is the git tree hash of the code the run tested, uncommitted edits and
 * untracked files included. It is hashed from a copy of the index, so the real index
 * is never written. `git rev-parse <commit>^{tree}` printing it means the run tested
 * that commit.
 *
 * Returns nulls rather than throwing: a checkout without git, or a tarball export,
 * is a fine place to run the device tests and a bad place to fail them over
 * bookkeeping.
 *
 * The timeout carries that same contract past the case try/catch cannot reach. git
 * can BLOCK rather than fail (a stale `index.lock`, a slow or networked working
 * tree), and a hang here stalls a device run at its open, before any output has
 * explained what it is doing. `execFileSync` raises ETIMEDOUT, which the catch
 * below already degrades to nulls: the run continues without provenance instead of
 * waiting on bookkeeping.
 */
const GIT_TIMEOUT_MS = 5000;

function codeState() {
  const git = (args, env) =>
    execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: GIT_TIMEOUT_MS,
      ...(env ? { env } : {}),
    });
  let commit;
  let dirty;
  try {
    commit = git(['rev-parse', '--short', 'HEAD']).trim() || null;
    dirty = git(['status', '--porcelain']).trim().length > 0;
  } catch {
    return { commit: null, dirty: null, tree: null };
  }
  return { commit, dirty, tree: testedTree(git) };
}

/**
 * The git tree hash of the code a run tested, as `git write-tree` would give it
 * after `git add -A`: tracked edits and untracked files included, ignored files not.
 * A run tested commit X exactly when `git rev-parse X^{tree}` prints this.
 *
 * Hashed through a copy of the index (`GIT_INDEX_FILE`), so the real index and the
 * working tree are never touched. Null when git cannot answer.
 */
function testedTree(git) {
  let scratch;
  try {
    scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'run-tree-'));
    const index = path.join(scratch, 'index');
    const realIndex = path.resolve(git(['rev-parse', '--git-path', 'index']).trim());
    if (fs.existsSync(realIndex)) fs.copyFileSync(realIndex, index);
    const env = { ...process.env, GIT_INDEX_FILE: index };
    git(['add', '-A'], env);
    return git(['write-tree'], env).trim() || null;
  } catch {
    return null;
  } finally {
    if (scratch) fs.rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * Open a run: stamp its origin, and clear the previous run's failure records.
 *
 * Every device entry point wants the same steps around its work, and three of them
 * used to hand-roll a subset. Collapsing them here is what makes the per-kind
 * directory hold: the run kind is named ONCE, at the top, and both the parent and
 * any child it spawns resolve their paths from it.
 *
 * Returns `{ startedAt, dir, env, close }`. Pass `env` into a spawned child so it
 * writes its records where this run's fold will look for them, and call `close()`
 * to fold. It carries the lock, kind, origin, `cumulative` and the invocation
 * provenance this call already resolved, so no caller has to restate them and none
 * can restate them wrongly.
 *
 * `serverResetsHourly` is required (true or false): a runner that omitted it would
 * inherit a guess, so each one states whether the server it drives resets hourly.
 *
 * `runnerArgs` is a PARAMETER rather than something this module derives, for the
 * same reason `cumulative` is: only the caller knows. Every entry point that opens a
 * run here gives `process.argv` a different meaning: `run-roku-tests.js`
 * takes none at all (its scope is a BUILD choice, already separated by `variant`:
 * `test:tdd` / `test:unit` / `test:all`), while `measure`, `capture-screenshots`
 * and the demo runner parse their OWN options, which narrow nothing about a test
 * suite. Reading argv here would record all three as though they had.
 */
let activeAttemptDir;

export function beginRun({
  lock,
  run,
  cumulative = false,
  serverResetsHourly,
  runnerArgs = [],
  attemptDir,
  knownFailures = [],
}) {
  if (typeof serverResetsHourly !== 'boolean') {
    throw new TypeError(
      'beginRun() needs serverResetsHourly: true or false, for whether the server this run drives ' +
        'resets hourly (false when it drives none)',
    );
  }
  activeRunDir = runDir(run);
  activeAttemptDir = attemptDir;
  // Resolved here rather than read from the environment inside `recordDir`, for the
  // same reason `activeRunDir` is: this process OWNS the run, and the lock already
  // paid the ECP lookup the key comes from. A child gets it via `RTA_DEVICE_KEY`
  // below, which was already being carried for `sessionDeviceId`.
  activeDeviceKey = lock?.meta?.deviceKey;
  // Resolved once, AFTER the two values it derives from, so the handle and the child
  // cannot disagree with this process about where the records went.
  activeRecordDir = attemptDir
    ? path.join(attemptDir, path.basename(activeRunDir), 'record')
    : derivedRecordDir();
  runMetaCache = undefined; // a new run means a new record to read back
  closedSummary = undefined; // ...and a close that has not happened yet
  // Written BEFORE the work so it survives a run that never reaches `endRun`.
  const startedAt = new Date().toISOString();
  // Which npm script this was. Every device entry point is invoked by `node`
  // DIRECTLY from its npm script. `test:unit` runs its two parts through `npm run`,
  // and each part calls `node` directly, so the variant recorded is the part
  // (`test:unit:utils`, `test:unit:rest`). Otherwise this arrives as the name the
  // operator actually typed: `test:rta:fast` rather
  // than `test:rta`, `test:integration` rather than the run
  // kind they share. That distinction is invisible in the run kind and matters to a
  // baseline: `:fast` skips the deploy, `:capture` adds per-screen PNG work, and
  // `test:all` is a different suite from `test:unit`. Falls back to the run kind
  // when someone invokes the script by hand.
  const variant = process.env.npm_lifecycle_event || run;
  const { commit, dirty, tree } = codeState();
  // `cumulative` is stamped at the OPEN, not only into the closed summary, because
  // a spawned child needs it WHILE the run is in flight: it is what tells the
  // child its origin is a session's rather than an iteration's. Omitted when false,
  // matching `summarizeRun`, so an ordinary run's record is unchanged.
  writeRunMeta(
    lock.meta,
    {
      run,
      startedAt,
      variant,
      commit,
      dirty,
      tree,
      ...(cumulative ? { cumulative: true } : {}),
      ...(typeof serverResetsHourly === 'boolean' ? { serverResetsHourly } : {}),
    },
    activeRecordDir,
  );
  // Read it straight back, so THIS PROCESS holds the record in memory for the rest of
  // the run.
  //
  // `run-meta.json` USED TO live under `out/`, and `measure --deploy` spawns `npm run
  // build` AFTER this point, which opens with `rimraf build/ out/` and took the file
  // with it. It now lives beside the ledger (see `recordDir`), so that particular
  // delete can no longer reach it; the cache is kept anyway, because it is also what
  // makes every later read free and because `out/` is not the only way a directory
  // goes away mid-run.
  // Every later `runProvenance()` then read a path that no longer existed, caught, and
  // degraded to nulls, so a `--deploy` series published no commit, no dirty flag, no
  // deviceKey and no startedAt: exactly the attribution the ledger exists to carry. It
  // also silently disabled `crossedHourBoundary`, which is derived from that startedAt.
  //
  // Measured on 2026-08-19 rather than reasoned: on an independent 163-record ledger, 33 of 34 series
  // with `deployedFromCheckout: true` carried a null commit, against 1 of 127 for the
  // rest.
  //
  // This warms the EXISTING reader rather than assigning a hand-built object, so there is
  // no second definition of the record to drift from `writeRunMeta`'s merge of
  // `lock.meta`. The file stays the source of truth for every OTHER process.
  //
  // The header's rule already covers this hazard for the LEDGER ("It lives under the
  // device state root, not `out/`, because every `build*` script a device run uses starts
  // with `rimraf build/ out/`"). `run-meta.json` stayed behind under `out/` until the
  // per-run files moved too (see `deviceScope`); caching is what made it safe until then.
  runMeta();
  resetFailures();
  // Same contract as the failure records: a fold may only ever see THIS run's.
  resetAssertions();
  resetRecoveries();
  resetTimings();
  resetResolutions();
  resetImages();
  resetFixtureReadings();
  resetHostReadings();
  // Closed over rather than re-read at close time, so a handle always folds the run
  // it was handed. Note the LIMIT of that: `activeRunDir` and the `closedSummary`
  // guard below are module state, so this makes a handle carry the right VALUES, but
  // it does not make two concurrently-open runs safe in one process. Nothing does
  // that today, and no entry point opens more than one; if one ever needs to,
  // this state moves onto the handle.
  const args = {
    lock,
    run,
    startedAt,
    cumulative,
    serverResetsHourly,
    variant,
    runnerArgs,
    commit,
    dirty,
    tree,
    knownFailures,
  };
  closeArgs = args;
  armCloseOnExit();
  return {
    startedAt,
    dir: activeRunDir,
    // WHERE this run's records went. Exposed rather than left to be re-derived: the
    // handle already carries `dir`, and a caller that reached for it to find
    // `run-meta.json` would now be quietly wrong. See `recordDir`.
    recordDir: activeRecordDir,
    // `RTA_DEVICE_KEY` rides along because the CHILD needs the device's identity and
    // cannot cheaply resolve it: the key comes from an ECP lookup the lock already
    // paid for, in this process. `tests/rta/lib/jellyfin.js` folds it into the
    // DeviceId every session is minted under, so two devices driven at once cannot
    // authenticate as the same client and log each other out. Omitted rather than
    // `null` on the degraded path: `sessionDeviceId` then falls back to a hash of
    // `ROKU_IP`, and an absent var picks that up where the string "null" would not.
    env: {
      RTA_RUN_DIR: activeRunDir,
      // Carried explicitly rather than left for the child to re-derive: the child
      // would compute the same path today, and would silently diverge the day the
      // derivation changes on one side only. Same reasoning as `RTA_RUN_DIR` itself.
      RTA_RECORD_DIR: activeRecordDir,
      ...(lock.meta?.deviceKey ? { RTA_DEVICE_KEY: lock.meta.deviceKey } : {}),
    },
    // The outcome is passed at CLOSE, not at open: it is the one thing about a run
    // that cannot be known when it starts.
    close: (outcome) => endRun({ ...args, outcome }),
  };
}

let closeArgs;
let closedSummary;
let netArmed = false;

/**
 * The safety net that closes a run nobody closed.
 *
 * The entry points hand their exit to signal handlers ending in `process.exit()`
 * (`installRestoreOnStop`'s among them), so an explicit `endRun` on the happy path
 * alone skips the fold on exactly the interrupt a long matrix run is most
 * likely to end with. Registering here rather than in each entry point is what
 * keeps that true for an entry point added later.
 *
 * Legal because `endRun` is all-synchronous (`readFileSync` / `writeFileSync` /
 * `appendFileSync` / `console.log`); an `exit` handler cannot await. `process.exit()`
 * always emits `exit`, and every entry point installs signal listeners, so the
 * default terminate-without-exit path never applies.
 *
 * The explicit `endRun` calls stay where OUTPUT ORDER matters: `rta-run` folds
 * before the registry restore so the summary survives a restore that throws. This
 * net only fires when one did not run.
 */
function armCloseOnExit() {
  if (netArmed) return;
  netArmed = true;
  process.on('exit', () => {
    // Reaching here with an unclosed run IS the definition of a crash: every entry
    // point closes explicitly on the paths it can reach, so the net firing means
    // the run died before one of them ran. Labelling it is what stops a run that
    // never executed a test from reading as a clean pass.
    if (closeArgs && !closedSummary) endRun({ ...closeArgs, outcome: RUN_OUTCOMES.CRASHED });
  });
}

/**
 * Close a run: fold the failure records in, append the run to the ledger, print.
 *
 * IDEMPOTENT. The exit net above may call this after an entry point already has,
 * and a second fold would append a second ledger line for one run, which is
 * precisely the miscount an N-run baseline cannot absorb.
 */
export function endRun({
  lock,
  run,
  startedAt,
  cumulative = false,
  serverResetsHourly,
  variant,
  runnerArgs = [],
  commit,
  dirty,
  tree,
  knownFailures = [],
  outcome,
}) {
  if (closedSummary) return closedSummary;
  const { timings, testTimings, stepTimings, launches } = foldTimings(readTimings());
  const summary = summarizeRun({
    run,
    outcome,
    what: lock?.meta?.holder?.what,
    // Read off the lock here rather than carried from the open, like `what` above
    // and unlike the values below: it is already resolved on `lock.meta` by the time
    // the lock exists, so carrying it would duplicate state for no gain and add a
    // way for the two copies to disagree.
    deviceKey: lock?.meta?.deviceKey,
    lockState: {
      locked: lock?.meta?.locked,
      mode: lock?.meta?.mode,
      degraded: lock?.meta?.degraded,
      reason: lock?.meta?.reason,
    },
    // Resolved at the OPEN and carried here, so the exit net folds the same
    // provenance an explicit close would, and so no git subprocess runs on the
    // exit path. See `codeState`.
    variant,
    // Carried from the OPEN alongside `variant` / `commit` / `dirty`, not re-read from
    // `process.argv`:
    // the exit net folds from inside a `process.on('exit')` handler, and an entry
    // point's argv is not the same question as what it forwarded to a test runner.
    runnerArgs,
    commit,
    dirty,
    tree,
    startedAt,
    endedAt: new Date().toISOString(),
    failures: readFailures(),
    knownFailures,
    assertions: foldAssertions(readAssertions()),
    recoveries: readRecoveries(),
    timings,
    resolutions: foldResolutions(readResolutions()),
    images: foldImages(readImages()),
    fixture: fixtureReadings,
    host: hostReadings,
    cumulative,
    serverResetsHourly,
  });
  closedSummary = summary;
  writeRunMeta(
    lock?.meta,
    {
      run,
      startedAt,
      ...summary,
      ...(testTimings.length ? { testTimings } : {}),
      ...(stepTimings.length ? { stepTimings } : {}),
      ...(launches.length ? { launches } : {}),
    },
    recordDir(),
  );
  appendJsonLine(runsLedgerPath(), summary);
  for (const line of formatRunSummary(summary)) console.log(line);
  return summary;
}
