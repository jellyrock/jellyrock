/**
 * The video player screen. `PlayerHostView` is the routed screen; it mounts a `VideoPlayerView`
 * stamped with the item's id, which takes the remote once its content loads. There is no
 * `settled` yet: the player publishes `rtaReady` on the `VideoPlayerView` node, which
 * `waitSettled()` does not read, and no migrated spec has needed it.
 */
import { odc } from 'roku-test-automation';
import { readPlayer, stopPlayback, waitOsdUp } from '../steps.js';
import { fieldFrom, fieldIs, focusOn, read } from '../verbs.js';
import { cast } from './playback.js';

const queueCall = async (funcName) =>
  (await odc.callFunc({ base: 'global', keyPath: 'queueManager', funcName })).value;
const queueCount = () => queueCall('getCount');
const queuePosition = () => queueCall('getPosition');

export const videoPlayer = Object.freeze({
  open: fieldIs('subtype()', (v) => v === 'PlayerHostView'),
  focused: focusOn('VideoPlayerView'),
  cast,
  playing: (itemId) => fieldFrom('state', (value) => value === 'playing', readPlayer(itemId)),
  paused: (itemId) => fieldFrom('state', (value) => value === 'paused', readPlayer(itemId)),
  positionIs: (itemId, predicate) => fieldFrom('position', predicate, readPlayer(itemId)),
  videoIdIs: (itemId, predicate) => fieldFrom('videoId', predicate, readPlayer(itemId)),
  playSessionIs: (itemId, predicate) => fieldFrom('PlaySessionId', predicate, readPlayer(itemId)),
  nextEpisodeShowing: (itemId) =>
    fieldFrom('#nextEpisodeNotification.state', (value) => value === 'showing', readPlayer(itemId)),
  read: (itemId, fields) =>
    read(
      Object.fromEntries(
        Object.entries(fields).map(([name, path]) => [name, `#${itemId}.${path}`]),
      ),
      { from: 'scene' },
    ),
  openOsd: (itemId, label) => waitOsdUp(label, { itemId }),
  queueCount,
  queuePosition,
  queueCountIs: (predicate) => fieldFrom('getCount()', predicate, queueCount),
  queuePositionIs: (predicate) => fieldFrom('getPosition()', predicate, queuePosition),
  transport: (itemId, command) =>
    odc.callFunc({ keyPath: `#${itemId}`, funcName: 'handleTransport', funcParams: [{ command }] }),
  stop: () => stopPlayback(),
});
