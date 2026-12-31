/**
 * A playlist of songs and videos: each item plays in its own player, one after another, and one
 * player at a time is open, so Back from either shows the playlist's page.
 */
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { arrangeVideoSeek } from '../lib/arrange.js';
import {
  authenticate,
  getJson,
  getUserData,
  markUnplayed,
  restoreUserData,
  tokenHeader,
} from '../lib/jellyfin.js';
import { deepLink } from '../lib/launch.js';
import { audioPlayer, home, itemDetails, videoPlayer } from '../lib/screens/index.js';
import { fieldIs, focusId, Key, nonEmpty, press, see } from '../lib/verbs.js';

const TICKS_PER_SECOND = 10000000;
// Near enough to the film's end to reach it soon, far enough for the seek to land before it
const END_SECONDS = 6;
// Longer than a low-end Roku takes to open the film's player
const NEXT_BURST_MS = 3000;

let session;
let playlist;
let before; // the song in front of the film
let film;
let after; // the song behind it
let filmState;

const get = (path) => getJson(`${session.serverUrl}${path}`, tokenHeader(session.token));
const songIs = ({ Name }) => fieldIs('#song.text', (text) => text === Name);

/** The first playlist with a film between two songs: `{ playlist, before, film, after }`. */
async function findMixed() {
  const { Items } = await get(
    `/Items?userId=${session.userId}&recursive=true&includeItemTypes=Playlist`,
  );
  for (const found of Items) {
    const entries = (await get(`/Playlists/${found.Id}/Items?userId=${session.userId}`)).Items;
    const at = entries.findIndex(
      ({ Type }, i) =>
        Type === 'Movie' && entries[i - 1]?.Type === 'Audio' && entries[i + 1]?.Type === 'Audio',
    );
    // The first song starts the playlist, so Play reaches the film in one step.
    if (at === 1)
      return { playlist: found, before: entries[0], film: entries[1], after: entries[2] };
  }
  throw new Error(
    `mixed-playlist setup: ${session.serverUrl} has no playlist that starts song, film, song`,
  );
}

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  ({ playlist, before, film, after } = await findMixed());
  filmState = await getUserData(session, film.Id);
});

afterAll(async () => {
  if (filmState) await restoreUserData(session, film.Id, filmState);
});

beforeEach(async () => {
  await markUnplayed(session, film.Id);
  await home.arrive({ session, locale: RTA_CONFIG.languages[0], label: 'mixed-playlist' });
  await deepLink(playlist.Id, {
    causes: itemDetails.shown,
    timeout: 30000,
    label: "the playlist's page",
  });
  await itemDetails.settled({ label: "the playlist's page" });
  // The page's Play keeps the order. A cast of the playlist shuffles it.
  await itemDetails.focusButton('playButton');
  await press(Key.Ok, { causes: audioPlayer.open, timeout: 30000, label: 'the music player' });
  await see(songIs(before), { label: 'the first song' });
  await see(audioPlayer.playing, { timeout: 30000, label: 'the first song playing' });
});

/** The film plays in the video player, with the music stopped. */
async function expectFilm(label) {
  await see(videoPlayer.playing(film.Id), { timeout: 60000, label: `${label}: the film playing` });
  expect(await videoPlayer.open.met(), `${label}: in the video player`).toBe(true);
  expect(await audioPlayer.playing.met(), `${label}: no music under it`).toBe(false);
}

/** `song` plays in the music player. */
async function expectSong(song, label) {
  await see(audioPlayer.open, { timeout: 30000, label: `${label}: the music player` });
  await see(songIs(song), { label: `${label}: its name` });
  await see(audioPlayer.playing, { timeout: 30000, label: `${label}: playing` });
}

/** One Back shows the playlist's page, on the button Play was pressed on. */
async function expectBackToPage(label) {
  await press(Key.Back, { causes: itemDetails.shown, timeout: 15000, label });
  await see(focusId('playButton'), { timeout: 8000, label: `${label}, on Play` });
}

it('each song and film plays in its own player, one after another', async () => {
  await press(Key.Forward, { causes: videoPlayer.open, timeout: 30000, label: 'on to the film' });
  await expectFilm('next from the song');

  await arrangeVideoSeek(film.Id, film.RunTimeTicks / TICKS_PER_SECOND - END_SECONDS);
  await expectSong(after, 'the song after the film ends');
  await expectBackToPage("Back shows the playlist's page");
}, 240000);

it('previous goes from a song to the film and from the film to a song', async () => {
  await press(Key.Forward, { causes: videoPlayer.open, timeout: 30000, label: 'on to the film' });
  await expectFilm('next from the song');
  await videoPlayer.transport(film.Id, 'next');
  await expectSong(after, 'next from the film');

  await press(Key.Rewind, { causes: videoPlayer.open, timeout: 30000, label: 'back to the film' });
  await expectFilm('previous from the song');
  await videoPlayer.transport(film.Id, 'previous');
  await expectSong(before, 'previous from the film');
  await audioPlayer.stop();
}, 240000);

// The router refuses to close the film's player while it is still opening it. Sending from the
// moment the music player closes is what puts a Next in that short time.
it('next again and again ends on the last song, though the film was still opening', async () => {
  await press(Key.Forward, {
    causes: fieldIs('subtype()', (view) => nonEmpty(view) && view !== 'AudioPlayerView'),
    interval: 50,
    label: 'the music player closed',
  });
  const until = Date.now() + NEXT_BURST_MS;
  while (Date.now() < until) await audioPlayer.say('next');
  await expectSong(after, 'after the last next');
  await audioPlayer.stop();
}, 180000);

it("Back from the film shows the playlist's page", async () => {
  await press(Key.Forward, { causes: videoPlayer.open, timeout: 30000, label: 'on to the film' });
  await expectFilm('next from the song');
  await expectBackToPage("Back shows the playlist's page");
}, 180000);
