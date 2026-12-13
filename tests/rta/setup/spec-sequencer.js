import { BaseSequencer } from 'vitest/node';

// Vitest's default order follows its cache of the last run, so per-spec timings and leftover
// device state shift between identical runs. Path order keeps both the same on every run.
export default class PathSequencer extends BaseSequencer {
  async sort(files) {
    return [...files].sort((a, b) => {
      if (a.moduleId < b.moduleId) return -1;
      if (a.moduleId > b.moduleId) return 1;
      return 0;
    });
  }
}
