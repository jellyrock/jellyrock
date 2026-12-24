/**
 * Hardware-free gate on the account a test makes for itself: it deletes accounts, so what it may
 * delete is checked against a real local HTTP server.
 */
import http from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sessionDeviceId } from './jellyfin.js';
import { canMakeViewer, newViewer, newViewerLike, removeViewer } from './viewer.js';

const MINE = sessionDeviceId('viewer');
const ANOTHER_ROKUS = sessionDeviceId('viewer', 'another-roku');

let server;
let admin;
let users;
let nextId;

/** The parts of Jellyfin's user API the helper calls, over the `users` list. */
function answer(method, path, body) {
  const [, , id, action] = path.split('/');
  const user = users.find((u) => u.Id === id);
  if (path === '/System/Info/Public') return [200, { ServerName: 'Test', Version: '12.4.0' }];
  if (path === '/Users') return [200, users];
  if (path === '/Users/New') {
    const made = { Id: `new${nextId++}`, Policy: { IsHidden: false, EnableAllFolders: true } };
    users.push({ ...made, Name: body.Name, password: body.Password });
    return [200, { ...made, Name: body.Name }];
  }
  if (path === '/Users/AuthenticateByName') {
    const match = users.find((u) => u.Name === body.Username && u.password === body.Pw);
    return match ? [200, { User: match, AccessToken: 'viewer-token', ServerId: 's1' }] : [401, {}];
  }
  if (!user) return [404, {}];
  if (action === 'Policy') user.Policy = body;
  if (method === 'DELETE') users = users.filter((u) => u !== user);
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
  users = [
    { Id: 'admin', Name: 'admin', Policy: { IsAdministrator: true } },
    { Id: 'person', Name: 'viewer', Policy: { IsAdministrator: false } },
    { Id: 'other', Name: ANOTHER_ROKUS, Policy: {} },
  ];
});

const ids = () => users.map((u) => u.Id);

describe('a test account', () => {
  it('is made hidden, keeps the rest of its policy, and is signed in', async () => {
    const viewer = await newViewer(admin);
    expect(viewer).toMatchObject({ userId: 'new1', username: MINE, token: 'viewer-token' });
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

  it('replaces the one an earlier case left, so it starts with no history', async () => {
    await newViewer(admin);
    const second = await newViewer(admin);
    expect(second.userId).toBe('new2');
    expect(ids()).toEqual(['admin', 'person', 'other', 'new2']);
  });

  it("is the only account removed: not a person's, nor another Roku's", async () => {
    await newViewer(admin);
    await removeViewer(admin);
    expect(ids()).toEqual(['admin', 'person', 'other']);
    await removeViewer(admin);
    expect(ids()).toEqual(['admin', 'person', 'other']);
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
