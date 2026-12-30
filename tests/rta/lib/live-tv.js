/**
 * What the Live TV screens and specs ask the server: which channel or program a screen opens,
 * chosen by what it has, what the guide and the rows must then list, and a recording a test makes
 * for itself. A nav and the screen's `requires` gate choose through the same call, so they cannot
 * disagree about what a screen shows.
 */
import { channelStops } from './fixture-contract.js';
import { deleteRequest, getJson, postJson, tokenHeader } from './jellyfin.js';
import { waitFor } from './steps.js';

const MINUTE_MS = 60 * 1000;
/** A page loaded before a program ended may be checked after it, so a check accepts both. */
export const JUST_ENDED_MS = 5 * MINUTE_MS;
// Recorded past the program's end, so a run that starts late in the hour is not cut short.
const PAST_END_SECONDS = 900;

const get = (session, path) => getJson(`${session.serverUrl}/${path}`, tokenHeader(session.token));
const list = async (session, path) => (await get(session, `LiveTv/${path}`)).Items;

/** The Live TV channels the account sees, in the guide's order. */
export const channels = (session) =>
  list(session, `Channels?userId=${session.userId}&sortBy=SortName&sortOrder=Ascending`);

/** One program or recording as its page loads it. */
export const itemOf = (session, id) => get(session, `Users/${session.userId}/Items/${id}`);

/** The programs on between `from` and `to`, with their descriptions, on one channel or on all. */
export async function programsBetween(session, { from, to = from, channelId } = {}) {
  const at = (ms) => new Date(ms).toISOString();
  return list(
    session,
    `Programs?userId=${session.userId}&minEndDate=${at(from)}&maxStartDate=${at(to)}` +
      `&sortBy=StartDate&fields=Overview${channelId ? `&channelIds=${channelId}` : ''}`,
  );
}

/** The programs on now, and those that ended while a screen that showed them was being checked. */
export const programsOn = (session, { channelId } = {}) =>
  programsBetween(session, { from: Date.now() - JUST_ENDED_MS, to: Date.now(), channelId });

/**
 * Of `programs`, the series on at `now` on the first of `guide`'s channels that has one. It must
 * have a description, which is how a nav tells that its details have loaded.
 */
export function firstSeriesOn(guide, programs, now = Date.now()) {
  const isOn = ({ StartDate, EndDate }) =>
    Date.parse(StartDate) <= now && now < Date.parse(EndDate);
  for (const { Id } of guide) {
    const found = programs.find((p) => p.ChannelId === Id && p.IsSeries && p.Overview && isOn(p));
    if (found) return found;
  }
  return null;
}

/** The series on now on the first channel that has one, or `null`. */
export const seriesOnNow = async (session) =>
  firstSeriesOn(await channels(session), await programsOn(session));

/** The channel that stops sending after a few seconds, or `null`. */
export async function stoppingChannel(session) {
  for (const channel of await channels(session)) {
    const info = await get(session, `Items/${channel.Id}/PlaybackInfo?userId=${session.userId}`);
    if (channelStops(info)) return channel;
  }
  return null;
}

/** The series on now on the first channel that keeps playing, or `null`. */
export async function seriesToWatch(session) {
  const stops = await stoppingChannel(session);
  const guide = (await channels(session)).filter(({ Id }) => Id !== stops?.Id);
  return firstSeriesOn(guide, await programsOn(session));
}

/**
 * The two presses that leave the channel `from` and come back to it, each with the player button
 * it uses and the `channelId` it plays. `guide` is in the order the buttons step through, which
 * wraps at both ends. They go by way of a neighbor that keeps playing, so not `stopsId`.
 */
export function thereAndBack(guide, from, stopsId) {
  const at = guide.findIndex(({ Id }) => Id === from);
  const previous = guide.at(at - 1).Id;
  const next = guide[(at + 1) % guide.length].Id;
  return previous === stopsId
    ? [
        { button: 'itemNext', channelId: next },
        { button: 'itemBack', channelId: from },
      ]
    : [
        { button: 'itemBack', channelId: previous },
        { button: 'itemNext', channelId: from },
      ];
}

