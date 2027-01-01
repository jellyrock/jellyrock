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

const { newGroup, recordedServerVersions, recordingsAgainst, transcodeVideoId, uniqueGroupName } =
  await import('./syncPlayFixture.js');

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

describe('recordingsAgainst', () => {
  const recordings = [
    { name: 'a.json', server: '12.4.0' },
    { name: 'b.json', server: '12.4.0' },
  ];

  it('is current on the server the recordings were made on', () => {
    expect(recordingsAgainst('12.4.0', recordings).verdict).toBe('current');
  });

  it('is current on an older server, and on one that names no patch', () => {
    expect(recordingsAgainst('10.11.11', recordings).verdict).toBe('current');
    expect(recordingsAgainst('12.4', recordings).verdict).toBe('current');
  });

  it('is behind on a newer patch, a newer minor and a newer major, by number and not by text', () => {
    expect(recordingsAgainst('12.4.1', recordings).verdict).toBe('behind');
    expect(recordingsAgainst('12.10.0', recordings).verdict).toBe('behind');
    expect(recordingsAgainst('13.0', recordings).verdict).toBe('behind');
  });

  it('names only the files that are behind, with the command that records them', () => {
    const mixed = [
      { name: 'old.json', server: '12.4.0' },
      { name: 'new.json', server: '12.5.0' },
    ];
    const { verdict, message } = recordingsAgainst('12.5.0', mixed);
    expect(verdict).toBe('behind');
    expect(message).toContain('1 of 2 recordings');
    expect(message).toContain('old.json 12.4.0');
    expect(message).not.toContain('new.json');
    expect(message).toContain('npm run syncplay:record-server');
  });

  it('is prerelease on a release candidate and on a master build, older or newer', () => {
    expect(recordingsAgainst('12.5.0-rc1', recordings).verdict).toBe('prerelease');
    expect(recordingsAgainst('10.11.0-rc2', recordings).verdict).toBe('prerelease');
    expect(recordingsAgainst('20240402201942', recordings).verdict).toBe('prerelease');
    expect(recordingsAgainst('20240207.2', recordings).verdict).toBe('prerelease');
  });

  it('is unreadable on a version that is not a release version', () => {
    for (const version of ['', undefined, null, 12, 'latest', '12', '12.4.0.1'])
      expect(recordingsAgainst(version, recordings).verdict, String(version)).toBe('unreadable');
  });

  it('is unreadable when no recording was found', () => {
    expect(recordingsAgainst('12.4.0', []).verdict).toBe('unreadable');
  });

  it('is unreadable when a recording names no release, and says which', () => {
    const { verdict, message } = recordingsAgainst('12.4.0', [
      ...recordings,
      { name: 'c.json', server: undefined },
    ]);
    expect(verdict).toBe('unreadable');
    expect(message).toContain('c.json');
  });
});

describe('recordedServerVersions', () => {
  it('reads a release version from every committed recording', () => {
    const recordings = recordedServerVersions();
    expect(recordings.length).toBeGreaterThan(0);
    expect(recordingsAgainst('0.0', recordings).verdict).toBe('current');
  });
});
