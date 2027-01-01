import { globSync, lstatSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { git } from './lib/git-safe.cjs';
import { RTA_AREAS, RTA_SPEC_DIR, RTA_SPEC_GLOB } from '../tests/rta/areas.js';

export const DEFAULT_BASE = 'origin/HEAD';
export const FULL_COMMIT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;

const appPath = /^(?:components|source)\//;
const appFile = /\.(?:bs|xml)$/;
const neutralPath =
  /^(?:docs\/|\.claude\/|scripts\/lint\/|tests\/(?:scripts|source|components)\/|\.voice-baseline\.tsv$|\.doc-voice-baseline\.json$|\.promise-ratchet-baseline$)|(?:^|\/)(?:README|AGENTS|CLAUDE|CHANGELOG|CONTRIBUTING|CODE_OF_CONDUCT|SECURITY)\.md$/;
const harnessPath =
  /^(?:tests\/rta\/|scripts\/(?:rta[^/]*|device[^/]*|run-record|build[^/]*)\.[cm]?js$|scripts\/(?:lib|bsc-plugins)\/|manifest$|package(?:-lock)?\.json$|(?:vitest|bsconfig)[^/]*\.(?:js|json)$)/;
const sorted = (values) => [...new Set(values)].sort();
const full = (reason) => ({ scope: 'full', reason });
const printable = (value) =>
  JSON.stringify(String(value)).replace(
    /[\u007f-\u009f\u2028\u2029]/gu,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );

function isRepoPath(file) {
  return (
    typeof file === 'string' &&
    !/[\p{Cc}\p{Zl}\p{Zp}\\]/u.test(file) &&
    file.split('/').every((part) => part && part !== '.' && part !== '..')
  );
}

function covers(root, file) {
  return root.endsWith('/') ? file.startsWith(root) : file === root;
}

export function validateMap(cwd, map = RTA_AREAS) {
  // Node's glob may skip directories it cannot read. Check the tree separately
  // so a filesystem error cannot look like an up-to-date spec inventory.
  const specDir = path.join(cwd, RTA_SPEC_DIR);
  if (!lstatSync(specDir).isDirectory()) throw new Error('expected an RTA spec directory');
  for (const entry of readdirSync(specDir, { recursive: true, withFileTypes: true })) {
    if (entry.isSymbolicLink())
      throw new Error(`unexpected symlink ${printable(entry.name)} in the RTA spec tree`);
  }
  const discovered = new Set(globSync(RTA_SPEC_GLOB, { cwd }));
  const names = new Set();
  const roots = [];
  const specs = new Map();
  const areas = [];
  for (const { name, roots: areaRoots = [], specs: basenames, tier } of map) {
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      names.has(name) ||
      !Array.isArray(basenames) ||
      !basenames.length ||
      !Array.isArray(areaRoots) ||
      (tier ? !['full', 'opt-in'].includes(tier) || areaRoots.length : !areaRoots.length)
    ) {
      throw new Error(`invalid or duplicate area ${printable(name)}`);
    }
    names.add(name);
    for (const root of areaRoots) {
      const directory = root.endsWith('/');
      const relative = directory ? root.slice(0, -1) : root;
      if (
        !isRepoPath(relative) ||
        !appPath.test(relative) ||
        (!directory && !appFile.test(root)) ||
        roots.some(
          (existing) =>
            existing === root ||
            covers(existing, relative) ||
            covers(root, existing.replace(/\/$/, '')),
        )
      ) {
        throw new Error(`invalid or overlapping root ${printable(root)}`);
      }
      const stat = lstatSync(path.join(cwd, relative), { throwIfNoEntry: false });
      if (!(directory ? stat?.isDirectory() : stat?.isFile())) {
        throw new Error(`missing root or wrong kind: ${printable(root)}`);
      }
      roots.push(root);
    }
    const files = [];
    for (const basename of basenames) {
      const file = `${RTA_SPEC_DIR}${basename}.spec.js`;
      if (!isRepoPath(basename) || !discovered.has(file) || files.includes(file)) {
        throw new Error(`invalid, missing, or duplicate spec ${printable(file)} in ${name}`);
      }
      const previous = specs.get(file);
      if (
        (previous && tier && previous.tier) ||
        (previous && [previous.tier, tier].includes('opt-in'))
      ) {
        throw new Error(`conflicting tiers for ${printable(file)}`);
      }
      specs.set(file, { tier: tier ?? previous?.tier });
      files.push(file);
    }
    if (!tier) areas.push({ name, roots: areaRoots, specs: files });
  }
  for (const file of discovered) {
    if (!specs.has(file) || !lstatSync(path.join(cwd, file)).isFile()) {
      throw new Error(`unmapped spec or wrong kind: ${printable(file)}`);
    }
  }
  return { specs, areas };
}

