/**
 * What Home and an item's page show for a viewer's history, and Home in the order the viewer set
 * in the web client. Each case makes its own account (`newViewer`) and gives it exactly the
 * history it names, so a row's contents are known. Dates are set from now, so they never age.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import {
  authenticate,
  getJson,
  setHomeSections,
  setPlaybackPosition,
  tokenHeader,
} from '../lib/jellyfin.js';
import { deepLink } from '../lib/launch.js';
import { home, itemDetails, listDialog, overhang, overlayDialog } from '../lib/screens/index.js';
import { fieldIs, Key, press, read, see } from '../lib/verbs.js';
import { canMakeViewer, NEEDS_ADMIN, newViewer, retireViewer } from '../lib/viewer.js';

const LOCALE = RTA_CONFIG.languages[0];
const DAY_MS = 86_400_000;
// Rows of Home's menu and of the two lists it opens (home-page-settings.spec.js reads them all).
const MAX_DAYS = { menuRow: 3, firstRow: 'No limit', days30: 3, days60: 4 };
const REWATCHING = { menuRow: 4, firstRow: 'Disabled', enabled: 1 };

let admin;
let mayMakeViewer;
let show; // the first show with two or more regular episodes: { id, episodes }
let film; // the first film with two versions: { id, versions }

async function items(session, pathAndQuery) {
  const answer = await getJson(`${session.serverUrl}${pathAndQuery}`, tokenHeader(session.token));
  return answer.Items;
}

beforeAll(async () => {
  admin = await authenticate(RTA_CONFIG.server);
  mayMakeViewer = await canMakeViewer(admin);
  if (!mayMakeViewer) return;
  const query = `/Items?userId=${admin.userId}&recursive=true&sortBy=SortName`;
  for (const { Id } of await items(admin, `${query}&includeItemTypes=Series`)) {
    const all = await items(admin, `/Shows/${Id}/Episodes?userId=${admin.userId}`);
    const episodes = all.filter((e) => e.ParentIndexNumber > 0 && e.IndexNumber > 0);
    if (episodes.length > 1) {
      show = { id: Id, episodes };
      break;
    }
  }
  const films = await items(admin, `${query}&includeItemTypes=Movie&fields=MediaSources`);
  const found = films.find((f) => f.MediaSources?.length > 1);
  if (found) film = { id: found.Id, versions: found.MediaSources };
});

afterAll(async () => {
  if (mayMakeViewer) await retireViewer(admin);
});

/** A new account for a case, or a skip when this user can't make one or the server lacks `content`. */
async function viewerFor(testCtx, content, what) {
  if (!mayMakeViewer) testCtx.skip(NEEDS_ADMIN);
  if (!content) testCtx.skip(`the server has no ${what}`);
  return newViewer(admin);
}

/** Mark an episode watched `daysAgo` days ago, `times` times in all. */
const watch = (viewer, episode, { daysAgo = 0, times = 1 } = {}) =>
  setPlaybackPosition(viewer, episode.Id, 0, {
    played: true,
    playCount: times,
    lastPlayedDate: new Date(Date.now() - daysAgo * DAY_MS).toISOString(),
  });

/**
 * Stop a video 40% of the way in. Returns the position. It carries a date, as real playback does:
 * without one, Jellyfin does not list that version first.
 */
async function stopPartway(viewer, { Id, RunTimeTicks }) {
  const ticks = Math.round(RunTimeTicks * 0.4);
  await setPlaybackPosition(viewer, Id, ticks, { lastPlayedDate: new Date().toISOString() });
  return ticks;
}

/** Home, signed in as `viewer` by a cold start, since the account is new. */
const openHome = (viewer, label, userSettings) =>
  home.arrive({ session: viewer, locale: LOCALE, label, userSettings, fresh: 'a new account' });

const hasNextUp = home.rows((snap) => home.row(snap, 'nextup')?.items > 0, 'Next Up on Home');
const noNextUp = home.rows((snap) => !home.row(snap, 'nextup'), 'no Next Up on Home');

/** The ids of the items in Next Up, in order. */
async function nextUpIds() {
  const { rows } = await see(hasNextUp, { timeout: 20000 });
  const index = rows.findIndex((row) => row.sectionId === 'nextup');
  expect(index, 'Home has a Next Up row').toBeGreaterThan(-1);
  const path = `${await home.listId()}.content.${index}`;
  const ids = Array.from({ length: rows[index].items }, (_, i) => [`i${i}`, `${path}.${i}.id`]);
  return Object.values(await read(Object.fromEntries(ids)));
}

