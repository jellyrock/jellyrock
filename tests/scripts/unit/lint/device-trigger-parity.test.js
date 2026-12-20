// Parity gate: each device workflow's path filter must match every file its gated jobs read.
//
// WHY THIS EXISTS
// ---------------
// A device job runs only when its `Detect test-relevant changes` pattern matches a changed
// path. The pattern is hand-written, so a script the job runs can change with no device run:
// #1301 changed `scripts/run-roku-tests.js` and its device job passed in 13 s without running
// a test. This test derives each gated job's inputs from the job itself and fails when the
// pattern misses one.
//
// WHAT COUNTS AS AN INPUT
// -----------------------
// Read from each gated job's `run:` lines, following `npm run <name>` through `package.json`
// (and `npm ci` or `npm install` without `--ignore-scripts` through `postinstall`):
//   - `node scripts/…` or `node tests/…`: the script and every file it imports by a relative
//     path, statically (`import … from './x'`, `require('./x')`, `import('./x')`). A path built
//     at run time is not followed.
//   - `--project <bsconfig>`: the config, the configs it `extends`, and each in-repo plugin that
//     registers a transpile hook (`TRANSPILE_HOOKS`), with its imports. A plugin that only
//     reports diagnostics cannot change what a device run tests, and the BrightScript lint job
//     already re-runs on every plugin change (`brightscript-trigger-parity.test.js`).
//   - `patch-package`: the `patches/` folder it applies.
//
// WHAT IS LEFT OUT, AND WHY
// -------------------------
//   - Device unit tests' `sweep_check` pattern only picks whether the SyncPlay sweep joins a run
//     `path_check` already started; it is a selector over the code under test, not a gate.
//   - RTA's `sweep` job runs only on the nightly run and `verdict` runs always, so neither is
//     gated by the `paths` pattern.

import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

/** BrighterScript plugin hooks that change the files the compiler writes. */
const TRANSPILE_HOOKS =
  /\b(beforeFileTranspile|afterFileTranspile|beforeProgramTranspile|afterProgramTranspile|beforePrepareFile|prepareFile|afterPrepareFile|beforeSerializeFile|serializeFile|beforeWriteFile|writeFile)\b/;

/** Each gated workflow: the step whose pattern gates, and the jobs it gates. */
const GATES = [
  {
    workflow: '.github/workflows/device-unit-tests.yml',
    step: 'path_check',
    jobs: ['all-tests', 'device-time'],
  },
  { workflow: '.github/workflows/rta-functional-tests.yml', step: 'paths', jobs: ['rta'] },
];

const npmScripts = () => JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts;

/** Whether a plugin's source registers a hook that changes the compiled output. */
export function transformsOutput(source) {
  return TRANSPILE_HOOKS.test(source);
}

function addImportClosure(file, inputs) {
  if (inputs.has(file) || !existsSync(file) || statSync(file).isDirectory()) return;
  inputs.add(file);
  const source = readFileSync(file, 'utf8');
  for (const m of source.matchAll(
    /(?:from\s+|require\(\s*|import\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g,
  )) {
    addImportClosure(resolve(dirname(file), m[1]), inputs);
  }
}

function addBsconfig(file, inputs) {
  if (inputs.has(file) || !existsSync(file)) return;
  inputs.add(file);
  const config = JSON.parse(readFileSync(file, 'utf8'));
  if (config.extends) addBsconfig(resolve(dirname(file), config.extends), inputs);
  for (const plugin of config.plugins ?? []) {
    if (!plugin.startsWith('.')) continue;
    const pluginFile = resolve(dirname(file), plugin);
    if (transformsOutput(readFileSync(pluginFile, 'utf8'))) addImportClosure(pluginFile, inputs);
  }
}

/** Add every input one shell command reads, following npm scripts by name. */
export function addCommandInputs(command, inputs, scripts, followed = new Set()) {
  for (const m of command.matchAll(
    /\bnode\s+(?:-\S+\s+)*((?:scripts|tests)\/\S+?\.(?:c?js|mjs))\b/g,
  )) {
    addImportClosure(resolve(ROOT, m[1]), inputs);
  }
  for (const m of command.matchAll(/--project\s+(\S+\.json)/g))
    addBsconfig(resolve(ROOT, m[1]), inputs);
  if (/\bpatch-package\b/.test(command)) inputs.add(`${resolve(ROOT, 'patches')}/`);
  const names = [...command.matchAll(/\bnpm\s+run\s+(?:-\S+\s+)*([\w:.-]+)/g)].map((m) => m[1]);
  if (/\bnpm\s+(ci|install)\b(?![^\n]*--ignore-scripts)/.test(command)) names.push('postinstall');
  for (const name of names) {
    if (!scripts[name] || followed.has(name)) continue;
    followed.add(name);
    addCommandInputs(scripts[name], inputs, scripts, followed);
  }
}

/** The gating pattern and the repo-relative inputs of the jobs it gates. */
function gateInputs({ workflow, step, jobs }) {
  const doc = YAML.parse(readFileSync(join(ROOT, workflow), 'utf8'));
  const steps = Object.values(doc.jobs).flatMap((job) => job.steps ?? []);
  const pattern = steps.find((s) => s.id === step)?.with?.pattern;
  if (!pattern) throw new Error(`no pattern on step ${step} in ${workflow}`);
  const inputs = new Set();
  const scripts = npmScripts();
  for (const name of jobs) {
    if (!doc.jobs[name]) throw new Error(`no job ${name} in ${workflow}`);
    for (const s of doc.jobs[name].steps ?? []) if (s.run) addCommandInputs(s.run, inputs, scripts);
  }
  const files = [...inputs].map((p) => relative(ROOT, p) + (p.endsWith('/') ? '/' : '')).sort();
  return { pattern: new RegExp(pattern), files };
}

describe('device workflow path filters', () => {
  for (const gate of GATES) {
    describe(gate.workflow, () => {
      const { pattern, files } = gateInputs(gate);

      it('reads at least one script and one bsconfig from its gated jobs', () => {
        // A parser that matches nothing would make the coverage check pass vacuously.
        expect(files.some((f) => /^(scripts|tests)\//.test(f))).toBe(true);
        expect(files.some((f) => /^bsconfig[^/]*\.json$/.test(f))).toBe(true);
      });

      it('matches every file its gated jobs read', () => {
        expect(files.filter((f) => !pattern.test(f))).toEqual([]);
      });
    });
  }
});

describe('transformsOutput', () => {
  it('counts a plugin that registers a transpile hook', () => {
    expect(transformsOutput('module.exports = () => ({ beforeFileTranspile(event) {} });')).toBe(
      true,
    );
  });

  it('does not count a plugin that only reports diagnostics', () => {
    expect(transformsOutput('module.exports = () => ({ afterFileValidate(file) {} });')).toBe(
      false,
    );
  });
});

describe('addCommandInputs', () => {
  it('follows npm run into the scripts and bsconfigs it reaches', () => {
    const inputs = new Set();
    addCommandInputs('npm run test:unit', inputs, npmScripts());
    const files = [...inputs].map((p) => relative(ROOT, p));
    expect(files).toContain('scripts/run-roku-tests.js');
    expect(files).toContain('bsconfig-tests-unit.json');
  });

  it('reads patches/ when a command applies them', () => {
    const inputs = new Set();
    addCommandInputs('npx patch-package', inputs, {});
    expect([...inputs].map((p) => relative(ROOT, p))).toEqual(['patches']);
  });
});
