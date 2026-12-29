/**
 * The progress bars of one of Home's rows, read off the cells that draw them. A row's content
 * holds the percent it was loaded with, so only the drawn bar shows what a viewer sees. A RowList's
 * cells are not addressable by key path, so they come from a node census with
 * `includeArrayGridChildren` and are read through their stored refs.
 */
import { odc } from 'roku-test-automation';
import { getVals, readRowTiles } from './steps.js';

const REFS = 'progressBars';

/**
 * Each cell of the census and the bar it holds: `{ cell, bar }` as refs, `bar` undefined when the
 * cell draws none. `flatTree` is `storeNodeReferences()`'s.
 */
export function cellsWithBars(flatTree) {
  const byRef = new Map(flatTree.map((node) => [node.ref, node]));
  const cells = new Map(
    flatTree.filter((n) => n.subtype === 'JRRowItem').map((n) => [n.ref, { cell: n.ref }]),
  );
  for (const bar of flatTree.filter((n) => n.subtype === 'VideoProgressBar')) {
    let at = bar;
    while (at && !cells.has(at.ref)) at = byRef.get(at.parentRef);
    if (at) cells.get(at.ref).bar = bar.ref;
  }
  return [...cells.values()];
}

/**
 * The tiles on screen of the row at `rowPath`, each with its item `id` and the `percent` its bar
 * shows, `undefined` when it draws no bar.
 */
export async function homeProgressBars(rowPath) {
  const inRow = (await readRowTiles(rowPath, ['id'], { readMany: getVals })).map(({ id }) => id);
  const { flatTree } = await odc.storeNodeReferences({
    nodeRefKey: REFS,
    includeArrayGridChildren: true,
  });
  const cells = cellsWithBars(flatTree);
  const at = (keyPath) => ({ base: 'nodeRef', nodeRefKey: REFS, keyPath });
  const requests = {};
  for (const { cell, bar } of cells) {
    requests[`id${cell}`] = at(`${cell}.itemContent.id`);
    if (bar !== undefined) requests[`percent${cell}`] = at(`${bar}.playedPercentage`);
  }
  const { results } = await odc.getValues({ requests });
  return cells
    .map(({ cell }) => ({
      id: results[`id${cell}`]?.value,
      percent: results[`percent${cell}`]?.value,
    }))
    .filter(({ id }) => inRow.includes(id));
}
