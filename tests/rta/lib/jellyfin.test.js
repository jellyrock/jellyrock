/**
 * Hardware-free gate on the REST helpers' failure contract and on session identity.
 *
 * Both properties here were defects that shipped, and neither was catchable by
 * reading the code, because each produced a plausible, self-consistent result:
 *
 *  - Every authenticated helper ended in `.catch(() => null)`, so a 401 returned the
 *    same value as a successful query that found nothing. The worst reachable case
 *    was `getLibraries`: it runs once in `beforeAll`, and its `[]` drives
 *    `screens.spec.js`'s legitimate "the fixture has no such library" skip. One
 *    swallowed 401 there skipped every view-based screen and reported the run GREEN.
 *  - Every caller authenticated as the literal DeviceId `"jellyrock-screenshots"`,
 *    and Jellyfin evicts a session when a second one is minted under the same
 *    DeviceId. Two tools, or one tool on two devices, logged each other out.
 *
 * These run against a real local HTTP server rather than a mock of our own module:
 * the thing under test is what happens to a REAL non-2xx on the wire, and a stub
 * that resolves/rejects on command would assert the test's own idea of failure.
 */
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import {
  JellyfinRequestError,
  appSession,
  authenticate,
  authenticateForPush,
  commandChannelAvailable,
  findEpisodeWithNext,
  findEpisodeWithSegment,
  findMovie,
  filmWithTrailer,
  findVideo,
  firstMovie,
  getBuffer,
  getJson,
  getLibraries,
  isRequestError,
  letterThatSplitsMovies,
  libraryHasNetworks,
  listedIds,
  channelIds,
  firstVideoFolder,
  scopesCollections,
  getUserData,
  introFor,
  playOnSession,
  recentSearchTerms,
  requireHeroId,
  secondsToTicks,
  hasChangingBitRate,
  selectBitrateCapMovie,
  selectSeekTrack,
  markUnplayed,
  movieWithBothSubtitles,
  searchSubtitles,
  setHomeSections,
  setPlaybackPosition,
  setServerLanding,
  sessionDeviceId,
  subtitleSearchOffered,
} from './jellyfin.js';
import { RTA_CONFIG } from '../config.js';
import { FAILURE_KINDS, readFailures } from '../../../scripts/run-record.js';

/**
 * Routes keyed by pathname prefix; each is [status, body], or a function of the request
 * that returns one (to see what a helper sent). Set per test.
 */
let routes = {};
let server;
let base;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const key = Object.keys(routes).find((k) => req.url.startsWith(k));
    const route = key ? routes[key] : [404, { error: 'no route' }];
    const [status, body] = typeof route === 'function' ? route(req) : route;
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => new Promise((r) => server.close(r)));

// Records land in the run's failures.jsonl; point that at a temp dir so a test run
// never appends to a real run's record.
let runDir;
beforeEach(() => {
  routes = {};
  runDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jellyfin-test-'));
  process.env.RTA_RECORD_DIR = runDir;
});
afterEach(() => {
  delete process.env.RTA_RECORD_DIR;
  fs.rmSync(runDir, { recursive: true, force: true });
});

const session = (over = {}) => ({
  serverUrl: base,
  userId: 'u1',
  token: 't1',
  ...over,
});

describe('command channel probe', () => {
  const route = '/JellyRock/RemoteControl/info';
  const secureSession = () => session({ serverUrl: base.replace('http:', 'https:') });
  let request;

  beforeEach(() => {
    request = vi.spyOn(https, 'request').mockImplementation((url, options, callback) => {
      return http.request(new URL(url.pathname, base), options, callback);
    });
  });

  afterEach(() => request.mockRestore());

  it('uses the direct HTTP channel without a probe request', async () => {
    const httpRequest = vi.spyOn(http, 'request');
    try {
      await expect(commandChannelAvailable(session())).resolves.toBe(true);
      expect(httpRequest).not.toHaveBeenCalled();
      expect(request).not.toHaveBeenCalled();
    } finally {
      httpRequest.mockRestore();
    }
  });

  it('accepts a successful authenticated HTTPS probe', async () => {
    routes[route] = [200, null];
    await expect(commandChannelAvailable(secureSession())).resolves.toBe(true);
    expect(request).toHaveBeenCalledWith(
      new URL(route, secureSession().serverUrl),
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'MediaBrowser Token="t1"' }),
      }),
      expect.any(Function),
    );
  });

  it('reports an HTTPS 404 as absence without recording a server failure', async () => {
    routes[route] = [404, {}];
    await expect(commandChannelAvailable(secureSession())).resolves.toBe(false);
    expect(readFailures(path.join(runDir, 'failures.jsonl'))).toEqual([]);
  });

  it.each([401, 503])('propagates an HTTPS %i as a typed request error', async (status) => {
    routes[route] = [status, {}];
    await expect(commandChannelAvailable(secureSession())).rejects.toMatchObject({
      name: 'JellyfinRequestError',
      status,
      isAuth: status === 401,
    });
  });

  it('propagates a transport error with its original cause', async () => {
    const cause = new Error('mock connection reset');
    request.mockImplementationOnce((url, options, callback) => {
      const req = http.request(new URL(url.pathname, base), options, callback);
      return req.destroy(cause);
    });
    await expect(commandChannelAvailable(secureSession())).rejects.toMatchObject({
      name: 'JellyfinRequestError',
      status: null,
      cause,
    });
  });
});

