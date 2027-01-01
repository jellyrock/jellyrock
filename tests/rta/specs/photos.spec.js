/**
 * An album's photos: the order Slideshow and Shuffle show them in, and the viewer's keys. The
 * order is compared with the server's, which is the order of the row on the album's page.
 *
 * Opening the viewer, and Back while it opens, are in in-screen-action-waits.spec.js.
 */
import { beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate, getJson, tokenHeader } from '../lib/jellyfin.js';
import { deepLink } from '../lib/launch.js';
import { home, itemDetails, photoViewer } from '../lib/screens/index.js';
import { Key, press, see } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];
// A shuffle of this many photos keeps their order once in 120 tries.
const MIN_PHOTOS = 5;
// A slide stays for 5 seconds (slideshowTimer), and the next photo then has to load.
const NEXT_SLIDE_MS = 12000;
const LONGER_THAN_A_SLIDE_MS = 7000;

let session;
let album;
let photos;

const itemsOf = async (query) =>
  (
    await getJson(
      `${session.serverUrl}/Items?userId=${session.userId}&recursive=true&sortBy=SortName&${query}`,
      tokenHeader(session.token),
    )
  ).Items;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  for (const found of await itemsOf('includeItemTypes=PhotoAlbum')) {
    photos = await itemsOf(`includeItemTypes=Photo&parentId=${found.Id}`);
    album = found;
    if (photos.length >= MIN_PHOTOS) return;
  }
  throw new Error(`photos setup: no album of ${MIN_PHOTOS} photos on ${RTA_CONFIG.server.url}`);
});

const ids = (items) => items.map(({ Id }) => Id);

/** Open the album's page and press `button`, which opens the viewer. */
async function start(button) {
  await home.arrive({ session, locale: LOCALE, label: 'photos' });
  await deepLink(album.Id, {
    causes: itemDetails.pageOf(album.Id),
    timeout: 30000,
    label: `the page of ${album.Name}`,
  });
  await itemDetails.settled({ label: `the page of ${album.Name}` });
  await itemDetails.focusButton(button);
  await press(Key.Ok, { causes: photoViewer.shown, timeout: 30000, label: 'the photo viewer' });
}

const slide = (index, label) =>
  see(photoViewer.photoIs(photos[index]), { timeout: NEXT_SLIDE_MS, label });

it("Slideshow shows an album in its page's order, and moves on by itself", async () => {
  await start('slideshowButton');
  await slide(0, 'the first photo');
  expect(await photoViewer.ids()).toEqual(ids(photos));
  await slide(1, 'the second photo, with no key pressed');
}, 90000);

it('Right and Left change the photo and the slideshow goes on, until Play pauses it', async () => {
  await start('slideshowButton');
  await slide(0, 'the first photo');
  const to = (key, index, label) =>
    press(key, { causes: photoViewer.photoIs(photos[index]), label });
  await to(Key.Right, 1, 'Right: the second photo');
  await slide(2, 'the third photo, with no key pressed');

  await press(Key.Play, { causes: photoViewer.says('Slideshow Paused'), label: 'paused' });
  await to(Key.Left, 1, 'Left while paused: the second photo');
  await see(photoViewer.photoIs(photos[1]), {
    for: LONGER_THAN_A_SLIDE_MS,
    label: 'the second photo staying, still paused',
  });

  await press(Key.Play, { causes: photoViewer.says('Slideshow Resumed'), label: 'resumed' });
  await slide(2, 'the third photo again, with no key pressed');
}, 120000);

it('Shuffle shows every photo of an album once, in another order', async () => {
  await start('shuffleButton');
  const order = await photoViewer.ids();
  expect([...order].sort(), 'each photo once').toEqual(ids(photos).sort());
  expect(order, 'another order').not.toEqual(ids(photos));
  await see(photoViewer.photoIs({ Id: order[0] }), { label: 'the first of that order' });
  await see(photoViewer.photoIs({ Id: order[1] }), {
    timeout: NEXT_SLIDE_MS,
    label: 'the second of that order, with no key pressed',
  });
}, 90000);
