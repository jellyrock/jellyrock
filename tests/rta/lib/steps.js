/**
 * Low-level RTA step primitives shared by navigation, functional tests, and the
 * screenshot orchestrator. These drive the device through remote keypresses
 * (ecp) and read Scene Graph state (odc). `waitFor` / `waitFocused` poll real
 * node state and THROW on timeout, so they double as assertions: in a Vitest
 * `it()` a thrown timeout fails the test with a descriptive message; don't wrap
 * them in `expect`.
 *
 * Node lookups use RTA's `#id` keyPath (a recursive findNode from the scene root).
 */
import { ecp, odc } from 'roku-test-automation';
import { recordRecovery } from '../../../scripts/run-record.js';
import { diagnosedError, DROPPED_KEYS_FIELD, FAILURE_KINDS } from './diagnostics.js';
import { callerSite, timed, timedAt } from './step-timing.js';
import { auditSceneResolution, auditSceneResolutions } from './resolution.js';
import {
  HOME_ROW_LIST_IDS,
  HOME_ROW_LIST_SUBTYPES,
  focusIsInHomeContent,
  homeListKeyPaths,
} from './home-list.js';

// callerSite() runs in this body so its depth 3 is the caller of sleep().
export const sleep = (ms) =>
  timedAt('sleep', callerSite(), () => new Promise((r) => setTimeout(r, ms)));
/**
 * Send one key, unconfirmed. It takes the key alone: a verb-shaped call such as
 * `press(key, { causes })` would send the key and never wait, so it throws instead. The
 * confirming `press` is in `lib/verbs.js`.
 */
export const press = (key, ...rest) => {
  if (rest.length > 0) {
    // eslint-disable-next-line no-restricted-syntax -- fail-fast, cause already named
    throw new TypeError(
      'steps.js press(key) takes the key alone; for press(key, { causes }) import press from lib/verbs.js',
    );
  }
  return ecp.sendKeypress(key);
};
export const hasChildren = (n) => typeof n === 'number' && n > 0;

/**
 * How long the next poll tick may sleep: one `interval`, or whatever is left of the budget,
 * or 0 when the budget is spent and the caller should stop.
 *
 * ## Why this exists
 *
 * `waitFor` and `waitFocused` slept a FULL interval after deciding the tick had failed, and
 * only then re-checked the loop condition, so a wait overshot its own stated `timeout` by up
 * to one interval. `waitOsdUp`'s OSD gate is `timeout: 30000, interval: 2000`, so "30 s"
 * could be 32 s, and a caller budgeting a chain of waits was budgeting against a number that
 * was not the truth. It is also pure waste: the loop has already read, already failed the
 * predicate, and the remaining budget cannot fit another read, so the sleep buys nothing and
 * only delays the diagnosis.
 *
 * Found from the other end: `steps.test.js` cases passing `timeout: 1` still cost 500 ms
 * each, the default interval, which made that file the slowest in `test:scripts`.
 *
 * ## Why this returns a DURATION rather than doing the sleeping
 *
 * The obvious shape was a `sleepWithinBudget()` that awaited internally, and
 * `jellyrock-rta/sleep-budgeted` rejected it, correctly by its own rule, which counts a
 * `sleep()` as a poll tick only when it is lexically inside a loop. Moving the tick into a
 * helper hid it from that test and it read as a bare arbitrary wait. Returning the duration
 * keeps the `await sleep(...)` in the loop where the rule can see it, and keeps the part
 * that is actually subtle (the arithmetic) in one place. The alternative was an
 * `eslint-disable`, which would have been routing around a gate this suite added on purpose.
 *
 * The two SETTLE loops (`waitRowsSettled`, `waitCellsQuiet`) do not use this, by design:
 * their sleep sits at the TOP of the loop and IS the quiet window being measured, so
 * truncating it would change what they detect rather than only when they give up.
 */
function nextTickMs(interval, deadline) {
  return Math.max(0, Math.min(interval, deadline - Date.now()));
}

/**
 * One single read, reporting WHY there is no value: `{ value, failed }`.
 *
 * `failed` is true only when the request itself did not complete: a transport error, or
 * an ODC timeout (the client's default is 10 s, and nothing here overrides it). A keyPath
 * the device answered about and did not find comes back `{ value: undefined, failed:
 * false }`, because `processGetValueRequest` returns `found: false` for an unresolved
 * keyPath and only errors on an unresolvable `base`. Those two are different on
 * the wire, which is what makes this distinction reportable rather than guessed.
 *
 * Internal on purpose: the public readers below keep swallowing to `undefined`, which is
 * the right contract for a poll. What this exists for is ATTRIBUTION at the timeout.
 * See `waitFor`.
 */
async function readOnce(request) {
  try {
    const res = await odc.getValue(request);
    return { value: res.found ? res.value : undefined, failed: false };
  } catch {
    return { value: undefined, failed: true };
  }
}

const readScene = (keyPath) => readOnce({ base: 'scene', keyPath });
const readActive = (keyPath) =>
  readOnce({ base: 'global', keyPath: `activeRoutedView.${keyPath}` });

/** Read a scene-rooted keyPath; returns the value or undefined if not present. */
export async function getVal(keyPath) {
  const { value } = await readScene(keyPath);
  // A one-shot read is audited too, not only a wait's resolution: half the scene-rooted
  // sites in the suite are `expect(await getVal(...))`, and an assertion reading the
  // wrong node is the same defect as a gate doing it. `waitFor` does not come
  // through here on its ticks (it holds `readScene` directly), so this cannot make a
  // poll census once per tick.
  await auditSceneResolution(keyPath);
  return value;
}

/**
 * Like getVal, but scoped to the ACTIVE routed view (`m.global.activeRoutedView`)
 * rather than a recursive scene-root find. A covered view stays in the scene tree,
 * hidden (every route suspends with `"show"`; see JRScene.initRouter), so a
 * recursive `#id` lookup (getVal) can resolve to ITS node when ids aren't unique: for
 * example every ItemDetails has `#extrasGrid`, and several components declare `#options`.
 * Anchoring to activeRoutedView (the app's own "view the user is on", set on open/resume
 * by the JRScreen lifecycle) reads the node on the active screen. Use this for value
 * reads of ids that recur across views. It holds whichever suspendMode a route carries.
 */
export async function getActiveVal(keyPath) {
  return (await readActive(keyPath)).value;
}

/**
 * Like getVal, but rooted at `m.global`, for the app-wide fields a spec reads that belong to
 * no screen, such as the RTA-only `rtaHeldRequests` (source/utils/globals.bs).
 */
export async function getGlobalVal(keyPath) {
  return (await readOnce({ base: 'global', keyPath })).value;
}

/**
 * `readOnce`'s twin for Home's active row list: batch-read `suffix` off BOTH candidate ids
 * and answer with whichever list is actually in the scene.
 *
 * Private, and non-auditing, for exactly the reason `readScene` is: `waitFor` holds this
 * directly on every tick, and running a `storeNodeReferences` census per tick would turn a
 * poll into a whole-tree walk. The public `readHomeList` below audits, like `getVal` does.
 *
 * `find` rather than an index because absence is the normal answer for one of the two: under
 * the Home tab `#favoritesRows` resolves to nothing at all, and vice versa. If both ever
 * answered, the first wins, but they cannot, because `onTabChanged` removes the outgoing
 * list before building the incoming one.
 */
async function readHomeListOnce(suffix) {
  try {
    const values = await batchRead(homeListKeyPaths(suffix), (keyPath) => ({
      base: 'scene',
      keyPath,
    }));
    return { value: values.find((v) => v !== undefined), failed: false };
  } catch {
    return { value: undefined, failed: true };
  }
}

/**
 * Read `suffix` off Home's ACTIVE row list, whichever tab is selected. This is the reader to
 * pass as `waitFor`'s `read` for anything below Home's rows.
 *
 * One device round trip, not two: both candidate keyPaths go in a single `getValues`, so this
 * costs the same as the hardcoded single read it replaces (~5.4 ms on `.177`) and cannot be
 * wrong about which list is live.
 *
 * Returns `undefined` while NEITHER list is in the tree (the window `waitHome`'s own docblock
 * describes between launch and Home), which is the right answer for a poll: keep waiting. A
 * caller that needs absence to be an ERROR should use `homeListId`, which names it.
 */
async function readHomeList(suffix) {
  const { value } = await readHomeListOnce(suffix);
  await auditSceneResolutions(homeListKeyPaths(suffix));
  return value;
}

/**
 * The readers a SCENE census actually describes.
 *
 * `waitFor` audits the keyPath it settled on, but that census walks from the scene ROOT,
 * so it describes what the wait read only if the read was scene-rooted too. `getActiveVal`
 * resolves under `m.global.activeRoutedView` SPECIFICALLY to dodge the cross-view id
 * collisions this audit hunts for: every ItemDetails declares `#extrasGrid`, and every route
 * suspends with `"show"` (`components/JRScene.bs`), so prior views stay in the tree during a
 * drill-down. Censusing its keyPath would report an ambiguity that read was never exposed to.
 *
 * That is not cosmetic noise. A false AMBIGUOUS lands in the very false-alarm count
 * `resolution.js` names as the bar for promoting this audit from report-only to a throw, so
 * an audit that cries wolf about scoped reads would be measured as signal at exactly the
 * moment that call is made.
 *
 * A reader not in this set gets no audit, which is the safe default: a census cannot
 * be trusted to describe a read whose base it does not know. `readHomeList` is absent on
 * purpose: it audits its OWN scene-rooted keyPaths (it is handed a suffix, not a keyPath).
 */
const SCENE_ROOTED_READS = new Set([getVal]);

/**
 * The attributing twin of each public reader, keyed BY the reader a caller passes as
 * `read`. A custom reader is not in the map and gets no attribution: the wait
 * behaves exactly as it did before.
 */
const ATTRIBUTING_READS = new Map([
  [getVal, readScene],
  [getActiveVal, readActive],
  [readHomeList, readHomeListOnce],
]);

/**
 * `getActiveVal` for MANY keyPaths in one device round trip. Returns an array
 * positionally aligned with `keyPaths`; a keyPath that does not resolve is
 * `undefined`, exactly as the single-read form reports it.
 *
 * ## Why batch at all
 *
 * ODC's `getValues` is a real batch: the on-device component loops the requests
 * inside a SINGLE message (`processGetValuesRequest`), so N keyPaths cost one round
 * trip rather than N. `diagnostics.js` has used it since Phase 2; this is the same
 * mechanism made available to assertions.
 *
 * **Not for speed.** Measured on `.177`, 5 alternating rounds of 57 keyPaths: 57
 * sequential `getValue` calls take a median 303 ms and one batched `getValues` takes
 * 58 ms, so a round trip is ~5.4 ms and the whole saving is ~245 ms inside a ~20 s
 * test. End-to-end that is invisible, and the before/after suite runs confirmed it
 * (19.87 s vs 20.24 s mean, n=3 each: no change, the batched arm nominally slower).
 * Anyone reaching for this to make a suite faster is reading the wrong number.
 *
 * **For the observation WINDOW.** Those same figures say the thing that matters: a
 * one-shot assertion reading N fields sequentially is not one observation of the
 * device, it is N observations spread over 303 ms, and a screen that is still
 * settling can differ between the first and the last. The field read at position 50
 * need not describe the same frame as the field read at position 1. Batching collapses
 * that window to 58 ms, the same class of fix as the north-star rule, applied to
 * reads instead of to input. `assertGenreRowsOwnTheirItems` went from 57 reads to 3
 * on exactly this reasoning (1 + 14 row titles + 14 child counts + 28 item titles,
 * against the demo server's 14 genres / 28 filed items). It scales with the fixture,
 * so a richer library widens the sequential window and leaves the batched one alone.
 *
 * ## Failure semantics: a dead batch is not a screen full of missing fields
 *
 * The single-read form swallows to `undefined`, which is right for a POLL: callers
 * retry, and a persistent miss ends in a diagnosed timeout. It is wrong for a batch
 * feeding a one-shot assertion, because an ODC failure would make every keyPath read
 * `undefined` at once and the assertion would report "the screen has no rows",
 * a confident false statement about the app, which is the same defect
 * `lib/jellyfin.js` exists to not repeat one layer up.
 *
 * So this THROWS when the batch itself fails, and reports `undefined` only for a
 * keyPath the device answered about and did not find. Those are different
 * on the wire: `processGetValueRequest` returns `found: false` for an unresolved
 * keyPath and only errors on an unresolvable `base`, and every request in a single
 * call shares one `base`, so a per-key miss cannot masquerade as a batch failure or
 * vice versa. That holds for the scene-rooted `getVals` below on the same reasoning.
 */
export async function getActiveVals(keyPaths) {
  return batchRead(keyPaths, (keyPath) => ({
    base: 'global',
    keyPath: `activeRoutedView.${keyPath}`,
  }));
}

/**
 * `getVal` for MANY keyPaths in one device round trip: the SCENE-ROOTED twin of
 * `getActiveVals`, with identical failure semantics.
 *
 * Exists because the observation-window argument above is not about which base a read
 * uses. `#homeRows` is scene-rooted on purpose (Home is not the active view once a
 * drill-down opens), and the fields worth reading off it (a row's child count and the
 * list's focused index) are exactly the pair that a mid-flight `populateRowFromData`
 * changes together. Read sequentially, the two can straddle that mutation and describe
 * different frames, which is the failure the reader would be trying to diagnose.
 */
export async function getVals(keyPaths) {
  const values = await batchRead(keyPaths, (keyPath) => ({ base: 'scene', keyPath }));
  await auditSceneResolutions(keyPaths);
  return values;
}

/**
 * `getVal` for MANY keyPaths in one device round trip: the `m.global`-rooted twin of
 * `getActiveVals`, for app-wide fields such as the audio player's. See `getActiveVals` for the
 * batch and its failure semantics, which are the same.
 */
export async function getGlobalVals(keyPaths) {
  return batchRead(keyPaths, (keyPath) => ({ base: 'global', keyPath }));
}

async function batchRead(keyPaths, toRequest) {
  if (!keyPaths.length) return [];
  // Positional keys rather than the keyPaths themselves: a keyPath is not a safe AA
  // key (dots, `#`, indices) and duplicates in the input would silently collapse.
  const requests = Object.fromEntries(keyPaths.map((keyPath, i) => [`k${i}`, toRequest(keyPath)]));
  const batch = await odc.getValues({ requests });
  const results = batch?.results;
  if (!results) {
    throw await diagnosedError(
      `batched read of ${keyPaths.length} keyPath(s) returned no results — the device answered, but not with a batch`,
      { kind: FAILURE_KINDS.BATCH_READ_FAILED, observed: { keyPaths: keyPaths.slice(0, 8) } },
    );
  }
  return keyPaths.map((_, i) => (results[`k${i}`]?.found ? results[`k${i}`].value : undefined));
}

/**
 * Timed under `wait`; see `waitForUntimed` for the options.
 *
 * @type {typeof waitForUntimed}
 */
export function waitFor(...args) {
  return timed('wait', () => waitForUntimed(...args));
}

/**
 * Does a screen's published readiness record say this load settled? Pure.
 *
 * The record is `{ component, variant, load, painted, settled }` (`publish()` in
 * `source/utils/screenReadiness.bs`), all keys lowercase because ODC lowercases the keys of
 * an associative array it reads whole.
 *
 * @param {object|undefined} rec the `rtaReady` field as read.
 * @param {object} want
 * @param {string} want.component the ledger's component name, for example `itemDetails`.
 * @param {string} [want.variant] the load's variant, when the caller cares.
 * @param {{load: number}|undefined} [want.after] a record read earlier: only a load numbered
 *   above it counts.
 */