describe('a failed request is never an empty result', () => {
  it('getLibraries THROWS on 401 instead of returning [] — the false-skip regression', async () => {
    // THE case. `[]` here is indistinguishable from "this server has no libraries",
    // which screens.spec.js reads as a fixture statement and converts into a skip.
    // A green run built on a dead session is worse than any red one.
    routes['/Users/'] = [401, { error: 'unauthorized' }];

    await expect(getLibraries(session())).rejects.toThrow(JellyfinRequestError);
  });

  it('surfaces the status and flags an auth failure as such', async () => {
    routes['/Users/'] = [401, {}];

    const err = await getLibraries(session()).catch((e) => e);
    expect(isRequestError(err)).toBe(true);
    expect(err.status).toBe(401);
    expect(err.isAuth).toBe(true);
    expect(err.url).toContain('/Users/u1/Views');
  });

  it('treats 403 as an auth failure and 500 as not one', async () => {
    routes['/Users/'] = [403, {}];
    expect((await getLibraries(session()).catch((e) => e)).isAuth).toBe(true);

    routes['/Users/'] = [500, {}];
    const err = await getLibraries(session()).catch((e) => e);
    expect(err.status).toBe(500);
    expect(err.isAuth).toBe(false);
  });

  it('still reports genuine absence from a request that SUCCEEDED', async () => {
    // The other half of the contract, and the reason this is not only "throw on
    // everything": an empty library is a fact a caller may act on. Only a request
    // that never answered is disqualified from producing one.
    routes['/Users/'] = [200, { Items: [] }];
    await expect(getLibraries(session())).resolves.toEqual([]);

    routes['/Items'] = [200, { Items: [{ Name: 'Some Other Film', Id: 'x' }] }];
    await expect(findMovie(session(), 'Dracula')).resolves.toEqual({
      index: 0,
      id: '',
      backdropUrl: '',
    });
  });

  it('requireHeroId throws naming the setting when the server does not list the hero', async () => {
    routes['/Users/'] = [200, { Items: [] }];
    routes['/Items'] = [200, { Items: [{ Name: 'Some Other Film', Id: 'x' }] }];
    const err = await requireHeroId(session(), 'demo-spec').catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toContain('RTA_HERO_MOVIE');
    expect(err.message).toContain('npm run rta:preflight');
    expect(err.message).not.toContain(session().serverUrl);
    expect(err.message).not.toContain(RTA_CONFIG.heroMovie);
  });

  it('requireHeroId returns the hero id when the server lists it', async () => {
    routes['/Users/'] = [200, { Items: [] }];
    routes['/Items'] = [200, { Items: [{ Name: RTA_CONFIG.heroMovie, Id: 'hero-id' }] }];
    await expect(requireHeroId(session(), 'demo-spec')).resolves.toBe('hero-id');
  });

  it('findVideo returns the id and run time of the video with that name', async () => {
    routes['/Items'] = [200, { Items: [{ Name: 'Test Film', Id: 'v1', RunTimeTicks: 42 }] }];
    await expect(findVideo(session(), 'Test Film')).resolves.toEqual({
      id: 'v1',
      runTimeTicks: 42,
    });
  });

  it('findVideo answers an empty id when the server does not list the name', async () => {
    routes['/Items'] = [200, { Items: [] }];
    await expect(findVideo(session(), 'Test Film')).resolves.toEqual({ id: '', runTimeTicks: 0 });
  });

  it('findVideo does not match a name that only contains the asked name', async () => {
    routes['/Items'] = [200, { Items: [{ Name: 'Test Film 2', Id: 'v2', RunTimeTicks: 42 }] }];
    await expect(findVideo(session(), 'Test Film')).resolves.toEqual({ id: '', runTimeTicks: 0 });
  });

  it('filmWithTrailer returns the first film with a trailer, or an empty id', async () => {
    routes['/Items'] = [200, { Items: [{ Id: 'f1', LocalTrailerCount: 0 }, { Id: 'f2' }] }];
    await expect(filmWithTrailer(session())).resolves.toBe('');
    routes['/Items'][1].Items.push(
      { Id: 'f3', LocalTrailerCount: 1 },
      { Id: 'f4', LocalTrailerCount: 2 },
    );
    await expect(filmWithTrailer(session())).resolves.toBe('f3');
  });

  it('firstMovie skips the collections a grouping library lists in place of its movies', async () => {
    routes['/Items'] = [
      200,
      {
        Items: [
          { Name: 'A Collection', Id: 'c1', Type: 'BoxSet' },
          { Name: 'B Collection', Id: 'c2', Type: 'BoxSet' },
          { Name: 'Die Hard', Id: 'm1', Type: 'Movie' },
        ],
      },
    ];
    await expect(firstMovie(session(), { parentId: 'lib' })).resolves.toEqual({
      id: 'm1',
      name: 'Die Hard',
      index: 2,
    });

    routes['/Items'] = [200, { Items: [{ Name: 'A Collection', Id: 'c1', Type: 'BoxSet' }] }];
    await expect(firstMovie(session())).resolves.toEqual({ id: '', name: '', index: 0 });
  });

  it('records the failure into the run record, so the cause outlives the frame', async () => {
    // A 401 inside a helper surfaces several frames away as an assertion failure.
    // Written down here or not at all: this is what lets the run be marked
    // `blocked` rather than counted as app flake.
    routes['/Users/'] = [401, {}];
    await getLibraries(session()).catch(() => {});

    const recorded = readFailures(path.join(runDir, 'failures.jsonl'));
    expect(recorded).toHaveLength(1);
    expect(recorded[0].kind).toBe(FAILURE_KINDS.SERVER_REQUEST_FAILED);
    expect(recorded[0].status).toBe(401);
    expect(recorded[0].isAuth).toBe(true);
  });

  it('marks the error it throws, so the run-record reporter does not record it again', async () => {
    routes['/Users/'] = [401, {}];
    const error = await getLibraries(session()).catch((e) => e);
    expect(error.rtaFailureKind).toBe('server-request-failed');
  });

  it('types getBuffer failures too, so the module rule has no exception', async () => {
    // Its only caller discards the error, so nothing reads the type today. The point
    // is that "every request in this file throws JellyfinRequestError" stays true:
    // a rule with one silent straggler is one the next reader has to verify by hand.
    routes['/Items'] = [404, {}];
    const err = await getBuffer(`${base}/Items/x/Images/Primary`, {}).catch((e) => e);
    expect(isRequestError(err)).toBe(true);
    expect(err.status).toBe(404);
  });

  it('reports a transport error with no status rather than swallowing it', async () => {
    // Nothing listening: the request never gets a status at all. `status: null` is
    // the honest answer, and it must still be an error rather than empty data.
    const err = await getJson('http://127.0.0.1:1/Anything', {}).catch((e) => e);
    expect(isRequestError(err)).toBe(true);
    expect(err.status).toBeNull();
  });
});

