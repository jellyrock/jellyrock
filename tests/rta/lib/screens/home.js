/**
 * The Home screen. A spec arrives with `arrive()`, which starts from Home through `startFrom()`.
 * That reuses the running app when nothing the start depends on changed, and otherwise seeds and
 * cold-starts. `userSettings` are seeded registry values and part of the start's key. `live`
 * holds settings in `LIVE_SETTINGS`, written at each start. `fresh` names why a caller needs a
 * cold start the reuse check cannot see. Readiness is read by `waitHome()`, which waits for the
 * Home view and its rows.
 */
import { seedHome } from '../seed.js';
import { invalidateLaunch, LIVE_SETTINGS, startFrom } from '../launch.js';
import { focusIsInHomeContent } from '../home-list.js';
import {
  focusHomeLibraryTile,
  focusHomeRow,
  navHomeReturn,
  navSearchReturn,
  openLibraryByType,
  selectHomeTab,
  startPlayback,
  openHomeTile,
} from '../nav.js';
import {
  focusIsInside,
  getVals,
  homeListId,
  homeRow,
  press,
  readHomeRows,
  readRowTiles,
  resendUntilFocused,
  waitFocused,
  waitHome,
  waitHomeRows,
} from '../steps.js';
import { fieldIs, homeContent, Key } from '../verbs.js';

function screenBehindPlayer(focus) {
  if (focusIsInHomeContent(focus)) return 'Home';
  if (focusIsInside(focus.keyPath, 'itemGrid')) return 'grid';
  return focusIsInside(focus.keyPath, 'buttons') ? 'details' : '';
}

export const home = Object.freeze({
  async arrive({ session, locale, label, userSettings = {}, live = {}, fresh = null }) {
    const seeded = Object.keys(userSettings).filter((n) => Object.hasOwn(LIVE_SETTINGS, n));
    if (seeded.length) {
      // eslint-disable-next-line no-restricted-syntax -- fail-fast, cause already named
      throw new TypeError(
        `home.arrive(): ${seeded.join(', ')} is in LIVE_SETTINGS, so pass it in live, not userSettings`,
      );
    }
    if (fresh) invalidateLaunch(fresh);
    const pinned = Object.entries(userSettings).sort(([a], [b]) => (a < b ? -1 : 1));
    await startFrom({
      key: `home.arrive ${locale} ${JSON.stringify(pinned)}`,
      seed: () => seedHome(session, locale, { userSettings }),
      expectedServer: session.serverUrl,
      live,
      label,
    });
    await waitHome();
  },
  settled: () => waitHome(),
  open: fieldIs('subtype()', (value) => value === 'Home'),
  playHeroMovie: startPlayback,
  content: homeContent(),
  /**
   * Home's rows (`readHomeRows`) satisfy `predicate`. `see` and `press({ causes })` return the
   * snapshot that satisfied it.
   */
  rows(predicate, label = "Home's rows as expected") {
    return Object.freeze({
      label,
      async met() {
        const snap = await readHomeRows().catch(() => undefined);
        return snap !== undefined && predicate(snap);
      },
      wait: (opts = {}) => waitHomeRows(predicate, { ...opts, label: opts.label ?? label }),
    });
  },
  /** The row with `sectionId` in a `rows` snapshot, or undefined. */
  row: homeRow,
  /** `fields` of each tile in Home's row at `index`, as one object per tile. */
  rowTiles: async (index, fields) =>
    readRowTiles(`${await homeListId()}.content.${index}`, fields, { readMany: getVals }),
  /** Walk focus to the row at `index` in Home's rows; `sectionId` names it in a failure. */
  focusRow: (index, sectionId) => focusHomeRow(index, sectionId),
  /** Open the page of the item `itemId` from its tile, of `type`, in the row `sectionId`. */
  openTile: (sectionId, type, itemId) => openHomeTile(sectionId, type, itemId),
  /** Walk Home's rows to the library's tile; returns `{ list, tile }`. */
  focusLibraryTile: (collectionType, libraryId) => focusHomeLibraryTile(collectionType, libraryId),
  /** The key path of the active list, for reads of its own fields. */
  listId: () => homeListId(),
  /** From Home, run a search and come back to Home. Home reloads its selected tab on every return. */
  returnFromSearch: () => navSearchReturn(),
  /**
   * From Home, open the movies library and come back to Home, opening and closing `details`
   * distinct movies from its grid first (0 by default). `ctx.libraries` picks the library.
   */
  moviesRoundTrip: ({ ctx, details = 0 }) => navHomeReturn(ctx, details),
  /** Walk to the tab bar and select Home's `home` or `favorites` tab. */
  selectTab: (tabId) => selectHomeTab(tabId),
  /** Wait for focus after a player exit so a Back from Home cannot open the exit dialog. */
  async backOutOfPlayer() {
    let from = '';
    while (from !== 'Home') {
      if (from) await press(Key.Back);
      const left = from;
      const focused = await waitFocused(
        (focus) => ![left, ''].includes(screenBehindPlayer(focus)),
        {
          timeout: 15000,
          interval: 1500,
          action: left
            ? resendUntilFocused(Key.Back, (focus) => screenBehindPlayer(focus) !== left)
            : undefined,
          label: `focus settled on the screen behind ${left || 'the player'}`,
        },
      );
      from = screenBehindPlayer(focused);
    }
  },
  /**
   * Walk to the library's Home tile and press Play on it: a quick play, which lists the library
   * first. Returns once the key is sent.
   */
  playLibrary: ({ collectionType, libraryId }) =>
    openLibraryByType(collectionType, libraryId, { key: Key.Play }),
});
