/**
 * The Settings screen. Its version label is the arrival signal: it reads "v" and the version
 * once the screen is up.
 */
import { odc } from 'roku-test-automation';
import {
  navSettings,
  openSettingsFromGear,
  pickSettingsRadioOption,
  settingsMenuTitles,
  waitSettingsMenuHas,
  waitSettingsScreen,
  walkSettingsMenuTo,
} from '../nav.js';
import { getActiveVal, scrollFocus } from '../steps.js';
import { fieldIs, focusIn, Key, press, read, see } from '../verbs.js';

const label = 'the Settings screen';

const menu = focusIn('#settingsMenu');
const path = (predicate) => fieldIs('#path.text', predicate);

export const settings = Object.freeze({
  /** Focus is inside the settings menu. */
  menu,
  /** The path above the menu (the group opened, "" at the top) satisfies `predicate`. */
  path,
  /** From Home: the gear, through to the Settings screen settled. */
  arrive: () => navSettings(),
  /**
   * From a screen's content, Option through to the Settings screen: the screen's page menu
   * first when it has one, then All settings.
   */
  openWithOptions: () => openSettingsFromGear({ key: Key.Option }),
  /** From the menu, open each group, open the setting and press OK on `optionId`; returns its index. */
  pickRadio: (groups, settingName, optionId) =>
    pickSettingsRadioOption(groups, settingName, optionId),
  /** Walk the menu to the entry titled `title`. */
  walkTo: (title) => walkSettingsMenuTo(title),
  /** The titles of the menu now showing, in order. */
  titles: () => settingsMenuTitles(),
  /** The menu now showing lists `title`. */
  menuHas(title, label = `the settings menu lists "${title}"`) {
    return Object.freeze({
      label,
      async met() {
        return (await settingsMenuTitles()).includes(title);
      },
      wait: (opts = {}) => waitSettingsMenuHas(title, opts.label ?? label),
    });
  },
  open: Object.freeze({
    label,
    async met() {
      const { text } = await read({ text: '#versionLabel.text' }, { from: 'scene' });
      return typeof text === 'string' && /^v/.test(text);
    },
    wait: () => waitSettingsScreen(),
  }),
  /**
   * Back from a radio list to the menu it was opened from. `#radioSetting` is a sibling of
   * `#settingsMenu`, so `menu` starts false.
   */
  backFromRadio: () => press(Key.Back, { causes: menu, label: 'the menu after the pick' }),
  /**
   * From a setting's group menu two levels down, Back to the top menu. It waits on the path,
   * since focus never leaves `#settingsMenu`.
   */
  async backToTop() {
    await press(Key.Back, {
      causes: path((t) => typeof t === 'string' && t !== '' && !t.includes(' / ')),
      label: 'back in the User Interface group',
    });
    await press(Key.Back, { causes: path((t) => t === ''), label: 'back at the top menu' });
    await see(menu, { label: 'the top menu' });
  },
  /**
   * Walk the menu to its first entry. Stepped and held inside the menu, because a surplus Up
   * from entry 0 enters the overhang.
   */
  toFirstEntry: () =>
    scrollFocus({
      keyPath: '#settingsMenu.itemFocused',
      target: 0,
      forwardKey: Key.Down,
      backKey: Key.Up,
      read: getActiveVal,
      stepped: true,
      within: '#settingsMenu',
      label: 'the first menu entry',
    }),
  /** The version label's text, read once: undefined while the screen is not up. */
  async versionLabel() {
    const { text } = await read({ text: '#versionLabel.text' }, { from: 'scene' });
    return text;
  },
  /**
   * What Settings does after a theme or language change (`performSettingsExit` calls
   * `SceneManager.reloadHome`). A call, not a walk to the Theme setting: the reload under test
   * starts at that call, and a theme changed by a test would restyle every later spec in the
   * run, since the runner restores the registry only when the run ends.
   */
  reloadHomeAsAfterThemeChange: () =>
    odc.callFunc({ base: 'global', keyPath: 'sceneManager', funcName: 'reloadHome' }),
});
