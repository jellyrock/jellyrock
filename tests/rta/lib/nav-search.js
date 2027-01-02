/**
 * The navs of the search screen's questions and messages. `nav.js` has the ones that search and
 * find something.
 */
import { failRequests } from './failRequests.js';
import { navSearchRecent } from './nav.js';
import { search } from './screens/search.js';
import { focusIn, Key, press, see } from './verbs.js';

/** Words no title has, so that any server finds nothing for them. */
export const NOTHING_FOUND_QUERY = 'moonlit teapot';
/** What the failed search looks for: the picture shows it beside the title. */
export const FAILED_SEARCH_QUERY = 'adventure';

const question = focusIn('#jrDialog');

/** Search with nothing typed -> the newest recent search -> Options -> whether to remove it. */
export async function navSearchRemoveQuestion(ctx) {
  await navSearchRecent(ctx);
  await search.toSuggestions();
  await press(Key.Option, { causes: question, timeout: 8000, label: 'the remove question' });
}

/** Search with nothing typed -> **Clear History** -> whether to remove every recent search. */
export async function navSearchClearQuestion(ctx) {
  await navSearchRecent(ctx);
  await search.toSuggestions();
  await search.downTo(search.clearHistory, { timeout: 15000, label: 'Clear History' });
  await press(Key.Ok, { causes: question, timeout: 8000, label: 'the Clear History question' });
}

/** Home -> Search -> a search that finds nothing -> the message that says so. */
export async function navSearchNoResults() {
  await search.openKeyboard();
  await search.typeQuery(NOTHING_FOUND_QUERY);
  await search.submit();
  // The submit hides the message the live search left, until it has its own answer.
  await see(search.helpVisible(true), { timeout: 20000, label: 'the message under the title' });
}

/** Home -> Search, with every read failing -> the message that says so, on **Try again**. */
export async function navSearchFailed() {
  await search.openKeyboard();
  await failRequests([{ prefix: 'search', kind: 'http', status: 500 }]);
  await search.typeQuery(FAILED_SEARCH_QUERY);
  await search.submit({
    arrived: (focus) => search.results.arrived(focus) || search.retry.arrived(focus),
    label: 'the submit left the keyboard',
  });
  await see(search.retry, { timeout: 20000, label: 'Try again focused' });
}
