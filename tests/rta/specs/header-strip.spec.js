/**
 * The library header strip: the row under the tabs with the Sort and Filter chips.
 *
 * Up from the content's first row lands on the strip and Up again on the tabs; Down walks
 * back. Sort opens a menu under its chip with the fields and an Order row. Filter opens a
 * menu of categories that combine: a status from a single-choice list, a server category
 * from a checklist where a tick counts when it is made and Back leaves. Star does what the
 * settings icon does. Replay then Up reaches the strip from deep in a grid.
 *
 * Content is read off the app before it is asserted, and a case skips, with its reason, on
 * a server without what it needs. Row names are the app's English ones.
 */
import { beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import {
  authenticate,
  getLibraries,
  letterThatSplitsMovies,
  libraryIdFor,
} from '../lib/jellyfin.js';
import { seedHome, liveLanding } from '../lib/seed.js';
import { startFrom } from '../lib/launch.js';
import { arrange } from '../lib/arrange.js';
import { Key, press, read, see, settled } from '../lib/verbs.js';
import {
  headerStrip,
  home,
  itemDetails,
  libraryGrid,
  libraryTabs,
  listDialog,
  overlayDialog,
  settings,
} from '../lib/screens/index.js';

const LOCALE = 'en_US';

let session;
let libraries;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  libraries = await getLibraries(session);
});

/**
 * Start at Home with the library landing written live. `gridWithDefaultSort` picks the grid
 * layout: the live landing replaces every saved display setting, so the tab opens on its default sort.
 */
async function startAtHome(label, libraryId, view, gridWithDefaultSort = false) {
  await startFrom({
    key: 'home',
    seed: () => seedHome(session, LOCALE),
    expectedServer: session.serverUrl,
    live:
      libraryId && view
        ? liveLanding(libraryId, view, gridWithDefaultSort ? { layout: 'grid' } : {})
        : {},
    label,
  });
}

/**
 * Open the `collectionType` library on `tab` with focus on its first item.
 * `content` is the grid or the row list on a Genres tab.
 */
async function openLibraryTab(collectionType, label, tab, testCtx, content = libraryGrid.focused) {
  const libraryId = libraryIdFor(libraries, collectionType);
  if (!libraryId) testCtx.skip(`server has no "${collectionType}" library`);
  await startAtHome(label, libraryId, tab, true);
  await settled(home);
  await libraryGrid.arrive({ collectionType, libraryId });
  await settled(libraryGrid, { label });
  expect(
    await headerStrip.text('narrowedBy'),
    `${label}: the library opens with nothing narrowing it`,
  ).toBe('');
  await see(content, { label: `${label}: focus on the content`, timeout: 8000 });
  return libraryId;
}

/** Open the movie library on `tab` with focus on its first item. */
const openMovies = (label, tab = 'movies', testCtx) =>
  openLibraryTab('movies', label, tab, testCtx);

/**
 * A TV library's Genres tab, which offers no filter category: its Filter chip shows only
 * while something narrows the tab. Skips where the server's tab offers one.
 */
async function openTabWithNoFilterCategory(label, testCtx) {
  await openLibraryTab('tvshows', label, 'genres', testCtx, libraryGrid.genreRows);
  if ((await headerStrip.shown()).filter)
    testCtx.skip("the TV library's Genres tab offers a filter category on this server");
}

/** Pick the rail's first letter ("A") from the content, and wait for the narrowed load. */
async function pickFirstLetter(label) {
  await headerStrip.pickFirstLetter(label);
}

/** What the app holds as the session's filters for one tab, category names in lowercase. */
async function tabFilters(libraryId, tab) {
  const { filters } = await read({ filters: 'user.libraryFilters' }, { from: 'global' });
  const entries = filters ?? {};
  const entry = entries[`${libraryId}/${tab}`] ?? {};
  return Object.fromEntries(Object.entries(entry).map(([k, v]) => [k.toLowerCase(), v]));
}

