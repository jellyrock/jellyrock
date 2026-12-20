/**
 * The one image-readiness check: every capture and every menu wait asks the app which images
 * on screen are still loading, through `JRScene.readImageReadiness()` (compiled only into RTA
 * builds). The rule for what counts as on screen lives in the app, in
 * `source/utils/imageReadiness.bs`, so every screen and list gets it with no reader of its own.
 */
import { odc } from 'roku-test-automation';
// ODC lowercases the keys of a record returned whole; benchField reads them whatever the case.
import { benchField as field } from './bench.js';
import { diagnosedError, FAILURE_KINDS } from './diagnostics.js';
import { timed } from './step-timing.js';
import { sleep } from './steps.js';

/**
 * One read of the scene's images: `{ counted, countedInCells, pending, trackingEnabled }`, each
 * pending entry `{ id, subtype, status, uriPath }`. `undefined` when the app gave no answer (a
 * build without `ENABLE_RTA` returns invalid).
 */
export async function readImageReadiness() {
  const { value } = await odc.callFunc({
    base: 'scene',
    keyPath: '',
    funcName: 'readImageReadiness',
  });
  if (!value || typeof value !== 'object') return undefined;
  const pending = field(value, 'pending');
  return {
    counted: field(value, 'counted'),
    countedInCells: field(value, 'countedInCells'),
    trackingEnabled: field(value, 'trackingEnabled'),
    pending: Array.isArray(pending)
      ? pending.map((p) => ({
          id: field(p, 'id'),
          subtype: field(p, 'subtype'),
          status: field(p, 'status'),
          uriPath: field(p, 'uriPath'),
        }))
      : undefined,
  };
}

/** One read with nothing still loading and no list cell switched to tracking by this read. */
function quiet(read) {
  return (
    Number.isSafeInteger(read?.counted) &&
    Array.isArray(read.pending) &&
    read.pending.length === 0 &&
    read.trackingEnabled === 0
  );
}

/**
 * Whether the images have settled: two reads in a row are quiet and counted the same images.
 * One quiet read is not enough, because a list's cells change their `renderTracking` while it
 * lays out, so a read between layouts can count fewer images than the screen will show.
 */
export function imagesSettled(prev, cur) {
  return quiet(prev) && quiet(cur) && prev.counted === cur.counted;
}

/**
 * Poll until the images settle or `timeout` runs out, and say which: `{ settled, ms, last }`,
 * `ms` from the first read to the settling read (or to the limit) and `last` the last read.
 * It never throws on a miss and writes no failure record, so a test can report a screen whose
 * images did not settle without failing on it. Timed under `wait`.
 */
export function settleImages(label, { timeout = 8000 } = {}) {
  return timed('wait', async () => {
    const start = Date.now();
    let prev;
    let last;
    while (true) {
      last = await readImageReadiness();
      if (imagesSettled(prev, last)) return { settled: true, ms: Date.now() - start, last };
      prev = last;
      const tick = Math.max(0, Math.min(250, start + timeout - Date.now()));
      if (!tick) return { settled: false, ms: Date.now() - start, last };
      await sleep(tick);
    }
  });
}

/**
 * The failure for images that did not settle, through `diagnosedError`, its message naming
 * each image still pending (`id`, `subtype`, `status`, `uriPath`). `result` is what
 * `settleImages()` returned. Shared by `waitImagesPainted()` and a screen test's image gate,
 * so both fail the same way.
 */
export async function imagesNotPaintedError(label, { ms, last }) {
  return diagnosedError(
    `nav timed out waiting for ${label}: images painted (last=${JSON.stringify(last)})`,
    {
      kind: FAILURE_KINDS.WAIT_FOR_TIMEOUT,
      label: `${label}: images painted`,
      waitedMs: ms,
      observed: { keyPath: 'readImageReadiness()', last },
    },
  );
}

/**
 * Wait until every image on screen has loaded (or failed to its fallback icon). A timeout
 * throws through `imagesNotPaintedError()`. Returns the last read.
 */
export async function waitImagesPainted(label, { timeout = 8000 } = {}) {
  const result = await settleImages(label, { timeout });
  if (result.settled) return result.last;
  throw await imagesNotPaintedError(label, result);
}
