/**
 * What the screens of a music video's page and a home video's page ask the server: which one to
 * open, and what its page must then show.
 */
import { firstVideoFolder, getJson, libraryIdFor, tokenHeader } from './jellyfin.js';

const listed = async ({ session }, parentId, query) => {
  const { serverUrl, userId, token } = session;
  const path = `/Items?userId=${userId}&parentId=${parentId}&sortBy=SortName&fields=Overview&${query}`;
  return (await getJson(`${serverUrl}${path}`, tokenHeader(token))).Items;
};

/** The first music video that names its artist and its year, or `null`. */
export async function musicVideoToOpen(ctx) {
  const libraryId = libraryIdFor(ctx.libraries, 'musicvideos');
  const videos = await listed(ctx, libraryId, 'includeItemTypes=MusicVideo&recursive=true');
  return videos.find((v) => v.Artists?.length > 0 && v.ProductionYear) ?? null;
}

/** The first video with a description in the folder `navHomeVideoFolder` opens, or `null`. */
export async function homeVideoToOpen(ctx) {
  const folderId = await firstVideoFolder(ctx.session, libraryIdFor(ctx.libraries, 'homevideos'));
  if (!folderId) return null;
  const videos = await listed(ctx, folderId, 'includeItemTypes=Video');
  return videos.find((v) => v.Overview) ?? null;
}

/** What the page of a music video shows, by the id of each label. */
export const musicVideoFacts = ({ Name, ProductionYear, Artists }) => ({
  videoTitle: Name,
  releaseYear: String(ProductionYear),
  artists: Artists.join(', '),
});

/** What the page of a home video shows, by the id of each label. */
export const homeVideoFacts = ({ Name, Overview }) => ({
  videoTitle: Name,
  itemDescription: Overview,
});
