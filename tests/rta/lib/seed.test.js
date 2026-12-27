/**
 * Hardware-free gate on which registry keys a signed-in seed resets to put the user back on
 * default settings: the fields of JellyfinUserSettings.xml, split by section as the app splits
 * them. Read from the real XML, so a setting added there is reset with no change here.
 *
 * `.test.js` (Vitest, `npm run test:scripts`, no device).
 */
import fs from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import {
  seedHome,
  seedLibraryLanding,
  seedSavedSignInOnDeadServer,
  GLOBAL,
  liveLanding,
  settingKeys,
  UNSAVED_FIELDS,
  unlistedUserSections,
} from './seed.js';

const writeRegistry = vi.fn();
const registry = { values: {} };
const deleteRegistrySections = vi.fn();
vi.mock('roku-test-automation', () => ({
  odc: {
    readRegistry: async () => registry,
    writeRegistry: (...args) => writeRegistry(...args),
    deleteRegistrySections: (...args) => deleteRegistrySections(...args),
  },
}));

it('writes Home settings once, over defaults and under identity fields', async () => {
  const session = { userId: 'test-user', token: 'test-token' };
  await seedHome(session, 'en_US', {
    userSettings: { playbackPlayNextEpisode: 'enabled', authToken: 'override' },
  });
  expect(writeRegistry).toHaveBeenCalledTimes(1);
  expect(writeRegistry.mock.calls[0][0].values['test-user']).toMatchObject({
    playbackPlayNextEpisode: 'enabled',
    playbackCinemaMode: null,
    authToken: 'test-token',
  });
});

it('refuses a setting that is not text, by its key, before it writes', async () => {
  writeRegistry.mockClear();
  const seed = (userSettings) =>
    seedHome({ userId: 'test-user', token: 'test-token' }, 'en_US', { userSettings });
  await expect(seed({ playbackBitrateLimit: 60 })).rejects.toThrow(
    "seed: playbackBitrateLimit is a number, and the registry holds only text. Pass '60' in quotes.",
  );
  await expect(seed({ uiDesignHideClock: true })).rejects.toThrow('uiDesignHideClock is a boolean');
  expect(writeRegistry).not.toHaveBeenCalled();
  await seed({ uiDesignHideClock: null, playbackBitrateLimit: '60' });
  expect(writeRegistry).toHaveBeenCalledTimes(1);
});

it('deletes the recent searches so a cold start begins with none', async () => {
  writeRegistry.mockClear();
  await seedHome({ userId: 'test-user', token: 'test-token' }, 'en_US');
  expect(writeRegistry.mock.calls[0][0].values['test-user'].searchRecent).toBeNull();
});

describe('seedSavedSignInOnDeadServer', () => {
  const session = { userId: 'test-user', token: 'test-token', serverUrl: 'https://real.test' };

  const seed = async (sections) => {
    writeRegistry.mockClear();
    deleteRegistrySections.mockClear();
    registry.values = Object.fromEntries(sections.map((name) => [name, {}]));
    try {
      await seedSavedSignInOnDeadServer(session, 'en_US', 'https://dead.test');
    } finally {
      registry.values = {};
    }
  };

  it('forgets every other saved user before it seeds', async () => {
    await seed([GLOBAL, 'test-user', 'viewer-1', 'viewer-2']);
    expect(deleteRegistrySections.mock.calls).toEqual([[{ sections: ['viewer-1', 'viewer-2'] }]]);
    expect(deleteRegistrySections.mock.invocationCallOrder[0]).toBeLessThan(
      writeRegistry.mock.invocationCallOrder[0],
    );
  });

  it('deletes nothing when no other user is saved', async () => {
    await seed([GLOBAL, 'test-user']);
    expect(deleteRegistrySections).not.toHaveBeenCalled();
  });
});

