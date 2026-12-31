/**
 * A scripted SyncPlay member with its own session socket. The socket is what tells a member the
 * group's playlist item, and a `Ready` or `Buffering` without that id is ignored by the server. So
 * this is the member that can hold a group's wait open and end it, where a member that only posts
 * requests has to ignore the wait.
 *
 * A player that is ready answers every Seek the group sends it with a new `Ready`. This member
 * does the same while `answerSeeks(true)` holds: another member can move the group a second time
 * inside one wait (a Roku whose seek landed short asks the group to come to it), and a member
 * that stayed silent would hold that wait open.
 */
import { postJson, tokenHeader } from './jellyfin.js';

export const TICKS_PER_MS = 10000;

/**
 * The address of a session's socket. The token's name follows the server, as the app's
 * `remoteProtocol.buildSocketUrl()` does: 10.7 reads `api_key` and ignores `ApiKey`, and 12
 * refuses `api_key`.
 *
 * @param {{serverUrl: string, token: string, serverVersion?: string}} session a signed-in session
 * @param {string} deviceId the device id `session` signed in with
 */
export function sessionSocketUrl(session, deviceId) {
  const [major, minor] = String(session.serverVersion ?? '')
    .split('.')
    .map(Number);
  const tokenName = major === 10 && minor < 8 ? 'api_key' : 'ApiKey';
  return `${session.serverUrl.replace(/^http/, 'ws')}/socket?${tokenName}=${session.token}&deviceId=${deviceId}`;
}

/**
 * Opens the socket of `session` and returns the member.
 *
 * @param {{serverUrl: string, token: string}} session a signed-in session
 * @param {object} options
 * @param {string} options.name the member's name in every row it logs
 * @param {string} options.deviceId the device id `session` signed in with
 * @param {(row: object) => void} [options.log] takes a row for each request sent, command received
 *   and state update received
 */
export async function openMember(session, { name, deviceId, log = () => {} }) {
  const headers = { ...tokenHeader(session.token), 'Content-Type': 'application/json' };
  const ws = new WebSocket(sessionSocketUrl(session, deviceId));
  const keepAlive = () => ws.send(JSON.stringify({ MessageType: 'KeepAlive' }));
  const member = { name, session, playlistItemId: null };
  let answersSeeks = false;
  ws.onmessage = (event) => {
    const at = Date.now();
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    const data = message.Data;
    if (message.MessageType === 'ForceKeepAlive') keepAlive();
    if (message.MessageType === 'SyncPlayCommand') {
      log({
        kind: 'command',
        at,
        who: name,
        command: data.Command,
        positionMs: data.PositionTicks / TICKS_PER_MS,
        whenMs: Date.parse(data.When),
        emittedMs: Date.parse(data.EmittedAt),
      });
      if (data.Command === 'Seek' && answersSeeks) {
        member
          .ask('Ready', { positionMs: data.PositionTicks / TICKS_PER_MS, isPlaying: false })
          .catch((error) =>
            log({
              kind: 'error',
              at: Date.now(),
              who: name,
              request: 'Ready',
              error: String(error),
            }),
          );
      }
    }
    if (message.MessageType !== 'SyncPlayGroupUpdate') return;
    if (data.Type === 'PlayQueue') {
      member.playlistItemId = data.Data.Playlist[data.Data.PlayingItemIndex]?.PlaylistItemId;
    }
    if (data.Type === 'StateUpdate') {
      log({ kind: 'state', at, who: name, state: data.Data.State, reason: data.Data.Reason });
    }
  };
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('the session socket did not open'));
  });
  const timer = setInterval(keepAlive, 20000);

  member.post = (action, body = {}) =>
    postJson(`${session.serverUrl}/SyncPlay/${action}`, headers, body);
  member.close = () => {
    clearInterval(timer);
    ws.close();
  };
  /** Whether each Seek the group sends from now on is answered with a `Ready` at its point. */
  member.answerSeeks = (on) => {
    answersSeeks = on;
  };
  /** A request the member makes: logged, then sent. */
  member.ask = async (request, { positionMs, isPlaying } = {}) => {
    const row = { kind: 'sent', at: Date.now(), who: name, request };
    const body = {};
    if (positionMs !== undefined) {
      row.positionMs = Math.round(positionMs);
      body.PositionTicks = row.positionMs * TICKS_PER_MS;
    }
    if (isPlaying !== undefined) {
      row.isPlaying = isPlaying;
      row.whenMs = row.at;
      body.When = new Date(row.at).toISOString();
      body.IsPlaying = isPlaying;
      body.PlaylistItemId = member.playlistItemId;
    }
    log(row);
    await member.post(request, body);
  };
  return member;
}
