/**
 * Library tabs: a library's views as tabs in the overhang.
 *
 * A library declares its tabs once it has its item, with the tab it resolved selected; a
 * tab press switches the view in place with focus on the content, and nothing but a tab
 * press changes the tab afterwards. A movie or TV library has a Favorites tab: its content
 * tab's view with favorites fixed on, which says so when it is empty. So has a collection,
 * playlist or music video library, whose cells take the shape of its art. A studio, network
 * or genre opened inside a library has one view, so it shows its name and no tabs.
 *
 * Content is asked of the server before it is asserted, and a case skips, with its reason,
 * on a server without the library it needs.
 */
import { beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import {
  authenticate,
  genreItemNames,
  getJson,
  getLibraries,
  libraryIdFor,
  setFavorite,
  tokenHeader,
} from '../lib/jellyfin.js';
import { seedHome, seedLibraryLanding, heldDefaultTab } from '../lib/seed.js';
import { hardRelaunch } from '../lib/driver.js';
import { invalidateLaunch, startFrom } from '../lib/launch.js';
import { failRequests } from '../lib/failRequests.js';
import { Key, press, read, see, settled } from '../lib/verbs.js';
import {
  headerStrip,
  home,
  itemDetails,
  libraryGrid,
  libraryTabs,
  listDialog,
  overlayDialog,
} from '../lib/screens/index.js';

const LOCALE = RTA_CONFIG.languages[0];
const GRID_READ = 'itemQuery_usersItems';

let session;
let libraries;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  libraries = await getLibraries(session);
});

async function startAtHome(label, libraryId, view) {
  const landing = libraryId && view ? { libraryId, view } : null;
  await startFrom({
    key: JSON.stringify({ libraryId, view }),
    seed: async () => {
      await seedHome(session, LOCALE);
      if (landing) await seedLibraryLanding(session, libraryId, view);
    },
    expectedServer: session.serverUrl,
    landing,
    label,
  });
}

/** Open the library, seeded to open on `view` when given. */
async function openLibrary(label, collectionType, view) {
  const libraryId = libraryIdFor(libraries, collectionType);
  await startAtHome(label, libraryId, view);
  await settled(home);
  await libraryGrid.arrive({ collectionType, libraryId });
  return libraryId;
}

/** How many of a library's items of `itemType` the server holds as favorites. */
async function favoriteCount(libraryId, itemType) {
  const url =
    `${session.serverUrl}/Items?UserId=${session.userId}&ParentId=${libraryId}` +
    `&IncludeItemTypes=${itemType}&Recursive=true&IsFavorite=true&Limit=0`;
  const count = (await getJson(url, tokenHeader(session.token)))?.TotalRecordCount;
  expect(typeof count, 'the server answered with a count').toBe('number');
  return count;
}

/** What the app holds for a library's display settings (its registry keys, in memory). */
async function displaySettings(libraryId) {
  const { all } = await read({ all: 'user.settings.displaySettings' }, { from: 'global' });
  return all?.[libraryId] ?? {};
}

for (const [collectionType, contentTab, savedTab] of [
  ['movies', 'movies', 'studios'],
  ['tvshows', 'shows', 'networks'],
]) {
  it(`a ${collectionType} library shows its tabs, with the saved tab selected and not the first`, async (testCtx) => {
    if (!libraryIdFor(libraries, collectionType))
      testCtx.skip(`server has no "${collectionType}" library`);
    await openLibrary(`library tabs ${collectionType}`, collectionType, savedTab);

    const ids = await libraryTabs.ids();
    expect(ids.slice(0, 2), 'the content tab, then Favorites').toEqual([contentTab, 'favorites']);
    expect(ids, 'the saved tab is offered').toContain(savedTab);
    expect(ids.indexOf(savedTab), 'and is not the first tab').toBeGreaterThan(0);
    expect(await libraryTabs.state(), 'the screen and the overhang agree on the saved tab').toEqual(
      {
        selectedTabId: savedTab,
        currentView: savedTab,
        drawn: savedTab,
      },
    );
    const { slotWidth, titleVisible } = await read(
      { slotWidth: '#overhang.#tabBar.slotWidth', titleVisible: '#overhang.#title.visible' },
      { from: 'scene' },
    );
    expect(slotWidth, 'the strip has a slot to scroll in').toBeGreaterThan(0);
    expect(titleVisible, 'the tabs replace the title').toBe(false);
  });
}

