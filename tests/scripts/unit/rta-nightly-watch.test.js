import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { parse } from 'yaml';
import { formatCiReport, publicNames } from '../../../scripts/lib/rta-ci.js';
import {
  assessNight,
  DEFAULT_ZONE,
  issueText,
  lastGreen,
  mapGaps,
  nightOf,
  TOKEN_WARN_DAYS,
  tokenNotice,
} from '../../../scripts/lib/rta-nightly-watch.js';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const read = (file) => fs.readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
const sha = (c) => c.repeat(40);
const specs = (name) => `tests/rta/specs/${name}.spec.js`;

// The night of Friday 2026-12-04 in winter: the run starts 00:40 EST, which is 05:40Z.
const night = '2026-12-04';
const winterRun = (extra = {}) => ({
  id: 10,
  attempt: 1,
  headSha: sha('a'),
  createdAt: '2026-12-04T05:40:00Z',
  status: 'completed',
  conclusion: 'failure',
  htmlUrl: 'https://example.test/runs/10',
  ...extra,
});
const job = (name, conclusion, steps = []) => ({ name, conclusion, steps });
const passedReport = { verdict: 'passed' };
const assess = (runs, { jobs = [], report = null } = {}) =>
  assessNight({ night, runs, jobsFor: async () => jobs, readReport: async () => report });

it('names the local date a morning check reports on, in winter and in summer', () => {
  expect(nightOf(Date.parse('2026-12-04T12:20:00Z'))).toBe('2026-12-04');
  expect(nightOf(Date.parse('2026-07-04T11:20:00Z'))).toBe('2026-07-04');
});

it('names the night before for a check GitHub delays past midnight, until 07:00', () => {
  // 05:47 EST the next day still reports the night of 2026-12-04.
  expect(nightOf(Date.parse('2026-12-05T10:47:00Z'))).toBe('2026-12-04');
  // 07:01 EST reports the new date.
  expect(nightOf(Date.parse('2026-12-05T12:01:00Z'))).toBe('2026-12-05');
});

it('finds the night by the zone, not by the UTC date', async () => {
  const jobs = [job('rta', 'success'), job('sweep', 'success')];
  const picked = await assess([winterRun({ status: 'completed' })], { jobs, report: passedReport });
  expect(picked.run.id).toBe(10);
  // A run from the evening before, 22:00 EST, is already the next UTC date (03:00Z).
  const evening = winterRun({ id: 9, createdAt: '2026-12-04T03:00:00Z' });
  expect(await assess([evening])).toEqual({ state: 'missing' });
});

it('does not pick the run of the night before', async () => {
  const before = winterRun({ id: 8, createdAt: '2026-12-03T05:40:00Z' });
  expect(await assess([before])).toEqual({ state: 'missing' });
});

it('reports a run still going as running', async () => {
  const run = winterRun({ status: 'in_progress', conclusion: null });
  expect(await assess([run])).toEqual({ state: 'running', run });
});

it('is green only when the suite passed and the sweep succeeded', async () => {
  const runs = [winterRun()];
  const ok = await assess(runs, {
    jobs: [job('rta', 'success'), job('sweep', 'success')],
    report: passedReport,
  });
  expect(ok.state).toBe('green');
  for (const sweep of [job('sweep', 'failure'), null]) {
    const result = await assess(runs, {
      jobs: [job('rta', 'success'), ...(sweep ? [sweep] : [])],
      report: passedReport,
    });
    expect(result.state).toBe('red');
    expect(result.sweep).toBe(sweep ? 'failure' : 'skipped');
  }
});

it('calls a night with no report and a failed time check late', async () => {
  const jobs = [job('rta', 'failure', [{ name: 'Check the time left', conclusion: 'failure' }])];
  const late = await assess([winterRun()], { jobs });
  expect(late).toMatchObject({ state: 'late', verdict: 'late' });
  const unknown = await assess([winterRun()], { jobs: [job('rta', 'failure')] });
  expect(unknown).toMatchObject({ state: 'red', verdict: 'unverified' });
});

it('calls a sweep that found too little time late, not failed', async () => {
  const result = await assess([winterRun()], {
    jobs: [
      job('rta', 'success'),
      job('sweep', 'failure', [{ name: 'Check the time left', conclusion: 'failure' }]),
    ],
    report: passedReport,
  });
  expect(result).toMatchObject({ state: 'red', verdict: 'passed', sweep: 'late' });
  expect(issueText(result, { night })).toContain('SyncPlay sweep: late.');
});

