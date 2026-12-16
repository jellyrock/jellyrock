/**
 * Hardware-free tests for `arrange()`: which request each `from` sends, and that an unknown
 * `from` sends nothing.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const setValue = vi.fn();
vi.mock('roku-test-automation', () => ({
  odc: { setValue: (...a) => setValue(...a) },
}));

const { arrange, takeGlobalWrites } = await import('./arrange.js');

beforeEach(() => {
  setValue.mockReset().mockResolvedValue(undefined);
  takeGlobalWrites();
});

describe('arrange', () => {
  it('sets an m.global field with from: global', async () => {
    await arrange('user.policy.flag', false, { from: 'global' });
    expect(setValue).toHaveBeenCalledWith({
      base: 'global',
      keyPath: 'user.policy.flag',
      value: false,
    });
  });

  it('sets a scene field with from: scene', async () => {
    await arrange('#toast.message', 'x', { from: 'scene' });
    expect(setValue).toHaveBeenCalledWith({ base: 'scene', keyPath: '#toast.message', value: 'x' });
  });

  it('roots the active view under m.global by default', async () => {
    await arrange('#a.b', 3);
    expect(setValue).toHaveBeenCalledWith({
      base: 'global',
      keyPath: 'activeRoutedView.#a.b',
      value: 3,
    });
  });

  it('throws on an unknown from and sends nothing', async () => {
    await expect(arrange('a.b', 1, { from: 'nowhere' })).rejects.toThrow(TypeError);
    expect(setValue).not.toHaveBeenCalled();
  });
});

describe('takeGlobalWrites', () => {
  it('takes each m.global keyPath arrange wrote, once', async () => {
    await arrange('user.name', 'a', { from: 'global' });
    await arrange('user.name', 'b', { from: 'global' });
    await arrange('user.policy.flag', false, { from: 'global' });
    expect(takeGlobalWrites().sort()).toEqual(['user.name', 'user.policy.flag']);
    expect(takeGlobalWrites()).toEqual([]);
  });

  it('does not record scene or active writes', async () => {
    await arrange('#toast.message', 'x', { from: 'scene' });
    await arrange('#a.b', 3);
    expect(takeGlobalWrites()).toEqual([]);
  });
});
