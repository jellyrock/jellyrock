import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generateIndex } from '../../../scripts/screenshots-index.js';

const VERSION_LINE = 'Captured against Jellyfin 12.1.';
const CREDITS_LINE = 'see [CREDITS.md](CREDITS.md)';

let dir;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'screenshots-index-'));
  fs.mkdirSync(path.join(dir, 'en_US'));
  fs.writeFileSync(path.join(dir, 'en_US', 'home.webp'), '');
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const readme = () => {
  generateIndex(dir);
  return fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
};

describe('generateIndex server and credits lines', () => {
  it('says the Jellyfin version when the manifest records a server', () => {
    fs.writeFileSync(
      path.join(dir, 'screenshots.json'),
      JSON.stringify({ server: { name: 'Jellyfin 12.1', version: '12.1' } }),
    );
    expect(readme()).toContain(VERSION_LINE);
  });

  it('leaves the version line out when there is no server in the manifest', () => {
    fs.writeFileSync(path.join(dir, 'screenshots.json'), JSON.stringify({}));
    expect(readme()).not.toContain('Captured against');
  });

  it('leaves the version line out when there is no manifest', () => {
    expect(readme()).not.toContain('Captured against');
  });

  it('links CREDITS.md when it is present', () => {
    fs.writeFileSync(path.join(dir, 'CREDITS.md'), '# Credits\n');
    expect(readme()).toContain(CREDITS_LINE);
  });

  it('leaves the credits line out when CREDITS.md is absent', () => {
    expect(readme()).not.toContain(CREDITS_LINE);
  });
});

describe('generateIndex store frames', () => {
  const STORE_LINE = 'The `store/` folder holds';
  it('explains the store folder when it holds frames', () => {
    fs.mkdirSync(path.join(dir, 'store', 'en_US'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'store', 'en_US', 'home.jpg'), '');
    const md = readme();
    expect(md).toContain(STORE_LINE);
    expect(md).not.toContain('](store/)');
  });

  it('leaves the store line out when there is no store folder', () => {
    expect(readme()).not.toContain(STORE_LINE);
  });
});
