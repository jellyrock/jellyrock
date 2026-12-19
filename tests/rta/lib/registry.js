/**
 * Leave the device exactly as we found it.
 *
 * RTA seeds the REAL `JellyRock` registry (see seed.js for why), so every run
 * mutates state a person is actually using. This module is the safety net:
 * snapshot the WHOLE registry before anything is seeded, and put it back
 * exactly afterwards.
 *
 * ## Why the whole registry, and not a list of keys
 *
 * The previous implementation snapshotted five hand-listed keys of the one
 * `JellyRock` section. That is an allow-list, and an allow-list of "keys the
 * seeds write" cannot cover the keys the APP writes while running under a
 * seeded session, nor whole SECTIONS the seeds bring into existence. Measured
 * on `.178` on 2026-08-10, after months of runs under that design, the device
 * still carried:
 *
 *   - a registry section for the demo user holding a live Jellyfin `authToken`,
 *     a seeded `display.<libraryId>.landing`, and its `username`/`serverId`
 *   - a `demo`/`demo.jellyfin.org` entry appended into `available_users`
 *
 * Neither was ever a candidate for restore: `available_users` is written by the
 * app, and the user section was never in the snapshot at all. Both read back as
 * `VERIFIED CLEAN`. Snapshotting everything removes the judgment call: there
 * is no list to keep in sync with the seeds, and none to keep in sync with the
 * app either.
 *
 * ## Why the snapshot goes to disk
 *
 * A snapshot that lives only in the test process dies with it. That is how this
 * repo has stranded devices: an interrupted run leaves the device on the demo
 * server with nothing left to restore from, and worse, the NEXT run then
 * snapshots that dirty state as if it were the user's, making the damage
 * permanent and self-certifying. Persisting the snapshot before any seeding
 * turns both cases into recoveries: `snapshotRegistry()` finds the leftover
 * file, restores from it FIRST, and only then takes its own snapshot.
 *
 * Local runs use `.device-runs/`; an explicit state root lets CI share recovery
 * across checkouts. The snapshot holds auth tokens and stays out of build output.
 */
import fs from 'node:fs';
import path from 'node:path';
import { odc, device, hardRelaunch, ensureOdcReachable, withTimeout } from './driver.js';
import { isProcessAlive } from '../../../scripts/lib/process-liveness.cjs';
import {
  ciAttemptDir,
  deviceStateRoot,
  findSnapshot,
  snapshotRoots,
} from '../../../scripts/lib/device-state-path.cjs';

/**
 * Wall clock on a registry read, covering the one failure the reachability gate cannot see.
 *
 * The gate answers "is the port open"; this answers "did the component ANSWER". They are
 * different questions and the gap between them is a real hang: RTA's `setupClientSocket`
 * resolves its cached promise only after a post-connect `setSettings` handshake succeeds,
 * and the rejection arm of that `.then()` only calls `debugLog`, so a failed handshake
 * leaves every later ODC call awaiting a promise that never settles, and no RTA timeout can
 * fire (the per-request one wraps the request, not the socket setup). Measured 2026-09-06:
 * still pending at 45 s against a socket that accepts and never replies. Observed for real
 * once, on `.178` after a SIGINT, at 8+ minutes. When `roku-test-automation` moves past the
 * pinned 2.2.2, read `setupClientSocket`'s `connect` handler: if the rejection arm of its
 * handshake `.then()` now rejects, or the socket setup has a timeout, this bound and the
 * recovery note in `docs/dev/rta-tests.md` can go. The orphaned `.finally()` in the same
 * function is a separate defect; see `ensureOdcReachable` in `driver.js`.
 *
 * 60 s is ~10,000x a healthy ODC round trip (~5.4 ms on the slower of the two devices), so
 * it bounds the hang without being reachable by a slow-but-working read. It is a diagnosis,
 * not a performance gate, the same posture as `DEPLOY_TIMEOUT_MS`.
 *
 * Only the reads are wrapped. The writes in between run on a socket the read
 * already established, so they are covered by RTA's own per-request timeout; a read is the call
 * that may have to CONNECT, which is the unbounded part.
 */
const REGISTRY_READ_TIMEOUT_MS = 60 * 1000;

