import { describe, expect, it } from 'vitest';
import { summarizeSkips } from '../../../../scripts/lib/capture-skips.js';

describe('summarizeSkips', () => {
  it('returns nothing for no skips', () => {
    expect(summarizeSkips([])).toEqual({ lines: [], storeSkipped: false });
  });

  it('lists a gallery-only skip without failing the run', () => {
    const r = summarizeSkips([{ folder: 'en_US', name: 'a', reason: 'no lib', store: false }]);
    expect(r.lines).toEqual([
      '⚠ 1 screen(s) skipped; any image on disk for them is from an earlier run:',
      '  ⚠ en_US/a: no lib',
    ]);
    expect(r.storeSkipped).toBe(false);
  });

  it('marks a store skip and flags it', () => {
    const r = summarizeSkips([{ folder: 'en_US', name: 'b', reason: 'no lib', store: true }]);
    expect(r.lines[1]).toBe('  ⚠ en_US/b: no lib (store screen)');
    expect(r.storeSkipped).toBe(true);
  });
});
