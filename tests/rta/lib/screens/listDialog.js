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
});