describe('sessionDeviceId', () => {
  const KEY_A = 'ac4701ca4a5d8a0b';
  const KEY_B = '1f9118827848036c';

  it('separates two TOOLS on one device', () => {
    // capture-screenshots and an RTA run against the same Roku.
    expect(sessionDeviceId('rta', KEY_A)).not.toBe(sessionDeviceId('screenshots', KEY_A));
  });

  it('separates one TOOL across two devices', () => {
    // The case device-lock.js cannot serialize, and the one the two-suite contention
    // experiment requires: two Rokus driven at once.
    expect(sessionDeviceId('rta', KEY_A)).not.toBe(sessionDeviceId('rta', KEY_B));
  });

  it('is stable for the same role and device', () => {
    // Stable, not random-per-process, so the demo server reuses one session instead
    // of accumulating one per invocation.
    expect(sessionDeviceId('rta', KEY_A)).toBe(sessionDeviceId('rta', KEY_A));
  });

  it('names the role in the id so a session list is readable', () => {
    expect(sessionDeviceId('screenshots', KEY_A)).toMatch(/^jellyrock-screenshots-/);
  });

  it('falls back to a HASH of ROKU_IP when no device key is known', () => {
    // The degraded-lock path. Hashed rather than raw: this string is sent to a
    // third-party server, and a LAN address is the device's own business.
    const prevKey = process.env.RTA_DEVICE_KEY;
    delete process.env.RTA_DEVICE_KEY;
    process.env.ROKU_IP = '192.0.2.10';
    try {
      const id = sessionDeviceId('rta');
      expect(id).not.toContain('192.0.2.10');
      expect(id).toBe(sessionDeviceId('rta'));
      process.env.ROKU_IP = '192.0.2.11';
      expect(sessionDeviceId('rta')).not.toBe(id);
    } finally {
      delete process.env.ROKU_IP;
      if (prevKey !== undefined) process.env.RTA_DEVICE_KEY = prevKey;
    }
  });

  it('prefers an explicit key over the environment', () => {
    const prev = process.env.RTA_DEVICE_KEY;
    process.env.RTA_DEVICE_KEY = KEY_B;
    try {
      expect(sessionDeviceId('rta', KEY_A)).toContain(KEY_A);
    } finally {
      if (prev === undefined) delete process.env.RTA_DEVICE_KEY;
      else process.env.RTA_DEVICE_KEY = prev;
    }
  });
});

describe('authenticate', () => {
  it('sends the per-role DeviceId and returns it on the session', async () => {
    // The header is the whole point: it is what the server keys the session to, and
    // what stops two clients evicting each other.
    let seen;
    routes['/Users/AuthenticateByName'] = [
      200,
      { User: { Id: 'u1', Name: 'demo' }, AccessToken: 'tok', ServerId: 's1' },
    ];
    const prev = server.listeners('request')[0];
    server.removeAllListeners('request');
    server.on('request', (req, res) => {
      if (req.url.includes('AuthenticateByName')) seen = req.headers.authorization;
      prev(req, res);
    });

    const s = await authenticate(
      { url: base, username: 'demo', password: '' },
      { role: 'rta', deviceKey: 'devkey1' },
    );

    expect(seen).toContain('DeviceId="jellyrock-rta-devkey1"');
    expect(s.deviceId).toBe('jellyrock-rta-devkey1');

    server.removeAllListeners('request');
    server.on('request', prev);
  });
});

describe('authenticateForPush', () => {
  // Answers sign-in as a server of this version, and records the header it was asked with.
  const serverOfVersion = (version) => {
    const seen = {};
    routes['/System/Info/Public'] = [200, { Version: version, ServerName: 'x' }];
    routes['/Users/AuthenticateByName'] = [
      200,
      { User: { Id: 'u1', Name: 'demo' }, AccessToken: 'tok', ServerId: 's1' },
    ];
    server.prependListener('request', (req) => {
      if (req.url.includes('AuthenticateByName')) seen.auth = req.headers.authorization;
    });
    return seen;
  };
  const target = () => ({ url: base, username: 'demo', password: '' });

  afterEach(() => {
    // serverOfVersion's listener is the first of two; the route handler stays.
    const listeners = server.listeners('request');
    if (listeners.length > 1) server.removeListener('request', listeners[0]);
  });

  for (const version of ['10.7.7', '10.8.13', '10.9.11', '10.10.7']) {
    it(`signs in as the app on ${version}, whose socket binds from the token's app name`, async () => {
      const seen = serverOfVersion(version);
      const s = await authenticateForPush(target(), async () => 'app-device');
      expect(seen.auth).toContain('Client="JellyRock"');
      expect(seen.auth).toContain('DeviceId="app-device"');
      expect(s.deviceId).toBe('app-device');
    });
  }

  for (const version of ['10.11.0', '10.11.11', '12.0.0', '12.4.0']) {
    it(`keeps its own identity on ${version}, so the app's session there is not ended`, async () => {
      const seen = serverOfVersion(version);
      let asked = false;
      await authenticateForPush(target(), async () => {
        asked = true;
        return 'app-device';
      });
      expect(asked).toBe(false);
      expect(seen.auth).toContain('Client="JellyRock-rta"');
      expect(seen.auth).not.toContain('app-device');
    });
  }

  it('refuses to sign in with no device id to use', async () => {
    serverOfVersion('10.10.7');
    await expect(authenticateForPush(target(), async () => undefined)).rejects.toThrow(
      /serverDeviceName/,
    );
  });
});

