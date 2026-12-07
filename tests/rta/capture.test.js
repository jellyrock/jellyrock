import fs from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { captureRawUI, waitGridArtwork } from './capture.js';

const { getValues, getScreenshot, toFile, stillFocusedTitles } = vi.hoisted(() => ({
  getValues: vi.fn(),
  getScreenshot: vi.fn(),
  toFile: vi.fn(),
  stillFocusedTitles: vi.fn(),
}));

vi.mock('roku-test-automation', () => ({
  odc: { getValues },
  device: { getScreenshot },
  ecp: {},
}));
vi.mock('./lib/still-titles.js', () => ({ stillFocusedTitles }));
vi.mock('./lib/diagnostics.js', () => ({
  FAILURE_KINDS: { WAIT_FOR_TIMEOUT: 'wait-for-timeout' },
  diagnosedError: async (message) => new Error(message),
}));
vi.mock('node:fs', () => ({ default: { mkdirSync: vi.fn() } }));
vi.mock('sharp', () => ({
  default: () => ({
    stats: async () => ({ channels: [{ max: 255 }] }),
    png: () => ({ toFile }),
  }),
}));

const grid = '#itemGrid';
const rangePath = `${grid}.content.loadedRowRange`;
const outDir = '/mock/captures';
let fields;

function setCell(index, poster, placeholder, itemType, glyph, uri = 'http://server/poster.jpg') {
  const cell = `${grid}.${index}`;
  fields[`${cell}.#itemPoster.loadStatus`] = poster;
  fields[`${cell}.#itemPoster.uri`] = uri;
  fields[`${cell}.#placeholder.visible`] = placeholder;
  fields[`${cell}.#placeholder.itemType`] = itemType;
  fields[`${cell}.#placeholder.#glyph.loadStatus`] = glyph;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  getScreenshot.mockResolvedValue({ path: '/mock/roku.png' });
  fields = {
    [`${grid}.numColumns`]: 2,
    [`${grid}.visible`]: true,
    [`${grid}.opacity`]: 1,
    [rangePath]: [0, 1, 2, 2],
    [`${grid}.content.getChildCount()`]: 5,
  };
  getValues.mockImplementation(async ({ requests }) => ({
    results: Object.fromEntries(
      Object.entries(requests).map(([key, { keyPath }]) => {
        const value = fields[keyPath.replace(/^activeRoutedView\./, '')];
        return [key, { found: value !== undefined, value }];
      }),
    ),
  }));
  setCell(2, 'ready', false);
  setCell(3, 'failed', true, 'Movie', 'ready');
  setCell(4, 'ready', false);
});

afterEach(() => vi.useRealTimers());

it('does not take the screenshot while a visible tile is blank and loading', async () => {
  setCell(4, 'loading', true, '', 'ready');
  const capture = captureRawUI('grid', outDir);
  await vi.advanceTimersByTimeAsync(0);
  expect(getScreenshot).not.toHaveBeenCalled();

  setCell(4, 'ready', false);
  await vi.advanceTimersByTimeAsync(250);
  await expect(capture).resolves.toBe(`${outDir}/grid.png`);
  expect(getScreenshot).toHaveBeenCalledOnce();
  expect(toFile).toHaveBeenCalledWith(`${outDir}/grid.png`);
});

it('captures ready posters and loaded typed fallbacks in the inclusive visible rows', async () => {
  await captureRawUI('grid', outDir);
  expect(getValues).toHaveBeenCalledTimes(3);
  const cellBatch = getValues.mock.calls[2][0].requests;
  expect(Object.keys(cellBatch)).toHaveLength(15);
  expect(Object.values(cellBatch).map(({ keyPath }) => keyPath)).toContain(
    'activeRoutedView.#itemGrid.4.#itemPoster.loadStatus',
  );
  expect(getScreenshot).toHaveBeenCalledOnce();
});

it.each([
  { state: 'unreadable', range: undefined },
  { state: 'empty', range: [] },
  { state: 'reversed', range: [0, 2, 1, 2] },
  { state: 'uninitialized', range: [-1, -1, -1, -1] },
  { state: 'past the item count', range: [3, 3, 3, 3] },
])('times out without a screenshot when the visible range is $state', async ({ range }) => {
  fields[rangePath] = range;
  const result = expect(captureRawUI('grid', outDir)).rejects.toThrow(/grid artwork/);
  await vi.advanceTimersByTimeAsync(8000);
  await result;
  expect(getScreenshot).not.toHaveBeenCalled();
});

it('times out without a screenshot when a typed fallback glyph is still loading', async () => {
  setCell(3, 'failed', true, 'Movie', 'loading');
  const result = expect(captureRawUI('grid', outDir)).rejects.toThrow(/"pending":\[3\]/);
  await vi.advanceTimersByTimeAsync(8000);
  await result;
  expect(getScreenshot).not.toHaveBeenCalled();
});

it('propagates an artwork batch transport error', async () => {
  const error = new Error('ODC connection closed');
  getValues.mockRejectedValueOnce(error);
  await expect(captureRawUI('grid', outDir)).rejects.toBe(error);
  expect(getScreenshot).not.toHaveBeenCalled();
});

it('captures a screen with no grid without reading its artwork', async () => {
  fields[`${grid}.numColumns`] = undefined;
  await captureRawUI('ordinary', outDir);
  expect(getValues).toHaveBeenCalledOnce();
  expect(stillFocusedTitles).toHaveBeenCalledOnce();
  expect(getScreenshot).toHaveBeenCalledOnce();
  expect(fs.mkdirSync).toHaveBeenCalledWith(outDir, { recursive: true });
});

it.each([
  { how: 'opacity 0', field: 'opacity', value: 0 },
  { how: 'visible false', field: 'visible', value: false },
])('captures without reading artwork when the grid is hidden by $how', async ({ field, value }) => {
  fields[`${grid}.${field}`] = value;
  await captureRawUI('hidden', outDir);
  expect(getValues).toHaveBeenCalledOnce();
  expect(getScreenshot).toHaveBeenCalledOnce();
});

it('counts a ready poster with a uri as painted while its placeholder is still visible', async () => {
  setCell(4, 'ready', true, '', 'ready');
  await captureRawUI('grid', outDir);
  expect(getScreenshot).toHaveBeenCalledOnce();
});

it('does not count a ready poster with an empty uri as painted', async () => {
  setCell(4, 'ready', false, '', 'ready', '');
  const result = expect(captureRawUI('grid', outDir)).rejects.toThrow(/"pending":\[4\]/);
  await vi.advanceTimersByTimeAsync(8000);
  await result;
  expect(getScreenshot).not.toHaveBeenCalled();
});

it('waitGridArtwork returns at once when no grid is showing', async () => {
  fields[`${grid}.numColumns`] = undefined;
  await waitGridArtwork('none');
  expect(getValues).toHaveBeenCalledOnce();
});

it('waitGridArtwork waits for a visible tile that is still loading', async () => {
  setCell(4, 'loading', true, '', 'ready');
  let done = false;
  const wait = waitGridArtwork('grid').then(() => (done = true));
  await vi.advanceTimersByTimeAsync(0);
  expect(done).toBe(false);
  setCell(4, 'ready', false);
  await vi.advanceTimersByTimeAsync(250);
  await wait;
  expect(done).toBe(true);
});
