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
  listingProblem,
  FAVORITES_FIXTURE,
  HOME_BACKDROP_FIXTURE,
  RESUME_FIXTURE,
  PLAYBACK_FIXTURE,
  withScreenState,
  SCREENS,
  GROUPS,
} from './screens.js';
import { SIGN_IN_SEEDS } from './lib/seed.js';
import { PLAYBACK_NAVS } from './lib/nav.js';
import { registryProblems } from '../../scripts/lib/screenshot-gallery.js';
import { canMakeViewer, newViewerLike, retireViewer } from './lib/viewer.js';
import { getLibraries } from './lib/jellyfin.js';

// The account helpers have their own gate (`lib/viewer.test.js`); here only the calls matter.
vi.mock('./lib/jellyfin.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getLibraries: vi.fn(),
}));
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

  it('needs an administrator for an `asAdmin` screen, and asks before its own gates', async () => {
    const gate = met('content');
    const admin = { userId: 'admin' };
    vi.mocked(canMakeViewer).mockReset().mockResolvedValue(false);
    const unmet = await firstUnmetRequirement({ asAdmin: true, requires: gate }, { admin });
    expect(unmet?.reason).toMatch(/only an administrator/);
    expect(canMakeViewer).toHaveBeenCalledWith(admin);
    expect(gate.probe).not.toHaveBeenCalled();

    vi.mocked(canMakeViewer).mockResolvedValue(true);
    expect(await firstUnmetRequirement({ asAdmin: true, requires: gate }, { admin })).toBeNull();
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

describe('the gates of the library and Live TV screens', () => {
  let server;
  let answers;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://localhost');
      const query = url.searchParams;
      const key = url.pathname.startsWith('/LiveTv/')
        ? 'channels'
        : [query.get('parentId'), query.get('includeItemTypes')].filter(Boolean).join(' ');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ Items: answers[key] ?? [] }));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
  });
  afterAll(() => new Promise((r) => server.close(r)));

  const unmetOn = (name, collectionType, serverVersion = '12.0.0') =>
    firstUnmetRequirement(
      SCREENS.find((s) => s.name === name),
      {
        libraries: [{ name: 'Library', collectionType, id: 'lib' }],
        session: {
          serverUrl: `http://127.0.0.1:${server.address().port}`,
          serverVersion,
          userId: 'u1',
          token: 't',
        },
      },
    );
  const item = { Id: 'i1' };

  it.each([
    ['moviesLibraryCollections', 'movies', { 'lib BoxSet': [item] }, /no collection/],
    ['tvLibraryCollections', 'tvshows', { 'lib BoxSet': [item] }, /no collection/],
    ['collectionsLibrary', 'boxsets', { lib: [item] }, /"boxsets" library is empty/],
    ['musicVideosLibrary', 'musicvideos', { 'lib MusicVideo': [item] }, /is empty/],
    ['musicVideosFolders', 'musicvideos', { lib: [item] }, /is empty/],
    ['photosLibrary', 'homevideos', { 'lib Photo': [item] }, /no photo/],
    [
      'homeVideosLibrary',
      'homevideos',
      { lib: [{ Id: 'f1', Type: 'Folder' }], 'f1 Video': [item] },
      /no folder of videos/,
    ],
    ['liveTvChannels', 'livetv', { channels: [item] }, /no Live TV channel/],
    ['liveTvGuide', 'livetv', { channels: [item] }, /no Live TV channel/],
  ])('%s is met by its content alone', async (name, collectionType, content, reason) => {
    answers = {};
    expect((await unmetOn(name, collectionType))?.reason).toMatch(reason);
    answers = content;
    expect(await unmetOn(name, collectionType)).toBeNull();
  });

  it.each(['moviesLibraryCollections', 'tvLibraryCollections'])(
    '%s is unmet on a server that offers no Collections tab',
    async (name) => {
      answers = { 'lib BoxSet': [item] };
      const type = name.startsWith('movies') ? 'movies' : 'tvshows';
      expect((await unmetOn(name, type, '10.11.6'))?.reason).toMatch(/older than 12\.0/);
    },
  );
});

