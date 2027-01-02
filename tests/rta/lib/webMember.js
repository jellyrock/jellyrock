/**
 * A SyncPlay member that is a real client: jellyfin-web, as the server under test serves it, in a
 * headless Chrome on this machine. The scripted member (`syncPlayMember.js`) sends what a player
 * would send; this one is a player. It loads the stream, reports its own readiness and follows
 * the group's commands with jellyfin-web's own SyncPlay code.
 *
 * What a viewer does in the browser goes through the page's own controls (the sign-in form, the
 * SyncPlay menu, a film's Play button, the player's pause button, position slider and next
 * button). Reads come from the page's `<video>` element. The queue's second item is added with a
 * request from the page, since jellyfin-web has no control for it that a script can reach in one
 * step.
 *
 * Chrome is driven over its DevTools protocol with Node's own WebSocket, so the suite gains no
 * package. A machine with no Chrome cannot run this member: `findChrome()` returns null there and
 * the spec skips with `NO_CHROME_NOTE`.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The skip reason of a spec on a machine with no Chrome. Fixed text: the runner prints it. */
export const NO_CHROME_NOTE = 'this machine has no Chrome to run a jellyfin-web member in';

const CHROME_NAMES = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];
const POLL_MS = 200;
const PROFILE_REMOVE_TRIES = 25;
const DEVTOOLS_LINE = /DevTools listening on (ws:\/\/[^\s]+)/;

function isExecutable(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * The Chrome this machine has, or null. `RTA_CHROME` names one; otherwise the first of the usual
 * names on `PATH`. A set `RTA_CHROME` that is not an executable file throws: a typo there would
 * otherwise read as a machine with no Chrome, and the spec would skip in silence.
 *
 * @param {Record<string, string | undefined>} env
 * @param {(file: string) => boolean} executable
 * @returns {string | null}
 */
export function findChrome(env = process.env, executable = isExecutable) {
  const named = env.RTA_CHROME?.trim();
  if (named) {
    if (!executable(named)) throw new Error('RTA_CHROME does not name an executable file.');
    return named;
  }
  for (const dir of (env.PATH ?? '').split(path.delimiter).filter(Boolean)) {
    for (const name of CHROME_NAMES) {
      const candidate = path.join(dir, name);
      if (executable(candidate)) return candidate;
    }
  }
  return null;
}

/** Ends every process left in the group Chrome was started in. */
function endProcessGroup(pid) {
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // No process is left in the group.
  }
}

/** A DevTools connection to one target: `send(method, params)` resolves with the result. */
async function connect(url, WebSocketImpl) {
  const ws = new WebSocketImpl(url);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('The DevTools socket of the web member did not open.'));
  });
  let lastId = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(`DevTools: ${message.error.message}`));
    else waiter.resolve(message.result);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      lastId += 1;
      pending.set(lastId, { resolve, reject });
      ws.send(JSON.stringify({ id: lastId, method, params }));
    });
  return { send, close: () => ws.close() };
}