export function readinessSettled(rec, { component, variant, after }) {
  if (!rec || typeof rec !== 'object') return false;
  if (rec.component !== component) return false;
  if (rec.settled !== true) return false;
  if (variant !== undefined && rec.variant !== variant) return false;
  if (after !== undefined && !(rec.load > after.load)) return false;
  return true;
}

/**
 * Is this process timing a screen load? `scripts/measure.js` sets `RTA_MEASURE=1` for its
 * own run, because the navs it drives are the test suite's. A nav step that would read the
 * device after the press that starts the timed load asks this first and skips the read.
 */
export function isMeasuring() {
  return process.env.RTA_MEASURE === '1';
}

/**
 * Why a screen never settled, read from the global load count `rtaReadyLoad`
 * (`source/utils/globals.bs`), which every ledger the app opens increments. Pure.
 *
 * A screen that publishes nothing looks the same on the wire whether the build lacks the hook,
 * the build has `readiness` off or the screen itself is the gap. The count tells them apart.
 *
 * @param {number|undefined} loads the `rtaReadyLoad` global as read.
 */
export function readinessCause(loads) {
  if (typeof loads !== 'number') {
    return 'this build has no rtaReadyLoad: it predates the readiness signal, so redeploy';
  }
  if (loads === 0) {
    return 'readiness is off in this build: no screen has opened a ledger, so redeploy through test:rta';
  }
  return `${loads} ledgers opened: readiness works, so this screen never settled or never published`;
}

/** The active screen's readiness record as it stands, or `undefined` when it has none. */
export async function readReadiness() {
  return getActiveVal('rtaReady');
}

/**
 * Wait until the active screen's readiness ledger reports `settled` for a load.
 *
 * `settled` means every fill the screen declared has resolved, an image it declares included
 * (item details declares its logo). An image it does not declare, such as the backdrop or a
 * poster, can still be loading, so a capture or a benchmark that needs pixels keeps its fixed
 * sleep (`waitsForImages()` in `nav.js`).
 *
 * `component` is required because a read can land on the previous screen while the router
 * swaps, and that screen's record says `settled` too. Pass `after` (a record read before the
 * press) when a screen of the same component opens from another, such as a Season opened from
 * its Series: only a load numbered above it counts.
 *
 * A screen with no ledger never settles, so the wait times out instead of passing. The
 * timeout names which of three causes it was (`readinessCause()`): a build without the hook,
 * a build with `readiness` off, or this screen.
 *
 * While `measure.js` is measuring (`isMeasuring()`), it returns at once and reads nothing.
 * The paint-to-settle span is what `measure` records, and its own console reader already
 * tells it when the load is done, so a read every tick would only add device work inside
 * the number being measured.
 *
 * @param {object} opts
 * @param {string} opts.component
 * @param {string} [opts.variant]
 * @param {{load: number}} [opts.after]
 * @param {string} [opts.label]
 * @param {number} [opts.timeout]
 */
export async function waitSettled({ component, variant, after, label, timeout = 20000 }) {
  if (isMeasuring()) return undefined;
  return waitFor('rtaReady', (rec) => readinessSettled(rec, { component, variant, after }), {
    read: getActiveVal,
    timeout,
    interval: 100,
    label: label ?? `${component} settled`,
    kind: FAILURE_KINDS.SCREEN_SETTLE_TIMEOUT,
    // Read only on the failure path, so a passing wait pays nothing for it.
    observed: async () => ({ readiness: readinessCause(await getGlobalVal('rtaReadyLoad')) }),
  });
}

/**
 * Poll `keyPath` until `predicate(value)` is true, optionally re-issuing
 * `action` (for example a key press) each tick. Throws on timeout so a broken nav/test
 * fails loudly instead of silently proceeding. `read` selects the reader (default
 * scene-rooted getVal); pass getActiveVal to scope the poll to the active routed view.
 *
 * A failing `action` is counted and named in the timeout message. It is still
 * swallowed per-tick (one dropped press should not fail a nav that recovers), but
 * it must not vanish: an action that never lands and a screen that never renders
 * produce the same "timed out waiting for X" otherwise, and telling those apart
 * after the fact costs hours.
 *
 * **A failing READ is counted the same way, and for the same reason.** `getVal` /
 * `getActiveVal` swallow a transport failure to `undefined` (correct for a poll, since
 * the loop retries) but that leaves a device that stopped answering indistinguishable
 * from a field the app never set: both report `last=undefined`. That ambiguity is not
 * hypothetical; it is what
 * [#785](https://github.com/jellyrock/jellyrock/issues/785) recorded as
 * *"`last=undefined` ODC reads in different specs each run"* and could not attribute.
 * The per-tick swallow is unchanged, so nothing about the success path moves.
 *
 * On timeout the throw carries a dump of what the device actually looked like
 * (see [`diagnostics.js`](diagnostics.js)). The poll loop itself is untouched,
 * so this costs nothing on the success path.
 *
 * **`kind` names the flake-baseline bucket the timeout aggregates under**, and defaults
 * to `WAIT_FOR_TIMEOUT`. It exists so a wait that already HAS its own failure class can
 * route through this loop without dissolving into that default. `FAILURE_KINDS`' own
 * docblock names the hazard: one name for two classes MERGES the count, and it reads a
 * copy-pasted entry as the way that happens, but converting a hand-rolled poll loop to
 * `waitFor` does it as effectively, and with nothing in the diff to show for it.
 * `waitGridLoaded` ([`nav.js`](nav.js)) is the case this was added for: a grid that never
 * finishes loading and a wait that timed out on any other field are different failures
 * with different fixes, and the baseline can only tell them apart if the slug survives
 * the conversion.
 *
 * Pass a `FAILURE_KINDS` member, never a literal. An unregistered slug is not corrected
 * here: `diagnosedError` records it as `kindUnknown` and the run summary reports it,
 * which is the guard against the opposite error (two names for one class, SPLITTING the
 * count).
 */
async function waitForUntimed(
  keyPath,
  predicate,
  {
    timeout = 30000,
    interval = 500,
    action,
    label,
    read = getVal,
    observed,
    kind = FAILURE_KINDS.WAIT_FOR_TIMEOUT,
  } = {},
) {
  const start = Date.now();
  let last;
  let actionErrors = 0;
  let readErrors = 0;
  const attributingRead = ATTRIBUTING_READS.get(read);
  while (Date.now() - start < timeout) {
    if (action) await action().catch(() => actionErrors++);
    let readFailed = false;
    if (attributingRead) {
      const r = await attributingRead(keyPath);
      readFailed = r.failed;
      if (readFailed) readErrors++;
      else last = r.value;
    } else {
      last = await read(keyPath);
    }
    if (!readFailed && predicate(last)) {
      // The wait PASSED, which is the only moment a vacuous pass can be caught, and the
      // reason this is here rather than beside the throw below. Report-only and awaited:
      // it cannot fail the wait (see `resolution.js`), and letting it run after the
      // return would race the next step's presses against the census it is reading.
      //
      // Gated on the READER, because a scene census only describes a scene-rooted read.
      // See `SCENE_ROOTED_READS`.
      if (SCENE_ROOTED_READS.has(read)) await auditSceneResolution(keyPath, { label });
      return last;
    }
    const tick = nextTickMs(interval, start + timeout);
    if (!tick) break;
    await sleep(tick);
  }
  throw await diagnosedError(
    `nav timed out waiting for ${label || keyPath} (last=${JSON.stringify(last)})` +
      (actionErrors
        ? ` — ${actionErrors} action(s) threw; input may not have been delivered`
        : '') +
      (readErrors
        ? ` — ${readErrors} read(s) did not complete; the device may have stopped answering`
        : ''),
    {
      kind,
      label: label || keyPath,
      waitedMs: Date.now() - start,
      // The caller's own context, merged over the loop's. `tests/rta/lib/CLAUDE.md` already
      // prefers "passing state the loop ALREADY read as `observed`". This is the same
      // idea for state only the CALLER has: what it was standing on when it acted, or a
      // reading that only makes sense to take once the wait has given up.
      //
      // A function is awaited HERE, on the failure path, so a caller can attach a device
      // read without paying for it on every successful wait. It is the same rule
      // `diagnosedError` follows for its own dump. It must not be able to replace the
      // failure with its own: a throwing or slow reader loses its contribution and the
      // timeout still reports.
      observed: { keyPath, last, actionErrors, readErrors, ...(await resolveObserved(observed)) },
    },
  );
}

/** Resolve a caller-supplied `observed`, never letting it replace the failure it describes. */
async function resolveObserved(observed) {
  if (!observed) return {};
  if (typeof observed !== 'function') return observed;
  try {
    return (await observed()) ?? {};
  } catch {
    return { observedReadFailed: true };
  }
}

/**
 * Timed under `wait`; see `waitFocusedUntimed` for the options.
 *
 * @type {typeof waitFocusedUntimed}
 */
export function waitFocused(...args) {
  return timed('wait', () => waitFocusedUntimed(...args));
}

/**
 * Poll the focused node until `predicate({node, keyPath})` is true, optionally
 * re-issuing `action` (for example a keypress) each tick to walk focus toward a target.
 * Mirrors `waitFor`'s action hook; throws on timeout. Guard the action against
 * overshoot (only press while not yet on target) since focus has no index to clamp.
 */
async function waitFocusedUntimed(
  predicate,
  { timeout = 15000, interval = 500, action, label } = {},
) {
  const start = Date.now();
  let last;
  let actionErrors = 0;
  let readErrors = 0;
  while (Date.now() - start < timeout) {
    if (action) await action().catch(() => actionErrors++);
    // Counted for the same reason `waitFor` counts its reads: a device that stopped
    // answering and a focus that never arrived both leave `last=undefined@undefined`.
    let f = null;
    try {
      f = await odc.getFocusedNode({ includeNode: true });
    } catch {
      readErrors++;
    }
    last = `${f?.node?.subtype}@${f?.keyPath}`;
    if (f && predicate(f)) return f;
    const tick = nextTickMs(interval, start + timeout);
    if (!tick) break;
    await sleep(tick);
  }
  throw await diagnosedError(
    `nav timed out waiting for focus (${label || 'predicate'}); last=${last}` +
      (actionErrors
        ? ` — ${actionErrors} action(s) threw; input may not have been delivered`
        : '') +
      (readErrors
        ? ` — ${readErrors} read(s) did not complete; the device may have stopped answering`
        : ''),
    {
      kind: FAILURE_KINDS.WAIT_FOCUSED_TIMEOUT,
      label: label || 'predicate',
      waitedMs: Date.now() - start,
      observed: { last, actionErrors, readErrors },
    },
  );
}

/**
 * Is the node with id `containerId` in the focused node's ancestry (or the focused node
 * itself)? The ONE place that answers "is focus inside X", so every gate agrees.
 *
 * ## Why a whole SEGMENT and not a substring
 *
 * RTA builds the keyPath one segment per ancestor (`"#" + node.id` while the id is
 * non-empty, the child INDEX otherwise) and joins them with `.`
 * (`processGetFocusedNodeRequest` in `RTA_OnDeviceComponent.brs`). So an id always
 * occupies a whole segment, which makes a segment test EXACTLY "this node is in the
 * focus chain" and a substring test strictly weaker: `#options` is a substring of
 * `#optionsPanelOverlay` (the reparenting host in `components/JRScene.xml`), so the
 * grid-options gate could report the dialog focused for focus anywhere in that overlay.
 *
 * That is the north-star failure mode, succeeding EARLY, and it has no failure of its
 * own to notice: the gate passes, the next step acts against a screen that is not there
 * yet, and whatever times out afterwards gets the blame. A prefix collision is also
 * invisible to review, because it is introduced by NAMING a node, not by touching a test.
 *
 * ## The `#` is normalised, not required
 *
 * `dialogs.spec.js` asks for `jrDialog` without one. Rejecting that would trade a silent
 * over-match for a silent under-match: the same class of bug, failing the other way.
 *
 * Ids containing a `.` would break the split; the app has none, and one would break RTA's
 * own keyPath addressing long before it reached here.
 *
 * @param {unknown} keyPath the focused node's `keyPath`, however it was read
 * @param {string} containerId the container's id, with or without a leading `#`
 */
export function focusIsInside(keyPath, containerId) {
  const want = containerId.startsWith('#') ? containerId : `#${containerId}`;
  return typeof keyPath === 'string' && keyPath.split('.').includes(want);
}

/**
 * Timed under `wait`; see `waitFocusInsideUntimed` for the options.
 *
 * @type {typeof waitFocusInsideUntimed}
 */
export function waitFocusInside(...args) {
  return timed('wait', () => waitFocusInsideUntimed(...args));
}

/**
 * Wait until focus is INSIDE the container with id `containerId` (for example `#itemGrid`).
 *
 * The precondition for walking any focus-driven list: `rowItemFocused` / `itemFocused`
 * RETAIN their last value while the list does not hold focus, so a walk started too
 * early reads a stale index forever and sends its presses to whatever does hold focus,
 * then times out blaming the list. "Loaded" is not "focused". Named rather than
 * hand-rolled at each call site so its ABSENCE is visible in review.
 *
 * No key presses of its OWN on purpose: focus arrives once the view settles, and pressing
 * at a component we have not located yet is the mistake this guards against. `action` is
 * for the separate case where a press already sent may have been SWALLOWED. Pass
 * `resendDroppedKeys` / `resendUntilFocusInside`, which re-send only a key the app
 * dropped or a key whose focus move has not happened.
 *
 * `label` overrides the default so a call site can name the thing it is waiting for
 * ("grid options dialog") rather than the container it happens to live in; the timeout
 * message is the first thing read when this fails.
 *
 * ⚠️ **The defaults here are not `waitFocused`'s** (15000/500). They are
 * tighter. A site moved over from a bare `waitFocused` must therefore state the cadence it
 * already had, or it silently starts polling the device more often than anyone chose.
 */
async function waitFocusInsideUntimed(
  containerId,
  { timeout = 12000, interval = 300, label, action } = {},
) {
  return waitFocused((f) => focusIsInside(f.keyPath, containerId), {
    timeout,
    interval,
    action,
    label: label || `focus inside ${containerId}`,
  });
}

export { DROPPED_KEYS_FIELD };

/** The dropped-key count, or undefined when the read did not complete or the build lacks it. */
export async function readDroppedKeys() {
  const count = await getGlobalVal(DROPPED_KEYS_FIELD);
  return Number.isInteger(count) ? count : undefined;
}

/** Send `key` `times` times and return the action that re-sends each one the app drops. */
export async function sendCounted(key, times = 1) {
  const baseline = await readDroppedKeys();
  for (let i = 0; i < times; i++) await press(key);
  return resendDroppedKeys(key, baseline);
}

