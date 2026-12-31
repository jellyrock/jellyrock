/**
 * What the player shows over a video: the button that skips a marked part, the button for the next
 * episode, and what happens when a video cannot play. The failures are made on purpose, by sending
 * the next video load to an address the server has nothing at (`rtaFailVideoLoads`).
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { arrange, arrangeVideoSeek } from '../lib/arrange.js';
import { episodeWithNext } from '../lib/detail-content.js';
import {
  authenticate,
  findEpisodeWithSegment,
  getJson,
  getUserData,
  markUnplayed,
  requireHeroId,
  restoreUserData,
  tokenHeader,
} from '../lib/jellyfin.js';
import { home, itemDetails, overlayDialog, videoPlayer } from '../lib/screens/index.js';
import { fieldIs, focusText, Key, press, read, see } from '../lib/verbs.js';

const BUTTON_SECONDS = 30;
// Inside the button's window, with room to read the count before the episode ends
const SECONDS_BEFORE_END = 25;
const BUTTON_ANSWERS_WITHIN_MS = 10000;
// The app looks at the position about once a second, so a skip starts this late at most
const SKIP_STARTS_WITHIN_SECONDS = 3;
// H.264 level 4.2 as Jellyfin writes it, the highest a Roku says it plays (`above-supported-level`)
const HIGHEST_ROKU_LEVEL = 42;

let session;
/** The watch state each title had before this spec first played it, by its id. */
const found = new Map();

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
});

afterAll(async () => {
  for (const [id, state] of found) await restoreUserData(session, id, state);
});

/** Clear the watch state of `id`, so it plays from the start, and keep what it had for the end. */
async function playsFromStart(id) {
  if (!found.has(id)) found.set(id, await getUserData(session, id));
  await markUnplayed(session, id);
}

/** What the server has. A server without it must fail here, by name, not at an empty screen. */
function need(what, value) {
  if (!value) throw new Error(`player-messages setup: ${session.serverUrl} has no ${what}`);
  return value;
}

/** Start on Home, with the settings in `live`, ready to play `id` from its start. */
async function ready(id, label, live) {
  await playsFromStart(id);
  await home.arrive({
    session,
    locale: RTA_CONFIG.languages[0],
    label: `player-messages ${label}`,
    live,
  });
}

const failNextLoad = () => arrange('rtaFailVideoLoads', 1, { from: 'global' });
/** The load that was to fail has: without this, a video that plays proves nothing. */
const loadFailed = fieldIs('rtaFailVideoLoads', (left) => left === 0, { from: 'global' });

it('a part set to skip is skipped, and the button skips one that asks', async () => {
  const recap = need('marked recap', await findEpisodeWithSegment(session, 'Recap'));
  const intro = need('marked intro', await findEpisodeWithSegment(session, 'Intro'));
  expect(intro.id, 'one episode has both').toBe(recap.id);
  const { id } = recap;
  await ready(id, 'segments', {
    playbackSegmentActionRecap: 'skip',
    playbackSegmentActionIntro: 'askToSkip',
  });
  await videoPlayer.cast(id);
  await see(videoPlayer.playing(id), { timeout: 90000, label: 'the episode playing' });

  const seen = [];
  await see(
    videoPlayer.positionIs(id, (p) => {
      seen.push(p);
      return p >= recap.endSeconds;
    }),
    { timeout: 60000, interval: 250, label: 'past the recap' },
  );
  expect(
    seen.filter(
      (p) => p > recap.startSeconds + SKIP_STARTS_WITHIN_SECONDS && p < recap.endSeconds - 1,
    ),
    'no time spent in the recap',
  ).toEqual([]);
  expect(seen.some((p) => p > 0 && p <= recap.startSeconds + SKIP_STARTS_WITHIN_SECONDS)).toBe(
    true,
  );

  await see(videoPlayer.skipShowing(id), { timeout: 60000, interval: 250, label: 'Skip Intro' });
  const { text, at } = await videoPlayer.read(id, {
    text: '#segmentNotification.text',
    at: 'position',
  });
  expect(text).toBe('Skip Intro');
  expect(at, 'the button came up inside the intro').toBeLessThan(intro.endSeconds - 2);
  const pressedAt = Date.now();
  await press(Key.Ok, {
    causes: videoPlayer.positionIs(id, (p) => p >= intro.endSeconds - 1),
    timeout: 30000,
    interval: 250,
    label: "at the intro's end",
  });
  const landed = (await videoPlayer.read(id, { at: 'position' })).at;
  // Playing on would reach the end too, so it has to be further than the time that went by
  expect(landed - at, `from ${at} to ${landed}`).toBeGreaterThan(
    (Date.now() - pressedAt) / 1000 + 1,
  );
  await see(videoPlayer.playing(id), { timeout: 30000, label: 'playing after the intro' });
  await videoPlayer.stop();
}, 240000);