describe('hasChangingBitRate', () => {
  const song = (...streams) => ({ MediaSources: [{ MediaStreams: streams }] });

  it('is true for an average rate and false for a fixed one', () => {
    expect(hasChangingBitRate(song({ Type: 'Audio', BitRate: 191287 }))).toBe(true);
    expect(hasChangingBitRate(song({ Type: 'Audio', BitRate: 320000 }))).toBe(false);
  });

  it('reads the audio stream, and is false when its rate is unknown', () => {
    const picture = { Type: 'EmbeddedImage', BitRate: 191287 };
    expect(hasChangingBitRate(song(picture, { Type: 'Audio', BitRate: 320000 }))).toBe(false);
    expect(hasChangingBitRate(song({ Type: 'Audio' }))).toBe(false);
    expect(hasChangingBitRate({})).toBe(false);
  });
});

describe('selectSeekTrack', () => {
  const song = (Name, container, seconds, Id = Name) => ({
    Id,
    Name,
    RunTimeTicks: seconds * 1e7,
    MediaSources: [{ Container: container }],
  });

  it('picks the shortest qualifying track of the container', () => {
    const items = [
      song('long', 'flac', 300),
      song('short-mp3', 'mp3', 90),
      song('too-short', 'flac', 30),
      song('too-long', 'flac', 900),
      song('best', 'flac', 120),
    ];
    expect(selectSeekTrack(items, 'flac').Name).toBe('best');
  });

  it('breaks a length tie by Name', () => {
    const items = [song('b', 'flac', 100), song('a', 'flac', 100)];
    expect(selectSeekTrack(items, 'flac').Name).toBe('a');
  });

  it('returns null when none qualifies', () => {
    expect(selectSeekTrack([song('x', 'mp3', 100), song('y', 'flac', 10)], 'flac')).toBeNull();
  });

  it('with a title, returns the one exact match', () => {
    const items = [song('short', 'flac', 100), song('named', 'flac', 200)];
    expect(selectSeekTrack(items, 'flac', 'named').Name).toBe('named');
  });

  it.each([
    ['matches no item', [song('a', 'flac', 100)]],
    ['matches two items', [song('n', 'flac', 100, '1'), song('n', 'flac', 100, '2')]],
    ['is the other container', [song('n', 'mp3', 100)]],
    ['is outside the bounds', [song('n', 'flac', 20)]],
  ])('with a title, throws when it %s', (_label, items) => {
    expect(() => selectSeekTrack(items, 'flac', 'n')).toThrow(/RTA_AUDIO_FLAC_TRACK/);
  });

  it('names the MP3 variable for an MP3', () => {
    expect(() => selectSeekTrack([], 'mp3', 'n')).toThrow(/RTA_AUDIO_MP3_TRACK/);
  });
});

describe('selectBitrateCapMovie', () => {
  const movie = (Name, bitrate, Id = Name) => ({
    Id,
    Name,
    MediaSources: bitrate === undefined ? [{}] : [{ Bitrate: bitrate }],
  });

  it('picks the lowest qualifying bitrate', () => {
    const items = [
      movie('big', 7405457),
      movie('under', 833000),
      movie('best', 2204879),
      movie('mid', 2546573),
    ];
    expect(selectBitrateCapMovie(items).Name).toBe('best');
  });

  it('counts a movie exactly at the floor', () => {
    expect(selectBitrateCapMovie([movie('edge', 2000000), movie('over', 3000000)]).Name).toBe(
      'edge',
    );
  });

  it('breaks a bitrate tie by Name', () => {
    expect(selectBitrateCapMovie([movie('b', 3000000), movie('a', 3000000)]).Name).toBe('a');
  });

  it('skips an item with no MediaSources or no Bitrate', () => {
    const items = [{ Id: 'n', Name: 'none' }, movie('nobitrate'), movie('ok', 2500000)];
    expect(selectBitrateCapMovie(items).Name).toBe('ok');
  });

  it('returns null when none qualifies', () => {
    expect(selectBitrateCapMovie([movie('a', 833000), movie('b', 1999999)])).toBeNull();
  });
});