/** The saved sort of one tab, as the registry holds it ("SortName:asc"), or undefined. */
async function savedSort(libraryId, tab) {
  const { all } = await read({ all: 'user.settings.displaySettings' }, { from: 'global' });
  return all?.[libraryId]?.[`sort_${tab}`];
}

/** The index of the row named `name` (with or without a value after it), or -1. */
const rowNamed = (rows, name) => rows.findIndex((t) => t === name || t?.startsWith(`${name} (`));

it('Up from the first row lands on the strip, then the tabs, and Down walks back', async (testCtx) => {
  await openMovies('header strip walk', 'movies', testCtx);

  await press(Key.Up, {
    causes: headerStrip.sortChip,
    label: 'the Sort chip, Up from the grid',
    timeout: 8000,
  });
  await press(Key.Right, {
    causes: headerStrip.filterChip,
    label: 'the Filter chip, Right of Sort',
    timeout: 8000,
  });
  await press(Key.Right, {
    times: 2,
    keeps: headerStrip.filterChip,
    label: 'the walk stops at the last chip',
  });

  await press(Key.Up, {
    causes: libraryTabs.inBar,
    label: 'the tabs, Up from the strip',
    timeout: 8000,
    interval: 250,
  });
  await press(Key.Down, {
    causes: headerStrip.filterChip,
    label: 'the chip used last, Down from the tabs',
    timeout: 8000,
  });
  await press(Key.Down, {
    causes: libraryGrid.focused,
    label: 'the grid, Down from the strip',
    timeout: 8000,
  });
  const { index, title } = await libraryGrid.focusedTile();
  expect(index, 'on the item it left').toBe(0);

  // The strip names the focused item
  expect(await headerStrip.text('title'), 'the strip names the focused item').toBe(title);
});

it('Sort opens under its chip, marks the field in force, and the Order row flips the direction', async (testCtx) => {
  const libraryId = await openMovies('header strip sort', 'movies', testCtx);
  expect(await headerStrip.text('sort'), 'the chip names the default sort').toBe('Sort: Title ↑');

  await headerStrip.focusChip('sort');
  await press(Key.Ok, { causes: listDialog.open, label: 'the Sort menu', timeout: 8000 });
  const rows = await listDialog.rows();
  expect(rows[0], 'the fields come first').toBe('Title');
  expect(rows.at(-1), 'the Order row is last and names the direction').toBe('Order: Ascending');
  const dialog = await listDialog.state();
  expect(dialog.focused, 'focus opens on the field in force').toBe(0);
  expect(dialog.firstSelected, 'which is marked').toBe(true);

  const { sort: chip } = await headerStrip.rects();
  const panel = await listDialog.panelRect();
  expect(panel.y, 'the menu hangs under the chip').toBeGreaterThanOrEqual(chip.y + chip.height);

  await listDialog.focusRow(rows.length - 1, 'the Order row');
  await press(Key.Ok, { causes: overlayDialog.closed, label: 'the Sort menu after Order' });
  await settled(libraryGrid, { label: 'the grid, sorted the other way' });
  await see(headerStrip.sortChip, { label: 'focus back on the Sort chip', timeout: 8000 });
  expect(await headerStrip.text('sort'), 'the chip points the other way').toBe('Sort: Title ↓');
  expect(await savedSort(libraryId, 'movies'), 'and the sort is saved for the tab').toBe(
    'SortName:desc',
  );

  // Picking another field keeps the direction
  await press(Key.Down, { causes: libraryGrid.focused, label: 'the grid', timeout: 8000 });
  await headerStrip.applySort(1);
  expect(await savedSort(libraryId, 'movies'), 'a field picked keeps the direction').toMatch(
    /^(?!SortName:).+:desc$/,
  );
});

