/**
 * RTA functional tests: each screen in the registry is reached and asserted
 * loaded against a real device. The nav steps' odc waits are the assertions:
 * a screen that fails to render makes the nav throw, failing the test.
 *
 * Run: `npm run test:rta` (build + deploy + run) or `npm run test:rta:fast`
 * (skip redeploy). Set RTA_CAPTURE=1 (or `npm run test:rta:capture`) to also
 * dump a raw UI screenshot per screen to out/rta-captures/ for GUI viewing.
 *
 * Requires a reachable device + .env (ROKU_IP / ROKU_PASSWORD), same as the
 * Rooibos device tests.
 */
import { beforeAll, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate, getHero, getLibraries, libraryIdFor } from '../lib/jellyfin.js';
import {
  seedHome,
  seedUserSelect,
  seedServerSelect,
  seedLibraryLanding,
  liveLanding,
  assertSeedTookEffect,
} from '../lib/seed.js';
import { hardRelaunch } from '../lib/driver.js';
import { invalidateLaunch, startFrom } from '../lib/launch.js';
import { assertOneScreenShowing } from '../lib/census.js';
import { firstUnmetRequirement, SCREENS, withScreenState } from '../screens.js';
import { captureRawUI } from '../capture.js';
import { imagesNotPaintedError, settleImages } from '../lib/images.js';
import { recordAssertion, recordImages } from '../../../scripts/run-record.js';

const CAPTURE = process.env.RTA_CAPTURE === '1';
// 'warn' records and prints a screen whose images did not settle. It does not
// switch to 'fail' yet.
const IMAGE_GATE = 'warn';
const LOCALE = RTA_CONFIG.languages[0]; // en_US

let session;
let ctx;
let libraries;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  // libraries FIRST: the hero's tile index is only a tile index when it is computed over
  // the one library the grid renders, so `getHero` needs that id (see findMovie).
  libraries = await getLibraries(session); // runtime collectionType -> id (no hardcoded GUIDs)
  const hero = await getHero(session, libraryIdFor(libraries, 'movies'));
  // Functional tests assert each screen LOADS; the hero movie exercises every nav
  // (incl. trickplay). The trickplay-specific film is a store-screenshot concern.
  // `session` + `libraries` ride along for asserts that check rendered content
  // against the server (assertGenreRowsOwnTheirItems), rather than only that it rendered.
  ctx = {
    heroIndex: hero.index,
    heroId: hero.id,
    seekSeconds: RTA_CONFIG.seekSeconds,
    session,
    libraries,
    // Makes the account of a `viewer` screen. The tests' user is the administrator where the
    // server has one.
    admin: session,
  };
});

// A plain loop rather than `it.each`: `it.each` passes only the case object, no
// TestContext, so a case cannot skip itself at runtime. That matters because whether
// a screen is testable depends on server content we only learn in beforeAll.
for (const screen of SCREENS) {
  // `testCtx` is Vitest's per-test context (for .skip); `ctx` remains the shared nav context.
  it(`screen "${screen.name}" loads`, async (testCtx) => {
    // A screen skips, visibly and with a reason, when the fixture cannot serve it: a
    // `view` screen whose library the server lacks (the demo server's libraries come and
    // go), or a `requires` gate the user or server does not grant (`subtitlePanel`'s
    // button exists only when this user may search subtitles, which the public demo's
    // user may not). Either is a statement about the fixture, not a regression, and
    // without the skip the nav would fail obscurely. Both come from
    // `firstUnmetRequirement`, which the screenshot capture calls too.
    const unmet = await firstUnmetRequirement(screen, ctx);
    if (unmet) {
      testCtx.skip(unmet.reason);
    }

    const changesFixture = screen.setup || screen.teardown || screen.viewer;
    if (changesFixture) invalidateLaunch('the screen changes the server fixture');
    // Server state the screen draws, put back even when the nav fails.
    await withScreenState(screen, ctx, async (at) => {
      const libraryId = screen.view && libraryIdFor(libraries, screen.view.collectionType);
      const view = screen.view?.landing;
      const landing = libraryId && view ? { libraryId, view } : null;
      const options = { columns: screen.view?.columns, titles: screen.view?.titles };
      try {
        if (screen.state === 'home') {
          await startFrom({
            key: 'home',
            seed: () => seedHome(at.session, LOCALE),
            expectedServer: at.session.serverUrl,
            live: landing ? liveLanding(libraryId, view, options) : {},
            label: screen.name,
          });
        } else {
          invalidateLaunch('the sign-in screen launches directly');
          let expectedServer;
          if (screen.state === 'userSelect')
            expectedServer = await seedUserSelect(at.session, LOCALE);
          else if (screen.state === 'serverSelect')
            expectedServer = await seedServerSelect(at.session, LOCALE);
          if (landing) await seedLibraryLanding(at.session, libraryId, view, options);
          await hardRelaunch({ reason: 'sign-in' });
          await assertSeedTookEffect(expectedServer, screen.name, { landing });
        }
        if (screen.nav) await screen.nav(at); // nav's waitFor gates assert "loaded"
        // Loaded is not enough: the screen it covers must also be gone. Every route suspends
        // with "show", so a view that skips JRScene's screen swap leaves it showing underneath.
        await assertOneScreenShowing(screen.name);
        if (screen.assert) {
          // Record how much the content assertion checked. Fixture churn can reduce that
          // count without breaking the invariant. See `assertionsPath` in run-record.js.
          const verified = await screen.assert(at);
          if (typeof verified === 'number') recordAssertion({ name: screen.name, verified });
        }
        // Whether the screen's images loaded. `pending` holds image paths: the record is
        // sealed in the nightly, and the run summary prints names and counts only.
        const images = await settleImages(screen.name);
        const { settled, ms, last } = images;
        recordImages({
          name: screen.name,
          settled,
          ms,
          counted: last?.counted,
          countedInCells: last?.countedInCells,
          pending: last?.pending,
        });
        if (IMAGE_GATE === 'fail' && !settled)
          throw await imagesNotPaintedError(screen.name, images);
        if (CAPTURE && screen.capture?.eligible) await captureRawUI(screen.name);
      } finally {
        if (changesFixture) invalidateLaunch('the screen changes the server fixture');
      }
    });
  });
}
