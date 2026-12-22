/**
 * BrighterScript plugin: the rules a Rooibos spec has to follow, held by the test builds.
 *
 * Checks each `@suite` class in a `.spec.bs` file. Each rule closes a way for a suite to
 * run without the shared setup, or to leave state behind for the next one. Folders are read
 * from `srcPath`, because a TDD config changes a file's destination.
 *
 * Codes:
 *  - `spec-base-class`: the suite extends the wrong base class.
 *  - `spec-hook-super`: a lifecycle override does not call the base class hook.
 *  - `spec-registry-order`: `needsRegistrySetup` is set after `super.setup()` reads it.
 *  - `spec-migration-registry`: a migration suite runs without registry setup.
 *  - `spec-unit-registry`: a unit suite touches the registry.
 *  - `spec-setup-builds`: `setup()` builds a node or an instance, which every test then shares.
 *
 * Escape hatch: `' bsc-disable-next-line <code>` on the line above the finding.
 */
'use strict';

const brighterscript = require('brighterscript');
const { createProgramRule, bareCallName, stringLiteralValue } = require('../lib/bsc-rule.cjs');

const HOOKS = new Set(['setup', 'teardown', 'beforeeach', 'aftereach']);

// Suites that build in `setup()` today. #786 moves each to `beforeEach()`. The list only
// shrinks: a listed file that no longer builds in `setup()` is an error too.
const PENDING_BEFORE_EACH = new Set([
  'tests/source/unit/api/ApiClient.spec.bs',
  'tests/source/unit/components/HomeVoiceSearch.spec.bs',
  'tests/source/unit/components/ItemDetailsBoxSet.spec.bs',
  'tests/source/unit/components/ItemDetailsNextUpEpisode.spec.bs',
  'tests/source/unit/components/ItemDetailsSeason.spec.bs',
  'tests/source/unit/components/ItemDetailsSeriesResume.spec.bs',
  'tests/source/unit/components/ItemDetailsTrackDropdowns.spec.bs',
  'tests/source/unit/components/JRDropdown.spec.bs',
  'tests/source/unit/components/JRDropdownItem.spec.bs',
  'tests/source/unit/components/JROverhangIcon.spec.bs',
  'tests/source/unit/components/JRPlaceholder.spec.bs',
  'tests/source/unit/components/SearchScreenVoiceEntry.spec.bs',
  'tests/source/unit/components/Toast.spec.bs',
  'tests/source/unit/components/TrackDropdown.spec.bs',
  'tests/source/unit/components/TrackDropdownRow.spec.bs',
  'tests/source/unit/components/video/OSD.spec.bs',
  'tests/source/unit/data/Constants.spec.bs',
  'tests/source/unit/data/DebugFlags.spec.bs',
  'tests/source/unit/utils/queueBackdropHelper.spec.bs',
]);

const nameOf = (token) => token?.text?.toLowerCase();

function walk(node, visitors) {
  node.walk(brighterscript.createVisitor(visitors), {
    walkMode: brighterscript.WalkMode.visitAllRecursive,
  });
}

function isSuperCall(call, hook) {
  const callee = call.callee;
  return (
    brighterscript.isDottedGetExpression(callee) &&
    nameOf(callee.obj?.tokens?.name) === 'super' &&
    nameOf(callee.tokens.name) === hook
  );
}

/** True for `CreateObject("roSGNode", …)` and `new Thing()`. */
function isBuild(value) {
  if (brighterscript.isNewExpression(value)) return true;
  if (bareCallName(value) !== 'createobject') return false;
  return stringLiteralValue(value.args[0]?.tokens?.value?.text)?.toLowerCase() === 'rosgnode';
}

function touchesRegistry(call) {
  const name = bareCallName(call);
  if (name === 'registrywrite' || name === 'registrydelete') return true;
  if (name !== 'createobject') return false;
  return (
    stringLiteralValue(call.args[0]?.tokens?.value?.text)?.toLowerCase() === 'roregistrysection'
  );
}

