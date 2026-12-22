/**
 * Gate for the feature catalog (docs/dev/feature-catalog/): every entry has the fields the
 * schema asks for, and every page, setting, screen, request and spec it names exists.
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
  readGroups,
} from '../lib/feature-catalog.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const schema = JSON.parse(fs.readFileSync(path.join(root, CATALOG_DIR, 'schema.json'), 'utf8'));
const facts = appFacts(
  root,
  SCREENS.map((screen) => screen.name),
);

const { entries, problems } = checkCatalog(readGroups(root), schema, facts);
if (!entries.length && !problems.length) problems.push(`${CATALOG_DIR} has no entries`);
if (problems.length) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
const { owed, none } = countGaps(entries);
console.log(`feature-catalog: ${entries.length} entries ok (${owed} owed, ${none} none)`);
