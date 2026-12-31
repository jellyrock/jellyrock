import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const REQUEST_TIMEOUT_MS = 10000;
const PROGRAM_SEARCH_LIMIT = 20;
const ROLE = 'rta-preflight';
const PICKER_ROLE = 'rta-preflight-picker';
const SCREENSHOT_ROLE = 'rta-preflight-screenshot';
// Jellyfin ends the older session when a second sign-in uses the same DeviceId
// (`sessionDeviceId()`), so two runs at once would sign each other out without an id each.
const RUN_ID = randomBytes(4).toString('hex');
const AUTH_REJECTED = Symbol('authentication rejected');
// The segment types with a setting of their own in settings/settings.json.
const SEGMENT_TYPES = ['Commercial', 'Intro', 'Outro', 'Preview', 'Recap', 'Unknown'];
const LIMITS =
  'Server readiness does not verify service-user media-file reads, populated Home retry rows, or Roku cases.';
const HELP = `Usage: npm run rta:preflight -- [--json | --help]\n${LIMITS}`;
const text = (value) => typeof value === 'string' && value.trim().length > 0;
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const count = (value) => Number.isSafeInteger(value) && value >= 0;
const positive = (value) => count(value) && value > 0;

function requireValid(condition) {
  if (!condition) throw new Error('invalid payload');
}

function itemList(data) {
  requireValid(
    Array.isArray(data?.Items) &&
      data.Items.every((item) => text(item?.Id)) &&
      count(data.TotalRecordCount) &&
      data.TotalRecordCount >= data.Items.length,
  );
  return data;
}

function readSource(path) {
  return readFileSync(new URL(`../source/${path}`, import.meta.url), 'utf8');
}

function hintsParams(query) {
  const hints = readSource('utils/searchHints.bs');
  const params = /function requestParams\b([\s\S]*?)end function/.exec(hints)?.[1] ?? '';
  const types = /const LIBRARY_TYPES = \[([\s\S]*?)\]/.exec(
    readSource('utils/searchOutcome.bs'),
  )?.[1];
  const extra = [...params.matchAll(/itemTypes\.push\("(\w+)"\)/g)].map((match) => match[1]);
  const limit = Number(
    /const HINTS_LIMIT = (\d+)/.exec(readSource('constants/searchLayout.bs'))?.[1],
  );
  const flags = Object.fromEntries(
    [...params.matchAll(/^\s*(include\w+): (true|false)/gm)].map(([, key, value]) => [key, value]),
  );
  requireValid(types && extra.length && positive(limit) && Object.keys(flags).length === 5);
  const libraryTypes = [...types.matchAll(/"(\w+)"/g)].map((match) => match[1]);
  requireValid(libraryTypes.length);
  return {
    limit,
    params: {
      ...flags,
      searchTerm: query,
      limit,
      includeItemTypes: [...libraryTypes, ...extra].join(','),
    },
  };
}

function trickplayTiles(metadata, seconds) {
  if (metadata === undefined || metadata === null) return [];
  requireValid(object(metadata));
  const firstSource = Object.keys(metadata)[0];
  if (firstSource === undefined) return [];
  const widths = metadata[firstSource];
  requireValid(text(firstSource) && object(widths));
  return Object.entries(widths).map(([width, info]) => {
    requireValid(
      /^[1-9]\d*$/.test(width) &&
        positive(Number(width)) &&
        positive(info?.Height) &&
        positive(info?.ThumbnailCount) &&
        positive(info?.TileWidth) &&
        positive(info?.TileHeight) &&
        positive(info?.Interval),
    );
    const thumbsPerTile = info.TileWidth * info.TileHeight;
    requireValid(positive(thumbsPerTile));
    const thumbnail = Math.min(
      Math.floor((seconds * 1000) / info.Interval),
      info.ThumbnailCount - 1,
    );
    return { width, index: Math.floor(thumbnail / thumbsPerTile) };
  });
}

/**
 * What a feature needs and both accounts must see: the tests drive one, and the store capture
 * signs in as the other. `FIXTURE_NEEDS` in tests/rta/lib/fixture-contract.js names these checks.
 *
 * @returns {Promise<object[] | undefined>} the account's libraries, `undefined` when unread
 */
