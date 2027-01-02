/**
 * The screen registry: the single source of truth for both the functional tests
 * (tests/rta/specs) and the store screenshot orchestrator
 * (scripts/capture-screenshots.js).
 *
 * Each screen declares:
 *  - state: 'home' (logged in), or one of `SIGN_IN_SEEDS` in `lib/seed.js` (signed out): the
 *           seed-to-land state reached by registry seed + relaunch.
 *  - nav:   optional async (ctx) => {} driving keypresses from the landed state.
 *           Its internal waitFor gates are the "loaded" assertion.
 *  - assert: optional async (ctx) => {} for seed-to-land screens with no nav,
 *           or to add explicit checks. Throwing = failure (don't wrap in expect).
 *  - setup / teardown: optional async (ctx) => {} that set server state the screen
 *           draws (FAVORITES_FIXTURE and RESUME_FIXTURE below). Both consumers run `setup` after the
 *           requirement check and before seeding, and `teardown` after the rest of the
 *           screen even when it fails (`withScreenState()`), so a failed nav still puts the
 *           state back. A killed run does not: on the demo, the hourly reset does.
 *  - viewer: optional rights, fields of Jellyfin's user policy. The screen is then drawn as an
 *           account made for it, which sees what the consumer's own account sees plus those
 *           rights, and is switched off after the screen and replaced by the next one, so no right is
 *           left on a shared account. Its Home also lists libraries that account hides.
 *  - viewerOptional: true beside `viewer` for a screen that is also worth drawing without it.
 *           Where no account can be made, the screen is drawn as the consumer's own account
 *           in place of being skipped. `DELETE_RIGHT` below is both fields for the Delete button.
 *  - asAdmin: true for a screen only an administrator can open. It is drawn as the tests' own
 *           administrator (`ctx.admin`), and `ctx.shownTo` is the consumer's own session, so the
 *           screen shows only what that account sees. It gives no account a right, so use it
 *           where no `viewer` right opens the screen.
 *  - capture: screenshot metadata, consumed only by the store orchestrator /
 *           the RTA_CAPTURE flag:
 *      - eligible: include in screenshot capture (website gallery + RTA_CAPTURE).
 *      - store: ALSO part of the curated Roku-store / homepage set. The Roku store
 *           caps a listing at 6 screenshots, so this set is frozen at exactly those
 *           6. `screenshots-store.js` bundles only these. The website's gallery page
 *           renders every `eligible` screen; its homepage keeps its own list. New
 *           screens are `eligible` (gallery) but not `store`.
 *      - group: the gallery section the screen sits in, an id from `GROUPS` below. A screen's
 *           place inside its group is its place in `SCREENS`.
 *      - caption: the gallery's label and the images' alt text; it reads on its own.
 *           Every `eligible` screen needs both.
 *      - backdrop: inject a film frame behind the OSD (store only): `true` for the hero at its
 *           seek position, `{ film, seconds }`, or `{ need, seconds }` for the film with the most
 *           of what `need` names (`lib/detail-content.js`), or `{ find }` for a function that takes
 *           the session and answers `{ id, seconds }`.
 *      - spinner: true for a screen whose picture is of the loading spinner. Any other is taken
 *           again when one is up.
 *      - scope: 'shared' => language-agnostic; captured once, copied to all locales
 */
import { odc } from 'roku-test-automation';
import {
  waitFor,
  hasChildren,
  getActiveVal,
  getActiveVals,
  getGlobalVal,
  getVal,
  getVals,
  homeListId,
  homeRow,
  readHomeRows,
} from './lib/steps.js';
import { diagnosedError, FAILURE_KINDS } from './lib/diagnostics.js';
import {
  channelIds,
  favoriteIds,
  findEpisodeWithSegment,
  findMovie,
  firstVideoFolder,
  getUserData,
  postJson,
  restoreUserData,
  favoritesFixtureIds,
  deleteRequest,
  genreItemNames,
  getJson,
  getLibraries,
  libraryIdFor,
  secondsToTicks,
  setExactFavorites,
  setPlaybackPosition,
  libraryHasNetworks,
  listedIds,
  setFavorite,
  manageSubtitlesOffered,
  movieWithBothSubtitles,
  recentSearchTerms,
  scopesCollections,
  searchSubtitles,
  tokenHeader,
  trickplayAvailable,
  quickConnectEnabled,
} from './lib/jellyfin.js';
import {
  episodeWithNext,
  filmInCollection,
  filmWith,
  hasTrailer,
  playerListProblem,
  overviewOf,
  CHANNEL_PROGRAMS_LIMIT,
  programsFound,
  ROW_LISTS,
  SIMILAR_LIMIT,
  TRACK_LISTS,
  namedAudioTracks,
} from './lib/detail-content.js';
import {
  allowRecording,
  barProblem,
  channels,
  itemOf,
  newRecording,
  programsOn,
  recordingsInProgress,
  seriesOnNow,
  seriesToRecord,
  seriesToWatch,
  stoppingChannel,
  voiceMatches,
} from './lib/live-tv.js';
import {
  readGuideSoonSeconds,
  readSearchReadLimit,
  resolveProgramsQuery,
} from './lib/fixture-contract.js';
import { albumToPlay, backdropOwner, lyricsOf, songWithLyrics } from './lib/music.js';
import { albumWithMostPhotos, photoFacts, photosOf, photoWithCamera } from './lib/photos.js';
import { homeProgressBars } from './lib/progress-bars.js';
import { toSeconds } from './lib/screens/playback.js';
import {
  homeVideoFacts,
  homeVideoToOpen,
  musicVideoFacts,
  musicVideoToOpen,
} from './lib/video-pages.js';
import { canMakeViewer, NEEDS_ADMIN, newViewerLike, retireViewer } from './lib/viewer.js';
import { readUserSelect } from './lib/user-select.js';
import { RTA_CONFIG } from './config.js';
import { PICTURED_SERVERS } from './lib/seed.js';
import {
  focusHomeLibraryTile,
  navHomeVideoFolder,
  navLibrary,
  navLibraryGrid,
  navMovieDetails,
  navOsd,
  navTrickplay,
  navSettings,
  navTvGuide,
  navGuideProgram,
  navGuideFavorites,
  navGuideVoiceSearch,
  navChannelPage,
  navLivePlayer,
  navLiveChangeChannel,
  navLiveBehind,
  navLiveChannelStopped,
  navProgramPage,
  navRecordingPage,
  navHomeRow,
  navSearchPrograms,
  navTvLibrary,
  navMusicLibrary,
  navPlaylistsLibrary,
  navSeriesDetails,
  navMusicDetail,
  navAlbumDetails,
  navPhotoAlbum,
  navPhotoPage,
  navPhotoViewer,
  navMusicVideoPage,
  navHomeVideoPage,
  navPlaylistDetails,
  navPersonDetails,
  navDeleteQuestion,
  navSeasonDetails,
  navEpisodeDetails,
  navAudioDetails,
  navSongLyrics,
  navSearch,
  navSearchTyping,
  navSearchRecent,
  navHomeReturnBare,
  navHomeReturnAfterDetails,
  navSearchReturn,
  navCellSweepHome,
  navCellSweepGrid,
  navCellSweepExtras,
  navCellSweepSearch,
  navGridScroll,
  navSubtitleDeleteQuestion,
  navSubtitleLanguageList,
  navSubtitleResults,
  navCollectionDetails,
  navEpisodesRow,
  navFilmRow,
  navFullOverview,
  navItemCollectionsRow,
  navMoreLikeThisRow,
  navSeasonsRow,
  navTrackMenu,
  navTrailerButton,
  navHomeGearMenu,
  navLibraryGearMenu,
  navLibraryChipMenu,
  navHomeFavorites,
  navLibraryFavorites,
  navOsdGearMenu,
  navNextEpisodeButton,
  navNothingToPlay,
  navPlaybackError,
  navPlaybackErrorDetails,
  navPlaybackInfo,
  navPlayerList,
  navSkipIntro,
  navSlowStart,
  navStillWatching,
  navMusicRepeat,
  navMusicScreensaver,
  navMusicSeek,
  navNowPlaying,
  NEXT_EPISODE_SHOT_SECONDS,
  navCellSweepFavorites,
} from './lib/nav.js';
import {
  FAILED_SEARCH_QUERY,
  navSearchClearQuestion,
  navSearchFailed,
  navSearchNoResults,
  navSearchRemoveQuestion,
  NOTHING_FOUND_QUERY,
} from './lib/nav-search.js';
import {
  navQuickConnect,
  navServerDelete,
  navSignIn,
  navUserMenu,
  navUserSelectEmpty,
} from './lib/nav-sign-in.js';

/**
 * User-select screen is ready once the row has users, both buttons are drawn and the
 * splashscreen backdrop, when the app set one, has loaded (`lib/user-select.js`).
 */
async function assertUserSelect() {
  await waitFor('userSelect()', (s) => s?.ready === true, {
    read: readUserSelect,
    label: 'user-select screen painted',
    timeout: 20000,
    interval: 500, // each read walks the whole scene for the tiles
  });
}

/** Wait until the details screen draws its Resume button (`#resumeButton`). */
async function waitResumeButton() {
  // `ItemDetails.manageResumeButton` builds it on content load and clears its `isLoading` once
  // the resume position is known; only a user-data refresh sets it again, so `false` holds.
  // Read against the app source 2026-12-01.
  await waitFor('#resumeButton.isLoading', (v) => v === false, {
    label: 'details Resume button drawn',
    timeout: 15000,
    read: getActiveVal,
  });
}

/**
 * `movieDetails`: the Resume button, the state `RESUME_FIXTURE` set up. Skipped without the
 * hero, which the fixture does not touch either.
 */
async function assertResumeButton(ctx) {
  if (!ctx?.heroId) return;
  await waitResumeButton();
}

/**
 * The Delete button, when the screen is drawn as an account made for it, which may delete.
 * Focus stays where the nav left it.
 */
async function assertDeleteButton(ctx) {
  if (!ctx?.viewer) return;
  await waitFor('#deleteButton.id', (id) => id === 'deleteButton', {
    label: 'details Delete button drawn',
    timeout: 15000,
    read: getActiveVal,
  });
}

/** The Play Trailer button, when the server has a trailer of the hero's own. */
async function assertTrailerButton(ctx) {
  if (!ctx?.heroId || !(await hasTrailer(ctx.session, ctx.heroId))) return;
  await waitFor('#trailerButton.id', (id) => id === 'trailerButton', {
    label: 'details Play Trailer button drawn',
    timeout: 15000,
    read: getActiveVal,
  });
}

/** `movieDetails`: the Resume button, and the Play Trailer and Delete buttons too. */
async function assertMovieDetails(ctx) {
  await assertResumeButton(ctx);
  await assertTrailerButton(ctx);
  await assertDeleteButton(ctx);
}

/**
 * The numbered episodes of the show `navSeriesDetails` opens: the first series by `SortName`
 * in the TV library. Specials are left out. Empty when there is no such library or show.
 */
async function firstShowEpisodes(ctx) {
  const libraryId = libraryIdFor(ctx.libraries, 'tvshows');
  if (!libraryId) return [];
  const { serverUrl, userId, token } = ctx.session;
  const items = async (path) =>
    (await getJson(`${serverUrl}${path}`, tokenHeader(token))).Items ?? [];
  const [show] = await items(
    `/Items?userId=${userId}&parentId=${libraryId}&includeItemTypes=Series` +
      '&recursive=true&sortBy=SortName&limit=1',
  );
  if (!show) return [];
  const episodes = await items(`/Shows/${show.Id}/Episodes?userId=${userId}`);
  return episodes.filter((e) => e.ParentIndexNumber > 0 && e.IndexNumber > 0);
}

/**
 * The `setup` of the show, season and episode pages: the show's first episode is watched, so
 * the pages show a viewing history (the tick, and Resume on the show). It writes only to an
 * account made for the screen, never to a shared one, so there is no `teardown`: the account
 * is switched off after the screen.
 */
async function markFirstEpisodeWatched(ctx) {
  if (!ctx?.viewer) return;
  const [first] = await firstShowEpisodes(ctx);
  if (!first) return;
  await setPlaybackPosition(ctx.session, first.Id, 0, {
    played: true,
    playCount: 1,
    lastPlayedDate: new Date().toISOString(),
  });
}

/**
 * `seriesDetails`: the Delete button, and the Resume button when the account made for it has a
 * next episode to resume.
 */
async function assertSeriesDetails(ctx) {
  if (ctx?.viewer && (await firstShowEpisodes(ctx)).length > 1) await waitResumeButton();
  await assertDeleteButton(ctx);
}

/**
 * Spread into each entry whose page shows Delete: the screen is drawn as an account that may
 * delete, and as the usual account where none can be made.
 */
const DELETE_RIGHT = { viewer: { EnableContentDeletion: true }, viewerOptional: true };

