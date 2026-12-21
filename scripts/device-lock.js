/**
 * Mutual exclusion for a shared Roku.
 *
 *   import { acquireDeviceLock } from './device-lock.js'   // library
 *   node scripts/device-lock.js status                     // who holds it?
 *   node scripts/device-lock.js release [--force]          // recovery escape hatch
 *   node scripts/device-lock.js release --holder-pid=<pid> --holder-started=<iso>
 *                                                          // free it only from that holder
 *   node scripts/device-lock.js hold --host=<ip>           // hold for a VS Code F5 session
 *   node scripts/device-lock.js confirm-hold --host=<ip>   // exit 1 unless a hold covers it
 *   node scripts/device-lock.js release-hold               // end this checkout's holds
 *   node scripts/device-lock.js run --what=<name> -- <command…>
 *                                                          // hold across a multi-step campaign
 *
 * ## What this protects
 *
 * MEASURED by an ECP sweep of the LAN on 2026-08-10, not assumed: CI does not
 * share a Roku with a developer.
 *
 *   your device    local development (`.env` ROKU_IP)
 *   a spare        occasional dev overflow
 *   CI's device    CI only: `secrets.ROKU_DEVICE_IP`, an org secret read by
 *                  both device workflows and by RTA
 *
 * The contention this closes is therefore LOCAL-vs-LOCAL: `test:rta`,
 * `test:unit`, `demo` and `screenshots:capture` can each grab the same device
 * from a different terminal, and the Rooibos path has no registry snapshot to
 * fall back on, so an overlapping run there is pure corruption.
 *
 * Because the key is the device's own identity rather than a role, it ALSO
 * covers a local run pointed at CI's device -- both sides then compute the same
 * key. That is the only way local and CI can collide at all.
 *
 * ## Why there is no CI-yield check
 *
 * This does not serialise a local run against CI, because they are not on the
 * same hardware. An earlier revision polled the Actions API and refused to start
 * while ANY device workflow was in flight. It was removed on purpose: its
 * observable behaviour was "you may not use your device because CI is busy on its own" --
 * blocking a developer from their own device to protect one nobody is touching.
 * It also carried a hardcoded workflow-filename list that rots silently on
 * rename, a 30s poll loop, and an anonymous-rate-limit workaround that existed
 * only to afford the polling.
 *
 * That check was justified by PR #800, whose CI run went red on
 * `SessionManagement.spec.bs` -> "connects to Jellyfin stable demo server" while
 * a local `npm run test:rta` ran in the same window. The sweep above refutes the
 * device-contention reading: a local `hardRelaunch()` cannot reach CI's device.
 * #800 is no reason to re-add a CI-yield check. If contention on a shared
 * Jellyfin account ever shows up, lock the server, not the device.
 *
 * ## Why the lock lives on GitHub and not on the device
 *
 * The obvious home is the device itself. It is not available: ECP (port 8060)
 * has NO persistent write. `query/registry/<channelId>` is read-only ("Lists the
 * entries" -- rokudev/dev-doc v2.0, DEVELOPER/dev-tools/external-control-api.md),
 * and every ECP POST is transient (`keypress`, `input`, `launch`, `exit-app`,
 * the tracking toggles). The registry IS writable via ODC, but only with the
 * RTA build deployed AND running -- and the lock must be taken BEFORE the deploy,
 * so that is circular. A registry-resident lock would also collide with
 * `registry.js`, whose whole-registry snapshot would capture and then restore
 * it, resurrecting released locks.
 *
 * GitHub's ref API gives a real compare-and-swap for free, with no new
 * infrastructure and no daemon to keep alive: `POST /git/refs` returns 422
 * "Reference already exists" on conflict. Verified against this repo on
 * 2026-08-10 (201, then 422, then 204 on delete), not assumed. Holder identity
 * and the lease clock come from a commit object the ref points at: its message
 * is the holder record and its committer date is the lease clock.
 *
 * ## The ref name carries no hardware identity
 *
 * The ref lives in a PUBLIC repo, so its name is world-readable to anyone who
 * runs `git ls-remote`. The key is therefore sha256(device-id) truncated -- never
 * the raw ECP `device-id`, which partially encodes the serial (on the devices
 * checked, the two share a tail). Both
 * parties hash the same input, so they still agree on the name. The holder
 * record in the commit message is scrubbed for the same reason: `where` and a pid,
 * never a hostname.
 *
 * Keying on identity rather than address is what makes agreement possible at
 * all -- see `fetchDeviceId`.
 *
 * ## Local publishes; CI only reads
 *
 * Creating a ref needs `contents: write`. Both device workflows declare
 * `permissions: contents: read`, and `device-unit-tests.yml` does so
 * on purpose -- it runs fork code under `pull_request_target`. So CI does not
 * publish; it performs a single read, which is enough for the one case that
 * matters (a local run holding CI's device announces itself, and CI backs off).
 * CI's own exclusivity against other CI jobs already comes from the fact that
 * exactly one runner carries the `roku-device` label and takes one job at a time.
 *
 * ## Reads are eventually consistent; writes are conditional
 *
 * A read of a live ref can come back stale or 404, while `POST /git/refs` conflict
 * detection is immediate. So no read decides a write. The create is the compare-and-swap
 * that takes the lock, and every write after it (heartbeat, release, steal) is a
 * conditional GraphQL `updateRefs` that names the sha the writer expects the ref to
 * hold: success is the only proof of a write, and a refusal changes nothing. A read
 * only names the holder for a human and judges expiry. A lock record from a checkout
 * that still wrote tag objects is reported as held and never stolen; `device:release`
 * frees it. The decision note `device-lock-conditional-writes` in `docs/decisions.md`
 * has the measurements.
 *
 * ## Degraded mode is recorded, not only logged
 *
 * Outside CI, a run that cannot take the lock (GitHub unreachable, no token, a
 * device it cannot identify) refuses before the deploy, naming the reason and
 * the override `RTA_SKIP_LOCK=1`: several checkouts share each device, and an
 * unlocked run deploys over whoever holds it. In CI, and under `RTA_SKIP_LOCK=1`,
 * the run warns and proceeds unlocked. A warning line alone is useless to
 * an agent: it is read when the command returns, minutes after the decision, and
 * the exit code stays 0, so a degraded green is indistinguishable from a real
 * one. The lock state (`locked`, `mode`, `degraded`, `reason`) is therefore stamped into
 * the run record as provenance on the RESULT: into `run-meta.json` for the run in
 * hand, and into a line of the never-reset `runs.jsonl` ledger, which both device
 * workflows upload as an artifact.
 *
 * `RTA_REQUIRE_LOCK=1` turns a degraded CI run into a hard failure. CI does not set it:
 * CI is alone on its device, so there is no contention for the flag to protect
 * against, and setting it would only trade a genuine green device-test run for
 * an api.github.com blip. It stays supported as a manual override.
 *
 * Acquisition happens before the DEPLOY, so a contended run is refused before it
 * touches the device and long before the multi-minute suite. The runner takes the
 * lock before its own build too, so a contended run is refused before it builds. The
 * authoritative CAS has to stay here, in the process that holds the lock.
 *
 * ## A campaign holds the lock for its tools
 *
 * Every device tool takes and releases the lock itself, so another checkout can
 * deploy between two blocks of one comparison. `npm run device:hold -- --what <name>
 * -- <command…>` takes the lock once, runs the command with
 * `JELLYROCK_DEVICE_LOCK_HOLD` naming its hold record, and releases after the
 * command and any restore helper are gone. A tool inside sees the variable and
 * records an inherited lock with the real device key, instead of `RTA_SKIP_LOCK=1`'s
 * unlocked run.
 *
 * The record's prefix is `run-hold`, not F5's `hold`: `release-hold` must never stop
 * a campaign, and `confirm-hold` must never let F5 deploy over one. A child trusts
 * the holder's pid and record, not the GitHub ref, so a forced release during a
 * campaign goes unseen, as it does for a single run between heartbeats. The decision
 * note `device-lock-campaign-hold` in `docs/decisions.md` has the reasons.
 */
import './lib/load-env.cjs'; // ROKU_IP is how we REACH the device; its identity comes from ECP
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import { isProcessAlive } from './lib/process-liveness.cjs';
import { lockTraceEnabled, traceLockRequest } from './lib/device-lock-trace.js';
import { deviceStateRoot, snapshotRoots } from './lib/device-state-path.cjs';

const execFileAsync = promisify(execFile);

/** Names the hold record of the `device:hold` that started this process's command. */
const HOLD_ENV = 'JELLYROCK_DEVICE_LOCK_HOLD';

const API = 'https://api.github.com';

/** Heartbeat interval. Every publisher refreshes; see `startRefresh`. */
const REFRESH_MS = 5 * 60 * 1000;