it('is red with the report verdict for a failed suite', async () => {
  const result = await assess([winterRun()], {
    jobs: [job('rta', 'failure'), job('sweep', 'success')],
    report: { verdict: 'suite-failed' },
  });
  expect(result).toMatchObject({ state: 'red', verdict: 'suite-failed', sweep: 'success' });
});

const ok = (id, createdAt, conclusion = 'success') => ({
  id,
  createdAt,
  status: 'completed',
  conclusion,
});

it('finds the newest earlier run whose suite passed', async () => {
  const runs = [
    ok(3, '2026-12-04T05:40:00Z'),
    ok(2, '2026-12-03T05:40:00Z', 'failure'),
    ok(1, '2026-12-02T05:40:00Z'),
  ];
  const never = async () => false;
  expect((await lastGreen(runs, Date.parse('2026-12-04T05:40:00Z'), never)).id).toBe(1);
  expect(await lastGreen(runs, Date.parse('2026-12-01T00:00:00Z'), never)).toBeNull();
});

it('takes a night whose suite passed and whose sweep failed as the last pass', async () => {
  // Night 2's suite passed, so the commits before it did not break a spec, even though
  // its failed sweep made the run fail. Counting from night 1 would blame them.
  const runs = [
    ok(3, '2026-12-04T05:40:00Z', 'failure'),
    ok(2, '2026-12-03T05:40:00Z', 'failure'),
    ok(1, '2026-12-02T05:40:00Z'),
  ];
  const asked = [];
  const rtaPassed = async (run) => {
    asked.push(run.id);
    return run.id === 2;
  };
  expect((await lastGreen(runs, Date.parse('2026-12-04T05:40:00Z'), rtaPassed)).id).toBe(2);
  expect(asked).toEqual([2]);
});

const commit = (c, subject) => ({ sha: sha(c), subject });
const selections = {
  [sha('1')]: { scope: 'subset', specs: [specs('dialogs')] },
  [sha('2')]: { scope: 'full', reason: 'harness' },
  [sha('3')]: { scope: 'none', paths: ['docs/x.md'] },
};
const select = (s) => selections[s];

it('lists the PR whose subset picked a failed spec', () => {
  const [gap] = mapGaps({
    failedSpecs: [specs('dialogs')],
    commits: [commit('1', 'fix(dialogs): Do it (#12)'), commit('3', 'docs: Words (#13)')],
    select,
  });
  expect(gap.pickedBy).toEqual([{ sha: sha('1'), pr: 12 }]);
});

it('counts a full selection as picking every spec', () => {
  const [gap] = mapGaps({
    failedSpecs: [specs('screens')],
    commits: [commit('2', 'chore: Harness change (#20)')],
    select,
  });
  expect(gap.pickedBy).toEqual([{ sha: sha('2'), pr: 20 }]);
});

it('reports a spec no commit picked as a map gap, and none-selections pick nothing', () => {
  const [gap] = mapGaps({
    failedSpecs: [specs('screens')],
    commits: [commit('1', 'fix: A (#1)'), commit('3', 'docs: B (#2)')],
    select,
  });
  expect(gap).toEqual({ spec: specs('screens'), pickedBy: [] });
});

it('reports no gaps when the code did not change since the suite last passed', () => {
  expect(mapGaps({ failedSpecs: [specs('screens')], commits: [], select })).toEqual([]);
  const text = issueText(
    { state: 'red', run: winterRun(), verdict: 'suite-failed', sweep: 'success', report: null },
    { gaps: [], commitCount: 0, lastGreenRun: winterRun({ id: 5 }), night },
  );
  expect(text).toContain('outside the code');
  expect(text).not.toContain('possible map gap');
});

