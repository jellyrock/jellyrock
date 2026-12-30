/**
 * What the Live TV screens open and compare against. A wrong answer here would point a screen at
 * the wrong channel, pass a wrong progress bar, or leave a recording on the server.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteRequest, getJson, postJson } from './jellyfin.js';
import {
  allowRecording,
  barProblem,
  channelsMatching,
  deleteTimersSince,
  firstSeriesOn,
  newRecording,
  programsToRecord,
  seriesToWatch,
  stoppingChannel,
  thereAndBack,
} from './live-tv.js';

vi.mock('./jellyfin.js', () => ({
  deleteRequest: vi.fn(),
  getJson: vi.fn(),
  postJson: vi.fn(),
  tokenHeader: () => ({}),
}));
vi.mock('./steps.js', () => ({
  waitFor: async (_, met, { read, label }) => {
    const value = await read();
    if (!met(value)) throw new Error(`timed out: ${label}`);
    return value;
  },
}));

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse('2026-01-01T12:30:00Z');
const program = (Id, ChannelId, startsIn, has = {}) => ({
  Id,
  ChannelId,
  Name: Id,
  StartDate: new Date(NOW + startsIn).toISOString(),
  EndDate: new Date(NOW + startsIn + HOUR).toISOString(),
  ...has,
});
const guide = [
  { Id: 'c1', Name: 'Channel One', ChannelNumber: '1' },
  { Id: 'c2', Name: 'Channel Two', ChannelNumber: '2' },
  { Id: 'c3', Name: 'Channel Three', ChannelNumber: '3' },
];
const admin = { serverUrl: 'http://server', userId: 'admin', token: 't' };
const owner = { serverUrl: 'http://server', userId: 'owner', token: 'o' };

/** Answer each GET by the start of its path. */
const answer = (answers) =>
  getJson.mockImplementation(async (url) => {
    const path = url.slice(admin.serverUrl.length);
    const key = Object.keys(answers).find((start) => path.startsWith(start));
    if (!key) throw new Error(`no answer for ${path}`);
    return typeof answers[key] === 'function' ? answers[key]() : answers[key];
  });
const deleted = () => deleteRequest.mock.calls.map(([session, path]) => [session.userId, path]);

afterEach(() => vi.resetAllMocks());

describe('firstSeriesOn', () => {
  const series = { IsSeries: true, Overview: 'About it.' };

  it("takes the series on now on the guide's first channel that has one", () => {
    const programs = [
      program('late', 'c3', -HOUR / 2, series),
      program('early', 'c2', -HOUR / 2, series),
      program('plain', 'c1', -HOUR / 2, { Overview: 'About it.' }),
      program('undescribed', 'c1', -HOUR / 2, { IsSeries: true }),
    ];
    expect(firstSeriesOn(guide, programs, NOW).Id).toBe('early');
  });

  it('is null when a series has ended or has not begun', () => {
    const programs = [program('ended', 'c1', -HOUR, series), program('next', 'c1', 1, series)];
    expect(firstSeriesOn(guide, programs, NOW)).toBeNull();
  });
});

describe('channelsMatching', () => {
  const match = (words, programs = []) =>
    channelsMatching(words, { guide, programs, at: NOW, soonMs: 2 * HOUR });

  it('keeps the channels the words name before those that show a match', () => {
    expect(match('two', [program('Two Lamps', 'c1', 0)])).toEqual(['c2', 'c1']);
    expect(match('3')).toEqual(['c3']);
  });

  it('counts a program on now or starting soon, and no other', () => {
    expect(match('eddie', [program('Steady Eddie', 'c1', 2 * HOUR)])).toEqual(['c1']);
    expect(match('eddie', [program('Steady Eddie', 'c1', 2 * HOUR + 1)])).toEqual([]);
    expect(match('eddie', [program('Steady Eddie', 'c1', -HOUR - 1)])).toEqual([]);
  });
});

