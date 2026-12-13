/**
 * Two whole-tree reads of the app's node tree. `nodeCensus` is the leak gate's census:
 * `getRootsCount` counts unparented nodes (`m.top.getRoots()`) and `getAllCount` counts every
 * node (`getAll()`). `assertOneScreenShowing` is the screen-swap check: one `storeNodeReferences`
 * read that throws `screens-stacked` unless exactly one routed view shows. A spec imports it as a
 * setup module.
 */
import { odc } from 'roku-test-automation';
import { diagnosedError, FAILURE_KINDS } from './diagnostics.js';

/** Both node censuses, read one after the other: `roots` from `getRootsCount`, `all` from `getAllCount`. */
export async function nodeCensus() {
  const roots = await odc.getRootsCount();
  const all = await odc.getAllCount();
  return { roots, all };
}

/**
 * The routed views a census shows: children of the router's `viewTarget` whose `visible`
 * is not false. `null` when the census has no `viewTarget`. Pure, so it has tests that
 * need no device.
 *
 * `visible`, not `opacity`: the screen swap hides a covered view by `visible`
 * (`JRScreen.hideCovered`), and `opacity` belongs to `AppWaitHost`, which hides a screen
 * that is still the active one while a playback start runs.
 */
export function showingRoutedViews(flatTree) {
  const nodes = flatTree ?? [];
  const target = nodes.find((n) => n.id === 'viewTarget');
  if (!target) return null;
  return nodes.filter((n) => n.parentRef === target.ref && n.visible !== false);
}

/**
 * Throws unless exactly one routed view is showing. Call it once a screen has loaded.
 *
 * Every route suspends with `"show"`, so sgRouter leaves a covered view on screen and only
 * `JRScene.onActiveRoutedViewChanged()` hides it, when the incoming view publishes itself as
 * `activeRoutedView`. A view that never publishes (one that overrides `onViewOpen`, or does
 * not extend `JRScreen`) would leave the screen it covers showing beneath it, and every gate
 * that reads the active view would still pass. One census answers it, from the same call
 * the resolution audit uses (`lib/resolution.js`).
 */
export async function assertOneScreenShowing(label) {
  const census = await odc.storeNodeReferences({ nodeRefKey: 'screenSwap' });
  const showing = showingRoutedViews(census?.flatTree);
  if (showing?.length === 1) return;
  const subtypes = showing ? showing.map((n) => n.subtype) : null;
  throw await diagnosedError(
    showing
      ? `${label}: ${showing.length} routed views showing, expected 1 (${subtypes.join(', ')})`
      : `${label}: no viewTarget in the scene`,
    { kind: FAILURE_KINDS.SCREENS_STACKED, label, observed: { showing: subtypes } },
  );
}
