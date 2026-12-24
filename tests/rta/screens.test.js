/**
 * `firstUnmetRequirement`: how a screen's `requires` gates are resolved.
 *
 * This exists because the gate is honored by TWO consumers (the functional suite and the
 * store-screenshot orchestrator) and a screen gated in one but not the other is a silent
 * hole: the suite would skip while the orchestrator drove a nav whose button the fixture
 * never renders, burning a ~15-minute matrix run. Both now call this one resolver, so the
 * contract it implements is worth pinning rather than re-reading at each call site.
 *
 * The SHORT-CIRCUIT is the part that matters. `trickplay` carries two gates, and the
 * second (`TRICKPLAY_DATA`) issues a server request keyed on the item id the first
 * (`HERO_PRESENT`) exists to establish. Run out of order, or without stopping at the
 * first failure, it queries with an empty id, which answers "no trickplay" for a reason
 * that has nothing to do with trickplay.
 */
import http from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  firstUnmetRequirement,
  FAVORITES_FIXTURE,
  RESUME_FIXTURE,
  PLAYBACK_FIXTURE,
  withScreenState,
  SCREENS,
  GROUPS,
  WANTED_SCREENS,
} from './screens.js';
import { PLAYBACK_NAVS } from './lib/nav.js';
import { registryProblems } from '../../scripts/lib/screenshot-gallery.js';
import { canMakeViewer, newViewerLike, retireViewer } from './lib/viewer.js';

// The account helpers have their own gate (`lib/viewer.test.js`); here only the calls matter.
vi.mock('./lib/viewer.js', () => ({
  NEEDS_ADMIN: 'not an administrator',
  canMakeViewer: vi.fn(),
  newViewerLike: vi.fn(),
  retireViewer: vi.fn(),
}));

const met = (label) => ({ probe: vi.fn().mockResolvedValue(true), reason: `${label} unmet` });
const unmet = (label) => ({ probe: vi.fn().mockResolvedValue(false), reason: `${label} unmet` });

describe('firstUnmetRequirement', () => {
  describe('library gate for a `view` screen', () => {
    const screen = (extra = {}) => ({ name: 'p', view: { collectionType: 'playlists' }, ...extra });

    it('returns a gate naming the missing library', async () => {
      const found = await firstUnmetRequirement(screen(), {
        libraries: [{ name: 'Movies', collectionType: 'movies', id: 'm1' }],
      });
      expect(found.reason).toBe('server has no "playlists" library');
    });

    it('returns null when the library is present', async () => {
      const libraries = [{ name: 'Playlists', collectionType: 'playlists', id: 'p1' }];
      expect(await firstUnmetRequirement(screen(), { libraries })).toBeNull();
    });

    it('short-circuits: a declared gate is not called when the library is missing', async () => {
      const gate = met('declared');
      const found = await firstUnmetRequirement(screen({ requires: gate }), { libraries: [] });
      expect(found.reason).toBe('server has no "playlists" library');
      expect(gate.probe).not.toHaveBeenCalled();
    });
  });

  describe('administrator gate for a `viewer` screen', () => {
    const ctx = { admin: { userId: 'admin' } };
    const screen = (extra = {}) => ({ name: 'p', viewer: {}, ...extra });

    it("is unmet without an administrator, before the screen's own gates run", async () => {
      vi.mocked(canMakeViewer).mockResolvedValueOnce(false);
      const gate = met('declared');
      const found = await firstUnmetRequirement(screen({ requires: gate }), ctx);
      expect(found.reason).toBe('not an administrator');
      expect(canMakeViewer).toHaveBeenLastCalledWith(ctx.admin);
      expect(gate.probe).not.toHaveBeenCalled();
    });

    it('is met without an administrator when the account is optional', async () => {
      vi.mocked(canMakeViewer).mockResolvedValueOnce(false);
      expect(await firstUnmetRequirement(screen({ viewerOptional: true }), ctx)).toBeNull();
    });

    it('is met with one', async () => {
      vi.mocked(canMakeViewer).mockResolvedValueOnce(true);
      expect(await firstUnmetRequirement(screen(), ctx)).toBeNull();
    });
  });

  it('returns null for a screen that declares no requirements', async () => {
    expect(await firstUnmetRequirement({ name: 'home' }, {})).toBeNull();
  });

  it('accepts a SINGLE gate object, not only a list', async () => {
    const gate = unmet('single');
    expect(await firstUnmetRequirement({ requires: gate }, {})).toBe(gate);
    expect(await firstUnmetRequirement({ requires: met('single') }, {})).toBeNull();
  });

  it('returns null when every gate in a list is met', async () => {
    expect(await firstUnmetRequirement({ requires: [met('a'), met('b')] }, {})).toBeNull();
  });

  // Returning the GATE rather than a boolean is what preserves each one's own `reason`.
  // "one of two preconditions failed" is not an actionable skip message.
  it('returns the FIRST unmet gate, so its own reason is the one reported', async () => {
    const second = unmet('second');
    const third = unmet('third');
    const found = await firstUnmetRequirement({ requires: [met('first'), second, third] }, {});
    expect(found).toBe(second);
    expect(found.reason).toBe('second unmet');
  });

  // THE REASON THIS IS TESTED. A later gate must not run once an earlier one has failed:
  // TRICKPLAY_DATA would query the server with an empty item id and report "no trickplay"
  // for a missing FILM.
  it('short-circuits — a gate after a failure never runs', async () => {
    const first = unmet('first');
    const second = met('second');
    await firstUnmetRequirement({ requires: [first, second] }, {});
    expect(first.probe).toHaveBeenCalledTimes(1);
    expect(second.probe).not.toHaveBeenCalled();
  });

  it('passes the nav ctx through to each probe', async () => {
    const gate = met('ctx');
    const ctx = { heroId: 'abc', session: { serverUrl: 'http://x' } };
    await firstUnmetRequirement({ requires: gate }, ctx);
    expect(gate.probe).toHaveBeenCalledWith(ctx);
  });

  // A probe may be a plain synchronous predicate (HERO_PRESENT is one: it only reads a
  // field), so the resolver must not require a promise.
  it('accepts a synchronous probe as well as an async one', async () => {
    const sync = { probe: (ctx) => Boolean(ctx.heroId), reason: 'no hero' };
    expect(await firstUnmetRequirement({ requires: sync }, { heroId: '' })).toBe(sync);
    expect(await firstUnmetRequirement({ requires: sync }, { heroId: 'x' })).toBeNull();
  });
});

