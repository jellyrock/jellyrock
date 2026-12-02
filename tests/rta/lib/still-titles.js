/**
 * Hold the focused cell's title still for a screenshot.
 *
 * The focused cell's title is a ScrollingLabel set to `repeatCount = -1` on focus, which
 * Roku's reference says "repeats continuously". No field reports the scroll's phase, so a
 * shot can catch the title mid-scroll. Setting `repeatCount = 0` draws it at rest, the
 * ellipsized state each cycle starts from. A capture-only override, like
 * `showSyncPlayBadge()` in `scripts/capture-screenshots.js`: it moves no focus.
 */
import { odc } from 'roku-test-automation';

/** Subtypes of a focused grid whose cells are addressed by content index. */
const GRID_SUBTYPES = Object.freeze(['JRMarkupGrid', 'MarkupGrid']);

/**
 * The `repeatCount` keyPaths of the focused cell's scrolling labels, built from what
 * `getFocusedNode({ includeNode: true })` returned. Empty when the focused node is not a
 * grid with a focused index. A RowList is empty too: its cells are not children RTA can
 * address (checked on a device), so there is nothing to build.
 *
 * @param {{keyPath?: string, node?: {subtype?: string, itemFocused?: number}}} focused
 * @returns {string[]}
 */
export function stillTitleKeyPaths(focused) {
  const node = focused?.node;
  if (!focused?.keyPath || !GRID_SUBTYPES.includes(node?.subtype)) return [];
  if (!Number.isInteger(node.itemFocused)) return [];
  return [`${focused.keyPath}.${node.itemFocused}.#itemText.repeatCount`];
}

/**
 * Set the focused cell's scrolling labels to `repeatCount = 0`, right before a shot. Never
 * throws and never fails the shot: focus outside a list does nothing, and a label that
 * does not resolve is skipped with one console line naming it. The keyPaths come from
 * `getFocusedNode`, so they are scene-based, not relative to the active view.
 */
export async function stillFocusedTitles() {
  const focused = await odc.getFocusedNode({ includeNode: true }).catch(() => null);
  const paths = stillTitleKeyPaths(focused);
  if (paths.length === 0) {
    if (Array.isArray(focused?.node?.rowItemFocused)) {
      console.log(
        `  [still] skipped ${focused.node.subtype}: a RowList's cells are not addressable by keyPath`,
      );
    }
    return;
  }
  for (const keyPath of paths) {
    try {
      const read = await odc.getValue({ base: 'scene', keyPath });
      if (!read?.found) {
        console.log(`  [still] skipped ${keyPath}: it did not resolve`);
        continue;
      }
      await odc.setValue({ base: 'scene', keyPath, value: 0 });
    } catch (err) {
      console.log(`  [still] skipped ${keyPath}: ${String(err?.message ?? err).slice(0, 80)}`);
    }
  }
}
