/**
 * Registry seeding to land the app deterministically on a screen.
 *
 * NOTE: these write the REAL `JellyRock` registry (not a `test-*` section)
 * because the app reads the real keys to decide which screen to show. That is
 * inherent to driving the real app from outside (unlike in-process Rooibos tests,
 * which the `test-*` isolation rule governs). Putting the device back afterwards
 * is [`registry.js`](registry.js)'s job: it snapshots the whole registry before
 * any of this runs, so nothing here needs a matching "and undo it" list.
 */
import fs from 'node:fs';
import { odc } from 'roku-test-automation';
import { getJson } from './jellyfin.js';
import { GLOBAL_SECTION, readRegistryValues } from './registry.js';

export const GLOBAL = GLOBAL_SECTION;

/** The settings node the app saves every setting from (JellyfinUserSettings.onSettingChanged). */
const SETTINGS_XML = new URL(
  '../../../components/data/jellyfin/JellyfinUserSettings.xml',
  import.meta.url,
);

/**
 * Fields of JellyfinUserSettings.xml that are not saved under their own name, as
 * JellyfinUserSettings.init leaves them out of the observer that saves: `displaySettings` is
 * saved as `display.*` keys (cleared by name below), the other two are never saved.
 */
export const UNSAVED_FIELDS = ['displaySettings', 'isLoaded', 'loadedAt'];

/**
 * The registry keys the app saves settings under, from the fields of JellyfinUserSettings.xml,
 * split by section as the app's isGlobalSetting splits them: a `global` name goes to the
 * global section, the rest to the user's.
 *
 * @param {string} xmlText - JellyfinUserSettings.xml
 * @returns {{ user: string[], global: string[] }}
 */
export function settingKeys(xmlText) {
  const keys = { user: [], global: [] };
  for (const [, name] of xmlText.matchAll(/<field\s+id="([^"]+)"/g)) {
    if (UNSAVED_FIELDS.includes(name)) continue;
    keys[name.startsWith('global') ? 'global' : 'user'].push(name);
  }
  return keys;
}

/**
 * The deletes (null = delete the key) that put a user back on default settings, as the app's own
 * Reset does: every saved setting in both sections, and the per-library `display.*` keys.
 * A seed lays its own values over these, so a value it sets still wins.
 *
 * Without this, a setting a spec wrote (by seeding it, or by changing it in the running app,
 * which saves it) reaches every spec after it: the registry is restored only when the whole run
 * ends. A library's view is the costly case: one left on Genres renders into #genreList, with
 * no #itemGrid, and breaks the next movie-grid nav.
 */
async function defaultSettingsValues(userId) {
  const keys = settingKeys(fs.readFileSync(SETTINGS_XML, 'utf8'));
  const nulls = (names) => Object.fromEntries(names.map((name) => [name, null]));
  const reg = await odc.readRegistry().catch(() => null);
  const displayKeys = Object.keys(reg?.values?.[userId] || {}).filter((key) =>
    key.startsWith('display.'),
  );
  return { [GLOBAL]: nulls(keys.global), [userId]: nulls([...keys.user, ...displayKeys]) };
}

/**
 * Write a signed-in seed: `globalValues` and `userValues` laid over default settings
 * (defaultSettingsValues), in one registry write.
 *
 * The registry holds only text, and the device refuses a write with any other value by naming
 * the section alone, so a value that is not text is refused here by its key.
 */
async function writeSignedInSeed(userId, globalValues, userValues) {
  for (const [key, value] of Object.entries({ ...globalValues, ...userValues })) {
    // Null deletes the key, and an undefined value is never sent.
    if (value === null || value === undefined || typeof value === 'string') continue;
    throw new Error(
      `seed: ${key} is a ${typeof value}, and the registry holds only text. Pass '${value}' in quotes.`,
    );
  }
  const defaults = await defaultSettingsValues(userId);
  await odc.writeRegistry({
    values: {
      [GLOBAL]: { ...defaults[GLOBAL], ...globalValues },
      // Recent searches are not a setting, so the defaults never cover them: a cold start must begin with none.
      [userId]: { ...defaults[userId], searchRecent: null, ...userValues },
    },
  });
}

