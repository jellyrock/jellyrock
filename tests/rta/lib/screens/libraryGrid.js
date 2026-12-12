/**
 * A library's grid, its letter rail and its genre rows. A spec arrives with `arrive()`, which
 * navigates Home to the library of a collection type and lands focus on a tile. The grid has no
 * readiness ledger, so readiness is its own `loadState`, read by `waitGridLoaded()`.
 *
 * The conditions that take a predicate read a field of the active view: `itemFocused` keeps
 * its last value while the grid is not focused, so gate on `focused` first.
 * The one-shot reads (`state()`, `ids()` and the rest) take one batch each.
 */
import { focusGridTile, navLibraryByType, pressGridTile, waitGridLoaded } from '../nav.js';
import { getActiveVal, resendUntilFocusInside, scrollFocus, waitFocusInside } from '../steps.js';
import { fieldIs, focusIn, Key, read } from '../verbs.js';

export const libraryGrid = Object.freeze({
  arrive: ({ collectionType, libraryId }) => navLibraryByType(collectionType, libraryId),
  settled: ({ label } = {}) => waitGridLoaded(label ?? 'library grid loaded'),
  focused: focusIn('#itemGrid'),
  genreRows: focusIn('#genreList'),
  letterRail: focusIn('#alphaMenu'),
  guide: focusIn('#scheduleGrid'),
  itemFocused: (predicate) => fieldIs('#itemGrid.itemFocused', predicate),
  loadState: (predicate) => fieldIs('loadState', predicate),
  parent: (predicate) => fieldIs('parentItem.id', predicate),
  childCount: (predicate) => fieldIs('#itemGrid.content.getChildCount()', predicate),
  /** How many rows the Genres tab holds. */
  genreChildren: (predicate) => fieldIs('#genreList.content.getChildCount()', predicate),
  /** How many channels the TV guide holds. */
  guideChannels: (predicate) => fieldIs('#scheduleGrid.content.getChildCount()', predicate),

  /** Walk to tile `index` of the open grid. */
  focusTile: (index) => focusGridTile(index),
  /** Walk to tile `index` and press OK. Returns once the key is sent. */
  pressTile: (index) => pressGridTile(index),

  /** Left from the content to the letter rail, re-sent while focus has not arrived. */
  toLetterRail: (label) =>
    waitFocusInside('#alphaMenu', {
      label,
      timeout: 10000,
      action: resendUntilFocusInside(Key.Left, '#alphaMenu'),
    }),
  /** From the letter rail, `key` into `container` (`#itemGrid` or `#genreList`), re-sent. */
  toContent: (key, container, label) =>
    waitFocusInside(container, {
      label,
      timeout: 10000,
      action: resendUntilFocusInside(key, container),
    }),
  /** Walk the letter rail to `index` (0 is "#", then A to Z), one key in flight at a time. */
  railTo: (index, label) =>
    scrollFocus({
      keyPath: '#alphaMenu.itemFocused',
      target: index,
      forwardKey: Key.Down,
      backKey: Key.Up,
      read: getActiveVal,
      stepped: true,
      within: '#alphaMenu',
      label,
    }),
  /** Walk the Genres tab's row list to row `row`. */
  genreRowTo: (row, label) =>
    scrollFocus({
      keyPath: '#genreList.rowItemFocused',
      target: row,
      forwardKey: Key.Down,
      backKey: Key.Up,
      select: (v) => (Array.isArray(v) ? v[0] : undefined),
      read: getActiveVal,
      label,
    }),

  /** The grid's load state, tile count, column count and tile shape, in one batch. */
  state: () =>
    read({
      loadState: 'loadState',
      count: '#itemGrid.content.getChildCount()',
      columns: '#itemGrid.numColumns',
      shape: 'gridShape',
    }),
  /** The focused tile's index, and the title of the tile at index 0. */
  focusedTile: () => read({ index: '#itemGrid.itemFocused', title: '#itemGrid.content.0.title' }),
  /** The item ids in the open grid, in order, as the app holds them (lowercase, no dashes). */
  async ids() {
    const { count } = await read({ count: '#itemGrid.content.getChildCount()' });
    if (typeof count !== 'number') {
      // eslint-disable-next-line no-restricted-syntax -- a fail-fast that names its cause: the grid did not say how many tiles it holds
      throw new TypeError(`the grid reported how many tiles it holds as ${String(count)}`);
    }
    if (count === 0) return [];
    const fields = Object.fromEntries(
      Array.from({ length: count }, (_, i) => [`id${i}`, `#itemGrid.content.${i}.id`]),
    );
    const found = await read(fields);
    return Object.keys(fields).map((name) => String(found[name]).replace(/-/g, '').toLowerCase());
  },
  /** The empty-state label: whether it shows and what it says. */
  empty: () => read({ visible: '#emptyText.visible', text: '#emptyText.text' }),
  /** The grid's and the genre rows' opacity: a music Genres tab draws its genres in the grid. */
  opacities: () => read({ grid: '#itemGrid.opacity', genres: '#genreList.opacity' }),
  /** The screen's parent item (a folder or the library) and the tabs it declares. */
  folder: () => read({ id: 'parentItem.id', title: 'parentItem.title', tabs: 'overhangTabs' }),
  /** The Genres tab's row titles, in order. */
  async genreRowTitles() {
    const { count } = await read({ count: '#genreList.content.getChildCount()' });
    if (typeof count !== 'number' || count < 1) return [];
    const fields = Object.fromEntries(
      Array.from({ length: count }, (_, r) => [`r${r}`, `#genreList.content.${r}.title`]),
    );
    const found = await read(fields);
    return Object.keys(fields).map((name) => found[name]);
  },
  /** The first cell of a genre row: its title and its node type. */
  genreTile: (row) =>
    read({ title: `#genreList.content.${row}.0.title`, type: `#genreList.content.${row}.0.type` }),
  /** The row the TV guide has focused. */
  guideChannel: () => read({ channel: '#scheduleGrid.channelFocused' }),
});
