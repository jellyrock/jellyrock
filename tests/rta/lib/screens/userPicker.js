/**
 * The user picker (`UserSelect`): the saved users' tiles, then Quick Connect and Manual Login.
 * `arrive()` seeds the signed-out picker and hard-relaunches; a spec waits for the picker with
 * `see(userPicker.open)` or by the walk that follows. It has no `settled`: none of the sign-in
 * views publishes `rtaReady` to `waitSettled()`.
 *
 * Focus is walked with real presses, never teleported: `JRButtonGroup` tracks its own focused
 * index and re-asserts it whenever the group gains focus.
 */
import { odc } from 'roku-test-automation';
import { hardRelaunch } from '../driver.js';
import { assertSeedTookEffect, GLOBAL, seedUserSelect } from '../seed.js';
import {
  getActiveVal,
  getVal,
  hasChildren,
  press as sendKey,
  scrollFocus,
  waitFocused,
  waitFocusInside,
  waitFor,
  walkFocusInto,
  walkFocusUntil,
} from '../steps.js';
import { fieldIs, focusId, focusIn, Key, read, see } from '../verbs.js';
import { shownAgain, signIn } from './signIn.js';

const open = fieldIs('subtype()', (v) => v === 'UserSelect');
const userRow = focusIn('#userRow');
const quickConnect = focusId('quickConnect');
const manualLogin = focusId('manualLoginButton');
const userRowFilled = fieldIs('#userRow.content.getChildCount()', hasChildren, { from: 'scene' });

