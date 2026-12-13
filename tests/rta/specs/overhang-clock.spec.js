/**
 * The "Hide clock" setting (`uiDesignHideClock`) hides the overhang clock on every screen
 * that shows the overhang, not only on Home and Search. Screens declare `isClockVisible` and
 * JRScene's overhang controller projects it onto the shared overhang, ANDed with the user's
 * preference; a screen that declares nothing (Settings here) must still honor the setting.
 */
import { beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate } from '../lib/jellyfin.js';
import { home, overhang, settings } from '../lib/screens/index.js';
import { see } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];

let session;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
});

function launchHome(hideClock, label) {
  return home.arrive({
    session,
    locale: LOCALE,
    label,
    userSettings: hideClock ? { uiDesignHideClock: 'true' } : {},
  });
}

it('hides the clock on Home and on Settings when the setting is on', async () => {
  await launchHome(true, 'overhang-clock hidden');
  await see(overhang.clockWanted(false), { label: 'clock hidden on Home' });
  expect(await overhang.clockShown()).toBe(false);

  await settings.arrive();
  await see(overhang.clockWanted(false), { label: 'clock hidden on Settings' });
  expect(await overhang.clockShown()).toBe(false);
});

it('shows the clock on Home and on Settings when the setting is off', async () => {
  await launchHome(false, 'overhang-clock shown');
  expect(await overhang.clockWantedNow()).toBe(true);

  // The field already reads true before the view changes, so a wait would pass on its first
  // tick. settings.arrive() settles the screen first (its version-label gate and paint settle), by
  // which time an over-hiding projection would have run, so a plain read is the right check.
  await settings.arrive();
  expect(await overhang.clockWantedNow()).toBe(true);
  expect(await overhang.clockShown()).toBe(true);
});