/**
 * How long a lease survives WITHOUT a heartbeat before it is considered abandoned.
 *
 * This is a lease timeout, not a cap on how long a run may take. Every publisher
 * refreshes (see REFRESH_MS and `startRefresh`), so a legitimately long hold (a
 * `screenshots:capture` across the language matrix, tens of minutes) keeps renewing and
 * never self-expires. Sizing it against "the longest run we can imagine" would be
 * the wrong model, and it is what an earlier revision of this comment did.
 *
 * 3 missed heartbeats. Short enough that a crashed holder frees the device in
 * ~15 minutes rather than 30.
 */
const DEFAULT_LEASE_MS = 3 * REFRESH_MS;

/** The empty tree: every holder record is a parentless commit on it. */
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

/** `updateRefs` deletes a ref when its new sha is all zeros. */
const ZERO_OID = '0'.repeat(40);

/** How long the restore helper waits before it reads again after a read that found no lock. */
const HELPER_REREAD_MS = 10_000;

/** How long one GitHub request may sit silent before it is cut off. */
const REQUEST_TIMEOUT_MS = 20_000;

const isCI = () => process.env.GITHUB_ACTIONS === 'true';

/** Control-flow marker: this caller is read-only, so skip the write attempt. */
class SkipWrite extends Error {}

/**
 * The ref path component for a device: sha256 of its ECP identity, truncated.
 *
 * Not the raw `device-id`. The ref lives in a PUBLIC repo, so its name is
 * world-readable via `git ls-remote`, and the device-id partially encodes the
 * hardware serial. Both parties hash the same input, so they still agree on the
 * name while publishing nothing about the hardware.
 *
 * 16 hex chars is 64 bits, vastly more than enough to separate a handful of
 * Rokus. A collision would merely make two devices share one lock, which is
 * conservative; it can never produce a MISSED lock. Hashing also removes the
 * ref-name escaping problem for free: the output is always [0-9a-f]{16}, so the
 * old dot/colon sanitising is no longer needed.
 */
function deviceKey(id) {
  return createHash('sha256')
    .update(String(id ?? 'unknown'))
    .digest('hex')
    .slice(0, 16);
}

/**
 * Ask the device who it is, over ECP.
 *
 * The lock is keyed by the device's OWN identity, never by its address. Keying
 * on the IP looks fine until the two parties disagree about it: a DHCP lease
 * change, or a `ROKU_DEVICE_IP` secret that names the device differently
 * from a developer's `.env`. Then each side computes a different ref name, each
 * reads "no lock", and both proceed. That failure is SILENT and total: it looks
 * exactly like an idle device. `device-id` is stable, and any host on the LAN can
 * read it unauthenticated, so both parties always agree.
 */
/**
 * Read ECP `/query/device-info` and return its flat `<tag>value</tag>` pairs.
 *
 * Exported because the measurement guard needs the SAME document for tier-2
 * provenance (device model, Roku OS version) that this module already fetches for
 * the lock key. A second fetcher would be a second timeout policy, a second error
 * vocabulary, and a second thing to fix when ECP changes. So this one grew a
 * general return value rather than growing a sibling.
 *
 * Values are returned verbatim (trimmed); no field is required here, because the
 * callers disagree about which ones they cannot proceed without.
 *
 * ⚠️ **XML entities are not decoded.** Verified against live ECP on three devices
 * (2026-08-12): zero entities in any response, and every field read today is
 * machine-generated: `device-id` (a serial), `model-name`, `model-number`,
 * `software-version`, `software-build`. None can contain user input, so none can
 * carry one.
 *
 * The exposure is the user-settable name fields (`user-device-name`,
 * `friendly-device-name`, `default-device-name`), which nothing reads yet. A device
 * named "Living Room & Den" would come back as the literal `Living Room &amp; Den`:
 * a wrong value, not a parse failure. Worth knowing because the field a future
 * caller is most likely to want is a human-readable device LABEL, which is exactly
 * the one that can carry an entity. Roku's ECP reference does not specify the
 * encoding either way, and a name cannot be set over ECP, so this is reasoned from
 * XML well-formedness rather than demonstrated. Decode at the call site if you read
 * a name field.
 */
export function fetchDeviceInfo(host) {
  return new Promise((resolve, reject) => {
    const req = http.get(`http://${host}:8060/query/device-info`, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => {
        data += c;
      });
      res.on('end', () => {
        const info = {};
        for (const [, tag, value] of data.matchAll(/<([a-z0-9-]+)>([^<]*)<\/\1>/g)) {
          info[tag] = value.trim();
        }
        resolve(info);
      });
    });
    req.on('error', (e) => reject(new Error(e.code || 'ECP unreachable')));
    req.setTimeout(5000, () => req.destroy(new Error('ECP timeout')));
  });
}

/**
 * The lock key's half of the document above.
 *
 * Kept as its own function rather than inlined at the call site: the lock CANNOT
 * proceed without `device-id` (see the note above on why an address is not an
 * acceptable fallback), so the missing-field throw belongs here, next to the
 * reasoning, and not in a caller that might be tempted to default it.
 */
function fetchDeviceId(host) {
  return fetchDeviceInfo(host).then((info) => {
    const id = info['device-id'];
    if (!id) throw new Error('no device-id in ECP device-info');
    return id;
  });
}

let deviceIdLookup = fetchDeviceId;
const idCache = new Map();

/**
 * Resolve the ref key for a device. Throws rather than falling back to the
 * address: an IP-derived key would be a key the OTHER party might not compute,
 * which is the exact split this function exists to prevent. A device that cannot
 * answer ECP is also a device no run can drive, so failing here costs nothing.
 */
async function resolveDeviceKey(host) {
  if (idCache.has(host)) return idCache.get(host);
  const key = deviceKey(await deviceIdLookup(host));
  idCache.set(host, key);
  return key;
}

let cachedToken;
/**
 * `GITHUB_TOKEN` in CI, otherwise the local `gh` login. Returns null rather than
 * throwing: a missing token is a degraded run, not a crash.
 */
async function getToken() {
  if (cachedToken !== undefined) return cachedToken;
  const fromEnv = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (fromEnv) return (cachedToken = fromEnv);
  try {
    const { stdout } = await execFileAsync('gh', ['auth', 'token'], { timeout: 10_000 });
    cachedToken = stdout.trim() || null;
  } catch {
    cachedToken = null;
  }
  return cachedToken;
}

let cachedRepo;
/** `owner/repo` from the Actions env, else from the `origin` remote. */
async function getRepo() {
  if (cachedRepo !== undefined) return cachedRepo;
  if (process.env.GITHUB_REPOSITORY) return (cachedRepo = process.env.GITHUB_REPOSITORY);
  try {
    const { stdout } = await execFileAsync('git', ['remote', 'get-url', 'origin'], {
      timeout: 10_000,
    });
    const m = stdout.trim().match(/[:/]([^/:]+\/[^/]+?)(?:\.git)?$/);
    cachedRepo = m ? m[1] : null;
  } catch {
    cachedRepo = null;
  }
  return cachedRepo;
}

/**
 * Minimal GitHub REST call over `node:https`.
 *
 * Not `scripts/lib/signals-fetch.cjs`'s `httpGet`, and not `fetch`. `httpGet`
 * REJECTS any non-200, but this protocol is built on reading exactly those: 422
 * is the compare-and-swap signal and 404 is "lock is free". Teaching a
 * spec-fetching helper about auth headers, request bodies and status
 * passthrough would turn it into a general REST client for one caller in an
 * unrelated domain. `fetch` was ruled out when the repo had no `engines` field and
 * ESLint's Node plugin fell back to Node >=16, where it and `AbortSignal.timeout`
 * were still flagged experimental. `engines` now requires Node 22, so that reason
 * no longer holds.
 *
 * `token` is optional. jellyrock/jellyrock is public and both endpoints the lock
 * reads (`git/ref`, `git/commits`) answer unauthenticated, which is what lets
 * `device-unit-tests.yml` run the check WITHOUT being handed a credential it
 * would then expose to fork code. Writes still need one, so a tokenless caller
 * is read-only by construction.
 */
function api(pathname, opts = {}, operation, lockKey) {
  if (operation && lockTraceEnabled()) {
    return traceLockRequest(transport, pathname, opts, { operation, lockKey });
  }
  return transport(pathname, opts);
}

/**
 * The real transport. Swappable via `_internals.setTransport` so the unit tests
 * can drive the PROTOCOL (who wins a CAS, who yields to whom) without touching
 * the network, and, more importantly, so a stubbed test can never silently fall
 * through to real GitHub and start creating refs.
 */
function httpsTransport(
  pathname,
  { method = 'GET', body, token, timeoutMs = REQUEST_TIMEOUT_MS, signal } = {},
) {
  const payload = body ? JSON.stringify(body) : null;
  return new Promise((resolve, reject) => {
    const req = https.request(
      `${API}${pathname}`,
      {
        method,
        signal,
        // The global agent puts a 5 s socket timeout on every request, which
        // would cut a slow call off before the limit below applies.
        agent: false,
        headers: {
          accept: 'application/vnd.github+json',
          'user-agent': 'jellyrock-device-lock',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          'x-github-api-version': '2022-11-28',
          ...(payload ? { 'content-type': 'application/json' } : {}),
        },
      },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => {
          data += c;
        });
        res.on('end', () => {
          let json;
          try {
            json = data ? JSON.parse(data) : null;
          } catch {
            json = null; // 204s and error pages are both legitimately non-JSON
          }
          resolve({
            status: res.statusCode,
            json,
            requestId: res.headers['x-github-request-id'],
          });
        });
      },
    );
    req.on('error', (err) => reject(new Error(`${err.code || 'ERR'}: ${pathname}`)));
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`timeout calling ${pathname}`)));
    if (payload) req.write(payload);
    req.end();
  });
}

