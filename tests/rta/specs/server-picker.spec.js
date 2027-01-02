/**
 * The server picker's list: what deleting a saved server leaves, on screen and in the registry.
 */
import { beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate } from '../lib/jellyfin.js';
import { serverPicker } from '../lib/screens/index.js';
import { Key, press, see } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];
// A TEST-NET address (RFC 5737), never routed: nothing here connects to it.
const OTHER = {
  serverName: 'RTA other server',
  serverId: '00000000000000000000000000000001',
  serverUrl: 'http://192.0.2.1:8096',
};

let session;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
});

/** Delete the focused saved server with the options panel, leaving `count` in the list. */
async function deleteFocused(count) {
  await press(Key.Option, { causes: serverPicker.deletePanel, label: 'the options panel' });
  await press(Key.Ok, { causes: serverPicker.listed(count), label: `${count} left in the list` });
}

it('deleting a saved server keeps the list usable, and deleting the last one moves to the address box', async () => {
  await serverPicker.arrive({ session, locale: LOCALE, label: 'server-picker', others: [OTHER] });
  await see(serverPicker.listed(2), { label: 'both saved servers listed' });

  await deleteFocused(1);
  await see(serverPicker.picker, { label: 'focus on the server left' });
  expect(await serverPicker.firstServerName()).toBe(OTHER.serverName);
  expect(await serverPicker.savedServerIds()).toEqual([OTHER.serverId]);

  await deleteFocused(0);
  await see(serverPicker.addressBox, { label: 'focus on the address box' });
  expect(await serverPicker.savedServerIds()).toEqual([]);

  // The screen still answers the remote, and Back does not return to the empty list.
  await press(Key.Down, { causes: serverPicker.submit, label: 'Submit from the address box' });
  await press(Key.Back, { causes: serverPicker.addressBox, label: 'the address box after Back' });
}, 120000);
