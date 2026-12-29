/**
 * Watching live, falling behind and going back: the player's readout says LIVE while the viewer
 * is at the live edge, counts how far behind they are while they are not, and says LIVE again
 * once **LIVE** in the controls has taken them back, with that button grayed out.
 *
 * The player joins the live edge by seeking to a position no stream has, and the Roku reports
 * that number as the position until it lands. Counted as real, it put the viewer 277 hours
 * behind a moment after the readout first said LIVE, so each check holds for a few seconds.
 *
 * It skips on a server with no Live TV library or no channels.
 */
import { afterEach, beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { hardRelaunch } from '../lib/driver.js';
import { authenticate, getLibraries, libraryIdFor } from '../lib/jellyfin.js';
import { assertSeedTookEffect, seedHome, seedLibraryLanding } from '../lib/seed.js';
import { guide, home, libraryGrid, videoPlayer } from '../lib/screens/index.js';
import { Key, nonEmpty, press, see } from '../lib/verbs.js';

const LOCALE = 'en_US';
const HOLD_MS = 5000;
// Past the threshold that still reads as live, and far short of a wrong count
const BEHIND_AT_LEAST = 4;
const BEHIND_AT_MOST = 60;

let session;
let libraryId;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  libraryId = libraryIdFor(await getLibraries(session), 'livetv');
});

afterEach(() => videoPlayer.stop());

/** Play on the guide's first channel; returns the channel's id once it plays. */
async function playChannel() {
  const expectedServer = await seedHome(session, LOCALE);
  const landing = await seedLibraryLanding(session, libraryId, 'guide');
  await hardRelaunch({ reason: 'seed' });
  await assertSeedTookEffect(expectedServer, 'go to live', { landing });
  await home.settled();
  await libraryGrid.arrive({ collectionType: 'livetv', libraryId });
  await libraryGrid.settled({ label: 'the guide' });
  await see(guide.focused, { timeout: 30000, label: 'focus in the guide' });
  await see(guide.cellOverview(nonEmpty), { timeout: 30000, label: "the first program's details" });
  const [channelId] = await guide.ids();
  await press(Key.Play, { causes: videoPlayer.open, timeout: 20000, label: 'the player' });
  await see(videoPlayer.playing(channelId), { timeout: 90000, label: 'the channel playing' });
  return channelId;
}

async function expectLive(channelId, when) {
  await see(videoPlayer.atLive(channelId), { timeout: 20000, label: `LIVE ${when}` });
  await see(videoPlayer.atLive(channelId), { for: HOLD_MS, label: `still LIVE ${when}` });
}

/** Pause, and wait until the readout counts how far behind the viewer is. */
async function fallBehind(channelId, when) {
  await press(Key.Play, {
    causes: videoPlayer.paused(channelId),
    timeout: 20000,
    label: `paused ${when}`,
  });
  await see(
    videoPlayer.behindLive(channelId, (s) => s >= BEHIND_AT_LEAST && s <= BEHIND_AT_MOST),
    { timeout: 20000, label: `a few seconds behind live ${when}` },
  );
}

it('the player says LIVE at the live edge, and LIVE takes a viewer who fell behind back to it', async (testCtx) => {
  if (!libraryId) testCtx.skip('server has no Live TV library');
  const channelId = await playChannel();
  expect(channelId, 'the guide has a channel').toBeTruthy();
  await expectLive(channelId, 'once the channel plays');

  await fallBehind(channelId, 'the first time');
  await videoPlayer.focusOsdButton('goToLive');
  await press(Key.Ok, {
    causes: videoPlayer.playing(channelId),
    timeout: 20000,
    label: 'playing after LIVE from pause',
  });
  await expectLive(channelId, 'after LIVE from pause');

  await fallBehind(channelId, 'the second time');
  await press(Key.Play, {
    causes: videoPlayer.playing(channelId),
    timeout: 20000,
    label: 'playing again, still behind',
  });
  await videoPlayer.focusOsdButton('goToLive');
  await press(Key.Ok, {
    causes: videoPlayer.osdIs(channelId, false),
    timeout: 20000,
    label: 'the controls closed by LIVE while playing',
  });
  await expectLive(channelId, 'after LIVE while playing');
});
