/**
 * The lists the player's buttons open: each shows what the video has with the one in use checked,
 * and a pick takes effect in the video. How a list looks and moves is `dialogs.spec.js`'s.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { arrangeVideoSeek } from '../lib/arrange.js';
import { filmWith } from '../lib/detail-content.js';
import {
  authenticate,
  getJson,
  getLibraries,
  getUserData,
  libraryIdFor,
  markUnplayed,
  setPlaybackPosition,
  tokenHeader,
} from '../lib/jellyfin.js';
import { home, listDialog, overlayDialog, videoPlayer } from '../lib/screens/index.js';
import { focusId, Key, nonEmpty, press, see } from '../lib/verbs.js';

const TICKS_PER_SECOND = 10000000;
// How far a seek may land from where it aimed, with the seconds the film then plays on
const LANDING_SECONDS = { before: 5, after: 60 };
// How far before its place a restarted stream may begin: a Stick starts at the sync frame before it
const SYNC_FRAME_SECONDS = 10;
// Far enough in that a stream restarted from 0 is told from one that kept its place
const PICK_AT_SECONDS = 60;

let session;
let moviesId;
/** The watch state each title had before this spec first played it, by its id. */
const found = new Map();

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  moviesId = libraryIdFor(await getLibraries(session), 'movies');
});

afterAll(async () => {
  for (const [id, { PlaybackPositionTicks, Played, PlayCount, LastPlayedDate }] of found) {
    // The server ignores a null date on a post, so only a mark-unplayed clears one playback set
    if (LastPlayedDate === null) await markUnplayed(session, id);
    await setPlaybackPosition(session, id, PlaybackPositionTicks, {
      played: Played,
      playCount: PlayCount,
      lastPlayedDate: LastPlayedDate,
    });
  }
});

/** Clear the watch state of `id`, so it plays from the start, and keep what it had for the end. */
async function playsFromStart(id) {
  if (!found.has(id)) found.set(id, await getUserData(session, id));
  await markUnplayed(session, id);
}

/** What `pick` finds. A server without it must fail here, by name, not at a missing button. */
function need(what, value) {
  if (!value) throw new Error(`player-lists setup: ${session.serverUrl} has no ${what}`);
  return value;
}

const movieWith = async (kind, what) =>
  need(`movie with ${what}`, (await filmWith(session, moviesId, kind))?.film);

/** Play `id` from Home, with `userSettings` seeded, and wait until it plays. */
async function play(id, label, userSettings) {
  await playsFromStart(id);
  await home.arrive({
    session,
    locale: RTA_CONFIG.languages[0],
    label: `player-lists ${label}`,
    userSettings,
  });
  await videoPlayer.cast(id);
  await see(videoPlayer.playing(id), { timeout: 90000, label: `${label}: playing` });
}

/** Open the list of the player's button `buttonId`, and answer its rows. */
async function openList(id, buttonId, dialogId) {
  await videoPlayer.openOsd(id, `the controls, for ${buttonId}`);
  await videoPlayer.focusOsdButton(buttonId);
  await press(Key.Ok, { causes: listDialog.open, timeout: 10000, label: `${dialogId} open` });
  await see(overlayDialog.is(dialogId));
  return listDialog.rows();
}

/** Pick row `row` of the open list. It closes, and focus goes back to the button. */
async function pick(row, buttonId) {
  await listDialog.focusRow(row, `row ${row} of ${buttonId}`);
  await press(Key.Ok, { causes: overlayDialog.closed, timeout: 10000, label: 'the list closed' });
}

/** The open list has row `row` checked and focused. Back then closes it and changes nothing. */
async function expectInUse(row, what) {
  await see(
    listDialog.focused((focused) => focused === row),
    { label: `focus on ${what}` },
  );
  expect(await listDialog.rowSelected(row), `${what} is checked`).toBe(true);
  await press(Key.Back, { causes: overlayDialog.closed, timeout: 10000, label: 'Back closed it' });
}

/** The stream restarts for a pick where it was: never back at the start, never far ahead. */
const resumesNear = (id, position) =>
  videoPlayer.positionIs(id, (p) => p >= position - SYNC_FRAME_SECONDS && p <= position + 60);

