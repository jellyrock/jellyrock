/**
 * Gate for the feature catalog (docs/dev/feature-catalog/): every entry has the fields the
 * schema asks for, and every page, setting, screen, request, dialog and spec it names exists. Every
 * group has its file, and no other file is there.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCREENS } from '../../tests/rta/screens.js';
import {
  CATALOG_DIR,
  appFacts,
  checkCatalog,
  countGaps,
  groupProblems,
  readGroups,
} from '../lib/feature-catalog.js';
import { FEATURE_GROUPS } from '../lib/feature-groups.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const schema = JSON.parse(fs.readFileSync(path.join(root, CATALOG_DIR, 'schema.json'), 'utf8'));
const facts = appFacts(
  root,
  SCREENS.map((screen) => screen.name),
);

const groups = readGroups(root);
const { entries, problems } = checkCatalog(groups, schema, facts);
problems.push(
  ...groupProblems(
    groups.map(({ file }) => file),
    FEATURE_GROUPS,
  ),
);
if (problems.length) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
const { owed, none } = countGaps(entries);
console.log(`feature-catalog: ${entries.length} entries ok (${owed} owed, ${none} none)`);