describe('tvLibraryNetworks gate', () => {
  let server;
  let count;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ Items: [], TotalRecordCount: count }));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
  });
  afterAll(() => new Promise((r) => server.close(r)));

  const screen = SCREENS.find((s) => s.name === 'tvLibraryNetworks');
  const ctx = () => ({
    libraries: [{ name: 'Shows', collectionType: 'tvshows', id: 'tv1' }],
    session: {
      serverUrl: `http://127.0.0.1:${server.address().port}`,
      userId: 'u1',
      token: 't',
    },
  });

  it('is unmet when the TV library has no network', async () => {
    count = 0;
    const found = await firstUnmetRequirement(screen, ctx());
    expect(found?.reason).toMatch(/no network/);
  });

  it('is met when the TV library has a network', async () => {
    count = 1;
    expect(await firstUnmetRequirement(screen, ctx())).toBeNull();
  });
});

describe('the screen registry', () => {
  it('has a group and a caption for every capture-eligible screen, and no other gallery problem', () => {
    expect(registryProblems({ screens: SCREENS, groups: GROUPS, wanted: WANTED_SCREENS })).toEqual(
      [],
    );
  });

  it("starts with serverSelect, the gallery's first screen", () => {
    expect(SCREENS[0].name).toBe('serverSelect');
  });

  it('draws movieDetails in the store set where no account can be made', () => {
    const movieDetails = SCREENS.find((s) => s.name === 'movieDetails');
    expect(movieDetails.viewerOptional).toBe(true);
    expect(movieDetails.capture.store).toBe(true);
  });

  it('puts exactly 6 screens in the store set', () => {
    const store = SCREENS.filter((s) => s.capture?.store).map((s) => s.name);
    expect(store, 'a seventh store screenshot is a Developer Portal decision').toHaveLength(6);
  });
});

