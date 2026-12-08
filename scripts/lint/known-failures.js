/**
 * Gate for `tests/rta/known-failures.json`: every entry is well formed, every
 * `fid:` ref is an open followup in `docs/progress.md`, and every `match.file`
 * exists. Closing a followup therefore forces its entry out in the same change.
 * Issue refs (`#N`) are not checked offline: the run summary prints their URL.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KNOWN_FAILURES_FILE, entryProblems, openFollowups } from '../lib/known-failures.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const problems = [];

let entries = [];
const file = path.join(root, KNOWN_FAILURES_FILE);
if (fs.existsSync(file)) {
  try {
    entries = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(entries)) {
      problems.push(`${KNOWN_FAILURES_FILE}: the top level must be an array`);
      entries = [];
    }
  } catch (error) {
    problems.push(`${KNOWN_FAILURES_FILE}: not valid JSON (${error.message})`);
  }
}

const open = openFollowups(fs.readFileSync(path.join(root, 'docs/progress.md'), 'utf8'));
entries.forEach((entry, index) => {
  const label = `entry ${index} (${entry?.ref ?? 'no ref'})`;
  const shape = entryProblems(entry);
  for (const problem of shape) problems.push(`${label}: ${problem}`);
  if (shape.length) return;
  if (entry.ref.startsWith('fid:') && !open.has(entry.ref.slice('fid:'.length))) {
    problems.push(`${label}: ${entry.ref} is not an open followup in docs/progress.md`);
  }
  if (entry.match.file !== undefined && !fs.existsSync(path.join(root, entry.match.file))) {
    problems.push(`${label}: match.file ${entry.match.file} does not exist`);
  }
});

if (problems.length) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
console.log(`known-failures: ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'} ok`);