it('a library opened after Home used its own tabs still shows its own tab selected', async (testCtx) => {
  const libraryId = libraryIdFor(libraries, 'movies');
  if (!libraryId) testCtx.skip('server has no "movies" library');
  await startAtHome('library tabs after home tabs', libraryId, 'genres');
  // The bar last drew Home's selection, and "favorites" is a library tab id too.
  await home.selectTab('favorites');
  await home.selectTab('home');
  await libraryGrid.arrive({ collectionType: 'movies', libraryId });

  expect(await libraryTabs.state()).toEqual({
    selectedTabId: 'genres',
    currentView: 'genres',
    drawn: 'genres',
  });
});

it('a tab press shows the tab with focus on the content, and later loads keep the tab', async (testCtx) => {
  const libraryId = libraryIdFor(libraries, 'movies');
  if (!libraryId) testCtx.skip('server has no "movies" library');
  await openLibrary('library tabs press', 'movies', 'movies');

  await libraryTabs.select('studios');
  // At the press, before the load lands: the old grid is emptied in the same step.
  await see(libraryGrid.focused, { label: 'focus on the content at the press', timeout: 8000 });
  await settled(libraryGrid, { label: 'the Studios tab' });
  expect(await libraryTabs.state()).toEqual({
    selectedTabId: 'studios',
    currentView: 'studios',
    drawn: 'studios',
  });
  expect(await heldDefaultTab(libraryId), 'a tab press does not change the default tab').toBe(
    'movies',
  );

  // OK on the tab already selected does nothing: no reload, and focus stays in the bar.
  await libraryTabs.focusBar('the tab bar from the Studios grid');
  await press(Key.Ok, {
    keeps: libraryGrid.loadState((v) => v === 'loaded'),
    label: 'OK on the tab already selected reloads nothing',
  });
  await press(Key.Down, {
    causes: headerStrip.inStrip,
    label: 'the header strip, Down from the row (OK on the tab already selected)',
    timeout: 8000,
  });
  await press(Key.Down, {
    causes: libraryGrid.focused,
    label: 'the grid, Down from the strip (OK on the tab already selected)',
  });
  expect((await libraryGrid.state()).loadState, 'the same tab again reloads nothing').toBe(
    'loaded',
  );

  // A letter on the rail reloads the grid: the tab stays.
  await libraryGrid.toLetterRail('the letter rail');
  await press(Key.Ok, {
    causes: headerStrip.narrowedBy((t) => /^Filtered by: \S+$/.test(t ?? '')),
    label: 'the strip saying the letter narrows the tab',
    timeout: 20000,
  });
  await settled(libraryGrid, { label: 'the Studios tab under a letter' });
  expect(await libraryTabs.state(), 'after a letter').toEqual({
    selectedTabId: 'studios',
    currentView: 'studios',
    drawn: 'studios',
  });

  // Replay from the rail goes to the grid's first item, or stays put when the letter
  // matched nothing: the letter and the tab stay either way.
  const { count: underLetter, loadState: stateUnderLetter } = await libraryGrid.state();
  if (underLetter > 0) {
    await press(Key.Replay, {
      causes: libraryGrid.focused,
      label: 'Replay moved focus to the grid',
      timeout: 8000,
    });
  } else {
    await press(Key.Replay, {
      keeps: libraryGrid.letterRail,
      label: 'Replay left an empty tab alone',
    });
  }
  const afterReplay = await libraryGrid.state();
  expect(afterReplay.loadState, 'Replay reloads nothing').toBe(stateUnderLetter);
  expect(afterReplay.count, 'the letter is still in force').toBe(underLetter);
  expect(await libraryTabs.state(), 'after Replay').toEqual({
    selectedTabId: 'studios',
    currentView: 'studios',
    drawn: 'studios',
  });
});

