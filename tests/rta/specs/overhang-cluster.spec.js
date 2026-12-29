/**
 * The overhang cluster (Search, SyncPlay, Settings) is on every screen, and the row's keys are the
 * scene's, not Home's: Up from a screen's top enters the row, Right walks it, OK on the gear
 * opens Settings, and Back lands on the gear again, on a library screen and on details as
 * on Home. Settings' own Up enters the row too, at the user menu Home, Settings and Search
 * show. On the search screen, Up from the keyboard's top row enters the row, and an icon for
 * the screen on show does nothing. Star does what the gear does wherever the gear shows (the
 * page's menu on Home and a library, Settings on details and search; Settings itself leaves),
 * and Back from a Settings that Star opened returns to where Star was pressed. Each screen
 * of a chain keeps its own icon to come back to, a theme reload from Settings returns to the
 * screen Settings was opened from, and the search screen's submitted query shows as the
 * overhang's status. A player shows no cluster.
 */
import { beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { arrange } from '../lib/arrange.js';
import {
  authenticate,
  getAudioItems,
  getLibraries,
  libraryIdFor,
  selectSeekTrack,
} from '../lib/jellyfin.js';
import { seedHome } from '../lib/seed.js';
import { deepLink, startFrom } from '../lib/launch.js';
import { captureRawUI } from '../capture.js';
import { fieldIs, focusIn, Key, press, read, see } from '../lib/verbs.js';
import {
  audioPlayer,
  headerStrip,
  home,
  itemDetails,
  libraryGrid,
  listDialog,
  overhang,
  overlayDialog,
  search,
  settings,
} from '../lib/screens/index.js';

const CAPTURE = process.env.RTA_CAPTURE === '1';
const LOCALE = RTA_CONFIG.languages[0];
const atSyncPlayIconId = 'syncplayIcon';
const atUserMenuId = 'userDropdown';
const atGear = overhang.onIcon('settingsIcon');
const atSearchIcon = overhang.onIcon('searchIcon');
const atUserMenu = overhang.onIcon(atUserMenuId);

/** The active view is a `name`. */
const viewIs = (name) => fieldIs('subtype()', (v) => v === name);
/** The active view is some screen other than Search: a result opened. */
const awayFromSearch = fieldIs('subtype()', (v) => typeof v === 'string' && v !== 'SearchScreen');
/** The router has finished its navigation: a Back sent before this is rejected. */
const navigationEnded = fieldIs('__router.routerState.type', (type) => type === 'NavigationEnd', {
  from: 'scene',
});
const playerClosed = fieldIs('subtype()', (v) => v !== 'AudioPlayerView');

const activeSubtype = async () => (await read({ subtype: 'subtype()' })).subtype;
const activeId = async () => (await read({ id: 'id' })).id;

let session;
let ctx;
let moviesId;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  ctx = { heroIndex: 0, libraries: await getLibraries(session) };
  moviesId = libraryIdFor(ctx.libraries, 'movies');
});

async function freshApp(label) {
  await startFrom({
    key: 'home',
    seed: () => seedHome(session, LOCALE),
    expectedServer: session.serverUrl,
    label,
  });
}

const openLibrary = () => libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });

/** Back from a screen one press from Home, through to Home's rows. */
async function backToHome(label) {
  await press(Key.Back, { causes: home.open, label });
  await home.settled();
}

/**
 * Right to the gear, OK, Settings up, Back: the gear holds focus again on the screen left.
 * `pageMenu`: the screen has page settings, so the gear opens its menu and All settings is a
 * row of it (page-settings.spec.js covers the menu itself).
 */
async function roundTripThroughSettings(label, { pageMenu = false } = {}) {
  await overhang.walkTo('settingsIcon', label);
  await overhang.openSettings({ pageMenu });
  await press(Key.Back, {
    causes: atGear,
    timeout: 15000,
    interval: 250,
    label: `the gear again, back on ${label}`,
  });
}

/** Star opened a page menu: Up from its first row wraps to All settings, the last row, and OK opens Settings. */
async function allSettingsFromPageMenu() {
  const rows = (await listDialog.rows()).length;
  await press(Key.Up, {
    causes: listDialog.focused((n) => n === rows - 1),
    label: 'All settings, the last row',
    timeout: 8000,
  });
  await press(Key.Ok, { causes: settings.open });
}

