/**
 * `resolveServer`: how `RTA_CONFIG.server` is derived from the environment.
 *
 * This exists because of a defect that shipped past every gate: `config.js` began
 * loading `.env` itself, `.env.example` shipped bare `RTA_SERVER_URL=` keys, and
 * the resolution used `??`. dotenv reads a bare key as the empty STRING, which
 * `??` accepts as an override, so a contributor who followed the documented
 * onboarding step (copy `.env.example` to `.env`) got `server.url === ''` and a
 * functional suite that drove nothing. Nothing asserted the resolution, so there
 * was nothing to go red.
 *
 * Tested through the exported pure function rather than the module's own
 * evaluation ON PURPOSE: `config.js` loads the environment on import, so a test
 * that re-imported the module would read whatever is in the running developer's env
 * files and pass or fail per machine. Passing `env` in keeps this deterministic.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEMO_CONTENT,
  NO_SERVER_MESSAGE,
  NoServerError,
  PUBLIC_DEMO_SERVER,
  SERVER_SETTING_MESSAGES,
  ServerSettingError,
  isPrivateServer,
  serverResetsHourly,
  resolveContent,
  resolveScreenshotUser,
  resolveServer,
} from './config.js';

describe('resolveServer', () => {
  const URL_ONLY = { RTA_SERVER_URL: 'http://jellyfin.test:8096', RTA_SERVER_USER: 'charlie' };

  // No silent demo: a run with nothing set once drove the public demo for a month unnoticed.
  it('is null when nothing is set', () => {
    expect(resolveServer({})).toBeNull();
  });

  // THE REGRESSION. A verbatim copy of `.env.example` produces exactly this.
  it('treats an empty url as unset, not as an override', () => {
    expect(resolveServer({ RTA_SERVER_URL: '', RTA_SERVER_USER: '' })).toBeNull();
  });

  // Trailing whitespace in a `.env` line is invisible in a diff, so it must not
  // be the difference between a working suite and one pointed at nothing.
  it('treats a whitespace-only url as unset', () => {
    expect(resolveServer({ RTA_SERVER_URL: '   ' })).toBeNull();
  });

  it('gives exactly the public demo for RTA_DEMO=1, with no override mixed in', () => {
    expect(
      resolveServer({ RTA_DEMO: '1', RTA_SERVER_USER: 'charlie', RTA_SERVER_PASS: 'hunter2' }),
    ).toBe(PUBLIC_DEMO_SERVER);
  });

  it('takes only the exact value 1 as asking for the demo', () => {
    expect(resolveServer({ RTA_DEMO: 'true' })).toBeNull();
    expect(resolveServer({ RTA_DEMO: '0' })).toBeNull();
  });

  it('lets a set url win over RTA_DEMO=1', () => {
    expect(resolveServer({ ...URL_ONLY, RTA_DEMO: '1' }).url).toBe('http://jellyfin.test:8096');
  });

  // A private server signed in to as the demo's user fails in a way that names neither key.
  it('refuses a url with no user, naming RTA_SERVER_USER', () => {
    expect(() => resolveServer({ RTA_SERVER_URL: 'http://jellyfin.test:8096' })).toThrow(
      'RTA_SERVER_USER',
    );
    expect(() =>
      resolveServer({ RTA_SERVER_URL: 'http://jellyfin.test:8096', RTA_SERVER_USER: ' ' }),
    ).toThrow('RTA_SERVER_USER');
  });

  // The entry points catch ServerSettingError and print its message alone, so the reason
  // has to ride on the error rather than in a stack trace.
  it('throws a ServerSettingError with its reason for a url with no user', () => {
    const attempt = () => resolveServer({ RTA_SERVER_URL: 'http://jellyfin.test:8096' });
    expect(attempt).toThrow(ServerSettingError);
    expect(attempt).toThrow(expect.objectContaining({ reason: 'no-server-user' }));
  });

  // `192.0.2.10:8096` used to crash inside `new URL()` after the check passed it to a
  // build, and `jellyfin.lan:8096` parsed with an empty host and ran a full build.
  it.each(['192.0.2.10:8096', 'jellyfin.lan:8096', 'ftp://jellyfin.test', 'not a url'])(
    'refuses %s, naming RTA_SERVER_URL and never echoing the value',
    (url) => {
      const attempt = () => resolveServer({ RTA_SERVER_URL: url, RTA_SERVER_USER: 'charlie' });
      expect(attempt).toThrow(expect.objectContaining({ reason: 'server-url-scheme' }));
      expect(attempt).toThrow('RTA_SERVER_URL');
      expect(SERVER_SETTING_MESSAGES['server-url-scheme']).not.toContain(url);
    },
  );

  it('honours a real repoint', () => {
    const resolved = resolveServer({
      RTA_SERVER_URL: 'http://jellyfin.test:8096',
      RTA_SERVER_USER: 'charlie',
      RTA_SERVER_PASS: 'hunter2',
    });
    expect(resolved).toEqual({
      url: 'http://jellyfin.test:8096',
      username: 'charlie',
      password: 'hunter2',
    });
  });

  // The asymmetry that makes this more than a `||` sweep: an empty PASSWORD is a
  // real value, so it has to survive while an empty url does not.
  it('keeps an explicitly empty password', () => {
    expect(resolveServer({ ...URL_ONLY, RTA_SERVER_PASS: '' }).password).toBe('');
  });

  it('reads an absent password as empty', () => {
    expect(resolveServer(URL_ONLY).password).toBe('');
  });

  // dotenv strips whitespace around an UNQUOTED value but preserves it inside a
  // QUOTED one, so `RTA_SERVER_URL="  http://x  "` is the shape that actually
  // arrives here still padded, and a padded url reaches the driver as a broken
  // one. Trimming the emptiness TEST without trimming the VALUE would leave that.
  it('trims a padded url and username rather than passing the padding through', () => {
    const resolved = resolveServer({
      RTA_SERVER_URL: '  http://jellyfin.test:8096  ',
      RTA_SERVER_USER: '  charlie  ',
    });
    expect(resolved.url).toBe('http://jellyfin.test:8096');
    expect(resolved.username).toBe('charlie');
  });

  // The other half of that asymmetry: surrounding spaces can be part of a real
  // password, so this field takes its value verbatim. Pinned so a later tidy-up
  // that "consistently" trims all three cannot quietly corrupt a credential.
  it('does NOT trim the password', () => {
    expect(resolveServer({ ...URL_ONLY, RTA_SERVER_PASS: '  s p a c e d  ' }).password).toBe(
      '  s p a c e d  ',
    );
  });

  // Callers hold this for a whole run (and `demos/run.mjs` compares against
  // PUBLIC_DEMO_SERVER for its privacy guard), so it must not be mutable.
  it('returns a frozen object', () => {
    expect(Object.isFrozen(resolveServer(URL_ONLY))).toBe(true);
    expect(Object.isFrozen(resolveServer({ RTA_DEMO: '1' }))).toBe(true);
  });
});

describe('NO_SERVER_MESSAGE', () => {
  it('names both ways to set a server', () => {
    expect(NO_SERVER_MESSAGE).toContain('RTA_SERVER_URL');
    expect(NO_SERVER_MESSAGE).toContain('RTA_DEMO=1');
  });

  it('is the no-server entry, and NoServerError is a ServerSettingError carrying it', () => {
    expect(SERVER_SETTING_MESSAGES['no-server']).toBe(NO_SERVER_MESSAGE);
    const error = new NoServerError();
    expect(error).toBeInstanceOf(ServerSettingError);
    expect(error.reason).toBe('no-server');
    expect(error.message).toBe(NO_SERVER_MESSAGE);
  });
});

// Through the module's own evaluation, the one case that has to be: the getter is what
// makes a module that never reads the server load with none set. The env is stubbed
// empty, and an already-set variable is never overwritten by the env files, so the
// developer's `.env` cannot change the result (`JELLYROCK_USER_ENV=off` keeps the user
// file out, from vitest.config.js).
describe('RTA_CONFIG.server', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('loads with no server set, and throws NoServerError only when the server is read', async () => {
    vi.stubEnv('RTA_SERVER_URL', '');
    vi.stubEnv('RTA_DEMO', '');
    vi.resetModules();
    const fresh = await import('./config.js');
    expect(fresh.RTA_CONFIG.bootMs).toBeGreaterThan(0);
    expect(() => fresh.RTA_CONFIG.server).toThrow(fresh.NoServerError);
  });

  it('reads the demo with RTA_DEMO=1', async () => {
    vi.stubEnv('RTA_SERVER_URL', '');
    vi.stubEnv('RTA_DEMO', '1');
    vi.resetModules();
    const fresh = await import('./config.js');
    expect(fresh.RTA_CONFIG.server).toBe(fresh.PUBLIC_DEMO_SERVER);
  });
});

/**
 * `resolveContent`: the content-dependent knobs (`heroMovie`, the seek positions, the
 * search query) resolved from the environment.
 *
 * These were literals until 2026-09-20, which made a repointed suite quietly wrong: the
 * defaults name films in the PUBLIC DEMO's library, and `findMovie` answers a miss with
 * `{ index: 0, id: '' }` rather than throwing. Measured against the local 12.0 test
 * server, `Dracula` and `The Boy in the Plastic Bubble` both return ZERO matches and the
 * suite still went green, driving a different film and skipping the seek entirely.
 *
 * Same testing rationale as `resolveServer` above: through the exported pure function,
 * never the module's own evaluation, so the result cannot depend on the running
 * developer's env files.
 */
