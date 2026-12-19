/**
 * A Home row whose load fails is never removed or emptied, and a row that fails on its FIRST
 * load says so instead of spinning. It is driven through the request-failure switch
 * (`rtaFailRequests`) against a healthy server:
 *
 *  - a section failing on first load (Continue Watching) shows the "couldn't load" tile, and
 *    pressing OK on it loads the row;
 *  - a section failing on a refresh (Continue Watching, on the way back from Search) keeps
 *    the items it showed (before, a flaky refresh deleted the row);
 *  - the libraries failing on first load show My Media's tile, and OK builds the Recently
 *    Added rows (before, My Media spun and no Recently Added row was ever made);
 *  - with no My Media row in the layout, the same failure shows as one "Recently Added" row;
 *  - one Recently Added row failing on first load shows the tile, not a spinner;
 *  - OK on that tile shows the spinner at once and loads the row, even when the libraries
 *    request fails again, and even while the rest of its run is still loading;
 *  - a Recently Added row still loading after Home paints is named in the readiness record's
 *    `open` list, and `open` is empty once Home settles;
 *  - a Recently Added request held past the pipeline's budget is named by the API queue snapshot,
 *    on its slot and held, both in the snapshot the pipeline asked for and in the harness's own.
 *
 * The Favorites tab follows the same rule, over its two requests (`favorites`, /Items, for every
 * row but People; `favoritePeople`, /Persons, for People):
 *
 *  - the items load failing on first load shows ONE "Favorites" row with the tile, not a tile
 *    on every type's row, and OK loads the favorites (before, the tab went blank);
 *  - People failing alone shows People's tile while the other rows load;
 *  - OK on People while the items load is still running leaves that load to finish rather
 *    than sending it again;
 *  - the items load failing on a refresh keeps the rows' items.
 *
 * The Home cases run on the app's built-in layout (`uiHomeUseWebArrangement` seeded to false), so
 * the public demo's layout cannot change what they test.
 *
 * The Favorites cases set the user's favorites to the fixed set `FAVORITES_FIXTURE` makes and
 * put the found set back afterwards. They throw, not skip, when the server has nothing to
 * favorite, so a thinned fixture is not read as a pass.
 *
 * A first load only runs when a HomeRows is mounted: at launch, before a spec can set a rule,
 * or when the Home tab is selected again, which mounts a fresh one. So the first-load cases
 * go to Favorites, set the rule, and come back (`selectHomeTab`).
 *
 * What a row does with a result is `source/home/homeRowFailure.bs`'s rule and unit-tested
 * there; this proves the wiring on a device, end to end.
 */
import fs from 'node:fs';
import { afterAll, beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { readFavoriteTypes } from '../lib/fixture-contract.js';
import { authenticate, favoriteItemTypes, getLibraries } from '../lib/jellyfin.js';
import { seedHome } from '../lib/seed.js';
import { invalidateLaunch, startFrom } from '../lib/launch.js';
import { failRequests } from '../lib/failRequests.js';
import { arrange } from '../lib/arrange.js';
import { home } from '../lib/screens/index.js';
import { fieldIs, Key, press, read, see, settled } from '../lib/verbs.js';
import { captureRawUI } from '../capture.js';
import { readQueueSnapshot } from '../lib/diagnostics.js';
import { FAVORITES_FIXTURE } from '../screens.js';

const LOCALE = RTA_CONFIG.languages[0];
const LIBRARY_SECTION_TYPES = ['smalllibrarytiles', 'librarybuttons'];
// Home section slots the app reads: homeSlots.SLOT_COUNT, read from its source so the two
// cannot drift (it mirrors the Jellyfin web client's MAX_SECTIONS).
const HOME_SLOT_COUNT = readHomeSlotCount();
// The Favorites tab's type order: `const FAVORITES` in the app's source, minus People, which
// has its own request and row.
const FAVORITE_TYPES = readFavoriteTypes();
// RTA_CAPTURE=1 also saves the failed tiles, focused, to out/rta-captures/ for review.
const CAPTURE = process.env.RTA_CAPTURE === '1';

function readHomeSlotCount() {
  const source = fs.readFileSync(
    new URL('../../../source/constants/homeSlots.bs', import.meta.url),
    'utf8',
  );
  const count = Number(/const SLOT_COUNT = (\d+)/.exec(source)?.[1]);
  if (!count) throw new Error('source/constants/homeSlots.bs declares no `const SLOT_COUNT = <n>`');
  return count;
}

let session;
let fixtureCtx;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  fixtureCtx = { session, libraries: await getLibraries(session) };
  await FAVORITES_FIXTURE.setup(fixtureCtx);
  // The favorites the app shows changed on the server.
  invalidateLaunch('the Favorites fixture set the favorites');
});

