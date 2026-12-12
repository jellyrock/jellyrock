/**
 * The Backdrop Images setting (`uiShowBackdrop`) in its "Only on item details" mode
 * (`details`): browse screens show no backdrop, an item's details screen does, and Back from
 * the item to the library grid or to search results clears it again. The clear comes from the
 * browse screen writing its own backdrop as it is shown again, which this mode turns into a
 * clear (`backdropUriFor`), so these Back checks also guard that rule. The Movies presentation
 * pane is a backdrop too, so it is hidden in this mode.
 *
 * Back from an item is checked on the grid and on search. Home is not checked directly, because
 * the demo server offers no stable Home row that opens an item, and the grid clears the
 * backdrop before Back could reach Home.
 *
 * The `enabled` runs are the controls: Home shows a backdrop and the library grid shows the
 * pane and the focused movie's backdrop, so the empty reads in `details` mode mean the mode
 * hid them, not that nothing had been written yet.
 *
 * A change made in Settings applies when Back returns to the screen it was opened from, without
 * a visit to Home: the scene keeps the mode it decided, and Settings refreshes it.
 */
import { beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate, getJson, getLibraries, libraryIdFor, tokenHeader } from '../lib/jellyfin.js';
import { seedHome, seedLibraryLanding, assertSeedTookEffect } from '../lib/seed.js';
import { hardRelaunch } from '../lib/driver.js';
import {
  home,
  libraryGrid,
  itemDetails,
  search,
  settings,
  overhang,
  headerStrip,
  backdrop,
} from '../lib/screens/index.js';
import { Key, press, see, read } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];
// The Movies tab in its presentation layout (MoviePresenter.getBackdropMode returns
// "presentation" only for it).
const PRESENTATION_VIEW = 'presentation';
// The Movies tab in its poster grid, which sends the focused movie's backdrop to the scene
// (MoviePresenter.getBackdropMode returns "fullscreen" for it), so details mode has a browse
// write to turn into a clear.
const POSTER_VIEW = 'grid';

let session;
let moviesId;
let backdropIndex = -1;
let backdropMovieId;
let heroWithBackdrop;

/**
 * Find the first movie with a backdrop in grid order and the configured hero with a backdrop.
 */
async function findBackdropMovies(sess, parentId) {
  const url =
    `${sess.serverUrl}/Items?UserId=${sess.userId}&ParentId=${parentId}` +
    `&IncludeItemTypes=Movie&Recursive=true&SortBy=SortName&SortOrder=Ascending`;
  const data = await getJson(url, tokenHeader(sess.token));
  const items = data?.Items || [];
  const hasBackdrop = (movie) =>
    Array.isArray(movie.BackdropImageTags) && movie.BackdropImageTags.length > 0;
  const index = items.findIndex(hasBackdrop);
  const hero = items.find((movie) => movie.Name === RTA_CONFIG.heroMovie && hasBackdrop(movie));
  return { index, id: items[index]?.Id, hero };
}

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  moviesId = libraryIdFor(await getLibraries(session), 'movies');
  if (moviesId) {
    ({
      index: backdropIndex,
      id: backdropMovieId,
      hero: heroWithBackdrop,
    } = await findBackdropMovies(session, moviesId));
  }
});

const NO_BACKDROP_MOVIE = 'no movie with a backdrop in the "movies" library';

async function launchHome(mode, label, layout = PRESENTATION_VIEW) {
  // The mode rides in seedHome's write, laid over its reset; rta-run.js restores the whole
  // registry after the run.
  const expectedServer = await seedHome(session, LOCALE, {
    userSettings: { uiShowBackdrop: mode },
  });
  const landing = await seedLibraryLanding(session, moviesId, 'movies', { layout });
  await hardRelaunch();
  await assertSeedTookEffect(expectedServer, label, { landing });
  await home.settled();
}

