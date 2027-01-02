/**
 * Searching by voice, from the search screen and from Home.
 *
 *  - on the search screen the words are held while the viewer speaks, and searched once they stop;
 *  - on Home they are held too, and then open the search screen with their results;
 *  - only the screen in front listens: a page opened from the results silences search, and search
 *    silences Home.
 *
 * Roku writes what it hears to the screen's voice box, and says in `isDictating` whether the
 * viewer is still speaking. No test can speak to a Roku, so `arrange` writes both in its place.
 * What this cannot show is whether Roku hands the words to the right box.
 */
import { beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate } from '../lib/jellyfin.js';
import { arrange } from '../lib/arrange.js';
import { fieldIs, Key, press, read, see } from '../lib/verbs.js';
import { home, search } from '../lib/screens/index.js';

const LOCALE = RTA_CONFIG.languages[0];
const WORDS = RTA_CONFIG.sparseHintsQuery;
// What Roku has heard partway through: a search for it would find something else.
const FIRST_PART = WORDS.slice(0, 3);
// A search starts as soon as it is asked for, so one that should not start would show by then.
const HOLD_WINDOW_MS = 2000;

let session;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
});

const queryIs = (words) => fieldIs('query', (query) => query === words);
/** Whether Home's and the search screen's voice boxes listen, covered or not. */
const listening = () =>
  read({ home: '#homeVoiceBox.active', search: '#searchVoiceBox.active' }, { from: 'scene' });

/** The spoken search's results are up, with the keyboard away and the focus on them. */
async function expectResults() {
  await see(queryIs(WORDS), { timeout: 15000, label: `a search for "${WORDS}"` });
  await search.waitResults({ label: `results for "${WORDS}"` });
  await see(search.results, { timeout: 5000, label: 'the results focused' });
  expect(await search.isExpanded(), 'the keyboard is away').toBe(false);
}

it('words spoken on the search screen are searched when the viewer stops speaking', async () => {
  await home.arrive({ session, locale: LOCALE, label: 'search-voice' });
  await search.openKeyboard();
  expect(await listening(), 'only search listens').toEqual({ home: false, search: true });

  await arrange('#searchVoiceBox.isDictating', true);
  await arrange('#searchVoiceBox.text', FIRST_PART);
  await see(queryIs(''), { for: HOLD_WINDOW_MS, label: 'no search while the viewer speaks' });
  await arrange('#searchVoiceBox.text', WORDS);
  await arrange('#searchVoiceBox.isDictating', false);
  await expectResults();
});

it('words spoken on Home open search with their results when the viewer stops speaking', async () => {
  await home.arrive({ session, locale: LOCALE, label: 'search-voice Home' });
  await arrange('#homeVoiceBox.isDictating', true);
  await arrange('#homeVoiceBox.text', FIRST_PART);
  await see(home.open, { for: HOLD_WINDOW_MS, label: 'still on Home while the viewer speaks' });
  await arrange('#homeVoiceBox.text', WORDS);
  await arrange('#homeVoiceBox.isDictating', false);
  await expectResults();
  expect(await listening(), 'only search listens').toEqual({ home: false, search: true });

  await press(Key.Ok, {
    causes: fieldIs('subtype()', (view) => view === 'ItemDetails'),
    timeout: 15000,
    label: "the first result's page",
  });
  expect(await listening(), 'neither covered screen listens').toEqual({
    home: false,
    search: false,
  });
  await press(Key.Back, { causes: search.results, timeout: 15000, label: 'back on the results' });
  expect(await search.query(), 'still the spoken search').toBe(WORDS);
  expect((await listening()).search, 'search listens again').toBe(true);
});