describe('the gates of the guide and program screens', () => {
  let server;
  let answers;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const { pathname } = new URL(req.url, 'http://localhost');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(answers[pathname] ?? { Items: [] }));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
  });
  afterAll(() => new Promise((r) => server.close(r)));
  beforeEach(() => vi.mocked(canMakeViewer).mockReset().mockResolvedValue(true));

  const HOUR = 60 * 60 * 1000;
  const guide = (count) => ({
    Items: Array.from({ length: count }, (_, i) => ({ Id: `c${i}`, Name: `Channel ${i}` })),
  });
  const onNow = (has) => ({
    Items: [
      {
        Id: 'p1',
        ChannelId: 'c0',
        StartDate: new Date(Date.now() - HOUR / 2).toISOString(),
        EndDate: new Date(Date.now() + HOUR / 2).toISOString(),
        ...has,
      },
    ],
  });
  const series = {
    '/LiveTv/Channels': guide(1),
    '/LiveTv/Programs': onNow({ IsSeries: true, Overview: 'About it.' }),
  };
  const recording = { '/LiveTv/Timers': { Items: [{ ProgramId: 'p1', ChannelId: 'c0' }] } };
  const mayRecord = { '/Users/Me': { Policy: { EnableLiveTvManagement: true } } };
  const mayNot = { '/Users/Me': { Policy: { EnableLiveTvManagement: false } } };
  const eddie = onNow({ Name: 'Steady Eddie' });

  const unmetOn = (name) => {
    const session = {
      serverUrl: `http://127.0.0.1:${server.address().port}`,
      userId: 'u1',
      token: 't',
    };
    return firstUnmetRequirement(
      SCREENS.find((s) => s.name === name),
      {
        libraries: [{ name: 'Live TV', collectionType: 'livetv', id: 'lib' }],
        session,
        admin: session,
      },
    );
  };

  it.each([
    ['guideProgramDetails', { ...series, ...mayRecord }, mayRecord, /no channel has a series/],
    [
      'guideProgramDetails',
      { ...series, ...mayRecord },
      { ...series, ...mayNot },
      /may not manage/,
    ],
    [
      'guideFavorites',
      { '/LiveTv/Channels': guide(3) },
      { '/LiveTv/Channels': guide(2) },
      /no more/,
    ],
    [
      'guideVoiceSearch',
      { '/LiveTv/Channels': guide(2), '/LiveTv/Programs': eddie },
      { '/LiveTv/Channels': guide(2), '/LiveTv/Programs': onNow({ Name: 'Other' }) },
      /matches none of the channels, or all/,
    ],
    [
      'guideVoiceSearch',
      { '/LiveTv/Channels': guide(2), '/LiveTv/Programs': eddie },
      { '/LiveTv/Channels': guide(1), '/LiveTv/Programs': eddie },
      /matches none of the channels, or all/,
    ],
    ['channelPage', series, {}, /no channel has a series/],
    ['programPage', series, {}, /no channel has a series/],
    ['homeOnNow', series, {}, /no channel has a series/],
    ['homeActiveRecordings', series, { ...series, ...recording }, /nothing is recording/],
    ['recordingPage', series, { ...series, ...recording }, /nothing is recording/],
    ['searchPrograms', { '/Items': eddie }, {}, /no program in the TV guide/],
  ])('%s is met by its content alone', async (name, content, lacking, reason) => {
    answers = lacking;
    expect((await unmetOn(name))?.reason).toMatch(reason);
    answers = content;
    expect(await unmetOn(name)).toBeNull();
  });
});

