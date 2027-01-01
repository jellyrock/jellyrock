/**
 * The pictures a pull request carries: which changes can show on screen, the committed list of
 * current pictures (docs/screenshots.json), the pull request's comment, and its status. Pure,
 * and Node built-ins only, because the status workflow runs it with no install.
 *
 * The list is what makes a merge publish: it names the version of every picture that is current,
 * and `scripts/screenshots-sync.js` makes jellyrock/screenshots match it after the merge.
 */

/** The committed list of current pictures, by path from the repository root. */
export const PICTURE_LIST = 'docs/screenshots.json';

/** The status GitHub shows on the pull request. Never a required one. */
export const STATUS_CONTEXT = 'Pictures';

/** The branch of jellyrock/screenshots that holds a pull request's pictures until it merges. */
export const PICTURE_BRANCH_PREFIX = 'pictures/';

/**
 * The branch of jellyrock/screenshots that holds the pictures shown only in a pull request, one
 * folder for each. It is never merged, and comments link to it by file name, so it stays.
 */
export const SHOWN_BRANCH = 'pr-pictures';

const APP_FOLDERS = ['components/', 'source/', 'images/', 'settings/'];
const APP_FILES = ['locale/custom/en_US.json', 'tests/rta/screens.js'];

/** Whether a changed file can change what a gallery screen looks like. */
export function canShowOnScreen(file) {
  return APP_FILES.includes(file) || APP_FOLDERS.some((folder) => file.startsWith(folder));
}

/** A file name that is safe as a git branch part and a folder: `fix/a b` gives `fix-a-b`. */
export function pictureSlug(branch) {
  return branch.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '');
}

/**
 * Whether the list owns a path of jellyrock/screenshots: a locale's images, the store frames and
 * the credits. That repository's own files, and the index and manifest generated there, are not.
 */
export function isListed(file) {
  return (
    file === 'CREDITS.md' ||
    /^[a-z]{2,3}(_[A-Za-z]+)?\/[A-Za-z0-9]+\.webp$/.test(file) ||
    /^store\/[a-z]{2,3}(_[A-Za-z]+)?\/[A-Za-z0-9]+\.(jpg|png)$/.test(file)
  );
}

const BLOB = /^[0-9a-f]{40}$/;

/** The list from its text. Throws one message that names every entry it cannot use. */
export function parseList(text) {
  let list;
  try {
    list = JSON.parse(text);
  } catch (e) {
    throw new Error(`${PICTURE_LIST} is not valid JSON: ${e.message}`, { cause: e });
  }
  const files = list?.files;
  if (!files || typeof files !== 'object' || !Object.keys(files).length) {
    throw new Error(`${PICTURE_LIST} lists no pictures`);
  }
  const bad = Object.entries(files).filter(([file, id]) => !isListed(file) || !BLOB.test(id));
  if (bad.length) {
    throw new Error(
      `${PICTURE_LIST} has entries it cannot use: ${bad.map(([file]) => file).join(', ')}`,
    );
  }
  return list;
}

/** The list's text: its files in order, one to a line, so two pull requests rarely conflict. */
export function formatList({ server, files }) {
  const sorted = Object.fromEntries(
    Object.keys(files)
      .sort()
      .map((file) => [file, files[file]]),
  );
  const list = {
    _comment:
      'The current version of every picture in jellyrock/screenshots, by git blob id. Written by ' +
      'npm run screenshots:pr; do not edit it by hand. How: docs/dev/rta-tests.md, "Screenshots".',
    ...(server ? { server } : {}),
    files: sorted,
  };
  return `${JSON.stringify(list, null, 2)}\n`;
}

/** The list with a pull request's pictures in it. `ids[file]` is each new version's blob id. */
export function updateList(list, { added, modified, deleted }, ids, server = list.server) {
  const files = { ...list.files };
  for (const file of [...added, ...modified]) if (isListed(file)) files[file] = ids[file];
  for (const file of deleted) delete files[file];
  return { server, files };
}

/** The changes in `git diff --name-status --no-renames -z` output, as path lists. */
export function parseNameStatus(z) {
  const out = { added: [], modified: [], deleted: [] };
  const parts = z.split('\0').filter(Boolean);
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const kind = parts[i] === 'A' ? 'added' : parts[i] === 'D' ? 'deleted' : 'modified';
    out[kind].push(parts[i + 1]);
  }
  return out;
}

const andMore = (names) =>
  names.length < 2
    ? names.join('')
    : names.length < 4
      ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
      : `${names[0]}, ${names[1]} and ${names.length - 2} more`;

/**
 * What a publish changes in the gallery, for its pull request and commit there: "Add nextEpisode,
 * update home and osd". A screen counts once whatever its languages, and is new or gone by its
 * gallery picture, since only some screens have the others.
 */
export function publishTitle({ added, modified, deleted }) {
  const screens = new Map();
  const note = (files, verb) => {
    for (const file of files.filter((f) => isListed(f) && f.includes('/'))) {
      const screen = file
        .split('/')
        .pop()
        .replace(/\.[^.]+$/, '');
      const gallery = file.startsWith('en_US/');
      if (gallery || !screens.has(screen)) screens.set(screen, gallery ? verb : 'update');
    }
  };
  note(added, 'add');
  note(modified, 'update');
  note(deleted, 'remove');
  const parts = ['add', 'update', 'remove'].flatMap((verb) => {
    const names = [...screens].filter(([, v]) => v === verb).map(([name]) => name);
    return names.length ? [`${verb} ${andMore(names)}`] : [];
  });
  const text = parts.join(', ') || 'update the gallery index';
  return text[0].toUpperCase() + text.slice(1);
}

const nameOf = (file) =>
  file
    .split('/')
    .pop()
    .replace(/(\.spec)?\.[^.]+$/, '')
    .toLowerCase();

