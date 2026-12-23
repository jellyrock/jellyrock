/**
 * What a branch's feature catalog entries newly owe. docs/dev/definition-of-done.md says what a
 * feature may owe, and why: ADR 0073.
 */
import { createRequire } from 'node:module';
import YAML from 'yaml';
import { CATALOG_DIR, FEATURE_GROUPS, groupFile } from './feature-groups.js';

const { git } = createRequire(import.meta.url)('./git-safe.cjs');

/** What a feature ships with. */
const FIELDS = ['unit', 'page', 'rta', 'screens'];
/** The fields that may wait for content the test server lacks, once `fixture` names it. */
const NEED_CONTENT = new Set(['rta', 'screens']);

/** Each group file's entries at a commit. A file that is not there has none. */
function entriesAt(root, commit) {
  const names = git(root, ['ls-tree', '--name-only', commit, `${CATALOG_DIR}/`]).split('\n');
  return FEATURE_GROUPS.map(groupFile)
    .filter((file) => names.includes(`${CATALOG_DIR}/${file}`))
    .flatMap((file) => {
      const group = YAML.parse(git(root, ['show', `${commit}:${CATALOG_DIR}/${file}`]));
      return (Array.isArray(group) ? group : []).map((entry) => ({ ...entry, file }));
    });
}

/**
 * The gaps `after` has and `before` does not. An entry is matched by its id, so moving it to
 * another group or rewording a reason adds none.
 *
 * @returns {{file: string, id: string, field: string, reason: string}[]}
 */
export function newGaps(before, after) {
  const old = new Map(before.map((entry) => [entry.id, entry]));
  return after.flatMap((entry) =>
    FIELDS.filter(
      (field) =>
        entry[field]?.owed &&
        !old.get(entry.id)?.[field]?.owed &&
        !(NEED_CONTENT.has(field) && entry.fixture?.length),
    ).map((field) => ({ file: entry.file, id: entry.id, field, reason: entry[field].owed })),
  );
}

/** The gaps this branch's commits add, compared with where it left `base`. */
export function branchGaps(root, base) {
  const start = git(root, ['merge-base', base, 'HEAD']).trim();
  return newGaps(entriesAt(root, start), entriesAt(root, 'HEAD'));
}
