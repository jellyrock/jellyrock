import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  deviceStateRoot,
  findSnapshot,
  localStateRoot,
  snapshotRoots,
} from '../../../scripts/lib/device-state-path.cjs';

// Read at load, before any test here changes the environment: the suite's globalSetup
// must already have replaced these.
const loadedEnv = {
  XDG_STATE_HOME: process.env.XDG_STATE_HOME,
  DEVICE_STATE_IN_CHECKOUT: process.env.DEVICE_STATE_IN_CHECKOUT,
  RTA_STATE_ROOT: process.env.RTA_STATE_ROOT,
};

const VARIABLES = Object.keys(loadedEnv);

describe('the suite environment', () => {
  it('points XDG_STATE_HOME at a temporary folder and clears the state variables', () => {
    expect(path.basename(loadedEnv.XDG_STATE_HOME ?? '')).toMatch(/^jellyrock-test-state-/);
    expect(loadedEnv.DEVICE_STATE_IN_CHECKOUT).toBeUndefined();
    expect(loadedEnv.RTA_STATE_ROOT).toBeUndefined();
  });
});

describe('deviceStateRoot() and snapshotRoots()', () => {
  let tmp;
  let checkout;
  let stateHome;
  let cwd;
  let saved;

  beforeEach(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'device-state-path-')));
    checkout = path.join(tmp, 'checkout');
    stateHome = path.join(tmp, 'state');
    fs.mkdirSync(checkout);
    cwd = process.cwd();
    process.chdir(checkout);
    saved = Object.fromEntries(VARIABLES.map((key) => [key, process.env[key]]));
    process.env.XDG_STATE_HOME = stateHome;
    delete process.env.DEVICE_STATE_IN_CHECKOUT;
    delete process.env.RTA_STATE_ROOT;
  });

  afterEach(() => {
    process.chdir(cwd);
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('puts a local run in the per-user folder and creates it private', () => {
    const home = path.join(stateHome, 'jellyrock', 'device-runs');
    expect(localStateRoot()).toBe(home);
    expect(deviceStateRoot()).toBe(home);
    expect(fs.statSync(home).mode & 0o777).toBe(0o700);
    expect(fs.existsSync(path.join(checkout, '.device-runs'))).toBe(false);
  });

  it('refuses a per-user folder others can read', () => {
    const home = path.join(stateHome, 'jellyrock', 'device-runs');
    fs.mkdirSync(home, { recursive: true });
    fs.chmodSync(home, 0o750);
    expect(() => deviceStateRoot()).toThrow(/private/);
  });

  it('keeps state in the checkout when DEVICE_STATE_IN_CHECKOUT is 1', () => {
    process.env.DEVICE_STATE_IN_CHECKOUT = '1';
    expect(deviceStateRoot()).toBe('.device-runs');
    expect(snapshotRoots()).toEqual(['.device-runs', path.join('out', 'rta')]);
    expect(fs.existsSync(path.join(stateHome, 'jellyrock'))).toBe(false);
  });

  it('lets RTA_STATE_ROOT win over the other two', () => {
    const ci = path.join(tmp, 'ci-state');
    fs.mkdirSync(ci, { mode: 0o700 });
    process.env.RTA_STATE_ROOT = ci;
    process.env.DEVICE_STATE_IN_CHECKOUT = '1';
    expect(deviceStateRoot()).toBe(ci);
    expect(snapshotRoots()).toEqual([ci, '.device-runs', path.join('out', 'rta')]);
  });

  it('lists the per-user folder first, then the checkout roots older runs used', () => {
    expect(snapshotRoots()).toEqual([
      path.join(stateHome, 'jellyrock', 'device-runs'),
      '.device-runs',
      path.join('out', 'rta'),
    ]);
  });

  it('finds a snapshot an older run left in the checkout, and refuses two', () => {
    fs.mkdirSync('.device-runs');
    fs.writeFileSync(path.join('.device-runs', 'registry-192.0.2.1.json'), '{}');
    expect(findSnapshot('192.0.2.1')).toBe(path.join('.device-runs', 'registry-192.0.2.1.json'));
    fs.writeFileSync(path.join(deviceStateRoot(), 'registry-192.0.2.1.json'), '{}');
    expect(() => findSnapshot('192.0.2.1')).toThrow(/Multiple registry snapshots/);
  });
});