describe('the gates of the item details screens', () => {
  let server;
  let answers;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const { pathname, searchParams: query } = new URL(req.url, 'http://localhost');
      const key =
        pathname === '/Items'
          ? [query.get('parentId'), query.get('includeItemTypes')].filter(Boolean).join(' ')
          : pathname;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ Items: answers[key] ?? [] }));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
  });
  afterAll(() => new Promise((r) => server.close(r)));
  beforeEach(() => vi.mocked(canMakeViewer).mockReset().mockResolvedValue(true));

  const unmetOn = (name, serverVersion = '12.0.0') =>
    firstUnmetRequirement(
      SCREENS.find((s) => s.name === name),
      {
        heroId: 'hero',
        libraries: [
          { name: 'Movies', collectionType: 'movies', id: 'lib' },
          { name: 'Collections', collectionType: 'boxsets', id: 'sets' },
        ],
        session: {
          serverUrl: `http://127.0.0.1:${server.address().port}`,
          serverVersion,
          userId: 'u1',
          token: 't',
        },
      },
    );
  const film = (has) => ({ 'lib Movie': [{ Id: 'f1', ...has }] });
  const tracks = (Type) => [{ Type }, { Type }];
  const namedAudio = [{ Type: 'Audio' }, { Type: 'Audio', Title: 'Commentary' }];

  it.each([
    ['movieOverview', film({ Overview: 'x' }), /an overview/],
    ['movieVersionMenu', film({ MediaSources: [{}, {}] }), /two versions/],
    ['movieAudioMenu', film({ MediaStreams: namedAudio }), /several audio tracks/],
    ['movieSubtitleMenu', film({ MediaStreams: tracks('Subtitle') }), /several subtitle tracks/],
    ['movieTrailerButton', film({ LocalTrailerCount: 1 }), /a trailer/],
    ['movieChapters', film({ Chapters: [{}, {}] }), /chapters/],
    ['playerChapters', film({ Chapters: [{}, {}] }), /chapters/],
    ['playerVersions', film({ MediaSources: [{}, {}] }), /two versions/],
    ['playerAudio', film({ MediaStreams: namedAudio }), /several audio tracks/],
    ['playerSubtitles', film({ MediaStreams: tracks('Subtitle') }), /several subtitle tracks/],
    ['playbackInfo', film({ MediaStreams: [{ Type: 'Video', Width: 2048 }] }), /wider than 1920/],
    ['movieParts', film({ PartCount: 2 }), /several parts/],
    ['movieCast', film({ People: [{}] }), /a cast/],
    ['movieSpecialFeatures', film({ SpecialFeatureCount: 1 }), /a special feature/],
    ['movieCollections', { BoxSet: [{ Id: 'b1' }], b1: [{ Id: 'f1' }], ...film() }, /collection/],
    ['movieSimilar', { '/Items/hero/Similar': [{ Id: 'f2' }] }, /no title similar/],
    ['collectionDetails', { sets: [{ Id: 'b1' }] }, /"boxsets" library is empty/],
  ])('%s is met by its content alone', async (name, content, reason) => {
    answers = film();
    expect((await unmetOn(name))?.reason).toMatch(reason);
    answers = content;
    expect(await unmetOn(name)).toBeNull();
  });

  it.each([
    ['movieVersionMenu', film({ MediaSources: [{}, {}] })],
    ['movieCollections', { BoxSet: [{ Id: 'b1' }], b1: [{ Id: 'f1' }], ...film() }],
  ])('%s is unmet on a server older than 12.0', async (name, content) => {
    answers = content;
    expect((await unmetOn(name, '10.11.6'))?.reason).toMatch(/older than 12\.0/);
  });
});

describe('listingProblem', () => {
  it('is null when the screen shows what the server lists, in any order', () => {
    expect(listingProblem(['b', 'a'], ['a', 'b'])).toBeNull();
  });

  it('names an id the server does not list and one the screen lacks', () => {
    expect(listingProblem(['a', 'x'], ['a', 'b'])).toEqual({ strangers: ['x'], missing: ['b'] });
  });

  it('is a problem when the screen shows nothing, even if the server lists nothing', () => {
    expect(listingProblem([], [])).toEqual({ empty: true });
  });

  it('counts an id that did not read as a stranger', () => {
    expect(listingProblem(['a', undefined], ['a'])?.strangers).toEqual([undefined]);
  });

  it('allows ids not loaded yet only when the list is longer than one page', () => {
    expect(listingProblem(['a', 'b'], ['a', 'b', 'c'], 2)).toBeNull();
    expect(listingProblem(['a', 'x'], ['a', 'b', 'c'], 2)?.strangers).toEqual(['x']);
    expect(listingProblem(['a', 'b'], ['a', 'b', 'c'], 3)?.missing).toEqual(['c']);
  });
});

