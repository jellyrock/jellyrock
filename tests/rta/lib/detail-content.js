/**
 * What the item details screens ask the server: which film or show to open, chosen by what it has,
 * and what each details row and track menu must then list. A screen names a need (`'chapters'`) and
 * never a title. The nav and the screen's `requires` gate choose the film through the same call,
 * so they cannot disagree about which one a screen shows.
 */
import { getJson, listedIds, secondsToTicks, TICKS_PER_SECOND, tokenHeader } from './jellyfin.js';
import { JUST_ENDED_MS } from './live-tv.js';

const get = ({ serverUrl, token }, path) => getJson(`${serverUrl}${path}`, tokenHeader(token));

const tracks = (film, type) => (film.MediaStreams ?? []).filter((s) => s.Type === type).length;
/** The audio tracks that have a name of their own, as `{ id, name }`, `id` what a menu row carries. */
const audioNames = ({ MediaStreams = [] }) =>
  MediaStreams.filter((s) => s.Type === 'Audio' && s.Title?.trim()).map((s) => ({
    id: String(s.Index),
    name: s.Title.trim(),
  }));
const several = (count) => (count > 1 ? count : 0);

/** One cast photo outweighs a cast list of any length, so names decide only between equals. */
const PHOTO_WEIGHT = 10000;
const castAmount = (people = []) =>
  people.filter((person) => person.PrimaryImageTag).length * PHOTO_WEIGHT + people.length;

/** The widest picture the app asks for on a 1080p TV, so a wider one is converted there. */
const HD_WIDTH = 1920;
const videoWidth = ({ MediaStreams = [] }) =>
  Math.max(0, ...MediaStreams.filter((s) => s.Type === 'Video').map((s) => s.Width ?? 0));

/** What each need asks the server for, and how much of it a title has: 0 is none. */
const NEEDS = Object.freeze({
  overview: { fields: 'Overview', amount: (film) => film.Overview?.length ?? 0 },
  versions: { fields: 'MediaSources', amount: (film) => several(film.MediaSources?.length) },
  namedAudioTracks: {
    fields: 'MediaStreams',
    amount: (film) => (audioNames(film).length ? several(tracks(film, 'Audio')) : 0),
  },
  subtitles: { fields: 'MediaStreams', amount: (film) => several(tracks(film, 'Subtitle')) },
  chapters: { fields: 'Chapters', amount: (film) => several(film.Chapters?.length) },
  widerThanHd: {
    fields: 'MediaStreams',
    amount: (film) => (videoWidth(film) > HD_WIDTH ? videoWidth(film) : 0),
  },
  parts: { fields: 'PartCount', amount: (film) => several(film.PartCount) },
  cast: { fields: 'People', amount: (film) => castAmount(film.People) },
  trailer: { fields: 'LocalTrailerCount', amount: (film) => film.LocalTrailerCount ?? 0 },
  specialFeatures: {
    fields: 'SpecialFeatureCount',
    amount: (film) => film.SpecialFeatureCount ?? 0,
  },
  // Both are in every answer, so neither needs a field of its own
  rating: { fields: '', amount: (film) => (film.OfficialRating ? 1 : 0) },
  logo: { fields: '', amount: (film) => (film.ImageTags?.Logo ? 1 : 0) },
  seasons: { fields: 'ChildCount', amount: (show) => show.ChildCount ?? 0 },
});

/** The index of the film with the most of what `need` names, the first on a tie, or -1. */
export function filmIndexWith(films, need) {
  const amounts = films.map(NEEDS[need].amount);
  const most = Math.max(0, ...amounts);
  return most > 0 ? amounts.indexOf(most) : -1;
}

/** The titles of `type` in a library, in the order of its grid, with the fields `need` reads. */
const titlesFor = async (session, libraryId, type, need) =>
  (
    await get(
      session,
      `/Items?userId=${session.userId}&parentId=${libraryId}&includeItemTypes=${type}` +
        `&recursive=true&sortBy=SortName&fields=${NEEDS[need].fields}`,
    )
  ).Items;

/**
 * The film of a movies library with the most of what `need` names: `{ index, id, film }`, with
 * `index` its tile in the Movies grid, or `null` when the server answered and none has any.
 * Throws on a failed request.
 */
export async function filmWith(session, moviesLibraryId, need) {
  const Items = await titlesFor(session, moviesLibraryId, 'Movie', need);
  const index = filmIndexWith(Items, need);
  return index < 0 ? null : { index, id: Items[index].Id, film: Items[index] };
}

/**
 * The id of the show of a TV library with the most seasons, the first on a tie, or `undefined`
 * when the server answered and counts none. Throws on a failed request.
 */
