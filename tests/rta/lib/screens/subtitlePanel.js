/**
 * The subtitle panel (`SubtitlePanel`) inside the item details screen. A spec arrives through
 * `arrive(ctx)`, the registry's walk (`navSubtitlePanel` in `nav.js`), which waits for the
 * panel to show. It publishes no `rtaReady`, so it has no `settled`, and a spec waits on the
 * status line.
 */
import { navSubtitlePanel } from '../nav.js';
import { fieldIs, focusId, read } from '../verbs.js';

export const subtitlePanel = Object.freeze({
  /** From Home: to a movie's details, then open the panel. */
  arrive: (ctx) => navSubtitlePanel(ctx),
  /** The status line under the search controls reads `text`. */
  status: (text) => fieldIs('#statusLabel.text', (v) => v === text),
  /** Focus is on the Search button. */
  searchButton: focusId('searchButton', { label: 'focus on the Search button' }),
  /** Whether the status line and the result rows show, in one batch. */
  async lines() {
    const { statusShown, resultsShown } = await read({
      statusShown: '#statusLabel.visible',
      resultsShown: '#resultsList.visible',
    });
    return { statusShown, resultsShown };
  },
});
