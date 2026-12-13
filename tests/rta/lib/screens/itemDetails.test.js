/**
 * Hardware-free test for the item details screen object's `arrive` guard: an unknown kind
 * throws before any device call.
 */
import { beforeEach, describe, it, expect, vi } from 'vitest';

const getValues = vi.fn();
const getValue = vi.fn();
const sendKeypress = vi.fn();
vi.mock('roku-test-automation', () => ({
  odc: {
    getValues: (...a) => getValues(...a),
    getValue: (...a) => getValue(...a),
    getFocusedNode: async () => null,
    storeNodeReferences: async () => undefined,
  },
  ecp: {
    sendKeypress: (...a) => sendKeypress(...a),
    getMediaPlayer: async () => null,
    getActiveApp: async () => ({ app: { id: 'dev', title: 'JellyRock' } }),
    Key: { Up: 'Up', Down: 'Down', Left: 'Left', Right: 'Right', Ok: 'Ok', Back: 'Back' },
  },
}));

const { itemDetails } = await import('./itemDetails.js');

describe('itemDetails.arrive', () => {
  it('throws TypeError for an unknown kind and makes no device call', async () => {
    await expect(itemDetails.arrive({ kind: 'episode', ctx: {} })).rejects.toThrow(TypeError);
    expect(getValues).not.toHaveBeenCalled();
    expect(getValue).not.toHaveBeenCalled();
    expect(sendKeypress).not.toHaveBeenCalled();
  });
});

describe('itemDetails.buttonIds', () => {
  beforeEach(() => {
    getValues.mockReset();
  });

  it('lists the ids found, from one batch', async () => {
    getValues.mockResolvedValue({
      results: {
        k0: { found: true, value: 'playButton' },
        k1: { found: true, value: 'refreshButton' },
        k2: { found: false },
      },
    });
    expect(await itemDetails.buttonIds()).toEqual(['playButton', 'refreshButton']);
    expect(getValues).toHaveBeenCalledTimes(1);
  });

  it('is empty when no button is found', async () => {
    getValues.mockResolvedValue({ results: {} });
    expect(await itemDetails.buttonIds()).toEqual([]);
  });

  it('ends at the first missing button', async () => {
    getValues.mockResolvedValue({
      results: {
        k0: { found: true, value: 'a' },
        k1: { found: false },
        k2: { found: true, value: 'b' },
      },
    });
    expect(await itemDetails.buttonIds()).toEqual(['a']);
  });
});
