/**
 * A seek in a song still ends the song (#662).
 *
 * Roku can't finish a FLAC it starts mid-file when the file's last frame is shorter than its
 * frame size: it stalls in `playing` a moment before the end, or ends at once with "malformed
 * data". The demo track "Jellyfin" (Leap Fidei) is such a file. A FLAC seek therefore asks
 * the server for a stream that starts at the target (`audioSeek`, `AudioStream`), and when
 * that can't happen the player leaves the current stream alone. Each case here
 * plays one song, so a song that ends leaves the audio player for the song's details.
 *
 * Measured 2026-10-21 on a Stick 4K, Roku OS 15.3.4, before the fix: a 50% seek in
 * "Jellyfin" froze 13 of 13 times, and a seek into its last 10 s ended it at once 4 of 4.
 */
import { beforeAll, it, expect } from 'vitest';
import { ecp, odc } from 'roku-test-automation';
import { RTA_CONFIG } from '../config.js';
import { authenticate, getJson, tokenHeader } from '../lib/jellyfin.js';
import { seedHome, assertSeedTookEffect } from '../lib/seed.js';
import { hardRelaunch } from '../lib/driver.js';
import { failRequests } from '../lib/failRequests.js';
import {
  getActiveVal,
  getGlobalVal,
  press,
  stopPlayback,
  waitFor,
  waitFocusInside,
  waitToast,
} from '../lib/steps.js';

const LOCALE = RTA_CONFIG.languages[0];
const FLAC_TRACK = 'Jellyfin';
const MP3_TRACK = 'Thunderdays';
// locale/custom/en_US.json MessageFlacSeekUnavailable.
const SEEK_UNAVAILABLE_NOTICE =
  "Your account doesn't allow audio transcoding, which is needed to seek in FLAC. Playback continues.";
// locale/custom/en_US.json MessageSeekFailedTryAgain.
const SEEK_FAILED_NOTICE = "Couldn't move to that point in the track. Try again.";
// Past the end of what is left to play: the guard's stall window and the swap to a server
// stream both fit inside it.
const END_SLACK_MS = 30000;

let session;
let tracks;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  const res = await getJson(
    `${RTA_CONFIG.server.url}/Users/${session.userId}/Items?IncludeItemTypes=Audio&Recursive=true&Fields=MediaSources`,
    tokenHeader(session.token),
  );
  tracks = res.Items;
  // The cases are about these two files; without them the spec would prove nothing.
  for (const [name, container] of [
    [FLAC_TRACK, 'flac'],
    [MP3_TRACK, 'mp3'],
  ]) {
    const track = tracks.find((t) => t.Name === name);
    if (!track || track.MediaSources?.[0]?.Container !== container) {
      throw new Error(`demo fixture changed: no ${container} track named "${name}"`);
    }
  }
});

function track(name) {
  return tracks.find((t) => t.Name === name);
}

/** Cold start on Home, then play one song by casting it, and wait for it to play. */
async function playSong(name) {
  const expectedServer = await seedHome(session, LOCALE);
  await hardRelaunch();
  await assertSeedTookEffect(expectedServer, 'audio-seek');
  await ecp.sendInput({ params: { contentId: `id=${track(name).Id}|action=play` } });
  await waitFor('subtype()', (v) => v === 'AudioPlayerView', {
    read: getActiveVal,
    timeout: 30000,
    interval: 250,
    label: 'the audio player opened',
  });
  await waitFor('audioPlayer.state', (v) => v === 'playing', {
    read: getGlobalVal,
    timeout: 30000,
    interval: 250,
    label: `${name} playing`,
  });
}

/**
 * Scrub forward by `steps` ten-second steps and commit with OK, from the scrub bar the
 * player gives focus on Up. Returns where the seek lands, in the whole track.
 */
async function scrubForward(steps, lengthSeconds) {
  const from = await getGlobalVal('audioPlayer.position');
  await press(ecp.Key.Up);
  for (let i = 0; i < steps; i++) await press(ecp.Key.Right);
  await press(ecp.Key.Ok);
  // The scrub bar stops five seconds short of the end (processScrubAction).
  return Math.min(from + steps * 10, lengthSeconds - 5);
}

/** Waits for the one-song queue to end, which leaves the audio player. Returns the wait in ms. */
async function waitSongEnded(label, timeout) {
  const started = Date.now();
  await waitFor('subtype()', (v) => v === 'ItemDetails', {
    read: getActiveVal,
    timeout,
    interval: 250,
    label,
  });
  return Date.now() - started;
}

it('a FLAC seeked to the middle plays to its end and the queue moves on', async () => {
  const flac = track(FLAC_TRACK);
  const length = flac.RunTimeTicks / 1e7;
  await playSong(FLAC_TRACK);
  const target = await scrubForward(Math.floor(length / 20), length);
  const left = (length - target) * 1000;
  const waited = await waitSongEnded('the song ended after a mid-track seek', left + END_SLACK_MS);
  // Ending well before the rest could play would be the "ended early" failure, not a fix.
  expect(waited, 'the rest of the song played').toBeGreaterThan(left - 5000);
});

