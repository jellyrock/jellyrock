import { odc } from 'roku-test-automation';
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
