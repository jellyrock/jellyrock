/**
 * RTA functional tests for the deep-link / cast CONTRACT (the ECP `contentId`
 * consumer, ADR 0018). Each test lands logged-in on Home, fires a runtime cast
 * (`/input?contentId=...`, the same wire a Jellyfin sender mints), and asserts the
 * landing, regression-netting the contract beyond the manual `curl` recipes in
 * docs/dev/deep-linking.md.
 *
 * Ids are resolved at runtime from the demo (never hardcoded). Assertions read the
 * ACTIVE routed view (`read` and `fieldIs` default to `m.global.activeRoutedView`) and the
 * device's media-player state, both robust to a suspended view lingering (see
 * tests/rta/CLAUDE.md).
 *
 * Requires a reachable device + .env (ROKU_IP / ROKU_PASSWORD), same as screens.spec.
 */
import { beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import {
  authenticate,
  requireHeroId,
  getLibraries,
  libraryIdFor,
  firstItemId,
  filmWithTrailer,
} from '../lib/jellyfin.js';
import { seedHome, seedLibraryLanding, assertSeedTookEffect } from '../lib/seed.js';
import { hardRelaunch } from '../lib/driver.js';
import { deepLink } from '../lib/launch.js';
import {
  fieldIs,
  focusIn,
  Key,
  mediaPlaying,
  nothingPlaying,
  press,
  read,
  see,
  settled,
  toast,
} from '../lib/verbs.js';
import {
  audioPlayer,
  home,
  itemDetails,
  libraryGrid,
  overlayDialog,
  videoPlayer,
} from '../lib/screens/index.js';

const LOCALE = RTA_CONFIG.languages[0];
// locale/custom/en_US.json MessageContentUnavailable.
const CONTENT_UNAVAILABLE = "This content isn't available.";
// locale/custom/en_US.json MessageShuffleUnsupported.
const SHUFFLE_UNSUPPORTED = "Can't shuffle this.";

let session;
let heroId; // a Movie (open / play targets)
let moviesLibraryId; // a CollectionFolder (library-divert target)
let audioId; // an Audio item (instantmix target; the demo InstantMix returns a real mix)

// The active view is the hero movie's details (the springboard a cast of heroId lands on).
const onHero = () => fieldIs('itemId', (id) => id === heroId);

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  heroId = await requireHeroId(session, 'deep-link spec');
  moviesLibraryId = libraryIdFor(await getLibraries(session), 'movies');
  audioId = await firstItemId(session, 'Audio');
  for (const [k, v] of Object.entries({ moviesLibraryId, audioId })) {
    if (!v)
      throw new Error(`deep-link spec setup: could not resolve ${k} on the configured server`);
  }
});

/** Land logged-in on Home, then fire a runtime cast (ECP /input?contentId=...) and wait for `causes`. */
async function castFromHome(contentId, causes, opts) {
  await home.arrive({
    session,
    locale: LOCALE,
    label: 'castFromHome',
    fresh: 'the deep-link dedup reads the router route.id a fresh start gives',
  });
  return deepLink(contentId, { causes, ...opts });
}

// An invalid id must never disturb the session: validate-before-navigate toasts and
// stays put (ADR 0018). The app toasts once the validation fetch finds nothing and returns
// without navigating, so the toast marks the end of the resolve.
it('invalid id leaves the session undisturbed (stays Home)', async () => {
  await castFromHome('deadbeefdeadbeefdeadbeefdeadbeef', toast(CONTENT_UNAVAILABLE), {
    timeout: 25000,
  });
  // Resolved rather than named: the list id is a property of Home's selected tab. Still read
  // from the active view (`read`'s default): the assertion is that Home is the ACTIVE view and populated, and a
  // scene-rooted read would also be satisfied by a suspended Home sitting behind another screen.
  const list = await home.listId();
  const { count } = await read({ count: `${list}.content.getChildCount()` });
  expect(count, 'Home is the active view and populated').toBeGreaterThan(0);
}, 60000);

