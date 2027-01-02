/**
 * The user menu in the overhang: Change user and Change server keep the saved sign-in, and Sign
 * out forgets it (`handleMenuAction` in `source/main.bs`).
 */
import { beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate } from '../lib/jellyfin.js';
import { startFrom } from '../lib/launch.js';
import { home, overhang, serverPicker, signIn, userPicker } from '../lib/screens/index.js';
import { seedHomeWithSavedServers } from '../lib/seed.js';
import { Key, press, see } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];
// The rows of the menu, in order.
const CHANGE_USER = 0;
const CHANGE_SERVER = 1;
const SIGN_OUT = 2;

let session;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
});

/** Home, signed in with a saved token, on a saved server. */
async function startOnHome() {
  await startFrom({
    key: 'user-menu',
    seed: () => seedHomeWithSavedServers(session, [session], LOCALE),
    expectedServer: session.serverUrl,
    label: 'user-menu',
  });
}

/** Pick the saved user, who signs in again with no password. */
async function pickSavedUser() {
  await userPicker.focusUser(session.userId);
  await press(Key.Ok, { causes: home.open, label: 'Home', timeout: 45000 });
  await home.settled();
}

it('Change user opens the user picker, and the saved user signs in again with no password', async () => {
  await startOnHome();
  await overhang.pickFromUserMenu(CHANGE_USER, {
    causes: userPicker.open,
    label: 'the user picker',
  });
  expect(await signIn.activeUserValue(), 'nobody signed in').toBe(undefined);
  expect(await signIn.savedTokenValue(session.userId)).toBe(session.token);
  await pickSavedUser();
}, 180000);

it('Change server opens the server picker with the server still saved, and the way back in', async () => {
  await startOnHome();
  await overhang.pickFromUserMenu(CHANGE_SERVER, {
    causes: serverPicker.open,
    label: 'the server picker',
  });
  expect(await serverPicker.savedServerValue(), 'no server to start on').toBe(undefined);
  expect(await serverPicker.savedServerIds()).toEqual([session.serverId]);
  expect(await signIn.savedTokenValue(session.userId)).toBe(session.token);

  await see(serverPicker.picker, { label: 'the saved server focused', timeout: 15000 });
  await press(Key.Ok, { causes: serverPicker.submit, label: 'Submit focused' });
  await press(Key.Ok, { causes: userPicker.open, label: 'the user picker', timeout: 45000 });
  await pickSavedUser();
}, 180000);

it('Sign out opens the user picker and forgets the saved sign-in', async () => {
  await startOnHome();
  await overhang.pickFromUserMenu(SIGN_OUT, { causes: userPicker.open, label: 'the user picker' });
  expect(await signIn.activeUserValue(), 'nobody signed in').toBe(undefined);
  expect(await signIn.savedTokenValue(session.userId), 'the token forgotten').toBe(undefined);
}, 180000);
