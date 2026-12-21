'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const LOCAL_ROOT = '.device-runs';
const LEGACY_ROOT = path.join('out', 'rta');

function jellyrockStateHome(env = process.env) {
  const state = env.XDG_STATE_HOME || path.join(env.HOME || os.homedir(), '.local', 'state');
  return path.join(state, 'jellyrock');
}

/** Where local device runs keep their history: one folder per user, shared by every checkout. */
function localStateRoot(env = process.env) {
  return path.join(jellyrockStateHome(env), 'device-runs');
}

function defaultCiStateRoot(env = process.env) {
  return path.join(jellyrockStateHome(env), 'rta-ci');
}

function contains(parent, child) {
  const relative = path.relative(parent, child);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function canonicalPath(file) {
  try {
    return fs.realpathSync(file);
  } catch (error) {
    if (error.code !== 'ENOENT' || path.dirname(file) === file) throw error;
    return path.join(canonicalPath(path.dirname(file)), path.basename(file));
  }
}

function privateStateRoot(root, cwd = process.cwd(), { create = false } = {}) {
  if (!path.isAbsolute(root)) throw new Error('The private device state root must be absolute.');
  const canonical = canonicalPath(path.resolve(root));
  const checkout = fs.realpathSync(cwd);
  if (contains(checkout, canonical) || contains(canonical, checkout)) {
    throw new Error('The private device state root must be separate from the checkout.');
  }
  if (create) fs.mkdirSync(canonical, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(canonical, { throwIfNoEntry: false });
  if (stat && (!stat.isDirectory() || stat.uid !== process.getuid() || stat.mode & 0o077)) {
    throw new Error('The device state directory must be private and owned by the runner.');
  }
  return canonical;
}

/**
 * Where run ledgers, run records, measurements, registry snapshots and accepted records go.
 *
 * Local runs share one private per-user folder, so the history outlives the checkout that
 * wrote it. A CI device job sets `DEVICE_STATE_IN_CHECKOUT=1` and keeps the checkout's
 * `.device-runs/`: it uploads the run's `runs.jsonl` and compares it against other runs'
 * uploads, and on a self-hosted runner a per-user ledger would carry every past run.
 */
function deviceStateRoot() {
  const override = process.env.RTA_STATE_ROOT;
  if (override) return privateStateRoot(override);
  if (process.env.DEVICE_STATE_IN_CHECKOUT === '1') return LOCAL_ROOT;
  return privateStateRoot(localStateRoot(), process.cwd(), { create: true });
}

/**
 * Every folder a registry snapshot may sit in, the state root first. The checkout's
 * `.device-runs/` and `out/rta/` stay on the list so a snapshot an older run left there is
 * still found and restorable.
 */
function snapshotRoots() {
  const root = deviceStateRoot();
  return root === LOCAL_ROOT ? [root, LEGACY_ROOT] : [root, LOCAL_ROOT, LEGACY_ROOT];
}

function safeDeviceHost(host) {
  return typeof host === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9.:[\]_-]*$/.test(host);
}

function findSnapshot(host) {
  if (!safeDeviceHost(host)) throw new Error('Invalid device address for registry recovery.');
  const found = snapshotRoots()
    .map((root) => path.join(root, `registry-${host}.json`))
    .filter((file) => fs.lstatSync(file, { throwIfNoEntry: false }));
  if (found.length > 1) {
    throw new Error(
      'Multiple registry snapshots exist for this device. Recovery requires operator review.',
    );
  }
  if (found.length && !fs.lstatSync(found[0]).isFile()) {
    throw new Error('The registry snapshot is not a regular file.');
  }
  return found[0];
}

function assertBuildPreservesSnapshots() {
  let entries;
  try {
    entries = fs.readdirSync(LEGACY_ROOT);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  if (entries.some((name) => /^registry-.+\.json$/.test(name))) {
    throw new Error('A legacy registry snapshot would be lost in the build. Recover it first.');
  }
}

function ciAttemptDir(root, runId, attempt) {
  if (
    ![runId, attempt].every((value) => typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value))
  ) {
    throw new Error('Invalid Actions run identity.');
  }
  return path.join(root, 'attempts', `${runId}-${attempt}`);
}

module.exports = {
  assertBuildPreservesSnapshots,
  ciAttemptDir,
  defaultCiStateRoot,
  deviceStateRoot,
  findSnapshot,
  jellyrockStateHome,
  localStateRoot,
  privateStateRoot,
  safeDeviceHost,
  snapshotRoots,
};
