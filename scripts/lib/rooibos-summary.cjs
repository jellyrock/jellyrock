// Reads the summary Rooibos's console reporter prints at the end of a device test
// run, and says how many counted tests it never reported.
//
// `Total` counts every test that ran. Rooibos 6.0.0-alpha.55 and alpha.56 printed
// `Ignored` from a build-time count that left out a test `@ignore`d on its own (an
// ignored group or suite was counted), so such a test appeared in `Total` and in no
// other line, and the run still read as a clean pass. Rooibos prints the runtime count
// since 6.0.0-alpha.57 (its PR #435); this check notices if anything ever leaves a
// counted test unreported again.

const SUMMARY_LINE = /^\s*(Total|Passed|Crashed|Failed|Ignored):\s*(\d+)\s*$/;
const FIELDS = ['total', 'passed', 'crashed', 'failed', 'ignored'];

/**
 * Collects summary fields from console lines as they arrive. The last value seen
 * wins, so a test that happens to print "Total: 5" cannot shadow the real summary.
 */
function createSummaryCollector() {
  const fields = {};
  return {
    addLine(line) {
      const match = SUMMARY_LINE.exec(line);
      if (match) fields[match[1].toLowerCase()] = Number(match[2]);
    },
    /** The summary, or null when the run never printed a complete one. */
    summary() {
      return FIELDS.every((key) => key in fields) ? { ...fields } : null;
    },
  };
}

/**
 * Tests counted in `total` but reported as none of passed / crashed / failed /
 * ignored. Negative when `ignored` over-counts (Rooibos before 6.0.0-alpha.57 added 1 for an
 * ignored suite on top of its tests), which hides nothing.
 */
function unaccountedTests({ total, passed, crashed, failed, ignored }) {
  return total - (passed + crashed + failed + ignored);
}

// The most cases one install of a unit-suite part may hold. One install of the whole
// unit suite blocks on a 512 MB Roku after a few thousand cases (followup
// unit-suite-hangs-low-end), so `test:unit` runs as two parts, and a part that grows
// to this fails, before it reaches the stall. Move a test folder from the larger part
// to the other (the last `files` entries of bsconfig-tests-unit-utils.json and
// bsconfig-tests-unit-rest.json) to bring it back under. The split lives in `files`: a
// Rooibos `includeFilters` only stops Rooibos processing a spec, which still compiles
// and collides (duplicate-identifier `_`).
const PART_CASE_LIMITS = {
  'test:unit:utils': 5000,
  'test:unit:rest': 5000,
};

/** The part's limit when `total` passes it, otherwise null (any other npm script has none). */
function caseLimitExceeded(variant, total) {
  const limit = PART_CASE_LIMITS[variant];
  if (limit === undefined) return null;
  return total > limit ? limit : null;
}

/**
 * Marks the manifest's `title=` value with this run's id. The device prints the
 * sideloaded app's title in its `Running dev` line, which is how the runner tells this
 * run's output from a replay of the previous app's.
 */
function stampManifestTitle(manifestText, runId) {
  const titleLine = /^(title=.*?)[ \t]*(\r?)$/m;
  if (!titleLine.test(manifestText)) {
    throw new Error('manifest has no title= line to stamp');
  }
  return manifestText.replace(titleLine, `$1 run-${runId}$2`);
}

/**
 * Says which console lines belong to this run. The Roku replays its buffer when the
 * console connects, so lines from the previous app can arrive first. Nothing counts
 * until the `Running dev` line carrying this run's stamped title appears.
 */
function createRunGate(runId) {
  const marker = new RegExp(`^------ Running dev '.* run-${runId}' main ------`);
  let open = false;
  return {
    accepts(line) {
      if (open) return true;
      if (marker.test(line.trim())) open = true;
      return open;
    },
  };
}

/**
 * Times each suite by the wall-clock gap between consecutive `> SUITE: <name>` console
 * lines as they arrive, the last one closed by the `[START TEST REPORT]` line. The gap
 * covers setup and hooks, which the report's per-test times leave out. `addLine` returns
 * the suite that closed on this line (`{ name, ms }`) or null.
 */
function createSuiteTimer(now = Date.now) {
  let open = null;
  let done = false;
  const close = () => {
    if (!open) return null;
    const closed = { name: open.name, ms: now() - open.at };
    open = null;
    return closed;
  };
  return {
    addLine(line) {
      if (done) return null;
      if (line.includes('[START TEST REPORT]')) {
        const closed = close();
        done = true;
        return closed;
      }
      const match = /^> SUITE: (.*?)>*\s*$/.exec(line);
      if (!match) return null;
      const closed = close();
      open = { name: match[1].trim(), at: now() };
      return closed;
    },
    /** The suite running now, or null before the first and after the report starts. */
    current() {
      return open ? open.name : null;
    },
  };
}

/** True for the line Rooibos prints when a case ends, whatever its result. */
function isCaseEnd(line) {
  return line.startsWith('<<<< END It:');
}

const SUITE_PREFIX = '> SUITE: ';

/**
 * The longest suite name Rooibos prints whole on its `> SUITE:` line, read from its own
 * source: the console reporter pads that line to a fixed width with `fillText`, which cuts
 * a line that reaches the width to its start and `...`. A cut name is not found by a grep
 * of the log or the run record for the suite's full name. Null when either source no
 * longer has the shape read here.
 */
function suiteNameLimit(reporterSource, commonUtilsSource) {
  const width = /fillText\("> SUITE: " \+ event\.suite\.name, ">", (\d+)\)/.exec(reporterSource);
  const cutsAtWidth = /if len\(text\) >= numChars then/.test(commonUtilsSource);
  if (!width || !cutsAtWidth) return null;
  return Number(width[1]) - SUITE_PREFIX.length - 1;
}

/** Every `@suite("…")` name in a spec file's source, in order. */
function suiteNames(specSource) {
  return [...specSource.matchAll(/@suite\("([^"]*)"\)/g)].map((match) => match[1]);
}

/** The suite names in a spec file's source that Rooibos would print cut. */
function suiteNamesTooLong(specSource, limit) {
  return suiteNames(specSource).filter((name) => [...name].length > limit);
}

const SETUP_ERROR = '[Rooibos Error]: ERROR running test setup function';
const REGISTRY_GUARD = '[Test registry guard]';

/**
 * A plain message for a console line that means the run cannot count as passed, or null.
 * Rooibos drops a group whose `setup()` threw from `Total` and still reports PASS.
 * BaseTestSuite prints the guard line when a suite changed the real registry.
 */
function hookProblem(line) {
  if (line.includes(SETUP_ERROR)) return "a setup() threw, so its group's tests never ran";
  if (line.startsWith(REGISTRY_GUARD)) return line;
  return null;
}

module.exports = {
  hookProblem,
  suiteNameLimit,
  suiteNames,
  suiteNamesTooLong,
  createSuiteTimer,
  isCaseEnd,
  createSummaryCollector,
  unaccountedTests,
  PART_CASE_LIMITS,
  caseLimitExceeded,
  stampManifestTitle,
  createRunGate,
};
