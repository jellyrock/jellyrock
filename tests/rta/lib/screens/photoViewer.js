/**
 * The photo viewer (`PhotoDetails`), which a photo's View button and an album's Slideshow open
 * from the item details screen. A spec reaches it through `itemDetails`, so it has no
 * `arrive`. `PhotoDetails` publishes no `rtaReady`, and no field says the photo has drawn, so
 * it has no `settled`: a spec waits for the app's wait to end (`appWait.spinnerGone`).
 */
import { fieldIs } from '../verbs.js';

export const photoViewer = Object.freeze({
  /** The photo viewer is the active view. */
  shown: fieldIs('subtype()', (v) => v === 'PhotoDetails'),
});