describe('resolveContent', () => {
  it('falls back to the public demo content when nothing is set', () => {
    expect(resolveContent({})).toEqual(DEMO_CONTENT);
    expect(resolveContent({})).toMatchObject({ sparseHintsQuery: 'pioneer', audioFlacTrack: null });
  });

  it('honours a real retune of every knob', () => {
    expect(
      resolveContent({
        RTA_HERO_MOVIE: 'Sintel',
        RTA_SEEK_SECONDS: '300',
        RTA_TRICKPLAY_MOVIE: 'Big Buck Bunny',
        RTA_TRICKPLAY_SEEK_SECONDS: '120',
        RTA_SEARCH_QUERY: 'bun',
        RTA_SPARSE_HINTS_QUERY: '  Sintel  ',
        RTA_AUDIO_FLAC_TRACK: '  Jellyfin  ',
        RTA_AUDIO_MP3_TRACK: '  Thunderdays  ',
        RTA_TRANSCODE_VIDEO: '  Video Transcode MPEG-2  ',
      }),
    ).toEqual({
      heroMovie: 'Sintel',
      seekSeconds: 300,
      trickplayMovie: 'Big Buck Bunny',
      trickplaySeekSeconds: 120,
      searchQuery: 'bun',
      sparseHintsQuery: 'Sintel',
      audioFlacTrack: 'Jellyfin',
      audioMp3Track: 'Thunderdays',
      transcodeVideo: 'Video Transcode MPEG-2',
      // Not overridable from the environment: it only fills a picture.
      recentSearches: DEMO_CONTENT.recentSearches,
    });
  });

  // The `.env.example`-copied-verbatim hazard, one axis over from the server keys: a
  // bare `RTA_HERO_MOVIE=` arrives as the empty string, and no knob has a meaningful
  // empty value.
  it('treats empty and whitespace-only values as unset', () => {
    expect(
      resolveContent({
        RTA_HERO_MOVIE: '',
        RTA_TRICKPLAY_MOVIE: '   ',
        RTA_SEARCH_QUERY: '',
        RTA_SPARSE_HINTS_QUERY: '',
        RTA_AUDIO_FLAC_TRACK: '   ',
        RTA_AUDIO_MP3_TRACK: '',
        RTA_TRANSCODE_VIDEO: '   ',
        RTA_SEEK_SECONDS: '',
      }),
    ).toEqual(DEMO_CONTENT);
  });

  it('trims a padded value rather than passing the padding through', () => {
    // dotenv preserves whitespace inside a QUOTED value, so this reaches us padded.
    expect(resolveContent({ RTA_HERO_MOVIE: '  Sintel  ' }).heroMovie).toBe('Sintel');
  });

  // A seek is fed to the player. `Number('abc')` is NaN and `Number('')` is 0, and 0 is
  // a LEGITIMATE seek target, which is exactly why a typo must not be able to produce it
  // silently. Anything non-finite or negative reads as unset instead.
  it('rejects a non-numeric or negative seek instead of seeking to NaN', () => {
    expect(resolveContent({ RTA_SEEK_SECONDS: 'halfway' }).seekSeconds).toBe(
      DEMO_CONTENT.seekSeconds,
    );
    expect(resolveContent({ RTA_SEEK_SECONDS: '-5' }).seekSeconds).toBe(DEMO_CONTENT.seekSeconds);
    expect(resolveContent({ RTA_TRICKPLAY_SEEK_SECONDS: 'NaN' }).trickplaySeekSeconds).toBe(
      DEMO_CONTENT.trickplaySeekSeconds,
    );
  });

  // Zero IS a valid position (the very start of a film), so it must survive as an
  // override rather than being swallowed as falsy.
  it('keeps an explicit zero seek', () => {
    expect(resolveContent({ RTA_SEEK_SECONDS: '0' }).seekSeconds).toBe(0);
  });

  it('returns a frozen object', () => {
    expect(Object.isFrozen(resolveContent({}))).toBe(true);
  });
});