it('a library screen: Up enters the row, the gear round-trips, Down walks back through the strip', async () => {
  await freshApp('overhang-cluster library');
  await openLibrary();
  expect(await overhang.clusterShown(), 'the cluster shows').toBe(true);

  await overhang.enterRow('the grid');
  // The row with the cluster against the clock's measured digits (JROverhang.layout).
  if (CAPTURE) await captureRawUI('overhangCluster');
  await roundTripThroughSettings('the library', { pageMenu: true });

  // Down lands on the header strip, which sits between the row and the grid.
  await press(Key.Down, {
    causes: headerStrip.inStrip,
    timeout: 8000,
    label: 'the header strip, Down from the row (after the gear round trip)',
  });
  await press(Key.Down, {
    causes: libraryGrid.focused,
    label: 'the grid, Down from the strip (after the gear round trip)',
  });
});

it('details: Up climbs to the row, the gear round-trips, Down returns to the screen', async () => {
  await freshApp('overhang-cluster details');
  await itemDetails.arrive({ kind: 'movie', ctx });
  const viewId = await activeId();

  await overhang.climbTo(atSyncPlayIconId, 'details');
  await roundTripThroughSettings('details');

  await press(Key.Down, { causes: focusIn(viewId), label: 'details after Down from the row' });
});

it('Settings: Up enters the row, the gear there does nothing, Back from the row leaves for Home', async () => {
  await freshApp('overhang-cluster settings');
  await settings.arrive();
  await see(settings.menu, { label: 'the settings menu' });
  const viewId = await activeId();

  await press(Key.Up, {
    causes: atUserMenu,
    timeout: 8000,
    interval: 250,
    label: 'the row from Settings, at the user menu',
  });
  await press(Key.Down, {
    causes: settings.menu,
    label: 'the settings menu after Down from the row',
  });

  // The gear on Settings is the icon for the screen on show, so it does nothing: no
  // navigation and no menu, the gear keeps focus, and the one Back below still reaches Home
  // (a stacked Settings would take two).
  await press(Key.Up, {
    causes: atUserMenu,
    timeout: 8000,
    interval: 250,
    label: 'the row from Settings again, at the user menu',
  });
  await overhang.walkTo('settingsIcon', 'Settings');
  await press(Key.Ok, { keeps: atGear, label: 'the gear, the view reused' });
  expect(await activeId(), 'still the same Settings').toBe(viewId);

  // Back from the row leaves the screen through its own leaveScreen: one press, not two.
  await backToHome('Home, Back from the row on Settings');
});

// Star from the row does what Star does on the screen under it. The row sits outside the
// screen, so the scene gets the key and hands it to the screen (JRScreen.onOptionsKey). On a
// library that is the page menu, the one the settings icon opens.
it('Star from the row on a library opens its page menu, and Back closes it', async () => {
  await freshApp('overhang-cluster star library');
  await openLibrary();
  await overhang.enterRow('the grid');

  await press(Key.Option, {
    causes: listDialog.pageMenu,
    label: 'the page menu, opened from the row',
  });
  expect(await activeSubtype(), 'the app is still on the library').toBe('BaseGridView');

  await press(Key.Back, { causes: overlayDialog.closed, label: 'Back closed the page menu' });
  expect(await activeSubtype(), 'and Back left the library open').toBe('BaseGridView');
});

it('Star from the row on Settings closes Settings in one press, as it does on the screen', async () => {
  await freshApp('overhang-cluster star settings');
  await settings.arrive();
  await see(settings.menu, { label: 'the settings menu' });
  await press(Key.Up, {
    causes: atUserMenu,
    timeout: 8000,
    interval: 250,
    label: 'the row from Settings, at the user menu',
  });

  await press(Key.Option, { causes: home.open, label: 'Home, Star from the row on Settings' });
  await home.settled();
});

// Back closes the library at once (onDestroy), but Home becomes the active view a turn later.
// A Star sent right behind the Back reaches the scene in that gap, from a screen already torn
// down: the scene must drop it while the router navigates, as it drops Back.
it('Star right after Back from a library is dropped, and Home comes back', async () => {
  await freshApp('overhang-cluster star during back');
  await openLibrary();
  await see(libraryGrid.focused, { label: 'the library grid' });

  await libraryGrid.backThenOptionsInTheGap();

  await home.settled();
});

