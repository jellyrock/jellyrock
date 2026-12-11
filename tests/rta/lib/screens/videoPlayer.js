/**
 * The video player screen. `PlayerHostView` is the routed screen; it mounts a `VideoPlayerView`
 * stamped with the item's id, which takes the remote once its content loads. There is no
 * `settled` yet: the player publishes `rtaReady` on the `VideoPlayerView` node, which
 * `waitSettled()` does not read, and no migrated spec has needed it.
 */
import { ecp, odc } from 'roku-test-automation';
import { diagnosedError, FAILURE_KINDS } from '../diagnostics.js';
import { PLAYING_STATES, readPlayer, sleep, stopPlayback, waitOsdUp } from '../steps.js';
import { withTimeout } from '../timeout.js';
import { fieldFrom, fieldIs, focusOn, read } from '../verbs.js';
import { cast } from './playback.js';

const queueCall = async (funcName) =>
  (await odc.callFunc({ base: 'global', keyPath: 'queueManager', funcName })).value;
const queueCount = () => queueCall('getCount');
const queuePosition = () => queueCall('getPosition');

const transport = (itemId, command, options) =>
  odc.callFunc(
    { keyPath: `#${itemId}`, funcName: 'handleTransport', funcParams: [{ command }] },
    options,
  );

const CLOSE_WINDOW_MS = 15000;
const CLOSE_POLL_MS = 500;
const STOP_TIMEOUT_MS = 10000;

async function observeClose(itemId, remainingMs) {
  const media = await withTimeout(
    ecp.getMediaPlayer(),
    remainingMs(),
    'ECP media player read timed out',
  ).catch(() => null);
  if (!media?.error && (media?.state === 'none' || media?.state === 'close')) return 'closed';

  // ECP can lag behind removal of the item-scoped node. Only an explicit miss proves removal.
  const timeout = remainingMs();
  const node =
    timeout > 0
      ? await withTimeout(
          odc.getValue({ base: 'scene', keyPath: `#${itemId}.state` }, { timeout }),
          timeout,
          'ODC item player read timed out',
        ).catch(() => null)
      : null;
  if (node?.found === false) return 'closed';
  if (node?.found !== true || typeof node.value !== 'string' || !node.value) {
    return 'unknown (item player read unavailable)';
  }
  if (!media || media.error || !PLAYING_STATES.includes(media.state)) {
    return 'unknown (media player state unavailable or indeterminate)';
  }
  return 'running';
}

/** Close the player after Back so the app can report playback stopped to the server. */
async function closeAfterBack(itemId) {
  const start = Date.now();
  let deadline = start + CLOSE_WINDOW_MS;
  const remainingMs = () => deadline - Date.now();
  let observed;
  let stopAttempted = false;
  while (remainingMs() > 0) {
    observed = await observeClose(itemId, remainingMs);
    if (observed === 'closed') return;
    if (observed === 'running' && !stopAttempted && remainingMs() > 0) {
      stopAttempted = true;
      console.warn('[STRESS] Back did not close the player; closing it by call');
      await withTimeout(
        transport(itemId, 'stop', { timeout: STOP_TIMEOUT_MS }),
        STOP_TIMEOUT_MS,
        'Stop call timed out',
      ).catch((err) => console.warn(`[STRESS] stop call failed: ${err}`));
      deadline = Date.now() + CLOSE_WINDOW_MS;
      continue;
    }
    const delay = Math.min(CLOSE_POLL_MS, remainingMs());
    if (delay > 0) await sleep(delay);
  }
  throw await diagnosedError(
    `SyncPlay stress teardown: could not confirm closure for item ${itemId} after Back ` +
      `(Stop ${stopAttempted ? 'attempted' : 'not attempted'}; last observation: ${observed})`,
    {
      kind: FAILURE_KINDS.WAIT_FOR_TIMEOUT,
      label: 'SyncPlay stress player closure',
      waitedMs: Date.now() - start,
      observed: { stopAttempted, lastPlayerObservation: observed },
    },
  );
}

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
  transport,
  closeAfterBack,
  stop: () => stopPlayback(),
});
