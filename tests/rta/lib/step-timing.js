/**
 * Step clock: where each RTA test's wall-clock time goes, by category.
 *
 * Categories: `relaunch` (`hardRelaunch`), `wait` (`waitFor`, `waitFocused`,
 * `waitFocusInside`), `sleep` (every `sleep()`, polling ticks and fixed pauses alike),
 * `reset` (`startFrom` returning to Home instead of restarting), `odc` (ODC client calls),
 * `ecp` (ECP client calls) and `server` (Jellyfin requests). `relaunch`, `reset` and `sleep`
 * also record per call site (`sites`), and `sites.sleep` tells a polling tick from a fixed
 * pause by line.
 *
 * The categories overlap by design: a `relaunch` contains `wait`, `odc` and `ecp`, and a
 * `wait` contains `sleep` and `odc`. Each category counts wall-clock busy time (nested
 * or concurrent spans in one category count once), so the totals do not add up to a test's
 * time. `calls` counts one per outermost span. A site's time is its own spans' durations,
 * so sites can overlap. The clock never throws into a test.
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
    if (c.count === 0) {
      c.start = now();
      calls.set(category, (calls.get(category) ?? 0) + 1);
    }
    c.count += 1;
  };
  /** @type {Map<string, number>} */
  const calls = new Map();
  /** @type {Map<string, Map<string, {ms: number, calls: number}>>} */
  const sites = new Map();
  const exit = (category) => {
    const c = get(category);
    if (c.count <= 0) return;
    c.count -= 1;
    if (c.count === 0) c.total += now() - c.start;
  };
  const timed = async (category, fn) => {
    enter(category);
    try {
      return await fn();
    } finally {
      exit(category);
    }
  };
  const timedAt = async (category, site, fn) => {
    const t0 = now();
    try {
      return await timed(category, fn);
    } finally {
      let bySite = sites.get(category);
      if (!bySite) {
        bySite = new Map();
        sites.set(category, bySite);
      }
      const s = bySite.get(site) ?? { ms: 0, calls: 0 };
      s.ms += now() - t0;
      s.calls += 1;
      bySite.set(site, s);
    }
  };
  const totals = () => {
    const out = {};
    const t = now();
    for (const [category, c] of cats) {
      const ms = c.total + (c.count > 0 ? t - c.start : 0);
      out[category] = Math.round(ms);
    }
    return out;
  };
  const snapshot = () => {
    const siteOut = {};
    for (const [category, bySite] of sites) {
      siteOut[category] = {};
      for (const [site, v] of bySite) {
        siteOut[category][site] = { ms: Math.round(v.ms), calls: v.calls };
      }
    }
    return { ms: totals(), calls: Object.fromEntries(calls), sites: siteOut };
  };
  return { enter, exit, timed, timedAt, totals, snapshot };
}

export const stepClock = createStepClock();
export const timed = (category, fn) => stepClock.timed(category, fn);
export const timedAt = (category, site, fn) => stepClock.timedAt(category, site, fn);

/** The launch recorder the RTA test setup installs; nothing records outside a test run. */
let launchRecorder = null;

/** Install the function that writes each `launch` record (`env-setup.js` does, per worker). */
export function setLaunchRecorder(fn) {
  launchRecorder = fn;
}

/** Hand one launch verdict to the recorder. A timing record must never fail a test. */
export function recordLaunch(entry) {
  try {
    launchRecorder?.(entry);
  } catch (err) {
    console.warn(`[rta] launch record: ${err?.message ?? err}`);
  }
}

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

/**
 * The call site of a wrapper's caller, as `<repo-relative path>:<line>`. Call it directly
 * in the wrapper's own body: frame 0 is the `Error` line, 1 is this function, 2 is the
 * wrapper and 3 is the wrapper's caller. Returns `'unknown'` when the frame is missing or
 * does not parse. Never throws.
 */
export function callerSite(depth = 3) {
  try {
    const frame = new Error().stack?.split('\n')[depth];
    const m = frame?.match(/\(?([^()\s]+):(\d+):\d+\)?\s*$/);
    if (!m) return 'unknown';
    let file = m[1].replace(/^file:\/\//, '');
    const cwd = `${process.cwd()}/`;
    if (file.startsWith(cwd)) file = file.slice(cwd.length);
    return `${file}:${m[2]}`;
  } catch {
    return 'unknown';
  }
}

const subtract = (after, before) => {
  const out = {};
  for (const [k, v] of Object.entries(after ?? {})) {
    const d = v - (before?.[k] ?? 0);
    if (d !== 0) out[k] = d;
  }
  return out;
};

/** `after - before` in the shape of `snapshot()`, with zero entries and empty objects dropped. */
export function diffSnapshot(after, before) {
  const sites = {};
  for (const [category, bySite] of Object.entries(after?.sites ?? {})) {
    const out = {};
    for (const [site, v] of Object.entries(bySite)) {
      const was = before?.sites?.[category]?.[site];
      const ms = v.ms - (was?.ms ?? 0);
      const calls = v.calls - (was?.calls ?? 0);
      if (ms !== 0 || calls !== 0) out[site] = { ms, calls };
    }
    if (Object.keys(out).length > 0) sites[category] = out;
  }
  return {
    ms: subtract(after?.ms, before?.ms),
    calls: subtract(after?.calls, before?.calls),
    sites,
  };
}