describe('the screen registry and playback', () => {
  it('gives every screen whose nav starts playback a teardown that restores the watch state', () => {
    const restoring = [RESUME_FIXTURE.teardown, PLAYBACK_FIXTURE.teardown];
    const missing = SCREENS.filter(
      (s) => PLAYBACK_NAVS.includes(s.nav) && !restoring.includes(s.teardown),
    ).map((s) => s.name);
    expect(PLAYBACK_NAVS.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });
});

describe('RESUME_FIXTURE', () => {
  let server;
  let session;
  let userData; // the demo's stored state for the hero
  let posts;
  let failPosts = 0; // how many of the next POSTs answer 500
  let applyBeforeFailing = false; // a failing POST still changes the state, as a lost reply does

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.method === 'POST') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          const sent = JSON.parse(body);
          posts.push(sent);
          if (failPosts > 0) {
            failPosts--;
            if (applyBeforeFailing) {
              userData = { Played: sent.Played, PlaybackPositionTicks: sent.PlaybackPositionTicks };
            }
            res.writeHead(500, { 'Content-Type': 'application/json' }).end('{}');
            return;
          }
          userData = { Played: sent.Played, PlaybackPositionTicks: sent.PlaybackPositionTicks };
          res.writeHead(204).end();
        });
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ UserData: userData }));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    session = {
      serverUrl: `http://127.0.0.1:${server.address().port}`,
      userId: 'u1',
      token: 't',
    };
  });
  afterAll(() => new Promise((r) => server.close(r)));

  it('sets an unplayed resume point, then puts back exactly what it found', async () => {
    userData = { Played: true, PlaybackPositionTicks: 17140000000 };
    posts = [];
    const ctx = { session, heroId: 'hero' };

    await RESUME_FIXTURE.setup(ctx);
    expect(userData.Played).toBe(false);
    expect(userData.PlaybackPositionTicks).toBeGreaterThan(0);

    await RESUME_FIXTURE.teardown(ctx);
    expect(userData).toEqual({ Played: true, PlaybackPositionTicks: 17140000000 });
  });

  it('puts back the state it first found when a retry follows a failed restore', async () => {
    userData = { Played: true, PlaybackPositionTicks: 17140000000 };
    posts = [];
    const ctx = { session, heroId: 'hero' };

    await RESUME_FIXTURE.setup(ctx);
    failPosts = 1;
    await expect(RESUME_FIXTURE.teardown(ctx)).rejects.toThrow();
    // The capture's next attempt runs setup again while the fixture's state is still set.
    await RESUME_FIXTURE.setup(ctx);
    await RESUME_FIXTURE.teardown(ctx);
    expect(userData).toEqual({ Played: true, PlaybackPositionTicks: 17140000000 });
  });

  it('puts back the state when the change landed but its reply failed', async () => {
    userData = { Played: true, PlaybackPositionTicks: 17140000000 };
    posts = [];
    const ctx = { session, heroId: 'hero' };

    failPosts = 1;
    applyBeforeFailing = true;
    await expect(RESUME_FIXTURE.setup(ctx)).rejects.toThrow();
    applyBeforeFailing = false;
    await RESUME_FIXTURE.teardown(ctx);
    expect(userData).toEqual({ Played: true, PlaybackPositionTicks: 17140000000 });
  });

  it('touches nothing when the hero is not on the server', async () => {
    userData = { Played: false, PlaybackPositionTicks: 0 };
    posts = [];
    await RESUME_FIXTURE.setup({ session, heroId: '' });
    await RESUME_FIXTURE.teardown({ session, heroId: '' });
    expect(posts).toEqual([]);
  });
});

describe('PLAYBACK_FIXTURE', () => {
  let server;
  let session;
  let userData;
  let posts;
  let methods;

  beforeAll(async () => {
    methods = [];
    server = http.createServer((req, res) => {
      methods.push(req.method);
      if (req.method === 'DELETE') {
        userData = { ...userData, Played: false, PlayCount: 0 };
        delete userData.LastPlayedDate;
        res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
        return;
      }
      if (req.method === 'POST') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          const sent = JSON.parse(body);
          posts.push(sent);
          // The real server ignores a null LastPlayedDate.
          const { LastPlayedDate, ...rest } = sent;
          userData = { ...userData, ...rest };
          if (LastPlayedDate) userData.LastPlayedDate = LastPlayedDate;
          res.writeHead(204).end();
        });
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ UserData: userData }));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    session = {
      serverUrl: `http://127.0.0.1:${server.address().port}`,
      userId: 'u1',
      token: 't',
    };
  });
  afterAll(() => new Promise((r) => server.close(r)));

  it('changes nothing in setup and puts back what playback saved', async () => {
    userData = { Played: false, PlaybackPositionTicks: 5000 };
    posts = [];
    const ctx = { session, heroId: 'hero' };

    await PLAYBACK_FIXTURE.setup(ctx);
    expect(posts).toEqual([]);
    userData = { Played: false, PlaybackPositionTicks: 99999 }; // playback stopped here

    await PLAYBACK_FIXTURE.teardown(ctx);
    expect(userData).toMatchObject({ Played: false, PlaybackPositionTicks: 5000 });
  });

  it('puts back the play count and last played date that playback changed', async () => {
    methods = [];
    userData = {
      Played: true,
      PlaybackPositionTicks: 0,
      PlayCount: 10,
      LastPlayedDate: '2026-01-02T03:04:05.0000000Z',
    };
    posts = [];
    const ctx = { session, heroId: 'hero' };

    await PLAYBACK_FIXTURE.setup(ctx);
    userData = {
      Played: true,
      PlaybackPositionTicks: 99999,
      PlayCount: 13,
      LastPlayedDate: '2026-12-06T10:00:00.0000000Z',
    };

    await PLAYBACK_FIXTURE.teardown(ctx);
    expect(userData.PlayCount).toBe(10);
    expect(userData.LastPlayedDate).toBe('2026-01-02T03:04:05.0000000Z');
    expect(methods).not.toContain('DELETE');
  });

  it('clears a last played date that playback set when none was saved', async () => {
    userData = { Played: false, PlaybackPositionTicks: 5000, PlayCount: 4 };
    posts = [];
    methods = [];
    const ctx = { session, heroId: 'hero' };

    await PLAYBACK_FIXTURE.setup(ctx);
    userData = {
      Played: true,
      PlaybackPositionTicks: 99999,
      PlayCount: 7,
      LastPlayedDate: '2026-12-06T10:00:00.0000000Z',
    };

    await PLAYBACK_FIXTURE.teardown(ctx);
    expect(userData.LastPlayedDate).toBeUndefined();
    expect(userData).toMatchObject({ Played: false, PlaybackPositionTicks: 5000, PlayCount: 4 });
    expect(methods).toContain('DELETE');
  });

  it('touches nothing when the hero is not on the server', async () => {
    userData = { Played: false, PlaybackPositionTicks: 0 };
    posts = [];
    await PLAYBACK_FIXTURE.setup({ session, heroId: '' });
    await PLAYBACK_FIXTURE.teardown({ session, heroId: '' });
    expect(posts).toEqual([]);
  });
});

