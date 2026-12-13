/**
 * A library's grid, its letter rail and its genre rows. A spec arrives with `arrive()`, which
 * navigates Home to the library of a collection type and lands focus on a tile. The grid has no
 * readiness ledger, so readiness is its own `loadState`, read by `waitGridLoaded()`.
 *
 * The conditions that take a predicate read a field of the active view: `itemFocused` keeps
 * its last value while the grid is not focused, so gate on `focused` first.
 * The one-shot reads (`state()`, `ids()` and the rest) take one batch each.
 */
import { odc } from 'roku-test-automation';
import { invalidateLaunch } from '../launch.js';
import {
  focusGridTile,
  navLibraryByType,
  openLibraryByType,
  pressGridTile,
  waitGridLoaded,
} from '../nav.js';
import {
  getActiveVal,
  getVal,
  getVals,
  press as sendKey,
  resendUntilFocusInside,
  scrollFocus,
  waitCellsQuiet,
  waitFocusInside,
} from '../steps.js';
import { fieldIs, focusIn, Key, read } from '../verbs.js';

export const libraryGrid = Object.freeze({
  arrive: ({ collectionType, libraryId }) => navLibraryByType(collectionType, libraryId),
  /** From Home, press OK on the library's tile. Returns once the key is sent, not loaded. */
  open: (collectionType, libraryId) => openLibraryByType(collectionType, libraryId),
  settled: ({ label } = {}) => waitGridLoaded(label ?? 'library grid loaded'),
  /** A library is the active screen (its tab may still be loading; `settled()` waits for that). */
  shown: fieldIs('subtype()', (v) => v === 'BaseGridView'),
  focused: focusIn('#itemGrid'),
  /** Focus is on the failure state's Try again. */
  retry: focusIn('#retryButton'),
  genreRows: focusIn('#genreList'),
  letterRail: focusIn('#alphaMenu'),
  itemFocused: (predicate) => fieldIs('#itemGrid.itemFocused', predicate),
  loadState: (predicate) => fieldIs('loadState', predicate),
  /** The "Loading more" note at the grid's foot shows (`true`) or is hidden (`false`). */
  loadingMore: (predicate) => fieldIs('#loadingMore.isShown', predicate),
  /** The layout's presentation panel shows (`true`) or is gone (`false`). */
  presentation: (predicate) => fieldIs('#presentationInfo.visible', predicate),
  parent: (predicate) => fieldIs('parentItem.id', predicate),
  childCount: (predicate) => fieldIs('#itemGrid.content.getChildCount()', predicate),
  /** How many rows the Genres tab holds. */
  genreChildren: (predicate) => fieldIs('#genreList.content.getChildCount()', predicate),

  /** Walk to tile `index` of the open grid. */
  focusTile: (index) => focusGridTile(index),
  /**
   * Burst-walk the grid's focus index to `index`, a whole number of `stride` presses of Down
   * away (the column count, for a walk down a column), with no stepping. `backKey` steps back
   * over an overshoot, and `timeout` is the walk's budget.
   */
  scrollTo: (index, { stride = 1, label, timeout, backKey } = {}) =>
    scrollFocus({
      keyPath: '#itemGrid.itemFocused',
      target: index,
      forwardKey: Key.Down,
      stride,
      label,
      timeout,
      backKey,
    }),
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
  /**
   * Walk the Genres tab's row list to row `row`. `timeout` is the walk's budget. `from: 'scene'`
   * reads the index from the scene, as a walk that never named a reader did.
   */
  genreRowTo: (row, label, { timeout, from = 'active' } = {}) =>
    scrollFocus({
      keyPath: '#genreList.rowItemFocused',
      target: row,
      forwardKey: Key.Down,
      backKey: Key.Up,
      select: (v) => (Array.isArray(v) ? v[0] : undefined),
      read: from === 'scene' ? getVal : getActiveVal,
      label,
      timeout,
    }),

  /**
   * Close the open library through the router's own close call, so it stays the active view with
   * its `onDestroy` run and no navigation in flight: the state a Back leaves for a turn, with no
   * race to land in it. Nothing a viewer does leaves the app here, so the relaunch is marked.
   */
  async closeInPlace() {
    invalidateLaunch('the test closes the library while it is still active');
    await odc.callFunc({
      base: 'global',
      keyPath: 'activeRoutedView',
      funcName: 'beforeViewClose',
    });
  },
  /**
   * Back, then three Options with no wait between: the Options reach the scene in the gap where
   * the library is torn down and Home is not yet the active view. The keys go unconfirmed on
   * purpose, since a wait between them would close the gap the case races.
   */
  async backThenOptionsInTheGap() {
    await sendKey(Key.Back);
    await sendKey(Key.Option);
    await sendKey(Key.Option);
    await sendKey(Key.Option);
  },

  /** The grid's column count and cell size, in one batch. */
  async shape() {
    const { columns, itemSize } = await read({
      columns: '#itemGrid.numColumns',
      itemSize: '#itemGrid.itemSize',
    });
    return { columns, itemSize };
  },
  /**
   * Each grid cell's title, as drawn. `#itemGrid.<n>` is the grid's nth rendered cell, not its
   * nth item, so the cells come back in no particular order; a cell with no text (a loading
   * cell, or one not bound) is left out.
   */
  async cellTitles() {
    const cells = 24;
    const paths = [];
    for (let i = 0; i < cells; i++)
      paths.push(`#itemGrid.${i}.#itemText.text`, `#itemGrid.${i}.#itemText.visible`);
    const values = await getVals(paths);
    const titles = [];
    for (let i = 0; i < cells; i++) {
      const text = values[2 * i];
      if (typeof text === 'string' && text !== '')
        titles.push({ text, visible: values[2 * i + 1] });
    }
    return titles;
  },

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
  /**
   * Wait for the grid's cell-load counters to stop moving (`waitCellsQuiet` in `steps.js`).
   * Returns `{ quiet, instrumented, resolved, counts, waitedMs }`; a build without
   * `perfTiming` reports `instrumented: false` at once.
   */
  cellsQuiet: ({ quietMs, timeout } = {}) => waitCellsQuiet('#itemGrid', { quietMs, timeout }),
  /** The grid's cell-load binds and appearances and its item count, in one batch. */
  cellLoad: () =>
    read({
      binds: '#itemGrid.content.cellLoadBinds',
      appearances: '#itemGrid.content.cellLoadAppearances',
      items: '#itemGrid.content.getChildCount()',
    }),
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
  /** Whether the failure state shows, and whether the empty label does, in one batch. */
  failure: () => read({ shown: '#loadFailed.visible', emptyShown: '#emptyText.visible' }),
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
});
