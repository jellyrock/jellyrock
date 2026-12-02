/**
 * Hardware-free gate on the step clock: how it counts nested and overlapping spans, and
 * that `instrumentClient` times promise-returning methods without changing their results.
 */
import { describe, it, expect } from 'vitest';
import { createStepClock, instrumentClient, diffSnapshot, callerSite } from './step-timing.js';

function fakeClock() {
  let t = 0;
  const clock = createStepClock(() => t);
  return { clock, advance: (ms) => (t += ms) };
}

describe('createStepClock', () => {
  it('counts nested spans in one category once', () => {
    const { clock, advance } = fakeClock();
    clock.enter('wait');
    advance(10);
    clock.enter('wait');
    advance(10);
    clock.exit('wait');
    advance(10);
    clock.exit('wait');
    expect(clock.totals()).toEqual({ wait: 30 });
  });

  it('counts overlapping spans as their union', () => {
    const { clock, advance } = fakeClock();
    clock.enter('odc');
    advance(10);
    clock.enter('odc');
    advance(10);
    clock.exit('odc');
    clock.exit('odc');
    advance(50);
    expect(clock.totals()).toEqual({ odc: 20 });
  });

  it('accumulates categories independently', () => {
    const { clock, advance } = fakeClock();
    clock.enter('a');
    advance(5);
    clock.enter('b');
    advance(5);
    clock.exit('b');
    clock.exit('a');
    expect(clock.totals()).toEqual({ a: 10, b: 5 });
  });

  it('counts an in-progress span up to now()', () => {
    const { clock, advance } = fakeClock();
    clock.enter('wait');
    advance(7);
    expect(clock.totals()).toEqual({ wait: 7 });
  });

  it('ignores an extra exit', () => {
    const { clock, advance } = fakeClock();
    clock.exit('wait');
    clock.enter('wait');
    advance(4);
    clock.exit('wait');
    clock.exit('wait');
    expect(clock.totals()).toEqual({ wait: 4 });
  });

  it('timed rethrows the error and still closes the span', async () => {
    const { clock, advance } = fakeClock();
    await expect(
      clock.timed('x', async () => {
        advance(3);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(clock.totals()).toEqual({ x: 3 });
  });

  it('timed returns the result', async () => {
    const { clock } = fakeClock();
    expect(await clock.timed('x', async () => 42)).toBe(42);
  });
});

describe('instrumentClient', () => {
  class Client {
    constructor() {
      this.id = 'me';
    }
    async slow() {
      return this.id;
    }
    sync() {
      return 'plain';
    }
    setConfig() {
      return Promise.resolve('cfg');
    }
  }

  it('times a promise method, keeps this, passes sync results through, skips setConfig', async () => {
    const { clock, advance } = fakeClock();
    class Timed extends Client {
      async slow() {
        advance(5);
        return this.id;
      }
    }
    const c = new Timed();
    instrumentClient(c, 'odc', clock);
    // The wrapper reads methods off the client's own prototype (Timed).
    expect(await c.slow()).toBe('me');
    expect(clock.totals()).toEqual({ odc: 5 });
    expect(c.sync()).toBe('plain');
    expect(Object.hasOwn(c, 'setConfig')).toBe(false);
  });

  it('wraps nothing twice', () => {
    const { clock } = fakeClock();
    const c = new Client();
    instrumentClient(c, 'odc', clock);
    const first = c.slow;
    instrumentClient(c, 'odc', clock);
    expect(c.slow).toBe(first);
  });
});

describe('calls and sites', () => {
  it('counts a call once per outermost span', () => {
    const { clock } = fakeClock();
    clock.enter('wait');
    clock.enter('wait');
    clock.exit('wait');
    clock.exit('wait');
    clock.enter('wait');
    clock.exit('wait');
    expect(clock.snapshot().calls).toEqual({ wait: 2 });
  });

  it('timedAt accumulates ms and calls per site', async () => {
    const { clock, advance } = fakeClock();
    await clock.timedAt('sleep', 'a.js:1', async () => advance(10));
    await clock.timedAt('sleep', 'a.js:1', async () => advance(5));
    await clock.timedAt('sleep', 'b.js:2', async () => advance(3));
    const snap = clock.snapshot();
    expect(snap.ms).toEqual({ sleep: 18 });
    expect(snap.calls).toEqual({ sleep: 3 });
    expect(snap.sites).toEqual({
      sleep: { 'a.js:1': { ms: 15, calls: 2 }, 'b.js:2': { ms: 3, calls: 1 } },
    });
  });

  it('timedAt still records the site when fn throws', async () => {
    const { clock, advance } = fakeClock();
    await expect(
      clock.timedAt('relaunch', 's:1', async () => {
        advance(4);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(clock.snapshot().sites).toEqual({ relaunch: { 's:1': { ms: 4, calls: 1 } } });
  });

  it('snapshot is a copy', async () => {
    const { clock, advance } = fakeClock();
    await clock.timedAt('sleep', 's:1', async () => advance(2));
    const snap = clock.snapshot();
    snap.ms.sleep = 999;
    snap.calls.sleep = 999;
    snap.sites.sleep['s:1'].ms = 999;
    expect(clock.snapshot()).toEqual({
      ms: { sleep: 2 },
      calls: { sleep: 1 },
      sites: { sleep: { 's:1': { ms: 2, calls: 1 } } },
    });
  });
});

describe('callerSite', () => {
  const wrapper = () => callerSite();
  const deep = () => callerSite(99);

  it("returns this file and the line of the wrapper's caller", () => {
    const line = Number(new Error().stack.split('\n')[1].match(/:(\d+):\d+\)?$/)[1]) + 1;
    const site = wrapper();
    expect(site).toMatch(/step-timing\.test\.js:\d+$/);
    expect(site.endsWith(`step-timing.test.js:${line}`)).toBe(true);
    expect(site.startsWith('file:')).toBe(false);
    expect(site.startsWith('/')).toBe(false);
  });

  it("returns 'unknown' for a depth beyond the stack", () => {
    expect(deep()).toBe('unknown');
  });
});

describe('diffSnapshot', () => {
  it('subtracts, drops zeros and empty objects', () => {
    const before = {
      ms: { a: 4, b: 5 },
      calls: { a: 1, b: 2 },
      sites: { a: { 'x:1': { ms: 4, calls: 1 } }, b: { 'y:2': { ms: 5, calls: 2 } } },
    };
    const after = {
      ms: { a: 10, b: 5, c: 2 },
      calls: { a: 3, b: 2, c: 1 },
      sites: {
        a: { 'x:1': { ms: 10, calls: 3 } },
        b: { 'y:2': { ms: 5, calls: 2 } },
        c: { 'z:3': { ms: 2, calls: 1 } },
      },
    };
    expect(diffSnapshot(after, before)).toEqual({
      ms: { a: 6, c: 2 },
      calls: { a: 2, c: 1 },
      sites: { a: { 'x:1': { ms: 6, calls: 2 } }, c: { 'z:3': { ms: 2, calls: 1 } } },
    });
  });

  it('treats a missing before as zero', () => {
    const after = { ms: { a: 1 }, calls: { a: 1 }, sites: {} };
    expect(diffSnapshot(after, undefined)).toEqual({ ms: { a: 1 }, calls: { a: 1 }, sites: {} });
  });
});
