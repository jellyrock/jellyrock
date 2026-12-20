/**
 * Hardware-free gate on `stillTitles`: it asks the scene to hold its labels and never throws.
 * That the labels then draw at rest is hardware-verified by the capture run.
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';

const { callFunc } = vi.hoisted(() => ({ callFunc: vi.fn() }));
vi.mock('roku-test-automation', () => ({ odc: { callFunc } }));

import { stillTitles } from './still-titles.js';

describe('stillTitles', () => {
  let log;
  beforeEach(() => {
    callFunc.mockReset();
    log = vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    log.mockRestore();
  });

  it('asks the scene to hold its labels and returns how many', async () => {
    callFunc.mockResolvedValue({ value: 12 });
    await expect(stillTitles()).resolves.toBe(12);
    expect(callFunc).toHaveBeenCalledOnce();
    expect(callFunc).toHaveBeenCalledWith({
      base: 'scene',
      keyPath: '',
      funcName: 'stillScrollingLabels',
    });
  });

  it('returns undefined when the app gives no answer', async () => {
    callFunc.mockResolvedValue({ value: null });
    await expect(stillTitles()).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0][0]).toContain('[still] skipped');
  });

  it('never throws when the call fails', async () => {
    callFunc.mockRejectedValue(new Error('ODC down'));
    await expect(stillTitles()).resolves.toBeUndefined();
    expect(log.mock.calls[0][0]).toContain('ODC down');
  });
});
