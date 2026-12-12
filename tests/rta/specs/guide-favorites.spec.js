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
import { ecp, odc } from 'roku-test-automation';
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
import { Key, press as pressCausing, see } from '../lib/verbs.js';
import { libraryGrid, listDialog, overlayDialog } from '../lib/screens/index.js';
import {
  activeScreenHasPageMenu,
  focusDetailButton,
  focusLibraryChip,
  navLibraryByType,
  waitGridLoaded,
  waitPageMenu,
  waitSettingsScreen,
} from '../lib/nav.js';
import {
  getActiveVal,
  getActiveVals,
  getVal,
  press,
  waitFocusInside,
  waitFor,
  waitHome,
} from '../lib/steps.js';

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

/** A cold start, then the Live TV library open on its guide with the focus in it. */
async function openGuide(label) {
  const expectedServer = await seedHome(session, LOCALE);
  const landing = await seedLibraryLanding(session, libraryId, 'guide');
  await hardRelaunch();
  await assertSeedTookEffect(expectedServer, label, { landing });
  await waitHome();
  await navLibraryByType('livetv', libraryId);
  await waitGridLoaded(label);
  await waitFocusInside('#scheduleGrid', { label: `${label}: focus in the guide`, timeout: 30000 });
  await waitFor('#scheduleGrid.content.getChildCount()', (n) => n >= 1, {
    label: `${label}: the guide's channels`,
    timeout: 30000,
    read: getActiveVal,
  });
}

/** The ids of the channels in the guide, in row order. */
async function guideIds() {
  const count = (await getActiveVal('#scheduleGrid.content.getChildCount()')) ?? 0;
  const ids = [];
  for (let row = 0; row < count; row++)
    ids.push(await getActiveVal(`#scheduleGrid.content.${row}.id`));
  return ids;
}

const focusedRow = () => getActiveVal('#scheduleGrid.channelFocused');

/** Down (or Up) in the guide until its focused channel row is `target`. */
async function focusGuideRow(target) {
  await waitFor('#scheduleGrid.channelFocused', (n) => n === target, {
    label: `the guide on row ${target}`,
    timeout: 15000,
    interval: 600,
    read: getActiveVal,
    action: async () => {
      const row = await focusedRow();
      if (typeof row !== 'number' || row === target) return;
      await press(row < target ? ecp.Key.Down : ecp.Key.Up);
    },
  });
}

/** Open Settings over the library, which runs onScreenHidden on it. */
async function coverWithSettings() {
  await press(ecp.Key.Option);
  if (await activeScreenHasPageMenu()) {
    // The gear's menu first: All settings is its last row, which Up from the first row wraps to
    const rows = await waitPageMenu('the guide page menu');
    await press(ecp.Key.Up);
    await waitFor('#optionList.itemFocused', (n) => n === rows - 1, {
      label: 'All settings, the last row',
      timeout: 8000,
    });
    await press(ecp.Key.Ok);
  }
  await waitSettingsScreen();
}

/** Back out of Settings to the library, running onScreenShown on it. */
async function uncover() {
  await press(ecp.Key.Back);
  await waitFocusInside('#scheduleGrid', {
    label: 'the guide, back from Settings',
    timeout: 20000,
  });
}

/** The start, in seconds, of the program the guide's focus is on; undefined until it has one. */
async function focusedProgramStart() {
  const [row, index] = await getActiveVals([
    '#scheduleGrid.channelFocused',
    '#scheduleGrid.programFocused',
  ]);
  if (typeof row !== 'number' || typeof index !== 'number' || row < 0 || index < 0)
    return undefined;
  return getActiveVal(`#scheduleGrid.content.${row}.${index}.PlayStart`);
}

/** The start and length, in seconds, of each program in a guide row, in order. */
async function rowPrograms(row) {
  const count = (await getActiveVal(`#scheduleGrid.content.${row}.getChildCount()`)) ?? 0;
  const programs = [];
  for (let index = 0; index < count; index++) {
    const [start, length] = await getActiveVals([
      `#scheduleGrid.content.${row}.${index}.PlayStart`,
      `#scheduleGrid.content.${row}.${index}.PlayDuration`,
    ]);
    programs.push({ start, length });
  }
  return programs;
}

/**
 * Right in the guide until the focus is `count` programs past the one on now in its row.
 * The target is counted from the row itself, because the server's guide fixture holds
 * programs only for the hours after it was set up, so a fixed offset from the clock can
 * fall past its end.
 */
async function focusProgramsPastNow(count = 2) {
  const row = await focusedRow();
  const programs = await rowPrograms(row);
  const now = Math.floor(Date.now() / 1000);
  const nowIndex = programs.findIndex(
    ({ start, length }) =>
      typeof start === 'number' &&
      typeof length === 'number' &&
      start <= now &&
      now < start + length,
  );
  if (nowIndex < 0 || nowIndex + count >= programs.length)
    throw new Error(
      `the guide fixture has no program ${count} past now; run epg-fixture.sh up again`,
    );
  const target = nowIndex + count;
  const programIndex = () => getActiveVal('#scheduleGrid.programFocused');
  await waitFor(
    '#scheduleGrid.programFocused',
    (index) => typeof index === 'number' && index >= target,
    {
      label: `the guide on the program ${count} past now`,
      timeout: 30000,
      interval: 600,
      read: programIndex,
      action: async () => {
        const index = await programIndex();
        if (typeof index !== 'number' || index < target) await press(ecp.Key.Right);
      },
    },
  );
  return focusedProgramStart();
}

