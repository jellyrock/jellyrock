/**
 * The one image-readiness check every capture and menu wait uses (`lib/images.js`, asking
 * `JRScene.readImageReadiness()`):
 *
 *  - on Home it settles, and it counted images inside row cells, so the cell path is live;
 *  - it reports an image pointed at an address that never answers as pending on every read
 *    while it is held, and settles once a server image is let through.
 *
 *  - a backdrop component (`imageFader`, `presentationBackdrop`) is listed as `settling` while
 *    its image is held and until its fade ends, though the walk cannot see its image (it loads
 *    at opacity 0).
 *
 * List cells load their images straight from the server, so the cell rules are unit-tested in
 * `imageReadiness.spec.bs` instead.
 */
import { beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate, getLibraries, libraryIdFor } from '../lib/jellyfin.js';
import { arrange, withHeldImage } from '../lib/arrange.js';
import { readImageReadiness, waitImagesPainted } from '../lib/images.js';
import { liveLanding } from '../lib/seed.js';
import { home, itemDetails, libraryGrid } from '../lib/screens/index.js';
import { read } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];

let session;
let libraries;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  libraries = await getLibraries(session);
});

it('settles on Home, counting the images inside its row cells', async () => {
  await home.arrive({ session, locale: LOCALE, label: 'image-readiness' });
  const last = await waitImagesPainted('Home');
  const verified = last.countedInCells;
  if (!(verified > 0)) {
    throw new Error(
      `the check counted no image inside a row cell on Home: ${JSON.stringify(last)}`,
    );
  }
});

it('reports a held image as pending until it is let through', async () => {
  await home.arrive({ session, locale: LOCALE, label: 'image-readiness' });
  await waitImagesPainted('Home before the held image');

  await withHeldImage(
    async ({ id, release }) => {
      let held;
      const until = Date.now() + 5000;
      while (Date.now() < until) {
        const read = await readImageReadiness();
        held = read?.pending?.find((p) => p.id === id);
        if (held) break;
        await new Promise((r) => setTimeout(r, 250));
      }
      expect(held, 'the held poster listed as pending').toMatchObject({
        id,
        subtype: 'Poster',
        uriPath: '/held.png',
      });

      // Held for 3 s, every read still lists it: the check never settles past an image in flight.
      const holdUntil = Date.now() + 3000;
      let heldReads = 0;
      while (Date.now() < holdUntil) {
        await new Promise((r) => setTimeout(r, 250));
        const read = await readImageReadiness();
        expect(
          read?.pending?.some((p) => p.id === id),
          `the held poster still pending after ${heldReads} read(s)`,
        ).toBe(true);
        heldReads++;
      }
      expect(heldReads, 'reads taken while the image was held').toBeGreaterThan(0);

      await release();
      await waitImagesPainted('Home with the image let through');
    },
    { session },
  );
});

/**
 * Hold an image back from the backdrop `nodeId`, which `load(url)` points at it: the check
 * lists the backdrop as `settling` on every read while it is held, and once the image is let
 * through it settles only after the fade, so the backdrop reads fully opaque and loaded.
 */
async function expectSettlingWhileHeld(nodeId, load, label) {
  await withHeldImage(
    async ({ release }) => {
      let held;
      const until = Date.now() + 5000;
      while (Date.now() < until) {
        const first = await readImageReadiness();
        held = first?.pending?.find((p) => p.id === nodeId);
        if (held) break;
        await new Promise((r) => setTimeout(r, 250));
      }
      expect(held, `the held ${nodeId} listed as pending`).toMatchObject({
        id: nodeId,
        status: 'settling',
        uriPath: '/held.png',
      });

      const holdUntil = Date.now() + 3000;
      let heldReads = 0;
      while (Date.now() < holdUntil) {
        await new Promise((r) => setTimeout(r, 250));
        const again = await readImageReadiness();
        expect(
          again?.pending?.some((p) => p.id === nodeId),
          `the held ${nodeId} still pending after ${heldReads} read(s)`,
        ).toBe(true);
        heldReads++;
      }
      expect(heldReads, 'reads taken while the image was held').toBeGreaterThan(0);

      await release();
      await waitImagesPainted(label);
      const { opacity, loadStatus } = await read(
        {
          opacity: `#${nodeId}.#background.opacity`,
          loadStatus: `#${nodeId}.#background.loadStatus`,
        },
        { from: 'scene' },
      );
      expect(opacity, `${nodeId} opacity once the check settled`).toBe(1);
      expect(loadStatus, `${nodeId} load status once the check settled`).toBe('ready');
    },
    { session, load },
  );
}

it('reports the scene backdrop as settling while its image is held and fading in', async () => {
  await home.arrive({ session, locale: LOCALE, label: 'image-readiness backdrop' });
  await itemDetails.arrive({ kind: 'movie', ctx: { libraries } });
  await waitImagesPainted('item details before the held backdrop');
  await expectSettlingWhileHeld(
    'imageFader',
    (url) => arrange('#imageFader.uri', url, { from: 'scene' }),
    'item details with the backdrop let through',
  );
});

it('reports the presentation pane as settling while its image is held and fading in', async (testCtx) => {
  const moviesId = libraryIdFor(libraries, 'movies');
  if (!moviesId) testCtx.skip('server has no "movies" library');
  await home.arrive({
    session,
    locale: LOCALE,
    label: 'image-readiness presentation backdrop',
    userSettings: { uiShowBackdrop: 'enabled' },
    live: liveLanding(moviesId, 'movies', { layout: 'presentation' }),
  });
  await libraryGrid.arrive({ collectionType: 'movies', libraryId: moviesId });
  await waitImagesPainted('the Movies presentation grid before the held backdrop');
  await expectSettlingWhileHeld(
    'presentationBackdrop',
    (url) => arrange('#presentationBackdrop.uri', url, { from: 'scene' }),
    'the Movies presentation grid with the backdrop let through',
  );
});
