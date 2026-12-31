/**
 * scripts/capture-screenshots.js: store-screenshot generator (#621).
 *
 * The reusable RTA layer (device driver, nav/wait steps, registry seeds, the
 * Jellyfin demo helpers, and the screen registry) lives under tests/rta/ and is
 * shared with the RTA functional tests. THIS script is the store-specific
 * orchestrator on top of it: it captures the full per-language matrix, composites
 * the real in-film frame behind the OSD (the video plane can't be screenshotted),
 * and emits the website manifest.
 *
 * Output: the gallery locale's folder holds every screen and every other locale's
 * folder holds only the store screens, so the website reads <screenshots clone>/<locale>/
 * with no fallback logic:
 *   <screenshots clone>/<locale>/<screen>.webp  one lossy WebP (quality 95) per screen, per language
 *   <screenshots clone>/screenshots.json        manifest: locales + screen order
 * Language-agnostic screens (capture.scope === 'shared') are captured ONCE then
 * copied into each locale folder that keeps them.
 *
 * Store screenshots are captured from the PROD build (release branding, what
 * ships). RTA's deploy flips the manifest ENABLE_RTA on regardless of build
 * flavor, so prod works fine. Device creds: .env (ROKU_IP / ROKU_PASSWORD). The
 * device captures JPEG; we convert to lossy WebP at 95. Each store screen's device frame is
 * also kept in <screenshots clone>/store/<locale>/ for `npm run screenshots:store`.
 *
 *   npm run screenshots:capture            # build:prod + deploy + capture (store default)
 *   npm run screenshots:capture:dev        # dev build instead of prod
 *   npm run screenshots:capture:fast       # no build/deploy: re-capture against the deployed build
 *   node scripts/capture-screenshots.js --languages=fr --screens=home   # subset (add DEPLOY=1 to deploy first)
 *
 * ============================ MAINTENANCE ============================
 * Capture server / hero movie / seek position / locales live in tests/rta/config.js
 * (RTA_CONFIG), shared with the functional tests. The screen list lives in
 * tests/rta/screens.js. This file only owns the store layer (matrix, backdrop,
 * manifest). To capture a new screen, add it to tests/rta/screens.js.
 * ====================================================================
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

import { acquireDeviceLock } from './device-lock.js';
import { beginRun, RUN_OUTCOMES } from './run-record.js';
import { setFailureContext } from '../tests/rta/lib/diagnostics.js';
import {
  RTA_CONFIG,
  ServerSettingError,
  isPrivateServer,
  serverResetsHourly,
} from '../tests/rta/config.js';
import {
  ecp,
  odc,
  device,
  setupRtaEnv,
  deployRtaBuild,
  hardRelaunch,
} from '../tests/rta/lib/driver.js';
import { getVal, sleep, waitFor } from '../tests/rta/lib/steps.js';
import { stillTitles } from '../tests/rta/lib/still-titles.js';
import { waitImagesPainted } from '../tests/rta/lib/images.js';
import {
  authenticate,
  findMovie,
  getBuffer,
  getJson,
  getLibraries,
  libraryIdFor,
} from '../tests/rta/lib/jellyfin.js';
import { filmWith } from '../tests/rta/lib/detail-content.js';
import {
  seedHome,
  seedUserSelect,
  forgetUnlistedUsers,
  seedServerSelect,
  seedLibraryLanding,
  assertSeedTookEffect,
} from '../tests/rta/lib/seed.js';
import { snapshotRegistry, restoreRegistry } from '../tests/rta/lib/registry.js';
import { firstUnmetRequirement, withScreenState, SCREENS, GROUPS } from '../tests/rta/screens.js';
import {
  assertRegistry,
  galleryScreens,
  nonGalleryNames,
  STORE_FRAME_EXTS,
  storeFrameDir,
  frameExt,
  manifestScreens,
  resolveScreenshotsDir,
  captureServerPlan,
  runGit,
} from './lib/screenshot-gallery.js';
import { generateIndex } from './screenshots-index.js';
import { summarizeSkips } from './lib/capture-skips.js';
import { installRestoreOnStop } from './lib/restore-on-stop.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, '..');

// Store-specific config = the shared RTA config + the output location. The descriptors are
// copied rather than spread: a spread reads `server`, which throws with no server set, and
// `--regen` needs none.
const CONFIG = Object.defineProperties(
  { outDir: null }, // the screenshots clone, set at the top of main()
  Object.getOwnPropertyDescriptors(RTA_CONFIG),
);

// Committed screenshots are lossy WebP at 95, from the device's JPEG. screenshots-store.js
// does not decode them: it ships the device frames kept in the clone's
// store/ folder, so the store listing never takes the gallery's lossy step. To keep the
// repo lean, only GALLERY_LOCALE holds the full screen set; other store locales hold only the store
// screens (a full per-language gallery isn't worth the weight). See docs/dev/rta-tests.md.
// Lossy at 95 because the device frame is already a JPEG; q90 visibly softens small UI
// marks such as the watched check. See decision `screenshot-lossy-webp-store-frames`.
const GALLERY_WEBP = { quality: 95, effort: 6 };

const GALLERY_LOCALE = CONFIG.languages.includes('en_US') ? 'en_US' : CONFIG.languages[0];

function parseArgs() {
  const args = Object.fromEntries(
    process.argv.slice(2).map((a) => {
      const m = a.match(/^--([^=]+)=(.*)$/);
      return m ? [m[1], m[2]] : [a.replace(/^--/, ''), true];
    }),
  );
  const screens = args.screens
    ? String(args.screens).split(',')
    : galleryScreens(SCREENS).map((s) => s.name);
  const notGallery = nonGalleryNames(SCREENS, screens);
  if (notGallery.length) {
    // eslint-disable-next-line no-restricted-syntax -- fail-fast, cause already named
    throw new Error(
      `--screens names screens that are not in the gallery (not capture.eligible, or unknown): ${notGallery.join(', ')}. ` +
        'Capture those with RTA_CAPTURE=1 npm run test:rta.',
    );
  }
  return {
    languages: args.languages ? String(args.languages).split(',') : CONFIG.languages,
    screens,
    deploy: process.env.DEPLOY === '1',
    // Rebuild the manifest + README index from the files already on disk, no device.
    regen: process.argv.includes('--regen'),
  };
}

/**
 * Build the image to stand in for the (un-capturable) video frame on the osd
 * screen: the ACTUAL full-resolution frame at the target's position, extracted from
 * the direct video stream with ffmpeg. `-ss` before `-i` does an HTTP fast-seek,
 * so ffmpeg only fetches a small chunk near the timestamp (not the whole file).
 * This gives a crisp 1080p frame: trickplay tiles (320x180) are too low-res to
 * upscale cleanly. Falls back to the promo backdrop if ffmpeg/extraction fails.
 * Returns a JPEG Buffer (or null).
 */
