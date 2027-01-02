/**
 * Hardware-free gate on the jellyfin-web member: how it finds and starts Chrome, what it sends
 * over DevTools, and that it leaves nothing behind. The profile holds the member's token, and a
 * password must reach the page as data and never reach the log.
 */
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { afterEach, describe, it, expect } from 'vitest';
import { findChrome, NO_CHROME_NOTE, openWebMember } from './webMember.js';

const server = { url: 'http://server:8096', username: 'viewer', password: 'p"a\\ss`${x}' };
const DEVTOOLS = 'DevTools listening on ws://127.0.0.1:4567/devtools/browser/abc\n';

/** A Chrome that prints its DevTools line, and whose `kill` ends it. */
function fakeChrome() {
  const child = new EventEmitter();
  child.stderr = new EventEmitter();
  child.pid = 4242;
  child.exitCode = null;
  child.signalCode = null;
  child.killed = 0;
  child.kill = () => {
    child.killed += 1;
    child.exitCode = 0;
    queueMicrotask(() => child.emit('exit', 0));
  };
  return child;
}

/**
 * A page that answers each DevTools request. `answer(expression)` gives the value of a
 * `Runtime.evaluate`; a thrown error becomes the page's exception.
 */
function harness({ answer = () => true, listening = true } = {}) {
  const child = fakeChrome();
  const sent = [];
  const spawned = [];
  const groupsKilled = [];
  class FakeSocket {
    constructor(url) {
      this.url = url;
      queueMicrotask(() => this.onopen?.());
    }

    send(text) {
      const message = JSON.parse(text);
      sent.push(message);
      let result = {};
      if (message.method === 'Runtime.evaluate') {
        try {
          result = { result: { value: answer(message.params.expression) } };
        } catch (error) {
          result = {
            exceptionDetails: { text: 'Uncaught', exception: { description: error.message } },
          };
        }
      }
      queueMicrotask(() => this.onmessage({ data: JSON.stringify({ id: message.id, result }) }));
    }

    close() {
      this.closed = true;
    }
  }
  let clock = 0;
  const io = {
    spawnImpl: (file, args, options) => {
      spawned.push({ file, args, options });
      queueMicrotask(() => {
        if (listening) child.stderr.emit('data', DEVTOOLS);
        else child.emit('exit', 1);
      });
      return child;
    },
    WebSocketImpl: FakeSocket,
    fetchImpl: async (url) => ({
      json: async () => [
        { type: 'service_worker', webSocketDebuggerUrl: 'ws://wrong' },
        { type: 'page', webSocketDebuggerUrl: `ws://page-of/${url}` },
      ],
    }),
    wait: async (ms) => {
      clock += ms;
    },
    now: () => clock,
    killGroup: (pid) => groupsKilled.push(pid),
  };
  const profileOf = () =>
    spawned[0].args.find((a) => a.startsWith('--user-data-dir=')).split('=')[1];
  return { child, sent, spawned, groupsKilled, io, profileOf };
}

const evaluated = (sent) =>
  sent.filter((m) => m.method === 'Runtime.evaluate').map((m) => m.params.expression);

let opened = [];
afterEach(async () => {
  for (const member of opened) await member.close().catch(() => {});
  opened = [];
});
async function open(h, options = {}) {
  const member = await openWebMember(server, {
    chrome: '/opt/chrome',
    deviceId: 'jellyrock-web-member-test',
    io: h.io,
    ...options,
  });
  opened.push(member);
  return member;
}

describe('findChrome', () => {
  const only = (file) => (candidate) => candidate === file;

  it('takes the Chrome RTA_CHROME names', () => {
    expect(findChrome({ RTA_CHROME: ' /opt/chrome ', PATH: '/usr/bin' }, only('/opt/chrome'))).toBe(
      '/opt/chrome',
    );
  });

  it('throws on an RTA_CHROME that is no executable file, so a typo is not read as no Chrome', () => {
    expect(() =>
      findChrome({ RTA_CHROME: '/opt/nope', PATH: '/usr/bin' }, only('/usr/bin/chromium')),
    ).toThrow(/RTA_CHROME/);
  });

  it('finds a usual name on PATH, in PATH order', () => {
    const present = new Set(['/b/google-chrome', '/a/chromium']);
    expect(findChrome({ PATH: '/a:/b' }, (file) => present.has(file))).toBe('/a/chromium');
  });

  it('returns null on a machine with none, and the skip reason is fixed text', () => {
    expect(findChrome({ PATH: '/a:/b' }, () => false)).toBeNull();
    expect(findChrome({}, () => false)).toBeNull();
    expect(NO_CHROME_NOTE).toBe('this machine has no Chrome to run a jellyfin-web member in');
  });
});

