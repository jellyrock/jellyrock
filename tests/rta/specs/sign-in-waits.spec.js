/**
 * A sign-in step the viewer pressed is a wait Back can cancel (ADR 0053).
 *
 * Each step (a server connect, a user pick, a password sign-in) opens a session app wait at the
 * press (`signInStep.press`). It hides the screen and holds the keys in `AppWaitHost`, so a
 * second OK reaches no button, and Back cancels it: the screen comes back with its focus, and
 * `loginRouter` drops the answer when it arrives.
 *
 * Sign-in requests bypass the API pool (a synchronous `roUrlTransfer` on the main thread), so
 * `rtaFailRequests` cannot slow them. `rtaSignInHoldMs` holds a password sign-in and a server
 * connect on the main thread instead, as a slow server would, and `rtaSignInCount` counts the
 * password sign-ins sent (`rtaSignInHold`, `getToken` in `source/api/userAuth.bs`).
 *
 * Measured 2026-10-22 on a Stick 4K, before this: extra OK presses on Submit during the
 * sign-in spinner ran the whole sign-in again, and Back did nothing until a slow wait ended.
 */
import { beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate, getHero, getLibraries, libraryIdFor } from '../lib/jellyfin.js';
import { seedHomeWithSavedServers, assertSeedTookEffect } from '../lib/seed.js';
import { hardRelaunch } from '../lib/driver.js';
import { deepLink } from '../lib/launch.js';
import { appWait, home, serverPicker, signIn, userPicker } from '../lib/screens/index.js';
import { focusText, homeContent, Key, press, read, see } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];
// How long each sign-in step is held: long enough to press into, short enough for a spec.
const HOLD_MS = 6000;
// Past the hold, so the held answer has arrived and been dropped, or not.
const AFTER_HOLD_MS = HOLD_MS + 3000;

let session;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
});

/**
 * Start signed out with the fixture username prefilled and no saved token.
 * Delete any leftover password unless the caller supplies one for Manual Login.
 */
async function startOnUserPicker(password = null) {
  await userPicker.arrive({
    session,
    locale: LOCALE,
    label: 'sign-in-waits',
    username: RTA_CONFIG.server.username,
    password,
    extraRegistry: { [session.userId]: { authToken: null } },
  });
  await see(userPicker.open, {
    label: 'the user picker after a signed-out start',
    timeout: 30000,
  });
}

async function startOnManualLogin() {
  await startOnUserPicker(RTA_CONFIG.server.password || null);
  await userPicker.openManualLogin();
}

/** The step's wait took the keys: AppWaitHost holds the focus. */
function waitHeld(label) {
  return see(appWait.holdsRemote, { label, timeout: 8000, interval: 250 });
}

it('extra OK presses during a sign-in send one sign-in, and it lands on Home', async () => {
  await startOnManualLogin();
  await signIn.holdAt('token', 3000);
  await signIn.submitSignIn();
  await waitHeld('the sign-in holds the keys');
  // The presses the bug report describes: OK again while the spinner is up. Any press while
  // the keys are held is the case; waitHeld proved they are.
  await press(Key.Ok, { keeps: appWait.holdsRemote, times: 2, for: 500 });
  await home.settled();
  expect(await signIn.signInCount()).toBe(1);
}, 180000);

it('Back during a password sign-in returns to Submit, and the late answer is dropped', async () => {
  await startOnManualLogin();
  await signIn.holdAt('token', HOLD_MS);
  await signIn.submitSignIn();
  await waitHeld('the sign-in holds the keys');

  await press(Key.Back, {
    causes: signIn.submit,
    label: 'focus back on Submit after Back',
    timeout: 5000,
    interval: 250,
  });
  expect(await signIn.shown.met(), 'LoginScene shown again').toBe(true);
  expect(await signIn.alert((text) => text === '').met(), 'a cancel is not a failure').toBe(true);

  // Timer window: the held answer arrives, and nothing may act on it.
  await see(signIn.shown, { for: AFTER_HOLD_MS, label: 'LoginScene shown again' });
  expect(await signIn.signInCount()).toBe(1);
}, 180000);