it('shows a backdrop only on item details in details mode', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  if (backdropIndex < 0) testCtx.skip(NO_BACKDROP_MOVIE);
  await launchHome('details', 'backdrop details mode', POSTER_VIEW);
  await libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });

  // The grid's focus write becomes a clear in this mode.
  await libraryGrid.focusTile(backdropIndex);
  expect(await backdrop.uri()).toBe('');

  await press(Key.Ok, { causes: itemDetails.title, label: 'details title', timeout: 20000 });
  await see(backdrop.shown, { label: 'details backdrop shown', timeout: 20000 });

  await press(Key.Back, { causes: libraryGrid.focused, label: 'back on the grid', timeout: 20000 });
  await see(backdrop.cleared, { label: 'backdrop cleared on Back to the grid', timeout: 5000 });
});

it("shows the focused movie's backdrop in the poster grid when enabled", async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  if (backdropIndex < 0) testCtx.skip(NO_BACKDROP_MOVIE);
  await launchHome('enabled', 'backdrop enabled, poster grid', POSTER_VIEW);
  await libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });

  await libraryGrid.focusTile(backdropIndex);
  await see(backdrop.shown, { label: 'poster grid backdrop shown', timeout: 20000 });
});

it('clears the backdrop on Back from an item to search results in details mode', async () => {
  expect(heroWithBackdrop?.Id, 'set RTA_HERO_MOVIE to a movie with a backdrop').toBeTruthy();
  await launchHome('details', 'backdrop details mode, search');
  await search.arrive({ query: heroWithBackdrop.Name });
  await press(Key.Ok, {
    causes: itemDetails.title,
    label: 'details title from search',
    timeout: 20000,
  });
  const { id } = await read({ id: 'itemId' });
  expect(id, 'movie opened from search').toBe(heroWithBackdrop.Id);
  await see(backdrop.shown, { label: 'details backdrop shown', timeout: 20000 });

  await press(Key.Back, {
    causes: search.results,
    timeout: 15000,
    interval: 250,
    label: 'back on the search results',
  });
  await see(backdrop.cleared, { label: 'backdrop cleared on Back to search', timeout: 5000 });
});

it('shows the presentation pane and the Home backdrop when enabled', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  expect(backdropMovieId, `Home backdrop fixture: ${NO_BACKDROP_MOVIE}`).toBeTruthy();
  await launchHome('enabled', 'backdrop enabled mode');

  const { list, tile } = await home.focusLibraryTile('movies', moviesId);
  const { focused, tileId } = await read(
    {
      focused: `${list}.rowItemFocused`,
      tileId: `${list}.content.${tile.row}.${tile.col}.id`,
    },
    { from: 'scene' },
  );
  expect(focused, 'Home focus reached the Movies tile').toEqual([tile.row, tile.col]);
  expect(tileId, 'focused Home tile is the selected Movies library').toBe(moviesId);
  await see(backdrop.shown, { label: 'Home backdrop shown', timeout: 20000 });

  await libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });
  const { visible } = await read({ visible: '#presentationBackdrop.visible' });
  expect(visible).toBe(true);
});

/** From the library grid: Up into the overhang row, along it to the gear, and OK. */
async function openSettingsFromGrid() {
  await overhang.toIcon('settingsIcon', 'the grid', { walkLabel: 'the gear from the grid' });
  // A movie library's Movies tab has a page setting (Layout), so its gear opens a menu.
  await overhang.openSettings({ pageMenu: true });
}

/**
 * Pick a Backdrop Images mode in Settings, then Back out to the screen Settings was opened from,
 * where focus returns to the gear. The grid under it has applied the setting by then.
 */
async function chooseModeAndBackToGear(mode) {
  await settings.pickRadio(['User Interface', 'General'], 'uiShowBackdrop', mode);
  await press(Key.Back, { causes: settings.menu, label: 'the menu after the pick' });
  await press(Key.Back, {
    causes: settings.path((t) => typeof t === 'string' && t !== '' && !t.includes(' / ')),
    label: 'back in the User Interface group',
  });
  await press(Key.Back, {
    causes: settings.path((t) => t === ''),
    label: 'back at the top menu',
  });
  await see(settings.menu, { label: 'the top menu' });
  await press(Key.Back, {
    causes: overhang.onIcon('settingsIcon'),
    timeout: 15000,
    interval: 250,
    label: 'the gear again, back on the grid',
  });
}

