/**
 * Deleting an item from its page waits for the server, so the library it came from loads again
 * without it. Before, the page closed on the press, and a server still deleting listed the item to
 * the library's reload, which kept it.
 *
 * Every case deletes, or fails to delete, a film the test server's own plugin makes for it, never
 * one of the library's: a case that went wrong would lose it for good. The account is made for the
 * spec too, so no right to delete is left on the one the other specs use. Both need an
 * administrator and the plugin, so the cases skip where either is missing, as on the demo server.
 */
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import {
  authenticate,
  deleteRequest,
  findMovie,
  getLibraries,
  isRequestError,
  libraryIdFor,
  postJson,
  tokenHeader,
} from '../lib/jellyfin.js';
import { failRequests, heldRequests } from '../lib/failRequests.js';
import { appWait, home, itemDetails, libraryGrid, overlayDialog } from '../lib/screens/index.js';
import { focusText, Key, press, see, toast } from '../lib/verbs.js';
import { canMakeViewer, NEEDS_ADMIN, newViewer, removeViewer } from '../lib/viewer.js';

const LOCALE = RTA_CONFIG.languages[0];
// locale/custom/en_US.json ButtonDelete, ErrorFailedToDeleteItem and ErrorDeleteItemNoAnswer.
const DELETE_LABEL = 'Delete';
const REFUSED = 'Failed to delete item';
const NO_ANSWER = "The server didn't answer. The item may still be deleted.";
// The request JRScene.deleteItem sends.
const DELETE_REQUEST = 'deleteItem-';
// Long enough to look at the page while it waits, short enough to wait out.
const HELD_MS = 8000;

let admin;
let viewer;
let libraries;
let skipReason = null;
let film; // the film the case may delete: { id, index }
let fresh = 'a new account'; // the first case needs a cold start; the rest share it

/** Make a film the plugin gives away, or answer null on a server without the plugin. */
async function makeThrowawayFilm() {
  const headers = { ...tokenHeader(admin.token), 'Content-Type': 'application/json' };
  try {
    return await postJson(`${admin.serverUrl}/JellyRockTestFixtures/ThrowawayFilm`, headers, {});
  } catch (e) {
    if (isRequestError(e) && e.status === 404) return null;
    throw e;
  }
}

const onServer = async (made) => {
  const found = await findMovie(viewer, made.name, { parentId: libraryIdFor(libraries, 'movies') });
  return found.id === made.id;
};

beforeAll(async () => {
  admin = await authenticate(RTA_CONFIG.server);
  if (!(await canMakeViewer(admin))) {
    skipReason = NEEDS_ADMIN;
    return;
  }
  viewer = await newViewer(admin, { EnableContentDeletion: true });
  libraries = await getLibraries(viewer);
});

beforeEach(async (testCtx) => {
  film = null;
  if (skipReason) testCtx.skip(skipReason);
  const made = await makeThrowawayFilm();
  if (!made) testCtx.skip('the server has no plugin that makes a film to delete');
  film = { id: made.Id, name: made.Name };
  const found = await findMovie(viewer, made.Name, { parentId: libraryIdFor(libraries, 'movies') });
  expect(found.id, 'the new film is in the Movies library').toBe(made.Id);
  film.index = found.index;

  return async () => {
    if (film && (await onServer(film))) await deleteRequest(viewer, `/Items/${film.id}`);
  };
});

afterAll(async () => {
  if (viewer) await removeViewer(admin);
});

/** Open the film's page from the Movies library, and confirm Delete under `rules`. */
async function confirmDelete(rules, { causes, label }) {
  await home.arrive({ session: viewer, locale: LOCALE, label: 'delete-item', fresh });
  fresh = null;
  await itemDetails.arrive({
    kind: 'movie',
    ctx: { libraries, heroIndex: film.index, heroId: film.id, session: viewer },
  });
  expect((await itemDetails.identity()).id, "the new film's page").toBe(film.id);
  await failRequests(rules);
  await askToDelete({ causes, label });
}

/** Press Delete on the page and choose Delete in its question. */
async function askToDelete({ causes, label }) {
  await itemDetails.chooseAction('deleteButton', DELETE_LABEL, {
    causes: overlayDialog.is('delete-item-confirm'),
    timeout: 10000,
    label: 'the question opened',
  });
  await press(Key.Right, {
    causes: focusText(DELETE_LABEL, { within: '#buttonRow' }),
    label: 'the focus is on Delete',
  });
  await press(Key.Ok, { causes, timeout: 10000, label });
}

const held = { causes: heldRequests(1), label: 'the delete is on a pool slot' };
const slow = [{ prefix: DELETE_REQUEST, kind: 'slow', ms: HELD_MS, times: 1 }];

/** The page is on show with the remote on its buttons, and no wait is open. */
async function expectPageBack(label) {
  await see(appWait.spinnerGone, { timeout: 5000, label: `no spinner once ${label}` });
  expect(await itemDetails.shown.met(), 'still on ItemDetails').toBe(true);
  expect(await appWait.screenShows(), 'the page is on show').toBe(true);
  await see(itemDetails.buttons, { timeout: 3000, label: `the buttons have the focus: ${label}` });
}

const gridIds = async () => {
  await see(libraryGrid.shown, { timeout: 15000, label: 'back on the Movies library' });
  await libraryGrid.settled({ label: 'the Movies library loaded again' });
  return libraryGrid.ids();
};

it('Delete holds the page until the server answers, then the library is without the film', async () => {
  await confirmDelete(slow, held);
  expect(await itemDetails.shown.met(), 'still on ItemDetails').toBe(true);
  expect(await appWait.screenShows(), 'the page is hidden while the delete runs').toBe(false);
  await see(appWait.holdsRemote, { timeout: 3000, label: 'the wait holds the remote' });

  await see(libraryGrid.shown, { timeout: HELD_MS + 10000, label: 'the page closed by itself' });
  expect(await gridIds(), 'the library without the film').not.toContain(film.id);
  expect(await onServer(film), 'the film on the server').toBe(false);
});

it('Back during a delete shows the page again, and the delete still finishes', async () => {
  await confirmDelete(slow, held);
  await press(Key.Back, {
    causes: appWait.spinnerGone,
    timeout: 5000,
    label: 'Back ended the wait',
  });
  await expectPageBack('Back ended the wait');

  await see(heldRequests(0), { timeout: HELD_MS + 5000, label: 'the delete was answered' });
  await expectPageBack('the late answer arrived');
  await press(Key.Back, {
    causes: libraryGrid.shown,
    timeout: 15000,
    label: 'Back to the library',
  });
  expect(await gridIds(), 'the library without the film').not.toContain(film.id);
  expect(await onServer(film), 'the film on the server').toBe(false);
});

it('a delete that is refused or gets no answer keeps the page and says so', async () => {
  await confirmDelete([{ prefix: DELETE_REQUEST, kind: 'http', status: 500, times: 1 }], {
    causes: toast(REFUSED),
    label: 'the refusal toast',
  });
  await expectPageBack('the server refused');

  await failRequests([{ prefix: DELETE_REQUEST, kind: 'timeout', times: 1 }]);
  await askToDelete({ causes: toast(NO_ANSWER), label: 'the no-answer toast' });
  await expectPageBack('no answer came');

  expect(await onServer(film), 'the film on the server').toBe(true);
  await press(Key.Back, {
    causes: libraryGrid.shown,
    timeout: 15000,
    label: 'Back to the library',
  });
  expect(await gridIds(), 'the library with the film').toContain(film.id);
});
