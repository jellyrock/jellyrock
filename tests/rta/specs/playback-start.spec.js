/**
 * A playback start on a server that is slow to answer, driven through the request-failure
 * switch's `slow` rule (`rtaFailRequests`). Every start opens a playback-start app wait
 * (`QueueManager.beginPlaybackStart`), a Promise that the player ends when it holds a stream,
 * and that anything else ending the start fails, so the spinner follows the start rather than
 * whichever stop ran last:
 *
 *  - Back mid-start from details or from a grid takes the spinner with it, and leaves the
 *    remote live. The details case also checks the wait rejection reaches the console;
 *  - before any player exists the start holds the remote (AppWaitHost): Back cancels it and
 *    shows the screen Play was pressed on again, as Back from the player does, so a Series
 *    "Play all" never begins; and a second press is ignored rather than starting a second
 *    launch;
 *  - a slow start says it is still loading;
 *  - Play on a library the server is slow to list still plays it, and Back while it waits
 *    frees the request's pool slot (#811);
 *  - a quick play or shuffle whose read fails says so in a toast and shows the screen again,
 *    one the server answers empty says there is nothing to play, and Back while one waits
 *    says nothing (QueueManager.showNothingToPlay);
 *  - a series whose resume read fails stops there and says so, rather than start the next
 *    episode instead (QuickPlayTask.doSeries).
 *
 * The grid and "Play all" cases were each measured wrong on an Ultra (2026-09-26) before
 * playback-start waits: the spinner stayed up over the grid and Home 35 s after Back, with the
 * scene holding the remote disabled; and "Play all" started the series 8 s after the viewer had
 * backed out to the grid. Before the start held the remote, Back from a start with no player
 * yet left the screen Play was pressed on, one step further back than Back from the player.
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { beforeAll, it, expect } from 'vitest';
import { CONSOLE_CAPTURE_GAP } from '../../../scripts/lib/console-capture.js';
import { RTA_CONFIG } from '../config.js';
import { authenticate, getHero, getLibraries, libraryIdFor } from '../lib/jellyfin.js';
import { seedHome, seedLibraryLanding, assertSeedTookEffect } from '../lib/seed.js';
import { hardRelaunch } from '../lib/driver.js';
import { invalidateLaunch, startFrom } from '../lib/launch.js';
import { failRequests, heldRequests } from '../lib/failRequests.js';
import { Key, fieldIs, press, read, see, toast } from '../lib/verbs.js';
import {
  appWait,
  audioPlayer,
  home,
  itemDetails,
  libraryGrid,
  videoPlayer,
} from '../lib/screens/index.js';

const LOCALE = RTA_CONFIG.languages[0];
// locale/custom/en_US.json MessageQuickPlayFailed, MessageQuickPlayEmpty and MessageShuffleFailed.
const QUICK_PLAY_FAILED = "Couldn't load that. Try again.";
const QUICK_PLAY_EMPTY = 'Nothing to play here.';
const SHUFFLE_FAILED = "Couldn't load the shuffle. Try again.";
// Under a default-limit request's own wait (timeouts.API_WAIT_MS, 12 s), so the rule is
// honored exactly and the answer still arrives: long enough to press Back into, short enough
// that a start nobody stopped would reach its player inside the spec.
const HOLD_MS = 8000;
// Play on a whole library asks the server for its items at random, which a large library on a
// slow server takes past an ordinary request's limit (#811). Past that request's wait
// (timeouts.API_WAIT_MS, 12 s), inside the library query's own.
const SLOW_LIBRARY_MS = 20000;
// Far longer than the spec waits for the slot to come back, so only a stop can free it.
const HELD_LIBRARY_MS = 90000;
const APP_LAUNCH = /^------ Running dev '[^\r\n]*\r?\n/gm;
const WAIT_REJECTED =
  /^INFO file:\/\/[^\r\n]*[/\\]AppWaitHost\.bs:\d+[ \t]+App wait failed kind playbackStart\b[^\r\n]*\r?\n/m;

let ctx;

beforeAll(async () => {
  const session = await authenticate(RTA_CONFIG.server);
  const libraries = await getLibraries(session);
  const hero = await getHero(session, libraryIdFor(libraries, 'movies'));
  ctx = { heroIndex: hero.index, heroId: hero.id, session, libraries };
});

async function freshApp() {
  await startFrom({
    key: 'home',
    seed: () => seedHome(ctx.session, LOCALE),
    expectedServer: ctx.session.serverUrl,
    label: 'playback-start',
  });
}

const movies = () => libraryIdFor(ctx.libraries, 'movies');
const tvshows = () => libraryIdFor(ctx.libraries, 'tvshows');

const onScreen = (subtype) => fieldIs('subtype()', (v) => v === subtype);

/**
 * Whether the active screen can be seen: neither hidden (`visible`) nor faded out (`opacity`).
 * Both, because what matters is what the viewer sees, not which field did the hiding.
 */