/**
 * Prove a seed actually survived the relaunch.
 *
 * The failure this exists to catch is silent and expensive. The app reads the
 * registry only when it starts, so a seed reaches it only through a cold start;
 * if the app did not start cold, it keeps its in-memory session and can write it
 * back over the seed. The suite then drives an app
 * pointed at the wrong server using the seeded server's item ids: every
 * content-dependent test fails with an unrelated-looking timeout, and a capture
 * run would silently photograph the wrong library. It cost a full CI run and two
 * device runs to trace once, hence a loud, specific assertion instead.
 *
 * Seeds return their own expected `server` value (a URL, or `null` for
 * server-select, where the key is deleted on purpose), so this stays correct
 * as seeds are added.
 *
 * ## The default tab, when one was seeded
 *
 * `server` alone cannot see a lost seed when two seeds in a row name the same server,
 * which is every pair of Home seeds in the suite. A seeded default tab can: pass what
 * `seedLibraryLanding` returned, and this also checks the tab the APP holds in memory
 * (`m.global.user.settings.displaySettings`, filled from the registry at login). The
 * registry alone would hold the seed even if the app never read it again, so only the
 * app's copy proves the cold start happened. Call it after `hardRelaunch()`, which
 * returns once the login flow has landed.
 *
 * @param {string|null} expectedServer - what the seed said it wrote
 * @param {string} label - screen / test name, for the error message
 * @param {object} [options]
 * @param {{libraryId: string, view: string}|null} [options.landing] - what
 *   `seedLibraryLanding` returned, to check the default tab as well
 */
export async function assertSeedTookEffect(expectedServer, label, { landing = null } = {}) {
  const values = (await odc.readRegistry({}))?.values || {};
  const live = values[GLOBAL]?.server ?? null;
  const want = expectedServer ?? null;
  if (live !== want) {
    throw new Error(
      `seed did not take for "${label}": registry says server=${JSON.stringify(live)} ` +
        `but the seed wrote ${JSON.stringify(want)}. The app did not start cold and wrote ` +
        'its in-memory session back over the seed: the relaunch after seeding must be ' +
        'hardRelaunch(), which confirms the app exited before launching it again.',
    );
  }
  if (!landing) return;
  // Named field only: `displaySettings` holds view settings, never a credential, while a
  // read of `m.global.user` whole would carry `authToken` into whatever logs the error.
  const held = await heldDefaultTab(landing.libraryId);
  if (held === landing.view) return;
  throw new Error(
    `seed did not take for "${label}": the app holds default tab ${JSON.stringify(held)} ` +
      `for library ${landing.libraryId}, but the seed wrote ${JSON.stringify(landing.view)}. ` +
      'The app did not read the registry again after the seed, so it did not start cold: ' +
      'the relaunch after seeding must be hardRelaunch().',
  );
}

/**
 * Seed registry to land logged-in on Home as the demo user, in `locale`, on default settings
 * (defaultSettingsValues), with any settings the spec pins applied in the same write.
 */
export async function seedHome(session, locale, { userSettings = {} } = {}) {
  await writeSignedInSeed(
    session.userId,
    {
      server: session.serverUrl,
      active_user: session.userId,
      globalRememberMe: 'true',
      globalTranslationLocale: locale,
    },
    {
      ...userSettings,
      authToken: session.token,
      serverId: session.serverId,
      username: session.username,
      primaryImageTag: session.primaryImageTag,
      translationLocale: locale,
    },
  );
  return session.serverUrl;
}

/** The user's stored values for `keys`, read through the bounded registry read (`undefined` when absent). */
export async function userSettingValues(userId, keys) {
  const section = (await readRegistryValues())[userId] ?? {};
  return Object.fromEntries(keys.map((key) => [key, section[key]]));
}

/**
 * Seed the user's recent searches (`searchHistory.KEY`, a JSON array of strings, newest
 * first). No relaunch needed: `searchHistory.load()` reads the registry each time the
 * search screen fills its suggestion column.
 */
export async function seedSearchHistory(session, terms) {
  await odc.writeRegistry({
    values: { [session.userId]: { searchRecent: JSON.stringify(terms) } },
  });
}

/** A `saved_servers` list entry built from an authenticated session (mirrors SaveServerList's shape). */
export function savedServerEntry(session) {
  return {
    name: session.serverName,
    id: session.serverId, // GUID: what a cast's serverId is matched against (findServerInList)
    baseUrl: session.serverUrl, // canonical https URL; the reachability pre-flight probes this
    originalUrl: session.serverUrl, // becomes the `server` setting on switch (canonical = no redirect step)
    iconUrl: 'pkg:/images/branding/logo-icon120.jpg',
    iconWidth: 120,
    iconHeight: 120,
  };
}