it('writes the run link and the gap line, and withholds private case names', () => {
  const sentinel = 'synthetic-private-fixture-sentinel';
  const report = formatCiReport(
    { commit: sha('a'), runId: '10', attempt: '1' },
    {
      verdict: 'suite-failed',
      coverage: { specs: 3, passed: 8, skipped: 2, required: 4, requiredPassed: 1 },
      restored: true,
      lockReleased: true,
      elapsedMs: { install: 3, preflight: 4, build: 5, setup: 6, suite: 7, restore: 8 },
      failures: {
        stoppedEarly: null,
        notRun: 0,
        specs: [{ path: specs('screens'), passed: 1, failed: 1, skipped: 0, pending: 0 }],
        cases: [{ spec: specs('screens'), name: `screen "${sentinel}" loads` }],
        missingRequired: [],
      },
    },
    { names: publicNames(repo) },
  );
  const gaps = mapGaps({
    failedSpecs: [specs('screens')],
    commits: [commit('1', 'fix: A (#1)')],
    select,
  });
  const text = issueText(
    { state: 'red', run: winterRun(), verdict: 'suite-failed', sweep: 'success', report },
    { gaps, commitCount: 1, lastGreenRun: winterRun({ id: 5 }), night },
  );
  expect(text.split('\n')[0]).toContain('https://example.test/runs/10');
  expect(text).toContain('possible map gap (or a flaky case), none of the 1 commits');
  expect(text).toContain('(name withheld)');
  expect(text).not.toContain(sentinel);
});

it('sends a missing night to the timer and its token, and a late one had too little time', () => {
  const missing = issueText({ state: 'missing' }, { night });
  expect(missing).toContain('home-server timer');
  expect(missing).toContain('token');
  expect(missing).toContain('Run the nightly trigger');
  expect(missing).not.toContain('gh workflow view');
  const late = issueText(
    { state: 'late', run: winterRun(), verdict: 'late', sweep: 'skipped', report: null },
    { night },
  );
  expect(late).toContain('too little time left');
  expect(late).not.toMatch(/\d\d:\d\d/);
});

it('keeps the watchdog in the nightly run zone and after its end', () => {
  const nightly = parse(read('.github/workflows/rta-functional-tests.yml'));
  const watch = parse(read('.github/workflows/rta-nightly-watch.yml'));
  const [, start, zone] = /^OnCalendar=\*-\*-\* (\d\d:\d\d) (\S+)$/m.exec(
    read('scripts/ci/systemd/rta-nightly.timer'),
  );
  const [watchCron] = watch.on.schedule;
  expect(watchCron.timezone).toBe(zone);
  const [m, h] = watchCron.cron.split(' ').map(Number);
  const [endH, endM] = nightly.env.RTA_NIGHTLY_END.split(':').map(Number);
  const [startH, startM] = start.split(':').map(Number);
  expect(h * 60 + m).toBeGreaterThan(endH * 60 + endM);
  expect(startH * 60 + startM).toBeLessThan(endH * 60 + endM);
  expect(DEFAULT_ZONE).toBe(nightly.env.RTA_NIGHTLY_TZ);
});

// Noon EST on 2026-12-07.
const noon = Date.parse('2026-12-07T17:00:00Z');

it('asks for the token expiry when it is not recorded', () => {
  expect(tokenNotice(undefined, noon)).toContain('not recorded');
  expect(tokenNotice('', noon)).toContain('RTA_DISPATCH_TOKEN_EXPIRES');
});

it.each([['2026-13-01'], ['2026-02-30'], ['12/21/2026'], ['2026-12-21T00:00']])(
  'calls the token expiry %o unreadable',
  (value) => {
    expect(tokenNotice(value, noon)).toContain('is unreadable');
  },
);

it('warns from 14 days before the token expires, and after it expired', () => {
  expect(TOKEN_WARN_DAYS).toBe(14);
  expect(tokenNotice('2026-12-22', noon)).toBeNull();
  expect(tokenNotice('2026-12-21', noon)).toContain('expires on 2026-12-21 (14 days)');
  expect(tokenNotice('2026-12-07', noon)).toContain('expires on 2026-12-07 (0 days)');
  expect(tokenNotice('2026-12-06', noon)).toContain('expired on 2026-12-06');
  // 21:00 EST is already the next UTC date; the days still count in the zone.
  expect(tokenNotice('2026-12-07', Date.parse('2026-12-08T02:00:00Z'))).toContain('(0 days)');
});

it('reports a token notice even on a green night, and closes only without one', () => {
  const watch = parse(read('.github/workflows/rta-nightly-watch.yml'));
  const steps = watch.jobs.watch.steps;
  const close = steps.find(({ name }) => name === 'Close the issue on a green night');
  const report = steps.find(({ name }) => name === 'Report a night that did not pass');
  const readStep = steps.find(({ id }) => id === 'night');
  expect(readStep.env.RTA_DISPATCH_TOKEN_EXPIRES).toBe('${{ vars.RTA_DISPATCH_TOKEN_EXPIRES }}');
  expect(close.if).toContain("steps.night.outputs.token != 'notice'");
  expect(report.if).toContain("|| steps.night.outputs.token == 'notice'");
});
