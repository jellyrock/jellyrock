import { describe, it, expect, vi } from 'vitest';
import { FAILURE_KINDS, RUN_OUTCOMES } from '../../../../scripts/run-record.js';
import {
  appCrashRecords,
  crashedAtLaunch,
  reportAppCrashes,
  stopBeforeSuite,
} from '../../../../scripts/lib/rta-early-exit.js';

describe('stopBeforeSuite', () => {
  it('releases the lock and exits 130 when no run has opened', async () => {
    const releaseLock = vi.fn(async () => {});
    const exit = vi.fn();
    await stopBeforeSuite({ run: null, releaseLock, exit, log: () => {}, signal: 'SIGINT' });
    expect(releaseLock).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(130);
  });

  it('folds an open run interrupted before it releases the lock', async () => {
    const order = [];
    const run = { close: vi.fn((o) => order.push(`close:${o}`)) };
    const releaseLock = vi.fn(async () => {
      order.push('release');
    });
    const exit = vi.fn();
    await stopBeforeSuite({ run, releaseLock, exit, log: () => {}, signal: 'SIGTERM' });
    expect(run.close).toHaveBeenCalledTimes(1);
    expect(order).toEqual([`close:${RUN_OUTCOMES.INTERRUPTED}`, 'release']);
    expect(exit).toHaveBeenCalledWith(130);
  });
});

const crash = (location, endedBy = 'exit') => ({
  error: `boom (runtime error &hec) in ${location}`,
  code: '&hec',
  location,
  endedBy,
});

describe('appCrashRecords', () => {
  it('dedupes identical crashes into one record', () => {
    const records = appCrashRecords([crash('pkg:/a.brs(1)'), crash('pkg:/a.brs(1)')]);
    expect(records).toHaveLength(1);
  });

  it('keeps crashes at different locations', () => {
    const records = appCrashRecords([crash('pkg:/a.brs(1)'), crash('pkg:/b.brs(2)')]);
    expect(records).toHaveLength(2);
    for (const r of records) expect(r.kind).toBe(FAILURE_KINDS.APP_CRASH);
  });
});

describe('crashedAtLaunch', () => {
  it('is false for no crashes and for crashes ended by exit or relaunch', () => {
    expect(crashedAtLaunch([])).toBe(false);
    expect(crashedAtLaunch([crash('pkg:/a.brs(1)', 'exit')])).toBe(false);
    expect(crashedAtLaunch([crash('pkg:/a.brs(1)', 'relaunch')])).toBe(false);
  });

  it('is true when one crash has no ending', () => {
    expect(crashedAtLaunch([crash('pkg:/a.brs(1)', 'exit'), crash('pkg:/b.brs(1)', null)])).toBe(
      true,
    );
  });
});

describe('reportAppCrashes', () => {
  it('records each distinct crash once and logs the console path once', () => {
    const record = vi.fn();
    const log = vi.fn();
    const n = reportAppCrashes({
      crashes: [crash('pkg:/a.brs(1)'), crash('pkg:/a.brs(1)'), crash('pkg:/b.brs(2)', null)],
      consoleFile: '/x/console.log',
      record,
      log,
    });
    expect(n).toBe(2);
    expect(record).toHaveBeenCalledTimes(2);
    expect(log.mock.calls.filter(([m]) => m.includes('/x/console.log'))).toHaveLength(1);
  });

  it('prints no console path when none is given', () => {
    const log = vi.fn();
    reportAppCrashes({ crashes: [crash('pkg:/a.brs(1)')], record: vi.fn(), log });
    expect(log.mock.calls.filter(([m]) => m.includes('device console'))).toHaveLength(0);
  });

  it('does nothing for no crashes', () => {
    const record = vi.fn();
    const log = vi.fn();
    expect(reportAppCrashes({ crashes: [], consoleFile: 'f', record, log })).toBe(0);
    expect(record).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });
});
