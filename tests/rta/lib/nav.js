/**
 * In-app navigation to each screen, driven from a seeded "home" state with
 * remote keypresses + odc node-waits (not fixed sleeps) so each step proceeds
 * the moment the UI is actually ready. The `waitFor` gates inside each nav are
 * the "screen loaded" assertions: if a screen fails to render, the nav throws.
 *
 * `ctx` carries { heroIndex, heroId } (from getHero) and `libraries` (from
 * getLibraries). The latter is what lets a library nav resolve the same library
 * the seeding side picked, rather than the first tile of a matching type. Pass
 * ctx through every chained nav: omitting it now throws on any server with
 * several libraries of one type, rather than quietly picking the wrong one. The
 * osd backdrop injection
 * is not here on purpose. It is a screenshot-only concern handled by the
 * store orchestrator after nav, so the functional test for osd stays free of
 * ffmpeg/backdrop logic.
 */
import { ecp, odc } from 'roku-test-automation';
import { RTA_CONFIG } from '../config.js';
import {
  findEpisodeWithSegment,
  firstVideoFolder,
  libraryIdFor,
  listedIds,
  movieWithBothSubtitles,
  recentSearchTerms,
} from './jellyfin.js';
import {
  episodeWithNext,
  filmInCollection,
  filmWith,
  showWithMostSeasons,
} from './detail-content.js';
import { readGuideSoonSeconds, resolveProgramsQuery } from './fixture-contract.js';
import { albumToPlay, songWithLyrics } from './music.js';
import { albumWithMostPhotos, photoWithCamera } from './photos.js';
import { homeVideoToOpen, musicVideoToOpen } from './video-pages.js';
import {
  channels,
  seriesOnNow,
  seriesToWatch,
  stoppingChannel,
  thereAndBack,
  voiceMatches,
} from './live-tv.js';
import { arrange, arrangeVideoSeek } from './arrange.js';
import { failRequests } from './failRequests.js';
import { cast, toSeconds } from './screens/playback.js';
import { diagnosedError, FAILURE_KINDS } from './diagnostics.js';
import { recordRecovery } from '../../../scripts/run-record.js';
import { HOME_TABS, focusIsInHomeContent, homeListKeyPaths, homeTab } from './home-list.js';
import { readSettingEntry, seedSearchHistory } from './seed.js';
import { waitImagesPainted } from './images.js';
import {
  press,
  getVal,
  getVals,
  getActiveVal,
  getActiveVals,
  getGlobalVal,
  waitFor,
  waitFocused,
  waitFocusInside,
  walkFocusInto,
  waitFocusInHomeContent,
  homeListId,
  waitHome,
  waitOsdUp,
  walkFocusUntil,
  walkHomeToFirstRow,
  readDroppedKeys,
  hasChildren,
  sendCounted,
  resendUntilFocusInside,
  scrollFocus,
  waitCellsQuiet,
  waitRowsSettled,
  readCellCounts,
  readPlayer,
  formatCellCounts,
  axisEnd,
  sweepBudget,
  sleep,
  walkOverhangRowTo,
  enterOverhangRow,
  focusIsInside,
  osdIsOpenAndFocused,
  waitDialogClosed,
  waitSettled,
  readReadiness,
  readHomeRows,
  readHomeTiles,
  readRowTiles,
  waitHomeRows,
  homeRow,
} from './steps.js';
import { focusIn, focusText, type } from './verbs.js';

/**
 * From Home, move focus into the overhang and onto the icon with id `iconId`.
 *
 * Two preconditions, in order. Home's active list must be resting on row 0, or Up does not
 * leave Home at all (`walkHomeToFirstRow`). Only then does Up move focus into the overhang,
 * whose focus chain is tab bar -> user dropdown -> SyncPlay (for an account that may use it) ->
 * Search -> Settings (left to right, see overhangRow.nextFocus), so the row is walked until the
 * icon is focused (`walkOverhangRowTo`, which picks each key from where focus is and stops on
 * arrival, so the wrap at the row's ends never overshoots).
 */
export async function focusOverhangIcon(iconId) {
  await waitHome();
  // Up leaves Home only from the first row (see `walkHomeToFirstRow`, which is where that
  // rule and its tests live). Announced rather than silently routed around: resting anywhere
  // but row 0 straight after a relaunch is an app-side surprise, and a harness that quietly
  // recovers from one can mask the very regression a run exists to catch.
  const { walked, from } = await walkHomeToFirstRow();
  if (walked > 0) {
    const detail =
      `Home was resting on row ${from}, not row 0 — walked up ${walked} time(s) ` +
      'before reaching the overhang. Up cannot leave Home from any other row, so this ' +
      'would previously have failed as "screen never loaded". Worth investigating why ' +
      'the first row was not focused after a relaunch.';
    recordRecovery({
      at: new Date().toISOString(),
      what: 'Home off row 0 before the overhang',
      detail,
      observed: { iconId, from, walked },
    });
    console.warn(`[nav] ${detail}`);
  }
  const droppedBefore = await readDroppedKeys();
  const sentAt = Date.now();
  await press(ecp.Key.Up); // home content -> overhang
  // The key is chosen from where focus IS, not from where the walk assumes it got to: while
  // focus is still in Home's rows the escape has not happened and Right can only walk the row.
  // See `overhangWalkKey`, which carries the recorded failures this rule comes from.
  const { upPresses: escapeRetries, firstUp } = await walkOverhangRowTo(iconId, {
    timeout: 15000,
    interval: 400,
    label: `overhang ${iconId}`,
  });
  if (escapeRetries > 0) {
    // The ledger keeps what the console line loses. `keysDroppedSinceUp` above zero means the
    // app dropped a key on purpose (a screen swap, ADR 0070), and it counts every key dropped
    // through the walk, re-sent Ups included. `msToResend` tells a lost Up from a slow one.
    const droppedAfter = await readDroppedKeys();
    const detail =
      `overhang ${iconId}: the first Up did not leave Home — re-pressed ${escapeRetries} ` +
      "time(s) before the escape took. Focus was still inside Home's rows, where Right " +
      'cannot help. Worth investigating why Up was lost (see #789).';
    recordRecovery({
      at: new Date().toISOString(),
      what: 'first Up did not leave Home',
      detail,
      observed: {
        iconId,
        upResent: escapeRetries,
        msToResend: firstUp ? firstUp.at - sentAt : undefined,
        focusAtResend: firstUp?.keyPath,
        keysDroppedSinceUp:
          droppedBefore === undefined || droppedAfter === undefined
            ? undefined
            : droppedAfter - droppedBefore,
      },
    });
    console.warn(`[nav] ${detail}`);
  }
}

/**
 * From Home, select the tab with id `tabId` (any tab id in `HOME_TABS`) in the overhang's tab
 * bar, and wait until that tab's row list is in the scene with focus inside it.
 *
 * Selecting a tab DESTROYS the outgoing list and builds the incoming one
 * (`Home.onTabChanged`), so selecting Home from Favorites mounts a fresh `HomeRows` that runs
 * Home's FIRST load again. That is what makes this the way to drive a first-load failure: the
 * request-failure rules live in app memory, so they can only be set after the launch whose own
 * first load has already run.
 *
 * Three steps, each gated on where focus actually is:
 *
 * 1. Into the tab bar. Up leaves Home only from row 0 (`walkHomeToFirstRow`), and it lands on
 *    the overhang element used last, which can be an icon to the tab bar's right, so the key is
 *    chosen from the focused node: Up while still in Home's rows, Left from anywhere else in the
 *    overhang.
 * 2. Onto the tab, and OK (`pressBarTab`).
 * 3. The incoming list in the scene and focus inside it (`onTabChanged` focuses it).
 */
export async function selectHomeTab(tabId) {
  const tab = homeTab(tabId);
  if (!tab) {
    // eslint-disable-next-line no-restricted-syntax -- a fail-fast naming its cause, not a timeout
    throw new Error(
      `no Home tab "${tabId}" (HOME_TABS has ${HOME_TABS.map((t) => `"${t.tab}"`).join(', ')})`,
    );
  }
  const wantSubtype = tab.subtype;
  await waitHome();
  await walkHomeToFirstRow();

  const bar = await waitFocused((f) => f?.node?.subtype === 'JRTabBar', {
    timeout: 10000,
    interval: 400,
    action: async () => {
      const f = await odc.getFocusedNode({ includeNode: true }).catch(() => null);
      if (!f?.node || f.node.subtype === 'JRTabBar') return;
      await press(focusIsInHomeContent(f) ? ecp.Key.Up : ecp.Key.Left);
    },
    label: 'overhang tab bar focused',
  });

  await pressBarTab(bar, tabId);
  await waitFor('subtype()', (v) => v === wantSubtype, {
    read: async () => {
      const id = await homeListId({ timeout: 1000 }).catch(() => undefined);
      return id ? getVal(`${id}.subtype()`) : undefined;
    },
    timeout: 10000,
    interval: 300,
    label: `${wantSubtype} in the scene after selecting the "${tabId}" tab`,
  });
  await waitFocusInHomeContent({ label: `focus inside ${wantSubtype}` });
}

/**
 * With focus on the tab bar `bar` (what `waitFocused` returned), walk along it to the tab
 * `tabId` and press OK. Shared by `selectHomeTab` and `selectLibraryTab`.
 *
 * The bar keeps its focused index internally (its `focusedTabIndex` field is input-only), so
 * the index is read off the tabs' own `isFocused`. The walk re-reads after every press and
 * presses at most once per tick; the bar updates `isFocused` inside its key handler, with no
 * animation between, so a read never lags a press it follows.
 */
async function pressBarTab(bar, tabId) {
  const tabs = await getVal(`${bar.keyPath}.tabs`);
  const target = Array.isArray(tabs) ? tabs.findIndex((t) => t.id === tabId) : -1;
  // eslint-disable-next-line no-restricted-syntax -- a fail-fast naming its cause, not a timeout
  if (target < 0) throw new Error(`tab bar has no "${tabId}" tab (tabs=${JSON.stringify(tabs)})`);
  const focusedTab = async () => {
    const flags = await getVals(tabs.map((_, i) => `${bar.keyPath}.#tabContainer.${i}.isFocused`));
    return flags.indexOf(true);
  };
  await waitFor('focusedTab()', (i) => i === target, {
    read: focusedTab,
    action: async () => {
      const i = await focusedTab();
      if (i < 0 || i === target) return;
      await press(i < target ? ecp.Key.Right : ecp.Key.Left);
    },
    timeout: 8000,
    interval: 400,
    label: `tab "${tabId}" focused`,
  });
  await press(ecp.Key.Ok);
}

/** The ids of the tabs the overhang shows, in order; `[]` when it shows a title instead. */
export async function overhangTabIds() {
  const [visible, tabs] = await getVals(['#overhang.#tabBar.visible', '#overhang.#tabBar.tabs']);
  if (visible !== true || !Array.isArray(tabs)) return [];
  return tabs.map((t) => t.id);
}

/** The id of the one tab the overhang draws selected, or `null` when none or several are. */
export async function overhangSelectedTab() {
  const ids = await overhangTabIds();
  const flags = await getVals(ids.map((_, i) => `#overhang.#tabContainer.${i}.isButtonSelected`));
  const selected = ids.filter((_, i) => flags[i] === true);
  return selected.length === 1 ? selected[0] : null;
}

/**
 * On a library with tabs, with focus in its content: Up into the tab bar, along it to the
 * tab `tabId`, OK. Returns once the screen shows that tab (`selectedTabId`, which holds
 * until the next tab press). It does not wait for the tab's load or for focus: a caller
 * asserts those, since where focus goes at the press is part of what a tab press does.
 *
 * Up reaches the bar only from the content's top (`BaseGridView.onKeyEvent`), so call it
 * from a freshly opened or freshly loaded grid.
 */
export async function selectLibraryTab(tabId) {
  const inBar = (f) => f?.node?.subtype === 'JRTabBar';
  const bar = await waitFocused(inBar, {
    timeout: 10000,
    interval: 400,
    action: walkFocusUntil(ecp.Key.Up, inBar),
    label: `the tab bar, for the "${tabId}" tab`,
  });

  await pressBarTab(bar, tabId);
  await waitFor('selectedTabId', (v) => v === tabId, {
    read: getActiveVal,
    timeout: 8000,
    interval: 250,
    label: `the library showing its "${tabId}" tab`,
  });
}

/**
 * Move focus in Home's active row list to row `row`, column 0 (the one tile a row still
 * showing a placeholder has). Shares `walkHomeRowsTo`, so both halves go through `scrollFocus`,
 * the row half in its stepped mode (one key in flight at a time).
 */
export async function focusHomeRow(row, label) {
  const list = await homeListId();
  await walkHomeRowsTo(list, { row, col: 0 }, label);
}

/**
 * The overhang's settings icon, then through to the Settings screen (version label is the
 * gate), past the screen's page menu when it has one (Home, a library).
 */
export async function navSettings() {
  await focusOverhangIcon('settingsIcon');
  await openSettingsFromGear();
  await waitSettled({ component: 'settings', label: 'the Settings screen settled' });
}

/** The Settings screen is up: its version label is the gate. */
export async function waitSettingsScreen() {
  await waitFor('#versionLabel.text', (t) => typeof t === 'string' && /^v/.test(t), {
    label: 'settings version label',
    timeout: 20000,
  });
}

/**
 * The gear's page menu is up (JRScene.openPageMenu): its rows are built and focus is on its
 * list. Returns the row count; the last row is All settings.
 */
export async function waitPageMenu(label = 'the page menu') {
  await waitFor('#optionList.content.getChildCount()', (n) => typeof n === 'number' && n > 1, {
    label: `${label}: rows`,
    timeout: 10000,
  });
  await waitFocusInside('#optionList', {
    label: `${label}: focused`,
    timeout: 5000,
    interval: 250,
  });
  return getVal('#optionList.content.getChildCount()');
}

/**
 * Whether the gear on the screen on show opens a page menu: the screen declares page entries
 * (JRScreen.pageSettingsEntries), the same question JRScene.openPageMenu asks. Asked of the
 * app rather than inferred from the screen's type, because which screens have entries changes
 * (a library's depend on its tab and layout).
 */
export async function activeScreenHasPageMenu() {
  const { value } = await odc.callFunc(
    { base: 'global', keyPath: 'activeRoutedView', funcName: 'pageSettingsEntries' },
    { timeout: 10000 },
  );
  return Array.isArray(value) && value.length > 0;
}

/**
 * OK on the gear, which already holds focus, through to the Settings screen. On a screen with
 * page settings (Home, a library) the gear opens its menu first, and All settings is the last
 * row: Up from the first row wraps to it. `pageMenu` says which to expect; left out, the
 * screen is asked (activeScreenHasPageMenu). `key` is the key that opens the menu, OK on the
 * gear by default; Option from a screen's content opens the same menu (`onOptionsKey`).
 */
export async function openSettingsFromGear({ pageMenu, key = ecp.Key.Ok } = {}) {
  const hasMenu = pageMenu ?? (await activeScreenHasPageMenu());
  await press(key);
  if (hasMenu) {
    const rows = await waitPageMenu('the gear menu');
    await press(ecp.Key.Up);
    await waitFor('#optionList.itemFocused', (n) => n === rows - 1, {
      label: 'All settings, the last row',
      timeout: 8000,
    });
    await press(ecp.Key.Ok);
  }
  await waitSettingsScreen();
}

/**
 * The titles of the Settings menu now showing, in order.
 *
 * Settings swaps one list's content as the user goes into and out of a group, so the labels
 * are what says which menu this is. Two reads (count, then titles), never mid-swap in a way
 * that matters: every caller waits for a label that only the wanted menu holds.
 */
export async function settingsMenuTitles() {
  const count = await getActiveVal('#settingsMenu.content.getChildCount()');
  if (!(count > 0)) return [];
  const titles = await getActiveVals(
    [...Array(count).keys()].map((i) => `#settingsMenu.content.${i}.title`),
  );
  return titles.filter((t) => typeof t === 'string');
}

/**
 * Wait until the Settings menu holds `label`. The keyPath is a function result
 * (`getChildCount()`) and the read returns the titles beside it, so the poll is a function
 * wait (`FN`): the menu's content is replaced by the app, never pulsed.
 */
export async function waitSettingsMenuHas(label, why) {
  return waitFor('#settingsMenu.content.getChildCount()', (titles) => titles.includes(label), {
    read: () => settingsMenuTitles(),
    timeout: 15000,
    interval: 300,
    label: why,
  });
}

/** Walk the Settings menu to the entry titled `label`. */
export async function walkSettingsMenuTo(label) {
  const titles = await settingsMenuTitles();
  const target = titles.indexOf(label);
  if (target < 0) {
    // eslint-disable-next-line no-restricted-syntax -- a fail-fast: the menu was read and has no such entry, which no wait can change
    throw new Error(`the Settings menu lists no "${label}" (has ${JSON.stringify(titles)})`);
  }
  await waitFocusInside('#settingsMenu', { label: `the settings menu before "${label}"` });
  await scrollFocus({
    keyPath: '#settingsMenu.itemFocused',
    target,
    forwardKey: ecp.Key.Down,
    backKey: ecp.Key.Up,
    read: getActiveVal,
    stepped: true,
    within: '#settingsMenu',
    label: `the settings menu entry "${label}"`,
  });
}

/**
 * From the Settings top menu, open each group in `groups` (Right on each), walk to the
 * `settingName` entry, and pick its radio option `optionId` with OK. Focus stays in the radio
 * list; each Back from there climbs one menu. The menu labels are English, so seed `en_US`.
 *
 * @returns {Promise<number>} the option's index in the radio list
 */
export async function pickSettingsRadioOption(groups, settingName, optionId) {
  const entry = readSettingEntry(settingName);
  await waitFocusInside('#settingsMenu', { label: 'the settings menu' });
  // Each Right opens the group, and a label that only the opened menu holds says it arrived.
  const steps = [...groups, entry.title];
  for (let i = 0; i < groups.length; i++) {
    await walkSettingsMenuTo(groups[i]);
    await press(ecp.Key.Right);
    await waitSettingsMenuHas(steps[i + 1], `the ${groups[i]} group`);
  }
  await walkSettingsMenuTo(entry.title);

  // The radio list is filled one turn after the menu focus lands: wait for all its options.
  await waitFor('#radioSetting.content.getChildCount()', (n) => n === entry.options.length, {
    read: getActiveVal,
    timeout: 10000,
    interval: 300,
    label: `the ${settingName} options listed`,
  });
  await press(ecp.Key.Right);
  await waitFocusInside('#radioSetting', {
    label: `the ${settingName} options`,
    action: resendUntilFocusInside(ecp.Key.Right, '#radioSetting'),
  });

  const ids = await getActiveVals(entry.options.map((_, i) => `#radioSetting.content.${i}.id`));
  const index = ids.indexOf(optionId);
  if (index < 0) {
    // eslint-disable-next-line no-restricted-syntax -- a fail-fast: the list was read in full and has no such option
    throw new Error(`the ${settingName} radio lists no "${optionId}" (has ${JSON.stringify(ids)})`);
  }
  await scrollFocus({
    keyPath: '#radioSetting.itemFocused',
    target: index,
    forwardKey: ecp.Key.Down,
    backKey: ecp.Key.Up,
    read: getActiveVal,
    stepped: true,
    within: '#radioSetting',
    label: `the ${optionId} option`,
  });
  await press(ecp.Key.Ok);
  return index;
}

/**
 * home -> overhang search icon -> SearchScreen, stopping once the search keyboard holds
 * focus and so will take typed text. `navSearch` carries on from here; a spec that has to act
 * between opening search and typing (setting request rules, `slow-search.spec.js`) calls this
 * directly.
 */
export async function openSearchKeyboard() {
  await focusOverhangIcon('searchIcon');
  await press(ecp.Key.Ok);
  // `sendText` types into whatever holds focus, so the keyboard HOLDING it is the
  // precondition, not a guess at how long the push takes. `SearchScreen.bs` says the
  // screen is built before it is typable ("nothing has focus until the router shows the
  // view and onScreenShown runs, which is a later turn of the event loop"). On first show
  // `onScreenShown` expands the overlay, and `onExpansionChanged` calls
  // `m.kbd.setFocus(true)`. That focus landing is the app's own statement that it will
  // accept a keystroke.
  //
  // The screen's readiness ledger declares the same thing as `pending("focus")`, and is
  // not usable here: it is `#if perfTiming`, which `harden-prod-manifest.js` forces off in
  // `build:prod`, the build `screenshots:capture` runs through this very nav.
  await waitFocusInside('#kbd', {
    label: 'search keyboard typable (pre-sendText)',
    timeout: 15000,
  });
}

/** The `type` a skeleton tile carries (skeleton.PLACEHOLDER_TYPE in source/utils/skeleton.bs). */
export const SKELETON_TYPE = 'Loading';

