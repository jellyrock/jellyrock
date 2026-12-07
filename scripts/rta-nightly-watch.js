import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { readCiReport } from './lib/rta-ci.js';
import {
  assessNight,
  DEFAULT_ZONE,
  failedSpecsOf,
  issueText,
  lastGreen,
  mapGaps,
  NIGHT_RUN_NAME,
  nightOf,
  tokenNotice,
} from './lib/rta-nightly-watch.js';
import { replayChanges, selectSpecs } from './rta-selection.js';
import { RTA_AREAS } from '../tests/rta/areas.js';

const WORKFLOW = 'rta-functional-tests.yml';

/** What `gh` and `git` say about the repo, for the morning check. */
function main(env = process.env) {
  const repo = env.GITHUB_REPOSITORY;
  if (!repo) throw new Error('GITHUB_REPOSITORY is not set');
  const cwd = process.cwd();
  const exec = (cmd, args) =>
    execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const api = (endpoint) => JSON.parse(exec('gh', ['api', endpoint]));
  const { workflow_runs: raw } = api(
    `repos/${repo}/actions/workflows/${WORKFLOW}/runs?event=workflow_dispatch&branch=main&per_page=100`,
  );
  const runs = raw
    .map((r) => ({
      id: r.id,
      displayTitle: r.display_title,
      attempt: r.run_attempt,
      headSha: r.head_sha,
      createdAt: r.created_at,
      status: r.status,
      conclusion: r.conclusion,
      htmlUrl: r.html_url,
    }))
    .filter((run) => run.displayTitle === NIGHT_RUN_NAME);
  const night = nightOf(Date.now(), DEFAULT_ZONE);
  const notice = tokenNotice(env.RTA_DISPATCH_TOKEN_EXPIRES, Date.now(), DEFAULT_ZONE);
  const jobsFor = (run) =>
    api(`repos/${repo}/actions/runs/${run.id}/jobs`).jobs.map((job) => ({
      name: job.name,
      conclusion: job.conclusion,
      steps: (job.steps ?? []).map((step) => ({
        name: step.name,
        conclusion: step.conclusion,
      })),
    }));
  const assessment = assessNight({
    night,
    runs,
    timeZone: DEFAULT_ZONE,
    jobsFor,
    readReport: (run) => {
      const name = `rta-verdict-${run.id}-${run.attempt}`;
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-night-'));
      try {
        exec('gh', ['run', 'download', String(run.id), '--repo', repo, '-n', name, '-D', dir]);
        return readCiReport(path.join(dir, `${name}.json`), {
          commit: run.headSha,
          runId: String(run.id),
          attempt: String(run.attempt),
        });
      } catch {
        return null;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  });
  return assessment.then(async (result) => {
    const context = { night };
    const failedSpecs = failedSpecsOf(result.report);
    const rtaPassed = (run) =>
      jobsFor(run).some((job) => job.name === 'rta' && job.conclusion === 'success');
    const green =
      result.state === 'red' && result.run
        ? await lastGreen(runs, Date.parse(result.run.createdAt), rtaPassed)
        : null;
    context.lastGreenRun = green;
    if (result.state !== 'red') {
      // Nothing to check for a night that is not red.
    } else if (!failedSpecs.length) {
      context.gapNote = 'the report lists no failed spec files';
    } else if (!green) {
      context.gapNote = 'no earlier night where the suite passed to compare with';
    } else {
      let commits;
      try {
        commits = exec('git', [
          'log',
          '--first-parent',
          '--format=%H%x09%s',
          `${green.headSha}..${result.run.headSha}`,
        ])
          .split('\n')
          .filter(Boolean)
          .map((line) => {
            const [sha, ...subject] = line.split('\t');
            return { sha, subject: subject.join('\t') };
          });
      } catch {
        commits = null;
      }
      if (commits === null) {
        context.gapNote = 'the commits between the two nights are not in this checkout';
      } else {
        const select = (sha) => {
          const changes = replayChanges(cwd, sha);
          if (changes.scope === 'full') return changes;
          return selectSpecs(cwd, changes.paths ?? [], RTA_AREAS);
        };
        context.commitCount = commits.length;
        context.gaps = mapGaps({ failedSpecs, commits, select });
      }
    }
    let text = issueText(result, context);
    if (notice) text = `${text}\n${notice}\n`;
    return { result, text, tokenNotice: notice };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { result, text, tokenNotice: notice } = await main();
    if (process.argv.includes('--json')) {
      console.log(JSON.stringify({ ...result, text, tokenNotice: notice }, null, 2));
    } else {
      fs.writeFileSync('night-report.md', text);
      if (process.env.GITHUB_OUTPUT) {
        fs.appendFileSync(
          process.env.GITHUB_OUTPUT,
          `state=${result.state}\ntoken=${notice ? 'notice' : 'ok'}\n`,
        );
      }
      console.log(`state=${result.state}`);
    }
  } catch (error) {
    console.error(`could not read the run history: ${error.message}`);
    process.exitCode = 1;
  }
}
