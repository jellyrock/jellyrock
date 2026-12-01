/**
 * Hardware-free gate on `stillTitleKeyPaths`: which label keyPaths a shot must hold still.
 * Whether the device accepts the write, and that the label then draws at rest, is
 * hardware-verified by the capture run.
 */
import { describe, it, expect } from 'vitest';
import { stillTitleKeyPaths } from './still-titles.js';

const GRID = '#routerOutlet.#viewTarget.#abc.#itemGrid';

describe('stillTitleKeyPaths', () => {
  it('addresses the focused cell of a grid by its content index', () => {
    const focused = { keyPath: GRID, node: { subtype: 'JRMarkupGrid', itemFocused: 7 } };
    expect(stillTitleKeyPaths(focused)).toEqual([`${GRID}.7.#itemText.repeatCount`]);
  });

  it('accepts a plain MarkupGrid', () => {
    const focused = { keyPath: GRID, node: { subtype: 'MarkupGrid', itemFocused: 0 } };
    expect(stillTitleKeyPaths(focused)).toEqual([`${GRID}.0.#itemText.repeatCount`]);
  });

  it('is empty for a RowList, whose cells RTA cannot address', () => {
    const focused = {
      keyPath: '#homeRows',
      node: { subtype: 'HomeRows', rowItemFocused: [1, 2], itemFocused: 1 },
    };
    expect(stillTitleKeyPaths(focused)).toEqual([]);
  });

  it('is empty for a grid with no focused index', () => {
    expect(stillTitleKeyPaths({ keyPath: GRID, node: { subtype: 'JRMarkupGrid' } })).toEqual([]);
  });

  it('is empty for focus on a dialog, and for no focus at all', () => {
    expect(stillTitleKeyPaths({ keyPath: '#jrDialog', node: { subtype: 'JRDialog' } })).toEqual([]);
    expect(stillTitleKeyPaths(null)).toEqual([]);
    expect(stillTitleKeyPaths({})).toEqual([]);
  });
});
