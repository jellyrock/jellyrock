/**
 * A voice search in the TV guide. It keeps the channels it names, by name or number, and the
 * channels with a matching program on now or starting soon (guideVoice.SOON_S), and hides the rest.
 *
 * The guide once sent the words to `/LiveTv/Programs`, which takes no search term and answers with
 * the first programs of the guide, so every channel stayed.
 *
 * What the guide must list is worked out from the server's own channels and programs, never from
 * the app. The firmware writes the spoken text to the voice box, so `arrange` stands in for it.
 *
 * It skips on a server with no Live TV library or fewer than 4 channels.
 */
import { beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { MIN_CHANNELS, readGuideSoonSeconds } from '../lib/fixture-contract.js';
import { authenticate, getJson, getLibraries, libraryIdFor, tokenHeader } from '../lib/jellyfin.js';
import { liveLanding, seedHome } from '../lib/seed.js';
import { startFrom } from '../lib/launch.js';
import { arrange } from '../lib/arrange.js';
import { failRequests } from '../lib/failRequests.js';
import { guide, headerStrip, home, libraryGrid } from '../lib/screens/index.js';
import { Key, press, see, settled } from '../lib/verbs.js';

const LOCALE = 'en_US';
const NO_MATCH = 'zzqqxx';
const SOON_MS = readGuideSoonSeconds() * 1000;
// A program that starts soon only by the end of the test is no use to compare against.
const TEST_MS = 5 * 60 * 1000;

let session;
let libraryId;
let channels = [];

const list = async (path) =>
  (await getJson(`${session.serverUrl}/LiveTv/${path}`, tokenHeader(session.token)))?.Items ?? [];

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  libraryId = libraryIdFor(await getLibraries(session), 'livetv');
  if (libraryId)
    channels = await list(`Channels?UserId=${session.userId}&SortBy=SortName&SortOrder=Ascending`);
});

const holds = (text, words) => (text ?? '').toLowerCase().includes(words.toLowerCase());

/** The channel ids a search for `words` keeps at `at`, the named ones first. */
function kept(words, programs, at) {
  const showing = new Set(
    programs
      .filter((p) => Date.parse(p.EndDate) >= at && Date.parse(p.StartDate) <= at + SOON_MS)
      .filter((p) => holds(p.Name, words))
      .map((p) => p.ChannelId),
  );
  const isNamed = (c) => holds(c.Name, words) || holds(c.ChannelNumber, words);
  const named = channels.filter(isNamed);
  const others = channels.filter((c) => !isNamed(c) && showing.has(c.Id));
  return [...named, ...others].map((c) => c.Id);
}

/**
 * The first of `candidates` that keeps some channels and not all, the same ones for the whole
 * test, with the ids it keeps.
 */
function narrowing(candidates, programs, what) {
  const now = Date.now();
  for (const words of candidates) {
    const ids = kept(words, programs, now);
    const later = kept(words, programs, now + TEST_MS);
    if (ids.length > 0 && ids.length < channels.length && ids.join() === later.join())
      return { words, ids };
  }
  throw new Error(`no ${what} on this server narrows the guide`);
}

async function openGuide(label, testCtx) {
  if (!libraryId) testCtx.skip('server has no Live TV library');
  if (channels.length < MIN_CHANNELS)
    testCtx.skip(
      `server has ${channels.length} Live TV channel(s), and this needs ${MIN_CHANNELS}`,
    );
  await startFrom({
    key: 'home',
    seed: () => seedHome(session, LOCALE),
    expectedServer: session.serverUrl,
    live: liveLanding(libraryId, 'guide'),
    label,
  });
  await settled(home);
  await libraryGrid.arrive({ collectionType: 'livetv', libraryId });
  await settled(libraryGrid, { label });
  await see(guide.focused, { timeout: 30000, label: `${label}: focus in the guide` });
  await see(
    guide.channels((n) => n === channels.length),
    { timeout: 30000, label: `${label}: every channel` },
  );
}

const say = (words) => arrange('#VoiceBox.text', words, { from: 'scene' });

/** Every program the test could meet: on now, or starting soon by the end of it. */
const programsNow = () =>
  list(
    `Programs?UserId=${session.userId}&MinEndDate=${new Date().toISOString()}` +
      `&MaxStartDate=${new Date(Date.now() + SOON_MS + TEST_MS).toISOString()}`,
  );

it('a channel name or a program on soon keeps only the channels that match', async (testCtx) => {
  await openGuide('guide voice filter', testCtx);
  const programs = await programsNow();
  const byName = narrowing(
    channels.map((c) => c.Name),
    programs,
    'channel name',
  );
  const byProgram = narrowing(
    programs.map((p) => p.Name).filter((name) => !channels.some((c) => holds(c.Name, name))),
    programs,
    'program title',
  );

  for (const { words, ids } of [byName, byProgram]) {
    await say(words);
    await see(
      guide.channels((n) => n === ids.length),
      { timeout: 30000, label: `the guide narrowed to "${words}"` },
    );
    expect(await guide.ids(), `the channels for "${words}"`).toEqual(ids);
    expect(await headerStrip.text('narrowedBy')).toBe(`Filtered by: ${words}`);
    await see(
      headerStrip.count((t) => t === `1 of ${ids.length}`),
      { timeout: 15000, label: `the strip counting the channels for "${words}"` },
    );
  }
});

it('a search that matches nothing says so, and "All" lists every channel again', async (testCtx) => {
  await openGuide('guide voice no match', testCtx);

  await say(NO_MATCH);
  await see(
    guide.message((t) => t === `No results for "${NO_MATCH}"`),
    { timeout: 30000, label: 'the guide saying nothing matched' },
  );
  expect(await guide.ids(), 'no channel').toEqual([]);
  expect(await guide.isMessageShown(), 'the message shows').toBe(true);
  expect((await guide.details()).picture, 'no picture of the last program').toBe('');
  expect(await headerStrip.text('count'), 'no place in an empty list').toBe('');
  await press(Key.Up, {
    causes: headerStrip.filterChip,
    timeout: 8000,
    label: 'the Filter chip, Up from the empty guide',
  });

  await say('All');
  await see(
    guide.channels((n) => n === channels.length),
    { timeout: 30000, label: 'every channel again' },
  );
  expect(await guide.isMessageShown(), 'the message is gone').toBe(false);
  expect(await headerStrip.text('narrowedBy'), 'nothing narrows the guide').toBe('');
});

it('a program search the server fails is tried again, and never reads as no match', async (testCtx) => {
  await openGuide('guide voice failure', testCtx);
  const programs = await programsNow();
  const { words, ids } = narrowing(
    programs.map((p) => p.Name).filter((name) => !channels.some((c) => holds(c.Name, name))),
    programs,
    'program title',
  );

  await failRequests([{ prefix: 'liveTvVoicePrograms', kind: 'http', status: 500, times: 1 }]);
  await say(words);
  await see(
    guide.message((t) => t === 'Schedule unavailable'),
    { timeout: 30000, interval: 200, label: 'the guide saying the schedule is unavailable' },
  );
  await see(
    guide.channels((n) => n === ids.length),
    { timeout: 60000, label: `the guide narrowed to "${words}" by its own retry` },
  );
  expect(await guide.ids()).toEqual(ids);
});
