/**
 * Take an on-device performance measurement that carries its own provenance.
 *
 *   npm run measure                          n=5 samples of Home first paint
 *   npm run measure -- -n 30                 a real series
 *   npm run measure -- --measurement item-grid
 *   npm run measure -- --server http://192.0.2.10:8096   assert tier 1
 *   npm run measure -- --deploy              BUILD this checkout, then sideload it
 *   npm run measure -- --window-ms 20000     cap the per-launch watch (default 45 s)
 *   npm run measure -- --arm before          label this series for `npm run measure:compare`
 *   npm run measure -- --screen movies-grid  say which screen, when the family cannot
 *   npm run measure -- --measurement screen-load --nav movieDetails
 *                                            drive to a screen after each relaunch
 *   npm run measure -- --nav seriesDetails --library <id>
 *                                            …targeting one library, on a server with several
 *   npm run measure -- --nav seasonDetails --variant Season
 *                                            …saying which mount, when the nav is chained
 *   npm run measure -- --nav osd --component videoPlayer
 *                                            …saying which COMPONENT, when the nav walks
 *                                            through another screen to reach the one asked for
 *   npm run measure -- --no-server --component setServer
 *                                            measure `serverSelect`, declaring that the device
 *                                            has no server on it (see below: it is a workflow,
 *                                            not only a flag)
 *
 * ## Reaching a screen that is not Home
 *
 * `--nav <screen>` runs the navigation declared for that screen in
 * [`tests/rta/screens.js`](../tests/rta/screens.js) after each relaunch, which makes
 * measurement the THIRD consumer of that registry after the functional suite and the
 * store screenshots. Nothing is seeded (this tool still never writes the registry),
 * so it reaches every screen navigable from a signed-in Home and refuses the ones
 * that are not.
 *
 * A nav that walks through other screens mounts several of them per launch, and those
 * loads all really happened, so all of them are recorded. What the tool will not do is
 * guess which one you meant: a launch that mounted more than one is published as no
 * median at all until the flags name ONE of them, and a flag is refused if no sample
 * carried its value. There are two ways to be walked through, and they need different
 * halves of a mount's identity to name:
 *
 *   - a CHAINED nav mounts one component several times (reaching a Season loads its
 *     Series first), told apart by `--variant`;
 *   - a PLAYBACK nav mounts different components (reaching the player means walking
 *     through `ItemDetails`, and for a movie both stamp variant `Movie`), told apart
 *     only by `--component`.
 *
 * `--library <id>` binds to the target screen's own collection type, never to every
 * library type at once.
 *
 * ## The two PRE-LOGIN screens, which are landed on rather than navigated to
 *
 * `--nav` refuses both, and that refusal is correct rather than a limitation: nothing is
 * seeded here, so the tool cannot put the app in a pre-login state. It does not need to.
 * `beginLogin()` re-reads `server` / `active_user` on every launch, so once the app is in
 * one of those states by hand, the relaunch loop lands on the screen sample after sample,
 * with no nav, and therefore none of the navigation caps a driven screen inherits.
 *
 * They are two DIFFERENT registry states and they want different flags. Conflating them
 * is a documented mistake, not a hypothetical one:
 *
 *   `userSelect`     app menu, then **Change user** (or Sign out). Clears `active_user`; the
 *                    server STAYS. Identity reads normally, so this needs no declaration
 *                    at all, and `--server <url>` still asserts tier 1 as usual. Its wait
 *                    is measured by the `preLogin` coordinator, not by a ledger in the
 *                    screen. Passing `--no-server` here REFUSES the run.
 *   `serverSelect`   app menu, then **Change server**. Deletes the server, which makes tier
 *                    1's `serverUrl` absent, ordinarily a fatal state. `--no-server` declares
 *                    that absence, and asserts the other direction too: a device that
 *                    still HAS a server fails the run instead of quietly measuring Home
 *                    under the name you asked for.
 *
 * The `serverSelect` run is a workflow with a restore step, and leaving the device signed
 * out is the cost of forgetting it:
 *
 *   1. `snapshotRegistry()`: take the device's registry before touching anything.
 *   2. Delete `server` + `active_user` from the `JellyRock` section over ODC, then
 *      `hardRelaunch()`. ⚠️ Do not use `seedServerSelect` from `tests/rta/lib/seed.js`:
 *      it overwrites `saved_servers` with the servers it is given, which changes the workload
 *      this screen is measured on (the picker fills from `saved_servers`).
 *   3. `npm run measure -- --deploy --no-server --measurement screen-load --component setServer`.
 *      `--component` is required, because EITHER pre-login launch mounts the `preLogin`
 *      coordinator as well as the screen itself.
 *   4. `npm run rta:restore`, and confirm it reports VERIFIED CLEAN.
 *
 * ## The arm with no ODC (`--enclosed-server`), which this tool does not drive itself
 *
 * `npm run measure:calibrate` answers "does the resident ODC component move the number?",
 * and one of its two arms has no ODC, so it cannot read the identity every other run
 * reads, and tier 1 would refuse it. `--enclosed-server <url>` is how that arm declares
 * what the driver observed either side of it ([ADR 0030](../docs/adr/0030-non-odc-arm-identity-by-enclosure.md)).
 *
 * Three things it does, none of which is "skip the check":
 *
 *   - it asserts the OPPOSITE precondition, in both directions: if ODC ANSWERS, the run
 *     refuses, because a calibration whose two arms are the same build reports a delta of
 *     zero for the best-looking reason;
 *   - it records `identitySource: 'enclosed'`, never `'observed'`, and leaves
 *     `provenance.server` NULL: ADR 0030 rejects writing an enclosed identity into the
 *     field a reader takes as an observation. The identity the brackets agreed on is
 *     recorded beside it, under `enclosure`;
 *   - it refuses `--server`, `--no-server`, `--nav` and `--deploy`, each of which
 *     contradicts one of the above.
 *
 * Not for hand use. The enclosure is only worth anything if somebody took the reads.
 *
 * ## Taking the two arms of a comparison
 *
 * Alternate the arms (`--arm before`, `--arm after`, `--arm before`, …) rather than
 * taking all of one and then all of the other, so content drift and device warm-up
 * cancel instead of aliasing onto one arm. `npm run measure:compare` reads the arms
 * back, prints the workload delta beside the timing delta, and CHECKS the alternation
 * from the recorded sample times rather than trusting that it happened.
 *
 * ## What it needs on the device: the precondition, stated
 *
 * **The build on the device must be an RTA deploy** (`injectTestingFiles`, which
 * stages the ODC component, with `ENABLE_RTA` on in the shipped manifest). Identity is read over ODC and
 * nothing else, so ODC is a hard precondition, not a nicety: without it the tool
 * refuses before taking a sample rather than recording a series it cannot attribute.
 *
 * `--deploy` guarantees that state: it builds this checkout and sideloads the result,
 * because every bsconfig but `bsconfig-analysis.json` writes to the same `build/`
 * directory, and deploying without building ships whatever npm script ran last
 * (including a Rooibos TEST build, which has no ODC at all). The default does not: it
 * measures whatever is resident, which in
 * practice means "whatever the last `npm run test:rta` or `npm run measure -- --deploy`
 * left there". That was an unstated assumption in the
 * first revision and it is worth being blunt about, because it cuts both ways: the
 * mode that avoids re-deploying is the mode where the tool knows least about what
 * it is measuring. See the provenance note below.
 *
 * ## What the record can and cannot claim about the build
 *
 * - `enableRta` is **derived, not assumed**: a responding ODC proves the running
 *   build has it on. True on every run that gets far enough to record anything.
 * - `checkout.appVersion` / `commit` / `dirty` describe **this working tree**. They
 *   describe the device only when `--deploy` put it there, which is why
 *   `checkout.deployedFromCheckout` is recorded beside them instead of leaving a
 *   reader to assume.
 * - `checkout.agreesWithDevice` compares the checkout's `bs_const` against the
 *   `[debug=… perfTiming=…]` bracket the app stamps into its own timing lines. It
 *   is the only evidence available that a non-deploy run measured this checkout's
 *   code at all, and `false` is printed loudly.
 *
 * ## What this replaces
 *
 * The documented procedure
 * ([`home-first-paint-performance.md`](../docs/dev/home-first-paint-performance.md))
 * is: sideload a dev build, hold a console socket open, relaunch n≥5 times, read
 * the numbers off the terminal, and type the medians into a document. Every
 * safeguard in it is a thing whoever runs it has to remember, and the project's own
 * audit found that recent samples were clear of a leaked demo session only
 * *because each happened to record a count* a reader could check afterwards.
 *
 * This does the same run and writes down what it was taken against.
 *
 * ## Three traps this closes by construction
 *
 * 1. **The wrong server.** Nothing in any existing record says which server a
 *    sample was taken against. Tier 1 asserts it (`--server`) and, always, pins
 *    the identity seen at session start and re-checks it at the end, so a server
 *    that moves UNDER a series cannot pass. See `measurement-guard.js` for why
 *    the assert is on `serverUrl` and not the `serverId`/`userId` pair.
 * 2. **Console replay, measured.** Reconnecting to port 8085 makes the device
 *    replay recent output, so a fresh capture reads a PREVIOUS run's line and
 *    reports it as a new sample. The docs name this trap; here is what it
 *    actually does, probed on `.177` 2026-08-12: a socket that connects and then
 *    sits completely idle receives a `latest-rows run complete` line **10 ms
 *    later**, reading `10 rows 7241 ms`: a number nowhere near the live
 *    distribution that same session produced (1439–2654 ms). A per-sample
 *    reconnect would have folded that 7241 into the series.
 *
 *    Two independent defences, because this one is expensive to get wrong: ONE
 *    socket is opened for the whole session and never reconnected, AND every
 *    sample is selected by timestamp from the window that follows its own launch,
 *    so anything buffered before that window cannot enter it.
 *
 *    This trap caught the author. The capture used to GROUND the parser saw two
 *    `run complete` lines and they were written up as "one launch emits a cold
 *    paint and a refresh, 77% apart". That capture had no timestamps, so it could
 *    not tell replay from live; the timestamped probe above shows one launch
 *    produces exactly ONE run, and the first line had been replayed. The claim was
 *    wrong and is recorded here rather than quietly deleted, because it is the
 *    same shape of error this project has hit repeatedly: a plausible mechanism
 *    fitted to an artifact of the instrument.
 * 3. **More than one run in a window is still possible, and is never averaged.**
 *    Home's `refresh()` re-runs the load on a return to Home, so a
 *    window CAN legitimately contain a second run. Samples are therefore stamped
 *    with `indexInLaunch`; 0 is what the summary reports, and any later run in the
 *    same window is recorded beside it rather than folded into the median.
 *
 * ## What it does not do, by design
 *
 * **No registry lifecycle.** Every other device entry point snapshots and
 * restores the registry, because it SEEDS. This one measures the app as the
 * device already has it (signed into whatever server the developer uses, which
 * is the whole point of a perf measurement), so it never writes the registry and
 * has nothing to put back. If a future mode needs to seed, it must adopt
 * `tests/rta/lib/registry.js` at the same time; do not add a seed without one.
 *
 * **No threshold, no gate, no CI.** The numbers depend on server hardware,
 * library size, network and device model, none of which CI controls, so a
 * threshold cannot separate a regression from a busy server, and a flaky perf
 * gate teaches people to ignore it. This tool records; it never judges.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupRtaEnv, deployRtaBuild, hardRelaunch, ecp } from '../tests/rta/lib/driver.js';
import { RTA_CONFIG, serverResetsHourly } from '../tests/rta/config.js';
import { SCREENS } from '../tests/rta/screens.js';
import { acquireDeviceLock } from './device-lock.js';
import {
  beginRun,
  runServerResetsHourly,
  crossesHourBoundary,
  measurementsLedgerPath,
  runProvenance,
  RUN_OUTCOMES,
} from './run-record.js';
import {
  MEASUREMENTS,
  measurementById,
  measurementIds,
  matchLine,
  unitFor,
  withUnit,
  declaredFields,
  instrumentShare,
} from './measurements.js';
import { runSeries, NavFailedError } from './measure-loop.js';
import { INTERRUPTED_EXIT } from './measure-matrix.js';
import {
  readIdentity,
  missingIdentityFields,
  fatalIdentityFields,
  checkServerIdentity,
  enclosedServerIdentity,
  measuredServerResetsHourly,
  odcIsResident,
  ODC_PORT,
  checkSeriesConsistency,
  readDeviceProvenance,
  readAppVersion,
  readCheckoutBuildFlags,
  buildFlagsAgree,
} from './measurement-guard.js';
import { parseMeasureArgs, MeasureArgError } from './measure-args.js';
import {
  analyseMounts,
  launchAudit,
  recordMountIdentity,
  selectColdSamples,
  selectionRefusalFor,
} from './measure-selection.js';

const { checkInstall } = createRequire(import.meta.url)('./lib/install-freshness.cjs');

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = path.join(repoRoot, 'manifest');

// Parsed by `measure-args.js`, which REFUSES an unknown flag or a value flag with
// no value rather than dropping it. A dropped `--server` is a run that silently
// stopped asserting the thing the operator typed it to assert, which is the one
// failure this tool must not have.
let args;
try {
  args = parseMeasureArgs(process.argv.slice(2), {
    measurementIds: measurementIds(),
    // Each family's DECLARED screen, so the parser can refuse a `--screen` that
    // contradicts one without importing the registry. See `parseMeasureArgs`.
    screens: Object.fromEntries(MEASUREMENTS.map((m) => [m.id, m.screen ?? null])),
    navScreens: SCREENS.map((s) => ({ name: s.name, state: s.state })),
    defaultMeasurement: MEASUREMENTS[0].id,
  });
} catch (e) {
  if (!(e instanceof MeasureArgError)) throw e;
  console.error(`[measure] ${e.message}`);
  process.exit(1);
}
const measurement = measurementById(args.measurement);

// WHICH sample of a launch this run is about. One rule, defined in `measure-selection.js`
// and shared with `measure:compare`, because three implementations of it existed and two
// were wrong.
const selector = { component: args.component, variant: args.variant };

// How long to watch the console after each launch, capped so a device that never
// paints cannot hang the series. Cut short once a complete sample has been seen
// and the console has gone quiet for `QUIET_MS`: a device that has finished
// emitting has finished, and at n=30 the saving is real.
//
// `QUIET_MS` is what decides whether a legitimate SECOND run in the window is
// caught or cut off, so it is a real trade rather than a timeout to tune away: too
// short and a `refresh()` run is missed, too long and every sample pays for it.
// Six seconds is comfortably past the observed emit spread (a complete run's four
// lines arrived well inside 1 s on `.177`) without doubling the series length.
const MAX_WINDOW_MS = 45000;
const QUIET_MS = 6000;

// ─── Navigation, when a screen is not reachable by relaunching ───────────────
// The screen registry is `tests/rta/screens.js` and this makes measurement its THIRD
// consumer, after the functional suite and the store screenshots. Not a registry of
// its own: those two already drive every nav against a real device on
// every run, so reusing them means a nav that breaks is caught by a red test rather
// than by a measurement that quietly stopped reaching the screen it names.
const navEntry = args.nav ? SCREENS.find((s) => s.name === args.nav) : null;

// The nav context, built WITHOUT a Jellyfin session, which is the whole reason this
// works inside a tool that does no seeding and points at the developer's own server.
// The navs read it defensively (`libraryIdFor(ctx?.libraries, …)`, `ctx?.heroIndex || 0`)
// and `navLibraryByType` falls back to scanning Home tiles by collection type, so the
// detail screens navigate with nothing supplied.
//
// Three consequences worth stating rather than discovering:
//  - Without `--library`, a server with MORE THAN ONE library of a type makes that scan
//    ambiguous, and `nav.js` refuses rather than guessing. `--library` is the way out.
//  - Screens whose landing VIEW is seeded by the functional suite (the music album vs
//    artist detail pair) are not distinguishable here; whichever view the device has
//    stickily persisted is the one measured. Warned about below, not silently allowed.
//  - `osd` / `trickplay` need a live session (`ctx.heroId`) and will fail their first
//    nav. That failure aborts the series rather than repeating n times (see the loop).
//
// `--library` is bound to the collection type the TARGET SCREEN declares, not mapped
// onto every type in the registry. The blanket form handed a movies id to a TV nav
// without a word: `--nav tvLibraryShows --library <a-movie-id>` would have opened the
// wrong library and recorded it as the right one, which is the exact class of silent
// mis-attribution this tool exists to refuse. A screen with no declared `view`
// (`movieDetails`, `personDetails`) navigates to a movies library by
// construction, so that is the honest default, and it is stated rather than assumed.
const DEFAULT_NAV_COLLECTION_TYPE = 'movies';
const navCollectionType = navEntry?.view?.collectionType ?? DEFAULT_NAV_COLLECTION_TYPE;
const navContext = args.library
  ? { libraries: [{ collectionType: navCollectionType, id: args.library }] }
  : undefined;

// `--deploy` builds this checkout, so refuse before the device lock if the installed
// tools differ from the lockfile or patches (the same check the test scripts run).
if (args.deploy) {
  const { fresh, problems } = checkInstall(repoRoot);
  if (!fresh) {
    console.error(
      `${problems.join('\n')}\n[measure] Installed packages don't match package-lock.json or patches/. Run npm ci, then retry.`,
    );
    process.exit(1);
  }
}

setupRtaEnv(); // throws if ROKU_IP / ROKU_PASSWORD are missing: fail before touching anything

// The navs are the test suite's, and a test nav waits for a screen to settle by reading the
// device every tick (`waitSettled()` in `tests/rta/lib/steps.js`). Here that span is the
// number being measured and the console reader below already says when it ends, so the
// navs skip those reads while this is set (`isMeasuring()`).
process.env.RTA_MEASURE = '1';

const host = process.env.ROKU_IP;
const lock = await acquireDeviceLock({ what: 'measure' });

// Same net as `rta-run.js`: a throw below this line would otherwise leave the
// device claimed by a dead process for the full lease. Nothing can await inside a
// `process.on('exit')` handler, so the release needs its own hook. A rejection out
// of top-level await surfaces as `uncaughtException`, not `unhandledRejection`, so
// hook both rather than depend on which.
let socket = null;
for (const event of ['uncaughtException', 'unhandledRejection']) {
  process.on(event, async (err) => {
    console.error(
      `\n[measure] ${event} — releasing the device.\n${err?.stack || err?.message || err}`,
    );
    socket?.destroy();
    await lock.release().catch(() => {});
    process.exit(1);
  });
}

const run = beginRun({
  lock,
  run: 'measure',
  serverResetsHourly: measuredServerResetsHourly(args, {
    rtaServer: () => RTA_CONFIG.server,
    resetsHourly: serverResetsHourly,
  }),
});

// The same net for a SIGNAL that the hooks above are for a throw, and it needs its own:
// `run-record.js`'s backstop is a `process.on('exit')` handler, which a signal-terminated
// process never reaches, and nothing can await inside one anyway. Without this a series
// stopped with Ctrl-C leaves the device claimed by a pid that no longer exists, and
// `npm run device:status` reports it busy for the rest of the lease.
//
// Pre-existing, and promoted from theoretical to routine by `measure:devices --sign-in`:
// that driver KILLS this child on a first interrupt (so a bare `kill` means what Ctrl-C
// means), so interrupting a matrix stranded a lock every time. Observed 2026-08-16: the
// next matrix run lost a whole RAM tier to a lock held by a dead process id.
//
// Releasing on the abandon path is deliberate, and `rta-run.js` states the reasoning this
// mirrors: the run is over either way, and leaving the LOCK behind too would wedge every
// other contender until the TTL expires, for no benefit.
let interrupting = false;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, async () => {
    // Never trap someone in an un-killable process. Nothing here is destructive to leave
    // (this tool does not write the registry), so a second signal exits at once.
    if (interrupting) process.exit(INTERRUPTED_EXIT);
    interrupting = true;
    console.log(`\n[measure] ${signal} — abandoning the series and releasing the device.`);
    socket?.destroy();
    // Folded as INTERRUPTED rather than left to the exit net, which would label an
    // operator's deliberate stop `crashed`. This is the same correction `rta-run.js` makes.
    run.close(RUN_OUTCOMES.INTERRUPTED);
    await lock.release().catch(() => {});
    // The value is unchanged; it is now IMPORTED rather than retyped, because the driver
    // reads it back through `wasInterrupted` to tell an operator's stop from a device
    // failure. Two literals in two files that must agree is the shape that drifts.
    process.exit(INTERRUPTED_EXIT);
  });
}

if (args.deploy) {
  // BUILD, then deploy. `deployRtaBuild()` sideloads the `build/` DIRECTORY and does not
  // produce it, and every bsconfig in the repo but `bsconfig-analysis.json` writes to that
  // same directory. So `build/` holds whatever npm script ran last, which may be a Rooibos
  // TEST build or a build from before the change being measured. Every sibling consumer
  // pairs the deploy with a build (`rta-run.js` builds for itself, `screenshots:capture`
  // runs `npm run build:prod && …` in its npm script); `measure` was the one entry point
  // that offered `--deploy` without one, and the flag's own help says "sideload first",
  // which nobody reads as "sideload whatever happens to be lying around".
  //
  // This is not hypothetical and it is not cheap: it cost four device runs and a build
  // inspection across two sessions. Once it shipped a build predating the instrumentation
  // being grounded (zero samples, blamed on the pattern), and once, straight after a
  // `npm run test:unit`, it shipped the TEST build, whose refusal message then advised
  // re-running with the `--deploy` that had caused it moments before.
  console.log('[measure] building this checkout ...');
  const built = spawnSync('npm', ['run', 'build'], { stdio: 'inherit', shell: false });
  if (built.status !== 0) {
    console.error('\n[measure] the build failed — refusing to deploy a stale `build/`.');
    run.close(RUN_OUTCOMES.BLOCKED);
    await lock.release();
    process.exit(1);
  }
  console.log('[measure] deploying (ENABLE_RTA) ...');
  await deployRtaBuild();
} else if (args.deployedBy) {
  // The advice below is wrong for this caller: it did not deploy because something else
  // deployed immediately before it, and `--deploy` here would sideload an arm the caller
  // did not choose (and is refused outright alongside `--enclosed-server`).
  console.log(`[measure] using the build ${args.deployedBy} just deployed`);
} else {
  console.log('[measure] using the build already on the device (pass --deploy to sideload)');
}

// ONE socket, held for the whole session (see trap 2 in the header).
const lines = [];
// Set by the socket callback below and reset per launch. Declared without an
// initializer because the only reads happen after a launch has reset it. An
// initial value here would be dead, and ESLint says so.
let lastMatchAt;
// The instant the current sample's window opens. Read by the socket callback, which
// runs outside the loop, so it cannot be a loop-local. `Infinity` until the first
// launch sets it: before that every arriving line is replay or setup traffic, and
// none of it may move the quiet clock.
let windowFrom = Infinity;
socket = net.createConnection(8085, host);
let buffered = '';
socket.on('data', (chunk) => {
  buffered += chunk.toString();
  const parts = buffered.split('\n');
  buffered = parts.pop();
  for (const line of parts) {
    const raw = line.replace(/\r+$/, '');
    lines.push({ at: Date.now(), raw });
    // Quiet-detection uses the registry's own matcher rather than a substring of
    // the pattern: the console carries a lot of unrelated traffic (`[http]` lines
    // arrive continuously during a load), so "something was printed" is not a
    // signal that the MEASUREMENT is still emitting.
    //
    // Gated on the same window the samples are, so a line the window excludes
    // cannot move the quiet clock either. Otherwise a straggler from the previous
    // launch would age the clock and cut this launch's watch short.
    if (Date.now() >= windowFrom && matchLine(measurement, raw)) lastMatchAt = Date.now();
  }
});
socket.on('error', (e) => console.error(`[measure] console socket: ${e.message}`));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Collect console lines emitted since `from`, as raw strings. */
const since = (from) => lines.filter((l) => l.at >= from).map((l) => l.raw);

