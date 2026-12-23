// Computes the set of files touched in the current branch / working tree.
//
// Used by the end-of-turn agent hooks (check-touched-related-files.cjs and
// check-touched-lint.cjs) to scope their checks to "what changed in this
// session" rather than scanning the whole repo every turn.
//
// Returns the union of:
//   - committed changes since the branch base (`git diff <base>...HEAD`)
//   - uncommitted working-tree changes (`git diff HEAD`)
//   - untracked files (`git ls-files --others --exclude-standard`)
//
// The base ref defaults to `origin/main` (then `main`) and can be overridden
// via the `baseRef` arg (check-touched-related-files.cjs passes its `BASE_REF`
// env var).
//
// Stdlib only: these scripts run before / outside of `npm ci`.

'use strict';

const { execSync } = require('child_process');
const { git } = require('./git-safe.cjs');

function safeDiff(cmd) {
  try {
    return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
      .split(/\r?\n/)
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * The files this branch's commits change, and the ref they were compared with.
 *
 * @param {string} [baseRef='main'] base ref to diff against
 * @returns {{base: string, files: string[]}|null} null when no base ref resolves, so a
 *   gate can fail instead of reading it as "nothing changed"
 */
function branchFiles(baseRef = 'main') {
  for (const base of [`origin/${baseRef}`, baseRef, 'origin/main', 'main']) {
    try {
      const out = git(process.cwd(), ['diff', '--name-only', `${base}...HEAD`]);
      return { base, files: out.split(/\r?\n/).filter(Boolean) };
    } catch {
      // ref not resolvable: try next
    }
  }
  return null;
}

/**
 * @param {string} [baseRef='main'] base ref to diff against
 * @returns {string[]} unique repo-relative paths
 */
function changedFiles(baseRef = 'main') {
  const committed = branchFiles(baseRef)?.files ?? [];
  return Array.from(new Set([...committed, ...workingTreeFiles()]));
}

/**
 * Files that are uncommitted (modified, staged-but-not-committed) plus
 * untracked. Used by hooks that want to focus on work pre-commit hasn't
 * processed yet: committed files are pre-commit's job.
 *
 * @returns {string[]} unique repo-relative paths
 */
function workingTreeFiles() {
  const uncommitted = safeDiff('git diff HEAD --name-only');
  const untracked = safeDiff('git ls-files --others --exclude-standard');
  return Array.from(new Set([...uncommitted, ...untracked]));
}

module.exports = { branchFiles, changedFiles, workingTreeFiles };
