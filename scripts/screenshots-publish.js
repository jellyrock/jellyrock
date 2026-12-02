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
  const galleryLocale = 'en_US';
  const bodyFor = (headSha) =>
    publishBody({ repo: SCREENSHOTS_REPO, baseSha, headSha, sourceRef, changes, galleryLocale });

  if (dryRun) {
    console.log(bodyFor('HEAD'));
    return;
  }

  const now = new Date().toISOString();
  const stamp = `${now.slice(0, 10)}-${now.slice(11, 13)}${now.slice(14, 16)}`;
  const refresh = `refresh/${stamp}`;
  const summary = bodyFor('HEAD').split('\n')[0];
  git('switch', '-c', refresh);
  git('add', '-A');
  git('commit', '-m', 'Refresh screenshots', '-m', summary);
  git('push', '-u', 'origin', refresh);
  const headSha = git('rev-parse', 'HEAD');

  const bodyFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'screenshots-pr-')), 'body.md');
  fs.writeFileSync(bodyFile, bodyFor(headSha));
  const url = execFileSync(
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
      `Refresh screenshots (${now.slice(0, 10)})`,
      '--body-file',
      bodyFile,
    ],
    { encoding: 'utf8' },
  ).trim();
  git('switch', 'main');
  console.log(url);
  console.log('Review the before and after images in the PR, then merge it');
}

main();
