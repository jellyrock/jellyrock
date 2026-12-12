/**
 * The overhang's icon row (the gear, search, the user menu), above a screen's content. A spec
 * walks to an icon with `toIcon()` from the content below it, and reads which icon holds focus
 * with `onIcon()`. Readiness is the focus itself: there is no ledger for the row.
 */
import { odc } from 'roku-test-automation';
import { openSettingsFromGear } from '../nav.js';
import { enterOverhangRow, waitFocused, walkOverhangRowTo } from '../steps.js';

const readFocus = () => odc.getFocusedNode({ includeNode: true }).catch(() => null);

export const overhang = Object.freeze({
  /** Focus is on the overhang icon with id `id`. */
  onIcon(id) {
    const label = `focus on the ${id}`;
    const isIcon = (f) => f?.node?.id === id;
    return Object.freeze({
      label,
      met: async () => isIcon(await readFocus()),
      wait: (opts = {}) => waitFocused(isIcon, { ...opts, label: opts.label ?? label }),
    });
  },
  /**
   * From a screen's content (`label` names it): Up into the overhang row, then along it to the
   * icon `id`. `walkLabel` names the walk in its timeout.
   */
  async toIcon(id, label, { walkLabel = `the ${id} on ${label}` } = {}) {
    await enterOverhangRow(label);
    await walkOverhangRowTo(id, { label: walkLabel });
  },
  /** From the gear: open Settings, through the page menu when the screen has one. */
  openSettings: ({ pageMenu } = {}) => openSettingsFromGear({ pageMenu }),
});
