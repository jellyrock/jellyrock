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
  showWithMostSeasons,
  TRACK_LISTS,
  namedAudioTracks,
} from './detail-content.js';

vi.mock('./jellyfin.js', () => ({
  getJson: vi.fn(),
  listedIds: vi.fn(),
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
