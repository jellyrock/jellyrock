/**
 * Gate for `tests/rta/known-failures.json`: every entry is well formed and every
 * `match.file` exists. Issue refs (`#N`) are not checked offline: the run summary
 * prints their URL.
 */
import fs from 'node:fs';
import path from 'node:path';
import { KNOWN_FAILURES_FILE, REPO_ROOT, entryProblems } from '../lib/known-failures.js';

const problems = [];

let entries = [];
const file = path.join(REPO_ROOT, KNOWN_FAILURES_FILE);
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

entries.forEach((entry, index) => {
  const label = `entry ${index} (${entry?.ref ?? 'no ref'})`;
  const shape = entryProblems(entry);
  for (const problem of shape) problems.push(`${label}: ${problem}`);
  if (shape.length) return;
  if (
    entry.match.file !== undefined &&
    !fs.statSync(path.join(REPO_ROOT, entry.match.file), { throwIfNoEntry: false })?.isFile()
  ) {
    problems.push(`${label}: match.file ${entry.match.file} is not a file`);
  }
});

if (problems.length) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
console.log(`known-failures: ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'} ok`);
