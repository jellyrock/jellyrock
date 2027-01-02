/**
 * The overhang's icon row (the gear, search, the user menu), above a screen's content. A spec
 * walks to an icon with `toIcon()` from the content below it, and reads which icon holds focus
 * with `onIcon()`. Readiness is the focus itself: there is no ledger for the row.
 *
 * `climbTo()` is for a screen that enters the row at a known element (Settings and Search at
 * the user menu, a screen with no tabs and no user menu at the first icon), where `toIcon()`
 * takes the row wherever the screen enters it and walks on. The fields of the row (the cluster,
 * the clock, the status, the user menu) are read from the scene.
 * The tab bar's conditions (a tab focused, every tab sized, the slide stopped) serve a spec that
 * drives the tab strip itself.
 */
import { odc } from 'roku-test-automation';
import { openSettingsFromGear, focusOverhangIcon, overhangSelectedTab } from '../nav.js';
import {
  enterOverhangRow,
  focusIsInOverhangRow,
  waitFocused,
  walkFocusUntil,
  walkOverhangRowTo,
} from '../steps.js';
import { fieldIs, focusId, Key, press, read } from '../verbs.js';

/** Focus is on the overhang icon with id `id`. */
const onIcon = (id) => focusId(id, { label: `focus on the ${id}` });

export const overhang = Object.freeze({
  onIcon,
  /** Focus is on an element of the row (an icon, the tab bar or the user menu), wherever the screen enters it. */
  inRow: Object.freeze({
    label: 'focus on the overhang row',
    met: async () =>
      focusIsInOverhangRow(await odc.getFocusedNode({ includeNode: true }).catch(() => null)),
    wait: (opts = {}) =>
      waitFocused(focusIsInOverhangRow, {
        ...opts,
        label: opts.label ?? 'focus on the overhang row',
      }),
  }),
  // Conditions
  /** The overhang's `isClockVisible` (the screen's choice ANDed with the user's Hide clock setting) is `wanted`. */
  clockWanted: (wanted) =>
    fieldIs('#overhang.isClockVisible', (v) => v === wanted, { from: 'scene' }),
  /**
   * Tab `index` of the tab bar holds focus. `JRTabBar.updateFocusedTabVisuals` assigns
   * `isFocused` directly, and it holds until the next key.
   */
  tabFocused: (index) =>
    // eslint-disable-next-line jellyrock-rta/wait-justified -- DYN: the tab's index is a run-time value. `isFocused` is assigned directly by JRTabBar.updateFocusedTabVisuals and holds until the next key, so a poll cannot miss it.
    fieldIs(`#overhang.#tabContainer.${index}.isFocused`, (v) => v === true, {
      from: 'scene',
    }),
  /** Every tab in the tab bar has sized: a tab sizes once it reports `renderTracking` "full". */
  tabsSized: fieldIs('#overhang.#tabBar.isReady', (v) => v === true, { from: 'scene' }),
  /** The tab strip's slide animation is stopped. */
  slideStopped: fieldIs('#overhang.#scrollAnimation.state', (v) => v === 'stopped', {
    from: 'scene',
  }),
  /** The row's status text (the submitted query on Search) satisfies `predicate`. */
  status: (predicate) => fieldIs('#overhang.#status.text', predicate, { from: 'scene' }),
  /** The user menu shows (`true`) or is gone (`false`). */
  userMenuShown: (shown) =>
    fieldIs('#overhang.#userDropdown.visible', (v) => v === shown, { from: 'scene' }),
  /** The user menu is open. */
  userMenuOpen: fieldIs('#overhang.#userDropdown.#menuContainer.visible', (v) => v === true, {
    from: 'scene',
  }),
  /** The user menu's text satisfies `predicate`. */
  userMenuText: (predicate) =>
    fieldIs('#overhang.#userDropdown.triggerText', predicate, { from: 'scene' }),
  /** The user menu's drawn width satisfies `predicate`. */
  userMenuWidth: (predicate) =>
    fieldIs('#overhang.#userDropdown.triggerWidth', predicate, { from: 'scene' }),

  // Actions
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
  /**
   * Up from a screen's content until the icon `id` holds focus: the first icon on a screen
   * with no tabs and no user menu, the user menu on Settings and Search. A library has tabs
   * and enters at its tab bar (`enterRow`).
   */
  climbTo(id, label) {
    const icon = onIcon(id);
    return waitFocused(icon.arrived, {
      timeout: 15000,
      interval: 350,
      action: walkFocusUntil(Key.Up, icon.arrived),
      label: `the ${id} from ${label}`,
    });
  },
  /** Along the row to the icon `id`, named for the step's failure message. */
  walkTo: (id, label) => walkOverhangRowTo(id, { label: `${id} on ${label}` }),
  /** From a screen's top: Up into the row, wherever the screen enters it. */
  enterRow: (label) => enterOverhangRow(label),
  /** From Home: onto the icon `id`. */
  focusIcon: (id) => focusOverhangIcon(id),

  /** From Home: open the user menu, and press Down and OK on its row `index`. */
  async pickFromUserMenu(index, { causes, label, timeout = 30000 }) {
    await focusOverhangIcon('userDropdown');
    await press(Key.Ok, { causes: this.userMenuOpen, label: 'the user menu open' });
    for (let i = 0; i < index; i++) {
      await press(Key.Down, {
        causes: fieldIs(
          // eslint-disable-next-line jellyrock-rta/wait-justified -- DYN: the row is a run-time value. `JRDropdown.updateFocusedItemVisuals` sets `isFocused`, and it holds until the next key.
          `#overhang.#userDropdown.#menuItems.${i + 1}.isFocused`,
          (v) => v === true,
          { from: 'scene' },
        ),
        label: `row ${i + 1} of the user menu`,
      });
    }
    await press(Key.Ok, { causes, label, timeout });
  },

  // Reads
  /** The tab the overhang draws selected, on Home or a library. */
  selectedTab: () => overhangSelectedTab(),
  /** Whether the icon cluster shows. */
  async clusterShown() {
    return (await read({ shown: '#overhang.#cluster.visible' }, { from: 'scene' })).shown;
  },
  /** Whether the clock shows. */
  async clockShown() {
    return (await read({ shown: '#overhang.#clock.visible' }, { from: 'scene' })).shown;
  },
  /** The overhang's `isClockVisible`: whether the screen and the user's setting both want the clock. */
  async clockWantedNow() {
    return (await read({ wanted: '#overhang.isClockVisible' }, { from: 'scene' })).wanted;
  },
  /** Whether the status shows. */
  async statusShown() {
    return (await read({ shown: '#overhang.#status.visible' }, { from: 'scene' })).shown;
  },
  /** The user menu's text. */
  async userMenuName() {
    return (await read({ text: '#overhang.#userDropdown.triggerText' }, { from: 'scene' })).text;
  },
  /** The widest the user menu may draw. */
  async userMenuLimit() {
    return (await read({ limit: '#overhang.#userDropdown.maxWidth' }, { from: 'scene' })).limit;
  },
  /** The user menu's box, and what shares the row to its left: the tab bar, or the title. */
  async menuNeighbors() {
    return read(
      {
        menu: '#overhang.#userDropdown.sceneBoundingRect()',
        tabsShown: '#overhang.#tabBar.visible',
        tabBarAt: '#overhang.#tabBar.translation',
        tabSlot: '#overhang.#tabBar.slotWidth',
        titleAt: '#overhang.#title.translation',
        titleWidth: '#overhang.#title.maxWidth',
      },
      { from: 'scene' },
    );
  },
});