const holds = (text, words) => (text ?? '').toLowerCase().includes(words.toLowerCase());

/**
 * The channel ids a voice search for `words` keeps at `at`, the named ones first: the rule of
 * `guideVoice.channelsFor()`, worked out from the server's own answer. `soonMs` is how far ahead a
 * program may start.
 */
export function channelsMatching(words, { guide, programs, at, soonMs }) {
  const showing = new Set(
    programs
      .filter((p) => Date.parse(p.EndDate) >= at && Date.parse(p.StartDate) <= at + soonMs)
      .filter((p) => holds(p.Name, words))
      .map((p) => p.ChannelId),
  );
  const isNamed = (c) => holds(c.Name, words) || holds(c.ChannelNumber, words);
  const named = guide.filter(isNamed);
  const others = guide.filter((c) => !isNamed(c) && showing.has(c.Id));
  return [...named, ...others].map((c) => c.Id);
}

/** The channel ids a voice search for `words` keeps now. */
export async function voiceMatches(session, words, soonMs) {
  const at = Date.now();
  const programs = await programsBetween(session, { from: at, to: at + soonMs });
  return channelsMatching(words, { guide: await channels(session), programs, at, soonMs });
}

// The app moves a bar once a minute (`JRRowList`), and the Roku's clock is not the server's.
const BAR_STALE_MS = 90 * 1000;

/**
 * What is wrong with the progress bars of a row of programs, or `null`. `tiles` holds each tile's
 * program `id` and the `percent` its bar shows, `undefined` when it has none, and `programs` is
 * what the server says is on. A program that began moments ago may have no bar yet.
 */
export function barProblem(tiles, programs, now = Date.now()) {
  if (tiles.length === 0) return { empty: true };
  const wrong = [];
  for (const { id, percent } of tiles) {
    const program = programs.find((p) => p.Id === id);
    if (!program) {
      wrong.push({ id, percent, program: 'not on now' });
      continue;
    }
    const start = Date.parse(program.StartDate);
    const share = (ms) => ((ms - start) / (Date.parse(program.EndDate) - start)) * 100;
    const [least, most] = [share(now - BAR_STALE_MS), share(now + BAR_STALE_MS)];
    // Past its end a program has no bar until the row loads again
    const mayHaveNone = least <= 0 || most >= 100;
    const fits = percent === undefined ? mayHaveNone : percent >= least && percent <= most;
    if (!fits) wrong.push({ id, percent, least, most });
  }
  return wrong.length ? { wrong } : null;
}

/** The recordings in progress that the account sees. */
export const recordingsInProgress = (session) =>
  list(session, `Recordings?userId=${session.userId}&isInProgress=true`);

const TIMER_KINDS = Object.freeze(['SeriesTimers', 'Timers']);

/** The ids of the timers the server holds, by kind. */
export async function timerIds(session) {
  const ids = {};
  for (const kind of TIMER_KINDS) ids[kind] = (await list(session, kind)).map(({ Id }) => Id);
  return ids;
}

/** Delete every timer the server did not hold `before`. */
export async function deleteTimersSince(session, before) {
  // The series first: deleting it deletes the timers of its airings
  for (const kind of TIMER_KINDS) {
    const added = (await timerIds(session))[kind].filter((id) => !before[kind].includes(id));
    for (const id of added) await deleteRequest(session, `/LiveTv/${kind}/${id}`);
  }
}

/**
 * The programs on now that a test may record: not one being recorded already, nor one on a channel
 * that is, since two runs share a server and each deletes what it recorded.
 */