afterAll(async () => {
  if (fixtureCtx) await FAVORITES_FIXTURE.teardown(fixtureCtx);
});

async function freshApp() {
  await startFrom({
    key: 'home-built-in-layout',
    seed: async () => {
      // The demo's layout can change. Use the built-in layout for these cases.
      await seedHome(session, LOCALE, { userSettings: { uiHomeUseWebArrangement: 'false' } });
    },
    expectedServer: session.serverUrl,
    label: 'home-failure',
  });
  await settled(home);
  const layout = await readHomeLayout();
  if (
    !layout.includes('resume') ||
    !layout.includes('latestmedia') ||
    !layout.some((type) => LIBRARY_SECTION_TYPES.includes(type))
  )
    throw new Error(
      `the built-in Home layout did not apply (user.getDefaultHomeSections() in source/utils/session.bs); slots read: ${JSON.stringify(layout)}`,
    );
}

/** The Home section types the app holds in memory, one per slot. */
async function readHomeLayout() {
  const fields = Object.fromEntries(
    Array.from({ length: HOME_SLOT_COUNT }, (_, i) => [`s${i}`, `user.settings.homeSection${i}`]),
  );
  const found = await read(fields, { from: 'global' });
  return Object.keys(fields).map((name) => found[name]);
}

/** A row that has loaded real items: more than a lone placeholder. */
const hasItems = (row) => row !== undefined && row.items > 0 && row.firstType !== 'Loading';
const isFailedTile = (row) => row !== undefined && row.items === 1 && row.loadFailed;
/** A row showing only the loading spinner: its load is under way. */
const isSpinning = (row) =>
  row !== undefined && row.items === 1 && row.firstType === 'Loading' && !row.loadFailed;
const latestRows = (snap) => snap.rows.filter((r) => r.sectionId?.startsWith('latest_'));

/** Go to Favorites, set `rules`, and come back: the Home tab's first load runs with them. */
async function firstLoadWith(rules) {
  await home.selectTab('favorites');
  await failRequests(rules);
  await home.selectTab('home');
}

/**
 * Home has settled: no row is still showing a spinner. Every section has answered or failed, so
 * the rows have stopped being removed and inserted, and no failure was left spinning.
 */
const rowsSettled = (snap) => snap.rows.every((r) => r.firstType !== 'Loading' || r.loadFailed);

/**
 * Focus the row with `sectionId` and press OK on its failed tile, capturing it first if asked.
 *
 * Waits for Home to settle before choosing the row: until every section has answered, rows
 * above can still be removed (an empty section) and the index would point at the wrong row.
 */
async function pressOkOnFailedRow(sectionId, captureName, { causes, timeout } = {}) {
  const snap = await see(
    home.rows((s) => rowsSettled(s) && isFailedTile(home.row(s, sectionId))),
    {
      label: `Home settled with ${sectionId} showing its failed tile`,
    },
  );
  const index = snap.rows.findIndex((r) => r.sectionId === sectionId);
  expect(index).toBeGreaterThan(-1);
  await home.focusRow(index, sectionId);
  if (CAPTURE && captureName) await captureRawUI(captureName);
  return press(Key.Ok, {
    causes:
      causes ??
      home.rows(
        (s) => !isFailedTile(home.row(s, sectionId)),
        `${sectionId} left its failed tile after OK`,
      ),
    timeout,
  });
}

it('a section that fails on first load shows the failed tile, and OK loads it', async () => {
  await freshApp();
  await firstLoadWith([{ prefix: 'continue', kind: 'timeout', times: 1 }]);

  await see(
    home.rows((s) => isFailedTile(home.row(s, 'resume'))),
    {
      label: 'Continue Watching showed its failed tile',
    },
  );

  // The rule is spent, so this load reaches the server.
  await pressOkOnFailedRow('resume', 'homeRowFailedWide');
  await see(
    home.rows((s) => hasItems(home.row(s, 'resume'))),
    {
      label: 'Continue Watching loaded after OK',
    },
  );
});

