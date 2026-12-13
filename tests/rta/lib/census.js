/**
 * The app's node census for the leak gate. `getRootsCount` counts unparented nodes
 * (`m.top.getRoots()`) and `getAllCount` counts every node (`getAll()`). A spec imports it as a
 * setup module.
 */
import { odc } from 'roku-test-automation';

/** Both node censuses, read one after the other: `roots` from `getRootsCount`, `all` from `getAllCount`. */
export async function nodeCensus() {
  const roots = await odc.getRootsCount();
  const all = await odc.getAllCount();
  return { roots, all };
}
