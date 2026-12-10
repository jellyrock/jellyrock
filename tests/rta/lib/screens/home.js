/**
 * The Home screen. A spec arrives with `arrive()`: it seeds Home, hard-relaunches, confirms
 * the seed took effect and waits for Home. Readiness is read by `waitHome()`, which waits for
 * the Home view and its rows.
 */
import { seedHome, assertSeedTookEffect } from '../seed.js';
import { hardRelaunch } from '../driver.js';
import { waitHome } from '../steps.js';
import { homeContent } from '../verbs.js';

export const home = Object.freeze({
  async arrive({ session, locale, label }) {
    const expectedServer = await seedHome(session, locale);
    await hardRelaunch(); // never plain relaunch: only hardRelaunch confirms the cold start
    await assertSeedTookEffect(expectedServer, label);
    await waitHome();
  },
  settled: () => waitHome(),
  content: homeContent(),
});