it('a section that fails on a refresh keeps its items', async () => {
  await freshApp();
  const loaded = await see(
    home.rows((s) => hasItems(home.row(s, 'resume')) && s.results.resume?.status === 'ok'),
    { label: 'Continue Watching loaded' },
  );
  const before = { items: home.row(loaded, 'resume').items, count: loaded.results.resume.count };

  await failRequests([{ prefix: 'continue', kind: 'timeout', times: 1 }]);
  // Home refreshes every section on every return to it.
  await home.returnFromSearch();

  const after = await see(
    home.rows((s) => (s.results.resume?.count ?? 0) > before.count),
    {
      label: "Continue Watching's refresh finished",
    },
  );
  expect(after.results.resume.status).toBe('failed');
  expect(home.row(after, 'resume')?.items).toBe(before.items);
  expect(home.row(after, 'resume')?.loadFailed).toBe(false);
});

it('the libraries failing on first load show My Media failed, and OK builds Recently Added', async () => {
  await freshApp();
  await firstLoadWith([{ prefix: 'libraries', kind: 'timeout', times: 1 }]);

  const failed = await see(
    home.rows((s) => isFailedTile(home.row(s, 'library'))),
    {
      label: 'My Media showed its failed tile',
    },
  );
  expect(latestRows(failed)).toEqual([]);

  await pressOkOnFailedRow('library', 'homeRowFailedLibrary');
  await see(
    home.rows((s) => hasItems(home.row(s, 'library')) && latestRows(s).some((r) => hasItems(r))),
    { label: 'My Media and the Recently Added rows loaded after OK' },
  );
});

it('the libraries failing with no My Media row show one Recently Added row, and OK replaces it', async () => {
  await freshApp();
  // The layout is the app's built-in one (seeded in `freshApp()`), held in memory on the
  // user's settings. Blanking the library slots there reaches only this app run.
  const sections = await readHomeLayout();
  for (let i = 0; i < HOME_SLOT_COUNT; i++) {
    if (LIBRARY_SECTION_TYPES.includes(sections[i])) {
      await arrange(`user.settings.homeSection${i}`, 'none', { from: 'global' });
    }
  }

  await firstLoadWith([{ prefix: 'libraries', kind: 'timeout', times: 1 }]);
  const failed = await see(
    home.rows((s) => isFailedTile(home.row(s, 'latestStandIn'))),
    {
      label: 'the Recently Added stand-in showed its failed tile',
    },
  );
  expect(home.row(failed, 'library')).toBeUndefined();

  await pressOkOnFailedRow('latestStandIn', 'homeRowFailedStandIn');
  await see(
    home.rows(
      (s) => home.row(s, 'latestStandIn') === undefined && latestRows(s).some((r) => hasItems(r)),
    ),
    { label: 'the Recently Added rows replaced the stand-in after OK' },
  );
});

it('a Recently Added row that fails on first load shows the failed tile, not a spinner', async () => {
  await freshApp();
  // The first latest-media request the run sends is the first row's.
  await firstLoadWith([{ prefix: 'latestRow-', kind: 'http', status: 500, times: 1 }]);

  const snap = await see(
    home.rows((s) => rowsSettled(s) && latestRows(s).some(isFailedTile)),
    {
      label: 'Home settled with a Recently Added row showing its failed tile',
    },
  );
  expect(latestRows(snap).filter(isFailedTile)).toHaveLength(1);
});

async function recentlyAddedFixture() {
  const snap = await see(
    home.rows((s) => s.results.library !== undefined && rowsSettled(s)),
    {
      label: 'Home settled after the libraries answered',
    },
  );
  expect(snap.results.library.status, 'Recently Added fixture: libraries must load').toBe('ok');
  const populated = latestRows(snap).filter(hasItems);
  if (populated.length === 0)
    throw new Error('Recently Added fixture: no Home row has recent items');
  return { snap, populated };
}

const latestRequestPrefix = (sectionId) => sectionId.replace(/^latest_/i, 'latestRow-');