let transport = httpsTransport;

/**
 * Identity written into the commit message, so a contender can be named to a human.
 *
 * No hostname, on purpose. This ref and the commit it points at live in a
 * PUBLIC repo (`git ls-remote` and `GET /git/commits/{sha}` both answer
 * unauthenticated), so every field here is world-readable for as long as the
 * lock is held. `where` plus a pid already separates the only cases a human
 * needs to tell apart (a second terminal on this machine vs. CI); a machine name
 * identifies the PERSON, not the run, and buys nothing for that.
 */
function selfDescription(what) {
  const meta = {
    pid: process.pid,
    what,
    where: isCI() ? 'ci' : 'local',
    startedAt: new Date().toISOString(),
  };
  if (isCI() && process.env.GITHUB_RUN_ID) {
    const server = process.env.GITHUB_SERVER_URL || 'https://github.com';
    meta.runUrl = `${server}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;
  }
  return meta;
}

/** Human-readable one-liner for a holder record. */
export function describeHolder(holder) {
  if (!holder) return 'unknown';
  const age = holder.startedAt
    ? `${Math.round((Date.now() - Date.parse(holder.startedAt)) / 60000)}min ago`
    : 'unknown time';
  const who =
    holder.where === 'ci'
      ? 'CI'
      : holder.where === 'local'
        ? `local, pid ${holder.pid ?? '?'}`
        : 'unidentified';
  const url = holder.runUrl ? ` — ${holder.runUrl}` : '';
  return `${holder.what || 'a device run'} (${who}), started ${age}${url}`;
}

/**
 * Read the current holder, or null when free.
 *
 * A read can be stale (see the header), so this is for REPORTING and for judging
 * expiry, never for deciding that the lock is free or what to write. `recordSha` is the
 * sha the ref pointed at when read. `legacy` marks a record from a checkout that wrote
 * tag objects: it names its holder but has no lease clock, so it never expires here.
 * An unresolved repo throws, since null means free and nothing was read.
 */
export async function readDeviceLock({ deviceHost = process.env.ROKU_IP } = {}) {
  const token = await getToken();
  const repo = await getRepo();
  if (!repo) throw new Error('cannot resolve the repo');
  const key = await resolveDeviceKey(deviceHost);
  const ref = `device-lock/${key}`;
  const got = await api(`/repos/${repo}/git/ref/${ref}`, { token }, 'lookup', key);
  if (got.status !== 200 || !got.json?.object?.sha) return null;
  const recordSha = got.json.object.sha;
  const legacy = got.json.object.type !== 'commit';
  // The REF existing is the authority; the record only NAMES the holder. A failed
  // fetch therefore means "someone holds it, we cannot say who", never "the
  // device is free". An earlier revision returned null here, which let CI (whose
  // only signal is this read) conclude free on a transient 5xx while a local run
  // held the lock. That is the module's own rule (never infer free from a read)
  // being broken by its own helper.
  const record = await api(`/repos/${repo}/git/${legacy ? 'tags' : 'commits'}/${recordSha}`, {
    token,
  });
  if (record.status !== 200) return { holder: null, acquiredAt: null, recordSha, legacy };
  let holder;
  try {
    holder = JSON.parse(record.json.message);
  } catch {
    holder = { what: 'unparseable lock record' };
  }
  const acquiredAt = legacy ? null : (record.json?.committer?.date ?? null);
  return { holder, acquiredAt, recordSha, legacy };
}

/** Create the commit that carries holder metadata, and return its sha. */
async function createHolderRecord(repo, token, holder) {
  const who = {
    name: 'jellyrock-device-lock',
    email: 'device-lock@jellyrock.invalid',
    date: new Date().toISOString(),
  };
  const commit = await api(`/repos/${repo}/git/commits`, {
    method: 'POST',
    token,
    body: {
      message: JSON.stringify(holder),
      tree: EMPTY_TREE,
      parents: [],
      author: who,
      committer: who,
    },
  });
  if (!commit.json?.sha) throw new Error(`could not create lock record (HTTP ${commit.status})`);
  return commit.json.sha;
}

const UPDATE_REFS =
  'mutation($input: UpdateRefsInput!) { updateRefs(input: $input) { clientMutationId } }';

const repositoryIds = new Map();
/** The repository's GraphQL node id, which `updateRefs` needs. Null when the lookup fails. */
async function getRepositoryId(repo, token) {
  if (repositoryIds.has(repo)) return repositoryIds.get(repo);
  const got = await api(`/repos/${repo}`, { token });
  const id = got.status === 200 ? (got.json?.node_id ?? null) : null;
  if (id) repositoryIds.set(repo, id);
  return id;
}

/**
 * One conditional ref update: 'ok', 'refused' or 'unknown'.
 *
 * GraphQL `updateRefs` with `beforeOid` moves or deletes the ref only while it still
 * points at `beforeSha`. A wrong or absent ref answers HTTP 200 with `data.updateRefs`
 * null and an untyped error, so success is exactly: HTTP 200, `data.updateRefs` non-null,
 * no `errors`. 'unknown' is an answer that may still have been applied (a thrown request
 * or a 5xx). Never throws.
 */
async function tryUpdateRef(repo, token, ref, beforeSha, afterSha, opts = {}) {
  const { operation, key, timeoutMs, signal } = opts;
  try {
    const repositoryId = await getRepositoryId(repo, token);
    if (!repositoryId) return 'refused';
    const res = await api(
      '/graphql',
      {
        method: 'POST',
        token,
        timeoutMs,
        signal,
        body: {
          query: UPDATE_REFS,
          variables: {
            input: {
              repositoryId,
              refUpdates: [
                { name: `refs/${ref}`, beforeOid: beforeSha, afterOid: afterSha, force: true },
              ],
            },
          },
        },
      },
      operation,
      key,
    );
    if (res.status >= 500) return 'unknown';
    return res.status === 200 && res.json?.data?.updateRefs != null && !res.json.errors
      ? 'ok'
      : 'refused';
  } catch {
    return 'unknown';
  }
}

/** Whether the ref moved from `beforeSha` to `afterSha`: true only on a proven success. */
async function updateRefIf(repo, token, ref, beforeSha, afterSha, opts) {
  return (await tryUpdateRef(repo, token, ref, beforeSha, afterSha, opts)) === 'ok';
}

/**
 * Whether a lock's lease has run out: its record date, which every heartbeat re-stamps, is at
 * least `leaseMs` old. A lock whose date cannot be read has not expired, so the rule never infers free.
 */
function leaseExpired(current, leaseMs = DEFAULT_LEASE_MS, now = Date.now()) {
  if (!current?.acquiredAt) return false;
  return now - Date.parse(current.acquiredAt) >= leaseMs;
}

/**
 * Drop an abandoned lock: delete the ref only while it still points at the expired record
 * that was read. A stale read can cause a refused attempt, never the loss of a fresh lock.
 */
async function stealIfExpired(repo, token, ref, current, leaseMs) {
  if (!leaseExpired(current, leaseMs)) return false;
  return updateRefIf(repo, token, ref, current.recordSha, ZERO_OID, {
    operation: 'steal',
    key: ref.slice('device-lock/'.length),
  });
}

/** The refusal's extra line when a local holder's process is not running on this machine, or ''. */
function deadLocalHolderLine(holder, deviceHost) {
  if (isCI() || holder?.where !== 'local') return '';
  if (!Number.isInteger(holder.pid) || isProcessAlive(holder.pid)) return '';
  return `\n        pid ${holder.pid} is not running on this machine. If that run was here, it was killed:\n        free the device with \`ROKU_IP=${deviceHost} npm run device:release\``;
}

/** The extra line for a lock record written by a checkout older than this one. */
function legacyHolderLine(deviceHost) {
  return `\n        its lock record comes from a checkout older than this one, so this code never takes it over. If that run has stopped, free the device: \`ROKU_IP=${deviceHost} npm run device:release\``;
}

const minutesAgo = (iso, now) => `${Math.round((now - Date.parse(iso)) / 60000)}min ago`;

/** The lock's state word, which `lockStateLine()` starts with: `free`, `held` or `expired`. */
export function lockState(current, now = Date.now()) {
  if (!current) return 'free';
  return leaseExpired(current, DEFAULT_LEASE_MS, now) ? 'expired' : 'held';
}

/**
 * `device:status`'s lock line. Its first word is the state a waiter matches: `free`, `held` or
 * `expired`. An expired lease is one the next run takes, by `leaseExpired()`, as the steal does.
 */
function lockStateLine(current, deviceHost, now = Date.now()) {
  const state = lockState(current, now);
  if (state === 'free') return 'free';
  const who = describeHolder(current.holder);
  if (state === 'expired') {
    return `expired lease of ${who}, last renewed ${minutesAgo(current.acquiredAt, now)}: the next run takes it`;
  }
  const renewed = current.acquiredAt ? `, renewed ${minutesAgo(current.acquiredAt, now)}` : '';
  return (
    `held by ${who}${renewed}` +
    deadLocalHolderLine(current.holder, deviceHost) +
    (current.legacy ? legacyHolderLine(deviceHost) : '')
  );
}

/**
 * One device's lock, for `device:check`: `state` is `free`, `held`, `expired` or `unknown`, and `line`
 * is what to print. `unknown` is a device a local run refuses, as `acquireDeviceLock()` does. Never rejects.
 */
export async function lockReport(deviceHost) {
  const { reason } = await lockPrecondition();
  if (reason) return { state: 'unknown', line: `unknown: ${reason}, so a run here refuses` };
  let current;
  try {
    current = await readDeviceLock({ deviceHost });
  } catch (e) {
    return {
      state: 'unknown',
      line: `unknown: could not read the device lock (${e.message}), so a run here refuses`,
    };
  }
  return { state: lockState(current), line: lockStateLine(current, deviceHost) };
}

/**
 * Whether a run on this machine can take the device lock at all: the repo the lock lives in, and a
 * token to write it. No token means read-only: the DESIGNED state in CI (which runs under
 * `contents: read`), a refusal locally, since an observer can see an existing lock but cannot
 * publish its own. `acquireDeviceLock()` refuses with `reason`, and `device:check` reports it, so
 * the two never disagree.
 */
export async function lockPrecondition() {
  const token = await getToken();
  const repo = await getRepo();
  if (!repo) return { token, repo, reason: 'cannot resolve the repo' };
  if (!token && !isCI()) return { token, repo, reason: 'no GitHub token (run `gh auth login`)' };
  return { token, repo, reason: null };
}

/**
 * Take the device lock.
 *
 * Resolves to a handle whose `held` says whether exclusivity was actually
 * obtained and whose `degraded` says whether the check could even run. Callers
 * must call `release()` (including on interrupt) and should stamp `meta` into
 * their run record.
 *
 * There is NO wait budget: a contended run fails immediately and names the
 * holder. A human at a keyboard wants the answer now, and the previous CI
 * queueing path existed only to serve the Actions-API CI-yield check that this
 * module no longer performs (see the header).
 *
 * Throws when exclusivity could not be had: a live contender, a local run with
 * no working lock, or `RTA_REQUIRE_LOCK=1` with no working lock.
 *
 * Under a `device:hold` (`JELLYROCK_DEVICE_LOCK_HOLD` names its record) a run for the
 * held device resolves to an `inherited` handle that takes and frees nothing.
 */
export async function acquireDeviceLock({
  what = 'device run',
  deviceHost = process.env.ROKU_IP,
  requireLock = process.env.RTA_REQUIRE_LOCK === '1',
  leaseMs = DEFAULT_LEASE_MS,
} = {}) {
  // Explicit human override. RTA_REQUIRE_LOCK still wins, so setting both is a
  // loud contradiction rather than a silent bypass.
  if (process.env.RTA_SKIP_LOCK === '1') {
    return degraded('RTA_SKIP_LOCK=1 was set explicitly', requireLock, what);
  }

  const inherited = await inheritedLock({ what, deviceHost });
  if (inherited) return inherited;

  const { token, repo, reason } = await lockPrecondition();

  // Outside CI, a run without the lock refuses: checkouts share devices, and an unlocked run deploys over whoever holds one. CI is alone on its device, so there it runs, recorded as degraded.
  const unavailable = (reason) => {
    if (!requireLock && !isCI()) {
      throw new Error(
        `Could not take the device lock for ${deviceHost}: ${reason}.\n` +
          '        Fix that and run again, or run without the lock at your own risk: RTA_SKIP_LOCK=1',
      );
    }
    return degraded(reason, requireLock, what);
  };

  if (reason) return unavailable(reason);

  let key;
  try {
    key = await resolveDeviceKey(deviceHost);
  } catch (e) {
    // Cannot identify the device => cannot agree on a key with the other party.
    // Claiming a lock under a key nobody else computes is worse than no lock,
    // because it reads as protected.
    return unavailable(`could not identify the device at ${deviceHost} (${e.message})`);
  }
  const ref = `device-lock/${key}`;
  const holder = selfDescription(what);

  for (;;) {
    // Three outcomes, kept distinct on purpose. `conflict` is AUTHORITATIVE:
    // measured on 2026-08-10, a read of an aged ref comes back stale ~8% of the
    // time (2/24), so a 422 followed by a read that says "free" means the READ is
    // wrong, never that the lock is free. Collapsing these into one boolean is
    // exactly how a contended run would slip through as an unflagged green.
    let tookRef = false;
    let conflict = false;
    let cannotWrite = !token; // tokenless == observer; don't even try to write
    let createdSha;
    let legacyLock = false;
    try {
      if (cannotWrite) throw new SkipWrite();
      createdSha = await createHolderRecord(repo, token, holder);
      const created = await api(
        `/repos/${repo}/git/refs`,
        { method: 'POST', token, body: { ref: `refs/${ref}`, sha: createdSha } },
        'create',
        key,
      );
      if (created.status === 201) tookRef = true;
      else if (created.status === 422) conflict = true;
      else if (created.status === 403 || created.status === 404) cannotWrite = true;
      else throw new Error(`HTTP ${created.status}`);
    } catch (e) {
      // CI runs under `contents: read` by design, so a write failure there is the
      // expected read-only path, not an outage.
      if (e instanceof SkipWrite || isCI()) cannotWrite = true;
      else return unavailable(`could not reach GitHub (${e.message})`);
    }

    let contender = null;
    if (conflict) {
      // A failed read leaves the CAS verdict standing.
      const current = await readDeviceLock({ deviceHost }).catch(() => null);
      if (
        current &&
        !current.legacy &&
        (await stealIfExpired(repo, token, ref, current, leaseMs))
      ) {
        console.warn(
          `[device-lock] stole an expired lease held by ${describeHolder(current.holder)}`,
        );
        continue; // retry the CAS now that the ref is gone
      }
      // The read only DECORATES the contender with a name. If it came back empty
      // (stale replica) we still know someone holds the lock, because the CAS
      // said so.
      contender = current?.holder ?? { what: 'another device run' };
      legacyLock = current?.legacy === true;
    } else if (cannotWrite) {
      let current;
      try {
        current = await readDeviceLock({ deviceHost });
      } catch (e) {
        return unavailable(`could not read the device lock (${e.message})`);
      }
      if (current) {
        contender = current.holder ?? { what: 'a device run' };
        legacyLock = current.legacy === true;
      }
    }

    if (contender) {
      throw new Error(
        `The Roku at ${deviceHost} is in use by ${describeHolder(contender)}.` +
          deadLocalHolderLine(contender, deviceHost) +
          (legacyLock ? legacyHolderLine(deviceHost) : '') +
          `\n        Wait for it, or run \`ROKU_IP=${deviceHost} npm run device:status\` for detail.\n` +
          `        Another Roku on the LAN is free game: ROKU_IP=<other-ip> npm run <script>` +
          (isCI() ? '' : '\n        Override (at your own risk): RTA_SKIP_LOCK=1'),
      );
    }

    // `observer` is an honest label, not a failure: a tokenless caller holds no
    // ref but HAS confirmed no other holder.
    const mode = tookRef ? 'publisher' : 'observer';
    // Started here rather than on demand: an unbounded hold (watch mode, a long
    // capture matrix) must renew or the lease expires under a live run.
    const refresh = tookRef ? startRefresh(repo, token, ref, holder, createdSha) : null;
    const stopRefresh = refresh?.stop ?? (() => {});
    return {
      held: tookRef,
      mode,
      degraded: false,
      meta: { locked: tookRef, mode, degraded: false, holder, deviceKey: key },
      release: async () => {
        stopRefresh();
        // Drain a sent update before deleting the ref a successor can take.
        const pendingUpdate = refresh?.pendingUpdate;
        if (pendingUpdate) await pendingUpdate.catch(() => {});
        if (!tookRef) return true;
        return releaseRecord(repo, token, ref, deviceHost, refresh.candidates);
      },
      stopRefresh,
    };
  }
}

/**
 * The handle for a run inside a `device:hold`, or null when it has to take its own lock.
 *
 * `held` is false so no caller's restore hand-off frees the parent's lock.
 */
async function inheritedLock({ what, deviceHost }) {
  const file = process.env[HOLD_ENV];
  if (!file) return null;
  let record;
  try {
    record = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new Error(
      `${HOLD_ENV} names ${file}, but that hold record is gone: the device:hold that started this command has ended.\n` +
        `        Run the command again under npm run device:hold, or unset ${HOLD_ENV}.`,
    );
  }
  if (!Number.isInteger(record.pid) || !isProcessAlive(record.pid)) {
    throw new Error(
      `${HOLD_ENV} names a device:hold (pid ${record.pid}, ${record.what}) that is no longer running.\n` +
        `        Run the command again under npm run device:hold, or unset ${HOLD_ENV}.`,
    );
  }
  let key;
  try {
    key = await resolveDeviceKey(deviceHost);
  } catch {
    return null; // the normal path refuses with its own reason
  }
  if (key !== record.deviceKey) return null; // another device: lock it on its own
  console.log(
    `[device-lock] using the device lock held by ${describeHolder({ pid: record.pid, what: record.what, where: 'local', startedAt: record.startedAt })}`,
  );
  return {
    held: false,
    mode: 'inherited',
    degraded: false,
    meta: {
      locked: true,
      mode: 'inherited',
      degraded: false,
      holder: selfDescription(what),
      heldBy: { pid: record.pid, what: record.what, startedAt: record.startedAt },
      deviceKey: key,
    },
    release: async () => true,
    stopRefresh: () => {},
  };
}

function degraded(reason, requireLock, what) {
  if (requireLock) {
    throw new Error(`Device lock required but unavailable: ${reason}`);
  }
  console.warn(
    `[device-lock] ⚠️  running UNLOCKED — ${reason}.\n` +
      '[device-lock]    Another host could drive the device mid-run; treat this result as unverified.',
  );
  return {
    held: false,
    mode: 'degraded', // same shape as the success path: `lock.mode` is never undefined
    degraded: true,
    meta: {
      locked: false,
      mode: 'degraded',
      degraded: true,
      reason,
      holder: selfDescription(what),
    },
    release: async () => {},
    stopRefresh: () => {},
  };
}

const RELEASE_TRIES = 3;
const RELEASE_RETRY_MS = 250;
// Each release try's time limit, shorter than REQUEST_TIMEOUT_MS because the
// release runs on the way out, often from a Ctrl-C handler that waits for it.
// Three tries then hold the exit for about 25 s at most, not a minute. A chosen
// limit, not a measured one, with headroom over the slowest GitHub call that
// still succeeded (5.1 s, 2026-11-20). If all three run out, the lease expires
// on its own and `device:release` frees it at once.
const RELEASE_TRY_MS = 8_000;

/**
 * The operator's release (`device:release`): an unconditional DELETE, the escape hatch that
 * frees a lock of any record kind. A run's own release is `releaseRecord()`.
 */
async function releaseRef(repo, token, ref) {
  const key = ref.slice('device-lock/'.length);
  for (let attempt = 1; attempt <= RELEASE_TRIES; attempt++) {
    try {
      const { status } = await api(
        `/repos/${repo}/git/refs/${ref}`,
        { method: 'DELETE', token, timeoutMs: RELEASE_TRY_MS },
        'release',
        key,
      );
      // 404 and 422 both mean the ref is already gone.
      if ((status >= 200 && status < 300) || status === 404 || status === 422) return true;
    } catch {
      // Counts as a failed try.
    }
    if (attempt < RELEASE_TRIES) await new Promise((r) => setTimeout(r, RELEASE_RETRY_MS));
  }
  // A leaked lease expires on its own once the heartbeat stops, so a failed
  // release is not fatal.
  console.warn('[device-lock] could not release the lock; the lease will expire on its own');
  return false;
}

/**
 * Up to `RELEASE_TRIES` conditional deletes, `RELEASE_RETRY_MS` apart, cycling through
 * `candidates` (the shas the ref may point at, newest first). True at the first success.
 */
async function deleteRefConditionally(repo, token, ref, candidates) {
  const key = ref.slice('device-lock/'.length);
  for (let attempt = 1; attempt <= RELEASE_TRIES; attempt++) {
    const sha = candidates[(attempt - 1) % candidates.length];
    if (
      await updateRefIf(repo, token, ref, sha, ZERO_OID, {
        operation: 'release',
        key,
        timeoutMs: RELEASE_TRY_MS,
      })
    ) {
      return true;
    }
    if (attempt < RELEASE_TRIES) await new Promise((r) => setTimeout(r, RELEASE_RETRY_MS));
  }
  return false;
}

/**
 * A run frees its own lock: a conditional delete of the record it wrote, with no read first.
 * `candidates` are the shas the ref may point at, newest first, and the tries cycle through
 * them. When every try fails, one read only words the outcome: a lock that is still this
 * run's is warned about; anything else is not this run's lock, so there is nothing to free.
 * Resolves true once the lock is not this run's, false when it was left to its lease.
 */
async function releaseRecord(repo, token, ref, deviceHost, candidates) {
  if (await deleteRefConditionally(repo, token, ref, candidates)) return true;
  const current = await readDeviceLock({ deviceHost }).catch(() => null);
  if (current && candidates.includes(current.recordSha)) {
    // A leaked lease expires on its own once the heartbeat stops, so a failed
    // release is not fatal.
    console.warn('[device-lock] could not release the lock; the lease will expire on its own');
    return false;
  }
  return true;
}

/**
 * Parses `release`'s holder flags: both, neither (null) or an `{ error }`.
 *
 * @param {string[]} argv
 * @returns {{ pid: number, startedAt: string } | { error: string } | null}
 */
function holderFlags(argv) {
  const value = (name) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const pid = value('holder-pid');
  const startedAt = value('holder-started');
  if (pid === undefined && startedAt === undefined) return null;
  if (pid === undefined || startedAt === undefined) {
    return {
      error: 'release: pass both --holder-pid=<pid> and --holder-started=<iso>, or neither.',
    };
  }
  if (!/^[1-9]\d*$/.test(pid) || !startedAt) {
    return { error: 'release: --holder-pid must be a process id and --holder-started a time.' };
  }
  return { pid: Number(pid), startedAt };
}

/**
 * Whether `release --holder-pid --holder-started` may delete the lock it read.
 *
 * Only a holder record that names the same `pid` and `startedAt` is that run's lock. A
 * lock whose holder can't be read is kept, and so is a record from an older checkout:
 * the module never infers in the deleting direction. The delete that follows is
 * conditional on the record that was read, so a holder that changes in between is kept.
 *
 * @param {{ holder: object | null } | null | undefined} current `readDeviceLock()`'s answer,
 *   `undefined` when the read threw.
 * @param {{ pid: number, startedAt: string }} expected
 * @returns {{ remove: boolean, code: 0 | 1, message: string }}
 */
function holderRelease(current, expected) {
  if (current === null) return { remove: false, code: 0, message: 'already free' };
  const holder = current?.holder;
  if (!holder || holder.pid === undefined || !holder.startedAt) {
    return {
      remove: false,
      code: 1,
      message:
        `could not tell who holds the lock, so it was left. Its lease expires within ${DEFAULT_LEASE_MS / 60_000} minutes;\n` +
        '  to free it now: npm run device:release',
    };
  }
  if (
    !current.legacy &&
    Number(holder.pid) === expected.pid &&
    holder.startedAt === expected.startedAt
  ) {
    return { remove: true, code: 0, message: 'released' };
  }
  return {
    remove: false,
    code: 0,
    message: `left the lock: it is held by ${describeHolder(holder)}, not by pid ${expected.pid}`,
  };
}

/**
 * Frees the lock only while the given holder still holds it. Resolves to `holderRelease()`'s
 * verdict, after the conditional delete when it removes; a removing verdict also carries
 * `deleted`, whether that delete went through. A read that finds no lock is read once more
 * after `HELPER_REREAD_MS`, since a read of a live ref can come back 404.
 */
async function releaseHeldBy({ deviceHost, pid, startedAt }) {
  let current = await readDeviceLock({ deviceHost }).catch(() => undefined);
  if (current === null) {
    await new Promise((r) => setTimeout(r, HELPER_REREAD_MS));
    current = await readDeviceLock({ deviceHost }).catch(() => undefined);
  }
  const verdict = holderRelease(current, { pid, startedAt });
  if (verdict.remove) {
    const token = await getToken();
    const repo = await getRepo();
    const ref = `device-lock/${await resolveDeviceKey(deviceHost)}`;
    const deleted = await deleteRefConditionally(repo, token, ref, [current.recordSha]);
    return { ...verdict, deleted };
  }
  return verdict;
}

/**
 * Keep a lease alive by moving the ref to a fresh record, which re-stamps the lease clock.
 * Runs for every publisher, not only watch mode. This is what makes DEFAULT_LEASE_MS a lease
 * timeout rather than a cap on run length. The move is conditional, so it never overwrites a
 * lock another run took.
 *
 * `candidates` are the shas the ref may point at, newest first, at most two: the record last
 * moved to, plus the one before it when that move's outcome is unknown (a lost response may
 * have applied it). `unref()` so the timer never keeps the process up.
 */
function startRefresh(repo, token, ref, holder, createdSha) {
  const key = ref.slice('device-lock/'.length);
  let stopped = false;
  let refreshing = false;
  let pendingUpdate;
  let candidates = [createdSha];
  const move = async (newSha) => {
    const tried = candidates;
    let firstUnknown = false;
    for (const [i, before] of tried.entries()) {
      const outcome = await tryUpdateRef(repo, token, ref, before, newSha, {
        operation: 'refresh',
        key,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (outcome === 'ok') {
        candidates = [newSha];
        return;
      }
      if (i === 0 && outcome === 'unknown') firstUnknown = true;
    }
    if (firstUnknown) candidates = [newSha, tried[0]];
  };
  const timer = setInterval(async () => {
    if (stopped || refreshing) return;
    refreshing = true;
    try {
      const newSha = await createHolderRecord(repo, token, holder);
      if (stopped) return;
      pendingUpdate = move(newSha);
      await pendingUpdate;
    } catch {
      // Best effort; the next acquire's staleness check is the backstop.
    } finally {
      pendingUpdate = undefined;
      refreshing = false;
    }
  }, REFRESH_MS);
  timer.unref?.();
  return {
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
    get pendingUpdate() {
      return pendingUpdate;
    },
    get candidates() {
      return [...candidates];
    },
  };
}

/**
 * Stamp lock provenance onto the run record.
 *
 * The point is that a degraded or unlocked run stays identifiable AFTER the fact
 * (from CI, from an agent, from a later triage) instead of living only in a
 * scrollback line nobody reads. Phase 4's measurement provenance extends this
 * same record rather than inventing a second one.
 *
 * `dir` is REQUIRED, and that guards something rather than being a tidiness knob: this is
 * a full OVERWRITE, so while every entry point shared one path, any device run
 * destroyed the previous one's record. Harmless while the file held only lock
 * provenance; not once it carries folded failure records. A default here would be
 * an alias onto one known run kind: exactly the clobber the per-kind split
 * removes, reintroduced silently for whichever caller forgot. The run-kind mapping
 * lives with those records in `scripts/run-record.js` (`runDir`); this module knows
 * about locks, not about run kinds.
 *
 * A missing `dir` is a programming error, not a runtime condition, so it throws
 * rather than joining the "never fail a run over bookkeeping" contract below:
 * a silent no-op would lose the record it exists to write.
 */
export function writeRunMeta(meta, extra = {}, dir) {
  if (!dir) throw new TypeError('writeRunMeta: an explicit run-record directory is required');
  try {
    const file = path.join(dir, 'run-meta.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      `${JSON.stringify({ ...meta, ...extra, writtenAt: new Date().toISOString() }, null, 2)}\n`,
    );
  } catch {
    // Never fail a device run over bookkeeping.
  }
}

// ── F5 debug sessions ────────────────────────────────────────────────────────
//
// VS Code's F5 deploys through the BrightScript extension, not through an npm script,
// so no tool of ours runs for the length of the session to hold the lock. `hold` is
// that process: a background `preLaunchTask` starts it, and the `postDebugTask` stops
// it with `release-hold` (see `.vscode/tasks.json`). VS Code runs the postDebugTask
// whenever the debug adapter ends: on Stop, when the app exits, and when the adapter
// crashes.
//
// VS Code does not see a background task's exit code: it waits for the task's
// problem matcher to go idle, and in a `dependsOn` chain it then counts the step as
// exit code 0, refusal included (1.142.0, `_createInactiveDependencyPromise`). A
// chain that exits 0 starts the debugger without reading Problems
// (`runTaskAndCheckErrors`), so a Problems entry alone let F5 deploy over a busy
// device. What stops F5 is `confirm-hold`, a plain task between `hold` and the build:
// it exits 1 unless a live hold of this checkout covers the device.
//
// `hold` still prints a ready line in every mode, degraded included, since the
// matcher's end pattern is what VS Code waits on before the next step; and the
// refusal is still ONE `<file>: error: <message>` line, which puts the reason in
// Problems.

/**
 * Take the lock for a debug session and record the holder for `releaseHolds`.
 *
 * Throws, like `acquireDeviceLock`, when the device is busy. An empty host runs
 * degraded, with no network call: F5 deploys to `brightscript.debug.host`, and a
 * contributor who leaves it unset types the address at F5's prompt instead, so
 * there is no device to lock. Refusing would stop F5 for that documented setup;
 * `RTA_REQUIRE_LOCK=1` still makes it a refusal, as everywhere else.
 */
export async function holdDeviceLock({
  deviceHost,
  what,
  dir = '.device-runs',
  recordPrefix = 'hold',
}) {
  const lock = deviceHost
    ? await acquireDeviceLock({ what, deviceHost })
    : degraded(
        'no device to lock: set `brightscript.debug.host` in your VS Code user settings so F5 can take it',
        process.env.RTA_REQUIRE_LOCK === '1',
        what,
      );
  const file = path.resolve(dir, `${recordPrefix}-${process.pid}.json`);
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      file,
      `${JSON.stringify({ pid: process.pid, host: deviceHost || null, what, startedAt: new Date().toISOString(), deviceKey: lock.meta?.deviceKey ?? null, mode: lock.mode })}\n`,
    );
  } catch (e) {
    await lock.release();
    throw e;
  }
  return {
    lock,
    file,
    readyLine: `[device-lock] ready: ${lock.mode} on ${deviceHost || 'no device'} for ${what}`,
    release: async () => {
      await lock.release();
      fs.rmSync(file, { force: true });
    },
  };
}

/** The refusal as the single line `.vscode/tasks.json`'s problem matcher reads. */
export function refusalLine(err) {
  const first = String(err?.message ?? err)
    .split('\n')[0]
    .trim();
  return `.vscode/launch.json: error: ${first}`;
}

/**
 * Stop every `hold` process this checkout started, and wait for each to release.
 *
 * A holder that is already gone (killed, or its window closed) has its record
 * removed without a signal. Its GitHub ref, if any, still waits out the lease:
 * this checkout cannot prove the ref is that holder's to delete.
 */
export async function releaseHolds({ dir = '.device-runs', timeoutMs = 10_000 } = {}) {
  let files;
  try {
    files = fs.readdirSync(dir).filter((f) => /^hold-\d+\.json$/.test(f));
  } catch {
    return []; // no `.device-runs/` yet: nothing was ever held here
  }
  const results = [];
  for (const name of files) {
    const file = path.join(dir, name);
    let record = {};
    try {
      record = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      // A truncated record still names its pid in the filename.
    }
    const pid = Number.isInteger(record.pid) ? record.pid : Number(/\d+/.exec(name)[0]);
    const what = record.what ?? null;
    if (!isProcessAlive(pid)) {
      fs.rmSync(file, { force: true });
      results.push({ pid, what, outcome: 'gone' });
      continue;
    }
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // It exited between the check and the signal; the wait below sees that.
    }
    const deadline = Date.now() + timeoutMs;
    while (isProcessAlive(pid) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 100));
    }
    if (isProcessAlive(pid)) {
      results.push({ pid, what, outcome: 'still running' });
      continue;
    }
    fs.rmSync(file, { force: true });
    results.push({ pid, what, outcome: 'stopped' });
  }
  return results;
}

