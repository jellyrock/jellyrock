/**
 * The video player screen. `PlayerHostView` is the routed screen; it mounts a `VideoPlayerView`
 * stamped with the item's id, which takes the remote once its content loads. There is no
 * `settled` yet: the player publishes `rtaReady` on the `VideoPlayerView` node, which
 * `waitSettled()` does not read, and no migrated spec has needed it.
 */
import { ecp, odc } from 'roku-test-automation';
import { diagnosedError, FAILURE_KINDS } from '../diagnostics.js';
import { isGearMenuFirstRow, openOsdGearMenu, walkToOsdButton } from '../nav.js';
import {
  getVal,
  getVals,
  openTrickPlayBar,
  PLAYING_STATES,
  press,
  readPlayer,
  sleep,
  stopPlayback,
  waitMediaPlaying,
  waitOsdUp,
} from '../steps.js';
import { withTimeout } from '../timeout.js';
import { fieldFrom, fieldIs, focusOn, Key, read } from '../verbs.js';
import { listDialog } from './listDialog.js';
import { cast } from './playback.js';

const queueCall = async (funcName, options) =>
  (await odc.callFunc({ base: 'global', keyPath: 'queueManager', funcName }, options)).value;
const queueCount = () => queueCall('getCount');
const queuePosition = () => queueCall('getPosition');
const queueRepeatMode = (options) => queueCall('getRepeatMode', options);

async function repeatKeyAfterGap(key, gapMs) {
  await sleep(gapMs);
  await press(key);
}

async function submitScrub({ repeatAfterMs } = {}) {
  await press(Key.Ok);
  const sentAt = Date.now();
  if (repeatAfterMs !== undefined) await repeatKeyAfterGap(Key.Ok, repeatAfterMs);
  return sentAt;
}

async function replayTwice(gapMs) {
  await press(Key.Replay);
  await repeatKeyAfterGap(Key.Replay, gapMs);
}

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

/**
 * Close the player after Back so the app can report playback stopped to the server.
 * A `voice transport stop` line in the device console shows that the call, not Back, closed the
 * player.
 */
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

/** Seconds behind live in the OSD's readout (`-1:02:03`, `-00:12`), 0 at LIVE, else undefined. */
function readoutSeconds({ readout, liveEnabled }) {
  if (readout === 'LIVE' && liveEnabled === false) return 0;
  if (typeof readout !== 'string' || !/^-(\d+:)+\d+$/.test(readout) || liveEnabled !== true)
    return undefined;
  return readout
    .slice(1)
    .split(':')
    .reduce((total, part) => total * 60 + Number(part), 0);
}

/**
 * How far behind live the OSD says the viewer is. **LIVE** is grayed out exactly at live, so a
 * readout and a button that disagree are read as no answer.
 */
const behindLive = (itemId, predicate) =>
  fieldFrom(
    '#osd.#videoRemainingTime.text',
    (s) => s !== undefined && predicate(s),
    async () =>
      readoutSeconds(
        await read(
          {
            readout: `#${itemId}.#osd.#videoRemainingTime.text`,
            liveEnabled: `#${itemId}.#osd.#goToLive.isEnabled`,
          },
          { from: 'scene' },
        ),
      ),
  );

/**
 * The time the scrub bar points at, in seconds. Roku's bar keeps it in its own label, the one
 * the app reads (`TRICKPLAYBAR_POSITION_LABEL_INDEX` in `VideoPlayerView.bs`).
 */
async function scrubSeconds(itemId) {
  const { time } = await read({ time: `#${itemId}.trickPlayBar.8.text` }, { from: 'scene' });
  // eslint-disable-next-line no-restricted-syntax -- a fail-fast that names its cause
  if (!/^(\d+:)+\d+$/.test(time ?? '')) throw new Error(`the scrub bar shows no time: ${time}`);
  return time.split(':').reduce((total, part) => total * 60 + Number(part), 0);
}

/** Whether the OSD has the button `buttonId`: it drops a button it has nothing to show. */
const hasOsdButton = async (buttonId) => (await getVal(`#${buttonId}.id`)) === buttonId;

