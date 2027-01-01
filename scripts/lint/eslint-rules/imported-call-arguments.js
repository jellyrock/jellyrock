// scripts/lint/eslint-rules/imported-call-arguments.js: a call to a function imported from
// another file of this repo passes every argument that function requires.
//
// JavaScript accepts a call with too few arguments and hands the function `undefined`. When a
// helper gains a parameter, a caller that was missed still loads and still lints, and a device
// test only fails once it runs on a Roku. TypeScript's `checkJs` does not report it either: it
// takes every parameter of an undocumented JavaScript function as optional.
//
// A parameter is required until the first one with a default or a rest, as `Function.length`
// counts. So a parameter that may be left out says so where the function is written, with a
// default: `label = undefined` when there is no better one.
//
// Not checked, because the syntax does not say which function runs: a method
// (`screen.settled()`), a call with a spread, and a function from a package or a `.cjs` file.

import fs from 'node:fs';
import path from 'node:path';

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);

/** The source text of each required parameter of `fn`, in order. */
function requiredParams(fn, text) {
  const optional = fn.params.findIndex(
    ({ type }) => type === 'AssignmentPattern' || type === 'RestElement',
  );
  const required = optional < 0 ? fn.params : fn.params.slice(0, optional);
  return required.map(({ range: [start, end] }) => text.slice(start, end));
}

/** The required parameters of every function a module exports, by its exported name. */
function exportedFunctions(program, text) {
  const local = new Map();
  const exported = new Map();
  const define = (names, name, fn) => {
    if (FUNCTIONS.has(fn?.type)) names.set(name, requiredParams(fn, text));
  };
  const declare = (names, declaration) => {
    if (declaration.type === 'FunctionDeclaration') define(names, declaration.id.name, declaration);
    if (declaration.type !== 'VariableDeclaration') return;
    for (const { id, init } of declaration.declarations) define(names, id.name, init);
  };

  for (const node of program.body) {
    if (node.type === 'ExportNamedDeclaration' && node.declaration)
      declare(exported, node.declaration);
    else if (node.type === 'ExportDefaultDeclaration')
      define(exported, 'default', node.declaration);
    else declare(local, node);
  }
  for (const node of program.body) {
    if (node.type !== 'ExportNamedDeclaration' || node.source) continue;
    for (const specifier of node.specifiers) {
      const params = local.get(specifier.local.name);
      if (params) exported.set(specifier.exported.name, params);
    }
  }
  return exported;
}

/** What each module exports, kept until the file changes, so an editor sees the new signature. */
const modules = new Map();

function readModule(file, { parser, ecmaVersion }) {
  const modified = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs;
  if (modified === undefined) return null;
  const known = modules.get(file);
  if (known?.modified === modified) return known.exported;
  const text = fs.readFileSync(file, 'utf8');
  // `RuleTester` wraps the parser and reads the tokens and comments too.
  const options = { ecmaVersion, sourceType: 'module', range: true, tokens: true, comment: true };
  const program = parser.parse(text, options);
  const exported = exportedFunctions(program, text);
  modules.set(file, { modified, exported });
  return exported;
}

export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'A call to a function imported from this repo passes every required argument.',
    },
    schema: [],
    messages: {
      missing:
        '`{{name}}({{params}})` needs {{needed}} argument(s), and this call passes {{passed}}. Pass the rest, or give a parameter that may be left out a default in {{file}} (`= undefined` when there is no better one).',
    },
  },

  create(context) {
    const { sourceCode } = context;

    return {
      ImportDeclaration(node) {
        const from = node.source.value;
        if (!/^\..*\.m?js$/.test(from)) return;
        const exported = readModule(
          path.resolve(path.dirname(context.filename), from),
          context.languageOptions,
        );
        if (!exported) return;

        for (const specifier of node.specifiers) {
          const name = specifier.imported?.name ?? 'default';
          const required = exported.get(name);
          if (!required) continue;
          const [variable] = sourceCode.getDeclaredVariables(specifier);
          for (const { identifier } of variable.references) {
            const call = identifier.parent;
            if (call.type !== 'CallExpression' || call.callee !== identifier) continue;
            if (call.arguments.some(({ type }) => type === 'SpreadElement')) continue;
            if (call.arguments.length >= required.length) continue;
            context.report({
              node: call,
              messageId: 'missing',
              data: {
                name: identifier.name,
                params: required.join(', '),
                needed: required.length,
                passed: call.arguments.length,
                file: path.basename(from),
              },
            });
          }
        }
      },
    };
  },
};