/**
 * An `action` for `waitFor` / `waitFocused` / `see` that RE-SENDS `key` once for each key the
 * app says it dropped on purpose.
 *
 * ## The failure it exists for
 *
 * `sgrouter_showView`'s `finally` restores focus BEFORE it dispatches `NavigationEnd`, so
 * a key sent the instant focus lands can arrive while the router still reports itself
 * navigating: `JRScene`'s back arbiter drops it. The key is then gone: no error, no retry,
 * and whatever wait follows times out blaming the component it was watching rather than the
 * input that never arrived. Measured twice on `.178` (2026-08-15): `focus.spec`'s second
 * Back, and `navHomeReturn`'s OK on detail 1, the latter at roughly 1 run in 6.
 *
 * ## How it knows
 *
 * The app counts each drop (`dropKey()`, in RTA builds), so the re-send needs no first-tick
 * skip and cannot double-press a slow screen: a key the app accepted is never counted. A key
 * re-sent and dropped again is counted again and owed again. A read that fails re-sends
 * nothing, and a build with no counter (a baseline of `undefined`) re-sends nothing.
 *
 * ## Why it records
 *
 * Each re-send is recorded through `recordRecovery`, not made silently: a harness that quietly
 * recovers masks the regression a run exists to catch, and a silent success looks in the
 * record like the drop never happening.
 *
 * @param {string} key - an `ecp.Key` value to re-send
 * @param {number | undefined} baseline - the dropped-key count read before the first send
 * @returns {(() => Promise<number>) & { resent: () => number, credit: (n: number) => void }} an
 *   action returning the number of keys it re-sent this tick; `resent()` is the total so far
 */
export function resendDroppedKeys(key, baseline) {
  let resent = 0;
  const action = async () => {
    if (baseline === undefined) return 0;
    const count = await readDroppedKeys();
    if (count === undefined) return 0;
    const owed = count - baseline - resent;
    if (owed <= 0) return 0;
    resent += owed;
    recordRecovery({
      at: new Date().toISOString(),
      what: `dropped ${key}`,
      detail:
        `the app dropped ${count - baseline} ${key} key(s) on purpose since the send, ` +
        `and ${owed} more have been re-sent (${resent} within this wait).`,
      observed: { key, dropped: count - baseline, resent },
    });
    for (let i = 0; i < owed; i++) await press(key);
    return owed;
  };
  action.resent = () => resent;
  // A key re-sent by another guard counts against what is owed.
  action.credit = (n) => {
    resent += n;
  };
  return action;
}

/**
 * The focus-based guess behind `press`'s `resend: true`, for a key the app drops without
 * counting it: the origin is the focused keyPath read before the press, for a key whose
 * effect is "focus moves to another node".
 *
 * It compares the WHOLE keyPath: a key that moves focus out of the node changes the keyPath,
 * so an unchanged keyPath a tick later means the key was lost. Same first-tick skip as its
 * siblings, and the same recorded recovery. Once focus has been seen anywhere else it never
 * sends again within this wait, even if focus comes back, so a late arrival cannot be
 * double-pressed.
 *
 * The caller decides it applies: an unchanged keyPath a tick later also describes a screen
 * that is still loading, and re-sending then presses the key twice.
 *
 * The limit: a key that moves focus inside one node (a RowList index) leaves the keyPath
 * unchanged, so this helper is only for keys whose stated effect moves focus to another
 * node. Walks inside a list go through `scrollFocus`.
 *
 * @param {string} key - an `ecp.Key` value to re-send
 * @param {string} keyPath - the focused keyPath read before the press
 * @returns {() => Promise<number>} a fresh, single-use action (it carries per-wait state),
 *   returning the number of keys it sent this tick
 */
export function resendWhileFocusAt(key, keyPath) {
  let ticked = false;
  let moved = false;
  let resends = 0;
  return async () => {
    if (!ticked) {
      ticked = true;
      return 0;
    }
    if (moved) return 0;
    const focused = await odc.getFocusedNode({ includeNode: true }).catch(() => null);
    if (typeof focused?.keyPath !== 'string') return 0;
    if (focused.keyPath !== keyPath) {
      moved = true;
      return 0;
    }
    resends += 1;
    recordRecovery({
      at: new Date().toISOString(),
      what: `swallowed ${key} at ${keyPath}`,
      detail:
        `focus was still at ${keyPath} a full tick after ${key} was sent, so the ` +
        `press was swallowed and has been re-sent (resend ${resends} within this wait).`,
      observed: { key, keyPath, resends },
    });
    await press(key);
    return 1;
  };
}

/**
 * Re-send `key` until focus ARRIVES inside `containerId`.
 *
 * It sits out the first tick and guards against overshoot. Which end of the move is
 * nameable decides the gate: a gate on the container being left needs to know it,
 * which a caller returning to a KNOWN screen from an unknown one cannot supply: a wrong
 * library grid may be an `#itemGrid` or the Genres `RowList`, and naming the wrong one
 * turns the guard into a no-op that presses every tick. The destination is the fixed end,
 * so gate on that.
 *
 * The overshoot guard still holds and matters more here, because over-pressing Back on
 * Home raises the exit-confirm dialog: once focus is inside `containerId` this stops
 * pressing, and an ABSENT keyPath sends nothing rather than guessing: the same rule
 * `walkHomeToFirstRow` follows, for the same reason.
 *
 * @param {string} key - an `ecp.Key` value to re-send
 * @param {string} containerId - `#id` of the container focus should arrive INSIDE
 * @returns {() => Promise<void>} a fresh, single-use action (it carries per-wait state)
 */
export function resendUntilFocusInside(key, containerId) {
  return resendUntilFocused(key, (f) => focusIsInside(f.keyPath, containerId));
}

/**
 * `resendUntilFocusInside` with the destination given as a PREDICATE rather than an id.
 *
 * Exists because not every destination is nameable by id: Home's content is whichever of
 * `HomeRows` / `FavoritesRows` the selected tab put in the scene, so the arrival test is
 * `focusIsInHomeContent`, not a container id. Everything else is unchanged and shared rather
 * than copied: the first-tick skip, and the rule that an unreadable focus sends nothing
 * rather than guessing, which is what keeps an over-press off Home's exit-confirm dialog.
 *
 * @param {string} key - an `ecp.Key` value to re-send
 * @param {(focused: object) => boolean} arrived - true once focus is where it belongs
 * @returns {() => Promise<void>} a fresh, single-use action (it carries per-wait state)
 */
export function resendUntilFocused(key, arrived) {
  let ticked = false;
  return async () => {
    if (!ticked) {
      ticked = true;
      return;
    }
    const focused = await odc.getFocusedNode({ includeNode: true }).catch(() => null);
    if (typeof focused?.keyPath !== 'string') return;
    if (!arrived(focused)) await press(key);
  };
}

/**
 * An `action` for `waitFocused` / `waitFocusInside` that WALKS focus to `containerId`
 * by pressing `key` until it arrives: the app's own navigation, rather than
 * `odc.focusNode`.
 *
 * ## Why this exists instead of a teleport
 *
 * `focusNode` sets focus directly on the device, which skips the key handler that would
 * have moved it, so a spec can arrange a state the remote cannot actually reach and
 * still pass. Walking presses the same keys a viewer does, which means the ladder itself
 * is covered rather than bypassed. See the "Focus is walked, never teleported" section of
 * `tests/rta/lib/CLAUDE.md`; `jellyrock-rta`'s `no-restricted-syntax` ban is what keeps it that way.
 *
 * ## Eager, unlike the two `resend*` actions beside it
 *
 * Those sit out the first tick because their caller has ALREADY pressed and needs a
 * window to see whether it landed. This one has pressed nothing, so waiting a tick
 * would only add an interval of latency to every walk. The first-tick
 * skip belongs to the re-sending actions only.
 *
 * ## The guard is the overshoot protection
 *
 * It presses only while focus is not yet inside, so arriving stops the walk and it
 * cannot press on into whatever the target opens. An unreadable keyPath sends nothing
 * rather than guessing: the rule `walkHomeToFirstRow` and `resendUntilFocusInside`
 * already follow, for the same reason.
 *
 * The containment test goes through `focusIsInside` rather than a hand-rolled
 * `keyPath.includes(...)`, which is the whole point of having one predicate: substring
 * matching reports `#options` as inside `#optionsPanelOverlay`, and consolidating those
 * sites was its own phase of work. A third copy here would walk it straight back.
 *
 * **Presses cost real time.** A walk needs one tick per rung of the ladder, so a call
 * site converted from a teleport must budget for the presses rather than inherit the
 * timeout an instant `focusNode` was happy with.
 *
 * @param {string} key - an `ecp.Key` value to press until focus arrives
 * @param {string} containerId - `#id` of the container focus should end up INSIDE
 * @returns {() => Promise<void>} an action for the wait's `action` option
 */
export function walkFocusInto(key, containerId) {
  return walkFocusUntil(key, (f) => focusIsInside(f.keyPath, containerId));
}

/**
 * `walkFocusInto` with the destination as a PREDICATE, and (the part that matters) with
 * an ORIGIN gate: it presses only while focus is still inside the view the router says is
 * active.
 *
 * ## Why the destination test alone is not enough
 *
 * A walk written as *"press until focus is X"* presses wherever focus actually is. That is
 * fine while focus is on the screen the walk belongs to, and it is a bug the moment focus
 * is anywhere else: the walk cannot reach X by pressing at a different screen, so it spends
 * its whole budget driving a screen nobody asked it to touch, and then blames X.
 *
 * **Measured, not reasoned.** `.177`, 2026-09-09 13:15 UTC: `navSearch`'s off-keyboard walk
 * timed out after 12.4 s with `view=SearchResults` (`#269f4e88…`) but focus on **Home's**
 * row list, inside the suspended Home (`#routerOutlet.#viewTarget.#c0d84208….#homeRows`).
 * `actionErrors: 0`, `readErrors: 0`, so ~34 Right presses were DELIVERED, every one of
 * them to whatever held focus on a screen the walk was not on.
 *
 * ## The gate is the ACTIVE ROUTED VIEW, not a container id
 *
 * `m.global.activeRoutedView` is the app's own statement of which screen the user is on,
 * and comparing focus against its `id` is what separates the two cases: focus at
 * `#c0d84208…` while the active view is `#269f4e88…` is not "focus has not arrived yet",
 * it is "focus is on another screen". A container id cannot express that: `#searchSelect`
 * is equally absent from Home whether the walk is one press away or on the wrong screen
 * entirely.
 *
 * An UNREADABLE view id sends nothing, the same rule `walkHomeToFirstRow` and
 * `resendUntilFocused` follow for an unreadable focus: a walk that cannot establish where
 * it is must not press. The cost of that is one extra ODC read per tick (~5 ms against a
 * 350 ms interval); the cost of not doing it is measured above.
 *
 * Focus on the overhang row (`#overhang`) is outside every routed view as well, but it is
 * this screen's row, not another screen. The walk declines there too, and its record says
 * so and names the fix: a caller that can start on the overhang makes its first press
 * directly, as `startFrom()` does.
 *
 * ## ⚠️ What this is not
 *
 * **It does not explain why focus left the search view, and it is not known to fix that
 * run.** Two mechanisms were proposed for the 2026-09-09 failure and BOTH were disproved
 * rather than left hanging: a stale suspended `SearchResults` satisfying the results gate
 * was impossible, because `/search` was then routed `suspendMode: "detach"`
 * (`components/JRScene.bs`) so a covered SearchResults left the tree entirely (since
 * 2026-10-07 every route suspends with "show", so a covered view stays in the tree, hidden;
 * see docs/architecture/navigation.md "The screen swap"); and the
 * dump's `rowItemFocused: [0,1]` is not evidence the walk moved Home's index, because
 * `rowItemFocused` retains its last value while a list is unfocused, the very property
 * `scrollFocus` is written around.
 *
 * What is left is narrow and solid: presses were delivered to a screen the walk was not on.
 * This stops that, and `recordRecovery` below is what turns the NEXT occurrence into an
 * answer: the record names the active view, where focus actually was, and when it left,
 * which is the evidence this failure did not leave behind. A harness that quietly
 * recovers masks the regression a run exists to catch, so the recovery is recorded.
 *
 * @param {string} key - an `ecp.Key` value to press until focus arrives
 * @param {(focused: object) => boolean} arrived - true once focus is where it belongs
 * @returns {() => Promise<void>} an action for the wait's `action` option
 */
export function walkFocusUntil(key, arrived) {
  let reported = false;
  return async () => {
    const focused = await odc.getFocusedNode({ includeNode: true }).catch(() => null);
    // Unreadable focus sends nothing rather than guessing.
    if (typeof focused?.keyPath !== 'string') return;
    // Already there: never press on into whatever the destination opens.
    if (arrived(focused)) return;
    // ORIGIN gate. Read after the arrival test so an arrived walk pays nothing for it.
    const viewId = await getActiveVal('id');
    if (typeof viewId !== 'string' || !viewId) return;
    if (!focusIsInside(focused.keyPath, viewId)) {
      // ONCE per wait, not per tick: the departure is one event, and a record per tick
      // would bury it under 30-odd copies of itself. Recorded rather than merely declined
      // because a harness that quietly does nothing is indistinguishable in the ledger
      // from one that had nothing to do, and the open question here is exactly WHEN and
      // WHERE focus left, which the 2026-09-09 dump could not say.
      if (!reported) {
        reported = true;
        const onOverhang = focusIsInside(focused.keyPath, '#overhang');
        recordRecovery({
          at: new Date().toISOString(),
          what: onOverhang
            ? `focus is on the overhang row during a ${key} walk`
            : `focus left the active view during a ${key} walk`,
          detail: onOverhang
            ? `the walk declined to press ${key}: focus is at ${focused.keyPath}, on the ` +
              `overhang row, which sits outside the active routed view #${viewId}. This walk ` +
              'presses only from inside the screen, so a caller that can start on the ' +
              'overhang makes its first press directly, as `startFrom()` does. See ' +
              '`walkFocusUntil`.'
            : `the walk declined to press ${key}: focus is at ${focused.keyPath}, which is ` +
              `outside the active routed view #${viewId}. Pressing here would drive a screen ` +
              'the walk is not on. See `walkFocusUntil`.',
          observed: { key, activeViewId: viewId, focusKeyPath: focused.keyPath, onOverhang },
        });
      }
      return;
    }
    await press(key);
  };
}

/**
 * Wait until the shared dialog overlay has left the scene.
 *
 * Shared rather than copied per caller, the same reason `waitMediaPlaying` is: the
 * dialog-dismiss sites across `dialogs.spec.js`, `quick-connect.spec.js` and a demo take
 * each carried a byte-identical `waitFor('#jrDialog.id', (v) => v === undefined, …)`,
 * differing only in what they called it. Every dialog in the app closes by removing itself
 * from the scene, so "the overlay's id no longer resolves" is the one honest signal that a
 * dismiss landed, and spelling that out per site invited each one to drift.
 *
 * **Why this polls rather than observing the field.** This is the "waits for absence"
 * category (`docs/architecture/rta-harness.md`, *Why every wait polls*, and
 * `rta-waits-poll-not-observe` in `docs/decisions.md`): `roku-test-automation`'s
 * `onFieldChangeOnce` observes a field ON A NODE, and the whole point of this wait is
 * that the node is gone. There is nothing left to attach an observer to, so the library's
 * primitive cannot express it at all. That argument lives here, at the helper the
 * dialog-dismiss sites now route through, because folding them in took their `waitFor`
 * calls (and with them their individually-provable absence check) out of
 * `jellyrock-rta/wait-justified`'s view. The gate still classifies the single `waitFor`
 * below as ABS from its own syntax.
 *
 * `label` names the dismiss being verified ('confirm dialog dismissed'), not the node.
 * It is the first thing read when this times out, and `#jrDialog` alone says nothing
 * about which dialog failed to close.
 *
 * The default matches the cadence every existing spec site already used. Pass `timeout`
 * explicitly anyway: a helper's default is not the default a converted call site had, and
 * adopting one silently is exactly what cost `waitFocusInside` a site's 3 s of budget.
 *
 * @param {string} label what to call this dismiss in the timeout message and the record
 * @param {object} [opts]
 * @param {number} [opts.timeout] budget for the overlay to leave the scene
 */
export async function waitDialogClosed(label, { timeout = 10000, ...opts } = {}) {
  return waitFor('#jrDialog.id', (v) => v === undefined, { ...opts, label, timeout });
}

