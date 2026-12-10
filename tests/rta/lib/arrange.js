/**
 * Set app state the remote cannot reach, such as a test hook or a server policy the app
 * caches, as `failRequests.js` does. A spec imports it as a setup module.
 *
 * It never moves focus: focus is walked (`tests/rta/CLAUDE.md`, "Focus is walked, never
 * teleported"). What it sets lives in app memory, so a relaunch clears it.
 *
 * `from` roots the keyPath: `'global'` at `m.global`, `'scene'` at the scene, `'active'` (the
 * default) at the active routed view, rooted as `readActive` in `steps.js` does.
 */
import { odc } from 'roku-test-automation';

const BASES = {
  global: (keyPath) => ({ base: 'global', keyPath }),
  scene: (keyPath) => ({ base: 'scene', keyPath }),
  active: (keyPath) => ({ base: 'global', keyPath: `activeRoutedView.${keyPath}` }),
};

export async function arrange(keyPath, value, { from = 'active' } = {}) {
  const root = BASES[from];
  if (!root) {
    throw new TypeError(
      `arrange(): from must be 'active', 'scene' or 'global', got ${String(from)}`,
    );
  }
  await odc.setValue({ ...root(keyPath), value });
}
