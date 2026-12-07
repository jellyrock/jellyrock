/**
 * Raw UI screenshot for the functional test runner (the RTA_CAPTURE flag). This
 * is the lightweight path for agents to view the GUI while designing UI. It
 * captures the SceneGraph UI plane as-is (single locale, no backdrop, no
 * manifest). The OSD's video plane reads BLACK here (Roku can't screenshot it);
 * that's expected and fine for GUI viewing. The polished, backdrop-composited
 * store screenshots come from scripts/capture-screenshots.js instead.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { device } from 'roku-test-automation';
import { stillFocusedTitles } from './lib/still-titles.js';
import { getActiveVals, waitFor } from './lib/steps.js';

export const RAW_CAPTURE_DIR = path.join(process.cwd(), 'out', 'rta-captures');

// A cell is painted when its poster is ready with a uri, or when it shows a typed fallback.
// The placeholder's visibility is not part of the poster case: GridItem.xml declares the
// placeholder before the poster, so a loaded poster draws over a placeholder still marked visible.
async function readGridArtwork() {
  const [columns, range, count] = await getActiveVals([
    '#itemGrid.numColumns',
    '#itemGrid.content.loadedRowRange',
    '#itemGrid.content.getChildCount()',
  ]);
  if (
    !Number.isSafeInteger(columns) ||
    columns < 1 ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    !Array.isArray(range) ||
    range.length !== 4 ||
    !range.every((row, i) => Number.isSafeInteger(row) && row >= (range[i - 1] ?? 0))
  ) {
    return { expected: 0 };
  }

  const [, visibleStart, visibleEnd] = range;
  const first = visibleStart * columns;
  const end = Math.min(count, (visibleEnd + 1) * columns);
  if (end <= first) return { expected: 0 };

  const indices = Array.from({ length: end - first }, (_, i) => first + i);
  const values = await getActiveVals(
    indices.flatMap((index) => {
      const cell = `#itemGrid.${index}`;
      return [
        `${cell}.#itemPoster.loadStatus`,
        `${cell}.#itemPoster.uri`,
        `${cell}.#placeholder.visible`,
        `${cell}.#placeholder.itemType`,
        `${cell}.#placeholder.#glyph.loadStatus`,
      ];
    }),
  );
  const pending = indices.filter((_, i) => {
    const [poster, uri, placeholder, itemType, glyph] = values.slice(i * 5, i * 5 + 5);
    const posterReady = poster === 'ready' && typeof uri === 'string' && uri.length > 0;
    const fallbackReady =
      placeholder === true &&
      typeof itemType === 'string' &&
      itemType.length > 0 &&
      glyph === 'ready';
    return !posterReady && !fallbackReady;
  });
  return { expected: indices.length, pending };
}

/**
 * Wait until the visible cells of the `#itemGrid` on screen have painted. Returns at once when no
 * grid is showing. Readiness combines the visible row window with each cell's poster and fallback
 * state. Every capture calls it, so no caller has to remember a toggle.
 */
export async function waitGridArtwork(name) {
  // BaseGridView hides the grid by opacity (genre rows) or visible (TV guide), so both count.
  const [columns, visible, opacity] = await getActiveVals([
    '#itemGrid.numColumns',
    '#itemGrid.visible',
    '#itemGrid.opacity',
  ]);
  if (!Number.isSafeInteger(columns) || visible !== true || !(opacity > 0)) return;
  await waitFor('gridArtwork()', ({ expected, pending }) => expected > 0 && pending.length === 0, {
    read: readGridArtwork,
    timeout: 8000,
    interval: 250,
    label: `${name}: grid artwork painted`,
  });
}

/** Capture the current screen to out/rta-captures/<name>.png. Warns (does not throw) on a black frame. */
export async function captureRawUI(name, outDir = RAW_CAPTURE_DIR) {
  fs.mkdirSync(outDir, { recursive: true });
  const tmp = path.join('/tmp/rta-shots', `raw-${name}`);
  fs.mkdirSync(path.dirname(tmp), { recursive: true });
  await stillFocusedTitles();
  await waitGridArtwork(name);
  const shot = await device.getScreenshot(tmp);
  const stats = await sharp(shot.path).stats();
  const maxChannel = Math.max(...stats.channels.map((ch) => ch.max));
  if (maxChannel < 8) {
    console.warn(
      `  [capture] ${name} is essentially black (video plane not captured?) — saved anyway`,
    );
  }
  const dest = path.join(outDir, `${name}.png`);
  await sharp(shot.path).png().toFile(dest);
  console.log(`  [capture] ${path.relative(process.cwd(), dest)}`);
  return dest;
}
