/**
 * Hardware-free tests for the verbs and conditions in `verbs.js`. The transport is stubbed
 * as in `steps.test.js`: what is under test is which keys are sent and when, and what each
 * verb waits for, both shapes at the module boundary.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const getValues = vi.fn();
const getFocusedNode = vi.fn();
const getValue = vi.fn();
const sendKeypress = vi.fn();
const sendText = vi.fn();
vi.mock('roku-test-automation', () => ({
  odc: {
    getValues: (...a) => getValues(...a),
    getValue: (...a) => getValue(...a),
    getFocusedNode: (...a) => getFocusedNode(...a),
    storeNodeReferences: async () => undefined,
  },
  ecp: {
    sendKeypress: (...a) => sendKeypress(...a),
    sendText: (...a) => sendText(...a),
    getMediaPlayer: async () => null,
    getActiveApp: async () => ({ app: { id: 'dev', title: 'JellyRock' } }),
    Key: { Up: 'Up', Down: 'Down', Left: 'Left', Right: 'Right', Ok: 'Ok', Back: 'Back' },
  },
}));

const { Key, nonEmpty, focusIn, homeContent, fieldIs, press, see, read, type } =
  await import('./verbs.js');

const focusedAt = (keyPath) => getFocusedNode.mockResolvedValue({ keyPath });
const FAST = { timeout: 600, interval: 20 };

beforeEach(() => {
  getValues.mockReset().mockResolvedValue({ results: {} });
  getFocusedNode.mockReset();
  getValue.mockReset();
  sendKeypress.mockReset().mockResolvedValue(undefined);
  sendText.mockReset().mockResolvedValue(undefined);
});

describe('press', () => {
  it('throws without causes and sends no key', async () => {
    await expect(press(Key.Ok)).rejects.toThrow(/needs causes/);
    await expect(press(Key.Ok, { causes: {} })).rejects.toThrow(/needs causes/);
    expect(sendKeypress).not.toHaveBeenCalled();
  });

  it('refuses when the condition already holds, and sends no key', async () => {
    focusedAt('scene.#itemGrid.0');
    await expect(press(Key.Ok, { causes: focusIn('#itemGrid'), ...FAST })).rejects.toThrow(
      /already held/,
    );
    expect(sendKeypress).not.toHaveBeenCalled();
  });

  it('sends the key once and returns when the condition arrives', async () => {
    let sent = false;
    sendKeypress.mockImplementation(async () => {
      sent = true;
    });
    getFocusedNode.mockImplementation(async () => ({
      keyPath: sent ? 'scene.#buttons.0' : 'scene.#itemGrid.0',
    }));
    await press(Key.Ok, { causes: focusIn('#buttons'), ...FAST });
    expect(sendKeypress).toHaveBeenCalledTimes(1);
    expect(sendKeypress).toHaveBeenCalledWith('Ok');
  });

  it('does not re-send by default, even when focus has not moved', async () => {
    focusedAt('scene.#itemGrid.0');
    await expect(
      press(Key.Ok, { causes: focusIn('#buttons'), timeout: 200, interval: 20 }),
    ).rejects.toThrow();
    expect(sendKeypress).toHaveBeenCalledTimes(1);
  });

  it('with resend: true re-sends while focus is at the starting keyPath, and stops once it moved', async () => {
    let presses = 0;
    sendKeypress.mockImplementation(async () => {
      presses += 1;
    });
    // The first press is lost; the second one lands.
    getFocusedNode.mockImplementation(async () => ({
      keyPath: presses >= 2 ? 'scene.#buttons.0' : 'scene.#itemGrid.0',
    }));
    await press(Key.Ok, { causes: focusIn('#buttons'), resend: true, ...FAST });
    expect(sendKeypress).toHaveBeenCalledTimes(2);
  });

  it('with resend: true does not re-send on the first tick', async () => {
    focusedAt('scene.#itemGrid.0');
    await expect(
      press(Key.Ok, { causes: focusIn('#buttons'), resend: true, timeout: 30, interval: 1000 }),
    ).rejects.toThrow();
    expect(sendKeypress).toHaveBeenCalledTimes(1);
  });

  it('with fieldIs and resend: true re-sends while focus has not moved', async () => {
    focusedAt('scene.#itemGrid.0');
    getValue.mockResolvedValue({ found: true, value: '' });
    const cause = fieldIs('#videoTitle.text', nonEmpty);
    await expect(
      press(Key.Ok, { causes: cause, resend: true, timeout: 120, interval: 20 }),
    ).rejects.toThrow();
    expect(sendKeypress.mock.calls.length).toBeGreaterThan(1);
  });

  it('with resend: true sends nothing more when the focus read before the press fails', async () => {
    getFocusedNode.mockRejectedValue(new Error('odc down'));
    await expect(
      press(Key.Ok, { causes: focusIn('#buttons'), resend: true, timeout: 120, interval: 20 }),
    ).rejects.toThrow();
    expect(sendKeypress).toHaveBeenCalledTimes(1);
  });
});

describe('see', () => {
  it('times out through an error that carries the condition label', async () => {
    focusedAt('scene.#itemGrid.0');
    await expect(see(focusIn('#buttons'), { timeout: 60, interval: 20 })).rejects.toThrow(
      /focus inside #buttons/,
    );
  });

  it('returns when homeContent holds', async () => {
    getFocusedNode.mockResolvedValue({
      keyPath: 'scene.#homeRows.0',
      node: { subtype: 'HomeRows' },
    });
    await expect(homeContent().met()).resolves.toBe(true);
  });
});

describe('read', () => {
  it('makes one getValues call and returns the values by name', async () => {
    getValues.mockResolvedValue({
      results: { k0: { found: true, value: 'a' }, k1: { found: true, value: 2 } },
    });
    await expect(read({ title: '#t.text', count: '#c.count' })).resolves.toEqual({
      title: 'a',
      count: 2,
    });
    expect(getValues).toHaveBeenCalledTimes(1);
  });

  it('makes no device call for an empty object', async () => {
    await expect(read({})).resolves.toEqual({});
    expect(getValues).not.toHaveBeenCalled();
  });
});

describe('type', () => {
  it('refuses without into or shows', async () => {
    await expect(type('x', { shows: '#k.text' })).rejects.toThrow(TypeError);
    await expect(type('x', { into: focusIn('#keyboard') })).rejects.toThrow(TypeError);
    expect(sendText).not.toHaveBeenCalled();
  });

  it('waits for focus before sending, sends once, and returns when the field shows it', async () => {
    let focused = false;
    let sent = false;
    getFocusedNode.mockImplementation(async () => ({
      keyPath: focused ? 'scene.#keyboard.0' : 'scene.#other.0',
    }));
    sendText.mockImplementation(async () => {
      expect(focused).toBe(true);
      sent = true;
    });
    getValue.mockImplementation(async () => ({ found: true, value: sent ? 'abc' : '' }));
    setTimeout(() => {
      focused = true;
    }, 50);
    await type('abc', { into: focusIn('#keyboard'), shows: '#k.text', timeout: 600 });
    expect(sendText).toHaveBeenCalledTimes(1);
    expect(sendText).toHaveBeenCalledWith('abc');
  });
});

describe('fieldIs', () => {
  it('throws on an unknown from', () => {
    expect(() => fieldIs('#a.b', nonEmpty, { from: 'nowhere' })).toThrow(TypeError);
  });
});