/** The server picker lists the saved servers its seed wrote, by name and without their scheme. */
async function assertServersListed() {
  await waitFor('#serverPicker.content.getChildCount()', hasChildren, {
    label: 'server-select server picker',
    timeout: 20000,
  });
  const count = await getActiveVal('#serverPicker.content.getChildCount()');
  const rows = await getActiveVals(
    Array.from({ length: count }, (_, i) => [
      `#serverPicker.content.${i}.name`,
      `#serverPicker.content.${i}.originalUrl`,
    ]).flat(),
  );
  // Servers the network search found may come first, so these are looked for, not counted.
  for (const { serverName, serverUrl } of PICTURED_SERVERS) {
    const at = rows.indexOf(serverName);
    const address = serverUrl.replace(/^https?:\/\//, '');
    if (at < 0 || rows[at + 1] !== address) {
      throw await diagnosedError(`the server picker does not list ${serverName} at ${address}`, {
        kind: FAILURE_KINDS.WAIT_FOR_TIMEOUT,
        observed: { count },
      });
    }
  }
  return PICTURED_SERVERS.length;
}

/** The server picker says the saved server did not answer. */
async function assertServerUnreachable() {
  await waitFor('errorMessage', (text) => text?.startsWith("Couldn't reach the server"), {
    label: 'the text about the server that did not answer',
    timeout: 30000,
    read: getActiveVal,
  });
  return assertServersListed();
}

// locale/custom/en_US.json LabelChangeUser, LabelChangeServer and ButtonSignOut.
const USER_MENU = ['Change user', 'Change server', 'Sign out'];

/** The user menu lists its three actions. */
async function assertUserMenu() {
  const rows = await getVals([0, 1, 2].map((i) => `#overhang.#userDropdown.#menuItems.${i}.text`));
  if (JSON.stringify(rows) !== JSON.stringify(USER_MENU)) {
    throw await diagnosedError('the user menu does not list its three actions', {
      kind: FAILURE_KINDS.WAIT_FOR_TIMEOUT,
      observed: { rows },
    });
  }
  return rows.length;
}

/**
 * Assert every genre row holds ITS OWN genre's items.
 *
 * `LoadItemsTask2` builds a Genres view in two passes: the row and its title come
 * from the library query, in the server's sort order, while the sampled items come
 * from a pipelined per-genre fetch that completes OUT of order and is written back
 * by slot index. Cross those indices and one genre's items land on another genre's
 * row, with nothing visibly wrong: every row is still present, still titled, still
 * in order. Only the pairing is broken, so only the pairing can catch it.
 *
 * Subset, not set-equality: the app samples at most 6 items with `SortBy=Random`, so
 * a large genre legitimately shows a random handful, and an item filed under two
 * genres legitimately appears under both. What must never happen is a row showing an
 * item the server does not file under that row's genre.
 *
 * Throws when it verified nothing, so a fixture that stops producing genre rows (or
 * a keyPath that silently reads `undefined`) fails loudly rather than passing empty.
 *
 * Reads via `getActiveVal`, not `getVal`: `#genreList` recurs on every `BaseGridView`, so a
 * recursive scene-root lookup can resolve to the wrong grid the moment anything navigates
 * twice. Today's spec relaunches before every screen so only one exists, a property of
 * the harness, not of the app. Anchoring to the active routed view also fails the right
 * way: an
 * unresolvable node reads `undefined` and trips the guard below, where the scene-root
 * form would quietly assert against the wrong screen.
 */
async function assertGenreRowsOwnTheirItems(ctx) {
  const rowCount = await getActiveVal('#genreList.content.getChildCount()');
  if (typeof rowCount !== 'number' || rowCount < 1) {
    throw await diagnosedError(
      `genre rows: expected at least one row, read ${JSON.stringify(rowCount)}`,
      { kind: FAILURE_KINDS.GENRE_ROWS_NOT_READY, observed: { rowCount } },
    );
  }

  const libraryId = libraryIdFor(ctx.libraries, 'movies');
  const byGenre = await genreItemNames(ctx.session, libraryId, 'Movie');

  // TWO batches for the whole view, not two reads per row plus one per item.
  //
  // This used to issue one `getActiveVal` per field: 1 + rowCount×(title + count) +
  // one per item, which was 57 sequential round trips against the demo server's 14
  // genres and 28 filed items, and scales up with a richer library. Measured, that was
  // 303 ms of reads against 58 ms batched (2026-08-12 on `.177`, per
  // `docs/architecture/rta-harness.md`): not a meaningful saving inside a ~20 s test, and the
  // before/after runs showed no wall-clock change. What it buys is the window: 57
  // looks at a still-settling screen spread over 303 ms, versus one look over 58.
  // Batch 1 takes the whole row structure in a single message; batch 2 takes every
  // item title across every row, and cannot merge into batch 1 because it needs the
  // child counts batch 1 returns.
  //
  // Reading every row's children and filtering afterwards (rather than skipping
  // unknown genres before the read, as the sequential form did) is more values for
  // strictly fewer round trips, and it is what leaves the whole view in memory for
  // the failure record below.
  const rows = [...Array(rowCount).keys()];
  const structure = await getActiveVals(
    rows.flatMap((row) => [
      `#genreList.content.${row}.title`,
      `#genreList.content.${row}.getChildCount()`,
    ]),
  );
  const titles = rows.map((row) => structure[row * 2]);
  const counts = rows.map((row) => structure[row * 2 + 1]);

  const missingTitle = rows.find((row) => typeof titles[row] !== 'string' || !titles[row]);
  if (missingTitle !== undefined) {
    throw await diagnosedError(
      `genre row ${missingTitle} has no title (read ${JSON.stringify(titles[missingTitle])})`,
      {
        kind: FAILURE_KINDS.GENRE_ROWS_NOT_READY,
        // The whole view, not only the offending row: "row 7 is untitled" and "rows
        // 7-13 are all untitled" are different failures and the fix differs.
        observed: { rowCount, titles, counts },
      },
    );
  }

  // Address every item of every row in one batch, keeping a parallel map back to
  // (row, index) so a mismatch can still name where it was seen.
  const cells = rows.flatMap((row) =>
    [...Array(typeof counts[row] === 'number' ? counts[row] : 0).keys()].map((i) => ({ row, i })),
  );
  const cellTitles = await getActiveVals(
    cells.map(({ row, i }) => `#genreList.content.${row}.${i}.title`),
  );

  let verified = 0;
  for (const [cell, title] of cells.map((c, n) => [c, cellTitles[n]])) {
    const genre = titles[cell.row];
    // A genre the server no longer lists is fixture drift, not a regression.
    const expected = byGenre.get(genre);
    if (!expected) continue;
    if (typeof title !== 'string' || !title) continue;
    if (expected.has(title)) {
      verified++;
      continue;
    }
    // The optional leading child is the genre's View All tile, titled with the genre
    // alone, not an item.
    if (title === genre) continue;
    // A plain throw on purpose: this is a fail-fast that already names its own
    // cause (the two-pass write-back crossed its slot indices) rather than a
    // timeout reporting that something did not show up. Same carve-out as the
    // ambiguous-library refusal in `lib/nav.js`.
    // eslint-disable-next-line no-restricted-syntax
    throw new Error(
      `genre row "${genre}" contains "${title}", which the server does not file under it — ` +
        "the two-pass write-back has put another genre's items on this row",
    );
  }

  if (!verified) {
    throw await diagnosedError(
      `genre rows: ${rowCount} row(s) read but not one item was checked against the server`,
      {
        kind: FAILURE_KINDS.GENRE_ROWS_UNVERIFIED,
        // Everything needed to tell the two live causes apart WITHOUT a re-run: rows
        // present but empty (`counts` all zero: the items never landed) versus rows
        // full of titles the server does not know (`serverGenres` disagreeing with
        // `titles`: fixture drift). The batches already read all of it, so this
        // costs nothing. Note what `verified === 0` no longer means: a swallowed
        // query. `genreItemNames` throws now, so an empty map cannot reach here.
        observed: {
          rowCount,
          titles,
          counts,
          serverGenres: [...byGenre.keys()],
          serverItemCounts: [...byGenre.values()].map((s) => s.size),
          sampleCellTitles: cellTitles.slice(0, 12),
        },
      },
    );
  }
  return verified;
}

/** The app's first page of a library: the `limit` default in `LoadItemsTask2.xml`. */
const GRID_PAGE_SIZE = 100;

/**
 * How the ids a screen shows differ from the ids the server lists, or `null` when they agree. A
 * screen that shows nothing never agrees. Order is not compared, because each tab picks its own
 * sort. The app holds a list longer than `pageSize` a page at a time, so there an id it has not
 * loaded yet is no difference.
 */
export function listingProblem(shown, listed, pageSize = GRID_PAGE_SIZE) {
  if (shown.length === 0) return { empty: true };
  const strangers = shown.filter((id) => !listed.includes(id));
  const missing = listed.length > pageSize ? [] : listed.filter((id) => !shown.includes(id));
  return strangers.length || missing.length ? { strangers, missing } : null;
}

/**
 * Check the children of the node at `contentPath` against `listed`; returns how many. `field` is
 * what identifies a child, and `pageSize` is passed to `listingProblem()`.
 */
async function assertListing(what, contentPath, listed, { field = 'id', pageSize } = {}) {
  const count = await getActiveVal(`${contentPath}.getChildCount()`);
  const read =
    count > 0
      ? await getActiveVals(Array.from({ length: count }, (_, i) => `${contentPath}.${i}.${field}`))
      : [];
  const shown = read.map((value) => (typeof value === 'number' ? String(value) : value));
  const problem = listingProblem(shown, listed, pageSize);
  if (!problem) return shown.length;
  throw await diagnosedError(`${what} does not show what the server lists for it`, {
    kind: FAILURE_KINDS.LISTING_MISMATCH,
    label: what,
    observed: { shown: shown.length, listed: listed.length, ...problem },
  });
}

/**
 * The `assert` of a grid: its tiles are what the server lists for the library or folder on show,
 * with `type` when the tab lists one type at any depth. A tab that quietly showed another tab's
 * items would still load.
 */
const assertGridListing = (type) => async (ctx) => {
  const parentId = await getActiveVal('parentItem.id');
  const listed = await listedIds(ctx.session, parentId, { type });
  return assertListing('the grid', '#itemGrid.content', listed);
};

/** `liveTvChannels`: the grid's tiles are the server's channels. */
const assertChannelGrid = async (ctx) =>
  assertListing('the channel grid', '#itemGrid.content', await channelIds(ctx.session));

/** `liveTvGuide`: the guide's rows are the server's channels. */
const assertGuideRows = async (ctx) =>
  assertListing('the TV guide', '#scheduleGrid.content', await channelIds(ctx.session));

/** Throw a listing mismatch that names what `what` got wrong. */
async function mismatch(what, observed) {
  throw await diagnosedError(`${what} does not show what the server has for it`, {
    kind: FAILURE_KINDS.LISTING_MISMATCH,
    label: what,
    observed,
  });
}

/**
 * `guideProgramDetails`: the details are the focused program's own, with Record, and with Record
 * Series because it is a series.
 */
async function assertGuideProgram(ctx) {
  const [row, index] = await getActiveVals([
    '#scheduleGrid.channelFocused',
    '#scheduleGrid.programFocused',
  ]);
  const [id, overview, record, series, seriesShown] = await getActiveVals([
    `#scheduleGrid.content.${row}.${index}.id`,
    '#overview.text',
    '#recordButton.text',
    '#recordSeriesButton.text',
    '#recordSeriesButton.visible',
  ]);
  const program = await itemOf(ctx.session, id);
  const observed = { overview, record, series, seriesShown };
  const expected = {
    overview: program.Overview,
    record: 'Record',
    series: 'Record Series',
    seriesShown: program.IsSeries === true,
  };
  if (Object.keys(expected).some((key) => observed[key] !== expected[key]))
    await mismatch("the program's details", { observed, expected });
}

/** `guideFavorites`: the guide's rows are the favorite channels. */
const assertGuideFavorites = async (ctx) =>
  assertListing('the filtered TV guide', '#scheduleGrid.content', ctx.favoriteChannels);

/** `guideVoiceSearch`: the guide's rows are the channels the words match. */
const assertGuideVoiceSearch = async (ctx) =>
  assertListing(
    'the voice search in the TV guide',
    '#scheduleGrid.content',
    await voiceMatches(ctx.session, resolveProgramsQuery(), readGuideSoonSeconds() * 1000),
  );

/** The page's first row lists programs of the channel `channelId`, on now or later. */
const assertChannelPrograms = async (ctx, channelId) =>
  assertListing(
    "the channel's programs",
    '#extrasGrid.content.0',
    await ROW_LISTS.channelPrograms(ctx.session, channelId),
    { pageSize: CHANNEL_PROGRAMS_LIMIT },
  );

/** `channelPage`: its number, the program on now, Watch, and what is up next. */
async function assertChannelPage(ctx) {
  const [id, number, program, watch] = await getActiveVals([
    '#extrasGrid.parentId',
    '#channelNumber.text',
    '#currentProgramName.text',
    '#watchChannelButton.text',
  ]);
  const channel = (await channels(ctx.session)).find((c) => c.Id === id);
  const onNow = (await programsOn(ctx.session, { channelId: id })).map(({ Name }) => Name);
  if (number !== `CH ${channel.ChannelNumber}` || !onNow.includes(program) || watch !== 'Watch')
    await mismatch("the channel's page", { number, program, watch, onNow });
  return assertChannelPrograms(ctx, id);
}

/** The controls show the number and name of the channel playing, and the program on now. */
async function assertLivePlayer(ctx) {
  const { value: playing } = await odc.callFunc({
    base: 'global',
    keyPath: 'queueManager',
    funcName: 'getCurrentItem',
  });
  const [title, number] = await getVals(['#osd.#videoTitle.text', '#osd.#channelNumber.text']);
  const channel = (await channels(ctx.session)).find(({ Id }) => Id === playing.id);
  const expected = `CH ${channel.ChannelNumber} - ${channel.Name}`;
  const onNow = (await programsOn(ctx.session, { channelId: channel.Id })).map(({ Name }) => Name);
  if (number !== expected || !onNow.includes(title))
    await mismatch("the player's controls", { title, onNow, number, expected });
}

/** The id of the item the player has. */
const playingId = async () =>
  (await odc.callFunc({ base: 'global', keyPath: 'queueManager', funcName: 'getCurrentItem' }))
    .value.id;

/** The `assert` of the player's list `kind`: its rows are the server's, the one in use checked. */
const assertPlayerList = (kind) => async (ctx) => {
  const id = await playingId();
  const fields = ['position', 'mediaSourceId', 'audioIndex', 'selectedSubtitle'];
  const [count, focused, ...read] = await getVals([
    '#optionList.content.getChildCount()',
    '#optionList.itemFocused',
    ...fields.map((field) => `#${id}.${field}`),
  ]);
  const paths = Array.from({ length: count ?? 0 }, (_, i) => `#optionList.content.${i}`);
  const titles = await getVals(paths.map((path) => `${path}.title`));
  const selected = await getVals(paths.map((path) => `${path}.isSelected`));
  const problem = await playerListProblem(ctx.session, kind, {
    id,
    rows: titles.map((title, i) => ({ title, isSelected: selected[i] })),
    focused,
    playing: Object.fromEntries(fields.map((field, i) => [field, read[i]])),
  });
  if (problem) await mismatch(`the player's ${kind} list`, problem);
};

/** `playbackInfo`: the reasons it gives for a conversion are the ones the server has. */
async function assertPlaybackInfo(ctx) {
  const id = await playingId();
  const [status, sections] = await getVals(['#jrDialog.tagline', '#jrDialog.sections']);
  const deviceId = await getGlobalVal('device.serverDeviceName');
  const sessions = await getJson(
    `${ctx.session.serverUrl}/Sessions?deviceId=${encodeURIComponent(deviceId)}`,
    tokenHeader(ctx.session.token),
  );
  const playing = sessions.find((s) => s.NowPlayingItem?.Id === id);
  const expected = (playing?.TranscodingInfo?.TranscodeReasons ?? []).map((r) => `reason.${r}`);
  const reasons = (sections.find((s) => s.id === 'reasons')?.rows ?? []).map((row) => row.id);
  if (!playing || !status || [...reasons].sort().join() !== [...expected].sort().join())
    await mismatch('the Playback Info report', { status, reasons, expected, playing: !!playing });
}

/** `home`: the **Movies** tile, once selected, has a film of that library behind it: the favorite. */
async function assertHomeBackdrop(ctx) {
  await focusHomeLibraryTile('movies', libraryIdFor(ctx.libraries, 'movies'));
  const favorite = await homeBackdropFilm(ctx);
  await waitFor(
    '#imageFader.uri',
    (uri) => uri?.includes('/Images/Backdrop') && uri.includes(favorite),
    { label: `the picture of ${HOME_BACKDROP_FILM} behind the Movies tile`, timeout: 20000 },
  );
}

/** `nextEpisode`: the button counts the seconds the episode has left. */
async function assertNextEpisode() {
  const id = await playingId();
  const [text, duration, position] = await getVals([
    `#${id}.#nextEpisodeNotification.text`,
    `#${id}.duration`,
    `#${id}.position`,
  ]);
  const left = Math.floor(duration - position);
  if (text !== `Next Episode ${left}`) await mismatch("the next episode's button", { text, left });
}

/** `skipIntro`: the button names the part it skips. */
async function assertSkipIntro() {
  const id = await playingId();
  const text = await getVal(`#${id}.#segmentNotification.text`);
  if (text !== 'Skip Intro') await mismatch('the skip button', { text });
}

/** `stillWatching`: the question, and how long it waits. */
async function assertStillWatching() {
  const [title, countdown] = await getVals(['#jrDialog.title', '#jrDialog.subheading']);
  if (title !== 'Are you still watching?' || !/^Pausing in \d+ seconds$/.test(countdown))
    await mismatch('the still watching question', { title, countdown });
}

/** `playbackError`: the message gives a cause and Roku's own code for it. */
async function assertPlaybackError() {
  const [title, message] = await getVals(['#jrDialog.title', '#jrDialog.message']);
  if (title !== 'Error During Playback' || !/^\S.*\n\n.+ \(-\d+\)$/s.test(message))
    await mismatch('the message that the video failed', { title, message });
}

/** `playbackErrorDetails`: the report has the failure's code, and what was playing. */
async function assertPlaybackErrorDetails() {
  const sections = (await getVal('#jrDialog.sections')) ?? [];
  const rows = sections.flatMap((section) => section.rows.map((row) => row.id));
  if (sections.length < 2 || !rows.includes('code'))
    await mismatch('the details of the failure', { sections: sections.map((s) => s.id), rows });
}

/** Whether the backdrop on screen is the one the server has for `item`, or none when it has none. */
async function readBackdrop(ctx, item) {
  const owner = await backdropOwner(ctx.session, item);
  const [behind] = await getVals(['#imageFader.uri']);
  return {
    behind,
    backed: owner ? Boolean(behind?.includes(`/Items/${owner}/Images/Backdrop`)) : !behind,
  };
}

/** `musicAlbumDetails`, `audioDetails`: the artist's backdrop, and Delete for who may delete. */
async function assertMusicPage(ctx) {
  await assertDeleteButton(ctx);
  const [id] = await getActiveVals(['#extrasGrid.parentId']);
  const { backed, behind } = await readBackdrop(ctx, { Id: id });
  if (!backed) await mismatch('the backdrop of the page', { id, behind });
}

/** `songLyrics`: every line of the song's lyrics, over the artist's backdrop. */
async function assertSongLyrics(ctx) {
  const [id, text, shown] = await getActiveVals([
    '#extrasGrid.parentId',
    '#itemDescription.text',
    '#itemDescription.visible',
  ]);
  const lyrics = await lyricsOf(ctx.session, id);
  const { backed, behind } = await readBackdrop(ctx, { Id: id });
  if (!lyrics || !shown || text !== lyrics || !backed)
    await mismatch("the song's page", {
      id,
      shown,
      text: text?.length,
      lyrics: lyrics.length,
      behind,
    });
}

/** `photoAlbum`: how many photos the album has, and all of them in its row, in order. */
async function assertPhotoAlbum(ctx) {
  const [id, count, row] = await getActiveVals([
    '#extrasGrid.parentId',
    '#photoCount.text',
    '#extrasGrid.rowItemFocused',
  ]);
  const photos = await photosOf(ctx.session, id);
  if (count !== `${photos.length} Photos`) await mismatch("the album's page", { id, count });
  return assertListing(
    'the Photos row',
    `#extrasGrid.content.${row[0]}`,
    photos.map(({ Id }) => Id),
  );
}

/** The page shows each of `facts`, the text of a label by its id, and the Delete button. */
async function assertFacts(ctx, page, facts) {
  await assertDeleteButton(ctx);
  const labels = Object.keys(facts);
  const shown = await getActiveVals(labels.map((label) => `#${label}.text`));
  if (labels.some((label, i) => shown[i] !== facts[label])) await mismatch(page, { shown, facts });
}

/** `photoPage`: the photo's size, camera, year and album. */
const assertPhotoPage = async (ctx) =>
  assertFacts(ctx, "the photo's page", photoFacts(await photoWithCamera(ctx.session)));

/** `musicVideoDetails`: the music video's title, year and artist. */
const assertMusicVideoPage = async (ctx) =>
  assertFacts(ctx, "the music video's page", musicVideoFacts(await musicVideoToOpen(ctx)));

/** `homeVideoDetails`: the home video's title and description. */
const assertHomeVideoPage = async (ctx) =>
  assertFacts(ctx, "the home video's page", homeVideoFacts(await homeVideoToOpen(ctx)));

/** `photoViewer`: that photo, with nothing else over it. */
async function assertPhotoViewer(ctx) {
  const photo = await photoWithCamera(ctx.session);
  const [uri, message, overhang] = await getActiveVals([
    '#photo.uri',
    '#background.opacity',
    'isOverhangVisible',
  ]);
  if (!uri?.includes(`/Items/${photo.Id}/Images/`) || message !== 0 || overhang !== false)
    await mismatch('the photo viewer', { uri, message, overhang });
}

/**
 * `nowPlaying`: the album's first song, its artist, its place in the list and the album's picture,
 * over the artist's backdrop, or over none when the server has none.
 */
async function assertNowPlaying(ctx) {
  const { album, songs } = await albumToPlay(ctx.session);
  const [song, artist, place, art] = await getActiveVals([
    '#song.text',
    '#artist.text',
    '#numberofsongs.text',
    '#albumCover.uri',
  ]);
  const { backed, behind } = await readBackdrop(ctx, album);
  const ok =
    backed &&
    song === songs[0].Name &&
    artist === songs[0].Artists[0] &&
    place === `Track 1 of ${songs.length}` &&
    art?.includes(`/Items/${album.Id}/Images/Primary`);
  if (!ok) await mismatch('the music player', { song, artist, place, art, behind });
}

/**
 * `musicSeek`: the time over the bar is ahead of the song, which plays on, and its box covers
 * neither the line above it nor the bar's handle.
 */
async function assertMusicSeek() {
  const [ahead, at, shown, line, box, handle] = await getActiveVals([
    '#seekTimestamp.text',
    '#positionTimestamp.text',
    '#seekPosition.visible',
    ...['numberofsongs', 'seekPosition', 'thumb'].map((id) => `#${id}.sceneBoundingRect()`),
  ]);
  if (!shown || !(toSeconds(ahead) > toSeconds(at)))
    await mismatch('the progress bar', { ahead, at, shown });
  const clear = line?.y + line?.height <= box?.y && box?.y + box?.height <= handle?.y;
  if (!clear) await mismatch('the room around the time over the bar', { line, box, handle });
}

/** `musicRepeat`: the button shows that one song repeats. */
async function assertMusicRepeat() {
  const [lit, icon] = await getActiveVals(['#repeat.isButtonSelected', '#repeat.icon']);
  if (!lit || !icon?.includes('/repeat-1_')) await mismatch('the repeat button', { lit, icon });
}

/** `musicScreensaver`: the picture of the album, with nothing else drawn over the black. */
async function assertMusicScreensaver(ctx) {
  const { album } = await albumToPlay(ctx.session);
  const [black, art, overhang] = await getActiveVals([
    '#screenSaverBackground.visible',
    '#screenSaverAlbumCover.uri',
    'isOverhangVisible',
  ]);
  if (!black || overhang !== false || !art?.includes(`/Items/${album.Id}/Images/Primary`))
    await mismatch("the music player's screensaver", { black, art, overhang });
}

/** `liveChannelStopped`: the message says the stream stopped (ErrorPlaybackCauseLiveStreamStopped). */
async function assertChannelStopped() {
  const [title, message] = await getVals(['#jrDialog.title', '#jrDialog.message']);
  if (title !== 'Error During Playback' || !message?.startsWith("This channel's stream stopped."))
    await mismatch('the message about the channel', { title, message });
}

/** `programPage`: its channel, its times, Go to Channel, and what else the channel shows. */
async function assertProgramPage(ctx) {
  const [id, channel, times, goToChannel] = await getActiveVals([
    '#extrasGrid.parentId',
    '#channelInfo.text',
    '#broadcastTime.text',
    '#goToChannelButton.text',
  ]);
  const { ChannelId, ChannelName, ChannelNumber } = await itemOf(ctx.session, id);
  const expected = `CH ${ChannelNumber} - ${ChannelName}`;
  if (channel !== expected || !/\d:\d\d.* - .*\d:\d\d/.test(times ?? '') || !goToChannel)
    await mismatch("the program's page", { channel, expected, times, goToChannel });
  return assertChannelPrograms(ctx, ChannelId);
}

/** The key path of Home's row `sectionId`. */
async function homeRowPath(sectionId) {
  const snap = await readHomeRows();
  return `${await homeListId()}.content.${snap.rows.indexOf(homeRow(snap, sectionId))}`;
}

/**
 * `homeOnNow`: each tile is a program on now, with a bar as long as the share of it that has
 * aired.
 */
async function assertOnNow(ctx) {
  const tiles = await homeProgressBars(await homeRowPath('livetv'));
  const problem = barProblem(tiles, await programsOn(ctx.session));
  if (problem) await mismatch('the On Now row', { problem });
  return tiles.length;
}

/** `homeActiveRecordings`: the tiles are the recordings in progress. */
const assertActiveRecordings = async (ctx) =>
  assertListing(
    'the Active Recordings row',
    await homeRowPath('activeRecordings'),
    (await recordingsInProgress(ctx.session)).map(({ Id }) => Id),
  );

/** `recordingPage`: the channel and the date of the recording in progress. */
async function assertRecordingPage(ctx) {
  const [type, channel, recorded] = await getActiveVals([
    '#extrasGrid.type',
    '#channelInfo.text',
    '#recordedDate.text',
  ]);
  const { ChannelName } = await itemOf(ctx.session, ctx.recordingId);
  if (type !== 'Recording' || !channel?.includes(ChannelName) || !/^Recorded: \S/.test(recorded))
    await mismatch("the recording's page", { type, channel, recorded, ChannelName });
}

/** The question `id` on screen: what it asks, in full. */
async function assertSearchQuestion(id, message) {
  const shown = await getVals(['#jrDialog.dialogId', '#jrDialog.message']);
  if (shown[0] !== id || shown[1] !== message)
    await mismatch('the question about recent searches', { id: shown[0], message: shown[1] });
}

/** `searchRemoveQuestion`: the question names the newest recent search. */
const assertSearchRemoveQuestion = async (ctx) => {
  const [newest] = await recentSearchTerms(ctx);
  await assertSearchQuestion(
    'remove-search-confirm',
    `Remove "${newest}" from your recent searches?`,
  );
};

/** `searchClearQuestion`: the question is about all of them. */
const assertSearchClearQuestion = () =>
  assertSearchQuestion('clear-searches-confirm', 'Remove all of your recent searches?');

/** `searchNoResults` and `searchFailed`: the one message on screen, with no row of results. */
async function assertSearchMessage({ empty, failed }) {
  const [query, help, helpShown, failure, failureShown, rows] = await getActiveVals([
    'query',
    '#SearchHelpText.text',
    '#SearchHelpText.visible',
    '#searchFailedText.text',
    '#searchFailed.visible',
    '#searchSelect.content.getChildCount()',
  ]);
  const right = empty
    ? query === empty && helpShown && !failureShown && help === `No results for "${empty}"`
    : query === failed && failureShown && !helpShown && failure === "Couldn't load search results.";
  if (!right || rows !== 0)
    await mismatch('the message of the search', { query, help, helpShown, failureShown, rows });
}

/** `searchPrograms`: the Programs row lists the programs the server finds. */
async function assertSearchPrograms(ctx) {
  const count = await getActiveVal('#searchSelect.content.getChildCount()');
  const titles = await getActiveVals(
    Array.from({ length: count }, (_, i) => `#searchSelect.content.${i}.title`),
  );
  const row = titles.indexOf('Programs');
  if (row < 0) await mismatch('the search', { titles });
  return assertListing(
    'the Programs row',
    `#searchSelect.content.${row}`,
    await programsFound(ctx.session, resolveProgramsQuery()),
    { pageSize: readSearchReadLimit() },
  );
}

/**
 * The `assert` of a details row: its tiles are what the server lists for the item on show, through
 * `ROW_LISTS[list]`. It checks the row focus is on, or `row` when the nav leaves focus elsewhere.
 */
const assertDetailRow =
  (list, { row, ...options } = {}) =>
  async (ctx) => {
    const [id, focused] = await getActiveVals([
      '#extrasGrid.parentId',
      '#extrasGrid.rowItemFocused',
    ]);
    const listed = await ROW_LISTS[list](ctx.session, id);
    return assertListing(
      `the ${list} row`,
      `#extrasGrid.content.${row ?? focused[0]}`,
      listed,
      options,
    );
  };

/** The `assert` of an open track menu: its rows are the versions or tracks the server lists. */
const assertTrackMenu = (dropdownId) => async (ctx) => {
  const [id, sourceId] = await getActiveVals(['#extrasGrid.parentId', 'selectedVideoStreamId']);
  const listed = await TRACK_LISTS[dropdownId](ctx.session, id, sourceId);
  return assertListing(`the ${dropdownId} menu`, `#${dropdownId}.#menuItems`, listed, {
    field: 'itemId',
  });
};

/** The first `count` rows of an open track menu, as `[{ id, text }]`. */
async function trackMenuRows(dropdownId, count) {
  const rows = Array.from({ length: count }, (_, i) => `#${dropdownId}.#menuItems.${i}`);
  const ids = await getActiveVals(rows.map((row) => `${row}.itemId`));
  const texts = await getActiveVals(rows.map((row) => `${row}.text`));
  return ids.map((id, i) => ({ id, text: texts[i] }));
}

/** `movieAudioMenu`: every track is listed, and one with a name of its own shows it. */
async function assertAudioMenu(ctx) {
  const verified = await assertTrackMenu('audioDropdown')(ctx);
  const rows = await trackMenuRows('audioDropdown', verified);
  const [id, sourceId] = await getActiveVals(['#extrasGrid.parentId', 'selectedVideoStreamId']);
  const named = await namedAudioTracks(ctx.session, id, sourceId);
  const shown = ({ id: track, name }) => rows.find((r) => r.id === track)?.text?.includes(name);
  if (named.length && named.every(shown)) return verified;
  throw await diagnosedError('the audio menu does not show the names of its tracks', {
    kind: FAILURE_KINDS.LISTING_MISMATCH,
    label: 'audio track names',
    observed: { named, rows },
  });
}

/** The mark on a version in progress: locale/custom/en_US.json LabelInProgress. */
const IN_PROGRESS = 'In progress';

/**
 * The `setup` of the version menu: the film's second version is stopped partway, so the page opens
 * on it and the menu marks it. It writes only to the account made for the screen, so there is no
 * `teardown`. The date is what makes Jellyfin list that version first, as real playback does.
 */
async function stopSecondVersionPartway(ctx) {
  const { film } = await filmWith(ctx.session, libraryIdFor(ctx.libraries, 'movies'), 'versions');
  const { Id, RunTimeTicks } = film.MediaSources[1];
  await setPlaybackPosition(ctx.session, Id, Math.round(RunTimeTicks * 0.4), {
    lastPlayedDate: new Date().toISOString(),
  });
  ctx.versionInProgress = Id;
}

/** `movieVersionMenu`: every version is listed, and the one in progress is open and marked. */
async function assertVersionMenu(ctx) {
  const verified = await assertTrackMenu('videoDropdown')(ctx);
  const rows = await trackMenuRows('videoDropdown', verified);
  const opened = await getActiveVal('selectedVideoStreamId');
  const marked = rows.filter(({ text }) => text?.includes(IN_PROGRESS)).map(({ id }) => id);
  if (opened === ctx.versionInProgress && marked.join() === ctx.versionInProgress) return verified;
  throw await diagnosedError('the version menu does not show the version in progress', {
    kind: FAILURE_KINDS.LISTING_MISMATCH,
    label: 'version in progress',
    observed: { inProgress: ctx.versionInProgress, opened, marked, rows },
  });
}

/** `movieOverview`: the dialog holds the whole overview the server has. */
async function assertFullOverview(ctx) {
  const text = await getVal('#jrDialog.overview');
  const overview = await overviewOf(ctx.session, await getActiveVal('#extrasGrid.parentId'));
  if (overview && text === overview) return;
  throw await diagnosedError('the dialog does not show the whole overview', {
    kind: FAILURE_KINDS.LISTING_MISMATCH,
    label: 'full overview',
    observed: { shown: text?.length, listed: overview?.length },
  });
}

/**
 * Build a view-seeded, home-state, website-gallery screen entry. `collectionType`
 * + `landing` are seeded as the library's deterministic landing view before launch
 * (see seedLibraryLanding); the library id is resolved at runtime, never hardcoded.
 * `group` and `caption` are the gallery's section and label (see the header).
 * `assert` adds an explicit post-nav check on top of the nav's own load gate.
 * `columns` (items per row) and `titles` (boolean) seed the grid size for the landing tab
 * (see seedLibraryLanding); left out, the library keeps its defaults.
 */
const vw = (
  name,
  nav,
  collectionType,
  landing,
  {
    group,
    caption,
    assert,
    columns,
    titles,
    requires,
    viewer,
    viewerOptional,
    asAdmin,
    setup,
    teardown,
    backdrop,
  } = {},
) => ({
  name,
  state: 'home',
  nav,
  view: {
    collectionType,
    landing,
    ...(columns !== undefined ? { columns } : {}),
    ...(titles !== undefined ? { titles } : {}),
  },
  capture: { eligible: true, group, caption, ...(backdrop ? { backdrop } : {}) },
  ...(assert ? { assert } : {}),
  ...(requires ? { requires } : {}),
  ...(viewer ? { viewer } : {}),
  ...(viewerOptional ? { viewerOptional } : {}),
  ...(asAdmin ? { asAdmin } : {}),
  ...(setup ? { setup } : {}),
  ...(teardown ? { teardown } : {}),
});

/**
 * The favorites an `exactFavorites()` setup found, for its `teardown` to put back. Cleared only
 * by a restore that landed, so a retry after a failed restore keeps the first set found.
 */
let favoritesFound = null;

/** A `setup` that makes the user's favorites exactly `idsFor(ctx)`, and its `teardown`. */
function exactFavorites(idsFor) {
  return {
    setup: async (ctx) => {
      if (!favoritesFound) favoritesFound = await favoriteIds(ctx.session);
      await setExactFavorites(ctx.session, await idsFor(ctx));
    },
    teardown: async (ctx) => {
      if (!favoritesFound) return;
      await setExactFavorites(ctx.session, favoritesFound);
      favoritesFound = null;
    },
  };
}

/**
 * The `setup` and `teardown` of every Favorites screen: the demo user's favorites become
 * exactly a fixed set (`favoritesFixtureIds`), then the set found goes back. The demo is
 * public and other visitors star items, so only an exact set draws the same screen twice.
 * Spread it into the entry.
 */
export const FAVORITES_FIXTURE = exactFavorites((ctx) =>
  favoritesFixtureIds(ctx.session, ctx.libraries),
);

/** The film behind the **Movies** tile in the pictures of Home: its backdrop fills the screen. */
const HOME_BACKDROP_FILM = 'Big Buck Bunny';
const homeBackdropFilm = async ({ session, libraries }) =>
  (await findMovie(session, HOME_BACKDROP_FILM, { parentId: libraryIdFor(libraries, 'movies') }))
    .id;

/**
 * The `setup` and `teardown` of a picture of Home on the **Movies** tile. The app draws a favorite
 * of the library behind its tile, or a film at random with none, so one favorite makes every
 * language show the same film. A server without that film keeps the random one.
 */
export const HOME_BACKDROP_FIXTURE = exactFavorites(async (ctx) =>
  [await homeBackdropFilm(ctx)].filter(Boolean),
);

/**
 * The hero's watch state `RESUME_FIXTURE.setup` found, for its `teardown` to put back. Saved
 * before the change and cleared only by a restore that landed, like `favoritesFound`.
 */
let resumeFound = null;

/** Save the hero's watch state once, so a retry after a failed restore keeps the first state found. */
async function saveHeroState(ctx) {
  if (!ctx?.heroId || resumeFound) return;
  resumeFound = { heroId: ctx.heroId, ...(await getUserData(ctx.session, ctx.heroId)) };
}

/** Put back the state `saveHeroState` found; a restore that fails keeps it for the next try. */
async function restoreHeroState(ctx) {
  if (!resumeFound) return;
  await restoreUserData(ctx.session, resumeFound.heroId, resumeFound);
  resumeFound = null;
}

/**
 * The `setup` and `teardown` of `movieDetails`: the hero movie gets a resume point at the
 * OSD seek target and is unplayed, then the state found goes back. The demo is public and
 * visitors play its films, so without this the screen shows whichever of Resume or Play
 * the last visitor left. Does nothing when the hero is not on the server.
 */
export const RESUME_FIXTURE = {
  setup: async (ctx) => {
    if (!ctx?.heroId) return;
    await saveHeroState(ctx);
    await setPlaybackPosition(ctx.session, ctx.heroId, secondsToTicks(RTA_CONFIG.seekSeconds), {
      played: false,
    });
  },
  teardown: restoreHeroState,
};

/**
 * The `setup` and `teardown` of a screen whose nav plays the hero: Jellyfin saves the
 * position when playback stops, which would change the home rows of every screen
 * captured later, and raises the play count and sets the last played date. Saves the hero's
 * watch state (position, played flag, play count, last played date) and puts it back.
 */
export const PLAYBACK_FIXTURE = {
  setup: saveHeroState,
  teardown: restoreHeroState,
};

/**
 * `libraries` as the made account reaches them, in the same order. Jellyfin gives each account
 * its own Playlists library, so an id the account lacks is swapped for its library of that type.
 * The rest stay: its own list also holds libraries the usual account hides, because hiding one
 * is a personal setting that is not copied, and `libraryIdFor` takes the first of a type.
 */
async function librariesFor(session, libraries) {
  const made = await getLibraries(session);
  return libraries.map((library) => {
    if (made.some((m) => m.id === library.id)) return library;
    return made.find((m) => m.collectionType === library.collectionType) ?? library;
  });
}

/** The name of the playlist `OWN_PLAYLIST_FIXTURE` makes. */
const OWN_PLAYLIST_NAME = 'After Hours';
const OWN_PLAYLIST_ITEM_LIMIT = 20;

/**
 * The `setup` and `teardown` of `playlistDetails`. A playlist can be deleted only by its owner
 * or an administrator, so the account made for the screen gets a private one of its own,
 * holding the items of the first playlist it sees. It writes only when such an account was
 * made. Deleting the account leaves the playlist's folder on the server's disk, so the
 * `teardown` deletes the playlist first. The id it deletes comes only from the create answer,
 * never from a search, because this account may delete media.
 */
export const OWN_PLAYLIST_FIXTURE = {
  setup: async (ctx) => {
    if (!ctx?.viewer) return;
    const { serverUrl, userId, token } = ctx.session;
    const get = (path) => getJson(`${serverUrl}${path}`, tokenHeader(token));
    const [source] = (
      await get(
        `/Items?userId=${userId}&includeItemTypes=Playlist&recursive=true&sortBy=SortName&limit=1`,
      )
    ).Items;
    if (!source) return;
    const { Items } = await get(
      `/Playlists/${source.Id}/Items?userId=${userId}&limit=${OWN_PLAYLIST_ITEM_LIMIT}`,
    );
    if (!Items.length) return;
    const made = await postJson(
      `${serverUrl}/Playlists`,
      { ...tokenHeader(token), 'Content-Type': 'application/json' },
      {
        Name: OWN_PLAYLIST_NAME,
        Ids: Items.map((item) => item.Id),
        UserId: userId,
        MediaType: source.MediaType,
        IsPublic: false,
      },
    );
    // Before the wait, so a wait that fails still gets the playlist deleted.
    ctx.ownPlaylistId = made.Id;
    // The server draws the cover after it answers.
    await waitFor('ownPlaylistCover()', Boolean, {
      label: 'the made playlist has its cover',
      timeout: 30000,
      read: async () =>
        (await get(`/Items/${made.Id}?userId=${userId}`)).ImageTags?.Primary ?? null,
    });
  },
  teardown: async (ctx) => {
    if (!ctx?.ownPlaylistId) return;
    await deleteRequest(ctx.session, `/Items/${ctx.ownPlaylistId}`);
  },
};

/** How many channels the `guideFavorites` screen marks: some of the guide, not all of it. */
const FAVORITE_CHANNELS = 2;

/**
 * The `setup` of `guideFavorites`: the account made for the screen has the guide's first and
 * third channels as favorites, so the filter leaves a channel out between them. There is no
 * `teardown`: the account is switched off after the screen.
 */
async function favoriteTwoChannels(ctx) {
  const guide = await channels(ctx.session);
  ctx.favoriteChannels = guide
    .filter((_, i) => i % 2 === 0)
    .slice(0, FAVORITE_CHANNELS)
    .map(({ Id }) => Id);
  for (const id of ctx.favoriteChannels) await setFavorite(ctx.session, id, true);
}

/**
 * The account, `setup` and `teardown` of a screen that shows a recording in progress. The
 * administrator records a series on now, and the account made for the screen, which may delete
 * media, deletes the recording after it. Spread it into the entry.
 */
export const RECORDING_FIXTURE = {
  viewer: { EnableContentDeletion: true },
  setup: async (ctx) => {
    ctx.recording = newRecording(ctx.admin);
    const { id } = await ctx.recording.start(await seriesToRecord(ctx.admin));
    ctx.recordingId = id;
    await allowRecording(ctx.admin, ctx.session, id);
  },
  teardown: (ctx) => ctx.recording?.remove(ctx.session),
};

/**
 * Run `body` between a screen's `setup` and `teardown` (see the header). A screen with a `viewer`
 * gets its account first and has it switched off last, and `setup`, `body` and `teardown` are all
 * passed the context holding that account's session and the `viewer` rights. A `viewerOptional`
 * screen gets no account where none can be made, and the context unchanged. An `asAdmin` screen
 * gets the administrator's session, with the consumer's own as `shownTo`. The teardown and the
 * switch-off run even when an earlier step fails, so a half-made change is put back. The first
 * error is the one thrown, since it names what went wrong with the screen, and a later one is
 * printed. Both registry consumers call this.
 */
export async function withScreenState(screen, ctx, body) {
  let at = ctx;
  let result;
  let failed = false;
  let failure;
  let madeAccount = false; // set before the account is made, so a half-made one is switched off
  try {
    if (screen.viewer && (!screen.viewerOptional || (await canMakeViewer(ctx.admin)))) {
      madeAccount = true;
      const session = await newViewerLike(ctx.admin, ctx.session, screen.viewer);
      at = { ...ctx, session, viewer: screen.viewer };
      if (ctx.libraries) at.libraries = await librariesFor(session, ctx.libraries);
    }
    if (screen.asAdmin) at = { ...ctx, session: ctx.admin, shownTo: ctx.session };
    if (screen.setup) await screen.setup(at);
    result = await body(at);
  } catch (e) {
    failed = true;
    failure = e;
  }
  const undo = [screen.teardown, madeAccount && ((at) => retireViewer(at.admin))];
  for (const step of undo.filter(Boolean)) {
    try {
      await step(at);
    } catch (e) {
      if (failed) {
        console.warn(`  ⚠ ${screen.name}: putting back its server state failed too: ${e.message}`);
      } else {
        failed = true;
        failure = e;
      }
    }
  }
  if (failed) throw failure;
  return result;
}

/**
 * The deterministic Movies landing view that every `#itemGrid` walk needs seeded, since
 * `display.<id>.defaultTab` is registry-persisted and survives a relaunch. Exported because
 * `specs/leaks.spec.js` drives the same walks outside this registry and must seed the
 * same view. One definition, so the two cannot drift into testing different screens.
 */
export const MOVIES_GRID = { collectionType: 'movies', landing: 'movies' };

/** Quick Connect is turned on, or the user picker has no button for it. */
const QUICK_CONNECT = {
  probe: (ctx) => quickConnectEnabled(ctx.session),
  reason: 'server reports Quick Connect disabled',
};

/**
 * The hero film must actually be on this server.
 *
 * Expressed through `requires` rather than a new key, because this is the same shape as
 * the other two content gates: a statement about the FIXTURE, not a regression in the
 * app. `findMovie` answers a miss with `{ index: 0, id: '' }` instead of throwing, which
 * is intended, but it means a screen that seeks by the hero's id silently seeks
 * nowhere (`navOsd` guards on `ctx.heroId`) while still reporting a pass, and one that
 * seeks by position drives `RTA_CONFIG.seekSeconds` into whatever film happens to sort
 * first, which can be shorter than that position. Measured 2026-09-20: `Dracula` returns
 * zero matches on the local 12.0 test server, and the suite went green anyway.
 *
 * So the gate is not "be strict", it is "stop reporting a pass for a screen that was
 * never driven to the state it asserts about". Retune the film with `RTA_HERO_MOVIE`
 * (see `config.js`) and these run again.
 *
 * Not applied to `movieDetails`: it uses only `heroIndex`, and tile 0 is a real tile, so
 * opening whatever sorts first is still a genuine "ItemDetails loads" assertion.
 */
export const HERO_PRESENT = {
  probe: (ctx) => Boolean(ctx?.heroId),
  // Does not name one film, on purpose. The two consumers resolve a DIFFERENT film for
  // `trickplay`: the suite drives it with `heroMovie` (the hero exercises every nav),
  // while the store orchestrator gives it `trickplayMovie` so its frame matches the
  // reference screenshot. A message naming `heroMovie` would therefore be wrong in one
  // of them, which is worse than a message that names the two knobs and lets the reader
  // look. Both are printed so whichever applies is to hand.
  reason:
    `the film this screen drives is not on this server ` +
    `(RTA_HERO_MOVIE="${RTA_CONFIG.heroMovie}", RTA_TRICKPLAY_MOVIE="${RTA_CONFIG.trickplayMovie}")`,
};

/** The server must hold trickplay thumbnails for the film being driven. */
export const TRICKPLAY_DATA = {
  probe: (ctx) => trickplayAvailable(ctx.session, ctx.heroId),
  reason:
    'server holds no trickplay images for this film ' +
    '(EnableTrickplayImageExtraction is off by default)',
};

/** The TV library must hold a network, or its Networks tab only shows "No Items". */
export const TV_NETWORK_PRESENT = {
  probe: (ctx) => libraryHasNetworks(ctx.session, libraryIdFor(ctx.libraries, 'tvshows')),
  reason: 'the server\'s TV library has no network, so the Networks tab would only show "No Items"',
};

/** A movie or TV library must hold a collection, on a server that says which library it is in. */
const collectionsIn = (collectionType) => ({
  probe: async (ctx) =>
    scopesCollections(ctx.session) &&
    (
      await listedIds(ctx.session, libraryIdFor(ctx.libraries, collectionType), {
        type: 'BoxSet',
      })
    ).length > 0,
  reason: `the "${collectionType}" library holds no collection, or the server is older than 12.0`,
});

/** The library must hold something, or its screen only shows "No Items". */
const itemsIn = (collectionType, type) => ({
  probe: async (ctx) =>
    (await listedIds(ctx.session, libraryIdFor(ctx.libraries, collectionType), { type })).length >
    0,
  reason: `the "${collectionType}" library is empty`,
});

/** The photo library must hold a photo: a library of home videos has the same collection type. */
export const PHOTOS_PRESENT = {
  probe: itemsIn('homevideos', 'Photo').probe,
  reason: 'no photo in the home videos and photos library',
};

/** An album must have photos. */
const PHOTO_ALBUM = {
  probe: async (ctx) => (await albumWithMostPhotos(ctx.session)) !== null,
  reason: 'no photo album on the server has a photo',
};

/** A photo in an album must name its camera. */
const PHOTO_WITH_CAMERA = {
  probe: async (ctx) => (await photoWithCamera(ctx.session)) !== null,
  reason: 'no photo in an album on the server names its camera',
};

/** The home videos library must have a folder with a video in it. */
export const HOME_VIDEO_FOLDER_PRESENT = {
  probe: async (ctx) =>
    (await firstVideoFolder(ctx.session, libraryIdFor(ctx.libraries, 'homevideos'))) !== null,
  reason: 'no folder of videos in the home videos and photos library',
};

/** A music video must name its artist and its year. */
const MUSIC_VIDEO_TO_OPEN = {
  probe: async (ctx) => (await musicVideoToOpen(ctx)) !== null,
  reason: 'no music video on the server names its artist and year',
};

/** A home video must have a description. */
const HOME_VIDEO_TO_OPEN = {
  probe: async (ctx) => (await homeVideoToOpen(ctx)) !== null,
  reason: 'no video in the first folder of home videos has a description',
};

/** Live TV must have a channel. */
export const CHANNEL_PRESENT = {
  probe: async (ctx) => (await channelIds(ctx.session)).length > 0,
  reason: 'the server has no Live TV channel',
};

/** A series must be on now, on a channel the account sees. */
const SERIES_ON_NOW = {
  probe: async (ctx) => (await seriesOnNow(ctx.session)) !== null,
  reason: 'no channel has a series on now',
};

/** A series must be on now, on a channel that keeps playing. */
const SERIES_TO_WATCH = {
  probe: async (ctx) => (await seriesToWatch(ctx.session)) !== null,
  reason: 'no channel that keeps playing has a series on now',
};

/** Changing the channel needs a second one that keeps playing. */
const CHANNELS_TO_CHANGE = {
  probe: async ({ session }) => {
    const stops = await stoppingChannel(session);
    return (await channels(session)).filter(({ Id }) => Id !== stops?.Id).length > 1;
  },
  reason: 'the server has no two channels that keep playing',
};

/** A channel must stop sending video. */
const CHANNEL_THAT_STOPS = {
  probe: async (ctx) => (await stoppingChannel(ctx.session)) !== null,
  reason: 'no channel on the server stops sending video',
};

/** A series must be on that no other run on this server is recording. */
const SERIES_TO_RECORD = {
  probe: async (ctx) => (await seriesToRecord(ctx.admin)) !== null,
  reason: 'no channel has a series on now that nothing is recording',
};

/** The account must be allowed to record. */
const MAY_RECORD = {
  probe: async ({ session }) => {
    const me = await getJson(`${session.serverUrl}/Users/Me`, tokenHeader(session.token));
    return me.Policy.EnableLiveTvManagement === true;
  },
  reason: 'this user may not manage Live TV recordings',
};

/** The guide must have more channels than the favorites filter leaves. */
const CHANNELS_TO_FILTER = {
  probe: async (ctx) => (await channelIds(ctx.session)).length > FAVORITE_CHANNELS,
  reason: `the server has no more than ${FAVORITE_CHANNELS} Live TV channels`,
};

/** The voice search must keep some of the guide's channels and hide others. */
const VOICE_MATCH = {
  probe: async ({ session }) => {
    const words = resolveProgramsQuery();
    const kept = await voiceMatches(session, words, readGuideSoonSeconds() * 1000);
    return kept.length > 0 && kept.length < (await channelIds(session)).length;
  },
  reason:
    `"${resolveProgramsQuery()}" (RTA_PROGRAMS_QUERY) matches none of the channels, ` +
    'or all of them, now or soon',
};

/** The guide must have a program for Search to find. */
const PROGRAM_TO_FIND = {
  probe: async ({ session }) => (await programsFound(session, resolveProgramsQuery())).length > 0,
  reason: `no program in the TV guide matches "${resolveProgramsQuery()}" (RTA_PROGRAMS_QUERY)`,
};

/** The app must offer Manage Subtitles to this user on this server. */
export const SUBTITLES_OFFERED = {
  probe: (ctx) => manageSubtitlesOffered(ctx.session),
  reason: 'user cannot manage subtitles, or the server has no subtitle provider plugin',
};

/** A movie must fill both sections of the panel's "On this item", and a search must find results. */
export const SUBTITLE_RESULTS = {
  probe: async (ctx) => {
    const film = await movieWithBothSubtitles(ctx.session, libraryIdFor(ctx.libraries, 'movies'));
    return film !== null && (await searchSubtitles(ctx.session, film.id)).length > 0;
  },
  reason:
    'no movie has both subtitle files and built-in subtitle tracks, ' +
    'or the subtitle provider finds nothing for it',
};

/** A screen with a `viewer` needs an administrator to make its account. */
export const MAY_MAKE_VIEWER = {
  probe: (ctx) => canMakeViewer(ctx.admin),
  reason: NEEDS_ADMIN,
};

/** An `asAdmin` screen needs an administrator to be drawn as. */
export const HAS_ADMIN = {
  probe: (ctx) => canMakeViewer(ctx.admin),
  reason: 'only an administrator can open this screen, and this user is not one',
};

/** A movie must have what an item details screen shows. */
const filmHas = (need, what) => ({
  probe: async (ctx) =>
    (await filmWith(ctx.session, libraryIdFor(ctx.libraries, 'movies'), need)) !== null,
  reason: `no movie on the server has ${what}`,
});

/** Jellyfin keeps a position for each version of a film from 12.0 (`versionResume.bs`). */
const VERSION_POSITIONS = {
  probe: (ctx) => Number.parseInt(ctx.session.serverVersion, 10) >= 12,
  reason: 'the server is older than 12.0, so it keeps one position for every version of a film',
};

/** A movie must be in a collection, on a server that can say so (`supportsItemCollections`). */
const FILM_IN_COLLECTION = {
  probe: async (ctx) =>
    scopesCollections(ctx.session) &&
    (await filmInCollection(ctx.session, libraryIdFor(ctx.libraries, 'movies'))) !== null,
  reason: 'no movie is in a collection, or the server is older than 12.0',
};

/** The film the similar titles are for must have some. */
const SIMILAR_TITLES = {
  probe: async (ctx) => (await ROW_LISTS.similar(ctx.session, ctx.heroId)).length > 0,
  reason: 'the server finds no title similar to the film this screen opens',
};

/** Home must have the Movies tile the picture selects. */
const MOVIES_LIBRARY = libraryGate({ view: { collectionType: 'movies' } });

/** The gate for a `view` screen: the server must hold a library of its collection type. */
function libraryGate(screen) {
  return {
    probe: (c) => Boolean(libraryIdFor(c?.libraries, screen.view.collectionType)),
    reason: `server has no "${screen.view.collectionType}" library`,
  };
}

/**
 * The first requirement this screen does not meet, or `null` when it meets them all.
 *
 * `requires` takes one gate or a list of them, and lives here rather than in each
 * consumer so the suite and the store orchestrator cannot drift on what "required"
 * means. They are the two callers, and a screen gated in one but not the other is a
 * silent hole. Returning the gate (not a boolean) is what lets each one keep its own
 * precise `reason`: `trickplay` needs both a film and thumbnails, and "one of two
 * preconditions failed" is not an actionable skip message.
 *
 * Gates run in declared order and short-circuit, so a cheap local check can guard an
 * expensive request: `HERO_PRESENT` is a field read and screens it from `TRICKPLAY_DATA`,
 * which would otherwise query the server with an empty item id.
 *
 * A screen with a `view` also needs its library on the server. That gate is checked before
 * the screen's own, so a later gate never runs against a library that is not there.
 * A screen with a `viewer` needs `MAY_MAKE_VIEWER`, checked between the two, unless it is
 * `viewerOptional`, and an `asAdmin` screen needs `HAS_ADMIN` at the same place.
 *
 * @returns {Promise<{probe: Function, reason: string} | null>}
 */
export async function firstUnmetRequirement(screen, ctx) {
  const gates = [
    ...(screen.view ? [libraryGate(screen)] : []),
    ...(screen.viewer && !screen.viewerOptional ? [MAY_MAKE_VIEWER] : []),
    ...(screen.asAdmin ? [HAS_ADMIN] : []),
    ...(screen.requires ? [screen.requires].flat() : []),
  ];
  for (const gate of gates) {
    if (!(await gate.probe(ctx))) return gate;
  }
  return null;
}

/** What the test server's channels play, for the picture behind the live player's controls. */
const channelFrame = (seconds) => ({ film: 'Big Buck Bunny', seconds });

/**
 * A screen over a paused film: `shot` is the film, by what it has, and the second it is paused at.
 * It plays as an account made for it, so no watch history is left on a shared one.
 */
const overFilm = (name, nav, shot, { what, ...options }) =>
  vw(name, nav, 'movies', 'movies', {
    group: 'playback',
    viewer: {},
    requires: filmHas(shot.need, what),
    backdrop: shot,
    ...options,
  });
const CHAPTERS_SHOT = { need: 'chapters', seconds: 1300 };
const VERSIONS_SHOT = { need: 'versions', seconds: 1838 };
const AUDIO_SHOT = { need: 'namedAudioTracks', seconds: 120 };
const SUBTITLES_SHOT = { need: 'subtitles', seconds: 120 };
const REPORT_SHOT = { need: 'widerThanHd', seconds: 60 };

/**
 * A screen of the player's own message or button, reached by a cast from Home. It plays as an
 * account made for it, so no watch history is left on a shared one.
 */
const playerMessage = (name, nav, caption, { backdrop, requires, assert }) =>
  vw(name, nav, 'movies', 'movies', {
    group: 'playback',
    viewer: {},
    caption,
    backdrop,
    requires,
    assert,
  });
const EPISODE_WITH_NEXT = {
  probe: async (ctx) => (await episodeWithNext(ctx.session)) !== null,
  reason: 'no show on the server has two episodes in a row',
};
const EPISODE_WITH_INTRO = {
  probe: async (ctx) => (await findEpisodeWithSegment(ctx.session, 'Intro')) !== null,
  reason: 'no episode on the server has a marked intro',
};
/**
 * A screen of the music player. It plays as an account made for it, so no listening history is left
 * on a shared one.
 */
const musicPlayer = (name, nav, caption, assert) =>
  vw(name, nav, 'music', 'albums', {
    group: 'music',
    viewer: {},
    caption,
    assert,
    requires: ALBUM_TO_PLAY,
  });
const ALBUM_TO_PLAY = {
  probe: async (ctx) => (await albumToPlay(ctx.session)) !== null,
  reason: 'no album on the server has a picture and three songs',
};
const SONG_WITH_LYRICS = {
  probe: async (ctx) => (await songWithLyrics(ctx.session)) !== null,
  reason: 'no song on the server has lyrics, or the server is older than 10.9',
};
const nextEpisodeFrame = async (session) => {
  const { id, runTimeSeconds } = await episodeWithNext(session);
  return { id, seconds: runTimeSeconds - NEXT_EPISODE_SHOT_SECONDS };
};
const introFrame = async (session) => {
  const { id, startSeconds } = await findEpisodeWithSegment(session, 'Intro');
  return { id, seconds: startSeconds + 1 };
};
/** The next episode, a little after its start: its first frames are often black. */
const stillWatchingFrame = async (session) => ({
  id: (await episodeWithNext(session)).nextId,
  seconds: 20,
});

/** The gallery's sections, in order. A screen's `capture.group` is one of these ids. */
export const GROUPS = [
  { id: 'getting-started', title: 'Getting started' },
  { id: 'playback', title: 'Playback' },
  { id: 'movies', title: 'Movies' },
  { id: 'shows', title: 'Shows' },
  { id: 'music', title: 'Music' },
  { id: 'playlists', title: 'Playlists' },
  { id: 'collections', title: 'Collections' },
  { id: 'music-videos', title: 'Music videos' },
  { id: 'photos', title: 'Photos' },
  { id: 'home-videos', title: 'Home videos' },
  { id: 'live-tv', title: 'Live TV' },
  { id: 'item-details', title: 'Item details' },
];

export const SCREENS = [
  // The gallery's first screen, so it is first here.
  {
    name: 'serverSelect',
    state: 'serverSelect',
    assert: assertServersListed,
    capture: { eligible: true, group: 'getting-started', caption: 'Server select' },
  },
  {
    name: 'serverDelete',
    state: 'serverSelect',
    nav: navServerDelete,
    capture: { eligible: true, group: 'getting-started', caption: 'Delete a saved server' },
  },
  {
    name: 'serverUnreachable',
    state: 'serverUnreachable',
    assert: assertServerUnreachable,
    capture: {
      eligible: true,
      group: 'getting-started',
      caption: "A server that can't be reached",
    },
  },
  {
    name: 'userSelect',
    state: 'userSelect',
    assert: assertUserSelect,
    capture: { eligible: true, store: true, group: 'getting-started', caption: 'User select' },
  },
  {
    name: 'userSelectEmpty',
    state: 'userSelect',
    nav: navUserSelectEmpty,
    capture: { eligible: true, group: 'getting-started', caption: 'User select with no users' },
  },
  {
    name: 'signIn',
    state: 'userSelect',
    nav: navSignIn,
    capture: { eligible: true, group: 'getting-started', caption: 'Sign in with a password' },
  },
  {
    name: 'quickConnect',
    state: 'userSelect',
    nav: navQuickConnect,
    requires: QUICK_CONNECT,
    capture: { eligible: true, group: 'getting-started', caption: 'Quick Connect' },
  },
  {
    name: 'home',
    state: 'home',
    ...HOME_BACKDROP_FIXTURE,
    requires: MOVIES_LIBRARY,
    // It moves to the Movies tile, and is not a `nav` so that `npm run measure -- --nav home`
    // still measures Home as it opens.
    assert: assertHomeBackdrop,
    capture: { eligible: true, store: true, group: 'getting-started', caption: 'Home' },
  },
  {
    name: 'userMenu',
    state: 'home',
    nav: navUserMenu,
    assert: assertUserMenu,
    capture: { eligible: true, group: 'getting-started', caption: 'User menu' },
  },
  {
    name: 'homeGearMenu',
    state: 'home',
    nav: navHomeGearMenu,
    capture: { eligible: true, group: 'getting-started', caption: 'Home settings menu' },
  },
  {
    name: 'homeFavorites',
    state: 'home',
    nav: navHomeFavorites,
    ...FAVORITES_FIXTURE,
    capture: { eligible: true, group: 'getting-started', caption: 'Favorites on Home' },
  },
  // No `view` on purpose: the store image is the Movies library as a viewer first opens it,
  // on the app's default tab and layout (the reset before each screen clears any saved one).
  {
    name: 'libraryGrid',
    state: 'home',
    nav: navLibraryGrid,
    capture: { eligible: true, store: true, group: 'movies', caption: 'Movies library' },
  },
  {
    name: 'movieDetails',
    state: 'home',
    nav: navMovieDetails,
    ...RESUME_FIXTURE,
    assert: assertMovieDetails,
    ...DELETE_RIGHT,
    capture: { eligible: true, store: true, group: 'item-details', caption: 'Movie details' },
  },
  {
    name: 'osd',
    state: 'home',
    nav: navOsd,
    ...PLAYBACK_FIXTURE,
    // Seeks by the hero's ITEM ID (`#<heroId>.seek`), so without the film the seek is
    // skipped and the OSD is asserted at whatever position playback reached.
    requires: HERO_PRESENT,
    capture: {
      eligible: true,
      store: true,
      backdrop: true,
      group: 'playback',
      caption: 'Playback controls',
    },
  },
  {
    name: 'trickplay',
    state: 'home',
    nav: navTrickplay,
    ...PLAYBACK_FIXTURE,
    // Seeks to `RTA_CONFIG.seekSeconds` to reveal the filmstrip. Driven into an
    // arbitrary first-by-SortName film that position may be past the end, so this one
    // can fail outright rather than merely read hollow, and the filmstrip itself only
    // exists if the server extracted thumbnails, which is off by default.
    requires: [HERO_PRESENT, TRICKPLAY_DATA],
    // No backdrop injection: Roku's built-in trickPlayBar (the scrubber + position/
    // remaining times) renders BEHIND the Video node's children, so an injected
    // in-film frame would cover it. We accept the un-capturable video plane reading
    // black (realistic for an immediate scrub) and keep the REAL scrubber + times +
    // filmstrip. Movie + scrub position come from RTA_CONFIG (trickplayMovie /
    // trickplaySeekSeconds) so the bar's film + time match the reference.
    capture: {
      eligible: true,
      store: true,
      scope: 'shared',
      group: 'playback',
      caption: 'Seek preview',
    },
  },
  {
    name: 'osdGearMenu',
    state: 'home',
    nav: navOsdGearMenu,
    ...PLAYBACK_FIXTURE,
    // Reached through `navOsd`, which seeks by the hero's item id.
    requires: HERO_PRESENT,
    capture: { eligible: true, group: 'playback', caption: 'Playback settings menu' },
  },
  overFilm('playerChapters', navPlayerList(CHAPTERS_SHOT, 'chapterList'), CHAPTERS_SHOT, {
    what: 'chapters',
    caption: 'Chapter list',
    assert: assertPlayerList('chapters'),
  }),
  overFilm('playerVersions', navPlayerList(VERSIONS_SHOT, 'showVideoSourceMenu'), VERSIONS_SHOT, {
    what: 'two versions',
    caption: 'Switching the version while watching',
    assert: assertPlayerList('versions'),
  }),
  overFilm('playerAudio', navPlayerList(AUDIO_SHOT, 'showAudioMenu'), AUDIO_SHOT, {
    what: 'several audio tracks, one with a name',
    caption: 'Switching the audio track while watching',
    assert: assertPlayerList('audio'),
  }),
  overFilm('playerSubtitles', navPlayerList(SUBTITLES_SHOT, 'showSubtitleMenu'), SUBTITLES_SHOT, {
    what: 'several subtitle tracks',
    caption: 'Switching subtitles while watching',
    assert: assertPlayerList('subtitles'),
  }),
  overFilm('playbackInfo', navPlaybackInfo(REPORT_SHOT), REPORT_SHOT, {
    what: 'a picture wider than 1920 pixels',
    caption: 'Playback info',
    assert: assertPlaybackInfo,
  }),
  {
    ...vw('slowStart', navSlowStart, 'movies', 'movies', HOME_BACKDROP_FIXTURE),
    capture: {
      eligible: true,
      spinner: true,
      group: 'playback',
      caption: 'A video that is slow to start',
    },
  },
  vw('nothingToPlay', navNothingToPlay, 'movies', 'movies', {
    ...HOME_BACKDROP_FIXTURE,
    group: 'playback',
    caption: 'Nothing to play',
  }),
  playerMessage('skipIntro', navSkipIntro, 'Skipping an intro', {
    backdrop: { find: introFrame },
    requires: EPISODE_WITH_INTRO,
    assert: assertSkipIntro,
  }),
  playerMessage('nextEpisode', navNextEpisodeButton, 'Playing the next episode', {
    backdrop: { find: nextEpisodeFrame },
    requires: EPISODE_WITH_NEXT,
    assert: assertNextEpisode,
  }),
  playerMessage('stillWatching', navStillWatching, 'Are you still watching?', {
    backdrop: { find: stillWatchingFrame },
    requires: EPISODE_WITH_NEXT,
    assert: assertStillWatching,
  }),
  playerMessage('playbackError', navPlaybackError, 'A video that could not play', {
    requires: HERO_PRESENT,
    assert: assertPlaybackError,
  }),
  playerMessage('playbackErrorDetails', navPlaybackErrorDetails, 'Why a video could not play', {
    requires: HERO_PRESENT,
    assert: assertPlaybackErrorDetails,
  }),
  musicPlayer('nowPlaying', navNowPlaying, 'Now playing', assertNowPlaying),
  musicPlayer('musicSeek', navMusicSeek, 'Moving to another point in a song', assertMusicSeek),
  musicPlayer('musicRepeat', navMusicRepeat, 'Repeating one song', assertMusicRepeat),
  musicPlayer(
    'musicScreensaver',
    navMusicScreensaver,
    'The screensaver while music plays',
    assertMusicScreensaver,
  ),
  // --- More website-gallery screens (not in the frozen Roku-store 6) -----------
  {
    name: 'settings',
    state: 'home',
    nav: navSettings,
    capture: { eligible: true, group: 'getting-started', caption: 'Settings' },
  },
  {
    name: 'search',
    state: 'home',
    nav: navSearch,
    capture: { eligible: true, group: 'getting-started', caption: 'Search' },
  },
  {
    name: 'searchTyping',
    state: 'home',
    nav: navSearchTyping,
    capture: { eligible: true, group: 'getting-started', caption: 'Search while typing' },
  },
  {
    name: 'searchRecent',
    state: 'home',
    nav: navSearchRecent,
    capture: { eligible: true, group: 'getting-started', caption: 'Recent searches' },
  },
  // The two questions stop before the answer: the next screen seeds the recent searches again.
  {
    name: 'searchRemoveQuestion',
    state: 'home',
    nav: navSearchRemoveQuestion,
    assert: assertSearchRemoveQuestion,
    capture: { eligible: true, group: 'getting-started', caption: 'Removing a recent search' },
  },
  {
    name: 'searchClearQuestion',
    state: 'home',
    nav: navSearchClearQuestion,
    assert: assertSearchClearQuestion,
    capture: { eligible: true, group: 'getting-started', caption: 'Clearing recent searches' },
  },
  {
    name: 'searchNoResults',
    state: 'home',
    nav: navSearchNoResults,
    assert: () => assertSearchMessage({ empty: NOTHING_FOUND_QUERY }),
    capture: { eligible: true, group: 'getting-started', caption: 'A search that finds nothing' },
  },
  {
    name: 'searchFailed',
    state: 'home',
    nav: navSearchFailed,
    assert: () => assertSearchMessage({ failed: FAILED_SEARCH_QUERY }),
    capture: { eligible: true, group: 'getting-started', caption: 'A search that failed' },
  },
  {
    // Subtitle management panel (#750). A child of ItemDetails, not a routed screen: it opens
    // over the detail view rather than replacing it.
    //
    // Fixture-gated: the RTA test server meets both gates and the public demo meets neither, so
    // there both entries skip with a reason.
    name: 'subtitlePanel',
    state: 'home',
    nav: navSubtitleResults,
    // Reaches the panel through the Movies grid, so it needs that library for
    // the same two reasons every library-dependent entry does.
    view: MOVIES_GRID,
    requires: [SUBTITLES_OFFERED, SUBTITLE_RESULTS],
    capture: { eligible: true, group: 'item-details', caption: 'Subtitle search results' },
  },
  {
    name: 'subtitleLanguages',
    state: 'home',
    nav: navSubtitleLanguageList,
    view: MOVIES_GRID,
    requires: [SUBTITLES_OFFERED, SUBTITLE_RESULTS],
    capture: { eligible: true, group: 'item-details', caption: 'Subtitle search languages' },
  },
  // The nav stops at the question and never chooses Delete, because the film is a real one.
  {
    name: 'movieDeleteQuestion',
    state: 'home',
    nav: navDeleteQuestion,
    viewer: { EnableContentDeletion: true },
    capture: { eligible: true, group: 'item-details', caption: 'Delete confirmation' },
  },
  // The nav stops at the question and never chooses Delete, because the file is a real one.
  {
    name: 'subtitleDeleteQuestion',
    state: 'home',
    nav: navSubtitleDeleteQuestion,
    view: MOVIES_GRID,
    asAdmin: true,
    requires: [SUBTITLES_OFFERED, SUBTITLE_RESULTS],
    capture: { eligible: true, group: 'item-details', caption: 'Subtitle delete confirmation' },
  },

  // --- Measurement navs: `npm run measure -- --nav <name>` --------------------
  // No `capture`: these are not screens, they are round trips that end back on
  // Home, and a screenshot of them would be only Home. They are here because
  // `measure.js` resolves `--nav` out of this registry (it is the third consumer
  // after the suite and the store orchestrator), so a measurement nav has nowhere
  // else to live.
  //
  // The first two are a controlled experiment, not two independent screens: they
  // differ only in how many distinct ItemDetails are opened and backed out of before
  // returning. See `navHomeReturn` in lib/nav.js for what the comparison separates.
  //
  // They carry `view` for the two reasons every library-dependent entry does, and the
  // grid walks need both: the landing view is registry-PERSISTED, so without a seed
  // these inherit whichever view a previous test left behind (Genres shows `#genreList`,
  // not `#itemGrid`, and the walk would press at a list that isn't there); and
  // `screens.spec.js` skips a `view` screen whose library the server lacks, which is
  // how a thin demo fixture stays a visible skip instead of a red run.
  { name: 'homeReturn', state: 'home', nav: navHomeReturnBare, view: MOVIES_GRID },
  {
    name: 'homeReturnAfterDetails',
    state: 'home',
    nav: navHomeReturnAfterDetails,
    view: MOVIES_GRID,
  },
  // No `view`: search depends on demo CONTENT matching RTA_CONFIG.searchQuery, not on a
  // library landing, same as the `search` screen entry above.
  { name: 'searchReturn', state: 'home', nav: navSearchReturn },

  // --- Cell-load workloads: `npm run measure -- --measurement cell-load --nav <name>` ---
  // Scripted SCROLLS, not screens. Each opens a cell-bearing screen, travels a fixed
  // distance through it, waits for its cell-load counters to go quiet, and then leaves. The
  // leaving is not politeness, it is what makes `hideTextureManager` publish the counters.
  //
  // They exist because a rebind rate needs a denominator. Every `cell-load` figure recorded
  // before them came from a hand-driven scroll of unknown extent, so no two runs were
  // comparable and no rate had a target; `CELL_SWEEP` in lib/nav.js is now that denominator,
  // and the per-run console line reports the distance actually travelled.
  //
  // They carry `view` for the same reason the round trips above do: the landing view is
  // registry-persisted, so without a seed a grid walk inherits whatever view the last test
  // left and may press at a `#genreList` that has no `#itemGrid`.
  { name: 'cellSweepHome', state: 'home', nav: navCellSweepHome },
  { name: 'cellSweepGrid', state: 'home', nav: navCellSweepGrid, view: MOVIES_GRID },
  { name: 'cellSweepExtras', state: 'home', nav: navCellSweepExtras, view: MOVIES_GRID },
  // No `view`: search depends on server CONTENT matching RTA_CONFIG.searchQuery, not on a
  // library landing, same as the `search` and `searchReturn` entries above.
  { name: 'cellSweepSearch', state: 'home', nav: navCellSweepSearch },
  // No `view`: Home's Favorites tab is not a library. The fixture fixes what it sweeps.
  { name: 'cellSweepFavorites', state: 'home', nav: navCellSweepFavorites, ...FAVORITES_FIXTURE },

  // --- Grid paging workload: `npm run measure -- --measurement item-grid-paging --nav gridScroll` ---
  // A timed scroll through a library grid: did the user end up waiting at the last loaded row?
  // Runs in the suite like every nav here, so a nav that breaks goes red rather than rotting.
  // The probe it replaces was deleted and could not be re-run. `view` for the same reason as
  // the cell sweeps above.
  { name: 'gridScroll', state: 'home', nav: navGridScroll, view: MOVIES_GRID },

  // --- Library grids: one screen per VIEW per library type --------------------
  // The landing view is seeded deterministically (display.<id>.defaultTab) so the
  // capture never depends on whatever view is stickily persisted on the device.
  // `view.collectionType` is stable; the library id is resolved at runtime.
  // The Movies tab here is seeded; the store `libraryGrid` is not, so it shows the library
  // as a viewer first opens it (the default tab and layout).
  // Seeded by tab id (source/GridView/libraryTab.bs).
  vw('moviesLibraryGrid', navLibraryGrid, 'movies', 'movies', {
    group: 'movies',
    caption: 'Movies tab',
  }),
  // The grid sizes a viewer can pick, beside the default (7 per row) above
  vw('moviesLibraryDense', navLibraryGrid, 'movies', 'movies', {
    group: 'movies',
    caption: 'More movies per row',
    columns: 10,
    titles: false,
  }),
  vw('moviesLibraryLarge', navLibraryGrid, 'movies', 'movies', {
    group: 'movies',
    caption: 'Larger posters',
    columns: 5,
    titles: true,
  }),
  vw('moviesLibraryStudios', navLibraryGrid, 'movies', 'studios', {
    group: 'movies',
    caption: 'Movie studios',
  }),
  vw('moviesLibraryGenres', navLibraryGrid, 'movies', 'genres', {
    group: 'movies',
    caption: 'Movie genres',
    assert: assertGenreRowsOwnTheirItems,
  }),
  vw('moviesLibraryGearMenu', navLibraryGearMenu('movies'), 'movies', 'movies', {
    group: 'movies',
    caption: 'Movies settings menu',
  }),
  vw('moviesLibrarySortMenu', navLibraryChipMenu('movies', 'sort'), 'movies', 'movies', {
    group: 'movies',
    caption: 'Movies sort menu',
  }),
  vw('moviesLibraryFilterMenu', navLibraryChipMenu('movies', 'filter'), 'movies', 'movies', {
    group: 'movies',
    caption: 'Movies filter menu',
  }),
  {
    ...vw('moviesLibraryFavorites', navLibraryFavorites('movies'), 'movies', 'movies', {
      group: 'movies',
      caption: 'Favorite movies',
    }),
    ...FAVORITES_FIXTURE,
  },
  vw('moviesLibraryCollections', navLibraryGrid, 'movies', 'collections', {
    group: 'movies',
    caption: 'Movie collections',
    requires: collectionsIn('movies'),
    assert: assertGridListing('BoxSet'),
  }),
  vw('tvLibraryShows', navTvLibrary, 'tvshows', 'shows', { group: 'shows', caption: 'Shows tab' }),
  // The tab's content depends on the demo's series metadata, which is not always present,
  // so the screen is gated on the library having a network.
  vw('tvLibraryNetworks', navTvLibrary, 'tvshows', 'networks', {
    group: 'shows',
    caption: 'TV networks',
    requires: TV_NETWORK_PRESENT,
  }),
  vw('tvLibraryGenres', navTvLibrary, 'tvshows', 'genres', {
    group: 'shows',
    caption: 'TV genres',
  }),
  vw('tvLibraryGearMenu', navLibraryGearMenu('tvshows'), 'tvshows', 'shows', {
    group: 'shows',
    caption: 'Shows settings menu',
  }),
  vw('tvLibrarySortMenu', navLibraryChipMenu('tvshows', 'sort'), 'tvshows', 'shows', {
    group: 'shows',
    caption: 'Shows sort menu',
  }),
  vw('tvLibraryFilterMenu', navLibraryChipMenu('tvshows', 'filter'), 'tvshows', 'shows', {
    group: 'shows',
    caption: 'Shows filter menu',
  }),
  {
    ...vw('tvLibraryFavorites', navLibraryFavorites('tvshows'), 'tvshows', 'shows', {
      group: 'shows',
      caption: 'Favorite shows',
    }),
    ...FAVORITES_FIXTURE,
  },
  vw('tvLibraryCollections', navTvLibrary, 'tvshows', 'collections', {
    group: 'shows',
    caption: 'TV collections',
    requires: collectionsIn('tvshows'),
    assert: assertGridListing('BoxSet'),
  }),
  vw('musicLibraryAlbumArtists', navMusicLibrary, 'music', 'albumartists', {
    group: 'music',
    caption: 'Album artists',
  }),
  vw('musicLibraryAlbums', navMusicLibrary, 'music', 'albums', {
    group: 'music',
    caption: 'Albums',
  }),
  vw('musicLibraryArtists', navMusicLibrary, 'music', 'artists', {
    group: 'music',
    caption: 'Artists',
  }),
  vw('musicLibraryGenres', navMusicLibrary, 'music', 'genres', {
    group: 'music',
    caption: 'Music genres',
  }),
  vw('musicLibraryGearMenu', navLibraryGearMenu('music'), 'music', 'albumartists', {
    group: 'music',
    caption: 'Music settings menu',
  }),
  vw('musicLibrarySortMenu', navLibraryChipMenu('music', 'sort'), 'music', 'albumartists', {
    group: 'music',
    caption: 'Music sort menu',
  }),
  vw('musicLibraryFilterMenu', navLibraryChipMenu('music', 'filter'), 'music', 'albumartists', {
    group: 'music',
    caption: 'Music filter menu',
  }),
  // Nothing is seeded for a playlists library: the reset before each screen leaves it on
  // its first tab, Playlists.
  vw('playlistsLibrary', navPlaylistsLibrary, 'playlists', '', {
    group: 'playlists',
    caption: 'Playlists library',
  }),
  vw('playlistsLibraryGearMenu', navLibraryGearMenu('playlists'), 'playlists', '', {
    group: 'playlists',
    caption: 'Playlists settings menu',
  }),
  vw('playlistsLibrarySortMenu', navLibraryChipMenu('playlists', 'sort'), 'playlists', '', {
    group: 'playlists',
    caption: 'Playlists sort menu',
  }),
  vw('playlistsLibraryFilterMenu', navLibraryChipMenu('playlists', 'filter'), 'playlists', '', {
    group: 'playlists',
    caption: 'Playlists filter menu',
  }),

  vw('collectionsLibrary', navLibrary('boxsets'), 'boxsets', 'collections', {
    group: 'collections',
    caption: 'Collections library',
    requires: itemsIn('boxsets'),
    assert: assertGridListing(),
  }),
  vw('musicVideosLibrary', navLibrary('musicvideos'), 'musicvideos', 'musicvideos', {
    group: 'music-videos',
    caption: 'Music videos tab',
    requires: itemsIn('musicvideos', 'MusicVideo'),
    assert: assertGridListing('MusicVideo'),
  }),
  vw('musicVideosFolders', navLibrary('musicvideos'), 'musicvideos', 'folders', {
    group: 'music-videos',
    caption: 'Music video folders',
    requires: itemsIn('musicvideos'),
    assert: assertGridListing(),
  }),
  vw('musicVideoDetails', navMusicVideoPage, 'musicvideos', 'musicvideos', {
    group: 'music-videos',
    caption: "A music video's page",
    requires: MUSIC_VIDEO_TO_OPEN,
    assert: assertMusicVideoPage,
    ...DELETE_RIGHT,
  }),
  // A library of photos and one of home videos have the same collection type and are drawn as a
  // folder, with no tabs, so nothing is seeded for either.
  vw('photosLibrary', navLibrary('homevideos'), 'homevideos', '', {
    group: 'photos',
    caption: 'Photos library',
    requires: PHOTOS_PRESENT,
    assert: assertGridListing(),
  }),
  vw('photoAlbum', navPhotoAlbum, 'homevideos', '', {
    group: 'photos',
    caption: "A photo album's page",
    requires: PHOTO_ALBUM,
    assert: assertPhotoAlbum,
  }),
  vw('photoPage', navPhotoPage, 'homevideos', '', {
    group: 'photos',
    caption: "A photo's page",
    requires: PHOTO_WITH_CAMERA,
    assert: assertPhotoPage,
    ...DELETE_RIGHT,
  }),
  vw('photoViewer', navPhotoViewer, 'homevideos', '', {
    group: 'photos',
    caption: 'A photo on the whole screen',
    requires: PHOTO_WITH_CAMERA,
    assert: assertPhotoViewer,
  }),
  vw('homeVideosLibrary', navHomeVideoFolder, 'homevideos', '', {
    group: 'home-videos',
    caption: 'A folder of home videos',
    requires: HOME_VIDEO_FOLDER_PRESENT,
    assert: assertGridListing(),
  }),
  vw('homeVideoDetails', navHomeVideoPage, 'homevideos', '', {
    group: 'home-videos',
    caption: "A home video's page",
    requires: HOME_VIDEO_TO_OPEN,
    assert: assertHomeVideoPage,
    ...DELETE_RIGHT,
  }),
  vw('liveTvChannels', navLibrary('livetv'), 'livetv', 'channels', {
    group: 'live-tv',
    caption: 'TV channels',
    requires: CHANNEL_PRESENT,
    assert: assertChannelGrid,
  }),
  vw('liveTvGuide', navTvGuide, 'livetv', 'guide', {
    group: 'live-tv',
    caption: 'TV guide',
    requires: CHANNEL_PRESENT,
    assert: assertGuideRows,
  }),
  vw('guideProgramDetails', navGuideProgram, 'livetv', 'guide', {
    group: 'live-tv',
    caption: "A program's details in the TV guide",
    requires: [SERIES_ON_NOW, MAY_RECORD],
    assert: assertGuideProgram,
  }),
  vw('guideFavorites', navGuideFavorites, 'livetv', 'guide', {
    group: 'live-tv',
    caption: 'Favorite channels in the TV guide',
    viewer: {},
    requires: CHANNELS_TO_FILTER,
    setup: favoriteTwoChannels,
    assert: assertGuideFavorites,
  }),
  vw('guideVoiceSearch', navGuideVoiceSearch, 'livetv', 'guide', {
    group: 'live-tv',
    caption: 'Voice search in the TV guide',
    requires: VOICE_MATCH,
    assert: assertGuideVoiceSearch,
  }),
  vw('channelPage', navChannelPage, 'livetv', 'channels', {
    group: 'live-tv',
    caption: "A channel's page",
    requires: SERIES_ON_NOW,
    assert: assertChannelPage,
  }),
  {
    ...vw('livePlayer', navLivePlayer, 'livetv', 'channels', {
      requires: SERIES_TO_WATCH,
      assert: assertLivePlayer,
    }),
    capture: {
      eligible: true,
      backdrop: channelFrame(150),
      group: 'live-tv',
      caption: 'Watching a live channel',
    },
  },
  {
    ...vw('liveChangeChannel', navLiveChangeChannel, 'livetv', 'channels', {
      requires: [SERIES_TO_WATCH, CHANNELS_TO_CHANGE],
      assert: assertLivePlayer,
    }),
    capture: {
      eligible: true,
      backdrop: channelFrame(340),
      group: 'live-tv',
      caption: 'Changing the channel',
    },
  },
  {
    ...vw('liveBehind', navLiveBehind, 'livetv', 'channels', {
      requires: SERIES_TO_WATCH,
      assert: assertLivePlayer,
    }),
    capture: {
      eligible: true,
      backdrop: channelFrame(290),
      group: 'live-tv',
      caption: 'Going back to live',
    },
  },
  {
    ...vw('liveChannelStopped', navLiveChannelStopped, 'livetv', 'channels', {
      requires: CHANNEL_THAT_STOPS,
      assert: assertChannelStopped,
    }),
    capture: {
      eligible: true,
      group: 'live-tv',
      caption: 'A channel that stopped',
    },
  },
  {
    name: 'programPage',
    state: 'home',
    nav: navProgramPage,
    requires: SERIES_ON_NOW,
    assert: assertProgramPage,
    capture: { eligible: true, group: 'live-tv', caption: "A program's page" },
  },
  {
    name: 'homeOnNow',
    state: 'home',
    nav: navHomeRow('livetv', 'Program'),
    requires: SERIES_ON_NOW,
    assert: assertOnNow,
    capture: { eligible: true, group: 'live-tv', caption: 'On Now on Home' },
  },
  {
    name: 'homeActiveRecordings',
    state: 'home',
    nav: navHomeRow('activeRecordings', 'Recording'),
    requires: SERIES_TO_RECORD,
    ...RECORDING_FIXTURE,
    assert: assertActiveRecordings,
    capture: { eligible: true, group: 'live-tv', caption: 'Active recordings on Home' },
  },
  {
    name: 'recordingPage',
    state: 'home',
    nav: navRecordingPage,
    requires: SERIES_TO_RECORD,
    ...RECORDING_FIXTURE,
    assert: assertRecordingPage,
    capture: { eligible: true, group: 'live-tv', caption: "A recording's page" },
  },
  {
    name: 'searchPrograms',
    state: 'home',
    nav: navSearchPrograms,
    requires: PROGRAM_TO_FIND,
    assert: assertSearchPrograms,
    capture: { eligible: true, group: 'live-tv', caption: 'TV programs in Search' },
  },

  // --- Per-item-type detail screens (Movie detail is `movieDetails`, above) ----
  // Each opens the first tile of its (view-seeded) library as a representative.
  vw('seriesDetails', navSeriesDetails, 'tvshows', 'shows', {
    group: 'item-details',
    caption: 'Series details',
    assert: assertSeriesDetails,
    ...DELETE_RIGHT,
    setup: markFirstEpisodeWatched,
  }),
  vw('seasonDetails', navSeasonDetails, 'tvshows', 'shows', {
    group: 'item-details',
    caption: 'Season details',
    assert: assertDeleteButton,
    ...DELETE_RIGHT,
    setup: markFirstEpisodeWatched,
  }),
  vw('episodeDetails', navEpisodeDetails, 'tvshows', 'shows', {
    group: 'item-details',
    caption: 'Episode details',
    assert: assertDeleteButton,
    ...DELETE_RIGHT,
    setup: markFirstEpisodeWatched,
  }),
  vw('musicAlbumDetails', navAlbumDetails, 'music', 'albums', {
    group: 'item-details',
    caption: 'Album details',
    assert: assertMusicPage,
    ...DELETE_RIGHT,
  }),
  vw('musicArtistDetails', navMusicDetail, 'music', 'artists', {
    group: 'item-details',
    caption: 'Artist details',
    assert: assertDeleteButton,
    ...DELETE_RIGHT,
  }),
  vw('audioDetails', navAudioDetails, 'music', 'albums', {
    group: 'item-details',
    caption: 'Song details',
    assert: assertMusicPage,
    ...DELETE_RIGHT,
  }),
  vw('songLyrics', navSongLyrics, 'music', 'albums', {
    group: 'item-details',
    caption: "A song's lyrics",
    requires: SONG_WITH_LYRICS,
    assert: assertSongLyrics,
  }),
  vw('playlistDetails', navPlaylistDetails, 'playlists', '', {
    group: 'item-details',
    caption: 'Playlist details',
    assert: assertDeleteButton,
    ...DELETE_RIGHT,
    ...OWN_PLAYLIST_FIXTURE,
  }),
  // Person detail (movie -> Cast & Crew extras row -> first person), chained through the
  // movie navs.
  {
    name: 'personDetails',
    state: 'home',
    nav: navPersonDetails,
    capture: { eligible: true, group: 'item-details', caption: 'Cast member details' },
  },

  // --- Parts of a details page ------------------------------------------------
  // Each opens a film chosen by what it has (`lib/detail-content.js`). The row titles are
  // locale/custom/en_US.json LabelChapters, LabelAdditionalParts, LabelCastCrew and
  // LabelSpecialFeatures: only the English gallery draws these screens.
  vw('movieOverview', navFullOverview, 'movies', 'movies', {
    group: 'item-details',
    caption: 'Full overview',
    requires: filmHas('overview', 'an overview'),
    assert: assertFullOverview,
  }),
  vw('movieVersionMenu', navTrackMenu('versions', 'videoDropdown'), 'movies', 'movies', {
    group: 'item-details',
    caption: 'Version menu',
    viewer: {},
    requires: [VERSION_POSITIONS, filmHas('versions', 'two versions')],
    setup: stopSecondVersionPartway,
    assert: assertVersionMenu,
  }),
  vw('movieAudioMenu', navTrackMenu('namedAudioTracks', 'audioDropdown'), 'movies', 'movies', {
    group: 'item-details',
    caption: 'Audio menu',
    requires: filmHas('namedAudioTracks', 'several audio tracks, one with a name'),
    assert: assertAudioMenu,
  }),
  vw('movieSubtitleMenu', navTrackMenu('subtitles', 'subtitleDropdown'), 'movies', 'movies', {
    group: 'item-details',
    caption: 'Subtitle menu',
    requires: filmHas('subtitles', 'several subtitle tracks'),
    assert: assertTrackMenu('subtitleDropdown'),
  }),
  vw('movieTrailerButton', navTrailerButton, 'movies', 'movies', {
    group: 'item-details',
    caption: 'Trailer button',
    requires: filmHas('trailer', 'a trailer of its own'),
  }),
  vw('seriesSeasons', navSeasonsRow, 'tvshows', 'shows', {
    group: 'item-details',
    caption: 'Seasons of a show',
    assert: assertDetailRow('seasons'),
  }),
  vw('seasonEpisodes', navEpisodesRow, 'tvshows', 'shows', {
    group: 'item-details',
    caption: 'Episodes of a season',
    assert: assertDetailRow('episodes'),
  }),
  // The second chapter: a film's first one often starts on a studio's logo or a black frame.
  vw('movieChapters', navFilmRow('chapters', 'Chapters', { tile: 1 }), 'movies', 'movies', {
    group: 'item-details',
    caption: 'Chapters',
    requires: filmHas('chapters', 'chapters'),
    assert: assertDetailRow('chapters', { field: 'playbackPositionTicks' }),
  }),
  vw('movieParts', navFilmRow('parts', 'Additional Parts'), 'movies', 'movies', {
    group: 'item-details',
    caption: 'Additional parts',
    requires: filmHas('parts', 'several parts'),
    assert: assertDetailRow('parts'),
  }),
  vw('movieCast', navFilmRow('cast', 'Cast & Crew'), 'movies', 'movies', {
    group: 'item-details',
    caption: 'Cast and crew',
    requires: filmHas('cast', 'a cast'),
    assert: assertDetailRow('cast'),
  }),
  vw(
    'movieSpecialFeatures',
    navFilmRow('specialFeatures', 'Special Features'),
    'movies',
    'movies',
    {
      group: 'item-details',
      caption: 'Special features',
      requires: filmHas('specialFeatures', 'a special feature'),
      assert: assertDetailRow('specialFeatures'),
    },
  ),
  vw('movieCollections', navItemCollectionsRow, 'movies', 'movies', {
    group: 'item-details',
    caption: 'Collections a movie is in',
    requires: FILM_IN_COLLECTION,
    assert: assertDetailRow('collections'),
  }),
  vw('movieSimilar', navMoreLikeThisRow, 'movies', 'movies', {
    group: 'item-details',
    caption: 'More like this',
    requires: [HERO_PRESENT, SIMILAR_TITLES],
    assert: assertDetailRow('similar', { pageSize: SIMILAR_LIMIT }),
  }),
  // A collection's own row is its first (`extrasRows.plan`).
  vw('collectionDetails', navCollectionDetails, 'boxsets', 'collections', {
    group: 'item-details',
    caption: 'Collection details',
    requires: itemsIn('boxsets'),
    assert: assertDetailRow('collectionItems', { row: 0 }),
  }),
];
