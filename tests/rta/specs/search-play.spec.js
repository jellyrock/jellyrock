/**
 * Play on a search result starts it straight away, and Back returns to the results: its page is
 * never opened.
 */
import { beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate } from '../lib/jellyfin.js';
import { home, search, videoPlayer } from '../lib/screens/index.js';
import { Key, press, read, see } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];

let session;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
});

it('Play on a film in the results plays it, and Back returns to the results', async () => {
  await home.arrive({ session, locale: LOCALE, label: 'search-play' });
  await search.arrive();
  const { id, type } = await read({
    id: '#searchSelect.content.0.0.id',
    type: '#searchSelect.content.0.0.type',
  });
  expect(type, 'the focused result is a film').toBe('Movie');
  expect(id, 'the film has an id').toBeTruthy();

  await press(Key.Play, {
    causes: videoPlayer.playing(id),
    timeout: 60000,
    label: 'the film playing',
  });
  await press(Key.Back, { causes: search.results, timeout: 20000, label: 'back on the results' });
  await see(search.collapsed, { timeout: 5000, label: 'the results, with the keyboard away' });
  expect(await search.query(), 'still the same search').toBe(RTA_CONFIG.searchQuery);
});
