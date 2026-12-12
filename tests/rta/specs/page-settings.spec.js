/**
 * Page settings: the overhang's settings icon on a screen that offers settings of its own.
 *
 * A screen only declares them (JRScreen.pageSettingsEntries); the scene presents a menu that
 * hangs under the icon, the page's entries above All settings (JRScene.openPageMenu). A movie
 * library's Movies tab offers Layout, and every library with tabs offers Default tab
 * (default-tab.spec.js covers that entry). An entry opens a list of its options, Back there
 * returns to the menu on that entry's row, and a pick applies at once: the tab is redrawn,
 * focus goes to the grid, the choice is saved for that view, and the sort and a letter picked
 * on the letter rail are left alone.
 * A screen with nothing to offer (a network opened from a TV library, which has one view and
 * one layout) still opens Settings in one press.
 */
import { beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate, getJson, getLibraries, libraryIdFor, tokenHeader } from '../lib/jellyfin.js';
import { seedHome, seedLibraryLanding, assertSeedTookEffect, heldDefaultTab } from '../lib/seed.js';
import { hardRelaunch } from '../lib/driver.js';
import { arrange } from '../lib/arrange.js';
import { captureRawUI } from '../capture.js';
import { Key, press, read, see, STEPPED_DROP_WAIT_MS } from '../lib/verbs.js';
import {
  home,
  itemDetails,
  libraryGrid,
  listDialog,
  overhang,
  overlayDialog,
  settings,
} from '../lib/screens/index.js';

const LOCALE = RTA_CONFIG.languages[0];
const atSettingsIcon = overhang.onIcon('settingsIcon');
// A sort the grid does not default to, so a reset to the default would show.
const SEEDED_SORT = 'DateCreated:desc';

let session;
let libraries;
let moviesId;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  libraries = await getLibraries(session);
  moviesId = libraryIdFor(libraries, 'movies');
});

/**
 * A cold start with the movie library seeded to open `view`, drawn in `layout` when given,
 * with any further registry values in `values`.
 */
async function launchWithMovies(label, view, layout, values = {}) {
  const expectedServer = await seedHome(session, LOCALE);
  // rta-run.js restores the whole registry after the run.
  const landing = await seedLibraryLanding(session, moviesId, view, {
    layout,
    sort: SEEDED_SORT,
    extra: values,
  });
  await hardRelaunch();
  await assertSeedTookEffect(expectedServer, label, { landing });
  await home.settled();
}

/** From a library's content: Up into the overhang row, then along it to the gear. */
function focusGear(label) {
  return overhang.toIcon('settingsIcon', label, { walkLabel: `the gear on ${label}` });
}

/** What the app holds for the movie library's display settings (its registry keys, in memory). */
async function movieDisplaySettings() {
  const { all } = await read({ all: 'user.settings.displaySettings' }, { from: 'global' });
  return all?.[moviesId] ?? {};
}

/** Whether the layout's presentation panel shows, read once. */
async function presentationShown() {
  return (await read({ shown: '#presentationInfo.visible' }, { from: 'scene' })).shown;
}

it('the gear on a movie library opens a menu under it: its page entries, then All settings', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  await launchWithMovies('page settings menu', 'movies', 'grid');
  await libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });
  await focusGear('the movie grid');

  await press(Key.Ok, { causes: listDialog.pageMenu });
  expect(await listDialog.rows(), 'each entry with its value, then All settings').toEqual([
    'Layout (Grid)',
    'Items per row (7)',
    'Item Titles (Enabled)',
    'Default tab (Movies)',
    'All settings',
  ]);
  expect(await listDialog.icons(5), 'each row wears its glyph, All settings the gear').toEqual([
    'pkg:/images/icons/layout_$$RES$$.png',
    'pkg:/images/icons/itemsPerRow_$$RES$$.png',
    'pkg:/images/icons/itemTitles_$$RES$$.png',
    'pkg:/images/icons/defaultTab_$$RES$$.png',
    'pkg:/images/icons/settings_menu_$$RES$$.png',
  ]);
  if (process.env.RTA_CAPTURE) await captureRawUI('page-settings-menu');
  expect((await listDialog.state()).focused, 'focus opens on the first entry').toBe(0);

  // The icon is in the overhang row, with nothing above it: the menu hangs below.
  const { icon } = await read(
    { icon: '#overhang.#cluster.#settingsIcon.sceneBoundingRect()' },
    { from: 'scene' },
  );
  const panel = await listDialog.panelRect();
  expect(panel.y, 'the menu starts under the icon').toBeGreaterThanOrEqual(icon.y + icon.height);
  expect(panel.y + panel.height, 'and stays on screen').toBeLessThanOrEqual(1080);

  await press(Key.Back, { causes: overlayDialog.closed, label: 'Back closed the menu' });
  await see(atSettingsIcon, { timeout: 8000, interval: 250, label: 'the gear again' });
  expect(await settings.versionLabel(), 'Settings did not open').toBeUndefined();
});