/** Each shown chip drawn with its resting border: none paints itself focused. */
async function chipsAtRest(label) {
  const { sortShown, sortDrawn, sortRest, filterShown, filterDrawn, filterRest } =
    await headerStrip.chips();
  const shown = [];
  if (sortShown) shown.push(['Sort', sortDrawn, sortRest]);
  if (filterShown) shown.push(['Filter', filterDrawn, filterRest]);
  expect(shown.length, `${label}: the strip shows a chip to check`).toBeGreaterThan(0);
  for (const [name, drawn, rest] of shown) {
    expect(typeof rest, `${label}: the ${name} chip's resting border was read`).toBe('number');
    expect(drawn, `${label}: the ${name} chip draws at rest, not focused`).toBe(rest);
  }
}

it('the Genres and Studios tabs focus their content, and no chip stays drawn focused', async (testCtx) => {
  const libraryId = libraryIdFor(libraries, 'movies');
  if (!libraryId) testCtx.skip('server has no "movies" library');
  await openLibrary('library tabs genres focus', 'movies', 'movies');
  await settled(libraryGrid, { label: 'the Movies tab' });

  // The walk to the tab bar passes through the header strip, so a chip was the last thing
  // focused on this screen before the press: the state that left one painted focused.
  await libraryTabs.select('genres');
  await settled(libraryGrid, { label: 'the Genres tab' });
  await see(libraryGrid.genreRows, { label: 'focus on the genre rows', timeout: 8000 });
  await chipsAtRest('after the Genres tab loads');

  await libraryTabs.select('studios');
  await settled(libraryGrid, { label: 'the Studios tab' });
  await see(libraryGrid.focused, { label: 'focus on the Studios grid', timeout: 8000 });
  await chipsAtRest('after the Studios tab loads');
});

// The libraries the Generic presenter draws: each opens on its first tab, in the shape of
// its art, and its Favorites tab holds the favorites the server reports for that list.
for (const { collectionType, tabs, shape, favoritesView, favoritesQuery } of [
  {
    collectionType: 'boxsets',
    tabs: ['collections', 'favorites'],
    shape: 'portrait',
    favoritesView: 'collections',
    favoritesQuery: '',
  },
  {
    collectionType: 'playlists',
    tabs: ['playlists', 'favorites'],
    shape: 'square',
    favoritesView: 'playlists',
    favoritesQuery: '',
  },
  {
    collectionType: 'musicvideos',
    tabs: ['folders', 'musicvideos', 'favorites'],
    shape: 'wide',
    favoritesView: 'musicvideos',
    favoritesQuery: '&Recursive=true&IncludeItemTypes=MusicVideo',
  },
]) {
  it(`a ${collectionType} library has its content and Favorites tabs, in ${shape} cells`, async (testCtx) => {
    const libraryId = libraryIdFor(libraries, collectionType);
    if (!libraryId) testCtx.skip(`server has no "${collectionType}" library`);
    const favorites = (
      await getJson(
        `${session.serverUrl}/Items?UserId=${session.userId}&ParentId=${libraryId}` +
          `&IsFavorite=true&Limit=0${favoritesQuery}`,
        tokenHeader(session.token),
      )
    )?.TotalRecordCount;
    expect(typeof favorites, 'the server answered with a count').toBe('number');
    await openLibrary(`library tabs ${collectionType}`, collectionType);

    expect(await libraryTabs.ids()).toEqual(tabs);
    expect(await libraryTabs.state(), 'it opens on its first tab').toEqual({
      selectedTabId: tabs[0],
      currentView: tabs[0],
      drawn: tabs[0],
    });
    expect((await libraryGrid.state()).shape, 'the shape of its art').toBe(shape);

    await libraryTabs.select('favorites');
    await settled(libraryGrid, { label: `the ${collectionType} Favorites tab` });
    expect(await libraryTabs.state(), 'a tab of its own, drawn as its content view').toEqual({
      selectedTabId: 'favorites',
      currentView: favoritesView,
      drawn: 'favorites',
    });
    const { count, shape: shapeOnFavorites } = await libraryGrid.state();
    // A grid page holds 100.
    expect(count, 'the favorites the server holds for this list').toBe(Math.min(favorites, 100));
    expect(shapeOnFavorites, 'Favorites keeps the shape').toBe(shape);
  });
}