/** Why a registry read gave up, said in terms of what to do about it. */
const readTimedOut = (what, timeoutMs) =>
  `the ODC port is open but the component never answered ${what} within ` +
  `${timeoutMs / 1000}s. This is roku-test-automation's setupClientSocket ` +
  'defect (see REGISTRY_READ_TIMEOUT_MS in tests/rta/lib/registry.js): a failed post-connect ' +
  'handshake leaves the cached socket promise unsettled, so every later ODC call awaits a ' +
  'dead promise and no RTA timeout can fire. Recovery is a kill plus a re-deploy — ' +
  '`npm run test:rta` does it for you, since snapshotRegistry restores from the stranded ' +
  'snapshot first.';

/**
 * A registry read that cannot hang, and cannot be reached without a live component.
 *
 * The ORDER carries the whole point and is not interchangeable: the gate runs FIRST because
 * the failure it prevents is not a slow read, it is RTA crashing the process out from under
 * us on a connect it cannot complete (`scripts/lib/odc-probe.js`). Reading first and
 * bounding afterwards would leave that crash exactly where it was.
 */
const readRegistryBounded = async (what, { timeoutMs = REGISTRY_READ_TIMEOUT_MS } = {}) => {
  await ensureOdcReachable();
  return withTimeout(odc.readRegistry(), timeoutMs, readTimedOut(what, timeoutMs));
};

/** The registry's values, read with the bounded read. */
export async function readRegistryValues() {
  const { values } = await readRegistryBounded('the registry read');
  return values ?? {};
}

/** Test seams. The bound above is the point of this module's ODC handling, so it has a gate. */
export const _internals = { readRegistryBounded, REGISTRY_READ_TIMEOUT_MS };

/** The app's global registry section. */
export const GLOBAL_SECTION = 'JellyRock';

/**
 * Keys the app itself rewrites as a normal consequence of booting, so they
 * cannot be held to the snapshot across the restore's cold start.
 *
 * `LastRunVersion` is the only one: `main.bs` writes it post-migration whenever
 * the running build's version differs from the stored one, in the global
 * section and in the active user's section, and `migrations.bs` back-fills it
 * into any user section that lacks it. Deploying an RTA build therefore changes
 * it legitimately. It is app bookkeeping about the app, not user state.
 *
 * This is a DENY-list of app-owned keys, not an allow-list of test-owned ones:
 * anything new the seeds or the app leave behind fails the verify loudly rather
 * than passing silently, which is the direction the old design got wrong.
 */
const APP_OWNED_KEYS = new Set(['lastrunversion']);

/**
 * Home's section order, one `homeSection<N>` key per slot. The server owns it: the app
 * fills it from Jellyfin's DisplayPreferences at every sign-in and never reads it from the
 * registry (the sign-in load skips it), while a development build's start deletes it from
 * any user section marked older than the 2.13.0 cleanup (`removeHomeSectionKeys` in
 * `migrations.bs`). A restore can write it back but cannot make it survive the restart,
 * and a value it cannot hold is not the user's state.
 */
const SERVER_OWNED_KEY = /^homesection\d+$/;

/** Keys neither direction of the compare looks at. */
const notCompared = (key) => {
  const lower = key.toLowerCase();
  return APP_OWNED_KEYS.has(lower) || SERVER_OWNED_KEY.test(lower);
};