async function activeScreenShows() {
  const { visible, opacity } = await read({ visible: 'visible', opacity: 'opacity' });
  return visible === true && opacity === 1;
}

/** The spinner is gone, the scene does not hold the remote, and the screen shows again. */
async function expectStartEndedOn(label) {
  await see(appWait.spinnerGone, {
    timeout: 3000,
    interval: 250,
    label: `no spinner over ${label} once Back left the start`,
  });
  expect((await appWait.shell()).remoteDisabled, `remote live on ${label}`).toBe(false);
  expect(await activeScreenShows(), `${label} shown again`).toBe(true);
}

async function playbackStartConsoleStatus(file, launchOffset, backOffset) {
  const chunks = [];
  for await (const chunk of createReadStream(file, { start: launchOffset })) {
    chunks.push(chunk);
  }
  const capture = Buffer.concat(chunks);
  const beforeBackLength = backOffset - launchOffset;
  const beforeBack = capture.subarray(0, beforeBackLength).toString();
  const afterBack = capture.subarray(beforeBackLength).toString();
  if (
    capture.length < beforeBackLength ||
    beforeBack.includes(CONSOLE_CAPTURE_GAP) ||
    afterBack.includes(CONSOLE_CAPTURE_GAP)
  ) {
    return 'console capture interrupted';
  }
  if (beforeBack.match(APP_LAUNCH)?.length !== 1 || afterBack.match(APP_LAUNCH)) {
    return 'console capture did not see one fresh app launch before Back';
  }
  return WAIT_REJECTED.test(afterBack)
    ? 'AppWaitHost logged the rejection'
    : 'AppWaitHost rejection missing';
}

async function startSeriesPlayAll(rule) {
  await freshApp();
  await itemDetails.arrive({ kind: 'series', ctx });
  await itemDetails.focusButton('playButton');
  await see(itemDetails.buttons, { timeout: 8000, label: 'Play all focused' });
  await failRequests([rule]);
  await press(Key.Ok, {
    causes: heldRequests(1),
    timeout: 10000,
    interval: 250,
    label: "the series' episode list is on a pool slot",
  });
  const shell = await appWait.shell();
  expect(shell.spinner, 'spinner up while the episodes load').toBe(true);
  expect(await activeScreenShows(), 'details hidden behind the backdrop, as before').toBe(false);
  await see(appWait.holdsRemote, { timeout: 5000, label: 'the start holds the remote' });
}

it('Back mid-start from details ends the start', async () => {
  const consoleFile = process.env.RTA_CONSOLE_LOG;
  expect(consoleFile, 'the RTA runner supplies the device console capture path').toBeTruthy();
  const launchOffset = (await stat(consoleFile)).size;
  invalidateLaunch('the console check counts a fresh launch');
  await freshApp();
  await failRequests([{ prefix: 'playbackInfo', kind: 'slow', ms: HOLD_MS, times: 1 }]);
  await itemDetails.arrive({ kind: 'movie', ctx });
  await see(itemDetails.buttons, {
    timeout: 15000,
    interval: 500,
    label: 'details play/resume button',
  });
  await press(Key.Ok, {
    causes: heldRequests(1),
    timeout: 10000,
    interval: 250,
    label: 'the playback info request is on a pool slot',
  });
  const shell = await appWait.shell();
  expect(shell.spinner, 'spinner up while the start waits').toBe(true);
  expect(shell.remoteDisabled, 'a start does not lock the whole remote').toBe(false);

  const backOffset = (await stat(consoleFile)).size;
  await press(Key.Back, {
    causes: appWait.spinnerGone,
    timeout: 5000,
    interval: 250,
    label: 'no spinner over details once Back left the start',
  });
  await see(onScreen('ItemDetails'), { timeout: 15000, interval: 250, label: 'back on details' });
  await expectStartEndedOn('details');
  await expect
    .poll(() => playbackStartConsoleStatus(consoleFile, launchOffset, backOffset), {
      message: 'the playback-start rejection should reach the current app console after Back',
      timeout: 5000,
    })
    .toBe('AppWaitHost logged the rejection');
});