/**
 * Waits until a search's results are on screen and returns how many rows they fill.
 * SearchScreen shows a skeleton row for every read the moment a search starts
 * (`SearchScreen.runFullSearch`), so a row count passes before any answer; the first tile
 * being a real item does not. A search that found nothing has no first tile and keeps
 * waiting: wait for the outcome a case expects instead.
 */
export async function waitSearchResults({ label, timeout = 20000 } = {}) {
  await waitFor(
    '#searchSelect.content.0.0.type',
    (v) => typeof v === 'string' && v !== SKELETON_TYPE,
    {
      read: getActiveVal,
      timeout,
      interval: 250,
      label,
    },
  );
  return getActiveVal('#searchSelect.content.getChildCount()');
}

/**
 * Open Search from Home and type the supplied query, or RTA_CONFIG.searchQuery by default.
 * The screen opens with the keyboard (#kbd) focused + active, so an
 * ECP text input both fills the visible search box AND triggers the search (the
 * keyboard's text change fans out to SearchTask). The grouped result rows render
 * into #searchSelect; its child count is the load gate. The query is tuned in config
 * to surface the richest spread of result-type rows on the demo server.
 */
export async function navSearch({ query = RTA_CONFIG.searchQuery } = {}) {
  await openSearchKeyboard();
  await ecp.sendText(query); // types into the focused search box
  await waitSearchResults({ label: `search results for "${query}"` });
  await submitSearchFromKeyboard();
  await waitSettled({
    component: 'searchScreen',
    variant: 'query',
    label: `search results for "${query}" settled`,
  });
}

/**
 * Types the query and waits until its hints, not the recent searches, fill the list. Typing
 * switches the header to Suggestions at once, but the recent rows stay until the hints
 * arrive and replace them, which also puts focus back on row 0. So "the list has rows" is
 * true too early: wait for the first row to change from the recent list's first row. Typing
 * confirms the search box shows the query before the hints wait starts.
 */
export async function typeAndWaitForHints(query = RTA_CONFIG.searchQuery) {
  const recentFirst = await getActiveVal('#suggestions.#list.content.0.description');
  await type(query, { into: focusIn('#kbd'), shows: 'query' });
  await waitFor(
    '#suggestions.#list.content.0.description',
    (v) => typeof v === 'string' && v !== '' && v !== recentFirst,
    {
      read: getActiveVal,
      timeout: 20000,
      interval: 250,
      label: `hints for "${query}" in place of the recent searches`,
    },
  );
}

/**
 * home -> search, mid-query: the keyboard open with the typed query, its live suggestions
 * in the column, and the results filling in below the overlay.
 */
export async function navSearchTyping() {
  await openSearchKeyboard();
  await typeAndWaitForHints();
  await waitSearchResults({ label: `search results for "${RTA_CONFIG.searchQuery}"` });
  await waitSettled({
    component: 'searchScreen',
    variant: 'query',
    label: `search results for "${RTA_CONFIG.searchQuery}" settled`,
  });
}

/**
 * home -> search with the box empty: the keyboard open and the seeded recent searches in
 * the column. Seeded rather than searched for, so the list is the same every run.
 */
export async function navSearchRecent(ctx) {
  const terms = await recentSearchTerms(ctx);
  await seedSearchHistory(ctx.session, terms);
  await openSearchKeyboard();
  await waitFor('#suggestions.#list.content.0.description', (v) => v === terms[0], {
    read: getActiveVal,
    timeout: 10000,
    interval: 250,
    label: 'the seeded recent searches in the column',
  });
  await sleep(1000); // let the overlay finish sliding in before capture
}

/**
 * From the search keyboard, submit what is typed and land focus on the result rows
 * (#searchSelect). Submitting is what opens the search screen's spinner (its `results`
 * wait), unless the rows already answer the typed query.
 *
 * The escape is DOWN, not Right: SearchScreen's keyboard is a key GRID inside a pull-down
 * overlay, and Right never reaches the results (measured on .178: the old Right-walk timed
 * out with focus still on DynamicKeyGrid; since the overlay became a horizontal loop, Right
 * off the right edge goes to the suggestions). Down walks to the bottom row and then
 * leaves, which SearchKeyboard reports as escape="down" and
 * SearchScreen.onKeyboardEscape turns into a submit: the overlay collapses and focus lands
 * on the results, even while they still show an earlier query's rows. The guard stops the
 * instant focus reaches them, so it lands on the first tile without over-scrolling the row.
 * `walkFocusUntil`, not a hand-rolled press, because the hand-rolled version pressed
 * wherever focus WAS. On 2026-09-09 that meant 12.4 s of Right delivered into Home's row
 * list while the active view was the search screen (see that helper for the dump).
 *
 * `arrived` is where focus lands: the result rows by default. A submit that fails moves focus
 * on to Try again (`#searchRetryButton`), so a spec driving a failure passes a predicate that
 * accepts either.
 */
export async function submitSearchFromKeyboard({
  arrived = (f) => f?.node?.id === 'searchSelect',
  label = 'search results (off keyboard)',
} = {}) {
  await waitFocused(arrived, {
    timeout: 12000,
    interval: 350,
    action: walkFocusUntil(ecp.Key.Down, arrived),
    label,
  });
}

const HOME_TILE_WAIT_MS = 15000;
const HOME_TILE_POLL_MS = 300;
const DETAIL_ROW_WAIT_MS = 15000;
const DETAIL_ROW_POLL_MS = 300;

// How many times a library nav will back out and retry when the grid that opened is
// not the library that was asked for. Bounded because a press that keeps landing wrong
// is a broken assumption rather than a slow screen, and because the retry's ability to
// recover is unproven, so an unbounded loop could spend a whole run learning nothing.
const LIBRARY_OPEN_ATTEMPTS = 3;

/**
 * Locate a library tile on the Home screen. The Home layout is server-side
 * user-configurable (the "My Media" row's position AND its tile order can be
 * changed from any Jellyfin web client), so we resolve the tile by CONTENT,
 * never by a fixed index: find the row whose sectionId is "library", then match
 * a tile within it. Returns { row, col }.
 *
 * **Pass `libraryId` whenever you have one.** Matching on `collectionType` alone
 * is ambiguous the moment a server has more than one library of a type, and the
 * seeding side (`libraryIdFor`, which reads `/UserViews`) orders them differently
 * than Home does, so seed and nav silently disagree about WHICH library they mean.
 * That produced a valid-looking but wrong perf measurement (a 12-genre library
 * sampled where an 8-genre one was seeded). Verified on device: a Home tile's
 * `.id` IS the Jellyfin library GUID. 14/14 tiles matched `/UserViews` on a
 * 14-library server, four of them `movies`.
 *
 * The collectionType path stays as a fallback for callers with no id to hand
 * (`demos/`) and is exactly correct on a one-library-per-type server, but it
 * now throws when several libraries match, rather than silently picking the
 * first. That guard is self-limiting: it can only fire where the ambiguity is
 * real, so the demo server never trips it.
 *
 * **Polls rather than scanning once, because Home renders before its data arrives.**
 * `HomeRows.createSkeletonRows()` appends the `sectionId="library"` row, carrying a
 * single bare `ContentNode` placeholder, before the real tiles load. A placeholder
 * has no `.id` and no `.collectionType`, so a single scan landing in that window
 * matches nothing and throws `tile id="..." not found` on a Home that is perfectly
 * healthy a second later. Observed on device (Stick `3600X`, cold launch polled from
 * t=0): the gate passed at +3795 ms with 4 skeleton rows, the library row held 1
 * placeholder and 0 ids until +5141 ms, a **~1.35 s** window, twice reproduced. The
 * normal flow usually clears it because `hardRelaunch()` sleeps `bootMs` first, which
 * is why this surfaces as a rare flake rather than a constant failure: it only bites
 * when Home's data is slower than that fixed sleep.
 */
/**
 * One pass over Home's library row. Returns `{ tile }` on an id hit, otherwise the
 * `collectionType` matches collected so far. Never throws: the caller decides when
 * an empty result is "not there yet" versus "not there".
 *
 * `rows` is the shape this pass saw (each row's section id; for the library row also its
 * tile count and its first tile's type and load state), built from the snapshot the scan
 * already read, so it adds no device calls. A library row of one `Loading` tile is a Home
 * whose library row never loaded, which tells it from a server with one library.
 */
async function scanHomeLibraryTiles(list, collectionType, libraryId) {
  // Collected rather than returned on first hit, so the no-id path can tell
  // "one match" from "several" (see the ambiguity guard below).
  const matches = [];
  let snap;
  try {
    snap = await readHomeRows({ list });
  } catch {
    return { tile: null, matches, rows: ['unread: the device read failed'] };
  }
  if (!snap)
    return { tile: null, matches, rows: ['unread: no rows yet, or they changed mid-read'] };
  const rows = snap.rows.map((row, r) =>
    row.sectionId === 'library'
      ? `${r}:library(${row.items ?? 0}, first=${row.firstType ?? '?'}${row.loadFailed ? ', load failed' : ''})`
      : `${r}:${row.sectionId ?? '?'}`,
  );
  const library = snap.rows.flatMap((row, r) =>
    row.sectionId === 'library' ? [{ row: r, items: row.items || 0 }] : [],
  );
  if (!library.length) return { tile: null, matches, rows };
  let tiles;
  try {
    tiles = await readHomeTiles(list, library, libraryId ? 'id' : 'collectionType');
  } catch {
    tiles = undefined;
  }
  if (!tiles) return { tile: null, matches, rows };
  for (const [i, { row }] of library.entries()) {
    for (const [col, value] of tiles[i].entries()) {
      if (libraryId) {
        if (value === libraryId) return { tile: { row, col }, matches, rows };
      } else if (value === collectionType) matches.push({ row, col });
    }
  }
  return { tile: null, matches, rows };
}

async function findHomeLibraryTile(list, collectionType, libraryId = null) {
  const start = Date.now();
  let matches;
  let rows;
  for (;;) {
    const scan = await scanHomeLibraryTiles(list, collectionType, libraryId);
    if (scan.tile) return scan.tile;
    matches = scan.matches;
    rows = scan.rows;
    // One match is the answer; several is a real ambiguity that more waiting cannot
    // resolve (placeholders carry no collectionType, so a match means a real tile).
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) break;
    if (Date.now() - start >= HOME_TILE_WAIT_MS) break;
    await sleep(HOME_TILE_POLL_MS);
  }

  const waited = `after ${Math.round((Date.now() - start) / 1000)}s`;
  // `rows` is the LAST pass's view of Home, so the dump says what the scan gave up
  // against rather than only what it wanted.
  const diag = {
    kind: FAILURE_KINDS.HOME_LIBRARY_TILE_NOT_FOUND,
    label: `home library tile (${collectionType})`,
    waitedMs: Date.now() - start,
    observed: { collectionType, libraryId, rows },
  };
  if (libraryId) {
    throw await diagnosedError(
      `home library tile id="${libraryId}" (collectionType="${collectionType}") not found ${waited}`,
      diag,
    );
  }
  if (matches.length === 0) {
    throw await diagnosedError(
      `home library tile collectionType="${collectionType}" not found ${waited}`,
      diag,
    );
  }

  // AMBIGUOUS: refuse rather than silently pick the first tile. The seeding side
  // resolves via /UserViews order and this resolves via Home tile order, so "the
  // first one" means DIFFERENT libraries on each side. A caller that omits
  // libraryId has not chosen the first match, it has forgotten to pass one; a
  // comment saying so was not enough, hence a throw. Self-limiting: it can only
  // fire where the ambiguity is real, so a one-library-per-type server (the demo
  // server, `demos/`) never trips it.
  const named = [];
  for (const m of matches) {
    const id = await getVal(`${list}.content.${m.row}.${m.col}.id`);
    const title = await getVal(`${list}.content.${m.row}.${m.col}.title`);
    named.push(`${title} (${id})`);
  }
  // Not a timeout: a fail-fast that already names its own cause and lists the
  // ambiguous libraries. More waiting cannot resolve it, and a device-state dump
  // would add nothing to the diagnosis.
  // eslint-disable-next-line no-restricted-syntax -- fail-fast, cause already named
  throw new Error(
    `home library tile collectionType="${collectionType}" is AMBIGUOUS — ` +
      `${matches.length} libraries match: ${named.join(', ')}. ` +
      'Pass a libraryId (libraryIdFor(ctx.libraries, collectionType)) so the nav ' +
      'targets the same library the seed did.',
  );
}

/**
 * home -> focus the library tile of `collectionType` -> OK -> its library grid.
 * Drives the HomeRows RowList focus to the resolved [row, col] by reading
 * `rowItemFocused` and stepping Down/Up then Right/Left (guarded so it can't
 * overshoot), independent of how the demo account has arranged its Home screen.
 */
export async function navLibraryByType(collectionType, libraryId = null) {
  // VERIFY WHAT OPENED, and not only that something opened.
  //
  // Everything before the press is a claim about where focus IS. The grid's own
  // `parentItem.id` is the app's answer to "which library is this", the one reading
  // that cannot be argued with, because `HomeRows.itemSelected` resolves the pressed
  // item as `getItemAtIndices(m.top.rowItemSelected)` and hands that NODE to the route.
  //
  // Measured on `.178` 2026-08-23:
  //   asked=tvshows/a656b907… -> grid=Movies(f137a2dd…) tile0=Movie:The Boy in the Plastic Bubble
  // Every downstream gate passed (a real grid, it loads, its tile 0 opens a real
  // detail) and the run failed several navs later asking for a `Season` row on a Movie.
  //
  // WHY the press landed wrong is not established; see `pressProbe` for the leading
  // hypothesis and the reading that would confirm it. This check does not depend on
  // knowing: it compares outcomes, so it holds whatever the cause turns out to be.
  //
  // One reading per attempt, accumulated across them: which attempt saw a mid-flight
  // row is the whole question, so a single attempt's reading would not answer it.
  const probes = [];
  for (let attempt = 1; ; attempt++) {
    probes.push(await openLibraryByType(collectionType, libraryId));
    await waitGridLoaded(`${collectionType} grid`);

    const openedId = await getActiveVal('parentItem.id');
    // No id to check against (an id-less caller), so nothing to verify; keep the
    // previous behaviour rather than inventing a weaker check.
    if (!libraryId) break;
    if (openedId === libraryId) {
      // A recovered wrong turn must ANNOUNCE itself. `focusOverhangIcon` warns on its
      // re-press for the stated reason that a harness which quietly recovers can mask
      // the very regression a run exists to catch, and the same applies here twice
      // over, because the retry's efficacy is itself unproven. A silent success is
      // indistinguishable in the record from the event never happening, so we would
      // never learn either how often this fires or whether backing out actually helps.
      if (attempt > 1) {
        const detail =
          `${collectionType}: opened the wrong library on attempt ${attempt - 1} and ` +
          `recovered on attempt ${attempt} (asked for id="${libraryId}"). ` +
          `Pre-press readings per attempt: ${probes.map(formatPressProbe).join(' | ')}`;
        // RECORDED, and not only printed. The warn is for whoever is watching the run;
        // the record is what makes "does this ever fire, and how often" answerable
        // across runs. It is folded into the never-reset ledger at close, and
        // surfaces as its own end-of-run summary line. A `console.warn` alone dies
        // with the scrollback (`tests/rta/lib/registry.js` says so in as many
        // words), and this event leaves no other trace: the step SUCCEEDED.
        recordRecovery({
          at: new Date().toISOString(),
          what: `library nav (${collectionType})`,
          detail,
          observed: { collectionType, wanted: libraryId, attempts: attempt, probe: probes },
        });
        console.warn(
          `[nav] ${detail}. This is the recovery path in \`navLibraryByType\` — worth ` +
            'investigating why the press landed wrong (see `pressProbe`).',
        );
      }
      break;
    }

    // The field did not resolve at all. That is a harness/app-shape problem, not a wrong
    // library, and retrying it three times would report the app as having opened
    // something it did not. Tell "wrong" from "not there yet", the
    // rule `tests/rta/lib/CLAUDE.md` states for the scan, applied to the outcome check.
    if (openedId === undefined) {
      throw await diagnosedError(
        `library grid identity unreadable: asked for ${collectionType} id="${libraryId}" ` +
          'and the opened view did not answer `parentItem.id` at all. Every library grid ' +
          'is a BaseGridView, which declares `parentItem` — so this is a view that is not ' +
          'one, or a keyPath that has moved, rather than the wrong library.',
        {
          kind: FAILURE_KINDS.LIBRARY_OPENED_MISMATCH,
          label: `library grid identity (${collectionType})`,
          observed: { collectionType, wanted: libraryId, openedId: null, probe: probes },
        },
      );
    }

    const openedName = await getActiveVal('parentItem.name');
    if (attempt >= LIBRARY_OPEN_ATTEMPTS) {
      throw await diagnosedError(
        `opened the wrong library: asked for ${collectionType} id="${libraryId}" ` +
          `but the grid that opened is "${openedName ?? '?'}" id="${openedId ?? '?'}" ` +
          `(${attempt} attempts) — pre-press readings per attempt: ` +
          `${probes.map(formatPressProbe).join(' | ')}`,
        {
          kind: FAILURE_KINDS.LIBRARY_OPENED_MISMATCH,
          label: `library grid identity (${collectionType})`,
          observed: {
            collectionType,
            wanted: libraryId,
            openedId,
            openedName,
            attempts: attempt,
            probe: probes,
          },
        },
      );
    }
    // Back out to Home and try the whole scan/walk/press again. DETECTION is proven
    // (forcing the walk onto another tile makes this fire); RECOVERY is not. The
    // forcing experiment pinned the wrong column on every attempt, so it could only
    // ever fall through to the throw, and no organic recurrence has been observed
    // either way. The warning above is what will settle it.
    await backToHome(`${collectionType} retry`);
  }
}

/**
 * Leave the current view for Home, and confirm we actually got there.
 *
 * A bare `press(Back)` is not enough. `sgrouter_showView`'s `finally` restores focus
 * BEFORE dispatching `NavigationEnd`, so a key sent in that window is rejected by
 * `_goBack` and swallowed, measured twice on `.178` (see `resendDroppedKeys`, which
 * exists for exactly this).
 *
 * **What is different about this helper is the RECOVERY, not the detection.** `waitHome()`
 * used to be unable to tell a lost Back from an arrival, and that was the original reason
 * to reach for this; it no longer is. Its first gate now polls
 * `activeRoutedView.subtype() === 'Home'`, so a swallowed Back fails there, by name, at
 * the site that lost it. What `waitHome()` still will not do, because it is
 * shared by 30-odd call sites, is send a key to fix it. This helper does, and that is the
 * whole of what it adds.
 *
 * The resend re-sends the key actually owed, and only while the active view is neither Home
 * nor a sign-in view. Back at Home's history root opens the exit prompt
 * (`JRScene.showExitConfirmation()`), so no Back is sent once Home is the active view, even
 * when focus is on the overhang rather than in Home's rows. Before any wait, one batched read
 * checks what a left-over state would stall: an open overlay dialog throws, naming its
 * subtype, and so does the Favorites tab selected with no rows, where a reuse has no
 * row to reach Home's tab from. A left-over state costs a read, not a timeout.
 *
 * ## ⚠️ It never presses Back on a sign-in view
 *
 * Back on a sign-in view (`SIGN_IN_VIEWS`) never leads to Home, and on the user picker it
 * is destructive: `UserSelect.onKeyEvent` treats Back as *change server*, and the
 * coordinator deletes the saved server and routes to `/server`, so one stray Back signs the
 * device out. So the helper throws, naming the view, when it finds one active before the
 * first press or between presses. `startFrom()` turns that throw into a cold restart.
 *
 * Tried and reverted 2026-09-06: four navs (`navHomeReturn`, `navSearchReturn`, the two
 * cell sweeps) were routed through an older version of this helper, which re-pressed Back
 * until focus was inside Home's rows whatever screen was showing. The run came back signed
 * out on `SetServerScreen`, because the re-press landed on the user picker. Those navs keep
 * `waitHome()`, which detects a lost Back without sending a key.
 *
 * Callers: the library-retry path, which runs after a wrong grid opened, and `startFrom()`
 * ([`launch.js`](launch.js)), which runs from wherever the previous test ended.
 */
