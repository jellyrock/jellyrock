import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { bundle, PUBLIC_KEY_FILE, seal, unbundle, unseal } from '../../../scripts/lib/rta-seal.js';
import { ciAttemptDir } from '../../../scripts/lib/device-state-path.cjs';
import { git } from '../../../scripts/lib/git-safe.cjs';
import { gitSafeEnv } from './_helpers/git-env.js';

const script = fileURLToPath(new URL('../../../scripts/lib/rta-seal.js', import.meta.url));
const pair = () =>
  crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
const keys = pair();

let temp;
beforeEach(() => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-seal-test-'));
});
afterEach(() => {
  fs.rmSync(temp, { recursive: true, force: true });
});

it('skips an extra file that is gone', () => {
  const { dir } = attemptFolder();
  const out = path.join(temp, 'out');
  unbundle(bundle(dir, [path.join(temp, 'registry-gone.json')]), out);
  expect(fs.existsSync(path.join(out, 'suite.log'))).toBe(true);
  expect(fs.existsSync(path.join(out, 'state'))).toBe(false);
});

function attemptFolder() {
  const dir = path.join(temp, 'attempt');
  fs.mkdirSync(path.join(dir, 'run'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'suite.log'), 'suite output\n');
  fs.writeFileSync(path.join(dir, 'run', 'console.log'), 'token=secret\n');
  const snapshot = path.join(temp, 'registry-roku.example.test.json');
  fs.writeFileSync(snapshot, '{"host":"roku.example.test"}\n');
  return { dir, snapshot };
}

const gzipOf = (files) => zlib.gzipSync(Buffer.from(JSON.stringify({ v: 1, files })));

it('round-trips a folder with a nested file and a snapshot', () => {
  const { dir, snapshot } = attemptFolder();
  const sealed = seal(bundle(dir, [snapshot]), keys.publicKey);
  expect(sealed.toString('latin1')).not.toContain('token=secret');
  const out = path.join(temp, 'out');
  unbundle(unseal(sealed, keys.privateKey), out);
  expect(fs.readFileSync(path.join(out, 'suite.log'), 'utf8')).toBe('suite output\n');
  expect(fs.readFileSync(path.join(out, 'run', 'console.log'), 'utf8')).toBe('token=secret\n');
  expect(
    fs.readFileSync(path.join(out, 'state', 'registry-roku.example.test.json'), 'utf8'),
  ).toContain('roku.example.test');
  expect(fs.statSync(path.join(out, 'run', 'console.log')).mode & 0o777).toBe(0o600);
  expect(fs.statSync(path.join(out, 'run')).mode & 0o777).toBe(0o700);
});

it('does not follow a symlink in the folder', () => {
  const { dir } = attemptFolder();
  const outside = path.join(temp, 'outside.txt');
  fs.writeFileSync(outside, 'not part of the attempt\n');
  fs.symlinkSync(outside, path.join(dir, 'link.txt'));
  fs.symlinkSync(temp, path.join(dir, 'linkdir'));
  const out = path.join(temp, 'out');
  const written = unbundle(unseal(seal(bundle(dir), keys.publicKey), keys.privateKey), out);
  expect(written.sort()).toEqual(['run/console.log', 'suite.log']);
});

it('refuses a sealed artifact with one byte changed', () => {
  const { dir } = attemptFolder();
  const sealed = seal(bundle(dir), keys.publicKey);
  sealed[sealed.length - 5] ^= 0x01;
  expect(() => unseal(sealed, keys.privateKey)).toThrow(
    'The sealed artifact was altered or is damaged.',
  );
});

it('names the key an artifact was sealed to when another key opens it', () => {
  const { dir } = attemptFolder();
  const sealed = seal(bundle(dir), keys.publicKey);
  expect(() => unseal(sealed, pair().privateKey)).toThrow(
    /This artifact was sealed to another key \(keyId [0-9a-f]{16}\)\./,
  );
});

it.each([
  ['a parent segment', '../x'],
  ['a nested parent segment', 'run/../../x'],
  ['a parent segment that resolves inside', 'run/../x'],
  ['an absolute path', '/tmp/x'],
])('refuses a bundle entry with %s', (_, entry) => {
  const out = path.join(temp, 'out');
  expect(() => unbundle(gzipOf([{ path: entry, mode: 0o600, data: '' }]), out)).toThrow(
    'The bundle holds an unsafe path.',
  );
  expect(fs.existsSync(path.join(temp, 'x'))).toBe(false);
});

it('exits 0 with a notice when there is no attempt folder to seal', () => {
  const checkout = path.join(temp, 'checkout');
  fs.mkdirSync(checkout);
  git(checkout, ['init', '-q']);
  git(checkout, [
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.test',
    'commit',
    '--allow-empty',
    '-qm',
    'test',
  ]);
  const state = path.join(temp, 'state');
  const out = path.join(temp, 'out.seal');
  const result = spawnSync(process.execPath, [script, 'seal', '--out', out], {
    cwd: checkout,
    env: gitSafeEnv({
      PATH: process.env.PATH,
      GITHUB_ACTIONS: 'true',
      GITHUB_RUN_ID: '999',
      GITHUB_RUN_ATTEMPT: '2',
      GITHUB_SHA: git(checkout, ['rev-parse', 'HEAD']).trim(),
      RTA_STATE_ROOT: state,
      RUNNER_TEMP: temp,
      RTA_CI_REPORT: path.join(temp, 'rta-verdict-999-2.json'),
    }),
    encoding: 'utf8',
  });
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  expect(result.stdout).toBe('No private attempt folder to seal.\n');
  expect(fs.existsSync(out)).toBe(false);
  expect(fs.existsSync(ciAttemptDir(state, '999', '2'))).toBe(false);
});

it('commits a public RSA key of at least 4096 bits', () => {
  const key = crypto.createPublicKey(fs.readFileSync(PUBLIC_KEY_FILE, 'utf8'));
  expect(key.type).toBe('public');
  expect(key.asymmetricKeyType).toBe('rsa');
  expect(key.asymmetricKeyDetails.modulusLength).toBeGreaterThanOrEqual(4096);
});