it("the Favorites tab shows the content tab's favorites and draws as that tab", async (testCtx) => {
  const libraryId = libraryIdFor(libraries, 'movies');
  if (!libraryId) testCtx.skip('server has no "movies" library');
  const favorites = await favoriteCount(libraryId, 'Movie');
  await openLibrary('library tabs favorites', 'movies', 'movies');

  await libraryTabs.select('favorites');
  await settled(libraryGrid, { label: 'the Favorites tab' });
  expect(await libraryTabs.state(), 'a tab of its own, drawn as the Movies view').toEqual({
    selectedTabId: 'favorites',
    currentView: 'movies',
    drawn: 'favorites',
  });
  const { count, emptyVisible, emptyText } = await read({
    count: '#itemGrid.content.getChildCount()',
    emptyVisible: '#emptyText.visible',
    emptyText: '#emptyText.text',
  });
  // A grid page holds 100.
  expect(count, 'the favorites the server holds for this library').toBe(Math.min(favorites, 100));
  if (favorites === 0) {
    expect(emptyVisible).toBe(true);
    expect(emptyText).toBe('No favorites yet');
  } else {
    expect(emptyVisible).toBe(false);
  }
});

it('an empty Favorites tab says so, and Up from it returns to the tabs', async (testCtx) => {
  const libraryId = libraryIdFor(libraries, 'movies');
  if (!libraryId) testCtx.skip('server has no "movies" library');
  await openLibrary('library tabs empty favorites', 'movies', 'movies');
  // Whatever the server holds, this tab's load comes back empty.
  await failRequests([{ prefix: GRID_READ, kind: 'empty', times: 1 }]);

  await libraryTabs.select('favorites');
  await see(
    libraryGrid.loadState((v) => v === 'empty'),
    { label: 'the Favorites tab empty', timeout: 20000 },
  );
  const { visible: emptyVisible, text: emptyText } = await libraryGrid.empty();
  expect(emptyVisible).toBe(true);
  expect(emptyText).toBe('No favorites yet');

  // Nothing to focus in the grid: Up still leaves it, or Back would be the only way out.
  await libraryTabs.focusBar('the tab bar from the empty Favorites tab');
  await libraryTabs.select('movies');
  await settled(libraryGrid, { label: 'the Movies tab again' });
  expect((await libraryGrid.empty()).visible, 'the movies are back').toBe(false);
});

for (const [collectionType, folderTab, what] of [
  ['movies', 'studios', 'a studio opened from a movie library'],
  ['tvshows', 'networks', 'a network opened from a TV library'],
]) {
  it(`${what} shows its name as the title and no tabs`, async (testCtx) => {
    if (!libraryIdFor(libraries, collectionType))
      testCtx.skip(`server has no "${collectionType}" library`);
    const libraryId = await openLibrary(
      `library tabs folder ${collectionType}`,
      collectionType,
      folderTab,
    );
    if ((await libraryGrid.state()).count < 1)
      testCtx.skip(`the library lists nothing on its "${folderTab}" tab`);

    await libraryGrid.pressTile(0);
    await see(
      libraryGrid.parent((id) => typeof id === 'string' && id !== '' && id !== libraryId),
      { label: 'the folder opened', timeout: 20000 },
    );
    await settled(libraryGrid, { label: 'the folder' });
    const { title: name, tabs: overhangTabs } = await libraryGrid.folder();
    expect(typeof name === 'string' && name !== '', 'the folder has a name').toBe(true);
    expect(overhangTabs, 'a folder declares no tabs').toEqual([]);
    expect(await libraryTabs.ids(), 'and the overhang shows none').toEqual([]);
    const { titleVisible, title } = await read(
      { titleVisible: '#overhang.#title.visible', title: '#overhang.#title.text' },
      { from: 'scene' },
    );
    expect(titleVisible, 'the title shows').toBe(true);
    expect(title.startsWith(name), `the title names the folder (${title})`).toBe(true);

    // Back to the library: its tabs again, on the tab the folder was opened from.
    await press(Key.Back, {
      causes: libraryGrid.parent((id) => id === libraryId),
      label: 'the library again',
      timeout: 20000,
    });
    expect(await libraryTabs.state()).toEqual({
      selectedTabId: folderTab,
      currentView: folderTab,
      drawn: folderTab,
    });
  });
}

