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
const getMediaPlayer = vi.fn();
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
    getMediaPlayer: (...a) => getMediaPlayer(...a),
    getActiveApp: async () => ({ app: { id: 'dev', title: 'JellyRock' } }),
    Key: { Up: 'Up', Down: 'Down', Left: 'Left', Right: 'Right', Ok: 'Ok', Back: 'Back' },
  },
}));

const {
  Key,
  nonEmpty,
  focusIn,
  focusOn,
  focusId,
  focusText,
  homeContent,
  fieldIs,
  fieldFrom,
  press,
  see,
  read,
  type,
  toast,
  mediaPlaying,
  nothingPlaying,
} = await import('./verbs.js');
const { overlayDialog } = await import('./screens/overlayDialog.js');
const { STEPPED_DROP_WAIT_MS, sendCounted } = await import('./steps.js');

const focusedAt = (keyPath) => getFocusedNode.mockResolvedValue({ keyPath });
const FAST = { timeout: 600, interval: 20 };

describe('fieldFrom', () => {
  it('uses the supplied reader and relative path in met and see', async () => {
    const reader = vi.fn().mockResolvedValue('playing');
    const condition = fieldFrom('state', (value) => value === 'playing', reader);
    await expect(condition.met()).resolves.toBe(true);
    await expect(see(condition, FAST)).resolves.toBe('playing');
    expect(reader.mock.calls).toEqual([['state'], ['state']]);
  });

  it('propagates a failed external request in met and see', async () => {
    const error = new Error('Session request failed');
    const reader = vi.fn().mockRejectedValue(error);
    const condition = fieldFrom('session.PlayState.IsPaused', Boolean, reader);
    await expect(condition.met()).rejects.toBe(error);
    await expect(see(condition, FAST)).rejects.toBe(error);
  });
});

beforeEach(() => {
  getValues.mockReset().mockResolvedValue({ results: {} });
  getFocusedNode.mockReset().mockResolvedValue(null);
  getValue.mockReset();
  sendKeypress.mockReset().mockResolvedValue(undefined);
  sendText.mockReset().mockResolvedValue(undefined);
  getMediaPlayer.mockReset().mockResolvedValue(null);
});

