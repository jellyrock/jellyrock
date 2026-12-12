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
  navAudioDetails,
  navMovieDetails,
  navSeriesDetails,
} from '../nav.js';
import { press as sendKey, waitFocused, waitSettled, walkFocusInto } from '../steps.js';
import { fieldIs, focusIn, Key, nonEmpty, read, see } from '../verbs.js';

const buttons = focusIn('#buttons');
const title = fieldIs('#videoTitle.text', nonEmpty);

const ARRIVALS = { movie: navMovieDetails, series: navSeriesDetails, song: navAudioDetails };

export const itemDetails = Object.freeze({
  buttons,
  title,
  /** The details screen is the active view. */
  shown: fieldIs('subtype()', (v) => v === 'ItemDetails'),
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
   * Walk focus up to the item description. Up from the button group targets an interactive
   * track dropdown if there is one and falls through to the description if there is not, so the
   * rung count depends on the fixture's tracks. It presses until focus arrives, and 8 s budgets
   * a tick per rung (see `walkFocusInto`).
   */
  focusDescription: () =>
    waitFocused((f) => f.node?.id === 'itemDescription', {
      label: 'item description focused',
      timeout: 8000,
      interval: 500,
      action: walkFocusInto(Key.Up, '#itemDescription'),
    }),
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