describe('findEpisodeWithNext', () => {
  it('skips a single-episode series and returns the first series with a next episode', async () => {
    routes['/Items'] = [
      200,
      {
        Items: [
          { Id: 's1', Name: 'Pilot Only' },
          { Id: 's2', Name: 'Two Parter' },
        ],
      },
    ];
    routes['/Shows/s1/'] = [200, { Items: [{ Id: 'e1' }] }];
    routes['/Shows/s2/'] = [
      200,
      { Items: [{ Id: 'e2', RunTimeTicks: 18_600_000_000 }, { Id: 'e3' }] },
    ];

    await expect(findEpisodeWithNext(session())).resolves.toEqual({
      id: 'e2',
      nextId: 'e3',
      seriesName: 'Two Parter',
      runTimeSeconds: 1860,
    });
  });

  it('skips a series whose first episode has no known runtime', async () => {
    // A caller seeks relative to the end, and the device's own `duration` can read 0 on
    // live-transcoded streams, so an episode the server cannot size is not usable.
    routes['/Items'] = [
      200,
      {
        Items: [
          { Id: 's1', Name: 'Unsized' },
          { Id: 's2', Name: 'Sized' },
        ],
      },
    ];
    routes['/Shows/s1/'] = [200, { Items: [{ Id: 'e1' }, { Id: 'e2' }] }];
    routes['/Shows/s2/'] = [
      200,
      { Items: [{ Id: 'e3', RunTimeTicks: 600_000_000 }, { Id: 'e4' }] },
    ];

    await expect(findEpisodeWithNext(session())).resolves.toMatchObject({
      id: 'e3',
      runTimeSeconds: 60,
    });
  });

  it('returns null only when the server answered and no series has two episodes', async () => {
    routes['/Items'] = [200, { Items: [{ Id: 's1', Name: 'Pilot Only' }] }];
    routes['/Shows/s1/'] = [200, { Items: [{ Id: 'e1' }] }];

    await expect(findEpisodeWithNext(session())).resolves.toBeNull();
  });

  it('throws when an episode query fails instead of skipping that series', async () => {
    // Skipping would turn a dropped request into "this series has no next episode",
    // and on a one-series fixture into a confident "the server cannot run this test".
    routes['/Items'] = [200, { Items: [{ Id: 's1', Name: 'Two Parter' }] }];
    routes['/Shows/s1/'] = [500, {}];

    await expect(findEpisodeWithNext(session())).rejects.toThrow(JellyfinRequestError);
  });
});

describe('introFor', () => {
  it("returns the first intro's id and whole-second runtime", async () => {
    routes['/Users/u1/Items/e1/Intros'] = [
      200,
      {
        Items: [
          { Id: 'i1', RunTimeTicks: 735_000_000 },
          { Id: 'i2', RunTimeTicks: 10 },
        ],
      },
    ];

    await expect(introFor(session(), 'e1')).resolves.toEqual({ id: 'i1', runTimeSeconds: 73 });
  });

  it('is undefined only when the server answered with no intro', async () => {
    routes['/Users/u1/Items/e1/Intros'] = [200, { Items: [] }];

    await expect(introFor(session(), 'e1')).resolves.toBeUndefined();
  });

  it('throws on an intro with no runtime, which a case could not seek', async () => {
    routes['/Users/u1/Items/e1/Intros'] = [200, { Items: [{ Id: 'i1' }] }];

    await expect(introFor(session(), 'e1')).rejects.toThrow('no positive RunTimeTicks');
  });

  it('throws when the request fails instead of reporting no intro', async () => {
    routes['/Users/u1/Items/e1/Intros'] = [500, {}];

    await expect(introFor(session(), 'e1')).rejects.toThrow(JellyfinRequestError);
  });
});

describe('findEpisodeWithSegment', () => {
  const episodes = {
    Items: [
      { Id: 'e1', SeriesName: 'No Marks' },
      { Id: 'e2', SeriesName: 'Marked' },
    ],
  };

  it('returns the first episode with a segment of that type, in seconds', async () => {
    routes['/Items'] = [200, episodes];
    routes['/MediaSegments/e1'] = [200, { Items: [] }];
    routes['/MediaSegments/e2'] = [
      200,
      {
        Items: [
          { Type: 'Recap', StartTicks: 80_000_000, EndTicks: 180_000_000 },
          { Type: 'Intro', StartTicks: 260_000_000, EndTicks: 365_000_000 },
        ],
      },
    ];

    await expect(findEpisodeWithSegment(session(), 'Intro')).resolves.toEqual({
      id: 'e2',
      seriesName: 'Marked',
      startSeconds: 26,
      endSeconds: 36.5,
    });
  });

  it('passes over a segment that starts at 0 or has no length', async () => {
    routes['/Items'] = [200, episodes];
    routes['/MediaSegments/e1'] = [
      200,
      { Items: [{ Type: 'Intro', StartTicks: 0, EndTicks: 100_000_000 }] },
    ];
    routes['/MediaSegments/e2'] = [
      200,
      { Items: [{ Type: 'Intro', StartTicks: 50_000_000, EndTicks: 50_000_000 }] },
    ];

    await expect(findEpisodeWithSegment(session(), 'Intro')).resolves.toBeNull();
  });

  it('returns null only when the server answered and no episode has that type', async () => {
    routes['/Items'] = [200, episodes];
    routes['/MediaSegments/'] = [200, { Items: [{ Type: 'Outro', StartTicks: 10, EndTicks: 20 }] }];

    await expect(findEpisodeWithSegment(session(), 'Intro')).resolves.toBeNull();
  });

  it('returns null on a server older than 10.10 without asking it for segments', async () => {
    routes['/Items'] = [200, episodes];
    routes['/MediaSegments/'] = [404, {}];

    await expect(
      findEpisodeWithSegment(session({ serverVersion: '10.9.11' }), 'Intro'),
    ).resolves.toBeNull();
    await expect(
      findEpisodeWithSegment(session({ serverVersion: '10.10.7' }), 'Intro'),
    ).rejects.toThrow(JellyfinRequestError);
  });

  it('throws when a segment query fails instead of skipping that episode', async () => {
    routes['/Items'] = [200, episodes];
    routes['/MediaSegments/'] = [500, {}];

    await expect(findEpisodeWithSegment(session(), 'Intro')).rejects.toThrow(JellyfinRequestError);
  });

  it('reads past the first page to find a marked episode', async () => {
    routes['/Items'] = (req) =>
      req.url.includes('StartIndex=200')
        ? [200, { Items: [{ Id: 'late', SeriesName: 'Marked Late' }] }]
        : [
            200,
            {
              Items: Array.from({ length: 200 }, (_, i) => ({
                Id: `p${i}`,
                SeriesName: 'No Marks',
              })),
            },
          ];
    routes['/MediaSegments/late'] = [
      200,
      { Items: [{ Type: 'Intro', StartTicks: 260_000_000, EndTicks: 360_000_000 }] },
    ];
    routes['/MediaSegments/'] = [200, { Items: [] }];

    await expect(findEpisodeWithSegment(session(), 'Intro')).resolves.toEqual({
      id: 'late',
      seriesName: 'Marked Late',
      startSeconds: 26,
      endSeconds: 36,
    });
  });
});