// Play on a song's own details opens the audio player, as a song tapped anywhere else does.
// The details screen once opened the video player route directly instead of asking the queue
// which player the item needs.
it("Play on a song's details opens the audio player", async () => {
  invalidateLaunch('the Albums seed launches directly');
  const expectedServer = await seedHome(ctx.session, LOCALE);
  // itemDetails.arrive for a song walks Albums -> album -> song, so the music library must land on Albums.
  const landing = await seedLibraryLanding(
    ctx.session,
    libraryIdFor(ctx.libraries, 'music'),
    'albums',
  );
  await hardRelaunch();
  await assertSeedTookEffect(expectedServer, 'playback-start', { landing });
  await itemDetails.arrive({ kind: 'song', ctx });
  await itemDetails.focusButton('playButton');
  await press(Key.Ok, {
    causes: audioPlayer.open,
    timeout: 15000,
    interval: 250,
    label: 'Play on a song opens the audio player',
  });
  await audioPlayer.stop();
});

it('Back mid-start from a grid ends the start', async () => {
  await freshApp();
  await libraryGrid.arrive({ collectionType: 'movies', libraryId: movies() });
  await see(libraryGrid.focused, { timeout: 15000, label: 'movie grid focused' });
  await failRequests([{ prefix: 'playbackInfo', kind: 'slow', ms: HOLD_MS, times: 1 }]);
  await press(Key.Play, {
    causes: heldRequests(1),
    timeout: 10000,
    interval: 250,
    label: 'the playback info request is on a pool slot',
  });
  expect((await appWait.shell()).spinner, 'spinner up while the start waits').toBe(true);

  await press(Key.Back, {
    causes: appWait.spinnerGone,
    timeout: 5000,
    interval: 250,
    label: 'no spinner over the grid once Back left the start',
  });
  await see(onScreen('BaseGridView'), { timeout: 15000, interval: 250, label: 'back on the grid' });
  await expectStartEndedOn('the grid');
});

it('Back during a Series "Play all" cancels it and stays on the series', async () => {
  await startSeriesPlayAll({ prefix: 'qp_playAllSeries', kind: 'slow', ms: HOLD_MS, times: 1 });

  await press(Key.Back, {
    causes: appWait.spinnerGone,
    timeout: 5000,
    interval: 250,
    label: 'no spinner over the series details once Back left the start',
  });
  await expectStartEndedOn('the series details');
  expect((await read({ view: 'subtype()' })).view, 'still on the series details').toBe(
    'ItemDetails',
  );
  await see(itemDetails.buttons, { timeout: 5000, label: 'focus back on the buttons' });

  await see(heldRequests(0), {
    timeout: HOLD_MS + 5000,
    interval: 250,
    label: 'the episode list answered',
  });
  // Proving a non-event: before this fix the answer started the series a moment after it
  // landed. No app field reports that a launch did not happen, so the window is checked on
  // every tick instead.
  await see(onScreen('ItemDetails'), {
    for: 3000,
    label: 'still on the series details, nothing playing',
  });
});

