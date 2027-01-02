/**
 * The sign-in screen (`LoginScene`): the username and password step, with Submit and the save
 * checkbox. It has no `arrive`: a spec reaches it from the user picker with
 * `userPicker.openManualLogin()`. It has no `settled` either: none of the sign-in views
 * (this one, `userPicker` and `serverPicker`) publishes `rtaReady` to `waitSettled()`, so
 * `waitOpen()` and the conditions are the readiness a spec has.
 *
 * It also holds what the three sign-in views share: the "shown again" check
 * (`shownAgain`) and the device registry reader (`registryField`).
 */
import { odc } from 'roku-test-automation';
import { arrange } from '../arrange.js';
import { GLOBAL } from '../seed.js';
import {
  getActiveVal,
  getGlobalVal,
  getGlobalVals,
  press as sendKey,
  waitFocusInside,
  waitFor,
  walkFocusInto,
} from '../steps.js';
import { fieldFrom, fieldIs, focusIn, Key, nonEmpty, see } from '../verbs.js';

/**
 * The active screen is `subtype` and can be seen again: neither hidden nor faded out, and
 * nobody has signed in. One batched read, so the four fields describe one frame.
 */
export function shownAgain(subtype) {
  return fieldFrom(
    'subtype(), visible, opacity and user.isLoaded',
    ({ view, visible, opacity, loaded }) =>
      view === subtype && visible === true && opacity === 1 && loaded !== true,
    async () => {
      const [view, visible, opacity, loaded] = await getGlobalVals([
        'activeRoutedView.subtype()',
        'activeRoutedView.visible',
        'activeRoutedView.opacity',
        'user.isLoaded',
      ]);
      return { view, visible, opacity, loaded };
    },
  );
}

/** One section of the device registry, `{}` when it is absent. */
export async function readRegistrySection(section) {
  const { values } = await odc.readRegistry();
  return values?.[section] ?? {};
}

/** A reader of one key of a registry section, for `fieldFrom`. */
export const registryField = (section) => async (key) => (await readRegistrySection(section))[key];

const open = fieldIs('subtype()', (v) => v === 'LoginScene');

export const signIn = Object.freeze({
  // Conditions
  open,
  /**
   * The sign-in screen, or the user picker once a restart brought the app back to it: Roku may
   * hand an ECP launch to the running app or restart it.
   */
  openOrUserPicker: fieldIs('subtype()', (v) => v === 'LoginScene' || v === 'UserSelect'),
  submit: focusIn('#buttons'),
  /** The screen can be seen again after a Back, and nobody has signed in. */
  shown: shownAgain('LoginScene'),
  /** The alert line under the fields: a rejected sign-in writes it, a cancel does not. */
  alert: (predicate) => fieldIs('#alert.text', predicate),
  /**
   * `user.Login` has finished, so the session is set up. It saves the token earlier, before its
   * own requests to the server, so `savedToken` alone can hold while nobody is signed in yet.
   */
  signedIn: fieldIs('user.isLoaded', (v) => v === true, { from: 'global' }),
  /** The registry holds a token for user `userId`. */
  savedToken: (userId) => fieldFrom('authToken', nonEmpty, registryField(userId)),

  // Actions
  /** Wait until the sign-in screen (LoginScene) is the active view. */
  waitOpen: () => see(open, { timeout: 15000, label: 'the sign-in screen' }),
  /**
   * On the sign-in screen with the username prefilled: walk to Submit and press it once.
   * `save: true` first ticks "save credentials" (the checkbox above Submit, off by default), so
   * the sign-in writes a token a spec can look for.
   */
  async submitSignIn({ save = false } = {}) {
    await waitFocusInside('#buttons', {
      label: 'Submit focused',
      timeout: 10000,
      interval: 400,
      action: walkFocusInto(Key.Down, '#buttons'),
    });
    if (save) {
      // LoginScene.onKeyEvent: Up from the buttons goes to the checkbox, Down from it back.
      await sendKey(Key.Up);
      await waitFocusInside('#onOff', { label: 'the save checkbox focused', timeout: 5000 });
      await sendKey(Key.Ok);
      await waitFor('#onOff.checkedState', (v) => Array.isArray(v) && v[0] === true, {
        read: getActiveVal,
        label: 'save credentials ticked',
        timeout: 5000,
      });
      await sendKey(Key.Down);
      await waitFocusInside('#buttons', { label: 'Submit focused again', timeout: 5000 });
    }
    await sendKey(Key.Ok);
  },
  /**
   * Hold a sign-in for `ms` at `stage` from now on, one of the points `rtaSignInHold` lists
   * (`lookup`, `connected`, `token`, `session`). Set after the relaunch: it lives in app memory.
   */
  async holdAt(stage, ms) {
    await arrange('rtaSignInHoldAt', stage, { from: 'global' });
    await arrange('rtaSignInHoldMs', ms, { from: 'global' });
  },

  // Reads
  /** How many password sign-ins the app has sent (`rtaSignInCount`). */
  signInCount: () => getGlobalVal('rtaSignInCount'),
  /** The active user the registry holds, `undefined` when there is none. */
  activeUserValue: async () => (await readRegistrySection(GLOBAL)).active_user,
  /** The token the registry holds for user `userId`, `undefined` when there is none. */
  savedTokenValue: async (userId) => (await readRegistrySection(userId)).authToken,
});
