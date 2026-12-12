/**
 * Home's settings icon opens a menu of Home's own settings above All settings, as a library's
 * does: Row Layout on both tabs, and on the Home tab also the settings that change what its
 * rows show (homePageSettings.entries). A pick is saved as Settings saves it and applies on
 * screen at once: Row Layout lays the rows out again in place, and a setting a load reads
 * reloads the rows.
 *
 * Every case starts from the user's default settings (seedHome resets them).
 */
import { beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate } from '../lib/jellyfin.js';
import { captureRawUI } from '../capture.js';
import { arrange } from '../lib/arrange.js';
import { home, listDialog, overhang, overlayDialog, settings } from '../lib/screens/index.js';
import { fieldIs, Key, press, read, see } from '../lib/verbs.js';

const CAPTURE = process.env.RTA_CAPTURE === '1';
const LOCALE = RTA_CONFIG.languages[0];

let session;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
});

/** The gear on Home, then OK: Home's menu. */
async function openHomeMenu(label) {
  await overhang.walkTo('settingsIcon', `the gear on ${label}`);
  await press(Key.Ok, { causes: listDialog.pageMenu });
}

/** In Home's open menu: row `menuRow`, then row `listRow` of a list whose first row reads `firstRow`. */
async function pick(label, menuRow, firstRow, listRow) {
  await listDialog.walkTo(menuRow, `${label}: the menu row`);
  await press(Key.Ok, { causes: listDialog.firstRow((t) => t === firstRow), timeout: 10000 });
  await listDialog.walkTo(listRow, `${label}: the list row`);
  await press(Key.Ok, { causes: overlayDialog.closed });
}

const readSetting = async (name) =>
  (await read({ value: `user.settings.${name}` }, { from: 'global' })).value;

/** In Home's open menu: back from a list, onto the menu, whose first row no list shows. */
const backToMenu = () =>
  press(Key.Back, {
    causes: listDialog.firstRow((t) => typeof t === 'string' && t.startsWith('Row Layout (')),
  });

it("Home's gear lists Home's settings with their values, then All settings; Favorites lists Row Layout", async () => {
  await home.arrive({ session, locale: LOCALE, label: 'the Home menu' });
  await openHomeMenu('Home');
  expect(await listDialog.rows(), 'the Home tab menu, at the default settings').toEqual([
    'Row Layout (Full Width)',
    'Episode Images Next Up (Web client)',
    'Max Items per Row (32)',
    'Max Days Next Up (No limit)',
    'Rewatching Next Up (Disabled)',
    'All settings',
  ]);
  // Each row wears its glyph in the gutter, as the player's settings menu does
  const icons = await listDialog.icons(6);
  ['rowLayout_', 'episodeImages_', 'rowSize_', 'maxDays_', 'rewatching_', 'settings_menu_'].forEach(
    (glyph, i) => expect(icons[i], `row ${i}'s glyph`).toContain(glyph),
  );
  if (CAPTURE) await captureRawUI('homeMenu');
  await press(Key.Back, { causes: overlayDialog.closed });
  await see(overhang.onIcon('settingsIcon'), { timeout: 8000, label: 'back on the gear' });
  await press(Key.Down, { causes: home.content });

  await home.selectTab('favorites');
  await openHomeMenu('the Favorites tab');
  expect(await listDialog.rows(), 'the Favorites tab menu').toEqual([
    'Row Layout (Full Width)',
    'All settings',
  ]);
  if (CAPTURE) await captureRawUI('homeMenuFavorites');
});

it("Row Layout picked from Home's menu lays the rows out again in place and saves it", async () => {
  await home.arrive({ session, locale: LOCALE, label: 'Row Layout from the menu' });
  const list = await home.listId();
  const { translation: before } = await read({ translation: `${list}.translation` });
  expect(before, 'full width to begin with').toEqual([0, 126]);

  await openHomeMenu('Home');
  await pick('Row Layout: Original', 0, 'Original', 0);

  const { translation, focusXOffset } = await read({
    translation: `${list}.translation`,
    focusXOffset: `${list}.focusXOffset`,
  });
  expect(translation, 'the rows moved in from the edge, under the tabs').toEqual([96, 126]);
  expect(focusXOffset, 'and the focus offset follows').toEqual([]);
  expect(await readSetting('uiRowLayout'), 'saved as Settings saves it').toBe('original');
});

