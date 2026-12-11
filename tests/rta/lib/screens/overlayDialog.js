import { waitDialogClosed } from '../steps.js';
import { fieldIs, read } from '../verbs.js';

const closedLabel = 'the overlay dialog closed';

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
});