it('Layout lists the layouts, Back returns to the menu, and a pick redraws the tab and is kept', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  await launchWithMovies('page settings layout', 'movies', 'grid');
  await libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });
  expect(await presentationShown(), 'the poster grid to begin with').toBe(false);
  await focusGear('the movie grid');

  await press(Key.Ok, { causes: listDialog.pageMenu });
  // The picker replaces the menu: wait for its own rows, not for any list.
  await press(Key.Ok, {
    causes: listDialog.firstRow((t) => t === 'Grid with details'),
    label: 'the Layout list',
    timeout: 10000,
  });
  expect(await listDialog.rows()).toEqual(['Grid with details', 'Grid']);
  expect(await listDialog.rowSelected(1), 'the layout in force is marked').toBe(true);
  await see(
    listDialog.focused((n) => n === 1),
    { label: 'focus opens on the layout in force', timeout: 8000 },
  );

  // Back from the list is back to the menu, on the row it was opened from.
  await press(Key.Back, {
    causes: listDialog.firstRow((t) => t === 'Layout (Grid)'),
    label: 'the menu again',
    timeout: 10000,
  });
  await see(
    listDialog.focused((n) => n === 0),
    { label: 'on the Layout row', timeout: 8000 },
  );

  await press(Key.Ok, {
    causes: listDialog.firstRow((t) => t === 'Grid with details'),
    label: 'the Layout list again',
    timeout: 10000,
  });
  await see(
    listDialog.focused((n) => n === 1),
    { label: 'focus on the layout in force', timeout: 8000 },
  );
  await press(Key.Up, {
    causes: listDialog.focused((n) => n === 0),
    label: 'Presentation focused',
    timeout: 8000,
  });
  await press(Key.Ok, { causes: overlayDialog.closed, label: 'the pick closed the list' });
  await see(
    libraryGrid.presentation((v) => v === true),
    { label: 'the tab redrawn in presentation', timeout: 20000 },
  );
  await see(libraryGrid.focused, { label: 'focus on the grid after the pick', timeout: 20000 });

  const saved = await movieDisplaySettings();
  expect(saved.layout_movies, 'saved for the Movies view').toBe('presentation');
  expect(saved.sort_movies, 'a layout change is not a view change: the sort stays').toBe(
    SEEDED_SORT,
  );
  expect(await heldDefaultTab(moviesId), 'and so does the default tab').toBe('movies');

  // Leave and come back: the library opens as it was left.
  await press(Key.Back, { causes: home.open, label: 'Home, Back from the library' });
  await home.settled();
  await libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });
  await see(
    libraryGrid.presentation((v) => v === true),
    { label: 'presentation again on reopening', timeout: 20000 },
  );

  // And the menu now names the new value.
  await focusGear('the movie grid');
  await press(Key.Ok, { causes: listDialog.pageMenu });
  expect((await listDialog.rows())[0]).toBe('Layout (Grid with details)');
  await press(Key.Back, { causes: overlayDialog.closed, label: 'Back closed the menu' });
});

