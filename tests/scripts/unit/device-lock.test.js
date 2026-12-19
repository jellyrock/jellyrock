// Tests for scripts/device-lock.js, the shared-Roku mutex.
//
// Everything here runs against a stubbed transport, so no device and no network.
// What is worth testing is the PROTOCOL, not the HTTP: who wins a CAS race, what
// happens when GitHub is unreachable, and (the case that motivated the module)
// that a local run yields to an in-flight CI device job even after it has already
// published its own ref.
//
// The GitHub behaviours these stubs encode were verified against the real API on
// 2026-08-10 (see the module header): 201 on create, 422 "Reference already
// exists" on a conflicting create, 204 on delete.

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const REPO = 'jellyrock/jellyrock';
const DEVICE = '192.0.2.10'; // how we REACH it: a documentation-range address
const DEVICE_ID = 'FIXTURE0DEV1'; // who it IS: a made-up ECP device-id, never a real device's
/** What the ref is actually named: a hash, never the raw id (the repo is public). */
const lockKey = (id) => createHash('sha256').update(id).digest('hex').slice(0, 16);
const DEVICE_KEY = lockKey(DEVICE_ID);

/**
 * A fake GitHub with only enough surface for the lock: one ref namespace, a tag
 * object store, and a list of in-progress workflow runs.
 */
function fakeGitHub({ refs = new Map(), tags = new Map(), failWith = null } = {}) {
  let tagSeq = 0;
  const calls = [];
  const handler = async (rawPath, opts = {}) => {
    const method = opts.method || 'GET';
    const pathname = rawPath.replace(`/repos/${REPO}`, '');
    calls.push(`${method} ${pathname}`);
    if (failWith) throw new Error(failWith);

    const reply = (status, json) => ({ status, json });
    // `body` arrives as an OBJECT: the transport seam sits above serialisation,
    // so httpsTransport is what would JSON.stringify it on the wire.
    const body = opts.body;

    if (pathname === '/git/ref/heads/main') {
      return reply(200, { object: { sha: 'mainsha' } });
    }
    if (pathname === '/git/tags' && method === 'POST') {
      const sha = (++tagSeq).toString(16).padStart(40, '0');
      tags.set(sha, { message: body.message, tagger: { date: body.tagger.date } });
      return reply(201, { sha });
    }
    if (pathname.startsWith('/git/tags/')) {
      const sha = pathname.split('/').pop();
      return tags.has(sha) ? reply(200, tags.get(sha)) : reply(404, {});
    }
    if (pathname === '/git/refs' && method === 'POST') {
      const name = body.ref.replace('refs/', '');
      if (refs.has(name)) return reply(422, { message: 'Reference already exists' });
      refs.set(name, body.sha);
      return reply(201, { ref: body.ref });
    }
    if (pathname.startsWith('/git/ref/device-lock/')) {
      const name = pathname.replace('/git/ref/', '');
      return refs.has(name)
        ? reply(200, { object: { sha: refs.get(name), type: 'tag' } })
        : reply(404, {});
    }
    if (pathname.startsWith('/git/refs/device-lock/') && method === 'DELETE') {
      refs.delete(pathname.replace('/git/refs/', ''));
      return reply(204, null);
    }
    if (pathname.startsWith('/git/refs/device-lock/') && method === 'PATCH') {
      const name = pathname.replace('/git/refs/', '');
      if (!refs.has(name)) return reply(404, {});
      refs.set(name, body.sha);
      return reply(200, { object: { sha: body.sha } });
    }
    // Tripwire. The module used to poll the Actions API to yield to in-flight CI
    // runs; that was removed once a LAN sweep showed CI runs on its own Roku, so
    // the check only ever blocked a developer from a device CI wasn't using.
    // Throwing here turns a re-introduction into a test failure rather than a
    // silent behaviour change. See the module header.
    if (pathname.startsWith('/actions/')) {
      throw new Error('device-lock must not call the Actions API');
    }
    return reply(404, {});
  };
  return { handler, refs, tags, calls };
}

/**
 * Truly tokenless: dropping GITHUB_TOKEN is not enough, because getToken()
 * falls back to `gh auth token` and this repo's developers are logged in. Empty
 * PATH makes that lookup fail the way it would on a runner with no gh.
 */
async function goTokenless() {
  delete process.env.GITHUB_TOKEN;
  delete process.env.GH_TOKEN;
  process.env.PATH = '';
  vi.resetModules();
  mod = await import('../../../scripts/device-lock.js');
  installNetworkGuard();
}

/**
 * Default every test to a transport that THROWS. Without this, a test that
 * forgets its stub silently falls through to the real https transport and starts
 * creating refs on the live repo, which happened during development when the
 * module moved off `fetch` and the old `stubGlobal('fetch')` doubles went inert.
 */
function installNetworkGuard() {
  mod._internals.setTransport(() => {
    throw new Error('device-lock test made an unstubbed network call');
  });
  // No Roku on the LAN during unit tests; the lock resolves its ref key from the
  // device's ECP identity, so that lookup gets stubbed too.
  mod._internals.setDeviceIdLookup(async () => DEVICE_ID);
}