/** What one `@suite` class does, gathered for the rules below. */
function readSuite(statement) {
  const suite = { methods: [], setsRegistry: undefined, touches: undefined, builds: undefined };
  for (const member of statement.body) {
    if (!brighterscript.isMethodStatement(member)) continue;
    const hook = member.tokens.name.text.toLowerCase();
    const method = { hook, member, superCall: undefined, registryFlag: undefined };
    suite.methods.push(method);
    walk(member.func.body, {
      CallExpression: (call) => {
        if (isSuperCall(call, hook)) method.superCall ??= call;
        if (touchesRegistry(call)) suite.touches ??= call;
      },
      DottedSetStatement: (set) => {
        if (nameOf(set.obj?.tokens?.name) !== 'm') return;
        if (nameOf(set.tokens.name) === 'needsregistrysetup') {
          if (nameOf(set.value?.tokens?.value) !== 'true') return;
          method.registryFlag ??= set;
          suite.setsRegistry ??= set;
        }
        if (hook === 'setup' && isBuild(set.value)) suite.builds ??= set;
      },
    });
  }
  return suite;
}

const isAfter = (a, b) => a.line > b.line || (a.line === b.line && a.character > b.character);

function checkClass({ statement, file, srcPath, report }) {
  const annotations = new Set((statement.annotations ?? []).map((a) => a.name.toLowerCase()));
  const sgNode = annotations.has('sgnode');
  const suite = readSuite(statement);
  const at = (node) => ({ file, location: node.location });
  const name = at(statement.tokens.name);

  const base = sgNode ? 'rooibos.BaseTestSuite' : 'tests.BaseTestSuite';
  const parent = statement.parentClassName?.getName(brighterscript.ParseMode.BrighterScript);
  if (parent?.toLowerCase() !== base.toLowerCase()) {
    report({
      ...name,
      code: 'spec-base-class',
      message: `Write \`extends ${base}\`: ${
        sgNode ? 'an @SGNode suite' : 'a suite'
      } needs that base class.`,
    });
  }

  for (const { hook, member, superCall, registryFlag } of suite.methods) {
    if (!HOOKS.has(hook)) continue;
    const written = member.tokens.name.text;
    if (!superCall && !sgNode) {
      report({
        ...at(member.tokens.name),
        code: 'spec-hook-super',
        message: `Call \`super.${written}()\` in this override: it skips the shared ${written} without it.`,
      });
    }
    if (
      hook === 'setup' &&
      superCall &&
      registryFlag &&
      isAfter(registryFlag.location.range.start, superCall.location.range.start)
    ) {
      report({
        ...at(registryFlag),
        code: 'spec-registry-order',
        message: 'Set `m.needsRegistrySetup = true` before `super.setup()`, which reads it.',
      });
    }
  }

  if (srcPath.includes('/tests/source/integration/migration/') && !suite.setsRegistry) {
    report({
      ...name,
      code: 'spec-migration-registry',
      message: 'Set `m.needsRegistrySetup = true` in `setup()`, before `super.setup()`.',
    });
  }

  if (srcPath.includes('/tests/source/unit/')) {
    const found = suite.setsRegistry ?? suite.touches;
    if (found) {
      report({
        ...at(found),
        code: 'spec-unit-registry',
        message: 'A unit suite leaves the registry alone: move it to tests/source/integration/.',
      });
    }
  }

  return suite.builds;
}

function analyze({ program, report }) {
  for (const file of Object.values(program.files)) {
    const srcPath = file.srcPath?.replace(/\\/g, '/') ?? '';
    if (!srcPath.endsWith('.spec.bs') || !brighterscript.isBrsFile(file)) continue;
    const pending = [...PENDING_BEFORE_EACH].some((path) => srcPath.endsWith(`/${path}`));
    let builds = false;
    let first;
    walk(file.parser.ast, {
      ClassStatement: (statement) => {
        if (!(statement.annotations ?? []).some((a) => a.name.toLowerCase() === 'suite')) return;
        first ??= statement;
        const build = checkClass({ statement, file, srcPath, report });
        if (!build) return;
        builds = true;
        if (pending) return;
        report({
          file,
          location: build.location,
          code: 'spec-setup-builds',
          message:
            'Build this in `beforeEach()`: what `setup()` builds is shared by every test in the group.',
        });
      },
    });
    if (pending && !builds && first) {
      report({
        file,
        location: first.tokens.name.location,
        code: 'spec-setup-builds',
        message:
          '`setup()` builds nothing now: remove this file from PENDING_BEFORE_EACH in scripts/bsc-plugins/test-suite-rules.cjs.',
      });
    }
  }
}

module.exports = () => createProgramRule({ name: 'jellyrock-test-suite-rules', analyze });
module.exports.PENDING_BEFORE_EACH = PENDING_BEFORE_EACH;
