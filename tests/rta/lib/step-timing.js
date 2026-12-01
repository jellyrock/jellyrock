/**
 * Step clock: where each RTA test's wall-clock time goes, by category.
 *
 * Categories: `relaunch` (`hardRelaunch`), `wait` (`waitFor`, `waitFocused`,
 * `waitFocusInside`), `pollSleep` (a `sleep` inside a wait), `sleep` (any other `sleep`),
 * `odc` (ODC client calls), `ecp` (ECP client calls) and `server` (Jellyfin requests).
 *
 * The categories overlap by design: a `relaunch` contains `wait`, `odc` and `ecp`, and a
 * `wait` contains `pollSleep` and `odc`. Each category counts wall-clock busy time (nested
 * or concurrent spans in one category count once), so the totals do not add up to a test's
 * time. The clock never throws into a test.
 *
 * Imports nothing from the RTA lib, so it cannot create an import cycle.
 */

/**
 * @param {() => number} [now]
 */
export function createStepClock(now = () => performance.now()) {
  /** @type {Map<string, {count: number, start: number, total: number}>} */
  const cats = new Map();
  const get = (category) => {
    let c = cats.get(category);
    if (!c) {
      c = { count: 0, start: 0, total: 0 };
      cats.set(category, c);
    }
    return c;
  };
  const enter = (category) => {
    const c = get(category);
    if (c.count === 0) c.start = now();
    c.count += 1;
  };
  const exit = (category) => {
    const c = get(category);
    if (c.count <= 0) return;
    c.count -= 1;
    if (c.count === 0) c.total += now() - c.start;
  };
  return {
    enter,
    exit,
    async timed(category, fn) {
      enter(category);
      try {
        return await fn();
      } finally {
        exit(category);
      }
    },
    isActive: (category) => (cats.get(category)?.count ?? 0) > 0,
    totals() {
      const out = {};
      const t = now();
      for (const [category, c] of cats) {
        const ms = c.total + (c.count > 0 ? t - c.start : 0);
        out[category] = Math.round(ms);
      }
      return out;
    },
  };
}

export const stepClock = createStepClock();
export const timed = (category, fn) => stepClock.timed(category, fn);
export const isActive = (category) => stepClock.isActive(category);

const MARK = Symbol.for('jellyrock.stepTiming');
const SKIPPED = new Set([
  'constructor',
  'setConfig',
  'getConfig',
  'getRtaConfig',
  'normalizeOptions',
]);

/**
 * Replace each method on `client`'s prototype with a wrapper that times promise results
 * under `category`. A non-promise result is returned untouched; a second call is a no-op.
 */
export function instrumentClient(client, category, clock = stepClock) {
  if (client[MARK]) return client;
  const proto = Object.getPrototypeOf(client);
  for (const name of Object.getOwnPropertyNames(proto)) {
    if (SKIPPED.has(name) || typeof proto[name] !== 'function') continue;
    const original = proto[name];
    client[name] = function (...args) {
      clock.enter(category);
      let result;
      try {
        result = original.apply(this, args);
      } catch (err) {
        clock.exit(category);
        throw err;
      }
      if (result && typeof result.then === 'function') {
        return result.finally(() => clock.exit(category));
      }
      clock.exit(category);
      return result;
    };
  }
  Object.defineProperty(client, MARK, { value: true });
  return client;
}

/** Per category `after - before`, for the keys of `after`, with zeros dropped. */
export function diffTotals(after, before) {
  const out = {};
  for (const [k, v] of Object.entries(after)) {
    const d = v - (before?.[k] ?? 0);
    if (d !== 0) out[k] = d;
  }
  return out;
}
