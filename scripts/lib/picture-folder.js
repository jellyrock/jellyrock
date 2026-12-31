/**
 * The folder a branch's pictures are taken into: a git worktree of the screenshots clone, one
 * per branch, so two branches' pictures never mix and the clone stays clean on main. It is kept
 * until the pull request merges, so a picture can be taken again on its own.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PICTURE_BRANCH_PREFIX, pictureSlug } from './pr-pictures.js';
import { resolveScreenshotsDir, runGit } from './screenshot-gallery.js';

export function picturesRoot(env = process.env) {
  const stateHome = env.XDG_STATE_HOME || path.join(env.HOME, '.local', 'state');
  return path.join(stateHome, 'jellyrock', 'pictures');
}

/** The checkout's branch. Pictures belong to a branch, so a detached checkout throws. */
export function currentBranch(repoRoot) {
  const branch = runGit(['-C', repoRoot, 'rev-parse', '--abbrev-ref', 'HEAD']);
  if (branch === 'HEAD' || branch === 'main') {
    throw new Error('Pictures belong to a pull request: switch to its branch first.');
  }
  return branch;
}

export function pictureFolder(branch) {
  return path.join(picturesRoot(), pictureSlug(branch));
}

const isClean = (dir) => !runGit(['-C', dir, 'status', '--porcelain']);

/** Remove the folders whose pictures have merged: clean, with no branch left on GitHub. */
function dropMerged(clone, keep, remoteHas) {
  const root = picturesRoot();
  if (!fs.existsSync(root)) return;
  for (const slug of fs.readdirSync(root)) {
    const dir = path.join(root, slug);
    if (dir === keep || remoteHas(slug)) continue;
    try {
      // git itself refuses one that holds pictures not yet published.
      runGit(['-C', clone, 'worktree', 'remove', dir]);
    } catch {
      // It stays, for its own branch to publish.
    }
  }
}

/**
 * Make the branch's folder ready and return it. A new one starts from the pictures the pull
 * request already has, or else from the live gallery; one with no pictures of its own is brought
 * up to date.
 */
export function preparePictureFolder(branch) {
  const clone = resolveScreenshotsDir();
  const dir = pictureFolder(branch);
  runGit(['-C', clone, 'fetch', '--prune', 'origin']);
  runGit(['-C', clone, 'worktree', 'prune']);
  const remoteHas = (slug) =>
    !!runGit(['-C', clone, 'branch', '-r', '--list', `origin/${PICTURE_BRANCH_PREFIX}${slug}`]);
  dropMerged(clone, dir, remoteHas);
  const slug = pictureSlug(branch);
  const start = remoteHas(slug) ? `origin/${PICTURE_BRANCH_PREFIX}${slug}` : 'origin/main';
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    runGit(['-C', clone, 'worktree', 'add', '--detach', dir, start]);
  } else if (isClean(dir)) {
    runGit(['-C', dir, 'checkout', '--detach', start]);
  }
  return dir;
}

/** What each picture was taken from, kept in the folder's git directory, never committed. */
const recordFile = (dir) =>
  path.resolve(dir, runGit(['-C', dir, 'rev-parse', '--git-path', 'jellyrock-captured.json']));

export function readCaptured(dir) {
  try {
    return JSON.parse(fs.readFileSync(recordFile(dir), 'utf8'));
  } catch {
    return { files: {} };
  }
}

/** Record that `files` were taken from the app at commit `source`, on `server`. */
export function recordCaptured(dir, { files, source, server }) {
  const record = readCaptured(dir);
  for (const file of files) record.files[file] = source;
  if (server) record.server = server;
  fs.writeFileSync(recordFile(dir), `${JSON.stringify(record, null, 2)}\n`);
}