for (const [collectionType, itemType] of [
  ['movies', 'Movie'],
  ['tvshows', 'Series'],
]) {
  it(`a ${collectionType} genre opened from its View All tile is titled with the genre alone`, async (testCtx) => {
    const libraryId = libraryIdFor(libraries, collectionType);
    if (!libraryId) testCtx.skip(`server has no "${collectionType}" library`);
    // A row gets a View All tile only when its genre holds more than five items.
    const byGenre = await genreItemNames(session, libraryId, itemType);
    const big = [...byGenre].filter(([, names]) => names.size > 5).map(([genre]) => genre);
    if (big.length < 1) {
      testCtx.skip(
        `no ${collectionType} genre holds more than 5 items (${byGenre.size} genre(s)), so no row has a View All tile`,
      );
    }
    await openLibrary(`library tabs genre folder ${collectionType}`, collectionType, 'genres');
    await settled(libraryGrid, { label: 'the Genres tab' });
    await see(libraryGrid.genreRows, { label: 'focus in the genre rows', timeout: 20000 });

    // The row to open: the first whose genre is big enough, found by what the app drew.
    const rowTitles = await libraryGrid.genreRowTitles();
    expect(rowTitles.length >= 1, `the Genres tab drew rows (${rowTitles.length})`).toBe(true);
    const row = rowTitles.findIndex((t) => big.includes(t));
    if (row < 0) {
      throw new Error(`no drawn genre row is one of the big genres (${JSON.stringify(rowTitles)})`);
    }
    const genre = rowTitles[row];

    await libraryGrid.genreRowTo(row, `the "${genre}" genre row`);
    // The tile is the row's first cell: its node title is what the folder will be named.
    const { title: tileTitle, type: tileType } = await libraryGrid.genreTile(row);
    expect(tileType, 'the first cell is the View All tile').toBe('Genre');
    expect(tileTitle, 'the tile keeps the genre name as its title').toBe(genre);

    await press(Key.Ok, {
      causes: libraryGrid.parent((id) => typeof id === 'string' && id !== '' && id !== libraryId),
      label: 'the genre folder opened',
      timeout: 20000,
    });
    await settled(libraryGrid, { label: 'the genre folder' });
    expect((await libraryGrid.folder()).title, 'the folder is named for the genre').toBe(genre);
    const { titleVisible, title } = await read(
      { titleVisible: '#overhang.#title.visible', title: '#overhang.#title.text' },
      { from: 'scene' },
    );
    expect(titleVisible, 'the title shows').toBe(true);
    expect(title.startsWith(genre), `the title starts with the genre (${title})`).toBe(true);
    expect(title.startsWith('View All'), `the title is not the tile's wording (${title})`).toBe(
      false,
    );
  });
}

it("Up from the TV guide's first channel reaches the tabs, and Channels opens", async (testCtx) => {
  const libraryId = libraryIdFor(libraries, 'livetv');
  if (!libraryId) testCtx.skip('server has no Live TV library');
  const url = `${session.serverUrl}/LiveTv/Channels?UserId=${session.userId}&Limit=0`;
  const channels = (await getJson(url, tokenHeader(session.token)))?.TotalRecordCount;
  // Two rows, so that a wrap from the first to the last would show.
  if (!(channels >= 2)) testCtx.skip(`server has ${channels} Live TV channel(s), and this needs 2`);
  await openLibrary('library tabs guide', 'livetv', 'guide');

  await see(libraryGrid.guide, { label: 'focus in the guide', timeout: 20000 });
  await see(
    libraryGrid.guideChannels((n) => n >= 2),
    { label: 'the guide has its channels', timeout: 20000 },
  );
  expect(await libraryTabs.state()).toEqual({
    selectedTabId: 'guide',
    currentView: 'guide',
    drawn: 'guide',
  });

  // Up on the first row leaves the grid. The grid's own default wraps to the last channel.
  await libraryTabs.focusBar("the tab bar from the guide's first channel");
  expect((await libraryGrid.guideChannel()).channel, 'the guide did not wrap').toBe(0);

  // Down returns to the guide, where it was. It takes two Downs: the header strip sits between
  // the tabs and the guide, so the first lands in the strip and the second reaches the guide.
  await press(Key.Down, {
    causes: headerStrip.inStrip,
    label: 'Down from the tabs reaches the strip',
    timeout: 8000,
  });
  await press(Key.Down, {
    causes: libraryGrid.guide,
    label: 'Down from the strip returns to the guide',
    timeout: 8000,
  });
  expect((await libraryGrid.guideChannel()).channel, 'the guide kept its row').toBe(0);

  await libraryTabs.select('channels');
  await settled(libraryGrid, { label: 'the Channels tab' });
  await see(libraryGrid.focused, { label: 'focus on the channels', timeout: 8000 });
  expect((await libraryGrid.state()).count, 'the channels').toBe(Math.min(channels, 100));
  expect(await libraryTabs.state()).toEqual({
    selectedTabId: 'channels',
    currentView: 'channels',
    drawn: 'channels',
  });
});

