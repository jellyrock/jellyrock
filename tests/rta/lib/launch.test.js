/**
 * Hardware-free checks for the launch-reuse decision, start state and test hook list.
 */
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, it, expect, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getValues: vi.fn(),
  setValue: vi.fn(),
  getFocusedNode: vi.fn(),
  hardRelaunch: vi.fn(),
  backToHome: vi.fn(),
  focusHomeRow: vi.fn(),
  selectHomeTab: vi.fn(),
  getActiveVal: vi.fn(),
  getActiveVals: vi.fn(),
  assertSeedTookEffect: vi.fn(),
  sendInput: vi.fn(),
  sendLaunchChannel: vi.fn(),
  waitHomeRows: vi.fn(),
}));

vi.mock('roku-test-automation', () => ({
  odc: {
    getValues: mocks.getValues,
    setValue: mocks.setValue,
    getFocusedNode: mocks.getFocusedNode,
  },
  ecp: {
    sendInput: mocks.sendInput,
    sendLaunchChannel: mocks.sendLaunchChannel,
    Key: { Down: 'Down' },
  },
}));
vi.mock('./driver.js', () => ({ hardRelaunch: mocks.hardRelaunch }));
vi.mock('./seed.js', () => ({ assertSeedTookEffect: mocks.assertSeedTookEffect }));
vi.mock('./registry.js', () => ({ readRegistryValues: async () => ({}) }));
vi.mock('./nav.js', () => ({
  backToHome: mocks.backToHome,
  focusHomeRow: mocks.focusHomeRow,
  selectHomeTab: mocks.selectHomeTab,
}));
// `verbs.js` (for `deepLink`'s refusal) reads more of `steps.js` than `startFrom` does.
vi.mock('./steps.js', async (importOriginal) => ({
  ...(await importOriginal()),
  press: vi.fn(),
  waitFocused: vi.fn(),
  resendUntilFocused: vi.fn(),
  getActiveVal: mocks.getActiveVal,
  getActiveVals: mocks.getActiveVals,
  waitHomeRows: mocks.waitHomeRows,
}));

const {
  reuseVerdict,
  RTA_HOOK_FIELDS,
  LIVE_HOOKS,
  LIVE_REGISTRY_KEYS,
  LIVE_SETTINGS,
  deepLink,
  launchLink,
} = await import('./launch.js');

/** A settings node the fake device holds: getValues reads `user.settings.<name>`, setValue writes it. */
function fakeSettings(store, { holds = true } = {}) {
  mocks.getValues.mockImplementation(async ({ requests }) => ({
    results: Object.fromEntries(
      Object.entries(requests).map(([k, r]) => {
        const name = r.keyPath.startsWith('user.settings.') ? r.keyPath.slice(14) : null;
        return [k, name && name in store ? { found: true, value: store[name] } : { found: false }];
      }),
    ),
  }));
  mocks.setValue.mockImplementation(async ({ keyPath, value }) => {
    if (holds) store[keyPath.slice(14)] = value;
  });
}