describe('FAVORITES_FIXTURE', () => {
  let server;
  let favorites; // the user's favorite ids on the fake server
  let failWrites = 0; // how many of the next favorite writes answer 500
  const library = {
    mv: [
      { Id: 'm1', Type: 'Movie' },
      { Id: 'm2', Type: 'Movie' },
      { Id: 'm3', Type: 'Movie' },
      { Id: 'm4', Type: 'Movie' },
    ],
    tv: [{ Id: 's1', Type: 'Series' }],
  };

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      const json = (status, body) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (url.pathname === '/System/Info/Public') return json(200, { Version: '10.11.0' });
      const fav = url.pathname.match(/^\/UserFavoriteItems\/(.+)$/);
      if (fav) {
        if (failWrites > 0) {
          failWrites--;
          return json(500, {});
        }
        if (req.method === 'POST') favorites.add(fav[1]);
        else favorites.delete(fav[1]);
        return json(200, {});
      }
      if (url.pathname === '/Items' && url.searchParams.get('Filters') === 'IsFavorite') {
        return json(200, { Items: [...favorites].map((Id) => ({ Id })) });
      }
      if (url.pathname === '/Items') {
        return json(200, { Items: library[url.searchParams.get('ParentId')] ?? [] });
      }
      return json(404, {});
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
  });
  afterAll(() => new Promise((r) => server.close(r)));

  const ctx = () => ({
    session: { serverUrl: `http://127.0.0.1:${server.address().port}`, userId: 'u1', token: 't' },
    libraries: [
      { name: 'Movies', collectionType: 'movies', id: 'mv' },
      { name: 'Shows', collectionType: 'tvshows', id: 'tv' },
    ],
  });

  it('makes the favorites the fixed set, then puts back the set it found', async () => {
    favorites = new Set(['m4', 'x9']);
    await FAVORITES_FIXTURE.setup(ctx());
    expect([...favorites].sort()).toEqual(['m1', 'm2', 'm3', 's1']);
    await FAVORITES_FIXTURE.teardown(ctx());
    expect([...favorites].sort()).toEqual(['m4', 'x9']);
  });

  it('puts back the set it first found when a retry follows a failed restore', async () => {
    favorites = new Set(['m4', 'x9']);
    await FAVORITES_FIXTURE.setup(ctx());
    failWrites = 1;
    await expect(FAVORITES_FIXTURE.teardown(ctx())).rejects.toThrow();
    // The capture's next attempt runs setup again while the fixture's set is still in place.
    await FAVORITES_FIXTURE.setup(ctx());
    await FAVORITES_FIXTURE.teardown(ctx());
    expect([...favorites].sort()).toEqual(['m4', 'x9']);
  });
});