/** chooseModeAndBackToGear, then Down returns to the grid. */
async function chooseModeAndReturnToGrid(mode) {
  await chooseModeAndBackToGear(mode);
  await press(Key.Down, {
    causes: headerStrip.inStrip,
    timeout: 8000,
    label: 'the header strip, Down from the row (after Settings)',
  });
  await press(Key.Down, {
    causes: libraryGrid.focused,
    label: 'the grid, Down from the strip (after Settings)',
  });
}

it('applies a mode chosen in Settings over the library grid, with no visit to Home', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  if (backdropIndex < 0) testCtx.skip(NO_BACKDROP_MOVIE);
  await launchHome('disabled', 'backdrop mode chosen over the grid');
  await libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });

  await openSettingsFromGrid();
  await chooseModeAndReturnToGrid('details');
  const { visible } = await read({ visible: '#presentationBackdrop.visible' });
  expect(visible, 'the pane stays hidden').toBe(false);

  // The scene decided "disabled" on Home's first write; the item's backdrop shows only if
  // Settings made it read the setting again.
  await libraryGrid.focusTile(backdropIndex);
  await press(Key.Ok, { causes: itemDetails.title, label: 'details title', timeout: 20000 });
  await see(backdrop.shown, {
    label: 'details backdrop shown after the change',
    timeout: 20000,
  });
});

it('hides the pane when details mode is chosen over the grid, and Back from an item clears', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  if (backdropIndex < 0) testCtx.skip(NO_BACKDROP_MOVIE);
  await launchHome('enabled', 'backdrop details chosen over the grid');
  await libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });
  const atFirst = await read({ visible: '#presentationBackdrop.visible' });
  expect(atFirst.visible, 'the pane shows at first').toBe(true);

  await openSettingsFromGrid();
  await chooseModeAndReturnToGrid('details');
  const onReturn = await read({
    visible: '#presentationBackdrop.visible',
    uri: '#presentationBackdrop.uri',
  });
  expect(onReturn.visible, 'the pane hidden on return').toBe(false);
  expect(onReturn.uri, 'the hidden pane holds no image').toBe('');

  await libraryGrid.focusTile(backdropIndex);
  await press(Key.Ok, { causes: itemDetails.title, label: 'details title', timeout: 20000 });
  await see(backdrop.shown, { label: 'details backdrop shown', timeout: 20000 });

  // The grid writes its own backdrop as it is shown again, which details mode turns into a clear.
  await press(Key.Back, { causes: libraryGrid.focused, label: 'back on the grid', timeout: 20000 });
  await see(backdrop.cleared, { label: 'backdrop cleared on Back to the grid', timeout: 5000 });
});

// The way back on: the pane the grid hid comes back with the focused movie's image, applied as
// Back uncovers the grid (BaseGridView.onSettingsChanged), not left empty until the next focus.
it('shows the pane again, with the focused movie, when backdrops are turned on over the grid', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  if (backdropIndex < 0) testCtx.skip(NO_BACKDROP_MOVIE);
  await launchHome('disabled', 'backdrops turned on over the grid');
  await libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });
  await libraryGrid.focusTile(backdropIndex);
  const atFirst = await read({ visible: '#presentationBackdrop.visible' });
  expect(atFirst.visible, 'the pane hidden at first').toBe(false);

  await openSettingsFromGrid();
  // Read at the gear, before focus goes back to the grid: a focus there draws the pane too
  await chooseModeAndBackToGear('enabled');
  const onReturn = await read({
    focused: '#itemGrid.itemFocused',
    visible: '#presentationBackdrop.visible',
    uri: '#presentationBackdrop.uri',
  });
  expect(onReturn.focused, 'the same movie in focus').toBe(backdropIndex);
  expect(onReturn.visible, 'the pane shown on return').toBe(true);
  expect(onReturn.uri, "the focused movie's image").toContain(
    `Items/${backdropMovieId}/Images/Backdrop`,
  );
});
