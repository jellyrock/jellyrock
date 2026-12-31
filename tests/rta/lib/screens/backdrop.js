/**
 * The scene's backdrop image, `#imageFader`, which every screen writes through. It is not a
 * routed screen, so it has no `arrive` and no `settled`.
 */
import { fieldIs, nonEmpty, read } from '../verbs.js';

export const backdrop = Object.freeze({
  /** The backdrop shows an image. */
  shown: fieldIs('#imageFader.uri', nonEmpty, { from: 'scene' }),
  /** The backdrop is cleared. */
  cleared: fieldIs('#imageFader.uri', (u) => u === '', { from: 'scene' }),
  /** The backdrop shows the backdrop image of the item `itemId`. */
  of: (itemId) =>
    fieldIs('#imageFader.uri', (u) => u?.includes(`/Items/${itemId}/Images/Backdrop`), {
      from: 'scene',
    }),
  /** The backdrop's image address, read once. */
  async uri() {
    return (await read({ uri: '#imageFader.uri' }, { from: 'scene' })).uri;
  },
});
