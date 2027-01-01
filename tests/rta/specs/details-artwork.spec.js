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

/** Open the first movie's page from Home, with `rules` on its requests, and read its picture. */
async function pictureWith(rules, label) {
  invalidateLaunch('each page must load its picture again');
  await home.arrive({
    session,
    locale: RTA_CONFIG.languages[0],
    label: `details-artwork ${label}`,
  });
  await failRequests(rules);
  await itemDetails.arrive({ kind: 'movie', ctx: { libraries } });
  await see(itemDetails.pictureShown, { timeout: 15000, label: `${label}: the picture shown` });
  return itemDetails.picture();
}

it("a title's picture is the same size when the server does not say how big it is", async () => {
  const told = await pictureWith([], 'size told');
  const measured = await pictureWith([{ prefix: 'logoSize-', kind: 'timeout' }], 'size measured');
  expect(measured.uri, 'the same picture both times').toBe(told.uri);
  expect(measured).toEqual(told);
}, 180000);