export async function backToHome(label) {
  const first = await activeView();
  refuseSignInView(first, label);
  // An unreadable view counts as "not Home" for this opening press.
  if (first !== 'Home') await press(ecp.Key.Back);
  let ticked = false;
  const landed = await waitFor('subtype()', (v) => v === 'Home' || SIGN_IN_VIEWS.has(v), {
    read: getActiveVal,
    timeout: 12000,
    interval: 350,
    action: async () => {
      // The first tick's press is already in flight, as in `resendUntilFocused`.
      if (!ticked) {
        ticked = true;
        return;
      }
      // An unreadable view counts as Home here, so a failed read never sends a key it
      // cannot justify.
      const view = await activeView();
      if (view !== undefined && view !== 'Home' && !SIGN_IN_VIEWS.has(view)) {
        await press(ecp.Key.Back);
      }
    },
    label: `back to Home (${label})`,
  });
  refuseSignInView(landed, label);
  // Only one of Home's two row lists is in the scene, so both candidates ride in the batch
  // and whichever answered is the active list's row count.
  const [rows0, rows1] = homeListKeyPaths('content.getChildCount()');
  const batch = await odc.getValues({
    requests: {
      dialog: { base: 'scene', keyPath: '#jrDialog.subtype()' },
      tab: { base: 'global', keyPath: 'activeRoutedView.selectedTabId' },
      rows0: { base: 'scene', keyPath: rows0 },
      rows1: { base: 'scene', keyPath: rows1 },
    },
  });
  const read = (name) => (batch?.results?.[name]?.found ? batch.results[name].value : undefined);
  const dialog = read('dialog');
  if (typeof dialog === 'string' && dialog) {
    // eslint-disable-next-line no-restricted-syntax -- fail-fast that names its cause
    throw new Error(`backToHome found a dialog open on Home: ${dialog}`);
  }
  const rows = [read('rows0'), read('rows1')].find((v) => typeof v === 'number');
  if (read('tab') === 'favorites' && !(typeof rows === 'number' && rows > 0)) {
    // eslint-disable-next-line no-restricted-syntax -- fail-fast that names its cause
    throw new Error(`backToHome found the Favorites tab empty: no row to reach Home's tab from`);
  }
  await waitHome();
}

/**
 * Routed views where Back never leads to Home. Each one's `onKeyEvent` hands Back to the
 * sign-in coordinator (`preLoginIntent`) or rescans for servers, and on `UserSelect` that
 * deletes the saved server.
 */
export const SIGN_IN_VIEWS = new Set(['UserSelect', 'LoginScene', 'SetServerScreen']);

/** The active routed view's subtype, or undefined when it cannot be read. */
async function activeView() {
  const view = await getActiveVal('subtype()').catch(() => undefined);
  return typeof view === 'string' ? view : undefined;
}

function refuseSignInView(view, label) {
  if (SIGN_IN_VIEWS.has(view)) {
    // eslint-disable-next-line no-restricted-syntax -- fail-fast that names its cause
    throw new Error(
      `backToHome (${label}) will not press Back on ${view}: Back there never leads to Home`,
    );
  }
}

/**
 * What the device reported in the instant before the OK press, kept so a wrong turn can
 * say what it was standing on.
 *
 * ## The hypothesis this exists to settle
 *
 * `HomeRows.populateRowFromData` updates a row's children IN PLACE (`appendChildren`
 * the new tiles, then `removeChildIndex` down over the old ones), and its own comment
 * concedes the shape is a mitigation for RowList focus movement ("Append new items
 * BEFORE removing old ones to avoid a momentary empty-row state that would cause the
 * RowList to shift focus"). It runs for the library row via `populateLibraryRow`, on
 * Home refresh and not only on first load.
 *
 * During that window the row briefly holds `oldCount + n` children and the focused index
 * still points into the OLD range, which the removal loop then deletes. That fits every
 * observation: intermittent, and invisible to a content-by-index check, because once the
 * swap completes index N holds the same library it held before, which is exactly why
 * the tile-index guard this branch first shipped could pass and the press still land
 * wrong. It is not demonstrated. Two readings would settle it:
 *
 *   childCount  `2n` (or anything but the steady-state count) means the swap was mid-flight
 *   focused     a value that differs from the index the walk gated on means focus moved
 *
 * Both are read scene-rooted, in ONE batch, because they are the pair the swap changes
 * together. Read sequentially, they can straddle the very mutation being diagnosed.
 * Cost is one round trip per attempt (~5 ms), on the success path, which buys the only
 * chance of catching an intermittent event that no one can reproduce on demand.
 */
async function pressProbe(list, { row, col }) {
  // Never let the reading fail the nav it is observing. `getVals` throws when the
  // batch itself fails, on purpose, because for an ASSERTION a half-answered
  // screen must not read as a screen of missing fields. This is not an assertion:
  // it is instrumentation on the SUCCESS path of every library nav, so the same
  // throw would turn a transient ODC hiccup into a failed nav that was otherwise
  // fine. Diagnostics may not break the thing they diagnose; an absent reading
  // costs a `?` in a message that only prints when something else already went
  // wrong.
  //
  // ONE batch, not five reads: ODC loops a `getValues` inside a single on-device
  // message, so this is one observation of Home rather than five spread across
  // ~27 ms of a screen that is by hypothesis MUTATING. Reading them sequentially
  // would let the very row swap under investigation happen mid-reading and produce
  // an incoherent record: an instrument that cannot be trusted about the thing it
  // was built to catch.
  try {
    const [focused, childCount, tileId, rowCount, sectionId] = await getVals([
      `${list}.rowItemFocused`,
      `${list}.content.${row}.getChildCount()`,
      `${list}.content.${row}.${col}.id`,
      `${list}.content.getChildCount()`,
      `${list}.content.${row}.sectionId`,
    ]);
    return { focused, childCount, tileId, rowCount, sectionId };
  } catch {
    return {};
  }
}

/**
 * What Home actually SELECTED, read after the press.
 *
 * This is the half the earlier attempt was missing. A gate on the tile's content at the
 * walked-to coordinates was tried here and PASSED while the press still opened Movies,
 * so whatever moves, moves in a window a pre-press reading cannot see. Bracketing the
 * press is what separates the two candidate mechanisms:
 *
 *  - `selected` DIFFERENT from the coordinates we walked to  -> focus/selection moved
 *    between the probe and the press, and the tile we aimed at was never pressed.
 *  - `selected` the SAME but `selectedId` not the library we asked for -> the row's
 *    CONTENT changed under fixed coordinates, that is, the row swap
 *    (`HomeRows.insertLatestMediaSkeletons` inserts latest-media rows MID-LIST).
 *
 * Home is suspended by the time this runs, which is exactly why the reads are
 * scene-rooted: under sgRouter's default `suspendMode: "hide"` a suspended view stays in
 * the scene tree, so `#homeRows` still resolves. `getActiveVal` would follow the grid
 * that opened and answer about the wrong node.
 *
 * Two round trips rather than one, because the second batch's keyPaths are built from the
 * first batch's answer. ~11 ms on `.177`, on roughly six library navs per suite.
 */
async function selectionProbe(list) {
  try {
    const [selected] = await getVals([`${list}.rowItemSelected`]);
    if (!Array.isArray(selected)) return { selected };
    const [selectedId, selectedType] = await getVals([
      `${list}.content.${selected[0]}.${selected[1]}.id`,
      `${list}.content.${selected[0]}.${selected[1]}.collectionType`,
    ]);
    return { selected, selectedId, selectedType };
  } catch {
    return {};
  }
}

const formatPressProbe = (p, i) =>
  `#${i + 1} focused=${JSON.stringify(p.focused ?? null)} rowChildCount=${p.childCount ?? '?'}` +
  ` aimedAt=${JSON.stringify(p.aimedAt ?? null)} tileId=${p.tileId ?? '?'}` +
  ` rows=${p.rowCount ?? '?'} section=${p.sectionId ?? '?'}` +
  ` selected=${JSON.stringify(p.selected ?? null)} selectedId=${p.selectedId ?? '?'}` +
  ` selectedType=${p.selectedType ?? '?'}`;

/**
 * Walk to the matching library tile on Home and leave it focused.
 */
export async function focusHomeLibraryTile(collectionType, libraryId = null) {
  await waitHome();
  // Focus must be INSIDE the row list before walking it. `rowItemFocused` RETAINS its
  // last value when the RowList doesn't hold focus, so a walk started while focus is
  // still elsewhere reads a stale [0,0] forever, sends its presses to whatever does
  // hold focus, and then times out blaming the tile, which is what
  // `home library tile col N (...) (last=[0,0])` actually means. No action here on
  // purpose: focus lands in the rows on its own once Home is up, and pressing keys at
  // a component we have not located yet is how the OSD navs got this wrong.
  await waitFocusInHomeContent();

  // Resolved ONCE for the whole nav rather than per poll tick: every helper below reads the
  // same list, and `waitHome()` above has already proved Home is the active view, so the
  // answer cannot change underneath them (only a tab change moves it, and no spec changes
  // tabs). One round trip for the nav instead of one per scan pass.
  const list = await homeListId();

  const tile = await findHomeLibraryTile(list, collectionType, libraryId);
  const walk = await walkHomeRowsTo(list, tile, collectionType);
  return { list, tile, walk };
}

/**
 * Open the library without waiting for it to load. Use this to observe intermediate
 * states such as the Genres skeleton. Use navLibraryByType when the view must settle.
 *
 * `key` is what is pressed on the tile: OK opens the library, Play quick-plays it.
 */
export async function openLibraryByType(
  collectionType,
  libraryId = null,
  { key = ecp.Key.Ok } = {},
) {
  const { list, tile, walk } = await focusHomeLibraryTile(collectionType, libraryId);
  // The probe is the only thing between the walk's last read and the press, and it is
  // not a gate on purpose: an earlier revision of this branch did gate here, on the
  // tile's content matching at the walked-to coordinates, and that guard passed while
  // the press still opened Movies. Content-by-index cannot see this: after a row swap
  // completes, index N holds the same library it held before. So the reading is kept
  // and the judgement is made on the OUTCOME instead, by `navLibraryByType`.
  const probe = await pressProbe(list, tile);
  // Where the walk AIMED against where focus actually sits one read before the press.
  // They disagree when a key landed AFTER the wait that sent it had already returned:
  // the over-press shape measured on the column axis on `.177` 2026-09-07. Both axes now
  // walk through `scrollFocus` (the row axis in stepped mode, see `walkHomeRowsTo`), so
  // this record is what would show either of them regressing.
  //
  // Costs nothing: `pressProbe` already batches this reading and `aimedAt` is already
  // carried on the return. What was missing is that nothing COMPARED them on a green
  // run. The recovery record in `navLibraryByType` is outcome-level and strictly
  // narrower: it fires only when a wrong library actually OPENED and the caller
  // supplied an id, so drift that still landed on the right library, and any drift at
  // all on an id-less nav, left no trace anywhere.
  //
  // Recorded, not gated, for the same reason `pressProbe` is not a gate: this is the
  // success path of every library nav, and an instrument may not fail the thing it
  // observes. `axis` says which half drifted.
  if (
    Array.isArray(probe.focused) &&
    (probe.focused[0] !== tile.row || probe.focused[1] !== tile.col)
  ) {
    const rowOff = probe.focused[0] !== tile.row;
    const colOff = probe.focused[1] !== tile.col;
    const detail =
      `${collectionType}: the walk aimed at [${tile.row},${tile.col}] but focus was at ` +
      `[${probe.focused}] one read before the press — a key landed after the wait that ` +
      'sent it had already returned.';
    recordRecovery({
      at: new Date().toISOString(),
      what: `home tile walk drift (${collectionType})`,
      detail,
      observed: {
        collectionType,
        aimedAt: [tile.row, tile.col],
        landedOn: probe.focused,
        axis: rowOff && colOff ? 'both' : rowOff ? 'row' : 'column',
        colPressed: walk?.pressed,
        colRecovered: walk?.recovered,
      },
    });
    console.warn(`[nav] ${detail}`);
  }
  await press(key);
  // Read what Home SELECTED, and not only what we aimed at. `aimedAt` is carried alongside so
  // the record compares the two without a reader having to reconstruct the intent.
  return {
    ...probe,
    aimedAt: [tile.row, tile.col],
    colPressed: walk?.pressed,
    colRecovered: walk?.recovered,
    ...(await selectionProbe(list)),
  };
}

/**
 * Walk focus to a Home tile at `{row, col}`: rows first, then columns, both through
 * `scrollFocus`.
 *
 * ## Why the two halves are not configured the same
 *
 * The COLUMN half uses `scrollFocus`'s burst. The ROW half uses its stepped mode: one key
 * in flight at a time, the next chosen only after the index has visibly left its pre-press
 * value. The axes differ in what a surplus key costs. The column axis is bounded on both
 * sides by the row itself, so a stray Right lands on a neighbor tile. The row axis is not
 * bounded: `Home.onKeyEvent` releases focus to the OVERHANG on Up from row 0 (the whole
 * reason `walkHomeToFirstRow` exists), so a surplus Up leaves Home entirely while
 * `rowItemFocused` keeps RETAINING its last value, which nothing downstream can see. A
 * burst computes its keys from one index read, so it is the wrong shape there. A
 * read-then-press loop on a fixed tick double-presses whenever a key takes longer than the
 * tick to show, which is why the row half waits for each key.
 */
async function walkHomeRowsTo(list, { row, col }, collectionType) {
  await scrollFocus({
    keyPath: `${list}.rowItemFocused`,
    target: row,
    forwardKey: ecp.Key.Down,
    backKey: ecp.Key.Up,
    select: (v) => (Array.isArray(v) ? v[0] : undefined),
    read: getVal,
    stepped: true,
    within: list,
    interval: 150,
    timeout: 12000,
    label: `home library row ${row} (${collectionType})`,
  });
  // The COLUMN walk goes through `scrollFocus`, and that is the fix for a measured defect
  // rather than a tidy-up. The loop this replaces decided whether to press from its OWN
  // read of `rowItemFocused`, a field that LAGS the device, so it could press on top of a
  // key already in flight: read [0,1] while the device was already at [0,2], press Right,
  // and the predicate's own read then returns [0,2] and satisfies the wait, leaving an
  // extra Right in flight that lands after the caller's probe and before its `Ok`.
  //
  // Captured on `.177` 2026-09-07 with the press bracketed (run 4 of 4): focus reported
  // [0,2], the tile at [0,2] was the music library asked for, Home's row structure was
  // unchanged, and `rowItemSelected` came back [0,3], opening playlists. That is also why
  // an earlier content-at-coordinates gate passed while the press still opened the wrong
  // library: the gate read the right cell, and the press landed on the next one.
  //
  // `scrollFocus` sends the exact distance as one burst and re-presses only for a key it
  // takes as dropped (the index still for `STEPPED_DROP_WAIT_MS`), and it waits out a re-sent
  // key's late copy, so it does not end past the tile. The rule is in
  // `tests/rta/lib/CLAUDE.md` ("A walk presses through `scrollFocus`").
  //
  // `recovered` is returned so the fix stays measurable: it counts keys this walk had to
  // re-send, which is the number that should now be the only source of drift here.
  return scrollFocus({
    keyPath: `${list}.rowItemFocused`,
    target: col,
    forwardKey: ecp.Key.Right,
    backKey: ecp.Key.Left,
    select: (v) => (Array.isArray(v) ? v[1] : undefined),
    read: getVal,
    label: `home library tile col ${col} (${collectionType})`,
  });
}

/**
 * A library grid is "loaded" once BaseGridView says so: its `loadState` interface
 * field reaches "loaded" (usable content on screen) or "empty" (zero ITEMS). Accepting
 * the empty-state lets the same nav capture empty views instead of timing out on them.
 * "failed" (the first page never arrived) ends the wait too, and throws
 * `grid-load-failed`. It is final until someone presses Try again.
 *
 * "empty" is two different screens, because both branches measure it in items:
 *  - grid path: the "No Items" message, a real capture-worthy screen (for example the
 *    Networks view on a server whose shows have no network);
 *  - genre RowList path: titled rows are drawn but every one is childless (all the
 *    per-genre sample fetches failed), so `emptyText` stays hidden and the screen
 *    reads as broken. This is not fixed yet.
 * `assertGenreRowsOwnTheirItems` (screens.js) is what catches the second case for
 * `moviesLibraryGenres`; this wait does not, so a genre capture without
 * that assertion will pass through it.
 *
 * One atomic read of the app's own state, not inferred from content
 * internals: the previous shape (child counts + sniffing row 0's first cell type)
 * raced its two reads, re-declared the skeleton sentinel across the JS/BS boundary,
 * and assumed "row 0 filled" implies "all rows filled", which the decision record
 * `genre-skeletons-batched-not-per-row` explicitly reserves the right to break
 * (per-row fill tripwire). The Genres view's intermediate "skeleton" stage never
 * satisfies this wait, so the genre-row assertion and the store screenshots (which
 * share this nav) only ever see real rows.
 *
 * Scoped to the active routed view (getActiveVal): `loadState` recurs on every
 * BaseGridView, and a suspended view can still be in the scene tree (see getActiveVal).
 *
 * ## Why this is a `waitFor` and not its own loop
 *
 * It hand-rolled the poll until 2026-09-05, for no reason that survived being written
 * down: one keyPath, one predicate, one reader, throws on timeout, the shape `waitFor`
 * exists for. Keeping its own copy cost it the read-failure attribution every other wait
 * gained (a raw `getActiveVal` swallows a transport failure to `undefined`, so a device
 * that stopped answering and a grid that never loaded both reported
 * `last loadState=undefined`, the #785 ambiguity, in the one wait not covered by the fix
 * for it), and it sat outside `jellyrock-rta/wait-justified`, which is what checks that a
 * polled field is not a one-shot pulse.
 *
 * The conversion waited on `waitFor` accepting a `kind`, and that was not a formality:
 * without it this timeout would have been recorded as `wait-for-timeout` and merged into
 * the bucket every other wait shares. `FAILURE_KINDS` keeps `grid-load-timeout` separate
 * because a grid that never finishes loading has a different cause and a different fix
 * from a wait that timed out on any other field, and the flake baseline groups by that
 * slug.
 *
 * `timeout` and `interval` are stated rather than inherited. The old loop hardcoded a
 * 500 ms tick, so leaving it to `waitFor`'s default would tie this wait's cadence to a
 * number chosen for other call sites, the drift that cost `waitFocusInside` six sites
 * their intervals in Phase 2.
 */
export async function waitGridLoaded(label, timeout = 20000) {
  let state;
  await waitFor(
    'loadState',
    (v) => {
      state = v;
      return v === 'loaded' || v === 'empty' || v === 'failed';
    },
    {
      label,
      timeout,
      interval: 500,
      read: getActiveVal,
      kind: FAILURE_KINDS.GRID_LOAD_TIMEOUT,
    },
  );
  // A failed load is final (the grid waits for Try again), so name it now rather than let the
  // caller's next step time out blaming something else.
  if (state === 'failed') {
    throw await diagnosedError(`${label}: the grid showed its load-failure state`, {
      kind: FAILURE_KINDS.GRID_LOAD_FAILED,
      label,
      observed: { loadState: state },
    });
  }
}

/** home -> Movies library grid (hardened against Home-layout changes). */
export async function navLibraryGrid(ctx) {
  await navLibraryByType('movies', libraryIdFor(ctx?.libraries, 'movies'));
}

/** TV / Shows library grid. */
export async function navTvLibrary(ctx) {
  await navLibraryByType('tvshows', libraryIdFor(ctx?.libraries, 'tvshows'));
}

/** Music library grid (default view). */
export async function navMusicLibrary(ctx) {
  await navLibraryByType('music', libraryIdFor(ctx?.libraries, 'music'));
}

/** Playlists library grid. */
export async function navPlaylistsLibrary(ctx) {
  await navLibraryByType('playlists', libraryIdFor(ctx?.libraries, 'playlists'));
}

/** The nav to a library of `collectionType`, on the tab the screen's `view` seeds. */
export function navLibrary(collectionType) {
  return (ctx) => navLibraryByType(collectionType, libraryIdFor(ctx?.libraries, collectionType));
}

/** Home videos and photos library -> its first folder that holds a video. */
export async function navHomeVideoFolder(ctx) {
  const libraryId = libraryIdFor(ctx?.libraries, 'homevideos');
  const folderId = await firstVideoFolder(ctx.session, libraryId);
  await navLibraryByType('homevideos', libraryId);
  await pressGridTile(await gridTileIndexOf(folderId, 'homevideos'));
  // The library under it stays loaded, so ask which one is on show before asking if it loaded.
  await waitFor('parentItem.id', (id) => id === folderId, {
    label: 'the home video folder opened',
    timeout: 15000,
    read: getActiveVal,
  });
  await waitGridLoaded('the home video folder');
}

/**
 * Live TV library -> its TV guide, with focus in it and its first channel's programs drawn. The
 * `view` seeds the guide tab, whose `loadState` says nothing about the programs.
 */
export async function navTvGuide(ctx) {
  await navLibraryByType('livetv', libraryIdFor(ctx?.libraries, 'livetv'));
  await waitFocusInside('#scheduleGrid', { label: 'focus in the TV guide', timeout: 20000 });
  await waitFor('#scheduleGrid.content.0.getChildCount()', hasChildren, {
    label: "the first channel's programs",
    timeout: 20000,
    read: getActiveVal,
  });
}

