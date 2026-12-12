/**
 * The overhang's tab bar on a library: the tabs a library declares, drawn selected and in force.
 * Selecting a tab walks Up into the bar from the content's top, along it and presses OK, so call
 * `select()` from a freshly opened or loaded grid. It returns once the screen shows the tab, not
 * once the tab's load or focus has settled: a spec asserts those, since where focus goes at the
 * press is part of what a tab press does.
 */
import { odc } from 'roku-test-automation';
import { overhangSelectedTab, overhangTabIds, selectLibraryTab } from '../nav.js';
import { press, waitFocused } from '../steps.js';
import { fieldIs, focusOn, Key, read } from '../verbs.js';

const inBar = focusOn('JRTabBar');
const isInBar = (focus) => focus?.node?.subtype === 'JRTabBar';

export const libraryTabs = Object.freeze({
  inBar,
  /** The ids of the tabs the overhang shows, in order; `[]` when it shows a title instead. */
  ids: () => overhangTabIds(),
  /** The screen's tab and view, and the tab the overhang draws selected. */
  async state() {
    const { selectedTabId, currentView } = await read({
      selectedTabId: 'selectedTabId',
      currentView: 'currentView',
    });
    return { selectedTabId, currentView, drawn: await overhangSelectedTab() };
  },
  /** The screen's tab in force (`selectedTabId`, which holds until the next tab press). */
  selected: (predicate) => fieldIs('selectedTabId', predicate),
  select: (tabId) => selectLibraryTab(tabId),
  /**
   * Up until focus is in the tab bar, only while focus is readable and not already there. It
   * is for a screen with nothing to focus in its content, or one whose Up must not wrap.
   */
  focusBar: (label) =>
    waitFocused(isInBar, {
      timeout: 8000,
      interval: 400,
      action: async () => {
        const focus = await odc.getFocusedNode({ includeNode: true }).catch(() => null);
        if (focus?.node && !isInBar(focus)) await press(Key.Up);
      },
      label,
    }),
});