describe('libraryHasNetworks', () => {
  it('is true when the library has a network', async () => {
    let url;
    routes['/Studios'] = (req) => {
      url = req.url;
      return [200, { Items: [{ Name: 'lastsat productions' }], TotalRecordCount: 1 }];
    };
    await expect(libraryHasNetworks(session(), 'lib1')).resolves.toBe(true);
    expect(url).toContain('ParentId=lib1');
    expect(url).toContain('UserId=u1');
  });

  it('is false when the server answered and the library has none', async () => {
    routes['/Studios'] = [200, { Items: [], TotalRecordCount: 0 }];
    await expect(libraryHasNetworks(session(), 'lib1')).resolves.toBe(false);
  });

  it('throws on a failed request instead of reading it as "no networks"', async () => {
    routes['/Studios'] = [500, {}];
    await expect(libraryHasNetworks(session(), 'lib1')).rejects.toThrow(JellyfinRequestError);
  });
});

describe('listedIds', () => {
  let query;
  beforeEach(() => {
    routes['/Items'] = (req) => {
      query = new URL(req.url, base).searchParams;
      return [200, { Items: [{ Id: 'a' }, { Id: 'b' }] }];
    };
  });

  it('asks for what the folder holds directly', async () => {
    await expect(listedIds(session(), 'lib1')).resolves.toEqual(['a', 'b']);
    expect(query.get('parentId')).toBe('lib1');
    expect(query.get('userId')).toBe('u1');
    expect(query.has('recursive')).toBe(false);
  });

  it('asks for one type at any depth', async () => {
    await listedIds(session(), 'lib1', { type: 'BoxSet' });
    expect(query.get('includeItemTypes')).toBe('BoxSet');
    expect(query.get('recursive')).toBe('true');
  });

  it('throws on a failed request instead of reading it as an empty library', async () => {
    routes['/Items'] = [500, {}];
    await expect(listedIds(session(), 'lib1')).rejects.toThrow(JellyfinRequestError);
  });
});

describe('channelIds', () => {
  it("lists the user's channels", async () => {
    let url;
    routes['/LiveTv/Channels'] = (req) => {
      url = req.url;
      return [200, { Items: [{ Id: 'c1' }, { Id: 'c2' }] }];
    };
    await expect(channelIds(session())).resolves.toEqual(['c1', 'c2']);
    expect(url).toContain('userId=u1');
  });
});

describe('firstVideoFolder', () => {
  /** Answer /Items as a library holding `items`, where `videos` maps a folder to its videos. */
  const hold = (items, videos) => {
    routes['/Items'] = (req) => {
      const query = new URL(req.url, base).searchParams;
      const parent = query.get('parentId');
      if (parent === 'lib1') return [200, { Items: items }];
      return [200, { Items: query.get('includeItemTypes') === 'Video' ? videos[parent] : [] }];
    };
  };

  it('passes over an album, a loose video and an empty folder', async () => {
    hold(
      [
        { Id: 'album', Type: 'PhotoAlbum' },
        { Id: 'loose', Type: 'Video' },
        { Id: 'empty', Type: 'Folder' },
        { Id: 'full', Type: 'Folder' },
      ],
      { album: [{ Id: 'v0' }], loose: [{ Id: 'v0' }], empty: [], full: [{ Id: 'v1' }] },
    );
    await expect(firstVideoFolder(session(), 'lib1')).resolves.toBe('full');
  });

  it('is null when no folder holds a video', async () => {
    hold([{ Id: 'empty', Type: 'Folder' }], { empty: [] });
    await expect(firstVideoFolder(session(), 'lib1')).resolves.toBeNull();
  });
});

describe('scopesCollections', () => {
  it.each([
    ['12.0.0', true],
    ['13.1.0', true],
    ['10.11.6', false],
    [undefined, false],
  ])('on server %s is %s', (serverVersion, expected) => {
    expect(scopesCollections(session({ serverVersion }))).toBe(expected);
  });
});

describe('letterThatSplitsMovies', () => {
  /** Answer /Items as a server holding `names`, narrowed by the letter it is asked for. */
  const holdMovies = (names, asked = []) => {
    routes['/Items'] = (req) => {
      const query = new URL(req.url, base).searchParams;
      asked.push(query);
      const letter = query.get('NameStartsWith') ?? '';
      const count = names.filter((name) => name.startsWith(letter)).length;
      return [200, { Items: [], TotalRecordCount: count }];
    };
    return asked;
  };

  it('finds the first letter some movies start with, and its place on the rail', async () => {
    const asked = holdMovies(['Charge', 'Coffee Run', 'Sintel']);
    await expect(letterThatSplitsMovies(session(), 'lib1')).resolves.toEqual({
      letter: 'C',
      railIndex: 3,
      count: 2,
    });
    expect(asked.length).toBeGreaterThan(0);
    for (const query of asked) {
      expect(query.get('ParentId')).toBe('lib1');
      expect(query.get('UserId')).toBe('u1');
    }
  });

  it('is null when every movie starts with the same letter', async () => {
    holdMovies(['Charge', 'Coffee Run']);
    await expect(letterThatSplitsMovies(session(), 'lib1')).resolves.toBeNull();
  });

  it('throws on a failed request instead of reading it as "no letter"', async () => {
    routes['/Items'] = [500, {}];
    await expect(letterThatSplitsMovies(session(), 'lib1')).rejects.toThrow(JellyfinRequestError);
  });
});