/**
 * The live hold of this checkout that covers `deviceHost`, or null.
 *
 * `holdDeviceLock` writes its record only once it holds the device (or runs
 * degraded, which records a null host for an unset one), so a refused hold leaves
 * nothing to find. A dead holder's record is left for `releaseHolds` to remove.
 */
export function confirmHold({ deviceHost, dir = '.device-runs' }) {
  let files;
  try {
    files = fs.readdirSync(dir).filter((f) => /^hold-\d+\.json$/.test(f));
  } catch {
    return null;
  }
  const want = deviceHost || null;
  for (const name of files) {
    let record;
    try {
      record = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    } catch {
      continue; // a truncated record proves nothing about which device it holds
    }
    if (record.host === want && Number.isInteger(record.pid) && isProcessAlive(record.pid)) {
      return record;
    }
  }
  return null;
}

/**
 * Hold the lock while `command` runs, then release. Resolves to the exit code to use.
 *
 * The child gets `JELLYROCK_DEVICE_LOCK_HOLD` only when this process holds the lock;
 * a degraded or inherited hold leaves the environment alone, so each tool decides
 * for itself or keeps the outer hold's variable. SIGINT is never forwarded: a
 * terminal's Ctrl-C already reaches the whole foreground group, and a second copy
 * reads as the second Ctrl-C that abandons a run's restore.
 */
