/**
 * The Search screen. It opens from the overhang's search icon with an overlay over the results:
 * the keyboard `#kbd`, the suggestion column `#suggestions` (recent searches or live hints) and,
 * under it, the result rows `#searchSelect`. `openKeyboard()` arrives; readiness is
 * `waitSettled` on `searchScreen` where a spec needs the screen's own signal.
 *
 * Typing goes through `typeQuery`, which confirms the field's `query` shows the new text. A
 * submit leaves the overlay for the results with Down, and a failed one moves focus on to Try
 * again.
 */
import { odc } from 'roku-test-automation';
import { RTA_CONFIG } from '../../config.js';
import {
  openSearchKeyboard,
  SKELETON_TYPE,
  submitSearchFromKeyboard,
  waitSearchResults,
} from '../nav.js';
import {
  getActiveVal,
  getActiveVals,
  press as sendKey,
  waitFocused,
  waitFor,
  walkFocusUntil,
} from '../steps.js';
import { fieldFrom, fieldIs, focusIn, Key, see, type } from '../verbs.js';

export { SKELETON_TYPE };

// The keyboard's top row by keyFocused (searchKeyboardRows.rows): Space, A to G, Backspace, Clear.
const TOP_ROW = [' ', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'backspace', 'clear'];
const TOP_LEFT = ' ';

const readFocus = () => odc.getFocusedNode({ includeNode: true }).catch(() => null);

/**
 * Focus is on the node with id `id`. `arrived` is the same test as a predicate over the focus
 * read, for a walk that presses until focus gets there.
 */
function focusOnId(id, label) {
  const arrived = (f) => f?.node?.id === id;
  return Object.freeze({
    label,
    arrived,
    met: async () => arrived(await readFocus()),
    wait: (opts = {}) => waitFocused(arrived, { ...opts, label: opts.label ?? label }),
  });
}

/** Focus is on the node whose `text` is `text`: a dialog button, by the label read off the screen. */
function focusOnText(text, label) {
  const arrived = (f) => f?.node?.text === text;
  return Object.freeze({
    label,
    arrived,
    met: async () => arrived(await readFocus()),
    wait: (opts = {}) => waitFocused(arrived, { ...opts, label: opts.label ?? label }),
  });
}

const keyboard = focusIn('#kbd');
const results = focusOnId('searchSelect', 'focus on the results');

const suggestions = Object.freeze({
  ...focusOnId('list', 'focus on the suggestion list'),
  /** The text of suggestion `index`, read once. */
  async description(index) {
    return getActiveVal(`#suggestions.#list.content.${index}.description`);
  },
});

/** The typed query's hints wait: the first suggestion has changed from `recentFirst`. */
const hintsInPlaceOf = (recentFirst) =>
  fieldIs(
    '#suggestions.#list.content.0.description',
    (v) => typeof v === 'string' && v !== '' && v !== recentFirst,
  );

const typeQuery = (text) => type(text, { into: keyboard, shows: 'query' });

