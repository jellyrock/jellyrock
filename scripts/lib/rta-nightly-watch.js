import { formatCiSummary } from './rta-ci.js';

export const DEFAULT_ZONE = 'America/New_York';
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

/** The night the morning check reports on: today's date in the zone. */
export const nightOf = (nowMs, timeZone = DEFAULT_ZONE) => localDate(nowMs, timeZone);

/**
 * Classify the scheduled run of one night. `runs` are the workflow's scheduled runs,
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
      'No scheduled run started that night. GitHub can delay or drop a scheduled run, or the schedule may be disabled (`gh workflow view rta-functional-tests.yml` shows its state).',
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
