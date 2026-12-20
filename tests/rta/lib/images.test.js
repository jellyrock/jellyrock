import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { imagesSettled, readImageReadiness, settleImages, waitImagesPainted } from './images.js';

const { callFunc } = vi.hoisted(() => ({ callFunc: vi.fn() }));

vi.mock('roku-test-automation', () => ({ odc: { callFunc }, ecp: {}, device: {} }));
vi.mock('./diagnostics.js', () => ({
  FAILURE_KINDS: { WAIT_FOR_TIMEOUT: 'wait-for-timeout' },
  diagnosedError: async (message) => new Error(message),
}));

const quiet = (counted = 10) => ({ counted, pending: [], trackingEnabled: 0 });
const held = {
  id: 'held',
  subtype: 'Poster',
  status: 'loading',
  uriPath: '/held.png',
};

describe('imagesSettled', () => {
  it('passes on two quiet reads that counted the same images', () => {
    expect(imagesSettled(quiet(), quiet())).toBe(true);
  });

  it('does not pass on the first read', () => {
    expect(imagesSettled(undefined, quiet())).toBe(false);
  });

  it('does not pass while an image is pending in either read', () => {
    expect(imagesSettled(quiet(), { ...quiet(), pending: [held] })).toBe(false);
    expect(imagesSettled({ ...quiet(), pending: [held] }, quiet())).toBe(false);
  });

  it('does not pass on a read that switched a list cell to tracking', () => {
    expect(imagesSettled(quiet(), { ...quiet(), trackingEnabled: 2 })).toBe(false);
    expect(imagesSettled({ ...quiet(), trackingEnabled: 2 }, quiet())).toBe(false);
  });

  it('does not pass while the count still moves', () => {
    expect(imagesSettled(quiet(8), quiet(10))).toBe(false);
  });

  it('does not pass on a read the app did not answer', () => {
    expect(imagesSettled(undefined, undefined)).toBe(false);
    expect(imagesSettled(quiet(), {})).toBe(false);
  });
});

describe('readImageReadiness', () => {
  beforeEach(() => callFunc.mockReset());

  it('asks the scene and reads the lowercased keys ODC returns', async () => {
    callFunc.mockResolvedValue({
      value: {
        counted: 3,
        countedincells: 2,
        trackingenabled: 0,
        pending: [{ id: 'held', subtype: 'Poster', status: 'loading', uripath: '/held.png' }],
      },
    });
    await expect(readImageReadiness()).resolves.toEqual({
      counted: 3,
      countedInCells: 2,
      trackingEnabled: 0,
      pending: [held],
    });
    expect(callFunc).toHaveBeenCalledWith({
      base: 'scene',
      keyPath: '',
      funcName: 'readImageReadiness',
    });
  });

  it('answers undefined for a build that returns invalid', async () => {
    callFunc.mockResolvedValue({ value: null });
    await expect(readImageReadiness()).resolves.toBeUndefined();
  });
});

describe('settleImages', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    callFunc.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it('settles on the second quiet read', async () => {
    callFunc.mockResolvedValue({ value: quiet() });
    const settle = settleImages('home');
    await vi.advanceTimersByTimeAsync(250);
    await expect(settle).resolves.toEqual({
      settled: true,
      ms: 250,
      last: { ...quiet(), countedInCells: undefined },
    });
    expect(callFunc).toHaveBeenCalledTimes(2);
  });

  it('returns unsettled at the limit, with the pending image, without throwing', async () => {
    callFunc.mockResolvedValue({ value: { ...quiet(), pending: [held] } });
    const settle = settleImages('home', { timeout: 1000 });
    await vi.advanceTimersByTimeAsync(1000);
    const result = await settle;
    expect(result.settled).toBe(false);
    expect(result.ms).toBe(1000);
    expect(result.last.pending).toEqual([held]);
  });

  it('never settles on reads the app did not answer', async () => {
    callFunc.mockResolvedValue({ value: null });
    const settle = settleImages('home', { timeout: 1000 });
    await vi.advanceTimersByTimeAsync(1000);
    await expect(settle).resolves.toEqual({ settled: false, ms: 1000, last: undefined });
  });
});

describe('waitImagesPainted', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    callFunc.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it('passes on the second quiet read', async () => {
    callFunc.mockResolvedValue({ value: quiet() });
    const wait = waitImagesPainted('home');
    await vi.advanceTimersByTimeAsync(250);
    await expect(wait).resolves.toEqual({ ...quiet(), countedInCells: undefined });
    expect(callFunc).toHaveBeenCalledTimes(2);
  });

  it('times out naming the image still pending', async () => {
    callFunc.mockResolvedValue({ value: { ...quiet(), pending: [held] } });
    const result = expect(waitImagesPainted('home', { timeout: 1000 })).rejects.toThrow(
      /home: images painted.*"id":"held".*"uriPath":"\/held.png"/,
    );
    await vi.advanceTimersByTimeAsync(1000);
    await result;
  });
});
