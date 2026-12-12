import { odc } from 'roku-test-automation';
import { waitDialogClosed, waitFocused } from '../steps.js';
import { fieldIs, read } from '../verbs.js';

const closedLabel = 'the overlay dialog closed';

const readFocus = () => odc.getFocusedNode({ includeNode: true }).catch(() => null);

export const overlayDialog = Object.freeze({
  open: fieldIs('#jrDialog.id', (value) => value === 'jrDialog', { from: 'scene' }),
  closed: Object.freeze({
    label: closedLabel,
    async met() {
      const { id } = await read({ id: '#jrDialog.id' }, { from: 'scene' });
      return id === undefined;
    },
    wait: (opts = {}) => waitDialogClosed(opts.label ?? closedLabel, opts),
  }),
  /** The report's sections reached the dialog. */
  report: fieldIs('#jrDialog.sections', (v) => Array.isArray(v) && v.length > 0, {
    from: 'scene',
  }),
  /** Focus is on the dialog's child `childId`, by its whole keyPath. */
  focusOn(childId) {
    const label = `focus on #jrDialog.#${childId}`;
    const arrived = (focus) => focus?.keyPath === `#jrDialog.#${childId}`;
    return Object.freeze({
      label,
      met: async () => arrived(await readFocus()),
      wait: (opts = {}) => waitFocused(arrived, { ...opts, label: opts.label ?? label }),
    });
  },
  /** The report's body has scrolled down. */
  bodyScrolled: fieldIs(
    '#jrDialog.#scrollContent.translation',
    (t) => Array.isArray(t) && t[1] < 0,
    { from: 'scene' },
  ),
  /** The OK button's ring is `color`. */
  okRingIs: (color) =>
    fieldIs('#jrDialog.#okButton.#buttonBorder.blendColor', (c) => c === color, {
      from: 'scene',
    }),
});
