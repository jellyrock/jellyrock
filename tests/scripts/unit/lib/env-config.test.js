// Tests for scripts/lib/env-config.cjs: where the tooling's environment comes from.
//
// The pure half is driven with an explicit env object and an in-memory file table,
// so nothing here reads the developer's real `.env` or user file. The last block
// runs the real `load-env.cjs` in a child process against temp files, because the
// promise `measure-devices.js` rests on (an inherited `ROKU_IP` survives both
// files) is only worth something if it holds for the actual entry point.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const {
  PRESET,
  userEnvPath,
  skipsUserFile,
  linkedEnvFile,
  envFiles,
  applyEnvFiles,
  readIfPresent,
} = require('../../../../scripts/lib/env-config.cjs');

const LOAD_ENV = fileURLToPath(new URL('../../../../scripts/lib/load-env.cjs', import.meta.url));

// Built with path.join so the expectations hold on any platform's separator.
const HOME = path.join(path.sep, 'home', 'dev');
const CFG = path.join(path.sep, 'cfg');
const CHECKOUT_DIR = path.join(path.sep, 'work', 'checkout');
const CHECKOUT = path.join(CHECKOUT_DIR, '.env');
const USER = path.join(HOME, '.config', 'jellyrock', 'env');
const LINKED = path.join(path.sep, 'fixture', 'rta.env');

/** A readFile over a fixed table; a missing entry reads as an absent file. */
const files = (table) => (file) => (file in table ? table[file] : null);

describe('userEnvPath', () => {
  it('defaults to ~/.config/jellyrock/env', () => {
    expect(userEnvPath({}, HOME)).toBe(USER);
  });

  it('honors XDG_CONFIG_HOME', () => {
    expect(userEnvPath({ XDG_CONFIG_HOME: CFG }, HOME)).toBe(path.join(CFG, 'jellyrock', 'env'));
  });

  it('ignores an empty XDG_CONFIG_HOME, as the XDG spec requires', () => {
    expect(userEnvPath({ XDG_CONFIG_HOME: '' }, HOME)).toBe(USER);
  });

  it('ignores a relative XDG_CONFIG_HOME, as the XDG spec requires', () => {
    expect(userEnvPath({ XDG_CONFIG_HOME: 'relative/config' }, HOME)).toBe(USER);
  });
});

describe('envFiles', () => {
  it("lists the checkout's .env before the user file", () => {
    expect(envFiles({ cwd: CHECKOUT_DIR, env: {}, homedir: HOME })).toEqual([CHECKOUT, USER]);
  });

  it('leaves the user file out under GitHub Actions, so a runner home cannot change a CI run', () => {
    const env = { GITHUB_ACTIONS: 'true' };
    expect(skipsUserFile(env)).toBe(true);
    expect(envFiles({ cwd: CHECKOUT_DIR, env, homedir: HOME })).toEqual([CHECKOUT]);
  });

  it('leaves the user file out when JELLYROCK_USER_ENV=off', () => {
    const env = { JELLYROCK_USER_ENV: 'off' };
    expect(envFiles({ cwd: CHECKOUT_DIR, env, homedir: HOME })).toEqual([CHECKOUT]);
  });

  it('keeps the user file for any other value of either switch', () => {
    expect(skipsUserFile({ GITHUB_ACTIONS: 'false', JELLYROCK_USER_ENV: 'on' })).toBe(false);
  });

  it("is switched off for this suite's own run", () => {
    // Set in vitest.config.js, so these tests never read the developer's real user file.
    expect(process.env.JELLYROCK_USER_ENV).toBe('off');
  });
});

