/**
 * Open the private logs a CI RTA attempt sealed (`scripts/lib/rta-seal.js`).
 *
 *   npm run rta:unseal -- <run-id> [--attempt <n>]
 *   npm run rta:unseal -- --file <path>
 *
 * With a run id, it downloads the artifact `rta-private-<run>-<attempt>` with `gh`
 * (the run's latest attempt unless `--attempt` names one). It decrypts with the key
 * at `RTA_UNSEAL_KEY`, or `jellyrock/rta-ci-unseal.pem` in the config folder, and
 * writes the files to `jellyrock/rta-ci/unsealed/<run>-<attempt>/` in the state
 * folder. It refuses a folder that already exists, so an earlier copy is never mixed in.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unbundle, unseal } from './lib/rta-seal.js';

const ID = /^[1-9]\d{0,19}$/;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--attempt' || arg === '--file') options[arg.slice(2)] = argv[++i];
    else if (!options.run && ID.test(arg)) options.run = arg;
    else fail(`Unknown argument: ${arg}`);
  }
  if (Boolean(options.run) === Boolean(options.file)) {
    fail('Usage: npm run rta:unseal -- <run-id> [--attempt <n>] | --file <path>');
  }
  if (options.attempt !== undefined && !ID.test(options.attempt)) fail('--attempt takes a number.');
  return options;
}

function keyPath() {
  if (process.env.RTA_UNSEAL_KEY) return process.env.RTA_UNSEAL_KEY;
  const config = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(config, 'jellyrock', 'rta-ci-unseal.pem');
}

function download(run, attempt) {
  const latest =
    attempt ??
    execFileSync('gh', ['run', 'view', run, '--json', 'attempt', '--jq', '.attempt'], {
      encoding: 'utf8',
    }).trim();
  const name = `rta-private-${run}-${latest}`;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-unseal-'));
  try {
    execFileSync('gh', ['run', 'download', run, '--name', name, '--dir', temp], {
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    return { buffer: fs.readFileSync(path.join(temp, `${name}.seal`)), id: `${run}-${latest}` };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

const options = parseArgs(process.argv.slice(2));
const key = keyPath();
if (!fs.existsSync(key)) {
  fail(
    `No unseal key at ${key}.\n` +
      'Put the private key there, or set RTA_UNSEAL_KEY to its path:\n' +
      '  RTA_UNSEAL_KEY=/path/to/rta-ci-unseal.pem npm run rta:unseal -- <run-id>',
  );
}

let sealed;
if (options.file) {
  const base = path.basename(options.file).replace(/\.seal$/, '');
  sealed = {
    buffer: fs.readFileSync(options.file),
    id: /^rta-private-(\d+-\d+)$/.exec(base)?.[1] ?? base,
  };
} else {
  sealed = download(options.run, options.attempt);
}

const stateHome = process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
const parent = path.join(stateHome, 'jellyrock', 'rta-ci', 'unsealed');
const out = path.join(parent, sealed.id);
fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
try {
  fs.mkdirSync(out, { mode: 0o700 });
} catch (error) {
  if (error.code === 'EEXIST') fail(`${out} already exists. Remove it to unseal again.`);
  throw error;
}
try {
  unbundle(unseal(sealed.buffer, fs.readFileSync(key, 'utf8')), out);
} catch (error) {
  fs.rmSync(out, { recursive: true, force: true });
  fail(error.message);
}
console.log(out);
