/**
 * Recording from the TV guide and from a program's page, and canceling it. The button's text says
 * which of the two a press does, and the server is asked what it holds after each.
 *
 * Record Series loads the guide's programs again, because any of them may be an airing of the
 * series. The details of the program the viewer is on stay as they were through that load, and so
 * does the button they are on. The load's two answers are held back in turn (`failRequests`), so
 * the viewer is on the button before the programs land, and the programs land before the details do.
 *
 * Record is pressed on a program that has not started, so the server sets a timer and records
 * nothing.
 *
 * It skips on a server whose guide has no series, as on the demo server, or where the user may
 * not manage recordings. Every timer the run leaves on the server is deleted after it.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { hardRelaunch } from '../lib/driver.js';
import { failRequests, heldRequests } from '../lib/failRequests.js';
import { authenticate, getJson, getLibraries, libraryIdFor, tokenHeader } from '../lib/jellyfin.js';
import { deepLink } from '../lib/launch.js';
import { channels, deleteTimersSince, timerIds } from '../lib/live-tv.js';
import { assertSeedTookEffect, seedHome, seedLibraryLanding } from '../lib/seed.js';
import { guide, home, itemDetails, libraryGrid } from '../lib/screens/index.js';
import { fieldIs, Key, nonEmpty, press, see, toast } from '../lib/verbs.js';

const LOCALE = 'en_US';
const RECORD_SERIES = 2; // its place among the details' buttons
// Long enough for the viewer to be back on the button before the programs land.
const PROGRAMS_HELD_MS = 8000;
// Long enough to read the details between the programs landing and theirs.
const DETAILS_HELD_MS = 4000;

let session;
let libraryId;
let mayRecord = false;
/** The timer ids of each kind the server had before the run. */
let before;

const list = async (path) =>
  (await getJson(`${session.serverUrl}/LiveTv/${path}`, tokenHeader(session.token))).Items;

/** The timers of `kind` this run has left on the server. */
const added = async (kind) =>
  (await timerIds(session))[kind].filter((id) => !before[kind].includes(id));

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  libraryId = libraryIdFor(await getLibraries(session), 'livetv');
  const me = await getJson(`${session.serverUrl}/Users/Me`, tokenHeader(session.token));
  mayRecord = me.Policy.EnableLiveTvManagement === true;
  if (libraryId && mayRecord) before = await timerIds(session);
});

afterAll(async () => {
  if (before) await deleteTimersSince(session, before);
});

/** The programs on now or later on `channelId`, in order: the guide's row from now on. */
const upcoming = (channelId) =>
  list(
    `Programs?UserId=${session.userId}&ChannelIds=${channelId}` +
      `&MinEndDate=${new Date().toISOString()}&SortBy=StartDate`,
  );

const isFree = (p, n) => n > 0 && !p.SeriesTimerId && !p.TimerId;

async function openGuide() {
  const expectedServer = await seedHome(session, LOCALE);
  const landing = await seedLibraryLanding(session, libraryId, 'guide');
  await hardRelaunch({ reason: 'seed' });
  await assertSeedTookEffect(expectedServer, 'record programs', { landing });
  await home.settled();
  await libraryGrid.arrive({ collectionType: 'livetv', libraryId });
  await libraryGrid.settled({ label: 'the guide' });
  await see(guide.focused, { timeout: 30000, label: 'focus in the guide' });
  await see(guide.cellOverview(nonEmpty), { timeout: 30000, label: "the first program's details" });
}

/**
 * OK on Record Series, then straight back to that button while the guide loads again. `shown` is
 * what the details showed before, and must still show with the button highlighted: while the
 * programs have landed without their details, and once the details have too.
 */
async function pressRecordSeries(message, shown) {
  await failRequests([
    { prefix: 'liveTvSchedule', kind: 'slow', ms: PROGRAMS_HELD_MS, times: 1 },
    { prefix: 'liveTvProgram-', kind: 'slow', ms: DETAILS_HELD_MS, times: 1 },
  ]);
  await press(Key.Ok, { causes: toast(message), timeout: 20000, label: `OK: "${message}"` });
  await see(guide.focused, { timeout: 15000, label: 'the guide, back from the button' });
  await guide.toRecordSeries();
  await see(heldRequests(1), { timeout: 2000, label: 'the guide still loading its programs' });

  const expected = { ...shown, button: RECORD_SERIES };
  await see(
    guide.cellOverview((v) => v === ''),
    { timeout: PROGRAMS_HELD_MS + 10000, label: 'the programs landed without their details' },
  );
  expect(await guide.details(), 'the details while theirs load').toEqual(expected);
  await see(guide.cellOverview(nonEmpty), {
    timeout: DETAILS_HELD_MS + 10000,
    label: 'the details loaded again',
  });
  expect(await guide.details(), 'the details once loaded again').toEqual(expected);
}