describe('startFrom', () => {
  let startFrom;
  let opts;
  let tab;
  let position;

  beforeEach(async () => {
    vi.resetModules();
    vi.resetAllMocks();
    ({ startFrom } = await import('./launch.js'));
    opts = { key: 'home', seed: vi.fn(), expectedServer: 'demo', label: 'launch test' };
    tab = 'home';
    position = [0, 0];
    mocks.getValues.mockResolvedValue({ results: {} });
    mocks.waitHomeRows.mockResolvedValue({
      rows: [{ sectionId: 'resume', loadFailed: false }],
      results: { resume: { status: 'ok', count: 1 } },
    });
    const activeField = (field) => ({ 'subtype()': 'Home', selectedTabId: tab })[field];
    mocks.getActiveVal.mockImplementation(async (field) => activeField(field));
    mocks.getActiveVals.mockImplementation(async (fields) => fields.map(activeField));
    mocks.getFocusedNode.mockImplementation(async () => ({
      node: { subtype: tab === 'home' ? 'HomeRows' : 'FavoritesRows', rowItemFocused: position },
    }));
    mocks.hardRelaunch.mockImplementation(async () => {
      tab = 'home';
      position = [0, 0];
    });
  });

  it('selects Home from Favorites and reuses the launch', async () => {
    mocks.selectHomeTab.mockImplementation(async (id) => {
      tab = id;
    });
    await startFrom(opts);
    tab = 'favorites';
    await startFrom(opts);
    expect(mocks.selectHomeTab).toHaveBeenCalledExactlyOnceWith('home');
    expect(mocks.hardRelaunch).toHaveBeenCalledTimes(1);
  });

  it("records a reused start itself and leaves the restart's record to hardRelaunch", async () => {
    const { setLaunchRecorder } = await import('./step-timing.js');
    const recorder = vi.fn();
    setLaunchRecorder(recorder);
    try {
      await startFrom(opts);
      await startFrom(opts);
    } finally {
      setLaunchRecorder(null);
    }
    expect(mocks.hardRelaunch).toHaveBeenCalledTimes(1);
    expect(mocks.hardRelaunch).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'reuse-check', detail: 'first test in the file' }),
    );
    expect(recorder).toHaveBeenCalledWith(expect.objectContaining({ reused: true, reason: null }));
    expect(recorder).not.toHaveBeenCalledWith(expect.objectContaining({ reused: false }));
  });

  it('reuses Home from column one', async () => {
    await startFrom(opts);
    position = [0, 1];
    mocks.focusHomeRow.mockImplementation(async (row) => {
      position = [row, 0];
    });

    await startFrom(opts);

    expect(mocks.hardRelaunch).toHaveBeenCalledTimes(1);
    expect(opts.seed).toHaveBeenCalledTimes(1);
    expect(mocks.focusHomeRow).toHaveBeenCalledExactlyOnceWith(0, opts.label);
    expect(position).toEqual([0, 0]);
  });

  it('restarts if selecting Home leaves Favorites selected', async () => {
    await startFrom(opts);
    tab = 'favorites';
    await startFrom(opts);
    expect(mocks.selectHomeTab).toHaveBeenCalledExactlyOnceWith('home');
    expect(mocks.hardRelaunch).toHaveBeenCalledTimes(2);
  });

  it('reseeds and relaunches when the warm Home walk fails', async () => {
    await startFrom(opts);
    position = [0, 1];
    mocks.focusHomeRow.mockRejectedValueOnce(new Error('Home walk failed'));

    await startFrom(opts);

    expect(mocks.focusHomeRow).toHaveBeenCalledExactlyOnceWith(0, opts.label);
    expect(opts.seed).toHaveBeenCalledTimes(2);
    expect(mocks.hardRelaunch).toHaveBeenCalledTimes(2);
  });

  it('fails a bad cold landing without correcting it or reusing a stale start', async () => {
    await startFrom(opts);
    mocks.hardRelaunch.mockImplementationOnce(async () => {
      position = [0, 1];
    });
    await expect(startFrom({ ...opts, key: 'other' })).rejects.toThrow('row 0 col 0');
    expect(mocks.selectHomeTab).not.toHaveBeenCalled();
    expect(mocks.focusHomeRow).not.toHaveBeenCalled();
    expect(mocks.assertSeedTookEffect).toHaveBeenCalledTimes(2);
    await startFrom(opts);
    expect(mocks.backToHome).not.toHaveBeenCalled();
    expect(mocks.hardRelaunch).toHaveBeenCalledTimes(3);
  });

  it("writes a test's live settings after a cold start and reads them back", async () => {
    const store = { displaySettings: {}, itemGridShowTitles: true };
    fakeSettings(store);
    const display = { lib1: { defaultTab: 'studios' } };
    await startFrom({ ...opts, live: { displaySettings: display } });
    expect(mocks.setValue).toHaveBeenCalledExactlyOnceWith({
      base: 'global',
      keyPath: 'user.settings.displaySettings',
      value: display,
    });
    expect(store.displaySettings).toEqual(display);
  });

  it('puts back on a reused start a live setting the last test named and this one did not', async () => {
    const store = { displaySettings: {}, itemGridShowTitles: true };
    fakeSettings(store);
    await startFrom({ ...opts, live: { itemGridShowTitles: false } });
    await startFrom(opts);
    expect(mocks.hardRelaunch).toHaveBeenCalledTimes(1);
    expect(mocks.setValue).toHaveBeenLastCalledWith({
      base: 'global',
      keyPath: 'user.settings.itemGridShowTitles',
      value: true,
    });
    expect(store.itemGridShowTitles).toBe(true);
  });

  it('puts back on a reused start a live setting a test changed in the app without naming it', async () => {
    const store = { displaySettings: {}, itemGridShowTitles: true };
    fakeSettings(store);
    await startFrom(opts);
    store.displaySettings = { lib1: { sort_movies: 'SortName' } };
    await startFrom(opts);
    expect(mocks.hardRelaunch).toHaveBeenCalledTimes(1);
    expect(mocks.setValue).toHaveBeenCalledExactlyOnceWith({
      base: 'global',
      keyPath: 'user.settings.displaySettings',
      value: {},
    });
    expect(store.displaySettings).toEqual({});
  });

  it("writes the cold start's rtaFailRequests back before Back, and reuses", async () => {
    let rules = [];
    mocks.getValues.mockImplementation(async ({ requests }) => ({
      results: Object.fromEntries(
        Object.entries(requests).map(([k, r]) => [
          k,
          r.keyPath === 'rtaFailRequests' ? { found: true, value: rules } : { found: false },
        ]),
      ),
    }));
    mocks.setValue.mockImplementation(async ({ keyPath, value }) => {
      if (keyPath === 'rtaFailRequests') rules = value;
    });
    await startFrom(opts);
    rules = [{ prefix: 'playbackInfo', kind: 'timeout' }];
    await startFrom(opts);
    expect(mocks.hardRelaunch).toHaveBeenCalledTimes(1);
    expect(mocks.setValue).toHaveBeenCalledWith({
      base: 'global',
      keyPath: 'rtaFailRequests',
      value: [],
    });
    expect(mocks.setValue.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.backToHome.mock.invocationCallOrder[0],
    );
  });

  it('cold-starts when Home shows a failed row on reuse', async () => {
    await startFrom(opts);
    mocks.waitHomeRows.mockResolvedValueOnce({
      rows: [{ sectionId: 'latest_x', loadFailed: true }],
      results: {},
    });
    await startFrom(opts);
    expect(mocks.hardRelaunch).toHaveBeenCalledTimes(2);
  });

  it('cold-starts when a Home section last answered other than ok', async () => {
    await startFrom(opts);
    mocks.waitHomeRows.mockResolvedValueOnce({
      rows: [{ sectionId: 'resume', loadFailed: false }],
      results: { library: { status: 'failed', count: 2 } },
    });
    await startFrom(opts);
    expect(mocks.hardRelaunch).toHaveBeenCalledTimes(2);
  });

  it('refuses a live setting LIVE_SETTINGS does not list, before touching the device', async () => {
    await expect(startFrom({ ...opts, live: { uiTheme: 'dark' } })).rejects.toThrow(TypeError);
    expect(mocks.getValues).not.toHaveBeenCalled();
    expect(mocks.hardRelaunch).not.toHaveBeenCalled();
  });

  it('fails when a live setting does not read back as written', async () => {
    fakeSettings({ displaySettings: {}, itemGridShowTitles: true }, { holds: false });
    await expect(startFrom({ ...opts, live: { itemGridShowTitles: false } })).rejects.toThrow(
      'live settings did not hold: itemGridShowTitles',
    );
  });
});

