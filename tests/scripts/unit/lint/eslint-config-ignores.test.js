// What the ESLint config skips. It takes git's ignore list (`.gitignore`) and adds the few
// tracked folders it skips on purpose, so scratch that is never committed cannot fail a lint
// run, and no second list has to be kept in step with `.gitignore`.

import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const isIgnored = (file) => new ESLint({ cwd: repoRoot }).isPathIgnored(file);

// The tracked folders the config skips beside git's list.
const SKIPPED_TRACKED_FOLDERS = ['locale/', '.claude/'];

describe('eslint.config.js ignores', () => {
  // A full checkout of another project under `.cache/` carries its own eslint.config.*, which
  // ESLint loads and crashes on when that project's plugins are not installed here.
  it('ignores a cloned source checkout under .cache/', async () => {
    expect(await isIgnored('.cache/translation-seed/x-code/eslint.config.mjs')).toBe(true);
  });

  it.each([
    '.device-runs/probe-records/draft.spec.js',
    'docs/projects/some-project/probe.mjs',
    'tests/rta/probes/scratch.probe.js',
    'out/staged/a.js',
    'build/a.js',
    'tasks/a.js',
    'components/roku_modules/a.js',
  ])('ignores %s, which git ignores', async (file) => {
    expect(await isIgnored(file)).toBe(true);
  });

  it.each(['tests/rta/probes/example.probe.js', 'scripts/run-record.js', 'eslint.config.js'])(
    'lints %s',
    async (file) => {
      expect(await isIgnored(file)).toBe(false);
    },
  );

  // Reading `.gitignore` must never take a committed script out of the lint: a pattern there
  // that matches a tracked file would do it without a word.
  it('lints every tracked script outside the folders it skips on purpose', async () => {
    const tracked = execFileSync('git', ['ls-files', '*.js', '*.cjs', '*.mjs'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
      .split('\n')
      .filter((file) => file && !SKIPPED_TRACKED_FOLDERS.some((dir) => file.startsWith(dir)));
    expect(tracked.length).toBeGreaterThan(0);
    const eslint = new ESLint({ cwd: repoRoot });
    const ignored = [];
    for (const file of tracked) {
      if (await eslint.isPathIgnored(file)) ignored.push(file);
    }
    expect(ignored).toEqual([]);
  });
});
