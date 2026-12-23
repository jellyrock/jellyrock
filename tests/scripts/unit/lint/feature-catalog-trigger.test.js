// Gate: the docs lint job runs when a file the feature-catalog check reads changes.
//
// The check reads the settings, the app's source, the screens, the user pages and the specs. A PR
// that edits only one of those would skip it unless the job's path filter matches it.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

/** The first `pattern:` of the workflow, which gates `npm run lint:feature-catalog`. */
function ciPattern() {
  const wf = readFileSync(join(ROOT, '.github/workflows/_lint-docs.yml'), 'utf8');
  const match = wf.match(/^\s*pattern:\s*'([^']+)'/m);
  if (!match) throw new Error('Could not find pattern: in _lint-docs.yml');
  return new RegExp(match[1]);
}

describe('feature catalog check path filter', () => {
  const pattern = ciPattern();

  it.each([
    'settings/settings.json',
    'source/api/ApiClient.bs',
    'source/utils/dialogs.bs',
    'source/utils/mediaSegments.bs',
    'components/home/Home.xml',
    'tests/rta/screens.js',
    'tests/rta/lib/fixture-contract.js',
    'scripts/rta-preflight.js',
    'docs/user/features/media-segments.md',
    'docs/dev/feature-catalog/player.yml',
    'docs/dev/feature-catalog/schema.json',
    'docs/dev/feature-catalog/exempt.yml',
    'docs/dev/feature-catalog/exempt-schema.json',
    'scripts/lib/feature-catalog.js',
    'scripts/lib/app-surface.js',
    'scripts/lib/feature-groups.js',
    'scripts/lint/feature-catalog-check.js',
    'tests/source/unit/utils/mediaSegments-actions.spec.bs',
    'tests/rta/specs/playback-advance.spec.js',
  ])('matches %s', (file) => {
    expect(pattern.test(file)).toBe(true);
  });
});
