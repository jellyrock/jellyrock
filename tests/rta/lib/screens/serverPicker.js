/**
 * The server picker (`SetServerScreen`): the saved servers and the address field, with Submit.
 * `arrive()` seeds the saved servers (the session's own unless `servers` names others),
 * hard-relaunches and waits for the picker with its first server focused. It has no `settled`: none of the sign-in views
 * publishes `rtaReady` to `waitSettled()`.
 */
import { hardRelaunch } from '../driver.js';
import { arrange } from '../arrange.js';
import { assertSeedTookEffect, GLOBAL, seedServerSelect } from '../seed.js';
import { getActiveVal, press as sendKey, scrollFocus } from '../steps.js';
import { fieldFrom, fieldIs, focusIn, Key, nonEmpty, press, read, see } from '../verbs.js';
import { readRegistrySection, registryField, shownAgain } from './signIn.js';

const open = fieldIs('subtype()', (v) => v === 'SetServerScreen');
const picker = focusIn('#serverPicker');
const addressBox = focusIn('#serverUrlContainer');

export const serverPicker = Object.freeze({
  async arrive({ session, locale, label, servers = [session] }) {
    const expectedServer = await seedServerSelect(servers, locale);
    await hardRelaunch({ reason: 'sign-in' }); // never plain relaunch: only hardRelaunch confirms the cold start
    await assertSeedTookEffect(expectedServer, label);
    await see(open, { timeout: 30000, label: 'the server picker' });
    await see(picker, { timeout: 15000, interval: 300, label: 'the first server focused' });
  },

  // Conditions
  open,
  picker,
  addressBox,
  submit: focusIn('#buttons'),
  /** The options panel is open, on **Delete Saved**. */
  deletePanel: focusIn('#panelList'),
  /** The picker lists `count` servers. */
  listed: (count) => fieldIs('#serverPicker.content.getChildCount()', (n) => n === count),
  /** The screen can be seen again after a Back, and nobody has signed in. */
  shown: shownAgain('SetServerScreen'),
  /** The registry holds a server (`server.UpdateURL` saved it). */
  savedServer: fieldFrom('server', nonEmpty, registryField(GLOBAL)),
  /** The title of the picker's content node satisfies `predicate`. */
  contentTitle: (predicate) => fieldIs('#serverPicker.content.title', predicate, { from: 'scene' }),

  // Actions
  /** From the focused picker, which lists `count` servers: down to the address box. */
  async walkToAddressBox(count) {
    await scrollFocus({
      keyPath: '#serverPicker.itemFocused',
      target: count - 1,
      forwardKey: Key.Down,
      backKey: Key.Up,
      read: getActiveVal,
      stepped: true,
      within: '#serverPicker',
      label: 'the last server in the list',
    });
    await press(Key.Down, { causes: addressBox, label: 'the address box' });
  },
  /**
   * From the focused address box: open Roku's keyboard, enter `address` and close it with OK. The
   * keyboard's own keys are Roku's and the app's part starts at its OK, so both go through ODC.
   */
  async enterAddress(address) {
    await press(Key.Ok, {
      causes: fieldIs('dialog.dialogId', (id) => id === 'server-address', { from: 'scene' }),
      label: 'the address keyboard',
      timeout: 10000,
    });
    await arrange('dialog.text', address, { from: 'scene' });
    await arrange('dialog.buttonSelected', 0, { from: 'scene' });
    await see(
      fieldIs('serverUrl', (url) => url === address),
      { label: 'the address in its box' },
    );
  },
  /**
   * Write `value` as the content node's title. The re-scan replaces the content node, so the
   * marker going away is the scan's only readable signal.
   */
  markContent: (value) => arrange('#serverPicker.content.title', value, { from: 'scene' }),
  /**
   * Back starts a re-scan and keeps focus on the picker, OK fills the address and moves to
   * Submit, OK on Submit opens the connect wait. The keys are unconfirmed on purpose:
   * confirming each would let the scan end before the connect starts, and the case would pass
   * without testing anything.
   */
  async connectDuringRescan() {
    await sendKey(Key.Back);
    await sendKey(Key.Ok);
    await sendKey(Key.Ok);
  },

  // Reads
  /** The name of the first server the picker lists. */
  firstServerName: async () => (await read({ name: '#serverPicker.content.0.name' })).name,
  /** The ids of the saved servers the registry holds, in order. */
  async savedServerIds() {
    const saved = (await readRegistrySection(GLOBAL)).saved_servers;
    // BrightScript lowercases the keys of a list the app itself saves (`FormatJson()`).
    const { serverList, serverlist } = JSON.parse(saved);
    return (serverlist ?? serverList).map(({ id }) => id);
  },
  /** The server the registry holds, `undefined` when none is saved. */
  savedServerValue: async () => (await readRegistrySection(GLOBAL)).server,
});
