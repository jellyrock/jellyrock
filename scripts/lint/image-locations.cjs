// Fails when a tracked image sits outside the folders meant for images.
//
// Why this exists: screenshots live in jellyrock/screenshots, not here. Before they
// moved, captured images piled up in this repo's history and made every clone larger.
// This check keeps images from landing outside the folders below again. A new folder is
// added to ALLOWED_IMAGE_DIRS on purpose, with its reason beside it.
//
// Usage: node scripts/lint/image-locations.cjs
// Exit codes: 0 when every tracked image is in an allowed folder, 1 otherwise.

'use strict';

const { execFileSync } = require('child_process');

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|psd|bmp|ico|avif)$/i;

const ALLOWED_IMAGE_DIRS = [
  'images/', // The app's own images, packaged into the channel.
  'resources/', // The store and branding assets.
  'docs/dev/images/', // Diagrams for the contributor guides.
];

// The paths that are images and don't start with an allowed folder.
function misplacedImages(paths) {
  return paths.filter(
    (p) => IMAGE_EXT.test(p) && !ALLOWED_IMAGE_DIRS.some((dir) => p.startsWith(dir)),
  );
}

function main() {
  const tracked = execFileSync('git', ['ls-files', '-z'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\0')
    .filter(Boolean);
  const bad = misplacedImages(tracked);
  if (bad.length === 0) {
    console.log('OK: every tracked image is in an allowed folder.');
    return;
  }
  console.error(`Images outside their folders (${bad.length}):`);
  for (const p of bad) console.error(`  ${p}`);
  console.error(
    'Screenshots belong in jellyrock/screenshots (npm run screenshots:capture). Anything else needs a folder added to ALLOWED_IMAGE_DIRS in scripts/lint/image-locations.cjs, with its reason.',
  );
  process.exit(1);
}

if (require.main === module) main();

module.exports = { misplacedImages, ALLOWED_IMAGE_DIRS };