async function checkContent({ check, get, list, userId, config, contract, jellyfin }) {
  const items = (params) => list('/Items', { userId, recursive: true, ...params });
  let views, movies, albums, playlists, firstChannel, hero;
  const inLibraries = async (collectionType, params) => {
    const found = [];
    for (const library of views.filter((view) => view.CollectionType === collectionType)) {
      found.push(...(await items({ parentId: library.Id, ...params })).Items);
    }
    return found;
  };
  const someMovie = (test) => {
    requireValid(movies);
    return movies.some(test);
  };
  const musicAlbums = async () => {
    requireValid(views);
    albums ??= await inLibraries('music', { includeItemTypes: 'MusicAlbum' });
    return albums;
  };
  const albumArtistIds = async () => {
    const ids = (await musicAlbums()).flatMap(({ AlbumArtists = [] }) =>
      AlbumArtists.map((artist) => artist.Id),
    );
    requireValid(ids.every(text));
    return ids;
  };
  const tracks = (movie, type) =>
    (movie.MediaStreams ?? []).filter((stream) => stream.Type === type);
  const languages = (movie, type) =>
    new Set(
      tracks(movie, type)
        .map((stream) => stream.Language)
        .filter((language) => text(language) && language !== 'und'),
    ).size;
  const someCollectionHolds = async (type) => {
    for (const { Id } of (await items({ includeItemTypes: 'BoxSet' })).Items) {
      const members = await list('/Items', {
        userId,
        parentId: Id,
        includeItemTypes: type,
        limit: 1,
      });
      if (members.Items.length > 0) return true;
    }
    return false;
  };

  await check('live-tv-view', async () => {
    const data = await list(`/Users/${encodeURIComponent(userId)}/Views`);
    requireValid(
      data.Items.every((item) => item.CollectionType === undefined || text(item.CollectionType)),
    );
    views = data.Items;
    return views.some((view) => view.CollectionType === 'livetv');
  });
  await check('guide-channels', async () => {
    const data = await list('/LiveTv/Channels', {
      userId,
      sortBy: 'SortName',
      sortOrder: 'Ascending',
      limit: contract.MIN_CHANNELS,
      enableTotalRecordCount: true,
    });
    firstChannel = data.Items[0] ?? null;
    return data.Items.length >= contract.MIN_CHANNELS;
  });
  await check('guide-airing-program', async () => {
    requireValid(firstChannel !== undefined);
    if (!firstChannel) return false;
    const data = await list('/LiveTv/Programs', {
      userId,
      channelIds: firstChannel.Id,
      isAiring: true,
      limit: 1,
      enableTotalRecordCount: true,
    });
    return data.Items.length > 0;
  });
  await check('guide-series', async () => {
    const data = await list('/LiveTv/Programs', { userId, isAiring: true, fields: 'Overview' });
    return data.Items.some(
      (program) =>
        program.IsSeries === true &&
        [program.EpisodeTitle, program.Overview, program.ImageTags?.Primary].every(text),
    );
  });
  await check('movies', async () => {
    requireValid(views);
    movies = await inLibraries('movies', {
      includeItemTypes: 'Movie',
      fields: 'Chapters,LocalTrailerCount,MediaStreams,SpecialFeatureCount',
    });
    return movies.length > 0;
  });
  await check('partly-watched-movie', () =>
    someMovie((movie) => positive(movie.UserData?.PlaybackPositionTicks)),
  );
  await check('movie-chapters', () => someMovie((movie) => movie.Chapters?.length > 1));
  await check('movie-wider-than-hd', () =>
    someMovie((movie) => tracks(movie, 'Video').some((stream) => stream.Width > 1920)),
  );
  await check('movie-subtitle-file', () =>
    someMovie((movie) =>
      tracks(movie, 'Subtitle').some((stream) => stream.IsExternal && stream.IsTextSubtitleStream),
    ),
  );
  await check('movie-subtitle-languages', () =>
    someMovie((movie) => languages(movie, 'Subtitle') > 1),
  );
  await check('movie-picture-subtitles', () =>
    someMovie((movie) =>
      tracks(movie, 'Subtitle').some((stream) => stream.IsTextSubtitleStream === false),
    ),
  );
  await check('several-audio-tracks', () =>
    someMovie((movie) => tracks(movie, 'Audio').length > 1),
  );
  await check('movie-audio-languages', () => someMovie((movie) => languages(movie, 'Audio') > 1));
  await check('original-language-set', () =>
    someMovie((movie) => text(movie.OriginalLanguage) && languages(movie, 'Audio') > 1),
  );
  // The word isCommentaryAudioStream() in source/utils/streamSelection.bs looks for.
  await check('commentary-track', () =>
    someMovie((movie) =>
      tracks(movie, 'Audio').some((stream) => /commentary/i.test(stream.Title ?? '')),
    ),
  );
  await check('local-trailer', () => someMovie((movie) => positive(movie.LocalTrailerCount)));
  await check('special-feature', () => someMovie((movie) => positive(movie.SpecialFeatureCount)));
  await check('several-parts', () => someMovie((movie) => movie.PartCount > 1));
  await check('movie-parental-rating', () => someMovie((movie) => text(movie.OfficialRating)));
  await check('movie-ratings', () =>
    someMovie((movie) => movie.CommunityRating > 0 && movie.CriticRating > 0),
  );
  await check('movie-title-logo', () => someMovie((movie) => text(movie.ImageTags?.Logo)));
  await check('person-facts', async () => {
    const people = await list('/Persons', {
      userId,
      fields: 'Overview',
      enableTotalRecordCount: true,
    });
    return people.Items.some((person) =>
      [person.Overview, person.PremiereDate, person.EndDate].every(text),
    );
  });
  await check('collections-library', () => {
    requireValid(views);
    return views.some((view) => view.CollectionType === 'boxsets');
  });
  await check('movie-collection', () => someCollectionHolds('Movie'));
  await check('show-collection', () => someCollectionHolds('Series'));
  await check('album-without-picture', async () => {
    return (await musicAlbums()).some((album) => !album.ImageTags?.Primary);
  });
  await check('album-with-several-songs', async () => {
    for (const album of (await musicAlbums()).filter((found) => found.ImageTags?.Primary)) {
      const songs = await items({ parentId: album.Id, includeItemTypes: 'Audio' });
      if (songs.Items.length >= contract.MIN_ALBUM_SONGS) return true;
    }
    return false;
  });
  // One album at a time: Jellyfin 12 leaves an artist's backdrop out of a list.
  await check('artist-backdrop', async () => {
    const taken = [];
    for (const { Id } of await musicAlbums()) {
      const album = await get(`/Users/${userId}/Items/${encodeURIComponent(Id)}`);
      requireValid(object(album));
      taken.push(Boolean(album.ParentBackdropItemId));
    }
    return taken.includes(true) && taken.includes(false);
  });
  await check('artist-with-two-albums', async () => {
    const ids = await albumArtistIds();
    return new Set(ids).size < ids.length;
  });
  // The app's own query for an artist's Appears On row (BuildArtistAppearsOnRequest).
  await check('artist-on-another-album', async () => {
    for (const contributingArtistIds of new Set(await albumArtistIds())) {
      const found = await items({
        contributingArtistIds,
        includeItemTypes: 'MusicAlbum',
        limit: 1,
      });
      if (found.Items.length > 0) return true;
    }
    return false;
  });
  await check('song-lyrics', async () => {
    requireValid(views);
    const songs = await inLibraries('music', { includeItemTypes: 'Audio' });
    return songs.some((song) => song.HasLyrics === true);
  });
  await check('music-videos', async () => {
    requireValid(views);
    return (await inLibraries('musicvideos', { includeItemTypes: 'MusicVideo' })).length > 0;
  });
  // The version picked for one episode carries to the next, so every episode needs a choice.
  await check('show-versions', async () => {
    requireValid(views);
    const shows = new Map();
    const episodes = await inLibraries('tvshows', {
      includeItemTypes: 'Episode',
      fields: 'MediaSourceCount',
    });
    for (const { SeriesId, MediaSourceCount } of episodes) {
      requireValid(text(SeriesId));
      shows.set(SeriesId, [...(shows.get(SeriesId) ?? []), MediaSourceCount]);
    }
    return [...shows.values()].some(
      (counts) => counts.length > 1 && counts.every((versions) => versions > 1),
    );
  });
  await check('episode-rating', async () => {
    requireValid(views);
    const episodes = await inLibraries('tvshows', { includeItemTypes: 'Episode' });
    return episodes.some((episode) => episode.CommunityRating > 0);
  });
  const showPeople = async (type) => {
    requireValid(views);
    const shows = await inLibraries('tvshows', { includeItemTypes: 'Series', fields: 'People' });
    return shows.flatMap(({ People = [] }) => People).filter((person) => person.Type === type);
  };
  await check('show-creator', async () => (await showPeople('Creator')).length > 0);
  await check('person-in-show-and-episode', async () => {
    for (const { Id } of await showPeople('Actor')) {
      requireValid(text(Id));
      const found = await items({ personIds: Id, includeItemTypes: 'Episode', limit: 1 });
      if (found.Items.length > 0) return true;
    }
    return false;
  });
  await check('marked-segments', async () => {
    requireValid(views);
    for (const { Id } of await inLibraries('tvshows', { includeItemTypes: 'Episode' })) {
      const segments = await list(`/MediaSegments/${encodeURIComponent(Id)}`);
      const types = segments.Items.map((segment) => segment.Type);
      if (SEGMENT_TYPES.every((type) => types.includes(type))) return true;
    }
    return false;
  });
  await check('playlist', async () => {
    const found = [];
    for (const { Id } of (await items({ includeItemTypes: 'Playlist' })).Items) {
      found.push((await list('/Items', { userId, parentId: Id })).Items);
    }
    playlists = found;
    return playlists.some((entries) => entries.length > 0);
  });
  await check('playlist-songs-and-videos', () => {
    requireValid(playlists);
    return playlists.some((entries) =>
      ['Audio', 'Video'].every((kind) => entries.some((entry) => entry.MediaType === kind)),
    );
  });
  await check('photo-album', async () => {
    requireValid(views);
    for (const { Id } of await inLibraries('homevideos', { includeItemTypes: 'PhotoAlbum' })) {
      const photos = await items({ parentId: Id, includeItemTypes: 'Photo', limit: 2 });
      if (photos.Items.length > 1) return true;
    }
    return false;
  });
  await check('photo-camera-details', async () => {
    requireValid(views);
    const photos = await inLibraries('homevideos', { includeItemTypes: 'Photo' });
    return photos.some((photo) => text(photo.CameraMake) && text(photo.CameraModel));
  });
  await check('home-video-folder', async () => {
    requireValid(views);
    for (const { Id } of await inLibraries('homevideos', { includeItemTypes: 'Folder' })) {
      const videos = await items({ parentId: Id, includeItemTypes: 'Video', limit: 1 });
      if (videos.Items.length > 0) return true;
    }
    return false;
  });
  await check('favorite-kinds', async () => {
    requireValid(views);
    for (const { collectionType, type } of jellyfin.FAVORITES_FIXTURE_PICKS) {
      const found = await inLibraries(collectionType, { includeItemTypes: type, limit: 1 });
      if (found.length === 0) return false;
    }
    return jellyfin.FAVORITES_FIXTURE_PICKS.length > 1;
  });
  await check('hero-movie', async () => {
    requireValid(views);
    hero = null;
    const library = views.find((view) => view.CollectionType === 'movies');
    if (!library) return false;
    const data = await items({
      parentId: library.Id,
      includeItemTypes: 'Movie',
      sortBy: 'SortName',
      sortOrder: 'Ascending',
      fields: 'Trickplay,MediaSources',
    });
    requireValid(data.Items.every((item) => text(item.Name)));
    hero = data.Items.find((item) => item.Name === config.heroMovie) ?? null;
    return Boolean(hero);
  });
  await check('hero-backdrop', async () => {
    requireValid(hero !== undefined);
    if (!hero || hero.BackdropImageTags == null) return false;
    requireValid(Array.isArray(hero.BackdropImageTags) && hero.BackdropImageTags.every(text));
    if (!hero.BackdropImageTags.length) return false;
    const bytes = await get(
      `/Items/${encodeURIComponent(hero.Id)}/Images/Backdrop/0`,
      {},
      {
        format: 'bytes',
        allow404: true,
      },
    );
    if (bytes === null) return false;
    requireValid(bytes.length > 0);
    return true;
  });
  await check('hero-seek', () => {
    requireValid(hero !== undefined);
    if (!hero || hero.RunTimeTicks == null) return false;
    requireValid(count(hero.RunTimeTicks));
    return config.seekSeconds * 1e7 < hero.RunTimeTicks;
  });
  await check('hero-trickplay', async () => {
    requireValid(hero !== undefined);
    if (!hero || hero.RunTimeTicks == null) return false;
    requireValid(count(hero.RunTimeTicks));
    const tiles = trickplayTiles(hero.Trickplay, config.seekSeconds);
    if (!tiles.length || config.seekSeconds * 1e7 >= hero.RunTimeTicks) return false;
    let complete = true;
    for (const { width, index } of tiles) {
      const bytes = await get(
        `/Videos/${encodeURIComponent(hero.Id)}/Trickplay/${width}/${index}.jpg`,
        undefined,
        { format: 'bytes', allow404: true },
      );
      if (bytes === null) complete = false;
      else requireValid(isJpeg(bytes));
    }
    return complete;
  });
  await check('hero-video-sources', () => {
    requireValid(hero !== undefined);
    if (!hero || hero.MediaSources == null) return false;
    requireValid(Array.isArray(hero.MediaSources));
    return hero.MediaSources.length >= 2;
  });
  await check('subtitle-provider', async () => {
    const info = await get('/System/Info/Public');
    const user = await get(`/Users/${encodeURIComponent(userId)}`);
    const options = await get('/Libraries/AvailableOptions');
    requireValid(
      text(info?.Version) && object(user?.Policy) && Array.isArray(options?.SubtitleFetchers),
    );
    return jellyfin.subtitleSearchOffered({
      version: info.Version,
      policy: user.Policy,
      subtitleFetchers: options.SubtitleFetchers,
    });
  });
  await check('recording-management', async () => {
    const user = await get(`/Users/${encodeURIComponent(userId)}`);
    requireValid(object(user?.Policy));
    return user.Policy.EnableLiveTvManagement === true;
  });
  await check('fallback-font', async () => {
    const encoding = await get('/System/Configuration/encoding');
    const fonts = await get('/FallbackFont/Fonts');
    requireValid(object(encoding) && Array.isArray(fonts));
    return encoding.EnableFallbackFont === true && fonts.length > 0;
  });
  return views;
}

