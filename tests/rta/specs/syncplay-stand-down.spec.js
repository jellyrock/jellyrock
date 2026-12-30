/**
 * What this Roku stops doing on its own while it follows a SyncPlay group, since one member's
 * setting would otherwise move that member alone or everyone:
 * - Cinema Mode plays no intro in front of the group's item;
 * - near an episode's end no Next Episode button shows, and at its end this Roku neither plays
 *   the next episode nor asks whether anyone is still watching;
 * - a segment set to skip is not skipped: the skip button is offered, and its press seeks the
 *   whole group.
 * Each behavior has its own case outside a group (playback-advance, playback-notifications and
 * still-watching specs), which is what shows the settings here would have acted.
 * The suite skips on a server with no push channel to the Roku (https without the companion
 * plugin).
 */
import { afterAll, beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import {
  authenticate,
  authenticateForPush,
  commandChannelAvailable,
  findEpisodeWithNext,
  findEpisodeWithSegment,
  introFor,
} from '../lib/jellyfin.js';
import { arrange } from '../lib/arrange.js';
import { home, overlayDialog, videoPlayer } from '../lib/screens/index.js';
import { listGroups, serverDeviceName, syncPlay, syncPlayManager } from '../lib/syncPlayFixture.js';
import { fieldIs, Key, press, see } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];
const GROUP_NAME = `RTA stand-down party ${Date.now()}`;
const MEMBER_ROLE = 'stand-down-member';
const TICKS_PER_SECOND = 10_000_000;
// The Next Episode button's window (`playbackNextUpButtonSeconds`, set below).
const NEXT_UP_SECONDS = 30;
// The group is sent this far before the episode's end: outside the button's window, so the
// case watches the player cross into it.
const SECONDS_BEFORE_END = 40;
const SEGMENT_TYPE = 'Intro';

let session;
let member;
let pushAvailable;
let seedStarted = false;
let episode;
let segmentEpisode;

const skipWithoutPush = (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
};
const lastCommandIs = (predicate) =>
  fieldIs('syncPlayManager.sync.lastCommand', predicate, { from: 'global' });
const commandTime = async () => {
  const at = await syncPlayManager.read('sync.lastCommand.emittedatms');
  expect(typeof at, "the last command's time was read").toBe('number');
  return at;
};
/** The group queues one item, and this Roku plays it with the group. */
async function groupPlays(itemId, label) {
  const before = (await syncPlayManager.read('sync.lastCommand.emittedatms')) ?? 0;
  await syncPlay(member, 'SetNewQueue', {
    PlayingQueue: [itemId],
    PlayingItemPosition: 0,
    StartPositionTicks: 0,
  });
  await videoPlayer.mediaPlaying(label, 90000);
  await see(
    lastCommandIs(
      (c) =>
        c?.command === 'Unpause' && typeof c.emittedatms === 'number' && c.emittedatms > before,
    ),
    { timeout: 30000, label: `the group's Unpause for ${label}` },
  );
  await see(videoPlayer.playing(itemId), { timeout: 30000, label: `${label} playing` });
  expect(await syncPlayManager.read('following'), 'following the group').toBe(true);
}

beforeAll(async () => {
  session = await authenticateForPush(RTA_CONFIG.server, serverDeviceName);
  pushAvailable = await commandChannelAvailable(session);
  if (!pushAvailable) return;
  member = await authenticate(RTA_CONFIG.server, { role: MEMBER_ROLE });
  episode = await findEpisodeWithNext(session);
  expect(episode, 'an episode with a next episode to play').toBeTruthy();
  segmentEpisode = await findEpisodeWithSegment(session, SEGMENT_TYPE);
  await syncPlay(member, 'Leave').catch(() => {});
  seedStarted = true;
  // Every setting that would act outside a group is on: the next episode is queued and offered,
  // Cinema Mode plays intros, and the segment is skipped without asking.
  await home.arrive({
    session,
    locale: LOCALE,
    label: 'syncplay-stand-down',
    live: {
      playbackPlayNextEpisode: 'enabled',
      playbackNextUpButtonSeconds: NEXT_UP_SECONDS,
      playbackCinemaMode: true,
      [`playbackSegmentAction${SEGMENT_TYPE}`]: 'skip',
    },
  });
  // Outside a group this asks at every automatic advance (still-watching.spec.js).
  await arrange('rtaForceStillWatching', true, { from: 'global' });

  await syncPlay(member, 'New', { GroupName: GROUP_NAME });
  // The REST member never reports Ready: without this the group waits on it for good.
  await syncPlay(member, 'SetIgnoreWait', { IgnoreWait: true });
  const groupId = (await listGroups(member)).find((g) => g.GroupName === GROUP_NAME)?.GroupId;
  expect(groupId, 'the member created the group').toBeTruthy();
  await syncPlayManager.join(groupId);
  await see(
    fieldIs('#overhang.#cluster.#syncplayIcon.isActive', (v) => v === true, { from: 'scene' }),
    { timeout: 20000, label: 'the Roku in the group' },
  );
});