it('the chapter list checks the chapter playing now, and a pick plays from its start', async () => {
  const film = await movieWith('chapters', 'two chapters');
  const names = film.Chapters.map((chapter) => chapter.Name);
  const picked = Math.min(2, names.length - 1);
  const start = film.Chapters[picked].StartPositionTicks / TICKS_PER_SECOND;
  const openChapters = () => openList(film.Id, 'chapterList', 'player-chapter-picker');

  await play(film.Id, 'chapters');
  expect(await openChapters(), "the list's rows").toEqual(names);
  await see(
    listDialog.focused((row) => row === 0),
    { label: 'focus on the first chapter' },
  );
  expect(await listDialog.rowSelected(0), 'the first chapter is checked').toBe(true);

  await pick(picked, 'chapterList');
  await see(focusId('chapterList'), { timeout: 8000, label: 'focus back on the chapters button' });
  await see(
    videoPlayer.positionIs(
      film.Id,
      (p) => p >= start - LANDING_SECONDS.before && p <= start + LANDING_SECONDS.after,
    ),
    { timeout: 30000, label: `the film at ${start} seconds, where ${names[picked]} starts` },
  );
  await see(videoPlayer.playing(film.Id), { timeout: 30000, label: 'the film playing on' });

  await openChapters();
  expect(await listDialog.rowSelected(0), 'the first chapter is no longer checked').toBe(false);
  await expectInUse(picked, 'the picked chapter');
  await see(focusId('chapterList'), { timeout: 8000, label: 'focus back on the chapters button' });
  await videoPlayer.stop();
}, 240000);

it('a film starts on its main audio track, never the commentary, and a pick plays the one picked', async () => {
  const film = await movieWith('namedAudioTracks', 'several audio tracks, one with a name');
  const audio = film.MediaStreams.filter((s) => s.Type === 'Audio');
  const commentary = need(
    'commentary track on that movie',
    audio.find((s) => /commentary/i.test(s.Title ?? '')),
  );
  const main = need(
    "main track in the commentary's language",
    audio.find((s) => s !== commentary && s.Language === commentary.Language),
  );
  const openAudio = () => openList(film.Id, 'showAudioMenu', 'player-audio-picker');
  const rowOf = (rows, track) => rows.findIndex((row) => row.startsWith(track.Title));
  // The server's address for the stream names the track it carries
  const carries = (track) =>
    videoPlayer.contentUrlIs(film.Id, (url) => url.includes(`AudioStreamIndex=${track.Index}&`));

  // The language decides, so the file's own default track cannot hide a commentary pick
  await play(film.Id, 'audio', {
    playbackPlayDefaultAudioTrack: 'disabled',
    playbackAudioLanguagePreference: 'custom',
    playbackAudioLanguageCustom: commentary.Language,
  });
  await see(carries(main), { label: 'the stream carries the main track' });
  await arrangeVideoSeek(film.Id, PICK_AT_SECONDS);
  await see(resumesNear(film.Id, PICK_AT_SECONDS), { timeout: 30000, label: 'a minute in' });

  const rows = await openAudio();
  expect(await listDialog.rowSelected(rowOf(rows, main)), 'the main track is checked').toBe(true);
  await pick(rowOf(rows, commentary), 'showAudioMenu');
  await see(carries(commentary), { timeout: 30000, label: 'the stream carries the commentary' });
  await see(videoPlayer.playing(film.Id), { timeout: 60000, label: 'playing the commentary' });
  await see(resumesNear(film.Id, PICK_AT_SECONDS), { label: 'the film where it was' });

  await openAudio();
  await expectInUse(rowOf(rows, commentary), 'the commentary');
  await videoPlayer.stop();
}, 240000);

