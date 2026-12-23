/** Where the feature catalog lives. */
export const CATALOG_DIR = 'docs/dev/feature-catalog';

/**
 * The groups features are listed under, in reading order. Each is one file in
 * docs/dev/feature-catalog/, named for its id. docs/dev/definition-of-done.md says how to pick one.
 */
export const FEATURE_GROUPS = [
  { id: 'sign-in', title: 'Sign in and servers' },
  { id: 'home', title: 'Home' },
  { id: 'libraries', title: 'Libraries' },
  { id: 'search', title: 'Search' },
  { id: 'item-details', title: 'Item details' },
  { id: 'player', title: 'Player' },
  { id: 'picture-and-sound', title: 'Picture and sound' },
  { id: 'music', title: 'Music' },
  { id: 'live-tv', title: 'Live TV' },
  { id: 'photos', title: 'Photos' },
  { id: 'remote-control', title: 'Casting, SyncPlay and remote control' },
  { id: 'look-and-language', title: 'Look and language' },
];

/** The name of a group's file in CATALOG_DIR. */
export const groupFile = ({ id }) => `${id}.yml`;
