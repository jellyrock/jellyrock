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
import { firstMovie } from './jellyfin.js';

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

/**
 * The address a held image is requested from. It is in RFC 5737's TEST-NET-1 block, reserved for
 * documentation and assigned to no host, so the Roku's request is never answered and the image
 * stays loading until the Roku gives up (about half a minute). No machine serves anything, so
 * the check runs the same on a dev machine and in CI's isolated runner.
 */
const HELD_IMAGE_URL = 'http://192.0.2.1/held.png';

/**
 * Run `body({ id, url, release })` with an image the Roku cannot fetch, until `release()`: the
 * one image whose loading a test can control, since list cells load theirs straight from the
 * server. `release()` points the node at a movie image from the server, so the check sees a
 * pending image settle once a real one loads, not the held request finish. Pass the signed-in
 * `session` for that image.
 *
 * Without `load`, a plain Poster holds the image: it is added to the scene and removed
 * afterwards. With `load(url)` no poster is added, and the helper calls `load` with the held
 * URL and again, on `release()`, with the let-through URL (a backdrop's `uri`, for example).
 * `id` is the poster's id, `undefined` with `load`. The next `startFrom()` restarts either way,
 * since the scene held a node or an image the app never chose.
 */
export async function withHeldImage(body, { session, load } = {}) {
  if (!session) {
    throw new Error(
      'withHeldImage(): pass the signed-in session, to load the let-through image from the server',
    );
  }
  const movie = await firstMovie(session);
  if (movie.id === '') {
    throw new Error('withHeldImage(): the server has no movie whose image can be let through');
  }
  // The unique query keeps the Roku from answering from its texture cache.
  const letThroughUrl = `${session.serverUrl}/Items/${movie.id}/Images/Primary?maxWidth=120&rtaHeld=${randomUUID()}`;
  const id = load ? undefined : `rta-held-${randomUUID()}`;
  const point = load ?? ((url) => arrange(`#${id}.uri`, url, { from: 'scene' }));
  const release = async () => point(letThroughUrl);
  try {
    if (load) {
      await load(HELD_IMAGE_URL);
    } else {
      await odc.createChild({
        base: 'scene',
        keyPath: '',
        subtype: 'Poster',
        fields: {
          id,
          width: 120,
          height: 120,
          translation: [96, 900],
          uri: HELD_IMAGE_URL,
        },
      });
    }
    return await body({ id, url: HELD_IMAGE_URL, release });
  } finally {
    if (id) await odc.removeNode({ base: 'scene', keyPath: `#${id}` }).catch(() => {});
    const { invalidateLaunch } = await import('./launch.js');
    invalidateLaunch(
      id ? 'a held-image poster was added to the scene' : 'a held image was loaded into the scene',
    );
  }
}
