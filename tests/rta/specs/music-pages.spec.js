/**
 * The pages of an artist, an album and a song: their rows, a song's lyrics, the buttons that move
 * between them, and Instant Mix. Each is compared with what the server has for the same item.
 *
 * Play and Shuffle on these pages are in music-player.spec.js and playback-start.spec.js.
 */
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { SIMILAR_LIMIT } from '../lib/detail-content.js';
import { authenticate } from '../lib/jellyfin.js';
import { deepLink } from '../lib/launch.js';
import {
  albumToPlay,
  albumWithMix,
  artistWith,
  lyricsOf,
  mixOf,
  songWithLyrics,
} from '../lib/music.js';
import { audioPlayer, home, itemDetails, overlayDialog } from '../lib/screens/index.js';
import { focusId, Key, press, read, see } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];
const ids = (items) => items.map(({ Id }) => Id);

let session;
let album;
let songs;
let mixed;

/** What the server must have: `found`, or a failure that names it. */
function need(found, what) {
  if (!found) throw new Error(`music-pages: no ${what} on ${RTA_CONFIG.server.url}`);
  return found;
}

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  ({ album, songs } = need(await albumToPlay(session), 'album to open'));
  mixed = need(await albumWithMix(session), 'album with a mix');
});

beforeEach(() => home.arrive({ session, locale: LOCALE, label: 'music-pages' }));

/** The page of an artist, an album or a song, with everything on it loaded. */
async function open({ Id, Name }) {
  await deepLink(Id, {
    causes: itemDetails.pageOf(Id),
    timeout: 30000,
    label: `the page of ${Name}`,
  });
  await itemDetails.settled({ label: `the page of ${Name}` });
}

/** Open the page of `artist` and compare its rows with `expected`, by title. */
async function checkArtistRows({ artist, rows: expected }) {
  await open(artist);
  const { 'More Like This': similar, ...rows } = await itemDetails.rows();
  const { 'More Like This': alike, ...listed } = expected;
  for (const title of Object.keys(listed)) {
    if (listed[title].length === 0) delete listed[title];
  }
  expect(rows).toEqual(listed);
  // The server picks and orders them anew each time, so only who they are can be compared.
  expect(similar).toHaveLength(Math.min(alike.length, SIMILAR_LIMIT));
  expect(alike).toEqual(expect.arrayContaining(similar));
}

it("an artist's page has a row for their albums, the albums they appear on, their songs and similar artists", async () => {
  const found = await artistWith(session, (rows) => Object.values(rows).every((row) => row.length));
  await checkArtistRows(need(found, 'artist on an album of another'));
}, 90000);

it('an artist with two albums has both, newest first, and no row with nothing in it', async () => {
  const found = await artistWith(
    session,
    (rows) => rows.Albums.length > 1 && rows['Appears On'].length === 0,
  );
  await checkArtistRows(need(found, 'artist with two albums'));
}, 90000);

it("a song's page lists its album from that song on", async () => {
  await open(songs[1]);
  expect((await itemDetails.rows())[`More from ${album.Name}`]).toEqual(
    ids([...songs.slice(1), songs[0]]),
  );
}, 90000);

it("a song's page shows its lyrics, and OK opens all of them", async () => {
  const song = need(await songWithLyrics(session), 'song with lyrics');
  const lyrics = await lyricsOf(session, song.Id);
  await open(song);
  expect(await itemDetails.overview()).toBe(lyrics);
  await itemDetails.focusDescription();
  await press(Key.Ok, { causes: overlayDialog.is('full-text'), label: 'all of the lyrics' });
  const { title, text } = await read(
    { title: '#jrDialog.title', text: '#jrDialog.overview' },
    { from: 'scene' },
  );
  expect({ title, text }).toEqual({ title: song.Name, text: lyrics });
  await press(Key.Back, { causes: overlayDialog.closed, label: 'the lyrics closed' });
}, 90000);

it('Go to Album and Go to Artist move up from a song, and Back comes down again', async () => {
  const [song] = songs;
  const [artist] = album.AlbumArtists;
  await open(song);
  for (const [button, { Id, Name }] of [
    ['goToAlbumButton', album],
    ['goToArtistButton', artist],
  ]) {
    await itemDetails.focusButton(button);
    await press(Key.Ok, { causes: itemDetails.pageOf(Id), timeout: 20000, label: Name });
    await itemDetails.settled({ label: `the page of ${Name}` });
  }
  for (const [button, { Id, Name }] of [
    ['goToArtistButton', album],
    ['goToAlbumButton', song],
  ]) {
    await press(Key.Back, { causes: itemDetails.pageOf(Id), label: `back to ${Name}` });
    await see(focusId(button), { label: `focus back on ${button}` });
  }
}, 120000);

for (const [what, itemOf] of [
  ["an artist's page plays the server's mix", () => mixed.album.AlbumArtists[0]],
  ["an album's page plays the server's mix", () => mixed.album],
  ["a song's page plays the server's mix, that song first", () => mixed.songs[0]],
]) {
  it(`Instant Mix on ${what}`, async () => {
    const item = itemOf();
    const mix = await mixOf(session, item.Id);
    await open(item);
    await itemDetails.focusButton('instantMixButton');
    await press(Key.Ok, { causes: audioPlayer.open, timeout: 30000, label: 'the music player' });
    await see(audioPlayer.playing, { timeout: 30000, label: 'a song playing' });
    await see(audioPlayer.trackIs(1, mix.length), { label: 'the first of the mix' });
    // The server shuffles each mix it is asked for, so only the songs can be compared.
    expect((await audioPlayer.queueIds()).sort()).toEqual(mix.sort());
    if (item === mixed.songs[0]) await see(audioPlayer.songIs(item), { label: item.Name });
    await audioPlayer.stop();
  }, 120000);
}
