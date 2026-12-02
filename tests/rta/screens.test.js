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
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  firstUnmetRequirement,
  RESUME_FIXTURE,
  SCREENS,
  GROUPS,
  WANTED_SCREENS,
} from './screens.js';
import { registryProblems } from '../../scripts/lib/screenshot-gallery.js';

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
});

describe('RESUME_FIXTURE', () => {
  let server;
  let session;
  let userData; // the demo's stored state for the hero
  let posts;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.method === 'POST') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          const sent = JSON.parse(body);
          posts.push(sent);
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

  it('touches nothing when the hero is not on the server', async () => {
    userData = { Played: false, PlaybackPositionTicks: 0 };
    posts = [];
    await RESUME_FIXTURE.setup({ session, heroId: '' });
    await RESUME_FIXTURE.teardown({ session, heroId: '' });
    expect(posts).toEqual([]);
  });
});