/**
 * Which of Home's two row lists is in the scene right now: `#homeRows` or `#favoritesRows`.
 *
 * The answer to *"where do I read Home's content?"*, asked instead of assumed. Home's active
 * list is `m.activeContent`, and `onTabChanged` `removeChild`s the outgoing list before
 * building the incoming one, so exactly one of the two ids resolves at any moment and which
 * one is a property of the SELECTED TAB rather than of Home.
 *
 * ## Why it waits rather than reading once
 *
 * `steps.js` documents a window between launch and Home where NEITHER list is in the tree.
 * A single read taken inside it answers "neither", which is true and useless. A bounded wait
 * spends the same one round trip in the overwhelmingly common case (the list is already
 * there, so the first tick returns) and turns the rare case into a wait instead of a throw.
 *
 * ## Why absence is an ERROR here and `undefined` elsewhere
 *
 * Every caller runs after `waitHome()` has proved Home is the active routed view, so "Home is
 * up and neither of its row lists exists" is a genuine failure with no recovery. Reporting it
 * under its own `HOME_LIST_ABSENT` kind is the whole point of the conversion: the shape this
 * replaces did not fail at all: a hardcoded `#homeRows.content.getChildCount()` resolved to
 * `undefined` in 8 ms, callers turned that into `|| 0` rows, and the run blamed a tile.
 *
 * Reads `subtype()` rather than `id` as the presence probe on purpose. It costs the same
 * round trip and proves more: that the node found by that id really IS a row list, not some
 * other node carrying the id, the "right id, wrong node" class Phase 9a's audit was built
 * for. The returned id comes from `HOME_ROW_LIST_SUBTYPES`' positional alignment with
 * `HOME_ROW_LIST_IDS`, which `home-list.js` states and its unit tests pin.
 *
 * @returns {Promise<string>} the `#id` of the list that is in the scene
 */
export async function homeListId({ timeout = 5000, interval = 300 } = {}) {
  const subtype = await waitFor('subtype()', (v) => HOME_ROW_LIST_SUBTYPES.includes(v), {
    read: readHomeList,
    timeout,
    interval,
    kind: FAILURE_KINDS.HOME_LIST_ABSENT,
    label: "Home's active row list to be in the scene (neither #id resolved)",
  });
  return HOME_ROW_LIST_IDS[HOME_ROW_LIST_SUBTYPES.indexOf(subtype)];
}

/**
 * Home's rows as the active list shows them, plus the RTA-only record of each section's last
 * load result, as one snapshot a spec can assert on or wait for.
 *
 * `rows` is one `{ sectionId, items, firstType, loadFailed }` per row, top to bottom: `items`
 * is the row's child count, and `firstType` / `loadFailed` describe its first child, which is
 * how a row still showing a placeholder reads: `firstType: 'Loading'`, with `loadFailed: true`
 * once its load has failed (`skeleton.createFailedPlaceholder`). `results` is the list's
 * `rtaSectionResults` (`homeRowFailure.noteResult`), `{ <sectionId>: { status, count } }`,
 * compiled in only under `ENABLE_RTA` and `{}` until the first load finishes: a failed
 * REFRESH intentionally changes nothing on screen, so without it a spec has no way to know
 * the load it failed has finished.
 *
 * Two round trips: the row count first, then every row's fields in ONE batch, so the rows all
 * describe the same frame (see `getActiveVals` for why that matters). The batch reads the
 * count again, and a snapshot whose count moved between the two trips is discarded: the list
 * was rebuilt in between (Favorites trims its skeleton, one row per type, to the types that
 * loaded, in one callback), so the first count indexes rows that no longer exist.
 *
 * @param {{list?: string}} [opts] `list` is the active list's `#id` when the caller already
 *   resolved it (`homeListId()`), which saves that lookup on every poll
 * @returns {Promise<{rows: object[], results: object}|undefined>} undefined while the active
 *   list has no content to count, or when it changed mid-read (a poll reads again)
 */
export async function readHomeRows({ list: given } = {}) {
  const list = given ?? (await homeListId());
  const count = await getVal(`${list}.content.getChildCount()`);
  if (typeof count !== 'number') return undefined;
  const paths = [`${list}.rtaSectionResults`];
  for (let i = 0; i < count; i++) {
    const row = `${list}.content.${i}`;
    paths.push(
      `${row}.sectionId`,
      `${row}.getChildCount()`,
      `${row}.0.type`,
      `${row}.0.loadFailed`,
    );
  }
  paths.push(`${list}.content.getChildCount()`);
  const [results, ...fields] = await getVals(paths);
  if (fields.pop() !== count) return undefined;
  const rows = [];
  for (let i = 0; i < count; i++) {
    const [sectionId, items, firstType, loadFailed] = fields.slice(i * 4, i * 4 + 4);
    rows.push({ sectionId, items, firstType, loadFailed: loadFailed === true });
  }
  return { rows, results: results ?? {} };
}

/**
 * Wait until `predicate(snapshot)` holds for Home's rows (`readHomeRows`).
 *
 * FN: the snapshot is a batch of `getChildCount()` CALLS plus fields, so there is no one
 * field an observer could watch, and the keyPath passed on is the reader's name. `waitFor` puts the
 * last snapshot in the failure record, which is what tells "the row is there but still
 * loading" from "the row was removed" after the fact.
 *
 * @param {(snapshot: {rows: object[], results: object}) => boolean} predicate
 * @param {{label: string, timeout?: number, interval?: number}} opts
 * @returns {Promise<{rows: object[], results: object}>} the snapshot that satisfied it
 */
export async function waitHomeRows(predicate, { label, timeout = 20000, interval = 400 }) {
  return waitFor('readHomeRows()', (snap) => snap !== undefined && predicate(snap), {
    read: () => readHomeRows().catch(() => undefined),
    timeout,
    interval,
    label,
  });
}

/** The row with `sectionId` in a `readHomeRows` snapshot, or undefined. */
export function homeRow(snapshot, sectionId) {
  return snapshot?.rows.find((r) => r.sectionId === sectionId);
}

/**
 * One field of every tile in some of Home's rows, in ONE batch, so every tile describes the
 * same frame.
 *
 * `rows` comes from a `readHomeRows` snapshot: each row's index and the tile count it showed.
 * The batch reads each row's count again, and returns undefined when any count moved since
 * the snapshot, because the tiles read would no longer line up with it (a poll reads again).
 *
 * @param {string} list the active row list's `#id`, as `homeListId()` returns it
 * @param {{row: number, items: number}[]} rows the rows to read and their tile counts
 * @param {string} field the tile field to read, for example `id`
 * @returns {Promise<unknown[][]|undefined>} each row's values in tile order, aligned with `rows`
 */
export async function readHomeTiles(list, rows, field) {
  const paths = [];
  for (const { row, items } of rows) {
    for (let col = 0; col < items; col++) paths.push(`${list}.content.${row}.${col}.${field}`);
  }
  for (const { row } of rows) paths.push(`${list}.content.${row}.getChildCount()`);
  const values = await getVals(paths);
  const counts = values.splice(values.length - rows.length);
  if (rows.some(({ items }, i) => counts[i] !== items)) return undefined;
  let at = 0;
  return rows.map(({ items }) => values.slice((at += items) - items, at));
}

/**
 * Wait until focus is inside Home's content, whichever tab is selected.
 *
 * The `waitFocusInside` of Home's rows, with the id question removed: it asks the focused
 * node its `subtype` (see `focusIsInHomeContent`) rather than testing a keyPath for an id
 * that is absent under the other tab. Defaults match `waitFocusInside`'s intentionally tighter
 * 12000/300 rather than `waitFocused`'s, so a site moved across does not silently change how
 * often it polls the device.
 */
export async function waitFocusInHomeContent({
  timeout = 12000,
  interval = 300,
  label,
  action,
} = {}) {
  return waitFocused(focusIsInHomeContent, {
    timeout,
    interval,
    action,
    label: label || "focus inside Home's content",
  });
}

/**
 * Wait until the scene toast says `message`.
 *
 * `#toast.message` keeps the last text after the toast hides (`JRScene.showToast` sets it and
 * nothing clears it), so this proves a toast said `message` since the last relaunch, not that
 * it is on screen now. Start from a relaunch, or from a different message, or an earlier toast
 * with the same text satisfies it.
 */
export async function waitToast(message, { timeout = 15000, interval = 250, label } = {}) {
  return waitFor('#toast.message', (v) => v === message, {
    timeout,
    interval,
    label: label || `the toast "${message}"`,
  });
}

/**
 * Home is ready once HomeRows has rendered its content, but only once the app is PAST
 * its login flow, which is a separate question and has to be asked first.
 *
 * ## Why the two phases
 *
 * `JRScene.isRemoteDisabled` defaults to `true` in the XML, and the app mounts no routed
 * view until the login flow resolves the saved session. So between launch and Home there is
 * a window with no `#homeRows` anywhere in the tree, and reading for one during it reports
 * "home rows never appeared", a statement about Home produced by a login that had not
 * finished.
 *
 * That is not hypothetical either. `.177`, 2026-08-18, ~30 s after a `hardRelaunch`: no
 * routed view at all (`activeRoutedView.subtype()` unresolved), `isRemoteDisabled: true`
 * with `isLoading: false`, a pair neither `startLoadingSpinner` nor `stopLoadingSpinner`
 * can produce, so JRScene was still sitting on its untouched defaults, while
 * `m.global.server` and `m.global.user` were already populated. The app was mid-login
 * against a demo server that had returned an outright auth failure earlier the same day.
 *
 * Gating on a view existing first means a slow login is WAITED for and, if it never
 * arrives, is reported as itself instead of as a missing Home. The login phase carries the
 * larger budget because it is the one bound by a remote server rather than by rendering.
 *
 * ## Why the first gate asks for Home BY NAME, and not merely for a mounted view
 *
 * It used to ask only that `activeRoutedView.subtype()` be non-EMPTY, and that made this a
 * FALSE GATE: a library grid answers `BaseGridView`, which is non-empty, and the second
 * gate is scene-rooted, so it finds Home's rows sitting suspended in the tree under
 * sgRouter's default `suspendMode: "hide"`. Both gates therefore passed from a grid, and
 * this reported "we are on Home" for an app that was not.
 *
 * That bit: a Back swallowed by the router (`sgrouter_showView`'s `finally` restores focus
 * BEFORE dispatching `NavigationEnd`, so a key sent in that window is rejected by
 * `_goBack`; see `resendDroppedKeys`) leaves the app on the grid, sailed through both
 * gates, and the caller's NEXT step timed out blaming focus one nav later. Observed on
 * `.178` 2026-09-06: `navCellSweepExtras` reported `focus inside #homeRows` timing out
 * while the failure dump showed the active view was still a `BaseGridView`.
 *
 * Naming Home closes it, and `subtype()` is the read that can, because `JRScreen`
 * publishes `m.global.activeRoutedView = m.top` in both `onViewOpen` and `onViewResume`,
 * so a resumed Home re-announces itself. Dialogs do not disturb it (`JRDialog` extends
 * `JRGroup`, not `JRScreen`), so a gate placed after dismissing one still reads Home.
 *
 * ## ⚠️ It DETECTS a lost Back; it does not RECOVER from one, on purpose
 *
 * This helper sends no keys. Detection is all the call sites can safely share, because
 * the recovery (re-pressing the owed Back) is destructive off the path to Home:
 * `UserSelect.onKeyEvent` treats Back as *change server* and the coordinator DELETES the
 * saved server. Routing four navs through an older, unguarded `backToHome` was tried on
 * 2026-09-06 and came back signed out on `SetServerScreen`; see that helper's JSDoc in
 * [`lib/nav.js`](nav.js), which now refuses to press on a sign-in view.
 *
 * So a swallowed Back now fails HERE, by name, instead of one nav later. That is the
 * charter's attribution bar, not a recovery.
 *
 * @param {number} [opts.viewTimeout] budget for Home to become the active view. Bounded by
 *   a remote login rather than by rendering, which is why it is the larger of the two.
 * @param {number} [opts.rowsTimeout] budget for HomeRows to have content.
 *
 * Both are exposed so the hardware-free gate in `steps.test.js` can drive the false-gate
 * case in milliseconds instead of 45 s. The poll interval is not exposed: it sets only how
 * often the wait samples, and the false-gate case depends on the two budgets, not on it.
 */
export async function waitHome({ viewTimeout = 45000, rowsTimeout = 20000 } = {}) {
  await waitFor('subtype()', (v) => v === 'Home', {
    read: getActiveVal,
    label: 'Home to be the active routed view (past the login flow, and actually arrived)',
    timeout: viewTimeout,
    interval: 500,
  });
  // Resolved rather than named. The read below is otherwise unchanged (same keyPath shape,
  // same reader, same attribution and same resolution audit), so this gate keeps every
  // property it had, minus the assumption that the Home tab is the selected one.
  const list = await homeListId();
  // FN: `content.getChildCount()` is a CALL, and ODC observes a field, so no observer can
  // apply here whatever `list` resolves to. The rule cannot see that through the
  // interpolation; the interpolation is there so the audit and the failure dump get the real
  // `#id`, which a static-suffix reader would cost this gate on every nav of a run.
  // eslint-disable-next-line jellyrock-rta/wait-justified -- FN: see this helper's docblock
  await waitFor(`${list}.content.getChildCount()`, hasChildren, {
    label: 'home rows',
    timeout: rowsTimeout,
  });
}

/**
 * After a cold start, wait for the first screen the app routes to and, when it is Home, for
 * Home's rows to stop changing. The landing half of `hardRelaunch()` in `driver.js`.
 *
 * ## Why it asks for any view, where `waitHome()` asks for Home by name
 *
 * The login flow mounts exactly one routed view per cold start (`loginRouter.bs` routes to
 * `/`, `/server`, `/users` or `/login`) and none before it, so straight after a cold start the
 * first view to answer IS the landing screen. `waitHome()` must name Home because it also runs
 * after navigation, where a non-empty answer can be a grid (see its docblock); here there is no
 * earlier view to find. This does not judge WHICH screen landed: the caller seeded it, and
 * asserts it.
 *
 * ## Why Home gets a second wait
 *
 * `waitHome()` passes on the first row, while `HomeRows` is still inserting the latest-media
 * rows mid-list. Measured 2026-10-20 on a Stick 4K (20 cold starts), the rows kept changing for
 * about 2.5 s after it passed. The fixed sleep this replaces outlasted that window, so every
 * caller of `hardRelaunch()` was handed a settled Home; this keeps that true.
 *
 * A Home that never holds still is reported, not thrown: the caller's own gates still run, and
 * `waitRowsSettled` already treats "never settled" as a finding to print rather than a failure.
 *
 * @param {object} [options]
 * @param {number} [options.viewTimeout] budget for the login flow to mount a screen. Bounded by
 *   a remote login, so it matches `waitHome()`'s login budget.
 * @param {object} [options.settle] passed to `waitRowsSettled` (its defaults otherwise).
 *   Exposed, like `waitHome()`'s budgets, so the hardware-free gate in `steps.test.js` can
 *   drive a settle in milliseconds instead of its 1.5 s quiet window.
 */
