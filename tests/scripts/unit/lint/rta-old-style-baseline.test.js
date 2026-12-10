// Tests for the pure part of scripts/lint/rta-old-style-baseline.js: how an allowance is
// lowered, and which specs are above theirs.

import { describe, it, expect } from 'vitest';
import { lowerBaseline } from '../../../../scripts/lint/rta-old-style-baseline.js';

describe('lowerBaseline', () => {
  it('lowers an allowance to the current count', () => {
    const { next, raised } = lowerBaseline({ a: 5, b: 3 }, { a: 2, b: 3 });
    expect(next).toEqual({ a: 2, b: 3 });
    expect(raised).toEqual([]);
  });

  it('drops an entry that reached 0', () => {
    expect(lowerBaseline({ a: 5 }, { a: 0 }).next).toEqual({});
  });

  it('drops an entry for a spec that no longer exists', () => {
    expect(lowerBaseline({ a: 5, gone: 2 }, { a: 5 }).next).toEqual({ a: 5 });
  });

  it('reports a spec above its allowance and keeps the allowance', () => {
    const { next, raised } = lowerBaseline({ a: 2 }, { a: 4 });
    expect(next).toEqual({ a: 2 });
    expect(raised).toEqual([{ file: 'a', allowed: 2, count: 4 }]);
  });

  it('reports a new spec with a count, without adding it', () => {
    const { next, raised } = lowerBaseline({}, { fresh: 1 });
    expect(next).toEqual({});
    expect(raised).toEqual([{ file: 'fresh', allowed: 0, count: 1 }]);
  });
});
