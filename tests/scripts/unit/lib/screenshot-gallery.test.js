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
  storeSourceAction,
  manifestScreens,
  defaultScreenshotsDir,
  isScreenshotsRemote,
  resolveScreenshotsDir,
  captureServerPlan,
  parsePorcelain,
  publishBody,
  galleryLocaleFrom,
  publishRecovery,
  openRefreshPr,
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
  it('is the store folder of the screenshots clone, so publish commits the frames', () => {
    expect(storeFrameDir('/clone')).toBe(path.join('/clone', 'store'));
  });
});

describe('storeSourceAction', () => {
  const clean = {
    dir: '/clone',
    branch: 'main',
    frameChanges: 0,
    dirty: false,
    behind: 0,
    ahead: 0,
  };
  it('reads a clean main that matches origin', () => {
    expect(storeSourceAction(clean)).toEqual({ action: 'read' });
  });
  it('reads when only gallery files are uncommitted and main matches origin', () => {
    expect(storeSourceAction({ ...clean, dirty: true })).toEqual({ action: 'read' });
  });
  it('fast-forwards a clean main that is behind origin', () => {
    expect(storeSourceAction({ ...clean, behind: 2 })).toEqual({ action: 'fast-forward' });
  });
  it('refuses another branch', () => {
    const r = storeSourceAction({ ...clean, branch: 'refresh/x' });
    expect(r.action).toBe('refuse');
    expect(r.reason).toMatch(/refresh\/x/);
  });
  it('refuses store frames that are not published, naming the publish step', () => {
    const r = storeSourceAction({ ...clean, frameChanges: 3, dirty: true });
    expect(r.action).toBe('refuse');
    expect(r.reason).toMatch(/screenshots:publish/);
  });
  it('refuses commits that are not on origin', () => {
    const r = storeSourceAction({ ...clean, ahead: 1 });
    expect(r.action).toBe('refuse');
    expect(r.reason).toMatch(/origin\/main/);
  });
  it('refuses to fast-forward over uncommitted files, naming the pull', () => {
    const r = storeSourceAction({ ...clean, dirty: true, behind: 1 });
    expect(r.action).toBe('refuse');
    expect(r.reason).toMatch(/pull --ff-only/);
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

describe('screenshots clone', () => {
  it('defaults under XDG_DATA_HOME, then HOME', () => {
    expect(defaultScreenshotsDir({ XDG_DATA_HOME: '/x', HOME: '/h' })).toBe(
      path.join('/x', 'jellyrock', 'screenshots'),
    );
    expect(defaultScreenshotsDir({ HOME: '/h' })).toBe(
      path.join('/h', '.local', 'share', 'jellyrock', 'screenshots'),
    );
  });

  it('accepts only the screenshots repository remotes', () => {
    for (const ok of [
      'https://github.com/jellyrock/screenshots',
      'https://github.com/jellyrock/screenshots.git',
      'git@github.com:jellyrock/screenshots',
      'git@github.com:jellyrock/screenshots.git',
    ]) {
      expect(isScreenshotsRemote(ok)).toBe(true);
    }
    for (const no of [
      'https://github.com/jellyrock/screenshots-old',
      'https://github.com/jellyrock/jellyrock.git',
      '',
    ]) {
      expect(isScreenshotsRemote(no)).toBe(false);
    }
  });

  const fakeGit =
    ({ key, remote }) =>
    (args) => {
      if (args[0] === 'config') {
        if (key === undefined) throw new Error('unset');
        return key;
      }
      if (remote === undefined) throw new Error('not a repo');
      return remote;
    };

  it('throws the setup hint when the key is unset or empty', () => {
    expect(() => resolveScreenshotsDir({ git: fakeGit({}) })).toThrow(/npm run screenshots:setup/);
    expect(() => resolveScreenshotsDir({ git: fakeGit({ key: '' }) })).toThrow(
      /No screenshots clone is set up/,
    );
  });

  it('throws naming the folder when it is not a clone', () => {
    expect(() => resolveScreenshotsDir({ git: fakeGit({ key: '/c' }) })).toThrow(
      /\/c.*not a git clone/,
    );
  });

  it('throws naming the remote when it is the wrong repository', () => {
    expect(() =>
      resolveScreenshotsDir({ git: fakeGit({ key: '/c', remote: 'https://github.com/a/b' }) }),
    ).toThrow(/https:\/\/github.com\/a\/b/);
  });

  it('returns the folder for a right clone', () => {
    const remote = 'git@github.com:jellyrock/screenshots.git';
    expect(resolveScreenshotsDir({ git: fakeGit({ key: '/c', remote }) })).toBe('/c');
  });
});

describe('parsePorcelain', () => {
  it('sorts each kind of change, and a rename is a delete plus an add', () => {
    const z = [
      '?? en_US/new.webp',
      ' M en_US/old.webp',
      ' D fr/gone.webp',
      'A  de/staged.webp',
      'R  de/to.webp',
      'de/from.webp',
      '',
    ].join('\0');
    expect(parsePorcelain(z)).toEqual({
      added: ['en_US/new.webp', 'de/staged.webp', 'de/to.webp'],
      modified: ['en_US/old.webp'],
      deleted: ['fr/gone.webp', 'de/from.webp'],
    });
  });
});

describe('publishBody', () => {
  const base = {
    repo: 'jellyrock/screenshots',
    baseSha: 'BASE',
    headSha: 'HEAD',
    sourceRef: 'abc123',
    galleryLocale: 'en_US',
  };
  const changes = {
    added: ['de/a.webp', 'README.md'],
    modified: ['en_US/m.webp'],
    deleted: ['fr/d.webp'],
  };

  it('pins Before to the base SHA and After to the head SHA, gallery locale first', () => {
    const body = publishBody({ ...base, changes });
    expect(body).toContain('1 added'.replace('1', '2') + ', 1 changed, 1 removed');
    expect(body).toContain('jellyrock/jellyrock@abc123');
    expect(body).toContain('### en_US');
    expect(body).toContain('### de');
    expect(body).toContain('### fr');
    expect(body.indexOf('### en_US')).toBeLessThan(body.indexOf('### de'));
    expect(body.indexOf('### de')).toBeLessThan(body.indexOf('### fr'));
    expect(body).toContain('raw.githubusercontent.com/jellyrock/screenshots/BASE/en_US/m.webp');
    expect(body).toContain('raw.githubusercontent.com/jellyrock/screenshots/HEAD/en_US/m.webp');
    expect(body).toContain('/HEAD/de/a.webp');
    expect(body).not.toContain('/BASE/de/a.webp');
    expect(body).toContain('/BASE/fr/d.webp');
    expect(body).not.toContain('/HEAD/fr/d.webp');
    expect(body).toContain('### Other files\n\n- `README.md`');
  });

  it('counts a rename as one removed and one added', () => {
    const body = publishBody({
      ...base,
      changes: { added: ['de/to.webp'], modified: [], deleted: ['de/from.webp'] },
    });
    expect(body).toContain('/BASE/de/from.webp');
    expect(body).toContain('/HEAD/de/to.webp');
  });

  it('keeps images only for the gallery locale when the body is too long', () => {
    const many = Array.from({ length: 800 }, (_, i) => `de/s${i}.webp`);
    const body = publishBody({
      ...base,
      changes: { added: [...many, 'en_US/x.webp'], modified: [], deleted: [] },
    });
    expect(body.length).toBeLessThan(65536);
    expect(body).toContain('/HEAD/en_US/x.webp');
    expect(body).not.toContain('/HEAD/de/s1.webp');
    expect(body).toContain('- `de/s1.webp`');
  });
});

describe('galleryLocaleFrom', () => {
  it('reads the locale, and gives null for bad or missing input', () => {
    expect(galleryLocaleFrom('{"galleryLocale":"en_US"}')).toBe('en_US');
    expect(galleryLocaleFrom('{}')).toBeNull();
    expect(galleryLocaleFrom('{"galleryLocale":""}')).toBeNull();
    expect(galleryLocaleFrom('not json')).toBeNull();
  });
});

describe('publishRecovery', () => {
  const args = { dir: '/c', branch: 'refresh/x', bodyFile: '/t/body.md', title: 'T' };

  it('includes the push when it has not happened', () => {
    const out = publishRecovery({ ...args, pushed: false });
    expect(out).toContain('not pushed yet');
    expect(out).toContain('git -C /c push -u origin refresh/x');
    expect(out).toContain('--head refresh/x --title "T" --body-file /t/body.md');
    expect(out).toContain('git -C /c switch main');
  });

  it('finishes an update with gh pr edit, not pr create', () => {
    const out = publishRecovery({ ...args, pushed: true, prNumber: 4 });
    expect(out).toContain('gh pr edit 4 -R jellyrock/screenshots --body-file /t/body.md');
    expect(out).not.toContain('pr create');
  });

  it('leaves the push out once it happened', () => {
    const out = publishRecovery({ ...args, pushed: true });
    expect(out).toContain('and pushed');
    expect(out).not.toContain('push -u');
  });
});

describe('openRefreshPr', () => {
  const pr = (number, headRefName) => ({ number, headRefName, url: `https://x/pull/${number}` });

  it('returns null when nothing is open', () => {
    expect(openRefreshPr([])).toBeNull();
  });

  it('returns the one open refresh PR', () => {
    expect(openRefreshPr([pr(3, 'refresh/2026-12-07-0258')]).number).toBe(3);
  });

  it('picks the newest of several', () => {
    const prs = [pr(3, 'refresh/a'), pr(4, 'refresh/b'), pr(2, 'refresh/c')];
    expect(openRefreshPr(prs).number).toBe(4);
  });

  it('ignores a PR that is not a refresh', () => {
    expect(openRefreshPr([pr(9, 'feat/x'), pr(3, 'refresh/a')]).number).toBe(3);
    expect(openRefreshPr([pr(9, 'feat/x')])).toBeNull();
  });
});

describe('captureServerPlan', () => {
  const server = { url: 'http://fixture:8096', username: 'tests', password: 't' };
  const screenshotUser = { username: 'shots', password: 's' };
  const base = { server, screenshotUser, creditsReadable: true, cloneHasCredits: false };

  it('signs in as the screenshot user and copies the credits on a private server', () => {
    expect(captureServerPlan({ ...base, isPrivate: true })).toEqual({
      signIn: { url: 'http://fixture:8096', username: 'shots', password: 's' },
      copyCredits: true,
    });
  });

  it('refuses a private server with no screenshot user', () => {
    const plan = captureServerPlan({ ...base, isPrivate: true, screenshotUser: null });
    expect(plan.error).toMatch(/RTA_SCREENSHOT_USER is not set/);
  });

  it('refuses a private server whose credits file cannot be read', () => {
    const plan = captureServerPlan({ ...base, isPrivate: true, creditsReadable: false });
    expect(plan.error).toMatch(/RTA_CREDITS_FILE/);
  });

  it('ignores the screenshot user and credits on the public demo', () => {
    expect(captureServerPlan({ ...base, isPrivate: false })).toEqual({
      signIn: server,
      copyCredits: false,
    });
  });

  it('refuses the public demo while the clone holds credits', () => {
    const plan = captureServerPlan({ ...base, isPrivate: false, cloneHasCredits: true });
    expect(plan.error).toMatch(/holds CREDITS\.md/);
  });
});