it('near its end an episode counts down to the next one, and the button plays it', async () => {
  const { id, nextId, runTimeSeconds } = need(
    'show with two episodes',
    await episodeWithNext(session),
  );
  await playsFromStart(nextId);
  await ready(id, 'next episode', {
    playbackNextUpButtonSeconds: BUTTON_SECONDS,
    playbackPlayNextEpisode: 'enabled',
  });
  await videoPlayer.cast(id);
  await see(videoPlayer.playing(id), { timeout: 90000, label: 'the first episode playing' });
  await see(
    videoPlayer.queueCountIs((count) => count > 1),
    { timeout: 15000, label: 'the next episode queued' },
  );
  const { state } = await videoPlayer.read(id, { state: '#nextEpisodeNotification.state' });
  expect(state, 'no button at the start').toBe('hidden');

  await arrangeVideoSeek(id, runTimeSeconds - SECONDS_BEFORE_END);
  await see(videoPlayer.nextEpisodeShowing(id), {
    timeout: 30000,
    interval: 250,
    label: 'the button for the next episode',
  });
  const count = async () => {
    const { text, duration, position } = await videoPlayer.read(id, {
      text: '#nextEpisodeNotification.text',
      duration: 'duration',
      position: 'position',
    });
    expect(text).toMatch(/^Next Episode \d+$/);
    const left = Number(text.split(' ').at(-1));
    expect(Math.abs(left - (duration - position)), `${text} at ${position}`).toBeLessThan(2);
    return left;
  };
  const first = await count();
  const { at } = await videoPlayer.read(id, { at: 'position' });
  await see(
    videoPlayer.positionIs(id, (p) => p >= at + 2),
    { timeout: 15000, label: 'two seconds on' },
  );
  const left = await count();
  expect(left, 'the count goes down').toBeLessThan(first);

  // The episode's own end plays the next one too, so the button must do it well before that
  expect(left * 1000, 'time to tell the two apart').toBeGreaterThan(BUTTON_ANSWERS_WITHIN_MS);
  await press(Key.Ok, {
    causes: videoPlayer.queuePositionIs((position) => position === 1),
    timeout: BUTTON_ANSWERS_WITHIN_MS,
    interval: 250,
    label: 'on to the next episode',
  });
  await see(videoPlayer.playing(nextId), { timeout: 90000, label: 'the next episode playing' });
  await videoPlayer.stop();
  expect((await getUserData(session, id)).Played, 'the first one counts as watched').toBe(true);
}, 240000);

/** The H.264 video with the highest level, if that is above what a Roku says it plays. */
async function videoAboveLevel() {
  const { Items } = await getJson(
    `${session.serverUrl}/Items?userId=${session.userId}&includeItemTypes=Video&recursive=true` +
      '&fields=MediaStreams',
    tokenHeader(session.token),
  );
  const levelOf = ({ MediaStreams = [] }) =>
    MediaStreams.find(({ Type, Codec }) => Type === 'Video' && Codec === 'h264')?.Level ?? 0;
  const [highest] = Items.sort((a, b) => levelOf(b) - levelOf(a));
  return highest && levelOf(highest) > HIGHEST_ROKU_LEVEL ? highest : undefined;
}

// The app has a second try for a video it plays directly against the server's advice
it('a video that fails is played another way, with no message', async () => {
  const { Id: id } = need('H.264 video above every Roku', await videoAboveLevel());
  await ready(id, 'retry', { playbackTryDirectH264ProfileLevel: true });
  await failNextLoad();
  await videoPlayer.cast(id);
  await see(videoPlayer.playing(id), {
    while: overlayDialog.closed,
    timeout: 90000,
    interval: 500,
    label: 'playing after the failure',
  });
  await see(loadFailed, { label: 'the first try failed' });
  const { converted } = await videoPlayer.read(id, { converted: 'isTranscoded' });
  expect(converted, 'the server converts it now').toBe(true);
  await see(
    videoPlayer.positionIs(id, (p) => p > 1),
    { timeout: 30000, label: 'going on' },
  );
  await videoPlayer.stop();
}, 180000);

it('a video that cannot play says why, shows the details, and closing either leaves the player', async () => {
  const id = await requireHeroId(session, 'player-messages');
  for (const details of [false, true]) {
    await ready(id, details ? 'error details' : 'error');
    await failNextLoad();
    await videoPlayer.cast(id);
    await see(overlayDialog.is('playback-error'), { timeout: 60000, label: 'the message' });
    const { title, message } = await read(
      { title: '#jrDialog.title', message: '#jrDialog.message' },
      { from: 'scene' },
    );
    expect(title).toBe('Error During Playback');
    // A cause in plain words, then Roku's own code for it
    expect(message).toMatch(/^\S.*\n\n.+ \(-\d+\)$/s);

    if (details) {
      await press(Key.Right, {
        causes: focusText('Details', { within: '#buttonRow' }),
        label: 'focus on Details',
      });
      await press(Key.Ok, {
        causes: overlayDialog.is('playback-error-details'),
        timeout: 10000,
        label: 'the details',
      });
      const { sections } = await read({ sections: '#jrDialog.sections' }, { from: 'scene' });
      const rows = sections.flatMap((section) => section.rows);
      expect(message, 'the same code in both').toContain(
        rows.find((row) => row.id === 'code')?.value,
      );
    }
    await press(details ? Key.Back : Key.Ok, {
      causes: itemDetails.buttons,
      timeout: 20000,
      label: "back on the video's page",
    });
    await see(overlayDialog.closed, { label: 'no message left' });
  }
}, 240000);
