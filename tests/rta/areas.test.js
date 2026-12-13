import { describe, expect, it } from 'vitest';
import { RTA_SPEC_GLOB, probeFile, rtaInclude } from './areas.js';

describe('probe files', () => {
  it('maps a name to its file in tests/rta/probes', () => {
    expect(probeFile('guide-edge')).toBe('tests/rta/probes/guide-edge.probe.js');
  });

  it.each(['../x', 'a/b', 'Up', '', undefined])(
    'refuses a probe name that could leave the probes folder: %j',
    (name) => {
      expect(() => probeFile(name)).toThrow(TypeError);
    },
  );

  it('runs only the named probe when the runner names one', () => {
    expect(rtaInclude({ RTA_PROBE_FILE: 'tests/rta/probes/x.probe.js' })).toEqual([
      'tests/rta/probes/x.probe.js',
    ]);
  });

  it('runs every spec otherwise', () => {
    expect(rtaInclude({})).toEqual([RTA_SPEC_GLOB]);
    expect(rtaInclude({ RTA_PROBE_FILE: '' })).toEqual([RTA_SPEC_GLOB]);
  });
});