/**
 * Credentials the app RE-MINTS for the same user on the same server, so their
 * VALUE cannot be held to the snapshot, only their presence.
 *
 * Without this the restore could not converge, and the failure was not rare:
 * `resolveUser()` validates the stored token over REST on every cold boot, and on
 * rejection falls back to `getToken(username, "")`, whose response `user.Login`
 * persists (`source/loginRouter.bs` -> `source/utils/session.bs`). The restore's
 * verify IS a cold boot. So it wrote the snapshot's token, the app replaced it,
 * and the compare failed, every attempt, forever. Worse, the snapshot is
 * KEPT on failure and `snapshotRegistry()` restores from it first, so
 * one occurrence wedged every LATER run, and `npm run rta:restore` re-ran the same
 * loop. Reproduced on purpose on `.177` (plant a bad token, cold boot, read
 * back); the app's own console says `Auth token is no longer valid - attempting
 * no-password login` / `login success!`.
 *
 * PRESENCE still counts, in both directions, and that is what keeps this an
 * exemption rather than a hole:
 *
 *   - snapshot had one, device now has none  -> DIFF. The session was destroyed;
 *     that is exactly the "signed my device out" damage this module exists to stop.
 *   - snapshot had none, device now has one  -> DIFF. We left a credential behind.
 *   - both present, values differ            -> fine. The app re-minted its own.
 *
 * `primaryImageTag` rides the same `if saveCredentials` block in `session.bs`,
 * written from the same login response, so it is the same class by construction.
 * Included on that shared code path rather than on an observed failure, because
 * the failure it would produce is the wedging one above, and finding out the
 * expensive way costs more than exempting an avatar tag.
 *
 * The other members of the app's own `sessionKeys` list (`settings.bs`) stay
 * byte-asserted: `username` and `serverId` are re-written by the same login but
 * with STABLE values, so they compare equal and losing that assertion would buy
 * nothing.
 *
 * The exemption holds only in the snapshot's active user section
 * (`JellyRock.active_user`), since `resolveUser()` re-mints only that user's token;
 * another section's token, and every token in a snapshot taken signed out, is
 * compared by value.
 *
 * This is the same split the measurement guard settled on independently: assert
 * IDENTITY, record everything else. `serverId` / `userId` / every setting stay
 * exact; only what the app mints for itself is exempt.
 */
const SESSION_CREDENTIAL_KEYS = new Set(['authtoken', 'primaryimagetag']);

const isPresent = (v) => v !== null && v !== undefined && v !== '';

/** The section of the user a registry says is signed in, or null when none is. */
export function activeUserSection(registry) {
  const id = registry?.[GLOBAL_SECTION]?.active_user;
  return isPresent(id) ? id : null;
}

/** Values are secrets when the key says so. Used to redact diff output. */
const SECRET_KEY = /token|password|secret/i;

function deviceHost() {
  return device.getCurrentDeviceConfig().host;
}

function snapshotPath() {
  return path.join(snapshotDir(), `registry-${deviceHost()}.json`);
}

/**
 * Where `--accept` records what it could not restore. See `writeAcceptedRecord`.
 *
 * A distinct PREFIX rather than a `registry-<host>.accepted.json` suffix, and that
 * is not cosmetic: the stranded-snapshot glob in `scripts/device-lock.js` matches
 * `registry-(.+)\.json` greedily, so a suffixed name would be reported as a stranded
 * snapshot for a device called `<host>.accepted`, and offer a recovery command with
 * that as its `ROKU_IP`. Two different prefixes cannot collide however either glob
 * is later edited.
 */
function acceptedPath() {
  return path.join(snapshotDir(), `accepted-${deviceHost()}.json`);
}

/** Places a stranded snapshot could be, newest location first. */
const snapshotCandidates = () =>
  snapshotRoots().map((root) => path.join(root, `registry-${deviceHost()}.json`));

/** The snapshot directory, exported so a test can assert it is outside the build output. */
export const snapshotDir = deviceStateRoot;

function redact(key, value) {
  if (value === null || value === undefined) return '<absent>';
  if (SECRET_KEY.test(key)) return `<${String(value).length} chars>`;
  const s = String(value);
  return s.length > 80 ? `${s.slice(0, 80)}…` : s;
}

/**
 * Every difference between a snapshot and a live read, as `{section, key, want, got}`.
 *
 * Three tiers, narrowest exemption first:
 *   - `APP_OWNED_KEYS` and `SERVER_OWNED_KEY`: ignored outright; the app rewrites the
 *     first about itself, and the server owns the second.
 *   - `SESSION_CREDENTIAL_KEYS`: compared on PRESENCE, because the app re-mints
 *     the value for the same user. See that constant for why, and for the two
 *     directions that still fail.
 *   - everything else: byte-equal, in both directions: a key that changed, a key
 *     that vanished, and a key or whole section that appeared.
 */
