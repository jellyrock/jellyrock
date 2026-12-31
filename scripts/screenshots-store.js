/**
 * scripts/screenshots-store.js: gather the store-listing screenshots.
 *
 * Two curated axes, both bounded by what the Roku store listing accepts:
 *  - storeLanguages: the locale subset that ships (a subset of the full capture
 *    matrix, which is planned to grow to every locale for the font blast-radius
 *    analysis).
 *  - store-flagged SCREENS: the screen subset that ships. The store caps a listing
 *    at 6 screenshots, so only screens marked `capture.store` in tests/rta/screens.js
 *    are bundled. The locale folders also hold website-gallery-only screens, which
 *    must not end up in the store upload.
 *
 * The store takes 1920x1080 JPEG or PNG, so each device frame the capture keeps in the
 * screenshots clone's store/<locale>/ folder is copied byte for byte, never re-encoded: the
 * Roku's own JPEG is the best copy there is, and a re-encode would add artifacts. The frames are
 * not the gallery's lossy WebP either. Only published frames ship: the run fast-forwards a clean
 * clone to origin/main, and refuses frames that are not merged yet. The frames land in
 * out/store/<lang>/, ready to upload. A store screen with no frame fails the run.
 * Adding a store language = add it to storeLanguages, capture and publish.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RTA_CONFIG } from '../tests/rta/config.js';
import { SCREENS } from '../tests/rta/screens.js';
import {
  STORE_FRAME_EXTS,
  resolveScreenshotsDir,
  runGit,
  storeFrameDir,
  storeBundle,
  storeScreenNames,
  storeSourceAction,
} from './lib/screenshot-gallery.js';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(repoRoot, 'out', 'store');

// The frozen Roku-store screen set (<= 6). Only these ship, even though the locale
// folders also hold website-gallery-only screens. Names only.
const storeScreens = storeScreenNames(SCREENS);

// Guard: a store language must also be in the capture matrix, else it's never
// generated and the bundle would silently omit it.
const notCaptured = RTA_CONFIG.storeLanguages.filter((l) => !RTA_CONFIG.languages.includes(l));
if (notCaptured.length) {
  console.error(
    `storeLanguages not in RTA_CONFIG.languages (won't be captured): ${notCaptured.join(', ')}`,
  );
  process.exit(1);
}

let shotsDir;
try {
  shotsDir = resolveScreenshotsDir();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
const git = (...args) => runGit(['-C', shotsDir, ...args]);
const status = (...paths) =>
  git('status', '--porcelain', '--untracked-files=all', '--', ...paths)
    .split('\n')
    .filter(Boolean);
git('fetch', 'origin');
const source = storeSourceAction({
  dir: shotsDir,
  branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
  frameChanges: status('store').length,
  dirty: status().length > 0,
  behind: Number(git('rev-list', '--count', 'HEAD..origin/main')),
  ahead: Number(git('rev-list', '--count', 'origin/main..HEAD')),
});
if (source.action === 'refuse') {
  console.error(source.reason);
  process.exit(1);
}
if (source.action === 'fast-forward') git('merge', '--ff-only', 'origin/main');
console.log(`Store frames from ${shotsDir} at ${git('rev-parse', '--short', 'HEAD')}`);

const frameFor = (lang, name) => {
  for (const ext of STORE_FRAME_EXTS) {
    const p = path.join(storeFrameDir(shotsDir), lang, `${name}.${ext}`);
    if (fs.existsSync(p)) return p;
  }
  return null;
};
const { jobs, missing } = storeBundle({
  storeScreens,
  languages: RTA_CONFIG.storeLanguages,
  frameFor,
});

fs.rmSync(outDir, { recursive: true, force: true });
const counts = new Map();
for (const { lang, src } of jobs) {
  const to = path.join(outDir, lang);
  fs.mkdirSync(to, { recursive: true });
  fs.copyFileSync(src, path.join(to, path.basename(src)));
  counts.set(lang, (counts.get(lang) ?? 0) + 1);
}
for (const [lang, n] of counts) console.log(`  ${lang}: ${n} screens`);

console.log(`\nBundled ${jobs.length} screenshots -> ${path.relative(repoRoot, outDir)}/`);
if (missing.length) {
  console.error(`\nMissing store frames:\n  ${missing.join('\n  ')}`);
  console.error(
    '\nThe store set is incomplete. Run `npm run screenshots:capture` ' +
      'on a branch, then `npm run screenshots:pr -- publish`, merge its PR, and run this again.',
  );
  process.exit(1);
}