async function prepareBackdrop(session, target) {
  const streamUrl =
    `${session.serverUrl}/Videos/${target.heroId}/stream` +
    `?static=true&mediaSourceId=${target.heroId}&api_key=${session.token}`;
  const out = path.join('/tmp/rta-shots', `frame-${target.heroId}-${target.seekSeconds}.jpg`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-nostdin',
        '-loglevel',
        'error',
        '-ss',
        String(target.seekSeconds),
        '-i',
        streamUrl,
        '-frames:v',
        '1',
        '-q:v',
        '2',
        '-y',
        out,
      ],
      { timeout: 90000 },
    );
    if (fs.existsSync(out) && fs.statSync(out).size > 0) {
      // The on-device Poster render + the device's JPEG screenshot encode soften
      // the image; a mild unsharp mask pre-compensates so the captured osd frame
      // stays crisp.
      return await sharp(out).sharpen({ sigma: 1.5 }).jpeg({ quality: 95 }).toBuffer();
    }
  } catch (e) {
    console.log(
      `  ffmpeg frame extraction failed (${String(e.message).split('\n')[0]}); using promo backdrop`,
    );
  }
  if (target.backdropUrl) return await getBuffer(target.backdropUrl, {}).catch(() => null);
  return null;
}

/**
 * Stand in for the (un-capturable) video frame on the osd screen.
 *
 * Roku's developer screenshot only captures the SceneGraph graphics plane; the
 * decoded video lives on a separate hardware plane that reads back as pure black
 * (documented Roku limitation). So we push the real in-film frame (see
 * prepareBackdrop) to the device's tmp: sandbox and inject a graphics-plane
 * Poster of it into `#captionGroup` (the player's FIRST child, so it renders
 * BEHIND the OSD overlay) to fill that black area. tmp: is cleared on each
 * relaunch, so we (re)write it here, right before use. Each screen's frame has a name of its
 * own: under a shared one, the Roku drew an earlier screen's frame again.
 *
 * `#captionGroup` is translated to [960,1020] (subtitle anchor), so the Poster
 * is offset by the inverse to sit at screen origin and fill 1920x1080. The player hides the
 * group when it turns subtitles off, so it is shown here. A frame that cannot be drawn throws,
 * and `captureScreen()` tries again, so no picture is kept with black behind it.
 */