/**
 * Seed registry to land logged-in on Home as `primary`'s user, with `saved_servers` listing
 * every passed session. This is the state a cast-to-another-server demo needs: signed into one
 * demo server while another is saved, so a cast naming the other server's GUID resolves to a
 * saved entry and prompts the switch (replayRoute.findSavedServerByGuid). All sessions are demo
 * servers (privacy). Composes seedHome's logged-in keys with the SaveServerList saved_servers shape.
 */
export async function seedHomeWithSavedServers(primary, sessions, locale) {
  const savedServers = { serverList: sessions.map(savedServerEntry) };
  await writeSignedInSeed(
    primary.userId,
    {
      server: primary.serverUrl,
      active_user: primary.userId,
      globalRememberMe: 'true',
      globalTranslationLocale: locale,
      saved_servers: JSON.stringify(savedServers),
    },
    {
      authToken: primary.token,
      serverId: primary.serverId,
      username: primary.username,
      primaryImageTag: primary.primaryImageTag,
      translationLocale: locale,
    },
  );
  return primary.serverUrl;
}

/**
 * The `saved_servers` value holding `servers` in order, each a session or any
 * `{ serverName, serverId, serverUrl }`, in the shape `SaveServerList()` persists.
 */
export function savedServersJson(...servers) {
  return JSON.stringify({
    serverList: servers.map(({ serverName, serverId, serverUrl }) => ({
      name: serverName,
      id: serverId,
      baseUrl: serverUrl, // canonical (https) URL the app connects to
      originalUrl: serverUrl.replace(/^https?:\/\//, ''), // bare URL shown in the picker
      // Match SaveServerList()'s persisted shape (`config.bs`) so the picker
      // renders the Jellyfin branding icon next to the entry, not a blank slot.
      iconUrl: 'pkg:/images/branding/logo-icon120.jpg',
      iconWidth: 120,
      iconHeight: 120,
    })),
  });
}

/**
 * Seed a saved sign-in whose server nothing answers: `server` is `deadServer` and the saved
 * servers list holds the session's real one, so Connect on the server picker reaches it
 * (`listed` saves others in its place).
 * `activeUser: null` deletes the active user, and `userServerId` sets the server id the user
 * was saved for. Returns the seeded server for `assertSeedTookEffect`.
 *
 * Every other saved user is forgotten first: the user picker lists them all, and a spec that
 * made an account leaves it saved.
 */
export async function seedSavedSignInOnDeadServer(
  session,
  locale,
  deadServer,
  { activeUser = session.userId, userServerId = session.serverId, listed = [session] } = {},
) {
  await forgetUsersExcept([session.userId]);
  await seedHome(session, locale);
  await odc.writeRegistry({
    values: {
      // After seedHome, which writes the session's own serverId.
      [session.userId]: { serverId: userServerId },
      [GLOBAL]: {
        server: deadServer,
        active_user: activeUser,
        saved_servers: savedServersJson(...listed),
      },
    },
  });
  return deadServer;
}

/**
 * Seed registry to land on the SERVER-select screen with `servers` saved, in order (see
 * `savedServersJson()`). Each is saved under its bare scheme-less URL (the demo's is "demo.jellyfin.org/stable") so the picker entry demonstrates the
 * URL parser / http->https redirect we follow on submit. The login router shows server-select interactively whenever `server` is
 * unset (`loginRouter.bs`), so we delete `server` (and `active_user`) and populate
 * `saved_servers`. The remote demo server isn't SSDP-discoverable, so it surfaces
 * via SetServerScreen's "Pass 2" saved-server injection. `id` matches the session's
 * serverId so that pass dedups correctly and marks the entry deletable.
 */
export async function seedServerSelect(servers, locale) {
  await odc.writeRegistry({
    values: {
      [GLOBAL]: {
        server: null, // delete -> LoginFlow shows server-select interactively
        active_user: null,
        globalRememberMe: 'false',
        globalTranslationLocale: locale,
        saved_servers: savedServersJson(...servers),
      },
    },
  });
  return null; // `server` is absent on this screen on purpose
}

/** Seed registry to land on the user-select screen (server known, no active user). */
export async function seedUserSelect(session, locale) {
  // Delete only active_user (null = delete that key) so the login router stops at
  // user-select; set the pre-login language. Non-destructive: saved_servers /
  // available_users are preserved. globalTranslationLocale is the only lever that
  // localizes this pre-login screen (the Part-1 feature this work depends on).
  await odc.writeRegistry({
    values: {
      [GLOBAL]: {
        server: session.serverUrl,
        active_user: null,
        username: null, // Manual Login opens empty, not with what this Roku last saved
        password: null,
        globalRememberMe: 'false',
        globalTranslationLocale: locale,
      },
    },
  });
  return session.serverUrl;
}

/**
 * The saved servers a picture shows. Both addresses are examples (RFC 1918, RFC 2606): the test
 * server's own address is someone's home network, and a picture is public.
 */
export const PICTURED_SERVERS = [
  {
    serverName: 'Home server',
    serverId: '00000000000000000000000000000001',
    serverUrl: 'http://192.168.1.50:8096',
  },
  {
    serverName: 'Cabin server',
    serverId: '00000000000000000000000000000002',
    serverUrl: 'https://jellyfin.example.com',
  },
];

/** A saved server nothing answers: the Roku's own address on a closed port, refused at once. */
export const DEAD_SERVER = 'http://127.0.0.1:9';

/**
 * The seed of each `state` in `screens.js` that starts signed out. Each takes the session and the
 * locale, and answers the server `assertSeedTookEffect()` must find.
 */
export const SIGN_IN_SEEDS = {
  userSelect: seedUserSelect,
  serverSelect: (_session, locale) => seedServerSelect(PICTURED_SERVERS, locale),
  serverUnreachable: (session, locale) =>
    seedSavedSignInOnDeadServer(session, locale, DEAD_SERVER, { listed: PICTURED_SERVERS }),
};

/**
 * The default tab the app holds in memory for a library (the gear's Default tab, filled
 * from the registry at login), or `undefined` when it keeps none.
 *
 * Read by keyPath, not off the whole displaySettings map: ODC lowercases the keys of an
 * associative array read whole, so `defaultTab` would read as missing there.
 */
export async function heldDefaultTab(libraryId) {
  const read = await odc.getValue({
    base: 'global',
    keyPath: `user.settings.displaySettings.${libraryId}.defaultTab`,
  });
  return read?.found === false ? undefined : read?.value;
}

/** A library landing's display keys, without their `display.<libraryId>.` prefix. */
function landingKeys(view, { layout, columns, sort } = {}) {
  const keys = { defaultTab: view };
  if (layout) keys[`layout_${view}`] = layout;
  if (sort) keys[`sort_${view}`] = sort;
  if (columns !== undefined) keys[`columns_${view}`] = String(columns);
  return keys;
}

/**
 * A library landing as `startFrom`'s `live` settings (ADR 0071): the keys `seedLibraryLanding`
 * writes, held in `user.settings.displaySettings` under the library id, and `titles` as
 * `itemGridShowTitles`. The app reads them when the library opens, so no restart is needed.
 */
export function liveLanding(libraryId, view, { layout, columns, sort, titles } = {}) {
  const live = { displaySettings: { [libraryId]: landingKeys(view, { layout, columns, sort }) } };
  if (titles !== undefined) live.itemGridShowTitles = titles;
  return live;
}

/**
 * Seed a deterministic DEFAULT TAB for a library so a capture doesn't depend on what
 * the device or the server picked. The Roku's choice is kept per library in the user's
 * registry under `display.<libraryId>.defaultTab` (set from the library's gear menu;
 * read at login by `TransformDisplaySettings` in `session.bs`), and it wins over a tab
 * picked in the web client. The name is older than the setting.
 * `libraryId` is resolved at runtime (libraryIdFor), never hardcoded. Call after
 * seedHome and before relaunch; the per-key write merges into the user section
 * seedHome wrote.
 *
 * `view` is a tab id (`movies`, `shows`, `genres`; `source/GridView/libraryTab.bs`),
 * never a name saved before those ids: the grid would not find it among its tabs. How
 * a view is drawn is a separate setting, saved per view as `display.<libraryId>.layout_<view>`
 * (`libraryLayout.settingKey`): pass `layout` (`presentation`) to seed it for `view` too,
 * or leave it out for the library's default.
 *
 * `columns` seeds the grid size for `view` (`display.<libraryId>.columns_<view>`, 3 to 11, as
 * `libraryGrid.MIN_COLUMNS` and `MAX_COLUMNS` bound it), and `titles` seeds the app-wide
 * `itemGridShowTitles`. Each is written only when passed, so the library keeps its defaults
 * otherwise (`seedHome` clears both). `clearSort` deletes the tab's saved sort
 * (`display.<libraryId>.sort_<view>`) in a second write, so the tab opens on its default sort.
 *
 * `sort` seeds the tab's sort (`display.<libraryId>.sort_<view>`) and `extra` any further keys of
 * the user's section, both in the same write as the rest.
 *
 * @param {{layout?: string, columns?: number, titles?: boolean, clearSort?: boolean, sort?: string, extra?: Object<string, string>}} [options]
 * @returns {Promise<{libraryId: string, view: string}|null>} what was written, for
 *   `assertSeedTookEffect`'s `landing` option; `null` when nothing was.
 */
export async function seedLibraryLanding(
  session,
  libraryId,
  view,
  { layout, columns, titles, clearSort, sort, extra } = {},
) {
  if (!libraryId || !view) return null;
  const keys = Object.fromEntries(
    Object.entries(landingKeys(view, { layout, columns, sort })).map(([k, v]) => [
      `display.${libraryId}.${k}`,
      v,
    ]),
  );
  if (titles !== undefined) keys.itemGridShowTitles = titles ? 'true' : 'false';
  Object.assign(keys, extra);
  await odc.writeRegistry({ values: { [session.userId]: keys } });
  // A second write, as a null value deletes the key: the tab then opens on its default sort.
  if (clearSort) {
    await odc.writeRegistry({
      values: { [session.userId]: { [`display.${libraryId}.sort_${view}`]: null } },
    });
  }
  return { libraryId, view };
}

const normalizeId = (id) => String(id).toLowerCase().replace(/-/g, '');

/**
 * The registry sections of saved users the server does not list publicly: every section but
 * the app's own (`getSavedUsers()` in config.bs skips `jellyrock` the same way), whose id is not
 * in `publicIds`. Ids compare without case or dashes.
 *
 * @param {string[]} sections - every registry section name
 * @param {string[]} publicIds - ids from `GET /Users/Public`
 */
export function unlistedUserSections(sections, publicIds) {
  const listed = new Set(publicIds.map(normalizeId));
  return sections.filter(
    (name) => name.toLowerCase() !== GLOBAL.toLowerCase() && !listed.has(normalizeId(name)),
  );
}

/**
 * Forget every saved user whose id is not in `keepIds`.
 *
 * @param {string[]} keepIds
 * @returns {Promise<string[]>} the sections deleted
 */
async function forgetUsersExcept(keepIds) {
  const sections = Object.keys((await odc.readRegistry({}))?.values || {});
  const doomed = unlistedUserSections(sections, keepIds);
  if (doomed.length) await odc.deleteRegistrySections({ sections: doomed });
  return doomed;
}

/**
 * Forget the saved users the server does not list, so the user-select screen shows only what
 * the server shows. `loginRouter.buildPublicUserList` adds every saved user of this server, and
 * an earlier screen's sign-in as the hidden screenshot user leaves his section behind. Only the
 * store capture calls this: the functional specs keep `seedUserSelect` non-destructive.
 *
 * @returns {Promise<string[]>} the sections deleted
 */
export async function forgetUnlistedUsers(session) {
  const publicUsers = await getJson(new URL('/Users/Public', session.serverUrl).href, {});
  if (!Array.isArray(publicUsers) || publicUsers.length === 0) {
    throw new Error('GET /Users/Public listed no users, so no saved user can be told apart');
  }
  return forgetUsersExcept(publicUsers.map((u) => u.Id));
}

/**
 * The entry for `settingName` in settings.json, the same file the app builds its Settings
 * menu from: `{ title, options, ... }`, or `undefined` when no entry has that name.
 */
export function readSettingEntry(settingName) {
  const tree = JSON.parse(
    fs.readFileSync(new URL('../../../settings/settings.json', import.meta.url), 'utf8'),
  );
  const find = (nodes) => {
    for (const node of nodes) {
      if (node.settingName === settingName) return node;
      const found = node.children ? find(node.children) : undefined;
      if (found) return found;
    }
    return undefined;
  };
  return find(tree);
}