// ─── Tier 1 + tier 2, at the session boundary ────────────────────────────────
// Read BEFORE any sample, and again after the last one. Never between a relaunch
// and the line being measured (see the guard's header for why ODC traffic stays
// out of the measured window). Fixed timing: a calibration arm's build has no on-device
// component to poll, and the sample loop below times its window from `exitMs`.
await hardRelaunch({ timing: 'fixed' });

/** Fold the run as a NON-sample, release everything, and exit. */
async function refuse(message) {
  console.error(`\n[measure] ${message}`);
  run.close(RUN_OUTCOMES.BLOCKED);
  socket.destroy();
  await lock.release();
  process.exit(1);
}

// Whether identity was OBSERVED here or asserted by the caller's enclosure. Recorded as
// a field on every run (see ADR 0030 and `enclosedServerIdentity`).
const identitySource = args.enclosedServer ? 'enclosed' : 'observed';

// The ODC precondition, checked as a precondition rather than surfacing as a stack
// trace 5 s into an unexplained timeout. This is the documented failure of the
// default mode (nothing guarantees the resident build was RTA-deployed), so it
// gets the sentence that says what to do about it.
let identityAtStart;
if (args.enclosedServer) {
  // The enclosed arm asserts the OPPOSITE precondition, and asserts it in both
  // directions exactly as `--no-server` does. An ODC that answers here means the device
  // is holding an RTA build, so this arm is not the arm it says it is, and the
  // calibration's whole delta is the presence of that component, so a mislabeled arm
  // does not produce a wrong-ish number, it produces two copies of the same arm and a
  // delta of zero. That is the confidently-wrong result this tool refuses.
  //
  // A raw TCP probe, not an ODC call (see `odcIsResident`). Trying an ODC call and
  // catching its failure is the obvious shape and it does not work: RTA retries the
  // refusal internally and rejects a cached promise later, with nobody attached, which
  // killed both plain-arm blocks of the first calibration run AFTER they had passed this
  // check.
  if (await odcIsResident(host)) {
    await refuse(
      '--enclosed-server says this arm has NO resident ODC component, but something is ' +
        `listening on port ${ODC_PORT}.\n` +
        '  The device is holding an RTA build, so this is not the arm it claims to be, and a\n' +
        '  calibration whose two arms are the same build reports a delta of zero for the\n' +
        '  best-looking reason. Deploy the non-RTA arm first — `measure-calibration.js` does.',
    );
  }
  console.log(
    '[measure] no resident ODC — identity asserted by ENCLOSURE (ADR 0030), never observed here.',
  );
  // Every field absent, which is the truth for this arm: nothing was read. `undefined`
  // rather than the declared value, so nothing downstream can mistake the declaration
  // for an observation. `provenance.server.url` below records null for the same reason.
  identityAtStart = {};
} else {
  try {
    identityAtStart = await readIdentity();
  } catch (e) {
    await refuse(
      `could not read identity over ODC: ${e.message}\n` +
        '  `npm run measure` reads the server identity over ODC, which is present only in an RTA\n' +
        '  deploy. Re-run with --deploy to sideload one, or point it at a device that has one.',
    );
  }
}