// Bare id (action defaults to open) lands on the item's details springboard, loaded with that id.
it('open (bare id) lands on the details springboard', async () => {
  await castFromHome(heroId, onHero(), {
    timeout: 25000,
    label: 'deep-link open -> ItemDetails(itemId)',
  });
}, 90000);

// A link's page gets its content before its id, unlike one opened from a library.
it('a film opened by a link offers its trailer, and its page finishes loading', async (testCtx) => {
  const id = await filmWithTrailer(session);
  if (!id) testCtx.skip('the server has no film with a local trailer');
  await castFromHome(
    id,
    fieldIs('itemId', (v) => v === id),
    { timeout: 25000 },
  );
  await settled(itemDetails);
  expect(await itemDetails.buttonIds()).toContain('trailerButton');
}, 90000);

// action=play: playback actually starts (the per-type quickplay engine).
it('action=play starts playback', async () => {
  await castFromHome(`id=${heroId}|action=play`, mediaPlaying(), { label: 'deep-link play' });
  await videoPlayer.stop(); // leave a clean slate for the next spec
}, 120000);

// The once-per-navigation dedup keys off the router's per-navigation route.id
// (ItemDetails.checkDeepLinkLaunch / replayDeepLinkRuntime). TWO OPPOSING requirements ride on
// that one field, and castFromHome relaunches every time so the specs above never exercise either:
//   - a back-from-player resume (SAME route.id) must not re-fire (else an infinite relaunch loop);
//   - a repeat cast of the SAME item (its ItemDetails still the active view) must RE-fire.
// This is the regression net docs/dev/deep-linking.md advertises for the same-path-resume bug.
it('back-from-player does not re-fire; a repeat play cast does', async () => {
  // First play cast: the movie plays (Home, then Details(?deeplink=play), then the Player
  // back-stack).
  await castFromHome(`id=${heroId}|action=play`, mediaPlaying(), { label: 'deep-link first play' });

  // Back from the player resumes the launching details (suspended, not popped). Same route.id, so
  // checkDeepLinkLaunch must not re-fire, so playback must stay stopped.
  await press(Key.Back, {
    causes: itemDetails.shown,
    timeout: 15000,
    label: 'back-from-player -> ItemDetails',
  });
  await see(onHero(), { timeout: 15000, label: 'back-from-player -> ItemDetails(heroId)' });
  await see(nothingPlaying(), { timeout: 15000, label: 'the player stopped after Back' });
  // A broken dedup relaunches playback within a second or two, so nothing may play on any tick
  // of the window.
  await see(nothingPlaying(), { for: 5000, label: 'no re-fire after back-from-player' });

  // Repeat cast of the SAME item, no relaunch, because we're on its loaded details, which the router
  // reuses on a same-path navigation. A fresh route.id (the in-place playFromDeepLink path)
  // must RE-fire playback.
  await deepLink(`id=${heroId}|action=play`, {
    causes: mediaPlaying(),
    label: 'deep-link repeat cast play',
  });
  await videoPlayer.stop();
}, 150000);

// A library/container id diverts to its grid (Phase 2 resolver-level divert).
it('library/container id lands on its grid', async () => {
  await castFromHome(
    moviesLibraryId,
    libraryGrid.childCount((n) => n > 0),
    {
      timeout: 25000,
      label: 'deep-link library -> grid items',
    },
  );
}, 90000);

// action=instantmix: builds an instant mix from the item and starts playing it.
it('action=instantmix builds a mix and starts playback', async () => {
  await castFromHome(`id=${audioId}|action=instantmix`, mediaPlaying(), {
    label: 'deep-link instantmix',
  });
  await audioPlayer.stop(); // audio keeps playing while browsing by design, so stop it so it can't leak
}, 120000);

