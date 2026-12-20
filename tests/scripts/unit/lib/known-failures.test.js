// Tests for scripts/lib/known-failures.js: the matcher, the entry shape rule and the
// loader behind the run summary's `known:` line.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  entryProblems,
  matchFailure,
  loadKnownFailures,
} from '../../../../scripts/lib/known-failures.js';

const entry = (match, ref = '#945') => ({ ref, match });

describe('matchFailure', () => {
  const failure = { file: 'a.spec.js', test: 't', kind: 'wait-for-timeout', label: 'l' };

  it('matches when every given field equals', () => {
    const e = entry({ file: 'a.spec.js', test: 't' });
    expect(matchFailure([e], failure)).toBe(e);
  });

  it('does not match when one given field differs', () => {
    expect(matchFailure([entry({ file: 'a.spec.js', test: 'other' })], failure)).toBeUndefined();
  });

  it('does not match when the failure lacks a field the entry gives', () => {
    expect(matchFailure([entry({ test: 't' })], { kind: 'x' })).toBeUndefined();
  });
});

describe('entryProblems', () => {
  it('accepts a well formed entry', () => {
    expect(entryProblems(entry({ test: 't' }))).toEqual([]);
  });

  it('rejects a kind-only entry', () => {
    expect(entryProblems(entry({ kind: 'wait-for-timeout' })).join()).toContain('at least one');
  });

  it('rejects an unknown match key, a bad ref, an extra key and an empty value', () => {
    expect(entryProblems(entry({ test: 't', nope: 'x' })).join()).toContain('unknown match key');
    expect(entryProblems(entry({ test: 't' }, '#0')).join()).toContain('ref must be');
    expect(entryProblems({ ...entry({ test: 't' }), extra: 1 }).join()).toContain(
      'unknown entry key',
    );
    expect(entryProblems(entry({ test: '' })).join()).toContain('non-empty string');
  });
});

describe('entryProblems ref form', () => {
  it('rejects a ref that is not an issue number', () => {
    expect(entryProblems(entry({ test: 't' }, '945')).join()).toContain(
      'ref must be "#<issue number>"',
    );
  });
});

describe('entryProblems match.file form', () => {
  it.each([
    './tests/rta/specs/a.spec.js',
    'tests/rta//specs/a.spec.js',
    'tests/rta/specs',
    'tests/rta/specs/../specs/a.spec.js',
    'tests/a.spec.js',
    'tests/rta/specs//a.spec.js',
    'tests/rta/specs/./a.spec.js',
  ])('rejects %s', (file) => {
    expect(entryProblems(entry({ file })).join()).toContain('match.file must be a spec path');
  });

  it('accepts a spec path in the record form', () => {
    expect(entryProblems(entry({ file: 'tests/rta/specs/a.spec.js' }))).toEqual([]);
  });
});

describe('loadKnownFailures', () => {
  let root;
  const write = (rel, text) => {
    mkdirSync(join(root, rel, '..'), { recursive: true });
    writeFileSync(join(root, rel), text);
  };
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'known-failures-'));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("reads the repo's own file when given no root", () => {
    expect(loadKnownFailures().warnings).toEqual([]);
  });

  it('returns nothing for a missing file', () => {
    expect(loadKnownFailures(root)).toEqual({ entries: [], warnings: [] });
  });

  it('warns once on a malformed file', () => {
    write('tests/rta/known-failures.json', '{nope');
    const { entries, warnings } = loadKnownFailures(root);
    expect(entries).toEqual([]);
    expect(warnings).toHaveLength(1);
  });

  it('loads the good entry and warns once for the bad one', () => {
    write(
      'tests/rta/known-failures.json',
      JSON.stringify([entry({ test: 't' }, '#945'), entry({ kind: 'x' })]),
    );
    const { entries, warnings } = loadKnownFailures(root);
    expect(entries).toHaveLength(1);
    expect(entries[0].title).toBe('https://github.com/jellyrock/jellyrock/issues/945');
    expect(warnings).toHaveLength(1);
  });

  it('gives an issue ref its URL as the title', () => {
    write('tests/rta/known-failures.json', JSON.stringify([entry({ test: 't' }, '#945')]));
    expect(loadKnownFailures(root).entries[0].title).toBe(
      'https://github.com/jellyrock/jellyrock/issues/945',
    );
  });
});
