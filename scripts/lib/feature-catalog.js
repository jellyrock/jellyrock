/**
 * The feature catalog: docs/dev/feature-catalog/, one YAML file per group. How to write an
 * entry is in docs/dev/definition-of-done.md, and why in ADR 0073.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import Ajv from 'ajv';
import fg from 'fast-glob';
import YAML from 'yaml';

const { featurePageFiles } = createRequire(import.meta.url)('./feature-facts.cjs');

export const CATALOG_DIR = 'docs/dev/feature-catalog';
const SETTINGS_FILE = 'settings/settings.json';
const API_FILE = 'source/api/ApiClient.bs';
const DIALOGS_FILE = 'source/utils/dialogs.bs';

const read = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const asList = (value) => (Array.isArray(value) ? value : []);

/** Every `settingName` in the settings tree. */
export function settingNames(node, names = new Set()) {
  if (node && typeof node === 'object') {
    if (typeof node.settingName === 'string') names.add(node.settingName);
    for (const child of Object.values(node)) settingNames(child, names);
  }
  return names;
}

/** The ApiClient functions that choose a request by Jellyfin version. */
export function versionedRequests(source) {
  const names = new Set();
  let current;
  for (const line of source.split('\n')) {
    const start = line.match(
      /^\s*(?:(?:public|private|protected|override)\s+)*function\s+(\w+)\(/i,
    );
    if (start) current = start[1];
    else if (current && /^\s*(?:else\s*)?if\b.*\bgetApiVersion\(\)/i.test(line)) names.add(current);
  }
  return names;
}

/** The values of the DialogId enum. */
export function dialogIds(source) {
  const names = new Set();
  let inside = false;
  for (const line of source.split('\n')) {
    if (/^\s*end enum\b/i.test(line)) inside = false;
    else if (/^\s*enum\s+DialogId\b/i.test(line)) inside = true;
    else if (inside && !/^\s*'/.test(line)) {
      const value = line.match(/=\s*"([^"]*)"/)?.[1];
      if (value === undefined) continue;
      if (names.has(value)) {
        throw new Error(`${DIALOGS_FILE}: DialogId lists "${value}" twice`);
      }
      names.add(value);
    }
  }
  if (names.size === 0) {
    throw new Error(`${DIALOGS_FILE}: found no DialogId values`);
  }
  return names;
}

/** What the app has, for the names in an entry to be checked against. */
export function appFacts(root, screenNames) {
  return {
    pages: new Set(featurePageFiles(root).map((file) => file.replace(/\.md$/, ''))),
    settings: settingNames(JSON.parse(read(root, SETTINGS_FILE))),
    requests: versionedRequests(read(root, API_FILE)),
    screens: new Set(screenNames),
    dialogs: dialogIds(read(root, DIALOGS_FILE)),
    matches: (pattern) => fg.sync(pattern, { cwd: root }).length > 0,
  };
}

/** Each group file's name and text. */
export function readGroups(root) {
  const dir = path.join(root, CATALOG_DIR);
  return fs
    .readdirSync(dir)
    .filter((file) => /\.ya?ml$/.test(file))
    .sort()
    .map((file) => ({ file, text: fs.readFileSync(path.join(dir, file), 'utf8') }));
}

/** The catalog files that name no group, and the groups with no file. */
export function groupProblems(files, groups) {
  const expected = groups.map(({ id }) => `${id}.yml`);
  return [
    ...files
      .filter((file) => !expected.includes(file))
      .map((file) => `${file}: not a group in scripts/lib/feature-groups.js`),
    ...expected
      .filter((file) => !files.includes(file))
      .map((file) => `${file}: missing, and scripts/lib/feature-groups.js lists its group`),
  ];
}

/** The entries of every group, and what is wrong with them. */
export function checkCatalog(groups, schema, facts) {
  const validate = new Ajv({ allErrors: true }).compile(schema);
  const problems = [];
  const entries = [];
  const seen = new Map();

  for (const { file, text } of groups) {
    let group;
    try {
      group = YAML.parse(text);
    } catch (error) {
      problems.push(`${file}: not valid YAML (${error.message.split('\n')[0]})`);
      continue;
    }
    if (!validate(group)) {
      for (const { keyword, instancePath, message, params } of validate.errors) {
        // The errors inside the branch say what is wrong.
        if (keyword === 'if') continue;
        const [, index, ...field] = instancePath.split('/');
        const name = group?.[index]?.id ?? (index === undefined ? 'the file' : `entry ${index}`);
        const extra = params.additionalProperty ? ` ("${params.additionalProperty}")` : '';
        problems.push(`${file}: ${[name, ...field].join(' ')} ${message}${extra}`);
      }
      continue;
    }
    for (const entry of group) {
      const fail = (problem) => problems.push(`${file}: ${entry.id} ${problem}`);
      if (seen.has(entry.id)) fail(`has the same id as an entry in ${seen.get(entry.id)}`);
      seen.set(entry.id, file);
      entries.push(entry);

      if (typeof entry.page === 'string' && !facts.pages.has(entry.page)) {
        fail(`names page "${entry.page}", which is not in docs/user/features/`);
      }
      const settings = entry.settings ?? {};
      for (const setting of Object.keys(settings)) {
        if (!facts.settings.has(setting)) {
          fail(`names setting "${setting}", which is not in ${SETTINGS_FILE}`);
        }
      }
      for (const screen of [entry.screens, ...Object.values(settings)].flatMap(asList)) {
        if (!facts.screens.has(screen)) {
          fail(`names screen "${screen}", which is not in tests/rta/screens.js`);
        }
      }
      for (const request of asList(entry.api)) {
        if (!facts.requests.has(request)) {
          fail(`names "${request}", which is not a function in ${API_FILE} that reads the version`);
        }
      }
      for (const dialog of asList(entry.dialogs)) {
        if (!facts.dialogs.has(dialog)) {
          fail(`names dialog "${dialog}", which is not in DialogId (${DIALOGS_FILE})`);
        }
      }
      for (const pattern of [entry.unit, entry.rta].flatMap(asList)) {
        if (!facts.matches(pattern)) fail(`names "${pattern}", which matches no file`);
      }
    }
  }
  return { entries, problems };
}

/** How many gaps the entries leave, by kind. */
export function countGaps(entries) {
  const counts = { owed: 0, none: 0 };
  for (const { page, screens, unit, rta, settings = {} } of entries) {
    for (const value of [page, screens, unit, rta, ...Object.values(settings)]) {
      if (value.owed) counts.owed += 1;
      if (value.none) counts.none += 1;
    }
  }
  return counts;
}
