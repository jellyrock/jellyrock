/**
 * The list dialog `JRScene` shows over a screen: the Sort and Filter menus, a checklist and the
 * page menu. Its rows are `#optionList.content.<n>`, read from the scene. A row's text and tick
 * are written when the list opens (`JRListDialog.onItemsChanged`), and a tick flips on OK. A
 * dialog's close is `overlayDialog.closed`.
 */
import { listDialogRows, waitPageMenu } from '../nav.js';
import { getVal, scrollFocus, waitFocusInside } from '../steps.js';
import { fieldIs, focusIn, Key, read } from '../verbs.js';

const open = focusIn('#optionList');
const pageMenuLabel = 'the page menu';

export const listDialog = Object.freeze({
  open,
  firstRow: (predicate) => fieldIs('#optionList.content.0.title', predicate, { from: 'scene' }),
  firstRowChecked: (predicate) =>
    fieldIs('#optionList.content.0.isChecked', predicate, { from: 'scene' }),
  /** The gear's page menu is up: its rows are built and focus is on its list. */
  pageMenu: Object.freeze({
    label: pageMenuLabel,
    async met() {
      const { count } = await read(
        { count: '#optionList.content.getChildCount()' },
        { from: 'scene' },
      );
      return typeof count === 'number' && count > 1 && (await open.met());
    },
    wait: (opts = {}) => waitPageMenu(opts.label ?? pageMenuLabel),
  }),

  /** The focused row satisfies `predicate`. */
  focused: (predicate) => fieldIs('#optionList.itemFocused', predicate, { from: 'scene' }),
  /** Whether row `index` is the one in force, read once. */
  async rowSelected(index) {
    const { selected } = await read(
      { selected: `#optionList.content.${index}.isSelected` },
      { from: 'scene' },
    );
    return selected;
  },
  /**
   * The icon of each of the first `count` rows, in one batch, as the app wrote it: `$$RES$$` stays
   * in the path, so compare with `settings_menu_$$RES$$.png`, never a resolved file name.
   */
  async icons(count) {
    const fields = Object.fromEntries(
      Array.from({ length: count }, (_, i) => [`i${i}`, `#optionList.content.${i}.icon`]),
    );
    const found = await read(fields, { from: 'scene' });
    return Object.keys(fields).map((name) => found[name]);
  },
  /** The dialog's title. */
  async title() {
    const { title } = await read({ title: '#jrDialog.title' }, { from: 'scene' });
    return title;
  },

  /** The text of each row. */
  rows: () => listDialogRows(),
  /** The focused row, and whether the first row is the one in force. */
  state: () =>
    read(
      { focused: '#optionList.itemFocused', firstSelected: '#optionList.content.0.isSelected' },
      { from: 'scene' },
    ),
  /** The dialog panel's scene rectangle. */
  async panelRect() {
    const { rect } = await read(
      { rect: '#jrDialog.#chrome.#panelBackground.sceneBoundingRect()' },
      { from: 'scene' },
    );
    return rect;
  },
  /** Walk the list to row `index`, one key in flight at a time. */
  async focusRow(index, label) {
    await waitFocusInside('#optionList', { label: `the list for ${label}`, timeout: 8000 });
    await scrollFocus({
      keyPath: '#optionList.itemFocused',
      target: index,
      forwardKey: Key.Down,
      backKey: Key.Up,
      read: getVal,
      stepped: true,
      within: '#optionList',
      label,
    });
  },
  /**
   * Walk the list to row `index` with the plain burst walk: no stepping and no `within`, the
   * walk the page-menu Star case has always used.
   */
  async walkTo(index, label) {
    await scrollFocus({
      keyPath: '#optionList.itemFocused',
      target: index,
      forwardKey: Key.Down,
      backKey: Key.Up,
      label,
    });
  },
});
