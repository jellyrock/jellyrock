/** Which album the music player's pictures and tests play: a wrong pick would change every picture. */
import { describe, expect, it, vi } from 'vitest';
import { pickAlbum } from './music.js';

vi.mock('./jellyfin.js', () => ({ getJson: vi.fn(), tokenHeader: () => ({}) }));

const entry = (Name, count, ImageTags = { Primary: 'tag' }) => ({
  album: { Name, ImageTags },
  songs: Array.from({ length: count }, (_, i) => ({ Id: `${Name}-${i}` })),
});
const picked = (...albums) => pickAlbum(albums)?.album.Name;

describe('pickAlbum', () => {
  it('takes the pictured album over one with more songs', () => {
    expect(picked(entry('Long', 9), entry('The Run', 4))).toBe('The Run');
  });

  it('takes the most songs, the first on a tie, when the pictured album is gone or unusable', () => {
    expect(picked(entry('Short', 3), entry('Long', 5), entry('Also long', 5))).toBe('Long');
    expect(picked(entry('Long', 5), entry('The Run', 2))).toBe('Long');
    expect(picked(entry('Long', 5), entry('The Run', 6, {}))).toBe('Long');
  });

  it('is null when no album has a picture and enough songs', () => {
    expect(pickAlbum([entry('Two', 2), entry('Plain', 8, {})])).toBeNull();
    expect(pickAlbum([])).toBeNull();
  });
});