export async function showWithMostSeasons(session, showsLibraryId) {
  const shows = await titlesFor(session, showsLibraryId, 'Series', 'seasons');
  return shows[filmIndexWith(shows, 'seasons')]?.Id;
}

/**
 * Of `episodes` in the order they play, the one with the widest picture that another of its show
 * follows, as `{ id, nextId, runTimeSeconds }`, or `null`. The first wins a tie.
 */
export function widestWithNext(episodes) {
  const followed = episodes.slice(0, -1).flatMap((episode, i) => {
    const next = episodes[i + 1];
    return next.SeriesId === episode.SeriesId && episode.RunTimeTicks > 0
      ? [{ episode, next }]
      : [];
  });
  const widest = Math.max(0, ...followed.map(({ episode }) => videoWidth(episode)));
  const found = followed.find(({ episode }) => videoWidth(episode) === widest);
  if (!found) return null;
  return {
    id: found.episode.Id,
    nextId: found.next.Id,
    runTimeSeconds: Math.floor(found.episode.RunTimeTicks / TICKS_PER_SECOND),
  };
}

/** The episode a picture of the player near its end shows (`widestWithNext`). */
export async function episodeWithNext(session) {
  const { Items } = await get(
    session,
    `/Items?userId=${session.userId}&includeItemTypes=Episode&recursive=true` +
      '&sortBy=SeriesSortName,ParentIndexNumber,IndexNumber&fields=MediaStreams',
  );
  return widestWithNext(Items);
}

/** Whether the server has a trailer of its own for the film `id`. Throws on a failed request. */
export async function hasTrailer(session, id) {
  const { Items } = await get(
    session,
    `/Items?userId=${session.userId}&ids=${id}&fields=${NEEDS.trailer.fields}`,
  );
  return Items.some((film) => NEEDS.trailer.amount(film) > 0);
}

/** The first film of a movies library that is in a collection: `{ index, id }`, or `null`. */
export async function filmInCollection(session, moviesLibraryId) {
  const { Items } = await get(
    session,
    `/Items?userId=${session.userId}&includeItemTypes=BoxSet&recursive=true`,
  );
  const members = new Set();
  for (const { Id } of Items) for (const id of await listedIds(session, Id)) members.add(id);
  const films = await listedIds(session, moviesLibraryId, { type: 'Movie' });
  const index = films.findIndex((id) => members.has(id));
  return index < 0 ? null : { index, id: films[index] };
}

/** One item as its details page loads it. */
const itemOf = (session, id) => get(session, `/Users/${session.userId}/Items/${id}`);

/** The overview of an item. */
export const overviewOf = async (session, id) => (await itemOf(session, id)).Overview;

const ids = (items) => items.map((item) => item.Id);

/** The most tiles the app asks for in a More Like This row: `limit` in `buildRowRequest()`. */
export const SIMILAR_LIMIT = 16;

/** The most programs a channel's row asks for: `Limit` in `buildRowRequest()`. */
export const CHANNEL_PROGRAMS_LIMIT = 20;

/** The ids of the TV programs Search finds for `query`. */
export const programsFound = async (session, query) =>
  ids(
    (
      await get(
        session,
        `/Items?userId=${session.userId}&recursive=true&includeItemTypes=LiveTvProgram` +
          `&searchTerm=${encodeURIComponent(query)}`,
      )
    ).Items,
  );

/**
 * What the server lists for each details row of the item `id`: the ids its tiles carry, or for
 * chapters, whose tiles all carry the film's own id, where each one starts.
 */
export const ROW_LISTS = Object.freeze({
  seasons: async (session, id) =>
    ids((await get(session, `/Shows/${id}/Seasons?userId=${session.userId}`)).Items),
  episodes: async (session, id) => {
    const { SeriesId } = await itemOf(session, id);
    const query = `userId=${session.userId}&seasonId=${id}`;
    return ids((await get(session, `/Shows/${SeriesId}/Episodes?${query}`)).Items);
  },
  chapters: async (session, id) =>
    (await itemOf(session, id)).Chapters.map((chapter) => String(chapter.StartPositionTicks)),
  parts: async (session, id) =>
    ids((await get(session, `/Videos/${id}/AdditionalParts?userId=${session.userId}`)).Items),
  cast: async (session, id) => ids((await itemOf(session, id)).People),
  specialFeatures: async (session, id) =>
    ids(await get(session, `/Items/${id}/SpecialFeatures?userId=${session.userId}`)),
  collections: async (session, id) =>
    ids((await get(session, `/Items/${id}/Collections?userId=${session.userId}`)).Items),
  // Without the app's limit, so `listingProblem()` can tell a full row from one that lost a tile.
  similar: async (session, id) =>
    ids((await get(session, `/Items/${id}/Similar?userId=${session.userId}&limit=1000`)).Items),
  collectionItems: (session, id) => listedIds(session, id),
  // Without the app's limit, for the reason `similar` has none. The row leaves out what has ended.
  channelPrograms: async (session, channelId) => {
    const since = new Date(Date.now() - JUST_ENDED_MS).toISOString();
    const query = `userId=${session.userId}&channelIds=${channelId}&minEndDate=${since}`;
    return ids((await get(session, `/LiveTv/Programs?${query}`)).Items);
  },
});

