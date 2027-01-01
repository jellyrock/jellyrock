/**
 * The player's controls outside a SyncPlay group: what they say about the video, pausing, seeking,
 * replaying, going to the next video and back, and the place the server keeps when you leave.
 */
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { arrangeVideoSeek } from '../lib/arrange.js';
import { filmWith } from '../lib/detail-content.js';
import {
  authenticate,
  findEpisodeWithNext,
  getJson,
  getLibraries,
  getUserData,
  libraryIdFor,
  markUnplayed,
  restoreUserData,
  TICKS_PER_SECOND,
  tokenHeader,
} from '../lib/jellyfin.js';
import { home, videoPlayer } from '../lib/screens/index.js';
import { fieldFrom, Key, press, read, see } from '../lib/verbs.js';

// How far from where it aimed a seek may land
const LANDING_SECONDS = 5;
// Watched after a seek, whose own report saves the place, so that only the stop's can match
const WATCHED_SECONDS = 4;
// Roku certification 4.9: how far the remote's Replay button goes back
const ROKU_REPLAY_SECONDS = { least: 10, most: 25 };
// Far outside what the Replay button does, so the two are told apart
const REPLAY_SETTING_SECONDS = 60;
const REPLAY_FROM_SECONDS = 180;

let session;
let moviesId;
/** The watch state each title had before this spec first played it, by its id. */
const found = new Map();

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  moviesId = libraryIdFor(await getLibraries(session), 'movies');
});

afterAll(async () => {
  for (const [id, state] of found) await restoreUserData(session, id, state);
});

/** Clear the watch state of `id`, so it plays from the start, and keep what it had for the end. */
async function playsFromStart(id) {
  if (!found.has(id)) found.set(id, await getUserData(session, id));
  await markUnplayed(session, id);
}

/** What the server has. A server without it must fail here, by name, not at an empty screen. */
function need(what, value) {
  if (!value) throw new Error(`player-controls setup: ${session.serverUrl} has no ${what}`);
  return value;
}

const movieWith = async (kind) =>
  need(`movie with a ${kind}`, (await filmWith(session, moviesId, kind))?.film);

/** Play `id` from Home, with the settings in `live`, and wait until it plays. */
async function play(id, label, live) {
  await playsFromStart(id);
  await home.arrive({
    session,
    locale: RTA_CONFIG.languages[0],
    label: `player-controls ${label}`,
    live,
  });
  await videoPlayer.cast(id);
  await see(videoPlayer.playing(id), { timeout: 90000, label: `${label}: playing` });
}

const positionOf = async (id) => (await videoPlayer.read(id, { at: 'position' })).at;

/** Playing on from about `seconds`. */
async function playsFrom(id, seconds, label) {
  await see(
    videoPlayer.positionIs(id, (p) => Math.abs(p - seconds) <= LANDING_SECONDS),
    { timeout: 30000, interval: 250, label },
  );
  await see(videoPlayer.playing(id), { timeout: 30000, label: `${label}, playing` });
}

/** The video goes on past where it is now. */
async function movesOn(id, label) {
  const at = await positionOf(id);
  await see(
    videoPlayer.positionIs(id, (p) => p > at),
    { timeout: 15000, label },
  );
}

/** What the open controls say about the video, by the id of each label. */
const details = (id, ...labels) =>
  videoPlayer.read(
    id,
    Object.fromEntries(
      labels.map((label) => [
        label,
        `#osd.#${label}.${/^(community|critic)/.test(label) ? 'rating' : 'text'}`,
      ]),
    ),
  );

/** A length as every screen writes it, to the nearest minute. */
const lengthOf = ({ RunTimeTicks }) => `${Math.round(RunTimeTicks / TICKS_PER_SECOND / 60)} mins`;