export function compareRegistries(saved, live) {
  const diffs = [];
  const active = activeUserSection(saved);
  const sameEnough = (section, key, want, got) =>
    section === active && SESSION_CREDENTIAL_KEYS.has(key.toLowerCase())
      ? isPresent(want) === isPresent(got)
      : want === got;

  for (const [section, keys] of Object.entries(saved)) {
    for (const [key, want] of Object.entries(keys)) {
      if (notCompared(key)) continue;
      const got = live[section]?.[key] ?? null;
      if (!sameEnough(section, key, want, got)) diffs.push({ section, key, want, got });
    }
  }
  for (const [section, keys] of Object.entries(live)) {
    for (const key of Object.keys(keys)) {
      if (notCompared(key)) continue;
      // A key the snapshot never had is a leak whatever its name. A session
      // credential appearing in a section that had none is precisely the "left
      // signed into the demo server" damage, so presence-comparison does not
      // soften this direction.
      if (saved[section]?.[key] === undefined) {
        diffs.push({ section, key, want: null, got: keys[key] });
      }
    }
  }
  return diffs;
}

/**
 * The user the app signed out on the restore's restart, as `{ section, username }`, or null.
 * `resolveUser()` does this when the saved token fails and a sign-in with no password fails
 * too: it unsets the token and `active_user`. Retrying cannot help, because the restore
 * writes the same saved sign-in back. An `after` with no global section is a read that
 * returned nothing, not a sign-out.
 */
export function signedOutOnRestart(saved, after) {
  const section = activeUserSection(saved);
  if (!section || !after?.[GLOBAL_SECTION] || activeUserSection(after)) return null;
  if (!isPresent(saved[section]?.authToken) || isPresent(after[section]?.authToken)) return null;
  return { section, username: saved[section]?.username ?? null };
}

/** The error a restore that did not verify throws. */
export function restoreFailureMessage({ label, attempts, diffs, detail, signedOut, snapshotFile }) {
  const head =
    `${label} failed after ${attempts} attempts — this device is NOT as we found it.\n` +
    `  ${diffs.length} difference(s):\n${detail}\n`;
  const trust = '  Do not trust any on-device measurement from this device until it is fixed.';
  if (signedOut) {
    const who = signedOut.username
      ? `"${signedOut.username}"`
      : `the user of section ${signedOut.section}`;
    return (
      head +
      `  The app signed out ${who} when it restarted: the saved sign-in was not accepted,\n` +
      '  and a sign-in with no password failed. Another restore writes the same sign-in back,\n' +
      '  so it cannot fix this.\n' +
      `  Recover with: npm run rta:restore -- --accept, then sign in as ${who} on the device.\n` +
      `  (snapshot kept at ${snapshotFile})\n` +
      trust
    );
  }
  return (
    head +
    `  Recover with: npm run rta:restore  (snapshot kept at ${snapshotFile})\n` +
    '  If it keeps failing on the same keys, `npm run rta:restore -- --accept`\n' +
    '  records them and clears the snapshot, so the next run is not blocked too.\n' +
    trust
  );
}

/** The writes + section deletions that turn `live` back into `saved`. */
export function planRestore(saved, live) {
  // A section that exists now and was not in the snapshot is entirely ours.
  // The demo user's section is exactly this shape. Delete it outright rather
  // than nulling its keys, so no empty husk is left behind.
  const sectionsToDelete = Object.keys(live).filter((section) => !(section in saved));

  const writes = {};
  for (const [section, keys] of Object.entries(saved)) {
    const current = live[section] || {};
    const patch = {};
    for (const [key, value] of Object.entries(keys)) {
      // Session credentials are written back like everything else, on purpose.
      // An earlier cut of the presence fix skipped the write whenever the device
      // already had one, reasoning that the live token is the app's own and works.
      // But that is not "as we found it", it is "whatever the run left", and the
      // hardware repro proved the difference: it left the device holding an
      // invalid planted token and called that converged. The value
      // restored here is the USER's. If it has since expired the app re-logins on
      // the next boot, which is what it would do anyway; the COMPARE is what stops
      // that re-mint from failing the verify (see `SESSION_CREDENTIAL_KEYS`).
      if (current[key] !== value) patch[key] = value;
    }
    // `null` deletes the key (see RTA_OnDeviceComponentTask.brs). This is what
    // removes keys the run added to a section the user already had, for example a
    // `display.<libraryId>.defaultTab` seeded onto a real user.
    for (const key of Object.keys(current)) {
      if (!(key in keys)) patch[key] = null;
    }
    if (Object.keys(patch).length) writes[section] = patch;
  }
  return { sectionsToDelete, writes };
}

