/**
 * A setting changed in Settings reaches the screen under it when Back returns there.
 *
 * Settings opens over any screen, and the screen under it is suspended, not rebuilt. A
 * setting that screen read once, when it was built, used to stay as it was until the screen
 * was opened again. JRScreen now hands the screen coming back the settings written while it
 * was covered (onSettingsChanged), and the screen applies them in place.
 *
 * Each case opens Settings from the screen's gear and writes the setting as Settings saves it
 * (a field write on the settings node): what is under test is the way back, not the Settings
 * menus. The titles, the third setting a library applies this way, are covered in
 * page-settings.spec.js.
 */
import { beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate, getHero, getLibraries, libraryIdFor } from '../lib/jellyfin.js';
import { seedHome, seedLibraryLanding, assertSeedTookEffect } from '../lib/seed.js';
import { hardRelaunch } from '../lib/driver.js';
import { arrange } from '../lib/arrange.js';
import { deepLink } from '../lib/launch.js';
import { home, libraryGrid, itemDetails, overhang } from '../lib/screens/index.js';
import { Key, press, read, see, fieldIs } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];

let session;
let moviesId;
let tvId;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  const libraries = await getLibraries(session);
  moviesId = libraryIdFor(libraries, 'movies');
  tvId = libraryIdFor(libraries, 'tvshows');
});

/** Write a user setting the way Settings saves it: a field of the settings node. */
const writeSetting = (name, value) => arrange(`user.settings.${name}`, value, { from: 'global' });

/** Back from Settings to the screen it was opened from, where focus returns to the gear. */
async function backToGear(label) {
  await press(Key.Back, {
    causes: overhang.onIcon('settingsIcon'),
    timeout: 15000,
    interval: 250,
    label,
  });
}

it('the item count turned off in Settings leaves the library strip at once, with the grid kept', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  const expectedServer = await seedHome(session, LOCALE);
  const landing = await seedLibraryLanding(session, moviesId, 'movies', { layout: 'grid' });
  await hardRelaunch({ reason: 'seed' });
  await assertSeedTookEffect(expectedServer, 'settings reach the library', { landing });
  await home.settled();
  await libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });
  await libraryGrid.settled({ label: 'the movie grid' });
  await see(libraryGrid.focused, { label: 'focus on the movie grid', timeout: 20000 });

  const { items, countBefore } = await read({
    items: '#itemGrid.content.getChildCount()',
    countBefore: '#headerStrip.#count.text',
  });
  if (!(items > 0)) testCtx.skip('the movie library is empty');
  expect(countBefore, 'the count shows to begin with (the default)').toMatch(/^1 of \d+$/);
  // A load gives the grid a new content node, so a mark on this one says whether it was kept
  await arrange('#itemGrid.content.title', 'rta-kept');

  await overhang.toIcon('settingsIcon', 'the movie grid', {
    walkLabel: 'the gear on the movie grid',
  });
  await overhang.openSettings({ pageMenu: true });
  await writeSetting('itemGridShowItemCount', false);
  await backToGear('the gear again, over the library');

  const { countAfter, mark, loadState } = await read({
    countAfter: '#headerStrip.#count.text',
    mark: '#itemGrid.content.title',
    loadState: 'loadState',
  });
  expect(countAfter, 'the count is gone').toBe('');
  expect(mark, 'the same items, not a reload').toBe('rta-kept');
  expect(loadState, 'no load started').toBe('loaded');

  // And back on, the same way
  await overhang.openSettings({ pageMenu: true });
  await writeSetting('itemGridShowItemCount', true);
  await backToGear('the gear again, over the library, a second time');
  expect(
    (await read({ count: '#headerStrip.#count.text' })).count,
    'the count is back for the item in focus',
  ).toMatch(/^1 of \d+$/);
});