async function injectBackdrop(buf, name) {
  // eslint-disable-next-line no-restricted-syntax -- names its cause; no device state would add to it
  if (!buf) throw new Error(`no film frame to draw behind ${name}`);
  const devicePath = `tmp:/rtaBackdrop-${name}.jpg`;
  await odc.writeFile({ path: devicePath, binaryPayload: buf });
  await odc.createChild({
    base: 'scene',
    keyPath: '#captionGroup',
    subtype: 'Poster',
    fields: {
      id: 'rtaBackdrop',
      uri: devicePath,
      width: 1920,
      height: 1080,
      translation: [-960, -1020],
      loadDisplayMode: 'scaleToZoom',
    },
  });
  await odc.setValue({ base: 'scene', keyPath: '#captionGroup.visible', value: true });
  // Wait for the image to decode so it's painted at capture time.
  await waitFor('#rtaBackdrop.loadStatus', (s) => s === 'ready', {
    timeout: 15000,
    interval: 500,
    label: 'backdrop image load',
  });
}

/**
 * Show the overhang's SyncPlay icon enabled and badged ("a group to join") on every screen
 * that has the cluster, so the store and gallery images draw the eye to SyncPlay.
 *
 * The public demo is HTTPS without the JellyRock plugin, so the app shows the icon disabled
 * there, and `syncPlayMenu.iconFor()` never badges a disabled icon. The app is left to settle
 * first: the icon appears only once the push status is known (`iconFor`'s `shown`), and a
 * status that lands after the override would redraw over it, or capture it hidden. Then the
 * icon's own fields are set, so the app draws its real enabled-and-badged state. The scene
 * redraws the icon only on a screen, membership or push-status change, and group polling is
 * off while the status is unavailable, so the override holds until the capture.
 */
async function showSyncPlayBadge() {
  if ((await getVal('#overhang.isClusterVisible')) !== true) return;
  await waitFor('#overhang.#cluster.#syncplayIcon.isDisabled', (v) => typeof v === 'boolean', {
    timeout: 20000,
    interval: 500,
    label: 'SyncPlay icon shown (push status known)',
  });
  const icon = '#overhang.#cluster.#syncplayIcon';
  // isDisabled first: the icon hides its badge while disabled.
  await odc.setValue({ base: 'scene', keyPath: `${icon}.isDisabled`, value: false });
  await odc.setValue({ base: 'scene', keyPath: `${icon}.hasBadge`, value: true });
}

/**
 * Draw a made account (a screen's `viewer`) under the name of the account it stands in for. Its
 * own name is a long mark the tests find it by. A screen that shows no name stays as it is.
 */
async function showStandInName(ctx, username) {
  if (!ctx.viewer || !(await getVal('#overhang.currentUser'))) return;
  await odc.setValue({ base: 'scene', keyPath: '#overhang.currentUser', value: username });
}

/**
 * Wait for the splash uri before a capture. The user picker returns from its
 * readiness gate before the splash arrives: `UserSelect.loadSplashscreen()` fetches the branding
 * config and only then sets the backdrop uri. The app's own `isSplashscreenEnabled` cannot say
 * "not fetched yet" (an unset boolean field reads false), so the script asks the server what the
 * app is about to be told. An enabled splash makes the uri a required wait; a disabled one
 * leaves the uri empty and there is nothing to wait for. The server picker loads no splash.
 * The backdrop's load and fade-in are waited for by the image check in `capture()`, which asks
 * each `BackdropFader` its `imageSettled()`, and that check cannot see a backdrop with no uri yet.
 */
async function waitSplashUri(screen, serverUrl) {
  if (screen.state === 'userSelect') {
    const branding = await getJson(`${serverUrl}/Branding/Configuration`, {});
    if (branding.SplashscreenEnabled === true) {
      await waitFor('#imageFader.uri', (v) => typeof v === 'string' && v !== '', {
        timeout: 15000,
        interval: 250,
        label: 'splashscreen uri set (server has it enabled)',
      });
    }
  }
}