it("Max Days Next Up picked from Home's menu is saved and reloads Home's rows", async (testCtx) => {
  await home.arrive({ session, locale: LOCALE, label: 'Max Days from the menu' });
  const list = await home.listId();
  const markPath = `${list}.content.0.0.title`;
  const { firstTitle } = await read({ firstTitle: markPath });
  if (typeof firstTitle !== 'string') testCtx.skip("Home's first row has no item to mark");
  // A reload gives every cell a new item node, so a mark on this one says whether it happened
  await arrange(markPath, 'rta-old');

  await openHomeMenu('Home');
  await pick('Max Days Next Up: 30 days', 3, 'No limit', 3);

  expect(await readSetting('uiDetailsMaxDaysNextUp'), 'saved as an integer').toBe(30);
  // eslint-disable-next-line jellyrock-rta/wait-justified -- DYN: Home's list id is a run-time value (homeListId). The row's first item is replaced by the reload's appendChildren and holds until the next load, so a poll cannot miss it.
  const reloaded = fieldIs(markPath, (t) => typeof t === 'string' && t !== 'rta-old');
  await see(reloaded, { label: "Home's rows reloaded", timeout: 20000 });

  await openHomeMenu('Home again');
  expect((await listDialog.rows())[3], 'the menu names the new value').toBe(
    'Max Days Next Up (30 days)',
  );
});

/** In Home's open menu: open row `menuRow`'s list, wait for its first row, and return its rows. */
async function openList(label, menuRow, firstRow) {
  await listDialog.walkTo(menuRow, `${label}: the menu row`);
  await press(Key.Ok, { causes: listDialog.firstRow((t) => t === firstRow), timeout: 10000 });
  return listDialog.rows();
}

it("each of Home's lists offers its setting's choices, the one in force focused", async () => {
  await home.arrive({ session, locale: LOCALE, label: 'the Home lists' });
  await openHomeMenu('Home');

  expect(await openList('Row Layout', 0, 'Original'), 'Row Layout').toEqual([
    'Original',
    'Full Width',
  ]);
  if (CAPTURE) await captureRawUI('homeRowLayoutList');
  await backToMenu();

  expect(await openList('Episode Images', 1, 'Use Web Client Setting'), 'Episode Images').toEqual([
    'Use Web Client Setting',
    'Use Episode Image',
    'Use Show Image',
  ]);
  if (CAPTURE) await captureRawUI('homeEpisodeImagesList');
  await backToMenu();

  expect(await openList('Max Items per Row', 2, '8'), 'Max Items per Row').toEqual([
    '8',
    '16',
    '24',
    '32',
    '48',
    '64',
    '100',
  ]);
  expect((await listDialog.state()).focused, 'the default, 32, in focus').toBe(3);
  if (CAPTURE) await captureRawUI('homeRowSizeList');
  await backToMenu();

  expect(await openList('Max Days Next Up', 3, 'No limit'), 'Max Days Next Up').toEqual([
    'No limit',
    '7 days',
    '14 days',
    '30 days',
    '60 days',
    '90 days',
    '180 days',
    '365 days',
  ]);
  if (CAPTURE) await captureRawUI('homeMaxDaysList');
  await backToMenu();

  expect(await openList('Rewatching Next Up', 4, 'Disabled'), 'Rewatching Next Up').toEqual([
    'Disabled',
    'Enabled',
  ]);
});

it("Settings holds Home's settings in User Interface's Home group", async () => {
  await home.arrive({ session, locale: LOCALE, label: 'the Home group in Settings' });
  await settings.arrive();
  await settings.walkTo('User Interface');
  const { path: atTop } = await read({ path: '#path.text' });
  await press(Key.Right, {
    causes: settings.path((t) => typeof t === 'string' && t !== atTop),
  });
  await see(settings.menuHas('Home'), { label: 'the User Interface group' });
  await settings.walkTo('Home');
  const { path: inGroup } = await read({ path: '#path.text' });
  await press(Key.Right, {
    causes: settings.path((t) => typeof t === 'string' && t !== inGroup),
  });
  await see(settings.menuHas('Row Layout'), { label: 'the Home group' });
  if (CAPTURE) await captureRawUI('settingsHomeGroup');
  expect(await settings.titles(), 'the Home group').toEqual([
    'Episode Images Next Up',
    'Max Days Next Up',
    'Max Items per Row',
    'Rewatching Next Up',
    'Row Layout',
    "Use Web Client's Home Section Arrangement",
  ]);
});