// The case above races a real Back, so it cannot say whether its Stars landed in the gap. This
// one builds the gap's state with no race: the router's own close call tears the library down
// in place, so it stays the active view with its onDestroy run and no navigation in flight.
// The scene must call none of that screen's hooks (JRScreen.isClosed). Nothing a viewer does
// leaves the app here, so the next case starts the app again.
it('Star on a library that is closed but still the active view is dropped', async () => {
  await freshApp('overhang-cluster star on a closed screen');
  await openLibrary();
  await see(libraryGrid.focused, { label: 'the library grid' });

  await libraryGrid.closeInPlace();
  expect((await read({ closed: 'isClosed' })).closed, 'the library reports itself closed').toBe(
    true,
  );

  // Reads that complete are the app still running: without the check the key reached the
  // library's Star handler on released state and the app stopped in the debugger.
  await press(Key.Option, {
    keeps: viewIs('BaseGridView'),
    label: 'the same view, still answering',
  });
  expect(await activeSubtype(), 'the app still answers, on the same view').toBe('BaseGridView');
});

// Star opens Settings from the screen, not from the gear, so Back returns to where Star was
// pressed: the gear is focused again only when it was the gear that was pressed
// (JRScene.openClusterRoute's isFromIcon).
it("Star on Home's rows, then All settings: Back returns to the rows, not the gear", async () => {
  await freshApp('overhang-cluster star home rows');
  await home.settled();
  await see(home.content, { label: "Home's rows before Star" });

  await press(Key.Option, {
    causes: listDialog.pageMenu,
    label: "Home's menu, opened by Star on the rows",
  });
  // All settings is the last row: Up from the first wraps to it.
  await allSettingsFromPageMenu();
  await press(Key.Back, { causes: home.open, label: 'Home, Back from Settings' });
  await home.settled();
  // A row list holds focus, so the overhang row does not.
  await see(home.content, { label: "Home's rows after Back from Settings, not the gear" });
});

it("Star on a library's grid, then All settings: Back returns to the grid, not the gear", async () => {
  await freshApp('overhang-cluster star library grid');
  await openLibrary();
  await see(libraryGrid.focused, { label: 'the grid before Star' });

  await press(Key.Option, {
    causes: listDialog.pageMenu,
    label: 'the page menu, opened by Star on the grid',
  });
  // All settings is the last row: Up from the first wraps to it.
  await allSettingsFromPageMenu();

  await press(Key.Back, {
    causes: libraryGrid.focused,
    label: 'the grid after Back from Settings',
    timeout: 20000,
  });
});

// Star from the row does what the gear does on Home: Home's menu, and Back closes it.
it("Star from the row on Home opens Home's menu, as the gear does", async () => {
  await freshApp('overhang-cluster star home');
  await home.settled();
  await overhang.focusIcon('settingsIcon');

  await press(Key.Option, {
    causes: listDialog.pageMenu,
    label: "Home's menu, opened by Star from the row",
  });
  expect(await activeSubtype(), 'the app is still on Home').toBe('Home');

  await press(Key.Back, { causes: overlayDialog.closed, label: "Back closed Home's menu" });
  expect(await activeSubtype(), 'and Back left Home open').toBe('Home');
});

// Details and search declare no page entries, so Star does what the gear does there: Settings.
it('Star on details opens Settings, and Back returns to details, not the gear', async () => {
  await freshApp('overhang-cluster star details');
  await itemDetails.arrive({ kind: 'movie', ctx });
  const viewId = await activeId();
  await see(focusIn(viewId), { label: 'details before Star' });

  await press(Key.Option, { causes: settings.open, label: 'Settings, from Star' });
  // The same screen's id: a details screen built again would have another
  await press(Key.Back, {
    causes: focusIn(viewId),
    label: 'focus on the same details screen after Back, not the gear',
    timeout: 20000,
  });
});

it('Star on the search keyboard opens Settings, and Back returns to search', async () => {
  await freshApp('overhang-cluster star search');
  await search.openKeyboard();

  await press(Key.Option, { causes: settings.open, label: 'Settings, from Star' });
  await press(Key.Back, {
    causes: search.open,
    timeout: 20000,
    interval: 250,
    label: 'back on search',
  });
  await see(search.keyboard, { label: 'the keyboard again after Back, not the gear' });
});

it('search: Up from the keyboard enters the row, and the search icon there does nothing', async () => {
  await freshApp('overhang-cluster search');
  await search.openKeyboard();
  expect(await overhang.clusterShown(), 'the cluster shows on search').toBe(true);
  expect(await overhang.clockShown(), 'the clock shows on search').toBe(true);

  await overhang.climbTo(atUserMenuId, 'the keyboard');
  expect(await search.isExpanded(), 'the overlay stays open under the row').toBe(true);

  await press(Key.Down, {
    causes: search.keyboard,
    label: 'the keyboard after Down from the row',
  });
  await overhang.climbTo(atUserMenuId, 'the keyboard again');

  // The search icon on the search screen is the icon for the screen on show: it does nothing,
  // and keeps focus. The peek chip above the results is the way back to the keyboard.
  const viewId = await activeId();
  await overhang.walkTo('searchIcon', 'the search screen');
  await press(Key.Ok, { keeps: atSearchIcon, label: 'the search icon, still focused after OK' });
  expect(await activeId(), 'still the search screen').toBe(viewId);
});

