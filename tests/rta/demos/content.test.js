import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/jellyfin.js', () => ({
  findMovie: vi.fn(async () => ({ index: 0, id: 'hero-id', backdropUrl: '' })),
}));

describe('demoHero', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("the demo hero is the public demo's film whatever RTA_HERO_MOVIE says", async () => {
    vi.stubEnv('RTA_HERO_MOVIE', 'A film the demo does not have');
    vi.resetModules();
    const { RTA_CONFIG, DEMO_CONTENT } = await import('../config.js');
    const { findMovie } = await import('../lib/jellyfin.js');
    const { demoHero } = await import('./content.js');

    expect(RTA_CONFIG.heroMovie).toBe('A film the demo does not have');

    const session = {};
    const result = await demoHero(session);

    expect(findMovie).toHaveBeenCalledTimes(1);
    expect(findMovie).toHaveBeenCalledWith(session, DEMO_CONTENT.heroMovie);
    expect(result).toEqual({ index: 0, id: 'hero-id', backdropUrl: '' });
  });
});