export async function runUnderHold({
  deviceHost,
  what,
  command,
  args = [],
  dir = '.device-runs',
  spawnFn = spawn,
  pollMs = 500,
  roots,
}) {
  const hold = await holdDeviceLock({ deviceHost, what, dir, recordPrefix: 'run-hold' });
  console.log(hold.readyLine);
  const env = { ...process.env };
  if (hold.lock.held) env[HOLD_ENV] = hold.file;

  // Handlers stay installed until the lock is released: a Ctrl-C during the restore
  // wait (the child is gone, a helper still owns the device) must not kill the wrapper
  // unreleased. SIGTERM and SIGHUP are forwarded while a child runs; the first one
  // after that is only noted, and a second one exits. SIGINT is only waited out.
  const handlers = new Map();
  let child = null;
  let childDone = false;
  for (const signal of ['SIGTERM', 'SIGHUP']) {
    let seen = false;
    const handler = () => {
      if (seen) {
        console.error(
          `[device-lock] second ${signal}: exiting without releasing; the lease frees the device within 15 minutes, or run npm run device:release`,
        );
        process.exit(1);
      }
      seen = true;
      if (child && !childDone) child.kill(signal);
    };
    handlers.set(signal, handler);
    process.on(signal, handler);
  }
  const ignoreInt = () => {}; // the child got the same Ctrl-C from the terminal
  handlers.set('SIGINT', ignoreInt);
  process.on('SIGINT', ignoreInt);

  try {
    const code = await new Promise((resolve) => {
      child = spawnFn(command, args, { stdio: 'inherit', env });
      child.on('error', (err) => {
        childDone = true;
        console.error(`[device-lock] could not start ${command}: ${err.message}`);
        resolve(127);
      });
      child.on('exit', (exitCode, signal) => {
        childDone = true;
        resolve(exitCode ?? 128 + (os.constants.signals[signal] ?? 1));
      });
    });

    if (deviceHost) {
      let owner = liveSnapshotOwner(deviceHost, roots);
      if (owner) {
        console.log(
          `[device-lock] waiting for pid ${owner.pid} to finish restoring ${deviceHost} before releasing the lock`,
        );
        while (owner) {
          await new Promise((r) => setTimeout(r, pollMs));
          owner = liveSnapshotOwner(deviceHost, roots);
        }
      }
    }
    await hold.release();
    console.log(`[device-lock] released ${deviceHost || 'no device'} (${what})`);
    return code;
  } finally {
    for (const [signal, handler] of handlers) process.off(signal, handler);
  }
}