/** Bumps the scene's `favoritesVersion` by one, which is what a toggle on a screen above does. */
async function bumpFavoritesVersion() {
  const { value } = await odc.getValue({ base: 'scene', keyPath: 'favoritesVersion' });
  await odc.setValue({ base: 'scene', keyPath: 'favoritesVersion', value: value + 1 });
}
/**
 * Waits for the refreshed guide's focus to settle on `row`. The refocus jumps only once the
 * rebuilt list has arrived, so the ids read after it are the refreshed list.
 */
const waitFocusRow = (row, label) =>
  waitFor('#scheduleGrid.channelFocused', (n) => n === row, {
    label,
    timeout: 30000,
    read: getActiveVal,
  });

it('All filter: a channel favorited while covered moves to the top and the focus follows its channel', async (testCtx) => {
  requireChannels(testCtx);
  await clearFavorites();
  await openGuide('guide favorites all');
  const before = await guideIds();
  expect(before.length, 'the guide lists the channels').toBeGreaterThanOrEqual(MIN_CHANNELS);
  const [, , third, fourth] = before;

  await focusGuideRow(2);
  // Two programs past now, so a refresh that went back to now would show
  const aheadStart = await focusProgramsPastNow();
  const aheadEdge = await getActiveVal('#scheduleGrid.leftEdgeTargetTime');
  await coverWithSettings();
  await favorite(fourth, true);
  await bumpFavoritesVersion();
  await uncover();

  const expected = [fourth, ...before.filter((id) => id !== fourth)];
  await waitFocusRow(3, 'the guide after the favorite: the focus follows its channel to row 3');
  const ids = await guideIds();
  expect(ids, 'the favorited channel first').toEqual(expected);
  expect(ids[await focusedRow()], 'the focus is on the channel it was on').toBe(third);
  expect(await focusedRow(), 'not row 0, not row 2').toBe(3);
  await waitFor('#scheduleGrid.programFocused', (start) => start === aheadStart, {
    label: 'the guide after the favorite: the focus keeps its time',
    timeout: 30000,
    read: focusedProgramStart,
  });
  // The window the viewer had scrolled to, on a half hour so the time header does not overlap
  const aligned = (edge) => typeof edge === 'number' && edge % 1800 === 0;
  const keptEdge = aheadEdge - (aheadEdge % 1800);
  await waitFor('#scheduleGrid.leftEdgeTargetTime', (edge) => aligned(edge) && edge === keptEdge, {
    label: 'the guide after the favorite: the left edge keeps its time, on a half hour',
    timeout: 30000,
  });
  // The strip names the program the guide has focused
  const programTitle = await getActiveVal(
    `#scheduleGrid.content.${await focusedRow()}.${await getActiveVal('#scheduleGrid.programFocused')}.title`,
  );
  await waitFor('#headerStrip.#title.text', (title) => title === programTitle, {
    label: 'the guide after the favorite: the header strip names the focused program',
    timeout: 30000,
  });
});

it('Favorites filter: unfavoriting a channel from its page drops it and the focus clamps to the row it was on', async (testCtx) => {
  requireChannels(testCtx);
  const [first, second, third] = channels.map((c) => c.Id);
  await clearFavorites();
  for (const id of [first, second, third]) await favorite(id, true);
  await openGuide('guide favorites filter');

  // The guide's Filter chip: Favorites is its one row, a toggle. OK applies the filter and
  // reopens the menu, which keeps focus after the guide reloads, and Back closes it
  await focusLibraryChip('filter');
  await press(ecp.Key.Ok);
  await waitFocusInside('#optionList', { label: 'the Filter menu', timeout: 8000 });
  await pressCausing(Key.Ok, {
    causes: libraryGrid.guideChannels((n) => n === 3),
    timeout: 30000,
    label: 'the guide listing the 3 favorites',
  });
  await see(listDialog.open, {
    for: 2000,
    label: 'the reopened Filter menu keeps focus after the guide reloads',
  });
  await pressCausing(Key.Back, {
    causes: overlayDialog.closed,
    label: 'Back closed the Filter menu',
  });
  await waitFocusInside('#scheduleGrid', {
    label: 'the guide, back from the chip',
    timeout: 15000,
    action: () => press(ecp.Key.Down),
  });
  const favorites = await guideIds();
  expect(new Set(favorites), 'the guide lists the three favorites').toEqual(
    new Set([first, second, third]),
  );

  await focusGuideRow(2);
  const focusedId = favorites[2];
  const versionBefore = await getVal('favoritesVersion');

  // OK on a program moves focus to the details pane, whose View Channel opens the channel's page
  await press(ecp.Key.Ok);
  await waitFocusInside('#viewChannelButton', { label: 'View Channel', timeout: 15000 });
  await press(ecp.Key.Ok);
  await waitFocusInside('#watchChannelButton', { label: "the channel's page", timeout: 20000 });
  await focusDetailButton('favoriteButton');
  await press(ecp.Key.Ok);
  await waitFor('favoritesVersion', (v) => v > versionBefore, {
    label: "the app's own favorite toggle bumping favoritesVersion",
    timeout: 30000,
  });
  await press(ecp.Key.Back);
  await waitFocusInside('#scheduleGrid', {
    label: 'the guide, back from the page',
    timeout: 20000,
  });

  const remaining = favorites.filter((id) => id !== focusedId);
  await waitFocusRow(1, 'the guide after the unfavorite: the focus clamped to row 1');
  expect(await guideIds(), 'the two favorites left').toEqual(remaining);
  expect(
    await getActiveVal('#detailsPane.#favorite.visible'),
    'the badge matches the channel',
  ).toBe(true);
});
