/**
 * The audio player screen. A spec arrives with `arrive()`: it seeds Home, hard-relaunches,
 * then casts the song to the app and waits for the player to open and play. `AudioPlayerView`
 * publishes no `rtaReady`, so readiness is the engine playing (`m.global.audioPlayer.state`).
 */
import { stopPlayback } from '../steps.js';
import { fieldIs, focusIn, Key, press, read, see } from '../verbs.js';
import { home } from './home.js';
import { cast, say } from './playback.js';

const open = fieldIs('subtype()', (v) => v === 'AudioPlayerView');
// A one-song queue that ends leaves the player for the song's details.
const ended = fieldIs('subtype()', (v) => v === 'ItemDetails');
const playing = fieldIs('audioPlayer.state', (v) => v === 'playing', { from: 'global' });
const paused = fieldIs('audioPlayer.state', (v) => v === 'paused', { from: 'global' });
const thumb = focusIn('#thumb');
const positionAtLeast = (seconds) =>
  fieldIs('audioPlayer.position', (v) => Number.isFinite(v) && v >= seconds, { from: 'global' });

/** Seconds in the scrub bar's `m:ss` or `h:mm:ss` text, `NaN` for anything else. */
export function toSeconds(text) {
  if (typeof text !== 'string' || !/^\d+(:\d{2}){1,2}$/.test(text)) return NaN;
  return text.split(':').reduce((total, part) => total * 60 + Number(part), 0);
}

export const audioPlayer = Object.freeze({
  open,
  ended,
  playing,
  paused,
  cast,
  say,
  thumb,
  positionAtLeast,
  toSeconds,
  async arrive({ session, locale, item, label }) {
    await home.arrive({ session, locale, label });
    await cast(item.Id);
    await see(open, { timeout: 30000, interval: 250, label: 'the audio player opened' });
    await see(playing, { timeout: 30000, interval: 250, label: `${item.Name} playing` });
  },
  settled: (opts) => see(playing, opts),
  content: () =>
    read(
      {
        id: 'audioPlayer.content.id',
        isFlac: 'audioPlayer.content.isFlac',
        isServerSeek: 'audioPlayer.content.isServerSeek',
      },
      { from: 'global' },
    ),
  async position() {
    return (await read({ position: 'audioPlayer.position' }, { from: 'global' })).position;
  },
  /**
   * Scrub forward by `steps` ten-second steps from the scrub bar the player gives focus on Up,
   * without committing. Returns the target the bar shows, in seconds.
   */
  async scrubForward(steps, lengthSeconds) {
    if (!Number.isInteger(steps) || steps < 1) {
      // eslint-disable-next-line no-restricted-syntax -- a fail-fast that names its cause: no key was sent
      throw new TypeError(
        `scrubForward(): steps must be a whole number of 1 or more, got ${String(steps)}`,
      );
    }
    await press(Key.Up, { causes: thumb, timeout: 5000, label: 'the scrub thumb has focus' });
    const { text } = await read({ text: '#seekTimestamp.text' });
    const start = toSeconds(text);
    // Every step landed, or the scrub reached the bar's end stop, which `processScrubAction()`
    // puts within 10 s of `lengthSeconds - 5`.
    const floor = Math.min(start + 10 * steps, lengthSeconds - 15);
    const shown = await press(Key.Right, {
      times: steps,
      causes: fieldIs('#seekTimestamp.text', (t) => toSeconds(t) >= floor),
      timeout: 5000,
      label: `the scrub moved ${steps} step(s)`,
    });
    return toSeconds(shown);
  },
  stop: () => stopPlayback(),
});
