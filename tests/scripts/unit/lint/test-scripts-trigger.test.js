// Gate: the script-test job runs when a file its tests read changes.
//
// Some Vitest cases read the Rooibos specs and the bsconfig files. A PR that edits only one
// of those would skip them unless the job's path filter matches it.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

/** The first `pattern:` of the workflow, which gates `npm run test:scripts`. */
function ciPattern() {
  const wf = readFileSync(join(ROOT, '.github/workflows/_test-scripts.yml'), 'utf8');
  const match = wf.match(/^\s*pattern:\s*'([^']+)'/m);
  if (!match) throw new Error('Could not find pattern: in _test-scripts.yml');
  return new RegExp(match[1]);
}

const tracked = (glob) =>
  execFileSync('git', ['ls-files', glob], { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);

describe('script test job path filter', () => {
  const pattern = ciPattern();

  it.each([
    ['spec', tracked('*.spec.bs')],
    // A `*` in a git pathspec also crosses folders, so keep the root files only.
    ['bsconfig', tracked('bsconfig*.json').filter((file) => !file.includes('/'))],
  ])('matches every tracked %s file', (_kind, files) => {
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((file) => !pattern.test(file))).toEqual([]);
  });
});