it('OK on a failed Recently Added row shows the spinner at once and loads it, even when the libraries fail again', async () => {
  await freshApp();
  const { populated } = await recentlyAddedFixture();
  const failedId = populated[0].sectionId;
  const prefix = latestRequestPrefix(failedId);
  await firstLoadWith([{ prefix, kind: 'http', status: 500, times: 1 }]);
  await see(
    home.rows((s) => rowsSettled(s) && isFailedTile(home.row(s, failedId))),
    {
      label: `Home settled with ${failedId} showing its failed tile`,
    },
  );

  // The libraries fail again, so only a direct retry can reload the row; its answer is held
  // for 3 s so the spinner is there to see. Before, the tile never changed.
  await failRequests([
    { prefix: 'libraries', kind: 'timeout', times: 1 },
    { prefix, kind: 'slow', ms: 3000, times: 1 },
  ]);
  await pressOkOnFailedRow(failedId, 'homeRowRetryingLatest', {
    causes: home.rows(
      (s) => isSpinning(home.row(s, failedId)),
      `${failedId} showed the spinner after OK`,
    ),
    timeout: 2500,
  });
  await see(
    home.rows((s) => hasItems(home.row(s, failedId))),
    {
      label: `${failedId} loaded after OK`,
    },
  );
});

it('OK on a failed Recently Added row while the rest are still loading spins it, then loads it when the run ends', async () => {
  await freshApp();
  const { snap: fixture, populated } = await recentlyAddedFixture();
  const failedId = populated[0].sectionId;
  const otherId =
    populated.find(
      (r) =>
        r.sectionId !== failedId && fixture.results[r.sectionId.toLowerCase()]?.status === 'ok',
    )?.sectionId ??
    Object.keys(fixture.results).find(
      (id) =>
        id.startsWith('latest_') &&
        id !== failedId.toLowerCase() &&
        fixture.results[id].status === 'ok',
    );
  if (!otherId) throw new Error('Recently Added fixture: no second section loaded successfully');
  const otherRow = (s) =>
    latestRows(s).find((r) => r.sectionId.toLowerCase() === otherId.toLowerCase());

  // Hold a different row so the run is still going when the failed row retries.
  await firstLoadWith([
    { prefix: latestRequestPrefix(failedId), kind: 'http', status: 500, times: 1 },
    { prefix: latestRequestPrefix(otherId), kind: 'slow', ms: 8000 },
  ]);
  const notLatestSettled = (s) =>
    s.rows
      .filter((r) => !r.sectionId?.startsWith('latest_'))
      .every((r) => r.firstType !== 'Loading' || r.loadFailed);
  const snap = await see(
    home.rows(
      (s) => notLatestSettled(s) && isFailedTile(home.row(s, failedId)) && isSpinning(otherRow(s)),
    ),
    { label: `${failedId} failed while ${otherId} is still loading` },
  );
  const index = snap.rows.findIndex((r) => r.sectionId === failedId);
  expect(index).toBeGreaterThan(-1);

  await home.focusRow(index, failedId);
  const spinning = await press(Key.Ok, {
    causes: home.rows(
      (s) => isSpinning(home.row(s, failedId)),
      `${failedId} showed the spinner after OK`,
    ),
    timeout: 2500,
  });
  // The run it waits on must still be going, or this is not the case under test.
  expect(isSpinning(otherRow(spinning))).toBe(true);

  // The held answer is already on its way; anything after it goes at full speed.
  await failRequests([]);
  await see(
    home.rows((s) => hasItems(home.row(s, failedId))),
    {
      label: `${failedId} loaded after the run ended`,
      timeout: 30000,
    },
  );
});

it('a Recently Added row still loading after Home paints is named in the readiness record, and clears at settle', async () => {
  await freshApp();
  const { populated } = await recentlyAddedFixture();
  const heldId = populated[populated.length - 1].sectionId;
  // Held well past paint, so Home is painted but not settled while this row's fill is open.
  await firstLoadWith([{ prefix: latestRequestPrefix(heldId), kind: 'slow', ms: 8000, times: 1 }]);
  const list = await home.listId();
  // eslint-disable-next-line jellyrock-rta/wait-justified -- the field is rtaReady, resolved by list id
  const record = (predicate) => fieldIs(`${list}.rtaReady`, predicate);
  const painted = await see(
    record((rec) => rec?.painted === true && rec?.settled === false),
    {
      label: 'Home painted with a fill still open',
    },
  );
  expect(painted).toBeDefined();
  const open = await read({ rec: `${list}.rtaReady` });
  expect(open.rec.open).toContain(heldId);

  await settled(home);
  const done = await read({ rec: `${list}.rtaReady` });
  expect(done.rec.settled).toBe(true);
  expect(done.rec.open).toEqual([]);
  await failRequests([]);
});