describe('the screen registry', () => {
  it('has a group and a caption for every capture-eligible screen, and no other gallery problem', () => {
    expect(registryProblems({ screens: SCREENS, groups: GROUPS })).toEqual([]);
  });

  it('starts every screen from Home or from a sign-in seed', () => {
    const states = new Set(SCREENS.map((s) => s.state));
    expect([...states].sort()).toEqual(['home', ...Object.keys(SIGN_IN_SEEDS)].sort());
  });

  it("starts with serverSelect, the gallery's first screen", () => {
    expect(SCREENS[0].name).toBe('serverSelect');
  });

  it('draws movieDetails in the store set where no account can be made', () => {
    const movieDetails = SCREENS.find((s) => s.name === 'movieDetails');
    expect(movieDetails.viewerOptional).toBe(true);
    expect(movieDetails.capture.store).toBe(true);
  });

  const DELETE_SCREENS = [
    'movieDetails',
    'seriesDetails',
    'seasonDetails',
    'episodeDetails',
    'musicAlbumDetails',
    'musicArtistDetails',
    'audioDetails',
    'playlistDetails',
    'musicVideoDetails',
    'homeVideoDetails',
    'photoPage',
  ];

  it('gives exactly the screens that show Delete an optional account that may delete', () => {
    const optional = SCREENS.filter((s) => s.viewerOptional);
    expect(optional.map((s) => s.name).sort()).toEqual([...DELETE_SCREENS].sort());
    for (const screen of optional) {
      expect(screen.viewer, screen.name).toEqual({ EnableContentDeletion: true });
    }
    expect(SCREENS.find((s) => s.name === 'personDetails')).not.toHaveProperty('viewer');
  });

  it('draws only the subtitle delete question as an administrator', () => {
    const asAdmin = SCREENS.filter((s) => s.asAdmin).map((s) => s.name);
    expect(asAdmin).toEqual(['subtitleDeleteQuestion']);
  });

  it('adds no account, setup or teardown to a view screen that declares none', () => {
    const plain = SCREENS.find((s) => s.name === 'moviesLibraryGrid');
    for (const key of ['viewer', 'viewerOptional', 'setup', 'teardown']) {
      expect(plain).not.toHaveProperty(key);
    }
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

  it.each([
    ['one film', 'Big Buck Bunny', ['m3']],
    ['no film on a server without it', 'Another film', []],
  ])('makes %s the favorite for the pictures of Home', async (_what, Name, expected) => {
    favorites = new Set(['m4', 'x9']);
    library.mv[2].Name = Name;
    await HOME_BACKDROP_FIXTURE.setup(ctx());
    expect([...favorites]).toEqual(expected);
    await HOME_BACKDROP_FIXTURE.teardown(ctx());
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

  it('draws an `asAdmin` screen as the administrator and keeps whose content it shows', async () => {
    const own = { userId: 'own' };
    const admin = { userId: 'admin' };
    const ctx = { session: own, admin, heroId: 'h' };
    vi.mocked(newViewerLike).mockReset();
    const at = await withScreenState(screen({ asAdmin: true }), ctx, async (seen) => seen);
    expect(at).toEqual({ session: admin, shownTo: own, admin, heroId: 'h' });
    expect(ctx.session).toBe(own);
    expect(newViewerLike).not.toHaveBeenCalled();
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

    describe("the made account's libraries", () => {
      const lib = (collectionType, id) => ({ name: id, collectionType, id });
      const usual = [lib('playlists', 'own-lists'), lib('movies', 'films')];
      const theirs = [
        lib('movies', 'hidden-films'),
        lib('movies', 'films'),
        lib('playlists', 'made-lists'),
      ];
      const seen = async (libraries) =>
        withScreenState(
          screen({ viewer: rights }),
          { ...ctx, libraries },
          async (at) => at.libraries,
        );

      beforeEach(() => {
        vi.mocked(getLibraries).mockReset().mockResolvedValue(theirs);
      });

      it('keeps a library the account also has, and takes no hidden one of its type', async () => {
        const movies = (await seen(usual)).find((l) => l.collectionType === 'movies');
        expect(movies).toEqual(lib('movies', 'films'));
        expect(getLibraries).toHaveBeenCalledWith(made);
      });

      it('swaps a library the account lacks for its own of that type', async () => {
        expect((await seen(usual))[0]).toEqual(lib('playlists', 'made-lists'));
      });

      it('keeps the order of the usual list and adds nothing', async () => {
        expect((await seen(usual)).map((l) => l.id)).toEqual(['made-lists', 'films']);
      });

      it('keeps a library of a type the account has none of', async () => {
        expect(await seen([lib('music', 'songs')])).toEqual([lib('music', 'songs')]);
      });

      it('asks for nothing when the context has no libraries', async () => {
        expect(await seen(undefined)).toBeUndefined();
        expect(getLibraries).not.toHaveBeenCalled();
      });
    });

    it('is not needed by a screen without one, which gets the context unchanged', async () => {
      expect(await withScreenState(screen(), ctx, async (at) => at)).toBe(ctx);
      expect(newViewerLike).not.toHaveBeenCalled();
      expect(retireViewer).not.toHaveBeenCalled();
    });
  });
});

describe('the history of the show, season and episode pages', () => {
  let server;
  let requests;
  let posts;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      requests.push(url);
      if (req.method === 'POST') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          posts.push({ path: url.pathname, userId: url.searchParams.get('userId'), body });
          res.writeHead(204).end();
        });
        return;
      }
      const Items =
        url.pathname === '/Items'
          ? [{ Id: 'show1' }]
          : [
              { Id: 'special', ParentIndexNumber: 0, IndexNumber: 1 },
              { Id: 'first', ParentIndexNumber: 1, IndexNumber: 1 },
              { Id: 'second', ParentIndexNumber: 1, IndexNumber: 2 },
            ];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ Items }));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
  });
  afterAll(() => new Promise((r) => server.close(r)));
  beforeEach(() => {
    requests = [];
    posts = [];
  });

  const screens = ['seriesDetails', 'seasonDetails', 'episodeDetails'].map((name) =>
    SCREENS.find((s) => s.name === name),
  );
  const ctx = (extra) => ({
    libraries: [{ name: 'Shows', collectionType: 'tvshows', id: 'tv1' }],
    session: {
      serverUrl: `http://127.0.0.1:${server.address().port}`,
      userId: 'made',
      token: 't',
    },
    ...extra,
  });

  it('writes nothing without an account made for the screen', async () => {
    for (const screen of screens) await screen.setup(ctx());
    expect(requests).toEqual([]);
  });

  it("marks the first show's first numbered episode watched on that account", async () => {
    for (const screen of screens) {
      requests = [];
      posts = [];
      await screen.setup(ctx({ viewer: { EnableContentDeletion: true } }));
      expect(requests[0].searchParams.get('parentId')).toBe('tv1');
      expect(requests[0].searchParams.get('sortBy')).toBe('SortName');
      expect(requests[1].pathname).toBe('/Shows/show1/Episodes');
      expect(posts).toHaveLength(1);
      expect(posts[0]).toMatchObject({ path: '/UserItems/first/UserData', userId: 'made' });
      expect(JSON.parse(posts[0].body)).toMatchObject({ Played: true, PlayCount: 1 });
      expect(screen.teardown).toBeUndefined();
    }
  });
});

