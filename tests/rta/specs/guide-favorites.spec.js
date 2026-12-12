/**
 * The Live TV guide after a channel's favorite changes while the guide is covered: coming back,
 * the guide lists the channels again (favorites first on All, only favorites on Favorites) and
 * keeps the focus on the channel the viewer was on, or the row it was on when that channel is
 * gone.
 *
 * Two cases, and they model the toggle differently:
 *
 * - Favorites filter: the real toggle. OK on a program, then View Channel, then the channel's
 *   page, whose Favorite button runs `favorites.request()` and bumps the scene's
 *   `favoritesVersion` itself; Back returns to the library.
 * - All filter: a modeled toggle, because it must favorite a channel other than the focused
 *   one, which no screen the guide opens does. While Settings covers the library, the favorite
 *   is set on the server with `setFavorite` and `favoritesVersion` is bumped by one over ODC,
 *   which is all `favorites.request()` adds on top of the server write. RTA cannot send the
 *   player's voice "like" either, so a real toggle is out of reach there too. This case proves
 *   the focus follows the channel id: the favorited channel moves to the top and the focus
 *   moves down a row with the channel it was on.
 *
 * The channel ids and the focus are read off the app through ODC, not predicted from the
 * server's order. Every channel favorite is cleared before the run and put back after.
 * It skips on a server with no Live TV library or fewer than 4 channels.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { MIN_CHANNELS } from '../lib/fixture-contract.js';
import {
  authenticate,
  getJson,
  getLibraries,
  libraryIdFor,
  setFavorite,
  tokenHeader,
} from '../lib/jellyfin.js';
import { assertSeedTookEffect, seedHome, seedLibraryLanding } from '../lib/seed.js';
import { hardRelaunch } from '../lib/driver.js';
import { arrange } from '../lib/arrange.js';
import {
  guide,
  headerStrip,
  home,
  itemDetails,
  libraryGrid,
  listDialog,
  overlayDialog,
  settings,
} from '../lib/screens/index.js';
import { fieldIs, Key, press, read, see } from '../lib/verbs.js';

const LOCALE = 'en_US';

let session;
let libraryId;
let channels = [];
/** Channel ids that were favorites before the run, put back in afterAll. */
let originallyFavorite = [];
/** Channel ids whose favorite this run changed on the server. */
const touched = new Set();

const authHeader = () => tokenHeader(session.token);

async function readChannels() {
  const url =
    `${session.serverUrl}/LiveTv/Channels?UserId=${session.userId}` +
    '&SortBy=SortName&SortOrder=Ascending';
  return (await getJson(url, authHeader()))?.Items ?? [];
}

async function favorite(id, isFavorite) {
  touched.add(id);
  await setFavorite(session, id, isFavorite);
}

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  libraryId = libraryIdFor(await getLibraries(session), 'livetv');
  if (!libraryId) return;
  channels = await readChannels();
  originallyFavorite = channels.filter((c) => c.UserData?.IsFavorite).map((c) => c.Id);
  for (const id of originallyFavorite) await favorite(id, false);
});

afterAll(async () => {
  if (!session) return;
  // Back to what the account held: every channel this run touched, favorite only if it was.
  for (const id of touched) {
    await setFavorite(session, id, originallyFavorite.includes(id)).catch((e) =>
      console.warn(`[guide-favorites] could not restore the favorite of ${id}: ${e.message}`),
    );
  }
});

/** Every channel back to not a favorite, so a case starts from the same list. */
async function clearFavorites() {
  for (const { Id } of channels) await favorite(Id, false);
}

function requireChannels(testCtx) {
  if (!libraryId) testCtx.skip('server has no Live TV library');
  if (channels.length < MIN_CHANNELS)
    testCtx.skip(
      `server has ${channels.length} Live TV channel(s), and this needs ${MIN_CHANNELS}`,
    );
}

const aligned = (edge) => typeof edge === 'number' && edge % 1800 === 0;

/** A cold start, then the Live TV library open on its guide with the focus in it. */
async function openGuide(label) {
  const expectedServer = await seedHome(session, LOCALE);
  const landing = await seedLibraryLanding(session, libraryId, 'guide');
  await hardRelaunch();
  await assertSeedTookEffect(expectedServer, label, { landing });
  await home.settled();
  await libraryGrid.arrive({ collectionType: 'livetv', libraryId });
  await libraryGrid.settled({ label });
  await see(guide.focused, { timeout: 30000, label: `${label}: focus in the guide` });
  await see(
    guide.channels((n) => n >= 1),
    { timeout: 30000, label: `${label}: the guide's channels` },
  );
  const { start } = await read({ start: '#scheduleGrid.contentStartTime' });
  expect(aligned(start), `${label}: the guide starts on a half hour (start=${start})`).toBe(true);
  await see(guide.leftEdge(aligned), {
    timeout: 10000,
    label: `${label}: the guide's first edge on a half hour`,
  });
}

/** Back out of Settings to the library, running onScreenShown on it. */
async function uncover() {
  await press(Key.Back, {
    causes: guide.focused,
    timeout: 20000,
    label: 'the guide, back from Settings',
  });
}

