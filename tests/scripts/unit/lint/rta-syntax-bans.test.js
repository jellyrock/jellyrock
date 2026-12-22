// Guards the repo config's `no-restricted-syntax` bans on RTA files: dropping a selector
// from either block in eslint.config.js, or narrowing a block's files, fails here.

import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const SPEC = 'tests/rta/specs/zz-probe.spec.js';
const STRICT_FILE = 'tests/rta/lib/nav.js';
const NEW_LIB_FILE = 'tests/rta/lib/zz-probe.js';

const eslint = new ESLint({ cwd: repoRoot });

async function lint(code, filePath = SPEC) {
  const [result] = await eslint.lintText(code, { filePath });
  // A sample that does not parse would pass every "stays silent" case.
  expect(result.fatalErrorCount).toBe(0);
  return result.messages.filter((m) => m.ruleId === 'no-restricted-syntax').map((m) => m.message);
}

const inAsync = (body) => `async function probe() { ${body} }`;
const SEED = "await hardRelaunch({ reason: 'seed' });";
const PROOF = 'await assertSeedTookEffect(server);';

const BANS = [
  {
    name: 'a focus teleport',
    fails: 'odc.focusNode(node);',
    passes: "walkFocusInto('up', '#buttons');",
    message: 'walkFocusInto',
  },
  {
    name: 'a substring test on a keyPath',
    fails: "focused.keyPath.includes('#options');",
    passes: "focusIsInside(focused, '#options');",
    message: 'focusIsInside()',
  },
  {
    name: 'expect around a wait',
    fails: inAsync('expect(await waitFor(ready)).toBe(true);'),
    passes: inAsync('await waitFor(ready);'),
    message: 'call them bare',
  },
  {
    name: 'a seed restart followed by another statement',
    fails: inAsync(`${SEED} await home();`),
    passes: inAsync(`${SEED} ${PROOF}`),
    message: 'assertSeedTookEffect',
  },
  {
    name: 'a sign-in restart that ends its block',
    fails: inAsync("await hardRelaunch({ reason: 'sign-in' });"),
    passes: inAsync(`await hardRelaunch({ reason: 'sign-in' }); ${PROOF}`),
    message: 'assertSeedTookEffect',
  },
];

describe.each(BANS)('the RTA syntax ban on $name', ({ fails, passes, message }) => {
  it.each([SPEC, STRICT_FILE, NEW_LIB_FILE])('fires in %s', async (filePath) => {
    const messages = await lint(fails, filePath);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain(message);
  });

  it('stays silent on the right form', async () => {
    expect(await lint(passes)).toEqual([]);
  });
});

describe('the seed restart ban', () => {
  it('fails a seed restart that ends its block', async () => {
    expect(await lint(inAsync(SEED))).toHaveLength(1);
  });

  it('leaves a restart for the behavior under test alone', async () => {
    const code = inAsync("await hardRelaunch({ reason: 'under-test' }); await home();");
    expect(await lint(code)).toEqual([]);
  });
});

describe('the RTA hand-written wait ban', () => {
  const TIMEOUT = "throw new Error('timed out');";

  it.each([
    ['inside for (;;)', `for (;;) { if (late()) ${TIMEOUT} }`],
    ['inside while', `while (waiting()) { if (late()) ${TIMEOUT} }`],
    ['right after while', `while (waiting()) { poll(); } ${TIMEOUT}`],
  ])('flags a throw %s', async (_where, body) => {
    const messages = await lint(inAsync(body), NEW_LIB_FILE);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('diagnosedError');
  });

  it.each([
    ['an argument check outside a loop', `if (!name) ${TIMEOUT}`],
    ['inside for…of', `for (const name of names) { if (!name) ${TIMEOUT} }`],
  ])('allows %s', async (_where, body) => {
    expect(await lint(inAsync(body), NEW_LIB_FILE)).toEqual([]);
  });
});
