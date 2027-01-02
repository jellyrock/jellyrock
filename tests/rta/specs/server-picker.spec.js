/**
 * The server picker: a server found on the network, one typed by hand, and the saved ones, which
 * stay in the list until they are deleted.
 */
import { beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { answerSearches, serversOnNetwork } from '../lib/discovery.js';
import { authenticate } from '../lib/jellyfin.js';
import { serverPicker, userPicker } from '../lib/screens/index.js';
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

const arrive = (servers) =>
  serverPicker.arrive({ session, locale: LOCALE, label: 'server-picker', servers });

/** Skip where another server answers the search: the list then holds more than the test put there. */
async function needsOwnList(testCtx) {
  if ((await serversOnNetwork()).length > 0)
    testCtx.skip('a Jellyfin server on this network answers the search');
}

/** From Submit focused: connect, which opens the user picker. */
const connect = () =>
  press(Key.Ok, { causes: userPicker.open, label: 'the user picker', timeout: 45000 });

it('a server found on the network is listed, and picking it connects and saves it', async (testCtx) => {
  if (process.env.CI) testCtx.skip("CI's runner cannot hear a search of its network");
  await needsOwnList(testCtx);
  const answers = await answerSearches(session);
  try {
    await arrive([]);
  } finally {
    answers.close();
    // Read first when the list stays empty: a firewall here may block UDP port 7359.
    expect(answers.heard(), 'searches from the Roku that reached this machine').toBeGreaterThan(0);
  }
  expect(await serverPicker.firstServerName()).toBe(session.serverName);
  expect(await serverPicker.savedServerIds(), 'not saved until it is used').toEqual([]);

  await press(Key.Ok, { causes: serverPicker.submit, label: 'Submit focused' });
  await connect();
  expect(await serverPicker.savedServerIds()).toEqual([session.serverId]);
}, 120000);

it('a server typed by hand connects, and is in the list with the saved ones', async (testCtx) => {
  await needsOwnList(testCtx);
  await arrive([OTHER]);
  await serverPicker.walkToAddressBox(1);
  await serverPicker.enterAddress(session.serverUrl.replace(/^https?:\/\//, ''));
  await press(Key.Down, { causes: serverPicker.submit, label: 'Submit focused' });
  await connect();
  expect(await serverPicker.savedServerIds()).toEqual([OTHER.serverId, session.serverId]);

  await press(Key.Back, { causes: serverPicker.open, label: 'the server picker', timeout: 15000 });
  await see(serverPicker.listed(2), { label: 'both servers listed', timeout: 15000 });
  await see(serverPicker.picker, { label: 'focus on the first of them' });
}, 120000);

/** Delete the focused saved server with the options panel, leaving `count` in the list. */
async function deleteFocused(count) {
  await press(Key.Option, { causes: serverPicker.deletePanel, label: 'the options panel' });
  await press(Key.Ok, { causes: serverPicker.listed(count), label: `${count} left in the list` });
}

/** Mark the list, so `searched` holds once a search of the network has ended and rebuilt it. */
const MARKER = 'before-search';
const searched = serverPicker.contentTitle((title) => title !== MARKER);

it('deleting a saved server keeps the list usable, and deleting the last one searches from the address box', async (testCtx) => {
  await needsOwnList(testCtx);
  await arrive([session, OTHER]);
  await see(serverPicker.listed(2), { label: 'both saved servers listed' });

  await deleteFocused(1);
  await see(serverPicker.picker, { label: 'focus on the server left' });
  expect(await serverPicker.firstServerName()).toBe(OTHER.serverName);
  expect(await serverPicker.savedServerIds()).toEqual([OTHER.serverId]);

  await serverPicker.markContent(MARKER);
  await deleteFocused(0);
  await see(serverPicker.addressBox, { label: 'focus on the address box' });
  expect(await serverPicker.savedServerIds()).toEqual([]);
  await see(searched, { timeout: 15000, label: 'the search after the last delete ended' });
  await see(serverPicker.addressBox, { label: 'focus still on the address box' });

  await serverPicker.markContent(MARKER);
  await press(Key.Up, { causes: searched, timeout: 15000, label: 'Up searched again' });
  await see(serverPicker.addressBox, { label: 'the address box after that search' });

  // The screen still answers the remote, and Back does not return to the empty list.
  await press(Key.Down, { causes: serverPicker.submit, label: 'Submit from the address box' });
  await press(Key.Back, { causes: serverPicker.addressBox, label: 'the address box after Back' });
}, 120000);