it("a subtitle file picked is drawn with the server's font, None turns it off, and a built-in one plays", async () => {
  const film = await movieWith('subtitles', 'several subtitle tracks');
  const subtitles = film.MediaStreams.filter((s) => s.Type === 'Subtitle');
  const openSubtitles = () => openList(film.Id, 'showSubtitleMenu', 'player-subtitle-picker');
  // Only a row for a file says External: locale/custom/en_US.json LabelExternalSubtitle
  const isFile = (row) => row.includes('External');
  const selected = async () => {
    const { index } = await videoPlayer.read(film.Id, { index: 'selectedSubtitle' });
    return need(
      'subtitle track with the picked index',
      subtitles.find((s) => s.Index === index),
    );
  };

  await play(film.Id, 'subtitles', { playbackSubsCustom: 'true' });
  const rows = await openSubtitles();
  expect(rows, 'None, and a row for each subtitle').toHaveLength(subtitles.length + 1);
  const file = rows.findLastIndex(isFile);
  const builtIn = rows.findLastIndex((row, i) => i > 0 && !isFile(row));
  expect(file, 'a row for a subtitle file').toBeGreaterThan(0);
  expect(builtIn, 'a row for a built-in subtitle').toBeGreaterThan(0);

  await pick(file, 'showSubtitleMenu');
  await see(
    videoPlayer.subtitleUrlIs(film.Id, (url) => url !== ''),
    { timeout: 10000 },
  );
  const picked = await selected();
  expect(picked.IsExternal, 'the picked track is a file').toBe(true);
  await see(
    videoPlayer.subtitleUrlIs(film.Id, (url) => url.includes(`/Subtitles/${picked.Index}/`)),
    { timeout: 10000, label: 'the picked file loaded' },
  );
  // Back to the start, where its lines are
  await arrangeVideoSeek(film.Id, 0);
  await see(videoPlayer.drawnSubtitle(nonEmpty), { timeout: 30000, label: 'a line drawn' });
  expect(await videoPlayer.drawnSubtitleFont(), "the server's font").toBe('tmp:/font');

  await openSubtitles();
  await pick(0, 'showSubtitleMenu');
  await see(videoPlayer.subtitlesDrawn(false), { timeout: 10000, label: 'no line drawn' });
  expect(
    await videoPlayer.read(film.Id, { index: 'selectedSubtitle', captions: 'globalCaptionMode' }),
    'None turns subtitles off',
  ).toEqual({ index: -1, captions: 'Off' });

  await openSubtitles();
  await pick(builtIn, 'showSubtitleMenu');
  await see(
    videoPlayer.subtitleUrlIs(film.Id, (url) => url !== ''),
    { timeout: 10000 },
  );
  const played = await selected();
  expect(played.IsExternal, 'the picked track is built in').toBe(false);
  await see(
    videoPlayer.rokuSubtitleIs(film.Id, (url) => url.includes(`/Subtitles/${played.Index}/`)),
    { timeout: 20000, label: "the Roku's own subtitle track is the picked one" },
  );

  await openSubtitles();
  await expectInUse(builtIn, 'the built-in subtitle');
  await videoPlayer.stop();
}, 240000);

it('a version picked plays from the same place, and the next episode plays in it too', async () => {
  const height = (source) => source.MediaStreams.find((s) => s.Type === 'Video')?.Height;
  const { Items: episodes } = await getJson(
    `${session.serverUrl}/Items?userId=${session.userId}&includeItemTypes=Episode&recursive=true` +
      '&sortBy=SeriesSortName,ParentIndexNumber,IndexNumber&fields=MediaSources',
    tokenHeader(session.token),
  );
  // The version to pick is one the next episode has too, and is not what either plays by itself
  const sameVersion = (a, b) =>
    a.SeriesId === b?.SeriesId && a.MediaSources.length > 1 && b.MediaSources.length > 1
      ? b.MediaSources.slice(1).find((s) => height(s) === height(a.MediaSources[1]))
      : undefined;
  const at = episodes.findIndex((episode, i) => sameVersion(episode, episodes[i + 1]));
  need('show with two episodes in a row that have the same two versions', at >= 0);
  const [episode, next] = episodes.slice(at, at + 2);
  const version = episode.MediaSources[1].Id;
  const openVersions = () => openList(episode.Id, 'showVideoSourceMenu', 'player-version-picker');
  const playsVersion = (id, source) => videoPlayer.sourceIs(id, (s) => s === source);

  await playsFromStart(next.Id);
  await play(episode.Id, 'versions');
  await see(playsVersion(episode.Id, episode.MediaSources[0].Id), { label: 'the first version' });
  await arrangeVideoSeek(episode.Id, PICK_AT_SECONDS);
  await see(resumesNear(episode.Id, PICK_AT_SECONDS), { timeout: 30000, label: 'a minute in' });

  expect(await openVersions(), 'a row for each version').toHaveLength(episode.MediaSources.length);
  await pick(1, 'showVideoSourceMenu');
  await see(playsVersion(episode.Id, version), { timeout: 10000, label: 'the picked version' });
  await see(videoPlayer.reloaded(episode.Id), { timeout: 60000, label: 'the version loaded' });
  await see(videoPlayer.playing(episode.Id), { timeout: 60000, label: 'the version playing' });
  await see(resumesNear(episode.Id, PICK_AT_SECONDS), { label: 'the episode where it was' });
  await openVersions();
  await expectInUse(1, 'the picked version');

  await videoPlayer.openOsd(episode.Id, 'the controls, for the next episode');
  await videoPlayer.focusOsdButton('itemNext');
  await press(Key.Ok, {
    causes: videoPlayer.playing(next.Id),
    timeout: 90000,
    label: 'the next episode playing',
  });
  await see(playsVersion(next.Id, sameVersion(episode, next).Id), { label: 'in the same version' });
  await videoPlayer.stop();
}, 240000);
