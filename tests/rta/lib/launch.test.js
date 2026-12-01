/**
 * Hardware-free checks for the launch-reuse decision (`reuseVerdict`) and the list of test
 * hooks it compares. `startFrom` drives the device and is checked by the spec that uses it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';

vi.mock('roku-test-automation', () => ({ odc: {}, ecp: {}, device: {}, utils: {} }));

const { reuseVerdict, RTA_HOOK_FIELDS, LIVE_REGISTRY_KEYS } = await import('./launch.js');

const now = '2026-12-01T10:30:00.000Z';
const last = (over = {}) => ({
  key: 'home',
  registry: { JellyRock: { server: 'a' } },
  hooks: { rtaGridPageSize: null },
  at: '2026-12-01T10:10:00.000Z',
  ...over,
});
const current = (over = {}) => ({
  key: 'home',
  registry: { JellyRock: { server: 'a' } },
  hooks: { rtaGridPageSize: null },
  now,
  ...over,
});

describe('reuseVerdict', () => {
  it('reuses when nothing changed', () => {
    expect(reuseVerdict(last(), current())).toEqual({ reason: null, restore: [] });
  });
  it('restarts for the first test in a file', () => {
    expect(reuseVerdict(null, current()).reason).toBe('first test in the file');
  });
  it('restarts for a different start', () => {
    expect(reuseVerdict(last(), current({ key: 'other' })).reason).toBe('a different start');
  });
  it('restarts with the invalidation reason', () => {
    expect(reuseVerdict(last({ invalid: 'the previous test failed' }), current()).reason).toBe(
      'the previous test failed',
    );
  });
  it('restarts across the hour boundary', () => {
    expect(reuseVerdict(last(), current({ now: '2026-12-01T11:01:00.000Z' })).reason).toBe(
      'the demo server reset since the last start',
    );
  });
  it('names changed registry keys and never their values', () => {
    const v = reuseVerdict(
      last(),
      current({ registry: { JellyRock: { server: 'SECRET-TOKEN' } } }),
    ).reason;
    expect(v).toBe('registry changed: JellyRock/server');
    expect(v).not.toContain('SECRET');
  });
  it('names at most five registry keys', () => {
    const reg = {};
    for (let i = 0; i < 9; i++) reg[`k${i}`] = 'x';
    const v = reuseVerdict(last({ registry: { S: {} } }), current({ registry: { S: reg } })).reason;
    expect(v.match(/S\/k\d/g)).toHaveLength(5);
  });
  it('restarts when a test hook changed', () => {
    expect(reuseVerdict(last(), current({ hooks: { rtaGridPageSize: 3 } })).reason).toBe(
      'test hook changed: rtaGridPageSize',
    );
  });
  it('compares objects regardless of key order', () => {
    const a = last({ hooks: { rtaFailRequests: { a: 1, b: 2 } } });
    expect(
      reuseVerdict(a, current({ hooks: { rtaFailRequests: { b: 2, a: 1 } } })).reason,
    ).toBeNull();
  });
});

describe('live-read registry keys', () => {
  it('lists searchRecent with the app code that reads it', () => {
    expect(LIVE_REGISTRY_KEYS.searchRecent).toContain('searchHistory.load()');
  });
  it('names a live-read key to put back instead of restarting', () => {
    const v = reuseVerdict(
      last({ registry: { u1: { searchRecent: '["a"]', server: 'a' } } }),
      current({ registry: { u1: { searchRecent: '["b"]', server: 'a' } } }),
    );
    expect(v).toEqual({
      reason: null,
      restore: [{ section: 'u1', key: 'searchRecent' }],
    });
  });
  it('names a key the snapshot lacked too (the put-back deletes it)', () => {
    const v = reuseVerdict(
      last({ registry: { u1: { server: 'a' } } }),
      current({ registry: { u1: { server: 'a', searchRecent: '["b"]' } } }),
    );
    expect(v.restore).toEqual([{ section: 'u1', key: 'searchRecent' }]);
  });
  it('still restarts for another changed key, naming only that one', () => {
    const v = reuseVerdict(
      last({ registry: { u1: { searchRecent: 'x', server: 'a' } } }),
      current({ registry: { u1: { searchRecent: 'y', server: 'b' } } }),
    );
    expect(v.reason).toBe('registry changed: u1/server');
  });
});

describe('RTA_HOOK_FIELDS', () => {
  it('lists every rta hook the suite sets', () => {
    const root = path.resolve(import.meta.dirname, '..');
    const found = new Set();
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.js') && !e.name.endsWith('.test.js')) {
          for (const m of fs.readFileSync(p, 'utf8').matchAll(/keyPath: '(rta\w+)'/g))
            found.add(m[1]);
        }
      }
    };
    walk(root);
    expect(found.size).toBeGreaterThan(0);
    expect([...found].sort()).toEqual([...RTA_HOOK_FIELDS].sort());
  });
});
