import fs from 'node:fs';

export const FLAC_TRACK = 'Jellyfin';
export const MP3_TRACK = 'Thunderdays';
export const MIN_CHANNELS = 4;
export const PAGE_SIZE = 4;

export const resolveProgramsQuery = () => process.env.RTA_PROGRAMS_QUERY || 'eddie';

// People use a separate Favorites row.
export function readFavoriteTypes() {
  const source = fs.readFileSync(
    new URL('../../../source/constants/itemTypeOrder.bs', import.meta.url),
    'utf8',
  );
  const list = /const FAVORITES = \[([\s\S]*?)\]/.exec(source)?.[1] ?? '';
  const types = list
    .split('\n')
    .map((line) => /^\s*"(\w+)"/.exec(line)?.[1])
    .filter((type) => type !== undefined && type !== 'Person');
  if (types.length === 0)
    throw new Error('source/constants/itemTypeOrder.bs declares no `const FAVORITES = [ ... ]`');
  return types;
}
