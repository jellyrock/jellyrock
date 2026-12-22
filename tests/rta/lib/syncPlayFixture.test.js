/**
 * Hardware-free gate on the soak's choice of second item. A set `RTA_TRANSCODE_VIDEO` that is
 * not usable must fail the run, never fall back to another film.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('roku-test-automation', () => ({ odc: {}, ecp: { Key: {} } }));

const findVideo = vi.fn();
vi.mock('./jellyfin.js', async (importOriginal) => ({
  ...(await importOriginal()),
  findVideo: (...a) => findVideo(...a),
}));

const { transcodeVideoId } = await import('./syncPlayFixture.js');

const who = { serverUrl: 'http://server', userId: 'u', token: 't' };
const TEN_MINUTES_TICKS = 10 * 60 * 10_000_000;

describe('transcodeVideoId', () => {
  beforeEach(() => findVideo.mockReset());

  it('returns an empty id and asks the server nothing when the setting is unset', async () => {
    await expect(transcodeVideoId(who, null)).resolves.toBe('');
    expect(findVideo).not.toHaveBeenCalled();
  });

  it('returns the id of a listed video that runs ten minutes or more', async () => {
    findVideo.mockResolvedValue({ id: 'v1', runTimeTicks: TEN_MINUTES_TICKS });
    await expect(transcodeVideoId(who, 'Film')).resolves.toBe('v1');
    expect(findVideo).toHaveBeenCalledWith(who, 'Film');
  });

  it('throws naming the setting when the server does not list the name', async () => {
    findVideo.mockResolvedValue({ id: '', runTimeTicks: 0 });
    await expect(transcodeVideoId(who, 'Film')).rejects.toThrow(
      /RTA_TRANSCODE_VIDEO.*does not list/,
    );
  });

  it('throws naming the setting when the video runs under ten minutes', async () => {
    findVideo.mockResolvedValue({ id: 'v1', runTimeTicks: TEN_MINUTES_TICKS - 1 });
    await expect(transcodeVideoId(who, 'Film')).rejects.toThrow(/RTA_TRANSCODE_VIDEO.*ten minutes/);
  });
});