it('filters combine: a status and a checklist category, and Clear filters removes both', async (testCtx) => {
  const libraryId = await openMovies('header strip filters', 'movies', testCtx);
  expect(await headerStrip.text('filter'), 'no filter yet').toBe('Filter');

  await headerStrip.applyFilter('Status', 'Unplayed');
  expect(await tabFilters(libraryId, 'movies'), 'the status is kept').toEqual({
    status: ['Unplayed'],
  });
  expect(await headerStrip.text('filter')).toBe('Filter: 1');

  // A checklist category: tick a row, Back, and the tick is kept.
  await headerStrip.focusChip('filter');
  await press(Key.Ok, {
    causes: listDialog.firstRow((t) => t === 'Clear filters'),
    label: 'the Filter menu, Clear filters first',
    timeout: 10000,
  });
  let rows = await listDialog.rows();
  const genresRow = rowNamed(rows, 'Genres');
  if (genresRow < 0) testCtx.skip('the library offers no Genres category');
  expect(rows[rowNamed(rows, 'Status')], 'the status row says what is set').toBe(
    'Status (Unplayed)',
  );
  await listDialog.focusRow(genresRow, 'the Genres category');
  // The checklist replaces the menu: its first row is a genre, not Clear filters
  const firstGenre = await press(Key.Ok, {
    causes: listDialog.firstRow(
      (t) => typeof t === 'string' && t.length > 0 && t !== 'Clear filters',
    ),
    label: 'the Genres checklist',
    timeout: 10000,
  });
  await see(listDialog.open, { label: 'the Genres checklist', timeout: 8000 });
  await press(Key.Ok, {
    causes: listDialog.firstRowChecked((v) => v === true),
    label: 'the first genre ticked',
    timeout: 8000,
  });
  await press(Key.Back, {
    causes: listDialog.firstRow((t) => t === 'Clear filters'),
    label: 'the Filter menu, back from the checklist',
    timeout: 10000,
  });
  rows = await listDialog.rows();
  expect(rows[rowNamed(rows, 'Genres')], 'the menu counts the tick').toBe('Genres (1)');
  expect(await tabFilters(libraryId, 'movies'), 'both categories are kept').toEqual({
    status: ['Unplayed'],
    genres: [firstGenre],
  });

  // Back out of a checklist with no change keeps what was set
  await listDialog.focusRow(rowNamed(rows, 'Genres'), 'the Genres category again');
  await press(Key.Ok, {
    causes: listDialog.firstRow((t) => t === firstGenre),
    label: 'the Genres checklist again',
    timeout: 10000,
  });
  await see(listDialog.open, { label: 'the Genres checklist again', timeout: 8000 });
  await press(Key.Back, {
    causes: listDialog.firstRow((t) => t === 'Clear filters'),
    label: 'the Filter menu, back with no change',
    timeout: 10000,
  });
  expect((await tabFilters(libraryId, 'movies')).genres, 'no change, nothing lost').toEqual([
    firstGenre,
  ]);

  // Clear filters is the first row
  await listDialog.focusRow(0, 'Clear filters');
  await press(Key.Ok, {
    causes: overlayDialog.closed,
    label: 'the Filter menu after Clear filters',
  });
  await settled(libraryGrid, { label: 'the grid, unfiltered' });
  expect(await tabFilters(libraryId, 'movies'), 'nothing narrows the tab').toEqual({});
  expect(await headerStrip.text('filter')).toBe('Filter');
  await see(headerStrip.filterChip, { label: 'focus back on the Filter chip', timeout: 8000 });
});

it('a sort change keeps the letter picked on the rail', async (testCtx) => {
  const libraryId = await openMovies('header strip letter', 'movies', testCtx);
  const split = await letterThatSplitsMovies(session, libraryId);
  if (!split) testCtx.skip('no letter holds some of the movies and not all');
  await headerStrip.pickLetter(split.railIndex, 'movies');
  const narrowed = await headerStrip.text('narrowedBy');
  expect(narrowed, 'the strip names the letter').toBe(`Filtered by: ${split.letter}`);
  // A grid page holds 100.
  const held = Math.min(split.count, 100);
  expect((await libraryGrid.state()).count, `the movies under ${split.letter}`).toBe(held);

  await libraryGrid.toContent(Key.Right, '#itemGrid', 'the grid, Right from the rail');
  await headerStrip.applySort(1);
  expect(await headerStrip.text('narrowedBy'), 'the letter is still in force').toBe(narrowed);
  expect((await libraryGrid.state()).count, 'and the grid still holds its movies').toBe(held);
});

