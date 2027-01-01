/**
 * What the photo screens and tests ask the server: which album and which photo to open, chosen by
 * what they have, and what the page of a photo must then show.
 */
import { getJson, tokenHeader } from './jellyfin.js';

const get = ({ serverUrl, token }, path) => getJson(`${serverUrl}${path}`, tokenHeader(token));

const listed = async (session, query) =>
  (
    await get(
      session,
      `/Items?userId=${session.userId}&recursive=true&sortBy=SortName&fields=Width,Height&${query}`,
    )
  ).Items;

/** The photos of an album, in the order of the row on its page. */
export const photosOf = (session, albumId) =>
  listed(session, `includeItemTypes=Photo&parentId=${albumId}`);

/** The album with the most photos, the first on a tie, as `{ album, photos }`, or `null`. */
export async function albumWithMostPhotos(session) {
  let most = null;
  for (const album of await listed(session, 'includeItemTypes=PhotoAlbum')) {
    const photos = await photosOf(session, album.Id);
    if (photos.length > (most?.photos.length ?? 0)) most = { album, photos };
  }
  return most;
}

/** The first photo in an album that names its camera, or `null`. */
export async function photoWithCamera(session) {
  const photos = await listed(session, 'includeItemTypes=Photo');
  return photos.find((p) => p.AlbumId && p.CameraMake && p.CameraModel) ?? null;
}

/** What the page of `photo` shows under its title, by the id of each label. */
export const photoFacts = ({ Width, Height, CameraMake, CameraModel, ProductionYear, Album }) => ({
  resolution: `${Width}x${Height}`,
  // Some cameras write their make into the model too.
  camera: CameraModel.startsWith(CameraMake) ? CameraModel : `${CameraMake} ${CameraModel}`,
  releaseYear: String(ProductionYear),
  albumName: Album,
});
