import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { formatCiReport, readCiReport, writeCiReport } from '../../../scripts/lib/rta-ci.js';
import { findReleaseProof } from '../../../scripts/lib/rta-release-proof.js';

const sha = (c) => c.repeat(40);
const run = (id, c) => ({ id, attempt: 1, headSha: sha(c), createdAt: '2026-12-02T00:00:00Z' });
const SKIPPED = { checkSkip: 'success', rta: 'skipped' };
const PASSED = { checkSkip: 'success', rta: 'success' };
const CANCELLED = { checkSkip: 'success', rta: 'cancelled' };

function setup({ runs, jobs, dispatch = {}, passes = [], ancestors, head = 'a' }) {
  return {
    headSha: sha(head),
    currentRunId: 1,
    pushRuns: runs,
    jobsFor: async (r) => {
      if (!jobs[r.id]) throw new Error('no jobs');
      return jobs[r.id];
    },
    dispatchRunsFor: async (s) => dispatch[s] ?? [],
    isAncestor: async (s) => (ancestors ? ancestors.includes(s) : true),
    readProof: async (r) =>
      passes.includes(r.id) ? { verdict: 'passed', commit: r.headSha } : null,
  };
}

it('carries a pass through a bot-skipped bump run, excluding the current run', async () => {
  const input = setup({
    runs: [run(1, 'a'), run(2, 'b'), run(3, 'c')],
    jobs: { 2: SKIPPED, 3: PASSED },
    passes: [3],
  });
  expect(await findReleaseProof(input)).toEqual({ verdict: 'passed', from: sha('c'), runId: 3 });
});

it('v3.6.0 shape: a cancelled push breaks the chain and is named', async () => {
  const input = setup({
    runs: [run(1, 'a'), run(2, 'b'), run(3, 'c')],
    jobs: { 2: CANCELLED, 3: CANCELLED },
  });
  const result = await findReleaseProof(input);
  expect(result.verdict).toBe('not-run');
  expect(result.reason).toContain(sha('b').slice(0, 7));
});

it('a failed relevant push never lets an older pass carry', async () => {
  const input = setup({
    runs: [run(1, 'a'), run(2, 'b'), run(3, 'c')],
    jobs: { 2: { checkSkip: 'success', rta: 'failure' }, 3: PASSED },
    passes: [3],
  });
  expect((await findReleaseProof(input)).verdict).toBe('not-run');
});

it('a dispatch run at a chain sha with a pass carries', async () => {
  const input = setup({
    runs: [run(1, 'a'), run(2, 'b')],
    jobs: { 2: CANCELLED },
    dispatch: { [sha('b')]: [run(9, 'b')] },
    passes: [9],
  });
  expect(await findReleaseProof(input)).toEqual({ verdict: 'passed', from: sha('b'), runId: 9 });
});

it('a successful run with an unreadable proof gives not-run', async () => {
  const input = setup({ runs: [run(1, 'a'), run(2, 'b')], jobs: { 2: PASSED } });
  expect((await findReleaseProof(input)).verdict).toBe('not-run');
});

it('ignores a run that is not an ancestor of the head', async () => {
  const input = setup({
    runs: [run(1, 'a'), run(2, 'b'), run(3, 'c')],
    jobs: { 2: CANCELLED, 3: PASSED },
    passes: [3],
    ancestors: [sha('c')],
  });
  expect((await findReleaseProof(input)).from).toBe(sha('c'));
});

it('gives not-run after more than maxRuns legitimate skips', async () => {
  const runs = [run(1, 'a'), ...[2, 3, 4].map((id) => run(id, 'b'))];
  const input = setup({ runs, jobs: { 2: SKIPPED, 3: SKIPPED, 4: SKIPPED } });
  expect((await findReleaseProof({ ...input, maxRuns: 2 })).verdict).toBe('not-run');
});

it('rejects when jobsFor throws', async () => {
  const input = setup({ runs: [run(1, 'a'), run(2, 'b')], jobs: {} });
  await expect(findReleaseProof(input)).rejects.toThrow('no jobs');
});

it('accepts a report written by formatCiReport and writeCiReport', async () => {
  const identity = { commit: sha('c'), runId: '3', attempt: '1' };
  const report = formatCiReport(identity, {
    verdict: 'passed',
    coverage: { specs: 2, passed: 2, skipped: 0, required: 1, requiredPassed: 1 },
    restored: true,
    lockReleased: true,
    elapsedMs: { install: 1, preflight: 1, build: 1, setup: 1, suite: 1, restore: 1 },
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-proof-test-'));
  try {
    const file = path.join(dir, 'r.json');
    writeCiReport(file, report);
    const input = {
      ...setup({ runs: [run(1, 'a'), run(3, 'c')], jobs: { 3: PASSED } }),
      readProof: async () => readCiReport(file, identity),
    };
    expect(await findReleaseProof(input)).toMatchObject({ verdict: 'passed', runId: 3 });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
