/**
 * An action pressed on a screen holds the keys while it waits, and Back cancels it (ADR 0053).
 *
 *  - A details Refresh is an app wait (`LoadingKind.ACTION`): the details screen is hidden under
 *    the spinner, other keys are ignored, Back cancels the refresh and shows the screen again,
 *    and a refresh left alone lands and shows it again.
 *  - An audio seek that loads a new stream is the player's own wait (`LoadingKind.BUFFERING`):
 *    the player stays on show, ignores every key but Back, and Back leaves it, as before.
 *  - A slideshow is a playback start: Back cancels it and shows details again, and a slideshow
 *    left alone opens the photo viewer.
 *
 * On the code before these waits, a Refresh and a seek hid their screen under the plain
 * spinner while keys still reached it: Back left details mid-refresh, and the player
 * disappeared during a seek. Each case slows the one request it waits on (`rtaFailRequests`,
 * `slow`).
 *
 *  - Viewing one photo is a playback start too, which the photo viewer takes and ends once the
 *    photo shows; Back from the viewer shows details again with the remote live.
 *
 * The photo cases need a server with photos, and the slideshow cases one with a photo album,
 * which the demo server does not have, so they skip there (RTA_SERVER_URL / RTA_SERVER_USER /
 * RTA_SERVER_PASS).
 */
import { beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import {
  authenticate,
  getAudioItems,
  getHero,
  getJson,
  getLibraries,
  libraryIdFor,
  selectSeekTrack,
  tokenHeader,
} from '../lib/jellyfin.js';
import { deepLink } from '../lib/launch.js';
import { failRequests, heldRequests } from '../lib/failRequests.js';
import { fieldIs, Key, nonEmpty, press, see } from '../lib/verbs.js';
import {
  appWait,
  audioPlayer,
  home,
  itemDetails,
  libraryGrid,
  photoViewer,
} from '../lib/screens/index.js';

const LOCALE = RTA_CONFIG.languages[0];
// locale/custom/en_US.json ButtonRefresh.
const REFRESH_LABEL = 'Refresh';
// The details item fetch, which a Refresh repeats (LoadItemsTask metaDataDetails).
const DETAILS_READ = 'itemMetaData';
// Far longer than any case waits, so only Back can take the wait down.
const HELD_MS = 90000;
// Long enough to press keys into the wait, short enough to wait out.
const BRIEF_MS = 8000;
// Three ten-second steps, as the seek cases always scrubbed.
const SCRUB_STEPS = 3;

let session;
let libraries;
let hero;
let audio;
let mp3Track;
let album;
let photo;

// Back from a cast song leaves the player for a screen that is not the player.
const leftPlayer = fieldIs('subtype()', (v) => nonEmpty(v) && v !== 'AudioPlayerView');

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  libraries = await getLibraries(session);
  hero = await getHero(session, libraryIdFor(libraries, 'movies'));
  audio = await getAudioItems(session);
  mp3Track = audio.find((t) => t.MediaSources?.[0]?.Container === 'mp3') ?? null;
  const albums = await getJson(
    `${RTA_CONFIG.server.url}/Users/${session.userId}/Items?IncludeItemTypes=PhotoAlbum&Recursive=true&Limit=1`,
    tokenHeader(session.token),
  );
  album = albums.Items[0] ?? null;
  const photos = await getJson(
    `${RTA_CONFIG.server.url}/Users/${session.userId}/Items?IncludeItemTypes=Photo&Recursive=true&Limit=1`,
    tokenHeader(session.token),
  );
  photo = photos.Items[0] ?? null;
});

/** An app wait hides the active screen under the spinner and holds the remote focus. */
async function expectHeldUnderSpinner() {
  expect(await itemDetails.shown.met(), 'still on ItemDetails').toBe(true);
  expect(await appWait.screenShows(), 'ItemDetails hidden while the action waits').toBe(false);
  const { spinner } = await appWait.shell();
  expect(spinner, 'the spinner is up while the action waits').toBe(true);
  await see(appWait.holdsRemote, { timeout: 3000, label: 'the wait holds the remote focus' });
}