export async function waitLandingSettled({ viewTimeout = 45000, settle: settleOptions = {} } = {}) {
  const view = await waitFor('subtype()', (v) => typeof v === 'string' && v.length > 0, {
    read: getActiveVal,
    label: 'the first screen after a cold start (past the login flow)',
    timeout: viewTimeout,
    interval: 300,
  });
  if (view !== 'Home') return;
  await waitHome();
  const list = await homeListId();
  const settle = await waitRowsSettled(list, { ...settleOptions, warn: false });
  if (!settle.resolved) {
    console.warn(
      `[relaunch] Home's row list (${list}) did not answer after Home appeared, so the restart ` +
        'returned without knowing whether Home had settled.',
    );
  } else if (!settle.settled) {
    console.warn(
      `[relaunch] Home's rows were still changing ${settle.waitedMs} ms after Home appeared ` +
        `(last ${settle.rows} row(s), ${settle.items} item(s)); returning anyway, so the next ` +
        'step starts on a Home that may still be inserting rows.',
    );
  }
}

/**
 * Bring Home's active row list to row 0, the precondition for leaving Home upward.
 *
 * ## Why anything has to do this
 *
 * `Home.onKeyEvent` escapes to the overhang only when the active list reports
 * `rowItemFocused[0] = 0`; at any other index it returns false, so the key bubbles away,
 * focus never moves, and whatever the caller does next spends its whole timeout pressing at
 * a list that is not listening. That presents as "the screen never loaded", the north-star
 * failure this suite's rules open with.
 *
 * `waitHome()` is not this precondition: it gates on rows EXISTING, and `HomeRows` inserts
 * the latest-media rows MID-LIST (`insertLatestMediaSkeletons`) rather than appending them,
 * so the focused row index can still move after that gate passes.
 *
 * ## Why it walks rather than waits
 *
 * The index does not return to 0 on its own, so a passive wait would time out. The
 * walk reads off the FOCUSED node rather than `#homeRows`, for two reasons: Home's active
 * list is `m.activeContent`, which is the favorites list while that tab is selected; and
 * `rowItemFocused` RETAINS its last value while a list does not hold focus, so reading it
 * off a named container can report a stale index forever.
 *
 * It presses only at a row index it can currently see above 0. An ABSENT field means focus
 * is not on a row list at all, where Up is not the right key, so it sends nothing and lets
 * the wait time out under its own name rather than pressing at an unidentified component.
 * That guard is also what stops a stale read pressing Up while already at row 0, which
 * would escape into the overhang early and leave the caller somewhere it did not ask to be.
 *
 * Returns the observation instead of reporting it: resting anywhere but row 0 after a
 * relaunch is an app-side surprise, and a harness that silently routes around one can mask
 * the very regression a run exists to catch. But WHICH caller should shout about it, and
 * how loudly, is the caller's call, not this helper's.
 *
 * @returns {Promise<{walked:number, from:number|null}>} how many Ups were sent, and the row
 *   it started on. `{ walked: 0, from: null }` is the healthy case.
 */
export async function walkHomeToFirstRow({ timeout = 10000, interval = 400 } = {}) {
  let walked = 0;
  let from = null;
  await waitFocused((f) => f?.node?.rowItemFocused?.[0] === 0, {
    timeout,
    interval,
    label: 'home row 0 focused (Up leaves Home only from the first row)',
    action: async () => {
      const f = await odc.getFocusedNode({ includeNode: true }).catch(() => null);
      const row = f?.node?.rowItemFocused?.[0];
      if (typeof row === 'number' && row > 0) {
        if (from === null) from = row;
        walked++;
        await press(ecp.Key.Up);
      }
    },
  });
  return { walked, from };
}

/**
 * Which key advances the overhang walk, given where focus ACTUALLY is right now.
 *
 * ## The defect this exists to fix
 *
 * `focusOverhangIcon` pressed Up exactly ONCE and then spent its whole timeout pressing
 * Right. Right is the correct key only AFTER the escape succeeded: it walks the overhang's
 * TabBar -> SyncPlay -> Search -> Settings chain. While focus is still inside Home's rows,
 * Right walks the ROW instead, and no number of Rights can ever leave Home. So a single lost Up
 * was unrecoverable by construction, and it presented as "the screen never loaded".
 *
 * That is not hypothetical. Two failure records, `.176` 2026-08-16 and `.177` 2026-08-18
 * (this suite, current `main`), carry the same signature: focus still on `#homeRows`,
 * `rowItemFocused` at row 0 with the ITEM index moved off 0, moved there by the Rights
 * themselves, wrapping around a short row via `wrapRowFocus`. The 2026-08-18 record also
 * shows `#homeRows.content.getChildCount()` at 2 where a settled Home on that fixture holds
 * 6, so the escape was attempted while Home was still inserting rows. `waitHome()` gates on
 * rows EXISTING, which is satisfied by the first one.
 *
 * ## Why re-pressing Up is safe
 *
 * Up is only ever returned while focus is inside a Home row list. At row 0 it is the escape;
 * at any higher row it walks toward row 0, which is the same precondition `walkHomeToFirstRow`
 * establishes. And a stray Up that arrives once focus HAS reached the overhang is inert by
 * design at every step of the chain it walks: `JRTabBar.onKeyEvent`, a closed `JRDropdown` and
 * `JROverhangIcon.onKeyEvent` all fall through on Up (nothing sits above the row), and
 * `JRScene.onKeyEvent` does not handle it either.
 *
 * ## Why it reads `subtype`, and not the id or the keyPath
 *
 * RTA builds a keyPath segment from `node.id` only while it is non-empty, falling back to
 * the child INDEX otherwise, so an id/keyPath match stops matching the moment a node is
 * created without one and falls straight through to Right, which is the exact defect above
 * reinstated and invisible. `subtype` is set by the component rather than by the call site,
 * so it cannot be lost that way.
 *
 * The app did create such a node: `JROverhang` appended its `JRTabBar` with `CreateObject` and
 * no id until 2026-10-25 (it is `#tabBar` now), on this very walk's path. Home's
 * row lists are the other example and a sharper one, for a different reason: #864
 * (2026-08-26) made `onTabChanged` assign both ids, so a tab ROUND TRIP no longer loses
 * them, but only one list is in the scene at a time, so under the other tab the id is not
 * stale, it is absent. Both cases defeat an id-keyed predicate; only `subtype` survives both.
 *
 * The favorites half is future-proofing, not coverage: nothing in `specs/` selects a tab, so
 * `FavoritesRows` is unreachable from here today. It is here because the predicate should
 * agree with the app (`getActiveRows()` returns `m.activeContent`), not because a test
 * exercises it.
 *
 * Kept pure, and here rather than in `nav.js`, so it can be unit-tested directly: `nav.js`
 * IS importable under a mocked device, but its walk is wrapped in the
 * `focusOverhangIcon`, and a test that drove it through `navSettings` would be asserting on
 * a nav rather than on this rule.
 *
 * @param {object|null} focused `odc.getFocusedNode({includeNode:true})`, or null if it failed.
 * @param {string} iconId the overhang icon the walk is trying to reach.
 * @returns {string|null} the key to send, or null when focus has arrived.
 */
export function overhangWalkKey(focused, iconId) {
  if (focused?.node?.id === iconId) return null;
  // Home's active list is `m.activeContent` (`HomeRows` or `FavoritesRows` depending on the
  // selected tab), so either subtype means "the escape has not happened yet". Shared with
  // every Home focus gate via `home-list.js`, so there is one definition of the question.
  if (focusIsInHomeContent(focused)) return ecp.Key.Up;
  // Unknown focus (a failed read) keeps the pre-existing behaviour rather than inventing a
  // new one: Right is inert on most of the overhang chain, Up from it is inert by design.
  return ecp.Key.Right;
}

/** Whether focus is on an element of the overhang row: a cluster icon, the tab bar, or the
 * user menu (Home, Settings and Search). */
export const focusIsInOverhangRow = (f) =>
  f?.node?.subtype === 'JROverhangIcon' ||
  f?.node?.subtype === 'JRTabBar' ||
  f?.node?.subtype === 'JRDropdown';

/**
 * From a screen's top: Up until the overhang row holds focus. Where it lands is the screen's
 * to say (`overhangRow.entryElement`): the tab bar on a screen with tabs (Home, a library),
 * else the user menu where it shows (Settings, Search), else the first cluster icon. A caller that needs one of them walks on from there
 * (`walkOverhangRowTo`).
 */
export async function enterOverhangRow(label) {
  await waitFocused(focusIsInOverhangRow, {
    timeout: 15000,
    interval: 350,
    action: walkFocusUntil(ecp.Key.Up, focusIsInOverhangRow),
    label: `the overhang row from ${label}`,
  });
}

/**
 * Walk the overhang row until the icon with id `iconId` holds focus.
 *
 * The one row walk the suite has, shared because `walkFocusUntil` cannot do it: its origin
 * gate presses only while focus is inside the routed view, and the row sits outside it (the
 * reason a key pressed there reaches the scene, not the screen). Each tick picks the key from
 * where focus IS (`overhangWalkKey`): Up while focus is still in Home's rows, Right along the
 * row, nothing once arrived, so the walk never counts the icons between (the row's set changes
 * with the account: SyncPlay shows only for one that may use it) and never overshoots.
 *
 * @param {string} iconId the overhang icon to reach
 * @param {{timeout?: number, interval?: number, label?: string}} [opts] `waitFocused`'s
 * @returns {Promise<{upPresses: number, firstUp?: {at: number, keyPath?: string}}>} how many Up keys
 * were sent, counted only once a press resolved: `focusOverhangIcon` reports an Up re-sent after
 * its own as a lost escape. `firstUp` is when the walk sent its first Up and the focused keyPath it
 * read before it, which `focusOverhangIcon` records.
 */
export async function walkOverhangRowTo(
  iconId,
  { timeout = 8000, interval = 250, label = `overhang ${iconId}` } = {},
) {
  let upPresses = 0;
  let firstUp;
  await waitFocused((f) => f?.node?.id === iconId, {
    timeout,
    interval,
    action: async () => {
      const f = await odc.getFocusedNode({ includeNode: true }).catch(() => null);
      const key = overhangWalkKey(f, iconId);
      if (!key) return;
      const at = Date.now();
      await press(key);
      if (key === ecp.Key.Up) {
        upPresses++;
        firstUp ??= { at, keyPath: f?.keyPath };
      }
    },
    label,
  });
  return { upPresses, firstUp };
}

/** Roku media-player states that mean playback is live. Frozen: it is a shared registry now. */
export const PLAYING_STATES = Object.freeze(['startup', 'buffer', 'play', 'pause']);

/** The routed views a Back stops playback from. */
const PLAYER_VIEWS = Object.freeze(['PlayerHostView', 'AudioPlayerView']);

/**
 * Poll the device media-player until it reaches an active playback state.
 *
 * Shared rather than copied per caller. The deep-link spec and the demo runner
 * drive the same player through the same states and each carried a byte-identical
 * copy of this, but only the spec's reported what it SAW on timeout, so a demo
 * take that failed at playback left no record at all. That is the failure worth
 * recording: it silently ruins footage that looks fine until playback.
 *
 * `label` prefixes the message and the record, because the two callers are labeled
 * differently by the harness: Vitest names the spec's test, and nothing names a
 * demo take (see `setFailureContext` in `diagnostics.js`).
 */
export async function waitMediaPlaying(label, timeout = 30000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeout) {
    const mp = await ecp.getMediaPlayer().catch(() => null);
    last = mp?.state;
    if (mp && !mp.error && PLAYING_STATES.includes(mp.state)) return;
    await sleep(1000);
  }
  // A timeout, so it reports what it SAW, the same rule as the waits above. "Never
  // started" alone cannot distinguish a stream that failed to open from a cast the
  // app never routed, and the shell fields answer that: `input=BLOCKED` or a live
  // spinner means the app was busy, not that playback died.
  throw await diagnosedError(`${label}: media player never started (last state=${last})`, {
    kind: FAILURE_KINDS.MEDIA_PLAYER_NOT_STARTED,
    label: `media player (${label})`,
    waitedMs: Date.now() - start,
    observed: { lastPlayerState: last, expected: PLAYING_STATES },
  });
}

/**
 * Read a field on the player node. The player's `id` IS the item id (`m.top.id =
 * m.currentItem.id` in
 * [`VideoPlayerView.bs`](../../../components/video/VideoPlayerView.bs), which is also how
 * `navOsd` addresses its `seek`), so read it by id rather than via `focusedNode`: focus is
 * not guaranteed to be on the player at any given tick, and a focus-based read silently
 * returns another node's field (or `state="none"`) when it isn't.
 *
 * Outside `ATTRIBUTING_READS` on purpose: it is a custom reader, so a wait using it gets
 * no read-failure attribution. Recorded as still owed rather than silently accepted.
 */
export const readPlayer = (itemId) => async (keyPath) =>
  (
    await odc
      .getValue(
        itemId
          ? { base: 'scene', keyPath: `#${itemId}.${keyPath}` }
          : { base: 'focusedNode', keyPath },
      )
      .catch(() => ({}))
  ).value;

/**
 * Opens the trick-play bar on the playing video with three Right presses, one library wait apart:
 * trick mode steps once per press it sees, and presses sent back to back read as one (Stick 4K,
 * 2026-10-28). The OSD stays up until five seconds after the last key press (`inactiveTimeout` in
 * `VideoPlayerView.xml`), and while it is up the player sends Right to the OSD and the bar does
 * not open. So the presses wait for the OSD to be down first: a step that leaves it up over
 * playing video (the Play key's pause, then another member's resume) is otherwise pressed at
 * too early.
 * @param {string} itemId the playing item, which the player node is stamped with
 */
export async function openTrickPlayBar(itemId) {
  const read = readPlayer(itemId);
  await waitFor('#osd.visible', (v) => v === false, {
    read,
    timeout: 15000,
    label: 'the OSD down before the Right presses, so they reach the trick-play bar',
  });
  await ecp.sendKeypressSequence([ecp.Key.Right, ecp.Key.Right, ecp.Key.Right], { wait: 400 });
  await waitFor('trickPlayBar.visible', (v) => v === true, {
    read,
    timeout: 10000,
    label: 'the trick-play bar up after three Right presses',
  });
}

/**
 * Wait for the OSD to come up after playback starts.
 *
 * Found when `osd` + `trickplay` failed on a Roku Stick `3600X` (720p UI) while the
 * same build passed on a Roku Ultra. The app was never at fault: its `onKeyEvent`
 * behaved correctly on both:
 *
 * 1. **Don't send input while the player is still loading.** The app intentionally
 *    swallows Up until the video is playable (`stateAllowsOSD` excludes
 *    `buffering`), so the old loop spent that whole window pressing a player that
 *    is designed not to answer. Measured, the window is ~5-7 s on both devices
 *    (stick 5.6/5.8 s, Ultra 7.2 s). It is bound by stream start against a remote
 *    server, not by device speed, so this was never a slow-device-only hazard; the
 *    stick is where it surfaced.
 * 2. **Don't keep pressing into an OSD that is already up.** Up only OPENS the
 *    OSD (it is not a toggle), and once open the key goes to the OSD itself,
 *    where it moves focus between controls, so a stray press perturbs the state
 *    the following steps assert on. Read first and press only while it is down,
 *    the same guard the focus-walk navs use.
 * (A dropped key press masquerading as "the screen never loaded" was the third
 * hazard here; that one is fixed for every nav in `waitFor`/`waitFocused`, which
 * now count failing actions and name them in the timeout message.)
 *
 * ## Why the first wait is the app's OWN state field, and why there is no settle after it
 *
 * Three call sites carried this sequence, and all three followed it with
 * `await sleep(1500) // let the just-started player settle before sending any input`,
 * a fixed wait for a state that turns out to be readable. The app's gate is
 * `stateAllowsOSD()`, which is `m.top.state` in `playing | paused | stopped` and not
 * parked; `onKeyEvent` consults exactly that before opening the OSD for Up, Down, OK or
 * Play. So the honest precondition for sending Up is the app's own `state`, and this
 * wait reads it, so no dwell is needed once it answers.
 *
 * That mattered unequally across the three. `nav.js` already waited on this field, so its
 * settle was buying nothing. The two `dialogs.spec.js` helpers gated on
 * `waitMediaPlaying` instead, which reads the **OS** media player over ECP, a different
 * observation of a different thing, true well before the app's own field flips. Their
 * 1500 ms was covering exactly that gap, and covering it by guess.
 *
 * `m.playerParked` is the one clause of `stateAllowsOSD()` that cannot be read: it is a
 * private `m.` variable, not an interface field. It is only set by
 * `parkPlayerAfterSupersede` on a superseded error, which is not a state a healthy
 * playback start reaches, and the OSD wait below re-presses until its timeout, so a parked
 * player fails as a timeout naming the OSD rather than as a silent wrong answer.
 *
 * @param {string} label what to call the OSD wait in the timeout message and the record
 * @param {object} [opts]
 * @param {string} [opts.itemId] the item being played, so the player is read by id
 * @param {number} [opts.playableTimeout] budget for the app to report a playable state
 * @param {number} [opts.timeout] budget for the OSD to come up once input is accepted
 */
