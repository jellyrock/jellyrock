/**
 * A saved sign-in survives a server that does not answer the token check, and a refusal from
 * another server.
 *
 * Nets four paths in `loginRouter`: a cold start whose saved server is down, Connect when the
 * token check then gets no answer (`rtaSignInUnreachable` makes it so), a user pick with no
 * answer, and an active user saved for another server. In each the token stays in the registry.
 */
import { beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate } from '../lib/jellyfin.js';
import { arrange } from '../lib/arrange.js';
import { hardRelaunch } from '../lib/driver.js';
import { assertSeedTookEffect, seedSavedSignInOnDeadServer } from '../lib/seed.js';
import { home, serverPicker, signIn, userPicker } from '../lib/screens/index.js';
import { fieldIs, Key, press, read, see, toast } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];
// locale/custom/en_US.json ErrorQuickConnectUnreachable.
const UNREACHABLE_TEXT = "Couldn't reach the server. Check your connection and try again.";
// A saved server nothing answers: the device's own address on a closed port, refused at once.
const DEAD_SERVER = 'http://127.0.0.1:9';
const OTHER_SERVER_ID = '00000000000000000000000000000000';

let session;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
});

async function startWithDeadServer(label, options) {
  const expected = await seedSavedSignInOnDeadServer(session, LOCALE, DEAD_SERVER, options);
  await hardRelaunch({ reason: 'sign-in' });
  await assertSeedTookEffect(expected, label);
}

const errorIs = (text) => fieldIs('errorMessage', (v) => v === text);

/** OK on the focused saved server fills the address and moves to Submit; OK on Submit connects. */
async function connectSavedServer(causes, label, timeout = 45000) {
  await press(Key.Ok, {
    causes: serverPicker.submit,
    label: 'Submit focused',
    timeout: 5000,
    interval: 250,
  });
  await press(Key.Ok, { causes, label, timeout });
}

async function expectTokenKept() {
  expect(await signIn.savedTokenValue(session.userId)).toBe(session.token);
}

it('a saved server that does not answer opens the server screen with the unreachable text', async () => {
  await startWithDeadServer('sign-in-unreachable');
  await see(serverPicker.open, { timeout: 30000, label: 'the server picker' });
  await see(errorIs(UNREACHABLE_TEXT), { timeout: 10000, label: 'the unreachable text' });
  expect((await read({ msg: 'errorMessage' })).msg).toBe(UNREACHABLE_TEXT);
  expect(await signIn.activeUserValue()).toBe(session.userId);
  await expectTokenKept();
}, 180000);

it('Connect with no answer to the token check keeps the saved sign-in and server, then signs in', async () => {
  await startWithDeadServer('sign-in-unreachable');
  await see(serverPicker.picker, {
    timeout: 30000,
    interval: 300,
    label: 'the saved server focused',
  });
  await arrange('rtaSignInUnreachable', true, { from: 'global' });
  // The cold start's text is still showing: clear it, so the connect's own text is what is seen.
  await arrange('errorMessage', '');
  await connectSavedServer(errorIs(UNREACHABLE_TEXT), 'the unreachable text from the connect');
  expect(await serverPicker.open.met(), 'still on the server picker').toBe(true);
  expect(await serverPicker.savedServerValue()).toBe(DEAD_SERVER);
  expect(await signIn.activeUserValue()).toBe(session.userId);
  await expectTokenKept();

  // A failed connect leaves the address filled and focus on Submit, so OK connects again.
  await arrange('rtaSignInUnreachable', false, { from: 'global' });
  await see(serverPicker.submit, { timeout: 15000, interval: 300, label: 'Submit focused' });
  await press(Key.Ok, {
    causes: home.open,
    label: 'Home after the answer came back',
    timeout: 45000,
  });
  await expectTokenKept();
}, 240000);

it('picking a user with no answer to the token check keeps the token and stays on the picker', async () => {
  await startWithDeadServer('sign-in-unreachable', { activeUser: null });
  await see(serverPicker.picker, {
    timeout: 30000,
    interval: 300,
    label: 'the saved server focused',
  });
  // Only the saved users for this server are listed: the test user alone.
  await arrange('rtaPublicUsersEmpty', true, { from: 'global' });
  await arrange('rtaSignInUnreachable', true, { from: 'global' });
  await connectSavedServer(userPicker.open, 'the user picker');
  await see(userPicker.userRow, { timeout: 15000, interval: 300, label: 'a user tile focused' });
  await press(Key.Ok, {
    causes: toast(UNREACHABLE_TEXT),
    label: 'the unreachable toast',
    timeout: 45000,
  });
  expect(await userPicker.open.met(), 'still on the user picker').toBe(true);
  await expectTokenKept();

  await arrange('rtaSignInUnreachable', false, { from: 'global' });
  await press(Key.Ok, {
    causes: home.open,
    label: 'Home after the answer came back',
    timeout: 45000,
  });
  await expectTokenKept();
}, 240000);

it('a user saved for another server opens the user picker and keeps their token', async () => {
  const expected = await seedSavedSignInOnDeadServer(session, LOCALE, session.serverUrl, {
    userServerId: OTHER_SERVER_ID,
  });
  await hardRelaunch({ reason: 'sign-in' });
  await assertSeedTookEffect(expected, 'sign-in-unreachable');
  await see(userPicker.open, { timeout: 45000, label: 'the user picker' });
  await expectTokenKept();
  expect(await signIn.activeUserValue()).toBe(session.userId);
}, 180000);