it('Clear filters moves the focus off a Filter chip it takes away', async (testCtx) => {
  // Clear filters hides the chip its menu opened from
  await openTabWithNoFilterCategory('header strip clear on genres', testCtx);

  await pickFirstLetter('genres');
  expect(
    (await headerStrip.shown()).filter,
    'a letter brings the Filter chip, for Clear filters',
  ).toBe(true);
  await libraryGrid.toContent(Key.Right, '#genreList', 'the genre rows, Right from the rail');

  await headerStrip.focusChip('filter');
  await press(Key.Ok, {
    causes: listDialog.firstRow((t) => t === 'Clear filters'),
    label: 'the Filter menu, Clear filters alone',
    timeout: 10000,
  });
  await see(listDialog.open, { label: 'the Filter menu', timeout: 8000 });
  await press(Key.Ok, {
    causes: overlayDialog.closed,
    label: 'the Filter menu after Clear filters',
  });
  await see(
    headerStrip.filterChipShown((v) => v === false),
    { label: 'the Filter chip gone with nothing narrowing the tab', timeout: 10000 },
  );

  // Focus is on something the viewer can see: the Sort chip while it shows, else the content
  const [nextId, next] = (await headerStrip.shown()).sort
    ? ['#sortChip', headerStrip.sortChip]
    : ['#genreList', libraryGrid.genreRows];
  await see(next, { label: `focus on ${nextId}, off the hidden Filter chip`, timeout: 8000 });
});

it('a voice search brings the Filter chip to a tab with no filter category', async (testCtx) => {
  await openTabWithNoFilterCategory('header strip voice on genres', testCtx);

  // The firmware writes the spoken text to the voice box; the screen observes that field
  await arrange('#VoiceBox.text', 'a', { from: 'scene' });
  await see(
    headerStrip.filterChipShown((v) => v === true),
    { label: 'the Filter chip, with Clear filters behind it', timeout: 10000 },
  );
  expect(await headerStrip.text('narrowedBy'), 'the strip names the search').toBe('Filtered by: a');
});

it('saying "All" ends a voice search and lists the tab again', async (testCtx) => {
  await openTabWithNoFilterCategory('header strip voice all', testCtx);
  const { before } = await read({ before: '#genreList.content.getChildCount()' });
  expect(before, 'the Genres tab lists genres').toBeGreaterThan(0);

  await arrange('#VoiceBox.text', 'a', { from: 'scene' });
  await see(
    headerStrip.filterChipShown((v) => v === true),
    { label: 'the Filter chip, for the search', timeout: 10000 },
  );

  await arrange('#VoiceBox.text', 'All', { from: 'scene' });
  await see(
    headerStrip.filterChipShown((v) => v === false),
    { label: 'the Filter chip gone: nothing narrows the tab', timeout: 10000 },
  );
  await see(
    libraryGrid.genreChildren((n) => n === before),
    { label: 'every genre listed again', timeout: 20000 },
  );
  const { narrowedBy, spoken } = await read({
    narrowedBy: '#headerStrip.#narrowedBy.text',
    spoken: '#VoiceBox.text',
  });
  expect(narrowedBy, 'the strip names no search').toBe('');
  expect(spoken, 'the voice box is cleared').toBe('');
});

