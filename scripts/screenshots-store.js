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
 * The Roku Developer Portal wants PNG. The PNGs come from the device frames the capture
 * keeps in out/store-frames/ (gitignored), not from the gallery's lossy WebP, so the store
 * listing never takes the gallery's lossy step. They land in out/store/<lang>/, ready to
 * upload. A store screen with no kept frame fails the run: run `npm run screenshots:capture`
 * on this machine first. Adding a store language = add it to storeLanguages and re-capture.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { RTA_CONFIG } from '../tests/rta/config.js';
import { SCREENS } from '../tests/rta/screens.js';
import { STORE_FRAME_EXTS, storeFrameDir, storeBundle } from './lib/screenshot-gallery.js';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(repoRoot, 'out', 'store');

// The frozen Roku-store screen set (<= 6). Only these ship, even though the locale
// folders also hold website-gallery-only screens. Names only.
const storeScreens = SCREENS.filter((s) => s.capture?.eligible && s.capture?.store).map(
  (s) => s.name,
);

// Guard: a store language must also be in the capture matrix, else it's never
// generated and the bundle would silently omit it.
const notCaptured = RTA_CONFIG.storeLanguages.filter((l) => !RTA_CONFIG.languages.includes(l));
if (notCaptured.length) {
  console.error(
    `storeLanguages not in RTA_CONFIG.languages (won't be captured): ${notCaptured.join(', ')}`,
  );
  process.exit(1);
}

const frameFor = (lang, name) => {
  for (const ext of STORE_FRAME_EXTS) {
    const p = path.join(storeFrameDir(repoRoot), lang, `${name}.${ext}`);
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
for (const { lang, name, src } of jobs) {
  const to = path.join(outDir, lang);
  fs.mkdirSync(to, { recursive: true });
  await sharp(src)
    .png()
    .toFile(path.join(to, `${name}.png`));
  counts.set(lang, (counts.get(lang) ?? 0) + 1);
}
for (const [lang, n] of counts) console.log(`  ${lang}: ${n} screens`);

console.log(`\nBundled ${jobs.length} screenshots -> ${path.relative(repoRoot, outDir)}/`);
if (missing.length) {
  console.error(`\nMissing store frames:\n  ${missing.join('\n  ')}`);
  console.error(
    '\nThe store set is incomplete. Run `npm run screenshots:capture` on this machine first ' +
      '(frames are kept only by a capture here).',
  );
  process.exit(1);
}