let mod;
let realPath;
beforeEach(async () => {
  realPath = process.env.PATH;
  vi.resetModules();
  process.env.GITHUB_TOKEN = 'test-token';
  process.env.GITHUB_REPOSITORY = REPO;
  delete process.env.GITHUB_ACTIONS;
  delete process.env.RTA_REQUIRE_LOCK;
  delete process.env.RTA_SKIP_LOCK;
  vi.stubEnv('JELLYROCK_DEVICE_LOCK_TRACE', undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  mod = await import('../../../scripts/device-lock.js');
  installNetworkGuard();
});

afterEach(() => {
  vi.unstubAllEnvs();
  process.env.PATH = realPath;
  vi.restoreAllMocks();
  delete process.env.GITHUB_TOKEN;
  delete process.env.GITHUB_REPOSITORY;
});

describe('device-lock: private request trace', () => {
  const ref = `device-lock/${DEVICE_KEY}`;
  const lookup = `/git/ref/${ref}`;
  const create = '/git/refs';
  const update = `/git/refs/${ref}`;
  const requestId = 'A1B2:C3D4:123456:ABCDEF:64D7C063';
  let root;
  let trace;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'device-lock-trace-'));
    vi.stubEnv('HOME', root);
    vi.stubEnv('XDG_STATE_HOME', path.join(root, 'xdg'));
    vi.stubEnv('JELLYROCK_DEVICE_LOCK_TRACE', '1');
    trace = path.join(root, 'xdg/jellyrock/device-lock-trace/requests.jsonl');
  });

  afterEach(() => {
    vi.useRealTimers();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const acquire = (what) => mod.acquireDeviceLock({ what, deviceHost: DEVICE });
  const read = () => mod.readDeviceLock({ deviceHost: DEVICE });
  const rows = () =>
    fs
      .readFileSync(trace, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));

  it('records only ref operations through a normal handoff, including a heartbeat', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    vi.spyOn(globalThis, 'setInterval');
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);
    const first = await acquire('outgoing');
    expect(first.held).toBe(true);
    const [tick] = setInterval.mock.lastCall;
    await tick();
    expect((await read()).holder.what).toBe('outgoing');
    expect(await first.release()).toBe(true);
    expect(await read()).toBeNull();
    const next = await acquire('incoming');
    expect(next.held).toBe(true);
    expect(await next.release()).toBe(true);

    const records = rows();
    expect(records.map(({ operation, status }) => [operation, status])).toEqual([
      ['create', 201],
      ['refresh', 200],
      ['lookup', 200],
      ['lookup', 200],
      ['release', 204],
      ['lookup', 404],
      ['create', 201],
      ['lookup', 200],
      ['release', 204],
    ]);
    expect(records[1].tagFingerprint).toEqual(expect.any(String));
    expect(records[2].tagFingerprint).toBe(records[1].tagFingerprint);
    expect(records[0].tagFingerprint).not.toBe(records[1].tagFingerprint);
    expect(gh.calls).toEqual([
      'GET /git/ref/heads/main',
      'POST /git/tags',
      `POST ${create}`,
      'GET /git/ref/heads/main',
      'POST /git/tags',
      `PATCH ${update}`,
      `GET ${lookup}`,
      `GET /git/tags/${'2'.padStart(40, '0')}`,
      `GET ${lookup}`,
      `GET /git/tags/${'2'.padStart(40, '0')}`,
      `DELETE ${update}`,
      `GET ${lookup}`,
      'GET /git/ref/heads/main',
      'POST /git/tags',
      `POST ${create}`,
      `GET ${lookup}`,
      `GET /git/tags/${'3'.padStart(40, '0')}`,
      `DELETE ${update}`,
    ]);
  });

  it.each([
    [422, 'unknown', 'already_exists'],
    [204, null, 'validation_failed'],
  ])(
    'distinguishes a release HTTP %i even when both contenders see the same holder',
    async (status, releaseClass, createClass) => {
      const gh = fakeGitHub();
      mod._internals.setTransport(gh.handler);
      const first = await acquire('outgoing holder');
      expect(first.held).toBe(true);
      const outgoingTag = gh.refs.get(ref);
      mod._internals.setTransport(async (url, opts) => {
        if (url.endsWith(update) && opts.method === 'DELETE' && status === 422) {
          return { status, json: { message: 'reflected private message' } };
        }
        if (url.endsWith(create) && status === 204) {
          return { status: 422, json: { message: 'Validation Failed' } };
        }
        if (url.endsWith(lookup)) {
          return { status: 200, json: { object: { sha: outgoingTag } } };
        }
        return gh.handler(url, opts);
      });
      expect(await first.release()).toBe(true);
      expect(gh.refs.has(ref)).toBe(status === 422);
      await expect(acquire('next run')).rejects.toThrow('in use by outgoing holder');
      const records = rows();
      expect(
        records.map(({ operation, status, classification }) => [operation, status, classification]),
      ).toEqual([
        ['create', 201, null],
        ['lookup', 200, null],
        ['release', status, releaseClass],
        ['create', 422, createClass],
        ['lookup', 200, null],
      ]);
      expect(records[0].tagFingerprint).toBe(records[4].tagFingerprint);
      expect(records[3].tagFingerprint).not.toBe(records[4].tagFingerprint);
    },
  );

  it('allowlists exact fields and keeps an unexpected reply distinct from a thrown request', async () => {
    const secret = 'private fixture token';
    const sha = 'A'.repeat(40);
    const error = new Error(secret);
    mod._internals.setTransport(
      vi
        .fn()
        .mockResolvedValueOnce({
          status: 503,
          requestId,
          headers: { authorization: secret },
          json: { message: secret, object: { sha }, holder: secret },
        })
        .mockResolvedValueOnce({
          status: 422,
          requestId: `${requestId}\n${secret}`,
          json: {
            message: 'Validation Failed',
            errors: [{ code: 'already_exists', value: secret }],
          },
        })
        .mockResolvedValueOnce({
          status: 200,
          requestId: 'ABCD:ABCD:ABCD:ABCD:ABCD\n',
          json: { object: { sha: secret } },
        })
        .mockRejectedValueOnce(error),
    );
    expect(await read()).toBeNull();
    expect(await read()).toBeNull();
    // The malformed tag still follows the ordinary lookup path.
    await expect(read()).rejects.toBe(error);
    const records = rows();
    const traceId = records[0].traceId;
    const dates = {
      startedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/),
      finishedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/),
    };
    expect(records).toEqual([
      {
        ...dates,
        traceId,
        operation: 'lookup',
        lockKey: DEVICE_KEY,
        status: 503,
        requestId,
        tagFingerprint: createHash('sha256').update(sha.toLowerCase()).digest('hex'),
        classification: null,
      },
      {
        ...dates,
        traceId,
        operation: 'lookup',
        lockKey: DEVICE_KEY,
        status: 422,
        requestId: null,
        tagFingerprint: null,
        classification: 'already_exists',
      },
      {
        ...dates,
        traceId,
        operation: 'lookup',
        lockKey: DEVICE_KEY,
        status: 200,
        requestId: null,
        tagFingerprint: null,
        classification: null,
      },
    ]);
    expect(traceId).toMatch(/^[0-9a-f-]{36}$/);
    for (const row of records)
      expect(Date.parse(row.finishedAt)).toBeGreaterThanOrEqual(Date.parse(row.startedAt));
    mod._internals.setTransport(async () => {
      throw error;
    });
    await expect(read()).rejects.toBe(error);
    expect(rows().at(-1)).toEqual({
      ...dates,
      traceId,
      operation: 'lookup',
      lockKey: DEVICE_KEY,
      status: null,
      requestId: null,
      tagFingerprint: null,
      classification: 'transport_error',
    });
    const contents = fs.readFileSync(trace, 'utf8');
    for (const value of [secret, sha, DEVICE, DEVICE_ID, 'authorization', 'test-token']) {
      expect(contents).not.toContain(value);
    }
  });

  it.each([
    ['disabled', '0', ''],
    ['Actions', '1', 'true'],
  ])('writes no state when %s', async (_name, flag, actions) => {
    vi.stubEnv('JELLYROCK_DEVICE_LOCK_TRACE', flag);
    vi.stubEnv('GITHUB_ACTIONS', actions);
    mod._internals.setTransport(fakeGitHub().handler);
    expect(await read()).toBeNull();
    expect(fs.readdirSync(root)).toEqual([]);
  });

  it('appends across imports to a private file under the fallback state home', async () => {
    vi.stubEnv('XDG_STATE_HOME', undefined);
    trace = path.join(root, '.local/state/jellyrock/device-lock-trace/requests.jsonl');
    mod._internals.setTransport(fakeGitHub().handler);
    expect(await read()).toBeNull();
    vi.resetModules();
    mod = await import('../../../scripts/device-lock.js');
    installNetworkGuard();
    mod._internals.setTransport(fakeGitHub().handler);
    expect(await read()).toBeNull();
    const records = rows();
    expect(records).toHaveLength(2);
    expect(records[1].traceId).toBe(records[0].traceId);
    expect(fs.statSync(path.dirname(trace)).mode & 0o777).toBe(0o700);
    expect(fs.statSync(trace).mode & 0o777).toBe(0o600);
  });

  it.each(['public', 'symlink', 'hard link'])(
    'warns once and preserves lock results for a %s trace file',
    async (kind) => {
      fs.mkdirSync(path.dirname(trace), { recursive: true, mode: 0o700 });
      const target = kind === 'public' ? trace : path.join(root, 'target');
      fs.writeFileSync(target, 'untouched', { mode: kind === 'public' ? 0o644 : 0o600 });
      if (kind === 'symlink') fs.symlinkSync(target, trace);
      if (kind === 'hard link') fs.linkSync(target, trace);
      // Each case gets its own warning state while imports in one case share it.
      const state = Symbol.for('jellyrock.device-lock-trace');
      delete process[state];
      mod._internals.setTransport(fakeGitHub().handler);
      const first = await acquire('outgoing');
      expect(first.held).toBe(true);
      expect(await first.release()).toBe(true);
      expect(fs.readFileSync(target, 'utf8')).toBe('untouched');
      expect(console.warn.mock.calls).toEqual([
        ['[device-lock] could not write the private request trace'],
      ]);
    },
  );

  it('extracts the request ID from the real transport response boundary', async () => {
    vi.spyOn(https, 'request').mockImplementation((_url, _opts, onResponse) => {
      const req = new EventEmitter();
      req.setTimeout = vi.fn();
      req.end = () => {
        const res = new EventEmitter();
        res.setEncoding = vi.fn();
        res.statusCode = 404;
        res.headers = { 'x-github-request-id': requestId, authorization: 'private fixture token' };
        onResponse(res);
        res.emit('end');
      };
      return req;
    });
    mod._internals.setTransport();
    expect(await read()).toBeNull();
    expect(rows()).toEqual([expect.objectContaining({ status: 404, requestId })]);
  });
});

