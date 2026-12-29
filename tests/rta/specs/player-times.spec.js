/**
 * The player's times are the current ones: the time played is the position the player is at, and
 * the time left is what remains from there. Drawn from the position before, as they once were,
 * each was half a second late, so they were wrong on every other position.
 *
 * The player reports a position each half second, and each one is read with its times in one
 * request, so times that lag are wrong in about half of the reads.
 */
import { afterEach, beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate, getHero, getLibraries, libraryIdFor } from '../lib/jellyfin.js';
import { home, videoPlayer } from '../lib/screens/index.js';
import { see } from '../lib/verbs.js';

const POSITIONS = 8;
// A number read off the Roku is rounded, so a time a hair under a whole second reads as that second
const ROUNDING = 0.01;

let session;
let heroId;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  heroId = (await getHero(session, libraryIdFor(await getLibraries(session), 'movies'))).id;
});

afterEach(() => videoPlayer.stop());

/** Seconds as the player writes them: `01:02`, or `1:01:02` from an hour up. */
function timestamp(seconds) {
  const whole = Math.trunc(seconds);
  const two = (n) => String(n).padStart(2, '0');
  const hours = Math.floor(whole / 3600);
  const rest = `${two(Math.floor((whole % 3600) / 60))}:${two(whole % 60)}`;
  return hours > 0 ? `${hours}:${rest}` : rest;
}

it('the player shows the time played and the time left at the position it is at', async () => {
  await home.arrive({ session, locale: RTA_CONFIG.languages[0], label: 'player-times' });
  await videoPlayer.cast(heroId);
  await see(videoPlayer.playing(heroId), { timeout: 90000, label: 'the film playing' });

  let last = 0;
  for (let n = 0; n < POSITIONS; n++) {
    const from = last;
    await see(
      videoPlayer.positionIs(heroId, (p) => p > from),
      { interval: 100, label: 'the film moved on' },
    );
    const { position, left, playedText, leftText } = await videoPlayer.read(heroId, {
      position: 'position',
      left: '#osd.remainingPositionTime',
      playedText: '#osd.#videoPositionTime.text',
      leftText: '#osd.#videoRemainingTime.text',
    });
    expect(
      [position, position + ROUNDING].map(timestamp),
      `the time played at ${position}`,
    ).toContain(playedText);
    expect(
      [left, left - ROUNDING].map((seconds) => `-${timestamp(seconds)}`),
      `the time left at ${position}, of ${left} seconds`,
    ).toContain(leftText);
    last = position;
  }
});
