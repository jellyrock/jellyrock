/**
 * Hardware-free tests for the bench node: what mounting, calling and removing it send, the case-insensitive field read and the app memory read.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const createChild = vi.fn();
const callFunc = vi.fn();
const removeNode = vi.fn();
const getChanperf = vi.fn();
vi.mock('roku-test-automation', () => ({
  odc: {
    createChild: (...a) => createChild(...a),
    callFunc: (...a) => callFunc(...a),
    removeNode: (...a) => removeNode(...a),
  },
  ecp: { getChanperf: (...a) => getChanperf(...a) },
}));

const { mountTaskLedgerBench, benchField, appMemoryMb } = await import('./bench.js');

beforeEach(() => {
  createChild.mockReset().mockResolvedValue(undefined);
  callFunc.mockReset().mockResolvedValue({ value: { us: 5 } });
  removeNode.mockReset().mockResolvedValue(undefined);
  getChanperf.mockReset();
});

describe('mountTaskLedgerBench', () => {
  it('creates the bench under the scene with its default id', async () => {
    await mountTaskLedgerBench();
    expect(createChild).toHaveBeenCalledWith({
      base: 'scene',
      keyPath: '',
      subtype: 'TaskLedgerBench',
      fields: { id: 'taskLedgerBench' },
    });
  });

  it('calls a bench function with params and a timeout', async () => {
    const bench = await mountTaskLedgerBench({ id: 'x' });
    const value = await bench.call('runCell', { params: [{ cell: 'reads' }], timeout: 30000 });
    expect(value).toEqual({ us: 5 });
    expect(callFunc).toHaveBeenCalledWith(
      { base: 'scene', keyPath: '#x', funcName: 'runCell', funcParams: [{ cell: 'reads' }] },
      { timeout: 30000 },
    );
  });

  it('sends no funcParams when the call has no options', async () => {
    const bench = await mountTaskLedgerBench({ id: 'x' });
    await bench.call('liveCount');
    expect(callFunc).toHaveBeenCalledWith(
      { base: 'scene', keyPath: '#x', funcName: 'liveCount' },
      undefined,
    );
  });

  it('removes the bench and ignores a failed removal', async () => {
    const bench = await mountTaskLedgerBench({ id: 'x' });
    await bench.remove();
    expect(removeNode).toHaveBeenCalledWith({ base: 'scene', keyPath: '#x' });
    removeNode.mockRejectedValue(new Error('gone'));
    await expect(bench.remove()).resolves.toBeUndefined();
  });
});

describe('benchField', () => {
  it('reads a key ignoring case, and gives undefined for a miss or a non-record', () => {
    expect(benchField({ floorus: 2.4 }, 'floorUs')).toBe(2.4);
    expect(benchField({ us: 1 }, 'missing')).toBeUndefined();
    expect(benchField(null, 'us')).toBeUndefined();
  });
});

describe('appMemoryMb', () => {
  it('reads the app memory in megabytes from chanperf', async () => {
    getChanperf.mockResolvedValue({
      status: 'OK',
      plugin: { memory: { used: 104857600, res: 52428800 } },
    });
    expect(await appMemoryMb()).toBe(100);
  });

  it('gives undefined when chanperf has no record for the app', async () => {
    getChanperf.mockResolvedValue({ status: 'FAILED' });
    expect(await appMemoryMb()).toBeUndefined();
  });
});