it('a theme reload from Settings opened on a library returns to the library, with Home under it', async () => {
  await freshApp('overhang-cluster reload origin');
  await openLibrary();
  const subtype = await activeSubtype();
  const { path } = await read({ path: 'route.path' });

  await overhang.toIcon('settingsIcon', 'the grid');
  await overhang.openSettings({ pageMenu: true });

  await settings.reloadHomeAsAfterThemeChange();
  await see(viewIs(subtype), {
    timeout: 30000,
    interval: 250,
    label: 'the library again after the reload',
  });
  expect((await read({ path: 'route.path' })).path, 'the same library').toBe(path);

  await backToHome('Home, Back from the library');
});

it('each screen keeps its own icon: library, search icon, search, gear, then Back to each', async () => {
  await freshApp('overhang-cluster nested');
  await openLibrary();
  await overhang.enterRow('the grid');
  await overhang.walkTo('searchIcon', 'the library');
  await press(Key.Ok, {
    causes: search.open,
    timeout: 20000,
    interval: 250,
    label: 'search, opened from the library',
  });
  await see(search.keyboard, { label: 'the search keyboard' });

  await overhang.climbTo(atUserMenuId, 'the keyboard');
  await overhang.walkTo('settingsIcon', 'search');
  await press(Key.Ok, { causes: settings.open, label: 'settings version label' });

  await press(Key.Back, {
    causes: atGear,
    timeout: 15000,
    interval: 250,
    label: 'the gear again, back on search',
  });
  // Back from the row leaves search in one press, onto the library.
  await press(Key.Back, {
    causes: atSearchIcon,
    timeout: 15000,
    interval: 250,
    label: 'the search icon again, back on the library',
  });
});

it('search: the submitted query shows after the title, and again after Back from a result', async () => {
  await freshApp('overhang-cluster search status');
  await search.openKeyboard();
  const query = RTA_CONFIG.searchQuery;
  await search.typeQuery(query);
  await search.submit();
  await search.waitResults({ label: 'results for the status' });
  await see(
    overhang.status((t) => t === query),
    { label: 'the query as the status' },
  );
  expect(await overhang.statusShown(), 'the status shows').toBe(true);

  await press(Key.Ok, {
    causes: awayFromSearch,
    timeout: 20000,
    interval: 250,
    label: 'a result opened',
  });
  // The view can become active before the router accepts Back.
  await see(navigationEnded, { label: 'navigation to the result ended' });
  await press(Key.Back, {
    causes: search.open,
    timeout: 20000,
    interval: 250,
    label: 'back on search',
  });
  await see(
    overhang.status((t) => t === query),
    { label: 'the query as the status again' },
  );
  expect(await overhang.statusShown(), 'the status shows again').toBe(true);
});

// Home, Settings and Search carry the same set on the right: the user menu, then the cluster.
// The user menu names who is signed in, so Settings has no status after its title.
it('Settings and Search show the user menu, and Settings no status, at the top and inside Global', async () => {
  await freshApp('overhang-cluster user menu');
  await settings.arrive();
  await see(settings.menu, { label: 'the settings menu' });
  const { name: userName } = await read({ name: 'user.name' }, { from: 'global' });
  expect(typeof userName === 'string' && userName !== '', 'a signed-in user name to compare').toBe(
    true,
  );
  await see(overhang.userMenuShown(true), { label: 'the user menu on Settings' });
  expect(await overhang.userMenuName(), 'the menu names the user').toBe(userName);
  expect(await overhang.statusShown(), 'no status on Settings').toBe(false);

  // Global is the menu's first group; Right opens it, and the path above the menu names it. It
  // used to say "Everyone on this device" as the status; its own description says so now.
  await press(Key.Right, {
    causes: settings.path((t) => typeof t === 'string' && t !== ''),
    label: 'the Global group',
  });
  expect(await overhang.statusShown(), 'no status inside Global').toBe(false);

  await press(Key.Back, {
    causes: settings.path((t) => t === ''),
    label: 'the settings menu again',
  });
  await see(settings.menu, { label: 'the settings menu again' });
  await overhang.climbTo(atUserMenuId, 'Settings');
  await overhang.walkTo('searchIcon', 'Settings');
  await press(Key.Ok, {
    causes: search.open,
    timeout: 20000,
    interval: 250,
    label: 'search, opened from Settings',
  });
  await see(overhang.userMenuShown(true), { label: 'the user menu on Search' });
});

