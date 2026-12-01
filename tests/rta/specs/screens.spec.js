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
  assertSeedTookEffect,
} from '../lib/seed.js';
import { hardRelaunch } from '../lib/driver.js';
import { assertOneScreenShowing } from '../lib/steps.js';
import { firstUnmetRequirement, SCREENS } from '../screens.js';
import { captureRawUI } from '../capture.js';
import { recordAssertion } from '../../../scripts/run-record.js';

const CAPTURE = process.env.RTA_CAPTURE === '1';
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

    // Server state the screen draws, put back in the `finally` even when the nav fails.
    try {
      if (screen.setup) await screen.setup(ctx);
      let expectedServer;
      if (screen.state === 'home') expectedServer = await seedHome(session, LOCALE);
      else if (screen.state === 'userSelect')
        expectedServer = await seedUserSelect(session, LOCALE);
      else if (screen.state === 'serverSelect')
        expectedServer = await seedServerSelect(session, LOCALE);
      // Deterministic landing view for library-dependent screens (resolve id at runtime).
      let landing = null;
      if (screen.view) {
        landing = await seedLibraryLanding(
          session,
          libraryIdFor(libraries, screen.view.collectionType),
          screen.view.landing,
          { columns: screen.view.columns, titles: screen.view.titles },
        );
      }
      // hardRelaunch, not relaunch: the app reads the seed only on a cold start, and
      // hardRelaunch confirms the exit before launching. assertSeedTookEffect proves it,
      // the landing view included.
      await hardRelaunch();
      await assertSeedTookEffect(expectedServer, screen.name, { landing });
      if (screen.nav) await screen.nav(ctx); // nav's waitFor gates assert "loaded"
      // Loaded is not enough: the screen it covers must also be gone. Every route suspends
      // with "show", so a view that skips JRScene's screen swap leaves it showing underneath.
      await assertOneScreenShowing(screen.name);
      if (screen.assert) {
        // A content assertion that returns a NUMBER is reporting how much it actually
        // checked; record it. Green says the invariant held, not that it held over
        // anything: an assertion whose fixture has quietly stopped supplying data
        // passes as loudly as ever right up until the run it fails. Recorded, never
        // asserted on: a floor here would redden runs over fixture churn, which is the
        // false-red this phase exists to remove. See `assertionsPath` in run-record.js.
        const verified = await screen.assert(ctx);
        if (typeof verified === 'number') recordAssertion({ name: screen.name, verified });
      }
      if (CAPTURE && screen.capture?.eligible) await captureRawUI(screen.name);
    } finally {
      if (screen.teardown) await screen.teardown(ctx);
    }
  });
}
