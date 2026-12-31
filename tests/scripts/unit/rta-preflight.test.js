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
const SHOT = 'synthetic-screenshot';
const SHOT_ID = 'synthetic-screenshot-id';
const SHOT_PASS = 'synthetic-shot-password';
const SHOT_TOKEN = 'synthetic-shot-token';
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
const SERIES_PROGRAM = {
  IsSeries: true,
  EpisodeTitle: 'Low Water',
  Overview: 'A keeper reads the tide.',
  ImageTags: { Primary: 'tag' },
};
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

const subtitle = (Language, IsExternal) => ({
  Type: 'Subtitle',
  Language,
  IsExternal,
  IsTextSubtitleStream: true,
});
const audio = (Language, Title) => ({ Type: 'Audio', Language, Title });
const pictureSubtitle = { ...subtitle('eng', true), IsTextSubtitleStream: false };
const contentMovie = item('content-movie', {
  UserData: { PlaybackPositionTicks: 1 },
  Chapters: [{}, {}],
  MediaStreams: [
    { Type: 'Video', Width: 2048 },
    subtitle('eng', true),
    subtitle('fra', false),
    pictureSubtitle,
    audio('fra', 'French'),
    audio('eng', 'Director Commentary'),
  ],
  OriginalLanguage: 'en',
  LocalTrailerCount: 1,
  SpecialFeatureCount: 1,
  PartCount: 2,
  OfficialRating: 'R',
  CommunityRating: 7.8,
  CriticRating: 95,
  ImageTags: { Logo: 'synthetic-logo-tag' },
});
const isContentMovies = (query) => query.fields?.startsWith('Chapters,');
const VIEWS = ['movies', 'music', 'musicvideos', 'livetv', 'tvshows', 'homevideos', 'boxsets'];
const episode = (Id, SeriesId, MediaSourceCount) => item(Id, { SeriesId, MediaSourceCount });
const SEGMENT_TYPES = ['Commercial', 'Intro', 'Outro', 'Preview', 'Recap', 'Unknown'];
const segments = (types) => list(types.map((Type) => item(`segment-${Type}`, { Type })));
const isVideoRead = (query) =>
  query.includeItemTypes === 'Video' && query.fields === 'MediaStreams';
const isLinkRead = (query) => query.includeItemTypes === 'Video' && query.fields === 'MediaSources';
const LINK_PATH = '/link.m3u8';
const linkedVideo = (source) => list([item('linked', { MediaSources: [item('source', source)] })]);
const video = (picture, ...sound) => ({
  MediaStreams: [
    { Type: 'Video', ...picture },
    ...sound.map((stream) => ({ Type: 'Audio', Channels: 6, ...stream })),
  ],
});
const DOLBY_VISION = { VideoRangeType: 'DOVIWithHDR10', DvProfile: 8 };
const dolbyVision = (Container, picture) => ({
  Container,
  ...video({ Codec: 'hevc', ...DOLBY_VISION, ...picture }),
});
const VIDEOS = {
  mpeg2: video({ Codec: 'mpeg2video' }),
  mpeg4: video({ Codec: 'mpeg4' }),
  h264Level: video({ Codec: 'h264', Level: 62 }),
  hevcLevel: video({ Codec: 'hevc', Level: 186 }),
  anamorphic: video({ Codec: 'h264', IsAnamorphic: true }),
  hdr: video({ Codec: 'hevc', VideoRange: 'HDR' }),
  doviMkv: dolbyVision('mkv'),
  doviDvh1: dolbyVision('mp4', { CodecTag: 'dvh1' }),
  doviInvalid: dolbyVision('mp4', { VideoRangeType: 'DOVIInvalid' }),
  ac3: video({}, { Codec: 'ac3' }),
  eac3: video({}, { Codec: 'eac3' }),
  dts: video({}, { Codec: 'dts' }),
  flac: video({}, { Codec: 'flac' }),
  truehd: video({}, { Codec: 'truehd', IsDefault: true }),
  truehdFirst: video(
    {},
    { Codec: 'truehd', Language: 'eng', IsDefault: true },
    { Codec: 'ac3', Language: 'eng' },
  ),
};
/** Every video, with `changed` in place of the ones it names. */
const videos = (changed = {}) =>
  list(Object.entries({ ...VIDEOS, ...changed }).map(([id, fields]) => item(id, fields)));
