/**
 * The music player's own controls: shuffle, repeat and the screensaver. The order of a list and
 * the song on screen are compared with the server's album, so a list that lost a song fails.
 *
 * Moving along a song is in audio-seek.spec.js, and lists that mix songs and videos in
 * mixed-playlist.spec.js.
 */
import { beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { arrange } from '../lib/arrange.js';
import { authenticate } from '../lib/jellyfin.js';
import { deepLink } from '../lib/launch.js';
import {
  albumToPlay,
  albumWithoutPicture,
  backdropOwner,
  songsBy,
  songWithoutBackdrop,
  withPlaylist,
} from '../lib/music.js';
import { backdrop } from '../lib/screens/backdrop.js';
import { audioPlayer, home, itemDetails } from '../lib/screens/index.js';
import { focusId, Key, press, read, see } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];
// A shuffle of the three other songs an album has at least keeps their order one time in six.
const SHUFFLE_TRIES = 12;
const SCREENSAVER_SECONDS = 10;
// The player lets a scrub go up to 5 seconds before the end, then the next stream has to load.
const SONG_END_MS = 45000;
const STARTED_AGAIN_SECONDS = 10;

const { screensaver } = audioPlayer;
const ids = (items) => items.map(({ Id }) => Id);
const seconds = ({ RunTimeTicks }) => RunTimeTicks / 1e7;

let session;
let album;
let songs;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  const found = await albumToPlay(session);
  if (!found) throw new Error(`music-player setup: no album to play on ${RTA_CONFIG.server.url}`);
  ({ album, songs } = found);
});

const playAlbum = () =>
  audioPlayer.arrive({ session, locale: LOCALE, item: album, label: 'music-player' });

/** The album played from its start, then Next until its last song plays. */
async function playLastSong() {
  await playAlbum();
  for (const song of songs.slice(1)) {
    await press(Key.Forward, { causes: audioPlayer.songIs(song), label: `on to ${song.Name}` });
  }
  await see(audioPlayer.playing, { timeout: 30000, label: 'the last song playing' });
}

/**
 * Move to the last seconds of the album's last song, and let it end. It has to be a FLAC: its seek
 * plays a stream that starts partway in, so playing it again has to load the song from its start.
 */
async function endLastSong() {
  const last = songs.at(-1);
  expect(last.Container, `${last.Name} is a FLAC`).toBe('flac');
  const length = seconds(last);
  await audioPlayer.scrubForward(Math.ceil(length / 10) + 1, length);
  await press(Key.Ok, {
    causes: audioPlayer.clockIs((at) => at >= length - 20),
    timeout: 30000,
    interval: 250,
    label: 'the last seconds of the song',
  });
  await see(
    audioPlayer.clockIs((at) => at < STARTED_AGAIN_SECONDS),
    { timeout: SONG_END_MS, interval: 250, label: 'the song ended and one started' },
  );
}

for (const [what, itemOf, songsOf] of [
  ["an album's page plays its songs", () => album, () => songs],
  [
    "an artist's page plays their songs",
    () => album.AlbumArtists[0],
    () => songsBy(session, album.AlbumArtists[0].Id),
  ],
]) {
  it(`Shuffle on ${what} with shuffle on`, async () => {
    const expected = ids(await songsOf());
    await home.arrive({ session, locale: LOCALE, label: 'music-player' });
    await deepLink(itemOf().Id, { causes: itemDetails.shown, timeout: 30000, label: 'the page' });
    await itemDetails.settled({ label: 'the page' });
    await itemDetails.focusButton('shuffleButton');
    await press(Key.Ok, { causes: audioPlayer.open, timeout: 30000, label: 'the music player' });
    await see(audioPlayer.playing, { timeout: 30000, label: 'a song playing' });
    await see(audioPlayer.shuffleIs(true), { label: 'the shuffle button lit' });
    await see(audioPlayer.trackIs(1, expected.length), { label: 'the first of all the songs' });
    expect((await audioPlayer.queueIds()).sort()).toEqual(expected.sort());
    await audioPlayer.stop();
  }, 120000);
}