/**
 * Capture the current screen to <screenshots clone>/<folder>/<name>.webp (device JPEG to lossy
 * WebP at 95). With `keepFrame`, also keep the device frame in <screenshots clone>/store/<folder>/.
 */
async function capture(name, folder, { keepFrame = false, spinner = false } = {}) {
  // Guard: a visible scene spinner means the screen is still loading, so the shot would
  // show the spinner instead of the content. Throw so captureScreen retries the whole nav. A
  // screen whose picture is of the spinner says so (`capture.spinner`), and must have one.
  if (((await getVal('#spinner.visible')) === true) !== spinner) {
    // eslint-disable-next-line no-restricted-syntax -- fail-fast, cause already named
    throw new Error(`capture of ${folder}/${name} refused: #spinner.visible is ${!spinner}`);
  }
  const tmp = path.join('/tmp/rta-shots', `${folder}-${name}`);
  fs.mkdirSync(path.dirname(tmp), { recursive: true });
  // Guard: an image on screen that has not painted would capture a blank tile or icon. A
  // timeout throws, so captureScreen retries the nav.
  await waitImagesPainted(`${folder}/${name}`);
  await stillTitles();
  const shot = await device.getScreenshot(tmp);
  // Guard: a pure-black capture is always a failure (for example, the trickplay bar
  // auto-closed before the shot, leaving only the un-capturable video plane).
  // Throw so captureScreen retries the whole nav instead of saving a black PNG.
  const stats = await sharp(shot.path).stats();
  const maxChannel = Math.max(...stats.channels.map((ch) => ch.max));
  if (maxChannel < 8) {
    // A fail-fast whose cause is already named: it reports the measured channel max,
    // and `captureScreen` catches it to retry the whole nav. A retry signal, not a
    // timeout with unexplained state.
    // eslint-disable-next-line no-restricted-syntax -- fail-fast, cause already named
    throw new Error(`capture of ${folder}/${name} is essentially black (max=${maxChannel})`);
  }
  const destDir = path.join(CONFIG.outDir, folder);
  fs.mkdirSync(destDir, { recursive: true });
  const dest = path.join(destDir, `${name}.webp`);
  await sharp(shot.path).webp(GALLERY_WEBP).toFile(dest);
  console.log(`  captured ${path.relative(repoRoot, dest)} (from ${shot.format})`);
  if (keepFrame) {
    // The file extension can disagree with the content, so name the frame by its content.
    const ext = frameExt((await sharp(shot.path).metadata()).format);
    const frameDir = path.join(storeFrameDir(CONFIG.outDir), folder);
    fs.mkdirSync(frameDir, { recursive: true });
    for (const e of STORE_FRAME_EXTS)
      fs.rmSync(path.join(frameDir, `${name}.${e}`), { force: true });
    const frame = path.join(frameDir, `${name}.${ext}`);
    fs.copyFileSync(shot.path, frame);
    console.log(`  kept store frame ${path.relative(repoRoot, frame)}`);
  }
}

/** Copy a store screen's kept device frame from one locale's frame folder to another's. */
function copyStoreFrame(name, fromLocale, toLocale) {
  const fromDir = path.join(storeFrameDir(CONFIG.outDir), fromLocale);
  const ext = STORE_FRAME_EXTS.find((e) => fs.existsSync(path.join(fromDir, `${name}.${e}`)));
  if (!ext) {
    // eslint-disable-next-line no-restricted-syntax -- fail-fast, cause already named
    throw new Error(`no kept store frame for ${fromLocale}/${name} to copy to ${toLocale}`);
  }
  const toDir = path.join(storeFrameDir(CONFIG.outDir), toLocale);
  fs.mkdirSync(toDir, { recursive: true });
  for (const e of STORE_FRAME_EXTS) fs.rmSync(path.join(toDir, `${name}.${e}`), { force: true });
  fs.copyFileSync(path.join(fromDir, `${name}.${ext}`), path.join(toDir, `${name}.${ext}`));
}

/**
 * Write the screenshots.json manifest: the contract the website (jellyrock.app)
 * reads. The `galleryLocale` folder contains every screen and the other locale
 * folders only `storeScreens`, so the site renders, for the chosen locale,
 * `<locale>/<screen>.<format>` for each screen in that list's order.
 * Built from the registry and the gallery locale's images on disk, so a --screens or
 * --languages subset still lists every screen an earlier run captured, and a registry
 * screen with no image yet is left out (and named) rather than listed as a missing file.
 */
