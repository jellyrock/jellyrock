/**
 * Hardware-free checks for the launch-reuse decision (`reuseVerdict`) and the list of test
 * hooks it compares. `startFrom` drives the device and is checked by the spec that uses it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';

vi.mock('roku-test-automation', () => ({ odc: {}, ecp: {}, device: {}, utils: {} }));

const { reuseVerdict, RTA_HOOK_FIELDS } = await import('./launch.js');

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
    expect(reuseVerdict(last(), current())).toBeNull();
  });
  it('restarts for the first test in a file', () => {
    expect(reuseVerdict(null, current())).toBe('first test in the file');
  });
  it('restarts for a different start', () => {
    expect(reuseVerdict(last(), current({ key: 'other' }))).toBe('a different start');
  });
  it('restarts with the invalidation reason', () => {
    expect(reuseVerdict(last({ invalid: 'the previous test failed' }), current())).toBe(
      'the previous test failed',
    );
  });
  it('restarts across the hour boundary', () => {
    expect(reuseVerdict(last(), current({ now: '2026-12-01T11:01:00.000Z' }))).toBe(
      'the demo server reset since the last start',
    );
  });
  it('names changed registry keys and never their values', () => {
    const v = reuseVerdict(
      last(),
      current({ registry: { JellyRock: { server: 'SECRET-TOKEN' } } }),
    );
    expect(v).toBe('registry changed: JellyRock/server');
    expect(v).not.toContain('SECRET');
  });
  it('names at most five registry keys', () => {
    const reg = {};
    for (let i = 0; i < 9; i++) reg[`k${i}`] = 'x';
    const v = reuseVerdict(last({ registry: { S: {} } }), current({ registry: { S: reg } }));
    expect(v.match(/S\/k\d/g)).toHaveLength(5);
  });
  it('restarts when a test hook changed', () => {
    expect(reuseVerdict(last(), current({ hooks: { rtaGridPageSize: 3 } }))).toBe(
      'test hook changed: rtaGridPageSize',
    );
  });
  it('compares objects regardless of key order', () => {
    const a = last({ hooks: { rtaFailRequests: { a: 1, b: 2 } } });
    expect(reuseVerdict(a, current({ hooks: { rtaFailRequests: { b: 2, a: 1 } } }))).toBeNull();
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
