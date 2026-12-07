/**
 * Seal a CI RTA attempt's private logs so they can leave the runner.
 *
 *   node scripts/lib/rta-seal.js seal --out <file>
 *
 * The attempt folder holds the device console, which carries auth tokens, and the
 * harness output, which names the test server. Approved fork PR jobs share the
 * runner, so nothing private may stay there or leave it in plain text. The folder
 * is encrypted to the public key committed beside this file; only the operator's
 * private key opens it (`npm run rta:unseal`).
 *
 * The format: the line `JRSEAL1`, one JSON header line, then the ciphertext. A random
 * AES-256-GCM key encrypts a gzipped JSON bundle of the files, and RSA-OAEP with
 * SHA-256 wraps that key.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MAGIC = 'JRSEAL1\n';
const ALG = 'RSA-OAEP-256+A256GCM';
export const PUBLIC_KEY_FILE = fileURLToPath(new URL('./rta-ci-seal.pub.pem', import.meta.url));

/** The result of `fn()`, or `null` when the file is gone; any other error is thrown. */
function orGone(fn) {
  try {
    return fn();
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function walk(dir, prefix, files) {
  // The detached restore helper can remove the snapshot while the seal reads, so a vanished entry is skipped.
  for (const name of (orGone(() => fs.readdirSync(dir)) ?? []).sort()) {
    const full = path.join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    // lstat, so a symlink planted in the folder is skipped, never followed.
    const stat = orGone(() => fs.lstatSync(full));
    if (!stat) continue;
    if (stat.isDirectory()) walk(full, rel, files);
    else if (stat.isFile()) files.push({ path: rel, mode: stat.mode & 0o777, full });
  }
}

/** A gzip of every regular file under `dir`, plus `extraFiles` stored under `state/`. */
export function bundle(dir, extraFiles = []) {
  const found = [];
  walk(dir, '', found);
  for (const file of extraFiles) {
    const stat = orGone(() => fs.lstatSync(file));
    if (stat?.isFile()) {
      found.push({ path: `state/${path.basename(file)}`, mode: stat.mode & 0o777, full: file });
    }
  }
  const files = [];
  for (const { path: rel, mode, full } of found) {
    const data = orGone(() => fs.readFileSync(full));
    if (data) files.push({ path: rel, mode, data: data.toString('base64') });
  }
  return zlib.gzipSync(Buffer.from(JSON.stringify({ v: 1, files })));
}

function keyId(publicKey) {
  const der = crypto.createPublicKey(publicKey).export({ type: 'spki', format: 'der' });
  return crypto.createHash('sha256').update(der).digest('hex').slice(0, 16);
}

/** `plaintext` encrypted to `publicKeyPem` in the JRSEAL1 format. */
export function seal(plaintext, publicKeyPem) {
  const key = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const wrappedKey = crypto.publicEncrypt(
    { key: publicKeyPem, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    key,
  );
  const header = {
    alg: ALG,
    keyId: keyId(publicKeyPem),
    wrappedKey: wrappedKey.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
  };
  return Buffer.concat([Buffer.from(`${MAGIC}${JSON.stringify(header)}\n`), ciphertext]);
}

/** The plaintext of a JRSEAL1 buffer; throws when the key is wrong or a byte changed. */
export function unseal(buffer, privateKeyPem) {
  if (buffer.subarray(0, MAGIC.length).toString() !== MAGIC) {
    throw new Error('This is not a sealed RTA artifact.');
  }
  const end = buffer.indexOf(0x0a, MAGIC.length);
  if (end < 0) throw new Error('The sealed artifact was altered or is damaged.');
  let header;
  try {
    header = JSON.parse(buffer.subarray(MAGIC.length, end).toString());
  } catch {
    throw new Error('The sealed artifact was altered or is damaged.');
  }
  if (header.alg !== ALG) throw new Error(`Unknown seal algorithm ${header.alg}.`);
  const privateKey = crypto.createPrivateKey(privateKeyPem);
  const ownId = keyId(crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }));
  if (header.keyId !== ownId) {
    throw new Error(`This artifact was sealed to another key (keyId ${header.keyId}).`);
  }
  try {
    const key = crypto.privateDecrypt(
      { key: privateKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      Buffer.from(header.wrappedKey, 'base64'),
    );
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(header.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(header.tag, 'base64'));
    return Buffer.concat([decipher.update(buffer.subarray(end + 1)), decipher.final()]);
  } catch {
    throw new Error('The sealed artifact was altered or is damaged.');
  }
}

/** Writes a bundle's files under `outDir`, refusing any entry that would land outside it. */
export function unbundle(gzip, outDir) {
  const { v, files } = JSON.parse(zlib.gunzipSync(gzip).toString());
  if (v !== 1 || !Array.isArray(files)) throw new Error('Unknown bundle version.');
  const root = path.resolve(outDir);
  for (const entry of files) {
    const rel = entry?.path;
    if (
      typeof rel !== 'string' ||
      rel === '' ||
      path.posix.isAbsolute(rel) ||
      path.win32.isAbsolute(rel) ||
      rel.split(/[/\\]/).includes('..')
    ) {
      throw new Error('The bundle holds an unsafe path.');
    }
    const target = path.resolve(root, rel);
    if (!target.startsWith(`${root}${path.sep}`))
      throw new Error('The bundle holds an unsafe path.');
  }
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  for (const { path: rel, data } of files) {
    const target = path.resolve(root, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    fs.writeFileSync(target, Buffer.from(data, 'base64'), { mode: 0o600, flag: 'wx' });
  }
  return files.map(({ path: rel }) => rel);
}

async function sealCommand(argv) {
  const at = argv.indexOf('--out');
  const out = at >= 0 ? argv[at + 1] : undefined;
  if (!out) throw new Error('Usage: rta-seal.js seal --out <file>');
  // Imported here so the pure functions above load without the CI helpers.
  const { ciContext } = await import('./rta-ci.js');
  const { root, attemptDir } = ciContext(process.env, process.cwd());
  if (!fs.lstatSync(attemptDir, { throwIfNoEntry: false })?.isDirectory()) {
    console.log('No private attempt folder to seal.');
    return;
  }
  // A snapshot still here means the device was left dirty; it rides along for a hand restore.
  const snapshots = fs
    .readdirSync(root)
    .filter((name) => /^registry-.+\.json$/.test(name))
    .map((name) => path.join(root, name));
  const sealed = seal(bundle(attemptDir, snapshots), fs.readFileSync(PUBLIC_KEY_FILE, 'utf8'));
  fs.writeFileSync(out, sealed, { mode: 0o600, flag: 'wx' });
  console.log(`Sealed the private attempt folder (${sealed.length} bytes).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...rest] = process.argv.slice(2);
  try {
    if (command !== 'seal') throw new Error('Usage: rta-seal.js seal --out <file>');
    await sealCommand(rest);
  } catch {
    // The message could name a private path, so it is not printed.
    console.error('RTA CI could not seal the private logs.');
    process.exitCode = 1;
  }
}