it('Star opens the page menu, with no Sort or Filter in it, and a sort picked from the chip keeps the tab', async (testCtx) => {
  const libraryId = libraryIdFor(libraries, 'movies');
  if (!libraryId) testCtx.skip('server has no "movies" library');
  await openLibrary('library tabs star and sort chip', 'movies', 'movies');
  await libraryTabs.select('studios');
  await settled(libraryGrid, { label: 'the Studios tab' });
  await see(libraryGrid.focused, { label: 'focus on the Studios grid', timeout: 8000 });

  // Star does what the settings icon does: this page's menu
  await press(Key.Option, { causes: listDialog.pageMenu, label: 'the page menu, from Star' });
  const rows = await listDialog.rows();
  expect(rows.at(-1), 'the menu ends with All settings').toBe('All settings');
  expect(
    rows.some((row) => row.startsWith('Sort') || row.startsWith('Filter')),
    'Sort and Filter are on the strip, not in the menu',
  ).toBe(false);
  await press(Key.Back, { causes: overlayDialog.closed, label: 'Back closed the page menu' });
  await see(libraryGrid.focused, { label: 'the grid after the menu closed', timeout: 20000 });

  // The second row of the Sort list is a sort not in force.
  await headerStrip.applySort(1);

  const saved = await displaySettings(libraryId);
  expect(typeof saved.sort_studios, 'the sort is saved for the Studios tab').toBe('string');
  expect(saved.sort_studios, 'in the stored form').toMatch(/^.+:(asc|desc)$/);
  expect(saved.sort_studios.startsWith('SortName:'), 'and is the one picked').toBe(false);
  expect(saved.sort_movies, 'no other tab took it').toBeUndefined();
  expect(await libraryTabs.state(), 'a sort change keeps the tab').toEqual({
    selectedTabId: 'studios',
    currentView: 'studios',
    drawn: 'studios',
  });
});

/**
 * What the app holds as the session's filters: one entry per library and tab, each
 * category's name in lowercase (an associative array does not promise a key's case).
 */
async function sessionFilters() {
  const { filters } = await read({ filters: 'user.libraryFilters' }, { from: 'global' });
  const entries = filters ?? {};
  return Object.fromEntries(
    Object.entries(entries).map(([entry, categories]) => [
      entry,
      Object.fromEntries(
        Object.entries(categories ?? {}).map(([name, values]) => [name.toLowerCase(), values]),
      ),
    ]),
  );
}

it('each tab keeps its own sort, across a tab switch and a restart', async (testCtx) => {
  const libraryId = libraryIdFor(libraries, 'movies');
  if (!libraryId) testCtx.skip('server has no "movies" library');
  await openLibrary('library tabs sort per tab', 'movies', 'studios');
  await settled(libraryGrid, { label: 'the Studios tab' });
  await see(libraryGrid.focused, { label: 'focus on the Studios grid', timeout: 8000 });
  await headerStrip.applySort(1);
  const studiosSort = (await displaySettings(libraryId)).sort_studios;
  expect(studiosSort, 'the Studios tab has a sort of its own').toMatch(/^.+:(asc|desc)$/);

  // A tab press resets nothing: Movies has no saved sort, and Studios keeps its own.
  await libraryTabs.select('movies');
  await settled(libraryGrid, { label: 'the Movies tab' });
  await libraryTabs.select('studios');
  await settled(libraryGrid, { label: 'the Studios tab again' });
  let saved = await displaySettings(libraryId);
  expect(saved.sort_studios, 'kept across the tab switch').toBe(studiosSort);
  expect(saved.sort_movies, 'and never copied to Movies').toBeUndefined();

  // The sort is in the registry, so a cold start reads it back.
  invalidateLaunch('the persistence check restarts the app');
  await hardRelaunch();
  await settled(home);
  saved = await displaySettings(libraryId);
  expect(saved.sort_studios, 'kept across a restart').toBe(studiosSort);
});

