/**
 * Genres-view skeleton window: the interactive stage between "structure drawn"
 * and "samples landed" (PR #779). The window is a few hundred ms against the demo
 * server, so this spec widens it deterministically via the RTA-only
 * `rtaSkeletonHoldMs` global (compiled in only under ENABLE_RTA, the flag every
 * RTA deploy flips) instead of racing real latency.
 *
 * What must hold while skeletons are up, and across the fill:
 *  1. loadState reaches "skeleton" (the stage exists and is observable),
 *  2. OK on a skeleton placeholder is a no-op (no navigation off the Genres view),
 *  3. the user's scroll position survives the content swap (skeleton and real rows
 *     are 1:1 in server order; revealGenreList restores [row, item]),
 *  4. row count and row titles are identical across the swap (the 1:1 contract),
 *  5. the strip names the focused row's item after the fill, and the backdrop lands on it
 *     when it has one (a View All tile has none): the RowList re-dispatches rowItemFocused
 *     when content is replaced (verified on hardware 2026-08-07 with the child-mutation
 *     reveal; this guards the single-swap reveal against regressing that re-dispatch).
 */
import { beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate, getLibraries, libraryIdFor, getJson, tokenHeader } from '../lib/jellyfin.js';
import { seedHome, seedLibraryLanding, assertSeedTookEffect } from '../lib/seed.js';
import { hardRelaunch } from '../lib/driver.js';
import { arrange } from '../lib/arrange.js';
import { fieldIs, Key, press, read, see } from '../lib/verbs.js';
import { libraryGrid } from '../lib/screens/index.js';

const LOCALE = RTA_CONFIG.languages[0];
const HOLD_MS = 6000;

let session;
let libraries;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  libraries = await getLibraries(session);
});

