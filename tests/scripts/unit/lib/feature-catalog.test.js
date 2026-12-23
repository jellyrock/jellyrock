// The feature catalog check: what it accepts, and each mistake it names.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import {
  checkCatalog,
  countGaps,
  coverageProblems,
  dialogIds,
  groupProblems,
  needProblems,
  preflightChecks,
  readExempt,
  settingNames,
} from '../../../../scripts/lib/feature-catalog.js';
import { CATALOG_DIR } from '../../../../scripts/lib/feature-groups.js';
import { screenComponents, versionBranches } from '../../../../scripts/lib/app-surface.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const schema = JSON.parse(readFileSync(join(ROOT, CATALOG_DIR, 'schema.json'), 'utf8'));

const exemptSchema = JSON.parse(
  readFileSync(join(ROOT, CATALOG_DIR, 'exempt-schema.json'), 'utf8'),
);

const facts = {
  pages: new Set(['a-page']),
  settings: new Set(['aSetting', 'otherSetting']),
  api: new Map([['BuildAThing', 'source/a.bs']]),
  components: new Map([['AScreen', 'components/a.xml']]),
  photographed: new Set(['aScreen']),
  screens: new Set(['aScreen']),
  dialogs: new Set(['a-dialog']),
  needs: { 'a-movie': { what: 'A movie' } },
  proofs: new Set(['a-check']),
  matches: (pattern) => !pattern.includes('missing'),
};

const full = {
  id: 'a-feature',
  sees: 'Something the user can see',
  server: '12',
  page: 'a-page',
  fixture: ['a-movie'],
  settings: { aSetting: ['aScreen'] },
  api: ['BuildAThing'],
  dialogs: ['a-dialog'],
  components: ['AScreen'],
  screens: ['aScreen'],
  unit: ['tests/source/unit/a.spec.bs'],
  rta: ['tests/rta/specs/a.spec.js'],
};

const gaps = {
  id: 'a-gap',
  sees: 'Something not covered yet',
  page: { owed: 'No page covers it' },
  settings: { otherSetting: { none: 'It changes no screen' } },
  screens: { none: 'A picture shows nothing new' },
  unit: { owed: 'No spec covers it' },
  rta: { owed: 'No test opens it' },
};

const check = (...groups) =>
  checkCatalog(
    groups.map((entries, index) => ({
      file: `group${index}.yml`,
      text: typeof entries === 'string' ? entries : YAML.stringify(entries),
    })),
    schema,
    facts,
  );

/** The problems of the full entry with some fields changed. */
const problemsWith = (changes) => check([{ ...full, ...changes }]).problems.join('\n');

describe('checkCatalog', () => {
  it('passes a full entry and one with every gap kind, and counts the gaps', () => {
    const { entries, problems } = check([full, gaps]);
    expect(problems).toEqual([]);
    expect(countGaps(entries)).toEqual({ owed: 3, none: 2 });
  });

  it.each([
    ['a missing required field', { sees: undefined }, /sees/],
    ['an unknown field', { dialog: ['x'] }, /"dialog"/],
    ['an unquoted server version', { server: 12 }, /server must be string/],
    ['a short reason', { rta: { owed: 'later' } }, /rta owed/],
    ['a gap with both kinds', { rta: { owed: 'No test opens it', none: 'Never will be' } }, /rta/],
    ['a unit path outside tests/source/', { unit: ['tests/rta/a.spec.bs'] }, /unit 0/],
    ['an rta path outside tests/rta/specs/', { rta: ['tests/rta/a.spec.js'] }, /rta 0/],
    ['an unknown page', { page: 'no-page' }, /page "no-page"/],
    ['an unknown setting', { settings: { noSetting: ['aScreen'] } }, /setting "noSetting"/],
    ['an unknown screen', { screens: ['noScreen'] }, /screen "noScreen"/],
    ['an unknown request', { api: ['BuildNothing'] }, /"BuildNothing"/],
    ['an unknown dialog', { dialogs: ['no-dialog'] }, /dialog "no-dialog"/],
    ['an unknown need', { fixture: ['no-movie'] }, /need "no-movie"/],
    ['a need named like a built-in', { fixture: ['toString'] }, /need "toString"/],
    ['an unknown component', { components: ['NoScreen'] }, /component "NoScreen"/],
    ['a pattern that matches no file', { unit: ['tests/source/missing.spec.bs'] }, /no file/],
  ])('names the entry for %s', (_mistake, changes, message) => {
    const problems = problemsWith(changes);
    expect(problems).toMatch(/a-feature/);
    expect(problems).toMatch(message);
  });

  it('names the entry for a reason that a comma split', () => {
    const text = [
      '- id: a-feature',
      '  sees: Something the user can see',
      '  page: a-page',
      '  screens: [aScreen]',
      '  unit: [tests/source/unit/a.spec.bs]',
      '  rta: { none: It changes what plays, and no screen }',
    ].join('\n');
    expect(check(text).problems.join('\n')).toMatch(/a-feature rta/);
  });

  it('names the entry for an id used in two groups', () => {
    expect(check([full], [full]).problems).toEqual([
      'group1.yml: a-feature has the same id as an entry in group0.yml',
    ]);
  });

  it('names the file for text that is not YAML', () => {
    expect(check('- id: [').problems).toEqual([
      expect.stringMatching(/^group0\.yml: not valid YAML/),
    ]);
  });
});