describe('isPrivateServer', () => {
  it('is false for the public demo, on any of its paths', () => {
    expect(isPrivateServer(PUBLIC_DEMO_SERVER)).toBe(false);
    expect(isPrivateServer({ url: 'https://demo.jellyfin.org/unstable' })).toBe(false);
  });

  it('is true for a server of your own', () => {
    expect(isPrivateServer({ url: 'http://jellyfin.local:8096' })).toBe(true);
  });
});

describe('serverResetsHourly', () => {
  it('is true only for the public demo', () => {
    expect(serverResetsHourly(PUBLIC_DEMO_SERVER)).toBe(true);
    expect(serverResetsHourly({ url: 'http://jellyfin.local:8096' })).toBe(false);
  });
});

describe('resolveScreenshotUser', () => {
  it('is null when no user is set', () => {
    expect(resolveScreenshotUser({})).toBeNull();
  });

  it('is null for a blank user', () => {
    expect(
      resolveScreenshotUser({ RTA_SCREENSHOT_USER: '   ', RTA_SCREENSHOT_PASS: 'x' }),
    ).toBeNull();
  });

  it('returns the user and password when set', () => {
    expect(
      resolveScreenshotUser({ RTA_SCREENSHOT_USER: 'shots', RTA_SCREENSHOT_PASS: 'pw' }),
    ).toEqual({ username: 'shots', password: 'pw' });
  });

  it('takes the password verbatim, spaces included', () => {
    const user = resolveScreenshotUser({
      RTA_SCREENSHOT_USER: 'shots',
      RTA_SCREENSHOT_PASS: '  two words  ',
    });
    expect(user.password).toBe('  two words  ');
  });

  it('defaults a missing password to empty', () => {
    expect(resolveScreenshotUser({ RTA_SCREENSHOT_USER: 'shots' }).password).toBe('');
  });
});
