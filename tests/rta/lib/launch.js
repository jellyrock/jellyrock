/**
 * Reuse the running app between tests that share a start, restart it when anything the
 * test depends on changed.
 *
 * A cold start costs seconds per test. When the registry, the test hooks (apart from
 * `LIVE_HOOKS`, written back) and the hour are what they were at the last cold start, the
 * next test can begin by returning to the Home tab with focus at row 0, column 0.
 */
import { odc, ecp } from 'roku-test-automation';
import { hardRelaunch } from './driver.js';
import { assertSeedTookEffect } from './seed.js';
import { takeGlobalWrites } from './arrange.js';
import { readRegistryValues } from './registry.js';
import { backToHome, focusHomeRow, selectHomeTab } from './nav.js';
import { focusIsInHomeContent } from './home-list.js';
import {
  waitFocused,
  resendUntilFocused,
  press,
  getActiveVal,
  getActiveVals,
  waitHomeRows,
} from './steps.js';
import { callerSite, recordLaunch, timedAt } from './step-timing.js';
import { refuseIfHeld } from './verbs.js';
import { crossesHourBoundary, runServerResetsHourly } from '../../../scripts/run-record.js';

/** Every `m.global` test hook the specs set. `launch.test.js` fails when a spec sets one not listed here. */
export const RTA_HOOK_FIELDS = [
  'rtaCloseSessionSocket',
  'rtaEmptyUserList',
  'rtaFailRequests',
  'rtaFailVideoLoads',
  'rtaForceStillWatching',
  'rtaGridPageSize',
  'rtaPublicUsersEmpty',
  'rtaScreensaverSeconds',
  'rtaSignInHoldAt',
  'rtaSignInHoldMs',
  'rtaSignInUnreachable',
  'rtaSkeletonHoldMs',
  'rtaSyncPlayDropAsGap',
  'rtaSyncPlayDropCommand',
  'rtaSyncPlayOutOfStepLimitMs',
  'rtaSyncPlaySeekBudgetMs',
];

/** The count of slowed answers still holding a pool slot. An app counter, not a test hook, so it stays out of `RTA_HOOK_FIELDS`. */
const HELD_ANSWERS = 'rtaHeldRequests';

/**
 * Test hooks the app reads on each change, not once at start, so a test's change to one is
 * written back to its cold-start value instead of forcing a restart. Each entry names the app
 * code that reads it; a hook goes here only with that reader named.
 */
export const LIVE_HOOKS = {
  rtaFailRequests:
    'ApiQueueTask and SideEffectTask observe m.global.rtaFailRequests and swap in the new rules on each change',
  rtaFailVideoLoads:
    'LoadVideoContentTask LoadItems_AddVideoContent() reads m.global.rtaFailVideoLoads each time it loads a video',
  rtaGridPageSize:
    'LoadItemsTask2.init() reads m.global.rtaGridPageSize, and BaseGridView makes a new LoadItemsTask2 for each page load',
  rtaScreensaverSeconds:
    'LoadScreenSaverTimeoutTask reads m.global.rtaScreensaverSeconds each time it runs, and AudioPlayerView runs a new one for each playback',
  rtaSkeletonHoldMs:
    'LoadItemsTask2 reads m.global.rtaSkeletonHoldMs each time a genre load reaches its skeleton stage',
};

/**
 * Registry keys the app reads when it uses them, not once at start, so a test's change to
 * one is put back in place instead of forcing a restart. Each entry names the app code
 * that reads it; a key goes here only with that reader named.
 */
export const LIVE_REGISTRY_KEYS = {
  searchRecent:
    'SearchScreen.renderRecentSuggestions() reads it through searchHistory.load() each time it fills the panel',
};

/**
 * Settings the app reads from `m.global.user.settings` when a screen opens or on use, never
 * only at sign-in, so `startFrom` writes them live (its `live`) instead of restarting
 * (ADR 0071). Each entry names the app code that reads it; a setting goes here only with
 * that reader named. The app's auto-sync saves each to the registry (`display.<libraryId>.<key>`
 * for `displaySettings`), so the reuse check ignores those registry keys.
 */
export const LIVE_SETTINGS = {
  displaySettings:
    "BaseGridView reads a library's saved tab (savedDefaultTab()), layout, sort and columns when the library opens",
  itemGridShowTitles: 'BaseGridView.configureGrid() reads it when a library opens',
  playbackCinemaMode:
    'QueueManager.clear() reads it each time a play request clears the queue (ItemDetails launchQueueItemToPlay())',
  playbackInstantReplaySeconds:
    'VideoPlayerView getInstantReplaySeconds() reads it on each replay command',
  playbackNextUpButtonSeconds:
    'VideoPlayerView init() reads it, and PlayerHostView.mountPlayer() creates a new player for each playback',
  playbackPlayNextEpisode:
    'LoadVideoContentTask LoadItems_AddVideoContent() reads it each time it loads a video',
  playbackSegmentActionIntro:
    'VideoPlayerView checkMediaSegments() reads it on each position tick inside a segment',
  playbackSegmentActionRecap:
    'VideoPlayerView checkMediaSegments() reads it on each position tick inside a segment',
  playbackTryDirectH264ProfileLevel:
    'streamSelection triesDirectPlayOverLevel() reads it each time a video loads',
};