describe('withScreenState', () => {
  const screen = (over = {}) => ({ name: 's', ...over });

  it('runs setup, the body, then teardown, and returns what the body returned', async () => {
    const order = [];
    const result = await withScreenState(
      screen({
        setup: async () => order.push('setup'),
        teardown: async () => order.push('teardown'),
      }),
      {},
      async () => {
        order.push('body');
        return 7;
      },
    );
    expect(order).toEqual(['setup', 'body', 'teardown']);
    expect(result).toBe(7);
  });

  it('runs the body alone for a screen with no setup or teardown', async () => {
    expect(await withScreenState(screen(), {}, async () => 'ok')).toBe('ok');
  });

  it("tears down after a failed body and throws the body's error", async () => {
    const teardown = vi.fn().mockResolvedValue();
    await expect(
      withScreenState(screen({ teardown }), {}, async () => {
        throw new Error('nav failed');
      }),
    ).rejects.toThrow('nav failed');
    expect(teardown).toHaveBeenCalledOnce();
  });

  it("keeps the body's error when the teardown fails too, and reports the teardown", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(
      withScreenState(
        screen({ teardown: vi.fn().mockRejectedValue(new Error('restore failed')) }),
        {},
        async () => {
          throw new Error('nav failed');
        },
      ),
    ).rejects.toThrow('nav failed');
    expect(warn.mock.calls.flat().join(' ')).toContain('restore failed');
    warn.mockRestore();
  });

  it("throws the teardown's error when the body passed", async () => {
    await expect(
      withScreenState(
        screen({ teardown: vi.fn().mockRejectedValue(new Error('restore failed')) }),
        {},
        async () => 'ok',
      ),
    ).rejects.toThrow('restore failed');
  });

  it('tears down when setup itself fails, so a half-made change is put back', async () => {
    const teardown = vi.fn().mockResolvedValue();
    await expect(
      withScreenState(
        screen({ setup: vi.fn().mockRejectedValue(new Error('setup failed')), teardown }),
        {},
        async () => 'never',
      ),
    ).rejects.toThrow('setup failed');
    expect(teardown).toHaveBeenCalledOnce();
  });

  describe('a screen with a `viewer`', () => {
    beforeEach(() => {
      vi.mocked(canMakeViewer).mockReset().mockResolvedValue(true);
    });

    const own = { userId: 'own' };
    const made = { userId: 'made' };
    const ctx = { session: own, admin: { userId: 'admin' } };
    const rights = { EnableContentDeletion: true };
    let order;

    beforeEach(() => {
      order = [];
      vi.mocked(newViewerLike).mockReset().mockResolvedValue(made);
      vi.mocked(retireViewer)
        .mockReset()
        .mockImplementation(async () => order.push('retire'));
    });

    it("gives setup, the body and teardown the made account's session, then switches it off", async () => {
      const step = (name) => async (at) => order.push(`${name} ${at.session.userId}`);
      await withScreenState(
        screen({ viewer: rights, setup: step('setup'), teardown: step('teardown') }),
        ctx,
        step('body'),
      );
      expect(order).toEqual(['setup made', 'body made', 'teardown made', 'retire']);
      expect(newViewerLike).toHaveBeenCalledWith(ctx.admin, own, rights);
      expect(retireViewer).toHaveBeenCalledWith(ctx.admin);
      expect(ctx.session).toBe(own);
    });

    it("switches the account off when the body fails, and keeps the body's error", async () => {
      await expect(
        withScreenState(screen({ viewer: rights }), ctx, async () => {
          throw new Error('nav failed');
        }),
      ).rejects.toThrow('nav failed');
      expect(order).toEqual(['retire']);
    });

    it('draws an optional one as itself where no account can be made', async () => {
      vi.mocked(canMakeViewer).mockResolvedValue(false);
      const optional = screen({ viewer: rights, viewerOptional: true });
      expect(await withScreenState(optional, ctx, async (at) => at)).toBe(ctx);
      expect(canMakeViewer).toHaveBeenCalledWith(ctx.admin);
      expect(newViewerLike).not.toHaveBeenCalled();
      expect(retireViewer).not.toHaveBeenCalled();
    });

    it('makes and switches off an optional one as a required one, where it can', async () => {
      for (const viewerOptional of [false, true]) {
        order = [];
        const at = await withScreenState(
          screen({ viewer: rights, viewerOptional }),
          ctx,
          async (seen) => seen,
        );
        expect(at).toEqual({ ...ctx, session: made, viewer: rights });
        expect(order).toEqual(['retire']);
      }
      expect(newViewerLike).toHaveBeenCalledTimes(2);
    });

    it('is not needed by a screen without one, which gets the context unchanged', async () => {
      expect(await withScreenState(screen(), ctx, async (at) => at)).toBe(ctx);
      expect(newViewerLike).not.toHaveBeenCalled();
      expect(retireViewer).not.toHaveBeenCalled();
    });
  });
});
