/**
 * A library grid whose server does not answer says so and recovers, driven through the
 * request-failure switch (`rtaFailRequests`) against a healthy server:
 *
 *  - the first page failing shows the failure state with Try again focused, focus comes back
 *    to it from the options dialog and the alpha menu, and pressing it loads the grid;
 *  - the "#" letter filter with its first query failing shows the same state; before, the
 *    task went on to its second query and faulted on the failed first reply;
 *  - a later page failing keeps what is on screen and says so, and both moving through the
 *    grid and coming back to it from another screen ask again.
 *
 * That a later page's failure is told only once, and never while another screen is up, is
 * gridPaging's rule and is unit-tested there: a spec cannot make a page fail while another
 * screen covers the grid, because an injected failure answers at once.
 *
 * The later-page case sets `rtaGridPageSize` so the demo server's small Movies library spans
 * several pages, and uses the rule's `after` to let page 1 through: page 2 follows page 1
 * too closely for a rule set in between.
 */
import { beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate, getLibraries, libraryIdFor } from '../lib/jellyfin.js';
import { seedHome, assertSeedTookEffect } from '../lib/seed.js';
import { hardRelaunch } from '../lib/driver.js';
import { arrange } from '../lib/arrange.js';
import { failRequests } from '../lib/failRequests.js';
import { itemDetails, libraryGrid, listDialog, overlayDialog } from '../lib/screens/index.js';
import { Key, press, see, toast } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];
const PAGE_SIZE = 4;
const MORE_ITEMS_FAILED = "Couldn't load more items.";

let session;
let moviesId;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  moviesId = libraryIdFor(await getLibraries(session), 'movies');
});

async function freshApp() {
  const expectedServer = await seedHome(session, LOCALE);
  await hardRelaunch();
  await assertSeedTookEffect(expectedServer, 'fail-requests');
}

it('a failed first page shows Try again, keeps focus on it, and pressing it loads the grid', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  await freshApp();

  await failRequests([{ prefix: 'itemQuery_usersItems', kind: 'timeout', times: 1 }]);
  await libraryGrid.open('movies', moviesId);

  await see(
    libraryGrid.loadState((v) => v === 'failed'),
    { timeout: 20000, interval: 250, label: 'grid showed its failure state' },
  );
  await see(libraryGrid.retry, { label: 'Try again focused' });
  const failed = await libraryGrid.failure();
  expect(failed.shown).toBe(true);
  expect(failed.emptyShown).toBe(false);

  // Closing the page menu without a change hands focus back to what the grid shows:
  // Try again, not the empty grid behind it.
  await press(Key.Option, {
    causes: listDialog.pageMenu,
    label: 'the page menu over the failed grid',
  });
  await press(Key.Back, { causes: overlayDialog.closed, label: 'Back closed the page menu' });
  await see(libraryGrid.retry, { label: 'Try again focused after the page menu' });

  // Out to the alpha menu and back lands on Try again too.
  await press(Key.Left, { causes: libraryGrid.letterRail, label: 'alpha menu focused' });
  await press(Key.Right, {
    causes: libraryGrid.retry,
    label: 'Try again focused after the alpha menu',
  });

  // The rule is spent, so this reload reaches the server.
  await press(Key.Ok, {
    causes: libraryGrid.loadState((v) => v === 'loaded'),
    timeout: 20000,
    interval: 250,
    label: 'grid loaded after Try again',
  });
  const { count } = await libraryGrid.state();
  expect(count).toBeGreaterThan(0);
  expect((await libraryGrid.failure()).shown).toBe(false);
});

it('the "#" filter with its first query failing shows the failure state', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  await freshApp();
  await libraryGrid.open('movies', moviesId);
  await see(
    libraryGrid.loadState((v) => v === 'loaded'),
    { timeout: 20000, interval: 250, label: 'grid loaded' },
  );

  // The alpha menu opens on "#". Fail only its first query: the second would answer, and
  // the task used to append that answer to the failed first one.
  await libraryGrid.toLetterRail('the letter rail');
  await failRequests([{ prefix: 'itemQuery_usersItems', kind: 'timeout', times: 1 }]);
  await press(Key.Ok, {
    causes: libraryGrid.loadState((v) => v === 'failed'),
    timeout: 20000,
    interval: 250,
    label: '"#" load showed its failure state',
  });
  expect((await libraryGrid.failure()).shown).toBe(true);
});

it('a failed later page keeps the grid, says so, and moving through the grid asks again', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  await freshApp();
  await arrange('rtaGridPageSize', PAGE_SIZE, { from: 'global' });
  await failRequests([{ prefix: 'itemQuery_usersItems', kind: 'timeout', times: 1, after: 1 }]);

  await libraryGrid.open('movies', moviesId);
  await see(
    libraryGrid.loadState((v) => v === 'loaded'),
    { timeout: 20000, interval: 250, label: 'first page loaded' },
  );
  await see(toast(MORE_ITEMS_FAILED), {
    timeout: 20000,
    interval: 250,
    label: 'later-page failure toast',
  });
  const { count, loadState } = await libraryGrid.state();
  expect(count).toBe(PAGE_SIZE);
  expect(loadState).toBe('loaded');

  // Any focus move in the grid's last rows asks for the next page; the rule is spent.
  await see(libraryGrid.focused, { label: 'grid focused' });
  await press(Key.Right, {
    causes: libraryGrid.childCount((n) => typeof n === 'number' && n > PAGE_SIZE),
    timeout: 20000,
    interval: 250,
    label: 'grid loaded past the failed page',
  });
});

it('coming back to the grid asks again for a page that failed', async (testCtx) => {
  if (!moviesId) testCtx.skip('server has no "movies" library');
  await freshApp();
  await arrange('rtaGridPageSize', PAGE_SIZE, { from: 'global' });
  await failRequests([{ prefix: 'itemQuery_usersItems', kind: 'timeout', times: 1, after: 1 }]);

  await libraryGrid.open('movies', moviesId);
  await see(
    libraryGrid.loadState((v) => v === 'loaded'),
    { timeout: 20000, interval: 250, label: 'first page loaded' },
  );
  await see(toast(MORE_ITEMS_FAILED), {
    timeout: 20000,
    interval: 250,
    label: 'later-page failure toast',
  });
  expect((await libraryGrid.state()).count).toBe(PAGE_SIZE);

  // Open the focused tile and come back without moving through the grid, so the return is the
  // only thing that can ask for the failed page. Two things ask on it: the view's resume
  // (loadMoreIfShort, gridPaging.shouldLoadMore) and the grid reporting its focused item again as focus lands
  // back in it. This pins the outcome; a return with focus elsewhere (the alpha menu) cannot
  // be staged from here, which is why the rule itself is unit-tested.
  await see(libraryGrid.focused, { label: 'grid focused' });
  await press(Key.Ok, {
    causes: itemDetails.title,
    timeout: 20000,
    interval: 250,
    label: 'details opened',
  });
  await press(Key.Back, { causes: libraryGrid.focused, label: 'back on the grid' });
  await see(
    libraryGrid.childCount((n) => typeof n === 'number' && n > PAGE_SIZE),
    {
      timeout: 20000,
      interval: 250,
      label: 'grid loaded past the failed page on return',
    },
  );
});
