/** Which album the music player's pictures and tests play: a wrong pick would change every picture. */
import { describe, expect, it, vi } from 'vitest';
import { deleteRequest, getJson, postJson } from './jellyfin.js';
import {
  albumWithMix,
  artistWith,
  backdropOwner,
  lyricsOf,
  pickAlbum,
  songWithLyrics,
  songWithoutBackdrop,
  withPlaylist,
} from './music.js';

vi.mock('./jellyfin.js', () => ({
  deleteRequest: vi.fn(),
  getJson: vi.fn(),
  postJson: vi.fn(async () => ({ Id: 'made' })),
  tokenHeader: () => ({}),
}));

const entry = (Name, count, ImageTags = { Primary: 'tag' }) => ({
  album: { Name, ImageTags },
  songs: Array.from({ length: count }, (_, i) => ({ Id: `${Name}-${i}` })),
});
const picked = (...albums) => pickAlbum(albums)?.album.Name;

describe('pickAlbum', () => {
  it('takes the pictured album over one with more songs', () => {
    expect(picked(entry('Long', 9), entry('The Run', 4))).toBe('The Run');
  });

  it('takes the most songs, the first on a tie, when the pictured album is gone or unusable', () => {
    expect(picked(entry('Short', 3), entry('Long', 5), entry('Also long', 5))).toBe('Long');
    expect(picked(entry('Long', 5), entry('The Run', 2))).toBe('Long');
    expect(picked(entry('Long', 5), entry('The Run', 6, {}))).toBe('Long');
  });

  it('is null when no album has a picture and enough songs', () => {
    expect(pickAlbum([entry('Two', 2), entry('Plain', 8, {})])).toBeNull();
    expect(pickAlbum([])).toBeNull();
  });
});

describe('withPlaylist', () => {
  const session = { serverUrl: 'http://server', userId: 'u1', token: 't' };

  it('deletes the playlist it made when the body fails, and passes the failure on', async () => {
    postJson.mockResolvedValue({ Id: 'made' });
    const body = vi.fn().mockRejectedValue(new Error('the case failed'));
    await expect(withPlaylist(session, [{ Id: 'a' }, { Id: 'b' }], body)).rejects.toThrow(
      'the case failed',
    );
    expect(postJson.mock.calls[0][2]).toMatchObject({ Ids: ['a', 'b'], IsPublic: false });
    expect(body).toHaveBeenCalledWith('made');
    expect(deleteRequest).toHaveBeenCalledWith(session, '/Items/made');
  });
});

describe('the backdrop behind an album', () => {
  const session = { serverUrl: 'http://server', userId: 'u1', token: 't' };
  const artists = { ParentBackdropImageTags: ['tag'], ParentBackdropItemId: 'artist' };
  const serve = (albums) =>
    getJson.mockImplementation(async (url) => {
      const { pathname, searchParams } = new URL(url);
      const album = albums[pathname.split('/').at(-1)];
      if (album) return album;
      const parent = searchParams.get('parentId');
      if (parent) return { Items: [{ Id: `${parent}-song` }] };
      return { Items: Object.keys(albums).map((Id) => ({ Id })) };
    });

  it("is the album's own, then its artist's, then none", async () => {
    serve({ own: { BackdropImageTags: ['tag'], ...artists }, inherited: artists, none: {} });
    expect(await backdropOwner(session, { Id: 'own' })).toBe('own');
    expect(await backdropOwner(session, { Id: 'inherited' })).toBe('artist');
    expect(await backdropOwner(session, { Id: 'none' })).toBeNull();
  });

  it('is missing from the song picked for a plain background', async () => {
    serve({ inherited: artists, none: {} });
    expect(await songWithoutBackdrop(session)).toEqual({ Id: 'none-song' });
    serve({ inherited: artists });
    expect(await songWithoutBackdrop(session)).toBeNull();
  });
});

describe('what a music page is opened with', () => {
  const session = { serverUrl: 'http://server', userId: 'u1', token: 't' };
  /** Answer each request with the first of `answers` whose text its address holds. */
  const serve = (answers) =>
    getJson.mockImplementation(async (url) => {
      const found = Object.entries(answers).find(([text]) =>
        decodeURIComponent(url).includes(text),
      );
      return found?.[1] ?? { Items: [] };
    });
  const items = (...ids) => ({ Items: ids.map((Id) => ({ Id })) });

  it('artistWith passes over an artist whose rows are not the ones wanted', async () => {
    serve({
      'albumArtistIds=plain': items('one'),
      'albumArtistIds=guest': items('two'),
      'contributingArtistIds=guest': items('one'),
      'sortBy=SortName': {
        Items: [
          { Id: 'one', AlbumArtists: [{ Id: 'plain' }] },
          { Id: 'two', AlbumArtists: [{ Id: 'guest' }] },
        ],
      },
    });
    const found = await artistWith(session, (rows) => rows['Appears On'].length > 0);
    expect(found.artist.Id).toBe('guest');
    expect(found.rows).toMatchObject({ Albums: ['two'], 'Appears On': ['one'], Songs: [] });
    expect(await artistWith(session, (rows) => rows.Songs.length > 0)).toBeNull();
  });

  it('songWithLyrics passes over a song with none, and is null when no song has any', async () => {
    const plain = { Id: 'plain', AlbumId: 'a' };
    const sung = { Id: 'sung', AlbumId: 'a', HasLyrics: true };
    serve({ 'includeItemTypes=Audio': { Items: [plain, sung] } });
    expect(await songWithLyrics(session)).toBe(sung);
    serve({ 'includeItemTypes=Audio': { Items: [plain] } });
    expect(await songWithLyrics(session)).toBeNull();
  });

  it('lyricsOf leaves out the lines with no words, as the page does', async () => {
    serve({ '/Lyrics': { Lyrics: [{ Text: 'one' }, { Text: '' }, {}, { Text: 'two' }] } });
    expect(await lyricsOf(session, 'sung')).toBe('one\ntwo');
  });

  it("albumWithMix takes the smallest mix that is not empty or only the album's own songs", async () => {
    serve({
      'includeItemTypes=MusicAlbum': items('none', 'own', 'library', 'mixed'),
      'parentId=': items('song'),
      '/own/InstantMix': items('song'),
      '/library/InstantMix': items('song', 'other', 'another'),
      '/mixed/InstantMix': items('other'),
    });
    expect((await albumWithMix(session)).album.Id).toBe('mixed');
    serve({ 'includeItemTypes=MusicAlbum': items('own'), 'parentId=': items('song') });
    expect(await albumWithMix(session)).toBeNull();
  });
});
