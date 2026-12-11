/**
 * The Home screen. A spec arrives with `arrive()`: it seeds Home, hard-relaunches, confirms
 * the seed took effect and waits for Home. Readiness is read by `waitHome()`, which waits for
 * the Home view and its rows.
 */
import { seedHome, assertSeedTookEffect } from '../seed.js';
import { hardRelaunch } from '../driver.js';
import { openLibraryByType } from '../nav.js';
import { waitHome } from '../steps.js';
import { homeContent, Key } from '../verbs.js';

export const home = Object.freeze({
  async arrive({ session, locale, label, userSettings }) {
    const expectedServer = await seedHome(session, locale, { userSettings });
    await hardRelaunch(); // never plain relaunch: only hardRelaunch confirms the cold start
    await assertSeedTookEffect(expectedServer, label);
    await waitHome();
  },
  settled: () => waitHome(),
  content: homeContent(),
  /**
   * Walk to the library's Home tile and press Play on it: a quick play, which lists the library
   * first. Returns once the key is sent.
   */
  playLibrary: ({ collectionType, libraryId }) =>
    openLibraryByType(collectionType, libraryId, { key: Key.Play }),
});