const PERSON = {
  Overview: 'A synthetic biography',
  PremiereDate: '1900-01-01T12:00:00Z',
  EndDate: '1950-01-01T12:00:00Z',
};
const isPeopleRead = (query) => query.fields === 'Overview';
const cast = (...types) => types.map((Type) => ({ Id: `synthetic-${Type}`, Type }));
const shows = (...types) => list([item('series', { Type: 'Series', People: cast(...types) })]);
const isShowRead = (query) => query.includeItemTypes === 'Series' && query.fields === 'People';
/** An album by `artists`. Only the one called `first` has a picture. */
const album = (Id, ...artists) =>
  item(Id, {
    AlbumArtists: artists.map((artist) => ({ Id: artist })),
    ...(Id === 'first' ? { ImageTags: { Primary: 'synthetic-tag' } } : {}),
  });
const isAlbumRead = (query) => query.includeItemTypes === 'MusicAlbum' && !query.limit;
const isSongsRead = (query) =>
  ['first', 'covered'].includes(query.parentId) && query.includeItemTypes === 'Audio';
const isLyricsRead = (query) => query.parentId === 'music' && query.includeItemTypes === 'Audio';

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
    const channel = /^\/Items\/([a-d])\/PlaybackInfo$/.exec(path)?.[1];
    if (channel) {
      const source = channel === 'd' ? '/channel-that-stops?n=4' : '/channel';
      return send({ MediaSources: [{ Path: `http://tuner.invalid${source}` }] });
    }
    switch (path) {
      case '/Users/Public':
        return send([item(ID, { Name: USER, HasPassword: false })]);
      case '/Users/AuthenticateByName':
        return send({ AccessToken: TOKEN, User: item(ID) });
      case '/Sessions/Logout':
        return send(undefined, 204);
      case `/Users/${ID}/Views`:
      case `/Users/${SHOT_ID}/Views`:
        return send(list(VIEWS.map((type) => item(type, { CollectionType: type }))));
      case '/Branding/Configuration':
        return send({ SplashscreenEnabled: true });
      case LINK_PATH:
        return send(Buffer.from('#EXTM3U\n'));
      case '/LiveTv/Recordings':
        return send(list([item('recording', { RunTimeTicks: 600000000 })]));
      case '/LiveTv/Channels':
        return send(list(['a', 'b', 'c', 'd'].map((id) => item(id))));
      case '/LiveTv/Programs':
        return send(list([item('program', SERIES_PROGRAM)]));
      case '/Search/Hints':
        return send({ SearchHints: [{ Name: HERO }] });
      case '/Items/hero/Images/Backdrop/0':
      case '/Videos/hero/Trickplay/320/2.jpg':
      case '/Videos/hero/Trickplay/640/1.jpg':
        return send(JPEG);
      case `/Users/${ID}/Items/first`:
      case `/Users/${SHOT_ID}/Items/first`:
        return send(item('first', { ParentBackdropItemId: 'artist' }));
      case `/Users/${ID}/Items/second`:
      case `/Users/${SHOT_ID}/Items/second`:
        return send(item('second'));
      case '/Persons':
        return send(list([item('person', PERSON)]));
      case '/Items': {
        if (isContentMovies(query)) return send(list([contentMovie]));
        if (query.includeItemTypes === 'Playlist') return send(list([item('playlist')]));
        if (query.parentId === 'playlist') {
          return send(
            list([item('song', { MediaType: 'Audio' }), item('film', { MediaType: 'Video' })]),
          );
        }
        if (query.includeItemTypes === 'BoxSet') return send(list([item('collection')]));
        if (query.parentId === 'collection') return send(list([item('member')]));
        if (query.includeItemTypes === 'MusicVideo') return send(list([item('music-video')]));
        if (query.includeItemTypes === 'Episode') {
          return send(
            list([
              { ...episode('one', 'show', 2), CommunityRating: 7.4 },
              episode('two', 'show', 2),
            ]),
          );
        }
        if (query.includeItemTypes === 'Folder') return send(list([item('folder')]));
        if (isVideoRead(query)) return send(videos());
        if (isLinkRead(query)) {
          const Path = `http://127.0.0.1:${server.address().port}/synthetic-fixture${LINK_PATH}`;
          return send(linkedVideo({ IsRemote: true, Protocol: 'Http', Path }));
        }
        if (query.includeItemTypes === 'Video') return send(list([item('home-video')]));
        if (query.includeItemTypes === 'Photo' && query.parentId === 'homevideos') {
          return send(list([item('photo-1', { CameraMake: 'Make', CameraModel: 'Model' })]));
        }
        if (isSongsRead(query)) return send(list(['1', '2', '3'].map((id) => item(id))));
        if (isLyricsRead(query)) return send(list([item('song', { HasLyrics: true })]));
        if (query.includeItemTypes === 'PhotoAlbum') return send(list([item('album')]));
        if (query.parentId === 'album') return send(list([item('photo-1'), item('photo-2')]));
        if (isShowRead(query)) return send(shows('Actor', 'Creator'));
        if (isAlbumRead(query)) {
          return send(list([album('first', 'artist'), album('second', 'artist', 'other')]));
        }
        if (query.contributingArtistIds) {
          return send(list(query.contributingArtistIds === 'other' ? [item('third')] : []));
        }
        if (query.includeItemTypes === 'Series')
          return send(list([item('series', { Type: 'Series' })]));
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
        return send(item(ID, { Policy: { IsAdministrator: true, EnableLiveTvManagement: true } }));
      case `/Users/${SHOT_ID}`:
        return send(
          item(SHOT_ID, {
            Policy: { EnableSubtitleManagement: true, EnableLiveTvManagement: true },
          }),
        );
      case '/MediaSegments/one':
        return send(segments(['Intro']));
      case '/MediaSegments/two':
        return send(segments(SEGMENT_TYPES));
      case '/System/Configuration/encoding':
        return send({ EnableFallbackFont: true });
      case '/FallbackFont/Fonts':
        return send([{ Name: 'synthetic-font' }]);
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
    RTA_SCREENSHOT_USER: '',
    RTA_SCREENSHOT_PASS: '',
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
    SHOT,
    SHOT_ID,
    SHOT_PASS,
    SHOT_TOKEN,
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
  it('signs in under an id of its own on each run, so two at once keep their sessions', async () => {
    await fixture(async ({ calls, env }) => {
      await Promise.all([cli(env), cli(env)]);
      const ids = calls
        .filter(({ path }) => path === '/Users/AuthenticateByName')
        .map(({ authorization }) => authorization.match(/DeviceId="([^"]+)"/)[1]);
      expect(ids).toHaveLength(2);
      expect(new Set(ids).size).toBe(2);
      for (const id of ids) expect(id).toMatch(/^jellyrock-rta-preflight-.+-[0-9a-f]{8}$/);
    });
  });

  it('checks all prerequisites and logs out with its own role', async () => {
    await fixture(async ({ calls, env }) => {
      const result = await cli(env);
      expect(result.code).toBe(0);
      expect(Object.keys(outcomes(result))).toHaveLength(80);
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
      // The link is another server's to answer, so it is asked with no token.
      const linkCall = calls.find((call) => call.path === LINK_PATH);
      expect(linkCall).toBeDefined();
      expect(linkCall.authorization).toBeUndefined();
      for (const call of calls.slice(2).filter((each) => each !== linkCall))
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

  const CONTENT_CHECKS = [
    'live-tv-view',
    'guide-channels',
    'guide-airing-program',
    'guide-series',
    'movies',
    'partly-watched-movie',
    'movie-chapters',
    'movie-wider-than-hd',
    'movie-subtitle-file',
    'movie-subtitle-languages',
    'movie-picture-subtitles',
    'several-audio-tracks',
    'movie-audio-languages',
    'original-language-set',
    'commentary-track',
    'local-trailer',
    'special-feature',
    'several-parts',
    'movie-parental-rating',
    'movie-ratings',
    'movie-title-logo',
    'person-facts',
    'collections-library',
    'movie-collection',
    'show-collection',
    'album-without-picture',
    'album-with-several-songs',
    'artist-backdrop',
    'artist-with-two-albums',
    'artist-on-another-album',
    'song-lyrics',
    'music-videos',
    'show-versions',
    'episode-rating',
    'show-creator',
    'person-in-show-and-episode',
    'marked-segments',
    'playlist',
    'playlist-songs-and-videos',
    'photo-album',
    'photo-camera-details',
    'home-video-folder',
    'favorite-kinds',
    'hero-movie',
    'hero-backdrop',
    'hero-seek',
    'hero-trickplay',
    'hero-video-sources',
    'subtitle-provider',
    'recording-management',
    'fallback-font',
  ];
  const asScreenshotUser = (env) => ({
    ...env,
    RTA_SCREENSHOT_USER: SHOT,
    RTA_SCREENSHOT_PASS: SHOT_PASS,
  });
  /** Signs the screenshot user in, then hands every other call to `next`. */
  const screenshotSignIn =
    (next = () => false) =>
    (call, send) => {
      if (
        call.path === '/Users/AuthenticateByName' &&
        JSON.parse(call.requestBody).Username === SHOT
      ) {
        send({ AccessToken: SHOT_TOKEN, User: item(SHOT_ID) });
        return true;
      }
      return next(call, send);
    };

  it('checks the content as the screenshot user too, under a session of its own', async () => {
    await fixture(async ({ calls, env }) => {
      const result = await cli(asScreenshotUser(env));
      expect(result.code).toBe(0);
      const names = Object.keys(outcomes(result));
      expect(names.filter((name) => name.startsWith('screenshot-'))).toEqual(
        ['sign-in', ...CONTENT_CHECKS, 'logout'].map((name) => `screenshot-${name}`),
      );
      const auth = calls.find(
        ({ path, requestBody }) =>
          path === '/Users/AuthenticateByName' && JSON.parse(requestBody).Username === SHOT,
      );
      expect(JSON.parse(auth.requestBody).Pw).toBe(SHOT_PASS);
      expect(auth.authorization).toMatch(
        /Client="JellyRock-rta-preflight-screenshot".*DeviceId="jellyrock-rta-preflight-screenshot-/,
      );
      const own = calls.filter(({ authorization }) => authorization?.includes(SHOT_TOKEN));
      expect(own.at(-1).path).toBe('/Sessions/Logout');
      const reads = own.filter(({ path }) => path === '/Items');
      expect(reads.length).toBeGreaterThan(0);
      for (const { query } of reads) expect(query.userId).toBe(SHOT_ID);
    }, screenshotSignIn());
  });

  it('fails when only the screenshot user lacks the content', async () => {
    await fixture(
      async ({ env }) => {
        const result = await cli(asScreenshotUser(env));
        expect(result.code).toBe(1);
        expect(outcomes(result)).toMatchObject({
          'partly-watched-movie': 'pass',
          'screenshot-partly-watched-movie': 'missing',
          'screenshot-movie-chapters': 'pass',
          'screenshot-logout': 'pass',
        });
      },
      screenshotSignIn(({ query }, send) => {
        if (!isContentMovies(query) || query.userId !== SHOT_ID) return false;
        send(list([{ ...contentMovie, UserData: { PlaybackPositionTicks: 0 } }]));
        return true;
      }),
    );
  });

  const heroRead = ({ query }) => query.sortBy === 'SortName' && query.parentId === 'movies';
  it.each([
    ['live-tv-view', ({ path }) => path.endsWith('/Views'), list([item('movies')])],
    [
      'collections-library',
      ({ path }) => path.endsWith('/Views'),
      list([item('movies', { CollectionType: 'movies' })]),
    ],
    ['guide-channels', ({ path }) => path === '/LiveTv/Channels', list([item('a')])],
    ['guide-airing-program', ({ path }) => path === '/LiveTv/Programs', list([])],
    [
      'guide-series',
      ({ path }) => path === '/LiveTv/Programs',
      list([item('program', { ...SERIES_PROGRAM, ImageTags: {} })]),
    ],
    ['hero-trickplay', heroRead, list([hero({})])],
    ['hero-video-sources', heroRead, list([{ ...hero({}), MediaSources: [item('only')] }])],
    [
      'subtitle-provider',
      ({ path }) => path === `/Users/${SHOT_ID}`,
      item(SHOT_ID, { Policy: { EnableSubtitleManagement: false } }),
    ],
    [
      'recording-management',
      ({ path }) => path === `/Users/${SHOT_ID}`,
      item(SHOT_ID, { Policy: { EnableSubtitleManagement: true, EnableLiveTvManagement: false } }),
    ],
    ['marked-segments', ({ path }) => path === '/MediaSegments/two', segments(['Intro', 'Outro'])],
    [
      'fallback-font',
      ({ path }) => path === '/System/Configuration/encoding',
      { EnableFallbackFont: false },
    ],
    ['fallback-font', ({ path }) => path === '/FallbackFont/Fonts', []],
  ])('reports %s missing when only the screenshot user lacks it', async (name, matches, reply) => {
    await fixture(
      async ({ env }) => {
        const result = await cli(asScreenshotUser(env));
        expect(result.code).toBe(1);
        expect(outcomes(result)).toMatchObject({
          [name]: 'pass',
          [`screenshot-${name}`]: 'missing',
          'screenshot-logout': 'pass',
        });
      },
      screenshotSignIn((call, send) => {
        if (!call.authorization?.includes(SHOT_TOKEN) || !matches(call)) return false;
        send(reply);
        return true;
      }),
    );
  });

  it('reports a screenshot user the server refuses, and checks nothing as them', async () => {
    await fixture(
      async ({ env }) => {
        const result = await cli(asScreenshotUser(env));
        expect(result.code).toBe(1);
        expect(
          Object.entries(outcomes(result)).filter(([name]) => name.startsWith('screenshot-')),
        ).toEqual([['screenshot-sign-in', 'missing']]);
      },
      ({ path, requestBody }, send) => {
        if (path !== '/Users/AuthenticateByName' || JSON.parse(requestBody).Username !== SHOT) {
          return false;
        }
        send({}, 401);
        return true;
      },
    );
  });

  const only = (fields) => list([{ ...contentMovie, ...fields }]);
  it.each([
    ['partly-watched-movie', isContentMovies, only({ UserData: {} })],
    ['movie-chapters', isContentMovies, only({ Chapters: [{}] })],
    [
      'movie-wider-than-hd',
      isContentMovies,
      only({ MediaStreams: [{ Type: 'Video', Width: 1920 }] }),
    ],
    ['movie-subtitle-file', isContentMovies, only({ MediaStreams: [subtitle('eng', false)] })],
    [
      'movie-subtitle-file',
      isContentMovies,
      only({ MediaStreams: [{ ...subtitle('eng', true), IsTextSubtitleStream: false }] }),
    ],
    [
      'movie-subtitle-languages',
      isContentMovies,
      only({ MediaStreams: [subtitle('eng', true), subtitle('eng', false)] }),
    ],
    [
      'album-without-picture',
      isAlbumRead,
      list([item('covered', { ImageTags: { Primary: 'synthetic-tag' } })]),
    ],
    ['several-audio-tracks', isContentMovies, only({ MediaStreams: [audio('eng', 'English')] })],
    [
      'movie-audio-languages',
      isContentMovies,
      only({ MediaStreams: [audio('eng', 'English'), audio('eng', 'Commentary')] }),
    ],
    [
      'movie-audio-languages',
      isContentMovies,
      only({ MediaStreams: [audio('eng', 'English'), audio('und', 'Commentary')] }),
    ],
    ['original-language-set', isContentMovies, only({ OriginalLanguage: undefined })],
    [
      'original-language-set',
      isContentMovies,
      only({ MediaStreams: [audio('eng', 'English'), audio('eng', 'Commentary')] }),
    ],
    [
      'commentary-track',
      isContentMovies,
      only({ MediaStreams: [audio('fra', 'French'), audio('eng')] }),
    ],
    ['local-trailer', isContentMovies, only({ LocalTrailerCount: 0 })],
    ['special-feature', isContentMovies, only({ SpecialFeatureCount: 0 })],
    ['several-parts', isContentMovies, only({ PartCount: 1 })],
    ['movie-parental-rating', isContentMovies, only({ OfficialRating: undefined })],
    ['movie-ratings', isContentMovies, only({ CommunityRating: undefined })],
    ['movie-ratings', isContentMovies, only({ CriticRating: undefined })],
    ['movie-title-logo', isContentMovies, only({ ImageTags: { Primary: 'synthetic-tag' } })],
    ...['Overview', 'PremiereDate', 'EndDate'].map((field) => [
      'person-facts',
      isPeopleRead,
      list([item('person', { ...PERSON, [field]: undefined })]),
    ]),
    [
      'artist-with-two-albums',
      isAlbumRead,
      list([album('first', 'artist'), album('second', 'other')]),
    ],
    ['album-with-several-songs', isSongsRead, list([item('1'), item('2')])],
    ['artist-on-another-album', (query) => query.contributingArtistIds, list([])],
    [
      'episode-rating',
      (query) => query.includeItemTypes === 'Episode' && !query.fields && !query.personIds,
      list([episode('one', 'show', 2)]),
    ],
    ['show-creator', isShowRead, shows('Actor')],
    ['person-in-show-and-episode', isShowRead, shows('Creator')],
    ['person-in-show-and-episode', (query) => query.personIds, list([])],
    [
      'movie-collection',
      (query) => query.parentId === 'collection' && query.includeItemTypes === 'Movie',
      list([]),
    ],
    [
      'show-collection',
      (query) => query.parentId === 'collection' && query.includeItemTypes === 'Series',
      list([]),
    ],
    ['playlist', (query) => query.parentId === 'playlist', list([])],
    [
      'playlist-songs-and-videos',
      (query) => query.parentId === 'playlist',
      list([item('song', { MediaType: 'Audio' })]),
    ],
    ['photo-album', (query) => query.parentId === 'album', list([item('photo-1')])],
    ['song-lyrics', isLyricsRead, list([item('song', { HasLyrics: false })])],
    ['music-videos', (query) => query.includeItemTypes === 'MusicVideo', list([])],
    [
      'show-versions',
      (query) => query.includeItemTypes === 'Episode',
      list([episode('one', 'show', 2), episode('two', 'show', 1)]),
    ],
    [
      'show-versions',
      (query) => query.includeItemTypes === 'Episode',
      list([episode('one', 'show', 2), episode('one', 'other-show', 2)]),
    ],
    ['home-video-folder', (query) => query.includeItemTypes === 'Folder', list([])],
    ['home-video-folder', (query) => query.parentId === 'folder', list([])],
    [
      'movie-picture-subtitles',
      isContentMovies,
      only({ MediaStreams: [subtitle('eng', true), subtitle('fra', false)] }),
    ],
    [
      'photo-camera-details',
      (query) => query.includeItemTypes === 'Photo' && query.parentId === 'homevideos',
      list([item('photo-1', { CameraMake: 'Make' })]),
    ],
    ['mpeg-2-video', isVideoRead, videos({ mpeg2: {} })],
    ['mpeg-4-video', isVideoRead, videos({ mpeg4: {} })],
    [
      'above-supported-level-videos',
      isVideoRead,
      videos({ h264Level: video({ Codec: 'h264', Level: 42 }) }),
    ],
    [
      'above-supported-level-videos',
      isVideoRead,
      videos({ hevcLevel: video({ Codec: 'hevc', Level: 153 }) }),
    ],
    ['anamorphic-video', isVideoRead, videos({ anamorphic: {} })],
    ['hdr-video', isVideoRead, videos({ hdr: video({ Codec: 'hevc', VideoRange: 'SDR' }) })],
    [
      'surround-videos',
      isVideoRead,
      videos({ ac3: video({}, { Codec: 'ac3', Channels: 2 }), truehdFirst: {} }),
    ],
    ['surround-videos', isVideoRead, videos({ eac3: {} })],
    ['surround-videos', isVideoRead, videos({ dts: {} })],
    [
      'multichannel-flac-video',
      isVideoRead,
      videos({ flac: video({}, { Codec: 'flac', Channels: 2 }) }),
    ],
    ['unsupported-surround-video', isVideoRead, videos({ truehd: {} })],
    [
      'truehd-default-video',
      isVideoRead,
      videos({
        truehdFirst: video(
          {},
          { Codec: 'truehd', Language: 'eng', IsDefault: true },
          { Codec: 'ac3', Language: 'fra' },
        ),
      }),
    ],
    ['favorite-kinds', (query) => query.includeItemTypes === 'Series', list([])],
    ['dolby-vision-mkv-video', isVideoRead, videos({ doviMkv: dolbyVision('mp4') })],
    [
      'dolby-vision-mkv-video',
      isVideoRead,
      videos({ doviMkv: dolbyVision('mkv', { VideoRangeType: 'DOVIInvalid' }) }),
    ],
    [
      'dolby-vision-mkv-video',
      isVideoRead,
      videos({ doviMkv: dolbyVision('mkv', { DvProfile: 7 }) }),
    ],
    [
      'dolby-vision-dvh1-video',
      isVideoRead,
      videos({ doviDvh1: dolbyVision('mp4', { CodecTag: 'hvc1' }) }),
    ],
    ['invalid-dolby-vision-video', isVideoRead, videos({ doviInvalid: dolbyVision('mp4') })],
    [
      'stream-link',
      isLinkRead,
      linkedVideo({ IsRemote: false, Protocol: 'Http', Path: 'http://link.invalid/' }),
    ],
    ['stream-link', isLinkRead, linkedVideo({ IsRemote: true, Protocol: 'File', Path: '/media' })],
  ])('reports %s missing when the server lacks it', async (name, matches, reply) => {
    await fixture(
      async ({ env }) => {
        const result = await cli(env);
        expect(result.code).toBe(1);
        expect(outcomes(result)).toMatchObject({ [name]: 'missing', movies: 'pass' });
      },
      ({ query }, send) => {
        if (!matches(query)) return false;
        send(reply);
        return true;
      },
    );
  });

  it('reports splash-screen missing when the server has it turned off', async () => {
    await fixture(
      async ({ env }) => {
        const result = await cli(env);
        expect(result.code).toBe(1);
        expect(outcomes(result)).toMatchObject({ 'splash-screen': 'missing', logout: 'pass' });
      },
      ({ path }, send) => {
        if (path !== '/Branding/Configuration') return false;
        send({ SplashscreenEnabled: false });
        return true;
      },
    );
  });

  const playbackInfo = ({ path }) => path.endsWith('/PlaybackInfo');
  const recordingsRead = ({ path }) => path === '/LiveTv/Recordings';
  const oneAlbumRead = ({ path }) => /\/Items\/(first|second)$/.test(path);
  it.each([
    ['stream-link', ({ path }) => path === LINK_PATH, Buffer.from('<html></html>')],
    [
      'channel-that-stops',
      playbackInfo,
      { MediaSources: [{ Path: 'http://tuner.invalid/channel' }] },
    ],
    ['artist-backdrop', oneAlbumRead, item('album')],
    ['artist-backdrop', oneAlbumRead, item('album', { ParentBackdropItemId: 'artist' })],
    ['finished-recording', recordingsRead, list([])],
    ['finished-recording', recordingsRead, list([item('recording', {})])],
  ])('reports %s missing when the reply does not hold it', async (name, matches, reply) => {
    await fixture(
      async ({ env }) => {
        const result = await cli(env);
        expect(result.code).toBe(1);
        expect(outcomes(result)).toMatchObject({ [name]: 'missing', logout: 'pass' });
      },
      (call, send) => {
        if (!matches(call)) return false;
        send(reply);
        return true;
      },
    );
  });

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
        if (!isFavoriteProbe(query) && query.includeItemTypes !== 'Series') return false;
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