function writeManifest(server) {
  assertRegistry({ screens: SCREENS, groups: GROUPS });
  const hasImage = (name) =>
    fs.existsSync(path.join(CONFIG.outDir, GALLERY_LOCALE, `${name}.webp`));
  const { screens, storeScreens, groups, withoutImage } = manifestScreens(
    { screens: SCREENS, groups: GROUPS },
    hasImage,
  );
  if (withoutImage.length) {
    console.warn(
      `  ⚠ ${withoutImage.length} gallery screen(s) have no ${GALLERY_LOCALE} image, so the ` +
        `manifest leaves them out: ${withoutImage.join(', ')}`,
    );
  }
  // A --regen run has no server: keep the one the clone's manifest already records.
  if (!server) {
    try {
      server = JSON.parse(
        fs.readFileSync(path.join(CONFIG.outDir, 'screenshots.json'), 'utf8'),
      ).server;
    } catch {
      server = undefined;
    }
  }
  const manifest = {
    _comment:
      'Generated by scripts/capture-screenshots.js. Images are `format` (WebP). The ' +
      '`galleryLocale` folder contains the full `screens` set; every other locale folder ' +
      'contains only `storeScreens`. Render <locale>/<screen>.<format> from the repository root. ' +
      'store/<locale>/ holds the device frames uploaded, unchanged, to the store listing. ' +
      '`screens` is the gallery set (the screens with an image); `storeScreens` is the curated subset shipped ' +
      'in the Roku store listing (capped at 6). storeLocales is ' +
      'the curated subset of locales that ships in the store listing. ' +
      "`groups` is the gallery's sections in order, each `{ id, title, screens: [{ name, caption }] }`. " +
      '`server` is the Jellyfin server the images were captured against, `{ name, version }`.',
    format: 'webp',
    galleryLocale: GALLERY_LOCALE,
    locales: CONFIG.languages,
    storeLocales: CONFIG.storeLanguages,
    screens,
    storeScreens,
    groups,
    ...(server ? { server } : {}),
  };
  const dest = path.join(CONFIG.outDir, 'screenshots.json');
  fs.mkdirSync(CONFIG.outDir, { recursive: true });
  fs.writeFileSync(dest, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`  wrote ${dest}`);
}

/** The clone must be on main; a clean one is brought up to date, a dirty one is warned about. */
function checkScreenshotsClone(dir) {
  const git = (...args) => runGit(['-C', dir, ...args]);
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  if (branch !== 'main') {
    console.error(
      `${dir} is on branch ${branch}, not main. Switch it back to main: npm run screenshots:publish leaves it on main.`,
    );
    process.exit(1);
  }
  if (git('status', '--porcelain')) {
    console.warn(
      `The screenshots clone has changes from an earlier run. They stay, and this run adds to them.`,
    );
  } else {
    git('pull', '--ff-only');
  }
}

/** Module-scoped so the top-level catch can release a lock main() took. */
let activeLock = null;