describe('appSession', () => {
  const ROKU = 'roku-device-a';

  it("finds this Roku's session among other Rokus and the REST roles", async () => {
    let asked;
    routes['/Sessions'] = (req) => {
      asked = new URL(req.url, base);
      return [
        200,
        [
          { Id: 'rest', DeviceId: 'jellyrock-member-x', SupportsRemoteControl: false },
          { Id: 'other-roku', DeviceId: 'roku-device-b', SupportsRemoteControl: true },
          { Id: 'this-roku', DeviceId: ROKU, SupportsRemoteControl: true },
        ],
      ];
    };

    await expect(appSession(session(), ROKU)).resolves.toMatchObject({ Id: 'this-roku' });
    expect(asked.searchParams.get('deviceId')).toBe(ROKU);
    expect(asked.searchParams.get('controllableByUserId')).toBe('u1');
  });

  it('throws when the Roku session takes no remote command, rather than cast into nothing', async () => {
    routes['/Sessions'] = [
      200,
      [{ Id: 'this-roku', DeviceId: ROKU, SupportsRemoteControl: false }],
    ];

    await expect(appSession(session(), ROKU)).rejects.toThrow(/no session takes remote commands/);
  });

  it('throws the request error when the session list fails', async () => {
    routes['/Sessions'] = [500, {}];

    await expect(appSession(session(), ROKU)).rejects.toThrow(JellyfinRequestError);
  });
});

describe('playOnSession', () => {
  it('sends PlayNow with the item ids to the session, as a cast does', async () => {
    let sent;
    routes['/Sessions/s9/Playing'] = (req) => {
      sent = { method: req.method, url: new URL(req.url, base) };
      return [204, ''];
    };

    await playOnSession(session(), 's9', ['m1', 'm2']);
    expect(sent.method).toBe('POST');
    expect(sent.url.searchParams.get('playCommand')).toBe('PlayNow');
    expect(sent.url.searchParams.get('itemIds')).toBe('m1,m2');
  });
});