it('shuffle keeps the song playing and changes the rest, and by voice puts the order back', async () => {
  await playAlbum();
  expect(await audioPlayer.queueIds(), 'an album plays in its own order').toEqual(ids(songs));
  await audioPlayer.focusButton('shuffle');

  let order;
  for (let tries = 0; tries < SHUFFLE_TRIES; tries++) {
    await press(Key.Ok, { causes: audioPlayer.shuffleIs(true), label: 'shuffle on' });
    order = await audioPlayer.queueIds();
    if (order.join() !== ids(songs).join()) break;
    await press(Key.Ok, { causes: audioPlayer.shuffleIs(false), label: 'shuffle off' });
  }
  expect(order, `another order in ${SHUFFLE_TRIES} tries`).not.toEqual(ids(songs));
  expect(order[0], 'the song playing stays first').toBe(songs[0].Id);
  expect([...order].sort(), 'the same songs').toEqual(ids(songs).sort());

  const next = songs.findIndex(({ Id }) => Id === order[1]);
  expect(next).toBeGreaterThan(-1);
  await press(Key.Forward, {
    causes: audioPlayer.songIs(songs[next]),
    label: 'the next song of the new order',
  });
  await see(audioPlayer.trackIs(2, songs.length), { label: 'its place in the new order' });

  await audioPlayer.say('shuffle');
  await see(audioPlayer.shuffleIs(false), { label: 'shuffle off by voice' });
  await see(audioPlayer.trackIs(next + 1, songs.length), { label: 'its place on the album' });
  await see(audioPlayer.songIs(songs[next]), { label: 'the same song' });
  expect(await audioPlayer.queueIds()).toEqual(ids(songs));
  await audioPlayer.stop();
}, 120000);

it('repeat one plays the song again when it ends', async () => {
  await playLastSong();
  await audioPlayer.focusButton('repeat');
  await press(Key.Ok, { causes: audioPlayer.repeatIs('all'), label: 'repeat all' });
  await press(Key.Ok, { causes: audioPlayer.repeatIs('one'), label: 'repeat one' });
  await endLastSong();
  await see(audioPlayer.playing, { timeout: 30000, label: 'the song playing again' });
  await see(audioPlayer.songIs(songs.at(-1)), { label: 'the same song' });
  await see(audioPlayer.trackIs(songs.length, songs.length), { label: 'its place in the list' });
  await audioPlayer.stop();
}, 150000);

it('repeat all, set by voice, starts the list again after its last song', async () => {
  await playLastSong();
  await audioPlayer.say('loop');
  await see(audioPlayer.repeatIs('all'), { label: 'repeat all by voice' });
  await endLastSong();
  await see(audioPlayer.songIs(songs[0]), { timeout: 30000, label: 'the first song again' });
  await see(audioPlayer.trackIs(1, songs.length), { label: 'its place in the list' });
  await see(audioPlayer.playing, { timeout: 30000, label: 'the first song playing' });
  await audioPlayer.say('loop');
  await see(audioPlayer.repeatIs('one'), { label: 'repeat one by voice' });
  await audioPlayer.say('loop');
  await see(audioPlayer.repeatIs(''), { label: 'repeat off by voice' });
  await audioPlayer.stop();
}, 180000);

/** Play `item` with a short screensaver wait, press nothing, and see `picture` come up on it. */
async function leaveAlone(item, picture, label) {
  await home.arrive({ session, locale: LOCALE, label: 'music-player' });
  await arrange('rtaScreensaverSeconds', SCREENSAVER_SECONDS, { from: 'global' });
  await audioPlayer.cast(item.Id);
  await see(audioPlayer.open, { timeout: 30000, interval: 250, label: 'the music player' });
  await see(picture, { timeout: 40000, label });
  await see(screensaver.on, { label: 'nothing else on the screen' });
}