it('Back mid-start from the TV grid cancels it and stays on the grid', async () => {
  await freshApp();
  await libraryGrid.arrive({ collectionType: 'tvshows', libraryId: tvshows() });
  await see(libraryGrid.focused, { timeout: 15000, label: 'TV grid focused' });
  // A series tile expands into its queue on a QuickPlayTask, whose first request is the
  // series' resume lookup: held, no player exists yet.
  await failRequests([{ prefix: 'qp_seriesResume', kind: 'slow', ms: HOLD_MS, times: 1 }]);
  await press(Key.Play, {
    causes: heldRequests(1),
    timeout: 10000,
    interval: 250,
    label: "the series' resume lookup is on a pool slot",
  });
  expect((await appWait.shell()).spinner, 'spinner up while the series expands').toBe(true);
  await see(appWait.holdsRemote, { timeout: 5000, label: 'the start holds the remote' });

  await press(Key.Back, {
    causes: appWait.spinnerGone,
    timeout: 5000,
    interval: 250,
    label: 'no spinner over the TV grid once Back left the start',
  });
  await expectStartEndedOn('the TV grid');
  expect((await read({ view: 'subtype()' })).view, 'still on the TV grid').toBe('BaseGridView');
  await see(libraryGrid.focused, { timeout: 5000, label: 'focus back in the grid' });
});

it('a second press while a start waits is ignored', async () => {
  // Held twice: a second launch would hold a second request while the first still waits.
  await startSeriesPlayAll({ prefix: 'qp_playAllSeries', kind: 'slow', ms: HOLD_MS, times: 2 });

  // A second launch would hold a second request while the first still waits, so the count
  // never passes 1 when the press started nothing.
  await press(Key.Ok, {
    causes: heldRequests(0),
    while: fieldIs('rtaHeldRequests', (v) => (v ?? 0) <= 1, { from: 'global' }),
    timeout: HOLD_MS + 5000,
    interval: 250,
    label: 'the one episode-list request answered, and the second press started nothing',
  });

  await see(videoPlayer.open, {
    timeout: 15000,
    interval: 250,
    label: 'the series plays once its episode list lands',
  });
  await see(appWait.spinnerGone, {
    timeout: 20000,
    interval: 250,
    label: 'the spinner gone once the stream loads',
  });
  await see(videoPlayer.focused, {
    timeout: 5000,
    interval: 250,
    label: 'the player took the remote back',
  });
  await videoPlayer.stop();
});

it('a slow start says it is still loading, then plays', async () => {
  await freshApp();
  // Past the first stage (loadingStages.STILL_LOADING_MS, 8 s), under the request's own limit.
  await failRequests([{ prefix: 'playbackInfo', kind: 'slow', ms: 11000, times: 1 }]);
  await itemDetails.arrive({ kind: 'movie', ctx });
  await see(itemDetails.buttons, {
    timeout: 15000,
    interval: 500,
    label: 'details play/resume button',
  });
  await press(Key.Ok, {
    causes: heldRequests(1),
    timeout: 10000,
    interval: 250,
    label: 'the playback info request is on a pool slot',
  });
  await see(appWait.stillLoading, {
    timeout: 12000,
    interval: 500,
    label: '"Still loading" under the spinner',
  });
  await see(appWait.spinnerGone, {
    timeout: 15000,
    interval: 250,
    label: 'the spinner gone once the stream loads',
  });
  expect((await read({ view: 'subtype()' })).view, 'the player took the start').toBe(
    'PlayerHostView',
  );
  await videoPlayer.stop();
});

it('Play on a library the server is slow to list still plays it', async () => {
  await freshApp();
  await failRequests([
    { prefix: 'qp_videoContainerMovies', kind: 'slow', ms: SLOW_LIBRARY_MS, times: 1 },
  ]);
  await home.playLibrary({ collectionType: 'movies', libraryId: movies() });
  await see(heldRequests(1), {
    timeout: 10000,
    interval: 250,
    label: "the library's items are on a pool slot",
  });
  await see(appWait.stillLoading, {
    timeout: 12000,
    interval: 500,
    label: '"Still loading" under the spinner',
  });
  await see(videoPlayer.open, {
    timeout: SLOW_LIBRARY_MS + 15000,
    interval: 500,
    label: 'the library plays once its items land',
  });
  await see(appWait.spinnerGone, {
    timeout: 20000,
    interval: 250,
    label: 'the spinner gone once the stream loads',
  });
  await videoPlayer.stop();
});