/**
 * The record `--accept` leaves behind, as a plain object. Pure, so the redaction
 * below is unit-testable without a device.
 *
 * REDACTED on purpose, and this is the one place the two files differ in kind: the
 * snapshot has to hold real values because it exists to write them back, which is
 * why it is treated as a secret at rest. This record only has to say WHAT was left
 * wrong, so it stores the same `<n chars>` elision the console shows, which makes it
 * safe to read, paste into an issue, or delete. It is evidence, never a backup.
 */
export function buildAcceptedRecord({ host, acceptedAt, label, diffs, previous = null }) {
  const event = {
    acceptedAt,
    label,
    differences: diffs.map((d) => ({
      section: d.section,
      key: d.key,
      want: redact(d.key, d.want),
      got: redact(d.key, d.got),
    })),
  };
  // APPENDS, because a second accept must not erase the first. Nothing repairs an
  // accepted difference (the original value is gone), so an earlier event is still
  // live damage when a later one lands, and overwriting would quietly drop it while
  // leaving the device exactly as wrong. The file grows only when a human accepts
  // something and never clears it, which is the point.
  const events = Array.isArray(previous?.events) ? previous.events : [];
  return { host, events: [...events, event] };
}

/**
 * Persist that record, and return the path so the caller can name it.
 *
 * Why it has to outlive the terminal: `--accept` CLEARS the snapshot, which is the
 * whole point: an unconvergeable residual otherwise wedges every later run. But
 * clearing it also removes the only durable signal that anything is wrong, and the
 * next `snapshotRegistry()` then captures the accepted-dirty state as if it were the
 * user's own. That is precisely the compounding damage described at the top of this
 * file (run N leaks, run N+1 adopts the leak as the baseline), arrived at from the
 * other direction. A `console.warn` dies with the scrollback; this file is what
 * `npm run device:status` reads, so "I accepted something on this device" survives.
 *
 * Nothing here clears it on a later successful restore, by design. A verified
 * restore proves the device matches the LAST snapshot, and after an accept, that
 * snapshot is the accepted state. It cannot prove the original value came back,
 * because that value is gone. Only a human can close this, by deleting the file.
 */
function writeAcceptedRecord(diffs, label) {
  const file = acceptedPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // An unreadable existing record cannot be preserved, but it must not stop this
  // one being written: the alternative to a partial history is no history.
  let previous = null;
  try {
    previous = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    /* no prior record, or a corrupt one: start the history here */
  }
  fs.writeFileSync(
    file,
    JSON.stringify(
      buildAcceptedRecord({
        host: deviceHost(),
        acceptedAt: new Date().toISOString(),
        label,
        diffs,
        previous,
      }),
      null,
      2,
    ),
  );
  return file;
}

/**
 * `ownerPid` is what makes this file's PRESENCE readable.
 *
 * The file is written before any seeding and removed only by a verified restore,
 * so it sits on disk for the whole of a run, which means "a snapshot exists" and
 * "a run is in progress" look identical from outside. They are opposite
 * instructions: one wants `npm run rta:restore`, the other would be destroyed by
 * it. Nothing else on disk separates them (`.device-runs/` is not per-run, and a
 * device lock is absent in degraded mode and can outlive its run as a stale
 * lease), so the writer records itself and readers ask whether it is still alive.
 *
 * Readers must treat a MISSING `ownerPid` as stranded, not as live. That is both
 * the safe default and the truth for any snapshot written before this field.
 *
 * Three readers act on it, and they escalate: `device-lock.js` only REPORTS
 * (withholds the restore command), `rta-restore.js` REFUSES a manual restore
 * behind `--force`, and `snapshotRegistry` in this module THROWS. It is the one
 * that runs unattended at the start of every run, so it is the one a wrong answer
 * costs the most. Adding a fourth means deciding which of those three it is.
 *
 * The restore helper (`scripts/rta-restore.js --takeover`) adopts the snapshot with
 * `adoptSnapshotFile`, so while it restores, the owner is the helper and the run still
 * reads as in progress.
 *
 * `file` is a test seam. The reader in `device-lock.js` lives in another module, so
 * what has to be pinned is that the two agree on the field, and a test can only do
 * that by producing a real snapshot somewhere other than the real `.device-runs/`.
 */
