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
import http from 'node:http';
import os from 'node:os';
import sharp from 'sharp';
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

/** The dotted IPv4 address `ip` as a 32-bit unsigned number. */
function ipv4Number(ip) {
  return ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);
}

/**
 * This machine's IPv4 address on the subnet holding `deviceIp`, which the Roku can reach;
 * `undefined` when no interface is on that subnet.
 */
function addressFacing(deviceIp, interfaces = os.networkInterfaces()) {
  const device = ipv4Number(deviceIp);
  for (const addresses of Object.values(interfaces)) {
    for (const a of addresses ?? []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal) continue;
      const mask = ipv4Number(a.netmask);
      // `>>> 0` keeps the 32-bit result unsigned.
      if ((ipv4Number(a.address) & mask) >>> 0 === (device & mask) >>> 0) return a.address;
    }
  }
  return undefined;
}

/**
 * Run `body({ id, url, release })` with a plain Poster on the scene whose image the dev machine
 * holds back until `release()`: the one image whose loading a test can control, since list
 * cells load theirs straight from the server. The poster is removed afterwards, and the next
 * `startFrom()` restarts, since the scene had a node the app never made.
 *
 * With `{ poster: false }` no poster is added and the test loads `url` into a node of its own
 * (a backdrop); the next `startFrom()` still restarts, because the scene holds an image the
 * app never chose.
 */
export async function withHeldImage(body, { poster = true } = {}) {
  const deviceIp = process.env.ROKU_IP;
  const host = deviceIp ? addressFacing(deviceIp) : undefined;
  if (!host) {
    throw new Error(
      `withHeldImage(): no IPv4 address on this machine shares a subnet with ROKU_IP, so the device cannot fetch the held image`,
    );
  }
  const png = await sharp({
    create: { width: 120, height: 120, channels: 3, background: { r: 200, g: 60, b: 60 } },
  })
    .png()
    .toBuffer();
  let released = false;
  const waiting = [];
  const answer = (res) => res.writeHead(200, { 'Content-Type': 'image/png' }).end(png);
  const server = http.createServer((req, res) => {
    if (req.url !== '/held.png') {
      res.writeHead(404).end();
      return;
    }
    if (released) answer(res);
    else waiting.push(res);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '0.0.0.0', resolve);
  });
  const { port } = server.address();
  const id = `rta-held-${randomUUID()}`;
  const url = `http://${host}:${port}/held.png`;
  const release = () => {
    released = true;
    for (const res of waiting.splice(0)) answer(res);
  };
  try {
    if (poster) {
      await odc.createChild({
        base: 'scene',
        keyPath: '',
        subtype: 'Poster',
        fields: {
          id,
          width: 120,
          height: 120,
          translation: [96, 900],
          uri: url,
        },
      });
    }
    return await body({ id, url, release });
  } finally {
    if (poster) await odc.removeNode({ base: 'scene', keyPath: `#${id}` }).catch(() => {});
    server.closeAllConnections();
    await new Promise((resolve) => server.close(() => resolve()));
    const { invalidateLaunch } = await import('./launch.js');
    invalidateLaunch(
      poster
        ? 'a held-image poster was added to the scene'
        : 'a held image was loaded into the scene',
    );
  }
}