export const _internals = {
  HELPER_REREAD_MS,
  deviceKey,
  resolveDeviceKey,
  /** Test seam: avoids needing a real Roku on the LAN. */
  setDeviceIdLookup: (fn) => {
    idCache.clear();
    deviceIdLookup = fn ?? fetchDeviceId;
  },
  describeHolder,
  leaseExpired,
  lockStateLine,
  lockState,
  DEFAULT_LEASE_MS,
  REQUEST_TIMEOUT_MS,
  RELEASE_TRY_MS,
  /** Test seam: see `httpsTransport`. Pass nothing to restore the real one. */
  setTransport: (fn) => {
    transport = fn ?? httpsTransport;
  },
  /** Test seam: takes the directory so a test never reads the real state root. */
  strandedSnapshotLines,
  recoveryStatusLines,
  liveSnapshotOwner,
  releaseRefusal,
  acceptedResidueLines,
  holderFlags,
  holderRelease,
  releaseHeldBy,
};

/**
 * Report any device left mid-restore, as part of `status`.
 *
 * A registry snapshot in a snapshot root means exactly one thing: a run did not
 * put that device back. The file is the recovery path AND the device's whole
 * registry including a live `authToken`, so it is both the most valuable and the
 * most sensitive thing on disk here. Since it moved out of `out/`, nothing
 * deletes it but a verified restore or `npm run rta:restore`.
 *
 * It had no operator-facing surface at all, which is how it got destroyed: during
 * review of this branch a stranded snapshot for `.177` was wiped by an `rm -rf`
 * aimed at the ledger beside it, and recovery meant hand-writing registry keys back
 * over ODC. Nothing would have told you it was there. This line does.
 *
 * Read by GLOB rather than by composing the path from `ROKU_IP`, and that is
 * not a shortcut: the case that bites is a snapshot for a device you are not
 * currently pointed at (stranded by `npm run demo` on `.177`, then `ROKU_IP=.178`),
 * which a host-specific check would report as clean. Each file names its own host,
 * so the glob answers for every device with no second copy of the naming convention:
 * `tests/rta/lib/registry.js` owns that, and importing it here would drag the
 * whole `roku-test-automation` client into a module that only knows about locks.
 *
 * ## A snapshot is not evidence of a STRANDED run on its own
 *
 * This reported every snapshot as mid-restore, and the file is present for the
 * WHOLE of a healthy run (`rta-run.js` writes it right after the deploy and clears
 * it after the suite), so a live `test:rta` (~21 min on 2026-09-09) was reported as "left
 * mid-restore" and handed `rta:restore`, which would have restored the registry
 * out from under it and relaunched the channel mid-suite. The advice was the exact
 * inverse of the right move, and `status` held the facts to know better.
 *
 * `ownerPid` is what separates them; see `writeSnapshotFile`. The device lock is
 * not the signal to use even though it is right here: a degraded run (no token)
 * holds no lock while very much running, and a stale lease outlives a run that
 * finished cleanly. Both wrong, in both directions.
 *
 * The in-progress case is still REPORTED, never suppressed. An operator asking
 * about a device wants to know a run owns it, and the auth token in that file is
 * on disk either way. Only the recommended action changes.
 */
