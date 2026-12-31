/**
 * Which film an item details screen opens, and what its rows and menus are compared with: a wrong
 * answer here would make a screen check the wrong film, or agree with a row that lost a tile.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getJson, listedIds } from './jellyfin.js';
import {
  filmIndexWith,
  filmInCollection,
  filmWith,
  hasTrailer,
  missingTexts,
  playerListProblem,
  showWithMostSeasons,
  TRACK_LISTS,
  namedAudioTracks,
  widestWithNext,
} from './detail-content.js';

vi.mock('./jellyfin.js', () => ({
  getJson: vi.fn(),
  listedIds: vi.fn(),
  secondsToTicks: (seconds) => seconds * 10000000,
  TICKS_PER_SECOND: 10000000,
  tokenHeader: () => ({}),
}));

const session = { serverUrl: 'http://server', userId: 'u1', token: 't' };
afterEach(() => vi.clearAllMocks());

describe('filmIndexWith', () => {
  it('takes the film with the most, and the first on a tie', () => {
    const films = [{ People: [1] }, { People: [1, 2] }, { People: [1, 2] }, {}];
    expect(filmIndexWith(films, 'cast')).toBe(1);
  });

  it('takes the film with the most cast photos over one with more names', () => {
    const photo = { PrimaryImageTag: 'tag' };
    const films = [{ People: [{}, {}, {}] }, { People: [photo] }, { People: [photo, photo] }];
    expect(filmIndexWith(films, 'cast')).toBe(2);
  });

  it('is -1 when no film has any, or there is no film', () => {
    expect(filmIndexWith([{}, { People: [] }], 'cast')).toBe(-1);
    expect(filmIndexWith([], 'cast')).toBe(-1);
  });

  it('counts one version, track, chapter or part as none', () => {
    const one = {
      MediaSources: [{}],
      MediaStreams: [{ Type: 'Audio', Title: 'English' }, { Type: 'Subtitle' }],
      Chapters: [{}],
      PartCount: 1,
    };
    for (const need of ['versions', 'namedAudioTracks', 'subtitles', 'chapters', 'parts']) {
      expect(filmIndexWith([one], need), need).toBe(-1);
    }
  });

  it('counts audio tracks only on a film where one has a name', () => {
    const audio = (...titles) => ({
      MediaStreams: titles.map((Title) => ({ Type: 'Audio', Title })),
    });
    const films = [audio(null, '  ', undefined), audio('Commentary', null)];
    expect(filmIndexWith(films, 'namedAudioTracks')).toBe(1);
  });
});

describe('filmWith', () => {
  it("answers the film's place in the library", async () => {
    const film = { Id: 'b', PartCount: 2 };
    getJson.mockResolvedValue({ Items: [{ Id: 'a' }, film] });
    expect(await filmWith(session, 'lib', 'parts')).toEqual({ index: 1, id: 'b', film });
    expect(getJson.mock.calls[0][0]).toContain('sortBy=SortName&fields=PartCount');
  });

  it('is null when the server answered and no film has it', async () => {
    getJson.mockResolvedValue({ Items: [{ Id: 'a' }] });
    expect(await filmWith(session, 'lib', 'parts')).toBeNull();
  });
});

describe('showWithMostSeasons', () => {
  it('answers the show with the most, asking for shows only', async () => {
    const shows = [
      { Id: 'a', ChildCount: 1 },
      { Id: 'b', ChildCount: 2 },
    ];
    getJson.mockResolvedValue({ Items: shows });
    expect(await showWithMostSeasons(session, 'lib')).toBe('b');
    expect(getJson.mock.calls[0][0]).toContain('includeItemTypes=Series');
    expect(getJson.mock.calls[0][0]).toContain('fields=ChildCount');
  });

  it('is undefined when the server counts no seasons', async () => {
    getJson.mockResolvedValue({ Items: [{ Id: 'a' }] });
    expect(await showWithMostSeasons(session, 'lib')).toBeUndefined();
  });
});

describe('widestWithNext', () => {
  const episode = (Id, SeriesId, Width, RunTimeTicks = 600000000) => ({
    Id,
    SeriesId,
    RunTimeTicks,
    MediaStreams: [{ Type: 'Video', Width }],
  });

  it('picks the widest picture among the episodes another of the same show follows', () => {
    const list = [
      episode('a1', 'a', 400),
      episode('a2', 'a', 1920),
      episode('b1', 'b', 854),
      episode('b2', 'b', 854),
    ];
    expect(widestWithNext(list)).toEqual({ id: 'b1', nextId: 'b2', runTimeSeconds: 60 });
  });

  it('answers null with nothing to follow, or no known length', () => {
    expect(widestWithNext([])).toBeNull();
    expect(widestWithNext([episode('a1', 'a', 400), episode('b1', 'b', 400)])).toBeNull();
    expect(widestWithNext([episode('a1', 'a', 400, 0), episode('a2', 'a', 400)])).toBeNull();
  });
});

describe('hasTrailer', () => {
  it.each([
    [[{ LocalTrailerCount: 1 }], true],
    [[{ LocalTrailerCount: 0 }], false],
    [[{}], false],
    [[], false],
  ])('reads %j as %s', async (Items, has) => {
    getJson.mockResolvedValue({ Items });
    expect(await hasTrailer(session, 'hero')).toBe(has);
    expect(getJson.mock.calls[0][0]).toContain('ids=hero&fields=LocalTrailerCount');
  });
});

describe('filmInCollection', () => {
  it('takes the first film of the library that any collection holds', async () => {
    getJson.mockResolvedValue({ Items: [{ Id: 'set1' }, { Id: 'set2' }] });
    const held = { set1: ['show'], set2: ['c', 'b'], lib: ['a', 'b', 'c'] };
    listedIds.mockImplementation(async (_, id) => held[id]);
    expect(await filmInCollection(session, 'lib')).toEqual({ index: 1, id: 'b' });
    held.set2 = [];
    expect(await filmInCollection(session, 'lib')).toBeNull();
  });
});

describe('TRACK_LISTS', () => {
  const stream = (Type, Index) => ({ Type, Index });
  const versions = [
    { Id: 'v1', MediaStreams: [stream('Audio', 1), stream('Subtitle', 2)] },
    { Id: 'v2', MediaStreams: [stream('Video', 0), stream('Audio', 3), stream('Subtitle', 4)] },
  ];

  it('lists every version, and the tracks of the version on show with Off before the subtitles', async () => {
    getJson.mockResolvedValue({ MediaSources: versions });
    expect(await TRACK_LISTS.videoDropdown(session, 'f')).toEqual(['v1', 'v2']);
    expect(await TRACK_LISTS.audioDropdown(session, 'f', 'v2')).toEqual(['3']);
    expect(await TRACK_LISTS.subtitleDropdown(session, 'f', 'v2')).toEqual(['-1', '4']);
  });

  it('names the audio tracks of that version that have a name of their own', async () => {
    const audio = (Index, Title) => ({ ...stream('Audio', Index), Title });
    const v2 = {
      Id: 'v2',
      MediaStreams: [
        audio(1),
        audio(2, ' Commentary '),
        { ...stream('Subtitle', 3), Title: 'SDH' },
      ],
    };
    getJson.mockResolvedValue({ MediaSources: [versions[0], v2] });
    expect(await namedAudioTracks(session, 'f', 'v2')).toEqual([{ id: '2', name: 'Commentary' }]);
  });
});

describe('filmIndexWith widerThanHd', () => {
  it('counts only a picture wider than 1920 pixels', () => {
    const wide = (Width) => ({ MediaStreams: [{ Type: 'Audio' }, { Type: 'Video', Width }] });
    expect(filmIndexWith([wide(1920), wide(undefined), {}], 'widerThanHd')).toBe(-1);
    expect(filmIndexWith([wide(1920), wide(2048)], 'widerThanHd')).toBe(1);
  });
});

describe('missingTexts', () => {
  it('uses each row once', () => {
    expect(missingTexts(['English SUBRIP', 'None'], ['None', 'SUBRIP', 'SUBRIP'])).toEqual([
      'SUBRIP',
    ]);
  });

  it('gives a named track its row before a nameless one takes any', () => {
    expect(missingTexts(['Commentary AAC', 'AAC'], ['', 'Commentary'])).toEqual([]);
  });
});

describe('playerListProblem', () => {
  const film = {
    Chapters: [
      { Name: 'One', StartPositionTicks: 0 },
      { Name: 'Two', StartPositionTicks: 600000000 },
    ],
    MediaSources: [
      {
        Id: 's1',
        Name: '480p',
        MediaStreams: [
          { Type: 'Audio', Index: 1, Title: 'French' },
          { Type: 'Audio', Index: 2, Title: 'Commentary' },
          { Type: 'Subtitle', Index: 3, Codec: 'subrip' },
          { Type: 'Subtitle', Index: 4, Codec: 'mov_text' },
        ],
      },
      { Id: 's2', Name: '240p', MediaStreams: [] },
    ],
  };
  const LISTS = {
    chapters: ['One', 'Two'],
    versions: ['480p', '240p'],
    audio: ['French AAC', 'Commentary AAC'],
    subtitles: ['None', 'French MOV_TEXT', 'English SUBRIP'],
  };
  const problem = (
    kind,
    inUse,
    { titles = LISTS[kind], focused = inUse, checked = [inUse], playing } = {},
  ) => {
    getJson.mockResolvedValue(film);
    return playerListProblem(session, kind, {
      id: 'f1',
      rows: titles.map((title, i) => ({ title, isSelected: checked.includes(i) })),
      focused,
      playing: {
        position: 60,
        mediaSourceId: 's1',
        audioIndex: 2,
        selectedSubtitle: 3,
        ...playing,
      },
    });
  };

  it.each([
    ['chapters', 1],
    ['versions', 0],
    ['audio', 1],
    ['subtitles', 2],
  ])('is null when the %s list is the server list, in any order', async (kind, inUse) => {
    expect(await problem(kind, inUse)).toBeNull();
  });

  it('expects None in use with no subtitle selected', async () => {
    expect(await problem('subtitles', 0, { playing: { selectedSubtitle: -1 } })).toBeNull();
  });

  it.each([
    ['a row is missing', 'audio', 1, { titles: ['French AAC'], focused: 0 }],
    ['a row is not the server’s', 'audio', 1, { titles: ['German AAC', 'Commentary AAC'] }],
    ['another row is checked', 'chapters', 0, {}],
    ['there is a row too many', 'audio', 1, { titles: ['French AAC', 'Commentary AAC', 'AAC'] }],
    ['no row is checked', 'versions', 0, { checked: [] }],
    ['two rows are checked', 'versions', 0, { checked: [0, 1] }],
    ['the check is not on the focused row', 'audio', 1, { checked: [0] }],
    [
      'a subtitle is checked with none selected',
      'subtitles',
      2,
      { playing: { selectedSubtitle: -1 } },
    ],
    ['the list is empty', 'chapters', 0, { titles: [] }],
  ])('names what it read when %s', async (_what, kind, inUse, options) => {
    expect(await problem(kind, inUse, options)).toMatchObject({ focused: expect.any(Number) });
  });
});