// A field ODC answered but could not find. `serverUrl` is fatal: tier 1 rests on
// it, and a series nobody can attribute to a server is not a series. The rest are
// reported and recorded as absent.
const missing = args.enclosedServer ? [] : missingIdentityFields(identityAtStart);
// Not consulted at all in the enclosed arm: `fatalIdentityFields` answers "ODC replied
// and could not find this field", and in that arm ODC was never asked. Feeding it an
// empty identity would refuse the run for the absence the flag exists to declare.
const fatal = args.enclosedServer
  ? []
  : fatalIdentityFields(identityAtStart, { expectNoServer: args.noServer });
if (fatal.length) {
  await refuse(
    `the app answered ODC but has no ${fatal.join(', ')} — there is no server on the node.\n` +
      '  A sample cannot be attributed to a server, so it is not a sample.\n' +
      '  If that is the state you MEANT to measure — `serverSelect` can only be reached with\n' +
      '  the server deleted — declare it with --no-server.\n' +
      '  (The other pre-login screen, `userSelect`, KEEPS the server, so it never lands here.)',
  );
}
if (missing.length) {
  // Under `--no-server` this is the DECLARED state rather than a surprise, so it is
  // not flagged with a warning glyph: the whole identity set is absent by definition
  // and saying "⚠ absent" about it would train the reader to ignore the real case.
  const note = args.noServer
    ? 'no server on the node — identity absent by declaration'
    : '⚠ identity fields absent';
  console.log(`[measure] ${note}, recorded as null: ${missing.join(', ')}`);
}

