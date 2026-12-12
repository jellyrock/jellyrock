/**
 * The theme colors the app draws with come from the chosen theme, not from the seven
 * `uiThemeColor*` registry keys alone, and a choice in Settings applies the moment it is made.
 *
 * Signing in with a built-in theme applies that theme's colors even when the color keys hold
 * other values, and leaves those keys alone, so the custom colors survive for the day the user
 * picks Custom again. Custom reads the keys, and a user with no theme gets the JellyRock default.
 *
 * Picking a preset in Settings and then leaving it by the overhang (search opens over Settings,
 * so Settings' own exit never runs) restyles the next screen with the picked colors, shows no
 * "replace your custom colors" prompt, and leaves the custom keys as they were.
 *
 * The registry keys are seeded for each case and cleared when the file ends: the runner restores
 * the whole registry only at the end of the run, and a theme left behind would restyle every
 * later spec.
 */
import fs from 'node:fs';
import { afterAll, beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate } from '../lib/jellyfin.js';
import {
  seedHome,
  assertSeedTookEffect,
  clearUserSettings,
  userSettingValues,
} from '../lib/seed.js';
import { hardRelaunch } from '../lib/driver.js';
import { overhang, search, settings } from '../lib/screens/index.js';
import { Key, press, read, see } from '../lib/verbs.js';

// The menu labels this file walks by are English.
const LOCALE = 'en_US';

/** Each registry key that carries a color, with the Constants field the app draws it with. */
const COLOR_KEYS = Object.freeze({
  uiThemeColorPrimary: 'colorPrimary',
  uiThemeColorSecondary: 'colorSecondary',
  uiThemeColorBackgroundPrimary: 'colorBackgroundPrimary',
  uiThemeColorBackgroundSecondary: 'colorBackgroundSecondary',
  uiThemeColorTextPrimary: 'colorTextPrimary',
  uiThemeColorTextSecondary: 'colorTextSecondary',
  uiThemeColorTextDisabled: 'colorTextDisabled',
});
const THEME_KEYS = ['uiTheme', ...Object.keys(COLOR_KEYS)];

/** A color no preset in settings.json uses, so a preset and a custom value can never agree by chance. */
const CUSTOM_PRIMARY = '123ABC';

/** The entry for `name` in settings.json: it reads the file the app builds its menu from. */
function settingEntry(name) {
  const tree = JSON.parse(
    fs.readFileSync(new URL('../../../settings/settings.json', import.meta.url), 'utf8'),
  );
  const find = (nodes) => {
    for (const node of nodes) {
      if (node.settingName === name) return node;
      const found = node.children ? find(node.children) : undefined;
      if (found) return found;
    }
    return undefined;
  };
  return find(tree);
}

/** The uiTheme options from settings.json, the same file the app reads its presets from. */
const THEME_OPTIONS = settingEntry('uiTheme').options;
const presetOf = (id) => THEME_OPTIONS.find((o) => o.id === id).presetValues;

let session;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
});

/** Delete every theme key from the signed-in user's registry section. */
const clearThemeKeys = () => clearUserSettings(session.userId, THEME_KEYS);

afterAll(async () => {
  if (session) await clearThemeKeys();
});

/** Land signed in on a cold start with exactly these theme keys in the user's section. */
async function freshAppWithTheme(label, themeKeys) {
  // The seed's reset clears every theme key in the same write that lays `themeKeys` over it.
  const expectedServer = await seedHome(session, LOCALE, { userSettings: themeKeys });
  await hardRelaunch();
  await assertSeedTookEffect(expectedServer, label);
}

/** The seven Constants colors the app is drawing with, read in one batch, as `0x` strings. */
async function readConstants() {
  const names = Object.values(COLOR_KEYS);
  return read(Object.fromEntries(names.map((name) => [name, `constants.${name}`])), {
    from: 'global',
  });
}

/** What the seven Constants should read for a preset's values. */
function expectedConstants(presetValues) {
  return Object.fromEntries(
    Object.entries(COLOR_KEYS).map(([key, name]) => [name, `0x${presetValues[key].toUpperCase()}`]),
  );
}

