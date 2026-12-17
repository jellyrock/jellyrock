/**
 * The server picker (`SetServerScreen`): the saved servers and the address field, with Submit.
 * `arrive()` seeds a saved server, hard-relaunches and waits for the picker with its saved server
 * focused. It has no `settled`: none of the sign-in views publishes `rtaReady` to `waitSettled()`.
 */
import { hardRelaunch } from '../driver.js';
import { arrange } from '../arrange.js';
import { assertSeedTookEffect, GLOBAL, seedServerSelect } from '../seed.js';
import { press as sendKey } from '../steps.js';
import { fieldFrom, fieldIs, focusIn, Key, nonEmpty, see } from '../verbs.js';
import { readRegistrySection, registryField, shownAgain } from './signIn.js';

const open = fieldIs('subtype()', (v) => v === 'SetServerScreen');
const picker = focusIn('#serverPicker');

export const serverPicker = Object.freeze({
  async arrive({ session, locale, label }) {
    const expectedServer = await seedServerSelect(session, locale);
    await hardRelaunch({ reason: 'sign-in' }); // never plain relaunch: only hardRelaunch confirms the cold start
    await assertSeedTookEffect(expectedServer, label);
    await see(open, { timeout: 30000, label: 'the server picker' });
    await see(picker, { timeout: 15000, interval: 300, label: 'the saved server focused' });
  },

  // Conditions
  open,
  picker,
  submit: focusIn('#buttons'),
  /** The screen can be seen again after a Back, and nobody has signed in. */
  shown: shownAgain('SetServerScreen'),
  /** The registry holds a server (`server.UpdateURL` saved it). */
  savedServer: fieldFrom('server', nonEmpty, registryField(GLOBAL)),
  /** The title of the picker's content node satisfies `predicate`. */
  contentTitle: (predicate) => fieldIs('#serverPicker.content.title', predicate, { from: 'scene' }),

  // Actions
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
  /** The server the registry holds, `undefined` when none is saved. */
  savedServerValue: async () => (await readRegistrySection(GLOBAL)).server,
});
