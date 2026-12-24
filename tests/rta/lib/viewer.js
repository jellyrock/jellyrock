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

const ROLE = 'viewer';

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
 * Delete this Roku's test account when the server has it. The name holds the Roku's own key, so
 * two Rokus on one server never delete each other's.
 */
export async function removeViewer(admin) {
  const users = await getJson(`${admin.serverUrl}/Users`, tokenHeader(admin.token));
  const name = sessionDeviceId(ROLE);
  for (const { Id } of users.filter((user) => user.Name === name)) {
    await deleteRequest(admin, `/Users/${Id}`);
  }
}

/**
 * A new account, hidden from the sign-in screen, and its session. It replaces the one an earlier
 * case or a killed run left. Call `removeViewer()` when the spec ends. `rights` are fields of
 * Jellyfin's user policy to set on it, such as `{ EnableContentDeletion: true }`.
 */
export async function newViewer(admin, rights = {}) {
  await removeViewer(admin);
  const headers = { ...tokenHeader(admin.token), 'Content-Type': 'application/json' };
  const username = sessionDeviceId(ROLE);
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