function snapshotEntries(dir, strict = false) {
  try {
    return fs
      .readdirSync(dir)
      .map((f) => ({ file: f, host: /^registry-(.+)\.json$/.exec(f)?.[1] }))
      .filter((e) => e.host);
  } catch (error) {
    if (strict && error.code !== 'ENOENT') throw error;
    return [];
  }
}

/**
 * The live process that owns this device's registry snapshot, or null.
 *
 * A snapshot whose `ownerPid` is alive means a run, or the restore helper of a
 * stopped run, is still using the device. An unreadable or absent snapshot is null.
 */
function liveSnapshotOwner(host, roots = snapshotRoots()) {
  for (const dir of roots) {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(path.join(dir, `registry-${host}.json`), 'utf8'));
    } catch {
      continue;
    }
    if (isProcessAlive(parsed.ownerPid)) {
      return { pid: parsed.ownerPid, takenAt: parsed.takenAt ?? null };
    }
  }
  return null;
}

/**
 * The message `release` prints instead of freeing the lock, or null when it may go ahead.
 *
 * It refuses while a live process owns the snapshot, because freeing the lock under
 * that owner lets the next run deploy mid-restore. `force` overrides.
 */
function releaseRefusal(host, { force = false, roots } = {}) {
  if (force || !host) return null;
  const owner = liveSnapshotOwner(host, roots);
  if (!owner) return null;
  return (
    `Refusing to release the lock on ${host}: pid ${owner.pid} still owns its registry snapshot` +
    `${owner.takenAt ? ` (taken ${owner.takenAt})` : ''}.\n` +
    '  It is a run, or the restore helper of a stopped run, and it frees the lock itself when done.\n' +
    '  Releasing now lets the next run deploy under its restore. Check: npm run device:status\n' +
    '  If that pid is not a device run: npm run device:release -- --force'
  );
}

function recoveryStatusLines() {
  const roots = snapshotRoots();
  const entriesByRoot = roots.map((root) => snapshotEntries(root, true));
  const hosts = entriesByRoot.flatMap((entries) => entries.map(({ host }) => host));
  const duplicates = new Set(hosts.filter((host, i) => hosts.indexOf(host) !== i));
  return [
    ...[...duplicates].map(
      () => 'Multiple registry snapshots exist for a device. Recovery requires operator review.',
    ),
    ...roots.flatMap((dir, i) =>
      strandedSnapshotLines(
        dir,
        entriesByRoot[i].filter(({ host }) => !duplicates.has(host)),
      ),
    ),
  ];
}

function strandedSnapshotLines(dir = deviceStateRoot(), entries = snapshotEntries(dir)) {
  const out = [];
  for (const { file, host: hostFromName } of entries) {
    // The FILENAME is the fallback, not a placeholder. A truncated snapshot (what
    // a killed write leaves) is exactly when an operator needs the recovery
    // command, and a placeholder there produced `ROKU_IP=an unknown device npm run
    // rta:restore`, which the shell parses as `ROKU_IP=an` and then tries to run
    // `unknown`. The host is in the name either way, so the contents only ever add
    // the timestamp.
    let host = hostFromName;
    let takenAt = null;
    let ownerPid = null;
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      host = parsed.host || host;
      takenAt = parsed.takenAt || null;
      ownerPid = parsed.ownerPid ?? null;
    } catch {
      // A truncated or unreadable snapshot is still a stranded one: say so with
      // what we have rather than staying silent about the file that is sitting
      // there. It also has no readable `ownerPid`, which is correct: a killed
      // write is exactly the case where the run is gone.
    }
    const when = takenAt ? ` (snapshot taken ${takenAt})` : '';
    if (isProcessAlive(ownerPid)) {
      out.push(
        `▶️  ${host} has a run IN PROGRESS (pid ${ownerPid}` +
          `${takenAt ? `, snapshot taken ${takenAt}` : ''}) — this snapshot is that ` +
          "run's safety net, not a stranded one.\n" +
          `    Do NOT restore: it would put the registry back underneath the live run. The ` +
          `run clears the file itself when it finishes.`,
      );
      continue;
    }
    out.push(
      `⚠️  ${host} was left mid-restore${when} — ` +
        'its registry is NOT as you found it, and the snapshot holds an auth token.\n' +
        `    Recover: ROKU_IP=${host} npm run rta:restore`,
    );
  }
  return out;
}

