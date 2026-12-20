import fs from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { captureRawUI } from './capture.js';

const { callFunc, getScreenshot, toFile, stillFocusedTitles, frame } = vi.hoisted(() => ({
  callFunc: vi.fn(),
  getScreenshot: vi.fn(),
  toFile: vi.fn(),
  stillFocusedTitles: vi.fn(),
  frame: { max: 255 },
}));

vi.mock('roku-test-automation', () => ({
  odc: { callFunc },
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
    stats: async () => ({ channels: [{ max: frame.max }] }),
    png: () => ({ toFile }),
  }),
}));

const outDir = '/mock/captures';
const loading = {
  id: 'poster',
  subtype: 'JRPoster',
  status: 'loading',
  uriPath: '/Items/1/Images/Primary',
};
let readiness;

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  frame.max = 255;
  getScreenshot.mockResolvedValue({ path: '/mock/roku.png' });
  readiness = { counted: 6, countedincells: 5, pending: [], trackingenabled: 0 };
  callFunc.mockImplementation(async () => ({ value: readiness }));
});

afterEach(() => vi.useRealTimers());

it('does not take the screenshot while an image on screen is loading', async () => {
  readiness = { ...readiness, pending: [loading] };
  const capture = captureRawUI('home', outDir);
  await vi.advanceTimersByTimeAsync(500);
  expect(getScreenshot).not.toHaveBeenCalled();

  readiness = { ...readiness, pending: [] };
  await vi.advanceTimersByTimeAsync(500);
  await expect(capture).resolves.toBe(`${outDir}/home.png`);
  expect(getScreenshot).toHaveBeenCalledOnce();
  expect(toFile).toHaveBeenCalledWith(`${outDir}/home.png`);
});

it('captures once two reads in a row find every image loaded', async () => {
  const capture = captureRawUI('home', outDir);
  await vi.advanceTimersByTimeAsync(250);
  await capture;
  expect(callFunc).toHaveBeenCalledTimes(2);
  expect(callFunc).toHaveBeenCalledWith({
    base: 'scene',
    keyPath: '',
    funcName: 'readImageReadiness',
  });
  expect(stillFocusedTitles).toHaveBeenCalledOnce();
  expect(getScreenshot).toHaveBeenCalledOnce();
  expect(fs.mkdirSync).toHaveBeenCalledWith(outDir, { recursive: true });
});

it('times out without a screenshot, naming the image still loading', async () => {
  readiness = { ...readiness, pending: [loading] };
  const result = expect(captureRawUI('home', outDir)).rejects.toThrow(
    /home: images painted.*"uriPath":"\/Items\/1\/Images\/Primary"/,
  );
  await vi.advanceTimersByTimeAsync(8000);
  await result;
  expect(getScreenshot).not.toHaveBeenCalled();
});

it('propagates a transport error from the readiness call', async () => {
  const error = new Error('ODC connection closed');
  callFunc.mockRejectedValueOnce(error);
  await expect(captureRawUI('home', outDir)).rejects.toBe(error);
  expect(getScreenshot).not.toHaveBeenCalled();
});

it('saves a black frame with a warning', async () => {
  frame.max = 0;
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const capture = captureRawUI('osd', outDir);
  await vi.advanceTimersByTimeAsync(250);
  await expect(capture).resolves.toBe(`${outDir}/osd.png`);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('osd is essentially black'));
  warn.mockRestore();
});