/** Bumps the scene's `favoritesVersion` by one, which is what a toggle on a screen above does. */
async function bumpFavoritesVersion() {
  const { version } = await read({ version: 'favoritesVersion' }, { from: 'scene' });
  await arrange('favoritesVersion', version + 1, { from: 'scene' });
}

it('All filter: a channel favorited while covered moves to the top and the focus follows its channel', async (testCtx) => {
  requireChannels(testCtx);
  await clearFavorites();
  await openGuide('guide favorites all');
  const before = await guide.ids();
  expect(before.length, 'the guide lists the channels').toBeGreaterThanOrEqual(MIN_CHANNELS);
  const [, , third, fourth] = before;

  await guide.toRow(2, 'the guide on row 2');
  // Two programs past now, so a refresh that went back to now would show
  const aheadStart = await guide.toProgramsPastNow();
  const { edge: aheadEdge } = await read({ edge: '#scheduleGrid.leftEdgeTargetTime' });
  await settings.openWithOptions();
  await favorite(fourth, true);
  await bumpFavoritesVersion();
  await uncover();

  const expected = [fourth, ...before.filter((id) => id !== fourth)];
  await see(
    guide.channel((n) => n === 3),
    {
      timeout: 30000,
      label: 'the guide after the favorite: the focus follows its channel to row 3',
    },
  );
  const ids = await guide.ids();
  const { channel: focusedRow } = await guide.focusedChannel();
  expect(ids, 'the favorited channel first').toEqual(expected);
  expect(ids[focusedRow], 'the focus is on the channel it was on').toBe(third);
  expect(focusedRow, 'not row 0, not row 2').toBe(3);
  await see(
    guide.programStart((start) => start === aheadStart),
    { timeout: 30000, label: 'the guide after the favorite: the focus keeps its time' },
  );
  // The window the viewer had scrolled to, on a half hour so the time header does not overlap
  const keptEdge = aheadEdge - (aheadEdge % 1800);
  await see(
    guide.leftEdge((edge) => aligned(edge) && edge === keptEdge),
    {
      timeout: 30000,
      label: 'the guide after the favorite: the left edge keeps its time, on a half hour',
    },
  );
  // The strip names the program the guide has focused
  const programTitle = await guide.focusedProgramTitle();
  await see(
    headerStrip.title((title) => title === programTitle),
    {
      timeout: 30000,
      label: 'the guide after the favorite: the header strip names the focused program',
    },
  );
});

it('Favorites filter: unfavoriting a channel from its page drops it and the focus clamps to the row it was on', async (testCtx) => {
  requireChannels(testCtx);
  const [first, second, third] = channels.map((c) => c.Id);
  await clearFavorites();
  for (const id of [first, second, third]) await favorite(id, true);
  await openGuide('guide favorites filter');

  // The guide's Filter chip: Favorites is its one row, a toggle. OK applies the filter and
  // reopens the menu, which keeps focus after the guide reloads, and Back closes it
  await headerStrip.focusChip('filter');
  await press(Key.Ok, { causes: listDialog.open, timeout: 8000, label: 'the Filter menu' });
  await press(Key.Ok, {
    causes: guide.channels((n) => n === 3),
    timeout: 30000,
    label: 'the guide listing the 3 favorites',
  });
  await see(listDialog.open, {
    for: 2000,
    label: 'the reopened Filter menu keeps focus after the guide reloads',
  });
  await press(Key.Back, { causes: overlayDialog.closed, label: 'Back closed the Filter menu' });
  await press(Key.Down, {
    causes: guide.focused,
    resend: true,
    timeout: 15000,
    label: 'the guide, back from the chip',
  });
  const favorites = await guide.ids();
  expect(new Set(favorites), 'the guide lists the three favorites').toEqual(
    new Set([first, second, third]),
  );

  await guide.toRow(2, 'the guide on row 2');
  const focusedId = favorites[2];
  const { version: versionBefore } = await read({ version: 'favoritesVersion' }, { from: 'scene' });

  // OK on a program moves focus to the details pane, whose View Channel opens the channel's page
  await press(Key.Ok, { causes: guide.viewChannel, timeout: 15000, label: 'View Channel' });
  await press(Key.Ok, {
    causes: itemDetails.channelPage,
    timeout: 20000,
    label: "the channel's page",
  });
  await itemDetails.focusButton('favoriteButton');
  await press(Key.Ok, {
    causes: fieldIs('favoritesVersion', (v) => v > versionBefore, { from: 'scene' }),
    timeout: 30000,
    label: "the app's own favorite toggle bumping favoritesVersion",
  });
  await press(Key.Back, {
    causes: guide.focused,
    timeout: 20000,
    label: 'the guide, back from the page',
  });

  const remaining = favorites.filter((id) => id !== focusedId);
  await see(
    guide.channel((n) => n === 1),
    {
      timeout: 30000,
      label: 'the guide after the unfavorite: the focus clamped to row 1',
    },
  );
  expect(await guide.ids(), 'the two favorites left').toEqual(remaining);
  expect((await guide.favoriteBadge()).shown, 'the badge matches the channel').toBe(true);
});
