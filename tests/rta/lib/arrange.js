/**
 * Set app state the remote cannot reach, such as a test hook or a server policy the app
 * caches, as `failRequests.js` does. A spec imports it as a setup module.
 *
 * It never moves focus: focus is walked (`tests/rta/lib/CLAUDE.md`, "Focus is walked, never
 * teleported"). What it sets lives in app memory, so a relaunch clears it.
 *
 * `from` roots the keyPath: `'global'` at `m.global`, `'scene'` at the scene, `'active'` (the
 * default) at the active routed view, rooted as `readActive` in `steps.js` does.
 *
 * A `startFrom()` start restarts after an `m.global` write it does not compare.
 */
import { randomUUID } from 'node:crypto';
import { odc } from 'roku-test-automation';

const BASES = {
  global: (keyPath) => ({ base: 'global', keyPath }),
  scene: (keyPath) => ({ base: 'scene', keyPath }),
  active: (keyPath) => ({ base: 'global', keyPath: `activeRoutedView.${keyPath}` }),
};

/** The `m.global` keyPaths `arrange()` wrote since `startFrom()` last took them (`launch.js`). */
const globalWrites = new Set();

/** Return the `m.global` keyPaths written since the last call, and forget them. */
export function takeGlobalWrites() {
  const written = [...globalWrites];
  globalWrites.clear();
  return written;
}

export async function arrange(keyPath, value, { from = 'active' } = {}) {
  const root = BASES[from];
  if (!root) {
    throw new TypeError(
      `arrange(): from must be 'active', 'scene' or 'global', got ${String(from)}`,
    );
  }
  if (from === 'global') globalWrites.add(keyPath);
  await odc.setValue({ ...root(keyPath), value });
}

/**
 * Ask the scene to open the route `path`, as `JRScene.routerNavigate` does for the main-thread
 * callers that request one: the seam no remote key reaches. It never moves focus.
 */
export async function requestRoute(path) {
  await odc.callFunc({
    base: 'scene',
    keyPath: '',
    funcName: 'routerNavigate',
    funcParams: [path],
  });
}

export function arrangeVideoSeek(itemId, seconds) {
  return arrange(`#${itemId}.seek`, seconds, { from: 'scene' });
}

export async function withSyntheticOverlayDialog({ title, message }, body) {
  if ((await odc.getValue({ base: 'scene', keyPath: '#jrDialog.id' })).found) {
    throw new Error('Cannot create a synthetic overlay while #jrDialog is open');
  }
  const fixtureId = `rta-overlay-${randomUUID()}`;
  await odc.createChild({
    base: 'scene',
    keyPath: '',
    subtype: 'JRDialog',
    fields: { id: fixtureId, title, message },
  });
  let target = { base: 'scene', keyPath: `#${fixtureId}` };
  const failures = [];
  let result;
  try {
    // Keep the original node reference even if the app replaces the overlay during the body.
    const { flatTree } = await odc.storeNodeReferences({ nodeRefKey: fixtureId });
    const fixture = flatTree.find((node) => node.id === fixtureId);
    if (!fixture) throw new Error('Cannot find the synthetic overlay after creating it');
    target = { base: 'nodeRef', nodeRefKey: fixtureId, keyPath: String(fixture.ref) };
    await odc.setValue({ ...target, keyPath: `${target.keyPath}.id`, value: 'jrDialog' });
    result = await body();
  } catch (error) {
    failures.push(error);
  }
  try {
    await odc.removeNode(target);
  } catch (error) {
    failures.push(error);
  }
  try {
    await odc.deleteNodeReferences({ nodeRefKey: fixtureId });
  } catch (error) {
    failures.push(error);
  }
  if (failures.length) {
    const [first, ...secondary] = failures;
    for (const error of secondary) console.error('Synthetic overlay cleanup failed:', error);
    throw first;
  }
  return result;
}
