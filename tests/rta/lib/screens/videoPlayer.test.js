import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { callFunc, getMediaPlayer, getValue } = vi.hoisted(() => ({
  callFunc: vi.fn(),
  getMediaPlayer: vi.fn(),
  getValue: vi.fn(),
}));
vi.mock('roku-test-automation', () => ({
  odc: { callFunc, getValue },
  ecp: { getMediaPlayer },
}));
vi.mock('../diagnostics.js', async (importOriginal) => ({
  ...(await importOriginal()),
  diagnosedError: async (message) => new Error(message),
}));

const { videoPlayer } = await import('./videoPlayer.js');
const ITEM = 'test-item';
const present = { found: true, value: 'playing' };
const absent = { found: false };

describe('videoPlayer.closeAfterBack', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    callFunc.mockResolvedValue({});
    getMediaPlayer.mockResolvedValue({ state: 'play', error: false });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('waits through a rejected player read before sending Stop', async () => {
    getValue.mockRejectedValueOnce(new Error('ODC unavailable'));
    getValue.mockResolvedValueOnce(present).mockResolvedValue(absent);

    const closing = videoPlayer.closeAfterBack(ITEM);
    await vi.advanceTimersByTimeAsync(0);
    expect(callFunc).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    await closing;

    expect(callFunc).toHaveBeenCalledExactlyOnceWith(
      { keyPath: `#${ITEM}`, funcName: 'handleTransport', funcParams: [{ command: 'stop' }] },
      { timeout: 10000 },
    );
    expect(getValue).toHaveBeenLastCalledWith(
      { base: 'scene', keyPath: `#${ITEM}.state` },
      { timeout: expect.any(Number) },
    );
    expect(getValue).toHaveBeenCalledTimes(3);
  });

  it('accepts a scoped miss even while ECP still reports playback', async () => {
    getValue.mockResolvedValue(absent);
    await videoPlayer.closeAfterBack(ITEM);
    expect(getValue).toHaveBeenCalledOnce();
    expect(callFunc).not.toHaveBeenCalled();
  });

  it('accepts an explicit inactive ECP state', async () => {
    getMediaPlayer.mockResolvedValue({ state: 'none', error: false });
    await videoPlayer.closeAfterBack(ITEM);
    expect(getValue).not.toHaveBeenCalled();
    expect(callFunc).not.toHaveBeenCalled();
  });

  it('rechecks after a rejected Stop without sending a second Stop', async () => {
    getValue
      .mockResolvedValueOnce(present)
      .mockResolvedValueOnce(present)
      .mockResolvedValue(absent);
    callFunc.mockRejectedValueOnce(new Error('Stop response unavailable'));
    const closing = videoPlayer.closeAfterBack(ITEM);
    await vi.runAllTimersAsync();
    await closing;
    expect(getValue).toHaveBeenCalledTimes(3);
    expect(callFunc).toHaveBeenCalledOnce();
  });

  it('allows a full confirmation window after a delayed Stop response', async () => {
    const start = Date.now();
    callFunc.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({}), 9000)),
    );
    getValue.mockImplementation(async () => (Date.now() - start >= 23500 ? absent : present));

    const result = videoPlayer.closeAfterBack(ITEM).then(
      () => ({ closedAt: Date.now() - start }),
      (error) => ({ error: error.message }),
    );
    await vi.runAllTimersAsync();

    expect(await result).toEqual({ closedAt: 23500 });
    expect(callFunc).toHaveBeenCalledOnce();
  });

  it('waits through a rejected or indeterminate ECP read while the item remains present', async () => {
    getMediaPlayer
      .mockRejectedValueOnce(new Error('ECP unavailable'))
      .mockResolvedValueOnce({ state: undefined, error: false })
      .mockResolvedValueOnce({ state: 'play', error: false })
      .mockResolvedValue({ state: 'close', error: false });
    getValue.mockResolvedValue(present);
    const closing = videoPlayer.closeAfterBack(ITEM);
    await vi.advanceTimersByTimeAsync(500);
    expect(callFunc).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    await closing;
    expect(callFunc).toHaveBeenCalledOnce();
  });

  it('reports persistent unknown at the close deadline', async () => {
    getValue.mockRejectedValue(new Error('ODC unavailable'));
    const closing = videoPlayer.closeAfterBack(ITEM);
    const failure = expect(closing).rejects.toThrow(
      'Stop not attempted; last observation: unknown (item player read unavailable)',
    );
    const start = Date.now();
    await vi.runAllTimersAsync();
    await failure;
    expect(Date.now() - start).toBe(15000);
    expect(callFunc).not.toHaveBeenCalled();
  });

  it('reports persistent playback at the close deadline after one Stop', async () => {
    callFunc.mockImplementation(() => new Promise(() => {}));
    getValue.mockResolvedValue(present);
    const closing = videoPlayer.closeAfterBack(ITEM);
    const failure = expect(closing).rejects.toThrow('Stop attempted; last observation: running');
    const start = Date.now();
    await vi.runAllTimersAsync();
    await failure;
    expect(Date.now() - start).toBe(25000);
    expect(callFunc).toHaveBeenCalledOnce();
  });
});
