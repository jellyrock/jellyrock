/**
 * Hardware-free tests for the node census: it returns both censuses, roots read before all.
 */
import { describe, it, expect, vi } from 'vitest';

const getRootsCount = vi.fn();
const getAllCount = vi.fn();
vi.mock('roku-test-automation', () => ({
  odc: {
    getRootsCount: (...a) => getRootsCount(...a),
    getAllCount: (...a) => getAllCount(...a),
  },
}));

const { nodeCensus } = await import('./census.js');

describe('nodeCensus', () => {
  it('returns both censuses', async () => {
    const roots = { totalNodes: 5, nodeCountByType: { ItemDetails: 0 } };
    const all = { totalNodes: 50 };
    getRootsCount.mockReset().mockResolvedValue(roots);
    getAllCount.mockReset().mockResolvedValue(all);
    await expect(nodeCensus()).resolves.toEqual({ roots, all });
  });

  it('reads the roots census before the all census', async () => {
    getRootsCount.mockReset().mockResolvedValue({ totalNodes: 1 });
    getAllCount.mockReset().mockResolvedValue({ totalNodes: 2 });
    await nodeCensus();
    expect(getRootsCount.mock.invocationCallOrder[0]).toBeLessThan(
      getAllCount.mock.invocationCallOrder[0],
    );
  });
});