const now = '2026-12-01T10:30:00.000Z';
const last = (over = {}) => ({
  key: 'home',
  registry: { JellyRock: { server: 'a' } },
  hooks: { rtaGridPageSize: null },
  at: '2026-12-01T10:10:00.000Z',
  ...over,
});
const current = (over = {}) => ({
  key: 'home',
  registry: { JellyRock: { server: 'a' } },
  hooks: { rtaGridPageSize: null },
  now,
  ...over,
});

describe('startFrom after arrange', () => {
  it('restarts after arrange wrote m.global, then reuses', async () => {
    vi.resetModules();
    vi.resetAllMocks();
    const { startFrom } = await import('./launch.js');
    const { arrange } = await import('./arrange.js');
    const opts = { key: 'home', seed: vi.fn(), expectedServer: 'demo', label: 'launch test' };
    mocks.getValues.mockResolvedValue({ results: {} });
    mocks.setValue.mockResolvedValue(undefined);
    mocks.waitHomeRows.mockResolvedValue({
      rows: [{ sectionId: 'resume', loadFailed: false }],
      results: { resume: { status: 'ok', count: 1 } },
    });
    mocks.getActiveVal.mockImplementation(async () => 'home');
    mocks.getActiveVals.mockImplementation(async (fields) =>
      fields.map((f) => ({ 'subtype()': 'Home', selectedTabId: 'home' })[f]),
    );
    mocks.getFocusedNode.mockResolvedValue({
      node: { subtype: 'HomeRows', rowItemFocused: [0, 0] },
    });
    mocks.hardRelaunch.mockResolvedValue(undefined);
    await startFrom(opts);
    await arrange('user.name', 'x', { from: 'global' });
    await startFrom(opts);
    expect(mocks.hardRelaunch).toHaveBeenCalledTimes(2);
    await startFrom(opts);
    expect(mocks.hardRelaunch).toHaveBeenCalledTimes(2);
  });
});