export function writeSnapshotFile(values, file = snapshotPath()) {
  const privateState = Boolean(process.env.RTA_STATE_ROOT);
  if (privateState && !validRegistry(values)) {
    throw new Error('Invalid registry data for snapshot.');
  }
  fs.mkdirSync(path.dirname(file), { recursive: true, ...(privateState && { mode: 0o700 }) });
  fs.writeFileSync(
    file,
    JSON.stringify(
      { host: deviceHost(), takenAt: new Date().toISOString(), ownerPid: process.pid, values },
      null,
      2,
    ),
    privateState ? { mode: 0o600, flag: 'wx' } : undefined,
  );
  return file;
}

/**
 * Makes this process the snapshot's owner, but only if `expectedOwnerPid` owns it now.
 * Writes a temp file and renames it, so a reader never sees a half-written snapshot.
 * Throws, leaving the file unchanged, when the owner differs. `file` is a test seam.
 */
export function adoptSnapshotFile(expectedOwnerPid, file = readSnapshotFile()?.file) {
  if (!file || !fs.existsSync(file)) throw new Error('No snapshot to adopt.');
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (parsed.ownerPid !== expectedOwnerPid) {
    throw new Error(
      `Refusing to adopt ${file}: its owner is pid ${parsed.ownerPid}, not ${expectedOwnerPid}.`,
    );
  }
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(
    tmp,
    JSON.stringify({ ...parsed, ownerPid: process.pid }, null, 2),
    process.env.RTA_STATE_ROOT ? { mode: 0o600, flag: 'wx' } : undefined,
  );
  fs.renameSync(tmp, file);
  return file;
}

// With private state, recovery has selected one file. Clear only that snapshot.
function clearSnapshotFile(restoredFile) {
  if (process.env.RTA_STATE_ROOT) fs.unlinkSync(restoredFile);
  else for (const file of snapshotCandidates()) fs.rmSync(file, { force: true });
}

/**
 * Read a snapshot file written by a previous process, or `null` if there is none.
 * Refuses a file belonging to another device: restoring device A's registry onto
 * device B would be worse than doing nothing.
 *
 * Checks the current location then the legacy one, so a device stranded before
 * the move is still recoverable. The returned object carries the `file` it came
 * from: a caller reporting "the previous run never restored this device" has to
 * name the path it actually found, not the one it would write.
 */
export function readSnapshotFile(file) {
  const found =
    !file && process.env.RTA_STATE_ROOT
      ? findSnapshot(deviceHost())
      : (file ? [file] : snapshotCandidates()).find((f) => fs.existsSync(f));
  if (!found) return null;
  const parsed = JSON.parse(fs.readFileSync(found, 'utf8'));
  const host = deviceHost();
  if (parsed.host !== host) {
    throw new Error(
      `${found} was taken from ${parsed.host}, but this run targets ${host}. ` +
        "Refusing to restore one device's registry onto another — delete the file if it is stale.",
    );
  }
  if (process.env.RTA_STATE_ROOT && !validRegistry(parsed.values)) {
    throw new Error('Invalid saved registry data. The snapshot was kept for recovery.');
  }
  parsed.file = found;
  return parsed;
}

/**
 * Why a run refuses a device another run is already using.
 *
 * Says BOTH halves of the damage on purpose: a reader who knows only one of them
 * "fixes" this by deleting the file, which re-enables the other. Restoring would
 * revert the registry underneath the live run; snapshotting would capture that
 * run's SEEDED state as the user's session and then preserve it forever (the
 * second half is the hazard `scripts/measure-devices.js` names).
 */
const ownerStillRunning = (stranded) =>
  `${stranded.file} belongs to pid ${stranded.ownerPid}, which is STILL RUNNING — ` +
  'another RTA run owns this device. Refusing to restore from that snapshot (it would ' +
  'revert the registry underneath the live run) and refusing to snapshot over it (this ' +
  "run would adopt the other run's seeded state as the user's session and keep it " +
  'forever). Wait for that run to finish. If that pid is NOT an RTA run — pids get ' +
  'recycled — `npm run rta:restore -- --force` repairs the device and clears the file.';

/** Check recovery ownership from disk before taking the device. */
export function readStrandedSnapshot() {
  const snapshot = readSnapshotFile();
  if (snapshot && isProcessAlive(snapshot.ownerPid)) throw new Error(ownerStillRunning(snapshot));
  return snapshot;
}