afterAll(async () => {
  if (seedStarted) {
    await videoPlayer.stop().catch(() => {});
    await syncPlayManager.leave().catch(() => {});
  }
  if (member) await syncPlay(member, 'Leave').catch(() => {});
});

it("Cinema Mode plays no intro in front of the group's item", async (testCtx) => {
  skipWithoutPush(testCtx);
  const intro = await introFor(session, episode.id);
  if (!intro) testCtx.skip(`${session.serverUrl} serves no intro for the episode`);

  await groupPlays(episode.id, "the group's episode");
  // During an intro the node carries the queue item's id and its videoId the intro's
  // (playback-advance.spec.js), so the episode's own id here means no intro was loaded.
  const { videoId } = await videoPlayer.read(episode.id, { videoId: 'videoId' });
  expect(videoId, 'the stream that plays is the episode, not its intro').toBe(episode.id);
  expect(videoId, 'and the intro is another item').not.toBe(intro.id);
}, 300000);

it("near an episode's end no Next Episode button shows, and its end neither plays the next episode nor asks if anyone is watching", async (testCtx) => {
  skipWithoutPush(testCtx);
  await groupPlays(episode.id, "the group's episode");

  const seekTo = episode.runTimeSeconds - SECONDS_BEFORE_END;
  const before = await commandTime();
  await syncPlay(member, 'Seek', { PositionTicks: seekTo * TICKS_PER_SECOND });
  await see(
    lastCommandIs((c) => typeof c?.emittedatms === 'number' && c.emittedatms > before),
    { timeout: 20000, label: "the group's Seek near the end reached this Roku" },
  );
  // Played well into the window, so the position observer that would raise the button ran
  // several times.
  const inWindow = episode.runTimeSeconds - NEXT_UP_SECONDS + 5;
  await see(
    videoPlayer.positionIs(episode.id, (p) => typeof p === 'number' && p >= inWindow),
    { timeout: 60000, interval: 500, label: 'played into the Next Episode window' },
  );
  const shown = await videoPlayer.read(episode.id, {
    button: '#nextEpisodeNotification.state',
    osd: '#osd.visible',
    state: 'state',
  });
  expect(shown.state, 'playing inside the window').toBe('playing');
  expect(shown.osd, 'the OSD is down, or it would hide the button itself').toBe(false);
  expect(shown.button, 'no Next Episode button in a group').toBe('hidden');

  // The end of the group's only item: the player closes, with nothing started in its place.
  await see(home.open, { timeout: 90000, interval: 500, label: "Home after the episode's end" });
  expect(await overlayDialog.closed.met(), 'no still-watching prompt').toBe(true);
  expect(await syncPlayManager.read('inGroup'), 'still a member').toBe(true);
  // Long enough for an advance to mount a player: the next episode did not start.
  const holdUntil = Date.now() + 6000;
  while (Date.now() < holdUntil) {
    expect(await home.open.met(), 'Home stays, with no next episode').toBe(true);
  }
}, 420000);

it('a segment set to skip is not skipped in a group: the button is offered, and its press seeks the group', async (testCtx) => {
  skipWithoutPush(testCtx);
  if (!segmentEpisode)
    testCtx.skip(`${session.serverUrl} has no episode with a marked ${SEGMENT_TYPE} segment`);
  const { id, startSeconds, endSeconds } = segmentEpisode;
  expect(endSeconds - startSeconds, 'a segment long enough to watch').toBeGreaterThanOrEqual(6);

  await groupPlays(id, "the group's episode with segments");
  // Inside the segment, a few position ticks past its start: an auto-skip would have left it.
  await see(
    videoPlayer.positionIs(id, (p) => typeof p === 'number' && p >= startSeconds + 2),
    { timeout: 120000, interval: 250, label: `played into the ${SEGMENT_TYPE} segment` },
  );
  const inside = await videoPlayer.read(id, {
    position: 'position',
    button: '#segmentNotification.state',
  });
  expect(inside.position, 'still inside the segment: nothing skipped it').toBeLessThan(endSeconds);
  expect(inside.button, 'the skip button is offered instead').toBe('showing');

  const before = await commandTime();
  await press(Key.Ok, {
    causes: lastCommandIs(
      (c) =>
        c?.command === 'Seek' &&
        typeof c.emittedatms === 'number' &&
        c.emittedatms > before &&
        Math.abs(c.positionticks / TICKS_PER_SECOND - endSeconds) < 2,
    ),
    timeout: 20000,
    label: "the button's press came back as the group's Seek to the segment's end",
  });
  await see(
    videoPlayer.positionIs(id, (p) => typeof p === 'number' && p >= endSeconds),
    { timeout: 30000, interval: 500, label: 'this Roku past the segment with the group' },
  );
}, 300000);
