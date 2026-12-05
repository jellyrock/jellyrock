import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { readCiReport } from './rta-ci.js';

const WORKFLOW = 'rta-functional-tests.yml';
const short = (sha) => sha.slice(0, 7);

/**
 * Look for a passed RTA run that still covers `headSha`. Every earlier push run
 * decides itself: a skipped `rta` job after a successful `check-skip` was a
 * legitimate skip and is transparent; any other outcome breaks the chain.
 */
export async function findReleaseProof({
  headSha,
  currentRunId,
  pushRuns,
  jobsFor,
  dispatchRunsFor,
  isAncestor,
  readProof,
  maxRuns = 100,
}) {
  const passedBy = async (run, sha) => {
    const report = await readProof(run);
    return report?.verdict === 'passed' && report.commit === sha;
  };
  const dispatchPass = async (sha) => {
    for (const dispatch of await dispatchRunsFor(sha)) {
      if (await passedBy(dispatch, sha)) return dispatch;
    }
    return null;
  };

  let examined = 0;
  for (const run of pushRuns) {
    if (run.id === currentRunId || !(await isAncestor(run.headSha))) continue;
    if (examined >= maxRuns) {
      return { verdict: 'not-run', reason: `no passing RTA run within the last ${maxRuns} pushes` };
    }
    examined += 1;
    const sha = run.headSha;
    const jobs = await jobsFor(run);
    if (jobs.rta === 'success' && (await passedBy(run, sha))) {
      return { verdict: 'passed', from: sha, runId: run.id };
    }
    const dispatch = await dispatchPass(sha);
    if (dispatch) return { verdict: 'passed', from: sha, runId: dispatch.id };
    if (jobs.rta === 'skipped' && jobs.checkSkip === 'success') continue;
    return {
      verdict: 'not-run',
      reason: `the push at ${short(sha)} needed RTA and has no passing run`,
    };
  }
  const dispatch = await dispatchPass(headSha);
  if (dispatch) return { verdict: 'passed', from: headSha, runId: dispatch.id };
  return { verdict: 'not-run', reason: `no passing RTA run covers ${short(headSha)}` };
}

function main(env = process.env) {
  const repo = env.GITHUB_REPOSITORY;
  const headSha = env.GITHUB_SHA;
  const ref = env.GITHUB_REF_NAME;
  const currentRunId = Number(env.GITHUB_RUN_ID);
  if (!repo || !headSha || !ref || !currentRunId) throw new Error('missing Actions environment');
  const run = (args) =>
    execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const api = (endpoint) => JSON.parse(run(['api', endpoint]));
  const mapRuns = (data) =>
    data.workflow_runs.map((r) => ({
      id: r.id,
      attempt: r.run_attempt,
      headSha: r.head_sha,
      createdAt: r.created_at,
    }));
  const runsUrl = `repos/${repo}/actions/workflows/${WORKFLOW}/runs`;
  return findReleaseProof({
    headSha,
    currentRunId,
    pushRuns: mapRuns(api(`${runsUrl}?branch=${encodeURIComponent(ref)}&event=push&per_page=100`)),
    jobsFor: (r) => {
      const { jobs } = api(`repos/${repo}/actions/runs/${r.id}/jobs`);
      const conclusion = (name) => jobs.find((j) => j.name === name)?.conclusion ?? null;
      return { checkSkip: conclusion('check-skip'), rta: conclusion('rta') };
    },
    dispatchRunsFor: (sha) =>
      mapRuns(api(`${runsUrl}?event=workflow_dispatch&head_sha=${sha}&per_page=100`)),
    isAncestor: (sha) => {
      if (sha === headSha) return true;
      const { status } = api(`repos/${repo}/compare/${sha}...${headSha}`);
      return status === 'ahead' || status === 'identical';
    },
    readProof: (r) => {
      const name = `rta-verdict-${r.id}-${r.attempt}`;
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-proof-'));
      try {
        run(['run', 'download', String(r.id), '--repo', repo, '-n', name, '-D', dir]);
        return readCiReport(path.join(dir, `${name}.json`), {
          commit: r.headSha,
          runId: String(r.id),
          attempt: String(r.attempt),
        });
      } catch {
        return null;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await main();
    if (result.verdict === 'passed') {
      console.log(`carried ${result.from} ${result.runId}`);
    } else {
      console.log(`not-run ${result.reason}`);
      process.exitCode = 1;
    }
  } catch {
    console.log('not-run could not read the run history');
    process.exitCode = 1;
  }
}
