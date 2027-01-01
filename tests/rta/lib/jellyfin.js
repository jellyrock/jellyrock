/**
 * Minimal Jellyfin demo-server REST helpers used to authenticate and locate the
 * hero movie. Plain node http/https, with no SDK dependency.
 *
 * ## A failed request is never an empty result
 *
 * Every authenticated helper below used to end in `.catch(() => null)`, so a 401 or
 * a dropped connection returned the same value as a successful query that found
 * nothing. Callers cannot tell those apart, and they read the sentinel as a fact
 * about the FIXTURE, which is how a transport failure becomes a confident false
 * statement about the demo server.
 *
 * That is not theoretical, and it is worse than a red run. Measured 2026-08-12:
 * `genreItemNames` queries its genres SEQUENTIALLY, and a session eviction partway
 * through the loop made the first two genres return their items and the remaining
 * twelve return empty sets. The output was not an error. It was a coherent, fully
 * plausible picture of a demo server whose content had thinned to two genres, which
 * was then written up as a finding and reasoned from. All 14 genres were populated
 * the whole time. The reader who believed it had this exact defect open in front of
 * them and had diagnosed it moments before.
 *
 * The rule that follows: **absence is only ever reported from a request that
 * SUCCEEDED.** `findMovie` may still say "not in the library", `getLibraries` may
 * still return `[]`, but only after the server actually answered. Anything else
 * throws, and the run stops rather than reasoning from a fiction.
 *
 * The one deliberate exception is marked at its call site in `authenticate`.
 */
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import { FAILURE_KINDS, markRecorded, recordFailure } from '../../../scripts/run-record.js';
import { RTA_CONFIG, isPrivateServer } from '../config.js';
import { timed } from './step-timing.js';
import {
  MAX_SEEK_TRACK_SECONDS,
  MIN_BITRATE_CAP_SOURCE_BPS,
  MIN_SEEK_TRACK_SECONDS,
} from './fixture-contract.js';

/**
 * A request that reached a verdict we cannot use: a non-2xx status, or a transport
 * error with no status at all.
 *
 * Typed rather than a bare `Error` so the run record can tell an INFRASTRUCTURE
 * failure from an app failure. A 401 midway through a suite says nothing about the
 * app; counting it red inflates a flake rate and counting it green hides a real
 * failure, so `rta-run.js` marks the run a non-sample and drops it from the
 * population. Same partition, and same reasoning, as `crashed`/`interrupted` in
 * `scripts/run-record.js`.
 */
export class JellyfinRequestError extends Error {
  constructor(method, urlStr, status, statusMessage, cause) {
    const where = `${method} ${urlStr}`;
    super(status ? `${where} -> ${status} ${statusMessage}` : `${where} -> ${cause?.message}`);
    this.name = 'JellyfinRequestError';
    /** HTTP status, or `null` when the request never got one (DNS, reset, timeout). */
    this.status = status ?? null;
    this.url = urlStr;
    if (cause) this.cause = cause;
  }

  /** A dead or evicted session, as opposed to a request the server refused on merit. */
  get isAuth() {
    return this.status === 401 || this.status === 403;
  }
}

/** True for anything this module throws because the SERVER, not the app, failed us. */
export const isRequestError = (e) => e instanceof JellyfinRequestError;

/**
 * Write the failure into the run record, at the throw site, before it propagates.
 *
 * Recorded HERE and not where it surfaces because by the time it surfaces the cause
 * is gone: a 401 inside `getLibraries` reaches the operator as an assertion failure
 * in a screen test several frames away, and the exit code cannot tell the parent
 * process the difference. This is the only place that still knows the request failed
 * and why. Same reasoning as `diagnostics.js` capturing device state at its throw
 * site: a cause not written down when it happens is not recoverable afterwards.
 *
 * Best-effort by construction: a record that cannot be written must never replace the
 * error it was describing.
 */
function fail(err) {
  try {
    recordFailure({
      kind: FAILURE_KINDS.SERVER_REQUEST_FAILED,
      at: new Date().toISOString(),
      message: err.message,
      status: err.status,
      url: err.url,
      isAuth: err.isAuth || undefined,
    });
    markRecorded(err, FAILURE_KINDS.SERVER_REQUEST_FAILED);
  } catch {
    /* the error we return is the signal that matters */
  }
  return err;
}

/**
 * Modern Jellyfin auth header for an authenticated request. Newer servers (for example the v12
 * unstable demo) REJECT the legacy `X-Emby-Token` (401) and `X-Emby-Authorization` (400)
 * headers; the `Authorization: MediaBrowser ...` form is what current Jellyfin and JellyRock
 * itself send, and 10.x accepts it too, so this one header works across every demo server.
 */
export const tokenHeader = (token) => ({ Authorization: `MediaBrowser Token="${token}"` });

/**
 * Timed under `server`; see `postJsonUntimed`.
 *
 * @type {typeof postJsonUntimed}
 */
export function postJson(...args) {
  return timed('server', () => postJsonUntimed(...args));
}

/** JSON POST over node http/https (picks the module by URL scheme). */
function postJsonUntimed(urlStr, headers, bodyObj) {
  const url = new URL(urlStr);
  const mod = url.protocol === 'http:' ? http : https;
  const body = JSON.stringify(bodyObj);
  return new Promise((resolve, reject) => {
    const req = mod.request(
      url,
      { method: 'POST', headers: { ...headers, 'Content-Length': Buffer.byteLength(body) } },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            // A 204 (the SyncPlay routes) has no body: `null`, not a JSON.parse throw inside
            // this handler, which no caller's catch can reach and which leaves the promise
            // pending for good.
            resolve(data.trim() === '' ? null : JSON.parse(data));
          } else
            reject(
              fail(new JellyfinRequestError('POST', urlStr, res.statusCode, res.statusMessage)),
            );
        });
      },
    );
    req.on('error', (e) => reject(fail(new JellyfinRequestError('POST', urlStr, null, null, e))));
    req.write(body);
    req.end();
  });
}

/**
 * Mark (`POST`) or unmark (`DELETE`) `itemId` as a favorite of the session's user through the
 * server API, so a spec can set the state the app then shows and put it back afterwards.
 * Resolves on a 2xx, and throws a typed `JellyfinRequestError` otherwise.
 *
 * The route follows the app's own choice (`ApiClient.BuildMarkFavoriteRequest`): from 10.9
 * (apiVersion 2, the boundary `resolveApiVersion()` draws) it is `/UserFavoriteItems/{id}`,
 * before that the legacy `/Users/{userId}/FavoriteItems/{id}`, which 10.7 and 10.8 serve alone.
 */
export async function setFavorite(session, itemId, isFavorite) {
  const info = await getJson(`${session.serverUrl}/System/Info/Public`, {});
  const [maj, min] = String(info?.Version ?? '')
    .split('.')
    .map((n) => Number.parseInt(n, 10));
  const isV2 =
    Number.isFinite(maj) && Number.isFinite(min) && (maj > 10 || (maj === 10 && min >= 9));
  const urlStr = isV2
    ? `${session.serverUrl}/UserFavoriteItems/${itemId}?userId=${session.userId}`
    : `${session.serverUrl}/Users/${session.userId}/FavoriteItems/${itemId}`;
  const url = new URL(urlStr);
  const mod = url.protocol === 'http:' ? http : https;
  const method = isFavorite ? 'POST' : 'DELETE';
  return new Promise((resolve, reject) => {
    const req = mod.request(url, { method, headers: tokenHeader(session.token) }, (res) => {
      res.resume();
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) resolve();
        else
          reject(fail(new JellyfinRequestError(method, urlStr, res.statusCode, res.statusMessage)));
      });
    });
    req.on('error', (e) => reject(fail(new JellyfinRequestError(method, urlStr, null, null, e))));
    req.end();
  });
}