/** Whether a registry key is the saved copy of a live setting, which the next start rewrites. */
function isLiveSettingKey(key) {
  return (
    key.startsWith('display.') || (key !== 'displaySettings' && Object.hasOwn(LIVE_SETTINGS, key))
  );
}

/** Whether the reuse check already compares an `m.global` keyPath a test wrote. */
function checkedOnReuse(keyPath) {
  if (RTA_HOOK_FIELDS.includes(keyPath)) return true;
  const prefix = 'user.settings.';
  return keyPath.startsWith(prefix) && Object.hasOwn(LIVE_SETTINGS, keyPath.slice(prefix.length));
}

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
 * registry keys changed and must be put back first (`restore`). It also returns the live
 * hooks to write back (`hooks`).
 *
 * @param {{key, registry, hooks, at, invalid?}|null} prev the last cold start
 * @param {{key, registry, hooks, filters, heldAnswers, globalWrites, now}} cur what is true now
 */
export function reuseVerdict(prev, cur) {
  const restart = (reason) => ({ reason, restore: [], hooks: [] });
  if (!prev) return restart('first test in the file');
  if (prev.key !== cur.key) return restart('a different start');
  if (prev.invalid) return restart(prev.invalid);
  if (cur.resetsHourly !== false && crossesHourBoundary(prev.at, cur.now)) {
    return restart('the demo server reset since the last start');
  }
  const wrote = (cur.globalWrites ?? []).filter((p) => !checkedOnReuse(p));
  if (wrote.length) {
    const more = wrote.length > MAX_NAMED_KEYS ? ', …' : '';
    return restart(`a test wrote m.global: ${wrote.slice(0, MAX_NAMED_KEYS).join(', ')}${more}`);
  }
  const restore = [];
  const keys = [];
  for (const path of changedRegistryKeys(prev.registry, cur.registry)) {
    const i = path.indexOf('/');
    const key = i < 0 ? '' : path.slice(i + 1);
    if (i >= 0 && isLiveSettingKey(key)) continue;
    if (i >= 0 && Object.hasOwn(LIVE_REGISTRY_KEYS, key))
      restore.push({ section: path.slice(0, i), key });
    else keys.push(path);
  }
  if (keys.length) {
    const more = keys.length > MAX_NAMED_KEYS ? ', …' : '';
    return restart(`registry changed: ${keys.slice(0, MAX_NAMED_KEYS).join(', ')}${more}`);
  }
  if (cur.heldAnswers > 0) {
    return restart(`${cur.heldAnswers} slowed answer(s) still hold a pool slot`);
  }
  const hooks = [];
  for (const f of RTA_HOOK_FIELDS) {
    if (stable(prev.hooks?.[f]) === stable(cur.hooks?.[f])) continue;
    if (Object.hasOwn(LIVE_HOOKS, f)) hooks.push(f);
    else return restart(`test hook changed: ${f}`);
  }
  // Session filters live in app memory until sign-out (sessionFilters.bs); a cold start has none.
  const filtered = Object.keys(cur.filters ?? {}).length;
  if (filtered) return restart(`session filters set on ${filtered} tab(s)`);
  return { reason: null, restore, hooks };
}

async function readCurrent() {
  const registry = await readRegistryValues();
  const requests = Object.fromEntries([
    ...RTA_HOOK_FIELDS.map((f) => [f, { base: 'global', keyPath: f }]),
    ...Object.keys(LIVE_SETTINGS).map((s) => [
      `live:${s}`,
      { base: 'global', keyPath: `user.settings.${s}` },
    ]),
    ['session:libraryFilters', { base: 'global', keyPath: 'user.libraryFilters' }],
    ['held:answers', { base: 'global', keyPath: HELD_ANSWERS }],
  ]);
  const { results } = await odc.getValues({ requests });
  const value = (k) => (results?.[k]?.found ? results[k].value : null);
  return {
    registry,
    filters: value('session:libraryFilters'),
    heldAnswers: value('held:answers'),
    hooks: Object.fromEntries(RTA_HOOK_FIELDS.map((f) => [f, value(f)])),
    live: Object.fromEntries(Object.keys(LIVE_SETTINGS).map((s) => [s, value(`live:${s}`)])),
  };
}

/**
 * Make the next `startFrom` restart, for state the reuse check cannot read and `arrange()` did
 * not write, such as server state or a direct launch.
 */