describe('deepLink', () => {
  const effect = (held) => {
    const met = vi.fn(async () => held());
    return {
      label: 'the grid opened',
      met,
      wait: vi.fn(async () => undefined),
    };
  };

  beforeEach(() => {
    mocks.sendInput.mockReset();
  });

  it('refuses an effect that already holds, and sends nothing', async () => {
    const causes = effect(() => true);
    await expect(deepLink('abc', { causes })).rejects.toThrow(/already held before the deep link/);
    expect(mocks.sendInput).not.toHaveBeenCalled();
    expect(causes.wait).not.toHaveBeenCalled();
  });

  it('sends the link once and returns when the effect is met', async () => {
    const causes = effect(() => false);
    await deepLink('abc', { causes, timeout: 5000, label: 'the grid' });
    expect(mocks.sendInput).toHaveBeenCalledTimes(1);
    expect(mocks.sendInput).toHaveBeenCalledWith({ params: { contentId: 'abc' } });
    expect(causes.wait).toHaveBeenCalledWith({
      timeout: 5000,
      interval: undefined,
      label: 'the grid',
    });
  });

  it('refuses a missing causes, and sends nothing', async () => {
    await expect(deepLink('abc')).rejects.toThrow(TypeError);
    await expect(deepLink('abc', { causes: {} })).rejects.toThrow(/needs causes/);
    expect(mocks.sendInput).not.toHaveBeenCalled();
  });
});

describe('launchLink', () => {
  const effect = (held) => {
    const met = vi.fn(async () => held());
    return {
      label: 'the toast showed',
      met,
      wait: vi.fn(async () => undefined),
    };
  };

  beforeEach(() => {
    mocks.sendLaunchChannel.mockReset();
  });

  it('refuses an effect that already holds, and sends nothing', async () => {
    const causes = effect(() => true);
    await expect(launchLink({ contentId: 'abc' }, { causes })).rejects.toThrow(
      /already held before the launch/,
    );
    expect(mocks.sendLaunchChannel).not.toHaveBeenCalled();
    expect(causes.wait).not.toHaveBeenCalled();
  });

  it('sends the launch once and returns when the effect is met', async () => {
    const causes = effect(() => false);
    await launchLink({ contentId: 'abc', mediaType: 'movie' }, { causes, timeout: 5000 });
    expect(mocks.sendLaunchChannel).toHaveBeenCalledTimes(1);
    expect(mocks.sendLaunchChannel).toHaveBeenCalledWith({
      channelId: 'dev',
      params: { contentId: 'abc', mediaType: 'movie' },
      verifyLaunch: false,
    });
    expect(causes.wait).toHaveBeenCalledWith({
      timeout: 5000,
      interval: undefined,
      label: undefined,
    });
  });

  it('refuses a missing causes, and sends nothing', async () => {
    await expect(launchLink({ contentId: 'abc' })).rejects.toThrow(TypeError);
    await expect(launchLink({ contentId: 'abc' }, { causes: {} })).rejects.toThrow(/needs causes/);
    expect(mocks.sendLaunchChannel).not.toHaveBeenCalled();
  });
});

