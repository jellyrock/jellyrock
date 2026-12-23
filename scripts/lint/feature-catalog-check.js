/**
 * Gate for the feature catalog (docs/dev/feature-catalog/), both ways. Every entry has the fields
 * the schema asks for, and what it names exists. Every screen, dialog, setting and server-version
 * branch the app has is in an entry or exempt in exempt.yml. Every group has its file, and no
 * other file is there.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCREENS } from '../../tests/rta/screens.js';
import {
  CATALOG_DIR,
  EXEMPT_FILE,
  appFacts,
  checkCatalog,
  countGaps,
  coverageProblems,
  groupProblems,
  readExempt,
  readGroups,
} from '../lib/feature-catalog.js';
import { FEATURE_GROUPS } from '../lib/feature-groups.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (file) => fs.readFileSync(path.join(root, CATALOG_DIR, file), 'utf8');
const schema = JSON.parse(read('schema.json'));
const facts = appFacts(root, SCREENS);
const { exempt, problems: exemptProblems } = readExempt(
  read(EXEMPT_FILE),
  JSON.parse(read('exempt-schema.json')),
);

const groups = readGroups(root);
const { entries, problems } = checkCatalog(groups, schema, facts);
problems.push(
  ...groupProblems(
    groups.map(({ file }) => file),
    FEATURE_GROUPS,
  ),
  ...facts.problems,
  ...exemptProblems,
);
// An entry that failed to load would report everything it names as missing.
if (!problems.length) problems.push(...coverageProblems(entries, exempt, facts));
if (problems.length) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
const { owed, none } = countGaps(entries);
const exempted = Object.values(exempt).reduce((sum, names) => sum + Object.keys(names).length, 0);
console.log(
  `feature-catalog: ${entries.length} entries ok (${owed} owed, ${none} none), ${exempted} exempt`,
);