/**
 * The ids of every item the user has marked favorite, across all libraries (artists
 * included: one `/Items` query with `Filters=IsFavorite` returns them, checked against the
 * demo on 2026-12-01). Throws on a failed request, so an empty list is the server's answer.
 *
 * @returns {Promise<string[]>}
 */
export async function favoriteIds(session) {
  const url =
    `${session.serverUrl}/Items?UserId=${session.userId}` + '&Filters=IsFavorite&Recursive=true';
  const data = await getJson(url, tokenHeader(session.token));
  return (data?.Items ?? []).map((item) => item.Id);
}

/**
 * Make the user's favorites exactly `ids`: unmark every other favorite and mark the missing
 * ones. Exact, not added to: the public demo is shared, and other visitors star items, so
 * only a fixed set draws the same Favorites screen twice. To restore, read `favoriteIds`
 * first and call this again with that list.
 *
 * Every request throws on failure (`JellyfinRequestError`), so a restore that did not land
 * fails the run rather than quietly changing the demo.
 *
 * @param {{serverUrl: string, userId: string, token: string}} session
 * @param {string[]} ids
 */
export async function setExactFavorites(session, ids) {
  const found = await favoriteIds(session);
  for (const id of found.filter((i) => !ids.includes(i))) await setFavorite(session, id, false);
  for (const id of ids.filter((i) => !found.includes(i))) await setFavorite(session, id, true);
}

/** Roku and Jellyfin count playback positions in ticks of 100 ns. */
export const TICKS_PER_SECOND = 10000000;

/** @param {number} seconds */
export const secondsToTicks = (seconds) => Math.round(seconds * TICKS_PER_SECOND);

/**
 * The watch state the user holds on an item, as the server stores it. Throws on a failed
 * request (`JellyfinRequestError`). A missing field reads as unwatched (`false`, `0`, no
 * play count, no last played date).
 *
 * @returns {Promise<{Played: boolean, PlaybackPositionTicks: number, PlayCount: number, LastPlayedDate: string | null}>}
 */
export async function getUserData(session, itemId) {
  const url = `${session.serverUrl}/Users/${session.userId}/Items/${itemId}`;
  const data = await getJson(url, tokenHeader(session.token));
  return {
    Played: Boolean(data?.UserData?.Played),
    PlaybackPositionTicks: data?.UserData?.PlaybackPositionTicks ?? 0,
    PlayCount: data?.UserData?.PlayCount ?? 0,
    LastPlayedDate: data?.UserData?.LastPlayedDate ?? null,
  };
}

/**
 * Sets an item's resume position (and, when given, its played flag, play count and last
 * played date) on the server. The play count and date are sent only when given, so a call
 * without them leaves both as the server has them. The route
 * is 10.9 and later. Throws on a failed request (`JellyfinRequestError`), so a restore that
 * did not land fails the run rather than quietly changing the demo. To put state back, read
 * `getUserData` first and pass what it returned.
 *
 * @param {{serverUrl: string, userId: string, token: string}} session
 * @param {string} itemId
 * @param {number} positionTicks
 * @param {{played?: boolean, playCount?: number, lastPlayedDate?: string | null}} [opts]
 */
export async function setPlaybackPosition(
  session,
  itemId,
  positionTicks,
  { played = false, playCount, lastPlayedDate } = {},
) {
  const body = { PlaybackPositionTicks: positionTicks, Played: played };
  if (playCount !== undefined) body.PlayCount = playCount;
  if (lastPlayedDate !== undefined) body.LastPlayedDate = lastPlayedDate;
  await postJson(
    `${session.serverUrl}/UserItems/${itemId}/UserData?userId=${session.userId}`,
    { ...tokenHeader(session.token), 'Content-Type': 'application/json' },
    body,
  );
}

/**
 * Marks an item unplayed for the session's user: clears the played flag, the play count, the
 * saved place and the last played date. It is the only way to clear the date, because the
 * server ignores `LastPlayedDate: null` on the UserData post. Throws on a failed request
 * (`JellyfinRequestError`).
 *
 * @param {{serverUrl: string, userId: string, token: string}} session
 * @param {string} itemId
 */
export function markUnplayed(session, itemId) {
  return deleteRequest(session, `/UserPlayedItems/${itemId}?userId=${session.userId}`);
}

/**
 * Put back the watch state `getUserData` found on an item. The server ignores a null date on a
 * post, so only a mark-unplayed clears one that playback set. Throws on a failed request.
 *
 * Every Roku signs in as one test account, so a run that plays the same title at the same time
 * has its place overwritten by this.
 */
export async function restoreUserData(session, itemId, found) {
  if (found.LastPlayedDate === null) await markUnplayed(session, itemId);
  await setPlaybackPosition(session, itemId, found.PlaybackPositionTicks, {
    played: found.Played,
    playCount: found.PlayCount,
    lastPlayedDate: found.LastPlayedDate,
  });
}

/** Send a DELETE as the session's user. Throws on a failed request (`JellyfinRequestError`). */
export function deleteRequest(session, pathAndQuery) {
  return timed('server', () => {
    const urlStr = `${session.serverUrl}${pathAndQuery}`;
    const url = new URL(urlStr);
    const mod = url.protocol === 'http:' ? http : https;
    return new Promise((resolve, reject) => {
      const req = mod.request(
        url,
        { method: 'DELETE', headers: tokenHeader(session.token) },
        (res) => {
          res.resume();
          res.on('end', () => {
            if (res.statusCode >= 200 && res.statusCode < 300) resolve();
            else
              reject(
                fail(new JellyfinRequestError('DELETE', urlStr, res.statusCode, res.statusMessage)),
              );
          });
        },
      );
      req.on('error', (e) =>
        reject(fail(new JellyfinRequestError('DELETE', urlStr, null, null, e))),
      );
      req.end();
    });
  });
}

// `favoritesFixtureIds()` and preflight's `home-favorites` check both read this list.
export const FAVORITES_FIXTURE_PICKS = Object.freeze([
  { collectionType: 'movies', type: 'Movie', count: 3 },
  { collectionType: 'tvshows', type: 'Series', count: 1 },
]);

/**
 * The fixed favorites the Favorites screens show: the first items by `SortName` of each pick
 * in `FAVORITES_FIXTURE_PICKS` (type `Movie` only, for the reason `firstMovie` gives). A
 * library the server lacks adds nothing.
 *
 * @returns {Promise<string[]>}
 */
export async function favoritesFixtureIds(session, libraries) {
  const firstOf = async (collectionType, type, count) => {
    const parentId = libraryIdFor(libraries, collectionType);
    if (!parentId) return [];
    const url =
      `${session.serverUrl}/Items?UserId=${session.userId}&ParentId=${parentId}` +
      `&IncludeItemTypes=${type}&Recursive=true&SortBy=SortName&SortOrder=Ascending`;
    const data = await getJson(url, tokenHeader(session.token));
    return (data?.Items ?? [])
      .filter((item) => item.Type === type)
      .slice(0, count)
      .map((item) => item.Id);
  };
  const ids = [];
  for (const pick of FAVORITES_FIXTURE_PICKS) {
    ids.push(...(await firstOf(pick.collectionType, pick.type, pick.count)));
  }
  return ids;
}

/**
 * Whether the server can push a command (a SyncPlay group update, a remote-control
 * command) to the Roku. Over http:// the app opens the session socket; over https:// Roku
 * has no socket TLS, so the app needs the companion plugin's long poll, probed at its
 * /JellyRock/RemoteControl/info route (`remoteProtocol.buildProbeUrl`). The public demo is
 * https:// without the plugin, so a spec that waits for a pushed update skips there, visibly.
 */
export async function commandChannelAvailable(session) {
  if (new URL(session.serverUrl).protocol === 'http:') return true;
  const info = await getJson(
    `${session.serverUrl}/JellyRock/RemoteControl/info`,
    tokenHeader(session.token),
    { allowNotFound: true },
  );
  return info !== undefined;
}