/** Down or Up in the TV guide to the row of the channel `channelId`. */
async function walkGuideTo(channelId) {
  const count = await getActiveVal('#scheduleGrid.content.getChildCount()');
  const ids = await getActiveVals(
    Array.from({ length: count }, (_, i) => `#scheduleGrid.content.${i}.id`),
  );
  await scrollFocus({
    keyPath: '#scheduleGrid.channelFocused',
    target: ids.indexOf(channelId),
    forwardKey: ecp.Key.Down,
    backKey: ecp.Key.Up,
    read: getActiveVal,
    label: `the guide on channel ${channelId}`,
    timeout: 15000,
  });
}

/** TV guide -> the series on now -> its details, with focus on View Channel. */
export async function navGuideProgram(ctx) {
  await navTvGuide(ctx);
  const program = await seriesOnNow(ctx.session);
  await walkGuideTo(program.ChannelId);
  await waitFor('#overview.text', (text) => text === program.Overview, {
    label: `the details of ${program.Name}`,
    timeout: 20000,
    read: getActiveVal,
  });
  await press(ecp.Key.Ok);
  await waitFocusInside('#viewChannelButton', { label: 'View Channel', timeout: 15000 });
}

/** TV guide -> its Filter menu -> Favorites, with focus back in the guide. */
export async function navGuideFavorites(ctx) {
  await navTvGuide(ctx);
  await openLibraryChipMenu('filter');
  // Favorites is the menu's one row
  await pickListDialogRow(0, 'Favorites');
  await waitFor('#scheduleGrid.content.getChildCount()', (n) => n === ctx.favoriteChannels.length, {
    label: 'the guide listing the favorite channels',
    timeout: 30000,
    read: getActiveVal,
  });
  await press(ecp.Key.Back);
  await waitDialogClosed('the Filter menu after Favorites');
  await waitFocusInside('#scheduleGrid', {
    label: 'the guide after Favorites',
    timeout: 20000,
    action: resendUntilFocusInside(ecp.Key.Down, '#scheduleGrid'),
  });
}

/**
 * TV guide -> a voice search in it. The firmware writes the spoken words to the voice box, so
 * `arrange` stands in for it.
 */
export async function navGuideVoiceSearch(ctx) {
  await navTvGuide(ctx);
  const words = resolveProgramsQuery();
  const { length } = await voiceMatches(ctx.session, words, readGuideSoonSeconds() * 1000);
  await arrange('#VoiceBox.text', words, { from: 'scene' });
  await waitFor('#headerStrip.#narrowedBy.text', (text) => text === `Filtered by: ${words}`, {
    label: `the guide narrowed to "${words}"`,
    timeout: 30000,
    read: getActiveVal,
  });
  // The strip names the words before the guide has loaded again, so wait for its channels too
  await waitFor('#scheduleGrid.content.getChildCount()', (n) => n === length, {
    label: `the guide listing the channels for "${words}"`,
    timeout: 30000,
    read: getActiveVal,
  });
  await waitFor('#headerStrip.#count.text', (text) => text === `1 of ${length}`, {
    label: `the strip counting the channels for "${words}"`,
    timeout: 30000,
    read: getActiveVal,
  });
}

/** Live TV library -> its Channels tab -> the page of the channel that has a series on now. */
export async function navChannelPage(ctx) {
  const { ChannelId } = await seriesOnNow(ctx.session);
  await navLibrary('livetv')(ctx);
  await openFirstGridTileDetail('channel', { itemId: ChannelId });
}

/** Live TV library -> the page of the channel `channelId` -> **Watch**. */
async function pressWatch(ctx, channelId) {
  await navLibrary('livetv')(ctx);
  await openFirstGridTileDetail('channel', { itemId: channelId });
  await focusDetailButton('watchChannelButton');
  await press(ecp.Key.Ok);
}

// Longer than a screen is checked or drawn for.
const HOLD_CONTROLS_SECONDS = 600;

/**
 * Open the controls over the channel `channelId`, once it plays at the live edge. They hide after
 * 5 s of playing with no key, so they are told to stay: pausing would hold them too, but a paused
 * viewer is no longer live.
 */
async function openLiveControls(channelId) {
  await waitFor('state', (state) => state === 'playing', {
    label: `the channel ${channelId} playing`,
    timeout: 90000,
    read: readPlayer(channelId),
  });
  await arrange(`#${channelId}.#osd.inactiveTimeout`, HOLD_CONTROLS_SECONDS, { from: 'scene' });
  await waitOsdUp(`the controls of ${channelId}`, { itemId: channelId });
  await waitFor('#osd.#videoRemainingTime.text', (text) => text === 'LIVE', {
    label: `the channel ${channelId} live`,
    timeout: 20000,
  });
}

/** A channel's page -> **Watch** -> the channel playing live, with the player's controls up. */
export async function navLivePlayer(ctx) {
  const { ChannelId } = await seriesToWatch(ctx.session);
  await pressWatch(ctx, ChannelId);
  await openLiveControls(ChannelId);
}

/**
 * A channel playing -> a channel beside it and back, with the controls' previous and next buttons.
 * Ends with focus on the button that came back.
 */
export async function navLiveChangeChannel(ctx) {
  const guide = await channels(ctx.session);
  const { ChannelId } = await seriesToWatch(ctx.session);
  const stops = await stoppingChannel(ctx.session);
  const steps = thereAndBack(guide, ChannelId, stops?.Id);
  await pressWatch(ctx, ChannelId);
  await openLiveControls(ChannelId);
  // The buttons do nothing until the player has listed the channels.
  await waitFor('getCount()', (count) => count === guide.length, {
    label: 'the player listing the channels',
    timeout: 20000,
    read: async () =>
      (await odc.callFunc({ base: 'global', keyPath: 'queueManager', funcName: 'getCount' })).value,
  });
  for (const { button, channelId } of steps) {
    await walkToOsdButton(button, `the ${button} button`);
    await press(ecp.Key.Ok);
    await openLiveControls(channelId);
  }
  await walkToOsdButton(steps.at(-1).button, 'the button that changed the channel');
}

/** A channel playing -> paused, so behind the broadcast, with focus on **LIVE**. */
export async function navLiveBehind(ctx) {
  await navLivePlayer(ctx);
  await press(ecp.Key.Play);
  await waitFor('#osd.#videoRemainingTime.text', (text) => /^-(\d+:)+\d+$/.test(text ?? ''), {
    label: 'the time behind live',
    timeout: 20000,
  });
  await walkToOsdButton('goToLive', 'LIVE focused');
}

/** The page of a channel that stops -> **Watch** -> the message that says its stream stopped. */
export async function navLiveChannelStopped(ctx) {
  const { Id } = await stoppingChannel(ctx.session);
  await pressWatch(ctx, Id);
  await waitFor('#jrDialog.dialogId', (id) => id === 'playback-error', {
    label: 'the message that the channel stopped',
    // It buffers what it was sent, then the app gives the channel up to a minute to send more.
    timeout: 180000,
  });
}

/** The tile fields of Home's row `sectionId`, once it holds an item of `type`: its index and ids. */
async function homeRowIds(sectionId, type) {
  const { rows } = await waitHomeRows((snap) => homeRow(snap, sectionId)?.firstType === type, {
    label: `Home's ${sectionId} row`,
  });
  const row = rows.findIndex((r) => r.sectionId === sectionId);
  const tiles = await readRowTiles(`${await homeListId()}.content.${row}`, ['id'], {
    readMany: getVals,
  });
  return { row, ids: tiles.map(({ id }) => id) };
}

/** Home -> its row `sectionId`, whose tiles are of `type`, with focus on its first tile. */
export const navHomeRow = (sectionId, type) => async () => {
  const { row } = await homeRowIds(sectionId, type);
  await focusHomeRow(row, sectionId);
};

/** Home -> the tile of `itemId` in the row `sectionId` -> its page. */
export async function openHomeTile(sectionId, type, itemId) {
  const { row, ids } = await homeRowIds(sectionId, type);
  const col = ids.indexOf(itemId);
  if (col < 0) {
    throw await diagnosedError(`Home's ${sectionId} row has no tile for ${itemId}`, {
      kind: FAILURE_KINDS.LISTING_MISMATCH,
      label: `Home's ${sectionId} row`,
      observed: { wanted: itemId, ids },
    });
  }
  await walkHomeRowsTo(await homeListId(), { row, col }, sectionId);
  await press(ecp.Key.Ok);
  await waitFor('#extrasGrid.parentId', (id) => id === itemId, {
    label: `the page of ${itemId}`,
    timeout: 20000,
    read: getActiveVal,
  });
  await waitFocusInside('#buttons', { label: `the page of ${itemId}: its buttons` });
  await waitSettled({ component: 'itemDetails', label: 'the item details settled' });
}

/** Home -> On Now -> the page of the series on now. */
export async function navProgramPage(ctx) {
  await openHomeTile('livetv', 'Program', (await seriesOnNow(ctx.session)).Id);
}

/** Home -> Active Recordings -> the page of the recording the screen made. */
export async function navRecordingPage(ctx) {
  await openHomeTile('activeRecordings', 'Recording', ctx.recordingId);
}

/** Home -> Search -> the TV programs that match, which are its only results. */
export const navSearchPrograms = () => navSearch({ query: resolveProgramsQuery() });

/**
 * Open the first tile of the currently-loaded grid and wait for its detail
 * screen. The grid focuses tile 0 on load, so a single OK opens a representative
 * item of that library's type (`#videoTitle` is the shared detail title node for
 * every item type). Used by the per-type detail screens that need only ONE example.
 * With `itemId`, opens that item's tile instead, and fails when the grid has no such tile.
 */
/**
 * What each library's first tile must open. `label` used to be an error string only;
 * making it an EXPECTATION is what lets the nav check its own outcome.
 *
 * A label with no entry is a fail-fast rather than a skipped check: a new caller has to
 * declare what it expects, or the gate would silently not apply to it.
 */
const FIRST_TILE_DETAIL_TYPES = Object.freeze({
  series: ['Series'],
  // The seeded landing view decides which: an Albums-view first tile opens a MusicAlbum,
  // an Artists / AlbumArtists-view first tile a MusicArtist. Both are correct here.
  music: ['MusicAlbum', 'MusicArtist'],
  playlist: ['Playlist'],
  collection: ['BoxSet'],
  photoAlbum: ['PhotoAlbum'],
  musicVideo: ['MusicVideo'],
  homeVideo: ['Video'],
  channel: ['TvChannel'],
});

/**
 * The index of the first grid tile whose item has a Primary image, given the image tags of
 * the loaded items in grid order. Returns 0 when none has one, so a server with no images
 * keeps opening the first tile.
 */
export function firstTileWithImage(tags) {
  const index = tags.findIndex((tag) => typeof tag === 'string' && tag.length > 0);
  return index < 0 ? 0 : index;
}

// How many of the grid's first tiles `withImage` reads. Only the first page of a library has
// loaded when the grid settles, and an image is expected within the first few tiles, so a cap
// keeps the read to one short batch. When none of them has an image the nav opens tile 0.
const IMAGE_TILE_SCAN_LIMIT = 24;

async function openFirstGridTileDetail(label, { withImage = false, itemId } = {}) {
  // GATE FOCUS BEFORE PRESSING, via the same helper the indexed callers use.
  //
  // This function pressed OK bare. `focusGridTile`'s own comment already spells out
  // why that is wrong ("grid LOADED is not grid FOCUSED", so an OK sent before focus
  // arrives goes to whatever does hold it) and records that the gate was once nested
  // under a `target <= 0` early return, "which left exactly the tile-0 callers
  // ungated". That was fixed inside `focusGridTile`; this function never called it, so
  // the three tile-0 navs went on pressing ungated. `focusGridTile(0)` is exactly the
  // gate with no walk, which is what these callers want.
  //
  // Observed cost, `.178` 2026-08-23: `seasonDetails` opened `The Boy in the Plastic
  // Bubble` (a MOVIE, from the Movies library) while navigating the Shows library,
  // and failed three navs later as "Season row not found". The Home-tile guard in
  // `openLibraryByType` had already confirmed the correct library tile was pressed, so
  // the stray OK is downstream of it: the grid had loaded but focus had not landed.
  let tileIndex = 0;
  if (itemId) {
    tileIndex = await gridTileIndexOf(itemId, label);
  } else if (withImage) {
    const [count] = await getActiveVals(['#itemGrid.content.getChildCount()']);
    const scan = Math.min(typeof count === 'number' ? count : 0, IMAGE_TILE_SCAN_LIMIT);
    if (scan > 0) {
      const tags = await getActiveVals(
        Array.from({ length: scan }, (_, i) => `#itemGrid.content.${i}.primaryImageTag`),
      );
      tileIndex = firstTileWithImage(tags);
    }
  }
  await focusGridTile(tileIndex);
  await press(ecp.Key.Ok);
  await waitFor('#videoTitle.text', (t) => typeof t === 'string' && t.length > 0, {
    label: `${label} detail title`,
    timeout: 20000,
  });

  // VERIFY WHAT OPENED. A title is not an identity: `navLibraryByType` confirms the GRID
  // it landed on by `parentItem.id` and retries a wrong one, but nothing checked that the
  // grid's CONTENT had caught up before this pressed a tile in it. So a recovered nav
  // could still open a detail belonging to the previous library, and the run would not say
  // so. It would fail later, somewhere else, describing something else.
  //
  // That is not hypothetical. `.178` 2026-09-06: a tvshows nav reported
  // `recovered on attempt 2`, this opened `The Boy in the Plastic Bubble` (a MOVIE), and
  // the failure surfaced ten seconds later as a confirm dialog that never appeared,
  // because `ItemDetails.onWatchedButtonPressed` only confirms for a Series and toggles a
  // Movie silently. The app was correct at every step; only the harness was lost.
  //
  // Polled rather than read once because `m.extrasGrid.type` is set when the extras chain
  // STARTS, not when the title lands, so a bare read here would race the load and report
  // `undefined` for a detail that is perfectly fine. Wrong content fails this on its
  // budget instead, naming what it actually found.
  const wanted = FIRST_TILE_DETAIL_TYPES[label];
  if (!wanted) {
    // eslint-disable-next-line no-restricted-syntax -- fail-fast, cause already named
    throw new Error(
      `openFirstGridTileDetail has no expected detail type for label "${label}". Add one ` +
        'to FIRST_TILE_DETAIL_TYPES — an unlisted label would skip the outcome check ' +
        'that stops a wrong-library nav opening the wrong detail unnoticed.',
    );
  }
  await waitFor('#extrasGrid.type', (t) => wanted.includes(t), {
    read: getActiveVal,
    label: `${label} detail is ${wanted.join(' or ')}`,
    timeout: 10000,
    interval: 500,
    kind: FAILURE_KINDS.DETAIL_TYPE_MISMATCH,
    observed: async () => {
      const [type, parentId, title] = await getActiveVals([
        '#extrasGrid.type',
        '#extrasGrid.parentId',
        '#videoTitle.text',
      ]);
      return { wanted, sawType: type, detailId: parentId, detailTitle: title };
    },
  });

  if (itemId) {
    await waitFor('#extrasGrid.parentId', (id) => id === itemId, {
      read: getActiveVal,
      label: `${label} detail is item ${itemId}`,
      timeout: 10000,
    });
  }

  await waitSettled({ component: 'itemDetails', label: 'the item details settled' });
}

/** The index of the loaded grid tile holding `itemId`, waiting for it to load. */
async function gridTileIndexOf(itemId, label) {
  const ids = await waitFor('#itemGrid.content.getChildCount()', (read) => read.includes(itemId), {
    label: `${label} grid tile ${itemId}`,
    timeout: 15000,
    read: async (countPath) => {
      const count = await getActiveVal(countPath);
      if (typeof count !== 'number' || count < 1) return [];
      return getActiveVals(Array.from({ length: count }, (_, i) => `#itemGrid.content.${i}.id`));
    },
  });
  return ids.indexOf(itemId);
}

/** Shows library -> first tile -> Series detail. */
export async function navSeriesDetails(ctx) {
  await navTvLibrary(ctx);
  await openFirstGridTileDetail('series');
}

/**
 * Music library -> the first tile with an image -> its detail, so the screen shows art on
 * any server that has some (tile 0 when none does). WHICH detail (MusicAlbum vs
 * MusicArtist) is decided by the seeded landing view: an Albums-view tile opens a
 * MusicAlbum; an Artists/AlbumArtists-view tile a MusicArtist. Both share this nav; the
 * screen entry's `view` selects the type.
 */
export async function navMusicDetail(ctx) {
  await navMusicLibrary(ctx);
  await openFirstGridTileDetail('music', { withImage: true });
}

/**
 * Music library, on Albums -> the page of the album the music player's pictures play, or of the
 * first album with a picture when the server has none to play.
 */
export async function navAlbumDetails(ctx) {
  const itemId = (await albumToPlay(ctx.session))?.album.Id;
  await navMusicLibrary(ctx);
  await openFirstGridTileDetail('music', { withImage: true, itemId });
}

/**
 * Playlists library -> Playlist detail: the playlist `ctx.ownPlaylistId` names when the screen
 * made one, and the first tile otherwise.
 */
export async function navPlaylistDetails(ctx) {
  await navPlaylistsLibrary(ctx);
  await openFirstGridTileDetail('playlist', { itemId: ctx?.ownPlaylistId });
}

/** How `focusDetailRow` can name a row: by the type of its tiles, or by its title. */
const DETAIL_ROW_NAMES = Object.freeze({
  type: { field: '0.type', what: 'tile type', seen: 'rowTypes' },
  title: { field: 'title', what: 'title', seen: 'rowTitles' },
});

/**
 * From an ItemDetails screen, move focus onto the detail row `wanted` names: the type of its
 * tiles (for example "Person" for Cast & Crew, "Season", "Episode", "Audio"), or with
 * `by: 'title'` its title, for rows that hold the same type.
 *
 * The detail rows (`#extrasGrid`) are not in a fixed order (Movie's first row is
 * often "Chapters") and can change, so, like the Home "My Media" row, we resolve
 * the target row by CONTENT, never by index. Moving between rows runs a
 * panel-slide animation; an OK pressed mid-animation is swallowed, so we settle
 * after each Down. Waits for the rows and for focus on the parent's buttons before its
 * Down, so it does not depend on the caller having waited for the detail to settle.
 */
export async function focusDetailRow(wanted, { by = 'type' } = {}) {
  const { field, what, seen } = DETAIL_ROW_NAMES[by];
  // Scope `#extrasGrid` reads to the active routed view: every ItemDetails has an
  // `#extrasGrid`, so a recursive scene-root lookup can read a suspended view's grid
  // instead of the active one's. getActiveVal anchors to m.global.activeRoutedView, which
  // is right whatever suspendMode the route carries (see steps.js).
  await waitFor('#extrasGrid.content.getChildCount()', hasChildren, {
    label: 'detail rows',
    timeout: 20000,
    read: getActiveVal,
  });
  // Poll for the row rather than scanning once, for the same reason `findHomeLibraryTile`
  // does. When this was written, `ExtrasRowList` APPENDED rows one task hop at a time, so the
  // count gate above could pass on the first row while the requested type had not landed yet,
  // and a single pass threw about a screen that was fine a moment later. (Seen once: `detail
  // row with tile type "Season" not found` on a run whose other 35 screens passed.) It now
  // commits every row of a load at once (`commitRows`), which removes that cause for a first
  // load; the bounded poll stays because it costs nothing once the row exists, and it replaced
  // a fixed `sleep(1200)` that always paid the full delay.
  //
  // That is one of two causes, and the comment above used to claim it was the only one.
  // The same message also comes out when the nav opened the WRONG ITEM, and then no
  // amount of waiting helps. Recurrence 2026-08-23, `seasonDetails`: rowTypes came back
  // `[Chapter, Person]`, and `extrasRows.plan` gives a Series the rows
  // `Seasons, Cast, More Like This`. A Series cannot emit a `Chapter` row at all, so the
  // screen under the assertion was a Movie or an Episode, not the series the nav asked
  // for. Reading `[Chapter, Person]` as "Season is still loading" costs an investigation
  // every time, because the fix it points at (wait longer) is for the other cause.
  //
  // So the throw below reads the three fields that separate them outright, rather than
  // leaving the next reader to know the row chains by heart:
  //   type          what ItemDetails is actually showing (the whole question)
  //   contentReady  ExtrasRowList's own run-complete marker (set in `finishRunIfResolved`).
  //                 True with the row absent means ABSENT, not late; the poll can stop
  //                 being suspected.
  //   parentId      which item, so it can be looked up on the server afterwards
  // All three are one batched read on the failure path only, so the success path is
  // unchanged, same principle as `diagnosedError` capturing device state at the throw.
  const rowsStart = Date.now();
  let targetRow = -1;
  let rowCount;
  // The names the LAST pass saw, retained from reads the loop already makes. This
  // is the #789 data point made structural: "2 row(s) present" said the rows had
  // not all landed but never which ones had, so "Season is late" and "Season is
  // absent" were indistinguishable after the fact.
  let seenNames;
  for (;;) {
    rowCount = (await getActiveVal('#extrasGrid.content.getChildCount()')) || 0;
    seenNames = [];
    for (let r = 0; r < rowCount; r++) {
      const name = await getActiveVal(`#extrasGrid.content.${r}.${field}`);
      seenNames.push(name ?? '?');
      if (name === wanted) {
        targetRow = r;
        break;
      }
    }
    if (targetRow >= 0) break;
    if (Date.now() - rowsStart >= DETAIL_ROW_WAIT_MS) break;
    await sleep(DETAIL_ROW_POLL_MS);
  }
  if (targetRow < 0) {
    const [shownType, contentReady, parentId] = await getActiveVals([
      '#extrasGrid.type',
      '#extrasGrid.contentReady',
      '#extrasGrid.parentId',
    ]);
    // Named in the MESSAGE, not only the record: this one is read in a terminal
    // before anyone opens failures.jsonl, and "wanted Season, showing Movie" is the
    // difference between a two-minute triage and an afternoon of them.
    throw await diagnosedError(
      `detail row with ${what} "${wanted}" not found after ` +
        `${Math.round((Date.now() - rowsStart) / 1000)}s (${rowCount} row(s) present) — ` +
        `detail is showing type="${shownType ?? '?'}", contentReady=${contentReady ?? '?'}`,
      {
        kind: FAILURE_KINDS.DETAIL_ROW_NOT_FOUND,
        label: `detail row "${wanted}"`,
        waitedMs: Date.now() - rowsStart,
        observed: { wanted, [seen]: seenNames, shownType, contentReady, parentId },
      },
    );
  }
  // Down moves focus into the rows only once they exist (`ItemDetails.onKeyEvent()` ignores
  // it while `#extrasGrid` is empty), and only from the button row, so both come first.
  await waitFocusInside('#buttons', { label: 'parent detail buttons' });
  await press(ecp.Key.Down); // buttons -> rows panel (lands on the first row)
  // Same precondition as the Home walk: `rowItemFocused` retains its last value when
  // the grid is unfocused, so confirm the Down press above actually landed focus in
  // the rows panel before stepping through it.
  await waitFocusInside('#extrasGrid');
  // Walk down to the target row; confirm focus moved, then let the slide animation
  // settle so the OK isn't swallowed.
  for (let r = 0; r < targetRow; r++) {
    await press(ecp.Key.Down);
    await waitFor('#extrasGrid.rowItemFocused', (v) => Array.isArray(v) && v[0] === r + 1, {
      timeout: 8000,
      interval: 300,
      label: `detail row ${r + 1}`,
      read: getActiveVal,
    });
    await sleep(1500); // panel slide animation
  }
}

