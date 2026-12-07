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
import { pathToFileURL } from 'node:url';
import { unbundle, unseal } from './lib/rta-seal.js';

const ID = /^[1-9]\d{0,19}$/;

/** An expected failure: its message is printed alone, with no stack. */
export class UnsealError extends Error {}

function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--attempt' || arg === '--file') options[arg.slice(2)] = argv[++i];
    else if (!options.run && ID.test(arg)) options.run = arg;
    else throw new UnsealError(`Unknown argument: ${arg}`);
  }
  if (Boolean(options.run) === Boolean(options.file)) {
    throw new UnsealError('Usage: npm run rta:unseal -- <run-id> [--attempt <n>] | --file <path>');
  }
  if (options.attempt !== undefined && !ID.test(options.attempt)) {
    throw new UnsealError('--attempt takes a number.');
  }
  return options;
}

function keyPath(env) {
  if (env.RTA_UNSEAL_KEY) return env.RTA_UNSEAL_KEY;
  const config = env.XDG_CONFIG_HOME || path.join(env.HOME || os.homedir(), '.config');
  return path.join(config, 'jellyrock', 'rta-ci-unseal.pem');
}

function firstLine(error) {
  const text = String(error.stderr ?? error.message ?? '');
  return text.split('\n').find((line) => line.trim()) ?? 'unknown error';
}

function download(run, attempt, exec) {
  const quiet = { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' };
  let latest = attempt;
  if (latest === undefined) {
    try {
      latest = String(
        exec('gh', ['run', 'view', run, '--json', 'attempt', '--jq', '.attempt'], quiet),
      ).trim();
    } catch (error) {
      throw new UnsealError(`gh failed: ${firstLine(error)}`);
    }
  }
  const name = `rta-private-${run}-${latest}`;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-unseal-'));
  try {
    try {
      exec('gh', ['run', 'download', run, '--name', name, '--dir', temp], quiet);
    } catch (error) {
      if (String(error.stderr ?? '').includes('no artifact matches')) {
        throw new UnsealError(
          `Run ${run} attempt ${latest} has no sealed logs (${name}). It ran before sealing existed, its RTA job was skipped, or its "Seal the private logs" step failed: check that step in the run.`,
        );
      }
      throw new UnsealError(`gh failed: ${firstLine(error)}`);
    }
    return { buffer: fs.readFileSync(path.join(temp, `${name}.seal`)), id: `${run}-${latest}` };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

/** Unseals per `argv` and returns the output folder; throws `UnsealError` for an expected failure. */
export async function main(argv, { env = process.env, exec = execFileSync } = {}) {
  const options = parseArgs(argv);
  const key = keyPath(env);
  if (!fs.existsSync(key)) {
    throw new UnsealError(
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
    sealed = download(options.run, options.attempt, exec);
  }

  const stateHome = env.XDG_STATE_HOME || path.join(env.HOME || os.homedir(), '.local', 'state');
  const parent = path.join(stateHome, 'jellyrock', 'rta-ci', 'unsealed');
  const out = path.join(parent, sealed.id);
  fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
  try {
    fs.mkdirSync(out, { mode: 0o700 });
  } catch (error) {
    if (error.code === 'EEXIST') {
      throw new UnsealError(`${out} already exists. Remove it to unseal again.`);
    }
    throw error;
  }
  try {
    unbundle(unseal(sealed.buffer, fs.readFileSync(key, 'utf8')), out);
  } catch (error) {
    fs.rmSync(out, { recursive: true, force: true });
    throw new UnsealError(error.message);
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(await main(process.argv.slice(2)));
  } catch (error) {
    console.error(
      error instanceof UnsealError ? error.message : `rta:unseal failed: ${error.message}`,
    );
    process.exitCode = 1;
  }
}