/**
 * The Roku app's own session, found by the DeviceId the app signs in with
 * (`m.global.device.serverDeviceName`, which `buildAuthHeader` sends), so a cast never
 * reaches another Roku signed in to the same server. A REST caller of the same account can
 * then send it a remote command, as a cast from another client does. Throws when no such
 * session takes remote commands: a cast that reaches nothing would prove nothing.
 */
export async function appSession(session, deviceId) {
  const query = new URLSearchParams({ controllableByUserId: session.userId, deviceId });
  const sessions = await getJson(
    `${session.serverUrl}/Sessions?${query}`,
    tokenHeader(session.token),
  );
  const app = (sessions || []).find(
    (s) => s.DeviceId === deviceId && s.SupportsRemoteControl === true,
  );
  if (!app) throw new Error(`no session takes remote commands for DeviceId ${deviceId}`);
  return app;
}

/** What a cast from another client sends: POST /Sessions/{id}/Playing with PlayNow. */
export function playOnSession(session, sessionId, itemIds) {
  const query = new URLSearchParams({ playCommand: 'PlayNow', itemIds: itemIds.join(',') });
  return postJson(
    `${session.serverUrl}/Sessions/${sessionId}/Playing?${query}`,
    { ...tokenHeader(session.token), 'Content-Type': 'application/json' },
    {},
  );
}

/**
 * Timed under `server`; see `getJsonUntimed`.
 *
 * @type {typeof getJsonUntimed}
 */
export function getJson(...args) {
  return timed('server', () => getJsonUntimed(...args));
}

/** JSON GET over node http/https. */
function getJsonUntimed(urlStr, headers, { allowNotFound = false } = {}) {
  const url = new URL(urlStr);
  const mod = url.protocol === 'http:' ? http : https;
  return new Promise((resolve, reject) => {
    const req = mod.request(url, { method: 'GET', headers }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(JSON.parse(data));
        else if (allowNotFound && res.statusCode === 404) resolve(undefined);
        else
          reject(fail(new JellyfinRequestError('GET', urlStr, res.statusCode, res.statusMessage)));
      });
    });
    req.on('error', (e) => reject(fail(new JellyfinRequestError('GET', urlStr, null, null, e))));
    req.end();
  });
}

/**
 * Timed under `server`; see `getBufferUntimed`.
 *
 * @type {typeof getBufferUntimed}
 */
export function getBuffer(...args) {
  return timed('server', () => getBufferUntimed(...args));
}

/**
 * GET raw bytes (for example an image) as a Buffer.
 *
 * Types its failures like every other request here even though its only caller
 * (`capture-screenshots.js`, fetching a backdrop) discards the error and falls back.
 * An untyped straggler would make the module's rule (every request throws
 * `JellyfinRequestError`) false, and a rule with one undocumented exception is one
 * a reader has to go and check rather than rely on.
 */
