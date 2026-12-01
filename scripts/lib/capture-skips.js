/**
 * Summarize the screens a capture run skipped, so a skip cannot pass unnoticed.
 *
 * @param {{folder: string, name: string, reason: string, store: boolean}[]} skips
 * @returns {{lines: string[], storeSkipped: boolean}} `storeSkipped` is true when any
 *   skipped screen is a store screen, which the capture run treats as a failure.
 */
export function summarizeSkips(skips) {
  if (!skips.length) return { lines: [], storeSkipped: false };
  const lines = [
    `⚠ ${skips.length} screen(s) skipped; any image on disk for them is from an earlier run:`,
    ...skips.map(
      (s) => `  ⚠ ${s.folder}/${s.name}: ${s.reason}${s.store ? ' (store screen)' : ''}`,
    ),
  ];
  return { lines, storeSkipped: skips.some((s) => s.store) };
}
