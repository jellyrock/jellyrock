/**
 * The Settings screen. Its version label is the arrival signal: it reads "v" and the version
 * once the screen is up.
 */
import { odc } from 'roku-test-automation';
import {
  navSettings,
  pickSettingsRadioOption,
  settingsMenuTitles,
  waitSettingsMenuHas,
  waitSettingsScreen,
  walkSettingsMenuTo,
} from '../nav.js';
import { fieldIs, focusIn, read } from '../verbs.js';

const label = 'the Settings screen';

export const settings = Object.freeze({
  /** Focus is inside the settings menu. */
  menu: focusIn('#settingsMenu'),
  /** The path above the menu (the group opened, "" at the top) satisfies `predicate`. */
  path: (predicate) => fieldIs('#path.text', predicate),
  /** From Home: the gear, through to the Settings screen settled. */
  arrive: () => navSettings(),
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