/** Chrome's DevTools address, read from the line it prints once it listens. */
function devToolsUrl(child, timeoutMs) {
  return new Promise((resolve, reject) => {
    let text = '';
    const timer = setTimeout(
      () => reject(new Error('Chrome did not print its DevTools address in time.')),
      timeoutMs,
    );
    child.stderr.on('data', (chunk) => {
      text += chunk;
      const found = DEVTOOLS_LINE.exec(text);
      if (!found) return;
      clearTimeout(timer);
      resolve(found[1]);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited before it listened (code ${code}).`));
    });
  });
}

// Page-side reads and actions. Each is the body of an async function that takes `a`, the
// arguments, which travel as JSON and never as code.
const PAGE = Object.freeze({
  // The form is in the page from the start, behind the user cards when the server lists any.
  signInLoaded: `return Boolean(document.querySelector('#txtManualName'));`,
  // Read until true. The user cards land after the form and hide it again, so a click made
  // before they land is undone: each read that finds the form hidden clicks once more.
  showSignInForm: `
    if (document.querySelector('#txtManualName').offsetParent) return true;
    document.querySelector('.btnManual').click();
    return false;`,
  signIn: `
    const set = (el, value) => {
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    set(document.querySelector('#txtManualName'), a.username);
    set(document.querySelector('#txtManualPassword'), a.password);
    document.querySelector('#txtManualName').closest('form').querySelector('button.button-submit').click();
    return true;`,
  signedIn: `
    const button = document.querySelector('.headerSyncButton');
    return Boolean(window.ApiClient?.getCurrentUserId?.() && button && !button.classList.contains('hide'));`,
  identity: `return { deviceId: window.ApiClient.deviceId(), userId: window.ApiClient.getCurrentUserId() };`,
  groupIds: `
    const groups = await window.ApiClient.getJSON(window.ApiClient.getUrl('SyncPlay/List'));
    return groups.map((g) => g.GroupId);`,
  openSyncPlayMenu: `document.querySelector('.headerSyncButton').click(); return true;`,
  newGroupOffered: `return Boolean(document.querySelector('.actionSheet button[data-id="new-group"]'));`,
  chooseNewGroup: `document.querySelector('.actionSheet button[data-id="new-group"]').click(); return true;`,
  // A client before 10.9 routes by `#!` and ignores a changed hash: its own navigation opens the page.
  openDetails: `
    const route = 'details?id=' + a.itemId + '&serverId=' + a.serverId;
    if (location.hash.startsWith('#!')) window.Dashboard.navigate(route);
    else location.hash = '#/' + route;
    return true;`,
  playOffered: `
    if (!location.hash.includes(a.itemId)) return false;
    return [...document.querySelectorAll('.page:not(.hide) .btnPlay')].some((b) => b.offsetParent);`,
  pressPlay: `
    [...document.querySelectorAll('.page:not(.hide) .btnPlay')].find((b) => b.offsetParent).click();
    return true;`,
  // The item is the one the server holds for this browser's session. The video's address names
  // it only for a file played as it is: a transcoded film plays from a blob address.
  player: `
    if (!document.querySelector('video')) return null;
    const mine = window.ApiClient.deviceId();
    const sessions = await window.ApiClient.getJSON(window.ApiClient.getUrl('Sessions'));
    const v = document.querySelector('video');
    if (!v) return null;
    return {
      itemId: sessions.find((s) => s.DeviceId === mine)?.NowPlayingItem?.Id ?? null,
      positionMs: Math.round(v.currentTime * 1000),
      durationMs: Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : null,
      paused: v.paused,
      readyState: v.readyState,
    };`,
  // A full press: the 10.7 client's button answers a pointer press and ignores a bare click.
  pressPause: `
    const button = document.querySelector('.videoOsdBottom .btnPause');
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      button.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    }
    return true;`,
  pressNext: `document.querySelector('.videoOsdBottom .btnNextTrack').click(); return true;`,
  seek: `
    const v = document.querySelector('video');
    const slider = document.querySelector('.videoOsdBottom .osdPositionSlider');
    slider.value = String((a.positionMs / (v.duration * 1000)) * 100);
    slider.dispatchEvent(new Event('change', { bubbles: true }));
    return true;`,
  queue: `
    await window.ApiClient.ajax({
      type: 'POST',
      url: window.ApiClient.getUrl('SyncPlay/Queue'),
      data: JSON.stringify({ ItemIds: [a.itemId], Mode: 'Queue' }),
      contentType: 'application/json',
    });
    return true;`,
  leave: `
    await window.ApiClient.ajax({ type: 'POST', url: window.ApiClient.getUrl('SyncPlay/Leave') });
    return true;`,
});

/**
 * Starts Chrome and returns the member. Nothing is signed in yet: `signIn()` comes first.
 *
 * @param {{url: string, username: string, password: string}} server the server under test
 * @param {object} options
 * @param {string} options.chrome the Chrome to run, from `findChrome()`
 * @param {string} options.deviceId the device id jellyfin-web signs in with, in place of the one
 *   it would make up for each new profile: a run then reuses one device record on the server
 * @param {(row: object) => void} [options.log] takes a row for each thing the member does
 * @param {object} [options.io] the process, socket, fetch and clock used, for a test to replace
 */
export async function openWebMember(server, { chrome, deviceId, log = () => {}, io = {} }) {
  const {
    spawnImpl = spawn,
    WebSocketImpl = WebSocket,
    fetchImpl = fetch,
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now = () => Date.now(),
    startTimeoutMs = 20000,
    killGroup = endProcessGroup,
    exists = fs.existsSync,
  } = io;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jellyrock-web-member-'));
  const child = spawnImpl(
    chrome,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      // A group starts the video with no click in the page, which Chrome refuses by default.
      '--autoplay-policy=no-user-gesture-required',
      '--no-first-run',
      '--no-default-browser-check',
      '--mute-audio',
      '--window-size=1280,720',
      'about:blank',
    ],
    // Its own process group, so `close` can end Chrome's helper processes with it.
    { stdio: ['ignore', 'ignore', 'pipe'], detached: true },
  );
  let cdp;
  const close = async () => {
    cdp?.close();
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      await exited;
    }
    // Chrome's helper processes outlive it for a moment and still write to the profile, so a
    // removal that returned can leave the folder behind. End them, then remove until it is gone.
    killGroup(child.pid);
    for (let tries = 0; exists(profile) && tries < PROFILE_REMOVE_TRIES; tries += 1) {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      if (exists(profile)) await wait(POLL_MS);
    }
    // The profile holds the member's token, so one left behind is a failure, not litter.
    if (exists(profile)) throw new Error(`The web member's profile was not removed: ${profile}`);
  };
  try {
    const browserUrl = await devToolsUrl(child, startTimeoutMs);
    const { host } = new URL(browserUrl);
    const targets = await (await fetchImpl(`http://${host}/json/list`)).json();
    const page = targets.find((target) => target.type === 'page');
    if (!page) throw new Error('Chrome opened no page for the web member.');
    cdp = await connect(page.webSocketDebuggerUrl, WebSocketImpl);
  } catch (error) {
    await close();
    throw error;
  }

  /** Runs `body` in the page as an async function of `a`, and returns what it returns. */
  async function inPage(body, args = {}) {
    const result = await cdp.send('Runtime.evaluate', {
      expression: `(async (a) => {${body}})(${JSON.stringify(args)})`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails.exception?.description;
      throw new Error(`The web member's page threw: ${detail ?? result.exceptionDetails.text}`);
    }
    return result.result.value;
  }

  /** Reads `body` in the page until `accept` takes its value, and returns that value. */
  async function until(body, args, { label, timeout = 15000, accept = Boolean }) {
    const started = now();
    let last;
    let lastError;
    for (;;) {
      try {
        last = await inPage(body, args);
        lastError = undefined;
        if (accept(last)) return last;
      } catch (error) {
        // A page between two views can throw on a read that passes a moment later.
        lastError = error;
      }
      if (now() - started >= timeout) break;
      await wait(POLL_MS);
    }
    // eslint-disable-next-line no-restricted-syntax -- a browser's state, which the device dump of diagnosedError cannot read
    throw new Error(
      `The web member waited ${timeout} ms for ${label}. Last read: ${JSON.stringify(last)}` +
        (lastError ? `; last error: ${lastError.message}` : ''),
    );
  }

  const act = async (action, body, args) => {
    log({ kind: 'web', action, at: now(), ...(args?.positionMs === undefined ? {} : args) });
    return inPage(body, args);
  };
  const player = () => inPage(PAGE.player);
  let serverId = '';

  return {
    /** Signs in through jellyfin-web's own form, and returns the session's device and user ids. */
    async signIn({ serverId: id }) {
      serverId = id;
      // jellyfin-web reads its device id from this key as it starts. A page with no storage
      // (the blank one Chrome opens on) throws on the write, which is of no interest. Chrome
      // runs such a script only once the page domain is enabled.
      await cdp.send('Page.enable');
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `try { localStorage.setItem('_deviceId2', ${JSON.stringify(deviceId)}); } catch {}`,
      });
      // Every server serves the client here; before 10.9 the bare folder answers 404.
      await cdp.send('Page.navigate', { url: `${server.url}/web/index.html` });
      await until(PAGE.signInLoaded, {}, { label: 'the sign-in page', timeout: 30000 });
      await until(PAGE.showSignInForm, {}, { label: 'the sign-in form' });
      // The password goes in `inPage` directly, never through `act`, which logs its arguments.
      log({ kind: 'web', action: 'signIn', at: now() });
      await inPage(PAGE.signIn, { username: server.username, password: server.password });
      await until(PAGE.signedIn, {}, { label: 'the signed-in header', timeout: 30000 });
      return inPage(PAGE.identity);
    },

    /** Makes a group from the SyncPlay menu, and returns its id. */
    async newGroup() {
      const before = new Set(await inPage(PAGE.groupIds));
      await act('openSyncPlayMenu', PAGE.openSyncPlayMenu);
      await until(PAGE.newGroupOffered, {}, { label: 'the New group row' });
      await act('newGroup', PAGE.chooseNewGroup);
      const ids = await until(
        PAGE.groupIds,
        {},
        { label: 'the new group', accept: (list) => list.some((id) => !before.has(id)) },
      );
      return ids.find((id) => !before.has(id));
    },

    /** Presses Play on a film's page. In a group, that makes the film the group's queue. */
    async play(itemId) {
      await act('openDetails', PAGE.openDetails, { itemId, serverId });
      await until(
        PAGE.playOffered,
        { itemId },
        { label: "the film's Play button", timeout: 30000 },
      );
      await act('play', PAGE.pressPlay);
      await this.waitPlayer((p) => p?.itemId === itemId, {
        label: "the web player on the group's film",
        timeout: 30000,
      });
    },

    /** The page's player: its item, position, paused state and readiness, or null with none. */
    player,

    /** Reads the player until `accept` takes it, and returns that read. */
    waitPlayer: (accept, { label, timeout = 15000 }) =>
      until(PAGE.player, {}, { label, timeout, accept }),

    /** The player's pause button: it pauses a playing group and plays a paused one. */
    pressPause: () => act('pause', PAGE.pressPause),

    /** The player's position slider, moved to `positionMs`. */
    seek: (positionMs) => act('seek', PAGE.seek, { positionMs }),

    /** Adds an item to the end of the group's queue. */
    queue: (itemId) => act('queue', PAGE.queue, { itemId }),

    /** The player's next button. */
    pressNext: () => act('next', PAGE.pressNext),

    /** Leaves the group. */
    leave: () => act('leave', PAGE.leave),

    close,
  };
}
