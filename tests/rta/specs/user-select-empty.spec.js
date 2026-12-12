/**
 * A server that lists no users, with none saved on this Roku, still lands on the user picker.
 *
 * Quick Connect lives on the user picker, not on the sign-in screen. The router used to send
 * a server with no users to pick straight to the sign-in screen, so Quick Connect was never
 * offered. Now the picker always shows: a message where the users go, and focus on the first
 * button.
 *
 * The demo server always lists users, so `rtaEmptyUserList` (`buildPublicUserList`, RTA builds
 * only) empties the list. It is set after the relaunch, on the server picker, so the case runs
 * the path the bug was reported on: a server submitted from the server picker.
 */
import { beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate, quickConnectEnabled } from '../lib/jellyfin.js';
import { arrange, requestRoute } from '../lib/arrange.js';
import { failRequests } from '../lib/failRequests.js';
import { serverPicker, signIn, userPicker } from '../lib/screens/index.js';
import { Key, press, see } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];
// locale/custom/en_US.json ButtonSignIn and MessageNoUsersToShow.
const HEADING = 'Sign In';
const EMPTY_MESSAGE = 'No users to show. Choose how to sign in below.';
// How long the picker must hold after a refused stray before it counts. A redirect would
// land within a navigation, far under this; a generous ceiling, not a tuned value.
const STRAY_HOLD_MS = 3000;

let session;
let qcAvailable;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  qcAvailable = await quickConnectEnabled(session);
});

/**
 * Submit the saved demo server from the server picker with the user list emptied, and wait
 * for the user picker. `beforeSubmit` runs on the server picker, after the relaunch, for rules
 * that live in app memory.
 */
async function submitServerWithNoUsers(beforeSubmit = async () => {}) {
  await serverPicker.arrive({ session, locale: LOCALE, label: 'user-select-empty' });
  // OK on the saved server fills the address and moves to Submit.
  await press(Key.Ok, {
    causes: serverPicker.submit,
    label: 'Submit focused',
    timeout: 5000,
    interval: 250,
  });
  await arrange('rtaEmptyUserList', true, { from: 'global' });
  await beforeSubmit();
  await press(Key.Ok, {
    causes: userPicker.open,
    label: 'the user picker, not the sign-in screen',
    timeout: 30000,
  });
}

it('a server with no users lands on the user picker with Quick Connect focused', async (testCtx) => {
  if (!qcAvailable) testCtx.skip('server reports Quick Connect disabled');
  await submitServerWithNoUsers();

  await see(userPicker.quickConnect, {
    label: 'Quick Connect focused on arrival',
    timeout: 10000,
    interval: 300,
  });
  const { heading, message, messageShown, rowShown } = await userPicker.emptyList();
  expect(heading).toBe(HEADING);
  expect(message).toBe(EMPTY_MESSAGE);
  expect(messageShown).toBe(true);
  expect(rowShown).toBe(false);

  // A guarded route requested while signed out (a stray) is refused: the viewer stays on the
  // picker, with Quick Connect, rather than being sent to the sign-in screen.
  await requestRoute('/search');
  await see(userPicker.open, { for: STRAY_HOLD_MS, label: 'the user picker after the stray' });
  await see(userPicker.quickConnect, {
    label: 'Quick Connect still focused after the refused stray',
    timeout: 5000,
    interval: 300,
  });

  // Up has nothing to go to. Had it left the buttons for the empty row, Right would move
  // inside the row and never reach Manual Login.
  await press(Key.Up, { keeps: userPicker.quickConnect });
  await userPicker.walkRightTo(userPicker.manualLogin, 'Manual Login reached with Right after Up');

  // Back from sign-in returns to the picker, where Quick Connect is; it no longer forgets
  // the server.
  await press(Key.Ok, { causes: signIn.open, label: 'the sign-in screen', timeout: 15000 });
  await press(Key.Back, {
    causes: userPicker.open,
    label: 'Back from sign-in returns to the user picker',
    timeout: 15000,
  });

  // Back from the picker changes server.
  await press(Key.Back, {
    causes: serverPicker.open,
    label: 'Back from the user picker returns to the server picker',
    timeout: 15000,
  });
}, 180000);

// The availability probe answers after the picker opens, while Quick Connect holds focus.
// Removing the focused button must hand focus to the one left, or the remote does nothing.
it('Quick Connect turned off moves focus to Manual Login, not to nothing', async () => {
  // `empty` answers the probe ok with an empty query body, not a boolean, so UserSelect's
  // fallback reads it as disabled (a real server sends a plain `false`).
  await submitServerWithNoUsers(() =>
    failRequests([{ prefix: 'quickConnectEnabled', kind: 'empty' }]),
  );

  await see(userPicker.manualLogin, {
    label: 'Manual Login focused once Quick Connect is removed',
    timeout: 10000,
    interval: 300,
  });
  expect(await userPicker.quickConnectId()).toBeUndefined();
  // Focus is usable: OK opens sign-in.
  await press(Key.Ok, { causes: signIn.open, label: 'the sign-in screen', timeout: 15000 });
}, 180000);
