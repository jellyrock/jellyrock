// scripts/lint/rta-old-style-baseline.js: prints and lowers the per-spec allowances in
// tests/rta/old-style-calls.json that `jellyrock-rta/spec-uses-verbs` enforces.
//
//   npm run rta:old-style                 print each spec as `allowance -> current`
//   npm run rta:old-style -- --lower      lower the allowances to today's counts; never raises
//   npm run rta:old-style -- --init       write the first baseline (refuses when one exists)
//
// The counting is the rule's own (`countOldStyle`), run through ESLint with the repo's
// config, so the baseline and the gate cannot disagree. `npm run lint` does not run this:
// `lint:js` already enforces the baseline through the rule.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import baseConfig from '../../eslint.config.js';
import {
  BASELINE_FILE,
  countOldStyle,
  loadOldStyleBaseline,
} from './eslint-rules/rta-spec-uses-verbs.js';
import { relativeFilename } from './eslint-rules/_shared.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * The lowered baseline, and the specs that are above their allowance.
 *
 * @param {Record<string, number>} baseline the committed allowances.
 * @param {Record<string, number>} current today's counts per spec.
 * @returns {{ next: Record<string, number>, raised: Array<{file: string, allowed: number, count: number}> }}
 */
export function lowerBaseline(baseline, current) {
  const next = {};
  const raised = [];
  for (const [file, count] of Object.entries(current)) {
    const allowed = baseline[file] ?? 0;
    if (count > allowed) raised.push({ file, allowed, count });
  }
  for (const [file, allowed] of Object.entries(baseline)) {
    if (!(file in current)) continue;
    const value = Math.min(allowed, current[file]);
    if (value > 0) next[file] = value;
  }
  return { next, raised };
}

const counter = {
  meta: { type: 'problem', schema: [], messages: { tally: '{{count}}' } },
  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    return {
      'Program:exit'(program) {
        const file = relativeFilename(context);
        context.report({
          node: program,
          messageId: 'tally',
          data: { count: String(countOldStyle(sourceCode, file)) },
        });
      },
    };
  },
};

/** Old-style reference count per spec, keyed by repo-relative path. */
async function countSpecs(cwd = REPO_ROOT) {
  const eslint = new ESLint({
    cwd,
    overrideConfigFile: true,
    overrideConfig: [
      ...baseConfig,
      {
        files: ['tests/rta/specs/**/*.spec.js'],
        plugins: { 'rta-old-style': { rules: { count: counter } } },
        rules: { 'rta-old-style/count': 'error' },
      },
    ],
  });
  const counts = {};
  for (const result of await eslint.lintFiles(['tests/rta/specs'])) {
    const message = result.messages.find((m) => m.ruleId === 'rta-old-style/count');
    if (!message) continue;
    counts[path.relative(cwd, result.filePath).split(path.sep).join('/')] = Number(message.message);
  }
  return counts;
}

const sortKeys = (object) =>
  Object.fromEntries(Object.entries(object).sort(([a], [b]) => a.localeCompare(b)));

const serialize = (object) => `${JSON.stringify(sortKeys(object), null, 2)}\n`;

async function main(argv) {
  const baselinePath = path.join(REPO_ROOT, BASELINE_FILE);
  const current = await countSpecs();

  if (argv.includes('--init')) {
    if (fs.existsSync(baselinePath)) {
      console.error(`[rta:old-style] ${BASELINE_FILE} exists; use --lower to lower it.`);
      return 1;
    }
    const first = Object.fromEntries(Object.entries(current).filter(([, n]) => n > 0));
    fs.writeFileSync(baselinePath, serialize(first));
    console.log(`[rta:old-style] wrote ${BASELINE_FILE} (${Object.keys(first).length} specs).`);
    return 0;
  }

  const baseline = loadOldStyleBaseline();

  if (argv.includes('--lower')) {
    const { next, raised } = lowerBaseline(baseline, current);
    if (raised.length) {
      for (const r of raised) {
        console.error(
          `[rta:old-style] ${r.file}: ${r.allowed} -> ${r.count} (above its allowance)`,
        );
      }
      console.error('[rta:old-style] an allowance is never raised; migrate the calls instead.');
      return 1;
    }
    const changed = Object.keys({ ...baseline, ...next }).filter((f) => baseline[f] !== next[f]);
    if (!changed.length) {
      console.log('[rta:old-style] no change.');
      return 0;
    }
    fs.writeFileSync(baselinePath, serialize(next));
    for (const f of changed.sort())
      console.log(`[rta:old-style] ${f}: ${baseline[f]} -> ${next[f] ?? 0}`);
    return 0;
  }

  const files = new Set([
    ...Object.keys(baseline),
    ...Object.keys(current).filter((f) => current[f]),
  ]);
  for (const file of [...files].sort()) {
    console.log(`${file}: ${baseline[file] ?? 0} -> ${current[file] ?? 0}`);
  }
  const total = Object.values(baseline).reduce((a, b) => a + b, 0);
  console.log(`${Object.keys(baseline).length} specs listed, total allowance ${total}`);
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    process.exit(await main(process.argv.slice(2)));
  } catch (err) {
    console.error(`[rta:old-style] internal error: ${err?.stack ?? err}`);
    process.exit(2);
  }
}