describe('needProblems', () => {
  const needs = { 'a-movie': { what: 'A movie', provedBy: ['a-check'] } };

  it('passes a need an entry lists, proved by a check that exists', () => {
    expect(needProblems([full], { ...facts, needs })).toEqual([]);
  });

  it('names a need no entry lists', () => {
    expect(needProblems([gaps], { ...facts, needs })).toEqual([
      expect.stringMatching(/need "a-movie" is in no entry/),
    ]);
  });

  it('names a proof CI does not run', () => {
    const gone = { 'a-movie': { what: 'A movie', provedBy: ['a-check', 'gone'] } };
    expect(needProblems([full], { ...facts, needs: gone })).toEqual([
      expect.stringMatching(/"a-movie" is proved by "gone"/),
    ]);
  });
});

describe('preflightChecks', () => {
  it('reads the real preflight, and fails when it finds none', () => {
    const source = readFileSync(join(ROOT, 'scripts/rta-preflight.js'), 'utf8');
    expect(preflightChecks(source)).toContain('hero-trickplay');
    expect(() => preflightChecks('')).toThrow(/found no checks/);
  });
});

describe('groupProblems', () => {
  const groups = [{ id: 'one' }, { id: 'two' }];

  it('passes a file for every group and no other', () => {
    expect(groupProblems(['one.yml', 'two.yml'], groups)).toEqual([]);
  });

  it('names a file that is no group', () => {
    expect(groupProblems(['one.yml', 'two.yml', 'tow.yml'], groups)).toEqual([
      expect.stringMatching(/^tow\.yml: not a group/),
    ]);
  });

  it('names a group with no file', () => {
    expect(groupProblems(['one.yml'], groups)).toEqual([
      expect.stringMatching(/^two\.yml: missing/),
    ]);
  });
});

describe('settingNames', () => {
  it('finds every settingName at any depth', () => {
    const tree = [{ children: [{ settingName: 'a' }, { children: [{ settingName: 'b' }] }] }];
    expect([...settingNames(tree)]).toEqual(['a', 'b']);
  });
});

describe('dialogIds', () => {
  const list = (...lines) => ['enum DialogId', ...lines, 'end enum'].join('\n');

  it('returns each value, and no commented one', () => {
    const source = list("  ' A group", '  ONE = "one"', '  \' OLD = "old"', '  TWO = "two"');
    expect([...dialogIds(source)]).toEqual(['one', 'two']);
  });

  it('refuses two dialogs with one id', () => {
    expect(() => dialogIds(list('  ONE = "one"', '  TWO = "one"'))).toThrow(/"one" twice/);
  });

  it('refuses a source with no list', () => {
    expect(() => dialogIds('enum Other\n  ONE = "one"\nend enum')).toThrow(/dialogs\.bs/);
  });
});

