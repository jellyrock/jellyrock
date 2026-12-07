/**
 * scripts/screenshots-publish.js: publish the captured screenshots as a pull request on
 * jellyrock/screenshots: `npm run screenshots:publish`. GitHub's diff does not show WebP, so
 * the PR body carries a before and after image for each changed file.
 *
 *   npm run screenshots:publish -- --dry-run   # print the PR body; change nothing
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  SCREENSHOTS_REPO,
  galleryLocaleFrom,
  openRefreshPr,
  publishRecovery,
  parsePorcelain,
  publishBody,
  resolveScreenshotsDir,
  runGit,
} from './lib/screenshot-gallery.js';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dryRun = process.argv.includes('--dry-run');

function fail(message) {
  console.error(message);
  process.exit(1);
}

function main() {
  let dir;
  try {
    dir = resolveScreenshotsDir();
  } catch (e) {
    fail(e.message);
  }
  const git = (...args) => runGit(['-C', dir, ...args]);
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  if (branch !== 'main') fail(`${dir} is on branch ${branch}, not main. Switch it back to main.`);

  // Not trimmed: the first status line starts with a space when the file is modified.
  const status = execFileSync(
    'git',
    ['-C', dir, 'status', '--porcelain=v1', '-z', '--untracked-files=all'],
    { encoding: 'utf8' },
  );
  const changes = parsePorcelain(status);
  const total = changes.added.length + changes.modified.length + changes.deleted.length;
  if (!total) {
    console.log('Nothing to publish');
    return;
  }

  git('fetch', 'origin');
  const behind = Number(git('rev-list', '--count', 'HEAD..origin/main'));
  if (behind > 0) {
    fail(
      `${dir} is ${behind} commit(s) behind origin/main. Run: git -C ${dir} pull --ff-only, then capture again.`,
    );
  }

  const baseSha = git('rev-parse', 'HEAD');
  const dirty = runGit(['-C', repoRoot, 'status', '--porcelain']) ? '-dirty' : '';
  const sourceRef = `${runGit(['-C', repoRoot, 'rev-parse', '--short', 'HEAD'])}${dirty}`;
  const manifest = path.join(dir, 'screenshots.json');
  const galleryLocale = fs.existsSync(manifest)
    ? galleryLocaleFrom(fs.readFileSync(manifest, 'utf8'))
    : null;
  if (!galleryLocale) {
    fail(
      `${manifest} is missing or has no galleryLocale. Run: node scripts/capture-screenshots.js --regen`,
    );
  }
  const bodyFor = (headSha) =>
    publishBody({ repo: SCREENSHOTS_REPO, baseSha, headSha, sourceRef, changes, galleryLocale });

  const existing = openRefreshPr(
    JSON.parse(
      execFileSync(
        'gh',
        [
          'pr',
          'list',
          '-R',
          SCREENSHOTS_REPO,
          '--state',
          'open',
          '--json',
          'number,headRefName,url',
        ],
        { encoding: 'utf8' },
      ),
    ),
  );

  if (dryRun) {
    console.log(
      existing
        ? `Would update PR #${existing.number} (${existing.headRefName}): ${existing.url}`
        : 'Would open a new refresh PR',
    );
    console.log(bodyFor('HEAD'));
    return;
  }

  const now = new Date().toISOString();
  const stamp = `${now.slice(0, 10)}-${now.slice(11, 13)}${now.slice(14, 16)}`;
  const refresh = existing ? existing.headRefName : `refresh/${stamp}`;
  const title = `Refresh screenshots (${now.slice(0, 10)})`;
  const summary = bodyFor('HEAD').split('\n')[0];
  const bodyFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'screenshots-pr-')), 'body.md');
  let pushed = false;
  let committed = false;
  if (existing) {
    git('fetch', 'origin', refresh);
    // The capture is uncommitted on main. Stash it by tag, switch to the remote branch, and make
    // the branch's files equal the capture: a plain switch would keep the branch's stale files
    // the capture left equal to main, and a merge would conflict on every image both changed.
    const tag = `screenshots-publish-${process.pid}-${Date.now()}`;
    git('stash', 'push', '-u', '-m', tag);
    const entry = git('stash', 'list', '--format=%H %gs')
      .split('\n')
      .find((l) => l.endsWith(tag));
    if (!entry) fail(`Could not find the stash entry ${tag}. Run: git -C ${dir} stash list`);
    const sha = entry.split(' ')[0];
    try {
      git('switch', '-C', refresh, `origin/${refresh}`);
      // The stash commit holds the capture's tracked state, its third parent the new files.
      git('read-tree', '-u', '--reset', sha);
      let untracked = null;
      try {
        untracked = git('rev-parse', '--verify', '--quiet', `${sha}^3`);
      } catch {
        // no untracked files in the capture
      }
      if (untracked && git('ls-tree', '-r', '--name-only', untracked))
        git('checkout', untracked, '--', '.');
    } catch (e) {
      console.error(e.message);
      fail(
        `The capture is in stash entry ${sha} (${tag}) in ${dir}. Run: git -C ${dir} switch main, then look at it with: git -C ${dir} stash show -p --include-untracked ${sha}`,
      );
    }
    const now2 = git('stash', 'list', '--format=%H %gd')
      .split('\n')
      .find((l) => l.startsWith(sha));
    if (now2) git('stash', 'drop', now2.split(' ')[1]);
  } else {
    git('switch', '-c', refresh);
  }
  try {
    git('add', '-A');
    git('commit', '-m', 'Refresh screenshots', '-m', summary);
    committed = true;
    fs.writeFileSync(bodyFile, bodyFor(git('rev-parse', 'HEAD')));
    git('push', '-u', 'origin', refresh);
    pushed = true;
    let url;
    if (existing) {
      execFileSync(
        'gh',
        ['pr', 'edit', String(existing.number), '-R', SCREENSHOTS_REPO, '--body-file', bodyFile],
        { encoding: 'utf8' },
      );
      url = existing.url;
    } else {
      url = execFileSync(
        'gh',
        [
          'pr',
          'create',
          '-R',
          SCREENSHOTS_REPO,
          '--base',
          'main',
          '--head',
          refresh,
          '--title',
          title,
          '--body-file',
          bodyFile,
        ],
        { encoding: 'utf8' },
      ).trim();
    }
    git('switch', 'main');
    console.log(url);
    console.log(
      existing
        ? `Updated PR #${existing.number}. Review the before and after images in it, then merge it`
        : 'Review the before and after images in the PR, then merge it',
    );
  } catch (e) {
    console.error(e.message);
    if (committed) {
      fail(
        publishRecovery({
          dir,
          branch: refresh,
          pushed,
          bodyFile,
          title,
          prNumber: existing?.number,
        }),
      );
    }
    fail(`Nothing was committed. Run: git -C ${dir} switch main, then try again.`);
  }
}

main();