it('Back while Play on a library waits on the server frees its pool slot', async () => {
  await freshApp();
  await failRequests([
    { prefix: 'qp_videoContainerMovies', kind: 'slow', ms: HELD_LIBRARY_MS, times: 1 },
  ]);
  await home.playLibrary({ collectionType: 'movies', libraryId: movies() });
  await see(heldRequests(1), {
    timeout: 10000,
    interval: 250,
    label: "the library's items are on a pool slot",
  });
  await see(appWait.holdsRemote, { timeout: 5000, label: 'the start holds the remote' });

  // Given back long before the hold would have let it go.
  await press(Key.Back, {
    causes: heldRequests(0),
    timeout: 10000,
    interval: 250,
    label: 'the slot was given back on Back',
  });
  await expectStartEndedOn('Home');
  // Back ended the start, which a failed launch also does: only a build's own answer may say
  // anything. Read once the start has ended, when a toast tied to the start would already show.
  expect(
    (await read({ message: '#toast.message' }, { from: 'scene' })).message,
    'no toast after Back',
  ).toBe('');
});

it('a failed Play on a library says so and shows Home again', async () => {
  await freshApp();
  await failRequests([{ prefix: 'qp_videoContainerMovies', kind: 'http', status: 500, times: 1 }]);
  await home.playLibrary({ collectionType: 'movies', libraryId: movies() });
  await see(toast(QUICK_PLAY_FAILED), {
    timeout: 15000,
    interval: 250,
    label: 'the failed quick play toast',
  });
  await expectStartEndedOn('Home');
  expect((await read({ view: 'subtype()' })).view, 'still on Home, nothing playing').toBe('Home');
  await see(home.content, { label: 'focus back in Home, where Play was pressed' });
});

it('a failed Shuffle says so and stays on the series', async () => {
  await freshApp();
  await itemDetails.arrive({ kind: 'series', ctx });
  await itemDetails.focusButton('shuffleButton');
  await see(itemDetails.buttons, { timeout: 8000, label: 'Shuffle focused' });
  await failRequests([{ prefix: 'shuffleSeriesEpisodes', kind: 'http', status: 500, times: 1 }]);
  await press(Key.Ok, {
    causes: toast(SHUFFLE_FAILED),
    timeout: 15000,
    interval: 250,
    label: 'the failed shuffle toast',
  });
  await expectStartEndedOn('the series details');
  expect((await read({ view: 'subtype()' })).view, 'still on the series details').toBe(
    'ItemDetails',
  );
  await see(itemDetails.buttons, { timeout: 5000, label: 'focus back on the buttons' });
});

it('an empty Play on a library says there is nothing to play and shows Home again', async () => {
  await freshApp();
  await failRequests([{ prefix: 'qp_videoContainerMovies', kind: 'empty', times: 1 }]);
  await home.playLibrary({ collectionType: 'movies', libraryId: movies() });
  await see(toast(QUICK_PLAY_EMPTY), {
    timeout: 15000,
    interval: 250,
    label: 'the nothing-to-play toast',
  });
  await expectStartEndedOn('Home');
  expect((await read({ view: 'subtype()' })).view, 'still on Home, nothing playing').toBe('Home');
  await see(home.content, { label: 'focus back in Home, where Play was pressed' });
});

it('a series whose resume read fails says so and plays nothing else instead', async () => {
  await freshApp();
  await libraryGrid.arrive({ collectionType: 'tvshows', libraryId: tvshows() });
  await see(libraryGrid.focused, { timeout: 15000, label: 'TV grid focused' });
  // The series' first read is its resume lookup. Before this was fixed, a failed one fell
  // through to Next Up and started the next episode from the start, as if nothing were in
  // progress.
  await failRequests([{ prefix: 'qp_seriesResume', kind: 'http', status: 500, times: 1 }]);
  await press(Key.Play, {
    causes: toast(QUICK_PLAY_FAILED),
    timeout: 15000,
    interval: 250,
    label: 'the failed series quick play toast',
  });
  await expectStartEndedOn('the TV grid');
  expect((await read({ view: 'subtype()' })).view, 'still on the TV grid, nothing playing').toBe(
    'BaseGridView',
  );
  await see(libraryGrid.focused, { timeout: 5000, label: 'focus back in the grid' });
});
