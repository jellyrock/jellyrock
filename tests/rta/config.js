/**
 * Shared RTA configuration, consumed by both the functional tests
 * (tests/rta/specs) and the store-screenshot orchestrator
 * (scripts/capture-screenshots.js). Change a value once here and both paths pick
 * it up. The screenshot-only `outDir` lives in capture-screenshots.js.
 *
 * The environment is loaded here rather than relying on an importer: this module
 * reads it at evaluation time, and several entry points import it (rta-restore.js,
 * capture-screenshots.js, measure.js) without loading it first. Loading it here
 * makes the overrides work regardless of import order. `load-env.cjs` reads the
 * checkout's `.env` and the per-user env file (see `scripts/lib/env-config.cjs`).
 */
import '../../scripts/lib/load-env.cjs';

/**
 * The public Jellyfin demo, pinned and never overridable.
 *
 * Separate from `RTA_CONFIG.server` on purpose. The video-capture demos
 * (`tests/rta/demos/run.mjs`) refuse to run against anything that is not this
 * host. That privacy guard is what stops a marketing recording from touching
 * someone's real library, and an env var that could move it would remove the
 * guarantee it exists to make.
 */
export const PUBLIC_DEMO_SERVER = Object.freeze({
  url: 'https://demo.jellyfin.org/stable',
  username: 'demo',
  password: '',
});

/**
 * The Jellyfin server the FUNCTIONAL tests drive against.
 *
 * There is no default. Set `RTA_SERVER_URL` / `RTA_SERVER_USER` / `RTA_SERVER_PASS`
 * (see `.env.example`), or set `RTA_DEMO=1` to drive the public demo on purpose.
 * With neither, reading `RTA_CONFIG.server` throws `NoServerError`. A quiet fallback
 * to the demo once let full runs drive the wrong server unnoticed, so choosing the
 * demo is now an explicit act.
 *
 * Content-dependent expectations (`heroMovie`, `trickplayMovie`, `searchQuery`)
 * are not derived from this and still describe the public demo's library, so a
 * repointed server needs those retuned too. The suite tells you which ones by
 * failing on the fixture, not silently.
 */
/**
 * `undefined` for "not overridden", so a `??` chain does the falling back. Trims the
 * value it returns, not only the emptiness test: dotenv strips whitespace around an
 * unquoted value but preserves it inside a quoted one, so `KEY="  x  "` would
 * otherwise reach a consumer with its padding attached.
 *
 * Shared by `resolveServer` and `resolveContent` rather than duplicated: both face
 * the same `.env.example`-copied-verbatim hazard described above.
 */
