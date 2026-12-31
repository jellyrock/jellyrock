/**
 * A group whose other member is a real client: jellyfin-web, as the server serves it, in a
 * headless Chrome on this machine (`webMember.js`). The other SyncPlay specs script that member's
 * requests; here it is a player that loads the stream and follows the group with jellyfin-web's
 * own code. A viewer in the browser:
 * - plays a film, and both players play it together;
 * - pauses, and both stop at one point;
 * - plays again, and both play in step;
 * - seeks, and both land at that point and play in step, with no Seek going back and forth;
 * - moves to the next item, and both play it together.
 * A film's start is not held to the drift bars, which apply from the first pause on.
 * The suite skips on a machine with no Chrome, and on a server with no push channel to the Roku
 * (https without the companion plugin).
 */
import { afterAll, beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticateForPush, commandChannelAvailable, sessionDeviceId } from '../lib/jellyfin.js';
import { home, videoPlayer } from '../lib/screens/index.js';
import { longMovieIds, serverDeviceName, syncPlayManager } from '../lib/syncPlayFixture.js';
import { fieldIs, see } from '../lib/verbs.js';
import { findChrome, NO_CHROME_NOTE, openWebMember } from '../lib/webMember.js';

const LOCALE = RTA_CONFIG.languages[0];
const MEMBER_ROLE = 'web-member';
// `syncPlayPlayback.SETTLE_CORRECTION_MS` and `SKIP_TO_SYNC_MIN_MS`: inside them nothing corrects.
const AHEAD_BAR_MS = 150;
const BEHIND_BAR_MS = 400;
const SEEK_STEP_MS = 60000;
// How near the seek point a player counts as there, before the close checks run.
const AT_POINT_MS = 5000;
// How far apart the two players' positions may read. The Roku's position field moves in steps
// and the two reads are taken one after the other, so this bar is loose: the close check is the
// Roku's own drift from the group, against the bars above.
const BOTH_NEAR_MS = 1500;
// `landingAskLimit` in `syncPlayConverge.bs`: a Roku whose seek landed short asks the group to
// come to its landing, at most this often inside one pause.
const LANDING_ASK_LIMIT = 3;
// How long the web player plays on after a seek before the group's Seeks are counted again.
const SETTLED_PLAY_MS = 3000;

let session;
let web;
let chrome;
let pushAvailable;
let seedStarted = false;
let heroId;
let nextId;

const playerPosition = (itemId) => videoPlayer.itemField(itemId, 'position');
const waitRokuPlaying = (itemId) =>
  see(videoPlayer.playing(itemId), { timeout: 30000, label: 'the Roku playing' });
const waitRokuPaused = (itemId) =>
  see(videoPlayer.paused(itemId), { timeout: 30000, label: 'the Roku paused' });
const waitGroup = (state) =>
  see(
    fieldIs('syncPlayManager.groupState', (s) => s === state, { from: 'global' }),
    { timeout: 30000, label: `the group ${state}` },
  );

/** The Roku is playing, moving, inside the bars past which the app would correct, and following. */
async function expectRokuInStep(itemId) {
  await waitRokuPlaying(itemId);
  await see(
    fieldIs(
      'syncPlayManager.sync.playbackDiffMs',
      (v) => typeof v === 'number' && v >= -AHEAD_BAR_MS && v <= BEHIND_BAR_MS,
      { from: 'global' },
    ),
    { timeout: 30000, label: "the Roku's drift from the group inside the bars" },
  );
  const before = await playerPosition(itemId);
  expect(typeof before, "the Roku's position was read").toBe('number');
  await see(
    videoPlayer.positionIs(itemId, (p) => p > before + 1),
    { timeout: 5000, label: 'the Roku still moving' },
  );
  expect(await syncPlayManager.read('following'), 'the Roku still follows').toBe(true);
}

/**
 * The Roku is playing that item, moving and following. Not held to the drift bars: a new video
 * starts off the group's line by an amount of the device's own, which the holds do not always
 * bring in (`docs/architecture/syncplay.md`, "What the tests cannot show"). The bars apply from
 * the first pause, resume or seek on.
 */
async function expectRokuStarted(itemId) {
  await waitRokuPlaying(itemId);
  const before = await playerPosition(itemId);
  expect(typeof before, "the Roku's position was read").toBe('number');
  await see(
    videoPlayer.positionIs(itemId, (p) => p > before + 1),
    { timeout: 5000, label: 'the Roku still moving' },
  );
  expect(await syncPlayManager.read('following'), 'the Roku still follows').toBe(true);
}

/** The web player is on that item, playing and moving. */
async function expectWebPlaying(itemId) {
  const first = await web.waitPlayer((p) => p?.itemId === itemId && !p.paused, {
    label: 'the web player playing',
    timeout: 30000,
  });
  await web.waitPlayer((p) => p?.itemId === itemId && p.positionMs > first.positionMs + 1000, {
    label: 'the web player still moving',
  });
}

/** Both players' positions in ms, read one after the other. */
async function bothPlayers(itemId) {
  const page = await web.player();
  const roku = await playerPosition(itemId);
  expect(typeof roku, "the Roku's position was read").toBe('number');
  expect(page?.itemId, 'the web player is on the same item').toBe(itemId);
  return { rokuMs: Math.round(roku * 1000), webMs: page.positionMs };
}

