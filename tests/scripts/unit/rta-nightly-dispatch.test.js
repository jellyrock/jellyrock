import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const script = path.join(repo, 'scripts/ci/rta-nightly-dispatch.sh');
const token = 'github_pat_SENTINEL_never_in_argv';

let temp;
let bin;
let record;
let config;

beforeEach(() => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-dispatch-'));
  bin = path.join(temp, 'bin');
  record = path.join(temp, 'curl-args');
  config = path.join(temp, 'github.curl');
  fs.mkdirSync(bin);
  fs.writeFileSync(config, `header = "Authorization: Bearer ${token}"\n`, { mode: 0o600 });
  // A fake curl: records each argument on its own line, then answers as FAKE_CURL says.
  fs.writeFileSync(
    path.join(bin, 'curl'),
    `#!/bin/bash
printf '%s\\n' "$@" >"$RECORD"
if [[ $FAKE_CURL == fail ]]; then
  printf '{"message":"Bad credentials"}\\n401'
  exit 22
fi
printf '%s\\n200' "$FAKE_BODY"
`,
    { mode: 0o755 },
  );
});

afterEach(() => {
  fs.rmSync(temp, { recursive: true, force: true });
});

// A clean environment: nothing from the test runner's own reaches the script.
const run = (args = [], env = {}) =>
  spawnSync('bash', [script, ...args], {
    env: {
      PATH: `${bin}:/usr/bin:/bin`,
      RECORD: record,
      FAKE_BODY: '{"workflow_run_id":1,"html_url":"https://example.test/runs/1"}',
      RTA_DISPATCH_CURL_CONFIG: config,
      ...env,
    },
    encoding: 'utf8',
  });
const curlArgs = () => fs.readFileSync(record, 'utf8').split('\n');
const after = (args, flag) => args[args.indexOf(flag) + 1];

it('dispatches the workflow on main with nightly set', () => {
  const result = run();
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  expect(result.stdout).toContain('https://example.test/runs/1');
  const args = curlArgs();
  expect(args.at(-2)).toBe(
    'https://api.github.com/repos/jellyrock/jellyrock/actions/workflows/rta-functional-tests.yml/dispatches',
  );
  expect(after(args, '--request')).toBe('POST');
  expect(JSON.parse(after(args, '--data'))).toEqual({ ref: 'main', inputs: { nightly: 'true' } });
  expect(args).toContain('X-GitHub-Api-Version: 2026-03-10');
  expect(after(args, '--config')).toBe(config);
  expect(fs.readFileSync(record, 'utf8')).not.toContain(token);
});

it('reads the token from the systemd credential when there is one', () => {
  const credentials = path.join(temp, 'credentials');
  fs.mkdirSync(credentials);
  fs.copyFileSync(config, path.join(credentials, 'github'));
  const result = run([], { RTA_DISPATCH_CURL_CONFIG: '', CREDENTIALS_DIRECTORY: credentials });
  expect(result.status).toBe(0);
  expect(after(curlArgs(), '--config')).toBe(path.join(credentials, 'github'));
});

it('--check reads the workflow state and dispatches nothing', () => {
  const result = run(['--check'], { FAKE_BODY: '{"id":7,"state":"active"}' });
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  expect(result.stdout).toBe('active\n');
  const args = curlArgs();
  expect(after(args, '--request')).toBe('GET');
  expect(args).not.toContain('--data');
  expect(args.at(-2)).toBe(
    'https://api.github.com/repos/jellyrock/jellyrock/actions/workflows/rta-functional-tests.yml',
  );
});

it('exits 2 with no credential', () => {
  const result = run([], { RTA_DISPATCH_CURL_CONFIG: '' });
  expect(result.status).toBe(2);
  expect(result.stderr).toContain('CREDENTIALS_DIRECTORY');
  expect(result.stderr).toContain('RTA_DISPATCH_CURL_CONFIG');
  expect(fs.existsSync(record)).toBe(false);
});

it('exits 2 when the credential file cannot be read', () => {
  const result = run([], { RTA_DISPATCH_CURL_CONFIG: path.join(temp, 'missing.curl') });
  expect(result.status).toBe(2);
  expect(fs.existsSync(record)).toBe(false);
});

it('exits 1 with the status on stderr when GitHub refuses', () => {
  const result = run([], { FAKE_CURL: 'fail' });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('HTTP 401');
  expect(result.stderr).toContain('Bad credentials');
  expect(result.stdout).toBe('');
});

it.each([[['--now']], [['--check', '--check']]])('exits 2 on the arguments %o', (args) => {
  const result = run(args);
  expect(result.status).toBe(2);
  expect(result.stderr).toContain('Usage');
  expect(fs.existsSync(record)).toBe(false);
});
