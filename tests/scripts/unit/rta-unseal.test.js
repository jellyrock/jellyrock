import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { bundle, seal } from '../../../scripts/lib/rta-seal.js';
import { main, UnsealError } from '../../../scripts/rta-unseal.js';

const keys = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

let temp;
let env;
let keyFile;
let source;
beforeEach(() => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-unseal-test-'));
  keyFile = path.join(temp, 'key.pem');
  fs.writeFileSync(keyFile, keys.privateKey);
  env = { RTA_UNSEAL_KEY: keyFile, XDG_STATE_HOME: path.join(temp, 'state'), HOME: temp };
  source = path.join(temp, 'attempt');
  fs.mkdirSync(source);
  fs.writeFileSync(path.join(source, 'suite.log'), 'suite output\n');
});
afterEach(() => {
  fs.rmSync(temp, { recursive: true, force: true });
});

const sealedBuffer = () => seal(bundle(source), keys.publicKey);
const unsealedDir = (id) => path.join(temp, 'state', 'jellyrock', 'rta-ci', 'unsealed', id);

it('rejects bad arguments with a usage error', async () => {
  await expect(main([], { env })).rejects.toBeInstanceOf(UnsealError);
  await expect(main(['12', '--file', 'x'], { env })).rejects.toThrow('Usage');
  await expect(main(['12', '--attempt', 'x'], { env })).rejects.toThrow('--attempt takes a number');
});

it('names RTA_UNSEAL_KEY when the key file is missing', async () => {
  env.RTA_UNSEAL_KEY = path.join(temp, 'missing.pem');
  await expect(main(['12'], { env })).rejects.toThrow('RTA_UNSEAL_KEY');
});

it('unseals a file into the state folder and refuses a second unseal', async () => {
  const file = path.join(temp, 'rta-private-12-3.seal');
  fs.writeFileSync(file, sealedBuffer());
  const out = await main(['--file', file], { env });
  expect(out).toBe(unsealedDir('12-3'));
  expect(fs.readFileSync(path.join(out, 'suite.log'), 'utf8')).toBe('suite output\n');
  await expect(main(['--file', file], { env })).rejects.toThrow('already exists');
});

it('explains a run with no sealed logs', async () => {
  const exec = () => {
    throw Object.assign(new Error('Command failed'), {
      stderr: 'no artifact matches any of the names or patterns provided\n',
    });
  };
  await expect(main(['12', '--attempt', '3'], { env, exec })).rejects.toThrow(
    /Run 12 attempt 3 has no sealed logs \(rta-private-12-3\)/,
  );
});

it('asks gh for the latest attempt and downloads its artifact', async () => {
  const calls = [];
  const exec = (cmd, args) => {
    calls.push(args);
    if (args[1] === 'view') return '4\n';
    fs.writeFileSync(
      path.join(args[args.indexOf('--dir') + 1], 'rta-private-12-4.seal'),
      sealedBuffer(),
    );
    return '';
  };
  const out = await main(['12'], { env, exec });
  expect(calls[1]).toContain('rta-private-12-4');
  expect(out).toBe(unsealedDir('12-4'));
  expect(fs.readFileSync(path.join(out, 'suite.log'), 'utf8')).toBe('suite output\n');
});

it('throws on a damaged file and leaves no output folder', async () => {
  const buffer = sealedBuffer();
  buffer[buffer.length - 1] ^= 1;
  const file = path.join(temp, 'rta-private-12-3.seal');
  fs.writeFileSync(file, buffer);
  await expect(main(['--file', file], { env })).rejects.toThrow('damaged');
  expect(fs.existsSync(unsealedDir('12-3'))).toBe(false);
});
