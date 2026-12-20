/**
 * Hold every scrolling title still for a screenshot.
 *
 * A focused title is a ScrollingLabel set to `repeatCount = -1`, which scrolls without end,
 * and no field reports the scroll's phase, so a shot can catch it mid-scroll. The app holds
 * every ScrollingLabel at `repeatCount = 0` (`JRScene.stillScrollingLabels()`, compiled only
 * into RTA builds): it reaches the cells of a row list, which RTA cannot address. A
 * capture-only write, like `showSyncPlayBadge()` in `scripts/capture-screenshots.js`: it
 * moves no focus and changes no visibility.
 */
import { odc } from 'roku-test-automation';

/**
 * Ask the app to hold every scrolling label still, right before a shot. Never throws and never
 * fails the shot: a build without `ENABLE_RTA` or a failed call prints one console line.
 *
 * @returns {Promise<number|undefined>} how many labels it held, or `undefined` with no answer
 */
export async function stillTitles() {
  try {
    const { value } = await odc.callFunc({
      base: 'scene',
      keyPath: '',
      funcName: 'stillScrollingLabels',
    });
    if (typeof value !== 'number') {
      console.log('  [still] skipped: the app gave no answer (a build without ENABLE_RTA?)');
      return undefined;
    }
    return value;
  } catch (err) {
    console.log(`  [still] skipped: ${String(err?.message ?? err).slice(0, 80)}`);
    return undefined;
  }
}