it('a Recently Added request held past the pipeline budget is named by the API queue snapshot', async () => {
  await freshApp();
  const { populated } = await recentlyAddedFixture();
  const heldId = populated[populated.length - 1].sectionId;
  const requestId = latestRequestPrefix(heldId);
  // Held past `timeouts.PIPELINE_RUN_MS`, so the pipeline gives up on it and asks the request
  // coordinator where it is.
  await firstLoadWith([{ prefix: requestId, kind: 'slow', ms: 25000, times: 1 }]);

  // Only the pipeline's drain writes a snapshot with this reason, so this proves that path.
  const asked = fieldIs('apiQueue.queueSnapshot', (snap) => snap?.reason === requestId, {
    from: 'global',
  });
  const snapshot = await see(asked, {
    label: 'the API queue snapshot the pipeline asked for',
    timeout: 30000,
  });
  expect(snapshot).toBeDefined();
  const slotOf = (snap) => snap.slots?.find((slot) => slot.requestid === requestId);
  expect(slotOf(snapshot)?.state).toBe('held');

  // The harness's own round trip over ODC.
  const fromHarness = await readQueueSnapshot({ timeoutMs: 2000 });
  expect(slotOf(fromHarness)?.state).toBe('held');

  await settled(home);
  await failRequests([]);
});

/**
 * The type of the row the Favorites cases assert on: the first type, in the Favorites tab's
 * order, that the user has a favorite of. The favorites are the fixed set `FAVORITES_FIXTURE`
 * sets in `beforeAll` and puts back in `afterAll`; a killed run leaves them set (the demo's
 * hourly reset clears them there). Thrown, not skipped, when there is none, as on a server
 * with neither a movies nor a TV library: a case that loads nothing would pass on the very
 * blank tab it exists to catch.
 */
async function favoriteRowType() {
  const have = await favoriteItemTypes(session, FAVORITE_TYPES.join(','));
  const type = FAVORITE_TYPES.find((t) => have.includes(t));
  if (!type)
    throw new Error(
      `the server user has no favorite of a type the Favorites tab shows (${RTA_CONFIG.server.url})`,
    );
  return type;
}

it('Favorites: the items load failing on first load shows one Favorites row, and OK loads it', async () => {
  const favType = await favoriteRowType();
  await freshApp();
  // The Favorites tab's first load runs when the tab is selected, so the rule is set before.
  await failRequests([{ prefix: 'favorites', kind: 'timeout', times: 1 }]);
  await home.selectTab('favorites');

  const failed = await see(
    home.rows((s) => rowsSettled(s) && isFailedTile(home.row(s, 'favoritesStandIn'))),
    { label: 'Favorites settled with the stand-in showing its failed tile' },
  );
  // No type's row is left over: at most People, which has its own request.
  expect(failed.rows.map((r) => r.sectionId).filter((id) => id !== 'Person')).toEqual([
    'favoritesStandIn',
  ]);

  await pressOkOnFailedRow('favoritesStandIn', 'favoritesFailedStandIn');
  await see(
    home.rows(
      (s) => home.row(s, 'favoritesStandIn') === undefined && hasItems(home.row(s, favType)),
    ),
    { label: `the ${favType} row replaced the stand-in after OK` },
  );
});