describe('versionBranches', () => {
  const file = (name, ...lines) => ({ file: name, text: lines.join('\n') });
  const fn = (name, ...body) => [`function ${name}()`, ...body, 'end function'];
  const namesIn = (...lines) => [...versionBranches([file('source/a.bs', ...lines)]).names.keys()];

  it('returns only the functions with a branch on the version', () => {
    const lines = [
      ...fn('Method', '  if m.getApiVersion() >= 2'),
      ...fn('Variable', '  if apiVersion < 2 then'),
      ...fn('Checker', '  return versionChecker(serverVersion, "10.9.0")'),
      ...fn('Global', '  return versionChecker(m.global.server.version, "10.9.0")'),
      ...fn('Plain', '  return 1'),
      ...fn('Commented', "  ' if m.getApiVersion() >= 2"),
      ...fn('Assigned', '  apiVersion = getApiVersionFromGlobal()'),
    ];
    expect(namesIn(...lines)).toEqual(['Method', 'Variable', 'Checker', 'Global']);
  });

  it('leaves out a function that only asks whether the version is known', () => {
    expect(namesIn(...fn('Known', '  if m.global.server.apiVersion <> 0'))).toEqual([]);
  });

  it('names a function with its namespace', () => {
    const lines = [
      'namespace a.b',
      ...fn('Inside', '  if apiVersion >= 2'),
      'end namespace',
      ...fn('Outside', '  if apiVersion >= 2'),
    ];
    expect(namesIn(...lines)).toEqual(['a.b.Inside', 'Outside']);
  });

  it("leaves out the app's own version", () => {
    const lines = fn('Migrate', '  if versionChecker(usersLastRunVersion, "1.0.0")');
    const { names, problems } = versionBranches([file('source/a.bs', ...lines)]);
    expect([...names.keys()]).toEqual([]);
    expect(problems).toEqual([]);
  });

  it('refuses a version it cannot tell apart', () => {
    const lines = fn('Unclear', '  return versionChecker(version, "1.0.0")');
    expect(versionBranches([file('source/a.bs', ...lines)]).problems).toEqual([
      expect.stringMatching(/^source\/a\.bs: Unclear compares "version"/),
    ]);
  });

  it('refuses two functions with one name', () => {
    const lines = fn('Twice', '  if apiVersion >= 2');
    const files = [file('source/a.bs', ...lines), file('source/b.bs', ...lines)];
    expect(versionBranches(files).problems).toEqual([
      'source/b.bs: Twice has the name of a function in source/a.bs',
    ]);
  });
});

describe('screenComponents', () => {
  const component = (name, parent) => ({
    file: `components/${name}.xml`,
    text: `<component name="${name}" extends="${parent}">`,
  });
  const base = component('JRScreen', 'JRGroup');

  it('finds a screen through its bases, whatever the case', () => {
    const files = [component('Home', 'JRScreen'), base, component('Panel', 'jrgroup')];
    expect([...screenComponents(files, '').keys()]).toEqual(['Home', 'Panel']);
  });

  it('leaves out the shared base, dialog components and plain groups', () => {
    const files = [base, component('ADialog', 'JRGroup'), component('Widget', 'Group')];
    const source = 'dialog = CreateObject("roSGNode", "ADialog")';
    expect([...screenComponents(files, source).keys()]).toEqual([]);
  });
});

describe('readExempt', () => {
  const read = (text) => readExempt(text, exemptSchema);

  it('returns each exemption', () => {
    const exempt = { api: { BuildAThing: 'A general request' } };
    expect(read(YAML.stringify(exempt))).toEqual({ exempt, problems: [] });
  });

  it.each([
    ['a short reason', 'api:\n  BuildAThing: later\n', /api BuildAThing/],
    ['an unknown section', 'screens:\n  aScreen: A long enough reason\n', /"screens"/],
    ['text that is not YAML', 'api: [', /not valid YAML/],
  ])('names %s', (_mistake, text, message) => {
    expect(read(text).problems.join('\n')).toMatch(message);
  });
});

describe('coverageProblems', () => {
  // With `full`, these name everything in `facts`.
  const all = [full, gaps];
  const covered = (changes = {}, exempt = {}, entries = all) =>
    coverageProblems(entries, exempt, { ...facts, ...changes });

  it('passes when every name is in an entry or exempt', () => {
    expect(covered()).toEqual([]);
  });

  it.each(['settings', 'dialogs', 'components', 'api'])(
    'names what no entry has and nothing exempts: %s',
    (field) => {
      const added = new Map(
        [...facts[field].keys()].map((name) => [name, facts[field].get?.(name)]),
      );
      added.set('newThing', 'source/new.bs');
      expect(covered({ [field]: added })).toEqual([expect.stringContaining('"newThing"')]);
      expect(covered({ [field]: added })[0]).toContain(`\`${field}\``);
      expect(covered({ [field]: added }, { [field]: { newThing: 'A good reason' } })).toEqual([]);
    },
  );

  it('names an exemption the app no longer has', () => {
    expect(covered({}, { api: { BuildGone: 'A good reason' } })).toEqual([
      expect.stringContaining('"BuildGone" is not in the app'),
    ]);
  });

  it('names an exemption an entry also claims', () => {
    expect(covered({}, { api: { BuildAThing: 'A good reason' } })).toEqual([
      expect.stringContaining('"BuildAThing" is in the entry a-feature'),
    ]);
  });

  it('names a screen with a screenshot that no entry shows', () => {
    const photographed = new Set(['aScreen', 'newScreen']);
    expect(covered({ photographed })).toEqual([expect.stringContaining('"newScreen"')]);
    const setting = { ...gaps, settings: { otherSetting: ['newScreen'] } };
    expect(covered({ photographed }, {}, [full, setting])).toEqual([]);
  });
});