it('a filter lasts for the session, per tab, and a restart clears it', async (testCtx) => {
  const libraryId = libraryIdFor(libraries, 'movies');
  if (!libraryId) testCtx.skip('server has no "movies" library');
  await openLibrary('library tabs session filters', 'movies', 'movies');
  await settled(libraryGrid, { label: 'the Movies tab' });
  await see(libraryGrid.focused, { label: 'focus on the Movies grid', timeout: 8000 });
  expect(await sessionFilters(), 'a session starts with no filters').toEqual({});

  await headerStrip.applyFilter('Status', 'Unplayed');
  expect(await headerStrip.text('filter'), 'the chip counts it').toBe('Filter: 1');
  const key = `${libraryId}/movies`;
  const picked = { [key]: { status: ['Unplayed'] } };
  expect(await sessionFilters(), 'kept for the Movies tab').toEqual(picked);
  expect(await displaySettings(libraryId), 'and not saved to the registry').not.toHaveProperty(
    'filter',
  );

  // Another tab has its own (none), and coming back finds the Movies tab's still in force.
  await libraryTabs.select('studios');
  await settled(libraryGrid, { label: 'the Studios tab' });
  await libraryTabs.select('movies');
  await settled(libraryGrid, { label: 'the Movies tab again' });
  expect(await sessionFilters(), 'kept across the tab switch, and only for Movies').toEqual(picked);

  // Leaving the library and opening it again is the same session.
  await press(Key.Back, { causes: home.open, label: 'Home, Back from the library' });
  await settled(home);
  await libraryGrid.arrive({ collectionType: 'movies', libraryId });
  await settled(libraryGrid, { label: 'the library opened again' });
  expect(await sessionFilters(), 'kept across leaving the library').toEqual(picked);

  // A restart is a new session.
  invalidateLaunch('the session filter check restarts the app');
  await hardRelaunch();
  await settled(home);
  expect(await sessionFilters(), 'cleared by a restart').toEqual({});
});

it('Replay goes to the first item from deep in the grid, and changes nothing else', async (testCtx) => {
  const libraryId = libraryIdFor(libraries, 'movies');
  if (!libraryId) testCtx.skip('server has no "movies" library');
  await openLibrary('library tabs replay', 'movies', 'movies');
  await settled(libraryGrid, { label: 'the Movies tab' });
  await see(libraryGrid.focused, { label: 'focus on the Movies grid', timeout: 8000 });
  const { count } = await libraryGrid.state();
  if (!(count > 6)) testCtx.skip(`the library holds ${count} movie(s): no second row to leave`);

  await libraryGrid.focusTile(3);
  await press(Key.Replay, {
    causes: libraryGrid.itemFocused((n) => n === 0),
    label: 'Replay back on the first item',
    timeout: 8000,
  });
  const afterReplay = await libraryGrid.state();
  expect(afterReplay.loadState, 'Replay reloads nothing').toBe('loaded');
  expect(afterReplay.count, 'the same items').toBe(count);
  await see(libraryGrid.focused, { label: 'focus still on the grid', timeout: 8000 });

  // From the letter rail too: a row down, into the rail, and Replay returns to item 0.
  const rowDown = await press(Key.Down, {
    causes: libraryGrid.itemFocused((n) => n > 0),
    label: 'a row below the first',
    timeout: 8000,
  });
  expect(rowDown, 'the grid left its first item').toBeGreaterThan(0);
  await libraryGrid.toLetterRail('the letter rail');
  await press(Key.Replay, {
    causes: libraryGrid.focused,
    label: 'Replay moved focus to the grid',
    timeout: 8000,
  });
  await see(
    libraryGrid.itemFocused((n) => n === 0),
    { label: 'Replay from the rail back on the first item', timeout: 8000 },
  );
  expect((await libraryGrid.state()).loadState, 'and reloads nothing').toBe('loaded');
});