export async function programsToRecord(admin) {
  const timers = await list(admin, 'Timers');
  const isTaken = (program) =>
    timers.some(
      ({ ProgramId, ChannelId, Status }) =>
        ProgramId === program.Id || (ChannelId === program.ChannelId && Status === 'InProgress'),
    );
  const airing = await programsBetween(admin, { from: Date.now() });
  return airing.filter((program) => !isTaken(program));
}

/** The first series on now that a test may record, or `null`. */
export const seriesToRecord = async (admin) =>
  firstSeriesOn(await channels(admin), await programsToRecord(admin));

/**
 * Let an account that sees only some libraries see the one the recording `id` is saved in. The
 * server lists a recording only to an account that may open its folder.
 */
export async function allowRecording(admin, session, id) {
  const user = await get(admin, `Users/${session.userId}`);
  if (user.Policy.EnableAllFolders) return;
  const { Path } = await itemOf(admin, id);
  const libraries = await get(admin, 'Library/VirtualFolders');
  const saved = libraries.filter(({ Locations }) =>
    Locations.some((folder) => Path.startsWith(`${folder}/`)),
  );
  await postJson(
    `${admin.serverUrl}/Users/${session.userId}/Policy`,
    { ...tokenHeader(admin.token), 'Content-Type': 'application/json' },
    {
      ...user.Policy,
      EnabledFolders: [...user.Policy.EnabledFolders, ...saved.map(({ ItemId }) => ItemId)],
    },
  );
}

const episodesOf = async (session, seriesId) =>
  (
    await get(
      session,
      `Items?userId=${session.userId}&parentId=${seriesId}&recursive=true&includeItemTypes=Episode`,
    )
  ).Items;

/**
 * One recording a test or a screen makes for itself. `start()` records a program that is on now,
 * `end()` stops it, and `remove()` puts the server back whatever state the recording is in, so
 * call it even when `start()` failed.
 */
export function newRecording(admin) {
  let timerId = null;
  let id = null;

  const timerOf = async (program) =>
    (await list(admin, 'Timers')).find(({ ProgramId }) => ProgramId === program.Id);

  return {
    /** Start recording `program`; returns the recording once the server lists it. */
    async start(program) {
      const defaults = await get(admin, `LiveTv/Timers/Defaults?programId=${program.Id}`);
      const headers = { ...tokenHeader(admin.token), 'Content-Type': 'application/json' };
      await postJson(`${admin.serverUrl}/LiveTv/Timers`, headers, {
        ...defaults,
        PostPaddingSeconds: PAST_END_SECONDS,
        IsPostPaddingRequired: true,
      });
      timerId = (await timerOf(program)).Id;
      const item = await waitFor('LiveTv.Recordings', (found) => found !== undefined, {
        read: async () =>
          (await recordingsInProgress(admin)).find(({ TimerId }) => TimerId === timerId),
        timeout: 20000,
        label: 'the server lists the recording in progress',
      });
      id = item.Id;
      return { id, channel: item.ChannelName };
    },
    /** End the recording, and wait until the server has read the file it left. */
    async end() {
      await deleteRequest(admin, `/LiveTv/Timers/${timerId}`);
      timerId = null;
      return waitFor('Items.RunTimeTicks', (item) => item?.RunTimeTicks > 0, {
        read: () => itemOf(admin, id),
        timeout: 20000,
        label: 'the server has read the finished recording',
      });
    },
    /**
     * Delete what is left of it, as `owner`, whose account may delete media. The server files an
     * episode under a show it makes, and leaves the show behind, so one left empty goes too.
     */
    async remove(owner) {
      if (timerId && id) await this.end();
      if (timerId) await deleteRequest(admin, `/LiveTv/Timers/${timerId}`);
      timerId = null;
      if (!id) return;
      const { SeriesId } = await itemOf(admin, id);
      await deleteRequest(owner, `/Items/${id}`);
      id = null;
      if (SeriesId && (await episodesOf(admin, SeriesId)).length === 0)
        await deleteRequest(owner, `/Items/${SeriesId}`);
    },
  };
}
