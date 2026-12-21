// Smoke test for scripts/run-roku-tests.js.
//
// The script deploys a build to a real Roku device. Full coverage would
// require either a Roku at test time or extensive mocking of roku-deploy.
// These tests verify the env-var guard (missing ROKU_IP / ROKU_PASSWORD
// fails fast with exit 1 and a clear message) and how a run that never
// reached the device is recorded.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { spawnScript } from './_helpers/spawn-script.js';

describe('run-roku-tests (smoke)', () => {
  it('exits 1 with a clear message when ROKU_IP is missing', () => {
    const { exitCode, stderr } = spawnScript('scripts/run-roku-tests.js', [], {
      env: { ROKU_IP: '', ROKU_PASSWORD: 'secret', PATH: process.env.PATH },
    });
    expect(exitCode).toBe(1);
    expect(stderr).toMatch(/Missing required environment variables/);
  });

  it('exits 1 with a clear message when ROKU_PASSWORD is missing', () => {
    const { exitCode, stderr } = spawnScript('scripts/run-roku-tests.js', [], {
      env: { ROKU_IP: '192.168.1.1', ROKU_PASSWORD: '', PATH: process.env.PATH },
    });
    expect(exitCode).toBe(1);
    expect(stderr).toMatch(/Missing required environment variables/);
  });

  it('prints the lock refusal and exits 1, with no stack trace, when the device lock is required but unavailable', () => {
    const { exitCode, stdout, stderr } = spawnScript('scripts/run-roku-tests.js', [], {
      env: {
        ROKU_IP: '192.0.2.1',
        ROKU_PASSWORD: 'secret',
        RTA_SKIP_LOCK: '1',
        RTA_REQUIRE_LOCK: '1',
        PATH: process.env.PATH,
      },
    });
    expect(exitCode).toBe(1);
    expect(stdout).toMatch(/\.vscode\/launch\.json: error: Device lock required but unavailable/);
    expect(stderr).not.toMatch(/^\s+at /m);
  });

  it('records a run whose build never started as crashed, not failed', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'run-roku-tests-'));
    const cwd = path.join(tmp, 'checkout');
    const stateHome = path.join(tmp, 'state');
    fs.mkdirSync(cwd);
    try {
      const { exitCode, stdout } = spawnScript('scripts/run-roku-tests.js', [], {
        cwd,
        env: {
          ROKU_IP: '127.0.0.1',
          ROKU_PASSWORD: 'secret',
          RTA_SKIP_LOCK: '1',
          RTA_REQUIRE_LOCK: '',
          PATH: process.env.PATH,
          XDG_STATE_HOME: stateHome,
        },
      });
      expect(exitCode).toBe(1);
      expect(fs.existsSync(path.join(cwd, '.device-runs'))).toBe(false);
      const ledger = fs
        .readFileSync(
          path.join(stateHome, 'jellyrock', 'device-runs', 'device', 'runs.jsonl'),
          'utf8',
        )
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
      expect(ledger.map((entry) => entry.outcome)).toEqual(['crashed']);
      expect(stdout).toMatch(/Nobody closed it/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