describe('device-lock: acquiring', () => {
  it('takes the lock on a free device and reports it held', async () => {
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);

    const lock = await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });

    expect(lock.held).toBe(true);
    expect(lock.degraded).toBe(false);
    // Keyed by a HASH of the device's identity: not its address, not the raw id.
    expect(gh.refs.has(`device-lock/${DEVICE_KEY}`)).toBe(true);
  });

  it('releases the ref so the next contender can take it', async () => {
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);

    const first = await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });
    await first.release();
    expect(gh.refs.size).toBe(0);

    const second = await mod.acquireDeviceLock({ what: 'test:unit', deviceHost: DEVICE });
    expect(second.held).toBe(true);
  });

  it('still refuses when the CAS conflicts but the follow-up read comes back stale', async () => {
    // Regression: GitHub's ref READ is eventually consistent while the CAS is
    // not. Measured 2026-08-10 against the real API: a read of an aged ref
    // (the shape of a real 10-25min hold) returned stale 2/24 times, while the
    // create path returned 422 reliably every time.
    //
    // So "422, then a read that says free" means the READ is wrong. An earlier
    // draft inferred the contender purely from that read, which turned this into
    // a silent unlocked run reporting degraded:false, the precise failure this
    // module exists to prevent.
    const gh = fakeGitHub();
    mod._internals.setTransport(async (pathname, opts) => {
      const res = await gh.handler(pathname, opts);
      const isLockRead = pathname.includes('/git/ref/device-lock/');
      const isRead = !opts?.method || opts.method === 'GET';
      if (isLockRead && isRead) return { status: 404, json: {} }; // stale replica
      return res;
    });

    await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });

    await expect(
      mod.acquireDeviceLock({ what: 'screenshots', deviceHost: DEVICE }),
    ).rejects.toThrow(/in use by another device run/);
  });

  it('fails fast and names the holder when another local run owns the device', async () => {
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);
    await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });

    // A second process on the same host: the CAS must reject it, not queue it.
    await expect(
      mod.acquireDeviceLock({ what: 'screenshots', deviceHost: DEVICE }),
    ).rejects.toThrow(/in use by test:rta/);
  });

  it('points at the device it is REFUSING, not at whatever ROKU_IP says', async () => {
    // The refusal names one device and then says "run `npm run device:status`",
    // but `status` resolves its host from ROKU_IP. On a LAN with three Rokus,
    // following that advice literally after a `ROKU_IP=<other> npm run test:rta`
    // reported on the wrong device, and said `free` about one that was not the
    // one refusing. The invocation has to carry the host the error is about.
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);
    await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });

    await expect(
      mod.acquireDeviceLock({ what: 'screenshots', deviceHost: DEVICE }),
    ).rejects.toThrow(`ROKU_IP=${DEVICE} npm run device:status`);
  });

  it('refuses as in use when the lock read fails after a conflict', async () => {
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);
    await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });
    mod._internals.setTransport(async (pathname, opts) => {
      if (pathname.includes('/git/ref/device-lock/') && (!opts?.method || opts.method === 'GET'))
        throw new Error('ECONNRESET');
      return gh.handler(pathname, opts);
    });

    const run = mod.acquireDeviceLock({ what: 'screenshots', deviceHost: DEVICE });
    await expect(run).rejects.toThrow(/in use by another device run/);
    await expect(run).rejects.not.toThrow(/ECONNRESET/);
  });

  it('keeps an expired lease when its confirming read fails', async () => {
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);
    const first = await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });
    first.stopRefresh();
    let lockReads = 0;
    mod._internals.setTransport(async (pathname, opts) => {
      if (
        pathname.includes('/git/ref/device-lock/') &&
        (!opts?.method || opts.method === 'GET') &&
        ++lockReads > 1
      )
        throw new Error('ECONNRESET');
      return gh.handler(pathname, opts);
    });
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      const run = mod.acquireDeviceLock({ what: 'screenshots', deviceHost: DEVICE, leaseMs: 0 });
      const verdict = expect(run).rejects.toThrow(/in use by test:rta/);
      await vi.advanceTimersByTimeAsync(mod._internals.STEAL_CONFIRM_MS);
      await verdict;
    } finally {
      vi.useRealTimers();
    }
    expect(gh.refs.has(`device-lock/${DEVICE_KEY}`)).toBe(true);
  });

  describe('a holder record that is not this process', () => {
    /** Put a holder's lock into the fake, as another run would have left it. */
    async function seedHolder(gh, holder) {
      const tag = await gh.handler(`/repos/${REPO}/git/tags`, {
        method: 'POST',
        body: {
          message: JSON.stringify(holder),
          tagger: { date: new Date().toISOString() },
        },
      });
      gh.refs.set(`device-lock/${DEVICE_KEY}`, tag.json.sha);
    }
    const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid;
    const acquireMessage = async (gh) => {
      mod._internals.setTransport(gh.handler);
      try {
        await mod.acquireDeviceLock({ what: 'screenshots', deviceHost: DEVICE });
      } catch (e) {
        return e.message;
      }
      throw new Error('expected a refusal');
    };

    it("names device:release when a local holder's process is not running here", async () => {
      const gh = fakeGitHub();
      const pid = deadPid();
      await seedHolder(gh, { pid, what: 'measure', where: 'local' });
      const message = await acquireMessage(gh);
      expect(message.split('\n')[0]).toMatch(
        new RegExp(`^The Roku at ${DEVICE} is in use by measure `),
      );
      expect(message).toContain(`pid ${pid} is not running on this machine`);
      expect(message).toContain(`ROKU_IP=${DEVICE} npm run device:release`);
    });

    it('adds no hint for a local holder whose process is running', async () => {
      const gh = fakeGitHub();
      await seedHolder(gh, { pid: process.pid, what: 'measure', where: 'local' });
      expect(await acquireMessage(gh)).not.toContain('is not running on this machine');
    });

    it('adds no hint in CI', async () => {
      const gh = fakeGitHub();
      await seedHolder(gh, { pid: deadPid(), what: 'measure', where: 'local' });
      process.env.GITHUB_ACTIONS = 'true';
      try {
        expect(await acquireMessage(gh)).not.toContain('is not running on this machine');
      } finally {
        delete process.env.GITHUB_ACTIONS;
      }
    });
  });
});

describe('device-lock: releasing the ref', () => {
  const WARNING = '[device-lock] could not release the lock; the lease will expire on its own';

  /** Wraps the fake GitHub so the first DELETEs answer `outcomes` in order. */
  async function lockWithDeleteOutcomes(outcomes) {
    const gh = fakeGitHub();
    let deletes = 0;
    mod._internals.setTransport(async (pathname, opts) => {
      if (opts?.method === 'DELETE') {
        deletes++;
        const next = outcomes.shift();
        if (next instanceof Error) throw next;
        if (next) return next;
      }
      return gh.handler(pathname, opts);
    });
    const lock = await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });
    return { gh, lock, deletes: () => deletes };
  }

  it('retries a DELETE that throws once, then releases with no warning', async () => {
    const { gh, lock, deletes } = await lockWithDeleteOutcomes([new Error('ECONNRESET')]);

    await lock.release();

    expect(deletes()).toBe(2);
    expect(gh.refs.size).toBe(0);
    expect(console.warn).not.toHaveBeenCalledWith(WARNING);
  });

  it('retries a DELETE that answers 500, then releases', async () => {
    const { gh, lock, deletes } = await lockWithDeleteOutcomes([{ status: 500, json: null }]);

    await lock.release();

    expect(deletes()).toBe(2);
    expect(gh.refs.size).toBe(0);
    expect(console.warn).not.toHaveBeenCalledWith(WARNING);
  });

  it('warns once, after three failed tries', async () => {
    const { lock, deletes } = await lockWithDeleteOutcomes([
      new Error('ECONNRESET'),
      { status: 500, json: null },
      new Error('timeout'),
    ]);

    await lock.release();

    expect(deletes()).toBe(3);
    expect(console.warn.mock.calls.filter(([m]) => m === WARNING)).toHaveLength(1);
  });

  it('takes a 404 as already released, with no retry and no warning', async () => {
    const { lock, deletes } = await lockWithDeleteOutcomes([{ status: 404, json: {} }]);

    await lock.release();

    expect(deletes()).toBe(1);
    expect(console.warn).not.toHaveBeenCalledWith(WARNING);
  });

  it('takes a 422 as already released, with no retry and no warning', async () => {
    const { lock, deletes } = await lockWithDeleteOutcomes([{ status: 422, json: {} }]);

    await lock.release();

    expect(deletes()).toBe(1);
    expect(console.warn).not.toHaveBeenCalledWith(WARNING);
  });

  it('gives each DELETE try its own short time limit, so a stalled network cannot hold the exit', async () => {
    const limits = [];
    const gh = fakeGitHub();
    mod._internals.setTransport(async (pathname, opts) => {
      if (opts?.method === 'DELETE') {
        limits.push(opts.timeoutMs);
        if (limits.length < 3) throw new Error('timeout');
      }
      return gh.handler(pathname, opts);
    });
    const lock = await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });

    await lock.release();

    const { RELEASE_TRY_MS, REQUEST_TIMEOUT_MS } = mod._internals;
    expect(RELEASE_TRY_MS).toBeGreaterThan(0);
    expect(RELEASE_TRY_MS).toBeLessThan(REQUEST_TIMEOUT_MS);
    expect(limits).toEqual(Array(3).fill(RELEASE_TRY_MS));
  });

  it('leaves the lock of a run that took the device after a force release', async () => {
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);
    const lock = await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });
    lock.stopRefresh();
    const ref = `device-lock/${DEVICE_KEY}`;
    gh.refs.delete(ref);
    const { json } = await gh.handler(`/repos/${REPO}/git/tags`, {
      method: 'POST',
      body: {
        message: JSON.stringify({
          pid: 999999,
          what: 'other run',
          where: 'local',
          startedAt: '2026-01-01T00:00:00.000Z',
        }),
        tagger: { date: new Date().toISOString() },
      },
    });
    gh.refs.set(ref, json.sha);

    expect(await lock.release()).toBe(true);

    expect(gh.calls.filter((c) => c.startsWith('DELETE'))).toEqual([]);
    expect(gh.refs.has(ref)).toBe(true);
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringMatching(/left the lock: it is held by other run/),
    );
  });

  it('resolves false when every DELETE try fails', async () => {
    const { lock } = await lockWithDeleteOutcomes([
      new Error('ECONNRESET'),
      { status: 500, json: null },
      new Error('timeout'),
    ]);

    expect(await lock.release()).toBe(false);
  });

  it('leaves its own lock and resolves false when the holder cannot be read', async () => {
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);
    const lock = await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });
    lock.stopRefresh();
    mod._internals.setTransport(async (pathname, opts = {}) =>
      pathname.includes('/git/tags/') && (opts.method || 'GET') === 'GET'
        ? { status: 502, json: {} }
        : gh.handler(pathname, opts),
    );

    expect(await lock.release()).toBe(false);

    expect(gh.calls.filter((c) => c.startsWith('DELETE'))).toEqual([]);
    expect(gh.refs.has(`device-lock/${DEVICE_KEY}`)).toBe(true);
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringMatching(/could not tell who holds the lock/),
    );
  });
});