describe('reuseVerdict', () => {
  it('reuses when the session has no library filters', () => {
    expect(reuseVerdict(last(), current({ filters: {} })).reason).toBeNull();
    expect(reuseVerdict(last(), current({ filters: null })).reason).toBeNull();
  });
  it('restarts when the session has library filters', () => {
    const filters = { 'lib/movies': { status: ['Unplayed'] } };
    expect(reuseVerdict(last(), current({ filters })).reason).toBe(
      'session filters set on 1 tab(s)',
    );
  });
  it('names no filter value in the reason', () => {
    const filters = { 'lib/movies': { status: ['Unplayed'] } };
    expect(reuseVerdict(last(), current({ filters })).reason).not.toContain('Unplayed');
  });
  it('reuses when nothing changed', () => {
    expect(reuseVerdict(last(), current())).toEqual({ reason: null, restore: [], hooks: [] });
  });
  it('restarts for the first test in a file', () => {
    expect(reuseVerdict(null, current()).reason).toBe('first test in the file');
  });
  it('restarts for a different start', () => {
    expect(reuseVerdict(last(), current({ key: 'other' })).reason).toBe('a different start');
  });
  it('restarts with the invalidation reason', () => {
    expect(reuseVerdict(last({ invalid: 'the previous test failed' }), current()).reason).toBe(
      'the previous test failed',
    );
  });
  it('restarts across the hour boundary', () => {
    expect(reuseVerdict(last(), current({ now: '2026-12-01T11:01:00.000Z' })).reason).toBe(
      'the demo server reset since the last start',
    );
  });
  it('keeps the same start across the hour boundary on a server that does not reset', () => {
    expect(
      reuseVerdict(last(), current({ now: '2026-12-01T11:01:00.000Z', resetsHourly: false }))
        .reason,
    ).toBeNull();
  });
  it('names changed registry keys and never their values', () => {
    const v = reuseVerdict(
      last(),
      current({ registry: { JellyRock: { server: 'SECRET-TOKEN' } } }),
    ).reason;
    expect(v).toBe('registry changed: JellyRock/server');
    expect(v).not.toContain('SECRET');
  });
  it('names at most five registry keys', () => {
    const reg = {};
    for (let i = 0; i < 9; i++) reg[`k${i}`] = 'x';
    const v = reuseVerdict(last({ registry: { S: {} } }), current({ registry: { S: reg } })).reason;
    expect(v.match(/S\/k\d/g)).toHaveLength(5);
  });
  it('restarts when a test hook changed', () => {
    expect(reuseVerdict(last(), current({ hooks: { rtaSignInHoldMs: 3 } })).reason).toBe(
      'test hook changed: rtaSignInHoldMs',
    );
  });
  it('restarts when a test wrote m.global with arrange, naming the paths', () => {
    const v = reuseVerdict(
      last(),
      current({ globalWrites: ['user.policy.enableAudioPlaybackTranscoding'] }),
    );
    expect(v.reason).toContain('a test wrote m.global: user.policy.enableAudioPlaybackTranscoding');
  });
  it('reuses when the only writes were a test hook or a live setting', () => {
    const v = reuseVerdict(
      last(),
      current({ globalWrites: ['rtaFailRequests', 'user.settings.itemGridShowTitles'] }),
    );
    expect(v.reason).toBeNull();
  });
  it('writes a changed live hook back instead of restarting', () => {
    const v = reuseVerdict(
      last({ hooks: { rtaFailRequests: [] } }),
      current({ hooks: { rtaFailRequests: [{ prefix: 'playbackInfo', kind: 'timeout' }] } }),
    );
    expect(v).toEqual({ reason: null, restore: [], hooks: ['rtaFailRequests'] });
  });
  it('writes back a changed rtaSkeletonHoldMs instead of restarting', () => {
    const v = reuseVerdict(
      last({ hooks: { rtaSkeletonHoldMs: 0 } }),
      current({ hooks: { rtaSkeletonHoldMs: 15000 } }),
    );
    expect(v).toEqual({ reason: null, restore: [], hooks: ['rtaSkeletonHoldMs'] });
  });
  it('writes back a changed rtaGridPageSize instead of restarting', () => {
    const v = reuseVerdict(
      last({ hooks: { rtaGridPageSize: 0 } }),
      current({ hooks: { rtaGridPageSize: 10 } }),
    );
    expect(v).toEqual({ reason: null, restore: [], hooks: ['rtaGridPageSize'] });
  });
  it('restarts while a slowed answer holds a pool slot', () => {
    const v = reuseVerdict(
      last({ hooks: { rtaFailRequests: [] } }),
      current({
        hooks: { rtaFailRequests: [{ prefix: 'playbackInfo', kind: 'timeout' }] },
        heldAnswers: 1,
      }),
    );
    expect(v.reason).toBe('1 slowed answer(s) still hold a pool slot');
  });
  it('reuses with no answer held', () => {
    expect(reuseVerdict(last(), current({ heldAnswers: 0 })).reason).toBeNull();
    expect(reuseVerdict(last(), current({ heldAnswers: null })).reason).toBeNull();
  });
  it('compares objects regardless of key order', () => {
    const a = last({ hooks: { rtaFailRequests: { a: 1, b: 2 } } });
    expect(
      reuseVerdict(a, current({ hooks: { rtaFailRequests: { b: 2, a: 1 } } })).reason,
    ).toBeNull();
  });
});