const expectedServer = args.enclosedServer || args.server || identityAtStart.serverUrl;
const tier1 = args.enclosedServer
  ? enclosedServerIdentity(args.enclosedServer)
  : checkServerIdentity(identityAtStart, args.server, {
      expectNoServer: args.noServer,
    });
const checkoutFlags = readCheckoutBuildFlags(manifestPath);
const provenance = {
  device: await readDeviceProvenance(host),
  // DERIVED, not assumed. `readIdentity()` above is pure ODC and it answered; the
  // on-device component exists only in a build deployed with `injectTestingFiles`,
  // whose staged manifest has `ENABLE_RTA=true`. So reaching this line is proof,
  // and it holds whether or not THIS invocation performed the deploy, which is
  // strictly more than the old `args.deploy ? true : null` could say, and it
  // replaces a `manifestFlags.ENABLE_RTA` that read `false` on every run.
  //
  // The enclosed arm derives the NEGATIVE the same way, off a probe that had to fail
  // for the run to get here: no component answered, so nothing was injected. Note
  // what that does and does not establish: it proves the ODC component is absent,
  // which is not by itself the manifest flag, because `injectTestingFiles: false`
  // leaves `ENABLE_RTA=true` staged (see `deployBuild`). The literal `bs_const` the
  // device was given is recorded by whoever performed the deploy, under
  // `provenance.deploy`; this field stays what it has always been, the running app's
  // answer about its own ODC.
  enableRta: !args.enclosedServer,
  // WHERE the identity above came from: observed here, or asserted by the reads the
  // caller took either side of this run (ADR 0030). A field rather than an inference
  // from `enableRta`, because a reader filtering for trustworthy provenance should not
  // have to know how the two relate.
  identitySource,
  // What this WORKING TREE would build. Not the device, unless `--deploy` put it
  // there, which is what `deployedFromCheckout` records instead of leaving a reader
  // to assume. `agreesWithDevice` is filled in after the series, once the app's own
  // `[debug=… perfTiming=…]` bracket has been seen.
  checkout: {
    appVersion: readAppVersion(manifestPath),
    manifestFlags: checkoutFlags,
    deployedFromCheckout: args.deploy,
    // WHO deployed it, when this run did not. Null on an ordinary run, where nobody can
    // say. Kept separate from `deployedFromCheckout` above, which is a claim about THIS
    // process and stays false however trustworthy the caller is.
    deployedBy: args.deployedBy ?? null,
    agreesWithDevice: null,
  },
  server: {
    // `?? null` rather than left undefined: `JSON.stringify` DROPS an undefined value,
    // so a no-server record would silently have no `url` key at all, which reads as
    // "this record predates the field", a different claim from "there was no server".
    // The siblings below already learned this; `url` was the one that had never been
    // absent, because until `--no-server` a run with no server could not complete.
    url: identityAtStart.serverUrl ?? null,
    id: identityAtStart.serverId ?? null,
    version: identityAtStart.serverVersion ?? null,
    apiVersion: identityAtStart.apiVersion ?? null,
  },
  userId: identityAtStart.userId ?? null,
};

