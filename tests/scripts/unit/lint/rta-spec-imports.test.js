// Guards the repo config's ban on old-style imports in an RTA spec: deleting or
// narrowing the `no-restricted-imports` block in eslint.config.js fails here.

import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const SPEC = 'tests/rta/specs/zz-probe.spec.js';

async function lint(code, filePath = SPEC) {
  const eslint = new ESLint({ cwd: repoRoot });
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((m) => m.ruleId === 'no-restricted-imports');
}

describe('the RTA spec import ban', () => {
  it('flags roku-test-automation in a spec', async () => {
    expect(await lint("import { ecp } from 'roku-test-automation'; ecp.Key.Ok;")).toHaveLength(1);
  });

  it('flags steps.js in a spec', async () => {
    expect(await lint("import { press } from '../lib/steps.js'; press();")).toHaveLength(1);
  });

  it('flags steps.js in the example probe', async () => {
    expect(
      await lint(
        "import { press } from '../lib/steps.js'; press();",
        'tests/rta/probes/example.probe.js',
      ),
    ).toHaveLength(1);
  });

  it('ignores a local probe but lints the example', async () => {
    const eslint = new ESLint({ cwd: repoRoot });
    expect(await eslint.isPathIgnored('tests/rta/probes/zz-local.probe.js')).toBe(true);
    expect(await eslint.isPathIgnored('tests/rta/probes/example.probe.js')).toBe(false);
  });

  it('flags nav.js in a spec', async () => {
    expect(await lint("import * as nav from '../lib/nav.js'; nav.a();")).toHaveLength(1);
  });

  it('flags a transport name from driver.js in a spec', async () => {
    expect(await lint("import { odc } from '../lib/driver.js'; odc.getValue();")).toHaveLength(1);
  });

  it('allows hardRelaunch from driver.js in a spec', async () => {
    expect(
      await lint("import { hardRelaunch } from '../lib/driver.js'; hardRelaunch();"),
    ).toHaveLength(0);
  });

  it('flags relaunch from driver.js in a spec', async () => {
    const messages = await lint("import { relaunch } from '../lib/driver.js'; relaunch();");
    expect(messages).toHaveLength(1);
    expect(messages[0].message).toContain('hardRelaunch()');
  });

  it('flags any import of registry.js in a spec', async () => {
    expect(
      await lint("import * as registry from '../lib/registry.js'; registry.a();"),
    ).toHaveLength(1);
  });

  it('allows relaunch and registry.js in lib', async () => {
    const code =
      "import { relaunch } from '../lib/driver.js'; import { a } from '../lib/registry.js'; relaunch(); a();";
    expect(await lint(code, 'tests/rta/lib/zz-probe.js')).toHaveLength(0);
  });

  it('allows verbs and screens in a spec', async () => {
    const code =
      "import { press } from '../lib/verbs.js'; import { home } from '../lib/screens/index.js'; press(); home;";
    expect(await lint(code)).toHaveLength(0);
  });

  it('allows the transport outside a spec', async () => {
    const code = "import { ecp } from 'roku-test-automation'; ecp.Key.Ok;";
    expect(await lint(code, 'tests/rta/lib/zz-probe.js')).toHaveLength(0);
  });

  it('clears with a disable comment that gives a reason', async () => {
    const code =
      "// eslint-disable-next-line no-restricted-imports -- probe\nimport { press } from '../lib/steps.js';\npress();";
    expect(await lint(code)).toHaveLength(0);
  });

  it('points the message at ADR 0069', async () => {
    const messages = await lint("import { ecp } from 'roku-test-automation'; ecp.Key.Ok;");
    expect(messages).toHaveLength(1);
    expect(messages[0].message).toContain('docs/adr/0069-rta-verbs-and-screen-objects.md');
  });
});
