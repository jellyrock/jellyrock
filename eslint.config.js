// ESLint v10 flat config.
//
// Scope: every `.js`/`.cjs`/`.mjs` outside node_modules/build/out/.git.
// Pairs with Prettier (eslint-config-prettier disables stylistic rules
// that would conflict with Prettier's formatting).
//
// File-system module conventions (see scripts/CLAUDE.md):
//   - `.cjs` = CommonJS. BSC plugins must be `.cjs` (BrighterScript's
//     loadPlugins uses require()). Anything require()'d by a `.cjs` file
//     (incl. scripts/lib/*) is also locked to `.cjs`.
//   - `.js`  = ESM (package.json has "type": "module"). Net-new top-level
//     CLI scripts go ESM.
//
// `eslint-plugin-n`'s `flat/mixed-esm-and-cjs` preset handles both.

import js from '@eslint/js';
import nodePlugin from 'eslint-plugin-n';
import prettierConfig from 'eslint-config-prettier';

import rtaWaitJustified from './scripts/lint/eslint-rules/rta-wait-justified.js';
import rtaSleepBudgeted from './scripts/lint/eslint-rules/rta-sleep-budgeted.js';
import rtaHomeListResolved from './scripts/lint/eslint-rules/rta-home-list-resolved.js';
import orderingAssertsPresence from './scripts/lint/eslint-rules/ordering-asserts-presence.js';
import importedCallArguments from './scripts/lint/eslint-rules/imported-call-arguments.js';

/** The message every old-style import in an RTA spec gets. */
const SPEC_USES_VERBS =
  'An RTA spec drives the device through screens and verbs (tests/rta/lib/verbs.js, tests/rta/lib/screens/), never the transport, steps.js or nav.js. A walk a spec needs is a screen-object member. See docs/adr/0069-rta-verbs-and-screen-objects.md.';

/**
 * The bans every RTA file gets. ESLint flat config replaces a rule's options rather than
 * merging them, so the two `no-restricted-syntax` blocks below cover disjoint files and
 * both spread these.
 */
// Focus is walked, never teleported: docs/decisions.md -> `rta-focus-walked-not-teleported`.
const NO_FOCUS_TELEPORT = {
  selector: "CallExpression[callee.object.name='odc'][callee.property.name='focusNode']",
  message:
    'RTA focus: walk with `walkFocusInto(key, containerId)` instead of `odc.focusNode`. A teleport skips the key handler under test, so a spec can pass on a state the remote cannot reach.',
};

const NO_KEYPATH_SUBSTRING = {
  selector:
    "CallExpression[callee.property.name=/^(includes|indexOf)$/]:matches([callee.object.name='keyPath'], [callee.object.property.name='keyPath'])",
  message:
    'RTA focus: ask through `focusIsInside()`. A substring test on a keyPath also matches a longer id.',
};

const NO_EXPECT_ON_WAIT = {
  selector: "CallExpression[callee.name='expect'] CallExpression[callee.name=/^waitFo(r|cused)$/]",
  message: 'RTA waits: `waitFor` and `waitFocused` throw on timeout, so call them bare.',
};

/** A restart that follows a seed or a sign-in, and the call that proves the app read it. */
const SEEDED =
  "ExpressionStatement[expression.argument.callee.name='hardRelaunch']:has(Property[key.name='reason'][value.value=/^(seed|sign-in)$/])";
const PROVED = "ExpressionStatement[expression.argument.callee.name='assertSeedTookEffect']";
const SEED_PROVED_MESSAGE =
  'RTA seeds: follow the restart at once with `await assertSeedTookEffect(...)`.';
const SEED_PROVED = [
  { selector: `${SEEDED} + :not(${PROVED})`, message: SEED_PROVED_MESSAGE },
  { selector: `${SEEDED}:last-child`, message: SEED_PROVED_MESSAGE },
];

const RTA_SYNTAX_BANS = [
  NO_FOCUS_TELEPORT,
  NO_KEYPATH_SUBSTRING,
  NO_EXPECT_ON_WAIT,
  ...SEED_PROVED,
];

/** A throw in or right after an open-ended loop, which is how a hand-written wait times out. */
const LOOP = ':matches(ForStatement:not([test]), WhileStatement, DoWhileStatement)';
const WAIT_THROW_MESSAGE =
  'RTA waits: throw through `diagnosedError`, so the failure reports the device state it saw. A wait that cannot reach the app may disable this with a reason.';
const WAIT_THROW = [
  { selector: `${LOOP} ThrowStatement > NewExpression`, message: WAIT_THROW_MESSAGE },
  { selector: `${LOOP} ~ ThrowStatement > NewExpression`, message: WAIT_THROW_MESSAGE },
];

