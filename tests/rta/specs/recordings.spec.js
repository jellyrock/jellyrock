/**
 * A Live TV recording, from Home's Active Recordings row to playing it once it has ended.
 *
 * Jellyfin gives a recording's channel and date only while it runs. Once it ends, the same item is
 * a film without either, so its page is a film's page.
 *
 * The spec records the program on now and deletes the recording. The account is made for the spec,
 * so no right to delete is left on the one the other specs use. Both need an administrator and a
 * channel to record, so the cases skip where either is missing, as on the demo server.
 */
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { expectChannelLogos, LOGO_FIELDS } from '../lib/channel-logos.js';
import { authenticate, channelLogos, TICKS_PER_SECOND } from '../lib/jellyfin.js';
import { deepLink } from '../lib/launch.js';
import { newRecording, programsBetween, recordingsInProgress } from '../lib/live-tv.js';
import { home, itemDetails, videoPlayer } from '../lib/screens/index.js';
import { fieldIs, Key, press, read, see } from '../lib/verbs.js';
import { canMakeViewer, NEEDS_ADMIN, newViewer, retireViewer } from '../lib/viewer.js';

const LOCALE = RTA_CONFIG.languages[0];
const ROW = 'activeRecordings';
// locale/custom/en_US.json LabelRecorded, then the date in words.
const RECORDED = /^Recorded: \S.* \d{4}$/;
const PLAY_LABEL = 'Play';
// Enough to see it play on, well inside what the cases have recorded by then.
const PLAYED_SECONDS = 3;

let admin;
let viewer;
let skipReason = null;
let made; // the recording this spec makes
let recording; // { id, channel }

/** A program on now on a channel nothing is recording, one with no picture where there is one. */
async function programToRecord() {
  const airing = await programsBetween(admin, { from: Date.now() });
  const recorded = (await recordingsInProgress(admin)).map(({ ChannelId }) => ChannelId);
  const free = airing.filter(({ ChannelId }) => !recorded.includes(ChannelId));
  return free.find(({ ImageTags }) => !ImageTags?.Primary) ?? free[0];
}

beforeAll(async () => {
  admin = await authenticate(RTA_CONFIG.server);
  if (!(await canMakeViewer(admin))) {
    skipReason = NEEDS_ADMIN;
    return;
  }
  const program = await programToRecord();
  if (!program) {
    skipReason = 'the server has no program on now to record';
    return;
  }
  viewer = await newViewer(admin, { EnableContentDeletion: true });
  made = newRecording(admin);
  recording = await made.start(program);
});

beforeEach((testCtx) => {
  if (skipReason) testCtx.skip(skipReason);
});

afterAll(async () => {
  await made?.remove(viewer);
  if (viewer) await retireViewer(admin);
});

const openHome = (fresh) =>
  home.arrive({ session: viewer, locale: LOCALE, label: 'recordings', fresh });

it('a program being recorded is in Active Recordings, and its page names its channel and date', async () => {
  await openHome('a new account');
  const { rows } = await see(
    home.rows((snap) => home.row(snap, ROW)?.items > 0, 'Active Recordings on Home'),
    { timeout: 20000 },
  );
  const index = rows.findIndex(({ sectionId }) => sectionId === ROW);
  expect(index, 'Home has an Active Recordings row').toBeGreaterThan(-1);
  expectChannelLogos(await home.rowTiles(index, LOGO_FIELDS), await channelLogos(admin));
  await home.focusRow(index, ROW);
  await press(Key.Ok, { causes: itemDetails.shown, timeout: 15000, label: "the recording's page" });
  await itemDetails.settled();

  const { id, type } = await itemDetails.identity();
  expect(id).toBe(recording.id);
  expect(type).toBe('Recording');
  const facts = await read({ channel: '#channelInfo.text', recorded: '#recordedDate.text' });
  expect(facts.channel).toContain(recording.channel);
  expect(facts.recorded).toMatch(RECORDED);
});

it('a finished recording has the page of a film, and plays', async () => {
  await openHome();
  const { Type, RunTimeTicks } = await made.end();
  expect(Type, 'what the server makes of a finished recording').toBe('Movie');
  expect(RunTimeTicks, 'long enough to see it play').toBeGreaterThan(
    PLAYED_SECONDS * TICKS_PER_SECOND,
  );

  await deepLink(recording.id, {
    causes: fieldIs('itemId', (v) => v === recording.id),
    timeout: 25000,
    label: "the finished recording's page",
  });
  await itemDetails.settled();
  expect((await itemDetails.identity()).type).toBe('Movie');

  await itemDetails.chooseAction('playButton', PLAY_LABEL, {
    causes: videoPlayer.playing(recording.id),
    timeout: 30000,
    label: 'the recording plays',
  });
  await see(
    videoPlayer.positionIs(recording.id, (seconds) => seconds >= PLAYED_SECONDS),
    { timeout: 20000, label: 'it plays on' },
  );
});