export function selectSpecs(cwd, changed, map = undefined) {
  let inventory;
  try {
    inventory = validateMap(cwd, map);
  } catch (error) {
    return full(`invalid area map: ${printable(error.message)}`);
  }
  if (!changed.length) return full('no changed paths to select from');
  const files = [];
  const areas = [];
  const notes = [];
  for (const file of sorted(changed)) {
    if (!isRepoPath(file)) return full(`invalid repository path ${printable(file)}`);
    if (file.startsWith(RTA_SPEC_DIR)) {
      const entry = inventory.specs.get(file);
      if (!entry) return full(`deleted or unmapped spec ${printable(file)}`);
      if (entry.tier === 'opt-in') {
        notes.push(
          `opt-in spec ${printable(file)} keeps its fixture gate; see docs/dev/rta-tests.md`,
        );
      }
      files.push(file);
      continue;
    }
    if (neutralPath.test(file)) continue;
    if (harnessPath.test(file))
      return full(`RTA harness or build input changed: ${printable(file)}`);
    const area =
      appFile.test(file) &&
      inventory.areas.find(({ roots }) => roots.some((root) => covers(root, file)));
    if (!area) return full(`unclassified path ${printable(file)}`);
    areas.push(area.name);
    files.push(...area.specs);
  }
  if (!files.length) {
    return {
      scope: 'none',
      reason: 'no device test needed: every changed path is docs, agent or lint files',
      paths: sorted(changed),
    };
  }
  return { scope: 'subset', specs: sorted(files), areas: sorted(areas), notes };
}

export function describeSelection(selection) {
  if (selection.scope === 'full') return `full: ${selection.reason}`;
  if (selection.scope === 'none') {
    const shown = selection.paths.slice(0, 3).map(printable).join(', ');
    return `none: ${selection.reason} (${selection.paths.length} paths: ${shown}${selection.paths.length > 3 ? ', …' : ''})`;
  }
  return `subset: areas ${selection.areas.join(', ') || '(direct spec changes)'}; specs ${selection.specs.join(
    ', ',
  )}${selection.notes.length ? `; ${selection.notes.join('; ')}` : ''}`;
}

function nulPaths(output) {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
    .decode(output)
    .split('\0')
    .slice(0, -1);
}

const diffPaths = (cwd, ...refs) =>
  nulPaths(
    git(cwd, ['diff', '--name-only', '--no-renames', '-z', ...refs, '--'], { encoding: 'buffer' }),
  );

function commitRef(cwd, ref) {
  return git(cwd, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`]).trim();
}

export function liveChanges(cwd, base = DEFAULT_BASE) {
  let baseCommit;
  try {
    baseCommit = commitRef(cwd, base);
  } catch {
    return full(`cannot resolve base ${printable(base)} to a commit`);
  }
  const label = `${printable(base)} (${baseCommit})`;
  let mergeBases;
  try {
    mergeBases = git(cwd, ['merge-base', '--all', baseCommit, 'HEAD']).trim().split('\n');
  } catch {
    return { base: label, ...full('cannot determine a merge base with HEAD') };
  }
  if (mergeBases.length !== 1 || !FULL_COMMIT_ID.test(mergeBases[0])) {
    return { base: label, ...full('expected exactly one merge base with HEAD') };
  }
  try {
    return {
      base: label,
      paths: sorted([
        ...diffPaths(cwd, mergeBases[0], 'HEAD'),
        ...diffPaths(cwd, '--cached'),
        ...diffPaths(cwd),
        ...nulPaths(
          git(cwd, ['ls-files', '--others', '--exclude-standard', '-z'], { encoding: 'buffer' }),
        ),
      ]),
    };
  } catch {
    return { base: label, ...full('cannot read all changed paths from Git') };
  }
}

export function replayChanges(cwd, id) {
  if (!FULL_COMMIT_ID.test(id)) return full(`expected a full commit ID: ${printable(id)}`);
  let commit;
  try {
    commit = commitRef(cwd, id);
  } catch {
    return full(`commit ${id} is not available locally`);
  }
  if (commit !== id.toLowerCase()) return full(`${id} is not a full commit ID`);
  let parent;
  try {
    parent = commitRef(cwd, `${commit}^1`);
  } catch {
    return full(`commit ${id} has no available first parent`);
  }
  try {
    return { paths: sorted(diffPaths(cwd, parent, commit)) };
  } catch {
    return full(`cannot read first-parent paths for commit ${id}`);
  }
}
