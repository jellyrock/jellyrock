/**
 * Reuse the running app between tests that share a start, restart it when anything the
 * test depends on changed.
 *
 * A cold start costs seconds per test. When the registry, the test hooks and the hour are
 * what they were at the last cold start, the next test can begin by returning to the
 * Home tab with focus at row 0, column 0.
 */
import path from 'node:path';
import { expect } from 'vitest';
import { odc, ecp } from 'roku-test-automation';
import { hardRelaunch } from './driver.js';
import { assertSeedTookEffect } from './seed.js';
import { readRegistryValues } from './registry.js';
import { backToHome, focusHomeRow, selectHomeTab } from './nav.js';
import { focusIsInHomeContent } from './home-list.js';
import { waitFocused, resendUntilFocused, press, getActiveVal, getActiveVals } from './steps.js';
import { callerSite, timedAt } from './step-timing.js';
import { refuseIfHeld } from './verbs.js';
import {
  crossesHourBoundary,
  recordTiming,
  runServerResetsHourly,
} from '../../../scripts/run-record.js';

/** Every `m.global` test hook the specs set. `launch.test.js` fails when a spec sets one not listed here. */
export const RTA_HOOK_FIELDS = [
  'rtaEmptyUserList',
  'rtaFailRequests',
  'rtaForceStillWatching',
  'rtaGridPageSize',
  'rtaSignInHoldAt',
  'rtaSignInHoldMs',
  'rtaSkeletonHoldMs',
  'rtaSyncPlaySeekBudgetMs',
];

/**
 * Registry keys the app reads when it uses them, not once at start, so a test's change to
 * one is put back in place instead of forcing a restart. Each entry names the app code
 * that reads it; a key goes here only with that reader named.
 */
export const LIVE_REGISTRY_KEYS = {
  searchRecent:
    'SearchScreen.renderRecentSuggestions() reads it through searchHistory.load() each time it fills the panel',
};

const MAX_NAMED_KEYS = 5;

/** The last cold start in this test file (Vitest isolates modules per file). */
let last = null;

const stable = (v) =>
  JSON.stringify(v ?? null, (_k, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)))
      : x,
  );

/** Registry entries that differ, as `section/key`, never values (the registry holds an auth token). */
function changedRegistryKeys(a, b) {
  const out = [];
  const sections = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  for (const s of sections) {
    const x = a?.[s];
    const y = b?.[s];
    if (x && y && typeof x === 'object' && typeof y === 'object') {
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
        if (stable(x[k]) !== stable(y[k])) out.push(`${s}/${k}`);
      }
    } else if (stable(x) !== stable(y)) {
      out.push(s);
    }
  }
  return out;
}

/**
 * Why the app must restart (`reason`, `null` when it can be reused) and which live-read
 * registry keys changed and must be put back first (`restore`).
 *
 * @param {{key, registry, hooks, at, invalid?}|null} prev the last cold start
 * @param {{key, registry, hooks, now}} cur what is true now
 */
export function reuseVerdict(prev, cur) {
  const restart = (reason) => ({ reason, restore: [] });
  if (!prev) return restart('first test in the file');
  if (prev.key !== cur.key) return restart('a different start');
  if (prev.invalid) return restart(prev.invalid);
  if (cur.resetsHourly !== false && crossesHourBoundary(prev.at, cur.now)) {
    return restart('the demo server reset since the last start');
  }
  const restore = [];
  const keys = [];
  for (const path of changedRegistryKeys(prev.registry, cur.registry)) {
    const i = path.indexOf('/');
    const key = i < 0 ? '' : path.slice(i + 1);
    if (i >= 0 && Object.hasOwn(LIVE_REGISTRY_KEYS, key))
      restore.push({ section: path.slice(0, i), key });
    else keys.push(path);
  }
  if (keys.length) {
    const more = keys.length > MAX_NAMED_KEYS ? ', …' : '';
    return restart(`registry changed: ${keys.slice(0, MAX_NAMED_KEYS).join(', ')}${more}`);
  }
  for (const f of RTA_HOOK_FIELDS) {
    if (stable(prev.hooks?.[f]) !== stable(cur.hooks?.[f])) {
      return restart(`test hook changed: ${f}`);
    }
  }
  return { reason: null, restore };
}

async function readHooks() {
  const requests = Object.fromEntries(
    RTA_HOOK_FIELDS.map((f) => [f, { base: 'global', keyPath: f }]),
  );
  const { results } = await odc.getValues({ requests });
  return Object.fromEntries(
    RTA_HOOK_FIELDS.map((f) => [f, results?.[f]?.found ? results[f].value : null]),
  );
}

async function readCurrent() {
  const registry = await readRegistryValues();
  const hooks = await readHooks();
  return { registry, hooks };
}

/**
 * Write the launch verdict to the run record, so a run says why each restart happened.
 * Registry keys appear by name only. A timing record must never fail a test.
 */
function recordLaunch(label, reused, reason, putBack = []) {
  try {
    const state = expect.getState();
    recordTiming({
      kind: 'launch',
      file: path.relative(process.cwd(), state.testPath ?? ''),
      name: state.currentTestName ?? null,
      label,
      reused,
      reason,
      ...(putBack.length ? { putBack } : {}),
    });
  } catch (err) {
    console.warn(`[rta] launch record: ${err?.message ?? err}`);
  }
}

/** Make the next `startFrom` restart, for a test that changed state the app caches. */
export function invalidateLaunch(reason) {
  if (last) last.invalid = reason;
}