export const userPicker = Object.freeze({
  /**
   * Start signed out on the user picker. With `username`, the registry is also given the
   * fixture username and `password` (`null` deletes a leftover one), plus the `extraRegistry`
   * sections (for example `{ [userId]: { authToken: null } }`). `globalSettings` are settings of
   * the Roku itself, by their registry key. `params` is the cold launch's parameters.
   */
  async arrive({
    session,
    locale,
    label,
    username,
    password = null,
    globalSettings,
    extraRegistry,
    params,
  }) {
    const expectedServer = await seedUserSelect(session, locale);
    const global = {
      ...(username !== undefined ? { username, password } : {}),
      ...globalSettings,
    };
    if (Object.keys(global).length > 0 || extraRegistry !== undefined) {
      await odc.writeRegistry({
        values: {
          ...(Object.keys(global).length > 0 ? { [GLOBAL]: global } : {}),
          ...extraRegistry,
        },
      });
    }
    // hardRelaunch, not relaunch: only a confirmed cold start reads the seed, and a seed the
    // app never read leaves the suite silently driving a signed-IN app.
    await hardRelaunch({ params, reason: 'sign-in' });
    await assertSeedTookEffect(expectedServer, label);
  },

  // Conditions
  open,
  userRow,
  buttons: focusIn('#buttons'),
  quickConnect,
  manualLogin,
  /** The screen can be seen again after a Back, and nobody has signed in. */
  shown: shownAgain('UserSelect'),
  /** The address of the picture behind the picker satisfies `predicate`; `''` is no picture. */
  backdrop: (predicate) => fieldIs('#imageFader.uri', predicate, { from: 'scene' }),
  /** The app knows the server has a splash image to show. */
  splashOffered: fieldIs('server.isSplashscreenEnabled', (v) => v === true, { from: 'global' }),
  /** The user row holds tiles. */
  userRowFilled,
  /** The Quick Connect dialog shows a server-issued code, which a wait on it returns. */
  quickConnectCode: fieldIs(
    '#quickConnectCode.text',
    (v) => typeof v === 'string' && v.trim().length > 0,
    { from: 'scene' },
  ),
  /** The Quick Connect dialog holds `predicate`'s number of buttons. */
  dialogButtons: (predicate) => fieldIs('#buttonRow.getChildCount()', predicate, { from: 'scene' }),

  // Actions
  /** From the user picker, take Manual Login and wait for the sign-in screen. */
  async openManualLogin() {
    await see(open, { timeout: 30000, label: 'the user picker after a signed-out start' });
    await waitFocusInside('#buttons', {
      label: 'user picker buttons focused',
      timeout: 8000,
      interval: 300,
      action: walkFocusInto(Key.Down, '#buttons'),
    });
    // Quick Connect sits left of Manual Login only when the server enables it, so walk to the
    // button by id rather than by index.
    await waitFocused(manualLogin.arrived, {
      label: 'Manual Login focused',
      timeout: 8000,
      interval: 400,
      action: walkFocusUntil(Key.Right, manualLogin.arrived),
    });
    await sendKey(Key.Ok);
    await signIn.waitOpen();
  },
  /**
   * Walk Quick Connect into focus on the arrived picker.
   *
   * The button is REMOVED when the server reports Quick Connect disabled, so a missing one is a
   * fixture statement: it is checked before blaming focus.
   *
   * WALKED, not teleported. `UserRow.init()` takes focus, and UserSelect's ladder is one
   * unconditional Down (the `"down"` branch of `UserSelect.onKeyEvent()`), so pressing it
   * exercises the handler a viewer uses, where `odc.focusNode` would have skipped it. Guarded,
   * so a group that already holds focus is never pressed at.
   *
   * The gate on the group used to poll `#buttons.buttonFocused` until it read as a NUMBER, which
   * could not fail: `JRButtonGroup.bs` sets the field to 0 in `init()`, so it already answered
   * before focus moved and the wait returned on its first tick regardless of where focus was.
   * Focus arriving in the group is the real state, and it is the one `onGroupFocusChanged` acts
   * on to re-assert the index the walk below then drives.
   */
  async focusQuickConnect() {
    await see(userRowFilled, { timeout: 20000, label: 'user-select user row' });
    const buttonId = await getVal('#quickConnect.id');
    if (buttonId !== 'quickConnect') {
      // eslint-disable-next-line no-restricted-syntax -- a fail-fast that names its cause: nothing was pressed
      throw new Error(
        'UserSelect has no #quickConnect button — the probe removed it, so this server reports Quick Connect disabled',
      );
    }
    await waitFocusInside('#buttons', {
      label: 'user-select button group focused',
      timeout: 8000,
      interval: 300,
      action: walkFocusInto(Key.Down, '#buttons'),
    });
    // Quick Connect is index 0; walk left until we are on it. Guarded (press only while not
    // yet there) so a group that already answered is never perturbed.
    await waitFor('#buttons.buttonFocused', (n) => n === 0, {
      label: 'quick connect button focused',
      timeout: 8000,
      action: async () => {
        if ((await getVal('#buttons.buttonFocused')) !== 0) await sendKey(Key.Left);
      },
    });
  },
  /** From the picker as it opens: walk the row to the user `userId`, and wait for the focus. */
  async focusUser(userId) {
    await see(userRowFilled, { timeout: 30000, label: 'the users listed' });
    const count = await getActiveVal('#userRow.content.0.getChildCount()');
    const ids = await read(
      Object.fromEntries(
        Array.from({ length: count }, (_, i) => [`u${i}`, `#userRow.content.0.${i}.id`]),
      ),
    );
    const index = Object.values(ids).indexOf(userId);
    // eslint-disable-next-line no-restricted-syntax -- fail-fast, cause already named
    if (index < 0) throw new Error(`the user picker does not list the user, among ${count}`);
    await see(userRow, { label: 'the user row focused', timeout: 8000 });
    await scrollFocus({
      keyPath: '#userRow.rowItemFocused',
      target: index,
      forwardKey: Key.Right,
      backKey: Key.Left,
      select: (v) => v?.[1],
      read: getActiveVal,
      stepped: true,
      within: '#userRow',
      label: 'the user in the row',
    });
  },
  /** Press Right until `condition` (one of this screen's focus conditions) holds. */
  walkRightTo: (condition, label) =>
    waitFocused(condition.arrived, {
      label,
      timeout: 8000,
      interval: 400,
      action: walkFocusUntil(Key.Right, condition.arrived),
    }),

  // Reads
  /** The empty-list state in one batch: the heading, the message and whether each shows. */
  emptyList: () =>
    read({
      heading: '#selectUserLabel.text',
      message: '#emptyMessage.text',
      messageShown: '#emptyMessage.visible',
      rowShown: '#userRow.visible',
    }),
  /** How many user tiles the row holds. */
  userCount: () => getVal('#userRow.content.getChildCount()'),
  /** The Quick Connect button's id, `undefined` once the app removed the button. */
  quickConnectId: () => getActiveVal('#quickConnect.id'),
  /** The Quick Connect dialog's first button text and the index it focuses first. */
  async dialogDefault() {
    return read(
      { first: '#buttonRow.0.text', index: '#jrDialog.defaultButtonIndex' },
      { from: 'scene' },
    );
  },
});
