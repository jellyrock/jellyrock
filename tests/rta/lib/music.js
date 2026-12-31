/**
 * What the music screens and tests ask the server: which album, song or artist to open, chosen by
 * what it has, what its page must then list, and a playlist made for one case.
 */
import { deleteRequest, getJson, postJson, tokenHeader } from './jellyfin.js';
import { MIN_ALBUM_SONGS } from './fixture-contract.js';

/** The album in the pictures, named so that new content on the server never changes them. */
const PICTURED_ALBUM = 'The Run';

const get = ({ serverUrl, token }, path) => getJson(`${serverUrl}${path}`, tokenHeader(token));

const albumsOf = async (session) =>
  (
    await get(
      session,
      `/Items?userId=${session.userId}&recursive=true&includeItemTypes=MusicAlbum&sortBy=SortName`,
    )
  ).Items;

const songsOf = async (session, albumId) =>
  (
    await get(
      session,
      `/Items?userId=${session.userId}&parentId=${albumId}&includeItemTypes=Audio` +
        '&sortBy=ParentIndexNumber,IndexNumber,SortName',
    )
  ).Items;

/**
 * Of `albums`, each `{ album, songs }`, the one to play: the pictured one when it has a picture and
 * enough songs, else the one with the most songs among those that do, the first on a tie, or `null`.
 */
export function pickAlbum(albums) {
  const playable = albums.filter(
    ({ album, songs }) => album.ImageTags?.Primary && songs.length >= MIN_ALBUM_SONGS,
  );
  const most = Math.max(0, ...playable.map(({ songs }) => songs.length));
  return (
    playable.find(({ album }) => album.Name === PICTURED_ALBUM) ??
    playable.find(({ songs }) => songs.length === most) ??
    null
  );
}

/** The album the music player's screens and tests play, as `{ album, songs }`, or `null`. */
export async function albumToPlay(session) {
  const albums = [];
  for (const album of await albumsOf(session))
    albums.push({ album, songs: await songsOf(session, album.Id) });
  return pickAlbum(albums);
}

/** The first album with songs and no picture, as `{ album, songs }`, or `null`. */
export async function albumWithoutPicture(session) {
  for (const album of await albumsOf(session)) {
    if (album.ImageTags?.Primary) continue;
    const songs = await songsOf(session, album.Id);
    // A song's own picture would be drawn in place of the album's
    if (songs.length > 0 && !songs[0].ImageTags?.Primary) return { album, songs };
  }
  return null;
}

/** Run `body(playlistId)` with a private playlist of `songs`, deleted afterwards even when it fails. */
export async function withPlaylist(session, songs, body) {
  const { Id } = await postJson(
    `${session.serverUrl}/Playlists`,
    { ...tokenHeader(session.token), 'Content-Type': 'application/json' },
    {
      Name: 'Music player test',
      Ids: songs.map((song) => song.Id),
      UserId: session.userId,
      MediaType: 'Audio',
      IsPublic: false,
    },
  );
  try {
    return await body(Id);
  } finally {
    await deleteRequest(session, `/Items/${Id}`);
  }
}

/**
 * The id of the item whose backdrop the server gives `album` and its songs, or `null` with none. It
 * is asked for one album at a time, because Jellyfin 12 leaves an artist's backdrop out of a list.
 */
export async function backdropOwner(session, album) {
  const { BackdropImageTags, ParentBackdropImageTags, ParentBackdropItemId } = await get(
    session,
    `/Users/${session.userId}/Items/${album.Id}`,
  );
  if (BackdropImageTags?.length) return album.Id;
  return ParentBackdropImageTags?.length ? ParentBackdropItemId : null;
}

/** The first song of the first album with no backdrop, its artist's included, or `null`. */
export async function songWithoutBackdrop(session) {
  for (const album of await albumsOf(session)) {
    if ((await backdropOwner(session, album)) !== null) continue;
    const [song] = await songsOf(session, album.Id);
    if (song) return song;
  }
  return null;
}

/** Every song of the artist `artistId`, as the app asks for them. */
export const songsBy = async (session, artistId) =>
  (
    await get(
      session,
      `/Items?userId=${session.userId}&artistIds=${artistId}&includeItemTypes=Audio&recursive=true`,
    )
  ).Items;

const albumsWhere = async (session, query) =>
  (
    await get(
      session,
      `/Items?userId=${session.userId}&recursive=true&includeItemTypes=MusicAlbum&${query}` +
        '&sortBy=PremiereDate,ProductionYear,SortName&sortOrder=Descending',
    )
  ).Items;

/**
 * What the server has for each row of an artist's page, by the row's title, in the order the app
 * asks for. `More Like This` comes in a new order each time, so only its members can be compared.
 */
export async function artistRows(session, artistId) {
  const similar = await get(session, `/Artists/${artistId}/Similar?userId=${session.userId}`);
  const rows = {
    Albums: await albumsWhere(session, `albumArtistIds=${artistId}`),
    'Appears On': await albumsWhere(session, `contributingArtistIds=${artistId}`),
    Songs: (
      await get(
        session,
        `/Items?userId=${session.userId}&artistIds=${artistId}&includeItemTypes=Audio` +
          '&recursive=true&sortBy=Album,ParentIndexNumber,IndexNumber,SortName',
      )
    ).Items,
    'More Like This': similar.Items,
  };
  return Object.fromEntries(
    Object.entries(rows).map(([title, items]) => [title, items.map(({ Id }) => Id)]),
  );
}

/** The first album artist whose rows, as `artistRows()` has them, satisfy `wanted`, or `null`. */
export async function artistWith(session, wanted) {
  const artists = (await albumsOf(session)).flatMap(({ AlbumArtists }) => AlbumArtists ?? []);
  for (const artist of new Map(artists.map((found) => [found.Id, found])).values()) {
    const rows = await artistRows(session, artist.Id);
    if (wanted(rows)) return { artist, rows };
  }
  return null;
}

/** The first song the server has lyrics for, or `null`. */
export async function songWithLyrics(session) {
  const { Items } = await get(
    session,
    `/Items?userId=${session.userId}&recursive=true&includeItemTypes=Audio&sortBy=SortName`,
  );
  return Items.find(({ HasLyrics, AlbumId }) => HasLyrics && AlbumId) ?? null;
}

/** The lyrics of a song as its page shows them: one line for each that has words. */
export async function lyricsOf(session, songId) {
  const { Lyrics } = await get(session, `/Audio/${songId}/Lyrics`);
  return Lyrics.map(({ Text }) => Text)
    .filter(Boolean)
    .join('\n');
}

/** The most songs the app asks for in a mix: `Limit` in `doInstantMix()`. */
const MIX_LIMIT = 201;

/** The ids of the server's mix for an artist, an album or a song. */
export const mixOf = async (session, id) =>
  (
    await get(session, `/Items/${id}/InstantMix?userId=${session.userId}&limit=${MIX_LIMIT}`)
  ).Items.map(({ Id }) => Id);

/**
 * An album whose mix has songs of other albums too, as `{ album, songs }`, or `null`. The server
 * mixes by genre, and gives every song it has for an album with none, so the smallest mix is taken:
 * a button that played the album, or the whole library, would not match it.
 */
export async function albumWithMix(session) {
  let smallest = null;
  for (const album of await albumsOf(session)) {
    const songs = await songsOf(session, album.Id);
    const own = new Set(songs.map(({ Id }) => Id));
    const mix = await mixOf(session, album.Id);
    const mixes = mix.some((id) => !own.has(id));
    if (mixes && !(mix.length >= smallest?.size)) smallest = { album, songs, size: mix.length };
  }
  return smallest;
}
