/**
 * A seek in a song still ends the song (#662).
 *
 * Roku can't finish a FLAC it starts mid-file when the file's last frame is shorter than its
 * frame size: it stalls in `playing` a moment before the end, or ends at once with "malformed
 * data". The demo track "Jellyfin" (Leap Fidei) is such a file, and it is still the demo
 * pick, but the cases run on whichever FLAC `selectSeekTrack` picks. A FLAC seek therefore asks
 * the server for a stream that starts at the target (`audioSeek`, `AudioStream`), and when
 * that can't happen the player leaves the current stream alone. Each case here
 * plays one song, so a song that ends leaves the audio player for the song's details.
 *
 * Whether a given FLAC reproduces the native-seek stall depends on the file, so the first two
 * cases guard the fix only on a file that does; the failed-stream case guards the server-seek
 * path on any FLAC.
 *
 * An MP3 whose bit rate changes has its own fault: Roku guesses where a second is, lands early and
 * shows the wrong time from then on, so the clock runs past the song's end.
 *
 * Measured 2026-10-21 on a Stick 4K, Roku OS 15.3.4, before the fix: a 50% seek in
 * "Jellyfin" froze 13 of 13 times, and a seek into its last 10 s ended it at once 4 of 4.
 */
import { beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { MAX_SEEK_TRACK_SECONDS, MIN_SEEK_TRACK_SECONDS } from '../lib/fixture-contract.js';
import {
  authenticate,
  getAudioItems,
  hasChangingBitRate,
  selectSeekTrack,
} from '../lib/jellyfin.js';
import { failRequests } from '../lib/failRequests.js';
import { arrange } from '../lib/arrange.js';
import { Key, press, see, read, toast, fieldIs } from '../lib/verbs.js';
import { audioPlayer } from '../lib/screens/index.js';

const LOCALE = RTA_CONFIG.languages[0];
// locale/custom/en_US.json MessageFlacSeekUnavailable.
const SEEK_UNAVAILABLE_NOTICE =
  "Your account doesn't allow audio transcoding, which is needed to seek in FLAC. Playback continues.";
// locale/custom/en_US.json MessageSeekFailedTryAgain.
const SEEK_FAILED_NOTICE = "Couldn't move to that point in the track. Try again.";
// Past the end of what is left to play: the guard's stall window and the swap to a server
// stream both fit inside it.
const END_SLACK_MS = 30000;
// How much of the changing-rate MP3 is left to play after its seek, and how far past its end the
// clock may read: one update, where Roku's own seek leaves it many seconds out.
const CHANGING_LEFT_SECONDS = 30;
const CLOCK_SLACK_SECONDS = 2;

let session;
let flac;
let mp3;
let changingMp3;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  const tracks = await getAudioItems(session);
  flac = selectSeekTrack(tracks, 'flac', RTA_CONFIG.audioFlacTrack);
  const fixed = tracks.filter((track) => !hasChangingBitRate(track));
  mp3 = selectSeekTrack(fixed, 'mp3', RTA_CONFIG.audioMp3Track);
  changingMp3 = selectSeekTrack(tracks.filter(hasChangingBitRate), 'mp3');
  // The cases are required, so a missing track throws instead of skipping.
  for (const [container, item] of [
    ['flac', flac],
    ['fixed-rate mp3', mp3],
    ['changing-rate mp3', changingMp3],
  ]) {
    if (!item) {
      throw new Error(
        `no ${container} track between ${MIN_SEEK_TRACK_SECONDS}s and ${MAX_SEEK_TRACK_SECONDS}s ` +
          `on ${RTA_CONFIG.server.url}; the audio-seek cases need one`,
      );
    }
  }
});

it('a FLAC seeked to the middle plays to its end and the queue moves on', async () => {
  const length = flac.RunTimeTicks / 1e7;
  await audioPlayer.arrive({ session, locale: LOCALE, item: flac, label: 'audio-seek' });
  const target = await audioPlayer.scrubForward(Math.floor(length / 20), length);
  const left = (length - target) * 1000;
  const started = Date.now();
  await press(Key.Ok, {
    causes: audioPlayer.ended,
    timeout: left + END_SLACK_MS,
    interval: 250,
    label: 'the song ended after a mid-track seek',
  });
  const waited = Date.now() - started;
  // Ending well before the rest could play would be the "ended early" failure, not a fix.
  expect(waited, 'the rest of the song played').toBeGreaterThan(left - 5000);
});

it('a FLAC seeked into its last seconds plays them, then the queue moves on', async () => {
  const length = flac.RunTimeTicks / 1e7;
  await audioPlayer.arrive({ session, locale: LOCALE, item: flac, label: 'audio-seek' });
  // Every step the scrub bar allows: it lands five seconds short of the end.
  const target = await audioPlayer.scrubForward(Math.ceil(length / 10) + 1, length);
  const left = (length - target) * 1000;
  const started = Date.now();
  await press(Key.Ok, {
    causes: audioPlayer.ended,
    timeout: left + END_SLACK_MS,
    interval: 250,
    label: 'the song ended after a near-end seek',
  });
  const waited = Date.now() - started;
  expect(waited, 'the last seconds played instead of being skipped').toBeGreaterThan(left - 2000);
});

