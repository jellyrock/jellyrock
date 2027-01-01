// Auto-generates per-resolution PNG triples (FHD + HD) from SVG sources for
// JellyRock's in-app icons. Pairs with the manifest `uri_resolution_autosub`
// declaration so a Poster URI like `pkg:/images/icons/play_$$RES$$.png` is
// rewritten by Roku at load time to the correct per-device asset.
//
// Why this exists: at `ui_resolutions=hd,fhd`, the Roku OS auto-downsamples
// FHD-only assets to 720p / 480p, which is lossy on small bitmap glyphs
// (spinner, IconButton icons, OSD playback controls). Shipping native HD
// assets via Roku's blessed `uri_resolution_autosub` mechanism eliminates
// the OS downsample step on HD displays. See docs/architecture/build-and-tooling.md
// and issue #419.
//
// What it does:
//   - Walks `resources/icons/*.svg` (committed source-of-truth).
//   - For each SVG: renders it large, trims Material's design-grid padding,
//     resizes the bare glyph to the per-icon target glyph size (preserving
//     aspect ratio), then center-pads with transparent border to canvas size.
//   - Default output dir is `images/icons/`. Per-icon overrides
//     (canvas size, glyph size, output directory) live in
//     `resources/icons/icons.json`.
//   - Also processes `resources/placeholders/placeholders.json` (optional):
//     each entry maps a placeholder name to a source SVG (typically reused
//     from `resources/icons/`) plus placeholder-specific canvas/glyph sizes
//     and output dir. Same render path, larger canvas, different output
//     directory. The themed card backdrop and glyph tint are runtime
//     SceneGraph concerns (see JRPlaceholder component); placeholder PNGs
//     are still transparent-canvas white-fill glyphs, identical contract to
//     icons.
//   - Also renders `resources/9patch/*.svg`, the borders and rounded panels, into
//     `images/9patch/<name>_fhd.9.png` and `<name>_hd.9.png`. Each SVG is drawn
//     at its 1080p size, and the script adds the 9-patch stretch marks.
//
//   Two distinct sizes per icon:
//     - canvasSize (sizeFhd): the full PNG dimensions; matches the Poster's
//       `width`/`height` declared in component XML. Default 96px.
//     - glyphSize: how big the visible glyph is INSIDE that canvas. Default
//       54px (matches the dense JellyRock UI-glyph cluster like info / error /
//       liveTV / tv). The remaining canvas pixels are transparent padding.
//
//   Detection order for each (override > existing-PNG measurement > default):
//     canvasSize:
//       1. `sizeFhd` from icons.json
//       2. Width of an existing `<name>_fhd.png` in the output dir
//       3. Width of an existing pre-migration `<name>.png` in the output dir
//       4. Default 96
//     glyphSize:
//       1. `glyphSize` from icons.json
//       2. max(width, height) of the trimmed bbox of an existing
//          `<name>_fhd.png` (preserves established density across rebuilds)
//       3. max(width, height) of the trimmed bbox of a pre-migration `<name>.png`
//          (preserves established density during the migration window)
//       4. Default 54
//
// Run modes:
//   node scripts/generate/icons-build.js           write (default)
//   node scripts/generate/icons-build.js --check   fail on drift
//   node scripts/generate/icons-build.js --force   rewrite every PNG
//
// npm scripts:
//   icons:build        regenerate (write mode)
//   icons:check        drift check (pre-push hook + the test-scripts workflow,
//                        via icons-build.test.js's repo drift gate)
//
// --force exists because write mode leaves a pixel-identical PNG alone, which is
// what stops a rebuild on one machine churning every committed asset for the next
// contributor. The cost of that is the committed bytes freeze at whatever encoder
// wrote them, so a future sharp that compresses better would never be adopted.
// --force is the opt-in way to take it, and it must stay opt-in, because
// an unconditional rewrite is exactly the churn the pixel compare exists to stop.
//
// Pre-push hook integration: when `resources/icons/*.svg`, `resources/9patch/*.svg`,
// `resources/icons/icons.json`, `resources/placeholders/placeholders.json`,
// this script or `scripts/lib/png-compare.js` changes, the hook runs the
// regen step in auto-fix mode. Drift never lands.

import { readdirSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { matchesRenderedOutput } from '../lib/png-compare.js';

// ────────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const positional = args.filter((a) => !a.startsWith('--'));
const ROOT_DIR = positional[0] || '.';
const CHECK_MODE = args.includes('--check');
// Rewrite every output even when it already matches, to re-encode with the
// current sharp. Ignored in --check mode, which never writes.
const REWRITE_ALL = args.includes('--force') && !CHECK_MODE;

const SVG_DIR = join(ROOT_DIR, 'resources/icons');
const DEFAULT_OUTPUT_DIR = 'images/icons';
const ICONS_JSON_PATH = join(SVG_DIR, 'icons.json');
const NINE_PATCH_SVG_DIR = join(ROOT_DIR, 'resources/9patch');
const NINE_PATCH_OUTPUT_DIR = join(ROOT_DIR, 'images/9patch');
const PLACEHOLDERS_JSON_PATH = join(ROOT_DIR, 'resources/placeholders/placeholders.json');

const HD_SCALE = 2 / 3;
// An SVG with a width of 24 renders 24 pixels wide at this density.
const SVG_NATIVE_DENSITY = 72;
// How many middle pixels of a 9-patch stretch. Even, so the corners on both sides match.
const NINE_PATCH_STRETCH = 4;
const DEFAULT_CANVAS_SIZE = 96;
const DEFAULT_GLYPH_SIZE = 54;

// Render Material at high density so the trim bbox is fine-grained, then
// downsample. Higher = sharper glyph silhouette + slightly slower build.
const RENDER_DENSITY_PX = 256;

// Sharp render config. Locked so a given SVG renders to the same IMAGE every
// time, not to the same bytes: sharp's prebuilt binary bundles its own libvips
// (and zlib), so the PNG encoder's output varies with the sharp build even at a
// pinned version. Drift detection therefore compares decoded PIXELS, never raw
// bytes. See scripts/lib/png-compare.js for what that cost the repo when it
// did compare bytes.
const PNG_OPTIONS = {
  compressionLevel: 9,
  palette: false,
  effort: 10,
  progressive: false,
};
const TRIM_OPTIONS = {
  background: { r: 0, g: 0, b: 0, alpha: 0 },
  threshold: 1,
};
const TRANSPARENT_BACKGROUND = { r: 0, g: 0, b: 0, alpha: 0 };

// ────────────────────────────────────────────────────────────────────

function loadOverrides() {
  if (!existsSync(ICONS_JSON_PATH)) return {};
  return JSON.parse(readFileSync(ICONS_JSON_PATH, 'utf8'));
}

function loadPlaceholders() {
  if (!existsSync(PLACEHOLDERS_JSON_PATH)) return {};
  return JSON.parse(readFileSync(PLACEHOLDERS_JSON_PATH, 'utf8'));
}

async function readPngWidth(pngPath) {
  // Graceful: corrupted / mid-write / placeholder PNGs return null so the
  // caller falls through to the next detection strategy.
  try {
    const meta = await sharp(pngPath).metadata();
    return meta.width || null;
  } catch {
    return null;
  }
}

async function readPngGlyphMaxDim(pngPath) {
  // Returns max(trimmed_width, trimmed_height) of the visible content. Used to
  // auto-detect glyphSize from an existing PNG so a rebuild preserves the
  // established density.
  try {
    const trimmed = await sharp(pngPath).trim(TRIM_OPTIONS).toBuffer({ resolveWithObject: true });
    return Math.max(trimmed.info.width, trimmed.info.height) || null;
  } catch {
    return null;
  }
}

async function detectCanvasSize(outputDir, name) {
  const fhdPath = join(outputDir, `${name}_fhd.png`);
  if (existsSync(fhdPath)) {
    const w = await readPngWidth(fhdPath);
    if (w) return w;
  }
  const legacyPath = join(outputDir, `${name}.png`);
  if (existsSync(legacyPath)) {
    const w = await readPngWidth(legacyPath);
    if (w) return w;
  }
  return null;
}

async function detectGlyphSize(outputDir, name) {
  const fhdPath = join(outputDir, `${name}_fhd.png`);
  if (existsSync(fhdPath)) {
    const g = await readPngGlyphMaxDim(fhdPath);
    if (g) return g;
  }
  const legacyPath = join(outputDir, `${name}.png`);
  if (existsSync(legacyPath)) {
    const g = await readPngGlyphMaxDim(legacyPath);
    if (g) return g;
  }
  return null;
}

async function renderPng(svgBuffer, canvasSize, glyphSize) {
  // Pipeline: render large, trim Material's design-grid padding, resize the
  // bare glyph to fit inside [glyphSize, glyphSize] preserving aspect ratio,
  // then center-pad with transparent border to reach canvasSize.
  //
  // The trim step is the piece that matters: it eliminates the padding baked
  // into Material Symbols' viewBox (about 25%, noted 2026-05-08) so each
  // icon's visible glyph dominates its target square at the per-icon density.
  const rendered = await sharp(svgBuffer, { density: RENDER_DENSITY_PX })
    .resize(RENDER_DENSITY_PX, RENDER_DENSITY_PX, { fit: 'inside' })
    .toBuffer();

  const trimmed = await sharp(rendered).trim(TRIM_OPTIONS).toBuffer();

  const fitted = await sharp(trimmed)
    .resize(glyphSize, glyphSize, {
      fit: 'inside',
      kernel: 'lanczos3',
    })
    .toBuffer();

  // Pad (don't resize) the fitted glyph to canvas size with a transparent
  // border centered. We use extend() rather than resize(...,fit:'contain')
  // because fit:'contain' would upscale the glyph to fill the longer canvas
  // dimension, defeating the per-icon glyphSize contract.
  const fittedMeta = await sharp(fitted).metadata();
  const widthPad = Math.max(0, canvasSize - fittedMeta.width);
  const heightPad = Math.max(0, canvasSize - fittedMeta.height);

  return sharp(fitted)
    .extend({
      top: Math.floor(heightPad / 2),
      bottom: Math.ceil(heightPad / 2),
      left: Math.floor(widthPad / 2),
      right: Math.ceil(widthPad / 2),
      background: TRANSPARENT_BACKGROUND,
    })
    .png(PNG_OPTIONS)
    .toBuffer();
}

// spec: { svgFile, name, sizeFhd?, glyphSize?, outputDir? }
//   svgFile  file in SVG_DIR to render
//   name     output basename (may differ from svgFile basename when
//            reusing an icon SVG for a placeholder, for example
//            artist_filled.svg becomes artist_fhd.png)
//   sizeFhd / glyphSize / outputDir: same semantics as icons.json overrides
async function buildOne(spec) {
  const { svgFile, name, sizeFhd, glyphSize, outputDir: outputDirOverride } = spec;
  const outputDir = join(ROOT_DIR, outputDirOverride ?? DEFAULT_OUTPUT_DIR);

  const canvasFhd = sizeFhd ?? (await detectCanvasSize(outputDir, name)) ?? DEFAULT_CANVAS_SIZE;
  const canvasHd = Math.round(canvasFhd * HD_SCALE);

  const glyphFhd = glyphSize ?? (await detectGlyphSize(outputDir, name)) ?? DEFAULT_GLYPH_SIZE;
  const glyphHd = Math.round(glyphFhd * HD_SCALE);

  const svgBuffer = readFileSync(join(SVG_DIR, svgFile));
  const [fhdBuffer, hdBuffer] = await Promise.all([
    renderPng(svgBuffer, canvasFhd, glyphFhd),
    renderPng(svgBuffer, canvasHd, glyphHd),
  ]);

  return [
    {
      path: join(outputDir, `${name}_fhd.png`),
      buffer: fhdBuffer,
      canvas: canvasFhd,
      glyph: glyphFhd,
    },
    {
      path: join(outputDir, `${name}_hd.png`),
      buffer: hdBuffer,
      canvas: canvasHd,
      glyph: glyphHd,
    },
  ];
}

// Renders a border or rounded panel and adds the 9-patch frame Roku reads: a one pixel
// transparent edge, with black pixels on the top and left marking the part that stretches.
// Roku never scales the corners, so each screen resolution needs a file of its own.
async function renderNinePatch(svgBuffer, scale) {
  const { data, info } = await sharp(svgBuffer, { density: SVG_NATIVE_DENSITY * scale })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const width = info.width + 2;
  const height = info.height + 2;
  const framed = Buffer.alloc(width * height * 4);
  for (let y = 0; y < info.height; y++) {
    const row = y * info.width * 4;
    data.copy(framed, ((y + 1) * width + 1) * 4, row, row + info.width * 4);
  }
  for (let i = 0; i < NINE_PATCH_STRETCH; i++) {
    framed[((width - NINE_PATCH_STRETCH) / 2 + i) * 4 + 3] = 255;
    framed[((height - NINE_PATCH_STRETCH) / 2 + i) * width * 4 + 3] = 255;
  }
  const buffer = await sharp(framed, { raw: { width, height, channels: 4 } })
    .png(PNG_OPTIONS)
    .toBuffer();
  return { buffer, canvas: width, glyph: info.width };
}

// `border-6px.svg` becomes `border-6px_fhd.9.png` and `border-6px_hd.9.png`: Roku reads a
// file as a 9-patch only when its name ends in `.9.png`.
async function buildNinePatch({ svgFile, name }) {
  const svgBuffer = readFileSync(join(NINE_PATCH_SVG_DIR, svgFile));
  const [fhd, hd] = await Promise.all([
    renderNinePatch(svgBuffer, 1),
    renderNinePatch(svgBuffer, HD_SCALE),
  ]);
  return [
    { path: join(NINE_PATCH_OUTPUT_DIR, `${name}_fhd.9.png`), ...fhd },
    { path: join(NINE_PATCH_OUTPUT_DIR, `${name}_hd.9.png`), ...hd },
  ];
}

function listSvgs(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.svg'))
    .sort();
}

// Builds the unified spec list from icons.json + placeholders.json. Icons
// first (preserves existing render order); placeholders second.
//
// SVG files whose name ends in `_filled.svg` are treated as placeholder-only
// filled variants (per the Fill convention in resources/icons/README.md);
// they are skipped in the icons loop so we don't generate orphan icon PNGs
// for placeholder sources. They're still rendered through the placeholders
// loop when referenced from placeholders.json.
function buildSpecs(svgFiles, overrides, placeholders) {
  const specs = [];
  for (const svgFile of svgFiles) {
    const name = basename(svgFile, '.svg');
    if (name.endsWith('_filled')) continue;
    const ov = overrides[name] || {};
    specs.push({
      svgFile,
      name,
      sizeFhd: ov.sizeFhd,
      glyphSize: ov.glyphSize,
      outputDir: ov.outputDir,
    });
  }
  for (const [name, entry] of Object.entries(placeholders)) {
    specs.push({
      svgFile: entry.source,
      name,
      sizeFhd: entry.sizeFhd,
      glyphSize: entry.glyphSize,
      outputDir: entry.outputDir,
    });
  }
  return specs;
}

// ────────────────────────────────────────────────────────────────────

async function main() {
  if (!existsSync(SVG_DIR)) {
    console.log(`icons:build: ${SVG_DIR} not found; nothing to do.`);
    process.exit(0);
  }

  const svgFiles = listSvgs(SVG_DIR);

  const overrides = loadOverrides();
  const placeholders = loadPlaceholders();
  const specs = [
    ...buildSpecs(svgFiles, overrides, placeholders),
    ...listSvgs(NINE_PATCH_SVG_DIR).map((svgFile) => ({
      svgFile,
      name: basename(svgFile, '.svg'),
      build: buildNinePatch,
    })),
  ];

  if (specs.length === 0) {
    console.log(`icons:build: no SVG sources in ${SVG_DIR}.`);
    process.exit(0);
  }

  const driftPaths = [];
  let writtenCount = 0;
  let unchangedCount = 0;

  for (const spec of specs) {
    let outputs;
    try {
      outputs = await (spec.build ?? buildOne)(spec);
    } catch (err) {
      console.error(`icons:build: failed to render ${spec.svgFile} — ${err.message}`);
      process.exit(1);
    }
    for (const { path: outPath, buffer, canvas, glyph } of outputs) {
      const exists = existsSync(outPath);
      if (exists && !REWRITE_ALL && (await matchesRenderedOutput(readFileSync(outPath), buffer))) {
        unchangedCount++;
        continue;
      }
      if (CHECK_MODE) {
        driftPaths.push({
          path: outPath,
          canvas,
          glyph,
          reason: exists ? 'content drift' : 'missing',
        });
      } else {
        mkdirSync(dirname(outPath), { recursive: true });
        writeFileSync(outPath, buffer);
        writtenCount++;
        console.log(`wrote: ${outPath} (canvas ${canvas}px, glyph ${glyph}px)`);
      }
    }
  }

  if (CHECK_MODE) {
    if (driftPaths.length > 0) {
      console.error(`icons:check: ${driftPaths.length} file(s) out of sync:\n`);
      for (const d of driftPaths) {
        console.error(`  ${d.reason}: ${d.path} (canvas ${d.canvas}px, glyph ${d.glyph}px)`);
      }
      console.error(`\nRun 'npm run icons:build' to regenerate.`);
      process.exit(1);
    }
    console.log(
      `icons:check: all PNGs in sync (${specs.length} sources, ${unchangedCount} files).`,
    );
    process.exit(0);
  }

  if (writtenCount === 0) {
    console.log(`icons:build: all PNGs already in sync (${specs.length} sources).`);
  } else {
    console.log(`icons:build: ${writtenCount} file(s) written from ${specs.length} sources.`);
  }
  process.exit(0);
}

const isDirectInvocation =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectInvocation) {
  main();
}

export {
  buildOne,
  buildSpecs,
  renderPng,
  detectCanvasSize,
  detectGlyphSize,
  readPngGlyphMaxDim,
  loadOverrides,
  loadPlaceholders,
};
