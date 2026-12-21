import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const readJson = (name) => JSON.parse(readFileSync(resolve(root, name), 'utf8'));

const whole = readJson('bsconfig-tests-unit.json');
const utils = readJson('bsconfig-tests-unit-utils.json');
const rest = readJson('bsconfig-tests-unit-rest.json');

const specsIn = (dir) =>
  readdirSync(resolve(root, dir), { recursive: true }).filter((f) => f.endsWith('.spec.bs'));

describe('unit suite parts', () => {
  for (const [name, part] of [
    ['utils', utils],
    ['rest', rest],
  ]) {
    it(`${name} extends the one-install config and sets no rooibos key`, () => {
      expect(part.extends).toBe('./bsconfig-tests-unit.json');
      expect(part).not.toHaveProperty('rooibos');
    });
  }

  it('utils holds the one-install files, then only the utils specs, with the map exclusion last', () => {
    expect(utils.files).toEqual([
      ...whole.files.slice(0, -1),
      '!tests/source/unit/**/*.spec.bs',
      { src: 'tests/source/unit/utils/**/*.spec.bs', dest: 'source/tests/unit/utils' },
      '!**/*.map',
    ]);
  });

  it('rest holds the one-install files, then the utils exclusion, with the map exclusion last', () => {
    expect(rest.files).toEqual([
      ...whole.files.slice(0, -1),
      '!tests/source/unit/utils/**/*.spec.bs',
      '!**/*.map',
    ]);
  });

  it('each side of the split holds at least one spec', () => {
    const all = specsIn('tests/source/unit');
    const inUtils = all.filter((f) => f.startsWith('utils/'));
    expect(inUtils.length).toBeGreaterThan(0);
    expect(all.length - inUtils.length).toBeGreaterThan(0);
  });
});