function requireRecording(testCtx) {
  if (!libraryId) testCtx.skip('server has no Live TV library');
  if (!mayRecord) testCtx.skip('this user may not manage recordings');
}

it("Record Series keeps the program's details and the highlighted button while the guide reloads", async (testCtx) => {
  requireRecording(testCtx);
  await openGuide();
  const [channelId] = await guide.ids();
  const count = (await upcoming(channelId)).findIndex((p, n) => isFree(p, n) && p.IsSeries);
  if (count < 0) testCtx.skip("the guide's first channel has no series to record");

  await guide.toProgramsPastNow(count);
  await see(guide.cellOverview(nonEmpty), { timeout: 15000, label: "the program's details" });
  await guide.toRecordSeries();
  const shown = await guide.details();
  expect(shown.overview, 'the program has a description').not.toBe('');
  expect(shown.picture, 'the program has a picture').not.toBe('');

  await pressRecordSeries('Recording scheduled', shown);
  expect(await added('SeriesTimers'), 'the server records the series').toHaveLength(1);

  // The button the highlight stayed on is the one OK presses
  await pressRecordSeries('Recording canceled', shown);
  expect(await added('SeriesTimers'), 'the server no longer records the series').toHaveLength(0);
});

const RECORD = 'Record';
const CANCEL = 'Cancel Recording';
const recordButton = (text) => fieldIs('#recordButton.text', (v) => v === text);

/** The programs the server holds a timer for that it did not hold before the run. */
async function recorded() {
  const timers = await list('Timers');
  const ids = await added('Timers');
  return timers.filter(({ Id }) => ids.includes(Id)).map(({ ProgramId }) => ProgramId);
}

it('Record in the guide sets a recording of that program, and Cancel Recording takes it off', async (testCtx) => {
  requireRecording(testCtx);
  await openGuide();
  const [channelId] = await guide.ids();
  const programs = await upcoming(channelId);
  const count = programs.findIndex(isFree);
  if (count < 0) testCtx.skip("the guide's first channel has nothing coming up to record");

  await guide.toProgramsPastNow(count);
  await see(guide.cellOverview(nonEmpty), { timeout: 15000, label: "the program's details" });
  await guide.toRecord();
  await see(recordButton(RECORD), { label: 'the button offers to record' });
  await press(Key.Ok, { causes: toast('Recording scheduled'), timeout: 20000, label: 'Record' });
  expect(await recorded(), 'the server records that program').toEqual([programs[count].Id]);

  await see(guide.focused, { timeout: 15000, label: 'the guide, back from the button' });
  await see(recordButton(CANCEL), { timeout: 20000, label: 'the button offers to cancel' });
  await guide.toRecord();
  await press(Key.Ok, { causes: toast('Recording canceled'), timeout: 20000, label: CANCEL });
  expect(await recorded(), 'the server records nothing').toEqual([]);
});

it("Record on a program's page sets a recording of it, and Cancel Recording takes it off", async (testCtx) => {
  requireRecording(testCtx);
  await home.arrive({ session, locale: LOCALE, label: 'record from a page' });
  const [{ Id: channelId }] = await channels(session);
  const program = (await upcoming(channelId)).find(isFree);
  if (!program) testCtx.skip("the guide's first channel has nothing coming up to record");

  await deepLink(program.Id, {
    causes: fieldIs('itemId', (v) => v === program.Id),
    timeout: 25000,
    label: "the program's page",
  });
  await itemDetails.settled();
  await see(recordButton(RECORD), { label: 'the button offers to record' });
  await itemDetails.focusButton('recordButton');
  await press(Key.Ok, { causes: toast('Recording scheduled'), timeout: 20000, label: 'Record' });
  await see(recordButton(CANCEL), { timeout: 10000, label: 'the button offers to cancel' });
  expect(await recorded(), 'the server records that program').toEqual([program.Id]);

  await press(Key.Ok, { causes: toast('Recording canceled'), timeout: 20000, label: CANCEL });
  await see(recordButton(RECORD), { timeout: 10000, label: 'the button offers to record again' });
  expect(await recorded(), 'the server records nothing').toEqual([]);
});
