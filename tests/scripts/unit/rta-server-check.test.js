// The pre-build server check: what a run with each kind of server setting prints, and
// that a bad setting is one line naming the variable, never a stack trace or a value.
//
// Spawned from an empty folder, so no checkout `.env` is read; `JELLYROCK_USER_ENV=off`
// (vitest.config.js) keeps the per-user file and the linked file out.
//
// The last case checks that every `package.json` script that starts an RTA run runs this
// check first, so each run's output names its server.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it } from 'vitest';

const exec = promisify(execFile);
const SCRIPT = fileURLToPath(new URL('../../../scripts/rta-server-check.js', import.meta.url));
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-server-check-'));
afterAll(() => fs.rmSync(cwd, { recursive: true, force: true }));

const UNSET = { RTA_SERVER_URL: '', RTA_SERVER_USER: '', RTA_SERVER_PASS: '', RTA_DEMO: '' };

async function check(vars) {
  const env = { ...process.env, ...UNSET, ...vars };
  return exec(process.execPath, [SCRIPT], { cwd, env, timeout: 10000 }).then(
    ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
    ({ code, stdout, stderr }) => ({ code, stdout, stderr }),
  );
}

/** A refusal is the message alone: no `at file:...` frames, no source excerpt. */
function expectOneLineRefusal(result, text) {
  expect(result.code).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr).toContain(text);
  expect(result.stderr.trim().split('\n')).toHaveLength(1);
}

describe('rta-server-check', () => {
  it('refuses with no server set, naming both ways to set one', async () => {
    expectOneLineRefusal(await check({}), 'RTA_DEMO=1');
  });

  it('names the demo for RTA_DEMO=1', async () => {
    const result = await check({ RTA_DEMO: '1' });
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('[rta] Server: demo (RTA_DEMO=1)\n');
  });

  it('prints the host and where it came from, never the user or the password', async () => {
    const result = await check({
      RTA_SERVER_URL: 'http://jellyfin.test:8096',
      RTA_SERVER_USER: 'private-user',
      RTA_SERVER_PASS: 'private-pass',
    });
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('[rta] Server: jellyfin.test:8096 (from environment)\n');
    expect(result.stdout + result.stderr).not.toMatch(/private-(user|pass)/);
  });

  it('refuses a url with no user in one line', async () => {
    expectOneLineRefusal(
      await check({ RTA_SERVER_URL: 'http://jellyfin.test:8096' }),
      'RTA_SERVER_USER',
    );
  });

  it('refuses a url with no scheme in one line, before any build', async () => {
    expectOneLineRefusal(
      await check({ RTA_SERVER_URL: '192.0.2.10:8096', RTA_SERVER_USER: 'u' }),
      'RTA_SERVER_URL',
    );
  });
});

describe('package.json RTA entry points', () => {
  it('every script that runs rta-run.js runs the server check before it', () => {
    const pkg = JSON.parse(
      fs.readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
    );
    const runners = Object.entries(pkg.scripts).filter(([, cmd]) =>
      cmd.includes('scripts/rta-run.js'),
    );
    expect(runners.length, 'package.json has scripts that run rta-run.js').toBeGreaterThan(0);
    const missing = runners
      .filter(([, cmd]) => {
        const check = cmd.indexOf('scripts/rta-server-check.js');
        return check === -1 || check > cmd.indexOf('scripts/rta-run.js');
      })
      .map(([name]) => name);
    expect(missing, 'scripts that run rta-run.js without the server check first').toEqual([]);
  });
});
