/**
 * Hardware-free gate on the account a test makes for itself: it deletes and switches off accounts, so
 * which ones is checked against a real local HTTP server.
 */
import http from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sessionDeviceId } from './jellyfin.js';
import { canMakeViewer, newViewer, newViewerLike, retireViewer } from './viewer.js';

const MINE = sessionDeviceId('viewer');
const ANOTHER_ROKUS = sessionDeviceId('viewer', 'another-roku');

let server;
let admin;
let users;
let nextId;
/** Watch data by the account's number, as Jellyfin keeps it. */
let history;
/** When each account's watch data last changed. */
let changedAt;
/** Jellyfin's process exits when it comes to announce a change for an account that is gone. */
let crashed;
/** The calls that switch off or delete an account, in order. */
let removals;

const ANNOUNCE_AFTER_MS = 500;

/** The parts of Jellyfin's user API the helper calls, over the `users` list. */
function answer(method, path, body) {
  const [, , id, action] = path.split('/');
  const user = users.find((u) => u.Id === id);
  if (path === '/System/Info/Public') return [200, { ServerName: 'Test', Version: '12.4.0' }];
  if (path === '/Users') return [200, users];
  if (path === '/Users/New') {
    const made = { Id: `new${nextId++}`, Policy: { IsHidden: false, EnableAllFolders: true } };
    // Jellyfin numbers a new account one above the highest in use.
    const number = Math.max(...users.map((u) => u.number)) + 1;
    users.push({ ...made, number, Name: body.Name, password: body.Password });
    return [200, { ...made, Name: body.Name }];
  }
  if (path === '/Users/AuthenticateByName') {
    const match = users.find((u) => u.Name === body.Username && u.password === body.Pw);
    return match ? [200, { User: match, AccessToken: 'viewer-token', ServerId: 's1' }] : [401, {}];
  }
  if (!user) return [404, {}];
  if (action === 'PlayedItems') {
    if (user.Policy.IsDisabled) return [401, {}];
    changedAt.set(id, Date.now());
    return [204, ''];
  }
  if (action === 'Policy') {
    if (body.IsDisabled) removals.push(['switch off', id]);
    user.Policy = body;
  }
  if (method === 'DELETE') {
    removals.push(['delete', id]);
    if (Date.now() - changedAt.get(id) < ANNOUNCE_AFTER_MS) crashed = true;
    users = users.filter((u) => u !== user);
  }
  return method === 'GET' ? [200, user] : [204, ''];
}

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const { pathname } = new URL(req.url, 'http://test');
      const [status, json] = answer(req.method, pathname, body ? JSON.parse(body) : null);
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(status === 204 ? undefined : JSON.stringify(json));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  admin = {
    serverUrl: `http://127.0.0.1:${server.address().port}`,
    userId: 'admin',
    token: 'admin-token',
  };
});
afterAll(() => new Promise((r) => server.close(r)));

beforeEach(() => {
  nextId = 1;
  history = new Map();
  changedAt = new Map();
  crashed = false;
  removals = [];
  users = [
    { Id: 'admin', number: 1, Name: 'admin', Policy: { IsAdministrator: true } },
    { Id: 'person', number: 2, Name: 'viewer', Policy: { IsAdministrator: false } },
    { Id: 'other', number: 3, Name: ANOTHER_ROKUS, Policy: {} },
  ];
});

const ids = () => users.map((u) => u.Id);
const byId = (id) => users.find((u) => u.Id === id);
const historyOf = (id) => history.get(byId(id).number) ?? [];
const NAMED = new RegExp(`^${MINE}-[0-9a-f]{8}$`);
const changeWatchData = (id) =>
  fetch(`${admin.serverUrl}/Users/${id}/PlayedItems`, { method: 'POST' });