describe('seedLibraryLanding clearSort', () => {
  const session = { userId: 'test-user' };

  it('deletes the tab sort key with a second write, and leaves the landing write unchanged', async () => {
    writeRegistry.mockClear();
    await seedLibraryLanding(session, 'lib1', 'movies', { layout: 'grid', clearSort: true });
    expect(writeRegistry.mock.calls.map(([arg]) => arg)).toEqual([
      {
        values: {
          'test-user': {
            'display.lib1.defaultTab': 'movies',
            'display.lib1.layout_movies': 'grid',
          },
        },
      },
      { values: { 'test-user': { 'display.lib1.sort_movies': null } } },
    ]);
  });

  it('writes sort and extra in the same one write as the landing', async () => {
    writeRegistry.mockClear();
    await seedLibraryLanding(session, 'lib1', 'movies', {
      layout: 'grid',
      sort: 'DateCreated:desc',
      extra: { 'display.lib1.columns_movies': '3' },
    });
    expect(writeRegistry.mock.calls.map(([arg]) => arg)).toEqual([
      {
        values: {
          'test-user': {
            'display.lib1.defaultTab': 'movies',
            'display.lib1.layout_movies': 'grid',
            'display.lib1.sort_movies': 'DateCreated:desc',
            'display.lib1.columns_movies': '3',
          },
        },
      },
    ]);
  });

  it('writes the landing once when clearSort is not set', async () => {
    writeRegistry.mockClear();
    await seedLibraryLanding(session, 'lib1', 'movies', { layout: 'grid' });
    expect(writeRegistry).toHaveBeenCalledTimes(1);
  });
});

const XML = fs.readFileSync(
  new URL('../../../components/data/jellyfin/JellyfinUserSettings.xml', import.meta.url),
  'utf8',
);

describe('settingKeys', () => {
  const keys = settingKeys(XML);

  it("puts a user setting in the user's section, those the menu lists and those it does not", () => {
    expect(keys.user).toContain('uiRowLayout');
    expect(keys.user).toContain('itemGridShowItemCount');
    expect(keys.user).toContain('homeSection0');
  });

  it('puts a `global` setting in the global section, as isGlobalSetting does', () => {
    expect(keys.global).toContain('globalSplashScreen');
    expect(keys.user.filter((key) => key.startsWith('global'))).toEqual([]);
  });

  it('leaves out the fields not saved under their own name', () => {
    for (const field of UNSAVED_FIELDS) {
      expect(keys.user).not.toContain(field);
      expect(keys.global).not.toContain(field);
    }
  });

  // A rename in the XML would otherwise turn an exclusion into a delete of a real setting key
  it('names only fields the XML declares as unsaved', () => {
    for (const field of UNSAVED_FIELDS) expect(XML).toContain(`<field id="${field}"`);
  });

  it('reads a field id whatever the attributes after it', () => {
    expect(
      settingKeys('<field id="a" type="string" />\n<field  id="globalB" alwaysNotify="true"/>'),
    ).toEqual({ user: ['a'], global: ['globalB'] });
  });
});

describe('unlistedUserSections', () => {
  const ids = ['jellyrock', 'JellyRock', 'AAAA-1', 'bbbb2', 'cccc3'];

  it('returns the saved users the server does not list, never the app section', () => {
    expect(unlistedUserSections(ids, ['aaaa1'])).toEqual(['bbbb2', 'cccc3']);
  });

  it('matches ids whatever their case and dashes', () => {
    expect(unlistedUserSections(['AB-CD'], ['abcd'])).toEqual([]);
  });

  it('keeps everything when every saved user is listed', () => {
    expect(unlistedUserSections(['x1', 'JellyRock'], ['X1'])).toEqual([]);
  });
});

describe('liveLanding', () => {
  it('holds the display keys seedLibraryLanding writes, under the library id', async () => {
    writeRegistry.mockClear();
    const opts = { layout: 'grid', columns: 9, sort: 'SortName,Ascending', titles: false };
    await seedLibraryLanding({ userId: 'test-user' }, 'lib1', 'movies', opts);
    expect(liveLanding('lib1', 'movies', opts)).toEqual({
      displaySettings: {
        lib1: {
          defaultTab: 'movies',
          layout_movies: 'grid',
          sort_movies: 'SortName,Ascending',
          columns_movies: '9',
        },
      },
      itemGridShowTitles: false,
    });
    expect(writeRegistry.mock.calls[0][0].values['test-user']).toEqual({
      'display.lib1.defaultTab': 'movies',
      'display.lib1.layout_movies': 'grid',
      'display.lib1.sort_movies': 'SortName,Ascending',
      'display.lib1.columns_movies': '9',
      itemGridShowTitles: 'false',
    });
  });
});