it('Back during a user pick returns to the picker, and the late answer is dropped', async () => {
  await startOnUserPicker();
  await see(userPicker.userRow, { label: 'a user tile focused', timeout: 8000, interval: 300 });
  await signIn.holdAt('token', HOLD_MS);
  await press(Key.Ok, {
    causes: appWait.holdsRemote,
    label: 'the user pick holds the keys',
    timeout: 8000,
    interval: 250,
  });

  await press(Key.Back, {
    causes: userPicker.userRow,
    label: 'focus back on the user tile after Back',
    timeout: 5000,
    interval: 250,
  });
  expect(await userPicker.shown.met(), 'UserSelect shown again').toBe(true);

  await see(userPicker.shown, { for: AFTER_HOLD_MS, label: 'UserSelect shown again' });
}, 180000);

// Held after the connect reached the server and UpdateURL saved it, so Back lands where there
// is something to undo: the saved server must be put back (loginRouter.undoServerConnect), or
// the next cold start goes to the server the viewer canceled.
it('Back during a server connect returns to Submit and leaves no server saved', async () => {
  await serverPicker.arrive({ session, locale: LOCALE, label: 'sign-in-waits' });
  // OK on the saved server fills the address and moves to Submit.
  await press(Key.Ok, {
    causes: serverPicker.submit,
    label: 'Submit focused',
    timeout: 5000,
    interval: 250,
  });
  await signIn.holdAt('connected', HOLD_MS);
  await press(Key.Ok, {
    causes: appWait.holdsRemote,
    label: 'the connect holds the keys',
    timeout: 8000,
    interval: 250,
  });
  // Back must land after the connect saved the server, or it hits the earlier check, which has
  // nothing to undo, and this case would pass without testing the undo.
  await see(serverPicker.savedServer, { label: 'the connect saved the server', timeout: 30000 });

  await press(Key.Back, {
    causes: serverPicker.submit,
    label: 'focus back on Submit after Back',
    timeout: 5000,
    interval: 250,
  });
  expect(await serverPicker.shown.met(), 'SetServerScreen shown again').toBe(true);

  await see(serverPicker.shown, { for: AFTER_HOLD_MS, label: 'SetServerScreen shown again' });
  expect(await serverPicker.savedServerValue(), 'no server saved after the cancel').toBe(undefined);
  // What the viewer sees of it: a cold start lands where it would have before the attempt.
  await hardRelaunch({ reason: 'under-test' });
  await see(serverPicker.open, {
    label: 'a cold start back on the server picker',
    timeout: 30000,
  });
}, 180000);

// A re-scan (Back on the picker) keeps the screen usable, so a connect can start while it runs.
// When the scan ends, `onScanForServersComplete` must not take the focus from the wait, or a
// second OK reaches Submit and runs a second connect.
it('a server re-scan ending during a connect leaves the focus on the wait', async () => {
  await serverPicker.arrive({ session, locale: LOCALE, label: 'sign-in-waits' });
  // The scan's end replaces the picker's content node, so a title written on the current one
  // is gone when it ends. That is the signal; nothing else the scan writes is readable.
  const marker = 'before-rescan';
  await serverPicker.markContent(marker);
  expect(await serverPicker.contentTitle((v) => v === marker).met(), 'the marker took').toBe(true);

  await signIn.holdAt('lookup', HOLD_MS * 2);
  await serverPicker.connectDuringRescan();
  await waitHeld('the connect holds the keys');

  await see(
    serverPicker.contentTitle((v) => v !== marker),
    { label: 'the re-scan ended and rebuilt the picker', timeout: 20000 },
  );
  await waitHeld('the wait still holds the keys after the scan ended');

  await press(Key.Ok, { keeps: appWait.holdsRemote, times: 2 });
  expect(await appWait.openWaitCount(), 'one connect wait open').toBe(1);

  await press(Key.Back, {
    causes: serverPicker.submit,
    label: 'focus back on Submit after Back',
    timeout: 5000,
    interval: 250,
  });
}, 180000);

