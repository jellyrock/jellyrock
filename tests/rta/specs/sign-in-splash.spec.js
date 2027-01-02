/**
 * The server's splash image behind the user picker, and the setting that turns it off
 * (`UserSelect.applySplashscreen`).
 */
import { beforeAll, beforeEach, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate, getJson } from '../lib/jellyfin.js';
import { userPicker } from '../lib/screens/index.js';
import { see } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];

let session;
let hasSplash;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  const branding = await getJson(`${session.serverUrl}/Branding/Configuration`, {});
  hasSplash = branding.SplashscreenEnabled === true;
});

beforeEach((testCtx) => {
  if (!hasSplash) testCtx.skip('the server has no splash image turned on');
});

async function openPicker(globalSplashScreen) {
  await userPicker.arrive({
    session,
    locale: LOCALE,
    label: 'sign-in-splash',
    globalSettings: { globalSplashScreen },
  });
  await see(userPicker.open, { timeout: 30000, label: 'the user picker' });
  await see(userPicker.splashOffered, { timeout: 15000, label: 'the server offers its splash' });
}

it("shows the server's splash image behind the users", async () => {
  await openPicker('enabled');
  await see(
    userPicker.backdrop((uri) => uri?.startsWith(`${session.serverUrl}/Branding/Splashscreen`)),
    { timeout: 10000, label: 'the splash image' },
  );
}, 120000);

it('shows no splash image once the setting turns it off', async () => {
  await openPicker('disabled');
  await see(
    userPicker.backdrop((uri) => uri === ''),
    { for: 2000, label: 'no splash image' },
  );
}, 120000);