it('a library with tabs names itself left of Sort, and its count ends at the right edge', async (testCtx) => {
  const libraryId = await openMovies('header strip library name', 'movies', testCtx);
  const library = libraries.find((l) => l.id === libraryId);

  expect((await headerStrip.shown()).libraryName, 'the name shows').toBe(true);
  expect(await headerStrip.text('libraryName'), "it is the library's own").toBe(library.name);

  const { strip, name, sort, filter, count } = await headerStrip.rects();
  // 1824 is the 5% safe zone's right edge, where the clock's digits end
  expect(count.x + count.width, 'the count ends at the safe edge').toBeCloseTo(1824, -1);
  expect(strip.x, 'the strip starts at the safe edge').toBeCloseTo(96, 0);
  expect(filter.x + filter.width, 'Filter ends before the count').toBeLessThan(count.x);
  expect(sort.x + sort.width, 'Sort ends before Filter').toBeLessThan(filter.x + 1);
  expect(name.x + name.width, 'the name ends before Sort').toBeLessThan(sort.x);
});

it('the chips hold still as focus moves, until the place in the list gains a digit', async (testCtx) => {
  await openMovies('header strip steady chips', 'movies', testCtx);
  const { count, columns } = await libraryGrid.state();
  if (!(count >= 10)) testCtx.skip(`the library holds ${count} movie(s): no tenth item`);
  // The walk visits places 1 to columns + 1 with one digit, then the tenth on the second row
  if (!(columns >= 5 && columns <= 8)) testCtx.skip(`${columns} columns: the walk expects 5 to 8`);

  const sortX = async () => (await headerStrip.rects()).sort.x;
  const countReads = (place) => headerStrip.count((t) => (t ?? '').startsWith(`${place} of `));
  const countAt = (place) =>
    see(countReads(place), { label: `the strip counting ${place}`, timeout: 8000 });

  await countAt(1);
  const atFirst = await sortX();
  // Digits differ in width, so a count sized by its own text moved the chips at most steps
  for (let index = 1; index < columns; index += 1) {
    await libraryGrid.focusTile(index);
    await countAt(index + 1);
    expect(await sortX(), `Sort where the count reads ${index + 1}`).toBe(atFirst);
  }
  await press(Key.Replay, {
    causes: libraryGrid.itemFocused((n) => n === 0),
    label: 'Replay back on the first item',
    timeout: 8000,
  });
  await press(Key.Down, {
    causes: countReads(columns + 1),
    label: `the strip counting ${columns + 1}`,
    timeout: 8000,
  });
  expect(await sortX(), `Sort where the count reads ${columns + 1}`).toBe(atFirst);

  await libraryGrid.focusTile(9);
  await countAt(10);
  expect(await sortX(), 'Sort moves left once, for the second digit').toBeLessThan(atFirst);
  const edge = (await headerStrip.rects()).count;
  expect(edge.x + edge.width, 'the count still ends at the safe edge').toBeCloseTo(1824, -1);
});