/**
 * Report any device carrying differences an operator ACCEPTED, as part of `status`.
 *
 * `npm run rta:restore -- --accept` exists because a residual the restore loop cannot
 * converge would otherwise wedge every later run. It clears the snapshot so the next
 * run is not blocked. The cost of clearing it is that the device is left not-as-found
 * with nothing on disk saying so, and the next run's snapshot then adopts that state
 * as the user's own baseline. `tests/rta/lib/registry.js` writes `accepted-<host>.json`
 * to close that, and this is the line that surfaces it.
 *
 * Unlike a stranded snapshot this file is SAFE to delete (it is redacted evidence,
 * not the recovery path), and deleting it is how an operator acknowledges the device.
 * Nothing clears it automatically, because no later restore can prove the original
 * value came back; it is gone.
 *
 * Globbed on a distinct prefix rather than a `registry-*.accepted.json` suffix, which
 * `strandedSnapshotLines`' greedy `registry-(.+)\.json` would otherwise claim as a
 * stranded snapshot for a device named `<host>.accepted`.
 */
function acceptedResidueLines(dir = deviceStateRoot()) {
  const out = [];
  let entries;
  try {
    entries = fs
      .readdirSync(dir)
      .map((f) => ({ file: f, host: /^accepted-(.+)\.json$/.exec(f)?.[1] }))
      .filter((e) => e.host);
  } catch {
    return out; // no state root yet: no device run has ever been taken here
  }
  for (const { file, host: hostFromName } of entries) {
    // Same fallback rule as the snapshot report: the filename carries the host, so a
    // truncated record still names the device it belongs to rather than going silent.
    let host = hostFromName;
    let acceptedAt = null;
    let count = null;
    let events = null;
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      host = parsed.host || host;
      if (Array.isArray(parsed.events) && parsed.events.length) {
        // The record APPENDS: every accept on this device is still live damage,
        // because nothing repairs one. Report the total and the most recent.
        events = parsed.events.length;
        count = parsed.events.reduce(
          (n, e) => n + (Array.isArray(e.differences) ? e.differences.length : 0),
          0,
        );
        acceptedAt = parsed.events[parsed.events.length - 1].acceptedAt || null;
      }
    } catch {
      // Unreadable is still accepted-and-unresolved: say so with what we have.
    }
    out.push(
      `⚠️  ${host} has ${count ?? 'some'} accepted difference(s)` +
        `${events > 1 ? ` across ${events} accepts` : ''}` +
        `${acceptedAt ? ` (latest ${acceptedAt})` : ''} — its registry is NOT as it was ` +
        'found, and no run will report this again on its own.\n' +
        `    Review: ${path.join(dir, file)}   Acknowledge: rm ${path.join(dir, file)}`,
    );
  }
  return out;
}

// ── CLI ──────────────────────────────────────────────────────────────────────
if (process.argv[1] && import.meta.url === `file://${path.resolve(process.argv[1])}`) {
  const [cmd] = process.argv.slice(2);
  const host = process.env.ROKU_IP;
  // `.vscode/tasks.json` passes `--host=${config:brightscript.debug.host}` as ONE
  // argument, so an unset setting arrives as `--host=`, an empty host, rather than
  // dropped. Only an absent `--host` falls back to ROKU_IP, for use from a terminal.
  const opt = (name, argv = process.argv) => {
    const joined = argv.find((a) => a.startsWith(`--${name}=`));
    if (joined !== undefined) return joined.slice(name.length + 3);
    const i = argv.indexOf(`--${name}`);
    return i > 0 ? (argv[i + 1] ?? '') : undefined;
  };
  if (cmd === 'status') {
    // An unreachable device or an unresolved repo makes `readDeviceLock` throw (it resolves the
    // key first), which surfaced as a raw Node stack trace. An unreachable device
    // is the most ordinary thing `status` gets asked about, and the least
    // deserving of one. Report it and keep going: the stranded-snapshot and
    // accepted-residue lines below are read from LOCAL disk and are still true, and
    // they are the ones that cost you the next run.
    const cur = await readDeviceLock({ deviceHost: host }).catch((e) => {
      console.log(`lock state unknown for ${host} (${e.message})`);
      return undefined;
    });
    if (cur !== undefined) console.log(lockStateLine(cur, host));
    // Name the device this answer is ABOUT. `status` reads `ROKU_IP`, so on a LAN
    // with three Rokus the line above is otherwise silent about which one it
    // describes. It is also the only way to learn the key by which the run ledger
    // records a device: `runs.jsonl` stores this hash, never an address, so
    // filtering a baseline to one device (see rta-tests.md) needs it. Degrades to
    // a reason rather than throwing: an unreachable device still has a lock state
    // worth printing, and this line is provenance, not the answer.
    try {
      console.log(`device ${host} — ledger key ${await resolveDeviceKey(host)}`);
    } catch (e) {
      console.log(`device ${host} — could not identify over ECP (${e.message})`);
    }
    // After the lock line, not instead of it: "free" and "left dirty" are both true
    // at once, and the second is the one that costs you the next run.
    for (const line of recoveryStatusLines()) console.log(line);
    // And after THAT: an accepted residue is the one state no run will ever
    // re-report, because accepting is what cleared the file a run would have found.
    // Every snapshot root, so a record an older run left in this checkout still shows.
    for (const dir of snapshotRoots()) {
      for (const line of acceptedResidueLines(dir)) console.log(line);
    }
  } else if (cmd === 'release') {
    // `--force` skips only the snapshot-owner refusal; the holder check below is separate.
    const holder = holderFlags(process.argv);
    if (holder?.error) {
      console.error(holder.error);
      process.exit(1);
    }
    const refusal = releaseRefusal(host, { force: process.argv.includes('--force') });
    if (refusal) {
      console.error(refusal);
      process.exit(1);
    }
    if (holder) {
      const verdict = await releaseHeldBy({ deviceHost: host, ...holder });
      (verdict.code ? console.error : console.log)(`[device-lock] ${verdict.message}`);
      process.exit(verdict.code);
    }
    const token = await getToken();
    const repo = await getRepo();
    await releaseRef(repo, token, `device-lock/${await resolveDeviceKey(host)}`);
    console.log('released');
  } else if (cmd === 'confirm-hold') {
    const confirmHost = opt('host') ?? host;
    if (!confirmHold({ deviceHost: confirmHost })) {
      // The `device-lock: hold` terminal and Problems already say why; this line is
      // for anyone reading this task's own terminal.
      console.error(
        `[device-lock] no device lock is held for ${confirmHost || 'no device'}: F5 stops here, before the build`,
      );
      process.exit(1);
    }
  } else if (cmd === 'run') {
    const sep = process.argv.indexOf('--', 3);
    const [command, ...args] = sep > 0 ? process.argv.slice(sep + 1) : [];
    // Flags are read only before the `--`: the command may carry its own `--what`.
    const flags = sep > 0 ? process.argv.slice(0, sep) : process.argv;
    const runHost = opt('host', flags) ?? host;
    const what = opt('what', flags) || 'device campaign';
    if (!command) {
      console.error(
        'usage: npm run device:hold -- [--what <name>] [--host <ip>] -- <command> [args…]',
      );
      process.exit(2);
    }
    try {
      process.exit(await runUnderHold({ deviceHost: runHost, what, command, args }));
    } catch (e) {
      console.error(e.message);
      process.exit(1);
    }
  } else if (cmd === 'hold') {
    const holdHost = opt('host') ?? host;
    const what = opt('what') || 'F5 debug session';
    console.log(`[device-lock] acquiring ${holdHost || 'no device'} for ${what}`);
    let hold;
    try {
      hold = await holdDeviceLock({ deviceHost: holdHost, what });
    } catch (e) {
      console.log(refusalLine(e));
      console.error(e.message);
      process.exit(1);
    }
    console.log(hold.readyLine);
    let stopping = false;
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
      process.on(signal, async () => {
        if (stopping) process.exit(1); // a second signal never traps anyone
        stopping = true;
        console.log(`[device-lock] ${signal}: releasing ${holdHost}`);
        await hold.release().catch(() => {});
        process.exit(0);
      });
    }
    // Keep the process alive for the session: the lease refresh timer is unref()'d.
    setInterval(() => {}, 1 << 30);
  } else if (cmd === 'release-hold') {
    const results = await releaseHolds();
    for (const { pid, what, outcome } of results) {
      console.log(`[device-lock] ${what ?? 'a hold'} (pid ${pid}): ${outcome}`);
    }
    if (results.some((r) => r.outcome === 'still running')) process.exit(1);
  } else {
    console.log(
      'usage: node scripts/device-lock.js status|release|run|hold|confirm-hold|release-hold',
    );
  }
}
