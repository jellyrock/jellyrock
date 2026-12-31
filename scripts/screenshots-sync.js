/**
 * scripts/screenshots-sync.js: make jellyrock/screenshots match docs/screenshots.json, the list
 * of current pictures: `node scripts/screenshots-sync.js <clone> [--dry-run]`.
 *
 * `.github/workflows/publish-pictures.yml` runs it when a merge changes the list. It compares
 * the whole list, not one pull request's part, so a run that failed is repaired by the next one,
 * and reverting a pull request brings its old pictures back. The change goes in through a pull
 * request there, because that repository's main takes nothing else.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SCREENSHOTS_REPO, runGit } from './lib/screenshot-gallery.js';
import {
  PICTURE_BRANCH_PREFIX,
  PICTURE_LIST,
  isListed,
  parseList,
  parseNameStatus,
  publishTitle,
} from './lib/pr-pictures.js';
import { writeManifest } from './lib/gallery-manifest.js';
import { generateIndex } from './screenshots-index.js';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MERGE_TRIES = 6;

/** The files `ref` holds, as a map from path to blob id. */
function filesAt(git, ref) {
  const lines = git('ls-tree', '-r', '-z', ref).split('\0').filter(Boolean);
  return new Map(
    lines.map((line) => {
      const [meta, file] = line.split('\t');
      return [file, meta.split(' ')[2]];
    }),
  );
}

/** The picture branches whose every change is in the list: their pull request has merged. */
function mergedBranches(git, files) {
  const refs = git(
    'for-each-ref',
    '--format=%(refname)',
    `refs/remotes/origin/${PICTURE_BRANCH_PREFIX}`,
  );
  return refs
    .split('\n')
    .filter(Boolean)
    .filter((ref) => {
      const base = filesAt(git, git('merge-base', 'origin/main', ref));
      const mine = [...filesAt(git, ref)].filter(([f, id]) => isListed(f) && base.get(f) !== id);
      return mine.length > 0 && mine.every(([f, id]) => files[f] === id);
    });
}

/** Put the listed version of every picture in the clone, and take out what is not listed. */
function applyList(git, dir, { files, server }) {
  const missing = Object.entries(files).filter(([, id]) => {
    try {
      git('cat-file', '-e', id);
      return false;
    } catch {
      return true;
    }
  });
  if (missing.length) {
    throw new Error(
      `${SCREENSHOTS_REPO} does not have the listed version of: ${missing.map(([f]) => f).join(', ')}`,
    );
  }
  const now = filesAt(git, 'HEAD');
  for (const file of now.keys()) {
    if (isListed(file) && !Object.hasOwn(files, file)) git('rm', '-q', '--', file);
  }
  for (const [file, id] of Object.entries(files)) {
    if (now.get(file) === id) continue;
    git('update-index', '--add', '--cacheinfo', `100644,${id},${file}`);
    git('checkout-index', '-f', '--', file);
  }
  writeManifest(dir, server);
  generateIndex(dir);
  git('add', '-A');
}

const gh = (...args) =>
  execFileSync('gh', [...args, '-R', SCREENSHOTS_REPO], { encoding: 'utf8' }).trim();

/** Merge the pull request, trying again while GitHub works out whether it can. */
async function merge(url) {
  for (let i = 1; ; i++) {
    try {
      gh('pr', 'merge', url, '--squash', '--delete-branch');
      return;
    } catch (e) {
      if (i === MERGE_TRIES) throw e;
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}

async function main() {
  const dir = process.argv[2];
  const dryRun = process.argv.includes('--dry-run');
  if (!dir || dir.startsWith('--'))
    throw new Error('Usage: screenshots-sync.js <clone> [--dry-run]');
  const git = (...args) => runGit(['-C', dir, ...args]);
  const list = parseList(fs.readFileSync(path.join(repoRoot, PICTURE_LIST), 'utf8'));

  git('checkout', '-q', '--detach', 'origin/main');
  applyList(git, dir, list);
  const changed = git('status', '--porcelain').split('\n').filter(Boolean);
  if (!changed.length) {
    console.log(`${SCREENSHOTS_REPO} already matches ${PICTURE_LIST}`);
    return;
  }
  console.log(changed.join('\n'));
  if (dryRun) return;

  const from = runGit(['-C', repoRoot, 'log', '-1', '--format=%s', '--', PICTURE_LIST]);
  const sha = runGit(['-C', repoRoot, 'log', '-1', '--format=%H', '--', PICTURE_LIST]);
  const changes = git('diff', '--cached', '--name-status', '--no-renames', '-z', 'HEAD');
  // Named in full: a bare #N would link to this other repository's pull request.
  const pull = from.match(/\(#(\d+)\)$/)?.[1];
  const title =
    publishTitle(parseNameStatus(changes)) + (pull ? ` (jellyrock/jellyrock#${pull})` : '');
  const branches = mergedBranches(git, list.files);
  // The merged pictures' own commits are parents, so this pull request keeps them, and the
  // images in the app's pull request, once their branch is deleted.
  const parents = ['origin/main', ...branches].flatMap((ref) => ['-p', git('rev-parse', ref)]);
  const commit = git('commit-tree', git('write-tree'), ...parents, '-m', title);
  const branch = `sync/${sha.slice(0, 12)}`;
  git('push', '--force', 'origin', `${commit}:refs/heads/${branch}`);
  const url = gh(
    ...['pr', 'create', '--base', 'main', '--head', branch, '--title', title],
    ...['--body', `From "${from.replace(/ \(#\d+\)$/, '')}", jellyrock/jellyrock@${sha}.`],
  );
  await merge(url);
  console.log(`Published: ${url}`);
  for (const ref of branches) {
    git('push', 'origin', '--delete', ref.replace('refs/remotes/origin/', ''));
  }
}

main().catch((e) => {
  console.error(e.stderr ? `${e.message}\n${e.stderr}` : e.message);
  process.exit(1);
});