const override = (value) => {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

/**
 * Same rule for a NUMERIC knob: a seek position is meaningless unless it parses to a
 * finite, non-negative number, so anything else reads as unset rather than reaching
 * the player as `NaN`. `Number('')` is 0, which is a legitimate seek target and
 * therefore exactly the value a typo must not be able to produce silently, hence
 * `override` first, then a finiteness check.
 */
const overrideNumber = (value) => {
  const raw = override(value);
  if (raw === undefined) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

/**
 * Resolve the functional-test server from an environment: the server the
 * `RTA_SERVER_*` variables name, `PUBLIC_DEMO_SERVER` when none is named and
 * `RTA_DEMO` is exactly `1`, otherwise `null`. A named server wins over `RTA_DEMO`,
 * and the demo is returned whole, never mixed with a user or password override.
 *
 * `RTA_SERVER_*` rather than a second scheme of this repo's own: those names
 * arrived on `main` independently while this work was in flight, and two competing
 * override schemes for one value is worse than either. What this side adds is the
 * part `main`'s version lacked: the env import above (so the variables work
 * regardless of which entry point imports this first), `.env.example` documenting
 * them, and `PUBLIC_DEMO_SERVER` keeping the video demos pinned.
 *
 * An empty value is not an override for the url or the username. `.env.example` ships
 * these keys, and a bare `RTA_SERVER_URL=` used to arrive as the empty string,
 * which `??` accepts, so a contributor who copied the example verbatim (the
 * documented onboarding step) got `url: ''` and a suite that drove nothing.
 * Neither field has a meaningful empty value, so empty reads as unset. The env
 * loader now skips empty values in files too, but an empty value can still come
 * from the shell, so this check stays. The VALUE
 * is trimmed as well as the test: dotenv strips whitespace around an unquoted
 * value but preserves it inside a quoted one, so `RTA_SERVER_URL="  http://x  "`
 * would otherwise reach the driver with its padding still attached.
 *
 * `password` is taken verbatim: empty is the public demo's real password and a
 * valid one on a server of your own, so it has to survive as a value.
 *
 * A url with no user throws rather than borrowing the demo's user: a private server
 * signed in to as `demo` fails in a way that names neither variable. A url that is not
 * an http or https address throws too, so the pre-build check stops it before a build.
 * Both throw `ServerSettingError`.
 *
 * Exported and parameterised so the resolution is unit-testable as a pure
 * function. Testing it through the module's own evaluation is not an option:
 * this file loads the environment on import, so such a test would read whatever
 * is in the developer's own env files and pass or fail per machine.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {{url: string, username: string, password: string} | null}
 */
export function resolveServer(env = process.env) {
  const url = override(env.RTA_SERVER_URL);
  if (url === undefined) return env.RTA_DEMO === '1' ? PUBLIC_DEMO_SERVER : null;
  if (!isHttpUrl(url)) throw new ServerSettingError('server-url-scheme');
  const username = override(env.RTA_SERVER_USER);
  if (username === undefined) throw new ServerSettingError('no-server-user');
  return Object.freeze({
    url,
    username,
    // Not `override`: empty is a real password, and surrounding spaces can be part of
    // one. This field takes the value verbatim.
    password: env.RTA_SERVER_PASS ?? '',
  });
}

/** True for an absolute http or https address: a scheme-less one parses with no host, or not at all. */
function isHttpUrl(value) {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

/** What a run with no server set prints, naming both ways to set one. */
export const NO_SERVER_MESSAGE =
  'No Jellyfin server is set for the device tests. Set RTA_SERVER_URL, RTA_SERVER_USER and ' +
  'RTA_SERVER_PASS (in .env, ~/.config/jellyrock/env, or a file named by JELLYROCK_RTA_ENV), ' +
  'or set RTA_DEMO=1 to run against the public demo on purpose. ' +
  'See docs/dev/rta-tests.md#choose-the-server.';

/**
 * What each bad server setting prints, by reason. Each names the variable and never its
 * value, so `rta:preflight` can print one in CI and the reason can stand in a report.
 */
export const SERVER_SETTING_MESSAGES = Object.freeze({
  'no-server': NO_SERVER_MESSAGE,
  'no-server-user': 'RTA_SERVER_URL is set but RTA_SERVER_USER is not. Set RTA_SERVER_USER too.',
  'server-url-scheme':
    'RTA_SERVER_URL must be a full http:// or https:// address, such as http://192.0.2.20:8096.',
});

/**
 * A server setting a run cannot use. Entry points catch it and print the message alone;
 * `reason` is a key of `SERVER_SETTING_MESSAGES`.
 */
export class ServerSettingError extends Error {
  constructor(reason) {
    super(SERVER_SETTING_MESSAGES[reason]);
    this.name = 'ServerSettingError';
    this.reason = reason;
  }
}

/** Thrown on reading `RTA_CONFIG.server` with no server set. */
export class NoServerError extends ServerSettingError {
  constructor() {
    super('no-server');
    this.name = 'NoServerError';
  }
}

/**
 * The user the store-screenshot capture signs in as on a private server: a hidden account
 * that sees only media cleared for screenshots. `null` when `RTA_SCREENSHOT_USER` is unset.
 * The password is taken verbatim, as `resolveServer` takes the server's.
 *
 * @param {Record<string, string | undefined>} env
 */
export function resolveScreenshotUser(env = process.env) {
  const username = override(env.RTA_SCREENSHOT_USER);
  if (username === undefined) return null;
  return Object.freeze({ username, password: env.RTA_SCREENSHOT_PASS ?? '' });
}

/**
 * The public demo's content, and the fallback for every knob above. Frozen and
 * exported so a test can assert the fallback without restating the literals.
 */
export const DEMO_CONTENT = Object.freeze({
  // The movie used for movieDetails + osd. Reached in the Movies grid by its
  // SortName tile index, looked up at runtime (see findMovie).
  heroMovie: 'Dracula',
  // Playback position (seconds) for the osd paused frame (28:44).
  seekSeconds: 1724,
  // trickplay uses its OWN film + position so the store frame matches the
  // long-standing reference screenshot.
  trickplayMovie: 'The Boy in the Plastic Bubble',
  trickplaySeekSeconds: 1940, // 32:20
  // The search-screen query, typed into the search keyboard to populate results.
  // Chosen to surface the richest spread of result-type rows on the demo server:
  // "a" returns 7 grouped rows (Movies / Episodes / People / Playlists / Artists /
  // Albums / Songs); see the probe in #621.
  searchQuery: 'a',
  sparseHintsQuery: 'pioneer',
  audioFlacTrack: null,
  audioMp3Track: null,
  // The exact name of a video that transcodes on a Roku, the SyncPlay soak's second item.
  // Unset means the soak picks a second movie itself.
  transcodeVideo: null,
  // The recent searches the searchRecent screenshot seeds on the public demo, newest first.
  // Titles the demo has (checked 2026-10-29), so a pick from the list finds them. Not
  // overridable from the environment. A private server gets titles from its own library
  // (`recentSearchTerms`).
  recentSearches: Object.freeze([
    'Night of the Living Dead',
    'Caminandes',
    'King Lear',
    'Pioneer One',
  ]),
});

/**
 * The CONTENT-dependent expectations, resolved from the environment the same way the
 * server is.
 *
 * ## Why these are overridable at all
 *
 * `server` was already repointable, but these were not, and they describe the PUBLIC
 * DEMO's library, not any library. So pointing the suite at a local server (the
 * documented way to test against a richer fixture) left `heroMovie` naming a film that
 * server does not have. Measured 2026-09-20 against the local 12.0 test server:
 * `Dracula` and `The Boy in the Plastic Bubble` both return ZERO matches.
 *
 * That did not go red. `findMovie` answers a miss with `{ index: 0, id: '' }`, so
 * `movieDetails` opens whatever sorts first, `navOsd`'s seek is skipped entirely (it is
 * guarded on `ctx.heroId`), and the suite reports a PASS for a screen it never drove to
 * the position it was asserting about. A hollow pass is worse than a red one: it is
 * indistinguishable from a real one in the record.
 *
 * Overriding these in `.env` alongside `RTA_SERVER_*` is what makes a local run mean
 * what it says. The visible skip in `screens.js` covers the other half: a configured
 * film that is not on the server now SAYS so instead of quietly testing a different one.
 *
 * Exported and parameterised for the same reason `resolveServer` is: this module loads
 * the environment on import, so testing it through the module's own evaluation would
 * read the running developer's env files and pass or fail per machine.
 *
 * @param {Record<string, string | undefined>} env
 */
export function resolveContent(env = process.env, fallback = DEMO_CONTENT) {
  return Object.freeze({
    heroMovie: override(env.RTA_HERO_MOVIE) ?? fallback.heroMovie,
    seekSeconds: overrideNumber(env.RTA_SEEK_SECONDS) ?? fallback.seekSeconds,
    trickplayMovie: override(env.RTA_TRICKPLAY_MOVIE) ?? fallback.trickplayMovie,
    trickplaySeekSeconds:
      overrideNumber(env.RTA_TRICKPLAY_SEEK_SECONDS) ?? fallback.trickplaySeekSeconds,
    searchQuery: override(env.RTA_SEARCH_QUERY) ?? fallback.searchQuery,
    sparseHintsQuery: override(env.RTA_SPARSE_HINTS_QUERY) ?? fallback.sparseHintsQuery,
    audioFlacTrack: override(env.RTA_AUDIO_FLAC_TRACK) ?? fallback.audioFlacTrack,
    audioMp3Track: override(env.RTA_AUDIO_MP3_TRACK) ?? fallback.audioMp3Track,
    transcodeVideo: override(env.RTA_TRANSCODE_VIDEO) ?? fallback.transcodeVideo,
    recentSearches: fallback.recentSearches,
  });
}

/**
 * Whether `server` is one of your own rather than the shared public demo, whatever its
 * path (`/stable`, `/unstable`). A spec that writes to the server's account (a display
 * preference, say) runs only when this is true: on the demo it would change what every
 * other visitor sees, until the demo's next reset.
 *
 * @param {{url: string}} server
 */
export function isPrivateServer(server) {
  return new URL(server.url).hostname !== new URL(PUBLIC_DEMO_SERVER.url).hostname;
}

/**
 * True when the server resets its content every hour: the public demo does, no other does.
 *
 * @param {{url: string}} server
 */
export function serverResetsHourly(server) {
  return !isPrivateServer(server);
}

// Resolved once. A bad setting is held and thrown on read, like no server at all, so it
// too stops only the modules that read the server.
let server = null;
let serverError = null;
try {
  server = resolveServer();
} catch (error) {
  serverError = error;
}
const content = resolveContent();

export const RTA_CONFIG = {
  // Jellyfin server the screens are driven against. License-clear content only
  // (the screenshots ship in a public store listing). Set via `.env`; see
  // `resolveServer` above. A getter, so a module that never reads the server (the video
  // demos, `rta:restore`) still loads with none set, and every reader that does gets
  // `NoServerError` instead of a server nobody chose. Copy this object with
  // `Object.getOwnPropertyDescriptors`, not a spread, which would read it.
  //
  // The demo server is a CONTROL, not a substitute: ~3 libraries against a real
  // server's ~10, so anything that scales with library count reads LOW on it.
  get server() {
    if (serverError) throw serverError;
    if (server === null) throw new NoServerError();
    return server;
  },
  // Content-dependent expectations. These describe the PUBLIC DEMO's library by
  // default and are overridable per-environment (`RTA_HERO_MOVIE`, `RTA_SEEK_SECONDS`,
  // `RTA_TRICKPLAY_MOVIE`, `RTA_TRICKPLAY_SEEK_SECONDS`, `RTA_SEARCH_QUERY`) so a run
  // repointed with `RTA_SERVER_*` can name films that server actually has. See
  // `resolveContent` for why a missing film used to pass rather than fail.
  ...content,
  // The account the store-screenshot capture signs in as on a private server, and the
  // credits file for the media it shows. Both come from the fixture seed's `rta.env`.
  screenshotUser: resolveScreenshotUser(),
  creditsFile: override(process.env.RTA_CREDITS_FILE) ?? null,
  // Time to let the app boot + the RTA on-device component come up after a
  // `relaunch()`, a fresh deploy, or `hardRelaunch({ timing: 'fixed' })`. The default
  // `hardRelaunch()` waits on signals instead (see its docblock).
  bootMs: 10000,
  // Time to let the channel fully EXIT after a Home keypress, before relaunching.
  // Only `hardRelaunch({ timing: 'fixed' })` uses this; the default `hardRelaunch()`
  // confirms the exit instead, which a cold start needs so the app reads the registry.
  exitMs: 4000,
  // Full capture matrix: folder name == the exact translationLocale value.
  // Functional tests exercise the first entry (en_US); the store orchestrator
  // captures every entry. (Planned to grow to ALL locale files to map the
  // default-font blast radius.)
  languages: ['en_US', 'fr', 'de', 'pt', 'es'],
  // The curated subset that actually ships in the Roku store listing, and the one
  // hand-maintained "what's in the store" list (a subset of `languages`). Adding
  // a store language = add it here. `npm run screenshots:store` bundles only
  // these locales into out/store/<lang>/ for Developer Portal upload, so you
  // never hunt through the full capture set.
  storeLanguages: ['en_US', 'fr', 'de', 'pt', 'es'],
};