export async function waitOsdUp(label, { itemId, playableTimeout = 90000, timeout = 30000 } = {}) {
  await waitFor('state', (v) => v === 'playing' || v === 'paused', {
    timeout: playableTimeout,
    interval: 1000,
    label: 'player playable (pre-OSD)',
    read: readPlayer(itemId),
  });

  await waitFor('#osd.visible', (v) => v === true, {
    timeout,
    interval: 2000,
    action: async () => {
      if ((await getVal('#osd.visible')) !== true) await press(ecp.Key.Up);
    },
    label,
  });
}

/**
 * Stop playback so it cannot leak into whatever runs next. Back on the player stops
 * it (AudioPlayerView/VideoPlayerView onKeyEvent "back" then control "stop"), which is
 * necessary because audio keeps playing while you navigate away (correct music-app UX),
 * so a relaunch-to-Home alone won't silence it. Verify via media-player; retry Back.
 *
 * It does not throw when it gives up, on purpose: this is cleanup, and both callers
 * run it on their way out of a step that already succeeded or already failed. A
 * throw here would replace a real failure with a teardown one.
 */
export async function stopPlayback() {
  const start = Date.now();
  while (Date.now() - start < 10000) {
    const mp = await ecp.getMediaPlayer().catch(() => null);
    if (!mp || !PLAYING_STATES.includes(mp.state)) return;
    // The OS can go on reporting `startup` once the player has closed, and a Back then walks out
    // of the screens behind it, as far as Home's exit dialog.
    if (mp.state === 'startup' && !PLAYER_VIEWS.includes(await getActiveVal('subtype()'))) return;
    await press(ecp.Key.Back);
    await sleep(1200);
  }
}

/**
 * How long to leave between the keypresses of a scripted scroll.
 *
 * Not a settle but a CADENCE. The behavior the cell-load ledger exists to measure is what
 * happens while a list is scrolling fast: cells recycle, bind onto new items and re-issue
 * image requests, and the failure mode being hunted (a glyph wiped on a cell sitting still)
 * only shows up under pressure. Stepping one key per poll interval, the way the focus WALKS
 * in `nav.js` do, gives the texture manager ~400 ms of quiet between every move and measures
 * a workload no user produces. 150 ms is inside Roku's own key-repeat band for a held
 * direction key, so a burst at this cadence is what the app sees from a held remote.
 */
export const SCROLL_KEY_INTERVAL_MS = 150;

/**
 * How long a stepped walk waits for the index to leave its pre-press value before it
 * concludes the key was dropped and sends it again.
 *
 * A Limit: it has to clear the device's slowest honest answer, or a slow key reads as a
 * dropped one and the re-press is the overshoot the stepped mode exists to prevent.
 * Measured 2026-12-13 on Roku OS 16.0.4 with a probe that times one key from its ECP send
 * to the first read showing the index changed, 24 presses per device and axis, idle,
 * against the local test server. Home's `rowItemFocused` (Down, Up) took at most 393 ms on
 * a 512 MB Roku Stick (`.176`), 353 ms on a Streaming Stick 4K (`.177`) and 316 ms on an
 * Ultra (`.178`). A Movies grid's `itemFocused` (Right, Left) took at most 449, 406 and
 * 429 ms. 1000 ms is more than twice the slowest. The 2026-10-08 measurement on `.177`
 * (Roku OS 15.3.4, at most 444 ms) agrees.
 *
 * A dropped key costs this long once. A late key that it misreads as dropped is
 * caught by the walk's settle and focus check (see `steppedWalk`), and a device slower than
 * this on every key fails the walk with a message naming this constant. That device is a
 * fact to re-measure, not a number to raise quietly.
 */
export const STEPPED_DROP_WAIT_MS = 1000;

/**
 * Drive a focus INDEX to `target` by bursting keypresses at remote cadence, then gating on
 * the index actually arriving.
 *
 * ## Why a burst plus a gate, rather than one press per poll
 *
 * The two properties a measured workload needs pull in opposite directions. It must be
 * FAST, because a slow walk measures a screen that is never under load (see
 * `SCROLL_KEY_INTERVAL_MS`); and it must be EXACT, because the whole point of scripting the
 * workload is that two runs travel the same distance (a rate whose denominator moved
 * between runs cannot be compared, which is what retired the hand-driven method this
 * replaces). A burst alone is fast and inexact (a dropped key silently shortens the trip); a
 * per-poll walk is exact and slow. Bursting and then reconciling gets both: the common case
 * costs `steps * interval` ms and lands exactly, and only the dropped keys pay a poll.
 *
 * ## Why the reconciliation waits for the index to STOP moving
 *
 * The device is still working through the burst when the gate opens, so an index short of
 * `target` does not mean a key was lost; it usually means the queue has not drained. A
 * corrective press there is sent on top of one already in flight and overshoots, after which
 * the correction reverses and oscillates. So a press is only sent once the index has been
 * observed UNCHANGED across a tick: still-moving means wait, stuck-and-short means a key
 * really was dropped. Same shape as `resendWhileFocusAt`, and the same reason it sits out
 * its first tick.
 *
 * **That rule has to be re-armed after every corrective press, not only the first.** A
 * correction is itself a key in flight, so the tick after one fires sees the index still
 * unchanged, and treating that as "stuck and short" presses again on top of it, which is
 * the overshoot this whole gate exists to avoid, one step later. Clearing `lastSeen`
 * makes the next tick re-establish an unchanged observation before it may press again, so
 * each correction gets a full poll interval to land. Modelled in the unit tests by a device
 * that applies presses with LATENCY: without the reset, one dropped key out of three drew
 * two corrections and left the list one index past the target, with `scrollFocus` reporting
 * the target it had asked for: a denominator that moved after the walk said it had not.
 *
 * Returns what it actually did, because the caller has to be able to say so: a workload is
 * only "fixed" if the run can report the distance it traveled. `to` is the index READ at
 * the moment the gate opened, not the one that was requested. They are equal by the gate's
 * own predicate, and reporting the observed one keeps that an assertion rather than a claim.
 *
 * ## `stepped`: when a stray extra key is not survivable
 *
 * A burst is fast and its reconciliation is exact, but it still has several keys in flight
 * at once. Use `stepped: true` where a surplus key does damage a retry cannot undo, which is
 * Home's ROW axis: Up from row 0 releases focus to the overhang, and the field this walk
 * reads keeps RETAINING its last value after that, so a wrong press can leave the screen
 * without anything reading as wrong. A stepped walk presses ONE key, then waits for the
 * index to leave its pre-press value before it decides anything, so a press is never sent
 * while an earlier one is still unseen. It re-presses only when the index has stayed put for
 * `dropWaitMs`, well beyond the device's measured delay (see `STEPPED_DROP_WAIT_MS`), and
 * counts that in `recovered`. The cost is one round trip of waiting per index unit instead
 * of `keyIntervalMs`, which is why it is opt-in: a scripted scroll that must run fast stays
 * on the burst.
 *
 * A stepped walk must name `within`, the list it may not leave, and it ends by checking that
 * focus is still there: an index that keeps its last value cannot show that a key left. A
 * walk that re-sent a key also settles for one quiet `dropWaitMs` before it returns, in case
 * the key was late rather than dropped and its copy is still on the way.
 *
 * ## `stride`: one press is not always one index
 *
 * MEASURED on `.177`, 2026-08-20, because the first version of this assumed otherwise and
 * stalled: a library grid is a 2-D `MarkupGrid` (6 columns x 3 rows on that device), and its
 * flat `itemFocused` moves by **one** on Right and by **`numColumns`** on Down. Right does
 * not wrap at the end of a row: 8 Rights from index 0 land on 5 and every further Right is
 * inert, at every cadence tried (150 / 400 / 800 ms), so a sweep that treats the index as
 * one-per-press cannot cross the first row. `stride` is how far one press moves the index;
 * the target must be a whole number of strides from the start, which is also what keeps the
 * caller from asking for a position the list cannot stop on.
 *
 * @param {object} opts
 * @param {string} opts.keyPath      the index field, for example `#itemGrid.itemFocused`
 * @param {number} opts.target       the index to land on
 * @param {string} opts.forwardKey   `ecp.Key` value that increases the index
 * @param {string} [opts.backKey]    `ecp.Key` value that decreases it; required to walk back
 * @param {number} [opts.stride]     index units one press moves (default 1)
 * @param {(v:any)=>any} [opts.select] pull the index out of the field (`rowItemFocused` is a
 *                                     `[row, item]` pair, `itemFocused` is the index itself)
 * @param {(k:string)=>Promise<any>} [opts.read] `getVal` (default) or `getActiveVal`
 * @param {string} [opts.label]      what to call this walk in waits, warnings and the report
 * @param {boolean} [opts.stepped]   press ONE key at a time instead of a burst; see below
 * @param {string} [opts.within]     stepped only, and required there: the id of the list
 *                                   focus must still be inside when the walk ends
 * @param {number} [opts.dropWaitMs] stepped only: how long an unmoved index is taken as a
 *                                   dropped key; defaults to `STEPPED_DROP_WAIT_MS`
 * @param {number} [opts.keyIntervalMs] burst cadence; defaults to `SCROLL_KEY_INTERVAL_MS`
 * @param {number} [opts.timeout]    burst: budget for the reconciliation, once the burst is
 *                                   sent. Stepped: budget for the whole walk.
 * @param {number} [opts.interval]   poll interval of the reconciliation, or of each step
 * @returns {Promise<{from:number, to:number, pressed:number, recovered:number}>}
 */
export async function scrollFocus({
  keyPath,
  target,
  forwardKey,
  backKey = null,
  stride = 1,
  select = (v) => v,
  read = getVal,
  label,
  keyIntervalMs = SCROLL_KEY_INTERVAL_MS,
  timeout = 25000,
  interval = 400,
  stepped = false,
  within,
  dropWaitMs = STEPPED_DROP_WAIT_MS,
}) {
  const name = label || `${keyPath} -> ${target}`;
  if (stepped && !within) {
    // Fail-fast, cause named: stepped mode exists because a stray key can leave the list,
    // so it has to know which list that is.
    // eslint-disable-next-line no-restricted-syntax -- fail-fast, cause already named
    throw new Error(`${name}: a stepped walk needs \`within\`, the list it must not leave`);
  }
  // The precondition, gated rather than assumed: `itemFocused` / `rowItemFocused` read as
  // their retained value (or as undefined) until the list holds focus, and a burst sent at
  // that moment goes to whatever does. This is `waitFocusInside`'s rule applied to the field
  // the walk actually reads: a caller that established focus pays one read for it.
  // The keyPath is a runtime value, so `wait-justified` cannot classify it here. Every
  // caller passes `itemFocused` or `rowItemFocused`, which RETAIN their last value rather
  // than pulsing. That is the property the comment above depends on, and the one
  // `waitFocusInside` exists to guard.
  // eslint-disable-next-line jellyrock-rta/wait-justified -- justified in the comment above
  const from = await waitFor(keyPath, (v) => typeof select(v) === 'number', {
    read,
    timeout: 12000,
    interval: 300,
    label: `${name}: focus index readable`,
  }).then(select);

  const delta = target - from;
  const key = delta >= 0 ? forwardKey : backKey;
  if (delta !== 0 && !key) {
    // A fail-fast that already names its cause: the caller asked to walk backwards without
    // supplying the key for it. Waiting cannot fix it.
    // eslint-disable-next-line no-restricted-syntax -- fail-fast, cause already named
    throw new Error(`${name}: needs to move ${delta} but no key was given for that direction`);
  }
  if (delta % stride !== 0) {
    // Also a fail-fast: the list cannot stop between strides, so this walk would press
    // forever and time out reporting an index that was never reachable.
    // eslint-disable-next-line no-restricted-syntax -- fail-fast, cause already named
    throw new Error(
      `${name}: ${from} -> ${target} is ${delta}, which is not a whole number of ` +
        `${stride}-unit presses — the list cannot stop there`,
    );
  }
  if (stepped) {
    return steppedWalk({
      name,
      keyPath,
      from,
      target,
      forwardKey,
      backKey,
      select,
      read,
      within,
      timeout,
      interval,
      dropWaitMs,
    });
  }
  for (let i = 0; i < Math.abs(delta) / stride; i++) {
    await press(key);
    await sleep(keyIntervalMs);
  }

  let recovered = 0;
  let lastSeen = null;
  const landed = await waitFor(keyPath, (v) => select(v) === target, {
    read,
    timeout,
    interval,
    label: `${name}: index settled at ${target}`,
    action: async () => {
      const cur = select(await read(keyPath));
      if (typeof cur !== 'number' || cur === target) return;
      // Still draining the burst: do not press on top of a key already in flight.
      if (cur !== lastSeen) {
        lastSeen = cur;
        return;
      }
      recovered++;
      await press(cur < target ? forwardKey : backKey);
      // Re-arm the "unchanged across a tick" rule: the press sent a moment ago is now itself
      // in flight, and the next tick will still read the pre-press index. Without this the
      // guard decays into "press every tick until it moves" (see the docblock).
      lastSeen = null;
    },
  });
  return { from, to: select(landed), pressed: Math.abs(delta) / stride, recovered };
}

/**
 * `scrollFocus`'s `stepped` mode: one key in flight at a time. The reasoning is in
 * `scrollFocus`'s docblock; this is the loop.
 *
 * Each press is followed by reads until the index differs from the value it had BEFORE the
 * press. Only then is the next key chosen, from the index last observed. If the index has not
 * moved after `dropWaitMs`, the key is taken as dropped and sent again (counted as
 * `recovered`).
 *
 * A re-sent key may have been late rather than dropped, and then both copies land. So once
 * the walk has re-sent anything, arriving on the target is not the end: it watches for one
 * quiet `dropWaitMs` and walks back if the index moves. The late copy was sent `dropWaitMs`
 * after the first, so it lands within `dropWaitMs` of the first one showing. Last, focus must
 * still be inside `within`, because a surplus key can leave the list while the index keeps
 * its last value.
 *
 * Throws when `timeout` is spent, naming what the walk last saw and how many keys it re-sent.
 */
