import { describe, it, expect } from 'vitest';
import { BaseSequencer } from 'vitest/node';
import PathSequencer from './spec-sequencer.js';

const spec = (name) => ({
  moduleId: `/repo/tests/rta/specs/${name}`,
  project: { name: 'rta', config: { sequence: { groupOrder: 0 }, isolate: true } },
});

const scrambled = () => [
  spec('b-bench.spec.js'),
  spec('c-screen-cost.spec.js'),
  spec('a-gaa.spec.js'),
];
const names = (specs) => specs.map((s) => s.moduleId.split('/').pop());

const fakeCtx = {
  cache: {
    getTestSpecificationResult: (s) => {
      if (s.moduleId.endsWith('c-screen-cost.spec.js')) return { failed: true, duration: 10 };
      return { failed: false, duration: s.moduleId.endsWith('b-bench.spec.js') ? 50 : 20 };
    },
    getFileTestResults: () => undefined,
    getFileStats: () => undefined,
  },
  config: {},
};

describe('path sequencer', () => {
  it('sorts specs by path', async () => {
    const sorted = await new PathSequencer(fakeCtx).sort(scrambled());
    expect(names(sorted)).toEqual(['a-gaa.spec.js', 'b-bench.spec.js', 'c-screen-cost.spec.js']);
  });

  it('returns a new array and leaves its input unchanged', async () => {
    const input = scrambled();
    const before = names(input);
    const sorted = await new PathSequencer(fakeCtx).sort(input);
    expect(sorted).not.toBe(input);
    expect(names(input)).toEqual(before);
  });

  it('differs from the default sequencer on the same specs', async () => {
    const byDefault = await new BaseSequencer(fakeCtx).sort(scrambled());
    const byPath = await new PathSequencer(fakeCtx).sort(scrambled());
    expect(names(byDefault)).not.toEqual(names(byPath));
  });

  it('keeps Vitest sharding', () => {
    expect(PathSequencer.prototype.shard).toBe(BaseSequencer.prototype.shard);
  });
});
