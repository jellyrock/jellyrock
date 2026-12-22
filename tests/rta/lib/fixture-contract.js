import fs from 'node:fs';

// Length bounds for the audio-seek tracks (`selectSeekTrack()` in jellyfin.js).
// The seek cases scrub up to three-quarters in and assert the player stayed at least 10 s
// short of the target (the failed-stream case in audio-seek.spec.js), and the MP3 case
// scrubs 30 s, so 60 s leaves headroom over both.
export const MIN_SEEK_TRACK_SECONDS = 60;
// The mid-track case waits for the second half to play, inside Vitest's per-test
// `testTimeout` (vitest.rta.config.js) along with the cold start and `END_SLACK_MS`. 420 s
// keeps half the track plus those well under it. Raising `testTimeout` is what would let
// this rise.
export const MAX_SEEK_TRACK_SECONDS = 420;
// The capped-bitrate cases set the app's lowest Maximum Bitrate step, 1 Mbps
// (`playbackBitrateLimit` stores whole Mbps). A source at least twice that must transcode
// under it without relying on how the server rounds.
export const MIN_BITRATE_CAP_SOURCE_BPS = 2000000;
export const MIN_CHANNELS = 4;
export const PAGE_SIZE = 4;

// Exact Vitest names from the verified full fixture run. The screen names are
// registry identifiers from screens.js and do not depend on server content.
export const REQUIRED_FIXTURE_CASES = Object.freeze({
  'tests/rta/specs/audio-seek.spec.js': [
    'a FLAC seeked to the middle plays to its end and the queue moves on',
    'a FLAC seeked into its last seconds plays them, then the queue moves on',
    'without audio transcoding, a FLAC seek is refused and the song plays on',
    'when the server stream for a seek fails, the seek is refused and the song plays on',
    'an MP3 seek stays in the stream that is playing',
  ],
  'tests/rta/specs/dialogs.spec.js': [
    'a user-capped bitrate transcodes, and the report says which setting did it',
  ],
  'tests/rta/specs/grid-paging.spec.js': [
    'pages a small library to its end, the total counted on the first page only',
    'says "Loading more" while the next page is slow, and hides it when the page lands',
  ],
  'tests/rta/specs/guide-favorites.spec.js': [
    'All filter: a channel favorited while covered moves to the top and the focus follows its channel',
    'Favorites filter: unfavoriting a channel from its page drops it and the focus clamps to the row it was on',
  ],
  'tests/rta/specs/header-strip.spec.js': [
    'the TV guide shows the Filter chip only, and names the focused program',
  ],
  'tests/rta/specs/home-failure.spec.js': [
    'OK on a failed Recently Added row shows the spinner at once and loads it, even when the libraries fail again',
    'OK on a failed Recently Added row while the rest are still loading spins it, then loads it when the run ends',
    'Favorites: the items load failing on first load shows one Favorites row, and OK loads it',
    'Favorites: People failing alone shows its failed tile while the other rows load',
    'Favorites: OK on People while the items load is still running does not send it again',
    'Favorites: the items load failing on a refresh keeps the rows',
  ],
  'tests/rta/specs/screen-load-waits.spec.js': [
    'guide: Back mid-load leaves the library, and the spinner goes with it',
    'guide: the channels land and take the spinner with them',
  ],
  'tests/rta/specs/screens.spec.js': [
    'userSelect',
    'trickplay',
    'musicLibraryAlbumArtists',
    'musicLibraryAlbums',
    'musicLibraryArtists',
    'musicLibraryGenres',
    'musicLibraryGearMenu',
    'musicLibrarySortMenu',
    'musicLibraryFilterMenu',
    'musicAlbumDetails',
    'musicArtistDetails',
    'audioDetails',
    'subtitlePanel',
    'subtitleLanguages',
  ].map((screen) => `screen "${screen}" loads`),
  'tests/rta/specs/search-programs.spec.js': [
    'lists only the guide programs that match the search',
  ],
  'tests/rta/specs/sign-in-waits.spec.js': [
    'Back during a user pick returns to the picker, and the late answer is dropped',
  ],
  'tests/rta/specs/subtitle-panel.spec.js': [
    'both sections take focus and scroll, and Down and Up cross between them',
    'a regional language picked by typing is the one searched, and its results show',
    'Perfect Matches Only lists the hash matches, and off lists every result again',
    'Perfect Matches Only turned off after a failed search still says the search failed',
    'Perfect Matches Only turned on during a search draws nothing until the answer, filtered',
  ],
});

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

// The most items one search read asks for, so the most one row shows: SearchTask's
// SEARCH_READ_LIMIT. Specs read it here instead of keeping their own copy.
export function readSearchReadLimit() {
  const source = fs.readFileSync(
    new URL('../../../components/search/SearchTask.bs', import.meta.url),
    'utf8',
  );
  const limit = Number(/const SEARCH_READ_LIMIT = (\d+)/.exec(source)?.[1]);
  if (!(limit > 0))
    throw new Error(
      'components/search/SearchTask.bs declares no `const SEARCH_READ_LIMIT = <n>` with a positive number',
    );
  return limit;
}