// Held after user.Login set up the session and saved the token the viewer asked to keep, so
// Back lands on the commit: the session is dropped and the token this attempt wrote removed.
it('Back after a password sign-in reached the server leaves no session and no saved token', async () => {
  await startOnManualLogin();
  await signIn.holdAt('session', HOLD_MS);
  await signIn.submitSignIn({ save: true });
  await waitHeld('the sign-in holds the keys');
  // Back must land after user.Login saved the token and finished, or there is no session for the
  // end of the hold to drop, and the checks below would start before it.
  await see(signIn.savedToken(session.userId), {
    label: 'the sign-in saved its token',
    timeout: 30000,
  });
  await see(signIn.signedIn, { label: 'the sign-in set up its session', timeout: 15000 });

  await press(Key.Back, {
    causes: signIn.submit,
    label: 'focus back on Submit after Back',
    timeout: 5000,
    interval: 250,
  });

  // The screen comes back with the Back.
  const shown = await read({ view: 'subtype()', visible: 'visible', opacity: 'opacity' });
  expect(shown.view).toBe('LoginScene');
  expect(shown.visible === true && shown.opacity === 1, 'LoginScene shown again at once').toBe(
    true,
  );

  // user.Login set the session before the hold, and `signInStep.commit()` fails when the hold
  // ends, so `SignOut` drops it then (`onCredentialsSubmitted` in source/loginRouter.bs).
  await see(signIn.shown, { label: 'LoginScene shown again', timeout: AFTER_HOLD_MS });
  await see(signIn.shown, { for: 3000, label: 'LoginScene shown again' });
  expect(await signIn.savedTokenValue(session.userId), 'the saved token removed').toBe(undefined);
}, 180000);

// A cast that names another saved server asks to switch; the switch then probes that server
// before signing out of this one (`replayRoute.performServerSwitch`). The probe is the step's
// wait: Back cancels it, the viewer stays signed in where they were, and the probe's answer is
// dropped. The second server is a TEST-NET address (RFC 5737), never routed, so the probe waits
// out its own 8 s limit (`ServerReachableTask`) with no hook.
it('Back while a server switch probes the other server keeps the viewer where they were', async () => {
  const unreachable = {
    serverName: 'RTA unreachable',
    serverId: '00000000000000000000000000000001',
    serverUrl: 'http://192.0.2.1:8096',
  };
  const expectedServer = await seedHomeWithSavedServers(session, [session, unreachable], LOCALE);
  await hardRelaunch({ reason: 'seed' });
  await assertSeedTookEffect(expectedServer, 'sign-in-waits');
  await home.settled();
  const libraries = await getLibraries(session);
  const hero = await getHero(session, libraryIdFor(libraries, 'movies'));

  // showConfirmDialog builds [Cancel, Switch] with Cancel focused: one Right reaches Switch.
  await deepLink(`id=${hero.id}|server=${unreachable.serverId}`, {
    causes: focusText('Cancel', { within: 'jrDialog' }),
    label: 'the switch prompt, Cancel focused',
    timeout: 15000,
    interval: 300,
  });
  await press(Key.Right, {
    causes: focusText('Switch', { within: 'jrDialog' }),
    label: 'Switch focused',
    timeout: 5000,
  });
  await press(Key.Ok, {
    causes: appWait.holdsRemote,
    label: 'the switch holds the keys while it probes',
    timeout: 8000,
    interval: 250,
  });

  await press(Key.Back, {
    causes: homeContent(),
    label: 'focus back on Home after Back',
    timeout: 8000,
  });
  expect(await home.open.met(), 'Home after Back').toBe(true);

  // Timer window: the probe gives up, and nothing may act on it.
  await see(home.open, { for: 11000, label: 'Home while the probe gives up' });
  const state = await read(
    { serverUrl: 'server.serverUrl', loaded: 'user.isLoaded' },
    { from: 'global' },
  );
  expect(state.serverUrl).toBe(session.serverUrl);
  expect(state.loaded, 'still signed in').toBe(true);
}, 180000);