function isJpeg(bytes) {
  return (
    bytes.length > 4 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes.at(-2) === 0xff &&
    bytes.at(-1) === 0xd9
  );
}

function requestFrom(base, timeoutMs) {
  return async (
    path,
    { params, headers, method, body, format = 'json', allow404, allowAuthRejection } = {},
  ) => {
    const url = new URL(`${base}${path}`);
    url.search = new URLSearchParams(params);
    const response = await fetch(url, {
      headers,
      method,
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (allow404 && response.status === 404) return null;
      if (allowAuthRejection && [401, 403].includes(response.status)) return AUTH_REJECTED;
      throw new Error('unsuccessful request');
    }
    if (format === 'json') return response.json();
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (format === 'logout') return response.status === 204;
    return bytes;
  };
}

async function inspectFixture(timeoutMs) {
  const rows = [];
  async function check(name, inspect) {
    const report = (status, reason) =>
      rows.push({ check: name, status, ...(reason && { reason }) });
    try {
      const result = await inspect();
      if (typeof result === 'string') report('missing', result);
      else report(result ? 'pass' : 'missing');
      return Boolean(result) && typeof result !== 'string';
    } catch {
      report('error');
      return false;
    }
  }

  let config, server, screenshotUser, contract, programsQuery, hints, request, jellyfin;
  if (
    !(await check('configuration', async () => {
      const { RTA_CONFIG, ServerSettingError, isPrivateServer } =
        await import('../tests/rta/config.js');
      config = RTA_CONFIG;
      try {
        server = config.server;
      } catch (error) {
        // The reason alone, a fixed word: main() prints its message, which names no value.
        if (error instanceof ServerSettingError) return error.reason;
        throw error;
      }
      // Its password never goes to the public demo.
      screenshotUser = isPrivateServer(server) ? config.screenshotUser : null;
      contract = await import('../tests/rta/lib/fixture-contract.js');
      jellyfin = await import('../tests/rta/lib/jellyfin.js');
      const url = new URL(server.url);
      requireValid(
        ['http:', 'https:'].includes(url.protocol) &&
          !url.username &&
          !url.password &&
          !url.search &&
          !url.hash &&
          text(server.username) &&
          text(config.heroMovie) &&
          text(config.sparseHintsQuery) &&
          Number.isSafeInteger(Math.round(config.seekSeconds * 1e7)) &&
          config.seekSeconds >= 0,
      );
      const seekOverride = process.env.RTA_SEEK_SECONDS?.trim();
      requireValid(
        !seekOverride || (Number.isFinite(Number(seekOverride)) && Number(seekOverride) >= 0),
      );
      programsQuery = contract.resolveProgramsQuery();
      requireValid(text(programsQuery));
      hints = hintsParams(config.sparseHintsQuery);
      request = requestFrom(url.href.replace(/\/+$/, ''), timeoutMs);
      return true;
    }))
  )
    return rows;

  let publicUsers;
  await check('public-users', async () => {
    const data = await request('/Users/Public');
    requireValid(Array.isArray(data) && data.every((user) => text(user?.Id) && text(user.Name)));
    publicUsers = data;
    return data.length > 0;
  });
  const session = {};
  async function signIn(target, username, password, role, allowAuthRejection = false) {
    const data = await request('/Users/AuthenticateByName', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `MediaBrowser Client="JellyRock-${role}", Device="${role}", DeviceId="${jellyfin.sessionDeviceId(role)}-${RUN_ID}", Version="1.0.0"`,
      },
      body: JSON.stringify({ Username: username, Pw: password }),
      allowAuthRejection,
    });
    if (data === AUTH_REJECTED) return false;
    requireValid(text(data?.AccessToken) && !/[\r\n"]/.test(data.AccessToken));
    target.token = data.AccessToken;
    requireValid(text(data.User?.Id));
    target.userId = data.User.Id;
    return true;
  }
  async function logout(token) {
    requireValid(
      await request('/Sessions/Logout', {
        headers: jellyfin.tokenHeader(token),
        method: 'POST',
        format: 'logout',
      }),
    );
    return true;
  }
  const getAs = (account) => (path, params, options) =>
    request(path, { params, headers: jellyfin.tokenHeader(account.token), ...options });
  const listAs = (account) => async (path, params) => itemList(await getAs(account)(path, params));
  const get = getAs(session);
  const list = listAs(session);
  const contentAs = (account, checkAs) =>
    checkContent({
      check: checkAs,
      get: getAs(account),
      list: listAs(account),
      userId: account.userId,
      config,
      contract,
      jellyfin,
    });
  const items = (params) =>
    list('/Items', {
      userId: session.userId,
      recursive: true,
      enableTotalRecordCount: true,
      ...params,
    });
  let views, audio;
  const view = (type) => views.find((item) => item.CollectionType === type);
  const movies = (params) =>
    items({ parentId: view('movies').Id, includeItemTypes: 'Movie', ...params });

  try {
    const { username, password } = server;
    const signedIn = await check('sign-in', () => signIn(session, username, password, ROLE));
    await check('passwordless-visible-user', async () => {
      requireValid(publicUsers);
      const mainUser = publicUsers.find((user) => user.Name === username);
      if (mainUser && password === '' && signedIn) {
        requireValid(session.userId === mainUser.Id);
        return true;
      }
      const picker = publicUsers.find((user) => user.Name === process.env.RTA_PICKER_USER);
      if (!picker) return 'named-picker-not-visible';
      if (picker.Name === username || picker.Id === mainUser?.Id || picker.Id === session.userId)
        return 'named-picker-must-be-distinct';

      const pickerSession = {};
      try {
        if (!(await signIn(pickerSession, picker.Name, '', PICKER_ROLE, true))) {
          return 'blank-password-rejected';
        }
        requireValid(pickerSession.userId === picker.Id);
        return true;
      } finally {
        if (pickerSession.token) await logout(pickerSession.token);
      }
    });
    if (!signedIn) return rows;

    views = await contentAs(session, check);
    await check('program-search', async () => {
      const params = { includeItemTypes: 'LiveTvProgram' };
      const all = await items({ ...params, limit: 1 });
      const matches = await items({
        ...params,
        searchTerm: programsQuery,
        limit: PROGRAM_SEARCH_LIMIT,
      });
      const query = programsQuery.toLowerCase();
      requireValid(
        matches.TotalRecordCount <= all.TotalRecordCount &&
          matches.Items.length <= PROGRAM_SEARCH_LIMIT &&
          matches.Items.every((item) => text(item.Name) && item.Name.toLowerCase().includes(query)),
      );
      return matches.Items.length > 0 && all.TotalRecordCount > matches.TotalRecordCount;
    });
    await check('home-favorites', async () => {
      requireValid(views);
      const types = contract.readFavoriteTypes();
      for (const pick of jellyfin.FAVORITES_FIXTURE_PICKS) {
        const library = view(pick.collectionType);
        if (!types.includes(pick.type) || !library) continue;
        const data = await items({
          parentId: library.Id,
          includeItemTypes: pick.type,
          limit: 1,
        });
        requireValid(data.Items.every((item) => text(item.Type)));
        if (data.Items.some((item) => item.Type === pick.type)) return true;
      }
      return false;
    });
    await check('movies-paging', async () => {
      requireValid(views);
      if (!view('movies')) return false;
      return (await movies({ limit: 0 })).TotalRecordCount > 2 * contract.PAGE_SIZE;
    });
    await check('music-library', async () => {
      requireValid(views);
      const music = view('music');
      if (!music) return false;
      const audio = await items({ parentId: music.Id, includeItemTypes: 'Audio', limit: 1 });
      const albums = await items({ parentId: music.Id, includeItemTypes: 'MusicAlbum', limit: 1 });
      return audio.Items.length > 0 && albums.Items.length > 0;
    });
    await check('bitrate-cap-movie', async () => {
      requireValid(views);
      if (!view('movies')) return false;
      const data = await movies({ fields: 'MediaSources' });
      requireValid(Array.isArray(data.Items));
      return jellyfin.selectBitrateCapMovie(data.Items) !== null;
    });
    // Videos the screenshot user cannot see: no picture shows how a video is played.
    let videos;
    const someVideo = async (test) => {
      videos ??= (await items({ includeItemTypes: 'Video', fields: 'MediaStreams' })).Items.map(
        ({ Container, MediaStreams = [] }) => ({
          container: Container,
          picture: MediaStreams.find((stream) => stream.Type === 'Video') ?? {},
          audio: MediaStreams.filter((stream) => stream.Type === 'Audio'),
        }),
      );
      return videos.some(test);
    };
    const surround = (codec) => (stream) => stream.Codec === codec && stream.Channels > 2;
    await check('mpeg-2-video', () => someVideo(({ picture }) => picture.Codec === 'mpeg2video'));
    await check('mpeg-4-video', () => someVideo(({ picture }) => picture.Codec === 'mpeg4'));
    // Above H.264 level 4.2 and HEVC level 5.1, which the server reports as 42 and 153.
    await check('above-supported-level-videos', async () => {
      const h264 = await someVideo(({ picture }) => picture.Codec === 'h264' && picture.Level > 42);
      return h264 && someVideo(({ picture }) => picture.Codec === 'hevc' && picture.Level > 153);
    });
    await check('anamorphic-video', () =>
      someVideo(({ picture }) => picture.IsAnamorphic === true),
    );
    await check('hdr-video', () => someVideo(({ picture }) => picture.VideoRange === 'HDR'));
    // Profile 8.1, which a Roku plays as Dolby Vision once the server repackages it.
    const dolbyVision = ({ VideoRangeType, DvProfile }) =>
      VideoRangeType === 'DOVIWithHDR10' && DvProfile === 8;
    await check('dolby-vision-mkv-video', () =>
      someVideo(({ container, picture }) => container === 'mkv' && dolbyVision(picture)),
    );
    await check('dolby-vision-dvh1-video', () =>
      someVideo(({ picture }) => picture.CodecTag === 'dvh1' && dolbyVision(picture)),
    );
    await check('invalid-dolby-vision-video', () =>
      someVideo(({ picture }) => picture.VideoRangeType === 'DOVIInvalid'),
    );
    await check('surround-videos', async () => {
      for (const codec of ['ac3', 'eac3', 'dts']) {
        if (!(await someVideo(({ audio }) => audio.some(surround(codec))))) return false;
      }
      return true;
    });
    await check('multichannel-flac-video', () =>
      someVideo(({ audio }) => audio.some(surround('flac'))),
    );
    // Alone: with a second track, the app could pick one the Roku plays.
    await check('unsupported-surround-video', () =>
      someVideo(({ audio }) => audio.length === 1 && surround('truehd')(audio[0])),
    );
    await check('truehd-default-video', () =>
      someVideo(({ audio }) => {
        const first = audio.find((stream) => stream.IsDefault);
        return (
          first?.Codec === 'truehd' &&
          text(first.Language) &&
          audio.some((stream) => stream.Codec === 'ac3' && stream.Language === first.Language)
        );
      }),
    );
    // The link's own server must answer too: the app plays the link from there.
    await check('stream-link', async () => {
      const linked = await items({ includeItemTypes: 'Video', fields: 'MediaSources' });
      const sources = linked.Items.flatMap(({ MediaSources = [] }) => MediaSources);
      const link = sources.find((source) => source.IsRemote && source.Protocol === 'Http');
      if (!link) return false;
      const { origin, pathname } = new URL(link.Path);
      const playlist = await requestFrom(origin, timeoutMs)(pathname, { format: 'bytes' });
      return new TextDecoder().decode(playlist).startsWith('#EXTM3U');
    });
    await check('channel-that-stops', async () => {
      const channels = await list('/LiveTv/Channels', {
        userId: session.userId,
        enableTotalRecordCount: true,
      });
      for (const { Id } of channels.Items) {
        const info = await get(`/Items/${encodeURIComponent(Id)}/PlaybackInfo`, {
          userId: session.userId,
        });
        requireValid(Array.isArray(info?.MediaSources));
        if (contract.channelStops(info)) return true;
      }
      return false;
    });
    await check('finished-recording', async () => {
      const recordings = await list('/LiveTv/Recordings', {
        userId: session.userId,
        isInProgress: false,
        enableTotalRecordCount: true,
      });
      return recordings.Items.some((recording) => positive(recording.RunTimeTicks));
    });
    const tracks = async () => {
      if (audio) return audio;
      const data = await items({ includeItemTypes: 'Audio', fields: 'MediaSources' });
      requireValid(data.Items.every((item) => text(item.Name)));
      audio = data.Items;
      return audio;
    };
    const hasTrack = (item, container) => {
      if (!item) return false;
      requireValid(item.MediaSources == null || Array.isArray(item.MediaSources));
      if (item.RunTimeTicks != null) requireValid(count(item.RunTimeTicks));
      const source = item.MediaSources?.[0];
      if (!source) return false;
      requireValid(text(source.Id) && text(source.Container));
      return source.Container === container && positive(item.RunTimeTicks);
    };
    const seekTrack = async (container, title) => {
      const all = await tracks();
      let track;
      try {
        track = jellyfin.selectSeekTrack(all, container, title);
      } catch {
        return false;
      }
      return hasTrack(track, container);
    };
    await check('audio-seek-flac', () => seekTrack('flac', config.audioFlacTrack));
    await check('audio-seek-mp3', () => seekTrack('mp3', config.audioMp3Track));
    await check('sparse-search-hints', async () => {
      const data = await get('/Search/Hints', { userId: session.userId, ...hints.params });
      requireValid(
        Array.isArray(data?.SearchHints) &&
          data.SearchHints.every(
            (hint) => object(hint) && (hint.Name == null || typeof hint.Name === 'string'),
          ),
      );
      const usable = Math.min(
        hints.limit,
        data.SearchHints.filter((hint) => text(hint.Name)).length,
      );
      return usable >= 1 && usable <= 5;
    });
    await check('splash-screen', async () => {
      const branding = await get('/Branding/Configuration');
      requireValid(object(branding));
      return branding.SplashscreenEnabled === true;
    });
  } finally {
    if (session.token) await check('logout', () => logout(session.token));
  }
  if (screenshotUser) {
    const account = {};
    const checkScreenshot = (name, inspect) => check(`screenshot-${name}`, inspect);
    try {
      const { username, password } = screenshotUser;
      if (
        await checkScreenshot('sign-in', () =>
          signIn(account, username, password, SCREENSHOT_ROLE, true),
        )
      ) {
        await contentAs(account, checkScreenshot);
      }
    } finally {
      if (account.token) await checkScreenshot('logout', () => logout(account.token));
    }
  }
  return rows;
}

export async function main(args = process.argv.slice(2), { timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  if (args.length === 1 && args[0] === '--help') {
    console.log(HELP);
    return 0;
  }
  const json = args.length === 1 && args[0] === '--json';
  if (args.length && !json) {
    console.log('Invalid arguments. Use --help for usage.');
    return 1;
  }
  let rows;
  try {
    rows = await inspectFixture(timeoutMs);
  } catch {
    rows = [{ check: 'preflight', status: 'error' }];
  }
  if (json) console.log(JSON.stringify({ checks: rows, limits: LIMITS }));
  else {
    for (const row of rows)
      console.log(`${row.status} ${row.check}${row.reason ? ` (${row.reason})` : ''}`);
    const setting = rows.find(({ check }) => check === 'configuration')?.reason;
    if (setting) {
      const { SERVER_SETTING_MESSAGES } = await import('../tests/rta/config.js');
      if (Object.hasOwn(SERVER_SETTING_MESSAGES, setting)) {
        console.log(SERVER_SETTING_MESSAGES[setting]);
      }
    }
    console.log(LIMITS);
  }
  return rows.every(({ status }) => status === 'pass') ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