/** In the detail row with focus, move to tile `tile`, counted from 0. */
const scrollDetailRow = (tile, label) =>
  scrollFocus({
    keyPath: '#extrasGrid.rowItemFocused',
    select: (focused) => focused?.[1],
    target: tile,
    forwardKey: ecp.Key.Right,
    backKey: ecp.Key.Left,
    read: getActiveVal,
    label,
  });

/** In the detail row with focus, move to the tile of `itemId`. */
async function focusRowTile(itemId) {
  const [row] = await getActiveVal('#extrasGrid.rowItemFocused');
  const tiles = await readRowTiles(`#extrasGrid.content.${row}`, ['id']);
  const tile = tiles.findIndex(({ id }) => id === itemId);
  if (tile < 0) {
    throw await diagnosedError(`the detail row has no tile for ${itemId}`, {
      kind: FAILURE_KINDS.LISTING_MISMATCH,
      label: `detail row tile ${itemId}`,
      observed: { wanted: itemId, ids: tiles.map(({ id }) => id) },
    });
  }
  await scrollDetailRow(tile, `detail row -> tile ${tile}`);
}

/**
 * From an ItemDetails screen, open the first tile of the detail row whose tiles are
 * of `tileType`, or the tile of `itemId` -> that child's ItemDetails.
 *
 * Loaded gate: focus landing on the child detail's button row.
 * (`#videoTitle` is not used: with the parent ItemDetails still in the scene tree,
 * the recursive lookup can resolve to the PARENT's title; selecting a child instead
 * moves focus from the parent's `#extrasGrid` into the child's `#buttons`, which is
 * unambiguous.)
 */
export async function openChildDetailByRowType(tileType, { itemId } = {}) {
  await focusDetailRow(tileType);
  if (itemId) await focusRowTile(itemId);
  // Read before the press: the child is an ItemDetails too, so only a load numbered above
  // the parent's counts as the child's.
  const parent = await readReadiness();
  if (typeof parent?.load !== 'number') {
    throw await diagnosedError(
      `the parent item details published no readiness record (rtaReady=${JSON.stringify(parent)}), ` +
        'so the child detail cannot be told from it',
      {
        kind: FAILURE_KINDS.SCREEN_SETTLE_TIMEOUT,
        label: `${tileType} detail: the parent's readiness record`,
        observed: { tileType, parent },
      },
    );
  }
  await press(ecp.Key.Ok); // Select the first tile -> child ItemDetails
  // Focus moves from the parent's #extrasGrid into the CHILD detail's #buttons.
  await waitFocusInside('#buttons', {
    label: `${tileType} detail buttons`,
    timeout: 20000,
    interval: 500,
  });
  await waitSettled({
    component: 'itemDetails',
    after: parent,
    label: `${tileType} detail settled`,
  });
}

/** Movie detail -> Cast & Crew extras row -> first person -> Person detail. */
export async function navPersonDetails(ctx) {
  await navMovieDetails(ctx);
  await openChildDetailByRowType('Person');
}

/** Series detail -> Seasons row -> first season -> Season detail. */
export async function navSeasonDetails(ctx) {
  await navSeriesDetails(ctx);
  await openChildDetailByRowType('Season');
}

/** Series -> Season -> Episodes row -> first episode -> Episode detail. */
export async function navEpisodeDetails(ctx) {
  await navSeasonDetails(ctx);
  await openChildDetailByRowType('Episode');
}

/** Album details (`navAlbumDetails`) -> Songs row -> first song -> Audio detail. */
export async function navAudioDetails(ctx) {
  await navAlbumDetails(ctx);
  await openChildDetailByRowType('Audio');
}

/** Music library, on Albums -> the album of a song with lyrics -> that song's page. */
export async function navSongLyrics(ctx) {
  const song = await songWithLyrics(ctx.session);
  await navMusicLibrary(ctx);
  await openFirstGridTileDetail('music', { itemId: song.AlbumId });
  await openChildDetailByRowType('Audio', { itemId: song.Id });
}

/** `extrasLayout.PANEL_OPEN_Y`: where the slide of the details rows and the subtitle panel ends. */
const PANEL_OPEN_Y = 306;

/** Focus the detail row titled `title`, with the rows' slide over so a picture is still. */
async function showDetailRow(title) {
  await focusDetailRow(title, { by: 'title' });
  await waitFor('#extrasGrp.translation', (t) => t?.[1] === PANEL_OPEN_Y, {
    label: 'detail rows slid in',
    timeout: 5000,
    read: getActiveVal,
  });
}

/** Shows library -> the show with the most seasons -> its Seasons row. */
export async function navSeasonsRow(ctx) {
  await navTvLibrary(ctx);
  const showsLibraryId = libraryIdFor(ctx.libraries, 'tvshows');
  await openFirstGridTileDetail('series', {
    itemId: await showWithMostSeasons(ctx.session, showsLibraryId),
  });
  await showDetailRow('Seasons');
}

/** Season detail -> its Episodes row. */
export async function navEpisodesRow(ctx) {
  await navSeasonDetails(ctx);
  await showDetailRow('Episodes');
}

/** Photo library -> the album with the most photos -> its Photos row. */
export async function navPhotoAlbum(ctx) {
  const { album } = await albumWithMostPhotos(ctx.session);
  await navLibrary('homevideos')(ctx);
  await openFirstGridTileDetail('photoAlbum', { itemId: album.Id });
  await showDetailRow('Photos');
}

/** Photo library -> the album of a photo that names its camera -> that photo's page. */
export async function navPhotoPage(ctx) {
  const photo = await photoWithCamera(ctx.session);
  await navLibrary('homevideos')(ctx);
  await openFirstGridTileDetail('photoAlbum', { itemId: photo.AlbumId });
  await openChildDetailByRowType('Photo', { itemId: photo.Id });
}

/** The page of a photo -> **View** -> the photo on the whole screen. */
export async function navPhotoViewer(ctx) {
  await navPhotoPage(ctx);
  await focusDetailButton('viewPhotoButton');
  await press(ecp.Key.Ok);
  await waitFor('#photo.loadStatus', (status) => status === 'ready', {
    label: 'the photo drawn',
    timeout: 30000,
    read: getActiveVal,
  });
}

/** Music videos library -> the page of a music video that names its artist and year. */
export async function navMusicVideoPage(ctx) {
  const { Id } = await musicVideoToOpen(ctx);
  await navLibrary('musicvideos')(ctx);
  await openFirstGridTileDetail('musicVideo', { itemId: Id });
}

/** Home videos library -> its first folder of videos -> the page of one with a description. */
export async function navHomeVideoPage(ctx) {
  const { Id } = await homeVideoToOpen(ctx);
  await navHomeVideoFolder(ctx);
  await openFirstGridTileDetail('homeVideo', { itemId: Id });
}

/** Collections library -> its first collection's detail. */
export async function navCollectionDetails(ctx) {
  await navLibrary('boxsets')(ctx);
  await openFirstGridTileDetail('collection');
}

/**
 * Walk to the target row, then to the tile. The grid does not wrap across rows.
 * Wait for focus even when the tile is already selected, since callers press OK next.
 */
export async function focusGridTile(target) {
  await waitFocusInside('#itemGrid');
  const [columns, focused] = await getActiveVals(['#itemGrid.numColumns', '#itemGrid.itemFocused']);
  if (!Number.isInteger(columns) || columns < 1) {
    // eslint-disable-next-line no-restricted-syntax -- fail-fast, cause already named
    throw new Error(`grid focus: expected a positive #itemGrid.numColumns, got ${columns}`);
  }
  if (focused === target) return;

  // Stepped mode waits for each key to land and corrects for late retries.
  // Reads come from the active view: a grid opened from a grid leaves two #itemGrid nodes, and a
  // scene-rooted find returns the covered one. The focus gate follows focus, so it names the shown grid.
  const walk = {
    keyPath: '#itemGrid.itemFocused',
    read: getActiveVal, // the shown grid: a covered one stays in the tree
    stepped: true,
    within: '#itemGrid',
    interval: 150,
    timeout: 15000,
  };
  const rowOf = (index) => (typeof index === 'number' ? Math.floor(index / columns) : undefined);
  const targetRow = rowOf(target);
  if (rowOf(focused) !== targetRow) {
    await scrollFocus({
      ...walk,
      target: targetRow,
      select: rowOf,
      forwardKey: ecp.Key.Down,
      backKey: ecp.Key.Up,
      label: `grid focus -> row ${targetRow} for tile ${target}`,
    });
  }

  // Entering a partial row can change the column. Start from the actual tile index.
  await scrollFocus({
    ...walk,
    target,
    forwardKey: ecp.Key.Right,
    backKey: ecp.Key.Left,
    label: `grid focus -> tile ${target}`,
  });
}

/**
 * Put focus on a named button in `ItemDetails`' action-button group.
 *
 * SHARED rather than inlined, and the reason is the comment block below: this
 * walk carries lessons from four recorded failures in 63 ledger runs, and a
 * second copy of it is a second place for them to rot out. `dialogs.spec.js`
 * exercises it on every suite run, which is also what keeps it honest for the
 * callers whose own screens are fixture-gated and skip by default.
 *
 * ## Why the group is ENTERED and walked rather than focused directly
 *
 * `JRButtonGroup` tracks its own focused index and re-asserts it whenever the
 * group gains focus, so teleporting focus onto a child gets reverted, and the
 * suite does not teleport anyway (`odc.focusNode` is banned). Focus is walked into
 * the GROUP with real presses (`walkFocusInto`), then right along it.
 *
 * ## Why the wait gates on IDENTITY, never on the index
 *
 * The index is resolved by scanning the group, but `ItemDetails` mutates that
 * group ASYNCHRONOUSLY as data lands: `removeChild(loadingButton)` when the
 * trailer check resolves, `removeChild(trailerButton)` when there is none,
 * `removeChild(resumeButton)`. Every removal shifts the indices after it, so a
 * gate on `buttonFocused === index` can be satisfied by a DIFFERENT button and
 * the caller's OK then lands on it: nothing happens, and by the time the next
 * wait gives up the group has settled and the failure dump looks innocent:
 * focus on the right button, no effect. Recorded 4 times in 63 ledger runs,
 * always as `wait-for-timeout` on whatever the caller checked next.
 *
 * Same defect as the library-nav wrong turn (`openLibraryByType`): commit to an
 * index, act later, index means something else.
 *
 * @param {string} buttonId - the button's `id` (for example `watchedButton`)
 * @param {{maxButtons?: number, timeout?: number}} [opts]
 * @returns {Promise<{pressedOn: object|null, pressedIndex: number|undefined,
 *   wantedIndex: number}>} what focus was ACTUALLY standing on at the moment the
 *   caller may press, plus the index the scan resolved. Both are worth carrying
 *   into a caller's failure record: a dump taken after a later timeout cannot
 *   answer the first, and `pressedIndex !== wantedIndex` is the signature of the
 *   group having mutated between the scan and the press.
 */
export async function focusDetailButton(buttonId, { maxButtons = 12, timeout = 8000 } = {}) {
  const ids = [];
  let targetIndex = -1;
  // Read from the ACTIVE view: a covered ItemDetails stays in the tree (every route
  // suspends with "show"), and several components declare a `buttons` node, so a
  // scene-rooted `#buttons` can resolve to a screen the viewer is not on.
  for (let i = 0; i < maxButtons; i++) {
    const id = await getActiveVal(`#buttons.${i}.id`);
    if (id === undefined) break;
    ids.push(id);
    if (id === buttonId) {
      targetIndex = i;
      break;
    }
  }
  if (targetIndex < 0) {
    throw await diagnosedError(`button "${buttonId}" not found in detail button group`, {
      kind: FAILURE_KINDS.DETAIL_BUTTON_NOT_FOUND,
      label: `detail button ${buttonId}`,
      // The buttons that WERE there. Absent-because-ungranted and
      // absent-because-still-loading look identical without this.
      observed: { wanted: buttonId, present: ids },
    });
  }

  // WALKED, not teleported: `odc.focusNode` is banned suite-wide because it skips
  // the key handler a remote would exercise. On a fresh detail mount the group
  // usually already holds focus, so the walk presses nothing and this is only the
  // gate; Down is the recovery from the description or a track dropdown.
  //
  // Gate on FOCUS ARRIVING, not on `buttonFocused` being readable: `JRButtonGroup`
  // sets it to 0 in `init()`, so a readability wait passes on its first tick and the
  // read below would describe the group's PREVIOUS index. `onGroupFocusChanged`
  // re-asserts the index when the group takes focus, so focus inside `#buttons` is
  // the state that makes that read meaningful. Carried over verbatim in substance
  // from #900, which replaced the settle this helper used to hold.
  await waitFocusInside('#buttons', {
    label: 'detail button group focused (pre-index read)',
    timeout: 8000,
    interval: 300,
    action: walkFocusInto(ecp.Key.Down, '#buttons'),
  });
  const groupIndex = await getActiveVal('#buttons.buttonFocused');
  if (typeof groupIndex !== 'number') {
    throw await diagnosedError(`cannot read #buttons.buttonFocused (got ${groupIndex})`, {
      kind: FAILURE_KINDS.DETAIL_BUTTON_NOT_FOUND,
      label: `detail button group focus (${buttonId})`,
      observed: { wanted: buttonId, present: ids, buttonFocused: groupIndex },
    });
  }
  for (let i = groupIndex; i < targetIndex; i++) await press(ecp.Key.Right);

  await waitFocused((f) => f.node?.id === buttonId, {
    label: `${buttonId} focused in group`,
    timeout,
  });

  // What we are standing on NOW. A dump taken at a later timeout cannot answer
  // this: the group has settled by then and focus reads as the wanted button
  // whether or not that is where a press would have landed.
  const pressedOn = await odc.getFocusedNode({ includeNode: true }).catch(() => null);
  const pressedIndex = await getActiveVal('#buttons.buttonFocused');
  return { pressedOn, pressedIndex, wantedIndex: targetIndex };
}

/**
 * On an open library grid: focus tile `index` (Right x index) and press OK. Returns once the
 * press is sent, without waiting for what it opens, so a spec can watch the screen load.
 */
export async function pressGridTile(index = 0) {
  await focusGridTile(index);
  await press(ecp.Key.Ok);
}

/**
 * From a library's content: Up into the header strip, then along it to the `sort` or
 * `filter` chip. Start with focus on the content's first row (a freshly loaded tab), since
 * Up reaches the strip only from there.
 */
export async function focusLibraryChip(id) {
  const inStrip = (f) => focusIsInside(f.keyPath, '#headerStrip');
  await waitFocused(inStrip, {
    timeout: 10000,
    interval: 400,
    action: walkFocusUntil(ecp.Key.Up, inStrip),
    label: `the header strip, for the ${id} chip`,
  });
  const chip = id === 'sort' ? '#sortChip' : '#filterChip';
  const onChip = (f) => focusIsInside(f.keyPath, chip);
  await waitFocused(onChip, {
    timeout: 8000,
    interval: 400,
    action: walkFocusUntil(id === 'sort' ? ecp.Key.Left : ecp.Key.Right, onChip),
    label: `the ${id} chip`,
  });
}

/**
 * From a library's overhang row back to its grid: Down lands on the header strip, which
 * sits between the two, and Down again on the grid.
 */
export async function returnToLibraryGrid(label) {
  await press(ecp.Key.Down);
  await waitFocusInside('#headerStrip', {
    label: `the header strip, Down from the row (${label})`,
    timeout: 8000,
  });
  await press(ecp.Key.Down);
  await waitFocusInside('#itemGrid', { label: `the grid, Down from the strip (${label})` });
}

/** The text of each row of the list dialog on show. */
export async function listDialogRows() {
  const count = (await getVal('#optionList.content.getChildCount()')) || 0;
  return getVals(Array.from({ length: count }, (_, i) => `#optionList.content.${i}.title`));
}

/** Walk the list dialog on show to row `index` and press OK. */
async function pickListDialogRow(index, label) {
  await waitFocusInside('#optionList', { label: `the list for ${label}`, timeout: 8000 });
  await scrollFocus({
    keyPath: '#optionList.itemFocused',
    target: index,
    forwardKey: ecp.Key.Down,
    backKey: ecp.Key.Up,
    read: getVal,
    stepped: true,
    within: '#optionList',
    label,
  });
  await press(ecp.Key.Ok);
}

/**
 * The row of the list dialog on show named `name`, with or without a value after it.
 * `firstRow` says which list is meant, by its first row's text or a test of it: a list
 * dialog that replaces another keeps the same node ids, so the first row is what tells
 * the new list from the old.
 */
async function listDialogRowNamed(name, firstRow, label) {
  await waitListDialogFirstRow(firstRow, label);
  const rows = await listDialogRows();
  const index = rows.findIndex(
    (t) => t === name || (typeof t === 'string' && t.startsWith(`${name} (`)),
  );
  if (index < 0) {
    // eslint-disable-next-line no-restricted-syntax -- a fail-fast that names its cause: the list is up and read, and lacks the row
    throw new Error(`${label} has no row named "${name}": it has ${JSON.stringify(rows)}`);
  }
  return index;
}

/**
 * The list dialog on show has its rows: its first row's text is `firstRow`, or passes it
 * when it is a test. A list dialog that replaces another keeps the same node ids, so the first
 * row is what tells the new list from the old.
 */
async function waitListDialogFirstRow(firstRow, label) {
  const isFirstRow = typeof firstRow === 'function' ? firstRow : (t) => t === firstRow;
  await waitFor('#optionList.content.0.title', isFirstRow, {
    label: `${label}: its first row`,
    timeout: 10000,
  });
}

/** Any row text at all: the first-row test for a list whose first row is not known ahead. */
const isRowText = (t) => typeof t === 'string' && t.length > 0;

/** Focus the `sort` or `filter` chip and open its menu. Start with focus on the grid's first row. */
async function openLibraryChipMenu(id) {
  await focusLibraryChip(id);
  await press(ecp.Key.Ok);
}

/** Down from a chip, back to the grid, once a chip's change has loaded. */
async function returnToGridFromChip(label) {
  await waitGridLoaded(`the grid reloaded after ${label}`);
  await waitFocusInside('#itemGrid', {
    label: `the grid after ${label}`,
    timeout: 20000,
    action: resendUntilFocusInside(ecp.Key.Down, '#itemGrid'),
  });
}

/**
 * Sort the library tab on show by row `index` of the Sort chip's menu (the tab's sort
 * fields in order; the row after them is Order). Start with focus on the grid's first row.
 */