it('Items per row lists the counts, and a pick redraws the grid and is kept', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  await launchWithMovies('page settings columns', 'movies', 'grid');
  await libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });
  expect(await libraryGrid.shape(), 'seven to a row until a count is picked').toEqual({
    columns: 7,
    itemSize: [228, 342],
  });
  await focusGear('the movie grid');

  await press(Key.Ok, { causes: listDialog.pageMenu });
  await press(Key.Down, {
    causes: listDialog.focused((n) => n === 1),
    label: 'the Items per row row',
    timeout: 8000,
  });
  await press(Key.Ok, {
    causes: listDialog.firstRow((t) => t === '3'),
    label: 'the Items per row list',
    timeout: 10000,
  });
  expect(await listDialog.rows()).toEqual(['3', '4', '5', '6', '7', '8', '9', '10', '11']);
  await see(
    listDialog.focused((n) => n === 4),
    { label: 'focus opens on the count in force', timeout: 8000 },
  );
  for (const row of [5, 6]) {
    await press(Key.Down, {
      causes: listDialog.focused((n) => n === row),
      label: `row ${row} of the list`,
      timeout: 8000,
    });
  }
  await press(Key.Ok, { causes: overlayDialog.closed, label: 'the pick closed the list' });
  await libraryGrid.settled({ label: 'the grid after the count pick' });
  await see(libraryGrid.focused, { label: 'focus on the grid after the pick', timeout: 20000 });
  expect(await libraryGrid.shape(), 'nine to a row, drawn at once').toEqual({
    columns: 9,
    itemSize: [168, 252],
  });
  if (process.env.RTA_CAPTURE) {
    await captureRawUI('page-settings-nine-per-row');
  }

  const saved = await movieDisplaySettings();
  expect(saved.columns_movies, 'saved for the Movies view').toBe('9');
  expect(saved.sort_movies, 'a size change is not a view change: the sort stays').toBe(SEEDED_SORT);

  // Leave and come back: the library opens as it was left.
  await press(Key.Back, { causes: home.open, label: 'Home, Back from the library' });
  await home.settled();
  await libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });
  expect((await libraryGrid.shape()).columns, 'nine again on reopening').toBe(9);
});

it('Item Titles from the menu hides the titles at once and is the app-wide setting', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  await launchWithMovies('page settings titles', 'movies', 'grid');
  await libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });
  const before = await read(
    { spacing: '#itemGrid.itemSpacing', title: '#itemGrid.content.0.title' },
    { from: 'scene' },
  );
  expect(before.spacing, 'the row gap holds a line of title').toEqual([21, 69]);
  await focusGear('the movie grid');

  await press(Key.Ok, { causes: listDialog.pageMenu });
  for (const row of [1, 2]) {
    await press(Key.Down, {
      causes: listDialog.focused((n) => n === row),
      label: `row ${row} of the menu`,
      timeout: 8000,
    });
  }
  await press(Key.Ok, {
    causes: listDialog.firstRow((t) => t === 'Disabled'),
    label: 'the Item Titles list',
    timeout: 10000,
  });
  expect(await listDialog.title(), 'the list says how far the setting reaches').toBe(
    'Item Titles (all libraries)',
  );
  // The list opens on Enabled, the value in force, and lists the Settings screen's words
  await see(
    listDialog.focused((n) => n === 1),
    { label: 'Enabled focused', timeout: 8000 },
  );
  await press(Key.Up, {
    causes: listDialog.focused((n) => n === 0),
    label: 'Disabled focused',
    timeout: 8000,
  });
  await press(Key.Ok, { causes: overlayDialog.closed, label: 'the pick closed the list' });
  await libraryGrid.settled({ label: 'the grid after the titles pick' });
  await see(libraryGrid.focused, { label: 'focus on the grid after the pick', timeout: 20000 });
  const { spacing, isShown, setting } = await read(
    {
      spacing: '#itemGrid.itemSpacing',
      isShown: '#routerOutlet.showItemTitles',
      setting: '#itemGrid.numColumns',
    },
    { from: 'scene' },
  );
  expect(spacing, 'the row gap closes to the column gap').toEqual([21, 21]);
  expect(setting, 'the count is untouched').toBe(7);
  expect(isShown).not.toBe(true);
  const { shown: appWide } = await read(
    { shown: 'user.settings.itemGridShowTitles' },
    { from: 'global' },
  );
  expect(appWide, 'the app-wide setting is what changed').toBe(false);
  if (process.env.RTA_CAPTURE) await captureRawUI('page-settings-titles-hidden');
});

