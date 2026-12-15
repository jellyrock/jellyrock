// scripts/ci/device-time-baseline.sh: fetch this run's record and the records of
// successful `main` push runs. A fake `gh` first on PATH logs its arguments and
// answers by URL.

import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve(
  fileURLToPath(import.meta.url),
  '..',
  '..',
  '..',
  '..',
  '..',
  'scripts',
  'ci',
  'device-time-baseline.sh',
);

let root;
let log;

const FAKE_GH = `#!/usr/bin/env bash
echo "$*" >> "$GH_LOG"
if [ "$1" = api ]; then
  case "$2" in
    *actions/artifacts*) printf '3\\n2\\n1\\n' ;;
    *"branch=main&event=push&status=success"*) printf '1\\n3\\n' ;;
  esac
  exit 0
fi
if [ "$1" = run ] && [ "$2" = download ] && [ "$3" = "$FAIL_RUN" ]; then exit 1; fi
exit 0
`;

function run({ env = {}, args = [join(root, 'out')] } = {}) {
  return spawnSync('bash', [SCRIPT, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${join(root, 'bin')}:${process.env.PATH}`,
      GH_LOG: log,
      GH_REPO: 'o/r',
      RUN_ID: '99',
      ...env,
    },
  });
}

const downloads = () =>
  (existsSync(log) ? readFileSync(log, 'utf8') : '')
    .split('\n')
    .filter((l) => l.startsWith('run download'))
    .map((l) => l.split(' ')[2]);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'device-time-baseline-'));
  log = join(root, 'gh.log');
  mkdirSync(join(root, 'bin'));
  writeFileSync(join(root, 'bin', 'gh'), FAKE_GH);
  chmodSync(join(root, 'bin', 'gh'), 0o755);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('device-time-baseline.sh', () => {
  it('downloads only successful main push runs', () => {
    const r = run();
    expect(r.status).toBe(0);
    expect(downloads()).toEqual(['99', '3', '1']);
  });

  it('skips a run whose download fails', () => {
    const r = run({ env: { FAIL_RUN: '3' } });
    expect(r.status).toBe(0);
    expect(downloads()).toEqual(['99', '3', '1']);
    expect(r.stderr).toContain('could not download run 3; skipped');
    expect(r.stdout).toContain('1 baseline records');
  });

  it('passes when this run left no run record', () => {
    const r = run({ env: { FAIL_RUN: '99' } });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(
      'device-time-baseline: this run left no run record; nothing to compare',
    );
    expect(readFileSync(log, 'utf8')).not.toMatch(/^api /m);
  });

  it('refuses to start without GH_REPO', () => {
    const r = run({ env: { GH_REPO: '' } });
    expect(r.status).toBe(2);
  });
});