console.log(
  `\n[measure] ${measurement.title} — n=${args.samples} on ${provenance.device.model} ` +
    `(${provenance.device.ramTier ?? 'RAM unknown'}, Roku OS ${provenance.device.osVersion})` +
    (args.arm ? ` · arm "${args.arm}"` : ''),
);
// Three states, not two. The enclosed arm read NOTHING, so `provenance.server` is null by
// design, and printing `server null (Jellyfin null)` for it is the log misnaming its own
// arm two lines after correctly announcing the enclosure. These logs are the evidence
// trail for a measurement; one that describes the wrong arm is worse than one that says
// nothing.
console.log(
  `[measure] app ${provenance.checkout.appVersion} · ` +
    (args.enclosedServer
      ? `server ${args.enclosedServer} — NOT read here, asserted by the caller's ` +
        'enclosing reads (ADR 0030)'
      : args.noServer
        ? 'NO SERVER on the node (asserted by --no-server)'
        : `server ${provenance.server.url} (Jellyfin ${provenance.server.version})`),
);
if (args.deployedBy) {
  // Not the resident-build warning: a caller that deployed this checkout immediately
  // before invoking this run is exactly the case that warning exists to flag, already
  // answered. Said out loud rather than silently skipped, so the log still records how
  // the device came to hold what it is holding.
  console.log(
    `[measure] build deployed by ${args.deployedBy} immediately before this run, from this checkout.`,
  );
} else if (!args.deploy) {
  console.log(
    '[measure] ⚠ measuring the build ALREADY on the device — the recorded appVersion/commit ' +
      'describe this checkout, not necessarily what ran (pass --deploy to make them the same thing).',
  );
}
if (navEntry) {
  console.log(
    `[measure] driving to "${navEntry.name}" after each relaunch, via tests/rta/screens.js` +
      (args.library ? ` (library ${args.library})` : ''),
  );
  if (navEntry.view) {
    // The functional suite seeds this screen's landing view so its capture is
    // deterministic. Nothing is seeded here, so the library opens on whatever view the
    // device last persisted. For most screens that changes the WORKLOAD (which is
    // recorded, and visible in a comparison). For the two music-detail screens it
    // changes WHICH SCREEN (both run the same nav and are told apart only by the
    // seeded landing), so there the variant the app stamps is the only thing that says
    // what was actually measured. Worth reading before quoting a music number.
    const musical = navEntry.view.collectionType === 'music';
    console.log(
      `[measure] ⚠ "${navEntry.name}" has a seeded landing view in the functional suite ` +
        `(${navEntry.view.collectionType}/${navEntry.view.landing}); nothing is seeded here, so ` +
        'the library opens on whatever view the device last persisted' +
        (musical
          ? ' — and for the music detail screens that decides WHICH screen you measured. Check ' +
            'the recorded `variant` before quoting this number.'
          : '.'),
    );
  }
  if (navEntry.setup || navEntry.viewer) {
    // The suite and the screenshot capture run the entry's `setup` (a fixed set of server
    // state, such as the demo user's favorites) and sign in its `viewer` account before the
    // nav; nothing here does.
    console.log(
      `[measure] ⚠ "${navEntry.name}" sets up server state or an account in the functional ` +
        'suite; nothing is set up or signed in for it here, so it measures the server as it is now.',
    );
  }
}
if (!measurement.grounded) {
  console.log(
    `[measure] ⚠ the ${measurement.id} pattern has never matched a real device line — ` +
      'treat a zero-sample result as an unverified pattern, not as a silent app.',
  );
}
if (tier1.noServer) {
  console.log(
    `[measure] tier 1: no-server state asserted — ${tier1.ok ? 'OK, no server on the node' : 'MISMATCH'}`,
  );
} else if (tier1.asserted) {
  console.log(`[measure] tier 1: server asserted — ${tier1.ok ? 'OK' : 'MISMATCH'}`);
} else {
  console.log(
    `[measure] ⚠ tier 1 did NOT assert a server (no --server given). Pinned ${expectedServer} ` +
      'for series consistency only.',
  );
}
if (tier1.asserted && !tier1.ok) await refuse(tier1.reason);

// ─── The series ──────────────────────────────────────────────────────────────
const windowMs = Number.isFinite(args.windowMs) ? args.windowMs : MAX_WINDOW_MS;
// The loop itself now lives in `measure-loop.js`, with everything impure injected, and is
// unit tested there. It used to be inline here, where nothing could reach it: this file claims
// the device on import, so the one layer every defect in this subsystem has been found in
// was the one layer with no tests. Same reason `measure-args.js` and `measure-selection.js`
// exist: the extraction bought TESTABILITY, and that is the whole of what it bought.
//
// It predicted two more callers (the multi-device driver, the ODC calibration harness) and
// got neither: both went out-of-process, spawning THIS file per unit of work, because a
// series needs far more than the loop. `measure-loop.js` has one caller and its own header
// records the correction. It is repeated here because the same wrong prediction was written in
// two places, and only one of them was fixed when it was found.
let samples;
// The operator-facing refusal a failed nav built, or null on a clean series. Kept
// rather than exited on, so the launches taken BEFORE the failure survive (see the
// catch below).
let navFailure = null;
// How many launches the series ACTUALLY took. Equal to what was asked for on every
// healthy run, and smaller on a truncated one, which is a distinction the reporting
// below cannot do without: every "n of m" line in this file was written when those two
// numbers could not differ, so a truncated series reported the launches that never
// happened as launches that emitted nothing.
let launchesTaken = args.samples;
try {
  ({ samples } = await runSeries(
    {
      sampleCount: args.samples,
      windowMs,
      quietMs: QUIET_MS,
      exitMs: RTA_CONFIG.exitMs,
      bootMs: RTA_CONFIG.bootMs,
      measurement,
      selector,
      navLabel: args.nav,
    },
    {
      now: Date.now,
      sleep,
      // Fixed timing: `runSeries` opens each window `exitMs` after it calls this.
      relaunch: () => hardRelaunch({ timing: 'fixed' }),
      nav: navEntry?.nav ? () => navEntry.nav(navContext) : null,
      // Publish this launch's window to the console reader: the socket callback gates its
      // own `lastMatchAt` write on `windowFrom`, so a window it has not been told about
      // would let setup traffic move the quiet clock. Zeroing the clock alongside it is
      // this reader's own hygiene, not something the loop needs: the loop ignores any
      // stamp older than the window it was handed.
      openWindow: (from) => {
        windowFrom = from;
        lastMatchAt = 0;
      },
      linesSince: since,
      lastMatchAt: () => lastMatchAt,
      log: console.log,
    },
  ));
} catch (e) {
  // The loop THROWS where it used to exit, so a matrix driver can lose one device without
  // killing the rest. The message is built at the throw site rather than here so it can be
  // asserted; nothing in this file can be, and a message assembled here from the error's
  // fields would have no gate at all.
  if (!(e instanceof NavFailedError)) throw e;
  // Nothing had been collected when the nav failed, so there is nothing to write down and
  // this refuses exactly as it always has. A record with no samples is not a record.
  if (!e.samples.length) await refuse(e.message);
  // Launches the device HAD taken before the failure. They are real samples of a real
  // device and the only thing that made the series stop was a LATER failure, so they are
  // carried through to the record rather than discarded with the run. The whole point of
  // the loop throwing rather than exiting is that a matrix survives losing one device, and
  // surviving it while dropping that device's good launches is half a job.
  //
  // The series is still a NON-sample: `usable` is false below, so the outcome is `blocked`,
  // no comparison will select the line (`selectSeries` excludes any outcome that is not a
  // pass), and the process still exits 1. What changes is that `3/30 cold samples` and the
  // reason the other 27 never happened are on disk instead of nowhere.
  samples = e.samples;
  navFailure = e.message;
  // `launchNumber` is 1-BASED and names the launch that FAILED, so the launches actually
  // taken are the ones before it. (`sample.launch` in the same module is 0-based; the
  // two are named differently for exactly this reason.)
  launchesTaken = e.launchNumber - 1;
  console.error(`\n[measure] ${e.message}`);
}

