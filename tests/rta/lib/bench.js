/**
 * A measurement spec's bench node: `TaskLedgerBench` (`components/testing/`, compiled only
 * under `ENABLE_RTA`), created under the scene so the render thread owns it, and called with
 * `callFunc`, which runs on the render thread. A spec imports it as a setup module: it mounts
 * one in `beforeAll` and removes it in `afterAll`, since a node left behind would read as an
 * app leak in the leak gate. It also reads the app's memory, for a measurement spec.
 */
import { ecp, odc } from 'roku-test-automation';

// The id `TaskLedgerBench.init()` gives itself.
const DEFAULT_ID = 'taskLedgerBench';

export async function mountTaskLedgerBench({ id = DEFAULT_ID } = {}) {
  await odc.createChild({ base: 'scene', keyPath: '', subtype: 'TaskLedgerBench', fields: { id } });
  const target = { base: 'scene', keyPath: `#${id}` };
  return Object.freeze({
    /** Run the bench function `funcName` and return its value. `timeout` overrides ODC's 10 s. */
    async call(funcName, { params, timeout } = {}) {
      const args = params ? { ...target, funcName, funcParams: params } : { ...target, funcName };
      const { value } = await odc.callFunc(args, timeout ? { timeout } : undefined);
      return value;
    },
    /** Remove the bench. A failed removal is ignored, so cleanup never hides the test's own result. */
    async remove() {
      await odc.removeNode(target).catch(() => {});
    },
  });
}

/**
 * Read `name` from a record a bench function returned, ignoring case: ODC lowercases the keys
 * of an associative array returned whole, so a camelCase read would give `undefined`.
 */
export function benchField(record, name) {
  if (!record || typeof record !== 'object') return undefined;
  const want = name.toLowerCase();
  for (const [k, v] of Object.entries(record)) if (k.toLowerCase() === want) return v;
  return undefined;
}

/**
 * The app process's memory in megabytes, as the OS reports it (ECP `query/chanperf`,
 * `memory.used`); undefined when the device sends no record for the app.
 */
export async function appMemoryMb() {
  const perf = await ecp.getChanperf();
  const used = perf?.plugin?.memory?.used;
  return Number.isFinite(used) ? Math.round(used / 1048576) : undefined;
}
