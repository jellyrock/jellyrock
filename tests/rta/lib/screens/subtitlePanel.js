/**
 * The subtitle panel (`SubtitlePanel`) inside the item details screen. A spec arrives through
 * the registry's walks in `nav.js`: `arrive(ctx)` waits for the panel to show, whatever the
 * search answers; `arriveWithResults(ctx)` for its results, on a movie with both kinds of
 * subtitle; `arriveAtLanguages(ctx)` for its language list. It publishes no `rtaReady`, so it has
 * no `settled`, and a spec waits on the results or the status line.
 */
import {
  navSubtitleLanguages,
  navSubtitlePanel,
  navSubtitleResults,
  walkToSubtitleLanguageList,
} from '../nav.js';
import { fieldIs, focusId, focusIn, read } from '../verbs.js';

// The panel and its language list each have a `#resultsList`, so a read names the parent too.
export const subtitlePanel = Object.freeze({
  /** From Home: to a movie's details, then open the panel. */
  arrive: (ctx) => navSubtitlePanel(ctx),
  /** From Home: the panel of a movie with both kinds of subtitle, its results listed. */
  arriveWithResults: (ctx) => navSubtitleResults(ctx),
  /** From Home: that panel's language list, focus on its keyboard. */
  arriveAtLanguages: (ctx) => navSubtitleLanguages(ctx),
  /** The status line under the search controls reads `text`. */
  status: (text) => fieldIs('#statusLabel.text', (v) => v === text),
  /** A search is running: its spinner shows. Hold the answer with a `slow` rule to see it. */
  searching: fieldIs('#resultsSpinner.visible', (v) => v === true),
  /** Focus is on the Search button. */
  searchButton: focusId('searchButton', { label: 'focus on the Search button' }),
  /** Focus is on the Perfect Matches Only button. */
  perfectButton: focusId('perfectMatchButton', { label: 'focus on Perfect Matches Only' }),
  /** Perfect Matches Only is on, or off. */
  perfectOnly: (on) => fieldIs('#perfectMatchButton.isButtonSelected', (v) => v === on),
  /** The language button reads `name`. */
  language: (name) => fieldIs('#languageButton.text', (v) => v === name),
  /** The search results. */
  results: Object.freeze({
    focused: focusIn('#resultsList'),
    count: (count) =>
      fieldIs('#subtitlePanel.#resultsList.content.getChildCount()', (v) => v === count),
    shown: (shown) => fieldIs('#subtitlePanel.#resultsList.visible', (v) => v === shown),
    /** The first result is in the language `code`. */
    language: (code) =>
      fieldIs(
        '#subtitlePanel.#resultsList.content.0.threeLetterIsoLanguageName',
        (v) => v === code,
      ),
  }),
  /** "External files" under "On this item". */
  files: Object.freeze({
    focused: focusIn('#downloadedList'),
    at: (row) => fieldIs('#downloadedList.itemFocused', (v) => v === row),
  }),
  /** "In the video file" under "On this item". */
  tracks: Object.freeze({
    focused: focusIn('#embeddedList'),
    at: (row) => fieldIs('#embeddedList.itemFocused', (v) => v === row),
  }),
  /** The language list: a keyboard that filters it, and the list. */
  languages: Object.freeze({
    keyboard: focusIn('#keyboard'),
    /** The keyPath of the text typed, for the `type` verb. */
    typed: '#languagePicker.#keyboard.text',
    count: (count) =>
      fieldIs('#languagePicker.#resultsList.content.getChildCount()', (v) => v === count),
    /** Right across the keyboard's columns until focus is on the list. */
    walkToList: () => walkToSubtitleLanguageList(),
  }),
  /** How many rows each list holds, and how many it shows at once, in one batch. */
  sections: () =>
    read({
      resultRows: '#subtitlePanel.#resultsList.numRows',
      files: '#downloadedList.content.getChildCount()',
      fileRows: '#downloadedList.numRows',
      tracks: '#embeddedList.content.getChildCount()',
      trackRows: '#embeddedList.numRows',
    }),
  /** Whether the status line and the result rows show, in one batch. */
  async lines() {
    const { statusShown, resultsShown } = await read({
      statusShown: '#statusLabel.visible',
      resultsShown: '#subtitlePanel.#resultsList.visible',
    });
    return { statusShown, resultsShown };
  },
});
