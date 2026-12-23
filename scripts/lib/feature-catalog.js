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
import { FIXTURE_NEEDS, REQUIRED_FIXTURE_CASES } from '../../tests/rta/lib/fixture-contract.js';
import { appFiles, screenComponents, versionBranches } from './app-surface.js';
import { CATALOG_DIR, groupFile } from './feature-groups.js';

const { featurePageFiles } = createRequire(import.meta.url)('./feature-facts.cjs');

const SETTINGS_FILE = 'settings/settings.json';
const DIALOGS_FILE = 'source/utils/dialogs.bs';
const PREFLIGHT_FILE = 'scripts/rta-preflight.js';
const NEEDS_FILE = 'tests/rta/lib/fixture-contract.js';
export const EXEMPT_FILE = 'exempt.yml';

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

/** The names of the checks the RTA preflight runs on the test server. */
export function preflightChecks(source) {
  const names = new Set([...source.matchAll(/\bcheck\('([\w-]+)'/g)].map((match) => match[1]));
  if (names.size === 0) throw new Error(`${PREFLIGHT_FILE}: found no checks`);
  return names;
}

/** What the app has, for the names in an entry to be checked against. */
export function appFacts(root, screens) {
  const { names, problems } = versionBranches(
    appFiles(root, ['source/**/*.bs', 'components/**/*.bs']),
  );
  return {
    pages: new Set(featurePageFiles(root).map((file) => file.replace(/\.md$/, ''))),
    settings: settingNames(JSON.parse(read(root, SETTINGS_FILE))),
    api: names,
    components: screenComponents(appFiles(root, 'components/**/*.xml'), read(root, DIALOGS_FILE)),
    screens: new Set(screens.map((screen) => screen.name)),
    photographed: new Set(screens.filter((screen) => screen.capture).map((screen) => screen.name)),
    dialogs: dialogIds(read(root, DIALOGS_FILE)),
    needs: FIXTURE_NEEDS,
    proofs: new Set([
      ...preflightChecks(read(root, PREFLIGHT_FILE)),
      ...Object.keys(REQUIRED_FIXTURE_CASES),
    ]),
    matches: (pattern) => fg.sync(pattern, { cwd: root }).length > 0,
    problems,
  };
}

/** Each group file's name and text. */
export function readGroups(root) {
  const dir = path.join(root, CATALOG_DIR);
  return fs
    .readdirSync(dir)
    .filter((file) => /\.ya?ml$/.test(file) && file !== EXEMPT_FILE)
    .sort()
    .map((file) => ({ file, text: fs.readFileSync(path.join(dir, file), 'utf8') }));
}

/** The catalog files that name no group, and the groups with no file. */
export function groupProblems(files, groups) {
  const expected = groups.map(groupFile);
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
      for (const branch of asList(entry.api)) {
        if (!facts.api.has(branch)) {
          fail(`names "${branch}", which is not a function that branches on the server's version`);
        }
      }
      for (const dialog of asList(entry.dialogs)) {
        if (!facts.dialogs.has(dialog)) {
          fail(`names dialog "${dialog}", which is not in DialogId (${DIALOGS_FILE})`);
        }
      }
      for (const need of asList(entry.fixture)) {
        if (!Object.hasOwn(facts.needs, need)) {
          fail(`names need "${need}", which is not in FIXTURE_NEEDS (${NEEDS_FILE})`);
        }
      }
      for (const component of asList(entry.components)) {
        if (!facts.components.has(component)) {
          fail(`names component "${component}", which is not a screen or panel built on JRGroup`);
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

/** Each need no entry lists, and each `provedBy` that names nothing CI runs. */
export function needProblems(entries, { needs, proofs }) {
  const listed = new Set(entries.flatMap(({ fixture }) => asList(fixture)));
  return Object.entries(needs).flatMap(([name, { provedBy = [] }]) => [
    ...(listed.has(name) ? [] : [`${NEEDS_FILE}: need "${name}" is in no entry, so remove it`]),
    ...provedBy
      .filter((proof) => !proofs.has(proof))
      .map(
        (proof) =>
          `${NEEDS_FILE}: need "${name}" is proved by "${proof}", which is not a check in ${PREFLIGHT_FILE} or a spec in REQUIRED_FIXTURE_CASES`,
      ),
  ]);
}

const COVERED = [
  { field: 'settings', noun: 'setting', file: SETTINGS_FILE },
  { field: 'dialogs', noun: 'dialog', file: DIALOGS_FILE },
  { field: 'components', noun: 'screen component' },
  { field: 'api', noun: 'server-version branch' },
];

/** The exemptions in exempt.yml, and what is wrong with their form. */
export function readExempt(text, schema) {
  let exempt;
  try {
    exempt = YAML.parse(text);
  } catch (error) {
    return {
      exempt: {},
      problems: [`${EXEMPT_FILE}: not valid YAML (${error.message.split('\n')[0]})`],
    };
  }
  const validate = new Ajv({ allErrors: true }).compile(schema);
  if (validate(exempt)) return { exempt, problems: [] };
  const problems = validate.errors.map(({ instancePath, message, params }) => {
    const extra = params.additionalProperty ? ` ("${params.additionalProperty}")` : '';
    const where = instancePath.split('/').filter(Boolean).join(' ') || 'the file';
    return `${EXEMPT_FILE}: ${where} ${message}${extra}`;
  });
  return { exempt: {}, problems };
}

/** What the app has that no entry names and nothing exempts, and each exemption gone stale. */
export function coverageProblems(entries, exempt, facts) {
  const problems = [];
  for (const { field, noun, file } of COVERED) {
    const claimed = new Map();
    for (const entry of entries) {
      const names = field === 'settings' ? Object.keys(entry.settings ?? {}) : asList(entry[field]);
      for (const name of names) claimed.set(name, entry.id);
    }
    const exempted = Object.keys(exempt[field] ?? {});
    for (const name of facts[field].keys()) {
      if (claimed.has(name) || exempted.includes(name)) continue;
      problems.push(
        `${noun} "${name}" (${file ?? facts[field].get(name)}) is in no entry: add it to its feature's \`${field}\`, or exempt it in ${EXEMPT_FILE} with the reason`,
      );
    }
    for (const name of exempted) {
      if (!facts[field].has(name)) {
        problems.push(`${EXEMPT_FILE}: ${field} "${name}" is not in the app, so remove it`);
      } else if (claimed.has(name)) {
        problems.push(
          `${EXEMPT_FILE}: ${field} "${name}" is in the entry ${claimed.get(name)}, so remove it here`,
        );
      }
    }
  }
  const shown = new Set(
    entries.flatMap(({ screens, settings = {} }) =>
      [screens, ...Object.values(settings)].flatMap(asList),
    ),
  );
  for (const name of facts.photographed) {
    if (!shown.has(name)) {
      problems.push(
        `screen "${name}" (tests/rta/screens.js) takes a screenshot and is in no entry: add it to the \`screens\` of the feature it shows`,
      );
    }
  }
  return problems;
}