export const search = Object.freeze({
  // Conditions
  open: fieldIs('subtype()', (value) => value === 'SearchScreen'),
  keyboard,
  suggestions,
  results,
  clearHistory: focusOnId('clearButton', 'focus on Clear History'),
  retry: focusOnId('searchRetryButton', 'focus on Try again'),
  /** The search screen is the active view and its overlay is closed: the results hold the screen. */
  collapsed: fieldFrom(
    'subtype() and isExpanded',
    ([view, expanded]) => view === 'SearchScreen' && expanded === false,
    () => getActiveVals(['subtype()', 'isExpanded']),
  ),
  /** The first tile is a real item, not a skeleton: some answer has arrived. */
  resultsShown: fieldIs(
    '#searchSelect.content.0.0.type',
    (v) => typeof v === 'string' && v !== SKELETON_TYPE,
  ),
  /** The failed-search state is showing (`true`) or gone (`false`). */
  failed: (shown) => fieldIs('#searchFailed.visible', (v) => v === shown),
  helpText: (predicate) => fieldIs('#SearchHelpText.text', predicate),
  helpVisible: (shown) => fieldIs('#SearchHelpText.visible', (v) => v === shown),
  suggestionFocused: (index) => fieldIs('#suggestions.#list.itemFocused', (v) => v === index),
  keyFocused: (key) => fieldIs('#kbd.keyGrid.keyFocused', (v) => v === key),
  suggestionCount: (predicate) => fieldIs('#suggestions.#list.content.getChildCount()', predicate),
  counter: (predicate) => fieldIs('#suggestions.#counter.text', predicate),

  /**
   * Focus is on the confirm-dialog button labeled `text`. Read the label off the dialog first
   * and check it was read: an unread label is `undefined`, which any node without text equals.
   */
  dialogButton: (text) => focusOnText(text, `focus on the "${text}" button`),

  // Constants
  skeletonType: SKELETON_TYPE,

  // Actions
  /** From Home: the search icon, OK, then wait for the keyboard to hold focus. */
  openKeyboard: () => openSearchKeyboard(),
  /** Type `text` into the keyboard and confirm the query shows the old text plus `text`. */
  typeQuery,
  /**
   * Type the query and wait until its hints, not the recent searches, fill the column. Typing
   * switches the header to Suggestions at once, but the recent rows stay until the hints arrive
   * and replace them, so "the list has rows" is true too early: wait for the first row to change
   * from the recent list's first row.
   */
  async typeForHints(query = RTA_CONFIG.searchQuery) {
    const recentFirst = await getActiveVal('#suggestions.#list.content.0.description');
    await typeQuery(query);
    await see(hintsInPlaceOf(recentFirst), {
      timeout: 20000,
      interval: 250,
      label: `hints for "${query}" in place of the recent searches`,
    });
  },
  /** Wait for a search's results and return how many rows they fill. */
  waitResults: ({ label, timeout } = {}) => waitSearchResults({ label, timeout }),
  /**
   * Submit what is typed: Down off the keyboard, until focus is where `arrived` says (the
   * result rows by default).
   */
  submit: ({ arrived, label } = {}) => submitSearchFromKeyboard({ arrived, label }),
  /** Left from the keyboard's left edge, where focus starts (Q), into the suggestion column. */
  toSuggestions: () =>
    waitFocused(suggestions.arrived, {
      timeout: 8000,
      interval: 350,
      action: walkFocusUntil(Key.Left, suggestions.arrived),
      label: 'the suggestion list',
    }),
  /**
   * Down from inside the overlay until `condition` (one of this screen's focus conditions)
   * holds. The walk starts inside the overlay, never on the overhang.
   */
  downTo: (condition, { timeout, label }) =>
    waitFocused(condition.arrived, {
      timeout,
      interval: 350,
      action: walkFocusUntil(Key.Down, condition.arrived),
      label,
    }),
  /**
   * With the suggestion column empty, the horizontal loop is the keyboard alone: walk to Space,
   * the top row's left edge.
   */
  toSpace: () =>
    waitFor('#kbd.keyGrid.keyFocused', (v) => v === TOP_LEFT, {
      read: getActiveVal,
      timeout: 15000,
      interval: 350,
      // Off the top row, Up; on it, Left until Space. A key read that lags a press costs one
      // extra press at most: Left past Space wraps to Clear on this empty column and walks on.
      action: async () => {
        const key = await getActiveVal('#kbd.keyGrid.keyFocused');
        if (typeof key !== 'string' || key === TOP_LEFT) return;
        await sendKey(TOP_ROW.includes(key) ? Key.Left : Key.Up);
      },
      label: "Space, the top row's left edge",
    }),

  // Reads
  /** Every result row's title and tile count, in one batch, for the `rowCount` rows. */
  async rows(rowCount) {
    const keyPaths = [];
    for (let i = 0; i < rowCount; i++)
      keyPaths.push(
        `#searchSelect.content.${i}.title`,
        `#searchSelect.content.${i}.getChildCount()`,
      );
    const values = await getActiveVals(keyPaths);
    return Array.from({ length: rowCount }, (_, i) => ({
      title: values[2 * i],
      count: values[2 * i + 1],
    }));
  },
  /** The title of each tile in row `rowIndex`, in one batch after its count. */
  async rowTitles(rowIndex) {
    const count = await getActiveVal(`#searchSelect.content.${rowIndex}.getChildCount()`);
    if (!(count > 0)) return [];
    return getActiveVals(
      Array.from({ length: count }, (_, j) => `#searchSelect.content.${rowIndex}.${j}.title`),
    );
  },
  /** How many suggestions the column holds. */
  suggestionTotal: () => getActiveVal('#suggestions.#list.content.getChildCount()'),
  /** Which suggestion the column has focused. */
  suggestionIndex: () => getActiveVal('#suggestions.#list.itemFocused'),
  /** The column's section label ("Suggestions", or empty). */
  sectionLabel: () => getActiveVal('#suggestions.#sectionLabel.text'),
  /** The text of the query the screen holds. */
  query: () => getActiveVal('query'),
  /** Whether the overlay (keyboard and suggestions) is open. */
  isExpanded: () => getActiveVal('isExpanded'),
  /** Whether the failed-search state is showing now, read once. */
  failedShown: () => getActiveVal('#searchFailed.visible'),
  /** The text under the failed-search state. */
  failureText: () => getActiveVal('#searchFailedText.text'),
  /** The count line over the results ("0 results", or empty for no query). */
  resultCount: () => getActiveVal('#resultCount.text'),
  /** The result rows' count. */
  rowTotal: () => getActiveVal('#searchSelect.content.getChildCount()'),
  /** The type of the first tile of the first row: `SKELETON_TYPE` until an answer lands. */
  firstTileType: () => getActiveVal('#searchSelect.content.0.0.type'),
});