async function main() {
  const { languages, screens, deploy, regen } = parseArgs();

  // Output goes only to the screenshots clone, never to this repo.
  try {
    CONFIG.outDir = resolveScreenshotsDir();
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }

  // --regen: only rebuild the manifest + README from files already on disk (used
  // after a manual image change, for example the PNG->WebP migration). No device needed.
  if (regen) {
    writeManifest();
    generateIndex(CONFIG.outDir);
    console.log('Regenerated manifest + index from existing files.');
    process.exit(0);
  }

  checkScreenshotsClone(CONFIG.outDir);

  // Read the server after --regen, which needs none, and before the device lock.
  let server;
  try {
    server = CONFIG.server;
  } catch (error) {
    if (!(error instanceof ServerSettingError)) throw error;
    console.error(error.message);
    process.exit(1);
  }

  // Who signs in, and whether the credits ship, depends on the server (see captureServerPlan).
  let creditsReadable;
  try {
    creditsReadable = !!CONFIG.creditsFile && fs.statSync(CONFIG.creditsFile).isFile();
    if (creditsReadable) fs.accessSync(CONFIG.creditsFile, fs.constants.R_OK);
  } catch {
    creditsReadable = false;
  }
  const plan = captureServerPlan({
    isPrivate: isPrivateServer(server),
    server,
    screenshotUser: CONFIG.screenshotUser,
    creditsReadable,
    cloneHasCredits: fs.existsSync(path.join(CONFIG.outDir, 'CREDITS.md')),
  });
  if (plan.error) {
    console.error(plan.error);
    process.exit(1);
  }

  setupRtaEnv(); // reads ROKU_IP / ROKU_PASSWORD from .env (throws if missing)

  // Taken AFTER the --regen early-exit above, which touches no device at all.
  const lock = await acquireDeviceLock({ what: 'screenshots:capture' });
  activeLock = lock;
  // Records to `out/screenshots/`. This path drives the same navs as the RTA
  // suite, so it produces the same failure records, and used to write them into
  // the suite's own directory, where the next `test:rta` silently cleared them.
  const run = beginRun({
    lock,
    run: 'capture-screenshots',
    serverResetsHourly: serverResetsHourly(server),
  });
  // A stop before the snapshot below only frees the lock. Once it is taken, the restore is
  // handed to a helper outside this process's tree and this process exits: a task stop
  // kills the tree about a second after its first signal, far sooner than a restore ends.
  // A matrix run takes tens of minutes, so it is the most likely thing anyone stops.
  let restorePending = false;
  installRestoreOnStop({ name: 'capture', lock, run, restorePending: () => restorePending });

  if (deploy) {
    console.log('Deploying screenshot build (ENABLE_RTA) ...');
    await deployRtaBuild();
  }

  // Good citizen: snapshot the device's current session so we can restore it after
  // (capturing logs the device into the capture server; we put it back the way we found it).
  const savedRegistry = await snapshotRegistry();
  // The `finally` below is not reached when the process is stopped, so a stop hands off.
  restorePending = true;

  const captureServer = plan.signIn;
  console.log(`Authenticating ${captureServer.username}@${captureServer.url} ...`);
  // Its OWN role, so a capture and an RTA run on two different devices cannot
  // authenticate as the same client and evict each other (see `sessionDeviceId`).
  const session = await authenticate(captureServer, {
    role: 'screenshots',
    deviceKey: lock.meta?.deviceKey,
  });
  console.log(`  userId=${session.userId} token=${session.token.length}c`);
  if (plan.copyCredits) {
    fs.mkdirSync(CONFIG.outDir, { recursive: true });
    fs.copyFileSync(CONFIG.creditsFile, path.join(CONFIG.outDir, 'CREDITS.md'));
    console.log('  copied CREDITS.md into the screenshots clone');
  }
  const serverInfo = { name: session.serverName, version: session.serverVersion };
  if (!serverInfo.version) {
    console.warn("  ⚠ the server's version could not be read; the manifest records it as empty");
  }

  // Runtime library map (collectionType -> current id) for deterministic view seeding.
  const libraries = await getLibraries(session);

  // Resolve a target movie (grid tile index + item id + seek position) per screen.
  // movieDetails/osd use heroMovie; trickplay uses its own film so its store frame
  // matches the long-standing reference. ctx for nav = { heroIndex, heroId, seekSeconds }.
  const mkTarget = (found, seekSeconds) => ({
    heroIndex: found.index,
    heroId: found.id,
    seekSeconds,
    backdropUrl: found.backdropUrl,
  });
  // Scoped to the movies library the grid renders: an unscoped index spans every library
  // and aims the nav at the wrong tile on any multi-library server (see findMovie).
  const moviesLibraryId = libraryIdFor(libraries, 'movies');
  const heroTarget = mkTarget(
    await findMovie(session, CONFIG.heroMovie, { parentId: moviesLibraryId }),
    CONFIG.seekSeconds,
  );
  const trickTarget = mkTarget(
    await findMovie(session, CONFIG.trickplayMovie, { parentId: moviesLibraryId }),
    CONFIG.trickplaySeekSeconds,
  );
  const wanted = galleryScreens(SCREENS).filter((s) => screens.includes(s.name));
  // The tests' own user makes a `viewer` screen's account and is who an `asAdmin` screen is drawn
  // as, signed in only when one of those is wanted. Its own role, so it never ends the capture's session.
  const admin = wanted.some((s) => s.viewer || s.asAdmin)
    ? await authenticate(server, { role: 'screenshots-admin', deviceKey: lock.meta?.deviceKey })
    : null;
  // `libraries` rides along so library navs resolve the SAME library the seed
  // picked (see findHomeLibraryTile) rather than the first tile of that type.
  // `session` and `admin` ride along so this ctx matches the one specs/screens.spec.js builds.
  // Both hand it to the same registry entries, so a `requires` probe (or any future
  // server-reading nav) must find the same fields whichever consumer called it.
  const targetFor = (screen) => ({
    ...(screen.name === 'trickplay' ? trickTarget : heroTarget),
    libraries,
    session,
    admin,
  });
  console.log(
    `  hero=${CONFIG.heroMovie} tile#${heroTarget.heroIndex}; ` +
      `trickplay=${CONFIG.trickplayMovie} tile#${trickTarget.heroIndex}`,
  );

  // Each screen's film frame, built once so a per-language screen doesn't re-extract per locale.
  const backdrops = {};
  for (const screen of wanted) {
    const backdrop = screen.capture?.backdrop;
    if (!backdrop) continue;
    let target = targetFor(screen);
    if (backdrop !== true) {
      // Nothing has it, so the screen's own `requires` skips it, with its reason.
      if (await firstUnmetRequirement(screen, targetFor(screen))) continue;
      let found;
      if (backdrop.find) found = await backdrop.find(session);
      else if (backdrop.need) found = await filmWith(session, moviesLibraryId, backdrop.need);
      else found = await findMovie(session, backdrop.film, { parentId: moviesLibraryId });
      target = mkTarget(found, found.seconds ?? backdrop.seconds);
    }
    const frame = await prepareBackdrop(session, target);
    backdrops[screen.name] = frame;
    console.log(`  backdrop[${screen.name}] = ${frame ? `${frame.length}b frame` : '(none)'}`);
  }

  const localizedScreens = wanted.filter((s) => s.capture?.scope !== 'shared');
  const sharedScreens = wanted.filter((s) => s.capture?.scope === 'shared');
  // `ctx` is the one `withScreenState()` passes: a `viewer` screen's session is its own account's,
  // and an `asAdmin` screen's is the administrator's.
  const seedAndNav = async (screen, ctx, locale, folder) => {
    let expectedServer;
    if (screen.state === 'home') expectedServer = await seedHome(ctx.session, locale);
    else if (screen.state === 'userSelect') {
      expectedServer = await seedUserSelect(ctx.session, locale);
      // An earlier language's sign-in as the hidden screenshot user left his section behind.
      await forgetUnlistedUsers(ctx.session);
    } else if (screen.state === 'serverSelect')
      expectedServer = await seedServerSelect(ctx.session, locale);
    // Deterministic landing view for library-dependent screens (resolve id at runtime).
    let landing = null;
    if (screen.view) {
      landing = await seedLibraryLanding(
        ctx.session,
        libraryIdFor(libraries, screen.view.collectionType),
        screen.view.landing,
        { columns: screen.view.columns, titles: screen.view.titles },
      );
    }
    // hardRelaunch, not relaunch (see assertSeedTookEffect). A seed the app never
    // read would silently photograph the WRONG server's library, or the wrong view,
    // into the public store set.
    await hardRelaunch();
    await assertSeedTookEffect(expectedServer, screen.name, { landing });
    if (screen.nav) await screen.nav(ctx);
    // The readiness gate the spec runs, after the nav as there. hardRelaunch no longer
    // sleeps a fixed 14 s, so without it a pre-login screen is photographed before it
    // has loaded.
    if (screen.assert) await screen.assert(ctx);
    // Store-only polish: fill the un-capturable black video plane with the real
    // in-film frame (osd's paused frame). trickplay has no backdrop on purpose: it
    // would cover Roku's built-in trickPlayBar, so its video plane stays black.
    if (screen.capture?.backdrop) {
      await injectBackdrop(backdrops[screen.name], screen.name);
      await sleep(1000);
    }
    await showSyncPlayBadge();
    await showStandInName(ctx, targetFor(screen).session.username);
    await waitSplashUri(screen, ctx.session.serverUrl);
    await capture(screen.name, folder, {
      keepFrame: !!screen.capture?.store,
      spinner: !!screen.capture?.spinner,
    });
  };
  // Each screen reseeds + relaunches from scratch, so a transient hiccup (a
  // playback stall, a demo-server blip) is recoverable by retrying, and
  // one bad screen should never abandon a ~15-minute matrix run.
  const skips = [];
  const captureScreen = async (screen, locale, folder, attempts = 3) => {
    // A screen the fixture cannot serve (a `requires` gate or its library, both from
    // `firstUnmetRequirement()`) is SKIPPED, never retried, and recorded for the
    // end-of-run summary. Returns true when captured, false when skipped.
    // `wanted` is not filtered by `capture`, so every registry entry's nav runs here,
    // and a nav whose button the fixture never renders would burn all three
    // attempts and then abandon a ~15-minute matrix run. Mirrors the same `requires`
    // gate in specs/screens.spec.js: one predicate, honored by both consumers of
    // the registry, so the two cannot disagree about what a screen needs.
    const unmet = await firstUnmetRequirement(screen, targetFor(screen));
    if (unmet) {
      console.log(`  ⚠ ${folder}/${screen.name} skipped: ${unmet.reason}`);
      skips.push({
        folder,
        name: screen.name,
        reason: unmet.reason,
        store: Boolean(screen.capture?.store),
      });
      return false;
    }
    for (let i = 1; i <= attempts; i++) {
      // Labels each failure record with the screen and which attempt produced it.
      // Without the attempt number a screen that RECOVERED on retry leaves records
      // indistinguishable from a real failure, so a fully successful matrix run
      // reads as if it had failed three times.
      setFailureContext({ screen: `${folder}/${screen.name}`, locale, attempt: i, attempts });
      try {
        // Server state the screen draws, set again on each attempt and put back after it
        // (see `setup` in screens.js), so a failed attempt never leaves it behind.
        await withScreenState(screen, targetFor(screen), (ctx) =>
          seedAndNav(screen, ctx, locale, folder),
        );
        return true;
      } catch (e) {
        console.log(`  ! ${folder}/${screen.name} attempt ${i}/${attempts} failed: ${e.message}`);
        if (i === attempts) throw e;
      } finally {
        setFailureContext();
      }
    }
  };
  try {
    // Localized screens: one capture per language into <locale>/. The gallery locale
    // gets the full set; other locales get only the store screens (prune).
    for (const locale of languages) {
      const forLocale =
        locale === GALLERY_LOCALE
          ? localizedScreens
          : localizedScreens.filter((s) => s.capture?.store);
      if (!forLocale.length) continue;
      console.log(`\n=== ${locale} ===`);
      for (const screen of forLocale) await captureScreen(screen, locale, locale);
    }
    // Shared screens: captured ONCE on the device, then copied into the locale folders
    // that keep them (gallery locale always; other locales only if it's a store screen).
    if (sharedScreens.length) {
      console.log(`\n=== shared (captured once via ${GALLERY_LOCALE}, copied per prune) ===`);
      for (const screen of sharedScreens) {
        if (!(await captureScreen(screen, GALLERY_LOCALE, GALLERY_LOCALE))) continue;
        const src = path.join(CONFIG.outDir, GALLERY_LOCALE, `${screen.name}.webp`);
        for (const locale of languages) {
          if (locale === GALLERY_LOCALE) continue;
          if (!screen.capture?.store) continue; // pruned from non-gallery locales
          const dest = path.join(CONFIG.outDir, locale, `${screen.name}.webp`);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.copyFileSync(src, dest);
          console.log(`  copied ${screen.name}.webp -> ${locale}/`);
          copyStoreFrame(screen.name, GALLERY_LOCALE, locale);
        }
      }
    }
  } finally {
    console.log('\nRestoring original device session ...');
    await restoreRegistry(savedRegistry);
    restorePending = false;
    await ecp.sendLaunchChannel({ channelId: 'dev', verifyLaunch: false }).catch(() => {});
  }

  writeManifest(serverInfo);
  generateIndex(CONFIG.outDir); // regenerate the clone's README.md (the by-language index)
  const { lines, storeSkipped } = summarizeSkips(skips);
  for (const line of lines) console.warn(line);
  if (storeSkipped) {
    console.error(
      'Store screen(s) skipped: the store set is not complete. Fix the server or the gate, then capture again.',
    );
    run.close(RUN_OUTCOMES.FAILED);
    await lock.release();
    process.exit(1);
  }
  console.log('Done.');
  console.log('Next: review the images, then npm run screenshots:publish');
  // This line is only reached after the whole matrix and the restore; every other
  // path exits through the `main().catch` below, where the net labels it `crashed`.
  run.close(RUN_OUTCOMES.PASSED);
  await lock.release();
  process.exit(0); // RTA keeps the port-9000 socket open; exit explicitly
}

main().catch(async (e) => {
  console.error('capture failed:', e?.stack || e?.message || e);
  // No endRun here: `beginRun` arms a process-exit net that folds any run an entry
  // point did not close, which covers this path. A stop closes its own run
  // (`installRestoreOnStop`). See `armCloseOnExit` in scripts/run-record.js.
  await activeLock?.release();
  process.exit(1);
});
