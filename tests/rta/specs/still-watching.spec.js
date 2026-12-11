/**
 * RTA functional test: "Are you still watching?" (#982).
 *
 * When the queue moves on by itself after enough unattended videos, the next video plays
 * under a centered prompt that any key answers. With no answer in 30 s the video pauses with
 * its OSD up. Reaching the real trigger takes an hour or more of playback, so the spec turns
 * on the RTA-only `rtaForceStillWatching` hook (source/utils/globals.bs), which makes every
 * automatic advance ask. What the hook skips (when to ask) is unit-tested in
 * tests/source/unit/utils/stillWatching.spec.bs.
 *
 * The episode is resolved at runtime by capability (`findEpisodeWithNext`), never by
 * name, so this runs against whichever server `RTA_SERVER_*` points at (#910).
 *
 * Requires a reachable device + .env (ROKU_IP / ROKU_PASSWORD), same as screens.spec.
 */
import { afterAll, beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate, findEpisodeWithNext } from '../lib/jellyfin.js';
import { clearUserSettings } from '../lib/seed.js';
import { arrange, arrangeVideoSeek } from '../lib/arrange.js';
import { home, overlayDialog, videoPlayer } from '../lib/screens/index.js';
import { Key, press, read, see } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];

// Same budgets as playback-advance.spec.js: seek this close to the end, then allow for the
// handover to the next episode against a remote server.
const SECONDS_BEFORE_END = 10;
const ADVANCE_TIMEOUT_MS = 120000;

// The prompt waits 30 s (STILL_WATCHING_RESPONSE_SECONDS); the pause lands on the next tick.
const PROMPT_TIMEOUT_MS = 45000;

let session;
let episode;
let seedAttempted = false;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  episode = await findEpisodeWithNext(session);
  if (!episode) {
    throw new Error(
      `still-watching setup: no series on ${session.serverUrl} has two episodes, so nothing advances`,
    );
  }
});

// The setting this file pins outlives it otherwise: the registry is restored only once the
// whole run ends, so every spec after this one would queue the next episode. Delete the key
// (null) so they start from the default.
afterAll(async () => {
  if (seedAttempted) await clearUserSettings(session.userId, ['playbackPlayNextEpisode']);
});

/** Play an episode to its end with the hook on, and wait for the prompt over the next one. */
async function advanceIntoPrompt() {
  // Auto-advance needs the next episode queued; pin the setting that queues it (see
  // playback-advance.spec.js). rta-run.js restores the whole registry afterwards.
  seedAttempted = true;
  await home.arrive({
    session,
    locale: LOCALE,
    label: 'still-watching',
    userSettings: { playbackPlayNextEpisode: 'enabled' },
  });
  await arrange('rtaForceStillWatching', true, { from: 'global' });

  await videoPlayer.cast(episode.id);
  await see(videoPlayer.playing(episode.id), {
    timeout: 90000,
    interval: 1000,
    label: `first episode playing (${episode.seriesName})`,
  });
  // Seek from the SERVER's runtime, not the player's `duration`; see findEpisodeWithNext.
  await arrangeVideoSeek(episode.id, episode.runTimeSeconds - SECONDS_BEFORE_END);

  await see(videoPlayer.playing(episode.nextId), {
    timeout: ADVANCE_TIMEOUT_MS,
    interval: 2000,
    label: `advanced to the next episode (${episode.nextId})`,
  });
  await see(overlayDialog.open, {
    timeout: 10000,
    label: 'still-watching prompt over the next episode',
  });
}

it('any key answers the prompt and the next episode keeps playing', async () => {
  try {
    await advanceIntoPrompt();
    const { subheading } = await read({ subheading: '#jrDialog.subheading' }, { from: 'scene' });
    expect(subheading, 'the prompt counts down').toMatch(/\d/);

    // Down, not OK: any key answers, and the answer is all it does. On a bare player Down
    // would open the OSD.
    await press(Key.Down, {
      causes: overlayDialog.closed,
      timeout: 10000,
      label: 'a key answered the still-watching prompt',
    });
    const { visible } = await read({ visible: '#osd.visible' }, { from: 'scene' });
    expect(visible, 'the answering key also opened the OSD').toBe(false);
    const { state } = await videoPlayer.read(episode.nextId, { state: 'state' });
    expect(state).toBe('playing');
  } finally {
    await videoPlayer.stop();
  }
}, 300000);

it('with no answer the video pauses with its OSD up', async () => {
  try {
    await advanceIntoPrompt();

    await see(videoPlayer.paused(episode.nextId), {
      timeout: PROMPT_TIMEOUT_MS,
      interval: 1000,
      label: 'no answer paused the next episode',
    });
    await see(overlayDialog.closed, { timeout: 10000, label: 'the unanswered prompt closed' });
    const { visible } = await read({ visible: '#osd.visible' }, { from: 'scene' });
    expect(visible, 'the paused player shows its OSD').toBe(true);
  } finally {
    await videoPlayer.stop();
  }
}, 300000);