it('the controls name the film, and its button and the Play key both pause it and play it on', async () => {
  const film = await movieWith('rating');
  await play(film.Id, 'pause');
  await videoPlayer.openOsd(film.Id, 'the controls');
  expect(
    await details(
      film.Id,
      'videoTitle',
      'productionYear',
      'officialRating',
      'communityRating',
      'videoRunTime',
    ),
  ).toEqual({
    videoTitle: film.Name,
    productionYear: String(film.ProductionYear),
    officialRating: film.OfficialRating,
    communityRating: expect.closeTo(film.CommunityRating, 1),
    videoRunTime: lengthOf(film),
  });

  await videoPlayer.focusOsdButton('videoPlayPause');
  await press(Key.Ok, { causes: videoPlayer.paused(film.Id), label: 'paused by the button' });
  const at = await positionOf(film.Id);
  await see(
    videoPlayer.positionIs(film.Id, (p) => p === at),
    { for: 2000, label: 'the film held' },
  );
  expect(await videoPlayer.read(film.Id, { controls: '#osd.visible' }), 'they stay up').toEqual({
    controls: true,
  });
  await press(Key.Ok, { causes: videoPlayer.playing(film.Id), label: 'playing by the button' });
  await see(videoPlayer.osdIs(film.Id, false), { label: 'the controls gone' });
  await movesOn(film.Id, 'the film going on');

  // With the controls up they take the Play key, and with them hidden the player does
  for (const hidden of [false, true]) {
    const how = hidden ? 'the Play key alone' : 'the Play key, the controls up';
    await press(Key.Play, { causes: videoPlayer.paused(film.Id), label: `paused before ${how}` });
    await see(videoPlayer.osdIs(film.Id, true), { label: 'the controls up' });
    if (hidden) {
      await press(Key.Back, {
        causes: videoPlayer.osdIs(film.Id, false),
        label: 'the controls hidden',
      });
      await see(videoPlayer.paused(film.Id), { label: 'the film still paused' });
    }
    await press(Key.Play, { causes: videoPlayer.playing(film.Id), label: `playing by ${how}` });
    await movesOn(film.Id, `the film going on after ${how}`);
  }
  await videoPlayer.stop();
}, 240000);

it("a film's logo shows, a scrub plays from the time picked, and leaving keeps the place", async () => {
  const film = await movieWith('logo');
  await play(film.Id, 'seek');
  await videoPlayer.openOsd(film.Id, 'the controls');
  await see(videoPlayer.osdLogoIs(film.Id, 'ready'), { timeout: 15000, label: 'the logo drawn' });
  const { logo, drawn } = await videoPlayer.read(film.Id, {
    logo: '#osd.#videoLogo.uri',
    drawn: '#osd.#videoLogo.sceneBoundingRect()',
  });
  expect(logo, "the film's own logo").toContain(`/Items/${film.Id}/Images/Logo`);
  // One screen pixel to a pixel of the file, so it is never stretched, within its 500x300 space
  const file = await sharp(await (await fetch(logo)).arrayBuffer()).metadata();
  const { screen } = await read({ screen: 'device.uiResolution' }, { from: 'global' });
  const wide = (file.width * 1920) / screen[0];
  const tall = (file.height * 1080) / screen[1];
  expect(Math.abs(drawn.width - wide), `${drawn.width} wide`).toBeLessThanOrEqual(1);
  expect(Math.abs(drawn.height - tall), `${drawn.height} tall`).toBeLessThanOrEqual(1);
  expect(drawn.width, 'no wider than its space').toBeLessThanOrEqual(501);
  expect(drawn.height, 'no taller than its space').toBeLessThanOrEqual(301);
  await press(Key.Back, { causes: videoPlayer.osdIs(film.Id, false), label: 'the controls gone' });

  // Far enough in to step back from, and for the server to keep a place
  await arrangeVideoSeek(film.Id, REPLAY_FROM_SECONDS);
  await playsFrom(film.Id, REPLAY_FROM_SECONDS, 'three minutes in');
  for (const [key, way] of [
    [Key.Right, 1],
    [Key.Left, -1],
  ]) {
    const from = await positionOf(film.Id);
    await videoPlayer.openScrub(film.Id, key);
    const picked = await videoPlayer.scrubSeconds(film.Id);
    expect((picked - from) * way, `${key} moves from ${from} to ${picked}`).toBeGreaterThan(
      2 * LANDING_SECONDS,
    );
    await videoPlayer.submitScrub();
    await see(videoPlayer.scrubIs(film.Id, false), { timeout: 15000, label: 'the bar closed' });
    await playsFrom(film.Id, picked, `the film at the ${picked} seconds picked`);
  }

  const landed = await positionOf(film.Id);
  await see(
    videoPlayer.positionIs(film.Id, (p) => p >= landed + WATCHED_SECONDS),
    { timeout: 15000, label: 'a few more seconds watched' },
  );
  const left = await positionOf(film.Id);
  await videoPlayer.stop();
  await see(
    fieldFrom(
      'saved.seconds',
      (seconds) => seconds >= left - 1 && seconds <= left + 10,
      async () => (await getUserData(session, film.Id)).PlaybackPositionTicks / TICKS_PER_SECOND,
    ),
    { timeout: 15000, interval: 500, label: `the server keeps the place left, ${left} seconds` },
  );
}, 240000);

