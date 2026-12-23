import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { branchGaps, newGaps } from '../../../../scripts/lib/feature-gaps.js';
import { CATALOG_DIR } from '../../../../scripts/lib/feature-groups.js';
import { createGitFixture } from '../_helpers/temp-git-fixture.js';

const owed = { owed: 'Nothing covers it' };
const done = {
  id: 'chapters',
  file: 'home.yml',
  unit: ['a.spec.bs'],
  page: 'chapters',
  rta: ['a.spec.js'],
  screens: ['home'],
};
const needs = {
  chapters: { what: 'A film with chapters' },
  movie: { what: 'A movie', provedBy: ['a-check'] },
  song: { what: 'A song', provedBy: [] },
};
const fields = (before, after) => newGaps(before, after, needs).map(({ field }) => field);

describe('newGaps', () => {
  it('finds each part a new entry owes', () => {
    const entry = { ...done, unit: owed, page: owed, rta: owed, screens: owed };
    expect(fields([], [entry])).toEqual(['unit', 'page', 'rta', 'screens']);
    expect(newGaps([], [{ ...done, unit: owed }])).toEqual([
      { file: 'home.yml', id: 'chapters', field: 'unit', reason: 'Nothing covers it' },
    ]);
  });

  it('passes a complete entry, and a part that will never exist', () => {
    expect(fields([], [done, { ...done, id: 'b', rta: { none: 'It shows nothing' } }])).toEqual([]);
  });

  it('lets only the RTA test and the screen wait for a need nothing proves', () => {
    const entry = { ...done, unit: owed, page: owed, rta: owed, screens: owed };
    expect(fields([], [{ ...entry, fixture: ['chapters'] }])).toEqual(['unit', 'page']);
    expect(fields([], [{ ...entry, fixture: ['movie', 'chapters'] }])).toEqual(['unit', 'page']);
    expect(fields([], [{ ...entry, fixture: ['song'] }])).toEqual(['unit', 'page']);
  });

  it('fails them when the server is proved to have every need', () => {
    const entry = { ...done, rta: owed, screens: owed, fixture: ['movie'] };
    expect(fields([], [entry])).toEqual(['rta', 'screens']);
  });

  it('reads the real list by default', () => {
    const entry = { ...done, rta: owed };
    expect(newGaps([], [{ ...entry, fixture: ['trickplay'] }])).toHaveLength(1);
    expect(newGaps([], [{ ...entry, fixture: ['second-server'] }])).toEqual([]);
  });

  it('passes a gap that was there, in another group or with another reason', () => {
    const now = { ...done, file: 'player.yml', unit: { owed: 'Reworded reason' } };
    expect(fields([{ ...done, unit: owed }], [now])).toEqual([]);
  });

  it('fails an old entry that lost a part, or that owes another', () => {
    expect(fields([done], [{ ...done, page: owed }])).toEqual(['page']);
    expect(fields([{ ...done, unit: owed }], [{ ...done, unit: owed, rta: owed }])).toEqual([
      'rta',
    ]);
  });

  it("does not report a setting's screenshots", () => {
    expect(fields([], [{ ...done, settings: { uiTheme: owed } }])).toEqual([]);
  });
});

describe('branchGaps', () => {
  const HOME = `${CATALOG_DIR}/home.yml`;
  const entry = (id) => `- id: ${id}\n  unit:\n    owed: No spec covers it\n`;
  let repo;

  beforeEach(() => {
    repo = createGitFixture();
    mkdirSync(join(repo.dir, CATALOG_DIR), { recursive: true });
    repo.commit('start', { [HOME]: entry('old') });
    repo.git('switch', '--quiet', '-c', 'work');
  });
  afterEach(() => repo.cleanup());

  it('reports only what the branch added since it left the base', () => {
    repo.commit('work', { [HOME]: entry('old') + entry('new') });
    expect(branchGaps(repo.dir, 'main').map(({ id }) => id)).toEqual(['new']);
  });

  it('leaves out a gap the base branch closed after the branch started', () => {
    repo.commit('work', { 'app.bs': 'x\n' });
    repo.git('switch', '--quiet', 'main');
    repo.commit('closed', { [HOME]: '- id: old\n  unit: [a.spec.bs]\n' });
    repo.git('switch', '--quiet', 'work');
    expect(branchGaps(repo.dir, 'main')).toEqual([]);
  });

  it('reads a group file the branch added', () => {
    repo.commit('work', { [`${CATALOG_DIR}/player.yml`]: entry('new') });
    expect(branchGaps(repo.dir, 'main')).toMatchObject([{ file: 'player.yml', id: 'new' }]);
  });
});
