/**
 * Hardware-free gate on the soak's choice of second item. A set `RTA_TRANSCODE_VIDEO` that is
 * not usable must fail the run, never fall back to another film.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('roku-test-automation', () => ({ odc: {}, ecp: { Key: {} } }));

const findVideo = vi.fn();
const getJson = vi.fn();
vi.mock('./jellyfin.js', async (importOriginal) => ({
  ...(await importOriginal()),
  findVideo: (...a) => findVideo(...a),
  getJson: (...a) => getJson(...a),
}));

const { newGroup, transcodeVideoId, uniqueGroupName } = await import('./syncPlayFixture.js');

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

describe('uniqueGroupName', () => {
  it('adds the time of the call, so two runs never share a name', () => {
    expect(uniqueGroupName('RTA party', 1000)).toBe('RTA party 1000');
    expect(uniqueGroupName('RTA party', 1001)).not.toBe(uniqueGroupName('RTA party', 1000));
  });
});

describe('newGroup', () => {
  const post = vi.fn();
  const group = (GroupId, GroupName) => ({ GroupId, GroupName });
  beforeEach(() => {
    getJson.mockReset();
    post.mockReset().mockResolvedValue(undefined);
  });

  it('asks for the name and returns the group the list gained', async () => {
    getJson
      .mockResolvedValueOnce([group('a', 'another run')])
      .mockResolvedValueOnce([group('a', 'another run'), group('b', 'mine 1')]);
    await expect(newGroup(who, 'mine 1', post)).resolves.toEqual(group('b', 'mine 1'));
    expect(post).toHaveBeenCalledWith('New', { GroupName: 'mine 1' });
  });

  it('returns the new group when an older one has the same name', async () => {
    getJson
      .mockResolvedValueOnce([group('old', 'mine 1')])
      .mockResolvedValueOnce([group('old', 'mine 1'), group('new', 'mine 1')]);
    await expect(newGroup(who, 'mine 1', post)).resolves.toEqual(group('new', 'mine 1'));
  });

  it('never takes a group of another name that appeared meanwhile', async () => {
    getJson
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([group('theirs', 'another run'), group('b', 'mine 1')]);
    await expect(newGroup(who, 'mine 1', post)).resolves.toEqual(group('b', 'mine 1'));
  });

  it('throws when the server lists no new group of that name', async () => {
    getJson.mockResolvedValueOnce([]).mockResolvedValueOnce([group('theirs', 'another run')]);
    await expect(newGroup(who, 'mine 1', post)).rejects.toThrow(
      'expected one new group named "mine 1", and the server lists 0',
    );
  });
});
