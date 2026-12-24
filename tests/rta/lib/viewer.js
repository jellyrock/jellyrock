/**
 * A Jellyfin account a test makes for itself, for a case that needs a viewing history or a Home
 * arrangement. The account starts with neither, so the case knows all there is on Home, and
 * nothing it sets reaches the account the other specs use. A registry screen can ask for one too.
 *
 * Making one takes an administrator. The test server's main user is one, the public demo's is not.
 */
import crypto from 'node:crypto';
import {
  authenticate,
  deleteRequest,
  getJson,
  postJson,
  sessionDeviceId,
  tokenHeader,
} from './jellyfin.js';
import { sleep } from './steps.js';

const ROLE = 'viewer';
const SUFFIX = /^-[0-9a-f]{8}$/;
// Jellyfin announces a watch data change 500 ms later, and its whole process exits when the account
// is gone by then. So an account is switched off, which stops new changes, and given twice that time.
const SETTLE_BEFORE_DELETE_MS = 1000;

/** Why a case skips when `canMakeViewer()` answers false. */
export const NEEDS_ADMIN = 'makes an account of its own, and this user is not an administrator';

/** Whether the session's user may make accounts. */
export async function canMakeViewer(session) {
  const user = await getJson(
    `${session.serverUrl}/Users/${session.userId}`,
    tokenHeader(session.token),
  );
  return user?.Policy?.IsAdministrator === true;
}

/**
 * This Roku's test accounts: the whole name is the Roku's own key, alone or followed by a hyphen
 * and 8 hex digits, so two Rokus on one server never touch each other's, or a person's.
 */
async function viewersOf(admin) {
  const users = await getJson(`${admin.serverUrl}/Users`, tokenHeader(admin.token));
  const name = sessionDeviceId(ROLE);
  return users.filter(
    ({ Name }) => Name === name || (Name.startsWith(name) && SUFFIX.test(Name.slice(name.length))),
  );
}

/** Switch off these accounts, so nobody can sign in to them or change anything as them. */
async function switchOff(admin, accounts) {
  const headers = { ...tokenHeader(admin.token), 'Content-Type': 'application/json' };
  for (const { Id, Policy } of accounts) {
    if (Policy.IsDisabled) continue;
    await postJson(`${admin.serverUrl}/Users/${Id}/Policy`, headers, {
      ...Policy,
      IsDisabled: true,
    });
  }
}

/**
 * Switch off this Roku's test account, so nobody can sign in to it. It is not deleted: see
 * `newViewer()`, which deletes it once the next one exists.
 */
export async function retireViewer(admin) {
  await switchOff(admin, await viewersOf(admin));
}

/**
 * A new account, hidden from the sign-in screen, and its session. It replaces the one an earlier
 * case or a killed run left. Call `retireViewer()` when the spec ends. `rights` are fields of
 * Jellyfin's user policy to set on it, such as `{ EnableContentDeletion: true }`.
 *
 * The older account is deleted only after the new one exists. Jellyfin gives a deleted newest
 * account's number, and the watch history kept under it, to the next account
 * (jellyfin/jellyfin#18698), so the newest is never deleted.
 *
 * The older account is switched off and left to settle before it is deleted: see
 * `SETTLE_BEFORE_DELETE_MS`.
 */
export async function newViewer(admin, rights = {}) {
  const headers = { ...tokenHeader(admin.token), 'Content-Type': 'application/json' };
  const username = `${sessionDeviceId(ROLE)}-${crypto.randomBytes(4).toString('hex')}`;
  const password = crypto.randomBytes(18).toString('base64url');
  const user = await postJson(`${admin.serverUrl}/Users/New`, headers, {
    Name: username,
    Password: password,
  });
  await postJson(`${admin.serverUrl}/Users/${user.Id}/Policy`, headers, {
    ...user.Policy,
    ...rights,
    IsHidden: true,
  });
  const older = (await viewersOf(admin)).filter(({ Id }) => Id !== user.Id);
  if (older.length > 0) {
    await switchOff(admin, older);
    await sleep(SETTLE_BEFORE_DELETE_MS);
    for (const { Id } of older) await deleteRequest(admin, `/Users/${Id}`);
  }
  return authenticate({ url: admin.serverUrl, username, password }, { role: ROLE });
}

/**
 * A new account that sees what the session's own account sees, plus `rights`, for a screen that
 * shows something that account may not do. It copies the account's policy, so media kept from the
 * account stays hidden, and it is never an administrator.
 */
export async function newViewerLike(admin, session, rights) {
  const { Policy } = await getJson(
    `${admin.serverUrl}/Users/${session.userId}`,
    tokenHeader(admin.token),
  );
  if (!Policy) {
    throw new Error(
      'newViewerLike(): the server gave no policy to copy, so nothing says what to hide',
    );
  }
  return newViewer(admin, { ...Policy, IsAdministrator: false, ...rights });
}