describe('device-lock: releasing during a heartbeat', () => {
  const ref = `device-lock/${DEVICE_KEY}`;
  const deletion = `DELETE /git/refs/${ref}`;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    vi.spyOn(globalThis, 'setInterval');
  });

  afterEach(() => vi.useRealTimers());

  async function startLease() {
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);
    const lock = await mod.acquireDeviceLock({ what: 'first holder', deviceHost: DEVICE });
    const [tick] = setInterval.mock.lastCall;
    return { gh, lock, tick };
  }

  async function acquireSuccessor() {
    const lock = await mod.acquireDeviceLock({ what: 'successor', deviceHost: DEVICE });
    expect(lock.held).toBe(true);
  }

  it('releases during tag preparation without letting the heartbeat replace the successor', async () => {
    const { gh, lock, tick } = await startLease();
    const preparing = Promise.withResolvers();
    const resume = Promise.withResolvers();
    mod._internals.setTransport(async (pathname, opts) => {
      if (pathname.endsWith('/git/tags') && JSON.parse(opts.body.message).what === 'first holder') {
        preparing.resolve();
        await resume.promise;
      }
      return gh.handler(pathname, opts);
    });

    const heartbeat = tick();
    await preparing.promise;
    expect(await lock.release()).toBe(true);
    await acquireSuccessor();
    const successorTag = gh.refs.get(ref);
    resume.resolve();
    await heartbeat;

    expect(gh.refs.get(ref)).toBe(successorTag);
    expect(gh.calls).not.toContain(`PATCH /git/refs/${ref}`);
  });

  it.each(['success', 'rejection'])(
    'waits for an in-flight PATCH (%s) before deleting',
    async (outcome) => {
      const { gh, lock, tick } = await startLease();
      const patchStarted = Promise.withResolvers();
      const settlePatch = Promise.withResolvers();
      mod._internals.setTransport(async (pathname, opts) => {
        if (opts.method === 'PATCH') {
          patchStarted.resolve();
          await settlePatch.promise;
        }
        return gh.handler(pathname, opts);
      });

      const heartbeat = tick();
      await patchStarted.promise;
      const release = lock.release();
      await new Promise((resolve) => setImmediate(resolve));
      const callsWhilePending = [...gh.calls];
      if (outcome === 'rejection') settlePatch.reject(new Error('heartbeat transport timed out'));
      else settlePatch.resolve();
      expect(await release).toBe(true);
      await heartbeat;

      expect(callsWhilePending).not.toContain(deletion);
      expect(gh.refs.has(ref)).toBe(false);
      await acquireSuccessor();
      expect((await mod.readDeviceLock({ deviceHost: DEVICE })).holder.what).toBe('successor');
    },
  );

  it('skips a tick while a heartbeat is pending and gives its PATCH a deadline', async () => {
    const { gh, lock, tick } = await startLease();
    const patchStarted = Promise.withResolvers();
    const settlePatch = Promise.withResolvers();
    const deadline = vi.spyOn(AbortSignal, 'timeout');
    mod._internals.setTransport(async (pathname, opts) => {
      if (opts.method === 'PATCH') {
        patchStarted.resolve(opts.signal);
        await settlePatch.promise;
      }
      return gh.handler(pathname, opts);
    });

    const heartbeat = tick();
    const signal = await patchStarted.promise;
    const callsBeforeTick = [...gh.calls];
    const nextTick = tick();
    const callsAfterTick = [...gh.calls];
    settlePatch.resolve();
    await Promise.all([heartbeat, nextTick]);
    await lock.release();

    expect(callsAfterTick).toEqual(callsBeforeTick);
    expect(deadline).toHaveBeenCalledExactlyOnceWith(mod._internals.REQUEST_TIMEOUT_MS);
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal).toBe(deadline.mock.results[0].value);
  });
});

describe('device-lock: no CI-yield', () => {
  it('never polls the Actions API to yield to an in-flight CI run', async () => {
    // A LAN sweep on 2026-08-10 found THREE Rokus: CI drives .200, local drives
    // .177. They cannot contend through the device, so the old Actions-API check
    // only ever produced "you may not use .177 because CI is busy on .200". The
    // fake throws on /actions/*, so this passes only while that check stays gone.
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);

    const lock = await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });

    expect(lock.held).toBe(true);
    expect(gh.calls.some((c) => c.includes('/actions/'))).toBe(false);
  });
});

describe('device-lock: read-only (CI) mode', () => {
  it('runs tokenless in CI as an observer, without degrading', async () => {
    // device-unit-tests.yml passes no GITHUB_TOKEN on purpose, because that
    // job's env is readable by fork code. The repo is public and the two read
    // endpoints answer anonymously, so the check must still work.
    await goTokenless();
    process.env.GITHUB_ACTIONS = 'true';
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);

    const lock = await mod.acquireDeviceLock({ what: 'test:all', deviceHost: DEVICE });

    expect(lock.degraded).toBe(false);
    expect(lock.mode).toBe('observer');
    expect(gh.refs.size).toBe(0); // never writes
    expect(gh.calls.some((c) => c.startsWith('POST'))).toBe(false);
  });

  it('still blocks a tokenless CI run when a local run holds the lock', async () => {
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);
    await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE }); // local, with token

    // goTokenless() re-imports the module, so the new instance needs the SAME
    // fake wired up again: its `refs` map is what carries the local holder over.
    await goTokenless();
    mod._internals.setTransport(gh.handler);
    process.env.GITHUB_ACTIONS = 'true';

    await expect(mod.acquireDeviceLock({ what: 'test:all', deviceHost: DEVICE })).rejects.toThrow(
      /in use by test:rta/,
    );
  });

  it('refuses a local run with no token, naming the reason and the override', async () => {
    // Locally, read-only is not good enough: without publishing a ref, a second
    // local run cannot see this one, so the run refuses instead of going ahead.
    await goTokenless();
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);

    const run = mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });
    await expect(run).rejects.toThrow(/no GitHub token/);
    await expect(run).rejects.toThrow(/RTA_SKIP_LOCK=1/);
    expect(gh.refs.size).toBe(0);
  });

  it('degrades a CI run whose lock read fails', async () => {
    await goTokenless();
    process.env.GITHUB_ACTIONS = 'true';
    const gh = fakeGitHub();
    mod._internals.setTransport(async (pathname, opts) => {
      if (pathname.includes('/git/ref/device-lock/') && (!opts?.method || opts.method === 'GET'))
        throw new Error('ECONNRESET');
      return gh.handler(pathname, opts);
    });

    const lock = await mod.acquireDeviceLock({ what: 'test:all', deviceHost: DEVICE });

    expect(lock.degraded).toBe(true);
    expect(lock.meta.reason).toMatch(/could not read the device lock/);
  });

  it('refuses a local run whose lock read fails, naming the reason and the override', async () => {
    const gh = fakeGitHub();
    mod._internals.setTransport(async (pathname, opts) => {
      if (pathname === '/repos/' + REPO + '/git/refs' && opts?.method === 'POST') {
        return { status: 403, json: {} };
      }
      if (pathname.includes('/git/ref/device-lock/') && (!opts?.method || opts.method === 'GET'))
        throw new Error('ECONNRESET');
      return gh.handler(pathname, opts);
    });

    const run = mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });
    await expect(run).rejects.toThrow(/could not read the device lock/);
    await expect(run).rejects.toThrow(/RTA_SKIP_LOCK=1/);
  });
});

