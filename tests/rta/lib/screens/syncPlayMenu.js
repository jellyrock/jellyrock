import { odc } from 'roku-test-automation';
import { focusOverhangIcon } from '../nav.js';
import { getActiveVal, getVal, press as sendKey, scrollFocus } from '../steps.js';
import { fieldIs, focusId, focusIn, focusText, Key, press, read, see } from '../verbs.js';
import { overlayDialog } from './overlayDialog.js';

const listFetchOpen = fieldIs(
  '#appWaitHost.openWaits',
  (waits) => waits && Object.keys(waits).length >= 1,
  { from: 'scene' },
);
const iconFocused = focusId('syncplayIcon', { label: 'focus on the SyncPlay icon' });
// A strict read: a failed one throws, where a condition reads it as no focus.
const focused = () => odc.getFocusedNode({ includeNode: true });

export const syncPlayMenu = Object.freeze({
  async focusIcon() {
    if (!(await iconFocused.met())) await focusOverhangIcon('syncplayIcon');
  },
  iconFocused,
  focusedNodeId: async () => (await focused())?.node?.id,
  iconField: (field) => getVal(`#overhang.#cluster.#syncplayIcon.${field}`),
  keyboardName: () => getVal('dialog.text'),
  title: () => getVal('#jrDialog.title'),
  openWaits: () => getVal('#appWaitHost.openWaits'),
  screenOpacity: () => getActiveVal('opacity'),
  overhangOpacity: () => getVal('#overhang.opacity'),
  toastMessage: () => getVal('#toast.message'),
  // Read once the toast is drawn (`#toastContainer.opacity` at 1): its box is laid out by then.
  toastIsCut: () => getVal('#toastMessage.isTextEllipsized'),
  spinnerVisible: () => getVal('#spinner.visible'),
  cancelCatchUp: () => sendKey(Key.Back),
  async resumeWithGroup() {
    const pressedAt = Date.now();
    await sendKey(Key.Ok);
    await see(overlayDialog.closed, { label: 'resume menu closed', timeout: 10000 });
    return pressedAt;
  },
  async focusPlayForEveryone() {
    const confirmLabel = await getVal('#jrDialog.#buttonRow.1.text');
    await press(Key.Right, {
      causes: focusText(confirmLabel, {
        within: 'jrDialog',
        label: 'focus on Play for Everyone',
      }),
    });
  },
  open: () => press(Key.Ok, { causes: overlayDialog.open, timeout: 20000 }),
  async focusRow(index, label, { timeout = 10000 } = {}) {
    await see(focusIn('#optionList'), { timeout: 8000, label: `the list for ${label}` });
    await scrollFocus({
      keyPath: '#optionList.itemFocused',
      target: index,
      forwardKey: Key.Down,
      backKey: Key.Up,
      within: '#optionList',
      stepped: true,
      timeout,
      label,
    });
  },

  openWithTwoPresses: () =>
    press(Key.Ok, {
      times: 2,
      causes: listFetchOpen,
      timeout: 5000,
      label: 'the list fetch holds a wait',
    }),

  async rows(count, label) {
    await see(
      fieldIs('#optionList.content.getChildCount()', (n) => n === count, { from: 'scene' }),
      {
        label: `${label}: ${count} row(s) in the SyncPlay menu`,
        timeout: 20000,
      },
    );
    const titles = Array.from(
      { length: count },
      (_, index) => `#optionList.content.${index}.title`,
    );
    const rows = await read(titles, {
      from: 'scene',
    });
    return titles.map((_, index) => rows[index]);
  },
});