/** Pick row `row` of a setting's list in Home's menu. */
async function pickOnHome(label, { menuRow, firstRow }, row) {
  await overhang.walkTo('settingsIcon', `the gear, for ${label}`);
  await press(Key.Ok, { causes: listDialog.pageMenu });
  await listDialog.walkTo(menuRow, `${label}: the menu row`);
  await press(Key.Ok, { causes: listDialog.firstRow((t) => t === firstRow), timeout: 10000 });
  await listDialog.walkTo(row, `${label}: the list row`);
  await press(Key.Ok, { causes: overlayDialog.closed });
}

/** Open an item's page, and read its Resume button and version. */
async function resumeOnPage(id, label) {
  await deepLink(id, { causes: fieldIs('itemId', (v) => v === id), timeout: 25000, label });
  return itemDetails.resume(label);
}

it('Next Up holds the next episode of a show in progress, and its page resumes there', async (testCtx) => {
  const viewer = await viewerFor(testCtx, show, 'show with two episodes');
  const [first, second] = show.episodes;
  await watch(viewer, first);

  await openHome(viewer, 'a show in progress');
  expect(await nextUpIds(), 'the next episode, and nothing else').toEqual([second.Id]);

  const { text } = await resumeOnPage(show.id, "the show's page");
  expect(text).toBe(`Resume S${second.ParentIndexNumber}E${second.IndexNumber}`);
});

it('Max Days Next Up drops a show last watched before the limit, and brings it back', async (testCtx) => {
  const viewer = await viewerFor(testCtx, show, 'show with two episodes');
  const [first, second] = show.episodes;
  await watch(viewer, first, { daysAgo: 40 });

  await openHome(viewer, 'a show watched 40 days ago');
  expect(await nextUpIds(), 'with no limit').toEqual([second.Id]);

  await pickOnHome('30 days', MAX_DAYS, MAX_DAYS.days30);
  await see(noNextUp, { timeout: 20000 });

  await pickOnHome('60 days', MAX_DAYS, MAX_DAYS.days60);
  expect(await nextUpIds(), 'at 60 days').toEqual([second.Id]);
});

it('Rewatching Next Up adds the next episode of a show being watched again', async (testCtx) => {
  const viewer = await viewerFor(testCtx, show, 'show with two episodes');
  const [first, second] = show.episodes;
  for (const episode of show.episodes) await watch(viewer, episode, { daysAgo: 10 });
  await watch(viewer, first, { times: 2 });

  await openHome(viewer, 'a show being watched again');
  await see(noNextUp);

  await pickOnHome('Rewatching', REWATCHING, REWATCHING.enabled);
  expect(await nextUpIds()).toEqual([second.Id]);
});

/** The kinds of Home's rows in order, with the Recently Added rows as one. */
async function rowKinds() {
  const { rows } = await see(hasNextUp, { timeout: 20000 });
  const kinds = rows.map(({ sectionId }) => sectionId.replace(/^latest_.*/, 'latest'));
  return kinds.filter((kind, i) => kind !== kinds[i - 1]);
}

it("Home follows the web client's order, and the app's own with the setting off", async (testCtx) => {
  const viewer = await viewerFor(testCtx, show && film, 'show with two episodes and a film');
  await watch(viewer, show.episodes[0]);
  await stopPartway(viewer, film.versions[0]);
  await setHomeSections(viewer, ['nextup', 'latestmedia', 'resume', 'smalllibrarytiles']);

  await openHome(viewer, "the web client's order");
  expect(await rowKinds()).toEqual(['nextup', 'latest', 'resume', 'library']);

  await openHome(viewer, "the app's own order", { uiHomeUseWebArrangement: 'false' });
  expect((await rowKinds()).slice(0, 3)).toEqual(['library', 'resume', 'nextup']);
});

it('a film with two versions opens on the one in progress, at its position', async (testCtx) => {
  if (parseInt(admin.serverVersion, 10) < 12)
    testCtx.skip('Jellyfin keeps one position below 12.0');
  const viewer = await viewerFor(testCtx, film, 'film with two versions');
  const [first, second] = film.versions;
  const ticks = await stopPartway(viewer, second);

  await openHome(viewer, 'a second version in progress');
  const { text, positionTicks, versionId } = await resumeOnPage(film.id, "the film's page");
  expect(versionId, `not ${first.Name}, the first version`).toBe(second.Id);
  expect(text).toBe('Resume');
  expect(positionTicks).toBe(ticks);
});