/** Star from the grid, then menu row `menuRow`, then list row `listRow` of a list whose first row reads `firstRow`. */
async function pickFromStar(label, menuRow, firstRow, listRow) {
  await press(Key.Option, { causes: listDialog.pageMenu, label });
  await listDialog.walkTo(menuRow, `${label}: the menu row`);
  await press(Key.Ok, {
    causes: listDialog.firstRow((t) => t === firstRow),
    label: `${label}: the list`,
    timeout: 10000,
  });
  await listDialog.walkTo(listRow, `${label}: the list row`);
  await press(Key.Ok, { causes: overlayDialog.closed, label });
  await see(libraryGrid.focused, { label: `${label}: focus on the grid`, timeout: 20000 });
}

it('a pick from the page menu redraws the grid in place: same item, same items, no reload', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  await launchWithMovies('page settings in place', 'movies', 'grid', {
    [`display.${moviesId}.columns_movies`]: '3',
  });
  await libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });
  await see(libraryGrid.focused, { label: 'focus on the movie grid', timeout: 20000 });
  // Three to a row puts the seventh movie on the third row: far enough in to be lost by a reload
  const focused = 6;
  await libraryGrid.scrollTo(focused, { stride: 3, label: 'to the seventh movie' });
  // A reload builds a new content node, so a mark on this one says whether the items were kept
  await arrange('#itemGrid.content.title', 'rta-kept', { from: 'scene' });

  async function expectKept(label, columns) {
    const { index, count, mark, stripTitle, focusedTitle } = await read(
      {
        index: '#itemGrid.itemFocused',
        count: '#itemGrid.numColumns',
        mark: '#itemGrid.content.title',
        stripTitle: '#headerStrip.#title.text',
        focusedTitle: `#itemGrid.content.${focused}.title`,
      },
      { from: 'scene' },
    );
    expect(count, `${label}: the count drawn`).toBe(columns);
    expect(index, `${label}: the same item in focus`).toBe(focused);
    expect(mark, `${label}: the same items, not a reload`).toBe('rta-kept');
    expect(typeof focusedTitle, `${label}: the focused item read`).toBe('string');
    expect(stripTitle, `${label}: the strip names it`).toBe(focusedTitle);
  }

  async function expectTitles(label, isShown) {
    const titles = await libraryGrid.cellTitles();
    expect(titles.length, `${label}: cells read`).toBeGreaterThan(0);
    for (const cell of titles) expect(cell.visible, `${label}: "${cell.text}"`).toBe(isShown);
  }

  await pickFromStar('nine to a row', 1, '3', 6);
  await expectKept('nine to a row', 9);
  await expectTitles('nine to a row', true);

  // A cell the grid keeps on its item gets no new bind: it has to follow the setting itself
  await pickFromStar('titles hidden', 2, 'Disabled', 0);
  await expectKept('titles hidden', 9);
  await expectTitles('titles hidden', false);

  await pickFromStar('the presentation layout', 0, 'Grid with details', 0);
  await expectKept('the presentation layout', 9);
  expect(await presentationShown(), 'the panel shows').toBe(true);

  await pickFromStar('the grid layout', 0, 'Grid with details', 1);
  await expectKept('the grid layout', 9);
  expect(await presentationShown(), 'the panel is gone').toBe(false);

  // The titles changed while the library was covered, as Settings or another library's
  // menu changes them: the way back redraws, and keeps the place
  await press(Key.Ok, { causes: itemDetails.title, label: "the movie's details", timeout: 20000 });
  await arrange('user.settings.itemGridShowTitles', true, { from: 'global' });
  await press(Key.Back, { causes: libraryGrid.focused, label: 'back on the grid', timeout: 20000 });
  await expectKept('back from the details', 9);
  await expectTitles('back from the details', true);
});

it('a titles change made while the genre rows were covered draws them again without a load', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  await launchWithMovies('page settings titles genres', 'genres');
  await libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });
  await see(libraryGrid.genreRows, { label: 'focus in the genre rows', timeout: 20000 });
  const { rows, wereShown } = await read({
    rows: '#genreList.content.getChildCount()',
    wereShown: 'showItemTitles',
  });
  if (!(rows > 0)) testCtx.skip('the movie library shows no genre rows');
  expect(wereShown, 'titles show before the change').toBe(true);
  // A load gives the rows a new content node, so a mark on this one says whether they were kept
  await arrange('#genreList.content.title', 'rta-kept', { from: 'scene' });

  await focusGear('the genre rows');
  await overhang.openSettings({ pageMenu: true });
  // As Settings saves it; what is under test is the way back, not the Settings menus
  await arrange('user.settings.itemGridShowTitles', false, { from: 'global' });
  // A genre load started from here holds in its skeleton stage, so one cannot finish unseen
  await arrange('rtaSkeletonHoldMs', 15000, { from: 'global' });
  // Focus goes back to the gear that opened Settings, after the library is shown again
  await press(Key.Back, {
    causes: atSettingsIcon,
    timeout: 8000,
    interval: 250,
    label: 'the gear again',
  });

  const { loadState, mark, isShown } = await read({
    loadState: 'loadState',
    mark: '#genreList.content.title',
    isShown: 'showItemTitles',
  });
  expect(isShown, 'the rows follow the new setting').toBe(false);
  expect(loadState, 'no load started').toBe('loaded');
  expect(mark, 'the same rows, not a load').toBe('rta-kept');
});

