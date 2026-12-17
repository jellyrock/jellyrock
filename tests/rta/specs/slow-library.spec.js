/**
 * A library grid on a server that is slow to answer, driven through the request-failure
 * switch's `slow` rule (`rtaFailRequests`), which holds a real answer AND its pool slot:
 *
 *  - backing out while the first page is on a slot gives the slot back at once (apiPool.bs,
 *    "Stopping a request nobody is waiting for") and takes the spinner with it. The slot is
 *    read through `rtaHeldRequests`, the count of held answers;
 *  - a first page slower than an ordinary request's limit still loads (timeouts.GRID_PAGE_MS),
 *    and the spinner says it is still loading, then that the server is slow to answer.
 *
 * The real HTTP cancel behind a stopped slot (roku-requests reading ApiTask's `quit`) cannot
 * be staged against a fast server: an injected slow answer has already arrived. It was checked
 * on device against a slow local server.
 */
import { beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate, getLibraries, libraryIdFor } from '../lib/jellyfin.js';
import { seedHome, assertSeedTookEffect } from '../lib/seed.js';
import { hardRelaunch } from '../lib/driver.js';
import { failRequests, heldRequests } from '../lib/failRequests.js';
import { appWait, home, libraryGrid } from '../lib/screens/index.js';
import { Key, press, see } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];
// Far longer than the spec waits for the slot to come back, so only a stop can free it.
const HELD_PAGE_MS = 90000;
// Past both text stages (8 s, 30 s) and an ordinary request's wait, inside a grid page's limit.
const SLOW_FIRST_PAGE_MS = 32000;
const STILL_LOADING = 'Still loading…';
const SERVER_SLOW = 'The server is taking a while to answer.';

let session;
let moviesId;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  moviesId = libraryIdFor(await getLibraries(session), 'movies');
});

async function freshApp() {
  const expectedServer = await seedHome(session, LOCALE);
  await hardRelaunch({ reason: 'seed' });
  await assertSeedTookEffect(expectedServer, 'slow-library');
}

it('backing out of a slow first page frees its pool slot and its spinner', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  await freshApp();
  await failRequests([
    { prefix: 'itemQuery_usersItems', kind: 'slow', ms: HELD_PAGE_MS, times: 1 },
  ]);

  await libraryGrid.open('movies', moviesId);
  // On a slot, its answer held. Backing out any sooner can stop the grid before it sends
  // the page (measured on device), leaving nothing on a slot and proving nothing.
  await see(heldRequests(1), {
    timeout: 10000,
    interval: 250,
    label: 'the first page is on a pool slot',
  });
  // Given back long before the hold would have let it go.
  await press(Key.Back, {
    causes: heldRequests(0),
    timeout: 10000,
    interval: 250,
    label: 'the slot was given back on Back',
  });
  await home.settled();
  // The grid owned the spinner; closing it mid-load must not leave it over Home.
  expect((await appWait.sceneLoading()).loading, 'spinner hidden after Back').toBe(false);
});

it('a slow first page says so while it waits, and loads', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  await freshApp();
  await failRequests([
    { prefix: 'itemQuery_usersItems', kind: 'slow', ms: SLOW_FIRST_PAGE_MS, times: 1 },
  ]);

  await libraryGrid.open('movies', moviesId);
  await see(
    appWait.sceneText((v) => v === STILL_LOADING),
    { timeout: 15000, interval: 500, label: '"Still loading" after the first stage' },
  );
  await see(
    appWait.sceneText((v) => v === SERVER_SLOW),
    {
      timeout: 30000,
      interval: 500,
      label: 'the server is slow, after the second stage',
    },
  );

  // Past the wait an ordinary request gets, so this is the grid page's own limit at work.
  await see(
    libraryGrid.loadState((v) => v === 'loaded'),
    { timeout: 20000, interval: 250, label: 'the slow first page loaded' },
  );
  expect((await libraryGrid.state()).count).toBeGreaterThan(0);
  const { loading, text } = await appWait.sceneLoading();
  expect(loading).toBe(false);
  expect(text).toBe('');
});