export function invalidateLaunch(reason) {
  if (last) last.invalid = reason;
}

/** Write each live hook back to its value at the last cold start, and check it held. */
async function putBackHooks(hooks, label) {
  if (!hooks.length) return;
  for (const f of hooks) {
    const value = last.hooks?.[f];
    if (value === null || value === undefined) {
      throw new Error(`${label}: no cold-start value of the test hook ${f} to write back`);
    }
    await odc.setValue({ base: 'global', keyPath: f, value });
  }
  const requests = Object.fromEntries(hooks.map((f) => [f, { base: 'global', keyPath: f }]));
  const { results } = await odc.getValues({ requests });
  const wrong = hooks.filter((f) => stable(results?.[f]?.value) !== stable(last.hooks[f]));
  if (wrong.length) throw new Error(`${label}: test hooks did not hold: ${wrong.join(', ')}`);
}

/**
 * A reused start refuses a Home that a test's request fault left behind: a failed row, or a
 * section whose last load did not answer `ok` (a failed refresh changes nothing on screen).
 * A cold start shows neither. The caller falls back to a cold start.
 */
async function refuseFaultedHome(label) {
  const snap = await waitHomeRows(() => true, {
    label: `${label}: Home's rows readable on reuse`,
    timeout: 8000,
  });
  const failed = snap.rows.filter((r) => r.loadFailed).map((r) => r.sectionId);
  const unanswered = Object.entries(snap.results ?? {})
    .filter(([, r]) => r?.status !== 'ok')
    .map(([id]) => id);
  const left = [...new Set([...failed, ...unanswered])];
  if (left.length) {
    throw new Error(`${label}: Home holds a fault a test left: ${left.join(', ')}`);
  }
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
 * Write this start's live settings: the test's own, and every other live setting that no longer
 * holds its value at the last cold start (a test named it, or changed it through the app), put
 * back to that value, so no test's setting reaches the next. Then read them back, since the test
 * acts on them next.
 */
async function applyLive(live, label, current) {
  const changed = Object.keys(LIVE_SETTINGS).filter(
    (n) => stable(current?.[n]) !== stable(last.live?.[n]),
  );
  const names = new Set([...Object.keys(live), ...changed]);
  const values = {};
  for (const name of names) {
    const value = Object.hasOwn(live, name) ? live[name] : last.live?.[name];
    if (value === null || value === undefined) {
      throw new Error(`${label}: no value of the live setting ${name} to write`);
    }
    values[name] = value;
  }
  for (const [name, value] of Object.entries(values)) {
    await odc.setValue({ base: 'global', keyPath: `user.settings.${name}`, value });
  }
  if (names.size) {
    const requests = Object.fromEntries(
      [...names].map((n) => [n, { base: 'global', keyPath: `user.settings.${n}` }]),
    );
    const { results } = await odc.getValues({ requests });
    const wrong = [...names].filter((n) => stable(results?.[n]?.value) !== stable(values[n]));
    if (wrong.length) throw new Error(`${label}: live settings did not hold: ${wrong.join(', ')}`);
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
 * @param {object} [opts.live] settings in LIVE_SETTINGS to write live at this start (ADR 0071)
 * @param {string} opts.label names the caller in logs and errors
 */
export async function startFrom({ key, seed, expectedServer, landing = null, live = {}, label }) {
  for (const name of Object.keys(live)) {
    if (!Object.hasOwn(LIVE_SETTINGS, name)) {
      throw new TypeError(
        `startFrom(): ${name} is not in LIVE_SETTINGS, so it needs a seed and a restart`,
      );
    }
  }
  const globalWrites = takeGlobalWrites();
  const site = callerSite();
  let reason;
  let held;
  let restore = [];
  let hooks = [];
  try {
    held = await readCurrent();
    ({ reason, restore, hooks } = reuseVerdict(last, {
      key,
      ...held,
      globalWrites,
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
        await putBackHooks(hooks, label);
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
        await refuseFaultedHome(label);
        await assertHomeStart(label);
      });
      await applyLive(live, label, held?.live);
      const putBack = [...restore.map((r) => `${r.section}/${r.key}`), ...hooks];
      const put = putBack.join(', ');
      console.log(`[rta] launch reused (${label})${put ? `, put back: ${put}` : ''}`);
      recordLaunch({ label, reused: true, reason: null, ...(putBack.length ? { putBack } : {}) });
      return;
    } catch (err) {
      reason = `back to Home failed: ${err?.message ?? err}`;
    }
  }
  console.log(`[rta] launch restarted (${label}): ${reason}`);
  last = null;
  await seed();
  await hardRelaunch({ reason: 'reuse-check', detail: reason, label });
  await assertSeedTookEffect(expectedServer, label, { landing });
  await assertHomeStart(label);
  last = { key, ...(await readCurrent()), at: new Date().toISOString() };
  await applyLive(live, label, last.live);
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
