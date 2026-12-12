/**
 * Quick Connect, end to end on a real device: the first functional coverage this
 * sign-in path has ever had.
 *
 * ## Why it was untestable, and what changed
 *
 * Quick Connect needs a SECOND device: the TV shows a code, a human approves it
 * somewhere else, and only then does the TV get a token. There is no second
 * device in this harness, which is why the flow shipped for years verified only
 * by hand. `POST /QuickConnect/Authorize?code=` is that human, and the suite
 * already authenticates against the fixture server, so it can be them. The whole
 * round trip (initiate -> authorize -> connect reports Authenticated -> exchange
 * returns an AccessToken) was probed against Jellyfin 10.11.11 before this file
 * was written, per the tests/rta/CLAUDE.md rule about checking a
 * capability-dependent assertion against the real server first.
 *
 * ## What this covers that unit tests cannot
 *
 * The poll classification, the request builders and the dialog's geometry are all
 * unit-tested on device. What only this can reach is the SEQUENCE: that pressing
 * the button produces a code, that a server-side approval is noticed by the poll
 * loop within its cadence, that the token exchange runs, and that the app ends up
 * on Home. That sequence is exactly what the migration rewrote.
 *
 * ## Credentials are not saved, on purpose
 *
 * The post-auth prompt is answered "No" (the safe side showConfirmDialog focuses
 * by default), so the run signs in without writing an authToken into the device
 * registry. `scripts/rta-run.js` restores the registry either way; this keeps the
 * test from depending on that.
 */
import { beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate, authorizeQuickConnect, quickConnectEnabled } from '../lib/jellyfin.js';
import { failRequests } from '../lib/failRequests.js';
import { appWait, home, overlayDialog, userPicker } from '../lib/screens/index.js';
import { Key, press, see } from '../lib/verbs.js';
import { captureRawUI } from '../capture.js';

const CAPTURE = process.env.RTA_CAPTURE === '1';
const LOCALE = RTA_CONFIG.languages[0];

let session;
let qcAvailable;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  // A capability of the FIXTURE, not of the app. A server with Quick Connect
  // switched off (or older than 10.8, where the endpoint does not exist) cannot
  // support these tests, and that is a reason to skip visibly rather than to go
  // red, the same shape screens.spec.js uses for a missing library. It matters more
  // than usual here because the server can be aimed elsewhere via RTA_SERVER_URL.
  qcAvailable = await quickConnectEnabled(session);
});

/**
 * Land on the signed-out user picker with the Quick Connect button focused.
 *
 * Focus is walked with a real press rather than teleported: JRButtonGroup tracks
 * its own focused index and re-asserts it whenever the group gains focus, so
 * focusing a child directly gets reverted (the same reason dialogs.spec.js enters
 * the detail button group and walks it).
 */
async function focusQuickConnectButton() {
  await userPicker.arrive({ session, locale: LOCALE, label: 'quickConnect' });
  await userPicker.focusQuickConnect();
}

/** Press Quick Connect and wait for the server-issued code to reach the screen. */
async function openQuickConnectDialog() {
  const code = await press(Key.Ok, {
    causes: userPicker.quickConnectCode,
    label: 'quick connect code displayed',
    timeout: 20000,
  });
  return code.trim();
}

it('shows a server-issued code, notices approval, and signs in', async (testCtx) => {
  if (!qcAvailable) testCtx.skip('server reports Quick Connect disabled');

  await focusQuickConnectButton();
  const code = await openQuickConnectDialog();

  // The dialog is a scene overlay now, on the same shared id as the rest of the
  // family. It used to live on Roku's modal channel, invisible to every
  // isDialogOpen / cancelOpenDialog caller in the app.
  expect(await overlayDialog.open.met()).toBe(true);
  // One button, and it is Cancel: the only outcome this dialog can produce on
  // its own. Approval arrives from the server, not from the remote.
  expect(await userPicker.dialogButtons((n) => n === 1).met()).toBe(true);

  if (CAPTURE) await captureRawUI('quickConnect');

  // Be the second device.
  expect(await authorizeQuickConnect(session, code)).toBe(true);

  // The poll runs every 3s; the app then exchanges the secret and asks whether to
  // save credentials. Two buttons distinguishes that confirm from the code
  // dialog's single Cancel, so this gate cannot pass on the dialog we came from.
  await see(
    userPicker.dialogButtons((n) => n === 2),
    { label: 'save-credentials confirm after approval', timeout: 30000 },
  );

  // This next OK press is what makes the file header's "credentials are not
  // saved, on purpose" true, so it is PINNED rather than described. Asserting
  // only that a label came back is what this did first, and it would have stayed
  // green while silently writing an authToken into the device registry if the
  // dialog's safe-side default ever moved.
  //
  // Two things have to hold, and neither implies the other: cancel is child 0
  // (showConfirmDialog builds [cancelText, confirmText]) and child 0 is what has
  // focus (defaultButtonIndex = 0, "focus the safe side").
  // `No` is translationKeys.ButtonNo in en_US; LOCALE is pinned to
  // RTA_CONFIG.languages[0], so this run is always en_US.
  const confirm = await userPicker.dialogDefault();
  expect(confirm.first).toBe('No');
  expect(confirm.index).toBe(0);
  await press(Key.Ok, { causes: home.open, label: 'Home after the sign-in', timeout: 30000 });

  await home.settled();
}, 180000);

it('cancel leaves the code dialog and returns to the user picker', async (testCtx) => {
  if (!qcAvailable) testCtx.skip('server reports Quick Connect disabled');

  await focusQuickConnectButton();
  await openQuickConnectDialog();

  await press(Key.Back, {
    causes: overlayDialog.closed,
    label: 'quick connect dialog dismissed',
    timeout: 10000,
  });

  // Still signed out, still on the picker: a cancel must not half-start a session.
  // The settle this replaces was named for focus restoration, so gate on that: the
  // dialog hands focus back to its opener, the `#buttons` group holding Quick Connect.
  // Waiting for focus to ARRIVE there can only pass by the restoration happening, where
  // a fixed dwell passed whatever the app did with focus.
  await see(userPicker.buttons, {
    label: 'focus restored to the user picker after cancel',
    timeout: 8000,
  });
  expect(await userPicker.userCount()).toBeGreaterThan(0);
}, 120000);

// The code request is a sign-in step's wait (ADR 0053): Back cancels it, the picker comes back
// with its focus, and the code that arrives afterward opens no dialog.
it('Back while the code is requested returns to the picker, and the late code opens nothing', async (testCtx) => {
  if (!qcAvailable) testCtx.skip('server reports Quick Connect disabled');
  // Long enough to press into; the answer then arrives within the spec.
  const HOLD_MS = 6000;

  await focusQuickConnectButton();
  await failRequests([{ prefix: 'quickConnectInitiate', kind: 'slow', ms: HOLD_MS, times: 1 }]);
  await press(Key.Ok, {
    causes: appWait.holdsRemote,
    label: 'the code request holds the keys',
    timeout: 8000,
    interval: 250,
  });

  await press(Key.Back, {
    causes: userPicker.buttons,
    label: 'focus back on the picker after Back',
    timeout: 5000,
    interval: 250,
  });
  expect(await userPicker.shown.met(), 'the picker shown again').toBe(true);

  // Timer window: the held code arrives, and nothing may open for it.
  await see(overlayDialog.closed, {
    for: HOLD_MS + 3000,
    label: 'no code dialog for a canceled request',
  });
  await see(userPicker.buttons, { label: 'focus still on the picker', timeout: 2000 });
}, 120000);
