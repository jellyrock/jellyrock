// Tests for the test-suite-rules plugin.
//
// Plugin under test: scripts/bsc-plugins/test-suite-rules.cjs

import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { runPluginOnSource, diagnosticsByCode } from '../_helpers/run-plugin.js';
import testSuiteRules from '../../../../scripts/bsc-plugins/test-suite-rules.cjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

const UNIT = 'tests/source/unit/a.spec.bs';
const MIGRATION = 'tests/source/integration/migration/a.spec.bs';

const suite = (body = '', { parent = 'tests.BaseTestSuite', annotations = '' } = {}) => `
namespace tests
  ${annotations}
  @suite("a")
  class A extends ${parent}
${body}
  end class
end namespace`;

const hook = (name, ...lines) => `
    protected override sub ${name}()
      ${lines.join('\n      ')}
    end sub`;

const findings = (code, source, path = UNIT) =>
  diagnosticsByCode(runPluginOnSource(testSuiteRules, { [path]: source }), code);

describe('spec-base-class', () => {
  const CODE = 'spec-base-class';

  it('errors on a suite that extends rooibos directly', () => {
    expect(findings(CODE, suite('', { parent: 'rooibos.BaseTestSuite' }))).toHaveLength(1);
  });

  it('passes a suite on the shared base class', () => {
    expect(findings(CODE, suite())).toHaveLength(0);
  });

  it('wants the rooibos base class for an @SGNode suite', () => {
    const annotations = '@SGNode("Scene")';
    expect(
      findings(CODE, suite('', { annotations, parent: 'rooibos.BaseTestSuite' })),
    ).toHaveLength(0);
    expect(findings(CODE, suite('', { annotations }))).toHaveLength(1);
  });
});

describe('spec-hook-super', () => {
  const CODE = 'spec-hook-super';

  it.each(['setup', 'teardown', 'beforeEach', 'afterEach'])(
    'errors on %s without super',
    (name) => {
      expect(findings(CODE, suite(hook(name, 'm.a = 1')))).toHaveLength(1);
    },
  );

  it('passes an override that calls the same hook on super', () => {
    expect(findings(CODE, suite(hook('setup', 'super.setup()')))).toHaveLength(0);
  });

  it('errors on an override that calls another hook', () => {
    expect(findings(CODE, suite(hook('teardown', 'super.setup()')))).toHaveLength(1);
  });

  it('exempts an @SGNode suite', () => {
    const source = suite(hook('setup', 'm.a = 1'), {
      annotations: '@SGNode("Scene")',
      parent: 'rooibos.BaseTestSuite',
    });
    expect(findings(CODE, source)).toHaveLength(0);
  });
});

describe('spec-registry-order', () => {
  const CODE = 'spec-registry-order';
  const flag = 'm.needsRegistrySetup = true';

  it('errors when the flag follows super.setup()', () => {
    const source = suite(hook('setup', 'super.setup()', flag));
    expect(findings(CODE, source, MIGRATION)).toHaveLength(1);
  });

  it('passes when the flag comes first', () => {
    const source = suite(hook('setup', flag, 'super.setup()'));
    expect(findings(CODE, source, MIGRATION)).toHaveLength(0);
  });
});

describe('spec-migration-registry', () => {
  const CODE = 'spec-migration-registry';

  it('errors on a migration suite without registry setup', () => {
    expect(findings(CODE, suite(), MIGRATION)).toHaveLength(1);
  });

  it('passes a migration suite that asks for it', () => {
    const source = suite(hook('setup', 'm.needsRegistrySetup = true', 'super.setup()'));
    expect(findings(CODE, source, MIGRATION)).toHaveLength(0);
  });
});

describe('spec-unit-registry', () => {
  const CODE = 'spec-unit-registry';

  it.each([
    'm.needsRegistrySetup = true',
    's = CreateObject("roRegistrySection", "x")',
    'registryWrite("a", "b")',
    'registryDelete("a")',
  ])('errors on a unit suite with %s', (line) => {
    expect(findings(CODE, suite(hook('setup', line, 'super.setup()')))).toHaveLength(1);
  });

  it('passes a unit suite that leaves the registry alone', () => {
    expect(findings(CODE, suite(hook('setup', 'super.setup()')))).toHaveLength(0);
  });
});

describe('spec-setup-builds', () => {
  const CODE = 'spec-setup-builds';
  const pending = [...testSuiteRules.PENDING_BEFORE_EACH][0];
  const building = suite(
    hook('setup', 'super.setup()', 'm.node = CreateObject("roSGNode", "Toast")'),
  );

  it.each(['CreateObject("roSGNode", "Toast")', 'new Thing()'])(
    'errors on %s assigned in setup()',
    (value) => {
      expect(findings(CODE, suite(hook('setup', 'super.setup()', `m.a = ${value}`)))).toHaveLength(
        1,
      );
    },
  );

  it('passes the same build in beforeEach()', () => {
    const source = suite(hook('beforeEach', 'super.beforeEach()', 'm.a = new Thing()'));
    expect(findings(CODE, source)).toHaveLength(0);
  });

  it('is silent on a pending file that still builds', () => {
    expect(findings(CODE, building, pending)).toHaveLength(0);
  });

  it('errors on a pending file that no longer builds', () => {
    const flagged = findings(CODE, suite(), pending);
    expect(flagged).toHaveLength(1);
    expect(flagged[0].message).toMatch(/PENDING_BEFORE_EACH/);
  });

  it('lists only files that exist', () => {
    const missing = [...testSuiteRules.PENDING_BEFORE_EACH].filter(
      (path) => !existsSync(join(ROOT, path)),
    );
    expect(missing).toEqual([]);
  });
});
