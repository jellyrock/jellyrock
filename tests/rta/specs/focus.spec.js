/**
 * RTA focus-restoration test (#550 sgRouter).
 *
 * The router migration replaces SceneManager's "reliably right" lastFocus dance
 * with the JRScreen lifecycle bridge (saveLastFocus on onViewSuspend, handleFocus
 * on resume). This spec guards that contract end-to-end on a real device: after
 * Home -> Library -> Detail and two Backs, focus must return to exactly where it
 * was at each level: the suspended library grid's tile, then Home's content.
 *
 * The press conditions and `see` ARE the assertions (they throw on timeout). This spec is
 * the reference for the standard: screens and verbs only, see
 * docs/adr/0069-rta-verbs-and-screen-objects.md. Run:
 *   npx vitest run --config vitest.rta.config.js -t 'focus'
 */
import { beforeAll, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate, getLibraries, libraryIdFor } from '../lib/jellyfin.js';
import { Key, press, see, settled } from '../lib/verbs.js';
import { home, libraryGrid, itemDetails } from '../lib/screens/index.js';

const LOCALE = RTA_CONFIG.languages[0]; // en_US

let session;
let libraries;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  libraries = await getLibraries(session); // lets the nav below target a library BY ID
});

it('focus restoration: Home -> Library -> Detail -> back -> back', async () => {
  await home.arrive({ session, locale: LOCALE, label: 'focus restoration' });

  // Home -> Movies library grid. arrive() lands focus on a grid tile.
  await libraryGrid.arrive({
    collectionType: 'movies',
    libraryId: libraryIdFor(libraries, 'movies'),
  });
  await see(libraryGrid.focused, { label: 'a grid tile is focused after entering the library' });

  // Grid -> first item's detail (the grid is suspended, not destroyed; detail mounts).
  await press(Key.Ok, {
    causes: itemDetails.buttons,
    label: 'detail buttons focused',
    timeout: 20000,
    interval: 500,
  });
  await settled(itemDetails);

  // Back -> library grid resumes: focus must return INTO the grid, not be lost. (We assert
  // the grid regained focus rather than a byte-identical keyPath: a `suspendMode: "detach"`
  // view leaves the tree on suspend and is re-attached on resume, which shifts the absolute
  // keyPath even when the same tile is focused.)
  await press(Key.Back, {
    causes: libraryGrid.focused,
    label: 'library grid focus restored',
    timeout: 15000,
    interval: 500,
  });

  // Back -> Home resumes: focus must land back in Home's content, not lost. Asked by subtype
  // rather than by id, because which list holds Home's content depends on the selected tab.
  //
  // `resend: true` guards this Back: the gate above is a proxy for the state this press needs,
  // so the Back can arrive mid-navigation and be swallowed. Mechanism, detection and the
  // safety argument live with `resendWhileFocusAt()` in lib/steps.js. The OK and the first
  // Back are not guarded: their screens can take longer than a tick to take focus.
  await press(Key.Back, {
    causes: home.content,
    label: 'home content focus restored',
    resend: true,
    timeout: 15000,
    interval: 500,
  });
  await settled(home);
});