export async function applyLibrarySort(index) {
  await openLibraryChipMenu('sort');
  await pickListDialogRow(index, `sort ${index}`);
  await waitDialogClosed(`the Sort menu after sort ${index}`);
  await returnToGridFromChip(`sort ${index}`);
}

/**
 * Filter the library tab on show: open the Filter chip's menu, the category named
 * `category` in it, and pick `option` from that category's single-choice list ("Status",
 * "Unplayed"). The menu comes back, and Back closes it. Start with focus on the grid's
 * first row. Names are the app's English ones, so run it in `en_US`.
 */
export async function applyLibraryFilter(category, option) {
  await openLibraryChipMenu('filter');
  const categoryRow = await listDialogRowNamed(category, isRowText, 'the Filter menu');
  await pickListDialogRow(categoryRow, `the ${category} category`);
  // A single-choice list opens on "All", which clears the category
  const optionRow = await listDialogRowNamed(option, 'All', `the ${category} list`);
  await pickListDialogRow(optionRow, `${category}: ${option}`);
  // The menu comes back, with Clear filters first now that something is set
  await listDialogRowNamed(category, 'Clear filters', 'the Filter menu, back');
  await press(ecp.Key.Back);
  await waitDialogClosed(`the Filter menu after ${category}: ${option}`);
  await returnToGridFromChip(`${category}: ${option}`);
}

/**
 * Home -> the library of `collectionType` (the one the seed picked) -> focus on its grid. The
 * opening every library menu nav shares: Up reaches the header strip and the overhang only
 * from the content, so focus has to be there first.
 */
async function openLibraryFocused(ctx, collectionType) {
  await navLibraryByType(collectionType, libraryIdFor(ctx?.libraries, collectionType));
  await waitFocusInside('#itemGrid', {
    label: `focus on the ${collectionType} grid`,
    timeout: 20000,
  });
}

/** Home -> the overhang's gear -> OK -> the gear's page menu, open on its first row. */
export async function navHomeGearMenu() {
  await focusOverhangIcon('settingsIcon');
  await press(ecp.Key.Ok);
  await waitPageMenu('the gear menu on Home');
  await waitImagesPainted('the gear menu on Home');
}

/**
 * The nav to a library's gear menu, as it first opens: the library, Up into the overhang,
 * along to the gear, OK. Which libraries have one depends on the tab and layout, so the app
 * is asked (`activeScreenHasPageMenu`) before the press.
 */
export function navLibraryGearMenu(collectionType) {
  return async (ctx) => {
    await openLibraryFocused(ctx, collectionType);
    await enterOverhangRow(`the ${collectionType} grid`);
    await walkOverhangRowTo('settingsIcon', { label: `the gear on the ${collectionType} grid` });
    if (!(await activeScreenHasPageMenu())) {
      // eslint-disable-next-line no-restricted-syntax -- a fail-fast naming its cause: the app says this screen has no page menu
      throw new Error(`the ${collectionType} library offers no gear menu on the tab on show`);
    }
    await press(ecp.Key.Ok);
    await waitPageMenu(`the gear menu on the ${collectionType} grid`);
    await waitImagesPainted(`the gear menu on the ${collectionType} grid`);
  };
}

/**
 * The nav to a library's Sort or Filter menu (`chip` is `sort` or `filter`), as it first
 * opens: no row is picked.
 */
export function navLibraryChipMenu(collectionType, chip) {
  return async (ctx) => {
    await openLibraryFocused(ctx, collectionType);
    await openLibraryChipMenu(chip);
    await waitListDialogFirstRow(isRowText, `the ${chip} menu on the ${collectionType} grid`);
    await waitFocusInside('#optionList', {
      label: `the ${chip} menu on the ${collectionType} grid: focused`,
      timeout: 5000,
      interval: 250,
    });
    await waitImagesPainted(`the ${chip} menu on the ${collectionType} grid`);
  };
}

/** Home -> its Favorites tab, with its rows built and still. */
export async function navHomeFavorites() {
  await selectHomeTab('favorites');
  await waitHome();
}

/** The nav to a library's Favorites tab (Movies, Shows and generic libraries have one). */
export function navLibraryFavorites(collectionType) {
  return async (ctx) => {
    await openLibraryFocused(ctx, collectionType);
    await selectLibraryTab('favorites');
    await waitGridLoaded(`the ${collectionType} Favorites tab`);
  };
}

/**
 * Walk the OSD footer to the button with `buttonId` with real Rights, since OSDButtonGroup
 * re-asserts its own buttonFocused index. Press Right only while focus is still inside the
 * active routed view, as `navSearch`'s walk does. It does not press OK.
 */
export async function walkToOsdButton(buttonId, label) {
  const atButton = (f) => f.node?.id === buttonId;
  const stepRight = walkFocusUntil(ecp.Key.Right, atButton);
  await waitFocused(atButton, {
    timeout: 20000,
    // The OSD hides itself after 5 s idle while playing, and Right on the bare player
    // scrubs and pauses it. Up opens and focuses the OSD, so it comes first.
    action: async () => {
      if (await osdIsOpenAndFocused()) await stepRight();
      else await press(ecp.Key.Up);
    },
    label,
  });
}

/** The gear menu's first row: Maximum Bitrate, so a row count cannot mistake a short picker for it. */
export const isGearMenuFirstRow = (t) => typeof t === 'string' && t.startsWith('Maximum Bitrate (');

/**
 * The OSD's gear (`#showPlaybackSettings`) -> OK -> its menu, open with focus inside. Start
 * with the OSD up. The first row is Maximum Bitrate, so a row count cannot mistake a short
 * picker for it. `OSD.applyGearState()` removes the button when its menu would be empty, and
 * the walk then times out naming the button.
 */
export async function openOsdGearMenu() {
  await walkToOsdButton('showPlaybackSettings', 'the OSD gear focused');
  await press(ecp.Key.Ok);
  await waitListDialogFirstRow(isGearMenuFirstRow, 'the OSD gear menu');
  await waitFocusInside('#optionList', { label: 'the OSD gear menu: focused', timeout: 5000 });
  await waitImagesPainted('the OSD gear menu');
}

/** Playback, paused with the OSD up (`navOsd`) -> the gear's menu. */
export async function navOsdGearMenu(ctx) {
  await navOsd(ctx);
  await openOsdGearMenu();
}

/** Walk the grid to the hero tile, then press OK to open ItemDetails. */
export async function navMovieDetails(ctx) {
  await navLibraryGrid(ctx);
  await pressGridTile(ctx?.heroIndex || 0);
  await waitFor('#videoTitle.text', (t) => typeof t === 'string' && t.length > 0, {
    label: 'details title',
    timeout: 20000,
  });
  await waitSettled({ component: 'itemDetails', label: 'the item details settled' });
}

/**
 * Home -> Movies grid -> movie details -> the Delete button's question, open with the focus on
 * Cancel. Only an account that may delete media has the button. Nothing is pressed after the
 * question opens: choosing Delete would remove a real film.
 */
export async function navDeleteQuestion(ctx) {
  await navMovieDetails(ctx);
  await focusDetailButton('deleteButton');
  await press(ecp.Key.Ok);
  await waitFor('#jrDialog.dialogId', (id) => id === 'delete-item-confirm', {
    label: 'delete question open',
    timeout: 10000,
  });
  await waitFocusInside('#buttonRow', { label: 'delete question focused', timeout: 5000 });
}

/** Home -> Movies grid -> the details of the film `find(session, moviesLibraryId)` answers. */
async function navFilm(ctx, find) {
  const { index, id } = await find(ctx.session, libraryIdFor(ctx.libraries, 'movies'));
  await navMovieDetails({ ...ctx, heroIndex: index, heroId: id });
  await waitFor('#extrasGrid.parentId', (shown) => shown === id, {
    read: getActiveVal,
    label: `detail is film ${id}`,
    timeout: 10000,
  });
  return id;
}

/** The details of the film with the most of what `need` names (`lib/detail-content.js`). */
const navFilmWith = (ctx, need) => navFilm(ctx, (...at) => filmWith(...at, need));

/**
 * The nav to the row titled `title` of the film with the most of what `need` names, with focus
 * on its tile `tile`, counted from 0.
 */
export function navFilmRow(need, title, { tile = 0 } = {}) {
  return async (ctx) => {
    await navFilmWith(ctx, need);
    await showDetailRow(title);
    await scrollDetailRow(tile, `${title} row -> tile ${tile}`);
  };
}

/** The details of a film that is in a collection -> its Collections row. */
export async function navItemCollectionsRow(ctx) {
  await navFilm(ctx, filmInCollection);
  await showDetailRow('Collections');
}

/** The hero's details -> its More Like This row. */
export async function navMoreLikeThisRow(ctx) {
  await navMovieDetails(ctx);
  await showDetailRow('More Like This');
}

/** The details of a film with a trailer, focus on its trailer button. */
export async function navTrailerButton(ctx) {
  await navFilmWith(ctx, 'trailer');
  await focusDetailButton('trailerButton');
}

/**
 * The nav to the open track menu `dropdownId` of the film with the most of what `need` names. Up
 * from the buttons lands on whichever menu can take focus, and Right goes round them.
 */
export function navTrackMenu(need, dropdownId) {
  const menu = `#${dropdownId}`;
  return async (ctx) => {
    await navFilmWith(ctx, need);
    await waitFocusInside('#trackCluster', {
      label: 'focus on the track menus',
      timeout: 8000,
      interval: 500,
      action: walkFocusInto(ecp.Key.Up, '#trackCluster'),
    });
    await waitFocusInside(menu, {
      label: `focus on ${menu}`,
      timeout: 8000,
      interval: 500,
      action: walkFocusInto(ecp.Key.Right, menu),
    });
    await press(ecp.Key.Ok);
    // eslint-disable-next-line jellyrock-rta/wait-justified -- `TrackDropdown.openMenu` sets it, and it holds until a key, a lost focus or new tracks call `closeMenu`
    await waitFor(`${menu}.menuOpen`, (open) => open === true, {
      label: `${menu} open`,
      timeout: 5000,
      read: getActiveVal,
    });
  };
}

/**
 * Walk focus up to the item description. Up from the button group targets an interactive
 * track dropdown if there is one and falls through to the description if there is not, so the
 * rung count depends on the fixture's tracks. It presses until focus arrives, and 8 s budgets
 * a tick per rung (see `walkFocusInto`).
 */
export function focusDetailDescription() {
  return waitFocused((f) => f.node?.id === 'itemDescription', {
    label: 'item description focused',
    timeout: 8000,
    interval: 500,
    action: walkFocusInto(ecp.Key.Up, '#itemDescription'),
  });
}

/** The details of the film with the longest overview -> its overview -> all of its text. */
export async function navFullOverview(ctx) {
  await navFilmWith(ctx, 'overview');
  await focusDetailDescription();
  await press(ecp.Key.Ok);
  await waitFor('#jrDialog.dialogId', (id) => id === 'full-text', {
    label: 'full overview open',
    timeout: 10000,
  });
}

/**
 * Home -> Movies grid -> movie details -> the subtitle management panel (#750).
 *
 * FIXTURE-GATED. The button exists only when the server lets this user search subtitles and has
 * a subtitle provider (`manageSubtitlesOffered`), so a caller checks that first.
 *
 * The panel is a child of ItemDetails rather than a routed screen, so there is no view to gate
 * on: `#subtitlePanel` is in the tree from mount and becomes visible when it opens.
 * `ItemDetails.openSubtitlePanel` sets that inside the button's own handler, before any network,
 * so this returns whatever the search answers. `navSubtitleResults` waits for the results.
 */
export async function navSubtitlePanel(ctx) {
  await navMovieDetails(ctx);
  await focusDetailButton('manageSubtitlesButton');
  await press(ecp.Key.Ok);
  await waitFor('#subtitlePanel.visible', (v) => v === true, {
    label: 'subtitle panel open',
    timeout: 10000,
  });
}

/**
 * Home -> Movies grid -> the first movie with subtitle files and built-in tracks -> its subtitle
 * panel, slid in and with its results listed. That movie fills both sections of "On this item",
 * so the screen is worth a picture. The `SUBTITLE_RESULTS` gate in `screens.js` checks that the
 * server has such a movie and finds subtitles for it.
 */
export async function navSubtitleResults(ctx) {
  const moviesLibraryId = libraryIdFor(ctx.libraries, 'movies');
  const film = await movieWithBothSubtitles(ctx.shownTo ?? ctx.session, moviesLibraryId);
  // An administrator's grid can hold films `shownTo` does not see, so its tile is looked up.
  const heroIndex = ctx.shownTo
    ? (await listedIds(ctx.session, moviesLibraryId, { type: 'Movie' })).indexOf(film.id)
    : film.index;
  await navSubtitlePanel({ ...ctx, heroIndex, heroId: film.id });
  await waitFor('#extrasGrid.parentId', (id) => id === film.id, {
    read: getActiveVal,
    label: 'the subtitle panel is on the film chosen for it',
    timeout: 10000,
  });
  await waitFor('#panelSurface.translation', (t) => t?.[1] === PANEL_OPEN_Y, {
    label: 'subtitle panel slid in',
    timeout: 5000,
  });
  await waitFor('#subtitlePanel.#resultsList.visible', (v) => v === true, {
    label: 'subtitle search results',
    timeout: 20000,
  });
}

/**
 * The same panel -> its first subtitle file -> the question that asks before deleting it, focus
 * on Cancel. Only an administrator is asked. Nothing is pressed after the question opens:
 * choosing Delete would remove a real file.
 */
export async function navSubtitleDeleteQuestion(ctx) {
  await navSubtitleResults(ctx);
  await waitFocused((f) => f.node?.id === 'searchButton', {
    label: 'Search button focused',
    timeout: 5000,
  });
  await press(ecp.Key.Down);
  await waitFocusInside('#resultsList', { label: 'focus on the results', timeout: 5000 });
  await press(ecp.Key.Right);
  await waitFocusInside('#downloadedList', { label: 'focus on the files', timeout: 5000 });
  await press(ecp.Key.Ok);
  await waitFor('#jrDialog.dialogId', (id) => id === 'subtitle-delete-confirm', {
    label: 'subtitle delete question open',
    timeout: 10000,
  });
  await waitFocusInside('#buttonRow', { label: 'subtitle delete question focused', timeout: 5000 });
}

/** The same panel -> its language button -> the list of languages to search. */
export async function navSubtitleLanguages(ctx) {
  await navSubtitleResults(ctx);
  await waitFocused((f) => f.node?.id === 'searchButton', {
    label: 'Search button focused',
    timeout: 5000,
  });
  await press(ecp.Key.Left);
  await waitFocused((f) => f.node?.id === 'languageButton', {
    label: 'language button focused',
    timeout: 5000,
  });
  await press(ecp.Key.Ok);
  await waitFocusInside('#languagePicker', { label: 'language list open', timeout: 5000 });
}

/** From the language list's keyboard, Right across its columns until focus is on the list. */
export async function walkToSubtitleLanguageList() {
  await waitFocusInside('#resultsList', {
    label: 'focus on the language list',
    timeout: 10000,
    interval: 400,
    action: walkFocusInto(ecp.Key.Right, '#resultsList'),
  });
}

/**
 * The same list with focus on its languages. While the keyboard has focus, Roku can draw its own
 * "use your phone" banner over the corner of the screen. It clears once focus is on the list.
 */
export async function navSubtitleLanguageList(ctx) {
  await navSubtitleLanguages(ctx);
  await walkToSubtitleLanguageList();
}

/**
 * Home -> Movies grid -> open and back out of `detailCount` DISTINCT item details
 * -> back to Home. The measurement nav for the sgRouter retained-view investigation,
 * now also the walk `leaks.spec.js` gates on.
 *
 * ## What `detailCount` is for
 *
 * It is the INDEPENDENT VARIABLE, and the whole reason this nav exists. It sets how many
 * screens the walk opens and closes: `1 + detailCount`, one BaseGridView plus one
 * ItemDetails per distinct item. Under the `keepAlive` routes this nav was written to
 * measure, every one of those stayed retained for the session (the store is keyed by
 * `route.path` and `sgrouter_collectDetachedViewsToDestroy` skipped keepAlive views);
 * since ADR 0029 they are destroyed on pop, and the spec asserts exactly that.
 *
 * Comparing Home's RETURN load across two values of `detailCount` is what separates
 * retained views from Home's own `onScreenShown` -> `refresh()`, which re-runs the
 * latest-rows load on every non-first show. `refresh()` fires identically at every
 * `detailCount`, so any delta that TRACKS `detailCount` is the retained views and
 * nothing else. A before/after pair of arms cannot make that split, because both
 * arms carry `refresh()`.
 *
 * Read the `home-latest-rows` sample at `indexInLaunch: 1`: index 0 is the cold
 * first paint on the way out, index 1 is this nav's return.
 *
 * ## Why the tiles are walked FORWARD and never reopened
 *
 * The store is keyed by path, so reopening the same item RESUMES the cached view
 * instead of adding a second one. Reopening tile 0 `detailCount` times would leave
 * exactly one retained ItemDetails and the variable would not move at all.
 *
 * ## What this nav does not assert
 *
 * `waitHome()` gates on the list's ledger being settled, which is already true the
 * instant we come back: Home was suspended with its content intact, so that gate
 * cannot see the refresh, and it is a liveness check here rather than the "loaded"
 * assertion it is on a cold start. Nothing is added to make it one: `measure.js`
 * holds its watch window open until the console goes quiet after a complete sample,
 * so the refresh is bounded by the measurement rather than by this nav, and a settle
 * `sleep` here would only eat that window's budget.
 */
export async function navHomeReturn(ctx, detailCount = 0) {
  await navLibraryGrid(ctx);

  if (detailCount > 0) {
    // Scoped to the ACTIVE routed view: `#itemGrid` recurs on every BaseGridView, and
    // this investigation is precisely about suspended views outliving their screen.
    const tiles = await getActiveVal('#itemGrid.content.getChildCount()');
    if (typeof tiles !== 'number' || tiles < detailCount) {
      // Not a timeout: a fail-fast that already names its own cause. More waiting will
      // not add tiles to the library, and a clamp here would silently measure a smaller
      // retained-view count than the name of the screen claims, which is the one
      // failure this experiment cannot afford, since the count IS the variable.
      // eslint-disable-next-line no-restricted-syntax -- fail-fast, cause already named
      throw new Error(
        `navHomeReturn needs ${detailCount} movie tiles to open distinct details, ` +
          `but the grid reports ${JSON.stringify(tiles)}. The demo library is too small ` +
          'for this measurement; lower detailCount or point at a fuller library.',
      );
    }
  }

  for (let i = 0; i < detailCount; i++) {
    await focusGridTile(i);
    // The app retries an OK the router refused (`refusedNavigation`), so this OK is counted
    // only when the scene drops it (input blocked, or the scene holding focus mid-navigation),
    // and it is re-sent exactly once per counted drop. The site re-sends because an OK sent as
    // a navigation ends once vanished and this wait timed out with `#videoTitle` never
    // resolving (`last=undefined`, detail 1, 2026-08-15).
    const resendOk = await sendCounted(ecp.Key.Ok);
    await waitFor('#videoTitle.text', (t) => typeof t === 'string' && t.length > 0, {
      label: `homeReturn detail ${i} title`,
      timeout: 20000,
      interval: 500,
      action: resendOk,
    });
    const resendDetailBack = await sendCounted(ecp.Key.Back);
    // Back on the grid. `loadState` is already "loaded" (the grid was suspended, not
    // destroyed) so it cannot gate this: focus returning INTO the grid is the state
    // that makes the next walk's `itemFocused` read meaningful.
    await waitFocusInside('#itemGrid', { action: resendDetailBack });
  }

  // This Back is sent the instant focus returns to the grid, so it can arrive as a navigation
  // ends and be dropped: unguarded, that cost the whole 45 s of `waitHome` with the app
  // motionless on the grid (`.177`, 2026-09-08). The app counts the drop, so the key is
  // re-sent exactly once per drop and never pressed on into whatever opened.
  const resendBack = await sendCounted(ecp.Key.Back);
  await waitFocusInHomeContent({
    label: 'homeReturn back on Home',
    timeout: 20000,
    interval: 500,
    action: resendBack,
  });
  await waitHome();
}

/**
 * home -> Movies grid -> back to home. One screen opened and closed.
 * (Under the pre-ADR-0029 `keepAlive` routes this left 1 retained view; it now leaves none,
 * which is what `leaks.spec.js` asserts. The count is the measurement variable either way.)
 */
export async function navHomeReturnBare(ctx) {
  await navHomeReturn(ctx, 0);
}

/** home -> Movies grid -> 6 distinct details -> back to home. Seven screens opened and closed. */
export async function navHomeReturnAfterDetails(ctx) {
  await navHomeReturn(ctx, 6);
}

