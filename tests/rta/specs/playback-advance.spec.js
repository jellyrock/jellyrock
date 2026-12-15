/**
 * RTA functional test: an episode that plays to its natural end hands over to the next
 * episode in the queue, or, on Repeat One, plays again from its start.
 *
 * The advance is owned by `PlayerHostView.onPlayerStateChange`, which only acts when it
 * hears the player's `finished`. #898 broke that without a single failing test: the
 * player's own `m.top.unobserveField("state")` also removed the HOST's observer (pinned in
 * tests/source/unit/platform/ObserverRegistry.spec.bs), so every natural end left a
 * stopped player on a black screen. Nothing else in the suite plays anything to its end.
 *
 * The episode is resolved at runtime by capability (`findEpisodeWithNext`), never by
 * name, so this runs against whichever server `RTA_SERVER_*` points at (#910).
 *
 * Requires a reachable device + .env (ROKU_IP / ROKU_PASSWORD), same as screens.spec.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import {
  authenticate,
  findEpisodeWithNext,
  getJson,
  setPlaybackPosition,
  tokenHeader,
} from '../lib/jellyfin.js';
import { clearUserSettings } from '../lib/seed.js';
import { arrange, arrangeVideoSeek } from '../lib/arrange.js';
import { home, videoPlayer } from '../lib/screens/index.js';
import { fieldIs, read, see } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];

// How far before the end to seek. Long enough for Roku to accept the seek and resume
// playing before the stream runs out, short enough that the wait below is not spent
// watching an episode.
const SECONDS_BEFORE_END = 10;

// Budget for the whole handover once the seek lands: the remaining seconds of the first
// episode, the host tearing that player down, the next player's metadata fetch against a
// remote server, and its stream start (measured ~5-7 s on every device; tests/rta/lib/CLAUDE.md).
const ADVANCE_TIMEOUT_MS = 120000;

let session;
let episode;
let seedAttempted = false;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  episode = await findEpisodeWithNext(session);
  if (!episode) {
    throw new Error(
      `playback-advance setup: no series on ${session.serverUrl} has two episodes, so there is nothing to advance to`,
    );
  }
});

// The settings these cases pin outlive the file otherwise: the registry is restored only once
// the whole run ends, so every spec after this one would queue the next episode and play a
// Cinema Mode intro first. Delete the keys (null) so they start from the defaults.
afterAll(async () => {
  if (seedAttempted) {
    await clearUserSettings(session.userId, ['playbackPlayNextEpisode', 'playbackCinemaMode']);
  }
});

const repeatRecorded = (selected) =>
  fieldIs('#showPlaybackSettings.isButtonSelected', (v) => v === selected, { from: 'scene' });

// Plays the episode with the next one in its queue, and returns once it is playing.
async function playEpisodeWithNextQueued() {
  // Auto-advance only happens when the queue holds the next episode, and
  // LoadVideoContentTask only queues it when this setting allows. Its default
  // ("webclient") defers to a per-user SERVER setting, which would make the result a
  // fact about the fixture rather than the app, so pin it. rta-run.js restores the
  // whole registry afterwards.
  seedAttempted = true;
  await home.arrive({
    session,
    locale: LOCALE,
    label: 'playback-advance',
    userSettings: { playbackPlayNextEpisode: 'enabled' },
  });

  await videoPlayer.cast(episode.id);
  await see(videoPlayer.playing(episode.id), {
    timeout: 90000,
    interval: 1000,
    label: `first episode playing (${episode.seriesName})`,
  });
}

// Sends the player the transport command a dashboard's Next or Previous button (or a voice
// command) ends in. The handler is driven through ODC: the remote's NextTrack/PreviousTrack to
// transport-command mapping is covered by remoteCommand's unit tests, and a REST command needs
// a command channel to the Roku that an https server without the companion plugin lacks.
async function sendTransportCommand(command) {
  await videoPlayer.transport(episode.id, command);
}

// Seeks to SECONDS_BEFORE_END before the end and returns the position sought. Seek from the
// SERVER's runtime, not the player's `duration`; see findEpisodeWithNext.
async function seekNearEnd() {
  const seekTo = episode.runTimeSeconds - SECONDS_BEFORE_END;
  await arrangeVideoSeek(episode.id, seekTo);
  return seekTo;
}

// Seeks the intro to SECONDS_BEFORE_END before its end, once it plays, so it still ends on
// its own and the wait after it is not spent watching the trailer.
async function seekIntroNearEnd(intro) {
  await see(videoPlayer.playing(episode.id), {
    timeout: 30000,
    interval: 1000,
    label: `intro playing before its seek (${episode.seriesName})`,
  });
  await arrangeVideoSeek(episode.id, intro.runTimeSeconds - SECONDS_BEFORE_END);
}

// The id and runtime in seconds of the first intro the server serves for an item, or undefined
// when it serves none (the public demo has no Intros plugin).
async function introFor(itemId) {
  const introsUrl = `${session.serverUrl}/Users/${session.userId}/Items/${itemId}/Intros`;
  const intros = (await getJson(introsUrl, tokenHeader(session.token)))?.Items ?? [];
  const intro = intros[0];
  if (!intro) return undefined;
  if (!(intro.RunTimeTicks > 0)) {
    throw new Error(
      `intro ${intro.Id} from ${session.serverUrl} has no positive RunTimeTicks, so the case cannot seek it`,
    );
  }
  return { id: intro.Id, runTimeSeconds: Math.floor(intro.RunTimeTicks / 10000000) };
}

// Seeds Home with Cinema Mode on and the next episode queued, cold-starts the app so it reads
// the seed, and returns on Home.
async function relaunchWithCinemaMode(label) {
  seedAttempted = true;
  await home.arrive({
    session,
    locale: LOCALE,
    label,
    userSettings: { playbackPlayNextEpisode: 'enabled', playbackCinemaMode: 'true' },
  });
}

it('an episode that ends naturally advances to the next episode', async () => {
  try {
    await playEpisodeWithNextQueued();
    await seekNearEnd();
    await see(videoPlayer.playing(episode.nextId), {
      timeout: ADVANCE_TIMEOUT_MS,
      interval: 2000,
      label: `advanced to the next episode (${episode.nextId})`,
    });
  } finally {
    await videoPlayer.stop();
  }
}, 300000);

// Repeat One wins over the advance: the queue holds the next episode, and the end plays this
// one again from its start (queueRepeat.nextIndex). The mode is set by writing the OSD's pick
// field, which runs the handler a gear pick runs; dialogs.spec.js walks the gear itself.
it('an episode on Repeat One plays again from its start instead of advancing', async () => {
  try {
    await playEpisodeWithNextQueued();
    await arrange('#osd.repeatModePick', 'RepeatOne', { from: 'scene' });
    // The gear lights once the queue holds the mode (VideoPlayerView.onRepeatModePicked).
    await see(repeatRecorded(true), {
      timeout: 10000,
      label: 'Repeat One recorded on the queue',
    });

    const seekTo = await seekNearEnd();
    // The seek has landed, so the position can fall below seekTo only through a remount.
    await see(
      videoPlayer.positionIs(episode.id, (v) => typeof v === 'number' && v >= seekTo - 1),
      {
        timeout: 30000,
        interval: 1000,
        label: 'seek landed near the end',
      },
    );
    await see(
      videoPlayer.positionIs(
        episode.id,
        (v) => typeof v === 'number' && v < seekTo - SECONDS_BEFORE_END,
      ),
      {
        timeout: ADVANCE_TIMEOUT_MS,
        interval: 2000,
        label: `played ${episode.id} again from its start`,
      },
    );
  } finally {
    await videoPlayer.stop();
  }
}, 300000);

// A remote or voice Next follows the queue's repeat mode like the OSD button: on Repeat One it
// plays this item again instead of moving on (queueRepeat.nextIndex). The seek goes to the
// middle, not the end, so the natural end's own replay cannot satisfy the wait.
it('a remote Next on Repeat One plays the episode again instead of advancing', async () => {
  try {
    await playEpisodeWithNextQueued();
    await arrange('#osd.repeatModePick', 'RepeatOne', { from: 'scene' });
    await see(repeatRecorded(true), {
      timeout: 10000,
      label: 'Repeat One recorded on the queue',
    });

    const seekTo = Math.min(60, Math.floor(episode.runTimeSeconds / 2));
    await arrangeVideoSeek(episode.id, seekTo);
    await see(
      videoPlayer.positionIs(episode.id, (v) => typeof v === 'number' && v >= seekTo - 1),
      {
        timeout: 30000,
        interval: 1000,
        label: 'seek landed',
      },
    );

    await sendTransportCommand('next');
    await see(
      videoPlayer.positionIs(episode.id, (v) => typeof v === 'number' && v < seekTo - 15),
      {
        timeout: 60000,
        interval: 1000,
        label: `${episode.id} played again from its start after a Next`,
      },
    );
  } finally {
    await videoPlayer.stop();
  }
}, 300000);

// Previous on the first item of a queue on Repeat All wraps to the last (queueRepeat.previousIndex).
// The queue holds the series' episodes after this one, so the last is not `episode.nextId`.
it('a remote Previous on Repeat All wraps from the first episode to the last', async (testCtx) => {
  try {
    await playEpisodeWithNextQueued();
    await arrange('#osd.repeatModePick', 'RepeatAll', { from: 'scene' });
    await see(repeatRecorded(true), {
      timeout: 10000,
      label: 'Repeat All recorded on the queue',
    });
    // The rest of the series joins the queue after the player loads; with one item queued,
    // Previous on Repeat All wraps to the same item and the case could not tell a wrap.
    await see(
      videoPlayer.queueCountIs((v) => v >= 2),
      {
        timeout: 30000,
        interval: 1000,
        label: 'next episode queued',
      },
    );
    expect(await videoPlayer.queuePosition(), 'the case starts on the first episode').toBe(0);
    const count = await videoPlayer.queueCount();
    // With two queued, the last is also the next, so a step forward would pass for a wrap.
    if (count < 3) testCtx.skip(`${session.serverUrl} queues ${count} episodes; a wrap needs 3`);

    await sendTransportCommand('previous');
    await see(
      videoPlayer.queuePositionIs((v) => v === count - 1),
      {
        timeout: 60000,
        interval: 1000,
        label: `wrapped to the last of ${count} queued episodes after a Previous`,
      },
    );
    await see(videoPlayer.playing(), {
      timeout: ADVANCE_TIMEOUT_MS,
      interval: 2000,
      label: 'the last episode playing',
    });
  } finally {
    await videoPlayer.stop();
  }
}, 300000);

// Cinema Mode plays an intro in the launched episode's own queue slot and keeps the episode
// behind it, so the slot has to go once the episode plays: left in, the queue reads
// [episode, episode, next], Previous is enabled on the episode and goes back to a copy of
// it, and a repeat of the queue plays the episode twice per loop (QueueManager.advanceTo
// drops the slot). Needs a server whose Intros plugin answers for the episode; the public
// demo does not, so the case skips there with the server named.
it('an episode behind a Cinema Mode intro has no stale slot before it', async (testCtx) => {
  const intro = await introFor(episode.id);
  if (!intro) testCtx.skip(`${session.serverUrl} serves no intro for the episode`);
  // The advance case above leaves the episode with a resume position, so reset it first.
  await setPlaybackPosition(session, episode.id, 0);

  await relaunchWithCinemaMode('playback-advance cinema mode');

  try {
    await videoPlayer.cast(episode.id);
    // The player node carries the queue item's id while it plays the intro; its videoId
    // carries the intro's. Both mounts are read by the episode's id.
    await see(
      videoPlayer.videoIdIs(episode.id, (v) => v === intro.id),
      {
        timeout: 90000,
        interval: 1000,
        label: `intro playing before ${episode.seriesName}`,
      },
    );
    // A reload during the intro (a retry, or a track or gear change) loads the intro again,
    // not the episode with the intro's version, which the server refuses. A gear pick is the
    // reload a viewer can make, with a cap too high to change the intro's direct play, and
    // every load answers with a new PlaySessionId.
    const { introSession } = await videoPlayer.read(episode.id, { introSession: 'PlaySessionId' });
    await arrange(
      '#osd.playbackCapsPick',
      { field: 'maxBitrateMbps', value: 120 },
      { from: 'scene' },
    );
    await see(
      videoPlayer.playSessionIs(episode.id, (v) => Boolean(v) && v !== introSession),
      {
        timeout: 30000,
        interval: 1000,
        label: `intro reloaded by a gear pick (${episode.seriesName})`,
      },
    );
    const { videoId } = await videoPlayer.read(episode.id, { videoId: 'videoId' });
    expect(videoId, 'the reload loads the intro again').toBe(intro.id);
    await seekIntroNearEnd(intro);
    await see(
      videoPlayer.videoIdIs(episode.id, (v) => v === episode.id),
      {
        timeout: ADVANCE_TIMEOUT_MS,
        interval: 2000,
        label: `episode playing after its intro (${episode.seriesName})`,
      },
    );
    await videoPlayer.openOsd(episode.id, 'osd up on the episode');
    const { hasPrevious, hasNext } = await read(
      { hasPrevious: '#itemBack.isEnabled', hasNext: '#itemNext.isEnabled' },
      { from: 'scene' },
    );
    expect(hasPrevious, 'nothing before the episode once its intro slot is gone').toBe(false);
    expect(hasNext, 'the next episode is still queued behind it').toBe(true);
  } finally {
    await videoPlayer.stop();
  }
}, 300000);

// A Repeat One pick while the intro plays used to leave the launched item twice in the queue:
// the intro's end replayed index 0, the slot the intro played in, which loaded as the episode
// while the tagged copy stayed behind it (QueueManager.advanceTo drops the slot on arrival).
// Needs a server whose Intros plugin answers for the episode, so the case skips elsewhere.
it('a Repeat One pick during a Cinema Mode intro plays the episode once, with no slot before it', async (testCtx) => {
  const intro = await introFor(episode.id);
  if (!intro) testCtx.skip(`${session.serverUrl} serves no intro for the episode`);
  await setPlaybackPosition(session, episode.id, 0);

  await relaunchWithCinemaMode('playback-advance cinema mode repeat one');

  try {
    await videoPlayer.cast(episode.id);
    await see(
      videoPlayer.videoIdIs(episode.id, (v) => v === intro.id),
      {
        timeout: 90000,
        interval: 1000,
        label: `intro playing before ${episode.seriesName}`,
      },
    );
    await arrange('#osd.repeatModePick', 'RepeatOne', { from: 'scene' });
    await see(repeatRecorded(true), {
      timeout: 10000,
      label: 'Repeat One recorded on the queue',
    });
    await seekIntroNearEnd(intro);
    await see(
      videoPlayer.videoIdIs(episode.id, (v) => v === episode.id),
      {
        timeout: ADVANCE_TIMEOUT_MS,
        interval: 2000,
        label: `episode playing after its intro (${episode.seriesName})`,
      },
    );
    await arrange('#osd.repeatModePick', 'RepeatNone', { from: 'scene' });
    await see(repeatRecorded(false), {
      timeout: 10000,
      label: 'Repeat off recorded on the queue',
    });
    await videoPlayer.openOsd(episode.id, 'osd up on the episode');
    const { hasPrevious, hasNext } = await read(
      { hasPrevious: '#itemBack.isEnabled', hasNext: '#itemNext.isEnabled' },
      { from: 'scene' },
    );
    expect(hasPrevious, 'nothing before the episode once its intro slot is gone').toBe(false);
    expect(hasNext, 'the next episode is still queued behind it').toBe(true);
    // The stale slot sits at position 1, so Previous reads false either way. It shows when the
    // episode ends: the queue moves to that copy and replays the episode, never reaching the next.
    await seekNearEnd();
    await see(videoPlayer.playing(episode.nextId), {
      timeout: ADVANCE_TIMEOUT_MS,
      interval: 2000,
      label: `advanced to the next episode, not a second copy (${episode.nextId})`,
    });
  } finally {
    await videoPlayer.stop();
  }
}, 300000);

// Cinema Mode is spent by the first load of a queue, intro or not (jellyfin-web decides once
// per play request, for the first item only, and returns no intros on a resume). A resumed
// launch plays no intro, so the flag must not wait for the next item: left armed, the next
// episode the queue reaches plays an intro mid-binge. Needs a server whose Intros plugin
// answers for the next episode, so the case skips elsewhere with the server named.
it('a resumed launch spends Cinema Mode, so the next episode plays no intro', async (testCtx) => {
  if (!(await introFor(episode.nextId)))
    testCtx.skip(`${session.serverUrl} serves no intro for the next episode`);
  // Resume the launched episode near its end, and play the next one from the start, so the
  // only reason the next episode could get an intro is a Cinema Mode flag left armed.
  await setPlaybackPosition(session, episode.id, (episode.runTimeSeconds - 20) * 10000000);
  await setPlaybackPosition(session, episode.nextId, 0);

  await relaunchWithCinemaMode('playback-advance cinema mode resume');

  try {
    // The deep link resumes from the saved position, so no intro plays first.
    await videoPlayer.cast(episode.id);
    await see(
      videoPlayer.videoIdIs(episode.id, (v) => v === episode.id),
      {
        timeout: 90000,
        interval: 1000,
        label: `resumed episode playing with no intro (${episode.seriesName})`,
      },
    );
    await see(videoPlayer.videoIdIs(episode.nextId, Boolean), {
      timeout: ADVANCE_TIMEOUT_MS,
      interval: 2000,
      label: `next episode loaded (${episode.nextId})`,
    });
    const { videoId } = await videoPlayer.read(episode.nextId, { videoId: 'videoId' });
    expect(videoId, 'the next episode plays itself, not a Cinema Mode intro').toBe(episode.nextId);
  } finally {
    await videoPlayer.stop();
  }
}, 300000);