/** The row that turns subtitles off, first in the Subtitles menu. */
const SUBTITLES_OFF = '-1';

/**
 * What each track menu of the item `id` must list, as the ids its rows carry: every version, or
 * the tracks of the version `sourceId`.
 */
export const TRACK_LISTS = Object.freeze({
  videoDropdown: async (session, id) => ids((await itemOf(session, id)).MediaSources),
  audioDropdown: (session, id, sourceId) => trackIndexes(session, id, sourceId, 'Audio'),
  subtitleDropdown: async (session, id, sourceId) => [
    SUBTITLES_OFF,
    ...(await trackIndexes(session, id, sourceId, 'Subtitle')),
  ],
});

const sourceOf = async (session, id, sourceId) =>
  (await itemOf(session, id)).MediaSources.find((s) => s.Id === sourceId);

async function trackIndexes(session, id, sourceId, type) {
  const { MediaStreams } = await sourceOf(session, id, sourceId);
  return MediaStreams.filter((s) => s.Type === type).map((s) => String(s.Index));
}

/** The audio tracks of the version `sourceId` that have a name of their own: `[{ id, name }]`. */
export const namedAudioTracks = async (session, id, sourceId) =>
  audioNames(await sourceOf(session, id, sourceId));

const streamsOf = (film, { mediaSourceId }, type) =>
  film.MediaSources.find((s) => s.Id === mediaSourceId).MediaStreams.filter((s) => s.Type === type);

/** The subtitle list's first row, which turns them off: locale/custom/en_US.json LabelNone. */
const NO_SUBTITLES = 'None';

/**
 * What each list of the player must show for `film`, as the server has it, while the player reads
 * `playing` (its `position`, `mediaSourceId`, `audioIndex` and `selectedSubtitle`): a text each
 * row must hold, and the text of the row in use. The app words a track's row itself, so a track
 * is known by its own name, or for subtitles by its format.
 */
const PLAYER_LISTS = Object.freeze({
  chapters: (film, { position }) => ({
    texts: film.Chapters.map((c) => c.Name),
    inUse: film.Chapters.findLast((c) => c.StartPositionTicks <= secondsToTicks(position))?.Name,
  }),
  versions: (film, { mediaSourceId }) => ({
    texts: film.MediaSources.map((s) => s.Name),
    inUse: film.MediaSources.find((s) => s.Id === mediaSourceId)?.Name,
  }),
  audio: (film, playing) => {
    const audio = streamsOf(film, playing, 'Audio');
    const name = (s) => s.Title?.trim() ?? '';
    return {
      texts: audio.map(name),
      inUse: name(audio.find((s) => s.Index === playing.audioIndex)),
    };
  },
  subtitles: (film, playing) => {
    const subtitles = streamsOf(film, playing, 'Subtitle');
    const format = (s) => s?.Codec.toUpperCase() ?? NO_SUBTITLES;
    const selected = subtitles.find((s) => s.Index === playing.selectedSubtitle);
    return { texts: [NO_SUBTITLES, ...subtitles.map(format)], inUse: format(selected) };
  },
});

/** The `texts` no row holds, with each row used for one text at most. */
export function missingTexts(rows, texts) {
  const left = [...rows];
  // The longest first, so a track with no name never takes the row of one that has.
  return [...texts]
    .sort((a, b) => b.length - a.length)
    .filter((text) => {
      const at = left.findIndex((row) => row?.includes(text));
      if (at >= 0) left.splice(at, 1);
      return at < 0;
    });
}

/**
 * What is wrong with the player's list `kind` over the item `id`, or `null`: `rows` is its rows as
 * `{ title, isSelected }`, `focused` the row with the focus, and `playing` what the player reads.
 */
export async function playerListProblem(session, kind, { id, rows, focused, playing }) {
  const { texts, inUse } = PLAYER_LISTS[kind](await itemOf(session, id), playing);
  const titles = rows.map((row) => row.title);
  const checked = rows.flatMap((row, i) => (row.isSelected ? [i] : []));
  const ok =
    rows.length > 0 &&
    rows.length === texts.length &&
    missingTexts(titles, texts).length === 0 &&
    checked.length === 1 &&
    checked[0] === focused &&
    titles[focused].includes(inUse);
  return ok ? null : { titles, texts, checked, focused, inUse };
}