/**
 * home -> search -> type the configured query -> back to home. The search half of the
 * retained-view gate.
 *
 * Search is here because its teardown is the most consequential of the three routed screens
 * and, until ADR 0029, the least exercised: `/search` was `keepAlive`, so a popped
 * search view was suspended rather than closed and `onDestroy` never ran in production,
 * including the part that releases the firmware's global voice route (only one node may hold
 * `voiceEnabled` at a time, so a leaked claim would deny it to the next screen that wants it).
 * `navSearch` already gates on rendered result rows, so the only thing added here is the exit.
 */
export async function navSearchReturn() {
  await navSearch();
  await press(ecp.Key.Back);
  await waitHome();
}

/** details -> OK on default Play/Resume button -> playback begins. */
export async function startPlayback(ctx) {
  await navMovieDetails(ctx);
  await pressPlayButton();
}

/** The details of a film, open -> OK on its default Play/Resume button. */
async function pressPlayButton() {
  // The title label renders before the button row is interactive; wait until
  // focus actually lands inside the details button group (Play or Resume,
  // depending on watch state) before pressing OK, else the press lands too
  // early and playback never starts.
  await waitFocusInside('#buttons', {
    label: 'details play/resume button',
    timeout: 15000,
    interval: 500,
  });
  await press(ecp.Key.Ok);
}

/** Seconds left when the picture of the next episode's button is taken: inside its default 30. */
export const NEXT_EPISODE_SHOT_SECONDS = 25;
// Near enough to the end to reach it soon, far enough for the seek to land before it.
const STILL_WATCHING_SEEK_SECONDS = 10;
// Longer than a picture takes, and past the text's first stage (loadingStages.STILL_LOADING_MS).
const SLOW_START_MS = 60000;

/**
 * How far before its target a seek may land: a device may land a direct-play seek on an
 * earlier frame, where another lands on the target.
 */
export const SEEK_EARLY_LIMIT_S = 10;

/**
 * Whether a seek to `target` seconds landed where the OSD walk can go on from: up to
 * `SEEK_EARLY_LIMIT_S` before it, or up to 5 s after it, the playback a read may catch.
 */
export function seekLanded(position, target) {
  return (
    typeof position === 'number' &&
    position >= target - SEEK_EARLY_LIMIT_S &&
    position <= target + 5
  );
}

/** The hero's playback -> paused at `ctx.seekSeconds` with the controls up (`pauseAt`). */
export async function navOsd(ctx) {
  await startPlayback(ctx);
  await pauseAt(ctx?.heroId, ctx?.seekSeconds);
}

/**
 * Playback of `itemId` -> paused OSD overlay at `seconds`. OSD only appears
 * once the player reaches a playable state (`stateAllowsOSD`), so we wait for it,
 * hide it, then press Play to pause and re-show it. A seek written while paused
 * rebuffers and resumes playback (`autoplayAfterSeek` defaults to true and the app
 * does not set it), so after the seek lands the nav presses Play again. It ends
 * gated on `state = paused` with the OSD visible, the state in which
 * `OSD.inactiveCheck()` stops auto-hiding. The store orchestrator injects the
 * in-film backdrop after this returns.
 */
async function pauseAt(itemId, seconds) {
  // Confirm the player reached a playable state (OSD only shows when it has).
  await waitOsdUp('osd visible', { itemId });
  // Hide the OSD (focus -> player), then Play to PAUSE + re-show the OSD.
  await press(ecp.Key.Back);
  await waitFor('#osd.visible', (v) => v === false, { timeout: 8000, label: 'osd hidden' });
  await press(ecp.Key.Play); // pause + show OSD
  await waitFor('state', (v) => v === 'paused', {
    timeout: 15000,
    interval: 500,
    label: 'player paused (first Play)',
    read: readPlayer(itemId),
  });
  if (itemId) {
    // Seek the player (found by its id == the item id) to the exact target.
    await odc.setValue({ base: 'scene', keyPath: `#${itemId}.seek`, value: seconds });
    // The seek rebuffers and resumes; the player was paused, so `playing` can only come from it.
    await waitFor('state', (v) => v === 'playing', {
      timeout: 30000,
      interval: 500,
      label: 'player resumed after seek',
      read: readPlayer(itemId),
    });
    const position = await readPlayer(itemId)('position');
    if (!seekLanded(position, seconds)) {
      // eslint-disable-next-line no-restricted-syntax -- a fail-fast naming its cause, not a timeout
      throw new Error(
        `pauseAt: player position ${position} after the seek is not within ` +
          `${SEEK_EARLY_LIMIT_S} s before or 5 s after the target ${seconds}`,
      );
    }
    await press(ecp.Key.Play); // pause again, OSD up
    await waitFor('state', (v) => v === 'paused', {
      timeout: 15000,
      interval: 500,
      label: 'player paused (after seek)',
      read: readPlayer(itemId),
    });
  }
  await waitFor('#osd.visible', (v) => v === true, {
    timeout: 15000,
    interval: 500,
    label: 'osd visible (paused)',
  });
}

/**
 * The film with the most of what `need` names, played and paused `seconds` in, with the controls
 * up and focus on their button `buttonId`.
 */
async function navPausedFilm(ctx, { need, seconds }, buttonId) {
  const id = await navFilmWith(ctx, need);
  await pressPlayButton();
  await pauseAt(id, seconds);
  await walkToOsdButton(buttonId, `the ${buttonId} button`);
}

/** The nav to the list the player's button `buttonId` opens, over the film `shot` pauses. */
export const navPlayerList = (shot, buttonId) => async (ctx) => {
  await navPausedFilm(ctx, shot, buttonId);
  await press(ecp.Key.Ok);
  await waitFocusInside('#optionList', {
    label: `the list of ${buttonId}: focused`,
    timeout: 10000,
  });
  await waitImagesPainted(`the list of ${buttonId}`);
};

/** The nav to the Playback Info report, over the film `shot` pauses. */
export const navPlaybackInfo = (shot) => async (ctx) => {
  await navPausedFilm(ctx, shot, 'showVideoInfoPopup');
  await press(ecp.Key.Ok);
  await waitFor('#jrDialog.sections', (sections) => sections?.length > 0, {
    label: 'the Playback Info report',
    timeout: 20000,
  });
  await waitImagesPainted('the Playback Info report');
};

/** Stop the timer that would take a message off the screen, so it is still there for a picture. */
const holdMessage = (timer) => arrange(`${timer}.control`, 'stop', { from: 'scene' });

const waitDialogId = (id) =>
  waitFor('#jrDialog.dialogId', (shown) => shown === id, {
    label: `the message ${id}`,
    timeout: 60000,
  });

/** The message a cast shows, that it plays the title, is gone: it would be in the picture. */
const waitCastMessageGone = () =>
  waitFor('#toast.visible', (visible) => visible === false, {
    label: 'the message of the cast gone',
    timeout: 15000,
  });

/** Play `itemId` from Home, as a cast does, and wait until it plays. */
async function playFromHome(itemId) {
  await cast(itemId);
  await waitFor('state', (state) => state === 'playing', {
    label: `${itemId} playing`,
    timeout: 90000,
    read: readPlayer(itemId),
  });
}

/**
 * Wait for the player's button `buttonId`, then pause the video under it, so its countdown and the
 * time it is offered in both stand still. A pause from the remote would open the controls, which
 * take the button away. `showing` holds for the 10 seconds or more the button is offered.
 */
async function holdPlayerButton(itemId, buttonId) {
  // eslint-disable-next-line jellyrock-rta/wait-justified -- the two buttons' ids, both justified by name in the rule's list
  await waitFor(`#${buttonId}.state`, (state) => state === 'showing', {
    label: `the button ${buttonId}`,
    timeout: 60000,
    interval: 250,
    read: readPlayer(itemId),
  });
  await holdMessage(`#${itemId}.#${buttonId}.#autoDismissTimer`);
  // The button can come up before the seek has played, with Roku's own loading ring still drawn
  await waitFor('state', (state) => state === 'playing', {
    label: `${itemId} playing under its button`,
    timeout: 30000,
    interval: 250,
    read: readPlayer(itemId),
  });
  await waitCastMessageGone();
  await arrange(`#${itemId}.control`, 'pause', { from: 'scene' });
  await waitFor('state', (state) => state === 'paused', {
    label: `${itemId} held`,
    timeout: 15000,
    read: readPlayer(itemId),
  });
}

/** An episode played to its last seconds -> the button for the next one, counting down. */
export async function navNextEpisodeButton(ctx) {
  const { id, runTimeSeconds } = await episodeWithNext(ctx.session);
  await playFromHome(id);
  await arrangeVideoSeek(id, runTimeSeconds - NEXT_EPISODE_SHOT_SECONDS);
  await holdPlayerButton(id, 'nextEpisodeNotification');
}

/** An episode with a marked intro, played into it -> the button that skips it. */
export async function navSkipIntro(ctx) {
  const { id, startSeconds } = await findEpisodeWithSegment(ctx.session, 'Intro');
  await playFromHome(id);
  await arrangeVideoSeek(id, startSeconds + 1);
  await holdPlayerButton(id, 'segmentNotification');
}

/** An episode played to its end -> the next one, with the question whether anyone is watching. */
export async function navStillWatching(ctx) {
  const { id, nextId, runTimeSeconds } = await episodeWithNext(ctx.session);
  await arrange('rtaForceStillWatching', true, { from: 'global' });
  await playFromHome(id);
  await arrangeVideoSeek(id, runTimeSeconds - STILL_WATCHING_SEEK_SECONDS);
  await waitFor('state', (state) => state === 'playing', {
    label: `the next episode ${nextId} playing`,
    timeout: 120000,
    read: readPlayer(nextId),
  });
  await waitDialogId('still-watching');
  await holdMessage('#stillWatchingTimer');
}

/** Where in the song the pictures of the music player are taken: its bar has some of each color. */
const MUSIC_SHOT_SECONDS = 75;
const MUSIC_SHOT_SCRUB_STEPS = 7;
// Short, and still longer than the player takes to open
const SCREENSAVER_SHOT_SECONDS = 5;

/** The album `albumToPlay()` picks, played from Home as a cast does, until its message is gone. */
async function playAlbum(ctx) {
  const { album } = await albumToPlay(ctx.session);
  await cast(album.Id);
  await waitFor('audioPlayer.state', (state) => state === 'playing', {
    label: `the album ${album.Name} playing`,
    timeout: 60000,
    read: getGlobalVal,
  });
  await waitCastMessageGone();
}

/** An album played from Home -> the music player, some way into its first song. */
export async function navNowPlaying(ctx) {
  await playAlbum(ctx);
  await arrange('audioPlayer.seek', MUSIC_SHOT_SECONDS, { from: 'global' });
  await waitFor('audioPlayer.position', (at) => at >= MUSIC_SHOT_SECONDS, {
    label: 'the song playing from the place of the picture',
    timeout: 20000,
    read: getGlobalVal,
  });
}

/** The music player -> its progress bar, moved ahead of the song and not chosen yet. */
export async function navMusicSeek(ctx) {
  await navNowPlaying(ctx);
  await press(ecp.Key.Up);
  await waitFocusInside('#thumb', { label: 'the progress bar focused', timeout: 5000 });
  const ahead = MUSIC_SHOT_SECONDS + MUSIC_SHOT_SCRUB_STEPS * 10;
  for (let i = 0; i < MUSIC_SHOT_SCRUB_STEPS; i++) await press(ecp.Key.Right);
  await waitFor('#seekTimestamp.text', (text) => toSeconds(text) >= ahead, {
    label: 'the progress bar moved ahead',
    timeout: 5000,
    read: getActiveVal,
  });
}

/** The music player -> **Repeat** pressed twice, which repeats one song. */
export async function navMusicRepeat(ctx) {
  await navNowPlaying(ctx);
  await focusDetailButton('repeat');
  for (const mode of ['all', 'one']) {
    await press(ecp.Key.Ok);
    await waitFor('audioPlayer.loopMode', (now) => now === mode, {
      label: `repeat ${mode}`,
      timeout: 5000,
      read: getGlobalVal,
    });
  }
}

/** The music player, left alone -> its screensaver, held where its picture has come in. */
export async function navMusicScreensaver(ctx) {
  await arrange('rtaScreensaverSeconds', SCREENSAVER_SHOT_SECONDS, { from: 'global' });
  await playAlbum(ctx);
  await waitFor('#screenSaverAlbumCover.opacity', (opacity) => opacity === 1, {
    label: "the screensaver's album art",
    timeout: 30000,
    read: getActiveVal,
  });
  await arrange('#screenSaverAlbumAnimation.control', 'stop');
}

/** The hero, played from an address the server has nothing at -> the message that it failed. */
export async function navPlaybackError(ctx) {
  await arrange('rtaFailVideoLoads', 1, { from: 'global' });
  await cast(ctx.heroId);
  await waitDialogId('playback-error');
  await waitCastMessageGone();
}

/** The message that a video failed -> **Details**. */
export async function navPlaybackErrorDetails(ctx) {
  await navPlaybackError(ctx);
  await press(ecp.Key.Right);
  await focusText('Details', { within: '#buttonRow' }).wait({ timeout: 8000 });
  await press(ecp.Key.Ok);
  await waitDialogId('playback-error-details');
}

/** Play on the Movies library, on a server slow to list it -> the spinner that says so. */
export async function navSlowStart(ctx) {
  await failRequests([
    { prefix: 'qp_videoContainerMovies', kind: 'slow', ms: SLOW_START_MS, times: 1 },
  ]);
  await openLibraryByType('movies', libraryIdFor(ctx.libraries, 'movies'), { key: ecp.Key.Play });
  await waitFor('#loadingStageText.text', (text) => text === 'Still loading…', {
    label: 'the text of a slow start',
    timeout: 20000,
  });
}

/** Play on the Movies library, which the server says is empty -> the message about it on Home. */
export async function navNothingToPlay(ctx) {
  await failRequests([{ prefix: 'qp_videoContainerMovies', kind: 'empty', times: 1 }]);
  await openLibraryByType('movies', libraryIdFor(ctx.libraries, 'movies'), { key: ecp.Key.Play });
  await waitFor('#toast.message', (message) => message === 'Nothing to play here.', {
    label: 'the message that there is nothing to play',
    timeout: 15000,
    interval: 250,
  });
  await holdMessage('#toast.#dismissTimer');
  await waitFor('#toastContainer.opacity', (opacity) => opacity === 1, {
    label: 'the message drawn',
    timeout: 5000,
    interval: 250,
  });
}

/**
 * Playback -> trickplay seek strip on the target. The scrubber + position/remaining
 * times are Roku's built-in trickPlayBar (shown during a scrub), not the JellyRock
 * OSD, so we HIDE the OSD (Back) so the player, not the OSD, receives Right; seek
 * one trickplay interval (10s) before the target; then Right scrubs forward one
 * thumbnail onto the target, revealing the carousel + trickPlayBar. No in-film
 * backdrop is injected for this shot (it would render OVER Roku's built-in bar),
 * so the video plane reads black: the bar + filmstrip are what the shot shows.
 */
export async function navTrickplay(ctx) {
  await startPlayback(ctx);
  await waitOsdUp('playback ready (osd)', { itemId: ctx?.heroId });
  await press(ecp.Key.Back); // hide OSD so the player (not the OSD) receives Right
  await waitFor('#osd.visible', (v) => v === false, { timeout: 8000, label: 'osd hidden' });
  await odc
    .setValue({ base: 'focusedNode', keyPath: 'seek', value: ctx.seekSeconds - 10 })
    .catch(() => {});
  await sleep(3000); // let the seek settle
  await press(ecp.Key.Right); // scrub +10s -> target; reveals the carousel + trickPlayBar
  await waitFor('#trickplayCarousel.isVisible', (v) => v === true, {
    timeout: 15000,
    interval: 500,
    label: 'trickplay visible',
  });
  // The center thumbnail shows only once its tile is cached and placed; the caller's image
  // check then waits for it to paint.
  await waitFor('#trickplayCarousel.#posterCenter.visible', (v) => v === true, {
    timeout: 10000,
    interval: 250,
    label: 'trickplay center thumbnail shown',
  });
}

// ---------------------------------------------------------------------------
// Scripted CELL workloads: the `cell-load` measurement family's navs
// ---------------------------------------------------------------------------

/**
 * How far a scripted cell sweep travels, in list positions.
 *
 * ## These numbers are the measurement's denominator: treat them as frozen
 *
 * `scripts/measure.js` records the `--nav` name in every ledger record but has no way to
 * know how far that nav traveled, so the constants here are what make two records with the
 * same nav name comparable. Changing one silently forks the series: every figure taken
 * before the change describes a different workload from every figure taken after, and
 * nothing in the record says so. If a different distance is wanted, add a nav rather than
 * retune these: a name is the only thing a reader can compare on.
 *
 * Chosen to be a few viewports of travel on each axis, which is what forces the cell
 * recycling the ledger exists to count, while staying inside a per-launch budget that ~10
 * launches can pay: at `SCROLL_KEY_INTERVAL_MS` a 12-press sweep is under 2 s of keypresses.
 * They are CEILINGS, not requirements: a fixture with less content clamps (see
 * `sweepExtent`), because these navs also run as functional tests against the thin demo
 * server, where refusing would redden a suite whose reds mean "the screen did not load".
 *
 * `gridRows` is larger than `rows`, because equal press counts are very unequal
 * workloads: one Down in a `MarkupGrid` advances by `numColumns` items (6 on a Stick 4K),
 * while one Down in a RowList advances by a single shelf.
 *
 * There is no `gridCols`. A grid row is exactly `numColumns` wide, so its
 * horizontal axis is traversed WHOLE (`axisEnd`) rather than budgeted. See that function
 * for why budgeting a structurally-bounded axis made the clamp warning fire on every run.
 * `rowItems` is a RowList's shelf only, where a 31-item Cast & Crew row can
 * exceed the budget and the clamp is real news.
 */
const CELL_SWEEP = Object.freeze({ rows: 6, gridRows: 12, rowItems: 12 });

/**
 * Print what the sweep actually did, in one line per screen.
 *
 * The console is the only channel: `measure.js` records the nav's NAME, not its itinerary,
 * so this line is how a reader confirms two runs did the same work. `recovered` is the
 * interesting field: a run that needed corrective presses met a device dropping input,
 * which is worth knowing before trusting a delta.
 *
 * ⚠️ **The emitted `items` field is a WEAKER second opinion than it reads as.** `cell-load`
 * publishes it from `countItems()` at EMIT time, when the screen is hidden and everything
 * has arrived, so it certifies the structure the sweep ENDED on rather than the one it
 * travelled: nine `cellSweepHome` launches read `items: 129` across a 222–253 bind spread.
 * Where a settle was taken, `settle` carries the structure as the sweep saw it at its START,
 * and whether it was still moving then. See `waitRowsSettled`, including the A/B in which
 * that turned out not to be Home's problem. `atStart` is the counter reading at that same
 * gate, and the two travel together in one options object rather than as a positional tail:
 * three of the four sweeps pass neither today and are expected to grow an `atStart` without
 * a `settle`, which positionally would mean each of them writing a `null` to skip a slot.
 *
 * Exported for `nav.test.js`. Its suppression rule is a decision table whose branches are
 * exactly the ones a green device run cannot reach: a build with counters, a build without,
 * and a keyPath that resolves to nothing all print a plausible line, so the device is the
 * wrong instrument for it, the same argument that file's header already makes.
 */
