// Every tracked test file must be found by exactly one runner. A file that none finds
// never runs and reads as coverage, and one that two find runs under the wrong setup.

import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fg from 'fast-glob';
import vitestConfig from '../../../vitest.config.js';
import { rtaInclude } from '../../rta/areas.js';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const TEST_FILE = /\.(spec|test)\.[^./]+$/;
const ROOIBOS_ROOTS = ['tests/source/unit/', 'tests/source/integration/'];
/** The Rooibos base class every suite extends, which holds no test of its own. */
const ROOIBOS_BASE = 'tests/source/BaseTestSuite.spec.bs';

/** The files in `files` that no runner finds, or that both Vitest runners find. */
function misplaced(files, cwd) {
  // `path.matchesGlob` warns on some Node versions `engines` allows, so the two Vitest
  // include lists are expanded on disk.
  const found = [vitestConfig.test.include, rtaInclude({})].map(
    (include) => new Set(fg.sync(include, { cwd, ignore: ['**/node_modules/**'] })),
  );
  return files.filter((file) => {
    if (file === ROOIBOS_BASE) return false;
    if (file.endsWith('.spec.bs')) return !ROOIBOS_ROOTS.some((root) => file.startsWith(root));
    return found.filter((set) => set.has(file)).length !== 1;
  });
}

describe('the placement rule', () => {
  const REFUSED = [
    'tests/rta/specs/a.test.mjs',
    'tests/rta/lib/a.spec.js',
    'scripts/a.test.js',
    'components/A.spec.bs',
  ];
  const ACCEPTED = [
    'tests/scripts/unit/a.test.js',
    'tests/rta/lib/a.test.js',
    'tests/rta/specs/a.spec.js',
    'tests/source/unit/a.spec.bs',
  ];
  let dir;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'test-placement-'));
    for (const file of [...REFUSED, ...ACCEPTED]) {
      fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), '');
    }
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('refuses a file no runner finds, and accepts one that exactly one finds', () => {
    expect(misplaced([...REFUSED, ...ACCEPTED], dir)).toEqual(REFUSED);
  });
});

describe('the tracked test files', () => {
  it('are each found by exactly one runner', () => {
    const files = execFileSync('git', ['ls-files', '-z'], { cwd: repoRoot, encoding: 'utf8' })
      .split('\0')
      .filter((file) => TEST_FILE.test(file));
    const rooibos = files.filter((file) => file.endsWith('.spec.bs'));
    expect(rooibos.length).toBeGreaterThan(0);
    expect(files.length).toBeGreaterThan(rooibos.length);
    expect(misplaced(files, repoRoot)).toEqual([]);
  });
});