describe('device-lock: degraded mode', () => {
  it('refuses a local run when GitHub is unreachable, naming the reason and the override', async () => {
    const gh = fakeGitHub({ failWith: 'ENOTFOUND api.github.com' });
    mod._internals.setTransport(gh.handler);

    const run = mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });
    await expect(run).rejects.toThrow(/could not reach GitHub/);
    await expect(run).rejects.toThrow(/RTA_SKIP_LOCK=1/);
  });

  it('hard-fails instead when RTA_REQUIRE_LOCK=1', async () => {
    const gh = fakeGitHub({ failWith: 'ENOTFOUND api.github.com' });
    mod._internals.setTransport(gh.handler);

    await expect(
      mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE, requireLock: true }),
    ).rejects.toThrow(/Device lock required but unavailable/);
  });

  it('records degradation and its reason in the run meta', async () => {
    // The whole point: a degraded green must stay identifiable after the run,
    // because an agent reads stdout minutes too late and the exit code is 0.
    const gh = fakeGitHub({ failWith: 'offline' });
    mod._internals.setTransport(gh.handler);

    process.env.RTA_SKIP_LOCK = '1';
    const lock = await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });
    expect(lock.meta).toMatchObject({
      locked: false,
      degraded: true,
      reason: expect.stringMatching(/RTA_SKIP_LOCK=1/),
    });
  });

  it('lets RTA_SKIP_LOCK=1 bypass, but never over RTA_REQUIRE_LOCK=1', async () => {
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);

    process.env.RTA_SKIP_LOCK = '1';
    const skipped = await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });
    expect(skipped.degraded).toBe(true);
    expect(gh.refs.size).toBe(0);

    process.env.RTA_REQUIRE_LOCK = '1';
    await expect(mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE })).rejects.toThrow(
      /required but unavailable/,
    );
  });
});

describe('device-lock: helpers', () => {
  it('keys the ref by a hash, never the raw device-id — the repo is PUBLIC', () => {
    // `git ls-remote` on a public repo exposes every ref name, and a Roku's
    // device-id partially encodes its serial (the two share a tail). The pinned
    // value is sha256 of the fixture id, truncated, so this also locks the
    // algorithm: change the hash or the truncation and local runs and CI stop
    // agreeing on the ref name.
    const key = mod._internals.deviceKey(DEVICE_ID);
    expect(key).toBe('943182adf476b074');
    expect(key).toMatch(/^[0-9a-f]{16}$/);
    expect(key).not.toContain(DEVICE_ID);
    // Hashing subsumes the old sanitising: dots and colons can't survive it.
    expect(mod._internals.deviceKey('a.b.c')).toMatch(/^[0-9a-f]{16}$/);
  });

  it('treats a ref whose tag it cannot read as HELD, not free', async () => {
    // The REF existing is the authority; the tag only names the holder. An
    // earlier revision returned null on a failed tag fetch, which let a tokenless
    // CI observer (whose only signal is this read) conclude "free" on a
    // transient 5xx while a local run held the lock.
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);
    await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });

    await goTokenless();
    process.env.GITHUB_ACTIONS = 'true';
    mod._internals.setTransport(async (pathname, opts) => {
      if (pathname.includes('/git/tags/')) return { status: 500, json: null };
      return gh.handler(pathname, opts);
    });

    await expect(mod.acquireDeviceLock({ what: 'test:all', deviceHost: DEVICE })).rejects.toThrow(
      /in use by/,
    );
  });

  it('refuses to lock a device it cannot identify, rather than inventing a key', async () => {
    // An address-derived fallback key would be a key the OTHER party may never
    // compute, so both sides would read "free" and both would run. Degrading
    // loudly beats a lock that only looks like one.
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);
    mod._internals.setDeviceIdLookup(async () => {
      throw new Error('EHOSTUNREACH');
    });

    await expect(mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE })).rejects.toThrow(
      /could not identify the device/,
    );
    expect(gh.refs.size).toBe(0);
  });

  it('degrades a CI run on a device it cannot identify', async () => {
    process.env.GITHUB_ACTIONS = 'true';
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);
    mod._internals.setDeviceIdLookup(async () => {
      throw new Error('EHOSTUNREACH');
    });

    const lock = await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });
    expect(lock.degraded).toBe(true);
    expect(lock.meta.reason).toMatch(/could not identify the device/);
  });

  it('gives two different devices two different locks', async () => {
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);
    mod._internals.setDeviceIdLookup(async (host) =>
      host === '192.0.2.20' ? 'FIXTURE00CI1' : DEVICE_ID,
    );

    const dev = await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: '192.0.2.10' });
    const ci = await mod.acquireDeviceLock({ what: 'test:unit', deviceHost: '192.0.2.20' });
    expect(dev.held).toBe(true);
    expect(ci.held).toBe(true);
    expect(gh.refs.size).toBe(2);
  });

  it('locks the same device across hosts that address it differently', async () => {
    // The defect that motivated identity-keying: local .env and CI's
    // ROKU_DEVICE_IP secret naming the same Roku by different addresses (DHCP
    // change, or plain different values) would split the lock in two, and BOTH
    // sides would read "free".
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);
    mod._internals.setDeviceIdLookup(async () => DEVICE_ID); // same box, either address

    await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: '192.0.2.11' });
    await expect(
      mod.acquireDeviceLock({ what: 'test:all', deviceHost: '10.0.0.42' }),
    ).rejects.toThrow(/in use by test:rta/);
  });

  it('describes a holder in terms a human can act on', () => {
    const desc = mod.describeHolder({
      pid: 42,
      what: 'test:rta',
      where: 'local',
      startedAt: new Date(Date.now() - 3 * 60_000).toISOString(),
    });
    expect(desc).toMatch(/test:rta \(local, pid 42\)/);
    expect(desc).toMatch(/3min ago/);
  });

  it('separates a CI holder from a local one without naming a machine', () => {
    const ci = mod.describeHolder({
      what: 'RTA Functional Tests',
      where: 'ci',
      startedAt: new Date(Date.now() - 60_000).toISOString(),
      runUrl: 'https://github.com/jellyrock/jellyrock/actions/runs/999',
    });
    expect(ci).toMatch(/RTA Functional Tests \(CI\)/);
    expect(ci).toMatch(/actions\/runs\/999/);
  });

  it('never records the machine hostname — the lock ref lives in a PUBLIC repo', async () => {
    // `refs/device-lock/*` and the tag object it points at are both readable
    // unauthenticated (`git ls-remote`, `GET /git/tags/{sha}`), so anything put
    // in the holder record is published for as long as the lock is held. A
    // hostname identifies the person, not the run. This is a gate, not a note:
    // the field was there once and a reviewer would not spot it coming back.
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);

    const lock = await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });

    expect(lock.meta.holder).not.toHaveProperty('host');
    expect(JSON.stringify(lock.meta)).not.toContain(os.hostname());
    // The tag message is the copy that actually reaches GitHub.
    expect([...gh.tags.values()].map((t) => t.message).join('')).not.toContain(os.hostname());
  });

  describe('the lock state line of device:status', () => {
    const now = Date.parse('2026-12-19T12:00:00Z');
    const ago = (ms) => new Date(now - ms).toISOString();
    const MIN = 60_000;
    const holderOf = (pid = process.pid) => ({
      pid,
      what: 'test:rta',
      where: 'local',
      startedAt: new Date(Date.now() - 40 * MIN).toISOString(),
    });

    it('reports free when no lock exists', () => {
      expect(mod._internals.lockStateLine(null, DEVICE)).toBe('free');
    });

    it('says when a held lease was last renewed', () => {
      const line = mod._internals.lockStateLine(
        { holder: holderOf(), acquiredAt: ago(2 * MIN) },
        DEVICE,
        now,
      );
      expect(line).toMatch(
        /^held by test:rta \(local, pid \d+\), started \d+min ago, renewed 2min ago$/,
      );
    });

    it('calls a lease past its time expired, and says the next run takes it', () => {
      const acquiredAt = ago(mod._internals.DEFAULT_LEASE_MS + 60 * MIN);
      const line = mod._internals.lockStateLine({ holder: holderOf(), acquiredAt }, DEVICE, now);
      expect(line.startsWith('expired lease of test:rta (local, pid ')).toBe(true);
      expect(line.endsWith('last renewed 75min ago: the next run takes it')).toBe(true);
      expect(line).not.toContain('is not running on this machine');
    });

    it('names device:release under a held lock whose local holder is gone', () => {
      const dead = spawnSync(process.execPath, ['-e', '']).pid;
      const line = mod._internals.lockStateLine(
        { holder: holderOf(dead), acquiredAt: ago(2 * MIN) },
        DEVICE,
        now,
      );
      expect(line.startsWith('held by')).toBe(true);
      expect(line).toContain('is not running on this machine');
      expect(line).toContain('npm run device:release');
    });

    it('treats a lock whose date cannot be read as held', () => {
      const lock = { holder: holderOf(), acquiredAt: null };
      expect(mod._internals.leaseExpired(lock, mod._internals.DEFAULT_LEASE_MS, now)).toBe(false);
      const line = mod._internals.lockStateLine(lock, DEVICE, now);
      expect(line).toMatch(/^held by test:rta \(local, pid \d+\), started /);
      expect(line).not.toContain('renewed');
    });

    it('counts a lease as expired from exactly leaseMs', () => {
      expect(mod._internals.leaseExpired({ acquiredAt: ago(1000) }, 1000, now)).toBe(true);
      expect(mod._internals.leaseExpired({ acquiredAt: ago(999) }, 1000, now)).toBe(false);
    });
  });
});