describe('openWebMember', () => {
  it('starts Chrome headless on a profile of its own, in its own process group, and takes the page target', async () => {
    const h = harness();
    await open(h);

    const [{ file, args, options }] = h.spawned;
    expect(file).toBe('/opt/chrome');
    expect(args).toContain('--headless=new');
    expect(args).toContain('--remote-debugging-port=0');
    expect(args).toContain('--autoplay-policy=no-user-gesture-required');
    expect(options.detached).toBe(true);
    expect(fs.statSync(h.profileOf()).isDirectory()).toBe(true);
  });

  it('removes the profile when Chrome exits before it listens', async () => {
    const h = harness({ listening: false });

    await expect(open(h)).rejects.toThrow(/exited before it listened/);
    expect(fs.existsSync(h.profileOf())).toBe(false);
  });

  it('signs in with the device id set before the page loads, and the password as data', async () => {
    const h = harness({
      answer: (expression) =>
        expression.includes('deviceId: window.ApiClient.deviceId()')
          ? { deviceId: 'jellyrock-web-member-test', userId: 'u1' }
          : true,
    });
    const rows = [];
    const member = await open(h, { log: (row) => rows.push(row) });

    const identity = await member.signIn({ serverId: 's1' });

    expect(identity).toEqual({ deviceId: 'jellyrock-web-member-test', userId: 'u1' });
    const methods = h.sent.map((m) => m.method);
    const enabled = methods.indexOf('Page.enable');
    const preset = methods.indexOf('Page.addScriptToEvaluateOnNewDocument');
    const navigated = methods.indexOf('Page.navigate');
    expect(enabled).toBeGreaterThan(-1);
    expect(preset).toBeGreaterThan(-1);
    expect(navigated).toBeGreaterThan(-1);
    expect(enabled).toBeLessThan(preset);
    expect(preset).toBeLessThan(navigated);
    expect(h.sent[preset].params.source).toContain('"jellyrock-web-member-test"');
    expect(h.sent[navigated].params.url).toBe('http://server:8096/web/index.html');

    const filled = evaluated(h.sent).find((e) => e.includes('#txtManualPassword'));
    expect(
      filled.endsWith(`(${JSON.stringify({ username: 'viewer', password: server.password })})`),
    ).toBe(true);
    expect(JSON.stringify(rows)).not.toContain('ss`');
    expect(rows.map((r) => r.action)).toEqual(['signIn']);
  });

  it('shows the sign-in form again when the user cards hide it after the first click', async () => {
    let clicks = 0;
    const h = harness({
      answer: (expression) => {
        if (!expression.includes("'.btnManual').click()")) return true;
        // The cards land after the first click and hide the form; the second click holds.
        if (clicks >= 2) return true;
        clicks += 1;
        return false;
      },
    });
    const member = await open(h);

    await member.signIn({ serverId: 's1' });

    expect(clicks).toBe(2);
    const order = evaluated(h.sent);
    const lastShow = order.findLastIndex((e) => e.includes("'.btnManual').click()"));
    const filled = order.findIndex((e) => e.includes('#txtManualPassword'));
    expect(filled).toBeGreaterThan(-1);
    expect(lastShow).toBeLessThan(filled);
  });

  it('returns the id of the group the browser made, not one that was there before', async () => {
    let made = false;
    const h = harness({
      answer: (expression) => {
        if (
          expression.includes('chooseNewGroup') ||
          expression.includes('data-id="new-group"]\').click()')
        )
          made = true;
        if (expression.includes("getUrl('SyncPlay/List')")) return made ? ['old', 'new'] : ['old'];
        return true;
      },
    });
    const member = await open(h);

    expect(await member.newGroup()).toBe('new');
  });

  it('moves the position slider to the share of the film that the point is', async () => {
    const h = harness();
    const member = await open(h);

    await member.seek(90000);

    const seek = evaluated(h.sent).at(-1);
    expect(seek).toContain('.osdPositionSlider');
    expect(seek.endsWith('({"positionMs":90000})')).toBe(true);
  });

  it('a wait that runs out names what it waited for and the last read', async () => {
    const h = harness({ answer: () => ({ itemId: 'other', paused: true }) });
    const member = await open(h);

    await expect(
      member.waitPlayer((p) => p.itemId === 'wanted', { label: 'the film', timeout: 1000 }),
    ).rejects.toThrow('waited 1000 ms for the film. Last read: {"itemId":"other","paused":true}');
  });

  it('a wait reads again after the page throws, and reports the error if it never passes', async () => {
    let reads = 0;
    const h = harness({
      answer: () => {
        reads += 1;
        if (reads < 3) throw new Error('view not ready');
        return { itemId: 'wanted' };
      },
    });
    const member = await open(h);

    expect(await member.waitPlayer((p) => p.itemId === 'wanted', { label: 'the film' })).toEqual({
      itemId: 'wanted',
    });

    const broken = harness({
      answer: () => {
        throw new Error('view not ready');
      },
    });
    const other = await open(broken);
    await expect(other.waitPlayer(Boolean, { label: 'the film', timeout: 400 })).rejects.toThrow(
      /last error: The web member's page threw: view not ready/,
    );
  });

  it('close ends Chrome and its process group and removes the profile', async () => {
    const h = harness();
    const member = await open(h);
    const profile = h.profileOf();
    fs.writeFileSync(`${profile}/Local State`, 'token');

    await member.close();

    expect(h.child.killed).toBe(1);
    expect(h.groupsKilled).toEqual([4242]);
    expect(fs.existsSync(profile)).toBe(false);
  });

  it('close fails when the profile is still there, since it holds a token', async () => {
    const h = harness();
    h.io.exists = () => true;
    const member = await openWebMember(server, { chrome: '/opt/chrome', deviceId: 'd', io: h.io });

    await expect(member.close()).rejects.toThrow(/profile was not removed/);
    fs.rmSync(h.profileOf(), { recursive: true, force: true });
  });
});
