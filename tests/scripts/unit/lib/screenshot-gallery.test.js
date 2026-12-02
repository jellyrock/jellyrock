import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  registryProblems,
  assertRegistry,
  galleryGroups,
  wantedList,
  storeBundle,
  galleryScreens,
  storeScreenNames,
  nonGalleryNames,
  frameExt,
  storeFrameDir,
  manifestScreens,
} from '../../../../scripts/lib/screenshot-gallery.js';

const groups = [
  { id: 'a', title: 'Group A' },
  { id: 'b', title: 'Group B' },
];
const shot = (name, group, caption, extra = {}) => ({
  name,
  capture: { eligible: true, group, caption, ...extra },
});
const valid = () => ({
  screens: [shot('one', 'a', 'One'), shot('two', 'b', 'Two'), shot('three', 'a', 'Three')],
  groups,
  wanted: [{ name: 'later', capture: { group: 'b', caption: 'Later' }, needs: 'a thing' }],
});

describe('registryProblems', () => {
  it('returns nothing for a valid registry', () => {
    expect(registryProblems(valid())).toEqual([]);
  });

  it('reports a duplicate group id', () => {
    const r = valid();
    r.groups = [...groups, { id: 'a', title: 'Again' }];
    expect(registryProblems(r)).toContain('group "a" is listed twice');
  });

  it('reports an eligible screen with no group', () => {
    const r = valid();
    r.screens.push(shot('four', undefined, 'Four'));
    expect(registryProblems(r)).toContain('four: no capture.group');
  });

  it('reports an unknown group', () => {
    const r = valid();
    r.screens.push(shot('four', 'zzz', 'Four'));
    expect(registryProblems(r)).toContain('four: unknown group "zzz"');
  });

  it('reports no caption', () => {
    const r = valid();
    r.screens.push(shot('four', 'a', undefined));
    expect(registryProblems(r)).toContain('four: no capture.caption');
  });

  it('reports a caption two screens share', () => {
    const r = valid();
    r.screens.push(shot('four', 'a', 'One'));
    expect(registryProblems(r)).toContain('four: caption "One" is also one\'s');
  });

  it('reports a wanted screen that is in screens too', () => {
    const r = valid();
    r.wanted.push({ name: 'one', capture: { group: 'a', caption: 'Other' }, needs: 'x' });
    expect(registryProblems(r)).toContain('one: wanted, and already in SCREENS');
  });

  it('reports a wanted screen with a nav', () => {
    const withNav = valid();
    withNav.wanted[0].nav = () => {};
    expect(registryProblems(withNav).join('\n')).toContain(
      'later: a wanted screen has no nav or state',
    );
    // The same rule covers a `state` (one test, so a break in the rule fails one place).
    const withState = valid();
    withState.wanted[0].state = 'home';
    expect(registryProblems(withState).join('\n')).toContain(
      'later: a wanted screen has no nav or state',
    );
  });

  it('reports a wanted screen with no needs', () => {
    const r = valid();
    delete r.wanted[0].needs;
    expect(registryProblems(r)).toContain('later: wanted with no "needs"');
  });

  it('reports a group no screen uses', () => {
    const r = valid();
    r.groups = [...groups, { id: 'c', title: 'Group C' }];
    expect(registryProblems(r)).toContain('group "c" has no screen');
  });

  it('ignores a screen with no capture or with eligible unset', () => {
    const r = valid();
    r.screens.push({ name: 'x' }, { name: 'y', capture: { group: 'zzz' } });
    expect(registryProblems(r)).toEqual([]);
  });
});

describe('assertRegistry', () => {
  it('returns quietly when there are no problems', () => {
    expect(() => assertRegistry(valid())).not.toThrow();
  });

  it('throws with every problem in its message', () => {
    const r = valid();
    r.screens.push(shot('four', 'zzz', undefined));
    expect(() => assertRegistry(r)).toThrow(
      /four: unknown group "zzz"[\s\S]*four: no capture.caption/,
    );
  });
});

describe('galleryGroups', () => {
  it('keeps group order and registry order inside a group', () => {
    expect(galleryGroups(valid())).toEqual([
      {
        id: 'a',
        title: 'Group A',
        screens: [
          { name: 'one', caption: 'One' },
          { name: 'three', caption: 'Three' },
        ],
      },
      { id: 'b', title: 'Group B', screens: [{ name: 'two', caption: 'Two' }] },
    ]);
  });

  it('leaves out a group with no screens', () => {
    const r = valid();
    r.groups = [{ id: 'empty', title: 'Empty' }, ...groups];
    expect(galleryGroups(r).map((g) => g.id)).toEqual(['a', 'b']);
  });

  it('honors keep', () => {
    const out = galleryGroups(valid(), (n) => n !== 'one');
    expect(out[0].screens).toEqual([{ name: 'three', caption: 'Three' }]);
  });
});