// A snapshot under `.device-runs/` means a run did not put that device back. It is
// both the only recovery path and a file holding a live authToken, and it had no
// operator surface at all until `device:status` grew one, which is how one got
// deleted by an `rm -rf` aimed at the ledger beside it. The lines it prints
// therefore matter, and the recovery command in them has to actually RUN.
describe('device-lock: stranded-snapshot report', () => {
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stranded-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const lines = () => mod._internals.strandedSnapshotLines(dir);
  const write = (name, body) => fs.writeFileSync(path.join(dir, name), body);

  it('says nothing when no device was left dirty', () => {
    expect(lines()).toEqual([]);
  });

  it('says nothing when the directory does not exist at all', () => {
    expect(mod._internals.strandedSnapshotLines(path.join(dir, 'nope'))).toEqual([]);
  });

  it('names the host and the recovery command', () => {
    write(
      `registry-${DEVICE}.json`,
      JSON.stringify({ host: DEVICE, takenAt: '2026-08-11T20:00:00Z' }),
    );
    const [line] = lines();
    expect(line).toContain(DEVICE);
    expect(line).toContain('2026-08-11T20:00:00Z');
    expect(line).toContain(`ROKU_IP=${DEVICE} npm run rta:restore`);
  });

  it('recovers the host from the FILENAME when the snapshot is truncated', () => {
    // What a killed write leaves, and precisely when an operator needs the
    // command most. Reading the host only from the contents produced
    // `ROKU_IP=an unknown device npm run rta:restore`, which the shell parses as
    // `ROKU_IP=an` and then tries to execute `unknown`. The host is in the name.
    write(`registry-${DEVICE}.json`, '{"host":"192.0.2.10","values":{"trunc');
    const [line] = lines();
    expect(line).toContain(`ROKU_IP=${DEVICE} npm run rta:restore`);
    expect(line).not.toContain('unknown device');
    // No timestamp is available from the name alone, so it must not be invented.
    expect(line).not.toContain('snapshot taken');
  });

  it('reports a device other than the one ROKU_IP points at', () => {
    // The case a host-specific check reports as clean: stranded by `npm run demo`
    // on one Roku, then a run against another. Each file names its own host.
    write('registry-192.0.2.11.json', '{');
    expect(lines()[0]).toContain('ROKU_IP=192.0.2.11 npm run rta:restore');
  });

  it('ignores files that are not registry snapshots', () => {
    // `.device-runs/` also holds the per-run-kind ledger directories.
    fs.mkdirSync(path.join(dir, 'rta'));
    write('runs.jsonl', '{}');
    expect(lines()).toEqual([]);
  });

  // The defect this report was rewritten for. `rta-run.js` writes the snapshot
  // right after the deploy and clears it only after the suite, so the file is
  // present for the whole of a healthy run (tens of minutes), and this said "left
  // mid-restore, run rta:restore" about every one of them. Following that advice
  // would have reverted the registry underneath the live run and relaunched the
  // channel mid-suite: the exact inverse of the right move.
  it('reports a live run as in-progress, and does NOT advise a restore', () => {
    write(
      `registry-${DEVICE}.json`,
      JSON.stringify({ host: DEVICE, takenAt: '2026-09-05T20:00:00Z', ownerPid: process.pid }),
    );
    const [line] = lines();
    expect(line).toContain('IN PROGRESS');
    expect(line).toContain(String(process.pid));
    expect(line).toContain(DEVICE);
    // The point of the whole change: the destructive command must not appear.
    expect(line).not.toContain('rta:restore');
    expect(line).not.toContain('mid-restore');
  });

  it('still advises a restore once the owning run is gone', () => {
    // The truly stranded case, and the one the report exists for. 2**30 is
    // above any pid Linux hands out, so this is not a race against a real one.
    write(
      `registry-${DEVICE}.json`,
      JSON.stringify({ host: DEVICE, takenAt: '2026-09-05T20:00:00Z', ownerPid: 2 ** 30 }),
    );
    const [line] = lines();
    expect(line).toContain('was left mid-restore');
    expect(line).toContain(`ROKU_IP=${DEVICE} npm run rta:restore`);
  });

  it('treats a snapshot with no ownerPid as stranded', () => {
    // Written before the field existed. Stranded is the safe default: the wrong
    // answer here withholds a recovery command from a device that needs it,
    // where the opposite wrong answer destroys a live run.
    write(
      `registry-${DEVICE}.json`,
      JSON.stringify({ host: DEVICE, takenAt: '2026-08-11T20:00:00Z' }),
    );
    expect(lines()[0]).toContain(`ROKU_IP=${DEVICE} npm run rta:restore`);
  });

  it('does not claim an accepted-residue record as a stranded snapshot', () => {
    // The two reports share a directory, and the snapshot glob is greedy. Naming the
    // record `registry-<host>.accepted.json` would have matched it here as a device
    // called `192.0.2.10.accepted`, and printed a recovery command with that as
    // its ROKU_IP. The distinct prefix is what prevents it; this pins that.
    write(`accepted-${DEVICE}.json`, JSON.stringify({ host: DEVICE, differences: [] }));
    expect(lines()).toEqual([]);
  });
});