// action=shuffle on a type nothing shuffles (a movie). A Jellyfin sender's Shuffle arrives as
// this deep link for whatever item it names, so the app must say it can't, not ask for a retry
// that can never work (quickplayOutcome.STATUS_UNSUPPORTED).
it('action=shuffle on a movie says it cannot be shuffled and plays nothing', async () => {
  await castFromHome(`id=${heroId}|action=shuffle`, toast(SHUFFLE_UNSUPPORTED), {
    timeout: 25000,
    label: 'the cannot-shuffle toast',
  });
  // The toast comes from the details screen's own Shuffle, so it is the active view by now.
  const { id } = await read({ id: 'itemId' });
  expect(id, 'still on the movie details').toBe(heroId);
  expect(await nothingPlaying().met(), 'nothing playing').toBe(true);
}, 90000);

// Gate on the cast's details being the active view and built: until then the screen under the
// dialog is still the one that could hold the focus, and the router claims focus once the
// navigation settles, which is after the details' buttons exist.
async function castHeroAndSettle(label) {
  await deepLink(heroId, {
    causes: onHero(),
    timeout: 25000,
    label: `${label} -> ItemDetails(heroId)`,
  });
  await see(
    fieldIs('#buttons.getChildCount()', (n) => n > 0),
    {
      timeout: 15000,
      label: `${label}: the cast details screen built its buttons`,
    },
  );
}

// A cast that lands while an overlay dialog is open must not take the remote from it. The routed
// screen opened under the dialog used to take the focus in onScreenShown, so the dialog stayed on
// screen and ignored every key. Back must then close it and hand the focus to the screen the
// viewer is on (the cast's), not the one the dialog was opened over. The exit confirm is JRScene's,
// so nothing on Home ends it when Home is covered. Only Back is pressed on it: OK would exit.
it('a cast landing under the exit confirm leaves it focused, and Back focuses the new screen', async () => {
  await home.arrive({
    session,
    locale: LOCALE,
    label: 'cast under the exit confirm',
    fresh: 'the deep-link dedup reads the router route.id a fresh start gives',
  });
  await see(home.content, { timeout: 10000, label: 'Home content focused before Back' });

  await press(Key.Back, {
    causes: focusIn('#jrDialog'),
    timeout: 10000,
    label: 'exit confirm focused',
  });

  await castHeroAndSettle('cast under the exit confirm');
  // The focus may not move to the cast's screen on any tick, since the old bug took it as the
  // screen was shown.
  await see(focusIn('#jrDialog'), { for: 1000, label: 'the dialog still holds the remote' });

  await press(Key.Back, {
    causes: overlayDialog.closed,
    timeout: 10000,
    label: 'exit confirm dismissed over the new screen',
  });
  await see(focusIn('#buttons'), { timeout: 8000, label: 'focus on the new screen after dismiss' });
  const { id } = await read({ id: 'itemId' });
  expect(id, 'still on the cast movie').toBe(heroId);
}, 150000);

// A confirm about the item on screen (the Series Watched confirm) ends when a cast covers it:
// left open, it would act on a Series the viewer no longer sees. The cast's screen takes the
// remote with no dialog in the way.
it('a cast landing over an item confirm ends the confirm and focuses the new screen', async () => {
  const libraries = await getLibraries(session);
  const expectedServer = await seedHome(session, LOCALE);
  const landing = await seedLibraryLanding(session, libraryIdFor(libraries, 'tvshows'), 'shows');
  await hardRelaunch({ reason: 'seed' }); // never plain relaunch: only hardRelaunch confirms the cold start
  await assertSeedTookEffect(expectedServer, 'cast over an item confirm', { landing });
  await itemDetails.arrive({ kind: 'series', ctx: { libraries } });

  // The Series watched button opens a confirm dialog (see dialogs.spec.js).
  await itemDetails.focusButton('watchedButton');
  await press(Key.Ok, {
    causes: focusIn('#jrDialog'),
    timeout: 10000,
    label: 'confirm dialog focused',
  });

  await castHeroAndSettle('cast over an item confirm');
  await see(overlayDialog.closed, { timeout: 10000, label: 'the covered Series confirm ended' });
  await see(focusIn('#buttons'), { timeout: 8000, label: 'focus on the cast screen' });
  const { id } = await read({ id: 'itemId' });
  expect(id, 'on the cast movie').toBe(heroId);
}, 150000);