// ─── Close the boundary ──────────────────────────────────────────────────────
// The closing read must not be able to destroy the series. It is a 5 s-bounded ODC
// call arriving after every sample has been taken, and an unguarded throw here went
// to the `uncaughtException` handler, which releases the device and exits WITHOUT
// writing `measurements.jsonl`, discarding up to an hour of exclusive device time
// because a bookkeeping read timed out. That is the same defect that moved the run
// ledger out of `out/`, one layer up: a record that costs real time to produce must
// survive the failure of the thing that annotates it.
//
// A failed read is recorded as an unverifiable boundary, which is a NON-sample and
// not a pass, because the series cannot be shown to be one population.
let consistency;
if (args.enclosedServer) {
  // There is nothing to close the boundary WITH in this arm, and that is the whole
  // reason the enclosure exists. Recorded as an explicit `checked: false` rather than a
  // bare `ok: true`: a series that was never tested for drift and one that passed the
  // test must not read alike, and the value that establishes it lives on the caller's
  // `enclosure` field, which is also what decides whether this record is published at
  // all, so a line that reaches the ledger has had the question answered somewhere.
  consistency = {
    ok: true,
    checked: false,
    drifted: [],
    identitySource: 'enclosed',
    note:
      'no ODC in this arm, so drift could not be checked here. The enclosing observed ' +
      'reads are the check — see the `enclosure` field (ADR 0030).',
  };
} else {
  try {
    consistency = checkSeriesConsistency(identityAtStart, await readIdentity());
  } catch (e) {
    consistency = {
      ok: false,
      drifted: [],
      unreadable:
        `the closing identity read failed (${e.message}), so the series could not be ` +
        'shown to be one population. The samples below are kept; treat them as unverified.',
    };
    console.error(`\n[measure] ⚠ ${consistency.unreadable}`);
  }
}
if (!consistency.ok && consistency.drifted.length) {
  console.error(
    '\n[measure] ⚠ IDENTITY DRIFTED DURING THE SERIES — these samples are not one population:',
  );
  for (const d of consistency.drifted) {
    console.error(`  ${d.field}: ${JSON.stringify(d.from)} → ${JSON.stringify(d.to)}`);
  }
}

// ─── Which samples the report is about ───────────────────────────────────────
// All of this lives in `measure-selection.js`: pure, shared with `measure:compare`, and
// unit-tested. It used to live here, where nothing could reach it: `measure.js` claims
// the device on import, so the one layer every defect in this subsystem has been found in
// was the one layer with no tests. Same reason `measure-args.js` exists.
const analysis = analyseMounts(samples, selector);
const { observedVariants, observedComponents } = analysis;
const selectionRefusal = selectionRefusalFor(samples, selector, analysis);

const cold = selectionRefusal ? [] : selectColdSamples(samples, selector);

// Split by WHY a launch came back empty: nothing emitted at all, versus the named mount
// missing from a launch that otherwise recorded fine. See `launchAudit`.
//
// Over the launches the series actually TOOK, not the ones asked for. Those were the
// same number until a failed nav stopped counting as an exit: a run abandoned on launch 2
// of 30 audited against 30 and reported the 28 that never happened as "launches that
// emitted no complete sample at all", which points at the app or the build when the cause
// was a nav that never reached the screen. The audit's job is to split apart two failures
// that look alike; inventing a third would be the same defect it exists to prevent.
const { completeSamples, withoutAnySample, withoutNamedMount } = launchAudit(
  samples,
  selector,
  launchesTaken,
);

const medianOf = (raw) => {
  const v = raw.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (!v.length) return null;
  return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
};

const median = medianOf(
  cold.map((s) => s.timings[measurement.primary] ?? s.workload[measurement.primary]),
);

// A median for every timing the family emitted, each with the number of samples that
// actually carried it, not only the primary.
//
// This is what makes a multi-milestone family honest. A screen emits a paint time and a
// settle time; reporting only the primary would leave the second milestone with no
// number at all, and (worse) an optional line that stopped appearing would look
// exactly like one that was never declared. `n` beside each median is the difference
// between "settled at 3104 ms" and "settled at 3104 ms in three of five runs", and only
// the second of those can be acted on.
//
// Over `cold` alone, matching the primary: a later run in the same launch is a warm
// refresh and is recorded beside the cold sample, never folded into it (trap 3).
const timingKeys = [...new Set(cold.flatMap((s) => Object.keys(s.timings)))].sort();
const medians = Object.fromEntries(
  timingKeys.map((k) => {
    const values = cold.map((s) => s.timings[k]).filter((v) => Number.isFinite(v));
    return [k, { median: medianOf(values), samples: values.length }];
  }),
);

// How many cold samples carried each DECLARED line. The required lines are what
// `complete` already summarises; this exists for the optional ones, where a milestone
// can go missing without anything else in the record changing shape. Declared-line
// keyed rather than observed-line keyed, so a line that appeared in ZERO samples is
// reported as 0 rather than being absent from the report, which is the whole
// distinction between "unmeasurable" and "not asked for".
const lineCoverage = Object.fromEntries(
  measurement.lines.map((l) => [l.key, cold.filter((s) => s.lines.includes(l.key)).length]),
);

// Did the build that produced these samples agree with the checkout? The app's own
// bracket is authoritative (it came out of the running build), so a disagreement
// says the device is running something this checkout would not produce, which is
// the case where `checkout.appVersion` and `commit` describe the wrong artifact.
provenance.checkout.agreesWithDevice = buildFlagsAgree(
  samples.find((s) => s.buildFlags)?.buildFlags,
  checkoutFlags,
);
if (provenance.checkout.agreesWithDevice === false) {
  console.error(
    '\n[measure] ⚠ the build on the device does NOT match this checkout — its own ' +
      `[debug=… perfTiming=…] bracket disagrees with ${JSON.stringify(checkoutFlags)}. ` +
      'The recorded appVersion/commit describe the checkout, not what ran.',
  );
}

// A series with no cold sample is not a measurement of anything: the app emitted
// nothing the registry recognised (a build without `perfTiming`, a pattern that has
// never been grounded, a screen that never painted). Carried IN the record rather
// than left to a reader to infer from `coldSamples: 0`, because this file is the
// one with a reader coming and it has to be self-describing about whether a line is
// usable. Same partition, same vocabulary as the run ledger.
// A run whose samples cannot be attributed to ONE screen is not a measurement of that
// screen, so it folds as a NON-sample exactly like a drifted identity. The samples are
// still written (they are real loads, and `--component` / `--variant` can select one on
// a re-read), but nothing is published from them.
// A series the nav cut short is a NON-sample for the same reason a drifted identity is:
// the samples are real, and the SERIES is not the one that was asked for. `n` of the
// launches requested never happened, so a median over what survived is a median over a
// population nobody chose.
const usable = !navFailure && consistency.ok && cold.length > 0 && !selectionRefusal;
const outcome = usable ? RUN_OUTCOMES.PASSED : RUN_OUTCOMES.BLOCKED;