export default [
  {
    ignores: [
      'node_modules/',
      'build/',
      'build-analysis/',
      'out/',
      'locale/',
      'tasks/',
      '.claude/',
      // Gitignored per-project scratch (.gitignore), same category as `tasks/` and
      // `.claude/` above: probe scripts written during a session, never committed and
      // never seen by CI. Linting them can only ever fail a push on files nobody can
      // fix by committing, which is exactly what it did.
      'docs/projects/',
      // Throwaway RTA probes are gitignored scratch, like `docs/projects/`; the tracked example is linted.
      'tests/rta/probes/*',
      '!tests/rta/probes/example.probe.js',
      // Local download cache. `translations:seed -- context` keeps full checkouts of other
      // projects in the gitignored `.cache/translation-seed/`, some with their own ESLint
      // configs. Linting them can only fail a push on files nobody commits.
      '.cache/',
      'roku_modules/',
      '**/roku_modules/',
    ],
  },

  js.configs.recommended,
  ...nodePlugin.configs['flat/mixed-esm-and-cjs'],

  // Cross-cutting rules: apply to every JS file.
  {
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
      'no-var': 'error',
      'prefer-const': 'error',
      eqeqeq: ['error', 'always', { null: 'ignore' }],

      // CLI scripts legitimately log + exit. Don't flag.
      'no-console': 'off',
      'n/no-process-exit': 'off',

      // Hashbang validation: fix shebangs in CLI files automatically.
      'n/hashbang': 'error',

      // JellyRock is a Roku app, not an npm package. Nothing in scripts/ is
      // published to a registry, so devDependencies are effectively
      // "dependencies for our internal tools." These rules assume a publish
      // model and produce false positives in this repo.
      'n/no-unpublished-import': 'off',
      'n/no-unpublished-require': 'off',

      // `node:fs` over `fs`: only meaningful for ESM (CJS still permits both).
      // Enforced for ESM via the `*.js`/`*.mjs` block below.
    },
  },

  // Environment loading goes through one module. `scripts/lib/env-config.cjs` reads the
  // checkout's `.env` AND the per-user `~/.config/jellyrock/env`; a script that loads
  // dotenv itself reads only the first, so it silently ignores the settings every other
  // tool uses. Import `scripts/lib/load-env.cjs` instead.
  {
    ignores: ['scripts/lib/env-config.cjs'],
    rules: {
      'n/no-restricted-import': [
        'error',
        [
          {
            name: ['dotenv', 'dotenv/*'],
            message: "Import 'scripts/lib/load-env.cjs' instead of dotenv.",
          },
        ],
      ],
      'n/no-restricted-require': [
        'error',
        [
          {
            name: ['dotenv', 'dotenv/*'],
            message: "Require 'scripts/lib/load-env.cjs' instead of dotenv.",
          },
        ],
      ],
    },
  },

  // ESM (`.js`, `.mjs`): require `node:` protocol on built-in imports.
  {
    files: ['**/*.js', '**/*.mjs'],
    rules: {
      'n/prefer-node-protocol': 'error',
    },
  },

  // RTA waits: a timeout must report what it saw, so it throws through `diagnosedError`
  // (tests/rta/lib/diagnostics.js). These files own waits, so any `throw new` is banned in
  // them, and a fail-fast that names its own cause disables the line with a reason.
  {
    files: [
      'tests/rta/lib/images.js',
      'tests/rta/lib/nav.js',
      'tests/rta/lib/steps.js',
      'tests/rta/lib/verbs.js',
      'tests/rta/lib/screens/**/*.js',
      'tests/rta/screens.js',
      'tests/rta/demos/**/*.{js,mjs}',
      'scripts/capture-screenshots.js',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          // Any `new`, not only `Error`. `throw new TypeError(...)` in a wait has the
          // same problem and would otherwise slip a gate that reads as covering it.
          selector: 'ThrowStatement > NewExpression',
          message:
            'RTA waits: throw via `diagnosedError` so the failure reports the device state it saw. A fail-fast that already names its cause may disable this with a reason.',
        },
        ...RTA_SYNTAX_BANS,
      ],
    },
  },

  // Every other RTA file. A throw here is often an argument check or a fixture assertion, so
  // only one in or right after an open-ended loop is banned. This file set stays disjoint
  // from the one above, or this block would replace that block's selectors.
  {
    files: ['tests/rta/**/*.{js,mjs}'],
    ignores: [
      'tests/rta/**/*.test.js',
      'tests/rta/lib/images.js',
      'tests/rta/lib/nav.js',
      'tests/rta/lib/steps.js',
      'tests/rta/lib/verbs.js',
      'tests/rta/lib/screens/**/*.js',
      'tests/rta/screens.js',
      'tests/rta/demos/**/*.{js,mjs}',
    ],
    rules: {
      'no-restricted-syntax': ['error', ...WAIT_THROW, ...RTA_SYNTAX_BANS],
    },
  },

  // RTA waits: every `waitFor` must fall in a justified category.
  //
  // The harness polls where `roku-test-automation` offers an observer
  // (`onFieldChangeOnce`), which is a deviation from the library's documented practice.
  // The project's bar is that each such wait carries a written justification; the four
  // categories that supply them are in docs/architecture/rta-harness.md, "Why every wait polls".
  // This rule fails a wait that lands in none of them, so the inventory cannot silently
  // grow a member nobody reasoned about.
  //
  // Rationale, the field allowlist and how to extend it live in the rule module. Why a
  // rule module rather than a `no-restricted-syntax` selector: expressing "matches none
  // of four shapes" in esquery needs stacked `:not(:has(...))` plus a long alternation
  // for the allowlist, which produces a line nobody can safely edit.
  //
  // `*.test.js` is excluded: steps.test.js calls `waitFor` against a mocked device to
  // test the wait itself, which is not a wait on real app state.
  //
  // The sibling rule in the same block, `sleep-budgeted`, covers the OTHER half of the
  // same bar. `wait-justified` asks why a wait polls where the library offers an
  // observer; `sleep-budgeted` asks why a wait is a fixed duration where the app offers a
  // signal. Same scope and same exclusion, because a `sleep` in a `*.test.js` paces a
  // mocked clock rather than a real device.
  //
  // `home-list-resolved` is the third, and it is a BAN with one named exemption rather than an
  // inventory: naming Home's row list by id reads a node that is absent under the other tab,
  // so only `tests/rta/lib/home-list.js` may do it. Same scope and same exclusion again:
  // a `*.test.js` naming `#homeRows` is asserting on a mocked keyPath, not driving a
  // device. All three share this block because ESLint flat config REPLACES a rule's
  // options rather than merging them, so a second block re-declaring the plugin for an
  // already-covered file is the shape that silently drops a rule.
  {
    files: ['tests/rta/**/*.{js,mjs}', 'scripts/capture-screenshots.js'],
    ignores: ['tests/rta/**/*.test.js'],
    plugins: {
      'jellyrock-rta': {
        rules: {
          'wait-justified': rtaWaitJustified,
          'sleep-budgeted': rtaSleepBudgeted,
          'home-list-resolved': rtaHomeListResolved,
        },
      },
    },
    rules: {
      'jellyrock-rta/wait-justified': 'error',
      'jellyrock-rta/sleep-budgeted': 'error',
      'jellyrock-rta/home-list-resolved': 'error',
    },
  },

  // An RTA spec or probe drives the device through screens and verbs (tests/rta/lib/verbs.js,
  // tests/rta/lib/screens/), never the transport, steps.js or nav.js, so the same lost-key
  // and early-read failures are not debugged again in every spec
  // (docs/adr/0069-rta-verbs-and-screen-objects.md). The core rule is used on its own block:
  // no other block sets `no-restricted-imports`, so flat config's option replacement cannot
  // drop an entry. An exception is `// eslint-disable-next-line no-restricted-imports -- <why>`
  // on the import line.
  {
    files: ['tests/rta/specs/**/*.spec.js', 'tests/rta/probes/**/*.probe.js'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'roku-test-automation',
              message: SPEC_USES_VERBS,
            },
          ],
          patterns: [
            {
              group: ['**/lib/steps.js', '**/lib/nav.js'],
              message: SPEC_USES_VERBS,
            },
            {
              group: ['**/lib/driver.js'],
              importNames: ['ecp', 'odc', 'device', 'utils'],
              message: SPEC_USES_VERBS,
            },
            {
              group: ['**/lib/driver.js'],
              importNames: ['relaunch'],
              message: 'Use `hardRelaunch()`, which confirms the cold start.',
            },
            {
              group: ['**/lib/registry.js'],
              message:
                'The runner owns the registry snapshot and restore; seed through tests/rta/lib/seed.js.',
            },
          ],
        },
      ],
    },
  },

  // Test files: Vitest globals are imported explicitly (see vitest.config.js
  // `globals: false`), but allow looser assertions where useful.
  {
    files: ['tests/scripts/**/*.test.js'],
    rules: {
      // Tests sometimes redeclare common identifiers; tolerate.
      'no-shadow': 'off',
    },
  },

  // Every test file, RTA specs included. `ordering-asserts-presence` is repo-wide rather
  // than RTA-scoped because the defect is a property of `indexOf` returning -1, not of
  // driving a device: the 2026-09-07 audit proved twelve vacuous sites, and only two of
  // them were in `tests/rta/`. It is a separate plugin namespace from `jellyrock-rta` for
  // the same reason: nothing about it is RTA-specific.
  {
    files: ['tests/**/*.{test,spec}.js'],
    plugins: {
      'jellyrock-tests': { rules: { 'ordering-asserts-presence': orderingAssertsPresence } },
    },
    rules: {
      'jellyrock-tests/ordering-asserts-presence': 'error',
    },
  },

  // Every ES module. JavaScript accepts a call with too few arguments, so a caller missed when a
  // helper gains a parameter fails only when it runs, which for a device test is the nightly.
  {
    files: ['**/*.{js,mjs}'],
    plugins: {
      'jellyrock-calls': { rules: { 'imported-call-arguments': importedCallArguments } },
    },
    rules: {
      'jellyrock-calls/imported-call-arguments': 'error',
    },
  },

  // Prettier: turns off ESLint formatting rules that would fight Prettier.
  // Must come LAST so it overrides earlier rule activations.
  prettierConfig,
];