describe('the playlist the made account owns', () => {
  let server;
  let requests;
  let failItem;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        requests.push({ method: req.method, path: url.pathname, body });
        const json = (status, data) => {
          res.writeHead(status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(data));
        };
        if (req.method === 'DELETE') return res.writeHead(204).end();
        if (req.method === 'POST') return json(200, { Id: 'own1' });
        if (url.pathname === '/Items') {
          return json(200, { Items: [{ Id: 'source1', MediaType: 'Audio' }] });
        }
        if (url.pathname === '/Playlists/source1/Items') {
          return json(200, { Items: [{ Id: 'song1' }, { Id: 'song2' }] });
        }
        if (failItem) return json(500, {});
        return json(200, { ImageTags: { Primary: 'tag' } });
      });
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
  });
  afterAll(() => new Promise((r) => server.close(r)));
  beforeEach(() => {
    requests = [];
    failItem = false;
  });

  const screen = SCREENS.find((s) => s.name === 'playlistDetails');
  const ctx = (extra) => ({
    session: {
      serverUrl: `http://127.0.0.1:${server.address().port}`,
      userId: 'made',
      token: 't',
    },
    ...extra,
  });
  const viewer = { EnableContentDeletion: true };

  it('sends nothing without an account made for the screen', async () => {
    const at = ctx();
    await screen.setup(at);
    await screen.teardown(at);
    expect(requests).toEqual([]);
  });

  it('makes one private playlist from the first one, then deletes exactly it', async () => {
    const at = ctx({ viewer });
    await screen.setup(at);
    const posts = requests.filter((r) => r.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0].path).toBe('/Playlists');
    expect(JSON.parse(posts[0].body)).toEqual({
      Name: 'After Hours',
      Ids: ['song1', 'song2'],
      UserId: 'made',
      MediaType: 'Audio',
      IsPublic: false,
    });
    expect(at.ownPlaylistId).toBe('own1');

    requests = [];
    await screen.teardown(at);
    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual(['DELETE /Items/own1']);
  });

  it('keeps the id for the teardown when the wait for the cover fails', async () => {
    failItem = true;
    const at = ctx({ viewer });
    await expect(screen.setup(at)).rejects.toThrow(/500/);
    expect(at.ownPlaylistId).toBe('own1');
  });
});