it("the Replay button goes back as far as Roku's own, and the replay command as far as the setting", async () => {
  const film = await movieWith('logo');
  await play(film.Id, 'replay', { playbackInstantReplaySeconds: REPLAY_SETTING_SECONDS });
  await arrangeVideoSeek(film.Id, REPLAY_FROM_SECONDS);
  await playsFrom(film.Id, REPLAY_FROM_SECONDS, 'three minutes in');

  for (const [name, replay, { least, most }] of [
    ['the Replay button', () => videoPlayer.replay(), ROKU_REPLAY_SECONDS],
    [
      'the replay command',
      () => videoPlayer.transport(film.Id, 'replay'),
      { least: REPLAY_SETTING_SECONDS, most: REPLAY_SETTING_SECONDS },
    ],
  ]) {
    const from = await positionOf(film.Id);
    await replay();
    const landed = await see(
      videoPlayer.positionIs(film.Id, (p) => p < from),
      { timeout: 15000, interval: 100, label: `${name} went back` },
    );
    expect(from - landed, `${name}, from ${from} to ${landed}`).toBeGreaterThan(least - 3);
    expect(from - landed, `${name}, from ${from} to ${landed}`).toBeLessThan(most + 5);
    await see(videoPlayer.playing(film.Id), { timeout: 30000, label: `playing after ${name}` });
  }
  await videoPlayer.stop();
}, 240000);

it('the controls name an episode, and their buttons go to the next one and back', async () => {
  const { id, nextId } = need('show with two episodes', await findEpisodeWithNext(session));
  const pair = await Promise.all(
    [id, nextId].map((episode) =>
      getJson(
        `${session.serverUrl}/Users/${session.userId}/Items/${episode}`,
        tokenHeader(session.token),
      ),
    ),
  );
  const expectNamed = async (episode) =>
    expect(await details(episode.Id, 'videoTitle', 'episodeInfo', 'videoRunTime')).toEqual({
      videoTitle: episode.SeriesName,
      episodeInfo: `S${episode.ParentIndexNumber}E${episode.IndexNumber} - ${episode.Name}`,
      videoRunTime: lengthOf(episode),
    });
  const step = async (from, buttonId, to) => {
    await videoPlayer.openOsd(from.Id, `the controls, for ${buttonId}`);
    await videoPlayer.focusOsdButton(buttonId);
    await press(Key.Ok, {
      causes: videoPlayer.playing(to.Id),
      timeout: 90000,
      label: `${to.Name} playing`,
    });
    await videoPlayer.openOsd(to.Id, `the controls of ${to.Name}`);
    await expectNamed(to);
  };
  const [first, second] = pair;

  await playsFromStart(second.Id);
  await play(first.Id, 'steps', { playbackPlayNextEpisode: 'enabled' });
  // The buttons read the queue as the controls open, so the next episode must be in it first
  await see(
    videoPlayer.queueCountIs((count) => count > 1),
    { timeout: 15000, label: 'the next episode queued' },
  );
  await videoPlayer.openOsd(first.Id, 'the controls of the first episode');
  await expectNamed(first);
  expect(await videoPlayer.previousEnabled(), 'nothing before the first episode').toBe(false);
  await step(first, 'itemNext', second);
  await step(second, 'itemBack', first);
  await videoPlayer.stop();
}, 240000);

it('a link to a stream plays from its own address, not through the server', async () => {
  const { Items } = await getJson(
    `${session.serverUrl}/Items?userId=${session.userId}&includeItemTypes=Video&recursive=true` +
      '&fields=MediaSources',
    tokenHeader(session.token),
  );
  const link = need(
    'video that links to a stream',
    Items.find(({ MediaSources: [source] = [] }) => source?.IsRemote && source.Protocol === 'Http'),
  );
  await play(link.Id, 'stream link');
  await see(
    videoPlayer.contentUrlIs(link.Id, (url) => url === link.MediaSources[0].Path),
    { label: "the link's own address playing" },
  );
  await movesOn(link.Id, 'the stream going on');
  await videoPlayer.stop();
}, 180000);