it('genre skeleton window: select is a no-op, scroll survives the fill, the strip and backdrop follow focus', async (testCtx) => {
  const moviesId = libraryIdFor(libraries, 'movies');
  if (!moviesId) testCtx.skip('server has no "movies" library');

  // Content pre-check (per tests/rta/CLAUDE.md): the skeleton stage only exists when
  // the server actually has movie genres. Otherwise this would time out, not verify.
  const genres = await getJson(
    `${session.serverUrl}/Genres?userId=${session.userId}&parentId=${moviesId}&includeItemTypes=Movie`,
    tokenHeader(session.token),
  );
  const genreCount = genres?.Items?.length ?? 0;
  if (!genreCount) testCtx.skip('server has no movie genres');
  // 3+ specifically, because `targetRow` below is 2. Under that the scroll loop's
  // predicate is satisfied without pressing Down even once, and the post-fill check
  // (`focusAfter[0] === rowBeforeFill`) then passes for free: a content swap lands on
  // row 0 regardless. The spec would go GREEN while verifying nothing about position
  // restore, which is the silent-no-op failure tests/rta/CLAUDE.md warns about. The demo
  // server has had more than 3, but its metadata is rebuilt hourly, so this is not a given.
  if (genreCount < 3)
    testCtx.skip(`needs 3+ movie genres to exercise scroll restore, has ${genreCount}`);

  const expectedServer = await seedHome(session, LOCALE);
  const landing = await seedLibraryLanding(session, moviesId, 'genres');
  await hardRelaunch({ reason: 'seed' });
  await assertSeedTookEffect(expectedServer, 'genre-skeleton', { landing });

  // Widen the skeleton window BEFORE the genre load starts. It lives in app memory only: the
  // next relaunch resets it, so no restore step is needed.
  await arrange('rtaSkeletonHoldMs', HOLD_MS, { from: 'global' });

  await libraryGrid.open('movies', moviesId); // presses OK, does not wait for loaded

  // (1) The skeleton stage is reachable and observable.
  await see(
    libraryGrid.loadState((v) => v === 'skeleton'),
    { interval: 250, label: 'Genres view skeleton stage' },
  );

  const { skeletonRows } = await read(
    { skeletonRows: '#genreList.content.getChildCount()' },
    { from: 'scene' },
  );
  // Re-assert the pre-check's 3+ against what the APP drew: its genre query carries a
  // `limit` the pre-check's bare REST call does not, so a server count is only a proxy.
  expect(skeletonRows).toBeGreaterThanOrEqual(3);
  const skeletonTitles = [];
  for (let r = 0; r < skeletonRows; r++) {
    skeletonTitles.push(
      (await read({ title: `#genreList.content.${r}.title` }, { from: 'scene' })).title,
    );
  }

  // (2) OK on a skeleton is ignored: still on the Genres view, still in skeleton.
  await press(Key.Ok, {
    keeps: libraryGrid.loadState((v) => v === 'skeleton'),
    label: 'OK on a skeleton tile does nothing',
  });
  // The strip's title before the fill, read while the skeleton is still up (the loadState check
  // below proves that): (5) needs it to differ from the title the fill writes.
  const { stripBeforeFill } = await read(
    { stripBeforeFill: '#headerStrip.#title.text' },
    { from: 'scene' },
  );
  const now = await read({ currentView: 'currentView', loadState: 'loadState' });
  expect(now.currentView).toBe('genres');
  expect(now.loadState).toBe('skeleton');

  // (3) Scroll down while skeletons are up (bounded by the row count).
  //
  // `scrollFocus` rather than a press-per-tick loop, because the position recorded here
  // has to be the SETTLED one: the assertion below compares it against the position
  // after the fill, so a key still in flight when it is read fails a test the app passed.
  // The old loop pressed once per poll without knowing how many presses were already in
  // flight, so it could overshoot by a row, and it covered that with a fixed 600 ms dwell
  // before reading. `scrollFocus` removes the cause instead of out-waiting it: it sends
  // exactly the distance as one burst, presses again only once the index has stood still for
  // the drop wait, and then settles, which is why its returned `to` is an index that has
  // stopped moving rather than one sampled mid-flight.
  //
  // The budget is short on purpose. It leaves room for one dropped key and its settle, and
  // everything here happens inside the `HOLD_MS` window. A walk that outlives the hold would
  // be read after the fill, failing later on the position assertion with nothing pointing at
  // the walk. Timing out here instead names the step that actually ran long.
  const targetRow = Math.min(2, skeletonRows - 1);
  const walk = await libraryGrid.genreRowTo(targetRow, `skeleton scroll to row ${targetRow}`, {
    timeout: 3500,
    from: 'scene',
  });
  const rowBeforeFill = walk.to;
  expect(rowBeforeFill).toBe(targetRow);

  // The fill: hold expires, samples land, revealGenreList swaps content.
  await see(
    libraryGrid.loadState((v) => v === 'loaded'),
    { timeout: 40000, label: 'Genres view real rows' },
  );

  // (3) Scroll position survived the swap.
  const { focusAfter } = await read({ focusAfter: '#genreList.rowItemFocused' }, { from: 'scene' });
  expect(focusAfter?.[0]).toBe(rowBeforeFill);
  expect(Number.isInteger(focusAfter?.[1]), 'the focused item has a column').toBe(true);

  // (4) Same rows, same order: the 1:1 contract the position restore relies on.
  const { rowsAfter } = await read(
    { rowsAfter: '#genreList.content.getChildCount()' },
    { from: 'scene' },
  );
  expect(rowsAfter).toBe(skeletonRows);
  for (let r = 0; r < skeletonRows; r++) {
    const { title } = await read({ title: `#genreList.content.${r}.title` }, { from: 'scene' });
    expect(title).toBe(skeletonTitles[r]);
  }

  // (5) The strip and the backdrop follow the focused item (re-dispatch across the swap).
  // The item may be a View All tile (the genre itself, first on a row with more than five
  // items), which has no backdrop: the app then clears it. So the strip's title is the proof
  // for any tile, and the backdrop wait only runs for an item that has one. One batch, so the
  // four reads describe the same frame.
  const focusedPath = `#genreList.content.${rowBeforeFill}.${focusAfter[1]}`;
  const { focusedItemId, focusedName, focusedTitle, backdropTagCount } = await read(
    {
      focusedItemId: `${focusedPath}.id`,
      focusedName: `${focusedPath}.name`,
      focusedTitle: `${focusedPath}.title`,
      backdropTagCount: `${focusedPath}.backdropImageTags.count()`,
    },
    { from: 'scene' },
  );
  expect(focusedItemId).toBeTruthy();
  // What itemSummary.line shows: the name, else the title, trimmed
  const expectedStripTitle = [focusedName, focusedTitle]
    .map((t) => (typeof t === 'string' ? t.trim() : ''))
    .find(Boolean);
  expect(expectedStripTitle, 'the focused item has a name or a title to compare').toBeTruthy();
  // A strip already showing the title would pass the wait below without the re-dispatch
  expect(typeof stripBeforeFill, 'the strip title was read before the fill').toBe('string');
  expect(stripBeforeFill, 'the strip names the item only after the fill').not.toBe(
    expectedStripTitle,
  );
  await see(
    fieldIs('#headerStrip.#title.text', (t) => t === expectedStripTitle, { from: 'scene' }),
    { timeout: 8000, interval: 500, label: 'strip title for focused genre item' },
  );
  if (backdropTagCount > 0) {
    await see(
      fieldIs('#imageFader.uri', (u) => typeof u === 'string' && u.includes(focusedItemId), {
        from: 'scene',
      }),
      { timeout: 8000, interval: 500, label: 'backdrop for focused genre item' },
    );
  }
});