describe('a test account', () => {
  it('is made hidden, keeps the rest of its policy, and is signed in', async () => {
    const viewer = await newViewer(admin);
    expect(viewer).toMatchObject({ userId: 'new1', token: 'viewer-token' });
    expect(viewer.username).toMatch(NAMED);
    expect(viewer.serverUrl).toBe(admin.serverUrl);
    expect(users.find((u) => u.Id === 'new1').Policy).toEqual({
      IsHidden: true,
      EnableAllFolders: true,
    });
  });

  it('has the rights the case names', async () => {
    const { userId } = await newViewer(admin, { EnableContentDeletion: true });
    expect(users.find((u) => u.Id === userId).Policy).toEqual({
      IsHidden: true,
      EnableAllFolders: true,
      EnableContentDeletion: true,
    });
  });

  it('starts with no history, although the one before it had one', async () => {
    const first = await newViewer(admin);
    history.set(byId(first.userId).number, ['a film']);
    const second = await newViewer(admin);
    expect(historyOf(second.userId)).toEqual([]);
  });

  it('replaces the one an earlier case left', async () => {
    await newViewer(admin);
    const second = await newViewer(admin);
    expect(second.userId).toBe('new2');
    expect(ids()).toEqual(['admin', 'person', 'other', 'new2']);
  });

  it('replaces one whose watch data changed a moment ago and leaves the server up', async () => {
    const first = await newViewer(admin);
    expect((await changeWatchData(first.userId)).status).toBe(204);
    await newViewer(admin);
    expect(ids()).not.toContain(first.userId);
    expect(crashed).toBe(false);
  });

  it('switches the older one off before it deletes it', async () => {
    const first = await newViewer(admin);
    await newViewer(admin);
    expect(removals).toEqual([
      ['switch off', first.userId],
      ['delete', first.userId],
    ]);
  });

  it('does not wait when there is none to replace', async () => {
    const started = Date.now();
    await newViewer(admin);
    expect(Date.now() - started).toBeLessThan(900);
  });

  it('replaces one that has the Roku key alone as its name', async () => {
    users.push({ Id: 'earlier', number: 4, Name: MINE, Policy: {} });
    await newViewer(admin);
    expect(ids()).toEqual(['admin', 'person', 'other', 'new1']);
  });

  it("is the only account switched off, and none is deleted: not a person's, nor another Roku's", async () => {
    users.push({ Id: 'lookalike', number: 4, Name: `${MINE}-by-hand`, Policy: {} });
    const { userId } = await newViewer(admin);
    await retireViewer(admin);
    expect(ids()).toEqual(['admin', 'person', 'other', 'lookalike', userId]);
    expect(users.filter((u) => u.Policy.IsDisabled).map((u) => u.Id)).toEqual([userId]);
    expect(byId(userId).Policy).toEqual({
      IsHidden: true,
      EnableAllFolders: true,
      IsDisabled: true,
    });
  });

  it("copies the access of the session's account, adds the rights, and is hidden", async () => {
    const access = { EnabledFolders: ['films'], BlockedTags: ['uncleared'] };
    users.find((u) => u.Id === 'person').Policy = { IsAdministrator: false, ...access };
    const { userId } = await newViewerLike(
      admin,
      { userId: 'person' },
      { EnableContentDeletion: true },
    );
    expect(users.find((u) => u.Id === userId).Policy).toEqual({
      ...access,
      IsAdministrator: false,
      IsHidden: true,
      EnableAllFolders: true,
      EnableContentDeletion: true,
    });
  });

  it('is not an administrator when copied from one', async () => {
    const { userId } = await newViewerLike(admin, { userId: 'admin' }, {});
    expect(users.find((u) => u.Id === userId).Policy.IsAdministrator).toBe(false);
  });

  it('is not made when the server gives no policy to copy', async () => {
    delete users.find((u) => u.Id === 'person').Policy;
    await expect(newViewerLike(admin, { userId: 'person' }, {})).rejects.toThrow('no policy');
    expect(ids()).toEqual(['admin', 'person', 'other']);
  });

  it('is offered only to an administrator', async () => {
    expect(await canMakeViewer(admin)).toBe(true);
    expect(await canMakeViewer({ ...admin, userId: 'person' })).toBe(false);
  });
});
