/**
 * The item details screen. A spec arrives with `arrive({ kind, ctx })`, which navigates from
 * Home: `'movie'` to the hero's details, `'series'` to the first series' and `'song'` to a
 * song's (its music library must land on Albums, which the spec seeds). Readiness is the
 * screen's `itemDetails` entry in the readiness ledger (ADR 0068), read by `waitSettled()`
 * once the title is in. The image paint sleep stays in `nav.js`, for captures.
 */
import { odc } from 'roku-test-automation';
import {
  activeScreenHasPageMenu,
  focusDetailButton,
  focusDetailDescription,
  navAudioDetails,
  navCellSweepExtras,
  navMovieDetails,
  navSeriesDetails,
} from '../nav.js';
import { press as sendKey, readRowTiles, waitSettled } from '../steps.js';
import { fieldIs, focusIn, Key, nonEmpty, press, read, see } from '../verbs.js';
import { listDialog } from './listDialog.js';

const buttons = focusIn('#buttons');
const title = fieldIs('#videoTitle.text', nonEmpty);

const ARRIVALS = { movie: navMovieDetails, series: navSeriesDetails, song: navAudioDetails };

// Read up to this many buttons: more than the row ever holds, as the spec's old loop did.
const BUTTON_CAP = 12;

/** The ids of the details buttons on show, in order, in one batch. */
async function buttonIds() {
  const fields = Object.fromEntries(
    Array.from({ length: BUTTON_CAP }, (_, i) => [`b${i}`, `#buttons.${i}.id`]),
  );
  const found = await read(fields);
  const ids = [];
  for (const name of Object.keys(fields)) {
    if (found[name] === undefined) break;
    ids.push(found[name]);
  }
  return ids;
}

/**
 * Press the action `buttonId` and wait for `causes`: from the button row when the button is
 * on show, or from the More menu it overflowed into, whose row reads `menuText`.
 */
async function chooseAction(buttonId, menuText, { causes, timeout, label } = {}) {
  if ((await buttonIds()).includes(buttonId)) {
    await focusDetailButton(buttonId);
    return press(Key.Ok, { causes, timeout, label });
  }
  await focusDetailButton('moreButton');
  await press(Key.Ok, { causes: listDialog.open, timeout: 5000, label: 'the More menu focused' });
  const rows = await listDialog.rows();
  const row = rows.indexOf(menuText);
  if (row < 0) {
    // eslint-disable-next-line no-restricted-syntax -- a fail-fast that names its cause: the row is absent, not late
    throw new Error(
      `chooseAction(): no "${menuText}" row in the More menu (${JSON.stringify(rows)})`,
    );
  }
  await listDialog.focusRow(row, `the ${menuText} row`);
  return press(Key.Ok, { causes, timeout, label });
}

export const itemDetails = Object.freeze({
  buttons,
  title,
  /** The details screen is the active view. */
  shown: fieldIs('subtype()', (v) => v === 'ItemDetails'),
  /** The page of the item `id` is the active view, whichever page was before it. */
  pageOf: (id) => fieldIs('#extrasGrid.parentId', (shown) => shown === id),
  /** A channel's page, focus on its Watch button. */
  channelPage: focusIn('#watchChannelButton'),
  /**
   * Down then OK with no wait, while the item is still loading: the case proves keys sent then
   * do no harm, so nothing they could cause is waited on.
   */
  async keysWhileLoading() {
    await sendKey(Key.Down);
    await sendKey(Key.Ok);
  },
  async arrive({ kind, ctx }) {
    const nav = ARRIVALS[kind];
    if (!nav) {
      // eslint-disable-next-line no-restricted-syntax -- a fail-fast that names its cause: no device call was made
      throw new TypeError(
        `itemDetails.arrive(): kind must be 'movie', 'series' or 'song', got ${String(kind)}`,
      );
    }
    return nav(ctx);
  },
  focusButton: (buttonId) => focusDetailButton(buttonId),
  /**
   * From Home, open the hero movie's details, sweep its extras rows and report the sweep, then
   * Back to the movies grid. Ends on the grid, not on Home.
   */
  sweepMovieExtras: ({ ctx }) => navCellSweepExtras(ctx),
  buttonIds,
  chooseAction,
  /** Walk focus up to the item description, past the track menus when the item has any. */
  focusDescription: () => focusDetailDescription(),
  /** The item's overview text, read once. */
  async overview() {
    return (await read({ text: '#itemDescription.text' }, { from: 'scene' })).text;
  },
  /**
   * Replace the overview text with `text`. A raw write: no item on the fixture has an overview
   * long enough to scroll, and the value lives in app memory only, so the next relaunch resets it.
   */
  async setOverview(text) {
    return odc.setValue({ base: 'scene', keyPath: '#itemDescription.text', value: text });
  },
  /**
   * The item's type, id and title, in one batch. `ItemDetails` sets `#extrasGrid.type` from
   * `item.type`, which tells a Series from a Movie.
   */
  identity: () =>
    read({ type: '#extrasGrid.type', id: '#extrasGrid.parentId', title: '#videoTitle.text' }),
  /** The picture at the top of the page is drawn. */
  pictureShown: fieldIs('#itemLogo.visible', (v) => v === true),
  /** The image the picture shows, and the size it is drawn at. */
  picture: () =>
    read({ uri: '#itemLogo.uri', width: '#itemLogo.width', height: '#itemLogo.height' }),
  /** The details screen has its rows, every row of the load at once. */
  hasRows: fieldIs('#extrasGrid.content.getChildCount()', (count) => count > 0),
  /** The ids of every row's tiles, by the row's title. */
  async rows() {
    const row = '#extrasGrid.content';
    const rows = await readRowTiles(row, ['title']);
    const ids = [];
    for (const i of rows.keys()) ids.push(await readRowTiles(`${row}.${i}`, ['id']));
    return Object.fromEntries(rows.map(({ title }, i) => [title, ids[i].map(({ id }) => id)]));
  },
  /** `fields` of each tile in the row at `rowIndex`, as one object per tile. */
  rowTiles: (rowIndex, fields) => readRowTiles(`#extrasGrid.content.${rowIndex}`, fields),
  /**
   * Wait for the Resume button, then read its text and position and the id of the version the page
   * opened on. The button says it is loading until it knows the position.
   */
  async resume(label) {
    const loaded = fieldIs('#resumeButton.isLoading', (v) => v === false);
    await see(loaded, { timeout: 15000, label: `${label}: the Resume button` });
    return read({
      text: '#resumeButton.text',
      positionTicks: '#resumeButton.playbackPositionTicks',
      versionId: 'selectedVideoStreamId',
    });
  },
  /** The favorite button's state: it changes only once the server has answered. */
  favorite: (predicate) => fieldIs('#favoriteButton.isButtonSelected', predicate),
  /** Whether the gear on this screen opens a page menu, asked of the app. */
  hasPageMenu: () => activeScreenHasPageMenu(),
  async settled({ after, label } = {}) {
    await see(title, { timeout: 20000 });
    return waitSettled({
      component: 'itemDetails',
      after,
      label: label ?? 'the item details settled',
    });
  },
});
