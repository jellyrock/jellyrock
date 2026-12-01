/**
 * Hardware-free gate on the step clock: how it counts nested and overlapping spans, and
 * that `instrumentClient` times promise-returning methods without changing their results.
 */
import { describe, it, expect } from 'vitest';
import { createStepClock, instrumentClient, diffTotals } from './step-timing.js';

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
    expect(clock.isActive('wait')).toBe(true);
  });

  it('ignores an extra exit', () => {
    const { clock, advance } = fakeClock();
    clock.exit('wait');
    clock.enter('wait');
    advance(4);
    clock.exit('wait');
    clock.exit('wait');
    expect(clock.totals()).toEqual({ wait: 4 });
    expect(clock.isActive('wait')).toBe(false);
  });

  it('timed rethrows the error and still closes the span', async () => {
    const { clock, advance } = fakeClock();
    await expect(
      clock.timed('x', async () => {
        advance(3);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(clock.isActive('x')).toBe(false);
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

describe('diffTotals', () => {
  it('subtracts, keeps keys of after only and drops zeros', () => {
    expect(diffTotals({ a: 10, b: 5, c: 2 }, { a: 4, b: 5, d: 9 })).toEqual({ a: 6, c: 2 });
  });
});