/**
 * Snapshot the device's ENTIRE registry, persisting it before returning.
 *
 * A snapshot file is present for the WHOLE of a healthy run, so its EXISTENCE does
 * not mean the previous run died. `ownerPid` is the field that separates the two,
 * and this is the reader that acts destructively on the difference. A dead owner
 * means the run was killed, crashed, or threw mid-restore: restore from it FIRST, so
 * this run's snapshot captures the user's state rather than the last run's seeded
 * leftovers. Without that the damage compounds silently: run N leaks, run N+1 adopts
 * the leak as the baseline and faithfully restores it forever.
 *
 * A LIVE owner is the opposite case and neither branch above is safe for it, so this
 * refuses instead (see `ownerStillRunning`). The device lock normally keeps two runs
 * apart, but it degrades to advisory whenever `RTA_SKIP_LOCK=1` is set, no GitHub
 * token is available, or GitHub is unreachable (`scripts/device-lock.js`), and those
 * are ordinary local conditions rather than edge cases.
 */
export async function snapshotRegistry() {
  const stranded = readStrandedSnapshot();
  if (stranded) {
    console.warn(
      `\n[registry] ${stranded.file} exists — the previous run never restored this device.` +
        `\n[registry] Restoring from it first so this run does not snapshot its leftovers.`,
    );
    await applyRestore(stranded.values, { attempts: 3, label: 'stranded snapshot' });
    clearSnapshotFile(stranded.file);
  }

  const { values } = await readRegistryBounded('the registry snapshot read');
  const file = writeSnapshotFile(values);
  console.log(
    `[registry] snapshot: ${Object.keys(values).length} sections -> ${file} (restore: npm run rta:restore)`,
  );
  return values;
}

/**
 * Put the registry back to `saved`, and PROVE it took.
 *
 * Write, cold restart, read back, compare EVERYTHING, retry, throw. The
 * cold restart is not optional and `relaunch()` will not do: an app that did not
 * start cold keeps the seeded session in memory and can write it back over the
 * restore, and only `hardRelaunch()` confirms the exit. Verifying
 * after the restart is what makes the check mean "this survives", rather than
 * "the write landed for now".
 *
 * On success the snapshot file is removed. On failure it is kept on purpose:
 * that file is the recovery path, for the next run and for `npm run rta:restore`.
 */
export async function restoreRegistry(saved, { attempts = 3, accept = false } = {}) {
  const snapshot = process.env.RTA_STATE_ROOT ? readSnapshotFile() : null;
  if (process.env.RTA_STATE_ROOT && !snapshot) throw new Error('No registry snapshot to restore.');
  await applyRestore(saved, { attempts, label: 'restoreRegistry', accept });
  clearSnapshotFile(snapshot?.file);
  const receipt = process.env.RTA_CI_RESTORE_ID;
  if (receipt && snapshot && !accept) {
    const { GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT } = process.env;
    const attemptDir = ciAttemptDir(deviceStateRoot(), GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT);
    fs.writeFileSync(path.join(attemptDir, 'restored'), receipt, { mode: 0o600, flag: 'wx' });
  }
  armed = null; // nothing left for the interrupt handler to do
}

const isRecord = (value) => value && typeof value === 'object' && !Array.isArray(value);
const validRegistry = (values) => isRecord(values) && Object.values(values).every(isRecord);

