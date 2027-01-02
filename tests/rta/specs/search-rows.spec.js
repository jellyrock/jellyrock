/**
 * A short search keeps a row for every type the server has a match for.
 *
 * SearchTask once read the whole library in one /Items request limited to 100, shared by
 * every type, and the server filled it with whatever it listed first: on a large library a
 * one-letter search came back as 99 episodes and 1 movie, so the Movies and Shows rows
 * vanished. Each library type now has a read of its own (`searchOutcome.LIBRARY_TYPES`).
 *
 * Both checks only mean something on a server where one type has more matches than a read's
 * limit. CI's test server has one, so the second check must run there. On a smaller library the
 * first passes without proving much and the second skips.
 *
 * The number beside the search box is how many items the rows hold, with a + when a read stopped
 * at its limit and the server may have more.
 *
 * A recording comes back as a Movie or Episode and moves to the Recordings row, so a server
 * whose only matches of one of those types are recordings would fail here wrongly.
 */
import { beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { readSearchReadLimit } from '../lib/fixture-contract.js';
import { authenticate, getJson, tokenHeader } from '../lib/jellyfin.js';
import { seedHome, assertSeedTookEffect } from '../lib/seed.js';
import { hardRelaunch } from '../lib/driver.js';
import { home, search } from '../lib/screens/index.js';

const LOCALE = RTA_CONFIG.languages[0];
const QUERY = RTA_CONFIG.searchQuery;
// The row each library type lands in (SearchRow's labels, en_US).
const ROWS = {
  Movie: 'Movies',
  Series: 'Shows',
  Episode: 'Episodes',
  Playlist: 'Playlists',
  MusicAlbum: 'Albums',
  Audio: 'Songs',
  Video: 'Videos',
  MusicVideo: 'Music Videos',
  LiveTvChannel: 'Channels',
  PhotoAlbum: 'Photo Albums',
  Photo: 'Photos',
  BoxSet: 'Collections',
};

// The most items one read asks for, so the most one row shows: SearchTask's SEARCH_READ_LIMIT.
const READ_LIMIT = readSearchReadLimit();

let session;
// How many items of each row's type match the query, asked of the server before the app is
// driven: the ground truth both checks compare the screen with.
const matchCounts = {};
let searched;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  const headers = tokenHeader(session.token);
  for (const [type, row] of Object.entries(ROWS)) {
    // `limit=0` for the true total: with a search term, Jellyfin counts at most three matches for
    // each item the limit allows, so a small limit gives a count that only looks like the total.
    const r = await getJson(
      `${session.serverUrl}/Items?userId=${session.userId}&recursive=true&includeItemTypes=${type}` +
        `&searchTerm=${encodeURIComponent(QUERY)}&limit=0&enableTotalRecordCount=true`,
      headers,
    );
    matchCounts[row] = r.TotalRecordCount ?? 0;
  }
});

/** Searches once and reads every row's title and item count in one batch; both tests share it. */
function searchedRows() {
  searched ??= (async () => {
    const expectedServer = await seedHome(session, LOCALE);
    await hardRelaunch({ reason: 'seed' });
    await assertSeedTookEffect(expectedServer, 'search-rows');
    await search.openKeyboard();
    await search.typeQuery(QUERY);
    const rows = await search.waitResults({
      label: `search results for "${QUERY}"`,
      timeout: 30000,
    });
    return readRows(rows);
  })();
  return searched;
}

/** Each of the `rows` rows' title and item count. */
async function readRows(rows) {
  const itemCounts = {};
  for (const { title, count } of await search.rows(rows)) itemCounts[title] = count;
  return itemCounts;
}

const total = (itemCounts) => Object.values(itemCounts).reduce((sum, count) => sum + count, 0);

it('keeps a row for every type with a match', async () => {
  const expectedRows = Object.keys(matchCounts).filter((row) => matchCounts[row] > 0);
  expect(expectedRows.length, `the server has matches for "${QUERY}"`).toBeGreaterThan(0);

  const titles = Object.keys(await searchedRows());
  for (const row of expectedRows) expect(titles, `a "${row}" row`).toContain(row);
});

it('fills a row to the read limit when its type has more matches', async (testCtx) => {
  const fullRows = Object.keys(matchCounts).filter((row) => matchCounts[row] > READ_LIMIT);
  if (fullRows.length === 0)
    testCtx.skip(`no type has more than ${READ_LIMIT} matches for "${QUERY}"`);

  const itemCounts = await searchedRows();
  for (const row of fullRows) {
    expect(Object.keys(itemCounts), `a "${row}" row`).toContain(row);
    expect(itemCounts[row], `"${row}" holds ${READ_LIMIT} of ${matchCounts[row]} matches`).toBe(
      READ_LIMIT,
    );
  }
});

it('counts the results beside the search box, with a + when the server may have more', async (testCtx) => {
  if (!Object.values(matchCounts).some((count) => count > READ_LIMIT))
    testCtx.skip(`no type has more than ${READ_LIMIT} matches for "${QUERY}"`);
  const itemCounts = await searchedRows();
  expect(await search.resultCount()).toBe(`${total(itemCounts)}+ results`);
});

it('counts every result when the rows hold them all', async () => {
  const query = RTA_CONFIG.sparseHintsQuery;
  await home.arrive({ session, locale: LOCALE, label: 'search-rows count' });
  await search.openKeyboard();
  await search.typeQuery(query);
  const itemCounts = await readRows(
    await search.waitResults({ label: `search results for "${query}"` }),
  );
  const found = total(itemCounts);
  expect(found, `more than one result for "${query}", so the count is a plural`).toBeGreaterThan(1);
  for (const [row, count] of Object.entries(itemCounts))
    expect(count, `the "${row}" row is not full`).toBeLessThan(READ_LIMIT);
  expect(await search.resultCount()).toBe(`${found} results`);
});