it('the screensaver shows the album art, and the first key only closes it', async () => {
  await leaveAlone(album, screensaver.art, 'the album art');
  await press(Key.Up, { causes: screensaver.off, label: 'the screensaver closed' });
  await see(focusId('play'), { for: 1000, label: 'the player as it was, Up not used' });
  expect(await audioPlayer.playing.met(), 'the song playing on').toBe(true);
  await audioPlayer.stop();
}, 120000);

/** The first album with no picture, which the server must have. */
async function plainAlbum() {
  const plain = await albumWithoutPicture(session);
  if (!plain) throw new Error(`no album without a picture on ${RTA_CONFIG.server.url}`);
  return plain;
}

it('the screensaver changes between the album art and the logo with the song', async () => {
  const [plain] = (await plainAlbum()).songs;
  await withPlaylist(session, [songs[0], plain], async (playlistId) => {
    await leaveAlone({ Id: playlistId }, screensaver.on, 'the screensaver');
    // A cast of a playlist shuffles it, so either song can be first.
    const { song: first } = await read({ song: '#song.text' });
    const pictures = [
      [songs[0], screensaver.art, screensaver.logo],
      [plain, screensaver.logo, screensaver.art],
    ];
    if (first === plain.Name) pictures.reverse();
    const [start, other] = pictures;
    for (const [command, [song, shown, hidden]] of [
      [null, start],
      ['next', other],
      ['previous', start],
    ]) {
      // By voice, since a key would close the screensaver.
      if (command) await audioPlayer.say(command);
      await see(audioPlayer.songIs(song), { label: song.Name });
      await see(shown, { label: `its picture: ${shown.label}` });
      expect(await hidden.met(), 'only one picture').toBe(false);
      expect(await screensaver.on.met(), 'the screensaver still up').toBe(true);
    }
  });
  await audioPlayer.stop();
}, 120000);

it("each song of a list plays over its artist's backdrop, or over none", async () => {
  const owner = await backdropOwner(session, album);
  const plain = await songWithoutBackdrop(session);
  if (!owner || !plain) {
    throw new Error(`no artist with a backdrop, or none without, on ${RTA_CONFIG.server.url}`);
  }
  await withPlaylist(session, [songs[0], plain], async (playlistId) => {
    await audioPlayer.arrive({
      session,
      locale: LOCALE,
      item: { Id: playlistId, Name: 'a list' },
      label: 'music-player',
    });
    const behind = [
      [songs[0], backdrop.of(owner), "the artist's backdrop"],
      [plain, backdrop.cleared, 'no backdrop'],
    ];
    // A cast of a playlist shuffles it, so either song can be first.
    const { song: first } = await read({ song: '#song.text' });
    if (first === plain.Name) behind.reverse();
    const [start, other] = behind;
    for (const [key, [song, shown, label]] of [
      [null, start],
      [Key.Forward, other],
      [Key.Rewind, start],
    ]) {
      if (key) await press(key, { causes: audioPlayer.songIs(song), label: song.Name });
      await see(shown, { timeout: 15000, label: `${label} behind ${song.Name}` });
    }
  });
  await audioPlayer.stop();
}, 120000);

it('the screensaver of a song with no picture shows the logo', async () => {
  const plain = await plainAlbum();
  await leaveAlone(plain.album, screensaver.logo, 'the logo');
  // With no size of its own the Poster cannot stretch it, and each Roku's file fills the same space.
  const logo = await read({
    width: '#PosterOne.width',
    height: '#PosterOne.height',
    pictureWidth: '#PosterOne.bitmapWidth',
    pictureHeight: '#PosterOne.bitmapHeight',
  });
  expect(logo, 'the logo in its own shape').toEqual({
    width: 0,
    height: 0,
    pictureWidth: 378,
    pictureHeight: 81,
  });
  await audioPlayer.stop();
}, 120000);