describe('applyEnvFiles', () => {
  it('fills a variable from the user file when the checkout has none', () => {
    const env = {};
    const { loaded, sources } = applyEnvFiles(
      [CHECKOUT, USER],
      env,
      files({ [USER]: 'ROKU_IP=10.0.0.7\n' }),
    );

    expect(env.ROKU_IP).toBe('10.0.0.7');
    expect(loaded).toEqual([USER]);
    expect(sources.ROKU_IP).toBe(USER);
  });

  it("lets the checkout's .env override the user file", () => {
    const env = {};
    const { sources } = applyEnvFiles(
      [CHECKOUT, USER],
      env,
      files({ [CHECKOUT]: 'ROKU_IP=10.0.0.1\n', [USER]: 'ROKU_IP=10.0.0.7\n' }),
    );

    expect(env.ROKU_IP).toBe('10.0.0.1');
    expect(sources.ROKU_IP).toBe(CHECKOUT);
  });

  it('never overwrites a variable that was already set', () => {
    const env = { ROKU_IP: '10.0.0.9' };
    const { sources } = applyEnvFiles(
      [CHECKOUT, USER],
      env,
      files({ [CHECKOUT]: 'ROKU_IP=10.0.0.1\n', [USER]: 'ROKU_IP=10.0.0.7\n' }),
    );

    expect(env.ROKU_IP).toBe('10.0.0.9');
    expect(sources.ROKU_IP).toBe(PRESET);
  });

  it('keeps an already-set variable even when it is empty', () => {
    const env = { ROKU_DEVICES: '' };
    applyEnvFiles([USER], env, files({ [USER]: 'ROKU_DEVICES=10.0.0.7,10.0.0.8\n' }));

    expect(env.ROKU_DEVICES).toBe('');
  });

  it('treats an empty value in a file as unset, so it cannot hide the user file', () => {
    // The shape of a .env copied verbatim from .env.example.
    const env = {};
    const { sources } = applyEnvFiles(
      [CHECKOUT, USER],
      env,
      files({ [CHECKOUT]: 'ROKU_DEVICES=\n', [USER]: 'ROKU_DEVICES=10.0.0.7,10.0.0.8\n' }),
    );

    expect(env.ROKU_DEVICES).toBe('10.0.0.7,10.0.0.8');
    expect(sources.ROKU_DEVICES).toBe(USER);
  });

  it('leaves a variable unset when every file has it empty', () => {
    const env = {};
    applyEnvFiles(
      [CHECKOUT, USER],
      env,
      files({ [CHECKOUT]: 'ROKU_DEVICES=\n', [USER]: 'ROKU_DEVICES=\n' }),
    );

    expect('ROKU_DEVICES' in env).toBe(false);
  });

  it('keeps a blank password, where blank means a passwordless account', () => {
    const env = {};
    const { sources } = applyEnvFiles(
      [CHECKOUT, USER],
      env,
      files({
        [CHECKOUT]: 'MEASURE_SIGNIN_PASSWORD=\nRTA_SERVER_PASS=\nJELLYFIN_VERSION_SERVERS_PASS=\n',
        [USER]:
          'MEASURE_SIGNIN_PASSWORD=secret\nRTA_SERVER_PASS=secret\nJELLYFIN_VERSION_SERVERS_PASS=secret\n',
      }),
    );

    expect(env.MEASURE_SIGNIN_PASSWORD).toBe('');
    expect(env.RTA_SERVER_PASS).toBe('');
    expect(env.JELLYFIN_VERSION_SERVERS_PASS).toBe('');
    expect(sources.MEASURE_SIGNIN_PASSWORD).toBe(CHECKOUT);
  });

  it('handles a variable whose name is also an Object.prototype member', () => {
    const env = {};
    applyEnvFiles([USER], env, files({ [USER]: 'constructor=x\n' }));

    expect(Object.prototype.hasOwnProperty.call(env, 'constructor')).toBe(true);
    expect(env.constructor).toBe('x');
  });

  it('ignores commented-out lines, so a device can be parked without deleting it', () => {
    const env = {};
    applyEnvFiles(
      [USER],
      env,
      files({
        [USER]: '# ROKU_DEVICES=10.0.0.7,10.0.0.8,10.0.0.9\nROKU_DEVICES=10.0.0.7,10.0.0.8\n',
      }),
    );

    expect(env.ROKU_DEVICES).toBe('10.0.0.7,10.0.0.8');
  });

  it('reads nothing when neither file exists', () => {
    const env = {};
    const result = applyEnvFiles([CHECKOUT, USER], env, files({}));

    expect(result.loaded).toEqual([]);
    expect(Object.keys(result.sources)).toEqual([]);
    expect(env).toEqual({});
  });
});

describe('linkedEnvFile', () => {
  it('is undefined when JELLYROCK_RTA_ENV is unset or blank', () => {
    expect(linkedEnvFile({})).toBeUndefined();
    expect(linkedEnvFile({ JELLYROCK_RTA_ENV: '' })).toBeUndefined();
    expect(linkedEnvFile({ JELLYROCK_RTA_ENV: '   ' })).toBeUndefined();
  });

  it('is undefined under GitHub Actions and with JELLYROCK_USER_ENV=off', () => {
    expect(linkedEnvFile({ JELLYROCK_RTA_ENV: LINKED, GITHUB_ACTIONS: 'true' })).toBeUndefined();
    expect(linkedEnvFile({ JELLYROCK_RTA_ENV: LINKED, JELLYROCK_USER_ENV: 'off' })).toBeUndefined();
  });

  it('refuses a relative path, naming the variable', () => {
    expect(() => linkedEnvFile({ JELLYROCK_RTA_ENV: 'fixture/rta.env' })).toThrow(
      'JELLYROCK_RTA_ENV',
    );
    expect(() => linkedEnvFile({ JELLYROCK_RTA_ENV: '~/rta.env' })).toThrow('JELLYROCK_RTA_ENV');
  });

  it('returns the trimmed absolute path', () => {
    expect(linkedEnvFile({ JELLYROCK_RTA_ENV: `  ${LINKED}  ` })).toBe(LINKED);
  });
});