/** The action ended: no spinner, and ItemDetails is on show again with the focus back. */
async function expectShownAgain(label, timeout = 5000) {
  await see(appWait.spinnerGone, { timeout, label: `no spinner once ${label}` });
  expect(await itemDetails.shown.met(), 'still on ItemDetails').toBe(true);
  expect(await appWait.screenShows(), 'ItemDetails shown again').toBe(true);
  const { remoteDisabled } = await appWait.shell();
  expect(remoteDisabled, 'the remote is live').toBe(false);
  await see(itemDetails.buttons, {
    timeout: 3000,
    label: `ItemDetails has the focus back once ${label}`,
  });
  expect(await appWait.holdsRemote.met(), 'the wait let go of the remote').toBe(false);
}

async function refreshHeld(ms) {
  await home.arrive({ session, locale: LOCALE, label: 'in-screen-action-waits refresh' });
  await itemDetails.arrive({ kind: 'movie', ctx: { libraries, heroIndex: hero.index } });
  await failRequests([{ prefix: DETAILS_READ, kind: 'slow', ms, times: 1 }]);
  await itemDetails.chooseAction('refreshButton', REFRESH_LABEL, {
    causes: heldRequests(1),
    timeout: 10000,
    label: 'the refresh fetch is on a pool slot',
  });
}

it('Refresh: Back cancels it and shows details again, and details can still close', async () => {
  await refreshHeld(HELD_MS);
  await expectHeldUnderSpinner();

  await press(Key.Back, {
    causes: appWait.spinnerGone,
    timeout: 5000,
    label: 'Back cancelled the refresh',
  });
  await expectShownAgain('Back cancelled the refresh');

  // The cancel drops the details fetch; closing the screen afterwards must still tear down.
  await press(Key.Back, {
    causes: libraryGrid.shown,
    timeout: 15000,
    label: 'Back left details for the movies grid after the cancel',
  });
});

it('Refresh: other keys wait, and the refresh lands', async () => {
  await refreshHeld(BRIEF_MS);
  await expectHeldUnderSpinner();

  await itemDetails.keysWhileLoading();
  await expectShownAgain('the refresh landed', BRIEF_MS + 10000);
});

/** Play the FLAC track, then commit a scrub whose new stream is held for `ms`. */
async function seekHeld(flacTrack, ms) {
  await audioPlayer.arrive({
    session,
    locale: LOCALE,
    item: flacTrack,
    label: 'in-screen-action-waits seek',
  });
  // A FLAC seek asks the server for a stream that starts at the target (audioSeek).
  await failRequests([{ prefix: 'playbackInfo', kind: 'slow', ms, times: 1 }]);
  await audioPlayer.scrubForward(SCRUB_STEPS, flacTrack.RunTimeTicks / 1e7);
  await press(Key.Ok, {
    causes: heldRequests(1),
    timeout: 10000,
    label: 'the seek stream is on a pool slot',
  });
}

it('seek: the player stays on show and ignores keys but Back, which leaves it', async (testCtx) => {
  const flacTrack = selectSeekTrack(audio, 'flac', RTA_CONFIG.audioFlacTrack);
  if (!flacTrack) testCtx.skip('server has no FLAC track');
  await seekHeld(flacTrack, HELD_MS);
  expect(await audioPlayer.open.met(), 'still on the player').toBe(true);
  expect(await appWait.screenShows(), 'the player stays on show during a seek').toBe(true);
  const held = await appWait.shell();
  expect(held.spinner, 'the spinner is up during the seek').toBe(true);

  // The old stream is paused while the new one loads; OK would resume it, and Down would move
  // the focus off the scrub bar.
  expect(await audioPlayer.paused.met(), 'the old stream paused').toBe(true);
  // Each key is held for a window on the state it would break, so a key that acted fails on the tick it shows.
  await press(Key.Down, {
    keeps: audioPlayer.thumb,
    label: 'Down left the focus on the scrub bar',
  });
  await press(Key.Ok, { keeps: audioPlayer.paused, label: 'OK did not resume the old stream' });
  await press(Key.Right, {
    keeps: audioPlayer.thumb,
    label: 'Right left the focus on the scrub bar',
  });
  expect((await appWait.shell()).spinner, 'the seek still waits').toBe(true);

  await press(Key.Back, { causes: leftPlayer, timeout: 10000, label: 'Back left the player' });
  await see(appWait.spinnerGone, { timeout: 5000, label: 'no spinner once Back left the player' });
  expect((await appWait.shell()).remoteDisabled, 'the remote is live').toBe(false);
});