it('a layout whose grid starts lower offers only the counts that fit, and keeps a pick of the one drawn', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  const expectedServer = await seedHome(session, LOCALE);
  const landing = await seedLibraryLanding(session, moviesId, 'movies', {
    layout: 'presentation',
    extra: { [`display.${moviesId}.columns_movies`]: '3' },
  });
  await hardRelaunch();
  await assertSeedTookEffect(expectedServer, 'page settings columns floor', { landing });
  await home.settled();
  await libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });
  expect(
    (await libraryGrid.shape()).columns,
    'three does not fit under the panel: five is drawn',
  ).toBe(5);

  await focusGear('the movie grid');
  await press(Key.Ok, { causes: listDialog.pageMenu });
  expect((await listDialog.rows())[1]).toBe('Items per row (5)');
  await press(Key.Down, {
    causes: listDialog.focused((n) => n === 1),
    label: 'the Items per row row',
    timeout: 8000,
  });
  await press(Key.Ok, {
    causes: listDialog.firstRow((t) => t === '5'),
    label: 'the Items per row list',
    timeout: 10000,
  });
  expect(await listDialog.rows()).toEqual(['5', '6', '7', '8', '9', '10', '11']);
  expect(
    (await movieDisplaySettings()).columns_movies,
    'the floor leaves the saved count alone',
  ).toBe('3');

  // Five is drawn only because three does not fit, so picking five is a choice of its own
  await see(
    listDialog.focused((n) => n === 0),
    { label: 'focus opens on the count drawn', timeout: 8000 },
  );
  await press(Key.Ok, { causes: overlayDialog.closed, label: 'the pick closed the list' });
  expect((await movieDisplaySettings()).columns_movies, 'a pick of the count drawn is saved').toBe(
    '5',
  );
  expect((await libraryGrid.shape()).columns, 'still five').toBe(5);
});

it('picking the layout already in force closes the list and changes nothing', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  await launchWithMovies('page settings same pick', 'movies', 'grid');
  await libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });
  await focusGear('the movie grid');

  await press(Key.Ok, { causes: listDialog.pageMenu });
  await press(Key.Ok, {
    causes: listDialog.firstRow((t) => t === 'Grid with details'),
    label: 'the Layout list',
    timeout: 10000,
  });
  // The list opens on the layout in force: OK there is a pick that changes nothing.
  await see(
    listDialog.focused((n) => n === 1),
    { label: 'focus on the layout in force', timeout: 8000 },
  );
  await press(Key.Ok, { causes: overlayDialog.closed, label: 'the pick closed the list' });
  await see(atSettingsIcon, { timeout: 8000, interval: 250, label: 'the gear again' });
  // The OK did change something (it closed the list), so the hold after it is a window, not a key's `keeps`.
  await see(
    libraryGrid.presentation((v) => v === false),
    { for: STEPPED_DROP_WAIT_MS, label: 'still the poster grid' },
  );
  expect((await movieDisplaySettings()).layout_movies, 'nothing new saved').toBe('grid');
});

/**
 * A letter of the rail that some of the library's movies start with, but not all of them, so
 * a grid holding that letter's movies can be told from the whole library. Asked of the server:
 * `{ letter, railIndex, count }`, or null when no letter splits the library.
 */
