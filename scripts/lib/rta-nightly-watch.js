import { formatCiSummary } from './rta-ci.js';

export const DEFAULT_ZONE = 'America/New_York';
/** The run name rta-functional-tests.yml gives the nightly dispatch on main. */
export const NIGHT_RUN_NAME = 'RTA nightly';
/** Warn this many days or fewer before the nightly trigger's token expires. */
export const TOKEN_WARN_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
// A check delayed past midnight still names the night before, up to about 07:00 the next day.
const NIGHT_LAG_MS = 7 * 60 * 60 * 1000;
const WINDOW_STEP = 'Check the time left';

/** The local date (`YYYY-MM-DD`) of an instant in a time zone. */
export function localDate(ms, timeZone = DEFAULT_ZONE) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ms));
}

/** The night the morning check reports on: the zone's date seven hours ago. */
export const nightOf = (nowMs, timeZone = DEFAULT_ZONE) =>
  localDate(nowMs - NIGHT_LAG_MS, timeZone);

/**
 * A line for the report when the nightly trigger's token needs attention, or null.
 * `expires` is the `RTA_DISPATCH_TOKEN_EXPIRES` Actions variable (`YYYY-MM-DD`); days
 * count in the zone's dates.
 */
export function tokenNotice(expires, nowMs, timeZone = DEFAULT_ZONE) {
  const how = '(see "Run the nightly trigger")';
  if (!expires) {
    return "The nightly trigger's token expiry is not recorded: set the `RTA_DISPATCH_TOKEN_EXPIRES` Actions variable (YYYY-MM-DD).";
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(expires);
  const expiresMs = match
    ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : NaN;
  if (Number.isNaN(expiresMs) || new Date(expiresMs).toISOString().slice(0, 10) !== expires) {
    return `The nightly trigger's token expiry \`${expires}\` is unreadable: set the \`RTA_DISPATCH_TOKEN_EXPIRES\` Actions variable as YYYY-MM-DD.`;
  }
  const [year, month, day] = localDate(nowMs, timeZone).split('-').map(Number);
  const days = Math.round((expiresMs - Date.UTC(year, month - 1, day)) / DAY_MS);
  if (days < 0) return `The nightly trigger's token expired on ${expires}: replace it ${how}.`;
  if (days <= TOKEN_WARN_DAYS) {
    return `The nightly trigger's token expires on ${expires} (${days} days): replace it ${how}.`;
  }
  return null;
}

/**
 * Classify the nightly run of one night. `runs` are the workflow's nightly runs,
 * newest first; `jobsFor(run)` returns each job's name, conclusion and steps;
 * `readReport(run)` returns the verified report or null.
 */
export async function assessNight({ night, runs, jobsFor, readReport, timeZone = DEFAULT_ZONE }) {
  const run = runs.find((r) => localDate(Date.parse(r.createdAt), timeZone) === night);
  if (!run) return { state: 'missing' };
  if (run.status !== 'completed') return { state: 'running', run };
  const jobs = await jobsFor(run);
  const report = await readReport(run);
  const rta = jobs.find((job) => job.name === 'rta');
  const lateStep = rta?.steps?.find((step) => step.name === WINDOW_STEP);
  const sweepJob = jobs.find((job) => job.name === 'sweep');
  // A sweep that found too little time left did not run, so it is late, not failed.
  const sweepLate = sweepJob?.steps?.find((step) => step.name === WINDOW_STEP);
  const sweep = sweepLate?.conclusion === 'failure' ? 'late' : (sweepJob?.conclusion ?? 'skipped');
  let verdict = 'unverified';
  if (report) verdict = report.verdict;
  else if (lateStep?.conclusion === 'failure') verdict = 'late';
  let state = 'red';
  if (verdict === 'passed' && sweep === 'success') state = 'green';
  else if (verdict === 'late') state = 'late';
  return { state, run, verdict, sweep, report };
}

/**
 * The newest completed run created before `before` (ms) whose RTA suite passed, or null.
 * The sweep does not count: a night whose suite passed proves the commits before it did
 * not break a spec, even when its sweep failed. `rtaPassed(run)` says whether the run's
 * `rta` job succeeded; it is asked only about runs that did not succeed as a whole.
 */
export async function lastGreen(runs, before, rtaPassed) {
  for (const run of runs) {
    if (run.status !== 'completed' || Date.parse(run.createdAt) >= before) continue;
    if (run.conclusion === 'success' || (await rtaPassed(run))) return run;
  }
  return null;
}

const prOf = (subject) => {
  const match = /\(#(\d+)\)\s*$/.exec(subject ?? '');
  return match ? Number(match[1]) : null;
};

/**
 * For each failed spec, the commits since the suite last passed whose selection picked
 * it. A spec with an empty `pickedBy` is a map gap. With no commits there is nothing to
 * pick it and nothing to blame, so no spec is reported. `commits` are `{ sha, subject }`; `select(sha)` returns a selection.
 */
export function mapGaps({ failedSpecs, commits, select }) {
  if (commits.length === 0) return [];
  const selections = commits.map((commit) => ({ commit, selection: select(commit.sha) }));
  return failedSpecs.map((spec) => ({
    spec,
    pickedBy: selections
      .filter(
        ({ selection }) =>
          selection.scope === 'full' ||
          (selection.scope === 'subset' && selection.specs.includes(spec)),
      )
      .map(({ commit }) => ({ sha: commit.sha, pr: prOf(commit.subject) })),
  }));
}

/** Specs with a failed case in a report. */
export const failedSpecsOf = (report) =>
  (report?.failures?.specs ?? []).filter((spec) => spec.failed > 0).map((spec) => spec.path);

const link = (run) => (run?.htmlUrl ? `[run ${run.id}](${run.htmlUrl})` : `run ${run?.id}`);

/**
 * The Markdown for one night. `gaps` is the map-gap result, or null when the check did
 * not run, in which case `gapNote` says why. `commitCount` is the number of commits
 * the check looked at.
 */
export function issueText(
  assessment,
  { gaps = null, gapNote = '', lastGreenRun = null, commitCount = 0, night = '' } = {},
) {
  const { state, run, verdict, sweep, report } = assessment;
  const head = `Nightly RTA run ${night}: ${state}${run ? ` (${link(run)})` : ''}`;
  const lines = [head, ''];
  if (state === 'green') {
    lines.push(`The suite passed (${verdict}) and the SyncPlay sweep succeeded (${sweep}).`);
  } else if (state === 'missing') {
    lines.push(
      'No nightly run started that night. The home-server timer starts it: check the timer\'s log and that its token has not expired (see "Run the nightly trigger" in `docs/dev/rta-tests.md`).',
    );
  } else if (state === 'running') {
    lines.push("The night's run had not finished when this check ran.");
  } else if (state === 'late') {
    lines.push(
      "The run had too little time left before the night's end to run the suite, so it did not take the device.",
    );
    lines.push('', `SyncPlay sweep: ${sweep}.`);
  } else {
    lines.push(`Verdict: ${verdict}. SyncPlay sweep: ${sweep}.`);
    const summary = report ? formatCiSummary(report) : '';
    if (summary) lines.push('', summary.trimEnd());
    else if (!report)
      lines.push('', 'The run left no readable report, so the failed specs are unknown.');
    if (gaps !== null) {
      lines.push('', '### Map gaps (with the current area map)', '');
      if (commitCount === 0) {
        lines.push(
          `No commits landed on main since the suite last passed${lastGreenRun ? ` (${link(lastGreenRun)})` : ''}, so the cause is outside the code: the device, the server or a flaky case. This is not a map gap.`,
        );
      } else {
        const since = `since the suite last passed${lastGreenRun ? ` (${link(lastGreenRun)})` : ''}`;
        for (const { spec, pickedBy } of gaps) {
          if (pickedBy.length === 0) {
            lines.push(
              `- \`${spec}\`: possible map gap (or a flaky case), none of the ${commitCount} commits ${since} would have picked it.`,
            );
          } else {
            const who = pickedBy.map(({ sha, pr }) => (pr ? `#${pr}` : sha.slice(0, 7))).join(', ');
            lines.push(`- \`${spec}\`: picked by ${who}. Not a map gap.`);
          }
        }
        if (gaps.length === 0) lines.push('No failed spec to check.');
      }
    } else if (gapNote) {
      lines.push('', `Map-gap check not run: ${gapNote}.`);
    }
  }
  return `${lines.join('\n')}\n`;
}
