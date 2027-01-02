/**
 * The navs of the screens shown before anyone is signed in, and of the user menu that leads back
 * to them. `screens.js` starts each from its `state`.
 */
import { arrange } from './arrange.js';
import { focusOverhangIcon } from './nav.js';
import { overhang } from './screens/overhang.js';
import { serverPicker } from './screens/serverPicker.js';
import { userPicker } from './screens/userPicker.js';
import { fieldIs, Key, press, see } from './verbs.js';

/** The server picker -> the options button on its saved server -> the **Delete Saved** panel. */
export async function navServerDelete() {
  await see(serverPicker.picker, { timeout: 30000, label: 'the saved server focused' });
  await press(Key.Option, { causes: serverPicker.deletePanel, label: 'the options panel' });
  // `OptionsSlider.onVisibleChanged` slides the panel in to x 0, where it stays until it closes.
  await see(
    fieldIs('#optionsPanelOverlay.#sliderGroup.translation', (at) => at?.[0] === 0, {
      from: 'scene',
    }),
    { label: 'the options panel in place' },
  );
}

/**
 * The user picker -> Manual Login -> Back, with the server made to list no users -> the picker
 * with nobody to pick. Back builds the list again (`loginRouter.onLoginBack`).
 */
export async function navUserSelectEmpty() {
  await userPicker.openManualLogin();
  await arrange('rtaEmptyUserList', true, { from: 'global' });
  await press(Key.Back, { causes: userPicker.open, label: 'the picker with no users' });
  await see(
    fieldIs('#emptyMessage.visible', (shown) => shown === true),
    { label: 'the message that there are no users', timeout: 10000 },
  );
}

/** The user picker -> Manual Login -> the form for a user name and a password. */
export async function navSignIn() {
  await userPicker.openManualLogin();
  await see(
    fieldIs('#configOptions.content.getChildCount()', (rows) => rows === 2),
    { label: 'the two fields of the sign-in form' },
  );
}

/** The user picker -> Quick Connect -> the dialog with the server's code. */
export async function navQuickConnect() {
  await userPicker.focusQuickConnect();
  await press(Key.Ok, {
    causes: userPicker.quickConnectCode,
    label: 'the Quick Connect code',
    timeout: 20000,
  });
}

/** Home -> the user's name in the overhang -> OK -> the user menu, open on its first row. */
export async function navUserMenu() {
  await focusOverhangIcon('userDropdown');
  await press(Key.Ok, {
    causes: overhang.userMenuOpen,
    label: 'the user menu',
  });
}
