/**
 * The picture at the top of a title's page. The page asks the server how big the picture is, and
 * measures the loaded image itself when no answer came. Both must draw the same size: Roku
 * reports a loaded image larger than its file below 1080p (`imagePixels.bs`).
 */
import { beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { failRequests } from '../lib/failRequests.js';
import { authenticate, getLibraries } from '../lib/jellyfin.js';
import { invalidateLaunch } from '../lib/launch.js';
import { home, itemDetails } from '../lib/screens/index.js';
import { see } from '../lib/verbs.js';

let session;
let libraries;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  libraries = await getLibraries(session);
});

/** Open the first `kind`'s page from Home, with `rules` on its requests, and read its picture. */
async function pictureWith(rules, label, kind = 'movie') {
  invalidateLaunch('each page must load its picture again');
  await home.arrive({
    session,
    locale: RTA_CONFIG.languages[0],
    label: `details-artwork ${label}`,
  });
  await failRequests(rules);
  await itemDetails.arrive({ kind, ctx: { libraries } });
  await see(itemDetails.pictureShown, { timeout: 15000, label: `${label}: the picture shown` });
  return itemDetails.picture();
}

it("a title's picture is the same size when the server says late, or never, how big it is", async () => {
  const told = await pictureWith([], 'size told');
  const late = await pictureWith([{ prefix: 'logoSize-', kind: 'slow', ms: 300 }], 'size late');
  const measured = await pictureWith([{ prefix: 'logoSize-', kind: 'timeout' }], 'size measured');
  for (const picture of [late, measured]) {
    expect(picture.uri, 'the same picture each time').toBe(told.uri);
    // The server rounds a smaller file's sides to whole pixels
    expect(Math.abs(picture.width - told.width), `${picture.width} wide`).toBeLessThanOrEqual(1);
    expect(Math.abs(picture.height - told.height), `${picture.height} tall`).toBeLessThanOrEqual(1);
  }
}, 240000);

// Below 1080p the loaded file alone cannot tell such an original from a larger one
it('a picture a little smaller than its space is not drawn larger when its size is late', async () => {
  const told = await pictureWith([], 'series, size told', 'series');
  expect(told.height, 'drawn at its own size, less than its space').toBeLessThan(336);
  const slow = [{ prefix: 'logoSize-', kind: 'slow', ms: 300 }];
  expect(await pictureWith(slow, 'series, size late', 'series')).toEqual(told);
}, 180000);
