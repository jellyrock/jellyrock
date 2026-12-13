/**
 * The app's wait: the spinner and "Still loading…" text `JRScene` draws from `AppWaitHost`'s
 * open waits, and the remote `AppWaitHost` holds while a start has no player yet. It is not a
 * routed screen, so it has no `arrive` and no `settled`.
 */
import { getVal } from '../steps.js';
import { fieldIs, focusIn, read } from '../verbs.js';

// locale/custom/en_US.json LabelStillLoading.
const STILL_LOADING = 'Still loading…';

export const appWait = Object.freeze({
  holdsRemote: focusIn('#appWaitHost'),
  spinnerGone: fieldIs('#spinner.visible', (v) => v === false, { from: 'scene' }),
  stillLoading: fieldIs('#loadingStageText.text', (v) => v === STILL_LOADING, { from: 'scene' }),
  /**
   * The text over the scene's own spinner (`JRScene`'s `loadingText`), which a screen's load
   * stages write. It is not `stillLoading`'s `#loadingStageText`.
   */
  sceneText: (predicate) => fieldIs('loadingText', predicate, { from: 'scene' }),
  /** Whether the scene's own spinner is up, and its text, in one batch. */
  sceneLoading: () => read({ loading: 'isLoading', text: 'loadingText' }, { from: 'scene' }),
  /** How many waits `AppWaitHost` holds open now, in one read. */
  async openWaitCount() {
    return Object.keys((await getVal('#appWaitHost.openWaits')) ?? {}).length;
  },
  /**
   * Whether the active screen can be seen: neither hidden (`visible`) nor faded out
   * (`opacity`), in one batch. An app wait hides it; a player's own wait does not.
   */
  async screenShows() {
    const { visible, opacity } = await read({ visible: 'visible', opacity: 'opacity' });
    return visible === true && opacity === 1;
  },
  shell: () =>
    read({ spinner: '#spinner.visible', remoteDisabled: 'isRemoteDisabled' }, { from: 'scene' }),
});
