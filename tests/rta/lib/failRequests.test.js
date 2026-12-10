/**
 * Hardware-free gate on the rules `failRequests` accepts.
 *
 * The app drops a rule it can't honor (`apiFaults.checkedRule` in `source/api/apiFaults.bs`)
 * and logs only a count, so a spec with a bad rule runs against a healthy server and passes
 * without ever reaching its failure path. `audio-seek.spec.js` shipped one (`kind: 'fail'`).
 * The helper now refuses such a rule before it reaches the device, and these pin which rules
 * it refuses.
 */
import { describe, it, expect, vi } from 'vitest';

const getValue = vi.fn();
vi.mock('roku-test-automation', () => ({
  odc: {
    getValue: (...a) => getValue(...a),
    getValues: async () => ({ results: {} }),
    getFocusedNode: async () => null,
    storeNodeReferences: async () => undefined,
  },
  ecp: {
    sendKeypress: async () => undefined,
    getMediaPlayer: async () => null,
    getActiveApp: async () => ({ app: { id: 'dev', title: 'JellyRock' } }),
    Key: {},
  },
}));

const { checkFailRule, heldRequests } = await import('./failRequests.js');

describe('checkFailRule', () => {
  it.each([
    [{ prefix: 'playbackInfo', kind: 'timeout' }],
    [{ prefix: 'playbackInfo', kind: 'timeout', ms: 10000 }],
    [{ prefix: 'playbackInfo', kind: 'http', status: 500, times: 1 }],
    [{ prefix: 'itemMetaData', kind: 'slow', ms: 2000, after: 0 }],
    [{ prefix: 'itemQuery_usersItems', kind: 'empty', times: 2, after: 1 }],
  ])('accepts %j', (rule) => {
    expect(() => checkFailRule(rule)).not.toThrow();
  });

  it.each([
    [{ prefix: 'playbackInfo', kind: 'fail' }, /kind/],
    [{ prefix: 'playbackInfo' }, /kind/],
    [{ prefix: '', kind: 'timeout' }, /prefix/],
    [{ kind: 'timeout' }, /prefix/],
    [{ prefix: 'playbackInfo', kind: 'http' }, /status/],
    [{ prefix: 'playbackInfo', kind: 'http', status: 302 }, /status/],
    [{ prefix: 'playbackInfo', kind: 'slow' }, /ms/],
    [{ prefix: 'playbackInfo', kind: 'timeout', ms: 0 }, /ms/],
    [{ prefix: 'playbackInfo', kind: 'timeout', times: 0 }, /times/],
    [{ prefix: 'playbackInfo', kind: 'timeout', after: -1 }, /after/],
  ])('refuses %j', (rule, reason) => {
    expect(() => checkFailRule(rule)).toThrow(reason);
  });
});

describe('heldRequests', () => {
  it('reads rtaHeldRequests from m.global and is met by the count only', async () => {
    getValue.mockResolvedValue({ found: true, value: 1 });
    await expect(heldRequests(1).met()).resolves.toBe(true);
    expect(getValue.mock.calls[0][0]).toMatchObject({ base: 'global', keyPath: 'rtaHeldRequests' });
    getValue.mockResolvedValue({ found: true, value: 0 });
    await expect(heldRequests(1).met()).resolves.toBe(false);
    expect(heldRequests(1).label).toBe('1 slowed answer(s) held');
  });
});