describe('applyEnvFiles with onlyPrefix, as the linked file is read', () => {
  const read = files({ [LINKED]: 'RTA_SERVER_URL=http://fixture.test\nROKU_IP=10.0.0.5\n' });

  it('applies RTA_* keys and skips and reports every other key', () => {
    const env = {};
    const { sources, ignored } = applyEnvFiles([LINKED], env, read, { onlyPrefix: 'RTA_' });

    expect(env).toEqual({ RTA_SERVER_URL: 'http://fixture.test' });
    expect(sources.RTA_SERVER_URL).toBe(LINKED);
    expect(ignored).toEqual(['ROKU_IP']);
  });

  it('never overwrites a key already set', () => {
    const env = { RTA_SERVER_URL: 'http://shell.test' };
    const { sources } = applyEnvFiles([LINKED], env, read, { onlyPrefix: 'RTA_' });

    expect(env.RTA_SERVER_URL).toBe('http://shell.test');
    expect(sources.RTA_SERVER_URL).toBe(PRESET);
  });

  it('keeps lowest precedence when run after the other files', () => {
    const env = {};
    applyEnvFiles([CHECKOUT, USER], env, files({ [USER]: 'RTA_SERVER_URL=http://user.test\n' }));
    applyEnvFiles([LINKED], env, read, { onlyPrefix: 'RTA_' });

    expect(env.RTA_SERVER_URL).toBe('http://user.test');
    expect(env.ROKU_IP).toBeUndefined();
  });

  it('reports nothing ignored without the option', () => {
    const env = {};
    expect(applyEnvFiles([LINKED], env, read).ignored).toEqual([]);
    expect(env.ROKU_IP).toBe('10.0.0.5');
  });
});

describe('readIfPresent', () => {
  it('reads an absent file as null', () => {
    expect(readIfPresent(path.join(os.tmpdir(), 'jr-env-does-not-exist', 'env'))).toBeNull();
  });

  it('names the file when one exists but cannot be read', () => {
    // A directory where the file should be: present, but not readable as a file.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jr-env-dir-'));
    try {
      expect(() => readIfPresent(dir)).toThrow(dir);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('load-env.cjs in a real process', () => {
  let dir;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jr-env-'));
    fs.mkdirSync(path.join(dir, 'checkout'));
    fs.mkdirSync(path.join(dir, 'config', 'jellyrock'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'checkout', '.env'), 'ROKU_IP=10.0.0.1\nROKU_DEVICES=\n');
    fs.writeFileSync(
      path.join(dir, 'config', 'jellyrock', 'env'),
      'ROKU_IP=10.0.0.7\nROKU_DEVICES=10.0.0.7,10.0.0.8\nROKU_PASSWORD=from-user-file\n',
    );
  });

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const run = (extraEnv) => {
    const script =
      `require(${JSON.stringify(LOAD_ENV)});` +
      'process.stdout.write(JSON.stringify({ ip: process.env.ROKU_IP, devices: process.env.ROKU_DEVICES, ' +
      'password: process.env.ROKU_PASSWORD }))';
    // A minimal environment, so the developer's own variables cannot leak in.
    const env = {
      PATH: process.env.PATH,
      HOME: dir,
      XDG_CONFIG_HOME: path.join(dir, 'config'),
      ...extraEnv,
    };
    const child = spawnSync(process.execPath, ['-e', script], {
      cwd: path.join(dir, 'checkout'),
      env,
      encoding: 'utf8',
    });
    expect(child.status, child.stderr).toBe(0);
    return JSON.parse(child.stdout);
  };

  it('layers the checkout .env over the user file', () => {
    expect(run({})).toEqual({
      ip: '10.0.0.1',
      devices: '10.0.0.7,10.0.0.8',
      password: 'from-user-file',
    });
  });

  it('ignores the user file under GitHub Actions', () => {
    expect(run({ GITHUB_ACTIONS: 'true' })).toEqual({ ip: '10.0.0.1', password: undefined });
  });

  it('keeps a ROKU_IP handed down by a parent process, as measure-devices.js requires', () => {
    expect(run({ ROKU_IP: '10.0.0.8' }).ip).toBe('10.0.0.8');
  });
});