export const videoPlayer = Object.freeze({
  open: fieldIs('subtype()', (v) => v === 'PlayerHostView'),
  focused: focusOn('VideoPlayerView'),
  cast,
  playing: (itemId) => fieldFrom('state', (value) => value === 'playing', readPlayer(itemId)),
  paused: (itemId) => fieldFrom('state', (value) => value === 'paused', readPlayer(itemId)),
  buffering: (itemId) => fieldFrom('state', (value) => value === 'buffering', readPlayer(itemId)),
  /** The item played to its end and nothing has replaced it yet. */
  finished: (itemId) => fieldFrom('state', (value) => value === 'finished', readPlayer(itemId)),
  positionIs: (itemId, predicate) => fieldFrom('position', predicate, readPlayer(itemId)),
  osdIs: (itemId, visible) =>
    fieldFrom('#osd.visible', (value) => value === visible, readPlayer(itemId)),
  /** On a live channel, the seconds behind live the OSD shows. */
  behindLive,
  /** On a live channel, the OSD says LIVE and its LIVE button is grayed out. */
  atLive: (itemId) => behindLive(itemId, (seconds) => seconds === 0),
  scrubIs: (itemId, visible) =>
    fieldFrom('trickPlayBar.visible', (value) => value === visible, readPlayer(itemId)),
  videoIdIs: (itemId, predicate) => fieldFrom('videoId', predicate, readPlayer(itemId)),
  /** The version playing, by its media source id. */
  sourceIs: (itemId, predicate) => fieldFrom('mediaSourceId', predicate, readPlayer(itemId)),
  /** The address of the stream playing. */
  contentUrlIs: (itemId, predicate) =>
    fieldFrom('content.url', (url) => predicate(url ?? ''), readPlayer(itemId)),
  /** The reload a pick starts has its stream: the player no longer waits for the server's answer. */
  reloaded: (itemId) =>
    fieldFrom('isReloading', (reloading) => reloading === false, readPlayer(itemId)),
  /** The address of the subtitle the app chose, '' with none. */
  subtitleUrlIs: (itemId, predicate) =>
    fieldFrom('subtitleTrack', (url) => predicate(url ?? ''), readPlayer(itemId)),
  /** The address of the subtitle track the Roku itself is playing. */
  rokuSubtitleIs: (itemId, predicate) =>
    fieldFrom('currentSubtitleTrack', (url) => predicate(url ?? ''), readPlayer(itemId)),
  /** The first line of a subtitle the app draws itself (`CaptionRenderer`). */
  drawnSubtitle: (predicate) => fieldIs('#captionGroup.1.0.text', predicate, { from: 'scene' }),
  drawnSubtitleFont: () => getVal('#captionGroup.1.0.font.uri'),
  /** Whether the app may draw subtitles over the video now. */
  subtitlesDrawn: (drawn) =>
    fieldIs('#captionGroup.visible', (visible) => visible === drawn, { from: 'scene' }),
  playSessionIs: (itemId, predicate) => fieldFrom('PlaySessionId', predicate, readPlayer(itemId)),
  nextEpisodeShowing: (itemId) =>
    fieldFrom('#nextEpisodeNotification.state', (value) => value === 'showing', readPlayer(itemId)),
  /** The button that skips a marked part is up. */
  skipShowing: (itemId) =>
    fieldFrom('#segmentNotification.state', (value) => value === 'showing', readPlayer(itemId)),
  read: (itemId, fields) =>
    read(
      Object.fromEntries(
        Object.entries(fields).map(([name, path]) => [name, `#${itemId}.${path}`]),
      ),
      { from: 'scene' },
    ),
  gearSelected: () => getVal('#showPlaybackSettings.isButtonSelected'),
  previousEnabled: () => getVal('#itemBack.isEnabled'),
  hasOsdButton,
  /**
   * Walk the OSD footer to `buttonId`, without pressing it. The OSD drops buttons it has
   * nothing to show, so a missing target is checked first: otherwise "this item has one audio
   * track" arrives as an unexplained focus timeout.
   */
  async focusOsdButton(buttonId) {
    if (!(await hasOsdButton(buttonId))) {
      // eslint-disable-next-line no-restricted-syntax -- a fail-fast that names its cause
      throw new Error(
        `OSD has no #${buttonId}: the item this spec plays no longer has enough streams or sources for it`,
      );
    }
    await walkToOsdButton(buttonId, `osd button ${buttonId} focused`);
  },
  gearMenu: listDialog.firstRow(isGearMenuFirstRow),
  openOsd: (itemId, label) => waitOsdUp(label, { itemId }),
  async openGear(itemId, label) {
    await waitOsdUp(label, { itemId });
    await openOsdGearMenu();
    const rows = await getVal('#optionList.content.getChildCount()');
    const titles = await getVals(
      Array.from({ length: rows }, (_, i) => `#optionList.content.${i}.title`),
    );
    return { rows, titles };
  },
  /** Step the scrub bar three times, ahead or, with `Key.Left`, back. */
  openScrub: (itemId, key) => openTrickPlayBar(itemId, key),
  scrubSeconds,
  osdLogoIs: (itemId, status) =>
    fieldFrom('#osd.#videoLogo.loadStatus', (v) => v === status, readPlayer(itemId)),
  itemField: (itemId, keyPath) => readPlayer(itemId)(keyPath),
  mediaPlaying: waitMediaPlaying,
  submitScrub,
  replayTwice,
  togglePlayback: () => press(Key.Play),
  replay: () => press(Key.Replay),
  queueCount,
  queuePosition,
  queueRepeatMode,
  queueCountIs: (predicate) => fieldFrom('getCount()', predicate, queueCount),
  queuePositionIs: (predicate) => fieldFrom('getPosition()', predicate, queuePosition),
  transport,
  closeAfterBack,
  stop: () => stopPlayback(),
});
