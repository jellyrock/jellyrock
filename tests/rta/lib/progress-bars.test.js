/** Which cell each drawn bar belongs to: a bar matched to its neighbor would check the wrong tile. */
import { describe, expect, it } from 'vitest';
import { cellsWithBars } from './progress-bars.js';

const node = (ref, parentRef, subtype) => ({ ref, parentRef, subtype });

describe('cellsWithBars', () => {
  it('finds each bar through whatever is between it and its cell', () => {
    const tree = [
      node(0, -1, 'JRScene'),
      node(1, 0, 'JRRowItem'),
      node(2, 1, 'JRPoster'),
      node(3, 2, 'VideoProgressBar'),
      node(4, 0, 'JRRowItem'),
      node(5, 4, 'JRPoster'),
    ];
    expect(cellsWithBars(tree)).toEqual([{ cell: 1, bar: 3 }, { cell: 4 }]);
  });

  it('leaves out a bar that is in no cell', () => {
    expect(cellsWithBars([node(0, -1, 'JRScene'), node(1, 0, 'VideoProgressBar')])).toEqual([]);
  });
});
