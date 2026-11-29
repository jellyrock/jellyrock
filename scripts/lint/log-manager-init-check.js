// Keep log manager initialization at the start of JRScene.init().
// Rooibos supplies its own manager, so its suites do not check where the app starts it.
// See docs/architecture/logging.md for the platform constraint.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const SCENE_REL = 'components/JRScene.bs';

function stripComments(src) {
  return src
    .split('\n')
    .map((line) => (/^\s*'/.test(line) ? '' : line))
    .join('\n');
}

/**
 * @param {{ files: Map<string,string>, scene: string }} input
 *   files: every scanned .bs file, keyed by repo-relative path.
 * @returns {string[]} problems
 */
export function check({ files, scene }) {
  const problems = [];

  const callers = [];
  for (const [rel, src] of files) {
    if (/\blog\.initializeLogManager\s*\(/.test(stripComments(src))) callers.push(rel);
  }
  const extra = callers.filter((c) => c !== SCENE_REL);
  if (!callers.includes(SCENE_REL)) {
    problems.push(
      `${SCENE_REL}: no \`log.initializeLogManager\` call. The app has no log manager.`,
    );
  }
  for (const rel of extra) {
    problems.push(
      `${rel}: a second \`log.initializeLogManager\` call. ${SCENE_REL} owns it and is already ` +
        'the earliest point the manager can exist; a duplicate is at best a wasted log_Log + ' +
        'Timer allocation, at worst an earlier call that silently wins with a different level.',
    );
  }

  const sceneSrc = stripComments(scene);
  const initIdx = sceneSrc.search(/^[ \t]*sub[ \t]+init[ \t]*\([ \t]*\)/m);
  if (initIdx < 0) {
    problems.push(`${SCENE_REL}: no \`sub init()\` — the manager has nowhere to be initialized.`);
  } else {
    const body = sceneSrc.slice(initIdx).split('\n').slice(1);
    const firstStmt = body.find((l) => l.trim() !== '' && !/^\s*#(if|else|end if)/.test(l));
    if (firstStmt !== undefined && !/log\.initializeLogManager\s*\(/.test(firstStmt)) {
      problems.push(
        `${SCENE_REL}: \`log.initializeLogManager\` is not the first statement in init(). Found ` +
          `\`${firstStmt.trim()}\` first. Calls to a Logger before the manager exists are dropped.`,
      );
    }
  }

  return problems;
}

function collectBsFiles(rootDir, relDir, out) {
  for (const entry of readdirSync(path.join(rootDir, relDir))) {
    const rel = path.join(relDir, entry);
    const abs = path.join(rootDir, rel);
    if (statSync(abs).isDirectory()) {
      if (entry === 'roku_modules') continue;
      collectBsFiles(rootDir, rel, out);
    } else if (entry.endsWith('.bs')) {
      out.set(rel.split(path.sep).join('/'), readFileSync(abs, 'utf8'));
    }
  }
}

function main() {
  const argv = process.argv.slice(2);
  const rootIdx = argv.indexOf('--root');
  const rootDir = rootIdx >= 0 ? argv[rootIdx + 1] : '.';

  const files = new Map();
  let scene;
  try {
    for (const dir of ['components', 'source']) collectBsFiles(rootDir, dir, files);
    scene = readFileSync(path.join(rootDir, SCENE_REL), 'utf8');
  } catch (err) {
    console.error(`log-manager-init: ${err.message}`);
    process.exit(2);
  }

  const problems = check({ files, scene });
  if (problems.length === 0) {
    console.log('log-manager-init: single init site, first in JRScene.init ✓');
    return;
  }
  console.error('log-manager-init: the roku-log initialization contract is broken:');
  for (const p of problems) console.error(`  - ${p}`);
  console.error('\nSee docs/architecture/logging.md.');
  process.exit(1);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) main();
