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
// Fewer songs cannot show that shuffle changed the order, or that a list starts again.
export const MIN_ALBUM_SONGS = 3;
export const PAGE_SIZE = 4;

/**
 * Whether a channel's `PlaybackInfo` is the one that sends a few seconds of video and then
 * nothing. The test server names it in the channel's address.
 */
export const channelStops = ({ MediaSources = [] }) =>
  MediaSources.some(({ Path }) => /\/channel-that-stops(\?|$)/.test(Path ?? ''));

// Exact Vitest names from the verified full fixture run. The screen names are
// registry identifiers from screens.js and do not depend on server content.
export const REQUIRED_FIXTURE_CASES = Object.freeze({
  'tests/rta/specs/audio-seek.spec.js': [
    'a FLAC seeked to the middle plays to its end and the queue moves on',
    'a FLAC seeked into its last seconds plays them, then the queue moves on',
    'without audio transcoding, a FLAC seek is refused and the song plays on',
    'when the server stream for a seek fails, the seek is refused and the song plays on',
    'an MP3 with a changing bit rate plays on from the place it was moved to',
    'an MP3 seek stays in the stream that is playing',
  ],
  'tests/rta/specs/deeplink.spec.js': [
    'a film opened by a link offers its trailer, and its page finishes loading',
  ],
  'tests/rta/specs/dialogs.spec.js': [
    'a user-capped bitrate transcodes, and the report says which setting did it',
  ],
  'tests/rta/specs/delete-item.spec.js': [
    'Delete holds the page until the server answers, then the library is without the film',
    'Back during a delete shows the page again, and the delete still finishes',
    'a delete that is refused or gets no answer keeps the page and says so',
  ],
  'tests/rta/specs/go-to-live.spec.js': [
    'the player says LIVE at the live edge, and LIVE takes a viewer who fell behind back to it',
  ],
  'tests/rta/specs/grid-paging.spec.js': [
    'pages a small library to its end, the total counted on the first page only',
    'says "Loading more" while the next page is slow, and hides it when the page lands',
  ],
  'tests/rta/specs/guide-favorites.spec.js': [
    'All filter: a channel favorited while covered moves to the top and the focus follows its channel',
    'Favorites filter: unfavoriting a channel from its page drops it and the focus clamps to the row it was on',
  ],
  'tests/rta/specs/guide-voice-filter.spec.js': [
    'a channel name or a program on soon keeps only the channels that match',
    'a search that matches nothing says so, and "All" lists every channel again',
    'a program search the server fails is tried again, and never reads as no match',
  ],
  'tests/rta/specs/header-strip.spec.js': [
    'a sort change keeps the letter picked on the rail',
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
  'tests/rta/specs/library-tabs.spec.js': [
    'a tvshows genre opened from its View All tile is titled with the genre alone',
  ],
  'tests/rta/specs/playback-advance.spec.js': [
    'an episode behind a Cinema Mode intro has no stale slot before it',
  ],
  'tests/rta/specs/music-player.spec.js': [
    "Shuffle on an album's page plays its songs with shuffle on",
    "Shuffle on an artist's page plays their songs with shuffle on",
    'shuffle keeps the song playing and changes the rest, and by voice puts the order back',
    'repeat one plays the song again when it ends',
    'repeat all, set by voice, starts the list again after its last song',
    'the screensaver shows the album art, and the first key only closes it',
    'the screensaver changes between the album art and the logo with the song',
    "each song of a list plays over its artist's backdrop, or over none",
    'the screensaver of a song with no picture shows the logo',
  ],
  'tests/rta/specs/music-pages.spec.js': [
    "an artist's page has a row for their albums, the albums they appear on, their songs and similar artists",
    'an artist with two albums has both, newest first, and no row with nothing in it',
    "a song's page lists its album from that song on",
    "a song's page shows its lyrics, and OK opens all of them",
    'Go to Album and Go to Artist move up from a song, and Back comes down again',
    "Instant Mix on an artist's page plays the server's mix",
    "Instant Mix on an album's page plays the server's mix",
    "Instant Mix on a song's page plays the server's mix, that song first",
  ],
  'tests/rta/specs/photos.spec.js': [
    "Slideshow shows an album in its page's order, and moves on by itself",
    'Right and Left change the photo and the slideshow goes on, until Play pauses it',
    'Shuffle shows every photo of an album once, in another order',
  ],
  'tests/rta/specs/player-lists.spec.js': [
    'the chapter list checks the chapter playing now, and a pick plays from its start',
    'a film starts on its main audio track, never the commentary, and a pick plays the one picked',
    "a subtitle file picked is drawn with the server's font, None turns it off, and a built-in one plays",
    'a version picked plays from the same place, and the next episode plays in it too',
  ],
  'tests/rta/specs/quick-connect.spec.js': [
    'shows a server-issued code, notices approval, and signs in',
  ],
  'tests/rta/specs/record-programs.spec.js': [
    "Record Series keeps the program's details and the highlighted button while the guide reloads",
    'Record in the guide sets a recording of that program, and Cancel Recording takes it off',
    "Record on a program's page sets a recording of it, and Cancel Recording takes it off",
  ],
  'tests/rta/specs/recordings.spec.js': [
    'a program being recorded is in Active Recordings, and its page names its channel and date',
    'a finished recording has the page of a film, and plays',
  ],
  'tests/rta/specs/screen-load-waits.spec.js': [
    'guide: Back mid-load leaves the library, and the spinner goes with it',
    'guide: the channels land and take the spinner with them',
  ],
  'tests/rta/specs/screens.spec.js': [
    'userSelect',
    'quickConnect',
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
    'songLyrics',
    'nowPlaying',
    'musicSeek',
    'musicRepeat',
    'musicScreensaver',
    'subtitlePanel',
    'subtitleLanguages',
    'movieDeleteQuestion',
    'playerChapters',
    'playerVersions',
    'playerAudio',
    'playerSubtitles',
    'playbackInfo',
    'moviesLibraryCollections',
    'tvLibraryCollections',
    'collectionsLibrary',
    'musicVideosLibrary',
    'musicVideosFolders',
    'musicVideoDetails',
    'photosLibrary',
    'photoAlbum',
    'photoPage',
    'photoViewer',
    'homeVideosLibrary',
    'homeVideoDetails',
    'liveTvChannels',
    'liveTvGuide',
    'guideProgramDetails',
    'guideFavorites',
    'guideVoiceSearch',
    'channelPage',
    'livePlayer',
    'liveChangeChannel',
    'liveBehind',
    'liveChannelStopped',
    'programPage',
    'homeOnNow',
    'homeActiveRecordings',
    'recordingPage',
    'searchPrograms',
    'subtitleDeleteQuestion',
    'movieOverview',
    'movieVersionMenu',
    'movieAudioMenu',
    'movieSubtitleMenu',
    'movieTrailerButton',
    'seriesSeasons',
    'seasonEpisodes',
    'movieChapters',
    'movieParts',
    'movieCast',
    'movieSpecialFeatures',
    'movieCollections',
    'movieSimilar',
    'collectionDetails',
  ].map((screen) => `screen "${screen}" loads`),
  'tests/rta/specs/search-programs.spec.js': [
    'lists only the guide programs that match the search',
  ],
  'tests/rta/specs/search-rows.spec.js': [
    'fills a row to the read limit when its type has more matches',
    'counts the results beside the search box, with a + when the server may have more',
  ],
  'tests/rta/specs/sign-in-splash.spec.js': [
    "shows the server's splash image behind the users",
    'shows no splash image once the setting turns it off',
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
  'tests/rta/specs/syncplay-menu.spec.js': [
    'OK on a group joins it and makes the icon active; the icon then offers Leave Group, which leaves',
  ],
  'tests/rta/specs/viewing-history.spec.js': [
    'Next Up holds the next episode of a show in progress, and its page resumes there',
    'Max Days Next Up drops a show last watched before the limit, and brings it back',
    'Rewatching Next Up adds the next episode of a show being watched again',
    "Home follows the web client's order, and the app's own with the setting off",
    'a film with two versions opens on the one in progress, at its position',
  ],
});

/**
 * What a feature can need from the test server beyond a plain library, by the name its catalog
 * entry lists in `fixture`. docs/dev/definition-of-done.md says how to add one.
 *
 * `provedBy` names what fails CI's RTA run when the server lacks it: a check in
 * scripts/rta-preflight.js, or a spec in REQUIRED_FIXTURE_CASES. Add it when the content does.
 * From then on the need is no reason for a feature to owe its RTA test or its screen, so when a
 * screen shows the feature, the screenshot user must have the content too: `checkContent()` in
 * the preflight checks both accounts.
 */
export const FIXTURE_NEEDS = Object.freeze({
  // Watched state and accounts
  'partly-watched-movie': { what: 'A partly watched movie', provedBy: ['partly-watched-movie'] },
  'favorites-of-several-kinds': {
    what: 'Items of several kinds to favorite',
    provedBy: ['favorite-kinds'],
  },
  'may-manage-subtitles': {
    what: 'Permission to manage subtitles',
    provedBy: ['subtitle-provider'],
  },
  'may-delete-media': {
    what: 'Permission to delete media',
    provedBy: ['tests/rta/specs/delete-item.spec.js'],
  },
  'may-manage-recordings': {
    what: 'Permission to manage Live TV recordings',
    provedBy: ['recording-management'],
  },
  // Movies and shows
  'two-versions': { what: 'A movie with two versions', provedBy: ['hero-video-sources'] },
  'show-with-two-versions': {
    what: 'A series whose episodes have two versions',
    provedBy: ['show-versions'],
  },
  'several-parts': { what: 'A movie in more than one part', provedBy: ['several-parts'] },
  'special-feature': { what: 'A movie with a special feature', provedBy: ['special-feature'] },
  'local-trailer': { what: 'A movie with a local trailer', provedBy: ['local-trailer'] },
  'intro-video': {
    what: 'An intro video',
    provedBy: ['tests/rta/specs/playback-advance.spec.js'],
  },
  chapters: { what: 'A video with chapters', provedBy: ['movie-chapters'] },
  'wider-than-hd': {
    what: 'A movie wider than 1920 pixels, which the server converts for a 1080p TV',
    provedBy: ['movie-wider-than-hd'],
  },
  'marked-segments': { what: 'A video with marked segments', provedBy: ['marked-segments'] },
  trickplay: { what: 'Trickplay images for a movie', provedBy: ['hero-trickplay'] },
  'strm-link': { what: 'A .strm item that points to a stream', provedBy: ['stream-link'] },
  'parental-rating': {
    what: 'A movie with a parental rating',
    provedBy: ['movie-parental-rating'],
  },
  'movie-ratings': {
    what: 'A movie with a community rating and a critic rating',
    provedBy: ['movie-ratings'],
  },
  'episode-rating': {
    what: 'An episode with a community rating',
    provedBy: ['episode-rating'],
  },
  'title-logo': { what: 'A movie with a title logo', provedBy: ['movie-title-logo'] },
  'show-creator': { what: 'A show that lists who created it', provedBy: ['show-creator'] },
  'person-facts': {
    what: 'A person with a biography, a birth date and a date of death',
    provedBy: ['person-facts'],
  },
  'person-in-show-and-episode': {
    what: "An actor in a show's cast who is also in an episode's",
    provedBy: ['person-in-show-and-episode'],
  },
  'no-picture': { what: 'Items with no picture', provedBy: ['album-without-picture'] },
  // Libraries, collections and playlists
  'movie-collection': { what: 'A collection that holds a movie', provedBy: ['movie-collection'] },
  'show-collection': { what: 'A collection of shows', provedBy: ['show-collection'] },
  'collections-library': { what: 'A Collections library', provedBy: ['collections-library'] },
  playlist: { what: 'A playlist', provedBy: ['playlist'] },
  'playlist-songs-and-videos': {
    what: 'A playlist with songs and videos',
    provedBy: ['playlist-songs-and-videos'],
  },
  'music-video-library': { what: 'A music video library', provedBy: ['music-videos'] },
  'home-video-folders': {
    what: 'A home video library with folders',
    provedBy: ['home-video-folder'],
  },
  'photo-library': {
    what: 'A home videos and photos library with photos in it',
    provedBy: ['photo-album'],
  },
  'photo-album': { what: 'A photo album', provedBy: ['photo-album'] },
  'photo-camera-details': {
    what: 'A photo with camera details',
    provedBy: ['photo-camera-details'],
  },
  'artist-with-two-albums': {
    what: 'An artist with two albums',
    provedBy: ['artist-with-two-albums'],
  },
  'artist-on-another-album': {
    what: "An artist who has an album and plays on another artist's",
    provedBy: ['artist-on-another-album'],
  },
  'album-with-several-songs': {
    what: 'An album with a picture and three songs or more',
    provedBy: ['album-with-several-songs'],
  },
  'artist-backdrop': {
    what: 'An album whose artist has a backdrop, and one whose artist has none',
    provedBy: ['artist-backdrop'],
  },
  lyrics: { what: 'A song with lyrics', provedBy: ['song-lyrics'] },
  // Live TV
  'live-tv-guide': {
    what: 'A Live TV tuner or channel list with several channels and guide data',
    provedBy: ['live-tv-view', 'guide-channels', 'guide-airing-program'],
  },
  'guide-series': {
    what: 'Guide data with a series: its programs have an episode, a description and a picture',
    provedBy: ['guide-series', 'tests/rta/specs/record-programs.spec.js'],
  },
  'channel-that-stops': {
    what: 'A Live TV channel that stops sending video',
    provedBy: ['channel-that-stops'],
  },
  'recording-in-progress': {
    what: 'A recording in progress',
    provedBy: ['tests/rta/specs/recordings.spec.js'],
  },
  'finished-recording': {
    what: 'A finished recording',
    provedBy: ['finished-recording', 'tests/rta/specs/recordings.spec.js'],
  },
  // Subtitles
  'subtitle-provider': { what: 'A subtitle provider plugin', provedBy: ['subtitle-provider'] },
  'several-subtitle-tracks': {
    what: 'A movie with more than one subtitle track',
    provedBy: ['tests/rta/specs/subtitle-panel.spec.js'],
  },
  'subtitle-files-and-tracks': {
    what: 'A movie with both subtitle files and built-in tracks',
    provedBy: ['tests/rta/specs/subtitle-panel.spec.js'],
  },
  'subtitle-file': {
    what: 'A movie with a subtitle file',
    provedBy: ['tests/rta/specs/subtitle-panel.spec.js'],
  },
  'subtitles-worth-showing': {
    what: "A movie with a subtitle file of its own words, not a test's placeholder text",
  },
  'text-subtitle-file': {
    what: 'A video with an external text subtitle',
    provedBy: ['movie-subtitle-file'],
  },
  'picture-subtitles': {
    what: 'A video with picture subtitles',
    provedBy: ['movie-picture-subtitles'],
  },
  'two-subtitle-languages': {
    what: 'A video with subtitles in two languages',
    provedBy: ['movie-subtitle-languages'],
  },
  'library-subtitle-languages': {
    what: 'Movies with more than one subtitle language',
    provedBy: ['movie-subtitle-languages'],
  },
  'fallback-font': {
    what: "A fallback font turned on in the server's settings",
    provedBy: ['fallback-font'],
  },
  // Audio
  'several-audio-tracks': {
    what: 'A movie with more than one audio track',
    provedBy: ['several-audio-tracks'],
  },
  'two-audio-languages': {
    what: 'A video with audio in two languages',
    provedBy: ['movie-audio-languages'],
  },
  'library-audio-languages': {
    what: 'Movies with more than one audio language',
    provedBy: ['movie-audio-languages'],
  },
  'original-language-set': {
    what: 'A video with its original language set and audio in two languages',
    provedBy: ['original-language-set'],
  },
  'commentary-track': { what: 'A video with a commentary track', provedBy: ['commentary-track'] },
  'surround-audio': { what: 'Videos with surround audio', provedBy: ['surround-videos'] },
  // A Roku decodes AAC in stereo only, so FLAC is what shows the Decode Multichannel Audio setting.
  'multichannel-flac': {
    what: 'A video with multichannel FLAC audio',
    provedBy: ['multichannel-flac-video'],
  },
  'unsupported-surround': {
    what: 'A video with surround audio the Roku cannot play',
    provedBy: ['unsupported-surround-video'],
  },
  'truehd-default-track': {
    what: 'A video with a TrueHD default track and a Dolby Digital track in the same language',
    provedBy: ['truehd-default-video'],
  },
  // Video formats
  'mpeg-2': { what: 'An MPEG-2 video', provedBy: ['mpeg-2-video'] },
  'mpeg-4-part-2': { what: 'An MPEG-4 Part 2 video', provedBy: ['mpeg-4-video'] },
  'above-supported-level': {
    what: "Videos above the Roku's supported level",
    provedBy: ['above-supported-level-videos'],
  },
  anamorphic: { what: 'An anamorphic video', provedBy: ['anamorphic-video'] },
  hdr: { what: 'An HDR video', provedBy: ['hdr-video'] },
  'dolby-vision-mkv': { what: 'A Dolby Vision MKV', provedBy: ['dolby-vision-mkv-video'] },
  'dolby-vision-mp4-dvh1': {
    what: 'A Dolby Vision profile 8 MP4 tagged dvh1',
    provedBy: ['dolby-vision-dvh1-video'],
  },
  'invalid-dolby-vision': {
    what: 'A video with invalid Dolby Vision data',
    provedBy: ['invalid-dolby-vision-video'],
  },
  // The server and other devices
  // No proof: the app trusts only public certificates.
  'https-server': { what: 'An HTTPS server' },
  // No proof: the plugin must open a connection to the Roku, and the test server refuses every
  // outgoing one.
  'companion-plugin': { what: 'The JellyRock Companion plugin' },
  // No proof: one server runs at a time.
  'second-server': { what: 'A second Jellyfin server' },
  'syncplay-session': {
    what: 'A second Jellyfin session in a SyncPlay group',
    provedBy: ['tests/rta/specs/syncplay-menu.spec.js'],
  },
  'splash-screen': {
    what: "Splash screen turned on in the server's branding settings",
    provedBy: ['splash-screen', 'tests/rta/specs/sign-in-splash.spec.js'],
  },
  'quick-connect': {
    what: 'Quick Connect turned on',
    provedBy: ['tests/rta/specs/quick-connect.spec.js'],
  },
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

// How far ahead a program may start and still keep its channel in a voice search of the TV guide,
// in seconds: guideVoice.SOON_S. A spec reads it here instead of keeping its own copy.
export function readGuideSoonSeconds() {
  const source = fs.readFileSync(
    new URL('../../../source/utils/guideVoice.bs', import.meta.url),
    'utf8',
  );
  const seconds = Number(/const SOON_S = (\d+)/.exec(source)?.[1]);
  if (!(seconds > 0))
    throw new Error(
      'source/utils/guideVoice.bs declares no `const SOON_S = <n>` with a positive number',
    );
  return seconds;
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