describe('press', () => {
  it('surfaces a failed overlay preflight without sending Down', async () => {
    const error = new Error('overlay preflight failed');
    getValue.mockRejectedValue(error);
    getValues.mockRejectedValue(error);
    await expect(press(Key.Down, { causes: overlayDialog.closed, ...FAST })).rejects.toBe(error);
    expect(sendKeypress).not.toHaveBeenCalled();
  });

  it('confirms dialog absence after Down only once a read succeeds', async () => {
    getValues.mockResolvedValue({ results: { k0: { found: true, value: 'jrDialog' } } });
    const readsAfterPress = vi
      .fn()
      .mockRejectedValueOnce(new Error('overlay confirmation failed'))
      .mockResolvedValueOnce({ found: false });
    getValue.mockImplementation((...args) =>
      sendKeypress.mock.calls.length
        ? readsAfterPress(...args)
        : Promise.resolve({ found: true, value: 'jrDialog' }),
    );
    await press(Key.Down, { causes: overlayDialog.closed, ...FAST });
    expect(sendKeypress.mock.calls).toEqual([[Key.Down]]);
    expect(readsAfterPress).toHaveBeenCalledTimes(2);
  });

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

describe('press with times', () => {
  it('sends the key times times, then waits once for the condition', async () => {
    let presses = 0;
    sendKeypress.mockImplementation(async () => {
      presses += 1;
    });
    getFocusedNode.mockImplementation(async () => ({
      keyPath: presses >= 3 ? 'scene.#buttons.0' : 'scene.#itemGrid.0',
    }));
    await press(Key.Right, { times: 3, causes: focusIn('#buttons'), ...FAST });
    expect(sendKeypress).toHaveBeenCalledTimes(3);
    expect(sendKeypress).toHaveBeenCalledWith('Right');
  });

  it.each([0, 1.5, -1, '2'])('throws on times: %j and sends nothing', async (times) => {
    focusedAt('scene.#itemGrid.0');
    await expect(press(Key.Right, { times, causes: focusIn('#buttons'), ...FAST })).rejects.toThrow(
      TypeError,
    );
    expect(sendKeypress).not.toHaveBeenCalled();
  });

  it('throws on times with resend: true and sends nothing', async () => {
    focusedAt('scene.#itemGrid.0');
    await expect(
      press(Key.Right, { times: 2, resend: true, causes: focusIn('#buttons'), ...FAST }),
    ).rejects.toThrow(/cannot be combined with times/);
    expect(sendKeypress).not.toHaveBeenCalled();
  });

  it('refuses a condition that already holds and sends nothing', async () => {
    focusedAt('scene.#buttons.0');
    await expect(
      press(Key.Right, { times: 3, causes: focusIn('#buttons'), ...FAST }),
    ).rejects.toThrow(/already held/);
    expect(sendKeypress).not.toHaveBeenCalled();
  });
});

describe('press with keeps', () => {
  const held = (state) => flag('the strip stays', state);

  it('sends the key, holds the condition across the window, then returns', async () => {
    const state = { value: true };
    await press(Key.Right, { keeps: held(state), for: 120, interval: 20 });
    expect(sendKeypress.mock.calls).toEqual([['Right']]);
  });

  it('fails with condition-broke when the condition breaks mid-window', async () => {
    const state = { value: true };
    sendKeypress.mockImplementation(async () => {
      setTimeout(() => {
        state.value = false;
      }, 60);
    });
    await expect(press(Key.Right, { keeps: held(state), for: 400, interval: 20 })).rejects.toThrow(
      /stopped holding/,
    );
    expect(sendKeypress).toHaveBeenCalledTimes(1);
  });

  it('refuses a condition that does not hold before the press and sends nothing', async () => {
    const state = { value: false };
    await expect(press(Key.Right, { keeps: held(state), for: 100 })).rejects.toThrow(
      /"the strip stays" did not hold before the press/,
    );
    expect(sendKeypress).not.toHaveBeenCalled();
  });

  it('needs exactly one of causes and keeps, and sends nothing', async () => {
    const state = { value: true };
    await expect(
      press(Key.Right, { keeps: held(state), causes: focusIn('#buttons') }),
    ).rejects.toThrow(/exactly one of causes and keeps/);
    await expect(press(Key.Right, {})).rejects.toThrow(/needs causes/);
    expect(sendKeypress).not.toHaveBeenCalled();
  });

  it.each([
    ['resend', { resend: true }],
    ['while', { while: { label: 'x', met: async () => true, wait: async () => undefined } }],
    ['timeout', { timeout: 100 }],
  ])('throws on keeps with %s and sends nothing', async (_name, extra) => {
    const state = { value: true };
    await expect(press(Key.Right, { keeps: held(state), ...extra })).rejects.toThrow(
      /keeps cannot be combined/,
    );
    expect(sendKeypress).not.toHaveBeenCalled();
  });

  it.each([0, 1.5, -1, '2'])('throws on for: %j and sends nothing', async (window) => {
    const state = { value: true };
    await expect(press(Key.Right, { keeps: held(state), for: window })).rejects.toThrow(TypeError);
    expect(sendKeypress).not.toHaveBeenCalled();
  });

  it('throws on for without keeps and sends nothing', async () => {
    focusedAt('scene.#itemGrid.0');
    await expect(press(Key.Right, { causes: focusIn('#buttons'), for: 100 })).rejects.toThrow(
      /for belongs to keeps/,
    );
    expect(sendKeypress).not.toHaveBeenCalled();
  });

  it('defaults the window to STEPPED_DROP_WAIT_MS', async () => {
    const state = { value: true };
    const started = Date.now();
    await press(Key.Right, { keeps: held(state), interval: 200 });
    expect(Date.now() - started).toBeGreaterThanOrEqual(STEPPED_DROP_WAIT_MS - 50);
  });

  it('sends the whole burst before the window starts', async () => {
    const state = { value: true };
    const sentAtRead = [];
    const watched = Object.freeze({
      label: 'watched',
      met: async () => {
        sentAtRead.push(sendKeypress.mock.calls.length);
        return true;
      },
      wait: async () => undefined,
    });
    await press(Key.Right, { times: 3, keeps: watched, for: 60, interval: 20 });
    expect(sendKeypress).toHaveBeenCalledTimes(3);
    // The first read is the refusal check before any key; the window reads follow the burst.
    expect(sentAtRead[0]).toBe(0);
    expect(sentAtRead.slice(1).every((n) => n === 3)).toBe(true);
    expect(state.value).toBe(true);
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

describe('read from', () => {
  it("reads m.global with from: 'global', in one batch", async () => {
    getValues.mockResolvedValue({ results: { k0: { found: true, value: 'playing' } } });
    await expect(read({ state: 'audioPlayer.state' }, { from: 'global' })).resolves.toEqual({
      state: 'playing',
    });
    expect(getValues).toHaveBeenCalledTimes(1);
    expect(getValues.mock.calls[0][0].requests.k0).toEqual({
      base: 'global',
      keyPath: 'audioPlayer.state',
    });
  });

  it('throws on an unknown from', async () => {
    await expect(read({ a: '#a.b' }, { from: 'nowhere' })).rejects.toThrow(TypeError);
    expect(getValues).not.toHaveBeenCalled();
  });
});

describe('toast', () => {
  it('waits on #toast.message from the scene', async () => {
    getValue.mockResolvedValue({ found: true, value: 'Saved' });
    await toast('Saved').wait(FAST);
    expect(getValue.mock.calls[0][0]).toMatchObject({ base: 'scene', keyPath: '#toast.message' });
    expect(toast('Saved').label).toBe('the toast "Saved"');
  });

  it('is not met by another message', async () => {
    getValue.mockResolvedValue({ found: true, value: 'Other' });
    await expect(toast('Saved').met()).resolves.toBe(false);
  });
});

describe('mediaPlaying', () => {
  it('is met on a live state', async () => {
    getMediaPlayer.mockResolvedValue({ state: 'play' });
    await expect(mediaPlaying().met()).resolves.toBe(true);
  });

  it('is not met on a closed player, a failed read or an ECP error', async () => {
    getMediaPlayer.mockResolvedValue({ state: 'close' });
    await expect(mediaPlaying().met()).resolves.toBe(false);
    getMediaPlayer.mockRejectedValue(new Error('ECP down'));
    await expect(mediaPlaying().met()).resolves.toBe(false);
    getMediaPlayer.mockResolvedValue({ error: 'x' });
    await expect(mediaPlaying().met()).resolves.toBe(false);
  });
});

describe('nothingPlaying', () => {
  it('is met on a state that is not live', async () => {
    getMediaPlayer.mockResolvedValue({ state: 'close' });
    await expect(nothingPlaying().met()).resolves.toBe(true);
    getMediaPlayer.mockResolvedValue({ state: 'none' });
    await expect(nothingPlaying().met()).resolves.toBe(true);
  });

  it('is not met on live playback', async () => {
    getMediaPlayer.mockResolvedValue({ state: 'play' });
    await expect(nothingPlaying().met()).resolves.toBe(false);
  });

  it('is not met by a read that did not complete', async () => {
    getMediaPlayer.mockRejectedValue(new Error('ECP down'));
    await expect(nothingPlaying().met()).resolves.toBe(false);
    getMediaPlayer.mockResolvedValue(null);
    await expect(nothingPlaying().met()).resolves.toBe(false);
    getMediaPlayer.mockResolvedValue({ error: 'x' });
    await expect(nothingPlaying().met()).resolves.toBe(false);
  });

  it('resolves a see on a closed player', async () => {
    getMediaPlayer.mockResolvedValue({ state: 'close' });
    await expect(see(nothingPlaying(), FAST)).resolves.toBe('close');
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

  it('appends to text the field already shows, sending the letter once', async () => {
    let sent = false;
    getFocusedNode.mockImplementation(async () => ({ keyPath: 'scene.#keyboard.0' }));
    sendText.mockImplementation(async () => {
      sent = true;
    });
    getValue.mockImplementation(async () => ({ found: true, value: sent ? 'abc' : 'ab' }));
    await type('c', { into: focusIn('#keyboard'), shows: '#k.text', timeout: 600 });
    expect(sendText).toHaveBeenCalledTimes(1);
    expect(sendText).toHaveBeenCalledWith('c');
  });

  it('does not end the wait on a field that already shows the typed text', async () => {
    let sent = false;
    let landed = false;
    getFocusedNode.mockImplementation(async () => ({ keyPath: 'scene.#keyboard.0' }));
    sendText.mockImplementation(async () => {
      sent = true;
      setTimeout(() => {
        landed = true;
      }, 150);
    });
    getValue.mockImplementation(async () => ({
      found: true,
      value: landed ? 'cc' : 'c',
    }));
    const started = Date.now();
    await type('c', { into: focusIn('#keyboard'), shows: '#k.text', timeout: 1000 });
    expect(sent).toBe(true);
    expect(Date.now() - started, 'waited for the second c').toBeGreaterThanOrEqual(140);
  });
});

describe('fieldIs', () => {
  it("reads m.global with from: 'global'", async () => {
    getValue.mockResolvedValue({ found: true, value: 'playing' });
    await expect(
      fieldIs('audioPlayer.state', (v) => v === 'playing', { from: 'global' }).met(),
    ).resolves.toBe(true);
    expect(getValue.mock.calls[0][0]).toMatchObject({
      base: 'global',
      keyPath: 'audioPlayer.state',
    });
  });

  it('throws on an unknown from', () => {
    expect(() => fieldIs('#a.b', nonEmpty, { from: 'nowhere' })).toThrow(TypeError);
  });
});

/** A frozen `{ label, met, wait }` whose `met()` reads `state.value`, for the `for` and `while` forms. */
const flag = (label, state) =>
  Object.freeze({
    label,
    met: async () => state.value,
    wait: async () => undefined,
  });

describe('see with for', () => {
  it('returns after the window when the condition holds on every tick, and reads it more than once', async () => {
    const met = vi.fn(async () => true);
    const c = Object.freeze({ label: 'steady', met, wait: async () => undefined });
    const started = Date.now();
    await see(c, { for: 120, interval: 20 });
    expect(Date.now() - started).toBeGreaterThanOrEqual(100);
    expect(met.mock.calls.length).toBeGreaterThan(1);
  });

  it('throws condition-broke naming the condition when it turns false mid-window, before the window ends', async () => {
    const state = { value: true };
    setTimeout(() => {
      state.value = false;
    }, 60);
    const started = Date.now();
    await expect(see(flag('the player', state), { for: 1000, interval: 20 })).rejects.toThrow(
      /the player stopped holding/,
    );
    expect(Date.now() - started).toBeLessThan(800);
  });

  it('throws at once when the condition is false at the start', async () => {
    const started = Date.now();
    await expect(
      see(flag('the player', { value: false }), { for: 1000, interval: 20 }),
    ).rejects.toThrow(/the player stopped holding after 0 ms/);
    expect(Date.now() - started).toBeLessThan(500);
  });

  it.each([0, 1.5, -1, '100'])('throws TypeError on for: %j', async (holdMs) => {
    await expect(see(flag('c', { value: true }), { for: holdMs })).rejects.toThrow(TypeError);
  });

  it('throws TypeError on for with while, before any read', async () => {
    const met = vi.fn(async () => true);
    const c = Object.freeze({ label: 'c', met, wait: async () => undefined });
    await expect(see(c, { for: 100, while: c })).rejects.toThrow(/do not combine/);
    expect(met).not.toHaveBeenCalled();
  });
});

describe('see with while', () => {
  it('returns when the condition arrives and the invariant held throughout', async () => {
    const arrived = { value: false };
    setTimeout(() => {
      arrived.value = true;
    }, 60);
    await expect(
      see(flag('the thing', arrived), {
        while: flag('the guard', { value: true }),
        timeout: 600,
        interval: 20,
      }),
    ).resolves.toBeUndefined();
  });

  it('throws naming the invariant when it breaks before the condition arrives', async () => {
    const guard = { value: true };
    setTimeout(() => {
      guard.value = false;
    }, 60);
    await expect(
      see(flag('the thing', { value: false }), {
        while: flag('the guard', guard),
        timeout: 600,
        interval: 20,
      }),
    ).rejects.toThrow(/the guard broke while waiting for the thing/);
  });

  it('times out naming the condition when it never arrives and the invariant holds', async () => {
    await expect(
      see(flag('the thing', { value: false }), {
        while: flag('the guard', { value: true }),
        timeout: 80,
        interval: 20,
      }),
    ).rejects.toThrow(/timed out waiting for the thing/);
  });

  it('throws TypeError when while is not a condition', async () => {
    await expect(see(flag('c', { value: true }), { while: {} })).rejects.toThrow(TypeError);
  });
});

describe('press with while', () => {
  it('sends the key once and fails when the invariant breaks', async () => {
    focusedAt('scene.#itemGrid.0');
    await expect(
      press(Key.Ok, {
        causes: flag('the answer', { value: false }),
        while: flag('the guard', { value: false }),
        ...FAST,
      }),
    ).rejects.toThrow(/the guard broke/);
    expect(sendKeypress).toHaveBeenCalledTimes(1);
    expect(sendKeypress).toHaveBeenCalledWith('Ok');
  });

  it('throws on while with resend: true and sends nothing', async () => {
    focusedAt('scene.#itemGrid.0');
    await expect(
      press(Key.Ok, {
        causes: flag('the answer', { value: false }),
        while: flag('the guard', { value: true }),
        resend: true,
        ...FAST,
      }),
    ).rejects.toThrow(/resend cannot be combined with while/);
    expect(sendKeypress).not.toHaveBeenCalled();
  });
});

describe('focusOn', () => {
  it('is met by a focused node of that subtype and not by another', async () => {
    getFocusedNode.mockResolvedValue({ keyPath: 'scene.x', node: { subtype: 'VideoPlayerView' } });
    await expect(focusOn('VideoPlayerView').met()).resolves.toBe(true);
    getFocusedNode.mockResolvedValue({ keyPath: 'scene.x', node: { subtype: 'Other' } });
    await expect(focusOn('VideoPlayerView').met()).resolves.toBe(false);
  });

  it('times out naming the subtype', async () => {
    getFocusedNode.mockResolvedValue({ keyPath: 'scene.x', node: { subtype: 'Other' } });
    await expect(see(focusOn('VideoPlayerView'), { timeout: 60, interval: 20 })).rejects.toThrow(
      /focus on a VideoPlayerView/,
    );
  });
});

describe('focusId', () => {
  it('arrives on the node with that id and not on another', async () => {
    getFocusedNode.mockResolvedValue({ keyPath: 'scene.x', node: { id: 'settingsIcon' } });
    await expect(focusId('settingsIcon').met()).resolves.toBe(true);
    getFocusedNode.mockResolvedValue({ keyPath: 'scene.x', node: { id: 'searchIcon' } });
    await expect(focusId('settingsIcon').met()).resolves.toBe(false);
  });

  it('is not met when focus cannot be read', async () => {
    getFocusedNode.mockRejectedValue(new Error('no focus'));
    await expect(focusId('settingsIcon').met()).resolves.toBe(false);
  });

  it('names itself by default and by label, and times out with that name', async () => {
    expect(focusId('settingsIcon').label).toBe('focus on #settingsIcon');
    expect(focusId('settingsIcon', { label: 'the gear' }).label).toBe('the gear');
    getFocusedNode.mockResolvedValue({ keyPath: 'scene.x', node: { id: 'other' } });
    await expect(see(focusId('settingsIcon'), { timeout: 60, interval: 20 })).rejects.toThrow(
      /focus on #settingsIcon/,
    );
  });

  it('exposes arrived over a focus read', () => {
    expect(focusId('a').arrived({ node: { id: 'a' } })).toBe(true);
    expect(focusId('a').arrived({ node: { id: 'b' } })).toBe(false);
    expect(focusId('a').arrived(null)).toBe(false);
  });
});

describe('focusText', () => {
  it('arrives on the node with that text and not on another', async () => {
    getFocusedNode.mockResolvedValue({ keyPath: 'scene.x', node: { text: 'Play' } });
    await expect(focusText('Play').met()).resolves.toBe(true);
    getFocusedNode.mockResolvedValue({ keyPath: 'scene.x', node: { text: 'Cancel' } });
    await expect(focusText('Play').met()).resolves.toBe(false);
  });

  it('with within, refuses a matching text outside the container', async () => {
    getFocusedNode.mockResolvedValue({
      keyPath: 'scene.#jrDialog.#buttonRow.1',
      node: { text: 'Play' },
    });
    await expect(focusText('Play', { within: 'jrDialog' }).met()).resolves.toBe(true);
    getFocusedNode.mockResolvedValue({ keyPath: 'scene.#buttons.0', node: { text: 'Play' } });
    await expect(focusText('Play', { within: 'jrDialog' }).met()).resolves.toBe(false);
  });

  it('never arrives for an empty or non-string text', async () => {
    getFocusedNode.mockResolvedValue({ keyPath: 'scene.x', node: {} });
    for (const text of [undefined, null, '', 7]) {
      await expect(focusText(text).met()).resolves.toBe(false);
    }
  });

  it('names itself by default', () => {
    expect(focusText('Play').label).toBe('focus on the "Play" button');
  });
});

describe('press re-sends keys the app counted as dropped', () => {
  // The app's counter: a send listed in `dropOn` is dropped and counted `delayMs` later.
  function arrangeCounter({ dropOn = [1], delayMs = 0 } = {}) {
    const state = { count: 5, presses: 0 };
    getValue.mockImplementation(async (args) =>
      args.keyPath === 'rtaDroppedKeys' ? { found: true, value: state.count } : { found: false },
    );
    const onSend = vi.fn();
    sendKeypress.mockImplementation(async () => {
      state.presses += 1;
      onSend(state.presses);
      if (dropOn.includes(state.presses)) {
        if (delayMs) setTimeout(() => (state.count += 1), delayMs);
        else state.count += 1;
      }
    });
    return { state, onSend };
  }
  const focusFollows = (state, needed) =>
    getFocusedNode.mockImplementation(async () => ({
      keyPath: state.presses >= needed ? 'scene.#buttons.0' : 'scene.#itemGrid.0',
    }));

  it('re-sends a counted drop on a single press with no resend option', async () => {
    const { state } = arrangeCounter();
    focusFollows(state, 2);
    await press(Key.Ok, { causes: focusIn('#buttons'), ...FAST });
    expect(sendKeypress).toHaveBeenCalledTimes(2);
  });

  it('sends one more key when one of a times burst is counted dropped', async () => {
    const { state } = arrangeCounter();
    focusFollows(state, 4);
    await press(Key.Right, { times: 3, causes: focusIn('#buttons'), ...FAST });
    expect(sendKeypress).toHaveBeenCalledTimes(4);
  });

  it('while re-sends a counted drop', async () => {
    const { state } = arrangeCounter();
    focusFollows(state, 2);
    await press(Key.Ok, {
      causes: focusIn('#buttons'),
      while: flag('the guard', { value: true }),
      ...FAST,
    });
    expect(sendKeypress).toHaveBeenCalledTimes(2);
  });

  it('keeps restarts its window after a re-send', async () => {
    const held = { value: true };
    const { onSend } = arrangeCounter({ dropOn: [1], delayMs: 150 });
    onSend.mockImplementation((n) => {
      // The break lands after the original window ends but inside the restarted one.
      if (n === 2) setTimeout(() => (held.value = false), 220);
    });
    await expect(
      press(Key.Right, { keeps: flag('the strip stays', held), for: 300, interval: 20 }),
    ).rejects.toThrow(/stopped holding/);
    expect(sendKeypress).toHaveBeenCalledTimes(2);
  });

  it('re-sends a counted drop for a condition whose wait takes no action', async () => {
    const { state } = arrangeCounter();
    const own = Object.freeze({
      label: 'a condition with its own wait',
      met: async () => state.presses >= 2,
      wait: async () => {
        while (state.presses < 2) await new Promise((resolve) => setTimeout(resolve, 5));
      },
    });
    await press(Key.Ok, { causes: own, ...FAST });
    expect(sendKeypress).toHaveBeenCalledTimes(2);
  });

  it('waits for an in-flight re-send before returning', async () => {
    const count = 5;
    let reads = 0;
    getValue.mockImplementation(async (args) => {
      if (args.keyPath !== 'rtaDroppedKeys') return { found: false };
      reads += 1;
      if (reads === 1) return { found: true, value: count };
      await new Promise((resolve) => setTimeout(resolve, 100));
      return { found: true, value: count + 1 };
    });
    let sent = 0;
    sendKeypress.mockImplementation(async () => {
      sent += 1;
    });
    const own = Object.freeze({
      label: 'met soon after the send',
      met: async () => sent >= 1,
      wait: async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
      },
    });
    await press(Key.Ok, { causes: own, interval: 20, timeout: 600 });
    expect(sendKeypress).toHaveBeenCalledTimes(2);
  });

  it('resend: true does not re-send a key the guess already re-sent', async () => {
    let count = 5;
    let presses = 0;
    getValue.mockImplementation(async (args) =>
      args.keyPath === 'rtaDroppedKeys' ? { found: true, value: count } : { found: false },
    );
    sendKeypress.mockImplementation(async () => {
      presses += 1;
      // The first send was dropped but is counted only after the guess has re-sent.
      if (presses === 2) setTimeout(() => (count += 1), 30);
    });
    focusedAt('scene.#itemGrid.0');
    await expect(
      press(Key.Ok, { causes: focusIn('#buttons'), resend: true, timeout: 300, interval: 20 }),
    ).rejects.toThrow();
    expect(sendKeypress).toHaveBeenCalledTimes(2);
  });

  it('resend: true sends nothing more after a counted re-send', async () => {
    arrangeCounter();
    focusedAt('scene.#itemGrid.0');
    await expect(
      press(Key.Ok, { causes: focusIn('#buttons'), resend: true, timeout: 200, interval: 20 }),
    ).rejects.toThrow();
    expect(sendKeypress).toHaveBeenCalledTimes(2);
  });
});

describe('keeps with a key the app keeps dropping', () => {
  it('keeps fails once the app keeps dropping the key past the limit', async () => {
    let count = 5;
    getValue.mockImplementation(async (args) =>
      args.keyPath === 'rtaDroppedKeys' ? { found: true, value: count } : { found: false },
    );
    // Every send is dropped and counted at once, so every tick owes another re-send.
    sendKeypress.mockImplementation(async () => {
      count += 1;
    });
    const counted = await sendCounted(Key.Right);
    await expect(
      see(flag('the strip stays', { value: true }), {
        for: 500,
        interval: 20,
        action: counted,
        dropLimitMs: 100,
      }),
    ).rejects.toThrow(/the app kept dropping the key/);
  });
});
