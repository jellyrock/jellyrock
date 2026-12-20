import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const exec = promisify(execFile);
const USER = 'synthetic-user';
const PASS = 'synthetic-password';
const TOKEN = 'synthetic-token';
const ID = 'synthetic-user-id';
const PICKER = 'synthetic-picker';
const PICKER_ID = 'synthetic-picker-id';
const PICKER_TOKEN = 'synthetic-picker-token';
const HERO = 'synthetic-hero';
const QUERY = 'synthetic-query';
const FLAC_TRACK = 'synthetic-flac-track';
const MP3_TRACK = 'synthetic-mp3-track';
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xd9]);
const isFavoriteProbe = (query) =>
  query.parentId === 'movies' &&
  query.includeItemTypes === 'Movie' &&
  query.limit === '1' &&
  !query.sortBy &&
  !query.searchTerm;
const item = (Id, fields) => ({ Id, ...fields });
const list = (Items, TotalRecordCount = Items.length) => ({ Items, TotalRecordCount });
const track = (Name, Container) =>
  item(`synthetic-${Container}`, {
    Name,
    RunTimeTicks: 120 * 1e7,
    MediaSources: [item(`synthetic-source-${Container}`, { Container })],
  });
const tileInfo = (Height, ThumbnailCount) => ({
  Height,
  ThumbnailCount,
  TileWidth: 2,
  TileHeight: 2,
  Interval: 1000,
});
const hero = (Trickplay) =>
  item('hero', {
    Name: HERO,
    RunTimeTicks: 1000000000,
    BackdropImageTags: ['synthetic-image-tag'],
    Trickplay,
    MediaSources: [item('synthetic-first-source'), item('synthetic-second-source')],
  });

