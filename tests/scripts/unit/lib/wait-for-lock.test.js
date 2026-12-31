import { describe, expect, it, vi } from 'vitest';
import { waitForLock, waitMinutes } from '../../../../scripts/lib/wait-for-lock.js';

const busy = () => new Error('The Roku at 192.168.1.50 is in use by test:rta.');

function clock() {
  let at = 0;
  return { now: () => at, sleep: vi.fn(async (ms) => void (at += ms)) };
}

it('waitMinutes reads --wait, and refuses what is not a number of minutes', () => {
  expect(waitMinutes(undefined)).toBe(0);
  expect(waitMinutes(true)).toBe(120);
  expect(waitMinutes('20')).toBe(20);
  for (const bad of ['abc', '-5', '']) expect(() => waitMinutes(bad)).toThrow('whole minutes');
});

describe('waitForLock', () => {
  it('waits while the Roku is busy, then takes it', async () => {
    const acquire = vi.fn().mockRejectedValueOnce(busy()).mockRejectedValueOnce(busy());
    acquire.mockResolvedValue('lock');
    const log = vi.fn();
    expect(await waitForLock(acquire, { minutes: 5, ...clock(), log })).toBe('lock');
    expect(acquire).toHaveBeenCalledTimes(3);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('gives up with the refusal once the time is up', async () => {
    const acquire = vi.fn().mockRejectedValue(busy());
    const c = clock();
    await expect(waitForLock(acquire, { minutes: 1, ...c, log: () => {} })).rejects.toThrow(
      'in use',
    );
    expect(c.now()).toBe(60_000);
  });

  it('never waits by default, or for a refusal that waiting cannot change', async () => {
    const c = clock();
    const offline = vi.fn().mockRejectedValue(new Error('not signed in to gh'));
    await expect(waitForLock(offline, { minutes: 5, ...c })).rejects.toThrow('not signed in');
    await expect(
      waitForLock(vi.fn().mockRejectedValue(busy()), { minutes: 0, ...c }),
    ).rejects.toThrow('in use');
    expect(c.sleep).not.toHaveBeenCalled();
  });
});
