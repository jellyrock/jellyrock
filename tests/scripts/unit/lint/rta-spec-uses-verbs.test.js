// Tests for scripts/lint/eslint-rules/rta-spec-uses-verbs.js.
//
// The filenames are real repo paths on purpose: the rule only looks at specs under
// tests/rta/specs/, and the allowance table is keyed by path. Each case passes its
// allowances through the rule's `baseline` option.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { RuleTester } from 'eslint';
import rule, {
  loadOldStyleBaseline,
} from '../../../../scripts/lint/eslint-rules/rta-spec-uses-verbs.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

describe('the baseline is an inventory of specs that exist', () => {
  it('names only files that exist', () => {
    const missing = Object.keys(loadOldStyleBaseline()).filter(
      (file) => !fs.existsSync(path.join(REPO_ROOT, file)),
    );
    expect(missing).toEqual([]);
  });
});

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({
  languageOptions: { ecmaVersion: 2024, sourceType: 'module' },
});

const at = (relativePath) => path.join(process.cwd(), relativePath);
const SPEC = at('tests/rta/specs/focus.spec.js');
const SPEC_REL = 'tests/rta/specs/focus.spec.js';

describe('rta-spec-uses-verbs', () => {
  ruleTester.run('spec-uses-verbs', rule, {
    valid: [
      {
        filename: SPEC,
        options: [{ baseline: { [SPEC_REL]: 2 } }],
        code: `import { ecp } from 'roku-test-automation'; ecp.Key.Ok; ecp.sendKeypress();`,
      },
      {
        filename: SPEC,
        options: [{ baseline: {} }],
        code: `import { press } from '../lib/verbs.js'; import { home } from '../lib/screens/index.js'; press(); home;`,
      },
      {
        filename: SPEC,
        options: [{ baseline: {} }],
        code: `import { hardRelaunch } from '../lib/driver.js'; hardRelaunch();`,
      },
      {
        filename: at('tests/rta/lib/verbs.js'),
        options: [{ baseline: {} }],
        code: `import { ecp } from 'roku-test-automation'; ecp.Key.Ok;`,
      },
    ],
    invalid: [
      {
        filename: SPEC,
        options: [{ baseline: {} }],
        code: `import { ecp } from 'roku-test-automation'; ecp.Key.Ok;`,
        errors: [{ messageId: 'over' }],
      },
      {
        filename: SPEC,
        options: [{ baseline: {} }],
        code: `import { odc } from '../lib/driver.js'; odc.getValue();`,
        errors: [{ messageId: 'over' }],
      },
      {
        filename: SPEC,
        options: [{ baseline: {} }],
        code: `import { waitFor } from '../lib/steps.js'; waitFor();`,
        errors: [{ messageId: 'over' }],
      },
      {
        filename: SPEC,
        options: [{ baseline: { [SPEC_REL]: 1 } }],
        code: `import * as nav from '../lib/nav.js'; nav.a(); nav.b();`,
        errors: [{ messageId: 'over' }],
      },
      {
        filename: SPEC,
        options: [{ baseline: { [SPEC_REL]: 3 } }],
        code: `import { ecp } from 'roku-test-automation'; ecp.Key.Ok;`,
        errors: [{ messageId: 'under' }],
      },
    ],
  });
});
