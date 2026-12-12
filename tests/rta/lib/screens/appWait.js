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
  /** How many waits `AppWaitHost` holds open now, in one read. */
  async openWaitCount() {
    return Object.keys((await getVal('#appWaitHost.openWaits')) ?? {}).length;
  },
  shell: () =>
    read({ spinner: '#spinner.visible', remoteDisabled: 'isRemoteDisabled' }, { from: 'scene' }),
});