// A series that matched NOTHING has to say what the console did carry, or the two
// causes are indistinguishable from the outside: a pattern that is wrong, and an app
// that is silent. Reporting only "0 samples" leaves whoever reads it to re-run the
// whole series by hand with a socket open, which is the manual procedure this tool
// exists to retire, reintroduced at exactly the moment the tool is least useful.
//
// Written to the run dir rather than the accumulator: it is a diagnostic for ONE failed
// run, not a series anyone will join later, and each failed run overwrites it anyway.
// Only on the zero-sample path, so a healthy series never pays for it.
//
// Keyed on whether the pattern MATCHED, not on whether a sample was SELECTED. Those come
// apart on a selection refusal: the samples are all there and all complete, and no cold
// sample was chosen because the operator has not yet said which mount they meant.
// Keying on `cold` sent that case down every zero-sample diagnostic in this file: "none
// matched the pattern", "n launches produced no complete sample", and a hint to re-run
// with `--deploy` because the resident build probably predates the instrumentation.
// Four complete samples were sitting in the record while it said all three.
if (!completeSamples.length && lines.length) {
  const dumpPath = path.join(run.dir, 'console-window.log');
  // The run dir has to be created here, exactly as the accumulator's write does below.
  // `--deploy` runs `npm run build`, which is `rimraf build/ out/`, so the deploy
  // DELETES the directory this dump writes into, and the write then throws ENOENT into
  // the `uncaughtException` handler: the tool dies, and the run records as `crashed`.
  // That lands on the one combination the dump exists to serve (a `--deploy` of new
  // instrumentation that emitted nothing), where it destroys the console capture that
  // is the only evidence of why. Found by dogfooding the dump to answer an unrelated
  // question, not by review.
  fs.mkdirSync(path.dirname(dumpPath), { recursive: true });
  fs.writeFileSync(
    dumpPath,
    lines.map((l) => `${new Date(l.at).toISOString()} ${l.raw}`).join('\n') + '\n',
  );
  console.error(
    `[measure] the console carried ${lines.length} line(s) and none matched ${measurement.id}. ` +
      `Verbatim, with timestamps: ${path.relative(repoRoot, dumpPath)}`,
  );
}

const endedAt = new Date().toISOString();
const record = {
  measurement: measurement.id,
  title: measurement.title,
  grounded: measurement.grounded,
  primary: measurement.primary,
  // WHICH SCREEN, and WHICH side of a comparison this is. Both are selection keys for
  // tier 3 and neither can be recovered afterwards.
  //
  // Precedence: the FAMILY's declared screen, then `--nav`, then `--screen`. `--nav` is
  // EVIDENCE rather than an assertion (the tool drove there, and the nav's own waitFor
  // gate gave up if the screen never rendered), which is why it outranks the flag a
  // human types and nothing checks.
  //
  // Not the app's own name, by design: the app knows its COMPONENT (`itemDetails`),
  // which backs every `*Details` entry in the screen registry, and it cannot know
  // which of them was navigated to. Recording that as `screen` cost real discriminating
  // power: a `movieDetails` arm and a `seriesDetails` arm both read `itemDetails` and
  // passed `measure:compare`'s mixed-population gate cleanly, which is strictly worse
  // than the operator-typed `--screen` it replaced. The component is recorded below,
  // under its own name.
  screen: measurement.screen ?? args.nav ?? args.screen ?? null,
  // The component the app named, and which KIND of thing it loaded. Promoted from the
  // samples to the record because they are selectors: `measure-compare.js` has read
  // `record.variant` since it was written and nothing had ever written it, so the one
  // field that can separate two item types on one component was dead on arrival.
  //
  // Both of these are NULL on a refusal, including when the operator NAMED one. That
  // ordering is the point: a flag is advertised as checkable evidence, so on the one path
  // where the check FAILED (`--component X matched no sample`), recording X anyway would
  // turn it back into the bare assertion that `--screen` is criticized for in the
  // precedence note above. `selectionRefusal` and the `observed*` lists below say what
  // really ran.
  //
  // Naming the first sample instead would be the same wrong answer the median refuses to
  // publish, written into the field a comparison selects on: a launch that mounted
  // `itemDetails` and then `videoPlayer` would record `component: "itemDetails"`.
  component: selectionRefusal ? null : recordMountIdentity(samples, selector).component,
  // `screenVariant`, not `variant`: `runProvenance()` already spreads a `variant` of its
  // own (`process.env.npm_lifecycle_event`, that is, WHICH NPM SCRIPT launched the run), and
  // it is spread BELOW this, so a field named `variant` here is silently overwritten by
  // the string "measure". Caught on hardware: the record read `variant: "measure"` while
  // the samples plainly carried `Series` and `Season`. Two unrelated senses of one word,
  // one of them relied on by the run ledger, so the new one takes the distinct name.
  // Derived from the NAMED component's samples (see `recordMountIdentity`).
  screenVariant: selectionRefusal ? null : recordMountIdentity(samples, selector).screenVariant,
  // How the screen was reached, and against which library. Neither is recoverable after
  // the fact, and on the server that motivated `--library` (four movie libraries) a
  // comparison cannot otherwise show that both arms opened the same one.
  nav: args.nav ?? null,
  library: args.library ?? null,
  arm: args.arm ?? null,
  // The same selection keys the run ledger carries, so a comparison can pick its
  // two arms out of this file alone rather than joining it against `runs.jsonl`
  // on a timestamp.
  ...runProvenance(),
  // Whether tier 3 may use this line at all, without a join it is designed not to
  // need. Note the two files have different cardinality BY DESIGN (a run refused
  // by tier 1 writes a `runs.jsonl` line and no measurement record at all), so this
  // is not a duplicate of the ledger's outcome; it is this file's own verdict on
  // its own line.
  outcome,
  // The RUN's window, and whether it straddled the top of an hour. `runProvenance`
  // carries `startedAt` but nothing closed the window, so a reader could not tell a
  // 40-second run from a 40-minute one, and a comparison whose arms are hours apart
  // is exactly the aliasing the interleave rule exists to prevent. Same flag, same
  // reason and the same helper as the run ledger's.
  //
  // The RUN's, not the SERIES': `startedAt` is stamped by `beginRun` above, so this
  // window also covers the deploy and the tier-1 / tier-2 reads that precede the
  // first launch. Per-SAMPLE instants are what tier 3 orders arms by (see
  // `launchAt`), and they are the ones that describe the sampling itself.
  endedAt,
  crossedHourBoundary: crossesHourBoundary(runProvenance().startedAt, endedAt),
  serverResetsHourly: runServerResetsHourly(),
  tier1: { ...tier1, pinned: expectedServer ?? null },
  seriesConsistency: consistency,
  provenance,
  requested: args.samples,
  // …and how many were actually taken. Equal to `requested` on every healthy run; smaller
  // when `navFailure` stopped the series. Carried so a reader can see the truncation as a
  // number rather than by parsing a refusal message.
  launchesTaken,
  // Why no median, when there is none. `coldSamples: 0` alone cannot tell "the app
  // emitted nothing" from "the app emitted several screens and nobody said which".
  selectionRefusal,
  // …and neither can tell either of those from "the series stopped early". Its own field
  // rather than folded into `selectionRefusal`, because they are different failures with
  // different next steps: a selection refusal is answered by naming a mount on a re-read
  // of THIS record, while a nav failure means the device never reached the screen and the
  // launches it did take are all there will ever be. Null on every healthy run.
  navFailure,
  // BOTH halves of what the app stamped, because both halves of `component` /
  // `screenVariant` can be nulled by a refusal, and a record whose selection field is
  // null with no list beside it cannot say what it saw without re-deriving from
  // `samples`. `observedVariants` shipped first and `observedComponents` did not, which
  // left the component half of a two-component record silent in exactly the case that
  // made two-component records possible.
  observedVariants,
  observedComponents,
  coldSamples: cold.length,
  median,
  medians,
  lineCoverage,
  samples,
};

