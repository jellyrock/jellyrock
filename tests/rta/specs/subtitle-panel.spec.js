/**
 * The subtitle panel with results, on a film that has subtitle files and built-in tracks:
 *
 *  - both sections of "On this item" take focus and scroll, and Down and Up cross between them;
 *  - a regional language picked in the language list is the one searched;
 *  - Perfect Matches Only filters the results in hand, keeps a failed search's message, and
 *    draws nothing while a search is running.
 *
 * FIXTURE-GATED: it needs a user who may search subtitles, a movie with both kinds of subtitle,
 * and more results than the list shows, some of them hash matches. The RTA test server has all
 * three. The public demo has none, so every case skips there.
 */
import { beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import {
  authenticate,
  getJson,
  getLibraries,
  libraryIdFor,
  manageSubtitlesOffered,
  movieWithBothSubtitles,
  searchSubtitles,
  tokenHeader,
} from '../lib/jellyfin.js';
import { home, subtitlePanel } from '../lib/screens/index.js';
import { Key, press, read, see, type } from '../lib/verbs.js';
import { failRequests } from '../lib/failRequests.js';

const LOCALE = RTA_CONFIG.languages[0];
const SEARCH_FAILED = "Couldn't search for subtitles. Press Search to try again.";
const STEP = { timeout: 5000 };
const REGIONAL_LANGUAGE = 'pt-br';

let ctx;
let film;
let results = [];
let matches = 0;
let regional;
let unmet;

beforeAll(async () => {
  const session = await authenticate(RTA_CONFIG.server);
  const libraries = await getLibraries(session);
  ctx = { session, libraries };
  if (!(await manageSubtitlesOffered(session))) {
    unmet = 'user cannot manage subtitles, or the server has no subtitle provider plugin';
    return;
  }
  film = await movieWithBothSubtitles(session, libraryIdFor(libraries, 'movies'));
  if (!film) {
    unmet = 'no movie has both subtitle files and built-in subtitle tracks';
    return;
  }
  results = await searchSubtitles(session, film.id);
  matches = results.filter((r) => r.IsHashMatch === true).length;
  const cultures = await getJson(
    `${session.serverUrl}/Localization/Cultures`,
    tokenHeader(session.token),
  );
  regional = cultures.find((c) => c.TwoLetterISOLanguageName?.toLowerCase() === REGIONAL_LANGUAGE);
});

async function openPanel(testCtx) {
  if (unmet) testCtx.skip(unmet);
  await home.arrive({ session: ctx.session, locale: LOCALE, label: 'subtitle-panel' });
  await subtitlePanel.arriveWithResults(ctx);
  await see(subtitlePanel.results.count(results.length), {
    ...STEP,
    label: 'every result the server found',
  });
  await see(subtitlePanel.searchButton, STEP);
}

/** Opens the panel where Perfect Matches Only is offered, and moves focus onto it. */
async function openAtPerfectMatches(testCtx) {
  await openPanel(testCtx);
  const { resultRows } = await subtitlePanel.sections();
  if (results.length <= resultRows || matches === 0 || matches === results.length)
    testCtx.skip(`${results.length} results with ${matches} hash matches offer no filter`);
  await press(Key.Right, { ...STEP, causes: subtitlePanel.perfectButton });
}

it('both sections take focus and scroll, and Down and Up cross between them', async (testCtx) => {
  await openPanel(testCtx);
  const { files, fileRows, tracks, trackRows } = await subtitlePanel.sections();
  expect(files, 'every subtitle file is listed').toBe(film.external);
  expect(tracks, 'every built-in track is listed').toBe(film.embedded);
  if (files <= fileRows || tracks <= trackRows)
    testCtx.skip(`${files} files and ${tracks} tracks fit without scrolling`);

  await press(Key.Down, { ...STEP, causes: subtitlePanel.results.focused });
  await press(Key.Right, { ...STEP, causes: subtitlePanel.files.focused });
  for (let row = 1; row < files; row++)
    await press(Key.Down, { ...STEP, causes: subtitlePanel.files.at(row) });
  await press(Key.Down, { ...STEP, causes: subtitlePanel.tracks.focused });
  await press(Key.Up, { ...STEP, causes: subtitlePanel.files.focused });
  await press(Key.Down, { ...STEP, causes: subtitlePanel.tracks.focused });
  for (let row = 1; row < tracks; row++)
    await press(Key.Down, { ...STEP, causes: subtitlePanel.tracks.at(row) });
  await press(Key.Left, { ...STEP, causes: subtitlePanel.results.focused });
});

it('a regional language picked by typing is the one searched, and its results show', async (testCtx) => {
  if (unmet) testCtx.skip(unmet);
  if (!regional) testCtx.skip(`the server lists no "${REGIONAL_LANGUAGE}" language`);
  await home.arrive({ session: ctx.session, locale: LOCALE, label: 'subtitle-panel' });
  await subtitlePanel.arriveAtLanguages(ctx);
  await type('brazil', {
    into: subtitlePanel.languages.keyboard,
    shows: subtitlePanel.languages.typed,
    timeout: 10000,
  });
  await see(subtitlePanel.languages.count(1), { ...STEP, label: 'one language left' });
  await subtitlePanel.languages.walkToList();
  await press(Key.Ok, {
    ...STEP,
    causes: subtitlePanel.language(regional.DisplayName),
    label: 'the language picked',
  });
  await see(subtitlePanel.searchButton, STEP);
  // A provider names each result by the code it was asked for.
  await see(subtitlePanel.results.language(regional.TwoLetterISOLanguageName), {
    timeout: 20000,
    label: 'results in the language picked',
  });
  expect((await read({ open: '#languageOverlay.visible' })).open, 'the list closed').toBe(false);
});

it('Perfect Matches Only lists the hash matches, and off lists every result again', async (testCtx) => {
  await openAtPerfectMatches(testCtx);
  await press(Key.Ok, { ...STEP, causes: subtitlePanel.results.count(matches) });
  await press(Key.Ok, { ...STEP, causes: subtitlePanel.results.count(results.length) });
});

it('Perfect Matches Only turned off after a failed search still says the search failed', async (testCtx) => {
  await openAtPerfectMatches(testCtx);
  await press(Key.Ok, { ...STEP, causes: subtitlePanel.results.count(matches) });
  await press(Key.Left, { ...STEP, causes: subtitlePanel.searchButton });
  await failRequests([{ prefix: 'subtitleSearch', kind: 'http', status: 500 }]);
  await press(Key.Ok, {
    causes: subtitlePanel.status(SEARCH_FAILED),
    timeout: 20000,
    label: 'the failed search message',
  });
  await press(Key.Right, { ...STEP, causes: subtitlePanel.perfectButton });
  await press(Key.Ok, { ...STEP, causes: subtitlePanel.perfectOnly(false) });
  await see(subtitlePanel.status(SEARCH_FAILED), { for: 1000, label: 'still the failed message' });
  expect(await subtitlePanel.lines()).toEqual({ statusShown: true, resultsShown: false });
});

it('Perfect Matches Only turned on during a search draws nothing until the answer, filtered', async (testCtx) => {
  await openAtPerfectMatches(testCtx);
  await press(Key.Left, { ...STEP, causes: subtitlePanel.searchButton });
  await failRequests([{ prefix: 'subtitleSearch', kind: 'slow', ms: 6000, times: 1 }]);
  await press(Key.Ok, { ...STEP, causes: subtitlePanel.searching });
  await press(Key.Right, { ...STEP, causes: subtitlePanel.perfectButton });
  await press(Key.Ok, { ...STEP, causes: subtitlePanel.perfectOnly(true) });
  await see(subtitlePanel.results.shown(false), { for: 1000, label: 'no rows from before' });
  await see(subtitlePanel.results.count(matches), {
    timeout: 20000,
    label: 'only the hash matches of the answer',
  });
});
