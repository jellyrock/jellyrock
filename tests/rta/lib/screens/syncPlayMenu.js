import { odc } from 'roku-test-automation';
import { focusOverhangIcon } from '../nav.js';
import {
  focusIsInside,
  getActiveVal,
  getVal,
  press as sendKey,
  scrollFocus,
  waitFocused,
} from '../steps.js';
import { fieldIs, focusIn, Key, press, read, see } from '../verbs.js';
import { overlayDialog } from './overlayDialog.js';

const listFetchOpen = fieldIs(
  '#appWaitHost.openWaits',
  (waits) => waits && Object.keys(waits).length >= 1,
  { from: 'scene' },
);
const atIcon = (focus) => focus?.node?.id === 'syncplayIcon';
const focused = () => odc.getFocusedNode({ includeNode: true });

export const syncPlayMenu = Object.freeze({
  async focusIcon() {
    if (!atIcon(await focused())) await focusOverhangIcon('syncplayIcon');
  },
  iconFocused: Object.freeze({
    label: 'focus on the SyncPlay icon',
    met: async () => atIcon(await focused()),
    wait: (opts) => waitFocused(atIcon, opts),
  }),
  focusedNodeId: async () => (await focused())?.node?.id,
  iconField: (field) => getVal(`#overhang.#cluster.#syncplayIcon.${field}`),
  keyboardName: () => getVal('dialog.text'),
  title: () => getVal('#jrDialog.title'),
  openWaits: () => getVal('#appWaitHost.openWaits'),
  screenOpacity: () => getActiveVal('opacity'),
  overhangOpacity: () => getVal('#overhang.opacity'),
  toastMessage: () => getVal('#toast.message'),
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
    const onConfirm = (focus) =>
      typeof confirmLabel === 'string' &&
      confirmLabel.length > 0 &&
      focusIsInside(focus?.keyPath, 'jrDialog') &&
      focus?.node?.text === confirmLabel;
    await press(Key.Right, {
      causes: {
        label: 'focus on Play for Everyone',
        met: async () => onConfirm(await focused()),
        wait: (opts) => waitFocused(onConfirm, opts),
      },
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
