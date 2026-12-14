import { describe, it, expect, vi } from 'vitest';
import { RUN_OUTCOMES } from '../../../../scripts/run-record.js';
import { stopBeforeSuite } from '../../../../scripts/lib/rta-early-exit.js';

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
