import { odc } from 'roku-test-automation';
import { getJson, postJson, tokenHeader } from './jellyfin.js';
import { getGlobalVal } from './steps.js';

export const syncPlay = (who, action, body = {}) =>
  postJson(
    `${who.serverUrl}/SyncPlay/${action}`,
    { ...tokenHeader(who.token), 'Content-Type': 'application/json' },
    body,
  );

export const listGroups = (who) =>
  getJson(`${who.serverUrl}/SyncPlay/List`, tokenHeader(who.token));
export const serverDeviceName = () => getGlobalVal('device.serverDeviceName');
export const signedInName = () => getGlobalVal('user.name');
export const savedGroup = async (userId) =>
  (await odc.readRegistry())?.values?.[userId]?.syncPlayGroup;
export const seekBudget = () => getGlobalVal('rtaSyncPlaySeekBudgetMs');
export const playbackTimeOffset = () => getGlobalVal('user.settings.playbackSyncPlayTimeOffsetMs');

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
  const tenMinutesTicks = 10 * 60 * 10_000_000;
  return (data?.Items ?? [])
    .filter((item) => (item.RunTimeTicks ?? 0) >= tenMinutesTicks)
    .map((item) => item.Id);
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
