/**
 * What a Live TV program's tile needs to show its channel's logo, and the check that it has it.
 *
 * A program with no picture of its own shows the logo. The server leaves the logo's tag out of a
 * list unless the request asks for it, so a row whose request forgets shows gray tiles.
 */
import { expect } from 'vitest';

/** The tile fields `expectChannelLogos` reads. */
export const LOGO_FIELDS = Object.freeze([
  'title',
  'channelId',
  'primaryImageTag',
  'channelPrimaryImageTag',
]);

/**
 * Every tile with no picture of its own holds its channel's logo tag. `logos` is
 * `channelLogos()`'s answer. Throws when no tile is one the check can judge.
 */
export function expectChannelLogos(tiles, logos) {
  const judged = tiles.filter((tile) => !tile.primaryImageTag && logos.has(tile.channelId));
  expect(judged.length, 'programs with no picture, on a channel with a logo').toBeGreaterThan(0);
  for (const { title, channelId, channelPrimaryImageTag } of judged) {
    expect(channelPrimaryImageTag, `"${title}" has its channel's logo`).toBe(logos.get(channelId));
  }
}
