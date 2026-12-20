/**
 * The one image-readiness check every capture and menu wait uses (`lib/images.js`, asking
 * `JRScene.readImageReadiness()`):
 *
 *  - on Home it settles, and it counted images inside row cells, so the cell path is live;
 *  - it reports an image the dev machine holds back as pending, refuses to settle while it is
 *    held, and settles once it is let through.
 *
 * Only a plain Poster can be held: list cells load their images straight from the server, so
 * the cell rules are unit-tested in `imageReadiness.spec.bs` instead.
 */
import { beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate } from '../lib/jellyfin.js';
import { withHeldImage } from '../lib/arrange.js';
import { readImageReadiness, waitImagesPainted } from '../lib/images.js';
import { home } from '../lib/screens/index.js';

const LOCALE = RTA_CONFIG.languages[0];

let session;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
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

  await withHeldImage(async ({ id, release }) => {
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

    await expect(waitImagesPainted('Home with the image held', { timeout: 3000 })).rejects.toThrow(
      /images painted/,
    );

    release();
    await waitImagesPainted('Home with the image let through');
  });
});