async function steppedWalk({
  name,
  keyPath,
  from,
  target,
  forwardKey,
  backKey,
  select,
  read,
  within,
  timeout,
  interval,
  dropWaitMs,
}) {
  const start = Date.now();
  let cur = from;
  let pressed = 0;
  let recovered = 0;
  let indexMoved = false;

  // Poll until the index leaves `at`. Given a `key`, re-send it each time the index stays put
  // for `dropWaitMs`; without one, return `undefined` after one quiet `dropWaitMs`.
  const nextIndex = async (at, key) => {
    let quietSince = Date.now();
    for (;;) {
      await sleep(interval);
      const seen = select(await read(keyPath));
      if (typeof seen === 'number' && seen !== at) {
        indexMoved = true;
        return seen;
      }
      if (Date.now() - start >= timeout) {
        throw await diagnosedError(
          `nav timed out waiting for ${name} (stepped; at ${at}, last=${JSON.stringify(seen)})` +
            // The drop wait is blamed only when the index moved: a slow device moves it
            // eventually, and an index that never moves has another cause.
            (recovered
              ? indexMoved
                ? ` — re-sent ${recovered} key(s); the device may answer slower than ` +
                  `STEPPED_DROP_WAIT_MS (${dropWaitMs} ms)`
                : `; re-sent ${recovered} key(s) and the index never moved, so the read may ` +
                  'name another node than the one on screen, or the keys go where it does not look'
              : ''),
          {
            kind: FAILURE_KINDS.WAIT_FOR_TIMEOUT,
            label: name,
            waitedMs: Date.now() - start,
            observed: { keyPath, target, pressed, recovered, indexMoved },
          },
        );
      }
      if (Date.now() - quietSince >= dropWaitMs) {
        if (!key) return undefined;
        recovered++;
        await press(key);
        quietSince = Date.now();
      }
    }
  };

  for (;;) {
    if (cur === target) {
      if (!recovered) break;
      const moved = await nextIndex(cur);
      if (moved === undefined) break;
      cur = moved;
      continue;
    }
    const key = cur < target ? forwardKey : backKey;
    if (!key) {
      // Fail-fast, cause named: the index moved past the target and no key was given back.
      // eslint-disable-next-line no-restricted-syntax -- fail-fast, cause already named
      throw new Error(`${name}: at ${cur}, target ${target}, but no key was given for that way`);
    }
    await press(key);
    pressed++;
    cur = await nextIndex(cur, key);
  }

  await waitFocusInside(within, {
    timeout: dropWaitMs,
    interval,
    label: `${name}: focus still inside ${within} after the walk`,
  });
  return { from, to: cur, pressed, recovered };
}

/**
 * An axis a sweep intends to travel COMPLETELY: the last index there is, announced only
 * when there is nothing to travel.
 *
 * ## Why this is not `sweepBudget` with a big number
 *
 * The two look alike and mean opposite things, and conflating them is what made the clamp
 * warning worthless. A `MarkupGrid` row is `numColumns` wide (6 on a Stick 4K) because
 * that is the LAYOUT, not because the fixture ran short. Asking `sweepBudget` for 12 columns
 * there warned on every single run, in the one channel that exists to say "this run did not
 * travel as far as the last one", which trains an operator to skip the line that matters.
 * Reaching the end of a bounded axis is the itinerary succeeding; say nothing about it.
 *
 * @returns {number} the last index, or 0 when the axis holds nothing to travel
 */
export function axisEnd(label, available) {
  if (typeof available !== 'number' || available < 1) {
    console.warn(`[nav] ${label}: read ${JSON.stringify(available)} entries — sweeping nothing.`);
    return 0;
  }
  return available - 1;
}

/**
 * A BUDGETED axis: travel `wanted` steps, or as far as the fixture allows, announcing any
 * shortfall.
 *
 * A clamp is not a failure. It is the fixture being smaller than the itinerary, and it is
 * still deterministic wherever the content itself is settled, so the run stays comparable to
 * other runs on the same fixture. What it must not be is SILENT: a run that swept 3 rows and
 * a run that swept 12 differ in every count the ledger publishes, and the operator comparing
 * them has only this line to tell them apart.
 *
 * Use this only where `wanted` is a real time budget the axis could exceed, such as the row
 * count of a RowList, the items in a shelf. For an axis whose length is a structural bound
 * the sweep always means to traverse, use `axisEnd`.
 *
 * @returns {number} the last index to travel to
 */
export function sweepBudget(label, wanted, available) {
  if (typeof available !== 'number' || available < 1) {
    console.warn(`[nav] ${label}: read ${JSON.stringify(available)} entries — sweeping nothing.`);
    return 0;
  }
  const target = Math.min(wanted, available - 1);
  if (target < wanted) {
    console.warn(
      `[nav] ${label}: fixture holds ${available} entries, so the sweep clamps to ${target} of ` +
        `${wanted} steps. Counts from this run are comparable only to other runs on a fixture ` +
        'this size.',
    );
  }
  return target;
}

/**
 * The cell-load counters a settle has to watch, as the `cellLoad<Name>` field suffix.
 *
 * Minimal and complete. The reasoning, and the emit sites it was checked against, are in
 * `waitCellsQuiet`'s docblock. Adding a counter to `source/utils/cellLoad.bs` only belongs
 * here if it can increment while `Binds` and `LoadsStarted` both sit still; everything that
 * shares a straight-line block with one of those is already covered.
 */
export const CELL_QUIET_COUNTERS = Object.freeze([
  'Binds',
  'LoadsStarted',
  'LoadsFailed',
  'LoadsSucceeded',
  'Unloads',
  // Qualifies under the rule above rather than by being new: a returning cell moves this
  // and nothing else. Reasoning and the emit sites it was checked against: `waitCellsQuiet`.
  'Appearances',
]);

/**
 * Counters the report LINE carries, which is a superset of the ones a settle watches.
 *
 * `PopIns` is here and not in `CELL_QUIET_COUNTERS`, by the same rule: it only ever
 * increments inside `loadSucceeded`, so it cannot move while `LoadsSucceeded` sits still
 * and adding it to the settle would buy nothing. It is on the line because it is the
 * number a reader most needs to SEE. The run that shipped the blind spot this counter
 * exists to close had `appearances` equal to `binds`, and nobody looked, because neither
 * value was printed anywhere.
 */
export const CELL_REPORT_COUNTERS = Object.freeze([
  ...CELL_QUIET_COUNTERS,
  'PopIns',
  // The two halves of `Unloads`, on the LINE but not in the settle above:
  // both are bumped in the same straight-line block as `Unloads` itself, so neither can
  // move while it sits still and watching them would buy nothing. They are here because
  // the total answers the wrong question. `Range` (a row left the vertical buffer) is
  // driven by how far the sweep scrolled DOWN and dominates every reading, while `Window`
  // is the only evidence that horizontal windowing engaged at all. A campaign varying the
  // per-row item limit reads `Window` at the gate and after the sweep; the total is blind
  // to it. See the UNLOAD_* constants in `source/utils/cellLoad.bs`.
  'UnloadsRange',
  'UnloadsWindow',
]);

/** The reported counters as one `name=value` run, for a warning or a report line. */
export const formatCellCounts = (counts) =>
  CELL_REPORT_COUNTERS.map((c) => `${c[0].toLowerCase()}${c.slice(1)}=${counts?.[c]}`).join(' ');

/**
 * One-shot read of the reported cell-load counters, for a caller that needs a BEFORE.
 *
 * `waitCellsQuiet` publishes what a sweep ENDS on, and the app's own emit is a single
 * end-of-session total, so both describe one number covering two different workloads: what
 * the screen did loading ITSELF, and what the sweep provoked. Nothing has ever separated
 * them, which is why a bind count that differs between launches cannot be attributed to
 * either half. Read at the gate, this is the subtrahend that can.
 *
 * Batched, where the settle loop reads sequentially on purpose, and the difference is the
 * rule rather than a preference: `tests/rta/lib/CLAUDE.md` carves poll loops OUT of the batch
 * rule because a monotonic counter sampled across an increment can only delay quiescence,
 * never declare it early. A one-shot baseline is the case that rule actually governs: every
 * counter here has to describe the same instant, or the delta taken against it credits the
 * sweep with work that finished before the first keypress.
 *
 * **`instrumented` and `resolved` are separate answers, for the reason `waitCellsQuiet`
 * separates them.** A production build carries no counters; a keyPath that names nothing
 * carries no counters either; from the counter reads alone the two are identical. The first
 * is a fact about the BUILD and the correct state for a release, while the second means this
 * reading describes no list at all and every delta taken against it is fiction. Here the
 * content root rides along IN THE SAME BATCH, so telling them apart costs no extra round
 * trip, where the settle loop pays a second sequential read for the same answer.
 *
 * @param {string} listId - `#id` of the texture-managed list, for example `#homeRows`
 * @param {object} [opts]
 * @param {(keyPaths: string[]) => Promise<any[]>} [opts.readMany] batch reader, defaulting
 *   to `getActiveVals`. Named `readMany` and not `read` because the neighboring waits take
 *   a SINGLE-keyPath `read` and their call sites sit two lines from this one: `getActiveVal`
 *   passed here returns a scalar, and the indexing below throws `Cannot read properties of
 *   undefined`, eleven minutes into a device run, naming nothing that points back at the
 *   swap. The name is the guard; an error message would only describe the crash better.
 * @returns {Promise<{counts: object, instrumented: boolean, resolved: boolean}>}
 *   `instrumented` is false on a production build, where `perfTiming` is off and the
 *   counters do not exist. Reported rather than thrown, for the reason `waitCellsQuiet`
 *   reports it: that is the CORRECT state for a release build, not a fault.
 */
export async function readCellCounts(listId, { readMany = getActiveVals } = {}) {
  // The content root rides along as the LAST keyPath, so `resolved` describes the same
  // instant as the counters and not only the same call.
  const values = await readMany([
    ...CELL_REPORT_COUNTERS.map((c) => `${listId}.content.cellLoad${c}`),
    `${listId}.content.getChildCount()`,
  ]);
  const counts = Object.fromEntries(CELL_REPORT_COUNTERS.map((c, i) => [c, values[i]]));
  return {
    counts,
    instrumented: typeof counts.Binds === 'number',
    resolved: typeof values[CELL_REPORT_COUNTERS.length] === 'number',
  };
}

/**
 * Wait until a texture-managed list's cell-load counters stop moving.
 *
 * ## Why the workload has to end at a quiet point
 *
 * The counters are emitted when the screen is hidden or destroyed, so whatever is still in
 * flight at that instant is counted asymmetrically: an image request that has STARTED but
 * not yet failed contributes to `loadsStarted` and not to `loadsFailed`. Leaving the screen
 * a fixed wall-clock time after the last keypress would put that boundary in a different
 * place on every run (a slower device, a slower server or a colder cache each move it), so
 * the run-to-run variance of `loadsFailed` would be an artifact of when we pressed Back.
 * Ending on quiescence instead makes the boundary a property of the app.
 *
 * ## Why it reads the app's own counters rather than a proxy
 *
 * There is no "all textures resolved" signal to gate on, and a fixed `sleep` is the thing
 * this suite's rules forbid. But the counters themselves are ordinary node fields on the
 * content root, so they are readable over ODC, which `source/utils/cellLoad.bs` names as
 * one of the three reasons they live there. Gating the measurement's end on the measured
 * quantity is the closest thing available to an exact boundary.
 *
 * ## Which counters it watches, and why exactly these six
 *
 * `CELL_QUIET_COUNTERS` is minimal AND complete, and both halves are checked against the
 * emit sites in `source/utils/cellLoad.bs` rather than chosen by feel. A counter needs
 * watching only if it can move while `binds` and `loadsStarted` both sit still. Exactly
 * four can:
 *
 *   - **`cellLoadLoadsFailed`**: `JRRowItem.onPosterLoadStatusChanged` / `GridItem`'s
 *     equivalent, an ASYNCHRONOUS completion callback. It is the whole reason this function
 *     exists: a request that has started and not yet failed is counted by `loadsStarted` and
 *     not by `loadsFailed`, so a boundary drawn while one is outstanding splits a pair.
 *   - **`cellLoadLoadsSucceeded`**: the `ready` half of that same callback, and watched
 *     for the identical reason. It was added after a review asked how a "successful loads"
 *     figure was known, and the answer was that it was not: successes were inferred as
 *     `loadsStarted - loadsFailed`, which counts a request that never came back as a
 *     success. With it watched, the same quiescence that pairs a start with its failure
 *     pairs a start with its success, and `loadsStarted - (loadsFailed + loadsSucceeded)`
 *     becomes a residual the caller can assert is zero rather than a gap it cannot see.
 *   - **`cellLoadUnloads`**: `unloadTexture` bumps nothing else, so an off-screen cell
 *     releasing its texture is invisible to the others.
 *   - **`cellLoadAppearances`**: a cell that scrolls back into view with its texture still
 *     loaded bumps this and nothing else: it was never rebound, the buffer held the image
 *     so no load ran, and nothing unloaded. On `cellSweepGrid` that is 12 of the 18
 *     re-entries, so a settle blind to it could declare quiet while cells were still
 *     re-appearing and publish an `appearances` short by most of what the pop-in line
 *     exists to count.
 *
 * Every remaining counter is structurally PINNED to one of those two and needs no watch of
 * its own: `bindsFromContent` / `bindsFromSize` / `bindsRedundant` increment inside
 * `cellLoad.bind` itself; `wipesBind` fires in `renderItem()`, whose only two callers invoke
 * `cellLoad.bind` on the line above it; `reloads` and `wipesReload` sit in `reloadTexture`'s
 * same straight-line block as its `loadStarted`. None of them can move alone, so watching
 * them would cost reads and buy nothing.
 *
 * **What this does not fix, measured rather than hoped.** Across six `cellSweepExtras`
 * launches on `.177` the wobbling fields (`loadsFailed` 116–118, `reloads` 121–123,
 * `unloads` 7–8, `wipesBind` 32–34) all moved TOGETHER and in the same direction, while
 * `loadsStarted` held at exactly 140. Two things follow, and the second is easy to state
 * backwards. It is not a count truncated at the boundary: that would show the same
 * `reloads` with fewer `loadsFailed`, and instead the whole chain shifts. But it is not the
 * workload getting BIGGER or smaller either: 140 attempts every launch, with bind-path
 * loads (`loadsStarted - reloads`) falling 19 -> 17 exactly as `reloads` rises 121 -> 123.
 * The total work is fixed and its SPLIT drifts (the same cell taking the reload path
 * instead of the bind path), which is a timing-dependent choice in the app, not slack in
 * the harness. Only the +/-1 seen at CONSTANT `reloads` (one launch of nine) is a boundary
 * artifact this can remove. Widening the gate is still right, because the invariant it
 * buys (every field the sample publishes has stopped moving) is one the caller can rely
 * on. It is not a variance fix, and must not be sold as one.
 *
 * ## Why it warns instead of throwing
 *
 * A list that never goes quiet is a FINDING, not a harness failure (it is the
 * runaway-rebind shape the ledger was built to catch), and every caller is a nav that also
 * runs as a functional test. Throwing would turn the discovery into a red screen-loads
 * test, in a suite whose reds are supposed to mean the screen did not load. It reports
 * instead, and the emitted line carries the evidence.
 *
 * A build with `perfTiming` off carries no counters at all; that reads as "nothing to wait
 * for" and returns immediately rather than warning, since it is the correct state for a
 * production build. **An unreadable keyPath looks identical from one read**, since both come
 * back `undefined`, so the content root is read too, and the two are reported differently: an
 * uninstrumented build is a fact about the build, while a list that does not resolve at all
 * means this call is watching nothing and the caller's numbers have no settle behind them.
 * Collapsing them would print "perfTiming off" at an operator whose keyPath was wrong.
 *
 * @param {string} listId the list's `#id`; the counters hang off `<listId>.content`
 * @param {object} [opts]
 * @param {(k:string)=>Promise<any>} [opts.read] defaults to `getActiveVal`, which is what
 *   every cell-bearing list needs: `#itemGrid`, `#extrasGrid` and `#homeRows` all recur
 *   across suspended views, so a scene-rooted read can settle on the wrong screen's counters
 * @returns {Promise<{quiet:boolean, instrumented:boolean, resolved:boolean,
 *                    counts:Record<string, number|undefined>, waitedMs:number}>}
 */
