/**
 * The item details screen. A spec arrives by pressing OK on a grid tile. Readiness is the
 * screen's `itemDetails` entry in the readiness ledger (ADR 0068), read by `waitSettled()`
 * once the title is in. The image paint sleep stays in `nav.js`, for captures.
 */
import { waitSettled } from '../steps.js';
import { fieldIs, focusIn, nonEmpty, see } from '../verbs.js';

const buttons = focusIn('#buttons');
const title = fieldIs('#videoTitle.text', nonEmpty);

export const itemDetails = Object.freeze({
  buttons,
  title,
  async settled({ after, label } = {}) {
    await see(title, { timeout: 20000 });
    return waitSettled({
      component: 'itemDetails',
      after,
      label: label ?? 'the item details settled',
    });
  },
});
