// Gate on what a committed spec may hold. It is not in the test-suite-rules plugin, because
// the TDD guide has people use `@only` while they iterate.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');

const SPECS = execFileSync('git', ['ls-files', '*.spec.bs'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean);

const ONLY = /^\s*@only(params)?\b/im;

describe('committed specs', () => {
  it('finds the tracked specs', () => {
    expect(SPECS.length).toBeGreaterThan(0);
  });

  it('matches the annotation and not a mention of it', () => {
    expect(ONLY.test('    @only\n')).toBe(true);
    expect(ONLY.test('    @onlyParams\n')).toBe(true);
    expect(ONLY.test("    ' use @only while iterating\n")).toBe(false);
  });

  it('hold no @only or @onlyparams, which would skip every other test', () => {
    expect(SPECS.filter((path) => ONLY.test(readFileSync(join(ROOT, path), 'utf8')))).toEqual([]);
  });
});
