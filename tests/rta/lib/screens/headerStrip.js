/**
 * The header strip under a library's tabs: the library's name, the Sort and Filter chips, what
 * narrows the tab, the focused item's title and the place in the list. Its text fields are
 * written from what the grid hands over on a focus move or a load and hold until the next one.
 * The chip actions need focus on the content's first row, since Up reaches the strip only from
 * there.
 */
import { applyLibraryFilter, applyLibrarySort, focusLibraryChip } from '../nav.js';
import { fieldIs, focusIn, Key, press, read } from '../verbs.js';
import { libraryGrid } from './libraryGrid.js';

const TEXT = {
  sort: '#headerStrip.#sortChip.text',
  filter: '#headerStrip.#filterChip.text',
  narrowedBy: '#headerStrip.#narrowedBy.text',
  title: '#headerStrip.#title.text',
  count: '#headerStrip.#count.text',
  libraryName: '#headerStrip.#libraryName.text',
};

const narrowedByLetter = fieldIs('#headerStrip.#narrowedBy.text', (t) =>
  /^Filtered by: \S+$/.test(t ?? ''),
);

export const headerStrip = Object.freeze({
  inStrip: focusIn('#headerStrip'),
  sortChip: focusIn('#sortChip'),
  filterChip: focusIn('#filterChip'),
  filterChipShown: (predicate) => fieldIs('#headerStrip.#filterChip.visible', predicate),
  narrowedBy: (predicate) => fieldIs('#headerStrip.#narrowedBy.text', predicate),
  count: (predicate) => fieldIs('#headerStrip.#count.text', predicate),
  title: (predicate) => fieldIs('#headerStrip.#title.text', predicate),

  focusChip: (id) => focusLibraryChip(id),
  /** Sort by row `index` of the Sort chip's menu, then back to the grid. */
  applySort: (index) => applyLibrarySort(index),
  /** Pick `option` from the filter `category`, then back to the grid. English names. */
  applyFilter: (category, option) => applyLibraryFilter(category, option),
  /**
   * Pick the letter at `railIndex` of the rail (0 is "#", then A to Z) from the content, and wait
   * for the narrowed load. The strip says so at the press, before the load, which tells this load
   * from the last one.
   */
  async pickLetter(railIndex, label) {
    await libraryGrid.toLetterRail(`the letter rail (${label})`);
    await libraryGrid.railTo(railIndex, `letter ${railIndex} of the rail (${label})`);
    await press(Key.Ok, {
      causes: narrowedByLetter,
      label: `the strip saying a letter narrows the tab (${label})`,
      timeout: 10000,
    });
    await libraryGrid.settled({ label: `narrowed to a letter (${label})` });
  },
  /** Pick the rail's first letter ("A"), for a case that needs a letter in force and no match. */
  pickFirstLetter: (label) => headerStrip.pickLetter(1, label),

  /** The text of one strip field: `sort`, `filter`, `narrowedBy`, `title`, `count` or `libraryName`. */
  async text(id) {
    const keyPath = TEXT[id];
    // eslint-disable-next-line no-restricted-syntax -- a fail-fast that names its cause: nothing was read
    if (!keyPath) throw new TypeError(`headerStrip.text(): unknown field ${String(id)}`);
    return (await read({ text: keyPath })).text;
  },
  /** Which chips show, and whether the library's name does. */
  shown: () =>
    read({
      sort: '#headerStrip.#sortChip.visible',
      filter: '#headerStrip.#filterChip.visible',
      libraryName: '#headerStrip.#libraryName.visible',
    }),
  /** Each chip's visibility, drawn border and resting border, in one batch. */
  chips: () =>
    read({
      sortShown: '#headerStrip.#sortChip.visible',
      sortDrawn: '#headerStrip.#sortChip.#buttonBorder.blendColor',
      sortRest: '#headerStrip.#sortChip.border',
      filterShown: '#headerStrip.#filterChip.visible',
      filterDrawn: '#headerStrip.#filterChip.#buttonBorder.blendColor',
      filterRest: '#headerStrip.#filterChip.border',
    }),
  /** The scene rectangles of the strip and what sits in it, in one batch. */
  rects: () =>
    read({
      strip: '#headerStrip.sceneBoundingRect()',
      name: '#headerStrip.#libraryName.sceneBoundingRect()',
      sort: '#headerStrip.#sortChip.sceneBoundingRect()',
      filter: '#headerStrip.#filterChip.sceneBoundingRect()',
      count: '#headerStrip.#count.sceneBoundingRect()',
    }),
});
