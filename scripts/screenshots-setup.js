/**
 * scripts/screenshots-setup.js: set up the clone of jellyrock/screenshots that each branch's
 * picture folder comes from, once per machine: `npm run screenshots:setup`. The clone's folder is kept in
 * the per-user git setting `jellyrock.screenshotsDir`, so every checkout and worktree finds
 * the same one. The clone is not a submodule.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  SCREENSHOTS_CONFIG_KEY,
  SCREENSHOTS_REPO,
  defaultScreenshotsDir,
  isScreenshotsRemote,
  resolveScreenshotsDir,
  runGit,
  setupAction,
} from './lib/screenshot-gallery.js';

function folderState(dir) {
  if (!fs.existsSync(dir)) return 'missing';
  try {
    return isScreenshotsRemote(runGit(['-C', dir, 'remote', 'get-url', 'origin']))
      ? 'clone'
      : 'other';
  } catch {
    return 'other';
  }
}

function main() {
  let existing;
  try {
    existing = resolveScreenshotsDir();
  } catch {
    existing = null;
  }
  const dir = existing ?? defaultScreenshotsDir();
  const action = setupAction({
    keySet: existing !== null,
    folder: existing !== null ? 'clone' : folderState(dir),
  });

  if (action === 'already') {
    console.log(`Screenshots clone already set up: ${dir}`);
    return;
  }
  if (action === 'blocked') {
    console.error(
      `${dir} exists and is not a clone of ${SCREENSHOTS_REPO}. Move it away, then run this again.`,
    );
    process.exit(1);
  }
  if (action === 'clone') {
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    runGit(['clone', '--filter=blob:none', `https://github.com/${SCREENSHOTS_REPO}.git`, dir]);
  }
  runGit(['config', '--global', SCREENSHOTS_CONFIG_KEY, dir]);
  console.log(`Screenshots clone: ${dir}`);
  console.log('npm run screenshots:capture now works from any checkout.');
}

main();