async function letterThatSplitsMovies() {
  const base =
    `${session.serverUrl}/Items?UserId=${session.userId}&ParentId=${moviesId}` +
    `&IncludeItemTypes=Movie&Recursive=true&Limit=0`;
  const headers = tokenHeader(session.token);
  const total = (await getJson(base, headers))?.TotalRecordCount ?? 0;
  // The rail is #, then A to Z.
  for (let i = 0; i < 26; i++) {
    const letter = String.fromCharCode(65 + i);
    const count = (await getJson(`${base}&NameStartsWith=${letter}`, headers))?.TotalRecordCount;
    if (count > 0 && count < total) return { letter, railIndex: i + 1, count };
  }
  return null;
}

it('a layout change keeps the letter picked on the letter rail', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  const split = await letterThatSplitsMovies();
  if (!split) testCtx.skip('no letter holds some of the movies and not all');
  const gridHoldsTheLetter = () => libraryGrid.childCount((n) => n === split.count);
  const holdsLabel = (label) => `${label}: the ${split.count} movie(s) under ${split.letter}`;

  await launchWithMovies('page settings letter', 'movies', 'grid');
  await libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });

  // Left from the first column enters the rail.
  await libraryGrid.toLetterRail('the letter rail');
  await libraryGrid.railTo(split.railIndex, `the letter ${split.letter}`);
  await press(Key.Ok, {
    causes: gridHoldsTheLetter(),
    label: holdsLabel('after the letter'),
    timeout: 20000,
  });

  await libraryGrid.toContent(Key.Right, '#itemGrid', 'the grid from the rail');
  await focusGear('the filtered grid');
  await press(Key.Ok, { causes: listDialog.pageMenu });
  await press(Key.Ok, {
    causes: listDialog.firstRow((t) => t === 'Grid with details'),
    label: 'the Layout list',
    timeout: 10000,
  });
  await see(
    listDialog.focused((n) => n === 1),
    { label: 'focus on the layout in force', timeout: 8000 },
  );
  await press(Key.Up, {
    causes: listDialog.focused((n) => n === 0),
    label: 'Presentation focused',
    timeout: 8000,
  });
  await press(Key.Ok, { causes: overlayDialog.closed, label: 'the pick closed the list' });
  // The redraw empties the grid before this turns true, so the count below is the reload's.
  await see(
    libraryGrid.presentation((v) => v === true),
    { label: 'the tab redrawn in presentation', timeout: 20000 },
  );
  await see(gridHoldsTheLetter(), {
    label: holdsLabel('after the layout change'),
    timeout: 20000,
  });
  await see(libraryGrid.focused, { label: 'focus on the grid after the pick', timeout: 20000 });
});

it('a screen with one view still has a page menu, for its grid: a network in a TV library', async (testCtx) => {
  const tvId = libraryIdFor(libraries, 'tvshows');
  if (!tvId) testCtx.skip('server has no "tvshows" library');
  const expectedServer = await seedHome(session, LOCALE);
  const landing = await seedLibraryLanding(session, tvId, 'networks');
  await hardRelaunch();
  await assertSeedTookEffect(expectedServer, 'page settings network', { landing });
  await home.settled();
  await libraryGrid.arrive({ collectionType: 'tvshows', libraryId: tvId });
  const { tiles } = await read({ tiles: '#itemGrid.content.getChildCount()' });
  if (tiles < 1) testCtx.skip('the TV library lists no networks');

  // A network folder has one view, no tabs and no layouts: its menu is its grid's count and the titles.
  await libraryGrid.pressTile(0);
  await see(
    libraryGrid.parent((id) => typeof id === 'string' && id !== '' && id !== tvId),
    { label: 'the network opened', timeout: 20000 },
  );
  await libraryGrid.settled({ label: 'the network' });
  await see(libraryGrid.focused, { label: 'focus on the network grid', timeout: 20000 });
  await focusGear('the network grid');

  await press(Key.Ok, { causes: listDialog.pageMenu });
  expect(await listDialog.rows(), "the grid's two entries, then All settings").toEqual([
    'Items per row (7)',
    'Item Titles (Enabled)',
    'All settings',
  ]);

  // All settings is still there, at the end.
  for (const row of [1, 2]) {
    await press(Key.Down, {
      causes: listDialog.focused((n) => n === row),
      label: `row ${row} of the menu`,
      timeout: 8000,
    });
  }
  await press(Key.Ok, { causes: settings.open });
  await press(Key.Back, {
    causes: atSettingsIcon,
    timeout: 15000,
    interval: 250,
    label: 'the gear again',
  });
});