// Under the device state root's `measure/` (`measurementsLedgerPath()`), not `run.dir`. `beginRun` hands back a directory
// under `out/`, and every `build*` script but `build:analysis` opens with `rimraf out/`,
// so a series that took an hour of exclusive device time would be destroyed by the
// next build, which is exactly the defect that moved the run ledger out of `out/` in
// the first place. The console dump above can live there because each failed run
// overwrites it anyway; an accumulator cannot.
//
// One JSON line per SERIES (not per sample): the series is the unit a comparison
// pairs, and tier 3 reads this the way `flake-baseline.js` reads `runs.jsonl`.
//
// …unless the caller asked for it somewhere else. `--record-to` hands the assembled
// record over instead of publishing it, for a caller that cannot yet know whether the
// series may be published: the ODC calibration learns that from a bracket read which
// necessarily happens after this process exits. It is a HAND-OFF, not a second copy: the
// ledger gets nothing here, so there is no window in which an unverified line is
// readable, and the caller is the one that appends.
const outPath = args.recordTo ?? measurementsLedgerPath();
fs.mkdirSync(path.dirname(outPath), { recursive: true });
if (args.recordTo) {
  fs.writeFileSync(outPath, `${JSON.stringify(record)}\n`);
} else {
  fs.appendFileSync(outPath, `${JSON.stringify(record)}\n`);
}

if (selectionRefusal) {
  console.error(`\n[measure] ⚠ NO MEDIAN PUBLISHED — ${selectionRefusal}`);
  console.error(
    `[measure]   ${samples.length} sample(s) were recorded and are in the record; nothing is lost.\n` +
      '[measure]   Refused rather than picked by position: for a chained navigation the first\n' +
      '[measure]   mount is the screen you passed THROUGH, not the one you asked for.',
  );
}
console.log(
  `\n[measure] ${measurement.primary} median ${withUnit(median, unitFor(measurement.primary, measurement))} over ${cold.length}/${launchesTaken} cold samples` +
    (args.component ? ` · component ${args.component}` : '') +
    (args.variant ? ` · variant ${args.variant}` : ''),
);
// Every other timing the family emitted, each with its own sample count. Printed
// rather than left in the record because the second milestone is the reason a
// multi-line family exists, and a number nobody sees on the terminal is a number
// nobody checks.
for (const key of timingKeys) {
  if (key === measurement.primary) continue;
  const { median: m, samples: n } = medians[key];
  console.log(
    `[measure] ${key} median ${withUnit(m, unitFor(key, measurement))} over ${n}/${cold.length} cold samples` +
      (n < cold.length ? '  ⚠ absent from some samples — reported, not averaged away' : ''),
  );
}
// How much of this number the INSTRUMENT is. Printed whenever the family can emit it,
// including when it did not: a `screen-load` series with no `instrumentUs` is an app
// older than the field or a build that emitted nothing, and reporting that as silence
// would let the one case worth investigating look identical to a clean run.
//
// Said on the terminal rather than left in the record for the reason the per-field
// medians above are: this is the number that decides whether a published figure needs
// the instrument subtracted from it, and a reader should not have to do the division
// by hand to find out.
if (declaredFields(measurement).includes('instrumentUs')) {
  const share = instrumentShare(medians.instrumentUs?.median, medians.settledMs?.median);
  console.log(
    share === null
      ? '[measure] instrument share: not computable — needs both instrumentUs and settledMs ' +
          'medians (a screen that never settled has no wall clock to be a fraction of)'
      : `[measure] instrument share: the ledger itself accounts for ${(share * 100).toFixed(2)}% ` +
          'of settledMs — measured per sample, not assumed',
  );
}
const missingLines = measurement.lines.filter((l) => lineCoverage[l.key] < cold.length);
if (cold.length && missingLines.length) {
  console.log(
    `[measure] ⚠ line coverage: ${missingLines
      .map((l) => `${l.key} ${lineCoverage[l.key]}/${cold.length}`)
      .join(' · ')} — a milestone the app did not emit is NOT the same as one it emitted as zero.`,
  );
}
// Relative only while it IS relative: `--record-to` usually points at a temp dir, and
// `path.relative` renders that as a ladder of `../` nobody can paste anywhere.
const shownPath = outPath.startsWith(repoRoot) ? path.relative(repoRoot, outPath) : outPath;
console.log(
  args.recordTo
    ? `[measure] record HELD for the caller (not published): ${shownPath}`
    : `[measure] record: ${shownPath}`,
);
// Said again at the end, because the refusal itself printed before the whole series
// report and a truncated series' numbers otherwise read exactly like a complete one's.
if (navFailure) {
  console.error(
    `[measure] ⚠ THE SERIES WAS CUT SHORT — ${launchesTaken} of the ${args.samples} launches ` +
      'you asked for were taken. Those samples are real and are recorded, but the run folds ' +
      'as `outcome: "blocked"` and no comparison will select it.',
  );
}
// Two warnings, because they are two different failures with two different next steps,
// and one count cannot carry both. A launch that emitted NOTHING points at the build or
// the pattern; a launch that emitted fine but lacked the mount you NAMED points at that
// screen: a playback that never reached its first frame while the details screen it
// walked through recorded perfectly. Collapsing the second into the first hides it behind
// a healthy-looking sample count, which is the opposite of this file's posture.
if (withoutAnySample > 0) {
  console.log(
    `[measure] ⚠ ${withoutAnySample} launch(es) emitted no complete sample at all — reported, not dropped.`,
  );
}
if (withoutNamedMount > 0) {
  console.log(
    `[measure] ⚠ ${withoutNamedMount} launch(es) emitted samples but NOT the mount you named ` +
      `(${[args.component, args.variant].filter(Boolean).join(' / ')}) — that screen did not ` +
      'complete on those launches; the others did.',
  );
}
if (!completeSamples.length) {
  console.error(
    `[measure] ⚠ NO cold sample in the whole series — recorded as \`outcome: "${outcome}"\`.` +
      (measurement.grounded
        ? ' Check that the build on the device was compiled with perfTiming=true.'
        : ` The ${measurement.id} pattern has never matched a real device line, so this is at ` +
          'least as likely to be the pattern as the app.'),
  );
  // The FIRST thing to suspect on a zero-sample run, said first, because the guard
  // that would normally answer it cannot: `agreesWithDevice` is derived from the
  // `[debug=… perfTiming=…]` bracket carried BY A SAMPLE, so a run with no samples
  // records it as `null`. The check meant to catch "the device is not running this
  // checkout" is blind in exactly the case that most needs it, and no amount of
  // reading the record afterwards recovers the answer.
  //
  // Not hypothetical: this cost three consecutive runs and a build inspection to
  // diagnose. Newly-added instrumentation is precisely the case where the resident
  // build and the checkout differ, and `--deploy` is the one-word fix.
  //
  // Note what would not have helped, which is why the hint is worth its lines: the
  // flags AGREED. `agreesWithDevice` compares `bs_const` only, so a device running an
  // older build of the same flavor reads as agreeing. It cannot see stale code, only
  // a stale flavor.
  if (!args.deploy) {
    console.error(
      '[measure] ⚠ this run did NOT deploy, so it measured whatever build was already resident.\n' +
        '  If the instrumentation you are measuring is new in this checkout, the device is very\n' +
        '  likely running a build that predates it. Re-run with --deploy before concluding the\n' +
        '  pattern or the app is at fault — `agreesWithDevice` cannot tell you, because it is\n' +
        '  derived from a sample and there were none.',
    );
  }
}

// A series whose identity drifted, or which produced no sample at all, is not a
// sample of anything, so it folds as a NON-sample rather than a failure: the same
// partition `run-record.js` applies to a run blocked by a broken dependency.
run.close(outcome);
socket.destroy();
await ecp.sendLaunchChannel({ channelId: 'dev', verifyLaunch: false }).catch(() => {});
await lock.release();
process.exit(usable ? 0 : 1);