describe('wantedList', () => {
  it('returns group order and carries the group title', () => {
    const r = valid();
    r.wanted.unshift({ name: 'first', capture: { group: 'b', caption: 'First' }, needs: 'n' });
    r.wanted.push({ name: 'inA', capture: { group: 'a', caption: 'In A' }, needs: 'm' });
    expect(wantedList(r)).toEqual([
      { name: 'inA', caption: 'In A', group: 'Group A', needs: 'm' },
      { name: 'first', caption: 'First', group: 'Group B', needs: 'n' },
      { name: 'later', caption: 'Later', group: 'Group B', needs: 'a thing' },
    ]);
  });
});

describe('storeBundle', () => {
  const base = { storeScreens: ['a', 'b'], languages: ['en_US', 'fr'] };
  it('lists every job in language-then-screen order when all frames exist', () => {
    const r = storeBundle({ ...base, frameFor: (l, n) => `/f/${l}/${n}.jpg` });
    expect(r.missing).toEqual([]);
    expect(r.jobs.map((j) => `${j.lang}/${j.name}`)).toEqual([
      'en_US/a',
      'en_US/b',
      'fr/a',
      'fr/b',
    ]);
    expect(r.jobs[0].src).toBe('/f/en_US/a.jpg');
  });
  it('reports an absent frame and leaves it out of the jobs', () => {
    const r = storeBundle({
      ...base,
      frameFor: (l, n) => (l === 'fr' && n === 'b' ? null : `/f/${l}/${n}.jpg`),
    });
    expect(r.missing).toEqual(['fr/b']);
    expect(r.jobs.map((j) => `${j.lang}/${j.name}`)).not.toContain('fr/b');
    expect(r.jobs).toHaveLength(3);
  });
  it('lists every frame as missing when none exist', () => {
    const r = storeBundle({ ...base, frameFor: () => null });
    expect(r.jobs).toEqual([]);
    expect(r.missing).toEqual(['en_US/a', 'en_US/b', 'fr/a', 'fr/b']);
  });
});

describe('frameExt', () => {
  it('maps jpeg to jpg and png to png', () => {
    expect(frameExt('jpeg')).toBe('jpg');
    expect(frameExt('png')).toBe('png');
  });
  it('throws on any other format', () => {
    expect(() => frameExt('webp')).toThrow(/webp/);
  });
});

describe('storeFrameDir', () => {
  it('is outside out/, which every build clears', () => {
    expect(storeFrameDir('/repo')).toBe(path.join('/repo', '.store-frames'));
    expect(storeFrameDir('/repo').startsWith(path.join('/repo', 'out'))).toBe(false);
  });
});

describe('the gallery set helpers', () => {
  const reg = [
    shot('one', 'a', 'One', { store: true }),
    shot('two', 'a', 'Two'),
    { name: 'sweep', capture: { eligible: false, store: true } },
    { name: 'bare' },
  ];
  it('galleryScreens keeps only capture.eligible entries, in order', () => {
    expect(galleryScreens(reg).map((s) => s.name)).toEqual(['one', 'two']);
  });
  it('storeScreenNames keeps eligible and store only', () => {
    expect(storeScreenNames(reg)).toEqual(['one']);
  });
  it('nonGalleryNames returns non-eligible, no-capture and unknown names', () => {
    expect(nonGalleryNames(reg, ['one', 'sweep', 'bare', 'nope'])).toEqual([
      'sweep',
      'bare',
      'nope',
    ]);
  });
});

describe('manifestScreens', () => {
  const registry = () => ({
    screens: [
      shot('one', 'a', 'One', { store: true }),
      shot('two', 'b', 'Two'),
      shot('three', 'a', 'Three', { store: true }),
    ],
    groups,
  });

  it('lists every gallery screen when each has an image', () => {
    expect(manifestScreens(registry(), () => true)).toEqual({
      screens: ['one', 'two', 'three'],
      storeScreens: ['one', 'three'],
      groups: [
        {
          id: 'a',
          title: 'Group A',
          screens: [
            { name: 'one', caption: 'One' },
            { name: 'three', caption: 'Three' },
          ],
        },
        { id: 'b', title: 'Group B', screens: [{ name: 'two', caption: 'Two' }] },
      ],
      withoutImage: [],
    });
  });

  it('leaves a screen with no image out of every list and names it', () => {
    const m = manifestScreens(registry(), (name) => name !== 'three' && name !== 'two');
    expect(m.screens).toEqual(['one']);
    expect(m.storeScreens).toEqual(['one']);
    expect(m.groups.map((g) => g.id)).toEqual(['a']);
    expect(m.withoutImage).toEqual(['two', 'three']);
  });
});
