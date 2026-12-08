import { mkdtempSync, mkdirSync, rmSync, writeFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { git } from '../../../scripts/lib/git-safe.cjs';
import {
  describeSelection,
  liveChanges,
  replayChanges,
  selectSpecs,
  validateMap,
} from '../../../scripts/rta-selection.js';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const fixtures = [];

function fixture() {
  const cwd = mkdtempSync(path.join(tmpdir(), 'rta-select-'));
  fixtures.push(cwd);
  return cwd;
}

function write(cwd, name, body = '') {
  mkdirSync(path.dirname(path.join(cwd, name)), { recursive: true });
  writeFileSync(path.join(cwd, name), body);
}

afterEach(() => {
  for (const cwd of fixtures.splice(0)) rmSync(cwd, { recursive: true, force: true });
});

it('keeps the area map in sync with production roots and Vitest discovery', () => {
  expect(() => validateMap(repo)).not.toThrow();
});

it('rejects map drift and falls back instead of using a partial map', () => {
  const cwd = fixture();
  write(cwd, 'tests/rta/specs/nested/current.spec.js');
  write(cwd, 'source/current.bs');
  const map = [{ name: 'Current', roots: ['source/current.bs'], specs: ['nested/current'] }];
  expect(() => validateMap(cwd, map)).not.toThrow();
  expect(() => validateMap(cwd, [{ ...map[0], specs: ['nested/typo'] }])).toThrow(/typo/);
  expect(() => validateMap(cwd, [{ ...map[0], roots: ['source/missing.bs'] }])).toThrow(/missing/);
  expect(() => validateMap(cwd, [{ ...map[0], roots: ['source/current.bs/'] }])).toThrow(/current/);
  write(cwd, 'tests/rta/specs/nested/new.spec.js');
  expect(() => validateMap(cwd, map)).toThrow(/new\.spec\.js/);
  expect(selectSpecs(cwd, ['source/current.bs'], map)).toMatchObject({ scope: 'full' });
});

it('unions area matches with direct specs and ignores documentation beside them', () => {
  const result = selectSpecs(repo, [
    'source/utils/headerStrip.bs',
    'components/home/Home.xml',
    'tests/rta/specs/screens.spec.js',
    'tests/rta/specs/grid-size-bench.spec.js',
    'docs/dev/rta-tests.md',
    'tests/source/unit/Foo.spec.bs',
  ]);
  expect(result.scope).toBe('subset');
  expect(result.specs).toEqual([...new Set(result.specs)].sort());
  expect(result.specs).toEqual(
    expect.arrayContaining([
      'tests/rta/specs/focus.spec.js',
      'tests/rta/specs/grid-size-bench.spec.js',
      'tests/rta/specs/header-strip.spec.js',
      'tests/rta/specs/screens.spec.js',
    ]),
  );
  expect(result.notes.join(' ')).toMatch(/opt-in.*docs\/dev\/rta-tests\.md/i);
});

it.each([
  ['tests/rta/setup/env-setup.js', /harness/],
  ['tests/rta/specs/deleted.spec.js', /spec/],
  ['components/homeExtra/file.bs', /unclassified/i],
  ['components/home/data.json', /unclassified/i],
])('falls back for %s even when an area matches', (changed, reason) => {
  const result = selectSpecs(repo, ['components/home/Home.xml', changed]);
  expect(result).toMatchObject({ scope: 'full', reason: expect.stringMatching(reason) });
  expect(result.reason).not.toContain('\n');
});

it('falls back for an unprintable path even under a mapped prefix', () => {
  expect(selectSpecs(repo, ['components/home/odd\nname.bs'])).toEqual({
    scope: 'full',
    reason: 'invalid repository path "components/home/odd\\nname.bs"',
  });
});

it('selects no device run when documentation alone changed', () => {
  expect(selectSpecs(repo, ['README.md', 'docs/dev/rta-tests.md'])).toEqual({
    scope: 'none',
    reason: expect.stringMatching(/no device test needed/),
    paths: ['README.md', 'docs/dev/rta-tests.md'],
  });
});

it.each([
  '.claude/skills/open-pr/SKILL.md',
  '.claude/settings.json',
  'scripts/lint/eslint-rules/rta-wait-justified.js',
  'scripts/lint/docs-check.cjs',
  '.voice-baseline.tsv',
  '.doc-voice-baseline.json',
  '.promise-ratchet-baseline',
])('selects no device run when only %s changed', (file) => {
  expect(selectSpecs(repo, [file])).toMatchObject({ scope: 'none' });
});

it('still runs the full suite when no paths changed', () => {
  expect(selectSpecs(repo, [])).toMatchObject({
    scope: 'full',
    reason: expect.stringMatching(/no changed paths/),
  });
});

it('keeps the subset when docs-like paths sit beside a mapped app file', () => {
  const selection = selectSpecs(repo, [
    'components/home/Home.xml',
    'scripts/lint/eslint-rules/rta-wait-justified.js',
    '.voice-baseline.tsv',
  ]);
  expect(selection.scope).toBe('subset');
  expect(selection.specs).toContain('tests/rta/specs/home-failure.spec.js');
});

it('falls back to the full suite when a docs-like path sits beside an unclassified one', () => {
  expect(selectSpecs(repo, ['.claude/settings.json', 'components/JRScene.bs'])).toMatchObject({
    scope: 'full',
    reason: expect.stringMatching(/unclassified/),
  });
});

it('unions branch, staged, unstaged and untracked paths, including both rename sides', () => {
  const cwd = fixture();
  git(cwd, ['init']);
  git(cwd, ['config', 'user.name', 'Test']);
  git(cwd, ['config', 'user.email', 'test@example.invalid']);
  write(cwd, 'old.bs', 'rename me');
  write(cwd, 'unstaged.bs', 'before');
  write(cwd, '.gitignore', 'ignored.bs\n');
  git(cwd, ['add', '.']);
  git(cwd, ['commit', '-m', 'base']);
  const base = git(cwd, ['rev-parse', 'HEAD']).trim();
  write(cwd, 'branch.bs');
  git(cwd, ['add', 'branch.bs']);
  git(cwd, ['commit', '-m', 'branch']);
  const head = git(cwd, ['rev-parse', 'HEAD']).trim();
  renameSync(path.join(cwd, 'old.bs'), path.join(cwd, 'new.bs'));
  git(cwd, ['add', '-A']);
  write(cwd, 'unstaged.bs', 'after');
  write(cwd, 'untracked\nfile.bs');
  write(cwd, 'ignored.bs');
  expect(liveChanges(cwd, base)).toMatchObject({
    paths: ['branch.bs', 'new.bs', 'old.bs', 'unstaged.bs', 'untracked\nfile.bs'],
  });
  expect(liveChanges(cwd, '--missing')).toMatchObject({ reason: expect.stringMatching(/base/i) });
  expect(replayChanges(cwd, head)).toMatchObject({ paths: ['branch.bs'] });
  expect(replayChanges(cwd, base)).toMatchObject({ reason: expect.stringMatching(/parent/i) });
  expect(replayChanges(cwd, '0'.repeat(40))).toMatchObject({ reason: expect.any(String) });
});

it('runs dry selection and replay without loading device configuration', () => {
  const env = { ...process.env, JELLYROCK_USER_ENV: 'off', ROKU_IP: '', ROKU_PASSWORD: '' };
  const invoke = (...args) =>
    spawnSync(process.execPath, ['scripts/rta-run.js', '--affected', ...args], {
      cwd: repo,
      env,
      encoding: 'utf8',
    });
  const dry = invoke('--dry-run', '--base', 'refs/heads/rta-test-nonexistent-base');
  expect(dry.status, dry.stderr).toBe(0);
  expect(dry.stdout).toMatch(/full.*base/i);
  const replay = invoke('--replay', '0'.repeat(40));
  expect(replay.status, replay.stderr).toBe(0);
  expect(replay.stdout).toMatch(/total.*1/i);
  expect(invoke('--watch').status).toBe(1);
  for (const args of [['--dry-run', '--base', '--watch'], ['--base', '--watch'], ['--base']]) {
    const malformed = invoke(...args);
    expect(malformed.status, malformed.stderr).toBe(1);
    expect(malformed.stderr).toContain('Usage:');
    expect(malformed.stdout).toBe('');
  }
});

describe('describeSelection', () => {
  const none = (paths) => ({
    scope: 'none',
    reason: 'no device test needed: every changed path is docs, agent or lint files',
    paths,
  });

  it('describes a none selection with its paths', () => {
    expect(describeSelection(none(['README.md', 'docs/a.md']))).toBe(
      'none: no device test needed: every changed path is docs, agent or lint files (2 paths: "README.md", "docs/a.md")',
    );
  });

  it('shows the first three paths of a longer none selection', () => {
    const text = describeSelection(none(['a.md', 'b.md', 'c.md', 'd.md', 'e.md']));
    expect(text).toContain('(5 paths: "a.md", "b.md", "c.md", …)');
    expect(text).not.toContain('d.md');
  });

  it('escapes a control character in a none path', () => {
    const text = describeSelection(none(['bad\u0085name.md']));
    expect(text).not.toMatch(/[\n\u0085]/);
    expect(text).toContain('\\u0085');
  });

  it('keeps the full and subset descriptions', () => {
    expect(describeSelection({ scope: 'full', reason: 'why' })).toBe('full: why');
    expect(
      describeSelection({ scope: 'subset', areas: ['home'], specs: ['a.spec.js'], notes: [] }),
    ).toBe('subset: areas home; specs a.spec.js');
  });
});
