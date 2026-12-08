/**
 * The known-failures file: failures an RTA run can hit that are tracked already.
 *
 * `tests/rta/known-failures.json` holds entries of `{ ref, match }`. `ref` points at
 * where the failure is tracked (`fid:<slug>` for a followup in `docs/progress.md`, or
 * `#<n>` for a GitHub issue), and `match` says which failure it is. A match only
 * prints in the run summary: it never changes an outcome, skips a retry or turns a
 * failure green.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RTA_SPEC_DIR } from '../../tests/rta/areas.js';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const KNOWN_FAILURES_FILE = 'tests/rta/known-failures.json';
const ISSUE_URL = 'https://github.com/jellyrock/jellyrock/issues/';
const MATCH_FIELDS = ['file', 'test', 'kind', 'label'];
const NARROWING_FIELDS = ['file', 'test', 'label'];
const REF = /^(fid:[a-z0-9][a-z0-9-]*|#[1-9][0-9]*)$/;
const FOLLOWUP_HEADING = /^#### (.+?) `\[fid: ([a-z0-9][a-z0-9-]*)\]`/;

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

// Every problem with one entry's shape, as sentences; [] when it is well formed.
export function entryProblems(entry) {
  if (!isPlainObject(entry)) return ['the entry is not an object'];
  const problems = [];
  for (const key of Object.keys(entry)) {
    if (key !== 'ref' && key !== 'match') problems.push(`unknown entry key "${key}"`);
  }
  if (typeof entry.ref !== 'string' || !REF.test(entry.ref)) {
    problems.push('ref must be "fid:<slug>" or "#<issue number>"');
  }
  if (!isPlainObject(entry.match)) {
    problems.push('match must be an object');
    return problems;
  }
  for (const [key, value] of Object.entries(entry.match)) {
    if (!MATCH_FIELDS.includes(key)) problems.push(`unknown match key "${key}"`);
    else if (typeof value !== 'string' || value === '') {
      problems.push(`match.${key} must be a non-empty string`);
    } else if (
      key === 'file' &&
      (!value.startsWith(RTA_SPEC_DIR) ||
        !value.endsWith('.spec.js') ||
        path.posix.normalize(value) !== value)
    ) {
      problems.push(
        `match.file must be a spec path as the run record writes it: ${RTA_SPEC_DIR}<name>.spec.js, with no ./, // or ..`,
      );
    }
  }
  if (!NARROWING_FIELDS.some((field) => entry.match[field] !== undefined)) {
    problems.push(`match must give at least one of ${NARROWING_FIELDS.join(', ')}`);
  }
  return problems;
}

// The first entry whose every given match field equals the failure's, or undefined.
export function matchFailure(entries, failure) {
  return entries.find((entry) =>
    MATCH_FIELDS.every(
      (field) => entry.match[field] === undefined || entry.match[field] === failure[field],
    ),
  );
}

// A map of fid to title for each open followup heading in the journal text.
export function openFollowups(progressText) {
  const open = new Map();
  for (const line of progressText.split('\n')) {
    const found = FOLLOWUP_HEADING.exec(line);
    if (found) open.set(found[2], found[1]);
  }
  return open;
}

// { entries, warnings }: the file's well-formed entries, each with `title`
// (the followup's title, or the issue's URL) resolved. Never throws.
export function loadKnownFailures(root = REPO_ROOT) {
  const entries = [];
  const warnings = [];
  let raw;
  try {
    raw = fs.readFileSync(path.join(root, KNOWN_FAILURES_FILE), 'utf8');
  } catch {
    return { entries, warnings };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return { entries, warnings: [`known-failures.json: not valid JSON (${error.message})`] };
  }
  if (!Array.isArray(parsed)) {
    return { entries, warnings: ['known-failures.json: the top level must be an array'] };
  }
  let open = new Map();
  try {
    open = openFollowups(fs.readFileSync(path.join(root, 'docs/progress.md'), 'utf8'));
  } catch {
    // No journal here: fid titles stay unresolved and each warns below.
  }
  parsed.forEach((entry, index) => {
    const problems = entryProblems(entry);
    if (problems.length) {
      warnings.push(`known-failures.json: entry ${index} skipped: ${problems.join('; ')}`);
      return;
    }
    if (entry.ref.startsWith('#')) {
      entries.push({ ...entry, title: ISSUE_URL + entry.ref.slice(1) });
      return;
    }
    const title = open.get(entry.ref.slice('fid:'.length));
    if (title === undefined) {
      warnings.push(`known-failures.json: ${entry.ref} is not an open followup`);
    }
    entries.push({ ...entry, title });
  });
  return { entries, warnings };
}
