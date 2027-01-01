/** Which album and photo the photo screens open: a wrong pick would change every picture. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getJson } from './jellyfin.js';
import { albumWithMostPhotos, photoFacts, photoWithCamera } from './photos.js';

vi.mock('./jellyfin.js', () => ({ getJson: vi.fn(), tokenHeader: () => ({}) }));

const session = { serverUrl: 'http://server', userId: 'u1', token: 't' };
/** A server of `albums`, as the ids of each one's photos by the album's id, and of `photos`. */
const serve = ({ albums = {}, photos = [] }) =>
  getJson.mockImplementation(async (url) => {
    const query = new URL(url).searchParams;
    if (query.get('includeItemTypes') === 'PhotoAlbum')
      return { Items: Object.keys(albums).map((Id) => ({ Id })) };
    const inAlbum = albums[query.get('parentId')];
    return { Items: inAlbum ? inAlbum.map((Id) => ({ Id })) : photos };
  });

beforeEach(() => {
  getJson.mockReset();
});

describe('albumWithMostPhotos', () => {
  it('takes the album with the most, the first on a tie', async () => {
    serve({ albums: { one: ['a'], first: ['b', 'c'], second: ['d', 'e'] } });
    const { album, photos } = await albumWithMostPhotos(session);
    expect(album.Id).toBe('first');
    expect(photos.map(({ Id }) => Id)).toEqual(['b', 'c']);
  });

  it('is null when no album has a photo', async () => {
    serve({ albums: { empty: [] } });
    expect(await albumWithMostPhotos(session)).toBeNull();
  });
});

describe('photoWithCamera', () => {
  const camera = { CameraMake: 'Make', CameraModel: 'Model' };

  it('passes over a photo with no camera, and one in no album', async () => {
    const whole = { Id: 'whole', AlbumId: 'album', ...camera };
    serve({ photos: [{ Id: 'plain', AlbumId: 'album' }, { Id: 'loose', ...camera }, whole] });
    expect(await photoWithCamera(session)).toBe(whole);
  });

  it('is null when no photo names one', async () => {
    serve({ photos: [{ Id: 'plain', AlbumId: 'album' }] });
    expect(await photoWithCamera(session)).toBeNull();
  });
});

describe('photoFacts', () => {
  const photo = { Width: 40, Height: 30, ProductionYear: 2015, Album: 'Trip' };

  it('names the camera once when its model starts with its make', () => {
    const camera = (CameraMake, CameraModel) =>
      photoFacts({ ...photo, CameraMake, CameraModel }).camera;
    expect(camera('NIKON CORPORATION', 'NIKON D4')).toBe('NIKON CORPORATION NIKON D4');
    expect(camera('Canon', 'Canon EOS R5')).toBe('Canon EOS R5');
  });

  it('has the size, the year and the album as the page words them', () => {
    expect(photoFacts({ ...photo, CameraMake: 'A', CameraModel: 'B' })).toMatchObject({
      resolution: '40x30',
      releaseYear: '2015',
      albumName: 'Trip',
    });
  });
});
