/**
 * The lists the player's buttons open: each shows what the video has with the one in use checked,
 * and a pick takes effect in the video. How a list looks and moves is `dialogs.spec.js`'s.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { filmWith } from '../lib/detail-content.js';
import {
  authenticate,
  getLibraries,
  getUserData,
  libraryIdFor,
  markUnplayed,
  setPlaybackPosition,
} from '../lib/jellyfin.js';
import { home, listDialog, overlayDialog, videoPlayer } from '../lib/screens/index.js';
import { focusId, Key, press, see } from '../lib/verbs.js';

const TICKS_PER_SECOND = 10000000;
// How far a seek may land from where it aimed, with the seconds the film then plays on
const LANDING_SECONDS = { before: 5, after: 60 };

let session;
let film;
let watchState;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  const moviesId = libraryIdFor(await getLibraries(session), 'movies');
  film = (await filmWith(session, moviesId, 'chapters'))?.film;
  if (!film) {
    throw new Error(
      `player-lists setup: no movie on ${session.serverUrl} has two chapters, so there is no list to open`,
    );
  }
  // From the start, so the chapter the test picks is not the one a saved place resumes in
  watchState = await getUserData(session, film.Id);
  await markUnplayed(session, film.Id);
});

afterAll(async () => {
  if (!watchState) return;
  const { PlaybackPositionTicks, Played, PlayCount, LastPlayedDate } = watchState;
  // The server ignores a null date on a post, so only a mark-unplayed clears one playback set
  if (LastPlayedDate === null) await markUnplayed(session, film.Id);
  await setPlaybackPosition(session, film.Id, PlaybackPositionTicks, {
    played: Played,
    playCount: PlayCount,
    lastPlayedDate: LastPlayedDate,
  });
});

async function openChapters() {
  await videoPlayer.focusOsdButton('chapterList');
  await press(Key.Ok, { causes: listDialog.open, timeout: 10000, label: 'the chapter list open' });
  await see(overlayDialog.is('player-chapter-picker'));
}

it('the chapter list checks the chapter playing now, and a pick plays from its start', async () => {
  const names = film.Chapters.map((chapter) => chapter.Name);
  const picked = Math.min(2, names.length - 1);
  const start = film.Chapters[picked].StartPositionTicks / TICKS_PER_SECOND;

  await home.arrive({ session, locale: RTA_CONFIG.languages[0], label: 'player-lists chapters' });
  await videoPlayer.cast(film.Id);
  await see(videoPlayer.playing(film.Id), { timeout: 90000, label: 'the film playing' });
  await videoPlayer.openOsd(film.Id, 'the controls open');

  await openChapters();
  expect(await listDialog.rows(), "the list's rows").toEqual(names);
  await see(
    listDialog.focused((row) => row === 0),
    { label: 'focus on the first chapter' },
  );
  expect(await listDialog.rowSelected(0), 'the first chapter is checked').toBe(true);

  await listDialog.focusRow(picked, `chapter ${names[picked]}`);
  await press(Key.Ok, { causes: overlayDialog.closed, timeout: 10000, label: 'the list closed' });
  await see(focusId('chapterList'), { timeout: 8000, label: 'focus back on the chapters button' });
  await see(
    videoPlayer.positionIs(
      film.Id,
      (p) => p >= start - LANDING_SECONDS.before && p <= start + LANDING_SECONDS.after,
    ),
    { timeout: 30000, label: `the film at ${start} seconds, where ${names[picked]} starts` },
  );
  await see(videoPlayer.playing(film.Id), { timeout: 30000, label: 'the film playing on' });

  await videoPlayer.openOsd(film.Id, 'the controls open again');
  await openChapters();
  await see(
    listDialog.focused((row) => row === picked),
    { label: 'focus on the picked chapter' },
  );
  expect(await listDialog.rowSelected(picked), 'the picked chapter is checked').toBe(true);
  expect(await listDialog.rowSelected(0), 'the first chapter is no longer checked').toBe(false);

  await press(Key.Back, { causes: overlayDialog.closed, timeout: 10000, label: 'Back closed it' });
  await see(focusId('chapterList'), { timeout: 8000, label: 'focus back on the chapters button' });
  await videoPlayer.stop();
}, 240000);