/** The two players stand at one point of that item, as near as two reads can show. */
async function expectTogether(itemId) {
  const { rokuMs, webMs } = await bothPlayers(itemId);
  expect(
    Math.abs(rokuMs - webMs),
    `the Roku at ${rokuMs} ms and the web player at ${webMs} ms`,
  ).toBeLessThan(BOTH_NEAR_MS);
}

async function groupSeeks() {
  const count = await syncPlayManager.read('sync.groupSeeks');
  expect(typeof count, "the group's Seeks were counted").toBe('number');
  return count;
}

const skipUnlessRunnable = (testCtx) => {
  if (!chrome) testCtx.skip(NO_CHROME_NOTE);
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
};

beforeAll(async () => {
  chrome = findChrome();
  if (!chrome) return;
  session = await authenticateForPush(RTA_CONFIG.server, serverDeviceName);
  pushAvailable = await commandChannelAvailable(session);
  if (!pushAvailable) return;
  [heroId = '', nextId = ''] = await longMovieIds(session);
  expect(heroId, 'a movie of ten minutes or more to play').toBeTruthy();
  expect(nextId, 'a second movie of ten minutes or more').toBeTruthy();

  web = await openWebMember(RTA_CONFIG.server, {
    chrome,
    deviceId: sessionDeviceId(MEMBER_ROLE),
  });
  const identity = await web.signIn({ serverId: session.serverId });
  expect(identity.deviceId, 'jellyfin-web signed in under its own device id').toBe(
    sessionDeviceId(MEMBER_ROLE),
  );
  seedStarted = true;
  await home.arrive({ session, locale: LOCALE, label: 'syncplay-web-member' });

  const groupId = await web.newGroup();
  expect(groupId, 'the browser made a group').toBeTruthy();
  await syncPlayManager.join(groupId);
  await see(
    fieldIs('#overhang.#cluster.#syncplayIcon.isActive', (v) => v === true, { from: 'scene' }),
    { timeout: 20000, label: 'the Roku in the group' },
  );
  await web.play(heroId);
  await videoPlayer.mediaPlaying("the group's item", 90000);
});

afterAll(async () => {
  if (seedStarted) {
    await videoPlayer.stop().catch(() => {});
    await syncPlayManager.leave().catch(() => {});
  }
  if (web) {
    await web.leave().catch(() => {});
    await web.close();
  }
});

it('the browser plays a film: both players play it together', async (testCtx) => {
  skipUnlessRunnable(testCtx);
  await waitGroup('Playing');
  await expectRokuStarted(heroId);
  await expectWebPlaying(heroId);
  await expectTogether(heroId);
});

it('the browser pauses: both players stop at one point', async (testCtx) => {
  skipUnlessRunnable(testCtx);
  await web.pressPause();
  await waitGroup('Paused');
  await waitRokuPaused(heroId);
  await web.waitPlayer((p) => p?.paused === true, { label: 'the web player paused' });
  await expectTogether(heroId);
});

it('the browser plays again: both players play in step', async (testCtx) => {
  skipUnlessRunnable(testCtx);
  await web.pressPause();
  await waitGroup('Playing');
  await expectRokuInStep(heroId);
  await expectWebPlaying(heroId);
  await expectTogether(heroId);
});

it('the browser seeks: both players land there and play in step', async (testCtx) => {
  skipUnlessRunnable(testCtx);
  const { webMs: from } = await bothPlayers(heroId);
  const target = from > 2 * SEEK_STEP_MS ? from - SEEK_STEP_MS : from + SEEK_STEP_MS;
  const seeksBefore = await groupSeeks();
  await web.seek(target);
  await web.waitPlayer((p) => Math.abs(p?.positionMs - target) < AT_POINT_MS, {
    label: 'the web player at the seek point',
    timeout: 30000,
  });
  await see(
    videoPlayer.positionIs(
      heroId,
      (p) => typeof p === 'number' && Math.abs(p * 1000 - target) < AT_POINT_MS,
    ),
    { timeout: 30000, label: 'the Roku at the seek point' },
  );
  await waitGroup('Playing');
  await expectRokuInStep(heroId);
  await expectWebPlaying(heroId);
  await expectTogether(heroId);
  // The browser's Seek, and no more than the Roku may ask for when its own seek lands short.
  const seeks = (await groupSeeks()) - seeksBefore;
  expect(seeks, "the group's Seeks for one seek from the browser").toBeGreaterThanOrEqual(1);
  expect(seeks, "the group's Seeks for one seek from the browser").toBeLessThanOrEqual(
    1 + LANDING_ASK_LIMIT,
  );
  // The two players do not go on moving the group: once both play on, the count stands.
  const { webMs } = await bothPlayers(heroId);
  await web.waitPlayer((p) => p?.positionMs > webMs + SETTLED_PLAY_MS, {
    label: 'the web player playing on after the seek',
  });
  expect((await groupSeeks()) - seeksBefore, 'no Seek after both players played on').toBe(seeks);
  await expectTogether(heroId);
});

it('the browser moves to the next item: both players play it together', async (testCtx) => {
  skipUnlessRunnable(testCtx);
  await web.queue(nextId);
  await web.pressNext();
  await web.waitPlayer((p) => p?.itemId === nextId, {
    label: 'the web player on the next item',
    timeout: 30000,
  });
  await videoPlayer.mediaPlaying("the group's next item", 90000);
  await waitGroup('Playing');
  await expectRokuStarted(nextId);
  await expectWebPlaying(nextId);
  await expectTogether(nextId);
});
