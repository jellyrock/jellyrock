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
import {
  authenticate,
  channelLogos,
  deleteRequest,
  getJson,
  postJson,
  TICKS_PER_SECOND,
  tokenHeader,
} from '../lib/jellyfin.js';
import { deepLink } from '../lib/launch.js';
import { home, itemDetails, videoPlayer } from '../lib/screens/index.js';
import { fieldFrom, fieldIs, Key, press, read, see } from '../lib/verbs.js';
import { canMakeViewer, NEEDS_ADMIN, newViewer, retireViewer } from '../lib/viewer.js';

const LOCALE = RTA_CONFIG.languages[0];
const ROW = 'activeRecordings';
// locale/custom/en_US.json LabelRecorded, then the date in words.
const RECORDED = /^Recorded: \S.* \d{4}$/;
const PLAY_LABEL = 'Play';
// Recorded past the program's end, so a run that starts late in the hour is not cut short.
const PAST_END_SECONDS = 900;
// Enough to see it play on, well inside what the cases have recorded by then.
const PLAYED_SECONDS = 3;

let admin;
let viewer;
let skipReason = null;
let timer; // the recording's timer on the server, until the case that ends it
let recording; // { id, channel }

const get = (pathAndQuery) =>
  getJson(`${admin.serverUrl}${pathAndQuery}`, tokenHeader(admin.token));
const asAdmin = (query = '') => `userId=${admin.userId}${query}`;

/** A program on now on a channel nothing is recording, one with no picture where there is one. */
async function programToRecord() {
  const { Items: airing } = await get(`/LiveTv/Programs?${asAdmin('&isAiring=true')}`);
  const { Items: timers } = await get('/LiveTv/Timers');
  const free = airing.filter(
    (program) => !timers.some(({ ChannelId }) => ChannelId === program.ChannelId),
  );
  return free.find(({ ImageTags }) => !ImageTags?.Primary) ?? free[0];
}

const timerOf = async (program) =>
  (await get('/LiveTv/Timers')).Items.find(({ ProgramId }) => ProgramId === program.Id);

async function startRecording(program) {
  const defaults = await get(`/LiveTv/Timers/Defaults?programId=${program.Id}`);
  const headers = { ...tokenHeader(admin.token), 'Content-Type': 'application/json' };
  await postJson(`${admin.serverUrl}/LiveTv/Timers`, headers, {
    ...defaults,
    PostPaddingSeconds: PAST_END_SECONDS,
    IsPostPaddingRequired: true,
  });
  timer = await timerOf(program);
  const inProgress = async () => {
    const { Items } = await get(`/LiveTv/Recordings?${asAdmin('&isInProgress=true')}`);
    return Items.find(({ TimerId }) => TimerId === timer.Id);
  };
  const started = await see(
    fieldFrom('LiveTv.Recordings', (item) => item !== undefined, inProgress),
    { timeout: 20000, label: 'the server lists the recording in progress' },
  );
  recording = { id: started.Id, channel: started.ChannelName };
}

/** End the recording, and wait until the server has read the file it left. */
async function endRecording() {
  await deleteRequest(admin, `/LiveTv/Timers/${timer.Id}`);
  timer = null;
  const finished = () => get(`/Items/${recording.id}?${asAdmin()}`);
  return see(
    fieldFrom('Items.RunTimeTicks', (item) => item?.RunTimeTicks > 0, finished),
    { timeout: 20000, label: 'the server has read the finished recording' },
  );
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
  await startRecording(program);
});

beforeEach((testCtx) => {
  if (skipReason) testCtx.skip(skipReason);
});

afterAll(async () => {
  if (timer && !recording) await deleteRequest(admin, `/LiveTv/Timers/${timer.Id}`);
  if (timer && recording) await endRecording();
  if (recording) await deleteRequest(viewer, `/Items/${recording.id}`);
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
  const { Type, RunTimeTicks } = await endRecording();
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
