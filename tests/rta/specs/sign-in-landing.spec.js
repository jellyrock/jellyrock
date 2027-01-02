/**
 * Where the app lands after a manual sign-in, and what a signed-out moment may leave behind
 * for it to act on.
 *
 * ## The bug this nets
 *
 * Signing in by hand landed on Search instead of Home. After sign-in, `replayAfterLogin`
 * walked to whatever path the auth guard had saved, and the guard saved any guarded path
 * requested while nobody was signed in. Nothing a person can do while signed out requests
 * one, so the saved path was only ever a stray: here, a request made from the sign-in screen
 * (`JRScene.routerNavigate`, the seam main-thread callers use), and a remote-control command
 * that drains on the main thread after `SignOut` has stopped the receiver (`STOP` is not a
 * join, so a command already queued on the port still runs). Each was replayed as Home,
 * then the stray.
 *
 * ## What must keep working
 *
 * A deep link that arrives while signed out is the one thing a signed-out moment may hand to
 * the sign-in. It has its own stash (`AuthManager.stashedDeepLink`), and the companion
 * plugin's cold wake (ADR 0023) rides it: an ECP `/launch` with a `contentId`, into a closed
 * app or into one sitting on the sign-in screen. Both must still open their item once the
 * user signs in.
 *
 * Every case uses the user picker's Manual Login. The registry prefills the credentials
 * so the tests can exercise the reported path without opening a keyboard dialog.
 */
import { beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate, requireHeroId } from '../lib/jellyfin.js';
import { arrange, requestRoute } from '../lib/arrange.js';
import { hardRelaunch } from '../lib/driver.js';
import { launchLink } from '../lib/launch.js';
import { home, signIn, userPicker } from '../lib/screens/index.js';
import { fieldIs, read, see, toast } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];
// How long a landing on Home must hold before it counts. The replay this spec nets left Home
// about 300 ms after arriving (measured 2026-10-22 on a Stick 4K), so this is a generous
// ceiling on that, not a tuned value.
const LANDING_HOLD_MS = 3000;
// locale/custom/en_US.json MessageDeepLinkAfterSignIn.
const DEEP_LINK_DEFERRED = 'Sign in to open your content.';
// locale/custom/en_US.json ErrorLoginAttemptFailed.
const LOGIN_FAILED = 'Login attempt failed.';

let session;
let heroId;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  heroId = await requireHeroId(session, 'sign-in-landing');
});

/**
 * Seed the signed-out user picker with the fixture credentials and restart cold.
 * Use null to delete any leftover password when the fixture has none.
 */
function startSignedOut({
  launchParams,
  password = RTA_CONFIG.server.password || null,
  globalSettings,
} = {}) {
  return userPicker.arrive({
    session,
    locale: LOCALE,
    label: 'sign-in-landing',
    username: RTA_CONFIG.server.username,
    password,
    globalSettings,
    params: launchParams,
  });
}

/** Home, and still Home once the window a replay would have used has passed. */
async function expectLandingHoldsOnHome() {
  await home.settled();
  await see(home.open, { for: LANDING_HOLD_MS, label: 'Home while a replay would have left it' });
}

/** Hand the main thread a remote-control command, exactly as the receiver marshals one. */
function deliverRemoteCommand(command) {
  return arrange('remoteControlTask.dispatchCommand', command, { from: 'global' });
}

it('manual sign-in lands on Home', async () => {
  await startSignedOut();
  await userPicker.openManualLogin();
  await signIn.submitSignIn();
  await expectLandingHoldsOnHome();
  expect(await signIn.activeUserValue(), 'nobody to sign in at the next start').toBe(undefined);
}, 180000);

it('with Remember Me on, the next start signs the same user in', async () => {
  await startSignedOut({ globalSettings: { globalRememberMe: 'true' } });
  await userPicker.openManualLogin();
  await signIn.submitSignIn({ save: true });
  await home.settled();
  expect(await signIn.activeUserValue()).toBe(session.userId);

  await hardRelaunch({ reason: 'under-test' });
  await home.settled();
  const { userId } = await read({ userId: 'user.id' }, { from: 'global' });
  expect(userId).toBe(session.userId);
}, 180000);

it('a guarded route requested while signed out is not opened after sign-in', async () => {
  await startSignedOut();
  await userPicker.openManualLogin();
  // The guard refuses a signed-out request for a guarded route, so sign-in stays.
  await requestRoute('/search');
  await signIn.waitOpen();
  await signIn.submitSignIn();
  await expectLandingHoldsOnHome();
}, 180000);

it('a remote-control route command arriving while signed out is ignored', async () => {
  await startSignedOut();
  await userPicker.openManualLogin();
  await deliverRemoteCommand({ kind: 'route', route: '/search' });
  await signIn.waitOpen();
  await signIn.submitSignIn();
  await expectLandingHoldsOnHome();
}, 180000);

it('a remote-control DisplayContent arriving while signed out is ignored', async () => {
  await startSignedOut();
  await userPicker.openManualLogin();
  await deliverRemoteCommand({ kind: 'navigate', itemId: heroId, itemType: 'Movie' });
  await signIn.waitOpen();
  await signIn.submitSignIn();
  await expectLandingHoldsOnHome();
}, 180000);

it('a cold launch with a contentId while signed out opens the item after sign-in', async () => {
  await startSignedOut({ launchParams: { contentId: heroId, mediaType: 'movie' } });
  await userPicker.openManualLogin();
  await signIn.submitSignIn();
  await see(
    fieldIs('itemId', (id) => id === heroId),
    {
      label: 'cold-launch deep link -> ItemDetails(itemId) after sign-in',
      timeout: 30000,
    },
  );
}, 180000);

it('a launch with a contentId into the open sign-in screen opens the item after sign-in', async () => {
  await startSignedOut();
  await userPicker.openManualLogin();
  // The companion plugin's wake when the app is open but signed out: it has no live session
  // to see, so it sends the same /launch it sends a closed app.
  await launchLink(
    { contentId: heroId, mediaType: 'movie' },
    {
      causes: toast(DEEP_LINK_DEFERRED),
      label: 'deep link deferred until sign-in',
      timeout: 15000,
    },
  );
  // Roku may hand the link to the running app, which keeps the sign-in screen, or restart the
  // app, which starts again on the user picker. The item must open after sign-in either way.
  const screen = await see(signIn.openOrUserPicker, {
    label: 'the sign-in screen or, after a restart, the user picker',
    timeout: 30000,
  });
  if (screen === 'UserSelect') await userPicker.openManualLogin();
  await signIn.submitSignIn();
  await see(
    fieldIs('itemId', (id) => id === heroId),
    {
      label: 'deep link into the open sign-in screen -> ItemDetails(itemId) after sign-in',
      timeout: 30000,
    },
  );
}, 180000);

// Submit starts a blocking spinner that hides the sign-in screen. The spinner holds the remote
// focus in AppWaitHost, so extra presses never reach the hidden Submit and run the login again.
// A rejected sign-in is the case where the same screen stays, so stopping the spinner must hand
// the focus back to Submit, where the viewer can try again.
it('a rejected sign-in shows the error and gives the focus back to Submit', async () => {
  await startSignedOut({ password: 'rta-wrong-password-not-the-real-one' });
  await userPicker.openManualLogin();
  await signIn.submitSignIn();
  await see(
    signIn.alert((text) => text === LOGIN_FAILED),
    { label: 'the rejected sign-in alert', timeout: 30000 },
  );
  await see(signIn.submit, {
    label: 'focus back on the sign-in screen after the rejection',
    timeout: 10000,
    interval: 300,
  });
}, 180000);
