import { readdirSync, readFileSync } from 'node:fs';
import { odc } from 'roku-test-automation';
import {
  compareSemverBase,
  isReleaseVersionBase,
  isUnstableVersion,
} from '../../../scripts/lib/signals-fetch.cjs';
import { RTA_CONFIG } from '../config.js';
import { findVideo, getJson, postJson, tokenHeader } from './jellyfin.js';
import { getGlobalVal } from './steps.js';

export const syncPlay = (who, action, body = {}) =>
  postJson(
    `${who.serverUrl}/SyncPlay/${action}`,
    { ...tokenHeader(who.token), 'Content-Type': 'application/json' },
    body,
  );

/**
 * The groups `who` may join. `Participants` holds distinct user names, not sessions, so two
 * sessions of one user count once. To prove a member left, make it the last one and check that
 * the group is gone.
 */
export const listGroups = (who) =>
  getJson(`${who.serverUrl}/SyncPlay/List`, tokenHeader(who.token));
/**
 * A group name no other run uses: `label`, then the time of the call. Two runs on one server
 * share its list of groups, so a name both used would hand one run the other's group.
 */
export const uniqueGroupName = (label, now = Date.now()) => `${label} ${now}`;

/**
 * Creates a group named `name` and returns the server's record of it. Servers that answer New
 * with no body give no id, so the group is the one of that name the list did not hold before:
 * a spec that makes a second group of one name gets the new one, never the first.
 * @param {object} who a session that may list the groups
 * @param {string} name the group's name, from `uniqueGroupName`
 * @param {(action: string, body?: object) => Promise<unknown>} [post] sends a SyncPlay request
 *   as the member that creates the group; `who` sends it when this is left out
 * @returns {Promise<object>} the group, as `/SyncPlay/List` gives it
 */
export async function newGroup(who, name, post = (action, body) => syncPlay(who, action, body)) {
  const before = new Set((await listGroups(who)).map((g) => g.GroupId));
  await post('New', { GroupName: name });
  const made = (await listGroups(who)).filter(
    (g) => g.GroupName === name && !before.has(g.GroupId),
  );
  if (made.length !== 1) {
    throw new Error(`expected one new group named "${name}", and the server lists ${made.length}`);
  }
  return made[0];
}
export const serverDeviceName = () => getGlobalVal('device.serverDeviceName');
export const signedInName = () => getGlobalVal('user.name');
export const savedGroup = async (userId) =>
  (await odc.readRegistry())?.values?.[userId]?.syncPlayGroup;
export const seekBudget = () => getGlobalVal('rtaSyncPlaySeekBudgetMs');
export const inboxGapCount = () => getGlobalVal('rtaSyncPlayInboxGaps');
export const playbackTimeOffset = () => getGlobalVal('user.settings.playbackSyncPlayTimeOffsetMs');

const TEN_MINUTES_TICKS = 10 * 60 * 10_000_000;

/** The movies that run ten minutes or more, by SortName. */
export async function longMovieIds(who) {
  const query = new URLSearchParams({
    UserId: who.userId,
    IncludeItemTypes: 'Movie',
    Recursive: 'true',
    SortBy: 'SortName',
    SortOrder: 'Ascending',
    Fields: 'RunTimeTicks',
    Limit: '50',
  });
  const data = await getJson(`${who.serverUrl}/Items?${query}`, tokenHeader(who.token));
  return (data?.Items ?? [])
    .filter((item) => (item.RunTimeTicks ?? 0) >= TEN_MINUTES_TICKS)
    .map((item) => item.Id);
}

/**
 * The video `RTA_TRANSCODE_VIDEO` names, for a soak's second item, or '' when the setting is
 * unset. A set name the server does not list, or one under ten minutes, throws: a soak that
 * fell back to another film would report a transcode path it never played.
 */
export async function transcodeVideoId(who, name = RTA_CONFIG.transcodeVideo) {
  if (!name) return '';
  const { id, runTimeTicks } = await findVideo(who, name);
  if (!id) {
    throw new Error(
      `RTA_TRANSCODE_VIDEO names "${name}", which the configured server does not list as a video.`,
    );
  }
  if (runTimeTicks < TEN_MINUTES_TICKS) {
    throw new Error(
      `RTA_TRANSCODE_VIDEO names "${name}", which runs under ten minutes: the soak moves 60 s ahead.`,
    );
  }
  return id;
}