describe('watch state helpers', () => {
  it('converts seconds to ticks of 100 ns', () => {
    expect(secondsToTicks(1724)).toBe(17240000000);
  });

  it('reads the played flag and resume position, defaulting a missing field to unwatched', async () => {
    routes['/Users/u1/Items/m1'] = [
      200,
      { UserData: { Played: true, PlaybackPositionTicks: 17140000000 } },
    ];
    routes['/Users/u1/Items/m2'] = [200, { UserData: {} }];

    expect(await getUserData(session(), 'm1')).toEqual({
      Played: true,
      PlaybackPositionTicks: 17140000000,
      PlayCount: 0,
      LastPlayedDate: null,
    });
    expect(await getUserData(session(), 'm2')).toEqual({
      Played: false,
      PlaybackPositionTicks: 0,
      PlayCount: 0,
      LastPlayedDate: null,
    });
  });

  it('posts the position and played flag, and throws when the server refuses', async () => {
    let sent;
    routes['/UserItems/m1/UserData'] = (req) => {
      let body = '';
      sent = { url: new URL(req.url, base), req };
      req.on('data', (c) => (body += c));
      sent.read = () => JSON.parse(body);
      return [204, ''];
    };
    await setPlaybackPosition(session(), 'm1', 5, { played: true });
    await new Promise((r) => setTimeout(r, 20));
    expect(sent.url.searchParams.get('userId')).toBe('u1');
    expect(sent.read()).toEqual({ PlaybackPositionTicks: 5, Played: true });

    await setPlaybackPosition(session(), 'm1', 5, {
      played: true,
      playCount: 10,
      lastPlayedDate: null,
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(sent.read()).toEqual({
      PlaybackPositionTicks: 5,
      Played: true,
      PlayCount: 10,
      LastPlayedDate: null,
    });

    routes['/UserItems/m1/UserData'] = [500, {}];
    await expect(setPlaybackPosition(session(), 'm1', 0)).rejects.toThrow(JellyfinRequestError);
  });

  it('marks an item unplayed with a DELETE, and throws when the server refuses', async () => {
    let sent;
    routes['/UserPlayedItems/m1'] = (req) => {
      sent = { method: req.method, url: new URL(req.url, base) };
      return [200, {}];
    };
    await markUnplayed(session(), 'm1');
    expect(sent.method).toBe('DELETE');
    expect(sent.url.searchParams.get('userId')).toBe('u1');

    routes['/UserPlayedItems/m1'] = [500, {}];
    await expect(markUnplayed(session(), 'm1')).rejects.toThrow(JellyfinRequestError);
  });
});

describe('web client preferences', () => {
  let stored;
  beforeEach(() => {
    stored = { Id: 'usersettings', CustomPrefs: { 'landing-lib1': 'genres', tvhome: 'x' } };
    routes['/DisplayPreferences/usersettings'] = (req) => {
      if (req.method === 'GET') return [200, stored];
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => (stored = JSON.parse(body)));
      return [204, ''];
    };
  });

  it('sets a library tab, returns the one it replaced and leaves the rest', async () => {
    expect(await setServerLanding(session(), 'lib1', 'movies')).toBe('genres');
    await vi.waitFor(() =>
      expect(stored).toEqual({
        Id: 'usersettings',
        CustomPrefs: { 'landing-lib1': 'movies', tvhome: 'x' },
      }),
    );
    expect(await setServerLanding(session(), 'lib2', 'shows')).toBeUndefined();
  });

  it('writes one Home slot for each section, in order, and leaves the rest', async () => {
    await setHomeSections(session(), ['nextup', 'resume']);
    await vi.waitFor(() =>
      expect(stored.CustomPrefs).toEqual({
        'landing-lib1': 'genres',
        tvhome: 'x',
        homesection0: 'nextup',
        homesection1: 'resume',
      }),
    );
  });
});

describe('subtitleSearchOffered', () => {
  const fetchers = [{ Name: 'synthetic-provider' }];

  it('needs no permission below 10.9', () => {
    expect(
      subtitleSearchOffered({ version: '10.8.13', policy: {}, subtitleFetchers: fetchers }),
    ).toBe(true);
  });

  it('refuses from 10.9 when the user is neither admin nor allowed', () => {
    expect(
      subtitleSearchOffered({ version: '10.9.0', policy: {}, subtitleFetchers: fetchers }),
    ).toBe(false);
  });

  it('accepts an administrator from 10.9', () => {
    expect(
      subtitleSearchOffered({
        version: '10.9.0',
        policy: { IsAdministrator: true },
        subtitleFetchers: fetchers,
      }),
    ).toBe(true);
  });

  it('accepts EnableSubtitleManagement on 10.11', () => {
    expect(
      subtitleSearchOffered({
        version: '10.11.11',
        policy: { EnableSubtitleManagement: true },
        subtitleFetchers: fetchers,
      }),
    ).toBe(true);
  });

  it('refuses when the server lists no provider', () => {
    expect(
      subtitleSearchOffered({
        version: '12.4.0',
        policy: { IsAdministrator: true },
        subtitleFetchers: [],
      }),
    ).toBe(false);
  });

  it('refuses when the provider list is absent', () => {
    expect(
      subtitleSearchOffered({
        version: '12.4.0',
        policy: { IsAdministrator: true },
        subtitleFetchers: undefined,
      }),
    ).toBe(false);
  });
});

describe('movieWithBothSubtitles', () => {
  const file = { Type: 'Subtitle', IsExternal: true };
  const track = { Type: 'Subtitle', IsExternal: false };
  const video = { Type: 'Video', IsExternal: false };

  it('finds the first movie with subtitle files and built-in tracks, and counts each', async () => {
    let asked;
    routes['/Items'] = (req) => {
      asked = new URL(req.url, base).searchParams;
      return [
        200,
        {
          Items: [
            { Id: 'none' },
            { Id: 'files', MediaStreams: [video, file] },
            { Id: 'tracks', MediaStreams: [video, track] },
            { Id: 'both', MediaStreams: [video, file, track, track, file, track] },
            { Id: 'later', MediaStreams: [file, track] },
          ],
        },
      ];
    };
    await expect(movieWithBothSubtitles(session(), 'lib1')).resolves.toEqual({
      index: 3,
      id: 'both',
      external: 2,
      embedded: 3,
    });
    // The tile index is only right over the list the grid shows.
    expect(asked.get('ParentId')).toBe('lib1');
    expect(asked.get('SortBy')).toBe('SortName');
  });

  it('is null when the server answered and no movie has both', async () => {
    routes['/Items'] = [200, { Items: [{ Id: 'files', MediaStreams: [file] }] }];
    await expect(movieWithBothSubtitles(session(), 'lib1')).resolves.toBeNull();
  });

  it('throws on a failed request instead of reading it as "no such movie"', async () => {
    routes['/Items'] = [500, {}];
    await expect(movieWithBothSubtitles(session(), 'lib1')).rejects.toThrow(JellyfinRequestError);
  });
});

describe('searchSubtitles', () => {
  it('asks in the language given, and in English by default', async () => {
    const asked = [];
    routes['/Items/m1/RemoteSearch/Subtitles/'] = (req) => {
      asked.push(req.url.split('/').pop());
      return [200, [{ Id: 's1' }]];
    };
    await expect(searchSubtitles(session(), 'm1')).resolves.toEqual([{ Id: 's1' }]);
    await searchSubtitles(session(), 'm1', 'pt-br');
    expect(asked).toEqual(['en', 'pt-br']);
  });

  it('throws on a failed request instead of reading it as "no subtitles"', async () => {
    routes['/Items/m1/RemoteSearch'] = [500, {}];
    await expect(searchSubtitles(session(), 'm1')).rejects.toThrow(JellyfinRequestError);
  });
});

describe('recentSearchTerms', () => {
  const libraries = [{ collectionType: 'movies', id: 'lib-movies' }];
  const movies = (n) => ({
    Items: Array.from({ length: n }, (_, i) => ({ Type: 'Movie', Name: `Film ${i}` })),
  });

  it('returns the configured list on the public demo, with no request', async () => {
    const ctx = { session: session({ serverUrl: 'https://demo.jellyfin.org/stable' }), libraries };
    await expect(recentSearchTerms(ctx)).resolves.toEqual([...RTA_CONFIG.recentSearches]);
  });

  it('returns the first 4 movies of the Movies library on a private server', async () => {
    let seen;
    routes['/Items'] = (req) => {
      seen = req.url;
      return [200, movies(6)];
    };
    const terms = await recentSearchTerms({ session: session(), libraries });
    expect(terms).toEqual(['Film 0', 'Film 1', 'Film 2', 'Film 3']);
    expect(seen).toContain('ParentId=lib-movies');
    expect(seen).toContain('SortBy=SortName');
    expect(seen).toContain('Limit=4');
  });

  it('throws when fewer than 4 movies come back', async () => {
    routes['/Items'] = [200, movies(3)];
    await expect(recentSearchTerms({ session: session(), libraries })).rejects.toThrow(/needs? 4/);
  });
});