it('the watch badge setting changed in Settings redraws the badges of a library grid left in place', async (testCtx) => {
  if (!tvId) testCtx.skip('server has no "tvshows" library');
  const expectedServer = await seedHome(session, LOCALE);
  const landing = await seedLibraryLanding(session, tvId, 'shows', { layout: 'grid' });
  await hardRelaunch({ reason: 'seed' });
  await assertSeedTookEffect(expectedServer, 'settings reach the TV library', { landing });
  await home.settled();
  await libraryGrid.arrive({ collectionType: 'tvshows', libraryId: tvId });
  await libraryGrid.settled({ label: 'the TV grid' });
  await see(libraryGrid.focused, { label: 'focus on the TV grid', timeout: 20000 });

  // RTA resolves `#itemGrid.<i>` to the cell bound to content item i
  const CELLS = 6;
  const badgePaths = Array.from(
    { length: CELLS },
    (_, i) => `#itemGrid.${i}.#itemPoster.#watchBadgeBackground.visible`,
  );
  const shown = Object.values(
    await read(Object.fromEntries(badgePaths.map((p, i) => [`c${i}`, p]))),
  );
  const cell = shown.findIndex((v) => v === true);
  if (cell < 0) testCtx.skip(`none of the first ${CELLS} shows has a watch badge`);
  const badgePath = badgePaths[cell];

  // A load gives the grid a new content node, so a mark on this one says whether it was kept
  await arrange('#itemGrid.content.title', 'rta-kept');

  await overhang.toIcon('settingsIcon', 'the TV grid', { walkLabel: 'the gear on the TV grid' });
  await overhang.openSettings({ pageMenu: true });
  await writeSetting('uiTvShowsDisableUnwatchedCount', true);
  await backToGear('the gear again, over the TV library');

  const { hidden, mark, loadState } = await read({
    hidden: badgePath,
    mark: '#itemGrid.content.title',
    loadState: 'loadState',
  });
  expect(hidden, 'the badge is gone from the cell left on screen').toBe(false);
  expect(mark, 'the same items, not a reload').toBe('rta-kept');
  expect(loadState, 'no load started').toBe('loaded');

  // And back off, the same way
  await overhang.openSettings({ pageMenu: true });
  await writeSetting('uiTvShowsDisableUnwatchedCount', false);
  await backToGear('the gear again, over the TV library, a second time');
  const { back, markAgain, loadStateAgain } = await read({
    back: badgePath,
    markAgain: '#itemGrid.content.title',
    loadStateAgain: 'loadState',
  });
  expect(back, 'the badge is back').toBe(true);
  expect(markAgain, 'still the same items').toBe('rta-kept');
  expect(loadStateAgain, 'still no load').toBe('loaded');
});

it('a row layout changed in Settings lays Home out again when Back returns there', async () => {
  const expectedServer = await seedHome(session, LOCALE);
  await hardRelaunch({ reason: 'seed' });
  await assertSeedTookEffect(expectedServer, 'settings reach Home');
  await home.settled();
  const list = await home.listId();
  expect(
    (await read({ translation: `${list}.translation` })).translation,
    'full width to begin with (the default)',
  ).toEqual([0, 126]);

  // Home's gear opens its own menu first; All settings is its last row
  await overhang.walkTo('settingsIcon', 'Home');
  await overhang.openSettings({ pageMenu: true });
  await writeSetting('uiRowLayout', 'original');
  await backToGear('the gear again, over Home');

  const { translation, focusXOffset } = await read({
    translation: `${list}.translation`,
    focusXOffset: `${list}.focusXOffset`,
  });
  expect(translation, 'the rows moved in from the edge, under the tabs').toEqual([96, 126]);
  expect(focusXOffset, 'and the focus offset follows').toEqual([]);
});

it('Hide Taglines turned on in Settings reaches a details screen left from its description', async (testCtx) => {
  const hero = await getHero(session);
  if (!hero.id) testCtx.skip('the server has no hero movie');
  const expectedServer = await seedHome(session, LOCALE);
  await hardRelaunch({ reason: 'seed' });
  await assertSeedTookEffect(expectedServer, 'settings reach details');
  await home.settled();
  await deepLink(hero.id, {
    causes: itemDetails.title,
    timeout: 20000,
    interval: 250,
    label: 'the movie details',
  });
  await see(
    fieldIs('#itemDescription.tagline', (t) => typeof t === 'string'),
    { timeout: 20000, label: 'the description drawn' },
  );
  const { tagline } = await read({ tagline: '#itemDescription.tagline' });
  if (!tagline) testCtx.skip('the hero movie has no tagline');

  // Up from the buttons passes the description on the way to the overhang row, so the
  // description is the focus the screen saved when Settings covers it.
  await overhang.enterRow('the movie details');
  const { lastFocus } = await read({ lastFocus: 'lastFocus.id' });
  if (lastFocus !== 'itemDescription') testCtx.skip('the way up did not pass the description');
  await overhang.walkTo('settingsIcon', 'details');
  await overhang.openSettings({ pageMenu: false });
  await writeSetting('uiDetailsHideTagline', true);
  await backToGear('the gear again, over details');

  await see(
    fieldIs('#itemDescription.tagline', (t) => t === ''),
    { timeout: 15000, label: 'the tagline gone' },
  );
});