describe('barProblem', () => {
  const half = program('p', 'c1', -HOUR / 2);

  it('accepts a bar as long as the share that has aired, up to a minute behind', () => {
    expect(barProblem([{ id: 'p', percent: 50 }], [half], NOW)).toBeNull();
    expect(barProblem([{ id: 'p', percent: 48.5 }], [half], NOW)).toBeNull();
  });

  it('refuses a bar of another length, and none at all', () => {
    for (const percent of [0, 40, 60, undefined])
      expect(barProblem([{ id: 'p', percent }], [half], NOW)?.wrong, `${percent}`).toHaveLength(1);
  });

  it('allows no bar in the first moments of a program and the last', () => {
    for (const startsIn of [-1000, 1000 - HOUR]) {
      const edge = program('p', 'c1', startsIn);
      expect(barProblem([{ id: 'p', percent: undefined }], [edge], NOW)).toBeNull();
    }
  });

  it('refuses a program that is not on, and a row with no tile', () => {
    expect(barProblem([{ id: 'x', percent: 50 }], [half], NOW)?.wrong).toHaveLength(1);
    expect(barProblem([], [half], NOW)).toEqual({ empty: true });
  });
});

describe('programsToRecord', () => {
  it('leaves out a program being recorded, and the others on a channel that is', async () => {
    const programs = ['c1', 'c2', 'c3', 'c4'].map((channel) =>
      program(`on-${channel}`, channel, 0),
    );
    answer({
      '/LiveTv/Programs': { Items: programs },
      '/LiveTv/Timers': {
        Items: [
          { ProgramId: 'on-c1', ChannelId: 'c1', Status: 'New' },
          { ProgramId: 'before', ChannelId: 'c2', Status: 'InProgress' },
          { ProgramId: 'later', ChannelId: 'c3', Status: 'New' },
        ],
      },
    });
    expect((await programsToRecord(admin)).map(({ Id }) => Id)).toEqual(['on-c3', 'on-c4']);
  });
});

describe('newRecording', () => {
  const serverWith = ({ listed = true, SeriesId, episodes = [] } = {}) =>
    answer({
      '/LiveTv/Timers/Defaults': { Name: 'p' },
      '/LiveTv/Timers': { Items: [{ Id: 't1', ProgramId: 'p' }] },
      '/LiveTv/Recordings': {
        Items: listed ? [{ Id: 'r1', TimerId: 't1', ChannelName: 'Channel One' }] : [],
      },
      '/Users/admin/Items/r1': { Id: 'r1', RunTimeTicks: 1, SeriesId },
      '/Items': { Items: episodes },
    });

  it('is ended by the administrator, then deleted by the account that may', async () => {
    serverWith();
    const made = newRecording(admin);
    expect(await made.start({ Id: 'p' })).toEqual({ id: 'r1', channel: 'Channel One' });
    await made.remove(owner);
    expect(deleted()).toEqual([
      ['admin', '/LiveTv/Timers/t1'],
      ['owner', '/Items/r1'],
    ]);
  });

  it('takes the show it was filed under with it, unless the show has other episodes', async () => {
    for (const [episodes, left] of [
      [[], ['/Items/r1', '/Items/show']],
      [[{ Id: 'other' }], ['/Items/r1']],
    ]) {
      deleteRequest.mockClear();
      serverWith({ SeriesId: 'show', episodes });
      const made = newRecording(admin);
      await made.start({ Id: 'p' });
      await made.remove(owner);
      expect(deleted().filter(([who]) => who === 'owner')).toEqual(left.map((p) => ['owner', p]));
    }
  });

  it('is not ended twice', async () => {
    serverWith();
    const made = newRecording(admin);
    await made.start({ Id: 'p' });
    await made.end();
    await made.remove(owner);
    expect(deleted().map(([, path]) => path)).toEqual(['/LiveTv/Timers/t1', '/Items/r1']);
  });

  it('leaves no timer when the recording never began', async () => {
    serverWith({ listed: false });
    const made = newRecording(admin);
    await expect(made.start({ Id: 'p' })).rejects.toThrow('in progress');
    await made.remove(owner);
    expect(deleted()).toEqual([['admin', '/LiveTv/Timers/t1']]);
  });

  it('deletes nothing when nothing was started', async () => {
    await newRecording(admin).remove(owner);
    expect(deleteRequest).not.toHaveBeenCalled();
  });
});