it('a screen with no tabs is titled with its name alone, underlined as a selected tab is', async (testCtx) => {
  // The reference: the selected tab's underline in a library with tabs
  await openMovies('header strip title reference', 'movies', testCtx);
  const { tabLine } = await read(
    { tabLine: '#overhang.#tabContainer.0.#buttonIndicator.sceneBoundingRect()' },
    { from: 'scene' },
  );

  // A studio opened inside the movie library has one view, so it shows a title in the tabs' place
  await openMovies('header strip one-view screen', 'studios', testCtx);
  if ((await libraryGrid.state()).count < 1) testCtx.skip('the movie library lists no studios');
  const libraryId = libraryIdFor(libraries, 'movies');
  await libraryGrid.pressTile(0);
  await see(
    libraryGrid.parent((id) => typeof id === 'string' && id !== '' && id !== libraryId),
    { label: 'the studio opened', timeout: 20000 },
  );
  await settled(libraryGrid, { label: 'the one-view screen' });
  await see(libraryGrid.focused, { label: 'the one-view screen: focus on the grid' });
  const { title: name } = await libraryGrid.folder();
  expect(typeof name === 'string' && name !== '', 'the studio has a name').toBe(true);

  const overhang = await read(
    {
      title: '#overhang.#title.text',
      underlined: '#overhang.#titleUnderline.visible',
      line: '#overhang.#titleUnderline.sceneBoundingRect()',
    },
    { from: 'scene' },
  );
  expect(overhang.title, 'the title is the name alone').toBe(name);
  expect(
    (await headerStrip.shown()).libraryName,
    'the strip does not repeat the name the title gives',
  ).toBe(false);
  if ((await libraryGrid.state()).count > 0) {
    expect(await headerStrip.text('count'), 'the strip gives the place').toMatch(/^1 of \d+$/);
  }

  expect(overhang.underlined, 'the title is underlined').toBe(true);
  const titleLine = overhang.line;
  expect(titleLine.x, "from where a first tab's text starts").toBeCloseTo(tabLine.x, 0);
  expect(titleLine.y, "at the height of a tab's underline").toBeCloseTo(tabLine.y, 0);
  expect(titleLine.height, 'and its weight').toBe(tabLine.height);

  // A letter narrows the tab: the strip says so, and the title stays the name
  await pickFirstLetter('the one-view screen');
  expect(
    (await read({ title: '#overhang.#title.text' }, { from: 'scene' })).title,
    'the title does not repeat it',
  ).toBe(name);
});

it('Replay then Up reaches the strip from deep in the grid', async (testCtx) => {
  await openMovies('header strip replay', 'movies', testCtx);
  const { count, columns } = await libraryGrid.state();
  if (!(count > columns)) testCtx.skip(`the library holds ${count} movie(s): no second row`);

  await libraryGrid.focusTile(1);
  await press(Key.Down, {
    causes: libraryGrid.itemFocused((n) => n >= columns),
    label: 'a row below the first',
    timeout: 8000,
  });
  await press(Key.Replay, {
    causes: libraryGrid.itemFocused((n) => n === 0),
    label: 'Replay back on the first item',
    timeout: 8000,
  });
  await press(Key.Up, {
    causes: headerStrip.inStrip,
    label: 'the strip, Up from the first item',
    timeout: 8000,
    interval: 250,
  });
});

it('Star on a screen with no page settings opens Settings, as the settings icon does', async (testCtx) => {
  const libraryId = libraryIdFor(libraries, 'movies');
  if (!libraryId) testCtx.skip('server has no "movies" library');
  await startAtHome('header strip star, no page settings', libraryId, 'movies');
  await settled(home);
  await itemDetails.arrive({ kind: 'movie', ctx: { libraries } });
  await see(itemDetails.buttons, { label: 'movie details: focus on the buttons' });

  expect(await itemDetails.hasPageMenu(), 'the active screen should have no page settings').toBe(
    false,
  );
  await press(Key.Option, { causes: settings.open, label: 'Settings, from Star' });
});

it('the TV guide shows the Filter chip only, and names the focused program', async (testCtx) => {
  const libraryId = libraryIdFor(libraries, 'livetv');
  if (!libraryId) testCtx.skip('server has no Live TV library');
  await startAtHome('header strip guide', libraryId, 'channels');
  await settled(home);
  await libraryGrid.arrive({ collectionType: 'livetv', libraryId });
  await settled(libraryGrid, { label: 'the Channels tab' });
  expect((await headerStrip.shown()).sort, 'Channels sorts').toBe(true);

  await libraryTabs.select('guide');
  await see(
    headerStrip.title((t) => typeof t === 'string' && t.length > 0),
    { label: 'the strip naming the focused program', timeout: 30000 },
  );
  const guide = await headerStrip.shown();
  expect(guide.sort, 'the guide takes no sort').toBe(false);
  expect(guide.filter, 'and keeps its filter').toBe(true);
  expect(await headerStrip.text('count'), "with the channel's place").toMatch(/^1 of \d+$/);
});
