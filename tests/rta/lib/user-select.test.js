import { describe, it, expect } from 'vitest';
import { userSelectReady } from './user-select.js';

const painted = { uri: 'http://s/Branding/Splashscreen', loadStatus: 'ready', opacity: 1 };
const tile = (over = {}) => ({
  uri: 'pkg:/images/placeholders/person_FHD.png',
  loadStatus: 'ready',
  ...over,
});
const base = (over = {}) => ({
  rowCount: 1,
  tiles: [tile()],
  manualVisible: true,
  quickVisible: true,
  buttonCount: 2,
  backdrop: painted,
  ...over,
});

describe('userSelectReady', () => {
  it('is ready with tiles, both buttons and a loaded backdrop', () => {
    expect(userSelectReady(base()).ready).toBe(true);
  });

  // Today's gate: a row with children was enough, though the buttons were not drawn yet.
  it('is not ready when the row has children but the buttons are not visible', () => {
    expect(userSelectReady(base({ manualVisible: false, quickVisible: false })).ready).toBe(false);
  });

  it('is not ready when the splashscreen is set but not loaded', () => {
    const backdrop = { ...painted, loadStatus: 'loading' };
    expect(userSelectReady(base({ backdrop })).ready).toBe(false);
  });

  it('is not ready while the backdrop is still fading in', () => {
    expect(userSelectReady(base({ backdrop: { ...painted, opacity: 0.4 } })).ready).toBe(false);
  });

  it('skips the backdrop when the app set no splashscreen', () => {
    const backdrop = { uri: '', loadStatus: 'none', opacity: 0 };
    expect(userSelectReady(base({ backdrop })).ready).toBe(true);
  });

  it('is not ready when a tile is still loading', () => {
    const r = userSelectReady(
      base({ rowCount: 2, tiles: [tile(), tile({ loadStatus: 'loading' })] }),
    );
    expect(r.ready).toBe(false);
  });

  it('is not ready when the tile count is short of the user count', () => {
    expect(userSelectReady(base({ rowCount: 2, tiles: [tile()] })).ready).toBe(false);
  });

  it('is not ready when a tile has no uri', () => {
    expect(userSelectReady(base({ tiles: [tile({ uri: '' })] })).ready).toBe(false);
  });

  it('is ready when every tile is ready', () => {
    expect(userSelectReady(base({ rowCount: 2, tiles: [tile(), tile()] })).ready).toBe(true);
  });

  it('is not ready with no tiles', () => {
    expect(userSelectReady(base({ rowCount: 0, tiles: [] })).ready).toBe(false);
  });

  it('accepts a removed Quick Connect button when one button is left', () => {
    expect(userSelectReady(base({ quickVisible: undefined, buttonCount: 1 })).ready).toBe(true);
    expect(userSelectReady(base({ quickVisible: undefined, buttonCount: 2 })).ready).toBe(false);
  });

  it('is not ready on unread values', () => {
    expect(userSelectReady({}).ready).toBe(false);
  });
});
