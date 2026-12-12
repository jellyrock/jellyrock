/**
 * The item details screen. A spec arrives with `arrive({ kind, ctx })`, which navigates from
 * Home: `'movie'` to the hero's details, `'series'` to the first series' and `'song'` to a
 * song's (its music library must land on Albums, which the spec seeds). Readiness is the
 * screen's `itemDetails` entry in the readiness ledger (ADR 0068), read by `waitSettled()`
 * once the title is in. The image paint sleep stays in `nav.js`, for captures.
 */
import {
  activeScreenHasPageMenu,
  focusDetailButton,
  navAudioDetails,
  navMovieDetails,
  navSeriesDetails,
} from '../nav.js';
import { waitSettled } from '../steps.js';
import { fieldIs, focusIn, nonEmpty, see } from '../verbs.js';

const buttons = focusIn('#buttons');
const title = fieldIs('#videoTitle.text', nonEmpty);

const ARRIVALS = { movie: navMovieDetails, series: navSeriesDetails, song: navAudioDetails };

export const itemDetails = Object.freeze({
  buttons,
  title,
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