/** Every string in a catalog entry's field, whatever its shape. */
const words = (value) =>
  value === null || value === undefined
    ? []
    : typeof value === 'object'
      ? Object.values(value).flatMap(words)
      : [String(value)];

/**
 * The screens a change may have changed: the gallery screens with no picture yet, which are
 * certain, and those of each feature catalog entry that names a changed file, by its component or
 * by its unit spec. A hint: `unmatched` holds the changed files no entry names.
 */
export function suggestScreens({ files, entries, gallery, list }) {
  const fresh = gallery.filter((name) => !Object.hasOwn(list.files, `en_US/${name}.webp`));
  const likely = new Map();
  const unmatched = [];
  for (const file of files.filter((f) => canShowOnScreen(f) && /\.(bs|xml)$/.test(f))) {
    const wanted = nameOf(file);
    const hits = entries.filter((entry) =>
      [...words(entry.components), ...words(entry.unit)].some((word) => nameOf(word) === wanted),
    );
    if (!hits.length) unmatched.push(file);
    for (const entry of hits) {
      for (const screen of Array.isArray(entry.screens) ? entry.screens : []) {
        if (gallery.includes(screen) && !fresh.includes(screen)) likely.set(screen, entry.id);
      }
    }
  }
  return { fresh, likely: [...likely].map(([screen, entry]) => ({ screen, entry })), unmatched };
}

const MARKER = '<!-- jellyrock-pictures ';

/** A file name from a picture's title, its side and its content: `osd-logo-after-1a2b3c4d.webp`. */
export function shownName(title, side, hash) {
  const slug = pictureSlug(title.toLowerCase()).slice(0, 60) || 'picture';
  return `${slug}-${side}-${hash.slice(0, 8)}.webp`;
}

/** The pictures with one added. The same title replaces the one it had, in its place. */
export function addShown(shown, picture) {
  const at = shown.findIndex((p) => p.title === picture.title);
  return at === -1 ? [...shown, picture] : shown.with(at, picture);
}

/** The part of a comment that holds the pictures shown only in this pull request. */
export function shownBody({ shown, repo, number }) {
  const url = (name) =>
    `https://raw.githubusercontent.com/${repo}/${SHOWN_BRANCH}/${number}/${name}`;
  const side = (label, name) => (name ? `${label}\n\n<img src="${url(name)}">\n\n` : '');
  const pictures = shown.map(
    ({ title, before, after }) =>
      `### ${title}\n\n${side('Before', before)}${side(before ? 'After' : 'New', after)}`,
  );
  return `These show the change only. They are not in the gallery.\n\n${pictures.join('')}`.trimEnd();
}

/**
 * The comment for an answer. `body` is the before and after tables, for a `ready` answer, and
 * `extra` is `shownBody()`, for one with pictures shown only here.
 */
export function renderComment(answer, body = '', extra = '') {
  const { state, reason, screens = [], source } = answer;
  // `-->` in a reason would end the marker early.
  const data = JSON.stringify({ state, reason, screens, source }).replaceAll('>', '\\u003e');
  const text = {
    none: `**Pictures:** not needed. ${reason}`,
    later: `**Pictures:** on the way, waiting for a Roku: ${screens.join(', ')}.`,
    ready: `## Pictures\n\nMerging this pull request publishes these.\n\n${body}`,
    shown: '## Pictures',
  }[state];
  const parts = [text.trimEnd(), extra.trimEnd()].filter(Boolean);
  return `${MARKER}${data} -->\n${parts.join('\n\n')}\n`;
}

/** The answer a comment holds, or null when it is not a pictures comment. */
export function parseComment(body) {
  const line = String(body ?? '').split('\n')[0];
  if (!line.startsWith(MARKER) || !line.trimEnd().endsWith('-->')) return null;
  try {
    const answer = JSON.parse(line.slice(MARKER.length, line.lastIndexOf('-->')));
    return ['none', 'later', 'ready', 'shown'].includes(answer.state) ? answer : null;
  } catch {
    return null;
  }
}

const TRUSTED = ['OWNER', 'MEMBER', 'COLLABORATOR'];

/** The pull request's pictures comment, `{ id, url, answer }`, from GitHub's comment list. */
export function findComment(comments) {
  for (const c of comments) {
    const answer = TRUSTED.includes(c.author_association) ? parseComment(c.body) : null;
    if (answer) return { id: c.id, url: c.html_url, answer };
  }
  return null;
}

const DESCRIPTION_LIMIT = 140;
const clip = (text) =>
  text.length <= DESCRIPTION_LIMIT ? text : `${text.slice(0, DESCRIPTION_LIMIT - 1)}…`;

/**
 * The status to show, or null for a pull request that cannot change a screen. `changedSince`:
 * app files changed after the pictures were taken. `outside`: its author cannot take them.
 */
export function statusFor({ files, answer, changedSince = false, outside = false }) {
  if (!answer) {
    if (!files.some(canShowOnScreen)) return null;
    return {
      state: 'pending',
      description: outside
        ? 'A maintainer adds pictures if this needs them. Nothing for you to do.'
        : 'Not answered: does this change what a screen looks like?',
    };
  }
  if (answer.state === 'later')
    return { state: 'pending', description: clip(`On the way: ${answer.screens.join(', ')}`) };
  if (answer.state === 'none')
    return { state: 'success', description: clip(`Not needed: ${answer.reason}`) };
  if (answer.state === 'shown')
    return { state: 'success', description: 'Shown in the comment; the gallery stays as it is' };
  return {
    state: 'success',
    description: changedSince
      ? 'Ready, but the app changed after they were taken'
      : 'Ready: before and after are in the comment',
  };
}