describe('device-lock: releasing only from the holder', () => {
  const ref = `device-lock/${DEVICE_KEY}`;
  const deletion = `DELETE /git/refs/${ref}`;

  async function held() {
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);
    const lock = await mod.acquireDeviceLock({ what: 'screenshots:capture', deviceHost: DEVICE });
    lock.stopRefresh();
    return { gh, holder: lock.meta.holder };
  }
  const releaseAs = (pid, startedAt) =>
    mod._internals.releaseHeldBy({ deviceHost: DEVICE, pid, startedAt });

  it('deletes the lock while the named holder still holds it', async () => {
    const { gh, holder } = await held();
    const verdict = await releaseAs(holder.pid, holder.startedAt);
    expect(verdict).toMatchObject({ remove: true, code: 0 });
    expect(gh.calls).toContain(deletion);
    expect(gh.refs.has(ref)).toBe(false);
  });

  it('leaves the lock of a run that took the device since, and exits 0', async () => {
    const { gh, holder } = await held();
    const verdict = await releaseAs(holder.pid, '2026-01-01T00:00:00.000Z');
    expect(verdict).toMatchObject({ remove: false, code: 0 });
    expect(verdict.message).toMatch(/left the lock: it is held by screenshots:capture/);
    expect(gh.calls).not.toContain(deletion);
    expect(gh.refs.has(ref)).toBe(true);
  });

  it('leaves a lock held by another pid with the same start time', async () => {
    const { gh, holder } = await held();
    expect(await releaseAs(holder.pid + 1, holder.startedAt)).toMatchObject({ remove: false });
    expect(gh.refs.has(ref)).toBe(true);
  });

  it('leaves a lock whose holder it cannot read, and exits 1', async () => {
    const { gh, holder } = await held();
    mod._internals.setTransport(async (pathname, opts = {}) =>
      pathname.includes('/git/tags/') && (opts.method || 'GET') === 'GET'
        ? { status: 502, json: {} }
        : gh.handler(pathname, opts),
    );
    const verdict = await releaseAs(holder.pid, holder.startedAt);
    expect(verdict).toMatchObject({ remove: false, code: 1 });
    expect(verdict.message).toMatch(/could not tell who holds the lock/);
    expect(verdict.message).toMatch(/npm run device:release/);
    expect(gh.calls).not.toContain(deletion);
    expect(gh.refs.has(ref)).toBe(true);
  });

  it('leaves the lock, and exits 1, when the read itself fails', async () => {
    const { gh, holder } = await held();
    mod._internals.setTransport(async (pathname, opts = {}) => {
      if ((opts.method || 'GET') === 'GET' && pathname.includes('/git/ref/device-lock/')) {
        throw new Error('ECONNRESET');
      }
      return gh.handler(pathname, opts);
    });
    expect(await releaseAs(holder.pid, holder.startedAt)).toMatchObject({ remove: false, code: 1 });
    expect(gh.refs.has(ref)).toBe(true);
  });

  it('reports a free device as already free', async () => {
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);
    expect(await releaseAs(4242, '2026-12-18T22:00:00.000Z')).toEqual({
      remove: false,
      code: 0,
      message: 'already free',
    });
    expect(gh.calls).not.toContain(deletion);
  });

  it('treats a holder record without a pid or start time as unreadable', () => {
    const expected = { pid: 4242, startedAt: '2026-12-18T22:00:00.000Z' };
    for (const holder of [{ what: 'unparseable lock record' }, { pid: 4242 }, null]) {
      expect(mod._internals.holderRelease({ holder }, expected)).toMatchObject({
        remove: false,
        code: 1,
      });
    }
  });

  it('parses both holder flags, or neither, and refuses one alone', () => {
    const { holderFlags } = mod._internals;
    expect(holderFlags(['release'])).toBeNull();
    expect(
      holderFlags(['release', '--holder-pid=4242', '--holder-started=2026-12-18T22:00:00.000Z']),
    ).toEqual({ pid: 4242, startedAt: '2026-12-18T22:00:00.000Z' });
    expect(holderFlags(['release', '--holder-pid=4242']).error).toMatch(/both/);
    expect(holderFlags(['release', '--holder-started=2026-12-18T22:00:00.000Z']).error).toMatch(
      /both/,
    );
    expect(holderFlags(['release', '--holder-pid=undefined', '--holder-started=x']).error).toMatch(
      /process id/,
    );
    expect(holderFlags(['release', '--holder-pid=4242', '--holder-started=']).error).toMatch(
      /process id/,
    );
  });
});

describe('device-lock: release refusal', () => {
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-refusal-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const refusal = (host, opts = {}) =>
    mod._internals.releaseRefusal(host, { roots: [dir], ...opts });
  const snapshot = (body, host = DEVICE) =>
    fs.writeFileSync(path.join(dir, `registry-${host}.json`), body);
  const live = (ownerPid) =>
    JSON.stringify({ host: DEVICE, takenAt: '2026-12-16T15:52:15Z', ownerPid });

  it('refuses while the snapshot owner is alive', () => {
    snapshot(live(process.pid));
    const message = refusal(DEVICE);
    expect(message).toContain(String(process.pid));
    expect(message).toContain(DEVICE);
    expect(message).toContain('npm run device:status');
    expect(message).toContain('-- --force');
  });

  it('allows release once the owner is gone', () => {
    snapshot(live(2 ** 30));
    expect(refusal(DEVICE)).toBeNull();
  });

  it('allows release with no snapshot', () => {
    expect(refusal(DEVICE)).toBeNull();
  });

  it('--force overrides a live owner', () => {
    snapshot(live(process.pid));
    expect(refusal(DEVICE, { force: true })).toBeNull();
  });

  it("ignores another device's live snapshot", () => {
    snapshot(live(process.pid), '10.0.0.9');
    expect(refusal(DEVICE)).toBeNull();
  });

  it('allows release when the snapshot is unreadable', () => {
    snapshot('{');
    expect(refusal(DEVICE)).toBeNull();
  });
});

// `--accept` clears the snapshot so an unconvergeable residual stops wedging every
// later run. That trade removes the only durable signal that the device is dirty,
// and no run re-reports it: the file a run would have found is exactly what was
// cleared. This report is the replacement, so it has to name the device and the file.
describe('device-lock: accepted-residue report', () => {
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'accepted-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const lines = () => mod._internals.acceptedResidueLines(dir);
  const write = (name, body) => fs.writeFileSync(path.join(dir, name), body);

  it('says nothing when nothing was accepted', () => {
    expect(lines()).toEqual([]);
  });

  it('says nothing when the directory does not exist at all', () => {
    expect(mod._internals.acceptedResidueLines(path.join(dir, 'nope'))).toEqual([]);
  });

  const accepted = (events) => JSON.stringify({ host: DEVICE, events });

  it('names the host, the count, when, and both the review and acknowledge paths', () => {
    write(
      `accepted-${DEVICE}.json`,
      accepted([
        {
          acceptedAt: '2026-08-11T20:00:00Z',
          differences: [
            { section: 'u1', key: 'authToken' },
            { section: 'u1', key: 'username' },
          ],
        },
      ]),
    );
    const [line] = lines();
    expect(line).toContain(DEVICE);
    expect(line).toContain('2 accepted difference(s)');
    expect(line).toContain('2026-08-11T20:00:00Z');
    expect(line).toContain(path.join(dir, `accepted-${DEVICE}.json`));
    // Unlike a snapshot, this file is safe to delete: that IS the acknowledgment.
    expect(line).toContain(`rm ${path.join(dir, `accepted-${DEVICE}.json`)}`);
    // One accept reads as one thing, not as "across 1 accepts".
    expect(line).not.toContain('across');
  });

  it('totals every accept and reports the most recent, because none of them were repaired', () => {
    write(
      `accepted-${DEVICE}.json`,
      accepted([
        { acceptedAt: '2026-08-10T09:00:00Z', differences: [{ section: 'u1', key: 'authToken' }] },
        {
          acceptedAt: '2026-08-11T20:00:00Z',
          differences: [
            { section: 'u2', key: 'username' },
            { section: 'u2', key: 'serverId' },
          ],
        },
      ]),
    );
    const [line] = lines();
    expect(line).toContain('3 accepted difference(s)');
    expect(line).toContain('across 2 accepts');
    // The LATEST, not the first: an operator wants to know how recent the damage is.
    expect(line).toContain('latest 2026-08-11T20:00:00Z');
    expect(line).not.toContain('latest 2026-08-10');
  });

  it('still names the device when the record is truncated', () => {
    write(`accepted-${DEVICE}.json`, '{"host":"192.0.2.10","even');
    const [line] = lines();
    expect(line).toContain(DEVICE);
    expect(line).toContain('some accepted difference(s)');
    // No timestamp is available, so it must not be invented.
    expect(line).not.toContain('latest');
  });

  it('does not claim a stranded snapshot as an accepted residue', () => {
    write(`registry-${DEVICE}.json`, JSON.stringify({ host: DEVICE, takenAt: 'x' }));
    expect(lines()).toEqual([]);
  });
});