export function reportSweep(name, legs, quiet, { settle = null, atStart = null } = {}) {
  const path = legs
    .map((l) => `${l.axis} ${l.walk.from}->${l.walk.to} of ${l.available}`)
    .join(', ');
  const recovered = legs.reduce((n, l) => n + l.walk.recovered, 0);
  // `at sweep start` is not padding: the ledger publishes a field ALSO called `items`, counted
  // at emit time, and on the 2026-08-22 campaign both read 128, so the two are separable on
  // the line only if the line says which one it is. A reader comparing a settle pair against a
  // ledger pair is comparing the screen the sweep STARTED on against the one it ENDED on.
  // The PER-ROW widths, not only their total. `waitRowsSettled` already walks every row to
  // decide it has stopped changing, so this costs nothing extra, and without it the line
  // cannot answer the question a per-row limit campaign asks: HOW MANY rows are long enough
  // for the horizontal texture window to be reachable (> TEXTURE_BUFFER_THRESHOLD items).
  // `rows` and `items` cannot: 128 items over 12 rows is the same total whether one row
  // holds 64 or every row holds 11, and those are completely different workloads for the
  // layer under test. This is also the standing "nothing logs the populated-row count" gap:
  // a row that received no items is a 0 here, where `rows` counts it the same as any
  // other and two arms differing only in empty rows read as comparable.
  const widths = settle?.widths?.length ? ` widths [${settle.widths.join(',')}]` : '';
  const over = settle
    ? `over ${settle.rows} row(s) / ${settle.items} item(s)${widths} at sweep start` +
      (settle.settled ? ` (settled in ${settle.waitedMs} ms), ` : ' (NEVER SETTLED), ')
    : '';
  console.log(
    `[nav] ${name}: ${over}swept ${path}` +
      (recovered ? `, ${recovered} corrective press(es)` : '') +
      (quiet.instrumented
        ? `; cells ${quiet.quiet ? 'quiet' : 'STILL BUSY'} after ${quiet.waitedMs} ms ` +
          `(${formatCellCounts(quiet.counts)})`
        : quiet.resolved
          ? '; no cell-load counters on this build (perfTiming off)'
          : '; ⚠ the list did not resolve — nothing was settled') +
      // Printed as the BEFORE rather than as a computed delta, so the line carries a reading
      // and not a conclusion: the totals above are cumulative, so any split a reader wants is
      // a subtraction they can check. Suppressed unless BOTH ends are instrumented: half a
      // subtraction is worse than none, because `binds=234` minus `undefined` still formats.
      (atStart?.instrumented && quiet.instrumented
        ? `, of which before the sweep (${formatCellCounts(atStart.counts)})`
        : ''),
  );
  // A caller that took no baseline is the other three sweeps, and silence is right for them.
  // A baseline that was ASKED for and came back empty against an instrumented end is not
  // that, and not a production build either. Dropping it silently would publish the exact
  // failure this split exists to remove: a line that looks complete and is not.
  if (atStart && !atStart.instrumented && quiet.instrumented) {
    console.warn(
      `[nav] ${name}: the at-gate baseline read ` +
        (atStart.resolved
          ? 'no cell-load counters, while the end-of-sweep read found them — the ledger ' +
            'attached to this list AFTER the gate, so the counts below start from an ' +
            'unknown point'
          : 'nothing at all: the list did not resolve, so this baseline describes no list') +
        '. The counts on this line are a TOTAL with no seam in it — do not attribute any ' +
        'of them to the sweep.',
    );
  }
}

/**
 * Sweep a two-level RowList: down to the widest row in scope, right along it, then on down
 * to the row limit. Shared by every RowList-backed cell screen (Home, ItemDetails extras).
 * They differ only in which list they drive and how they are reached.
 *
 * ## Why both axes
 *
 * They recycle different things. Moving DOWN brings whole rows into the render window, so it
 * binds a row's worth of cells at a time and is the axis Home's first paint pays; moving
 * RIGHT recycles cells within one shelf, which is the axis a user browsing produces and the
 * one the extras-row flicker was reported on.
 *
 * ## Why the horizontal leg hunts for the WIDEST row rather than using the one it lands on
 *
 * Measured, not guessed: the first version swept right on whichever row the vertical leg
 * ended on, and on `.177`'s ItemDetails that was a 1-item row, so the horizontal leg
 * travelled ZERO and three launches agreed on a number that had never exercised the axis the
 * defect was reported on. A rate that reproduces perfectly can still be a rate for the wrong
 * workload. Picking the widest row in scope puts the travel where the content is, on any
 * fixture, and stays deterministic: same content, same choice.
 *
 * The row is picked from ONE batched read of the rows in scope rather than a read per row:
 * a one-shot look at the screen, per `tests/rta/lib/CLAUDE.md`.
 *
 * The caller establishes focus inside the list first; `scrollFocus` gates on the index being
 * readable, but it cannot make focus arrive.
 */
async function sweepRowList(listId, { label } = {}) {
  const rowCount = await getActiveVal(`${listId}.content.getChildCount()`);
  const rowLimit = sweepBudget(`${label} rows`, CELL_SWEEP.rows, rowCount);
  const widths = await getActiveVals(
    [...Array(rowLimit + 1).keys()].map((r) => `${listId}.content.${r}.getChildCount()`),
  );
  const widthOf = (r) => (typeof widths[r] === 'number' ? widths[r] : 0);
  const widestRow = widths.reduce((best, _w, r) => (widthOf(r) > widthOf(best) ? r : best), 0);
  const colLimit = sweepBudget(
    `${label} row ${widestRow} items`,
    CELL_SWEEP.rowItems,
    widthOf(widestRow),
  );

  const row = (v) => (Array.isArray(v) ? v[0] : undefined);
  const item = (v) => (Array.isArray(v) ? v[1] : undefined);
  const vertical = (target, legLabel) =>
    scrollFocus({
      keyPath: `${listId}.rowItemFocused`,
      select: row,
      read: getActiveVal,
      target,
      forwardKey: ecp.Key.Down,
      backKey: ecp.Key.Up,
      label: legLabel,
    });

  const toWidest = await vertical(widestRow, `${label} rows -> ${widestRow}`);
  const across = await scrollFocus({
    keyPath: `${listId}.rowItemFocused`,
    select: item,
    read: getActiveVal,
    target: colLimit,
    forwardKey: ecp.Key.Right,
    backKey: ecp.Key.Left,
    label: `${label} row ${widestRow} items`,
  });
  const toLimit = await vertical(rowLimit, `${label} rows -> ${rowLimit}`);

  return [
    { axis: `rows -> ${widestRow}`, walk: toWidest, available: rowCount },
    { axis: `row ${widestRow} items`, walk: across, available: widthOf(widestRow) },
    { axis: `rows -> ${rowLimit}`, walk: toLimit, available: rowCount },
  ];
}

/**
 * home -> sweep Home's rows -> open Settings, which hides Home and emits its cell-load
 * session.
 *
 * ## Why it leaves through Settings
 *
 * The counters are published by `hideTextureManager` / `destroyTextureManager`, so a sweep
 * that stays on the screen it measured records nothing at all. Home cannot be backed
 * out of, and every other exit is itself cell-bearing: opening a library grid mounts a
 * `BaseGridView` that emits a second, unswept sample, and switching to the Favorites tab
 * destroys HomeRows only to build FavoritesRows. Settings is the one exit that mounts no
 * cells, so the launch carries exactly one cell-load sample and needs no `--component`.
 *
 * The walk back up to row 0 is part of the itinerary rather than a tidy-up: Home releases
 * focus to the overhang only from row 0 (`walkHomeToFirstRow`), so SOMETHING has to make
 * that trip. Doing it here, gated, keeps it inside the recorded distance instead of leaving
 * it to `focusOverhangIcon`'s recovery walk, which would also warn on every single run about
 * a row index this nav moved on purpose.
 */
export async function navCellSweepHome() {
  await waitHome();
  await waitFocusInHomeContent();
  await sweepHomeTabAndLeave('cellSweepHome');
}

/**
 * home -> its Favorites tab -> the same sweep and the same exit as `cellSweepHome`, over
 * `FavoritesRows`. Selecting the tab destroys HomeRows (`Home.onTabChanged`), which emits
 * Home's own sample before the sweep starts; run it with `--component FavoritesRows` to keep
 * that one out. The fixture's favorites are few, so the sweep takes the rows and items there
 * are and says so (`sweepBudget`).
 */
export async function navCellSweepFavorites() {
  await selectHomeTab('favorites');
  await sweepHomeTabAndLeave('cellSweepFavorites');
}

/**
 * The sweep both Home tabs share, from focus inside the tab's row list: settle, sweep, back to
 * row 0, wait for the cells to go quiet, report, leave through Settings.
 */
async function sweepHomeTabAndLeave(name) {
  const list = await homeListId();
  // The opening half of `waitCellsQuiet`, and the reason this sweep never reproduced:
  // `waitHome()` waits for the first load only, and Home can keep inserting and filling rows
  // mid-list afterwards (a refresh). Reading the itinerary off that screen picks a row
  // count and a widest row that another launch need not agree with. See `waitRowsSettled`
  // for what the gate can and cannot prove, and why only Home carries it.
  const settle = await waitRowsSettled(list, { read: getActiveVal });
  // The subtrahend. Home's counters at the gate are everything the screen did loading ITSELF,
  // so the sweep's own work is the difference and not the total the ledger emits. Taken here
  // rather than inside `sweepRowList` because the settle above is what makes the instant
  // meaningful: read before the structure stops moving and the baseline is a moving target.
  const atStart = await readCellCounts(list);
  const legs = await sweepRowList(list, { label: name });
  const back = await scrollFocus({
    keyPath: `${list}.rowItemFocused`,
    select: (v) => (Array.isArray(v) ? v[0] : undefined),
    read: getActiveVal,
    target: 0,
    forwardKey: ecp.Key.Down,
    backKey: ecp.Key.Up,
    label: `${name} back to row 0`,
  });
  legs.push({ axis: 'rows -> 0', walk: back, available: legs[0].available });
  const quiet = await waitCellsQuiet(list, { read: getActiveVal });
  reportSweep(name, legs, quiet, { settle, atStart });
  await navSettings();
}

/**
 * home -> Movies grid -> sweep the grid -> back to home, which pops the grid and emits its
 * cell-load session.
 *
 * The one screen session 16 never measured under load: the grid line it recorded came from a
 * view that was opened and immediately selected out of, so no cell ever recycled and its
 * 1.00 rebind rate was the trivial load-only result.
 *
 * ## Why a grid needs both axes, and why the vertical one is the workload
 *
 * A `MarkupGrid`'s `itemFocused` is a flat index over a 2-D layout, and the two directions
 * move it very differently. MEASURED on `.177`, 2026-08-20: Down moves it by `numColumns`
 * (6 there), Right by exactly one, and Right does not wrap at a row end, so from index 0 the
 * sixth Right and every one after it is inert. Down is therefore what actually scrolls a
 * grid, and it is also what a user does; Right only walks the row it lands on.
 *
 * The vertical target is pinned to a FULL row for a reason the same probe found: Down out of
 * the last full row lands on the final item rather than the same column (23 -> 27 on a
 * 28-tile grid), so an index computed as `row * numColumns` is not reachable there and the
 * walk would press at a position the grid cannot stop on.
 *
 * ## Why it walks back up, when the other sweeps do not
 *
 * Because a one-way pass leaves `GridItem`'s reload path unexecuted, and that path is real
 * code with no other coverage. A tile releases its texture when it scrolls out of the render
 * window (`unloadGridTexture`) and restores it when it comes back (`reloadGridTexture`):
 * two separate subs from the `JRRowItem` pair the RowList sweeps exercise. Measured before
 * this leg existed: three launches all read `unloads` 6 and `reloads` **1**, so tiles were
 * being released and essentially never restored, and any change to the restore guard would
 * have been invisible to every sweep in the suite.
 *
 * MEASURED before and after on the same 28-tile library, n=3 each: `reloads` **1 -> 7** and
 * `loadsStarted` **28 -> 34**, the +6 matching the extra reloads exactly because
 * `reloadGridTexture` bumps both in one block. `binds` stayed at **28** and `bindsRedundant`
 * at **0**, so `loadsStarted - reloads` is 27 either way: the bind path is untouched and the
 * leg adds reload coverage without changing the rest of the workload.
 *
 * That last part is worth keeping in mind before reading anything into a grid's rebind rate:
 * a returning tile reloads a texture, it does not re-bind, so `binds / items` on a grid is a
 * coverage fraction rather than a measure of waste and this leg does not move it.
 * `docs/dev/measuring-performance.md` carries the full reading of that ratio.
 *
 * Not applied to `sweepRowList`: `cellSweepExtras` is the arm the reload work is
 * measured against, its itinerary is the denominator a recorded baseline was taken at, and it
 * already drives its reload path hard (`reloads` 123 against the grid's 1). Changing it would
 * retire that baseline to buy coverage it already has.
 *
 * Reads are scoped to the active routed view: `#itemGrid` recurs on every `BaseGridView`,
 * and Home stays in the tree behind this one.
 */
export async function navCellSweepGrid(ctx) {
  await navLibraryGrid(ctx);
  await waitFocusInside('#itemGrid');
  const [tiles, columns] = await getActiveVals([
    '#itemGrid.content.getChildCount()',
    '#itemGrid.numColumns',
  ]);
  if (typeof columns !== 'number' || columns < 1) {
    // A fail-fast naming its cause: every index in this sweep is arithmetic on `numColumns`,
    // and guessing it would walk to positions the grid cannot stop on.
    // eslint-disable-next-line no-restricted-syntax -- fail-fast, cause already named
    throw new Error(
      `cellSweepGrid: #itemGrid.numColumns read ${JSON.stringify(columns)} — the sweep's ` +
        'row arithmetic has nothing to stand on',
    );
  }
  // FULL rows only; see the docblock. A partial last row is not a stop the walk can name.
  const fullRows = Math.floor((typeof tiles === 'number' ? tiles : 0) / columns);
  const rowTarget = sweepBudget('cellSweepGrid rows', CELL_SWEEP.gridRows, fullRows);
  const down = await scrollFocus({
    keyPath: '#itemGrid.itemFocused',
    read: getActiveVal,
    target: rowTarget * columns,
    stride: columns,
    forwardKey: ecp.Key.Down,
    backKey: ecp.Key.Up,
    label: 'cellSweepGrid rows',
  });

  // A whole-axis traverse, not a budget: the row is `numColumns` wide by layout, so
  // reaching its end is the itinerary succeeding and must not report a clamp.
  //
  // Bounded by the TILE COUNT as well as by the column count, for the one case where those
  // differ: a library thinner than one row (fewer than `numColumns` items) has no full row
  // at all, so row 0 holds `tiles` items and not `columns`. Walking to `columns - 1` there
  // presses Right at positions the grid has nothing in, which does not fail fast: the walk
  // never arrives and times out blaming `#itemGrid`, that is, it reports "the screen never
  // loaded" about a fixture that loaded fine. Found by enumerating every (columns, tiles)
  // shape rather than on a device; the demo server is one thin library away from it.
  const rowWidth = Math.min(columns, typeof tiles === 'number' ? tiles : 0);
  const colTarget = axisEnd('cellSweepGrid columns', rowWidth);
  const right = await scrollFocus({
    keyPath: '#itemGrid.itemFocused',
    read: getActiveVal,
    target: rowTarget * columns + colTarget,
    forwardKey: ecp.Key.Right,
    backKey: ecp.Key.Left,
    label: `cellSweepGrid row ${rowTarget} columns`,
  });

  // Back UP to row 0, staying in the same column. This is the leg that makes the grid's
  // reload path reachable at all; see the docblock. The target is `colTarget` rather than
  // 0 because the walk moves a whole row per press: from `rowTarget * columns + colTarget`
  // the distance home is exactly `rowTarget` strides, while index 0 would not be a whole
  // number of them and `scrollFocus` would (correctly) refuse it.
  const back = await scrollFocus({
    keyPath: '#itemGrid.itemFocused',
    read: getActiveVal,
    target: colTarget,
    stride: columns,
    forwardKey: ecp.Key.Down,
    backKey: ecp.Key.Up,
    label: 'cellSweepGrid rows -> 0',
  });

  const quiet = await waitCellsQuiet('#itemGrid', { read: getActiveVal });
  reportSweep(
    'cellSweepGrid',
    [
      { axis: `rows (x${columns} tiles)`, walk: down, available: fullRows },
      { axis: `row ${rowTarget} columns`, walk: right, available: rowWidth },
      { axis: 'rows -> 0', walk: back, available: fullRows },
    ],
    quiet,
  );
  await press(ecp.Key.Back);
  await waitHome();
}

/**
 * home -> Movies grid -> movie detail -> sweep the extras rows -> back, which pops
 * ItemDetails and emits `ExtrasRowList`'s cell-load session.
 *
 * This is where the defect that started the investigation lives: 27 of 77 binds redundant
 * and 22 of 23 image loads failing, on rows whose Person items carry `PrimaryImageTag`s
 * whose files are gone. Session 16 measured that by hand; this is the same walk with a
 * denominator.
 *
 * The launch carries THREE cell-load samples: Home's (hidden when the grid opens), the
 * grid's (hidden when the detail opens) and this one. So a measurement of it must name
 * `--component ExtrasRowList`. That is the shape rather than a defect: reaching the extras
 * rows means loading both screens above them, and both loads really happened.
 */
export async function navCellSweepExtras(ctx) {
  await navMovieDetails(ctx);
  await press(ecp.Key.Down); // buttons -> extras rows panel
  await waitFocusInside('#extrasGrid');
  const legs = await sweepRowList('#extrasGrid', { label: 'cellSweepExtras' });
  const quiet = await waitCellsQuiet('#extrasGrid', { read: getActiveVal });
  reportSweep('cellSweepExtras', legs, quiet);
  // Back is not intercepted in the extras panel (`ItemDetails.onKeyEvent` handles only Up
  // and Down there), so one press pops the whole screen and lands back on the grid. The key
  // can arrive as a navigation ends and be dropped, and the app counts the drop, so it is
  // re-sent exactly once per drop.
  const resendBack = await sendCounted(ecp.Key.Back);
  await waitFocusInside('#itemGrid', {
    label: 'cellSweepExtras back on the grid',
    timeout: 20000,
    interval: 500,
    action: resendBack,
  });
}

/**
 * home -> search -> type the configured query -> sweep the result rows -> back to home,
 * which pops the search view and emits its cell-load session.
 *
 * `navSearch` already lands focus on `#searchSelect` (it walks off the keyboard onto the
 * first result), so the sweep starts from the state it leaves behind. The rows are grouped
 * by result type (Movies, Episodes, People, …), which makes this the one cell screen whose
 * rows hold different item shapes, and People is exactly the type carrying the
 * stale image tags the extras row trips over.
 *
 * Two cell-load samples per launch, so a measurement of it must name `--component SearchRow`.
 * Reaching search through the overhang still HIDES Home, and a hidden screen publishes, so
 * "no grid was opened" does not mean "only one screen emitted". Verified on `.177`
 * 2026-08-20: the launch carried `HomeRows` and `SearchRow`, and the tool refused a median
 * until one was named. `cellSweepHome` is the only one of these navs that needs no
 * `--component`, because the screen it measures IS the one being hidden and its exit
 * (Settings) has no cells of its own.
 */
export async function navCellSweepSearch() {
  await navSearch();
  const legs = await sweepRowList('#searchSelect', { label: 'cellSweepSearch' });
  const quiet = await waitCellsQuiet('#searchSelect', { read: getActiveVal });
  reportSweep('cellSweepSearch', legs, quiet);
  await press(ecp.Key.Back);
  await waitHome();
}

/**
 * The itinerary of `navGridScroll`, and the denominator its `item-grid paging` line is read
 * against. These are PR D's (#1046) probe values, kept exactly so that a run of this nav
 * compares with the figures recorded then (`docs/dev/home-first-paint-performance.md`,
 * "Grid paging").
 *
 * - `restMs`: at rest on the loaded grid before the first press: the runway's "one screen
 *   ahead at rest" gets to load.
 * - `pressEveryMs`: the sleep AFTER each Down, not a schedule: the cadence is this plus one
 *   ECP round trip, which is what the recorded runs pressed at.
 * - `scrollMs`: how long Down is pressed.
 * - `drainMs`: after the last press, so a page already in flight lands inside the session
 *   rather than being cut off by Back.
 */
const GRID_SCROLL = Object.freeze({
  restMs: 3000,
  pressEveryMs: 150,
  scrollMs: 20000,
  drainMs: 3000,
});

/**
 * home -> Movies grid -> press Down on a timer -> back, which destroys the grid and emits
 * `BaseGridView`'s `item-grid paging` line (the `item-grid-paging` family).
 *
 * Timed presses, not a `scrollFocus` walk, and that is the point of it: a walk waits for focus
 * to arrive before pressing again, so it can never out-run the loaded rows and would measure
 * zero stalls on any build. A user holding Down does not wait, and neither does this. Presses
 * at the last loaded row go nowhere, so `furthestRow` is an outcome of the run, not an input.
 *
 * The presses start only once focus is inside the grid: a press before that goes to whatever
 * holds focus, and the scroll would be shorter than the itinerary says.
 */
export async function navGridScroll(ctx) {
  await navLibraryGrid(ctx);
  await waitFocusInside('#itemGrid');
  await sleep(GRID_SCROLL.restMs);
  let presses = 0;
  const end = Date.now() + GRID_SCROLL.scrollMs;
  while (Date.now() < end) {
    await press(ecp.Key.Down);
    presses++;
    await sleep(GRID_SCROLL.pressEveryMs);
  }
  await sleep(GRID_SCROLL.drainMs);
  // `itemFocused` reports only where a scroll stops, and it has stopped.
  const [focused, columns] = await getActiveVals(['#itemGrid.itemFocused', '#itemGrid.numColumns']);
  const row =
    typeof focused === 'number' && typeof columns === 'number' && columns > 0
      ? Math.floor(focused / columns)
      : '?';
  console.log(
    `[nav] gridScroll: ${presses} Down presses over ${GRID_SCROLL.scrollMs / 1000} s; focus came to rest on row ${row}`,
  );
  await press(ecp.Key.Back);
  await waitHome();
}

/** The navs that play the hero, so Jellyfin saves a watch position when they stop. */
export const PLAYBACK_NAVS = [navOsd, navTrickplay, navOsdGearMenu];
