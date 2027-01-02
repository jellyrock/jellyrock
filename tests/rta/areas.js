const syncPlay = [
  'syncplay-controls',
  'syncplay-correction',
  'syncplay-membership',
  'syncplay-menu',
  'syncplay-reload',
  'syncplay-stand-down',
  'syncplay-wait',
  'syncplay-web-member',
];

export const RTA_SPEC_DIR = 'tests/rta/specs/';
export const RTA_SPEC_GLOB = `${RTA_SPEC_DIR}**/*.spec.js`;

export const RTA_PROBE_DIR = 'tests/rta/probes/';
const PROBE_NAME = /^[a-z0-9][a-z0-9-]*$/;

/** The file `npm run rta:probe -- <name>` runs. A name is lowercase letters, digits and hyphens. */
export function probeFile(name) {
  if (typeof name !== 'string' || !PROBE_NAME.test(name)) {
    throw new TypeError(
      `rta:probe: a probe name is lowercase letters, digits and hyphens, got ${JSON.stringify(name)}`,
    );
  }
  return `${RTA_PROBE_DIR}${name}.probe.js`;
}

/** What the RTA Vitest config runs: the probe the runner named, or every spec. */
export const rtaInclude = (env) => (env.RTA_PROBE_FILE ? [env.RTA_PROBE_FILE] : [RTA_SPEC_GLOB]);

export const RTA_AREAS = [
  {
    name: 'Live TV',
    roots: ['components/liveTv/', 'source/utils/guidePrograms.bs', 'source/utils/guideVoice.bs'],
    specs: [
      'go-to-live',
      'guide-favorites',
      'guide-voice-filter',
      'on-now',
      'record-programs',
      'recordings',
      'search-programs',
    ],
  },
  {
    name: 'Library',
    roots: ['components/ItemGrid/', 'source/GridView/', 'source/utils/headerStrip.bs'],
    specs: [
      'cell-load',
      'default-tab',
      'delete-item',
      'focus',
      'genre-skeleton',
      'grid-paging',
      'header-strip',
      'library-tab-link',
      'library-tabs',
      'page-settings',
      'slow-library',
      'leaks',
    ],
  },
  {
    name: 'Home',
    roots: ['components/home/', 'source/home/'],
    specs: [
      'default-tab',
      'home-failure',
      'home-page-settings',
      'focus',
      'library-tabs',
      'on-now',
      'overhang-cluster',
      'leaks',
      'recordings',
      'viewing-history',
    ],
  },
  {
    name: 'Search',
    roots: ['components/search/', 'source/utils/searchOutcome.bs'],
    specs: [
      'search-failure',
      'search-navigation',
      'search-play',
      'search-programs',
      'search-rows',
      'search-voice',
      'slow-search',
      'leaks',
    ],
  },
  {
    name: 'Video',
    roots: ['components/video/', 'source/utils/playbackEnd.bs'],
    specs: [
      'deeplink',
      'dialogs',
      'go-to-live',
      'in-screen-action-waits',
      'playback-advance',
      'playback-check-in',
      'playback-notifications',
      'playback-start',
      'player-controls',
      'player-lists',
      'player-messages',
      'player-times',
      'still-watching',
      'subtitle-panel',
      'subtitle-search-failure',
      ...syncPlay,
    ],
  },
  {
    name: 'Audio',
    roots: ['components/music/'],
    specs: ['audio-seek', 'mixed-playlist', 'music-pages', 'music-player', 'playback-start'],
  },
  {
    name: 'Photos',
    roots: ['components/photos/'],
    specs: ['in-screen-action-waits', 'photos'],
  },
  {
    name: 'SyncPlay',
    roots: ['components/syncplay/', 'source/syncplay/'],
    specs: syncPlay,
  },
  {
    name: 'Sign-in',
    roots: ['components/auth/', 'components/login/'],
    specs: [
      'quick-connect',
      'server-picker',
      'sign-in-landing',
      'sign-in-splash',
      'sign-in-unreachable',
      'sign-in-waits',
      'user-menu',
      'user-select-empty',
    ],
  },
  {
    name: 'Shared UI and routing',
    tier: 'full',
    specs: [
      'backdrop-mode',
      'deeplink',
      'details-artwork',
      'dialogs',
      'focus',
      'header-strip',
      'image-readiness',
      'in-screen-action-waits',
      'leaks',
      'library-tab-link',
      'overhang-clock',
      'overhang-cluster',
      'page-settings',
      'screen-load-waits',
      'settings-reach-screen',
      'theme',
    ],
  },
  {
    name: 'Request and task guards',
    tier: 'full',
    specs: ['fail-requests', 'gaa-thread-scope', 'task-thread-peak'],
  },
  { name: 'Full screen sweep', tier: 'full', specs: ['screens'] },
  {
    name: 'Opt-in checks',
    tier: 'opt-in',
    specs: [
      'grid-size-bench',
      'grid-size-cost',
      'header-strip-bench',
      'overhang-ink',
      'syncplay-stress',
      'tab-strip',
      'task-ledger-bench',
      'task-ledger-screen-cost',
    ],
  },
];