describe('device-lock: hold (F5 debug sessions)', () => {
  // VS Code's F5 deploys through the BrightScript extension, not an npm script, so the
  // lock is held by a long-lived `hold` process that a background preLaunchTask starts
  // and the postDebugTask stops. VS Code drops a background task's exit code, so the
  // refusal must reach it as one problem-matcher line, never as the exit code alone.
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'device-lock-hold-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const holdFiles = () => fs.readdirSync(dir).filter((f) => /^hold-\d+\.json$/.test(f));

  it('takes the lock and records who holds it, so the postDebugTask can stop it', async () => {
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);

    const hold = await mod.holdDeviceLock({ deviceHost: DEVICE, what: 'F5: Deploy', dir });

    expect(gh.refs.has(`device-lock/${DEVICE_KEY}`)).toBe(true);
    expect(hold.readyLine).toBe(`[device-lock] ready: publisher on ${DEVICE} for F5: Deploy`);
    const record = JSON.parse(fs.readFileSync(path.join(dir, holdFiles()[0]), 'utf8'));
    expect(record).toMatchObject({ pid: process.pid, host: DEVICE, what: 'F5: Deploy' });
  });

  it('releases the lock and removes its record when stopped', async () => {
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);

    const hold = await mod.holdDeviceLock({ deviceHost: DEVICE, what: 'F5: Deploy', dir });
    await hold.release();

    expect(gh.refs.size).toBe(0);
    expect(holdFiles()).toEqual([]);
  });

  it('refuses a busy device, leaves no record, and gives VS Code one line to match', async () => {
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);
    await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });

    const err = await mod
      .holdDeviceLock({ deviceHost: DEVICE, what: 'F5: Deploy', dir })
      .catch((e) => e);

    expect(err).toBeInstanceOf(Error);
    expect(holdFiles()).toEqual([]);
    const line = mod.refusalLine(err);
    expect(line).not.toContain('\n');
    expect(line).toMatch(
      new RegExp(`^\\.vscode/launch\\.json: error: The Roku at ${DEVICE} is in use by test:rta`),
    );
  });

  it('runs unlocked with no host, before any network call, and says which setting to fill', async () => {
    // A contributor who types the address at F5's prompt has no setting to read. The
    // device is unknown, so there is nothing to lock, and refusing would stop F5 for
    // everyone using the documented setup. Same rule as no `gh` login: warn and run.
    const gh = fakeGitHub();
    mod._internals.setTransport(gh.handler);

    const hold = await mod.holdDeviceLock({ deviceHost: '', what: 'F5: Deploy', dir });

    expect(hold.readyLine).toBe('[device-lock] ready: degraded on no device for F5: Deploy');
    expect(console.warn).toHaveBeenCalledWith(expect.stringMatching(/brightscript\.debug\.host/));
    expect(gh.calls).toEqual([]);
    await hold.release();
    expect(holdFiles()).toEqual([]);
  });

  it('refuses a missing host when RTA_REQUIRE_LOCK=1 asks for a real lock', async () => {
    process.env.RTA_REQUIRE_LOCK = '1';
    mod._internals.setTransport(fakeGitHub().handler);

    await expect(mod.holdDeviceLock({ deviceHost: '', what: 'F5: Deploy', dir })).rejects.toThrow(
      /brightscript\.debug\.host/,
    );
    expect(holdFiles()).toEqual([]);
  });

  it('refuses an F5 hold when GitHub is unreachable, and writes no hold record', async () => {
    const gh = fakeGitHub({ failWith: 'ECONNRESET' });
    mod._internals.setTransport(gh.handler);

    await expect(
      mod.holdDeviceLock({ deviceHost: DEVICE, what: 'F5: Deploy', dir }),
    ).rejects.toThrow(/could not reach GitHub/);
    expect(holdFiles()).toEqual([]);
  });
});

describe('device-lock: confirming a hold (the step between the lock and the build)', () => {
  // VS Code counts a background `dependsOn` step as exit code 0 once its matcher's end
  // pattern matches, refusal included, and skips Problems when the chain exits 0
  // (1.142.0: `_createInactiveDependencyPromise`, `runTaskAndCheckErrors`). So F5
  // deployed over a busy device. The confirm step is a plain task: its exit code is
  // the one signal VS Code always acts on.
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'device-lock-confirm-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const writeHold = (pid, host = DEVICE, into = dir) => {
    fs.mkdirSync(into, { recursive: true });
    fs.writeFileSync(
      path.join(into, `hold-${pid}.json`),
      JSON.stringify({ pid, host, what: 'F5 debug session' }),
    );
  };
  const deadPid = async () => {
    const child = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' });
    await new Promise((resolve) => child.once('exit', resolve));
    return child.pid;
  };

  it('finds the live hold for the device F5 is about to use', async () => {
    mod._internals.setTransport(fakeGitHub().handler);
    const hold = await mod.holdDeviceLock({ deviceHost: DEVICE, what: 'F5 debug session', dir });

    expect(mod.confirmHold({ deviceHost: DEVICE, dir })).toMatchObject({
      pid: process.pid,
      host: DEVICE,
    });
    await hold.release();
  });

  it('finds nothing after a refused hold, so the build never starts', async () => {
    mod._internals.setTransport(fakeGitHub().handler);
    await mod.acquireDeviceLock({ what: 'test:rta', deviceHost: DEVICE });
    await mod.holdDeviceLock({ deviceHost: DEVICE, what: 'F5 debug session', dir }).catch(() => {});

    expect(mod.confirmHold({ deviceHost: DEVICE, dir })).toBeNull();
  });

  it('finds nothing when no hold was ever taken here', () => {
    expect(mod.confirmHold({ deviceHost: DEVICE, dir })).toBeNull();
    expect(mod.confirmHold({ deviceHost: DEVICE, dir: path.join(dir, 'missing') })).toBeNull();
  });

  it('ignores a hold on another Roku: it does not cover this one', () => {
    writeHold(process.pid, '192.0.2.99');
    expect(mod.confirmHold({ deviceHost: DEVICE, dir })).toBeNull();
  });

  it('ignores the record of a holder that has died', async () => {
    writeHold(await deadPid());
    expect(mod.confirmHold({ deviceHost: DEVICE, dir })).toBeNull();
  });

  it('accepts the unlocked hold an unset host runs, so that setup still starts F5', async () => {
    mod._internals.setTransport(fakeGitHub().handler);
    const hold = await mod.holdDeviceLock({ deviceHost: '', what: 'F5 debug session', dir });

    expect(mod.confirmHold({ deviceHost: '', dir })).toMatchObject({ host: null });
    await hold.release();
  });

  it('exits 1 from the command line when no hold covers the device, and 0 when one does', async () => {
    // `.device-runs` is read relative to the working directory, as VS Code runs it.
    const script = path.resolve('scripts/device-lock.js');
    const run = () =>
      new Promise((resolve) => {
        const child = spawn(process.execPath, [script, 'confirm-hold', `--host=${DEVICE}`], {
          cwd: dir,
        });
        let out = '';
        child.stdout.on('data', (d) => (out += d));
        child.stderr.on('data', (d) => (out += d));
        child.on('exit', (code) => resolve({ code, out }));
      });

    const refused = await run();
    expect(refused.code).toBe(1);
    expect(refused.out).toContain(`no device lock is held for ${DEVICE}`);

    writeHold(process.pid, DEVICE, path.join(dir, '.device-runs'));
    expect((await run()).code).toBe(0);
  });
});

describe('device-lock: releasing holds (the postDebugTask)', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'device-lock-release-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const writeHold = (pid) =>
    fs.writeFileSync(
      path.join(dir, `hold-${pid}.json`),
      JSON.stringify({ pid, host: DEVICE, what: 'F5: Deploy' }),
    );
  const exited = (child) =>
    child.exitCode !== null || child.signalCode !== null
      ? Promise.resolve()
      : new Promise((resolve) => child.once('exit', resolve));

  it('does nothing when no session holds a device', async () => {
    expect(await mod.releaseHolds({ dir })).toEqual([]);
    expect(await mod.releaseHolds({ dir: path.join(dir, 'missing') })).toEqual([]);
  });

  it('stops a live holder and waits for it to exit', async () => {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      stdio: 'ignore',
    });
    try {
      writeHold(child.pid);

      const results = await mod.releaseHolds({ dir, timeoutMs: 5000 });

      expect(results).toEqual([{ pid: child.pid, what: 'F5: Deploy', outcome: 'stopped' }]);
      await exited(child);
      expect(child.signalCode).toBe('SIGTERM');
      expect(fs.readdirSync(dir)).toEqual([]);
    } finally {
      child.kill('SIGKILL');
    }
  });

  it("removes a dead holder's record without signaling anything", async () => {
    const child = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' });
    await exited(child);
    writeHold(child.pid);
    const kill = vi.spyOn(process, 'kill');

    const results = await mod.releaseHolds({ dir });

    expect(results).toEqual([{ pid: child.pid, what: 'F5: Deploy', outcome: 'gone' }]);
    expect(kill.mock.calls.filter(([, sig]) => sig !== 0)).toEqual([]);
    expect(fs.readdirSync(dir)).toEqual([]);
  });
});