describe('live hooks', () => {
  it('names the app code that reads each one', () => {
    expect(LIVE_HOOKS.rtaFailRequests).toContain('ApiQueueTask');
    expect(LIVE_HOOKS.rtaFailRequests).toContain('SideEffectTask');
    expect(LIVE_HOOKS.rtaFailVideoLoads).toContain('LoadVideoContentTask');
    expect(LIVE_HOOKS.rtaGridPageSize).toContain('LoadItemsTask2');
    expect(LIVE_HOOKS.rtaScreensaverSeconds).toContain('LoadScreenSaverTimeoutTask');
    expect(LIVE_HOOKS.rtaSkeletonHoldMs).toContain('LoadItemsTask2');
  });
  it('lists only test hooks', () => {
    for (const f of Object.keys(LIVE_HOOKS)) expect(RTA_HOOK_FIELDS).toContain(f);
  });
});

describe('live-read registry keys', () => {
  it('lists searchRecent with the app code that reads it', () => {
    expect(LIVE_REGISTRY_KEYS.searchRecent).toContain('searchHistory.load()');
  });
  it('names a live-read key to put back instead of restarting', () => {
    const v = reuseVerdict(
      last({ registry: { u1: { searchRecent: '["a"]', server: 'a' } } }),
      current({ registry: { u1: { searchRecent: '["b"]', server: 'a' } } }),
    );
    expect(v).toEqual({
      reason: null,
      restore: [{ section: 'u1', key: 'searchRecent' }],
      hooks: [],
    });
  });
  it('names a key the snapshot lacked too (the put-back deletes it)', () => {
    const v = reuseVerdict(
      last({ registry: { u1: { server: 'a' } } }),
      current({ registry: { u1: { server: 'a', searchRecent: '["b"]' } } }),
    );
    expect(v.restore).toEqual([{ section: 'u1', key: 'searchRecent' }]);
  });
  it('still restarts for another changed key, naming only that one', () => {
    const v = reuseVerdict(
      last({ registry: { u1: { searchRecent: 'x', server: 'a' } } }),
      current({ registry: { u1: { searchRecent: 'y', server: 'b' } } }),
    );
    expect(v.reason).toBe('registry changed: u1/server');
  });
});

describe('live settings', () => {
  it('names the app code that reads each one', () => {
    expect(LIVE_SETTINGS.displaySettings).toContain('savedDefaultTab()');
    expect(LIVE_SETTINGS.itemGridShowTitles).toContain('configureGrid()');
  });
  it('reuses when only live settings changed in the registry', () => {
    const v = reuseVerdict(
      last({ registry: { u1: { server: 'a' } } }),
      current({
        registry: {
          u1: { server: 'a', 'display.lib1.defaultTab': 'studios', itemGridShowTitles: 'false' },
        },
      }),
    );
    expect(v).toEqual({ reason: null, restore: [], hooks: [] });
  });
  it('still restarts for another changed key beside a live setting', () => {
    const v = reuseVerdict(
      last({ registry: { u1: { server: 'a' } } }),
      current({ registry: { u1: { server: 'b', 'display.lib1.defaultTab': 'studios' } } }),
    );
    expect(v.reason).toBe('registry changed: u1/server');
  });
});

describe('RTA_HOOK_FIELDS', () => {
  it('lists every rta hook the suite sets', () => {
    const root = path.resolve(import.meta.dirname, '..');
    const found = new Set();
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.js') && !e.name.endsWith('.test.js')) {
          for (const m of fs
            .readFileSync(p, 'utf8')
            .matchAll(/(?:keyPath: |\barrange\(\s*)'(rta\w+)'/g))
            found.add(m[1]);
        }
      }
    };
    walk(root);
    expect(found.size).toBeGreaterThan(0);
    expect([...found].sort()).toEqual([...RTA_HOOK_FIELDS].sort());
  });
});