// A native seek opens no wait: the Audio node resumes the song at the target by itself. A wait
// opened on it would hold every key but Back, so Play must reach the player and pause the song.
it('seek: a paused MP3 seek does not leave the keys held', async (testCtx) => {
  if (!mp3Track) testCtx.skip('server has no MP3 track');
  await audioPlayer.arrive({
    session,
    locale: LOCALE,
    item: mp3Track,
    label: 'in-screen-action-waits mp3 seek',
  });
  await press(Key.Play, { causes: audioPlayer.paused, timeout: 10000, label: 'the song paused' });
  await audioPlayer.scrubForward(SCRUB_STEPS, mp3Track.RunTimeTicks / 1e7);
  await press(Key.Ok, {
    causes: audioPlayer.playing,
    timeout: 10000,
    label: 'the native seek resumed the song at its target',
  });
  // Play is a key a seek wait would hold; pausing the song shows it reached the player.
  await press(Key.Play, {
    causes: audioPlayer.paused,
    timeout: 10000,
    label: 'Play reached the player after the seek',
  });
  await audioPlayer.stop();
});

/** Open the album's details, slow its photo read, and press Slideshow. */
async function slideshowHeld(ms) {
  await home.arrive({ session, locale: LOCALE, label: 'in-screen-action-waits slideshow' });
  await deepLink(album.Id, {
    causes: itemDetails.shown,
    timeout: 30000,
    label: 'the album details opened',
  });
  await failRequests([{ prefix: 'qp_photoAlbum', kind: 'slow', ms, times: 1 }]);
  await itemDetails.focusButton('slideshowButton');
  await press(Key.Ok, {
    causes: heldRequests(1),
    timeout: 10000,
    label: 'the album read is on a pool slot',
  });
}

it('slideshow: Back cancels it and shows the album again', async (testCtx) => {
  if (!album) testCtx.skip('server has no photo album');
  await slideshowHeld(HELD_MS);
  await expectHeldUnderSpinner();

  await press(Key.Back, {
    causes: appWait.spinnerGone,
    timeout: 5000,
    label: 'Back cancelled the slideshow',
  });
  await expectShownAgain('Back cancelled the slideshow');
});

it('slideshow: left alone, it opens the photo viewer', async (testCtx) => {
  if (!album) testCtx.skip('server has no photo album');
  await slideshowHeld(BRIEF_MS);
  await expectHeldUnderSpinner();

  await see(photoViewer.shown, { timeout: BRIEF_MS + 15000, label: 'the photo viewer opened' });
  await see(appWait.spinnerGone, { timeout: 5000, label: 'no spinner over the photo' });
  expect((await appWait.shell()).remoteDisabled, 'the remote is live').toBe(false);
});

it('photo: View opens the viewer, the start ends there, and Back shows details again', async (testCtx) => {
  if (!photo) testCtx.skip('server has no photo');
  await home.arrive({ session, locale: LOCALE, label: 'in-screen-action-waits photo' });
  await deepLink(photo.Id, {
    causes: itemDetails.shown,
    timeout: 30000,
    label: 'the photo details opened',
  });
  await itemDetails.focusButton('viewPhotoButton');
  await press(Key.Ok, {
    causes: photoViewer.shown,
    timeout: 15000,
    label: 'the photo viewer opened',
  });
  await see(appWait.spinnerGone, { timeout: 5000, label: 'no spinner over the photo' });
  expect(await appWait.screenShows(), 'the viewer is on show').toBe(true);
  expect((await appWait.shell()).remoteDisabled, 'the remote is live').toBe(false);

  await press(Key.Back, {
    causes: itemDetails.shown,
    timeout: 15000,
    label: 'Back from the viewer',
  });
  await expectShownAgain('Back left the viewer');
});
