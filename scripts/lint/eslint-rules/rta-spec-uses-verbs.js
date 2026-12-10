// scripts/lint/eslint-rules/rta-spec-uses-verbs.js: an RTA spec drives the device through
// screens and verbs, and the old-style references it still makes are a declared inventory.
//
// WHY THIS EXISTS
// ---------------
// Specs drove the device directly: each wired its own re-send, label and timeout, so the
// same lost-key and too-early-read failures were debugged again in every spec. The standard
// is that a spec imports screens, verbs and `expect` (tests/rta/lib/verbs.js,
// tests/rta/lib/screens/), and only those modules touch the transport. See
// docs/adr/0069-rta-verbs-and-screen-objects.md.
//
// WHAT IT COUNTS
// --------------
// Per spec file, every reference to a binding imported from the transport
// (`roku-test-automation`, or `ecp`, `odc`, `device`, `utils` from `lib/driver.js`) or from
// `lib/steps.js` or `lib/nav.js`. Other imports from `lib/driver.js` (`hardRelaunch`, for
// example) are not counted.
//
// WHY THE MATCH IS EXACT
// ----------------------
// The allowance for each spec lives in `tests/rta/old-style-calls.json`, and a spec not
// listed has an allowance of 0, so a new spec cannot import the transport at all. A
// stale-high allowance would silently re-permit a call someone already removed, so removing
// one fails this rule until the file is lowered to match (`npm run rta:old-style -- --lower`).
// The migration lowers it file by file.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { relativeFilename } from './_shared.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const BASELINE_FILE = 'tests/rta/old-style-calls.json';

const SPEC_PATTERN = /^tests\/rta\/specs\/(?:.*\/)?[^/]+\.spec\.js$/;
const TRANSPORT_PACKAGE = 'roku-test-automation';
const WHOLE_MODULES = new Set(['tests/rta/lib/steps.js', 'tests/rta/lib/nav.js']);
const DRIVER = 'tests/rta/lib/driver.js';
const DRIVER_TRANSPORT_NAMES = new Set(['ecp', 'odc', 'device', 'utils']);

/** The baseline as committed: spec path to allowance. A missing file is an empty baseline. */
export function loadOldStyleBaseline(root = REPO_ROOT) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, BASELINE_FILE), 'utf8'));
  } catch {
    return {};
  }
}

export const isSpecFile = (relativePath) => SPEC_PATTERN.test(relativePath);

/** Is this import specifier one the standard keeps out of a spec? */
function isRestricted(source, specifier, relativePath) {
  if (source === TRANSPORT_PACKAGE) return true;
  if (!source.startsWith('.')) return false;
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(relativePath), source));
  if (WHOLE_MODULES.has(resolved)) return true;
  if (resolved !== DRIVER) return false;
  return (
    specifier.type === 'ImportSpecifier' && DRIVER_TRANSPORT_NAMES.has(specifier.imported.name)
  );
}

/**
 * How many old-style references does this file make? Shared with
 * `scripts/lint/rta-old-style-baseline.js`, so the gate and the baseline cannot disagree.
 *
 * @param {object} sourceCode ESLint's `SourceCode`.
 * @param {string} relativePath the file's repo-relative path.
 */
export function countOldStyle(sourceCode, relativePath) {
  let count = 0;
  for (const node of sourceCode.ast.body) {
    if (node.type !== 'ImportDeclaration') continue;
    for (const specifier of node.specifiers) {
      if (!isRestricted(node.source.value, specifier, relativePath)) continue;
      const [variable] = sourceCode.getDeclaredVariables(specifier);
      count += variable ? variable.references.length : 0;
    }
  }
  return count;
}

const defaultBaseline = loadOldStyleBaseline();

export default {
  meta: {
    type: 'problem',
    docs: {
      description:
        'An RTA spec holds to its allowance of references to the transport, steps.js and ' +
        'nav.js; it drives the device through screens and verbs.',
    },
    schema: [
      {
        type: 'object',
        properties: { baseline: { type: 'object' } },
        additionalProperties: false,
      },
    ],
    messages: {
      over:
        '{{file}} makes {{count}} old-style reference(s) to the transport, steps.js or nav.js; ' +
        'its allowance is {{allowed}}. Drive the device through screens and verbs instead ' +
        '(tests/rta/lib/verbs.js, tests/rta/lib/screens/). See ' +
        'docs/adr/0069-rta-verbs-and-screen-objects.md.',
      under:
        '{{file}} makes {{count}} old-style reference(s); its allowance is still {{allowed}}. ' +
        'Lower it with: npm run rta:old-style -- --lower',
    },
  },

  create(context) {
    const file = relativeFilename(context);
    if (!isSpecFile(file)) return {};
    const baseline = context.options[0]?.baseline ?? defaultBaseline;
    const sourceCode = context.sourceCode ?? context.getSourceCode();

    return {
      'Program:exit'(program) {
        const count = countOldStyle(sourceCode, file);
        const allowed = baseline[file] ?? 0;
        if (count === allowed) return;
        context.report({
          node: program,
          messageId: count > allowed ? 'over' : 'under',
          data: { file, count: String(count), allowed: String(allowed) },
        });
      },
    };
  },
};
