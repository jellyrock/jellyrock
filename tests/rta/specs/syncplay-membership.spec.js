/**
 * Who is in a SyncPlay group, and who may be, as this Roku shows it:
 * - another member joining and leaving the group is told by name;
 * - the overhang icon stays active on a screen other than Home;
 * - an account that may join groups but not create them gets no New group row;
 * - an account with no SyncPlay access gets no icon.
 * The first two skip on a server with no push channel to the Roku (https without the companion
 * plugin). The last two make an account of their own, so they skip for a user who is not an
 * administrator.
 */
import { afterAll, beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import {
  authenticate,
  authenticateForPush,
  commandChannelAvailable,
  getLibraries,
  libraryIdFor,
} from '../lib/jellyfin.js';
import { invalidateLaunch } from '../lib/launch.js';
import { home, libraryGrid, overlayDialog, syncPlayMenu } from '../lib/screens/index.js';
import {
  listGroups,
  serverDeviceName,
  signedInName,
  syncPlay,
  syncPlayManager,
} from '../lib/syncPlayFixture.js';
import { fieldIs, Key, press, see, toast } from '../lib/verbs.js';
import { canMakeViewer, NEEDS_ADMIN, newViewerLike, retireViewer } from '../lib/viewer.js';

const LOCALE = RTA_CONFIG.languages[0];
const GROUP_NAME = `RTA membership party ${Date.now()}`;
// locale/custom/en_US.json ButtonSyncPlayNewGroup.
const NEW_GROUP = 'New group';

let session;
let member;
let guest;
let pushAvailable;
let groupId;
let landed = false;
let admin;
let viewerMade = false;

const toastShown = (message, label) =>
  see(toast(message), { timeout: 15000, interval: 250, label });
const iconActive = fieldIs('#overhang.#cluster.#syncplayIcon.isActive', (v) => v === true, {
  from: 'scene',
});

const skipWithoutPush = (testCtx) => {
  if (!pushAvailable)
    testCtx.skip(
      'the server has no command channel to this Roku (https without the companion plugin)',
    );
};

beforeAll(async () => {
  session = await authenticateForPush(RTA_CONFIG.server, serverDeviceName);
  pushAvailable = await commandChannelAvailable(session);
  // The group's creator, and a guest that comes and goes. Both sign in as the Roku's own user.
  member = await authenticate(RTA_CONFIG.server, { role: 'membership-member' });
  guest = await authenticate(RTA_CONFIG.server, { role: 'membership-guest' });
  await syncPlay(member, 'Leave').catch(() => {});
  await syncPlay(guest, 'Leave').catch(() => {});
  await syncPlay(member, 'New', { GroupName: GROUP_NAME });
  groupId = (await listGroups(member)).find((g) => g.GroupName === GROUP_NAME)?.GroupId;
  expect(groupId, 'the member created the group').toBeTruthy();
  if (!pushAvailable) return;
  await home.arrive({ session, locale: LOCALE, label: 'syncplay-membership' });
  landed = true;
  await syncPlayManager.join(groupId);
  await see(iconActive, { timeout: 20000, label: 'the Roku in the group' });
});

afterAll(async () => {
  if (landed) await syncPlayManager.leave().catch(() => {});
  if (member) await syncPlay(member, 'Leave').catch(() => {});
  if (guest) await syncPlay(guest, 'Leave').catch(() => {});
  if (viewerMade) {
    await retireViewer(admin);
    invalidateLaunch('the Roku was signed in as an account this spec has deleted');
  }
});

it('another member joining and then leaving the group is told by name', async (testCtx) => {
  skipWithoutPush(testCtx);
  const name = await signedInName();
  expect(name, "the signed-in user's name was read").toBeTruthy();
  await syncPlay(guest, 'Join', { GroupId: groupId });
  await toastShown(`${name} has joined the group.`, "the toast for another member's join");
  await syncPlay(guest, 'Leave');
  await toastShown(`${name} has left the group.`, "the toast for another member's leave");
  expect(await syncPlayManager.read('inGroup'), 'this Roku is still a member').toBe(true);
});

it('the icon stays active on a library screen', async (testCtx) => {
  skipWithoutPush(testCtx);
  const libraryId = libraryIdFor(await getLibraries(session), 'movies');
  await libraryGrid.arrive({ collectionType: 'movies', libraryId });
  await libraryGrid.settled({ label: 'the movies library, in a group' });
  expect(await libraryGrid.shown.met(), 'a library screen, not Home').toBe(true);
  expect(await syncPlayMenu.iconField('isActive'), 'the icon is active away from Home').toBe(true);
  expect(await syncPlayManager.read('inGroup'), 'still a member').toBe(true);
});

it('an account that may only join groups gets the group row and no New group row', async (testCtx) => {
  admin = await authenticate(RTA_CONFIG.server);
  if (!(await canMakeViewer(admin))) testCtx.skip(NEEDS_ADMIN);
  if (landed) await syncPlayManager.leave().catch(() => {});
  const viewer = await newViewerLike(admin, admin, { SyncPlayAccess: 'JoinGroups' });
  viewerMade = true;
  if (!(await commandChannelAvailable(viewer)))
    testCtx.skip('the SyncPlay menu is not offered without a push channel (the icon is disabled)');
  await home.arrive({
    session: viewer,
    locale: LOCALE,
    label: 'syncplay-membership, join only',
    fresh: 'a new account',
  });
  const groups = await listGroups(viewer);
  expect(
    groups.some((g) => g.GroupId === groupId),
    'the account can see the group',
  ).toBe(true);
  await syncPlayMenu.focusIcon();
  await syncPlayMenu.open();
  const titles = await syncPlayMenu.rows(groups.length, 'a join-only account');
  expect(
    titles.some((t) => t.includes(GROUP_NAME)),
    'the group is offered',
  ).toBe(true);
  expect(titles, 'no row creates a group').not.toContain(NEW_GROUP);
  await press(Key.Back, {
    causes: overlayDialog.closed,
    label: 'SyncPlay menu dismissed',
    timeout: 10000,
  });
});

it('an account with no SyncPlay access gets no icon', async (testCtx) => {
  admin = await authenticate(RTA_CONFIG.server);
  if (!(await canMakeViewer(admin))) testCtx.skip(NEEDS_ADMIN);
  const viewer = await newViewerLike(admin, admin, { SyncPlayAccess: 'None' });
  viewerMade = true;
  await home.arrive({
    session: viewer,
    locale: LOCALE,
    label: 'syncplay-membership, no access',
    fresh: 'a new account',
  });
  // The cluster is drawn (its search icon is there), and the SyncPlay icon is not in it.
  await see(
    fieldIs('#overhang.#cluster.#searchIcon.subtype()', (v) => typeof v === 'string', {
      from: 'scene',
    }),
    { timeout: 15000, label: "the overhang's icons drawn" },
  );
  expect(
    await syncPlayMenu.iconField('subtype()'),
    'no SyncPlay icon for an account with no access',
  ).toBeUndefined();
});
