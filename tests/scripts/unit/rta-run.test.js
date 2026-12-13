import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

describe('rta-run CLI', () => {
  it.each(['--help', '-h'])(
    'prints usage and Vitest help for %s without deploying',
    (flag) => {
      const state = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-run-'));
      try {
        const cli = fileURLToPath(new URL('../../../scripts/rta-run.js', import.meta.url));
        const result = spawnSync(process.execPath, [cli, flag], {
          encoding: 'utf8',
          timeout: 20000,
          env: {
            PATH: process.env.PATH,
            HOME: state,
            JELLYROCK_USER_ENV: 'off',
            ROKU_IP: '192.0.2.1',
            RTA_STATE_ROOT: state,
          },
        });
        const output = `${result.stdout}${result.stderr}`;

        expect(result.error).toBeUndefined();
        expect(result.status, output).toBe(0);
        expect(result.stdout).toContain('npm run test:rta');
        expect(result.stdout).toContain('docs/dev/rta-tests.md');
        expect(result.stdout).toContain('--testNamePattern');
        expect(output).not.toContain('[rta] deploying');
        expect(output).not.toContain('[registry] snapshot');
      } finally {
        fs.rmSync(state, { recursive: true, force: true });
      }
    },
    30000,
  );

  it.each([
    [
      'refuses a probe that does not exist, before taking the device',
      'nope-zz',
      'tests/rta/probes/nope-zz.probe.js',
    ],
    ['refuses a probe name that is not a plain name', '../x', 'probe name'],
  ])(
    '%s',
    (_title, name, expected) => {
      const state = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-run-'));
      try {
        const cli = fileURLToPath(new URL('../../../scripts/rta-run.js', import.meta.url));
        const result = spawnSync(process.execPath, [cli, '--probe', name], {
          encoding: 'utf8',
          timeout: 20000,
          env: {
            PATH: process.env.PATH,
            HOME: state,
            JELLYROCK_USER_ENV: 'off',
            ROKU_IP: '192.0.2.1',
            RTA_STATE_ROOT: state,
          },
        });
        expect(result.error).toBeUndefined();
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(expected);
      } finally {
        fs.rmSync(state, { recursive: true, force: true });
      }
    },
    30000,
  );
});