describe('allowRecording', () => {
  const serverFor = (Policy) =>
    answer({
      '/Users/owner': { Policy },
      '/Users/admin/Items/r1': { Path: '/recordings/Show/episode.ts' },
      '/Library/VirtualFolders': [
        { ItemId: 'films', Locations: ['/films'] },
        { ItemId: 'near', Locations: ['/rec'] },
        { ItemId: 'saved', Locations: ['/recordings'] },
      ],
    });

  it('adds only the library that holds the recording', async () => {
    serverFor({ EnableAllFolders: false, EnabledFolders: ['films'], BlockedTags: ['x'] });
    await allowRecording(admin, owner, 'r1');
    expect(postJson.mock.calls[0][2]).toEqual({
      EnableAllFolders: false,
      EnabledFolders: ['films', 'saved'],
      BlockedTags: ['x'],
    });
  });

  it('changes nothing for an account that sees every library', async () => {
    serverFor({ EnableAllFolders: true, EnabledFolders: [] });
    await allowRecording(admin, owner, 'r1');
    expect(postJson).not.toHaveBeenCalled();
  });
});

describe('deleteTimersSince', () => {
  it('deletes the series timers, then the timers they did not take with them', async () => {
    const timers = { Items: [{ Id: 'old' }, { Id: 'airing' }, { Id: 'single' }] };
    answer({ '/LiveTv/SeriesTimers': { Items: [{ Id: 'series' }] }, '/LiveTv/Timers': timers });
    deleteRequest.mockImplementation(async (_, path) => {
      if (path.endsWith('/series')) timers.Items.splice(1, 1);
    });
    await deleteTimersSince(admin, { SeriesTimers: [], Timers: ['old'] });
    expect(deleted().map(([, path]) => path)).toEqual([
      '/LiveTv/SeriesTimers/series',
      '/LiveTv/Timers/single',
    ]);
  });
});

describe('the channel that stops', () => {
  const playbackInfo = (stops) =>
    Object.fromEntries(
      guide.map(({ Id }) => [
        `/Items/${Id}/PlaybackInfo`,
        {
          MediaSources: [
            { Path: `http://tuner/${Id === stops ? 'channel-that-stops' : 'channel'}?id=1` },
          ],
        },
      ]),
    );
  const airing = [program('a', 'c1', -HOUR / 2, { IsSeries: true, Overview: 'x' })];
  const serve = (stops) =>
    answer({
      '/LiveTv/Channels': { Items: guide },
      '/LiveTv/Programs': {
        Items: [...airing, program('b', 'c3', -HOUR / 2, { IsSeries: true, Overview: 'x' })],
      },
      ...playbackInfo(stops),
    });

  beforeEach(() => vi.useFakeTimers({ now: NOW, toFake: ['Date'] }));
  afterEach(() => vi.useRealTimers());

  it('is found by the address it plays from, and is null on a server without one', async () => {
    serve('c3');
    expect((await stoppingChannel(admin)).Id).toBe('c3');
    serve(null);
    expect(await stoppingChannel(admin)).toBeNull();
  });

  it('is passed over for a series to watch', async () => {
    serve(null);
    expect((await seriesToWatch(admin)).ChannelId).toBe('c1');
    serve('c1');
    expect((await seriesToWatch(admin)).ChannelId).toBe('c3');
  });
});

describe('thereAndBack', () => {
  const presses = (from, stops) =>
    thereAndBack(guide, from, stops).map(({ button, channelId }) => [button, channelId]);

  it('goes to the previous channel and back', () => {
    expect(presses('c2')).toEqual([
      ['itemBack', 'c1'],
      ['itemNext', 'c2'],
    ]);
  });

  it('wraps from the first channel to the last', () => {
    expect(presses('c1')).toEqual([
      ['itemBack', 'c3'],
      ['itemNext', 'c1'],
    ]);
  });

  it('goes the other way when the previous channel stops, wrapping past the last', () => {
    expect(presses('c1', 'c3')).toEqual([
      ['itemNext', 'c2'],
      ['itemBack', 'c1'],
    ]);
    expect(presses('c3', 'c2')).toEqual([
      ['itemNext', 'c1'],
      ['itemBack', 'c3'],
    ]);
  });
});
