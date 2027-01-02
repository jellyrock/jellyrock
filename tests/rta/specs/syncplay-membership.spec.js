/**
 * Who is in a SyncPlay group, and who may be, as this Roku shows it:
 * - another member joining and leaving the group is told by name;
 * - the overhang icon stays active on a screen other than Home;
 * - its session socket drops, the server ends its membership, and it joins the group again;
 * - the Join of such a rejoin is lost once, and it joins again; lost twice, it says it could not
 *   get back;
 * - an account that may join groups but not create them gets no New group row;
 * - an account with no SyncPlay access gets no icon.
 * The first three skip on a server with no push channel to the Roku (https without the companion
 * plugin). The last two make an account of their own, so they skip for a user who is not an
 * administrator.
 */
import { afterAll, beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { arrange } from '../lib/arrange.js';
import { failRequests } from '../lib/failRequests.js';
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
  newGroup,
  serverDeviceName,
  signedInName,
  syncPlay,
  syncPlayManager,
  uniqueGroupName,
} from '../lib/syncPlayFixture.js';
import { fieldIs, Key, press, see, toast } from '../lib/verbs.js';
import { canMakeViewer, NEEDS_ADMIN, newViewerLike, retireViewer } from '../lib/viewer.js';

const LOCALE = RTA_CONFIG.languages[0];
const GROUP_NAME = uniqueGroupName('RTA membership party');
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
const iconInactive = fieldIs('#overhang.#cluster.#syncplayIcon.isActive', (v) => v === false, {
  from: 'scene',
});
// A rejoin's Join waits this long for its answer before the app sends it again, and as long again
// before it gives up (syncPlayState.REJOIN_ANSWER_CHECKS looks, one second apart).
const REJOIN_ANSWER_MS = 15000;
// The SyncPlay Join's request id (ApiClient.BuildSyncPlayRequest): a failing rule drops it unsent.
const JOIN_REQUEST = 'syncPlayJoin';
const dropSocket = () =>
  arrange('rtaCloseSessionSocket', (Date.now() % 1_000_000_000) + 1, { from: 'global' });
// `#toast.message` keeps its last text after the toast hides, and the case before these says a
// rejoin's own words. So a new toast is one drawn after none was on screen, with that message.
const toastDrawn = (isDrawn) =>
  fieldIs('#toastContainer.opacity', (v) => v === (isDrawn ? 1 : 0), { from: 'scene' });
const noToast = () => see(toastDrawn(false), { timeout: 15000, label: 'no toast on screen' });
const newToast = async (message, timeout, label) => {
  await see(toastDrawn(true), { timeout, interval: 250, label: `${label}, drawn` });
  await see(toast(message), { timeout: 3000, label });
};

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
  ({ GroupId: groupId } = await newGroup(member, GROUP_NAME));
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

// `m.global.rtaCloseSessionSocket` (RTA builds only): each new number makes the app drop its session
// socket once, as a lost connection does. The server ends a session with no socket and takes it
// out of its group, and answers this Roku's next request with NotInGroup.
it('its session socket drops: the server ends the membership, and this Roku joins the group again', async (testCtx) => {
  skipWithoutPush(testCtx);
  if (session.serverUrl.startsWith('https:'))
    testCtx.skip('an HTTPS server has no session socket to drop: the long poll stands in for it');
  expect(await syncPlayManager.read('inGroup'), 'a member before the drop').toBe(true);
  const reopensBefore = await syncPlayManager.read('sync.socketReopens');
  expect(typeof reopensBefore, 'the count of reopened sockets was read').toBe('number');
  await dropSocket();
  await toastShown(`Reconnected to ${GROUP_NAME}.`, 'the toast for the rejoin');
  await see(iconActive, { timeout: 20000, label: 'the icon active after the rejoin' });
  expect(await syncPlayManager.read('groupId'), 'in the same group').toBe(groupId);
  expect(
    await syncPlayManager.read('sync.socketReopens'),
    'the app reopened its own socket',
  ).toBeGreaterThan(reopensBefore);
});

// The three cases that drop the socket are as many rejoins as the app allows in ten minutes
// (syncPlayState.REJOIN_LIMIT): a fourth in this spec would not be joined again.
it('a rejoin whose Join is lost joins again, and this Roku is back in the group', async (testCtx) => {
  skipWithoutPush(testCtx);
  if (session.serverUrl.startsWith('https:'))
    testCtx.skip('an HTTPS server has no session socket to drop: the long poll stands in for it');
  expect(await syncPlayManager.read('inGroup'), 'a member before the drop').toBe(true);
  await noToast();
  try {
    await failRequests([{ prefix: JOIN_REQUEST, kind: 'timeout', times: 1 }]);
    await dropSocket();
    await see(iconInactive, { timeout: 20000, label: 'out of the group after the drop' });
    const outAt = Date.now();
    await newToast(
      `Reconnected to ${GROUP_NAME}.`,
      REJOIN_ANSWER_MS + 25000,
      'the toast for the rejoin, after the second Join',
    );
    // A first Join that got through answers in a second or two: this long says it was lost.
    expect(Date.now() - outAt, 'the first Join was lost').toBeGreaterThan(REJOIN_ANSWER_MS - 5000);
    await see(iconActive, { timeout: 20000, label: 'the icon active after the rejoin' });
    expect(await syncPlayManager.read('groupId'), 'in the same group').toBe(groupId);
  } finally {
    await failRequests([]);
  }
}, 120000);

it('a rejoin whose Join is lost twice gives up, and says it could not get back', async (testCtx) => {
  skipWithoutPush(testCtx);
  if (session.serverUrl.startsWith('https:'))
    testCtx.skip('an HTTPS server has no session socket to drop: the long poll stands in for it');
  expect(await syncPlayManager.read('inGroup'), 'a member before the drop').toBe(true);
  await noToast();
  try {
    await failRequests([{ prefix: JOIN_REQUEST, kind: 'timeout', times: 2 }]);
    await dropSocket();
    await see(iconInactive, { timeout: 20000, label: 'out of the group after the drop' });
    await newToast(
      `Couldn't get back into ${GROUP_NAME}. Open SyncPlay to join again.`,
      2 * REJOIN_ANSWER_MS + 25000,
      'the toast for a rejoin that got no answer',
    );
    expect(await syncPlayManager.read('inGroup'), 'out of the group').toBe(false);
    expect(await syncPlayMenu.iconField('isActive'), 'the icon is inactive').toBe(false);
  } finally {
    await failRequests([]);
  }
  // Back in, as the toast says to do, so the group is as the cases after this one expect.
  await syncPlayManager.join(groupId);
  await see(iconActive, { timeout: 20000, label: 'the Roku in the group again' });
}, 150000);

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
