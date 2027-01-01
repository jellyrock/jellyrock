/** Which music video and home video their screens open: a wrong pick would change each picture. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { firstVideoFolder, getJson } from './jellyfin.js';
import {
  homeVideoFacts,
  homeVideoToOpen,
  musicVideoFacts,
  musicVideoToOpen,
} from './video-pages.js';

vi.mock('./jellyfin.js', () => ({
  firstVideoFolder: vi.fn(),
  getJson: vi.fn(),
  libraryIdFor: (libraries, type) => libraries[type],
  tokenHeader: () => ({}),
}));

const ctx = {
  session: { serverUrl: 'http://server', userId: 'u1', token: 't' },
  libraries: { musicvideos: 'clips', homevideos: 'home' },
};
/** A server whose `parentId` lists `items` and where nothing else lists any. */
const serve = (parentId, items) =>
  getJson.mockImplementation(async (url) => ({
    Items: new URL(url).searchParams.get('parentId') === parentId ? items : [],
  }));

beforeEach(() => {
  getJson.mockReset();
  firstVideoFolder.mockReset();
});

describe('musicVideoToOpen', () => {
  const whole = { Id: 'whole', Artists: ['A'], ProductionYear: 2018 };

  it('passes over one with no artist, and one with no year', async () => {
    serve('clips', [
      { Id: 'noArtist', Artists: [], ProductionYear: 2018 },
      { Id: 'noYear', Artists: ['A'] },
      whole,
    ]);
    expect(await musicVideoToOpen(ctx)).toBe(whole);
  });

  it('is null when none has both', async () => {
    serve('clips', [{ Id: 'noYear', Artists: ['A'] }]);
    expect(await musicVideoToOpen(ctx)).toBeNull();
  });
});

describe('homeVideoToOpen', () => {
  it('takes the first with a description in the first folder of videos', async () => {
    const described = { Id: 'described', Overview: 'About it.' };
    firstVideoFolder.mockResolvedValue('folder');
    serve('folder', [{ Id: 'bare' }, described]);
    expect(await homeVideoToOpen(ctx)).toBe(described);
    expect(firstVideoFolder).toHaveBeenCalledWith(ctx.session, 'home');
  });

  it('is null with no folder of videos, and with no description in it', async () => {
    firstVideoFolder.mockResolvedValue(null);
    expect(await homeVideoToOpen(ctx)).toBeNull();
    firstVideoFolder.mockResolvedValue('folder');
    serve('folder', [{ Id: 'bare' }]);
    expect(await homeVideoToOpen(ctx)).toBeNull();
  });
});

describe('the facts of each page', () => {
  it('words a music video as its page does', () => {
    expect(musicVideoFacts({ Name: 'Song', ProductionYear: 2018, Artists: ['A', 'B'] })).toEqual({
      videoTitle: 'Song',
      releaseYear: '2018',
      artists: 'A, B',
    });
  });

  it("has a home video's title and description", () => {
    expect(homeVideoFacts({ Name: 'Trip', Overview: 'About it.' })).toEqual({
      videoTitle: 'Trip',
      itemDescription: 'About it.',
    });
  });
});
