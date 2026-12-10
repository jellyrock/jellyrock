/**
 * The video player screen. `PlayerHostView` is the routed screen; it mounts a `VideoPlayerView`
 * stamped with the item's id, which takes the remote once its content loads. There is no
 * `settled` yet: the player publishes `rtaReady` on the `VideoPlayerView` node, which
 * `waitSettled()` does not read, and no migrated spec has needed it.
 */
import { stopPlayback } from '../steps.js';
import { fieldIs, focusOn } from '../verbs.js';

export const videoPlayer = Object.freeze({
  open: fieldIs('subtype()', (v) => v === 'PlayerHostView'),
  focused: focusOn('VideoPlayerView'),
  stop: () => stopPlayback(),
});