// A name far wider than its room. Set on the global user, which the scene reads each time it
// binds a screen, so the next screen shows it; the run's relaunch puts the real one back.
const LONG_NAME = 'Maximiliana Alexandra Featherstonehaugh-Worthington of Somewhere';
// overhangRow.LINE_X plus ELEMENT_GAP: the user menu's box never starts left of this.
const MENU_MIN_X = 1068 + 6;

/** On the screen on show: the user menu has taken the long name at its widest, starts right
 * of the line, and whatever is left of it (the tab strip's slot, or the title) ends before it. */
async function assertMenuStopsAtTheLine(label) {
  await see(
    overhang.userMenuWidth((w) => w > 0),
    { label: `the user menu sized on ${label}` },
  );
  const menuMax = await overhang.userMenuLimit();
  await see(
    overhang.userMenuWidth((w) => w === menuMax),
    { label: `the long name at the menu's limit on ${label}` },
  );
  const { menu, tabsShown, tabBarAt, tabSlot, titleAt, titleWidth } =
    await overhang.menuNeighbors();
  expect(menu.x, `the menu starts right of the line on ${label}`).toBeGreaterThanOrEqual(
    MENU_MIN_X,
  );
  if (tabsShown) {
    expect(
      tabBarAt[0] + tabSlot,
      `the tab slot ends before the menu on ${label}`,
    ).toBeLessThanOrEqual(menu.x - 6);
  } else {
    expect(
      titleAt[0] + titleWidth,
      `the title ends before the menu on ${label}`,
    ).toBeLessThanOrEqual(menu.x - 6);
  }
}

it('a long user name ends at the line on Settings, Search and Home', async () => {
  await freshApp('overhang-cluster long name');
  await home.settled();
  await arrange('user.name', LONG_NAME, { from: 'global' });

  await settings.arrive();
  await see(
    overhang.userMenuText((t) => t === LONG_NAME),
    { label: 'the long name on Settings' },
  );
  await assertMenuStopsAtTheLine('Settings');
  if (CAPTURE) await captureRawUI('overhang-long-name-settings');

  await overhang.climbTo(atUserMenuId, 'Settings');
  await overhang.walkTo('searchIcon', 'Settings');
  await press(Key.Ok, {
    causes: search.open,
    timeout: 20000,
    interval: 250,
    label: 'search, opened from Settings',
  });
  await assertMenuStopsAtTheLine('Search');
  if (CAPTURE) await captureRawUI('overhang-long-name-search');

  // Back from the row leaves each screen in one press
  await press(Key.Back, {
    causes: viewIs('Settings'),
    timeout: 20000,
    interval: 250,
    label: 'back on Settings',
  });
  await backToHome('Home, Back from Settings');
  await assertMenuStopsAtTheLine('Home');
  if (CAPTURE) await captureRawUI('overhang-long-name-home');
});

// A library hides the user menu, so Back to Home shows it anew with its whole name still to be
// measured. That is also how the menu first appears after sign-in.
it('a long user name ends at the line when the menu appears', async () => {
  await freshApp('overhang-cluster long name appears');
  await home.settled();
  await arrange('user.name', LONG_NAME, { from: 'global' });

  await openLibrary();
  await see(overhang.userMenuShown(false), { label: 'no user menu on the library' });
  await backToHome('Home, Back from the library');
  await see(
    overhang.userMenuText((t) => t === LONG_NAME),
    { label: 'the long name on Home' },
  );
  await assertMenuStopsAtTheLine('Home');
});

it('the audio player shows no cluster: leaving a player through it would strand the music', async () => {
  const audio = await getAudioItems(session);
  const song = selectSeekTrack(audio, 'flac', RTA_CONFIG.audioFlacTrack) ?? audio[0];
  expect(song?.Id, 'the configured server has a song to play').toBeTruthy();

  await freshApp('overhang-cluster audio player');
  await deepLink(`id=${song.Id}|action=play`, {
    causes: audioPlayer.open,
    timeout: 30000,
    interval: 250,
    label: 'the audio player opened',
  });
  await see(audioPlayer.playing, { timeout: 30000, interval: 250, label: 'the song playing' });
  expect(await overhang.clusterShown(), 'no cluster on the audio player').toBe(false);

  // Back stops the music and leaves the player, the one way out.
  await press(Key.Back, {
    causes: playerClosed,
    timeout: 20000,
    interval: 250,
    label: 'the player closed on Back',
  });
});
