// The feature catalog check: what it accepts, and each mistake it names.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import {
  CATALOG_DIR,
  checkCatalog,
  countGaps,
  dialogIds,
  groupProblems,
  settingNames,
  versionedRequests,
} from '../../../../scripts/lib/feature-catalog.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const schema = JSON.parse(readFileSync(join(ROOT, CATALOG_DIR, 'schema.json'), 'utf8'));

const facts = {
  pages: new Set(['a-page']),
  settings: new Set(['aSetting', 'otherSetting']),
  requests: new Set(['BuildAThing']),
  screens: new Set(['aScreen']),
  dialogs: new Set(['a-dialog']),
  matches: (pattern) => !pattern.includes('missing'),
};

const full = {
  id: 'a-feature',
  sees: 'Something the user can see',
  server: '12',
  page: 'a-page',
  fixture: ['A movie'],
  settings: { aSetting: ['aScreen'] },
  api: ['BuildAThing'],
  dialogs: ['a-dialog'],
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

describe('versionedRequests', () => {
  it('returns only the functions with a branch on the version', () => {
    const source = [
      'function Versioned()',
      '  if m.getApiVersion() >= 2',
      'end function',
      'function Plain()',
      '  return 1',
      'end function',
      'function Commented()',
      "  ' if m.getApiVersion() >= 2",
      'end function',
    ].join('\n');
    expect([...versionedRequests(source)]).toEqual(['Versioned']);
  });
});
