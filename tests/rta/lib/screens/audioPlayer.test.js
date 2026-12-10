/**
 * Hardware-free tests for the pure parts of the audio player screen object: the scrub bar's
 * time parser and `scrubForward`'s argument guard.
 */
import { describe, it, expect, vi } from 'vitest';

const sendKeypress = vi.fn();
vi.mock('roku-test-automation', () => ({
  odc: {
    getValues: async () => ({ results: {} }),
    getValue: async () => ({ found: false }),
    getFocusedNode: async () => null,
    storeNodeReferences: async () => undefined,
  },
  ecp: {
    sendKeypress: (...a) => sendKeypress(...a),
    sendInput: async () => undefined,
    getMediaPlayer: async () => null,
    getActiveApp: async () => ({ app: { id: 'dev', title: 'JellyRock' } }),
    Key: { Up: 'Up', Down: 'Down', Left: 'Left', Right: 'Right', Ok: 'Ok', Back: 'Back' },
  },
}));

const { toSeconds, audioPlayer } = await import('./audioPlayer.js');

describe('toSeconds', () => {
  it.each([
    ['0:07', 7],
    ['3:05', 185],
    ['1:02:03', 3723],
  ])('parses %s', (text, seconds) => {
    expect(toSeconds(text)).toBe(seconds);
  });

  it.each([[''], [undefined], ['abc'], ['1:2:3:4']])('gives NaN for %j', (text) => {
    expect(toSeconds(text)).toBeNaN();
  });
});

describe('audioPlayer.scrubForward', () => {
  it.each([0, 1.5, -2, undefined])('throws on steps %j and sends nothing', async (steps) => {
    sendKeypress.mockClear();
    await expect(audioPlayer.scrubForward(steps, 60)).rejects.toThrow(TypeError);
    expect(sendKeypress).not.toHaveBeenCalled();
  });
});
