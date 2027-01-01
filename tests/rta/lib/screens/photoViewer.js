/**
 * The photo viewer (`PhotoDetails`), which a photo's View button and an album's Slideshow open
 * from the item details screen. A spec reaches it through `itemDetails`, so it has no
 * `arrive`. `PhotoDetails` publishes no `rtaReady`, and no field says the photo has drawn, so
 * it has no `settled`: a spec waits for the app's wait to end (`appWait.spinnerGone`).
 */
import { fieldIs, read } from '../verbs.js';

export const photoViewer = Object.freeze({
  /** The photo viewer is the active view. */
  shown: fieldIs('subtype()', (v) => v === 'PhotoDetails'),
  /** The photo on screen is the one of the item `id`. */
  photoIs: ({ Id }) => fieldIs('#photo.uri', (uri) => uri?.includes(`/Items/${Id}/Images/`)),
  /** The message over the photo, such as "Slideshow Paused". */
  says: (text) => fieldIs('#status.text', (shown) => shown === text),
  /** The ids of the photos it walks, in order. */
  async ids() {
    const { count } = await read({ count: 'itemsArray.count()' });
    const fields = Array.from({ length: count ?? 0 }, (_, i) => [`p${i}`, `itemsArray.${i}.Id`]);
    return Object.values(await read(Object.fromEntries(fields)));
  },
});