/** The signed-in user's registry section. */
async function readUserSection() {
  return userSettingValues(session.userId, ['uiTheme', 'uiThemeColorPrimary']);
}

it('a built-in theme applies its own colors at sign-in and leaves the color keys alone', async () => {
  await freshAppWithTheme('theme preset over keys', {
    uiTheme: 'emerald',
    uiThemeColorPrimary: CUSTOM_PRIMARY,
  });

  const emerald = presetOf('emerald');
  expect(emerald.uiThemeColorPrimary, 'the seeded color is not the preset color').not.toBe(
    CUSTOM_PRIMARY,
  );
  expect(
    (await read({ primary: 'constants.colorPrimary' }, { from: 'global' })).primary,
    'emerald primary',
  ).toBe(`0x${emerald.uiThemeColorPrimary}`);
  expect(await readConstants(), 'every color is the preset color').toEqual(
    expectedConstants(emerald),
  );

  const section = await readUserSection();
  expect(section.uiThemeColorPrimary, 'the custom color survives under a preset').toBe(
    CUSTOM_PRIMARY,
  );
  expect(section.uiTheme).toBe('emerald');
});

it('the Custom theme applies the color keys', async () => {
  await freshAppWithTheme('theme custom', {
    uiTheme: 'custom',
    uiThemeColorPrimary: CUSTOM_PRIMARY,
  });

  expect(
    (await read({ primary: 'constants.colorPrimary' }, { from: 'global' })).primary,
    'the custom primary',
  ).toBe(`0x${CUSTOM_PRIMARY}`);
});

it('no theme and no color keys gives the JellyRock default', async () => {
  await freshAppWithTheme('theme default', {});

  expect(await readConstants(), 'every color is the JellyRock preset').toEqual(
    expectedConstants(presetOf('jellyrock')),
  );
});

it('a preset picked in Settings applies at once when search opens over Settings, with no prompt', async () => {
  await freshAppWithTheme('theme picked in settings', {
    uiTheme: 'custom',
    uiThemeColorPrimary: CUSTOM_PRIMARY,
  });
  const wanted = THEME_OPTIONS.find((o) => o.id === 'emerald');
  const preset = wanted.presetValues;
  expect(
    (await read({ primary: 'constants.colorPrimary' }, { from: 'global' })).primary,
    'starts on the custom primary',
  ).toBe(`0x${CUSTOM_PRIMARY}`);

  await settings.arrive();
  const index = await settings.pickRadio(['User Interface', 'General'], 'uiTheme', wanted.id);

  // Back out of the radio, the General group and the User Interface group, to the top menu.
  await settings.backFromRadio();
  expect(
    (await read({ checked: '#radioSetting.checkedItem' })).checked,
    'the option is checked',
  ).toBe(index);
  await settings.backToTop();

  // Up from the menu's first entry enters the overhang, on its first icon: SyncPlay for an
  // account that may use it, search otherwise. Settings' own exit never runs from here: search
  // opens over it.
  await settings.toFirstEntry();
  // Wait for the row (the user menu on Settings) before walking, so no Right can reach the
  // Settings menu if Up is slow.
  await press(Key.Up, {
    causes: overhang.inRow,
    timeout: 8000,
    interval: 250,
    label: 'the row from Settings',
  });
  await overhang.walkTo('searchIcon', 'Settings');
  await press(Key.Ok, {
    causes: search.open,
    timeout: 20000,
    interval: 250,
    label: 'search, opened from the overhang over Settings',
  });
  await see(search.keyboard, { label: 'the search keyboard' });

  expect(await readConstants(), `the colors are ${wanted.id}'s, not the custom ones`).toEqual(
    expectedConstants(preset),
  );
  expect(
    (await read({ id: '#jrDialog.id' }, { from: 'scene' })).id,
    'no confirm dialog appeared',
  ).toBeUndefined();

  const section = await readUserSection();
  expect(section.uiTheme, 'the pick was saved').toBe(wanted.id);
  expect(section.uiThemeColorPrimary, 'the custom color keys were not overwritten').toBe(
    CUSTOM_PRIMARY,
  );
});