it('an item unfavorited from its details leaves the Favorites tab on Back', async (testCtx) => {
  const libraryId = libraryIdFor(libraries, 'movies');
  if (!libraryId) testCtx.skip('server has no "movies" library');
  const headers = tokenHeader(session.token);
  const first = (
    await getJson(
      `${session.serverUrl}/Items?UserId=${session.userId}&ParentId=${libraryId}` +
        '&IncludeItemTypes=Movie&Recursive=true&SortBy=SortName&SortOrder=Ascending' +
        '&Fields=UserData',
      headers,
    )
  )?.Items?.find((i) => i.Type === 'Movie');
  // A library that groups movies into collections lists a BoxSet first, as firstMovie() notes.
  if (!first) testCtx.skip('the movies library holds no movie');
  const target = first.Id.replace(/-/g, '').toLowerCase();
  const wasFavorite = first.UserData?.IsFavorite === true;
  invalidateLaunch('the test changes favorites on the server');
  try {
    if (!wasFavorite) await setFavorite(session, first.Id, true);
    await openLibrary('library tabs unfavorite on details', 'movies', 'movies');
    invalidateLaunch('the test changes favorites on the server');
    await libraryTabs.select('favorites');
    await settled(libraryGrid, { label: 'the Favorites tab' });
    const before = await libraryGrid.ids();
    expect(before, 'the favorited movie is on the Favorites tab').toContain(target);

    await libraryGrid.pressTile(before.indexOf(target));
    await see(
      itemDetails.favorite((v) => v === true),
      { label: 'details open on the favorited movie', timeout: 20000 },
    );
    // The details screen's own button: ItemDetails.toggleFavorite() builds the request.
    await itemDetails.focusButton('favoriteButton');
    // The button changes only once the server has answered, so the unfavorite has landed.
    await press(Key.Ok, {
      causes: itemDetails.favorite((v) => v === false),
      label: 'the heart cleared',
      timeout: 20000,
    });
    await press(Key.Back, {
      causes: libraryGrid.focused,
      label: 'the Favorites grid after Back',
      timeout: 20000,
    });
    await settled(libraryGrid, { label: 'the Favorites tab after Back' });
    expect(await libraryGrid.ids(), 'the unfavorited movie left the Favorites tab').not.toContain(
      target,
    );
    expect((await libraryTabs.state()).selectedTabId, 'and the tab is still Favorites').toBe(
      'favorites',
    );
  } finally {
    await setFavorite(session, first.Id, wasFavorite);
  }
});

it('a letter no music genre starts with leaves the Genres tab drawing its grid', async (testCtx) => {
  const musicId = libraryIdFor(libraries, 'music');
  if (!musicId) testCtx.skip('server has no "music" library');
  const names = (
    (
      await getJson(
        `${session.serverUrl}/MusicGenres?userId=${session.userId}&parentId=${musicId}`,
        tokenHeader(session.token),
      )
    )?.Items ?? []
  ).map((genre) => String(genre.Name ?? '').toUpperCase());
  if (names.length === 0) testCtx.skip('the music library has no genres');
  // The rail is #, then A to Z.
  const free = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].findIndex(
    (letter) => !names.some((name) => name.startsWith(letter)),
  );
  if (free < 0) testCtx.skip('every letter starts a music genre');

  await openLibrary('music genres letter', 'music', 'genres');
  await settled(libraryGrid, { label: 'the music Genres tab' });
  await see(libraryGrid.focused, { label: 'focus on the genres grid', timeout: 20000 });
  await press(Key.Left, {
    causes: libraryGrid.letterRail,
    label: 'the letter rail',
    timeout: 10000,
  });
  await libraryGrid.railTo(free + 1, 'a letter no genre starts with');
  await press(Key.Ok, {
    causes: libraryGrid.loadState((v) => v === 'empty'),
    label: 'no genre under the letter',
    timeout: 20000,
  });
  expect(
    await libraryGrid.opacities(),
    'a music library draws genres in its grid, empty or not',
  ).toEqual({ grid: 1, genres: 0 });

  // The same letter again turns it off, and the genres are back on show.
  await press(Key.Ok, {
    causes: libraryGrid.loadState((v) => v === 'loaded'),
    label: 'every genre again',
    timeout: 20000,
  });
  const { count, gridOpacity } = await read({
    count: '#itemGrid.content.getChildCount()',
    gridOpacity: '#itemGrid.opacity',
  });
  expect(count, 'the genres are loaded').toBeGreaterThan(0);
  expect(gridOpacity, 'and drawn').toBe(1);
});
