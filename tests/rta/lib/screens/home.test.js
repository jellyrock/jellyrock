/**
 * Hardware-free tests for `home.arrive()`: it refuses a live setting in `userSettings`, keys the
 * start by locale and pinned settings, asks for a fresh start when told to, and starts through
 * `startFrom()`.
 */
import { beforeEach, describe, it, expect, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  startFrom: vi.fn(),
  invalidateLaunch: vi.fn(),
  seedHome: vi.fn(),
  waitHome: vi.fn(),
}));

vi.mock('roku-test-automation', () => ({
  odc: { getValues: vi.fn(), getValue: vi.fn(), getFocusedNode: async () => null },
  ecp: {
    sendKeypress: vi.fn(),
    getMediaPlayer: async () => null,
    getActiveApp: async () => ({ app: { id: 'dev', title: 'JellyRock' } }),
    Key: { Up: 'Up', Down: 'Down', Left: 'Left', Right: 'Right', Ok: 'Ok', Back: 'Back' },
  },
}));
vi.mock('../launch.js', () => ({
  startFrom: mocks.startFrom,
  invalidateLaunch: mocks.invalidateLaunch,
  LIVE_SETTINGS: { playbackCinemaMode: 'reader' },
}));
vi.mock('../seed.js', () => ({ seedHome: mocks.seedHome }));
vi.mock('../steps.js', async (importOriginal) => ({
  ...(await importOriginal()),
  waitHome: mocks.waitHome,
}));

const { home } = await import('./home.js');

const session = { serverUrl: 'http://demo' };
const base = { session, locale: 'en_US', label: 'test' };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.startFrom.mockResolvedValue(undefined);
  mocks.waitHome.mockResolvedValue(undefined);
});

describe('home.arrive', () => {
  it('refuses a live setting in userSettings before starting', async () => {
    await expect(
      home.arrive({ ...base, userSettings: { playbackCinemaMode: 'true' } }),
    ).rejects.toThrow(TypeError);
    expect(mocks.startFrom).not.toHaveBeenCalled();
  });

  it('starts from a key with the locale and the pinned settings, in any order', async () => {
    const keyOf = async (args) => {
      mocks.startFrom.mockClear();
      await home.arrive({ ...base, ...args });
      return mocks.startFrom.mock.calls[0][0].key;
    };
    const one = await keyOf({ userSettings: { a: '1', b: '2' } });
    expect(await keyOf({ userSettings: { b: '2', a: '1' } })).toBe(one);
    expect(await keyOf({ locale: 'de_DE', userSettings: { a: '1', b: '2' } })).not.toBe(one);
    expect(await keyOf({ userSettings: { a: '1', b: '3' } })).not.toBe(one);
  });

  it('asks for a fresh start before starting when fresh names a reason', async () => {
    await home.arrive({ ...base, fresh: 'why' });
    expect(mocks.invalidateLaunch).toHaveBeenCalledWith('why');
    expect(mocks.invalidateLaunch.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.startFrom.mock.invocationCallOrder[0],
    );
    mocks.invalidateLaunch.mockClear();
    await home.arrive(base);
    expect(mocks.invalidateLaunch).not.toHaveBeenCalled();
  });

  it('passes live settings through and waits for Home', async () => {
    const userSettings = { a: '1' };
    await home.arrive({ ...base, userSettings, live: { playbackCinemaMode: true } });
    const call = mocks.startFrom.mock.calls[0][0];
    expect(call.live).toEqual({ playbackCinemaMode: true });
    await call.seed();
    expect(mocks.seedHome).toHaveBeenCalledWith(session, 'en_US', { userSettings });
    expect(mocks.waitHome).toHaveBeenCalledTimes(1);
  });
});