async function assertHomeStart(label) {
  const [view, selectedTabId] = await getActiveVals(['subtype()', 'selectedTabId']);
  const focused = await odc.getFocusedNode({ includeNode: true });
  const at = focused?.node?.rowItemFocused;
  if (
    view !== 'Home' ||
    selectedTabId !== 'home' ||
    focused?.node?.subtype !== 'HomeRows' ||
    at?.[0] !== 0 ||
    at?.[1] !== 0
  ) {
    throw new Error(
      `${label}: expected focus on Home tab row 0 col 0: view=${view} selectedTabId=${selectedTabId} focus=${focused?.node?.subtype} keyPath=${focused?.keyPath} rowItemFocused=${JSON.stringify(at)}`,
    );
  }
}

/**
 * Put the app on Home's Home tab, with focus at row 0, column 0.
 *
 * @param {object} opts
 * @param {string} opts.key names the start; a different key always restarts
 * @param {() => Promise<unknown>} opts.seed writes the registry (cold path only)
 * @param {string} opts.expectedServer the server the seed must have set
 * @param {object|null} [opts.landing] passed to `assertSeedTookEffect`
 * @param {string} opts.label names the caller in logs and errors
 */
export async function startFrom({ key, seed, expectedServer, landing = null, label }) {
  const site = callerSite();
  let reason;
  let restore = [];
  try {
    ({ reason, restore } = reuseVerdict(last, {
      key,
      ...(await readCurrent()),
      now: new Date().toISOString(),
      resetsHourly: runServerResetsHourly(),
    }));
  } catch (err) {
    reason = `could not read the app state: ${err?.message ?? err}`;
  }
  if (reason === null) {
    try {
      await timedAt('reset', site, async () => {
        for (const { section, key: k } of restore) {
          const prevValue = last.registry?.[section]?.[k];
          await odc.writeRegistry({ values: { [section]: { [k]: prevValue ?? null } } });
        }
        await backToHome(label);
        const focused = await odc.getFocusedNode({ includeNode: true });
        if (!focusIsInHomeContent(focused)) {
          // A direct Down: `walkFocusUntil` sends nothing while focus is outside the active
          // routed view, and the overhang is outside it. Down on an overhang icon only sets
          // requestFocusReturn (JROverhangIcon `onKeyEvent`), so it cannot open anything.
          await press(ecp.Key.Down);
          await waitFocused(focusIsInHomeContent, {
            action: resendUntilFocused(ecp.Key.Down, focusIsInHomeContent),
            timeout: 8000,
            interval: 400,
            label: `${label}: focus into Home's content`,
          });
        }
        if ((await getActiveVal('selectedTabId')) === 'favorites') {
          await selectHomeTab('home');
        }
        await focusHomeRow(0, label);
        await assertHomeStart(label);
      });
      const putBack = restore.map((r) => `${r.section}/${r.key}`);
      const put = putBack.join(', ');
      console.log(`[rta] launch reused (${label})${put ? `, put back: ${put}` : ''}`);
      recordLaunch(label, true, null, putBack);
      return;
    } catch (err) {
      reason = `back to Home failed: ${err?.message ?? err}`;
    }
  }
  console.log(`[rta] launch restarted (${label}): ${reason}`);
  recordLaunch(label, false, reason);
  last = null;
  await seed();
  await hardRelaunch();
  await assertSeedTookEffect(expectedServer, label, { landing });
  await assertHomeStart(label);
  last = { key, ...(await readCurrent()), at: new Date().toISOString() };
}

/**
 * Open a place by a runtime deep link (ECP `/input`, with `contentId`): the Roku equivalent of
 * opening an address. It is how a test reaches a place a viewer reaches from outside the app,
 * so it lives with the other ways a test starts somewhere. Refuses an effect that already
 * holds, sends the link once, and returns when `causes` is met. It never re-sends.
 *
 * @param {string} contentId the item or library the link opens
 * @param {object} opts
 * @param {{label: string, met: Function, wait: Function}} opts.causes the effect the link brings about
 */
export async function deepLink(contentId, { causes, timeout, interval, label } = {}) {
  if (typeof causes?.wait !== 'function' || typeof causes?.met !== 'function') {
    throw new TypeError('deepLink() needs causes: the condition this link should bring about');
  }
  await refuseIfHeld('deepLink', causes, 'the deep link', 'the link');
  await ecp.sendInput({ params: { contentId } });
  return causes.wait({ timeout, interval, label });
}

/**
 * Open the app by an ECP `/launch` (the companion plugin's wake, ADR 0023): the sibling of
 * `deepLink` for a test that enters from outside the app through the launch route. Roku may
 * hand the launch to the running app or restart it, so `causes` must be an effect both paths
 * produce. Refuses an effect that already holds, sends the launch once, and returns when
 * `causes` is met. It never re-sends.
 *
 * @param {object} params the launch parameters (`contentId`, `mediaType`)
 * @param {object} opts
 * @param {{label: string, met: Function, wait: Function}} opts.causes the effect the launch brings about
 */
export async function launchLink(params, { causes, timeout, interval, label } = {}) {
  if (typeof causes?.wait !== 'function' || typeof causes?.met !== 'function') {
    throw new TypeError('launchLink() needs causes: the condition this launch should bring about');
  }
  await refuseIfHeld('launchLink', causes, 'the launch', 'the launch');
  await ecp.sendLaunchChannel({ channelId: 'dev', params, verifyLaunch: false });
  return causes.wait({ timeout, interval, label });
}