const managerCall = (funcName, funcParams) =>
  odc.callFunc(
    { base: 'global', keyPath: 'syncPlayManager', funcName, funcParams },
    { timeout: 10000 },
  );

export const syncPlayManager = Object.freeze({
  read: (field) => getGlobalVal(`syncPlayManager.${field}`),
  async driftIsUnknown() {
    const result = await odc
      .getValue({ base: 'global', keyPath: 'syncPlayManager.sync.playbackDiffMs' })
      .catch(() => null);
    return result?.found === false || (result?.found === true && result.value == null);
  },
  /**
   * Joining saves the group in the registry, so the next `startFrom()` or `home.arrive()` sees a
   * changed registry and restarts the app, which ends the membership. After a join, move with the
   * screen objects instead.
   */
  join: (groupId) => managerCall('join', [groupId]),
  leave: () => managerCall('leave', []),
  reset: () => managerCall('reset', []),
  repeat: (mode) => managerCall('control', [{ kind: 'repeat', mode }]),
  resumeFollowing: () => managerCall('resumeFollowing', []),
});

const queueCall = (funcName, funcParams = []) =>
  odc.callFunc(
    { base: 'global', keyPath: 'queueManager', funcName, funcParams },
    { timeout: 10000 },
  );

export async function startMovieQueue(firstId, secondId) {
  await queueCall('clear');
  await queueCall('set', [
    [
      { id: firstId, type: 'Movie' },
      { id: secondId, type: 'Movie' },
    ],
  ]);
  await queueCall('setPosition', [0]);
  await queueCall('beginPlaybackStart', ['']);
  await queueCall('playQueue');
}

export const setPlaybackCaps = (caps) => queueCall('setPlaybackCaps', [caps]);
export const getPlaybackCaps = () => queueCall('getPlaybackCaps');

// What `npm run syncplay:record-server` wrote: what a real server sent two scripted members.
const RECORDINGS_DIR = new URL('../../source/mocks/syncplay/server-transcripts/', import.meta.url);

/**
 * The Jellyfin version each recording of the simulator's server was made on.
 * @param {URL} [dir] the folder of recordings
 * @returns {{name: string, server: unknown}[]} one entry for each file, by name
 */
export function recordedServerVersions(dir = RECORDINGS_DIR) {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => ({ name, server: JSON.parse(readFileSync(new URL(name, dir), 'utf8')).server }));
}

/**
 * Whether the recordings are as new as the server a run talks to. A recording older than the
 * server may hold answers that server no longer gives, and the simulator's check would go on
 * passing against them.
 * @param {unknown} serverVersion the server's `Version`, from `/System/Info/Public`
 * @param {{name: string, server: unknown}[]} recordings from `recordedServerVersions`
 * @returns {{verdict: 'current' | 'behind' | 'prerelease' | 'unreadable', message: string}}
 *   `prerelease` for a release candidate or a master build, which the recordings do not follow;
 *   `unreadable` when a version is not one this can compare, or no recording was found
 */
export function recordingsAgainst(serverVersion, recordings) {
  if (recordings.length === 0)
    return { verdict: 'unreadable', message: 'no recording of the simulator’s server was found' };
  const unread = recordings.filter((recording) => !isReleaseVersionBase(recording.server));
  if (unread.length > 0)
    return {
      verdict: 'unreadable',
      message: `${unread.map((recording) => recording.name).join(', ')} names no release as its server`,
    };
  const version = typeof serverVersion === 'string' ? serverVersion.trim() : '';
  const base = version.replace(/-.*$/, '');
  if (isUnstableVersion(version) || (base !== version && isReleaseVersionBase(base)))
    return {
      verdict: 'prerelease',
      message: `a ${version} server is not a release, and the recordings of the simulator's server follow releases`,
    };
  if (!isReleaseVersionBase(version))
    return {
      verdict: 'unreadable',
      message: `the server's version (${JSON.stringify(serverVersion)}) is not a release version`,
    };
  const behind = recordings.filter((recording) => compareSemverBase(recording.server, version) < 0);
  if (behind.length === 0)
    return { verdict: 'current', message: `no recording is older than the ${version} server` };
  return {
    verdict: 'behind',
    message:
      `${behind.length} of ${recordings.length} recordings of the simulator's server are older than this ${version} server ` +
      `(${behind.map((recording) => `${recording.name} ${recording.server}`).join(', ')}). ` +
      'Record them again with `npm run syncplay:record-server` (docs/dev/syncplay-soak.md, "Record the server\'s answers again")',
  };
}