it('a FLAC seeked into its last seconds plays them, then the queue moves on', async () => {
  const flac = track(FLAC_TRACK);
  const length = flac.RunTimeTicks / 1e7;
  await playSong(FLAC_TRACK);
  // Every step the scrub bar allows: it lands five seconds short of the end.
  const target = await scrubForward(Math.ceil(length / 10) + 1, length);
  const left = (length - target) * 1000;
  const waited = await waitSongEnded('the song ended after a near-end seek', left + END_SLACK_MS);
  expect(waited, 'the last seconds played instead of being skipped').toBeGreaterThan(left - 2000);
});

it(
  'without audio transcoding, a FLAC seek is refused and the song plays to its end',
  async () => {
    const length = track(FLAC_TRACK).RunTimeTicks / 1e7;
    await playSong(FLAC_TRACK);
    const streamId = await getGlobalVal('audioPlayer.content.id');
    expect(streamId, 'the direct stream has an id').toBeTypeOf('string');
    expect(streamId).not.toBe('');
    expect(await getGlobalVal('audioPlayer.content.isFlac')).toBe(true);
    expect(await getGlobalVal('audioPlayer.content.isServerSeek')).toBe(false);

    await odc.setValue({
      base: 'global',
      keyPath: 'user.policy.enableAudioPlaybackTranscoding',
      value: false,
    });
    await press(ecp.Key.Up);
    await waitFocusInside('#thumb', {
      timeout: 5000,
      label: 'the scrub thumb has focus before moving it',
    });
    const steps = Math.floor((length * 0.75) / 10);
    for (let i = 0; i < steps; i++) await press(ecp.Key.Right);

    const position = await getGlobalVal('audioPlayer.position');
    expect(position, 'the direct stream reports its position').toBeGreaterThanOrEqual(0);
    const refusedAt = Date.now();
    const left = (length - position) * 1000;
    await press(ecp.Key.Ok);
    await waitToast(SEEK_UNAVAILABLE_NOTICE, { label: 'the seek permission notice' });
    await waitFocusInside('#thumb', {
      timeout: 5000,
      label: 'the scrub thumb keeps focus after the refused seek',
    });
    // The bar's time went back to where the song plays, not the refused target.
    const [minutes, seconds] = (await getActiveVal('#seekTimestamp.text')).split(':').map(Number);
    expect(minutes * 60 + seconds, 'the bar shows the playing position').toBeLessThan(
      position + (Date.now() - refusedAt) / 1000 + 2,
    );
    await waitFor('audioPlayer.position', (v) => Number.isFinite(v) && v > position, {
      read: getGlobalVal,
      timeout: 5000,
      interval: 250,
      label: 'the original stream advances after the refused seek',
    });
    expect(await getGlobalVal('audioPlayer.state')).toBe('playing');
    expect(await getGlobalVal('audioPlayer.content.id')).toBe(streamId);
    const currentPosition = await getGlobalVal('audioPlayer.position');
    expect(currentPosition, 'playback continued near the original position').toBeLessThan(
      position + (Date.now() - refusedAt) / 1000 + 2,
    );
    await waitSongEnded(
      'the unchanged song ended and returned to its details',
      left + END_SLACK_MS - (Date.now() - refusedAt),
    );
    expect(Date.now() - refusedAt, 'the rest of the song played').toBeGreaterThan(left - 5000);
  },
  // Allow the full song, plus the launch, playback and end waits.
  360000,
);

// A native FLAC seek can end the song at once (measured 2026-10-21: 6 of 10 runs on a Stick 4K
// ended it within 2.5 s), so a seek whose server stream fails is refused instead of made.
it('when the server stream for a seek fails, the seek is refused and the song plays on', async () => {
  const flac = track(FLAC_TRACK);
  const length = flac.RunTimeTicks / 1e7;
  await playSong(FLAC_TRACK);
  // The next PlaybackInfo is the seek's: the song's own already loaded.
  await failRequests([{ prefix: 'playbackInfo', kind: 'timeout', times: 1 }]);
  const target = await scrubForward(Math.floor((length * 0.75) / 10), length);
  await waitToast(SEEK_FAILED_NOTICE, { label: 'the seek-failed notice' });
  await waitFor('audioPlayer.state', (v) => v === 'playing', {
    read: getGlobalVal,
    timeout: 15000,
    interval: 250,
    label: 'the song playing on after the refused seek',
  });
  // Still the song, at the position it had before the seek rather than at the target.
  expect(await getActiveVal('subtype()'), 'still on the audio player').toBe('AudioPlayerView');
  const position = await getGlobalVal('audioPlayer.position');
  expect(position, 'the player stayed where it was, not at the target').toBeLessThan(target - 10);
  await stopPlayback();
});

it('an MP3 seek stays in the stream that is playing', async () => {
  const mp3 = track(MP3_TRACK);
  const length = mp3.RunTimeTicks / 1e7;
  await playSong(MP3_TRACK);
  const sessionBefore = await getGlobalVal('audioPlayer.content.id');
  await scrubForward(3, length);
  await waitFor('audioPlayer.state', (v) => v === 'playing', {
    read: getGlobalVal,
    timeout: 15000,
    interval: 250,
    label: 'the MP3 playing after its seek',
  });
  expect(await getGlobalVal('audioPlayer.content.id'), 'no new stream for an MP3 seek').toBe(
    sessionBefore,
  );
  expect(await getGlobalVal('audioPlayer.content.isServerSeek'), 'not a server stream').toBe(false);
  await stopPlayback();
});
