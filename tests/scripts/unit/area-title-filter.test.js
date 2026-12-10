// Unit tests for scripts/lib/area-title-filter.cjs: the local title filter
// catchup-state.js applies to area-scoped PR and issue lists.

import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { filterByAreaTitle } = require('../../../scripts/lib/area-title-filter.cjs');

const items = [
  { number: 1, title: 'Playback error on resume' },
  { number: 2, title: 'Search crash' },
  { number: 3, title: 'Video stutters' },
  { number: 4 },
];

describe('filterByAreaTitle', () => {
  it('keeps order and applies the limit with no pattern', () => {
    expect(filterByAreaTitle(items, null, 2).map((i) => i.number)).toEqual([1, 2]);
  });

  it('matches any alternation term, case-insensitive', () => {
    expect(filterByAreaTitle(items, 'video|playback', 5).map((i) => i.number)).toEqual([1, 3]);
  });

  it('applies the limit after filtering', () => {
    expect(filterByAreaTitle(items, 'video|playback', 1).map((i) => i.number)).toEqual([1]);
  });

  it('drops items without a title when a pattern is set', () => {
    expect(filterByAreaTitle(items, '.', 5).map((i) => i.number)).toEqual([1, 2, 3]);
  });
});