async function applyRestore(saved, { attempts, label, accept = false }) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const { values: live } = await readRegistryBounded(`the ${label} read`);
    const { sectionsToDelete, writes } = planRestore(saved, live);

    if (sectionsToDelete.length) await odc.deleteRegistrySections({ sections: sectionsToDelete });
    if (Object.keys(writes).length) await odc.writeRegistry({ values: writes });

    // Cold start, so the verify below reads what SURVIVES rather than what we
    // wrote over a still-running app. Fixed timing: this is the user's own registry,
    // and its server may be slow or unreachable, so no screen is promised to land.
    await hardRelaunch({ timing: 'fixed', reason: 'restore' });

    // Local reads keep their retry behavior. CI requires an actual verification read.
    // Locally the failure is swallowed into "nothing came
    // back" so the retry semantics do not move: this loop exists to converge a restore that
    // did not take, and a device that vanished mid-restore should be reported by the NEXT
    // attempt's gate (which throws the real diagnosis) rather than by this line guessing
    // at one. Costs one extra iteration (~30 s) before that diagnosis lands, against an
    // unbounded wait before this change.
    const read = readRegistryBounded(`the ${label} verify read`);
    const { values: after } = await (process.env.RTA_STATE_ROOT
      ? read
      : read.catch(() => ({
          values: {},
        })));
    if (process.env.RTA_STATE_ROOT && !validRegistry(after)) {
      throw new Error('The registry verification read returned no usable data.');
    }
    const diffs = compareRegistries(saved, after);
    if (diffs.length === 0) return;

    if (attempt === attempts) {
      const detail = diffs
        .map(
          (d) =>
            `    ${d.section}.${d.key}: want ${redact(d.key, d.want)} / got ${redact(d.key, d.got)}`,
        )
        .join('\n');
      // The operator override. Loud on purpose, and not a retry: it
      // does not claim the device is clean, it says these differences were seen
      // and accepted so the snapshot can be cleared. Without it, a residual this
      // loop cannot converge wedges every LATER run (`snapshotRegistry()`
      // restores from the kept file first and hits the same wall), and the
      // documented recovery re-runs the same loop, so the only way out was `rm`
      // on a file that is also the device's only backup. That is a worse failure
      // than an accepted diff, which is why this exists.
      //
      // The record is written BEFORE the caller clears the snapshot, so there is no
      // window in which the device is dirty and nothing on disk says so.
      if (accept) {
        const record = writeAcceptedRecord(diffs, label);
        console.warn(
          `[registry] ${label}: ACCEPTING ${diffs.length} unrestored difference(s) ` +
            `on operator override.\n${detail}\n` +
            '[registry] The device is NOT as it was found. Treat any measurement ' +
            'taken from it as unverified until you have checked these by hand.\n' +
            `[registry] Recorded to ${record} — \`npm run device:status\` will keep ` +
            'reporting it until you delete that file. (Safe to delete: it is redacted ' +
            'evidence, not a backup.)',
        );
        return;
      }
      throw new Error(
        restoreFailureMessage({
          label,
          attempts,
          diffs,
          detail,
          signedOut: signedOutOnRestart(saved, after),
          snapshotFile: snapshotPath(),
        }),
      );
    }
  }
}

// ── Interrupt-safe restore ──────────────────────────────────────────────────
//
// A Ctrl-C during a ~13-minute suite terminates before any `finally` /
// `afterAll` / teardown runs. Arming registers signal handlers that run the
// same verified restore before exiting.
//
// This is now BEST-EFFORT convenience rather than the safety net it used to
// have to be: the snapshot is on disk before any seeding, so even a SIGKILL is
// recoverable: the next run repairs the device automatically, and
// `npm run rta:restore` does it on demand.
let armed = null;
let restoring = false;
let handlersInstalled = false;

/**
 * Restore `saved` if this process is interrupted. Call right after
 * `snapshotRegistry()`; a successful `restoreRegistry()` disarms it.
 *
 * A second interrupt abandons the restore and exits immediately, so a wedged
 * device can never trap someone in an un-killable process. The snapshot file
 * makes that safe to do.
 */
export function armRestoreOnInterrupt(saved) {
  armed = saved;
  if (handlersInstalled) return;
  handlersInstalled = true;

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      if (!armed) process.exit(130);
      if (restoring) {
        console.log(`\n[registry] second ${signal} — abandoning restore, exiting now.`);
        console.log(`[registry] recover with: npm run rta:restore`);
        process.exit(130);
      }
      restoring = true;
      const saving = armed;
      console.log(
        `\n[registry] ${signal} received — restoring the device registry before exit.` +
          ' This takes ~30s (cold restart + verify). Ctrl-C again to abandon.',
      );
      restoreRegistry(saving, { attempts: 2 })
        .then(() => console.log('[registry] VERIFIED CLEAN — device left as found.'))
        .catch((e) => {
          console.error(`[registry] FAILED: ${e.message}`);
          console.error('[registry] recover with: npm run rta:restore');
        })
        .finally(() => process.exit(130));
    });
  }
}