it('Favorites: People failing alone shows its failed tile while the other rows load', async () => {
  const favType = await favoriteRowType();
  await freshApp();
  await failRequests([{ prefix: 'favoritePeople', kind: 'timeout', times: 1 }]);
  await home.selectTab('favorites');

  await see(
    home.rows(
      (s) =>
        rowsSettled(s) &&
        isFailedTile(home.row(s, 'Person')) &&
        hasItems(home.row(s, favType)) &&
        s.results.favoritePeople?.status === 'failed',
    ),
    { label: `People showed its failed tile and ${favType} loaded` },
  );

  await pressOkOnFailedRow('Person', 'favoritesFailedPeople');
  const after = await see(
    home.rows((s) => (s.results.favoritePeople?.count ?? 0) > 1),
    {
      label: "People's retry finished",
    },
  );
  expect(after.results.favoritePeople.status).toBe('ok');
  // An answered People load fills the row or, with no favorite people, removes it.
  const people = home.row(after, 'Person');
  expect(people === undefined || hasItems(people)).toBe(true);
});

it('Favorites: OK on People while the items load is still running does not send it again', async () => {
  const favType = await favoriteRowType();
  await freshApp();
  // People fails at once; the items load is held for 11 s, so it is still running at OK, a
  // little under the 12 s its caller waits for a default-limit answer (timeouts.API_WAIT_MS). `times:
  // 2` holds a second items request too, so one sent by the retry shows as a second held answer.
  await failRequests([
    { prefix: 'favoritePeople', kind: 'http', status: 500, times: 1 },
    { prefix: 'favorites', kind: 'slow', ms: 11000, times: 2 },
  ]);
  await home.selectTab('favorites');

  const snap = await see(
    home.rows((s) => isFailedTile(home.row(s, 'Person')) && isSpinning(home.row(s, favType))),
    { label: 'People failed while the items load is still running' },
  );
  const index = snap.rows.findIndex((r) => r.sectionId === 'Person');
  expect(index).toBeGreaterThan(-1);
  await home.focusRow(index, 'Person');
  await press(Key.Ok, {
    causes: home.rows(
      (s) => !isFailedTile(home.row(s, 'Person')),
      'People left its failed tile after OK',
    ),
  });

  await see(
    home.rows((s) => (s.results.favoritePeople?.count ?? 0) > 1),
    {
      label: "People's retry finished",
    },
  );
  // Before, OK restarted the items load as well: stopping its Task left the first request on
  // its pool slot, and a second one went out beside it. 0 would mean the first had already
  // answered, so the case under test was not reached.
  const { held } = await read({ held: 'rtaHeldRequests' }, { from: 'global' });
  expect(held).toBe(1);

  // The held answer is already on its way; anything after it goes at full speed.
  await failRequests([]);
  const after = await see(
    home.rows((s) => hasItems(home.row(s, favType))),
    {
      label: `the ${favType} row loaded from the first items request`,
    },
  );
  expect(after.results.favorites.count).toBe(1);
  // The items answer lands while focus is below rows it removes, and Home must still read as ready.
  await home.settled();
});

it('Favorites: the items load failing on a refresh keeps the rows', async () => {
  const favType = await favoriteRowType();
  await freshApp();
  await home.selectTab('favorites');
  const loaded = await see(
    home.rows((s) => hasItems(home.row(s, favType)) && s.results.favorites?.status === 'ok'),
    { label: 'Favorites loaded' },
  );
  const before = { rows: loaded.rows, count: loaded.results.favorites.count };

  await failRequests([{ prefix: 'favorites', kind: 'timeout', times: 1 }]);
  // Home reloads the selected tab on every return to it.
  await home.returnFromSearch();

  const after = await see(
    home.rows((s) => (s.results.favorites?.count ?? 0) > before.count),
    {
      label: "Favorites' refresh finished",
    },
  );
  expect(after.results.favorites.status).toBe('failed');
  expect(after.rows).toEqual(before.rows);
});

it('Favorites: an account with no favorites reads as ready, once its rows are gone', async () => {
  await freshApp();
  // The Favorites tab's first load runs when the tab is selected, so the rules are set before.
  await failRequests([
    { prefix: 'favorites', kind: 'empty' },
    { prefix: 'favoritePeople', kind: 'empty' },
  ]);
  await home.selectTab('favorites');
  await see(
    home.rows(
      (s) =>
        s.rows.length === 0 &&
        s.results.favorites?.status === 'ok' &&
        s.results.favoritePeople?.status === 'ok',
    ),
    { label: 'the Favorites tab empty, both loads answered' },
  );

  // Taken after the rows are gone: the shape a reused start or a return to Home takes. Taken
  // sooner it would pass on the skeleton rows.
  await home.settled();
});