export async function waitCellsQuiet(
  listId,
  { read = getActiveVal, quietMs = 1500, timeout = 15000, interval = 400 } = {},
) {
  const start = Date.now();
  const sample = async () => {
    const out = {};
    // Sequential single reads, not `getActiveVals`. The batch rule in `tests/rta/lib/CLAUDE.md`
    // governs ONE-SHOT assertions, where a spread-out read window can straddle a settling
    // screen; a poll loop is explicitly carved out of it. It is also safe here for a reason
    // specific to these fields: the counters only ever increase, so a sample that straddles
    // an increment can delay quiescence but can never declare it early.
    // Reads the REPORT set; the quiet comparison below uses only `CELL_QUIET_COUNTERS`.
    // A report-only counter must not be able to hold a settle open.
    for (const c of CELL_REPORT_COUNTERS) out[c] = await read(`${listId}.content.cellLoad${c}`);
    return out;
  };

  let counts = await sample();
  if (typeof counts.Binds !== 'number') {
    const resolved = typeof (await read(`${listId}.content.getChildCount()`)) === 'number';
    if (!resolved) {
      console.warn(
        `[nav] ${listId}: neither the cell-load counters NOR the content root itself resolved — ` +
          'this settle watched nothing, so the counts that follow have no quiet point behind ' +
          'them. Check the keyPath and whether the list is still mounted.',
      );
    }
    // `quiet: false` when the list never resolved: this call observed no quiet point, and
    // saying otherwise would let a caller that reads only `.quiet` treat a watch of nothing
    // as a settle. `instrumented: false` with `resolved: true` is the truly quiet case:
    // a production build carries no counters, so there is nothing to wait for.
    return { quiet: resolved, instrumented: false, resolved, counts, waitedMs: 0 };
  }

  const changed = (a, b) => CELL_QUIET_COUNTERS.some((c) => a[c] !== b[c]);
  let lastChange = Date.now();
  while (Date.now() - start < timeout) {
    await sleep(interval);
    const next = await sample();
    if (changed(counts, next)) {
      counts = next;
      lastChange = Date.now();
      continue;
    }
    if (Date.now() - lastChange >= quietMs) {
      return {
        quiet: true,
        instrumented: true,
        resolved: true,
        counts,
        waitedMs: Date.now() - start,
      };
    }
  }
  console.warn(
    `[nav] ${listId}: cell-load counters never went quiet for ${quietMs} ms within ` +
      `${timeout} ms — last ${formatCellCounts(counts)}. The emitted sample still describes a ` +
      'real session, but its boundary falls inside ongoing work, so the fields that close ' +
      'asynchronously (loadsFailed, unloads) are undercounted relative to a run that settled.',
  );
  return { quiet: false, instrumented: true, resolved: true, counts, waitedMs: Date.now() - start };
}

/**
 * Wait until a list's ROW STRUCTURE stops changing. This is the precondition a scripted
 * sweep of an asynchronously-built screen needs before it reads its own bounds or presses a
 * key.
 *
 * ## Why this exists, and why only Home needs it
 *
 * `waitCellsQuiet` closes the measured session at a quiet point; this is its missing
 * opening half. Home is the one cell screen whose sweep has never reproduced: three
 * campaigns on `.177` read `binds` 231/235/235, then 231/238/253, then 222/231/234, while
 * `cellSweepGrid`, `cellSweepExtras` and `cellSweepSearch` were exact on every field.
 *
 * ⚠️ **The hypothesis that built this, stated here because it was wrong and the next
 * reader will have it too.** Home's rows arrive from `LoadLatestRowsTask` over the seconds
 * after `waitHome()` passes (that gate is satisfied by skeleton rows), and
 * `insertLatestMediaSkeletons` inserts them MID-LIST, so a sweep started too early would
 * read its row count and its widest row off a screen still being built, and travel over a
 * structure changing underneath it. Plausible, mechanically sound, and refuted on device:
 * see the measurement below. The rows are already there when the sweep starts.
 *
 * 🚨 **This gate does not reduce Home's variance, and it was built believing it would.**
 * Measured rather than assumed, by the protocol this project already requires for Home
 * (n=20 per arm, alternated in four blocks, `.177`, real server, same build `ad944494`):
 * `binds` 235–255 in BOTH arms, medians 242 and 242, IQR 13 against 11, and a
 * Brown-Forsythe-shaped rank test on |x − median| gives |z| < 1.7 on every field, and the
 * largest, `appearances` at z = −1.62, pointing at the UNGATED arm being tighter. An n=5
 * pilot had looked like it pinned four fields (`appearances` 105×5, `popIns` 42×5); n=20
 * says that was noise, which is exactly what an n=5 range statistic is worth on a discrete,
 * clustered distribution. **Do not re-run this experiment.**
 *
 * ⚠️ **What it IS kept for: it turns a precondition nobody had checked into a fact printed
 * on every run.** On all 20 gated launches it reported the structure already stable at
 * gate-open (`settled in 1983–2048 ms`, that is the `quietMs` floor plus one poll), so Home's
 * rows are not still arriving when the sweep starts, and arrival timing is not the
 * mechanism behind the spread. Together with the itinerary line (identical on all 40
 * launches, zero corrective presses), `items` 128 on all 40, `unloads` 59 on all 40 and
 * `popInsCold` 29 on all 40, that pins the harness side of `cellSweepHome` completely, and
 * `binds` still spans 235–255. **The remaining variance is the app binding a different
 * number of cells over an identical ITINERARY**, which is an app question and the one Phase B
 * should be spending itself on. A gate beats an eyeball: this is the durable form of that
 * refutation, so the next session inherits the null instead of re-deriving it.
 *
 * ⚠️ **This said "an identical, settled WORKLOAD" until 2026-08-24, and that was wrong in a
 * way worth keeping visible.** What this gate settles is row structure; `readCellCounts` at
 * the same instant showed the cell-load state there is itself bimodal (`loadsStarted` 90–91
 * low against 100–102 high, disjoint) with 24–35 image loads still in flight. So the sweep
 * starts on a screen that is structurally still but not finished, and the divergence this
 * function was built to hunt has already happened by the time it opens.
 *
 * ⚠️ **More dwell is not the answer either.** Inserting `waitCellsQuiet` BEFORE the sweep
 * as well (roughly doubling the wait) made things worse at n=5, not better: `binds` range 17
 * against the gated arm's 7 and `appearances` 105–126. Recorded so the obvious next knob is
 * known to have been tried.
 *
 * ⚠️ **The ledger's `items` is a weaker certificate than it looks, but it is not blind.**
 * `cell-load` publishes it from `countItems(contentRoot)` at EMIT time, when the screen is
 * hidden and everything has arrived, so it certifies the FINAL structure, not the one the
 * sweep travelled. It did catch the demo fixture drifting 24 -> 25 items mid-campaign, so do
 * not read it as useless; read it as unable to distinguish a sweep over a half-built screen
 * from one over a whole screen that ends the same way. That distinction is what this gate
 * adds, and on Home the answer turned out to be "the screen was whole all along".
 *
 * Extras and search are not gated on this, for the reason `navCellSweepGrid`'s
 * return leg was not folded into `sweepRowList`: their bounds are identical run to run, so a
 * settle can only be a no-op there, and their recorded baselines are the denominator real
 * comparisons were taken at. Cost with no benefit.
 *
 * ## What it watches
 *
 * The row count and every row's child count: the two things `sweepRowList` reads to choose
 * an itinerary, so the gate covers exactly what a moving structure would move. It sees ALL
 * of Home's asynchronous sections, not only latest media, because a skeleton row carries one
 * placeholder child and a populated one carries its items: a section filling in is a change
 * in this sample whichever task filled it.
 *
 * Single reads rather than `getActiveVals`, on the poll-loop carve-out in
 * `tests/rta/lib/CLAUDE.md` and for the same reason `waitCellsQuiet` takes it: a sample that
 * straddles an arriving row reports a DIFFERENCE, which delays quiescence and cannot
 * declare it early.
 *
 * ## What it does not prove: state it, do not discover it later
 *
 * Quiescence is a heuristic, not the app's own "run complete" signal (`isLoadingLatestRows`
 * is an `m` local and reaches no interface). A gap between two rows arriving that exceeds
 * `quietMs` reads as settled. That is why the observed structure is RETURNED and printed on
 * the sweep line: a run whose settle fired early no longer looks like every other run, it
 * announces a different `rows`/`items` pair. The confound becomes visible instead of being
 * eliminated, which is what the ledger's `items` field failed to do.
 *
 * **The itinerary is not read from this gate's return value, on purpose.** `sweepRowList`
 * takes its own look at the same two quantities, so the settle's pair and the swept pair are
 * two INDEPENDENT observations, and that is the only thing that can catch the failure named
 * directly above, because a gate cannot self-detect firing early. Thread the settled sample
 * into the sweep and it becomes authoritative and unfalsifiable: the itinerary would agree
 * with the settle BY CONSTRUCTION, on a mid-build lull exactly as readily as on a finished
 * screen. That is the same weakness that makes the ledger's `items` a poor certificate,
 * reintroduced one layer up. The second opinion is close to free: `sweepRowList` re-reads
 * the pair in TWO round trips, since `getActiveVals` batches the per-row widths, against the
 * ~2000 ms this gate already spends.
 *
 * Warns rather than throwing, exactly as `waitCellsQuiet` does: every caller is a nav that
 * also runs as a functional test, where a red means "the screen did not load".
 *
 * **Why the timeout is 20000 and not `waitCellsQuiet`'s 15000: reasoning added at review,
 * not the basis on which the number was originally picked.** `waitHome`'s rows gate
 * already allows 20000 for `#homeRows.content.getChildCount()` to become non-empty: the HEAD
 * of the latest-rows arrival process. This gate waits for the TAIL of that same process, so
 * the two belong on one budget and should move together when Home's arrival budget moves.
 * `waitCellsQuiet`'s 15000 covers a different situation: it runs AFTER the sweep, when the
 * screen is already settled and quiescence is imminent. No measurement prefers 20000 over
 * 15000: observed settles were ~2000 ms, so either is 7–10x headroom, and the timeout bites
 * only when the structure never stops moving, which warns and proceeds.
 *
 * **The two ways this gives up are different findings and warn differently**, on the same
 * split `waitCellsQuiet` draws between an uninstrumented build and an unreadable keyPath: a
 * structure that never held still means the screen was still being BUILT, while one that
 * stopped answering means the list went AWAY (replaced, unmounted, or swapped by a view
 * change), and telling an operator the second was the first sends them after the wrong bug.
 *
 * @param {string} listId the list's `#id`; rows hang off `<listId>.content`
 * @param {object} [opts]
 * @param {(k:string)=>Promise<any>} [opts.read] defaults to `getActiveVal`
 * @param {boolean} [opts.warn] print the two give-up warnings below. A caller that reports
 *   the outcome in its own words passes `false` (`waitLandingSettled`): these name a sweep.
 * @returns {Promise<{settled:boolean, resolved:boolean, rows:number|undefined,
 *                    items:number|undefined, widths:number[], waitedMs:number}>}
 *   `resolved` is answered at GATE-OPEN: false only when the list never answered at all.
 *   A list that answers once and then vanishes still reports `resolved: true`, because the
 *   structure it hands back is the real one it read before vanishing; the warning is what
 *   carries that it went away. `rows`/`items`/`widths` therefore always describe a structure
 *   this call actually observed, never a failed read.
 */
export async function waitRowsSettled(
  listId,
  { read = getActiveVal, quietMs = 1500, timeout = 20000, interval = 400, warn = true } = {},
) {
  const start = Date.now();
  const sample = async () => {
    const rows = await read(`${listId}.content.getChildCount()`);
    if (typeof rows !== 'number') return { rows: undefined, widths: [] };
    const widths = [];
    for (let r = 0; r < rows; r++) {
      const w = await read(`${listId}.content.${r}.getChildCount()`);
      widths.push(typeof w === 'number' ? w : 0);
    }
    return { rows, widths };
  };
  const total = (s) => s.widths.reduce((n, w) => n + w, 0);
  // Row COUNT is not compared: `widths` has one entry per row by construction, so a row
  // arriving or being removed already differs in length. What the `rows` check IS
  // needed for is the unresolved sample: two consecutive failed reads both produce
  // `{ rows: undefined, widths: [] }`, which compares EQUAL and would otherwise declare a
  // list that stopped answering to be a settled one.
  const same = (a, b) =>
    typeof a.rows === 'number' &&
    typeof b.rows === 'number' &&
    a.widths.length === b.widths.length &&
    a.widths.every((w, i) => w === b.widths[i]);

  let shape = await sample();
  if (typeof shape.rows !== 'number') {
    if (warn)
      console.warn(
        `[nav] ${listId}: the content root did not resolve, so the sweep that follows was not ` +
          'gated on a settled structure. Check the keyPath and whether the list is mounted.',
      );
    return {
      settled: false,
      resolved: false,
      rows: undefined,
      items: undefined,
      widths: [],
      waitedMs: 0,
    };
  }

  // The last sample whose reads SUCCEEDED, tracked separately from `shape` because the two
  // diverge in exactly the case worth reporting well: a list that goes away mid-poll answers
  // `{ rows: undefined, widths: [] }` for the rest of the timeout, so `shape` (which must
  // follow the live reading to keep the settle honest) stops describing anything. Reporting
  // it prints `last undefined row(s)` and blames a screen still being BUILT for a screen that
  // is no longer THERE. Those are two different findings with two different fixes, so the
  // structure this call reports is always one it actually observed.
  let lastGood = shape;
  let lastChange = Date.now();
  while (Date.now() - start < timeout) {
    await sleep(interval);
    const next = await sample();
    if (typeof next.rows === 'number') lastGood = next;
    if (!same(shape, next)) {
      shape = next;
      lastChange = Date.now();
      continue;
    }
    if (Date.now() - lastChange >= quietMs) {
      return {
        settled: true,
        resolved: true,
        rows: shape.rows,
        items: total(shape),
        widths: shape.widths,
        waitedMs: Date.now() - start,
      };
    }
  }
  if (warn)
    console.warn(
      typeof shape.rows === 'number'
        ? `[nav] ${listId}: the row structure never held still for ${quietMs} ms within ` +
            `${timeout} ms — last ${lastGood.rows} row(s), ${total(lastGood)} item(s). The sweep ` +
            'still ran, but it read its bounds off a screen that was still being built, so its ' +
            'counts are comparable only to other runs that also failed to settle.'
        : `[nav] ${listId}: the list STOPPED ANSWERING mid-settle — the last structure it read was ` +
            `${lastGood.rows} row(s), ${total(lastGood)} item(s), and it read nothing for the rest ` +
            `of ${timeout} ms. The screen was replaced or unmounted underneath this call, so the ` +
            'structure reported here is the LAST ONE OBSERVED and NOT the one the sweep travelled.',
    );
  return {
    settled: false,
    resolved: true,
    rows: lastGood.rows,
    items: total(lastGood),
    widths: lastGood.widths,
    waitedMs: Date.now() - start,
  };
}