it('without audio transcoding, a FLAC seek is refused and the song plays on', async () => {
  const length = flac.RunTimeTicks / 1e7;
  await audioPlayer.arrive({ session, locale: LOCALE, item: flac, label: 'audio-seek' });
  const before = await audioPlayer.content();
  expect(before.id, 'the direct stream has an id').toBeTypeOf('string');
  expect(before.id).not.toBe('');
  expect(before.isFlac).toBe(true);
  expect(before.isServerSeek).toBe(false);

  await arrange('user.policy.enableAudioPlaybackTranscoding', false, { from: 'global' });
  await audioPlayer.scrubForward(Math.floor((length * 0.75) / 10), length);

  const position = await audioPlayer.position();
  expect(position, 'the direct stream reports its position').toBeGreaterThanOrEqual(0);
  const refusedAt = Date.now();
  await press(Key.Ok, {
    causes: toast(SEEK_UNAVAILABLE_NOTICE),
    label: 'the seek permission notice',
  });
  await see(audioPlayer.thumb, {
    timeout: 5000,
    label: 'the scrub thumb keeps focus after the refused seek',
  });
  // The bar's time went back to where the song plays, not the refused target.
  const { text } = await read({ text: '#seekTimestamp.text' });
  expect(audioPlayer.toSeconds(text), 'the bar shows the playing position').toBeLessThan(
    position + (Date.now() - refusedAt) / 1000 + 2,
  );
  await see(
    fieldIs('audioPlayer.position', (v) => Number.isFinite(v) && v > position, { from: 'global' }),
    { timeout: 5000, interval: 250, label: 'the original stream advances after the refused seek' },
  );
  const after = await read(
    {
      state: 'audioPlayer.state',
      id: 'audioPlayer.content.id',
      position: 'audioPlayer.position',
    },
    { from: 'global' },
  );
  expect(after.state).toBe('playing');
  expect(after.id).toBe(before.id);
  expect(after.position, 'playback continued near the original position').toBeLessThan(
    position + (Date.now() - refusedAt) / 1000 + 2,
  );
  await audioPlayer.stop();
});

// A native FLAC seek can end the song at once (measured 2026-10-21: 6 of 10 runs on a Stick 4K
// ended it within 2.5 s), so a seek whose server stream fails is refused instead of made.
it('when the server stream for a seek fails, the seek is refused and the song plays on', async () => {
  const length = flac.RunTimeTicks / 1e7;
  await audioPlayer.arrive({ session, locale: LOCALE, item: flac, label: 'audio-seek' });
  // The next PlaybackInfo is the seek's: the song's own already loaded.
  await failRequests([{ prefix: 'playbackInfo', kind: 'timeout', times: 1 }]);
  const target = await audioPlayer.scrubForward(Math.floor((length * 0.75) / 10), length);
  await press(Key.Ok, { causes: toast(SEEK_FAILED_NOTICE), label: 'the seek-failed notice' });
  await see(audioPlayer.playing, {
    timeout: 15000,
    interval: 250,
    label: 'the song playing on after the refused seek',
  });
  // Still the song, at the position it had before the seek rather than at the target.
  const now = await read({ view: 'subtype()' });
  expect(now.view, 'still on the audio player').toBe('AudioPlayerView');
  const { position } = await read({ position: 'audioPlayer.position' }, { from: 'global' });
  expect(position, 'the player stayed where it was, not at the target').toBeLessThan(target - 10);
  await audioPlayer.stop();
});

it('an MP3 with a changing bit rate plays on from the place it was moved to', async () => {
  const length = changingMp3.RunTimeTicks / 1e7;
  await audioPlayer.arrive({ session, locale: LOCALE, item: changingMp3, label: 'audio-seek' });
  const target = await audioPlayer.scrubForward(
    Math.floor((length - CHANGING_LEFT_SECONDS) / 10),
    length,
  );
  const left = (length - target) * 1000;
  const started = Date.now();
  await press(Key.Ok, {
    causes: audioPlayer.ended,
    // Written so that a time that cannot be read, once the player has closed, does not break it
    while: fieldIs(
      '#positionTimestamp.text',
      (text) => !(audioPlayer.toSeconds(text) > length + CLOCK_SLACK_SECONDS),
    ),
    timeout: left + END_SLACK_MS,
    interval: 250,
    label: 'the song ended with the clock at its end',
  });
  expect(Date.now() - started, 'the rest of the song played').toBeGreaterThan(left - 5000);
});

it('an MP3 seek stays in the stream that is playing', async () => {
  const length = mp3.RunTimeTicks / 1e7;
  await audioPlayer.arrive({ session, locale: LOCALE, item: mp3, label: 'audio-seek' });
  const sessionBefore = (await audioPlayer.content()).id;
  const target = await audioPlayer.scrubForward(3, length);
  await press(Key.Ok, {
    causes: audioPlayer.positionAtLeast(target - 2),
    timeout: 15000,
    interval: 250,
    label: 'the MP3 seek landed',
  });
  await see(audioPlayer.playing, {
    timeout: 15000,
    interval: 250,
    label: 'the MP3 playing after its seek',
  });
  const after = await audioPlayer.content();
  expect(after.id, 'no new stream for an MP3 seek').toBe(sessionBefore);
  expect(after.isServerSeek, 'not a server stream').toBe(false);
  await audioPlayer.stop();
});
