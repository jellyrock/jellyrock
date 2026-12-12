/**
 * The Settings screen. Its version label is the arrival signal: it reads "v" and the version
 * once the screen is up.
 */
import { waitSettingsScreen } from '../nav.js';
import { read } from '../verbs.js';

const label = 'the Settings screen';

export const settings = Object.freeze({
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
});
