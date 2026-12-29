/**
 * Record Series in the TV guide, and canceling it. Either one loads the guide's programs again,
 * because any of them may be an airing of the series. The details of the program the viewer is on
 * stay as they were through that load, and so does the button they are on.
 *
 * The load's two answers are held back in turn (`failRequests`), so the viewer is on the button
 * before the programs land, and the programs land before the details do.
 *
 * It skips on a server whose guide has no series, as on the demo server, or where the user may
 * not manage recordings. Every timer the run leaves on the server is deleted after it.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { hardRelaunch } from '../lib/driver.js';
import { failRequests, heldRequests } from '../lib/failRequests.js';
import {
  authenticate,
  deleteRequest,
  getJson,
  getLibraries,
  libraryIdFor,
  tokenHeader,
} from '../lib/jellyfin.js';
import { assertSeedTookEffect, seedHome, seedLibraryLanding } from '../lib/seed.js';
import { guide, home, libraryGrid } from '../lib/screens/index.js';
import { Key, nonEmpty, press, see, toast } from '../lib/verbs.js';

const LOCALE = 'en_US';
const RECORD_SERIES = 2; // its place among the details' buttons
// Long enough for the viewer to be back on the button before the programs land.
const PROGRAMS_HELD_MS = 8000;
// Long enough to read the details between the programs landing and theirs.
const DETAILS_HELD_MS = 4000;
const KINDS = ['SeriesTimers', 'Timers'];

let session;
let libraryId;
let mayRecord = false;
/** The timer ids of each kind the server had before the run. */
let before;

const list = async (path) =>
  (await getJson(`${session.serverUrl}/LiveTv/${path}`, tokenHeader(session.token))).Items;

async function timerIds() {
  const ids = {};
  for (const kind of KINDS) ids[kind] = (await list(kind)).map(({ Id }) => Id);
  return ids;
}

/** The timers of `kind` this run has left on the server. */
const added = async (kind) => (await timerIds())[kind].filter((id) => !before[kind].includes(id));

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  libraryId = libraryIdFor(await getLibraries(session), 'livetv');
  const me = await getJson(`${session.serverUrl}/Users/Me`, tokenHeader(session.token));
  mayRecord = me.Policy.EnableLiveTvManagement === true;
  if (libraryId && mayRecord) before = await timerIds();
});

afterAll(async () => {
  if (!before) return;
  // The series first: deleting it deletes the timers of its airings
  for (const kind of KINDS)
    for (const id of await added(kind)) await deleteRequest(session, `/LiveTv/${kind}/${id}`);
});

/** How many programs past now the first series on `channelId` is that nothing records. */
async function seriesPastNow(channelId) {
  const programs = await list(
    `Programs?UserId=${session.userId}&ChannelIds=${channelId}` +
      `&MinEndDate=${new Date().toISOString()}&SortBy=StartDate`,
  );
  return programs.findIndex((p, n) => n > 0 && p.IsSeries && !p.SeriesTimerId && !p.TimerId);
}

async function openGuide() {
  const expectedServer = await seedHome(session, LOCALE);
  const landing = await seedLibraryLanding(session, libraryId, 'guide');
  await hardRelaunch({ reason: 'seed' });
  await assertSeedTookEffect(expectedServer, 'guide record series', { landing });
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

it("Record Series keeps the program's details and the highlighted button while the guide reloads", async (testCtx) => {
  if (!libraryId) testCtx.skip('server has no Live TV library');
  if (!mayRecord) testCtx.skip('this user may not manage recordings');
  await openGuide();
  const [channelId] = await guide.ids();
  const count = await seriesPastNow(channelId);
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