function getBufferUntimed(urlStr, headers) {
  const url = new URL(urlStr);
  const mod = url.protocol === 'http:' ? http : https;
  return new Promise((resolve, reject) => {
    const req = mod.request(url, { method: 'GET', headers }, (res) => {
      if (res.statusCode < 200 || res.statusCode >= 300) {
        res.resume();
        return reject(
          fail(new JellyfinRequestError('GET', urlStr, res.statusCode, res.statusMessage)),
        );
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.on('error', (e) => reject(fail(new JellyfinRequestError('GET', urlStr, null, null, e))));
    req.end();
  });
}

/**
 * The DeviceId a session is minted under.
 *
 * **Jellyfin keys a session to its DeviceId, and authenticating again under the same
 * one EVICTS the previous session's token.** Verified against the demo server
 * 2026-08-12: a second `AuthenticateByName` with an identical DeviceId turned the
 * first token into a 401 on the next request.
 *
 * Every Node-side helper here (the RTA suite, `capture-screenshots.js`,
 * `demos/run.mjs`) used to authenticate as the literal string
 * `"jellyrock-screenshots"`, so any two of them running at once logged each other
 * out. `device-lock.js` hid this by serializing them on ONE device; it becomes
 * reachable the moment two devices are driven at once, which is exactly the
 * two-suite contention experiment. It cost a real run: a probe sharing the DeviceId
 * killed a suite's token 66 s into a 12-minute run, and every server-derived
 * expectation for the rest of that file was computed from swallowed 401s.
 *
 * Per ROLE and per DEVICE, so neither axis can collide: two tools on one device get
 * different ids, and one tool on two devices does too. Stable across runs rather
 * than random per process, so the demo server reuses a session instead of
 * accumulating one per invocation, and the id reads as what it is in the server's
 * session list, which is the difference between debuggable and not.
 *
 * The discriminator is the run's `deviceKey` (the lock already resolved it, and
 * `run-record.js` puts it on the child's env). It falls back to a hash of `ROKU_IP`
 * for the degraded-lock path and for entry points that never took a lock. It is
 * hashed, not raw, because a LAN address is the device's own business and this string
 * is sent to a third-party server.
 */
export function sessionDeviceId(role, deviceKey = undefined) {
  const disc =
    deviceKey ||
    process.env.RTA_DEVICE_KEY ||
    crypto
      .createHash('sha256')
      .update(process.env.ROKU_IP || 'no-device')
      .digest('hex')
      .slice(0, 16);
  return `jellyrock-${role}-${disc}`;
}

/**
 * Authenticate against the demo Jellyfin server -> session used to seed registry.
 *
 * `role` names the tool, and rides into the DeviceId (see `sessionDeviceId` for why
 * two callers must never share one). Defaults to `rta` because the suite is the
 * caller that matters most; the other entry points name themselves.
 *
 * ⚠️ **Not usable for anything the server pushes to the app on servers older than 10.11:** a
 * cast, or a SyncPlay frame. The token this mints belongs to `Client="JellyRock-<role>"`, and
 * before 10.11 Jellyfin binds the app's session socket to the session keyed on the TOKEN's
 * app name, so the socket lands on a `JellyRock-rta` session while the app's requests sit on
 * the `JellyRock` one, and nothing sent to that session reaches the socket. Both work for real
 * users (their token is minted by the app itself); only this seeded token breaks them. Use
 * `authenticateForPush` for those.
 */
export async function authenticate(server, { role = 'rta', deviceKey } = {}) {
  return signIn(server, {
    client: `JellyRock-${role}`,
    device: role,
    deviceId: sessionDeviceId(role, deviceKey),
  });
}

/**
 * A session the server's pushes reach: on a server older than 10.11, its token is minted as
 * the app mints its own (`Client="JellyRock"`, the app's DeviceId), so the app's socket and its
 * requests share one session. From 10.11 the socket binds from the app's own header, so
 * `authenticate` serves. Only the older servers get the app's identity: signing in under a
 * DeviceId ends that device's other sessions, and on a server someone uses, that would sign
 * the Roku out once the run restored its registry.
 *
 * @param {() => Promise<string>} readAppDeviceId - reads `device.serverDeviceName` off the app
 */
export async function authenticateForPush(server, readAppDeviceId) {
  const info = await getJson(`${server.url}/System/Info/Public`, {});
  if (!isBefore10_11(info?.Version)) return authenticate(server);
  const deviceId = await readAppDeviceId();
  if (!deviceId) throw new Error('The app answered with no device.serverDeviceName to sign in as');
  return signIn(server, { client: 'JellyRock', device: 'Roku', deviceId });
}

function isBefore10_11(version) {
  const [major, minor] = String(version).split('.').map(Number);
  return major === 10 && minor < 11;
}

function isBefore10_10(version) {
  const [major, minor] = String(version).split('.').map(Number);
  return major === 10 && minor < 10;
}

async function signIn(server, { client, device, deviceId }) {
  const auth =
    `MediaBrowser Client="${client}", Device="${device}", ` +
    `DeviceId="${deviceId}", Version="1.0.0"`;
  const d = await postJson(
    `${server.url}/Users/AuthenticateByName`,
    { 'Content-Type': 'application/json', Authorization: auth },
    { Username: server.username, Pw: server.password },
  );
  // AuthenticateByName carries no server NAME (only ServerId); the human-readable
  // name lives on the unauthenticated public-info endpoint. seedServerSelect needs
  // it for the saved-server picker entry, so fetch it once here.
  //
  // THE ONE DELIBERATE SWALLOW IN THIS FILE, and it is narrow on purpose: the value
  // is a cosmetic label, the failure cannot be mistaken for a fact about the library
  // (an empty name renders an empty label; nothing downstream reasons from it), and
  // the request is unauthenticated so it cannot mask a session problem. Every other
  // helper here throws (see the module header).
  const info = await getJson(`${server.url}/System/Info/Public`, {}).catch(() => null);
  return {
    serverUrl: server.url,
    userId: d.User.Id,
    username: d.User.Name,
    token: d.AccessToken,
    serverId: d.ServerId,
    serverName: info?.ServerName || '',
    serverVersion: info?.Version || '',
    primaryImageTag: d.User?.PrimaryImageTag || '',
    // Carried so a failure can name the identity it was minted under. `serverId` and
    // `userId` cannot do that job: the stable and unstable demo backends are cloned
    // from one seed DB and report IDENTICAL values for both (measured 2026-08-12:
    // 10.11.11 vs 12.0.0, same `f0b3381…`), so they distinguish neither the server
    // nor the client. `serverUrl` separates the backends; this separates the tools.
    deviceId,
  };
}

/**
 * Locate a movie by Name within the Movies grid. The grid is sorted by SortName
 * ascending (verified to match the app's grid order), so the item's index in this
 * list IS its grid tile index: the number of Right presses from the first tile to
 * focus it.
 *
 * ## `parentId` is what makes the index mean anything
 *
 * The index is only a tile index if this query enumerates the SAME items the grid
 * renders, that is, ONE library. Without `parentId` it spans every library on the
 * server, so on any server with more than one movies-ish library the number is an index
 * into a population the grid never shows, and the nav focuses an arbitrary tile.
 *
 * That went unnoticed because the public demo has a single movies library, where the two
 * populations coincide. Measured 2026-09-20 against the local 12.0 test server: 151
 * movies across NINE libraries, and `osd` opened item `e33c03fc…` while the configured
 * hero was `0363e2dc…`. The suite then timed out reading `#<heroId>.state` on a player
 * that was happily playing something else, which reads as a broken player rather than a
 * mis-aimed nav.
 *
 * Callers pass the id `libraryIdFor(libraries, 'movies')` resolved, the same library
 * `seedHome` landed on, so the grid and this query cannot disagree. Omitting it keeps the
 * old server-wide behavior, which is still correct for a single-library server and is
 * what `firstMovie` (server-wide on purpose) wants.
 *
 * Returns { index, id, backdropUrl } ({0, '', ''} if the movie isn't found).
 * backdropUrl is the promo still (a fallback only; see prepareBackdrop).
 */
export async function findMovie(session, movieName, { parentId } = {}) {
  const url =
    `${session.serverUrl}/Items?UserId=${session.userId}` +
    (parentId ? `&ParentId=${parentId}` : '') +
    `&IncludeItemTypes=Movie&Recursive=true&SortBy=SortName&SortOrder=Ascending`;
  // Throws on a failed request. The `{ index: 0, id: '' }` miss below is reserved for
  // a query that SUCCEEDED and did not list the movie: a fact about the library, and
  // one a caller may legitimately act on. A request that never answered is not that.
  const data = await getJson(url, tokenHeader(session.token));
  const items = data?.Items || [];
  const index = items.findIndex((i) => i.Name === movieName);
  if (index < 0) return { index: 0, id: '', backdropUrl: '' };
  const item = items[index];
  const hasBackdrop = Array.isArray(item.BackdropImageTags) && item.BackdropImageTags.length > 0;
  const kind = hasBackdrop ? 'Backdrop/0' : 'Primary';
  return {
    index,
    id: item.Id,
    backdropUrl: `${session.serverUrl}/Items/${item.Id}/Images/${kind}?maxWidth=1920`,
  };
}

/**
 * The movie used by movieDetails + osd (RTA_CONFIG.heroMovie), scoped to the movies
 * library the grid actually shows. See `findMovie` for why the scope matters.
 */
export const getHero = (session, parentId = undefined) =>
  findMovie(session, RTA_CONFIG.heroMovie, { parentId });

/**
 * The hero movie's id, for a spec that cannot run without it. Throws when the configured
 * server does not list the hero, since `findMovie` answers a miss with an empty id. The
 * message names the setting, never its value or the server, because CI prints it.
 */
export async function requireHeroId(session, spec) {
  const { id } = await getHero(session);
  if (!id) {
    throw new Error(
      `${spec} setup: the hero movie (RTA_HERO_MOVIE) is not on the configured server. ` +
        'Run npm run rta:preflight to see what the server lacks.',
    );
  }
  return id;
}

/**
 * First movie (by SortName) on a server, with its title and where it sits in the list:
 * `{ id, name, index }` (or `{ '', '', 0 }`). Resolved at runtime so a take never assumes a
 * specific title exists on a given demo server (for example the cast-to-another-server take
 * needs a real movie + name on the TARGET server, which may differ from RTA_CONFIG.heroMovie).
 * The name feeds the cast's `itemName` switch-prompt arg. With `parentId`, the first movie of
 * that library, and `index` is the tile a grid walk opens for it, as `findMovie` reads an index.
 *
 * A library that groups movies into collections answers this query with the collections in
 * place of their movies (type `BoxSet`), and a collection's id names no video. So the first
 * entry of type `Movie` is taken, not the first entry.
 */
export async function firstMovie(session, { parentId } = {}) {
  const url =
    `${session.serverUrl}/Items?UserId=${session.userId}` +
    (parentId ? `&ParentId=${parentId}` : '') +
    `&IncludeItemTypes=Movie&Recursive=true&SortBy=SortName&SortOrder=Ascending`;
  // Throws on a failed request; the empty result below means the server answered and
  // the library has no movies. See the module header.
  const data = await getJson(url, tokenHeader(session.token));
  const items = data?.Items || [];
  const index = items.findIndex((i) => i.Type === 'Movie');
  if (index < 0) return { id: '', name: '', index: 0 };
  return { id: items[index].Id, name: items[index].Name, index };
}

/**
 * A video outside the movie libraries (type `Video`, such as the test server's Test files), by
 * exact name. The query is recursive with no parent because such a library can be hidden from
 * the user's views. A miss answers an empty id; a failed request throws.
 */
export async function findVideo(session, name) {
  const url =
    `${session.serverUrl}/Items?UserId=${session.userId}` +
    `&IncludeItemTypes=Video&Recursive=true&Fields=RunTimeTicks`;
  const data = await getJson(url, tokenHeader(session.token));
  const item = (data?.Items ?? []).find((i) => i.Name === name);
  if (!item) return { id: '', runTimeTicks: 0 };
  return { id: item.Id, runTimeTicks: item.RunTimeTicks ?? 0 };
}

/**
 * Set (`value` a web LibraryTab id) or clear (`value` `''`, the web's own "default") the
 * default tab the user picked for a library in the web client: `landing-<key>` in the
 * `usersettings` display preferences (client `emby`), where `key` is the library id, or
 * `livetv` for Live TV. Fetches the whole record and posts it back with that one key
 * changed, as the web does, so nothing else in it moves. Returns the value it replaced
 * (`undefined` when there was none), for the caller to put back.
 *
 * The app reads these preferences at sign-in, so a spec relaunches after setting one.
 * It writes to the server's account, not the device: run it only against a server of
 * your own (`isPrivateServer` in `config.js`), never the shared public demo.
 */
export async function setServerLanding(session, key, value) {
  const prefKey = `landing-${key}`;
  const before = await changeCustomPrefs(session, { [prefKey]: value });
  return before[prefKey];
}

/**
 * Change some of the web client's `usersettings` preferences (client `emby`) and leave the rest
 * as they are. Returns the ones there before.
 */
async function changeCustomPrefs(session, changes) {
  const query = new URLSearchParams({ userId: session.userId, client: 'emby' });
  const urlStr = `${session.serverUrl}/DisplayPreferences/usersettings?${query}`;
  const headers = tokenHeader(session.token);
  const prefs = await getJson(urlStr, headers);
  const before = prefs?.CustomPrefs ?? {};
  await postJson(
    urlStr,
    { ...headers, 'Content-Type': 'application/json' },
    { ...prefs, CustomPrefs: { ...before, ...changes } },
  );
  return before;
}

/**
 * Arrange Home as the web client's Home settings do: `sections` are section names, first row
 * first. The app reads them at sign-in.
 *
 * Only for an account the test made (`newViewer` in `viewer.js`): Jellyfin keeps every slot
 * once it is set, so an account that had none cannot go back to none.
 */
export async function setHomeSections(session, sections) {
  await changeCustomPrefs(
    session,
    Object.fromEntries(sections.map((section, slot) => [`homesection${slot}`, section])),
  );
}

/**
 * Fetch the user's libraries, resolved at RUNTIME so we never hardcode a library
 * GUID (those are minted when a library is created and die if it's recreated /
 * the server is rebuilt). Returns [{ name, collectionType, id }]; callers key off
 * the STABLE collectionType ("movies" | "tvshows" | "music" | "playlists" | ...)
 * and read the current id from here. Used to seed a deterministic default tab
 * (display.<id>.defaultTab) per library.
 */
export async function getLibraries(session) {
  const url = `${session.serverUrl}/Users/${session.userId}/Views`;
  // Throws on a failed request, and this one is the sharpest case in the file.
  // `screens.spec.js` skips a screen when `libraryIdFor` finds no library of its
  // collectionType. That is correct, since a fixture without a Music library is a
  // statement about the fixture, not a regression. But a swallowed 401 here returned
  // `[]`, which drove that same skip with the message `server has no "movies"
  // library` — false, and GREEN. Since this runs once in `beforeAll`, one swallowed
  // 401 would skip every view-based screen and report the run a success. A failing
  // request must never be able to buy a pass.
  const data = await getJson(url, tokenHeader(session.token));
  return (data?.Items || []).map((i) => ({
    name: i.Name,
    collectionType: i.CollectionType,
    id: i.Id,
  }));
}

export async function getAudioItems(session, { limit } = {}) {
  const query = new URLSearchParams({
    IncludeItemTypes: 'Audio',
    Recursive: 'true',
    Fields: 'MediaSources',
  });
  if (limit !== undefined) query.set('Limit', limit);
  const data = await getJson(
    `${session.serverUrl}/Users/${session.userId}/Items?${query}`,
    tokenHeader(session.token),
  );
  return data.Items;
}

export async function getMovieItems(session, parentId) {
  const query = new URLSearchParams({
    ParentId: parentId,
    IncludeItemTypes: 'Movie',
    Recursive: 'true',
    Fields: 'MediaSources',
  });
  const data = await getJson(
    `${session.serverUrl}/Users/${session.userId}/Items?${query}`,
    tokenHeader(session.token),
  );
  return data.Items;
}

/**
 * The movie the capped-bitrate cases play.
 *
 * An item qualifies when its first media source's `Bitrate` is at least
 * `MIN_BITRATE_CAP_SOURCE_BPS`, so a 1 Mbps cap must transcode it. The qualifying movie with
 * the lowest bitrate wins (the cheapest transcode that still proves the cap; the highest
 * could be a 4K remux on a real server), ties broken by `Name` then `Id`; `null` when none
 * qualifies. The caller scopes `items` to the Movies library, since a recursive query
 * without it also returns trailers and pre-rolls.
 */
export function selectBitrateCapMovie(items) {
  const bitrate = (item) => item.MediaSources?.[0]?.Bitrate;
  const qualifies = (item) =>
    typeof bitrate(item) === 'number' && bitrate(item) >= MIN_BITRATE_CAP_SOURCE_BPS;
  const byBitrate = (a, b) =>
    bitrate(a) - bitrate(b) || a.Name.localeCompare(b.Name) || a.Id.localeCompare(b.Id);
  return items.filter(qualifies).sort(byBitrate)[0] ?? null;
}

/**
 * The track the audio-seek cases play for one container (`'flac'` or `'mp3'`).
 *
 * One rule for every spec that needs "the FLAC track": an item qualifies when its container
 * matches and its length is within the seek-track bounds of `fixture-contract.js`. Without a
 * `title`, the shortest qualifying track wins (the cases play the rest of the song, so the
 * shortest is the fastest run), ties broken by `Name` then `Id` so every run picks the same
 * one; `null` when none qualifies. On the demo that is `Jellyfin` and `Thunderdays`.
 *
 * With a `title` (the env override), an exact-name match that qualifies is returned and
 * anything else throws: a named track that is missing is a configuration error, not a reason
 * to play a different fixture.
 */
export function selectSeekTrack(items, container, title = null) {
  const seconds = (item) => item.RunTimeTicks / 1e7;
  const qualifies = (item) =>
    item.MediaSources?.[0]?.Container === container &&
    seconds(item) >= MIN_SEEK_TRACK_SECONDS &&
    seconds(item) <= MAX_SEEK_TRACK_SECONDS;

  if (title) {
    const matches = items.filter((item) => item.Name === title);
    if (matches.length !== 1 || !qualifies(matches[0])) {
      throw new Error(
        `Set RTA_AUDIO_${container.toUpperCase()}_TRACK to the exact title of one ${container} track ` +
          `between ${MIN_SEEK_TRACK_SECONDS}s and ${MAX_SEEK_TRACK_SECONDS}s ` +
          `(found ${matches.length} exact-title matches; a single match must qualify).`,
      );
    }
    return matches[0];
  }

  const byLength = (a, b) =>
    seconds(a) - seconds(b) || a.Name.localeCompare(b.Name) || a.Id.localeCompare(b.Id);
  return items.filter(qualifies).sort(byLength)[0] ?? null;
}

/** Bits per second that a song's stream has when its rate is fixed. An average is never this round. */
const FIXED_RATE_STEP = 8000;

/** Whether a song's bit rate changes as it plays, from the average the server reports for it. */
export function hasChangingBitRate(item) {
  const audio = item.MediaSources?.[0]?.MediaStreams?.find(({ Type }) => Type === 'Audio');
  return Number.isFinite(audio?.BitRate) && audio.BitRate % FIXED_RATE_STEP !== 0;
}

/**
 * Every genre in a library, mapped to the FULL set of item names the server files
 * under it: `Map<genreName, Set<itemName>>`.
 *
 * Mirrors the query `LoadItemsTask2` makes per genre row (same parentId, same
 * includeItemTypes, recursive) but without its `Limit: 6` / `SortBy: Random`, so
 * the result is the complete membership a sampled row must draw from. Resolved at
 * runtime, because the demo server's content is not a fixed contract.
 */
export async function genreItemNames(session, libraryId, includeItemTypes) {
  const headers = tokenHeader(session.token);
  const base = `${session.serverUrl}/Items?userId=${session.userId}&parentId=${libraryId}`;
  // Both queries throw. This helper is where the swallow did its worst damage, and
  // the loop is why: it fetches the genres one at a time, so a session that dies
  // partway through returns real items for the genres before the break and empty sets
  // for every genre after it. Nothing errors, and the result is a perfectly coherent
  // "this library's later genres are empty", a shape no reader questions.
  //
  // The empty set is also the tell that it was always a lie: `/Genres` only lists
  // genres that EXIST in the library, so a genre with no items is self-contradictory.
  // Measured 2026-08-12 with the catches removed: all 14 movie genres populated, all
  // 14 queries fine. The two-genre reading that a swallowed run produced an hour
  // earlier was pure artifact.
  const genres = await getJson(
    `${session.serverUrl}/Genres?userId=${session.userId}` +
      `&parentId=${libraryId}&includeItemTypes=${includeItemTypes}`,
    headers,
  );

  const byGenre = new Map();
  for (const genre of genres?.Items || []) {
    const items = await getJson(
      `${base}&genreIds=${genre.Id}&recursive=true` +
        `&includeItemTypes=${includeItemTypes}&enableTotalRecordCount=false`,
      headers,
    );
    byGenre.set(genre.Name, new Set((items?.Items || []).map((i) => i.Name)));
  }
  return byGenre;
}

/**
 * A letter of the rail that some of a library's movies start with, but not all of them, so a
 * grid holding that letter's movies can be told from the whole library. Asked of the server:
 * `{ letter, railIndex, count }`, or null when no letter splits the library.
 */
export async function letterThatSplitsMovies(session, libraryId) {
  const base =
    `${session.serverUrl}/Items?UserId=${session.userId}&ParentId=${libraryId}` +
    `&IncludeItemTypes=Movie&Recursive=true&Limit=0`;
  const headers = tokenHeader(session.token);
  const total = (await getJson(base, headers))?.TotalRecordCount ?? 0;
  // The rail is #, then A to Z.
  for (let i = 0; i < 26; i++) {
    const letter = String.fromCharCode(65 + i);
    const count = (await getJson(`${base}&NameStartsWith=${letter}`, headers))?.TotalRecordCount;
    if (count > 0 && count < total) return { letter, railIndex: i + 1, count };
  }
  return null;
}

/** Resolve a stable collectionType to the current library id (or null). */
export function libraryIdFor(libraries, collectionType) {
  const lib = (libraries || []).find((l) => l.collectionType === collectionType);
  return lib ? lib.id : null;
}

/** How many recent searches the searchRecent screenshot shows. */
const RECENT_SEARCH_COUNT = 4;

/**
 * The recent searches the searchRecent screenshot seeds. The public demo gets the
 * configured list. A private server gets the names of its first 4 movies by SortName, from
 * its Movies library or, when it has none, from the whole server, so every term finds
 * something there. Throws when there are fewer, since a half-empty list would photograph as
 * a different screen.
 *
 * @returns {Promise<string[]>}
 */
export async function recentSearchTerms(ctx) {
  if (!isPrivateServer({ url: ctx.session.serverUrl })) return [...RTA_CONFIG.recentSearches];
  const parentId = libraryIdFor(ctx.libraries, 'movies');
  const url =
    `${ctx.session.serverUrl}/Items?UserId=${ctx.session.userId}` +
    (parentId ? `&ParentId=${parentId}` : '') +
    `&IncludeItemTypes=Movie&Recursive=true&SortBy=SortName&SortOrder=Ascending` +
    `&Limit=${RECENT_SEARCH_COUNT}`;
  const data = await getJson(url, tokenHeader(ctx.session.token));
  const names = (data?.Items ?? []).slice(0, RECENT_SEARCH_COUNT).map((item) => item.Name);
  if (names.length < RECENT_SEARCH_COUNT) {
    throw new Error(
      `recentSearchTerms: the server has ${names.length} movies, and the recent ` +
        `searches need ${RECENT_SEARCH_COUNT}.`,
    );
  }
  return names;
}

/**
 * First item id of a given Jellyfin type (Recursive, SortName), or '' if none.
 * Used by the deep-link specs to cast a real id resolved at runtime (never
 * hardcoded), for example an 'Audio' item to exercise the instantmix action.
 *
 * The instantmix spec ASSUMES the demo server's library is large enough that
 * `/Items/<this id>/InstantMix` returns a NON-empty mix. The beforeAll guard only checks the
 * id resolved (not that it yields a mix), so on a too-small demo audio library the instantmix
 * test fails as a generic `waitMediaPlaying` timeout, not an obvious "demo can't build a mix".
 */
export async function firstItemId(session, includeItemTypes) {
  const url =
    `${session.serverUrl}/Items?UserId=${session.userId}` +
    `&IncludeItemTypes=${includeItemTypes}&Recursive=true&SortBy=SortName&SortOrder=Ascending&Limit=1`;
  // Throws on a failed request; `''` means the server answered and has no such item.
  // The deeplink spec's beforeAll guard reads that miss as "the fixture cannot support
  // this test", which is only true when the server actually said so.
  const data = await getJson(url, tokenHeader(session.token));
  return data?.Items?.[0]?.Id || '';
}

/**
 * The id of the first film with a local trailer, or '' when the server has none. Throws on a
 * failed request.
 */
export async function filmWithTrailer(session) {
  const url =
    `${session.serverUrl}/Items?userId=${session.userId}` +
    `&includeItemTypes=Movie&recursive=true&sortBy=SortName&fields=LocalTrailerCount`;
  const data = await getJson(url, tokenHeader(session.token));
  return data?.Items?.find((film) => film.LocalTrailerCount > 0)?.Id ?? '';
}

/**
 * The distinct item types, among `includeItemTypes`, that the user has marked favorite: the
 * content a Favorites tab spec depends on. Same query shape as the app's Favorites load
 * (`LoadItemsTask` `favorites`).
 *
 * Throws on a failed request; an empty list means the server answered and the user has no
 * favorite of those types, which a spec must treat as a fixture that cannot support it,
 * never as a pass.
 *
 * @param {{serverUrl: string, userId: string, token: string}} session
 * @param {string} includeItemTypes - a comma-joined list, for example `Movie,Series`
 * @returns {Promise<string[]>}
 */
export async function favoriteItemTypes(session, includeItemTypes) {
  const url =
    `${session.serverUrl}/Items?UserId=${session.userId}` +
    `&Filters=IsFavorite&IncludeItemTypes=${includeItemTypes}&Recursive=true`;
  const data = await getJson(url, tokenHeader(session.token));
  return [...new Set((data?.Items ?? []).map((item) => item.Type))];
}

/**
 * Would the app offer "Manage Subtitles" to a user with this policy on a server
 * with this version and these subtitle fetchers?
 *
 * A capability probe, in the same family as `quickConnectEnabled` and read the
 * same way: a false answer is a fact about the fixture that the caller acts on
 * by SKIPPING, never a regression.
 *
 * It mirrors the app's two gates rather than approximating them, because neither is
 * the obvious rule:
 *
 * 1. PERMISSION: `remoteSubtitles.canSearchSubtitles()`.
 *    - Below 10.9 the endpoints carry only DefaultAuthorization, so ANY
 *      authenticated user may search and the permission does not exist yet.
 *    - From 10.9 they carry Policies.SubtitleManagement, but
 *      EnableSubtitleManagement defaults to FALSE for every account INCLUDING
 *      administrators, and Jellyfin lets admins through regardless. So the flag
 *      alone is the wrong question; admin OR the flag is the right one.
 *    The 10.9 boundary is `resolveApiVersion()` in `source/utils/misc.bs`.
 * 2. A SUBTITLE PROVIDER PLUGIN: `serverCapabilities.subtitleProviderStatusFrom()`.
 *    `/Libraries/AvailableOptions` must list at least one `SubtitleFetchers` entry.
 *
 * Keep both in step with the app: the app deciding the button exists while the
 * suite believes it does not (or the reverse) shows up as a nav timeout that
 * blames the screen.
 *
 * Measured against the public demo (10.11.11) on 2026-09-06: user `demo` is
 * IsAdministrator=false with EnableSubtitleManagement=false. And on 12.0 on
 * 2026-09-14 it reports `SubtitleFetchers: []`. Either alone means the button does
 * not render there, so `subtitlePanel` skips on the default fixture. That is expected,
 * not a broken probe.
 *
 * @param {{version: unknown, policy: unknown, subtitleFetchers: unknown}} facts
 *   `version` from `/System/Info/Public`, `policy` from the user, `subtitleFetchers`
 *   from `/Libraries/AvailableOptions`.
 * @returns {boolean}
 */
export function subtitleSearchOffered({ version, policy, subtitleFetchers }) {
  // Same boundary as resolveApiVersion(): >= 10.9.0 is apiVersion 2.
  const [maj, min] = String(version ?? '')
    .split('.')
    .map((n) => Number.parseInt(n, 10));
  const isV2 =
    Number.isFinite(maj) && Number.isFinite(min) && (maj > 10 || (maj === 10 && min >= 9));

  if (isV2 && policy?.IsAdministrator !== true && policy?.EnableSubtitleManagement !== true) {
    return false;
  }
  return Array.isArray(subtitleFetchers) && subtitleFetchers.length > 0;
}

/**
 * Would the app offer "Manage Subtitles" to THIS user on THIS server?
 *
 * Fetches `/System/Info/Public`, the user and `/Libraries/AvailableOptions`, and
 * answers with `subtitleSearchOffered()`, which holds the rule and why.
 *
 * Throws on any failed request, like every other helper here: a 401 must not be
 * read as "this user cannot manage subtitles". (The APP fails open on a failed
 * provider check; the suite cannot, because it has to know whether to press.)
 *
 * @param {{serverUrl: string, userId: string, token: string}} session
 * @returns {Promise<boolean>}
 */
export async function manageSubtitlesOffered(session) {
  const info = await getJson(`${session.serverUrl}/System/Info/Public`, {});
  const user = await getJson(
    `${session.serverUrl}/Users/${session.userId}`,
    tokenHeader(session.token),
  );
  const options = await getJson(
    `${session.serverUrl}/Libraries/AvailableOptions`,
    tokenHeader(session.token),
  );
  return subtitleSearchOffered({
    version: info?.Version,
    policy: user?.Policy,
    subtitleFetchers: options?.SubtitleFetchers,
  });
}

/**
 * The first movie, in the order the Movies grid lists them, that has both subtitle files beside
 * it and subtitle tracks inside it: `{ index, id, external, embedded }`, the last two counting
 * each kind, or `null` when the server answered and no movie has both.
 *
 * `index` is a tile index only over the library the grid shows, so pass its id (see `findMovie`).
 *
 * @param {{serverUrl: string, userId: string, token: string}} session
 * @param {string} moviesLibraryId
 */
export async function movieWithBothSubtitles(session, moviesLibraryId) {
  const data = await getJson(
    `${session.serverUrl}/Items?UserId=${session.userId}&ParentId=${moviesLibraryId}` +
      '&IncludeItemTypes=Movie&Recursive=true&SortBy=SortName&SortOrder=Ascending' +
      '&Fields=MediaStreams',
    tokenHeader(session.token),
  );
  const films = (data?.Items ?? []).map((item, index) => {
    const subtitles = (item.MediaStreams ?? []).filter((s) => s.Type === 'Subtitle');
    const external = subtitles.filter((s) => s.IsExternal === true).length;
    return { index, id: item.Id, external, embedded: subtitles.length - external };
  });
  return films.find((film) => film.external > 0 && film.embedded > 0) ?? null;
}

/**
 * What the server's subtitle providers find for an item in `language`, the code the app sends
 * (such as `pt-br`). The default is what the app searches for a user with no subtitle language.
 *
 * @param {{serverUrl: string, token: string}} session
 * @param {string} itemId
 * @param {string} [language]
 * @returns {Promise<object[]>}
 */
export async function searchSubtitles(session, itemId, language = 'en') {
  const found = await getJson(
    `${session.serverUrl}/Items/${itemId}/RemoteSearch/Subtitles/${encodeURIComponent(language)}`,
    tokenHeader(session.token),
  );
  return found ?? [];
}

/**
 * Does the server hold TRICKPLAY images for this item?
 *
 * `trickplay`'s nav reveals Roku's filmstrip by scrubbing, and the carousel only appears
 * when the server can serve thumbnails. Without them the spec waits out
 * `#trickplayCarousel.isVisible` and fails. That red reads exactly like a broken
 * scrubber in the app, which is the thing it must not do.
 *
 * Trickplay extraction is OFF by default (`EnableTrickplayImageExtraction`), and nothing
 * in the local test-server setup turns it on. Measured 2026-09-20 across the local 12.0
 * server: every one of its nine libraries reports it false and ZERO of 151 movies carry
 * trickplay data, while the "Generate Trickplay Images" task still reports a clean run,
 * so "the task ran" is not evidence that thumbnails exist. The public demo does have
 * them, which is why the screen has a reference screenshot at all.
 *
 * Reads the field off the item rather than probing the tiles endpoint: `Fields=Trickplay`
 * is the same source the app's own player consults, and an empty object is the server
 * saying "none", distinctly from a 404 on a guessed URL.
 *
 * Throws on a failed request, like every other helper here: a transport error must not
 * be read as "this server has no trickplay".
 *
 * @param {{serverUrl: string, token: string}} session
 * @param {string} itemId
 * @returns {Promise<boolean>}
 */
export async function trickplayAvailable(session, itemId) {
  if (!itemId) return false;
  const data = await getJson(
    `${session.serverUrl}/Items?Ids=${itemId}&Fields=Trickplay`,
    tokenHeader(session.token),
  );
  const trickplay = data?.Items?.[0]?.Trickplay;
  // Shape is { "<mediaSourceId>": { "<width>": {...} } }. Any populated entry is enough.
  return Boolean(trickplay) && Object.keys(trickplay).length > 0;
}

/**
 * Whether a library holds at least one network (studio), which is what the Networks tab
 * of a TV library lists. The demo's metadata for its one series comes and goes, so a
 * screen that shows the tab asks first.
 *
 * Throws on a failed request, like every other helper here: a transport error must not
 * be read as "this library has no networks".
 *
 * @param {{serverUrl: string, userId: string, token: string}} session
 * @param {string} libraryId
 * @returns {Promise<boolean>}
 */
export async function libraryHasNetworks(session, libraryId) {
  if (!libraryId) return false;
  const data = await getJson(
    `${session.serverUrl}/Studios?ParentId=${libraryId}&UserId=${session.userId}&Limit=1`,
    tokenHeader(session.token),
  );
  return (data?.TotalRecordCount ?? data?.Items?.length ?? 0) > 0;
}

/**
 * The ids of what a library or a folder lists, in `SortName` order: what it holds directly, or
 * with `type`, every item of that type in it at any depth. These are the queries the app's own
 * library tabs send.
 */
export async function listedIds(session, parentId, { type } = {}) {
  const data = await getJson(
    `${session.serverUrl}/Items?userId=${session.userId}&parentId=${parentId}&sortBy=SortName` +
      (type ? `&includeItemTypes=${type}&recursive=true` : ''),
    tokenHeader(session.token),
  );
  return data.Items.map((item) => item.Id);
}

/** The ids of the Live TV channels this user sees. */
export async function channelIds(session) {
  const data = await getJson(
    `${session.serverUrl}/LiveTv/Channels?userId=${session.userId}`,
    tokenHeader(session.token),
  );
  return data.Items.map((channel) => channel.Id);
}

/** Each Live TV channel's logo tag by channel id, for the channels that have a logo. */
export async function channelLogos(session) {
  const data = await getJson(
    `${session.serverUrl}/LiveTv/Channels?userId=${session.userId}`,
    tokenHeader(session.token),
  );
  return new Map(
    data.Items.filter((channel) => channel.ImageTags?.Primary).map((channel) => [
      channel.Id,
      channel.ImageTags.Primary,
    ]),
  );
}

/**
 * The first folder a library lists that holds a video, or `null` when none does. A photo album
 * is its own type, so it is never the answer.
 */
export async function firstVideoFolder(session, libraryId) {
  const data = await getJson(
    `${session.serverUrl}/Items?userId=${session.userId}&parentId=${libraryId}&sortBy=SortName`,
    tokenHeader(session.token),
  );
  for (const { Id, Type } of data.Items) {
    if (Type !== 'Folder') continue;
    if ((await listedIds(session, Id, { type: 'Video' })).length > 0) return Id;
  }
  return null;
}

/**
 * Whether the server scopes a library's collections to that library: the app offers a movie or
 * TV library's Collections tab from Jellyfin 12.0 (`collectionsView.MIN_SERVER`).
 */
export function scopesCollections(session) {
  return Number.parseInt(session.serverVersion, 10) >= 12;
}

/**
 * An episode that has a NEXT episode in the same series, resolved at runtime:
 * `{ id, nextId, seriesName, runTimeSeconds }`, or `null` when the server answered and no
 * series has two.
 *
 * Found by capability rather than by name, so a spec built on it runs against any
 * configured server (see #910 for why that matters). Each series is asked for its
 * first two episodes through `/Shows/<id>/Episodes`, the same endpoint and ordering
 * `LoadVideoContentTask.addNextEpisodesToQueue` uses to queue what plays next, so
 * `nextId` is the episode the app itself will advance to.
 *
 * `runTimeSeconds` comes from the SERVER's `RunTimeTicks`, not the player's `duration`.
 * Roku reports `duration = 0` for some live-transcoded streams (the fallback in
 * `VideoPlayerView.onPositionChanged` exists for exactly that), so a caller waiting on the
 * device for it could wait forever on such a fixture. An episode with no known runtime is
 * skipped for the same reason.
 *
 * Series are checked in SortName order and the first match wins, which keeps the pick
 * stable across runs against an unchanged library.
 */
export async function findEpisodeWithNext(session) {
  const seriesUrl =
    `${session.serverUrl}/Items?UserId=${session.userId}` +
    `&IncludeItemTypes=Series&Recursive=true&SortBy=SortName&SortOrder=Ascending&Limit=50`;
  // Throws on a failed request; `null` below is only ever reached from answered queries.
  const series = (await getJson(seriesUrl, tokenHeader(session.token)))?.Items ?? [];

  for (const show of series) {
    const episodesUrl = `${session.serverUrl}/Shows/${show.Id}/Episodes?UserId=${session.userId}&Limit=2`;
    const episodes = (await getJson(episodesUrl, tokenHeader(session.token)))?.Items ?? [];
    if (episodes.length === 2 && episodes[0].RunTimeTicks > 0) {
      return {
        id: episodes[0].Id,
        nextId: episodes[1].Id,
        seriesName: show.Name,
        runTimeSeconds: Math.floor(episodes[0].RunTimeTicks / 10_000_000),
      };
    }
  }
  return null;
}

/**
 * The first intro the server serves in front of an item, as `{ id, runTimeSeconds }`, or
 * `undefined` when it serves none (a server without an intros plugin). A caller skips on
 * `undefined`. An intro with no known runtime throws, since a case cannot seek to its end.
 */
export async function introFor(session, itemId) {
  const introsUrl = `${session.serverUrl}/Users/${session.userId}/Items/${itemId}/Intros`;
  const intros = (await getJson(introsUrl, tokenHeader(session.token)))?.Items ?? [];
  const intro = intros[0];
  if (!intro) return undefined;
  if (!(intro.RunTimeTicks > 0)) {
    throw new Error(
      `intro ${intro.Id} from ${session.serverUrl} has no positive RunTimeTicks, so the case cannot seek it`,
    );
  }
  return { id: intro.Id, runTimeSeconds: Math.floor(intro.RunTimeTicks / 10_000_000) };
}

// Episodes asked for per request while looking for a marked segment.
const EPISODE_PAGE_SIZE = 200;

/**
 * An episode with a marked segment of one type (`Intro`, `Recap`, and so on), as
 * `{ id, seriesName, startSeconds, endSeconds }`, or `null` when no episode the user can see
 * has one, which is every episode of a server older than 10.10: it has no media segments, and
 * the app asks it for none (`supportsMediaSegments()`). The library is read a page at a time, so a large one is searched to its end.
 * Found by capability, never by name, as `findEpisodeWithNext` is. Episodes are
 * checked in SortName order and the first match wins, so the pick is stable on an unchanged
 * library. A segment that starts at 0 is passed over: a case has to be watching before it.
 */
export async function findEpisodeWithSegment(session, type) {
  if (isBefore10_10(session.serverVersion)) return null;
  for (let startIndex = 0; ; startIndex += EPISODE_PAGE_SIZE) {
    const episodesUrl =
      `${session.serverUrl}/Items?UserId=${session.userId}` +
      `&IncludeItemTypes=Episode&Recursive=true&SortBy=SortName&SortOrder=Ascending` +
      `&StartIndex=${startIndex}&Limit=${EPISODE_PAGE_SIZE}`;
    const episodes = (await getJson(episodesUrl, tokenHeader(session.token)))?.Items ?? [];

    for (const episode of episodes) {
      const segmentsUrl = `${session.serverUrl}/MediaSegments/${episode.Id}`;
      const segments = (await getJson(segmentsUrl, tokenHeader(session.token)))?.Items ?? [];
      const segment = segments.find(
        (s) => s.Type === type && s.StartTicks > 0 && s.EndTicks > s.StartTicks,
      );
      if (segment) {
        return {
          id: episode.Id,
          seriesName: episode.SeriesName,
          startSeconds: segment.StartTicks / 10_000_000,
          endSeconds: segment.EndTicks / 10_000_000,
        };
      }
    }
    if (episodes.length < EPISODE_PAGE_SIZE) return null;
  }
}

/**
 * Is Quick Connect switched on for this server?
 *
 * `GET /QuickConnect/Enabled` returns a bare JSON boolean, and 404s on servers
 * older than 10.8. Both are facts about the fixture that the caller acts on by
 * SKIPPING, so a 404 must not throw the way every other helper here does.
 * Hence the narrow status check rather than a blanket catch. Any OTHER failure
 * (401, 500, transport) still propagates, because those say nothing about
 * whether the feature exists and must not be read as "off".
 */
export async function quickConnectEnabled(session) {
  try {
    return (await getJson(`${session.serverUrl}/QuickConnect/Enabled`, {})) === true;
  } catch (e) {
    if (isRequestError(e) && e.status === 404) return false;
    throw e;
  }
}

/**
 * Approve a Quick Connect code on the server, as this session's user.
 *
 * THE REASON QUICK CONNECT IS TESTABLE AT ALL. Approval is normally a human on a
 * second device, which is why this flow shipped for years with no functional
 * coverage; `POST /QuickConnect/Authorize?code=` is that human, and the suite
 * already holds an authenticated session to be them with.
 *
 * Verified end to end against Jellyfin 10.11.11 before the test was written
 * (initiate -> authorize -> connect reports Authenticated -> exchange returns an
 * AccessToken), per the tests/rta/CLAUDE.md rule about checking a
 * content/capability-dependent assertion against the real server first.
 *
 * An UNKNOWN code answers 404, so this THROWS rather than returning false.
 * That was measured, not assumed (probed against 10.11.11 while writing the helper; the
 * first draft of this comment claimed the opposite). That is the right shape for
 * the caller: a code the app displayed and the server does not recognise is a
 * real failure, not a fixture quirk to tolerate.
 */
export async function authorizeQuickConnect(session, code) {
  const url = `${session.serverUrl}/QuickConnect/Authorize?code=${encodeURIComponent(code)}`;
  return (await postJson(url, tokenHeader(session.token), {})) === true;
}
