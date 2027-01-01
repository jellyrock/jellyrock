// Tests for scripts/lint/eslint-rules/imported-call-arguments.js.
//
// The rule reads the file a call imports from, so the cases run against real files in a
// temporary folder. The first invalid case is the call that reached the nightly of 2026-12-31:
// a helper gained `session`, and one caller kept passing the item alone.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { Linter, RuleTester } from 'eslint';
import rule from '../../../../scripts/lint/eslint-rules/imported-call-arguments.js';

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({
  languageOptions: { ecmaVersion: 2024, sourceType: 'module' },
});

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'imported-call-arguments-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const write = (name, text) => fs.writeFileSync(path.join(dir, name), text);

write(
  'helpers.js',
  `#!/usr/bin/env node
export async function introFor(session, itemId) {}
export const arrow = ({ id }, next) => id;
export function labeled(path, { label } = {}) {}
export function later(a, b = undefined, c) {}
export function all(first, ...rest) {}
export const notAFunction = makeOne();
function inner(a, b) {}
export { inner as renamed };
export default function main(a) {}
`,
);
write('other.cjs', 'exports.fromCjs = (a, b) => a;\n');

const filename = path.join(dir, 'caller.js');
const call = (names, code, from = './helpers.js') => ({
  code: `import ${names} from '${from}';\n${code}`,
  filename,
});
/** The report on a call of `name` that passes `passed` arguments of the ones it needs. */
const missing = (name, params, passed) => [
  {
    messageId: 'missing',
    data: { name, params: params.join(', '), needed: params.length, passed, file: 'helpers.js' },
  },
];

ruleTester.run('imported-call-arguments', rule, {
  valid: [
    call('{ introFor }', 'introFor(session, id);'),
    // A parameter with a default may be left out, and so may every one after it.
    call('{ labeled, later, all }', 'labeled(path); later(1); all(1);'),
    // The syntax does not say how many arguments a spread passes.
    call('{ introFor }', 'introFor(...args);'),
    // Passed on, not called.
    call('{ introFor }', 'run(introFor); const again = introFor;'),
    // Another function of the same name, in a scope of its own.
    call('{ introFor }', 'function f(introFor) { introFor(1); }'),
    // A method of something imported, and a value the file does not show to be a function.
    call('{ notAFunction }', 'notAFunction.introFor(1); notAFunction();'),
    // A package, a CommonJS file, and a file that is not there.
    call('{ readFileSync }', 'readFileSync();', 'node:fs'),
    call('{ fromCjs }', 'fromCjs();', './other.cjs'),
    call('{ gone }', 'gone();', './gone.js'),
  ],
  invalid: [
    {
      ...call('{ introFor }', 'await introFor(episode.nextId);'),
      errors: missing('introFor', ['session', 'itemId'], 1),
    },
    {
      ...call('{ introFor }', 'introFor();'),
      errors: missing('introFor', ['session', 'itemId'], 0),
    },
    {
      ...call('{ introFor as intro }', 'const f = () => intro(1);'),
      errors: missing('intro', ['session', 'itemId'], 1),
    },
    { ...call('{ arrow }', 'arrow({});'), errors: missing('arrow', ['{ id }', 'next'], 1) },
    { ...call('{ labeled }', 'labeled();'), errors: missing('labeled', ['path'], 0) },
    { ...call('{ renamed }', 'renamed(1);'), errors: missing('renamed', ['a', 'b'], 1) },
    { ...call('main', 'main();'), errors: missing('main', ['a'], 0) },
  ],
});

describe('a helper that changes while an editor is open', () => {
  it('is read again, so its callers are checked against the new parameters', () => {
    const problems = () =>
      new Linter({ cwd: dir }).verify(
        "import { grows } from './grows.js';\ngrows(1);",
        [
          {
            files: ['**/*.js'],
            plugins: { calls: { rules: { rule } } },
            rules: { 'calls/rule': 'error' },
          },
        ],
        filename,
      );
    write('grows.js', 'export function grows(a) {}\n');
    expect(problems()).toEqual([]);

    write('grows.js', 'export function grows(a, b) {}\n');
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(path.join(dir, 'grows.js'), later, later);
    expect(problems().map(({ message }) => message)).toEqual([
      expect.stringContaining('`grows(a, b)` needs 2 argument(s), and this call passes 1'),
    ]);
  });
});