async function fixture(run, override = () => false) {
  const calls = [];
  const server = createServer(async (req, res) => {
    let requestBody = '';
    for await (const chunk of req) requestBody += chunk;
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname.replace(/^\/synthetic-fixture/, '');
    const query = Object.fromEntries(url.searchParams);
    const call = {
      path,
      query,
      requestBody,
      method: req.method,
      authorization: req.headers.authorization,
    };
    calls.push(call);
    const send = (body, status = 200) =>
      res.writeHead(status).end(Buffer.isBuffer(body) ? body : JSON.stringify(body));
    if (override(call, send, res)) return;
    switch (path) {
      case '/Users/Public':
        return send([item(ID, { Name: USER, HasPassword: false })]);
      case '/Users/AuthenticateByName':
        return send({ AccessToken: TOKEN, User: item(ID) });
      case '/Sessions/Logout':
        return send(undefined, 204);
      case `/Users/${ID}/Views`:
        return send(
          list(['movies', 'music', 'livetv'].map((type) => item(type, { CollectionType: type }))),
        );
      case '/LiveTv/Channels':
        return send(list(['a', 'b', 'c', 'd'].map((id) => item(id))));
      case '/LiveTv/Programs':
        return send(list([item('program')]));
      case '/Search/Hints':
        return send({ SearchHints: [{ Name: HERO }] });
      case '/Items/hero/Images/Backdrop/0':
      case '/Videos/hero/Trickplay/320/2.jpg':
      case '/Videos/hero/Trickplay/640/1.jpg':
        return send(JPEG);
      case '/Items': {
        if (isFavoriteProbe(query)) {
          return send(list([item('a-movie', { Type: 'Movie' })]));
        }
        if (query.includeItemTypes === 'LiveTvProgram') {
          return send(
            list(
              [item('program', { Name: `Show ${QUERY.toUpperCase()}` })],
              query.searchTerm ? 1 : 2,
            ),
          );
        }
        if (query.parentId === 'music') return send(list([item('music-item')]));
        if (query.includeItemTypes === 'Audio') {
          return send(list([track(FLAC_TRACK, 'flac'), track(MP3_TRACK, 'mp3')]));
        }
        if (query.parentId === 'movies' && query.fields === 'MediaSources') {
          return send(
            list([item('cap-movie', { Name: 'Cap', MediaSources: [{ Bitrate: 2500000 }] })]),
          );
        }
        if (query.limit === '0') return send(list([], 9));
        const selected = hero({
          'synthetic-first-source': { 320: tileInfo(180, 10), 640: tileInfo(360, 5) },
          'synthetic-second-source': { 960: tileInfo(540, 10) },
        });
        const duplicate = item('different-hero', { Name: HERO });
        const sorted =
          query.parentId === 'movies' &&
          query.sortBy === 'SortName' &&
          query.sortOrder === 'Ascending';
        return send(list(sorted ? [selected, duplicate] : [duplicate, selected]));
      }
      case '/System/Info/Public':
        return send({ Version: '12.4.0' });
      case `/Users/${ID}`:
        return send(item(ID, { Policy: { IsAdministrator: true } }));
      case '/Libraries/AvailableOptions':
        return send({ SubtitleFetchers: [{ Name: 'synthetic-provider' }] });
      default:
        return send({ unexpected: path }, 500);
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/synthetic-fixture`;
  const env = {
    ...process.env,
    RTA_SERVER_URL: url,
    RTA_SERVER_USER: USER,
    RTA_SERVER_PASS: '',
    RTA_PICKER_USER: '',
    RTA_HERO_MOVIE: HERO,
    RTA_SEEK_SECONDS: '8',
    RTA_AUDIO_FLAC_TRACK: FLAC_TRACK,
    RTA_AUDIO_MP3_TRACK: MP3_TRACK,
    RTA_PROGRAMS_QUERY: QUERY,
    RTA_SPARSE_HINTS_QUERY: QUERY,
  };
  try {
    await run({ calls, env, url });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function cli(env, args = ['--json'], timeoutMs) {
  const invocation =
    timeoutMs === undefined
      ? ['scripts/rta-preflight.js', ...args]
      : [
          '--input-type=module',
          '-e',
          `import { main } from './scripts/rta-preflight.js';
        process.exitCode = await main(['--json'], { timeoutMs: ${timeoutMs} });`,
        ];
  const result = await exec(process.execPath, invocation, { env, timeout: 5000 }).then(
    (data) => ({ ...data, code: 0 }),
    (error) => error,
  );
  expect(result.stderr).toBe('');
  for (const privateValue of [
    USER,
    PASS,
    TOKEN,
    ID,
    PICKER,
    PICKER_ID,
    PICKER_TOKEN,
    HERO,
    QUERY,
    FLAC_TRACK,
    MP3_TRACK,
    env.RTA_SERVER_URL,
    'synthetic-fixture',
  ].filter(Boolean)) {
    expect(result.stdout).not.toContain(privateValue);
  }
  return result;
}

const outcomes = (result) =>
  Object.fromEntries(JSON.parse(result.stdout).checks.map((row) => [row.check, row.status]));

describe('RTA preflight on a loopback fixture', () => {
  it('checks all prerequisites and logs out with its own role', async () => {
    await fixture(async ({ calls, env }) => {
      const result = await cli(env);
      expect(result.code).toBe(0);
      expect(Object.keys(outcomes(result))).toHaveLength(22);
      expect(new Set(Object.values(outcomes(result)))).toEqual(new Set(['pass']));
      expect(calls.filter((call) => call.method !== 'GET').map((call) => call.path)).toEqual([
        '/Users/AuthenticateByName',
        '/Sessions/Logout',
      ]);
      const [publicCall, authCall] = calls;
      expect(publicCall.authorization).toBeUndefined();
      expect(authCall.authorization).toMatch(
        /Client="JellyRock-rta-preflight".*DeviceId="jellyrock-rta-preflight-/,
      );
      expect(JSON.parse(authCall.requestBody)).toEqual({ Username: USER, Pw: '' });
      for (const call of calls.slice(2))
        expect(call.authorization).toBe(`MediaBrowser Token="${TOKEN}"`);
      expect(calls.find((call) => call.path === '/LiveTv/Programs').query).toMatchObject({
        userId: ID,
        channelIds: 'a',
        isAiring: 'true',
      });
      expect(calls.find((call) => call.path === '/Search/Hints').query).toMatchObject({
        searchTerm: QUERY,
        includePeople: 'true',
        includeGenres: 'false',
        limit: '8',
      });
      expect(
        calls.find(
          (call) => call.query.includeItemTypes === 'LiveTvProgram' && call.query.searchTerm,
        ).query,
      ).toMatchObject({ limit: '20', searchTerm: QUERY });
      expect(
        calls
          .filter((call) => call.path.includes('/Trickplay/'))
          .map(({ path, query }) => [path, query]),
      ).toEqual([
        ['/Videos/hero/Trickplay/320/2.jpg', {}],
        ['/Videos/hero/Trickplay/640/1.jpg', {}],
      ]);
      expect(calls.at(-1).path).toBe('/Sessions/Logout');
    });
  });

  it.each([
    ['accepted despite HasPassword', 200, PICKER_ID, 204, 'pass'],
    ['rejected', 401, null, 204, 'missing'],
    ['mismatched ID', 200, ID, 204, 'error'],
    ['malformed reply', 200, null, 204, 'error'],
    ['server error', 500, null, 204, 'error'],
    ['failed logout', 200, PICKER_ID, 500, 'error'],
    ['missing named picker', null, null, 204, 'missing'],
    ['protected main account designated as picker', null, null, 204, 'missing', USER],
  ])(
    'checks the designated picker: %s',
    async (_label, status, userId, logoutStatus, expected, picker = PICKER) => {
      await fixture(
        async ({ calls, env }) => {
          const result = await cli({ ...env, RTA_SERVER_PASS: PASS, RTA_PICKER_USER: picker });
          expect(outcomes(result)).toMatchObject({
            'public-users': 'pass',
            'passwordless-visible-user': expected,
            'sign-in': 'pass',
            logout: 'pass',
          });
          expect(result.code).toBe(expected === 'pass' ? 0 : 1);
          const authCalls = calls.filter((call) => call.path === '/Users/AuthenticateByName');
          expect(authCalls.map((call) => JSON.parse(call.requestBody))).toEqual(
            expect.arrayContaining([{ Username: USER, Pw: PASS }]),
          );
          expect(authCalls).toHaveLength(status === null ? 1 : 2);
          const pickerAuth = authCalls.find((call) => JSON.parse(call.requestBody).Pw === '');
          if (status !== null) {
            expect(JSON.parse(pickerAuth.requestBody)).toEqual({ Username: PICKER, Pw: '' });
            expect(pickerAuth.authorization).toMatch(
              /Client="JellyRock-rta-preflight-picker".*DeviceId="jellyrock-rta-preflight-picker-/,
            );
          }
          const logouts = calls.filter((call) => call.path === '/Sessions/Logout');
          expect(logouts.map((call) => call.authorization).sort()).toEqual(
            (status === 200 ? [TOKEN, PICKER_TOKEN] : [TOKEN])
              .map((token) => `MediaBrowser Token="${token}"`)
              .sort(),
          );
        },
        ({ path, requestBody, authorization }, send) => {
          if (path === '/Users/Public') {
            const users = [
              item(ID, { Name: USER, HasPassword: true }),
              item('other-id', { Name: 'other-user', HasPassword: status === 200 }),
            ];
            if (status !== null) users.push(item(PICKER_ID, { Name: PICKER, HasPassword: true }));
            send(users);
          } else if (path === '/Users/AuthenticateByName') {
            const { Username, Pw } = JSON.parse(requestBody);
            if (Username === USER && Pw === PASS) return false;
            if (Username === PICKER && Pw === '' && status !== null) {
              send(status === 200 ? { AccessToken: PICKER_TOKEN, User: item(userId) } : {}, status);
            } else {
              send({}, 500);
            }
          } else if (path === '/Sessions/Logout' && authorization?.includes(PICKER_TOKEN)) {
            send(undefined, logoutStatus);
          } else return false;
          return true;
        },
      );
    },
  );

  it.each([
    ['wrong title', [item('program', { Name: 'unrelated title' })], 'error'],
    ['blank title', [item('program', { Name: ' ' })], 'error'],
    ['empty items', [], 'missing'],
  ])(
    'cannot pass program search with %s despite matching totals',
    async (_label, matches, status) => {
      await fixture(
        async ({ env }) => {
          const result = await cli(env);
          expect(result.code).toBe(1);
          expect(outcomes(result)).toMatchObject({ 'program-search': status, logout: 'pass' });
        },
        ({ query }, send) => {
          if (query.includeItemTypes !== 'LiveTvProgram' || !query.searchTerm) return false;
          send(list(matches, 1));
          return true;
        },
      );
    },
  );

  it('reports bitrate-cap-movie missing when every movie is under the floor', async () => {
    await fixture(
      async ({ env }) => {
        const result = await cli(env);
        expect(result.code).toBe(1);
        expect(outcomes(result)).toMatchObject({ 'bitrate-cap-movie': 'missing', logout: 'pass' });
      },
      ({ query }, send) => {
        if (query.parentId !== 'movies' || query.fields !== 'MediaSources') return false;
        send(list([item('low', { Name: 'Low', MediaSources: [{ Bitrate: 833000 }] })]));
        return true;
      },
    );
  });

  it('reports home-favorites missing when the library has nothing to favorite', async () => {
    await fixture(
      async ({ env }) => {
        const result = await cli(env);
        expect(result.code).toBe(1);
        expect(outcomes(result)).toMatchObject({
          'home-favorites': 'missing',
          'movies-paging': 'pass',
          'music-library': 'pass',
          logout: 'pass',
        });
      },
      ({ query }, send) => {
        if (!isFavoriteProbe(query)) return false;
        send(list([]));
        return true;
      },
    );
  });

  it('reports subtitle-provider missing when the server lists no subtitle provider', async () => {
    await fixture(
      async ({ env }) => {
        const result = await cli(env);
        expect(result.code).toBe(1);
        expect(outcomes(result)).toMatchObject({ 'subtitle-provider': 'missing', logout: 'pass' });
      },
      ({ path }, send) => {
        if (path !== '/Libraries/AvailableOptions') return false;
        send({ SubtitleFetchers: [] });
        return true;
      },
    );
  });

  it('reports subtitle-provider missing when the user may not manage subtitles', async () => {
    await fixture(
      async ({ env }) => {
        const result = await cli(env);
        expect(result.code).toBe(1);
        expect(outcomes(result)).toMatchObject({ 'subtitle-provider': 'missing', logout: 'pass' });
      },
      ({ path }, send) => {
        if (path !== `/Users/${ID}`) return false;
        send(item(ID, { Policy: { IsAdministrator: false, EnableSubtitleManagement: false } }));
        return true;
      },
    );
  });

  it('does not pass when the second width is missing at the unqualified URL', async () => {
    await fixture(
      async ({ env }) => {
        const result = await cli(env);
        expect(result.code).toBe(1);
        expect(outcomes(result)).toMatchObject({ 'hero-trickplay': 'missing', logout: 'pass' });
      },
      ({ path, query }, send) => {
        if (path !== '/Videos/hero/Trickplay/640/1.jpg') return false;
        if (query.mediaSourceId) send(JPEG);
        else send(undefined, 404);
        return true;
      },
    );
  });

  it('does not pass a hero with one video source', async () => {
    await fixture(
      async ({ env }) => {
        const result = await cli(env);
        expect(result.code).toBe(1);
        expect(outcomes(result)).toMatchObject({
          'hero-video-sources': 'missing',
          'hero-movie': 'pass',
          logout: 'pass',
        });
      },
      ({ path, query }, send) => {
        if (path !== '/Items' || query.sortBy !== 'SortName') return false;
        send(
          list([
            {
              ...hero({
                'synthetic-first-source': { 320: tileInfo(180, 10), 640: tileInfo(360, 5) },
              }),
              MediaSources: [item('synthetic-first-source')],
            },
          ]),
        );
        return true;
      },
    );
  });

  it.each(['Height', 'ThumbnailCount'])('rejects Trickplay metadata with no %s', async (field) => {
    await fixture(
      async ({ calls, env }) => {
        const result = await cli(env);
        expect(result.code).toBe(1);
        expect(outcomes(result)).toMatchObject({ 'hero-trickplay': 'error', logout: 'pass' });
        expect(calls.filter((call) => call.path.includes('/Trickplay/'))).toEqual([]);
      },
      ({ query }, send) => {
        if (query.fields !== 'Trickplay,MediaSources') return false;
        const info = tileInfo(180, 10);
        delete info[field];
        send(list([hero({ 'synthetic-first-source': { 320: info } })]));
        return true;
      },
    );
  });

  it('makes no HTTP requests for help, unknown options or malformed configuration', async () => {
    await fixture(async ({ calls, env }) => {
      const help = await cli(env, ['--help']);
      expect(help.code).toBe(0);
      expect(help.stdout).toContain('Usage:');
      expect((await cli(env, ['--synthetic-password'])).code).toBe(1);
      expect(outcomes(await cli({ ...env, RTA_SEEK_SECONDS: 'invalid' }))).toEqual({
        configuration: 'error',
      });
      expect(calls).toEqual([]);
    });
  });

  it('reports no-server, with no request, when no server is set', async () => {
    await fixture(async ({ calls, env }) => {
      const noServer = { ...env, RTA_SERVER_URL: '', RTA_DEMO: '' };
      expect(JSON.parse((await cli(noServer)).stdout).checks).toEqual([
        { check: 'configuration', status: 'missing', reason: 'no-server' },
      ]);
      const human = await cli(noServer, []);
      expect(human.code).toBe(1);
      expect(human.stdout).toContain('RTA_DEMO=1');
      expect(calls).toEqual([]);
    });
  });

  it('reports no-server-user, naming the variable, when a url has no user', async () => {
    await fixture(async ({ calls, env }) => {
      const noUser = { ...env, RTA_SERVER_USER: '' };
      expect(JSON.parse((await cli(noUser)).stdout).checks).toEqual([
        { check: 'configuration', status: 'missing', reason: 'no-server-user' },
      ]);
      const human = await cli(noUser, []);
      expect(human.code).toBe(1);
      expect(human.stdout).toContain('Set RTA_SERVER_USER too');
      expect(calls).toEqual([]);
    });
  });

  it('reports empty results and an unconfigured picker separately from malformed replies', async () => {
    await fixture(
      async ({ calls, env }) => {
        const result = await cli({ ...env, RTA_SERVER_PASS: PASS });
        expect(result.code).toBe(1);
        expect(outcomes(result)).toMatchObject({
          'public-users': 'pass',
          'passwordless-visible-user': 'missing',
          'guide-channels': 'missing',
          'guide-airing-program': 'missing',
          'program-search': 'error',
          'hero-trickplay': 'missing',
          'sparse-search-hints': 'error',
          logout: 'pass',
        });
        expect(calls.at(-1).path).toBe('/Sessions/Logout');
      },
      ({ path, query }, send) => {
        if (path === '/Users/Public') send([item(ID, { Name: USER })]);
        else if (path === '/LiveTv/Channels') send(list([]));
        else if (query.includeItemTypes === 'LiveTvProgram') send(list([], 'invalid'));
        else if (path.endsWith('/2.jpg')) send(TOKEN, 404);
        else if (path === '/Search/Hints') send({ SearchHints: TOKEN });
        else return false;
        return true;
      },
    );
  });

  it('reports invalid JPEG data and checks a failed logout', async () => {
    await fixture(
      async ({ env }) => {
        const result = await cli(env);
        expect(result.code).toBe(1);
        expect(outcomes(result)).toMatchObject({ 'hero-trickplay': 'error', logout: 'error' });
      },
      ({ path }, send) => {
        if (path.endsWith('/2.jpg')) send(JPEG.subarray(0, -1));
        else if (path === '/Sessions/Logout') send(TOKEN, 401);
        else return false;
        return true;
      },
    );
  });

  it('does not follow a sign-in redirect or log out a session it did not receive', async () => {
    await fixture(
      async ({ calls, env }) => {
        const result = await cli(env);
        expect(result.code).toBe(1);
        expect(outcomes(result)['sign-in']).toBe('error');
        expect(calls.map((call) => call.path)).toEqual([
          '/Users/Public',
          '/Users/AuthenticateByName',
        ]);
      },
      ({ path }, _send, res) => {
        if (path !== '/Users/AuthenticateByName') return false;
        res.writeHead(307, { Location: '/synthetic-redirect' }).end();
        return true;
      },
    );
  });

  it('checks logout when authentication returns a token but no usable user', async () => {
    await fixture(
      async ({ calls, env }) => {
        const result = await cli(env);
        expect(result.code).toBe(1);
        expect(outcomes(result)).toMatchObject({ 'sign-in': 'error', logout: 'pass' });
        expect(calls.at(-1).authorization).toBe(`MediaBrowser Token="${TOKEN}"`);
      },
      ({ path }, send) => {
        if (path !== '/Users/AuthenticateByName') return false;
        send({ AccessToken: TOKEN });
        return true;
      },
    );
  });

  it('applies the deadline to a stalled response body and still checks logout', async () => {
    await fixture(
      async ({ calls, env }) => {
        const result = await cli(env, ['--json'], 350);
        expect(result.code).toBe(1);
        expect(outcomes(result)).toMatchObject({ 'sparse-search-hints': 'error', logout: 'pass' });
        expect(calls.at(-1).path).toBe('/Sessions/Logout');
      },
      ({ path }, _send, res) => {
        if (path !== '/Search/Hints') return false;
        res.writeHead(200);
        res.write('{"SearchHints":');
        return true;
      },
    );
  });
});
