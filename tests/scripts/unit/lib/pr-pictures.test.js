import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PICTURE_LIST,
  canShowOnScreen,
  findComment,
  formatList,
  isListed,
  parseComment,
  parseList,
  parseNameStatus,
  pictureSlug,
  renderComment,
  statusFor,
  suggestScreens,
  updateList,
} from '../../../../scripts/lib/pr-pictures.js';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);

describe('canShowOnScreen', () => {
  it.each([
    'components/home/Home.bs',
    'source/utils/libraryBackdrop.bs',
    'images/icons/x_fhd.png',
    'settings/settings.json',
    'locale/custom/en_US.json',
    'tests/rta/screens.js',
  ])('asks about %s', (file) => expect(canShowOnScreen(file)).toBe(true));

  it.each([
    'docs/dev/rta-tests.md',
    'locale/custom/fr.json',
    'tests/rta/lib/nav.js',
    'package.json',
  ])('does not ask about %s', (file) => expect(canShowOnScreen(file)).toBe(false));
});

describe('the committed list', () => {
  it('can be read, and is written the way the command writes it', () => {
    const text = fs.readFileSync(
      path.resolve(import.meta.dirname, '../../../..', PICTURE_LIST),
      'utf8',
    );
    expect(formatList(parseList(text))).toBe(text);
  });

  it('refuses text that is not JSON, an empty list, and entries it cannot use', () => {
    expect(() => parseList('{')).toThrow('not valid JSON');
    expect(() => parseList('{"files":{}}')).toThrow('lists no pictures');
    expect(() => parseList('{"files":{"en_US/home.webp":"abc"}}')).toThrow('en_US/home.webp');
    expect(() => parseList(`{"files":{"../x.webp":"${A}"}}`)).toThrow('../x.webp');
  });

  it("owns images, store frames and credits, and none of that repository's own files", () => {
    for (const f of ['en_US/home.webp', 'de/osd.webp', 'store/de/osd.jpg', 'CREDITS.md'])
      expect(isListed(f)).toBe(true);
    for (const f of ['README.md', 'screenshots.json', '.github/workflows/notify-sites.yml'])
      expect(isListed(f)).toBe(false);
  });

  it("takes a pull request's changes and leaves every other picture alone", () => {
    const list = {
      server: { version: '1' },
      files: { 'en_US/a.webp': A, 'en_US/b.webp': A, 'en_US/d.webp': A },
    };
    const changes = {
      added: ['en_US/c.webp', 'README.md'],
      modified: ['en_US/a.webp'],
      deleted: ['en_US/b.webp'],
    };
    const ids = { 'en_US/c.webp': B, 'en_US/a.webp': B, 'README.md': B };
    expect(updateList(list, changes, ids)).toEqual({
      server: { version: '1' },
      files: { 'en_US/a.webp': B, 'en_US/c.webp': B, 'en_US/d.webp': A },
    });
  });
});

it('parseNameStatus sorts each kind of change', () => {
  expect(parseNameStatus('A\0x.webp\0M\0y.webp\0D\0z.webp\0')).toEqual({
    added: ['x.webp'],
    modified: ['y.webp'],
    deleted: ['z.webp'],
  });
});

it('pictureSlug makes one safe name part', () => {
  expect(pictureSlug('fix/library-backdrop')).toBe('fix-library-backdrop');
  expect(pictureSlug('../a b')).toBe('a-b');
});

describe('suggestScreens', () => {
  const entries = [
    { id: 'library-backdrops', screens: ['home'], unit: ['tests/x/libraryBackdrop.spec.bs'] },
    { id: 'panel', screens: ['panel'], components: ['SubtitlePanel'], unit: { none: 'why' } },
    { id: 'later', screens: { owed: 'x' }, unit: ['tests/x/libraryBackdrop.spec.bs'] },
  ];
  const list = { files: { 'en_US/home.webp': A, 'en_US/panel.webp': A } };
  const gallery = ['home', 'panel', 'brandNew'];

  it("names new screens, and an entry's screens by its unit spec or its component", () => {
    const files = ['source/utils/libraryBackdrop.bs', 'components/SubtitlePanel.xml'];
    expect(suggestScreens({ files, entries, gallery, list })).toEqual({
      fresh: ['brandNew'],
      likely: [
        { screen: 'home', entry: 'library-backdrops' },
        { screen: 'panel', entry: 'panel' },
      ],
      unmatched: [],
    });
  });

  it('says which changed files no entry names', () => {
    const files = ['components/video/VideoPlayerView.bs', 'docs/x.md'];
    const result = suggestScreens({ files, entries, gallery, list });
    expect(result.unmatched).toEqual(['components/video/VideoPlayerView.bs']);
    expect(result.likely).toEqual([]);
  });
});

describe('the comment', () => {
  it('gives back the answer it was made from', () => {
    for (const answer of [
      { state: 'none', reason: 'A log line --> only', screens: [] },
      { state: 'later', screens: ['home', 'osd'] },
      { state: 'ready', screens: ['home'], source: A },
    ])
      expect(parseComment(renderComment(answer, 'tables'))).toEqual(answer);
  });

  it('is found only when someone with write access wrote it', () => {
    const body = renderComment({ state: 'none', reason: 'x' });
    const by = (association) => [{ id: 1, html_url: 'u', author_association: association, body }];
    expect(findComment(by('NONE'))).toBeNull();
    expect(findComment(by('MEMBER'))).toMatchObject({ id: 1, url: 'u' });
    expect(findComment([{ author_association: 'OWNER', body: 'Looks good' }])).toBeNull();
  });
});

describe('statusFor', () => {
  const files = ['components/home/Home.bs'];

  it('sets nothing on a pull request that cannot change a screen', () => {
    expect(statusFor({ files: ['docs/x.md'], answer: null })).toBeNull();
  });

  it('waits, visibly, for an answer, and asks nothing of a contributor', () => {
    expect(statusFor({ files, answer: null })).toMatchObject({ state: 'pending' });
    expect(statusFor({ files, answer: null }).description).toContain('Not answered');
    expect(statusFor({ files, answer: null, outside: true }).description).toContain('maintainer');
  });

  it("shows each answer, within GitHub's length limit", () => {
    const later = statusFor({ files, answer: { state: 'later', screens: ['osd'] } });
    expect(later).toEqual({ state: 'pending', description: 'On the way: osd' });
    const none = statusFor({ files, answer: { state: 'none', reason: 'x'.repeat(200) } });
    expect(none.state).toBe('success');
    expect(none.description).toHaveLength(140);
    const ready = { state: 'ready', screens: ['osd'] };
    expect(statusFor({ files, answer: ready }).description).toContain('Ready');
    expect(statusFor({ files, answer: ready, changedSince: true }).description).toContain(
      'changed after',
    );
  });
});
