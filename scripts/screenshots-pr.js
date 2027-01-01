/**
 * scripts/screenshots-pr.js: a pull request's pictures, answered for and shown in one comment.
 *
 *   npm run screenshots:pr                              # what this branch may need, and its answer
 *   npm run screenshots:pr -- publish                   # upload what was taken, update the list
 *   npm run screenshots:pr -- later --screens=home,osd  # they are coming, waiting for a Roku
 *   npm run screenshots:pr -- show --title="..." --before=a.png --after=b.png
 *                                                       # a change the gallery doesn't show
 *   npm run screenshots:pr -- show --remove="..."       # take one of those out, by its title
 *   npm run screenshots:pr -- none --reason="..."       # nobody can see a difference, and why
 *   npm run screenshots:pr -- comment                   # post the answer, once the PR is open
 *
 * Each of them posts too when the pull request is open. An answer given before that waits in the
 * checkout's git directory. What `publish` sends goes to the pull request's own branch of
 * jellyrock/screenshots, and merging makes it live (screenshots-sync.js). What `show` sends goes
 * to a shared branch there that is never merged, beside any other answer but `none`.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  GALLERY_WEBP,
  SCREENSHOTS_REPO,
  galleryScreens,
  publishBody,
  runGit,
} from './lib/screenshot-gallery.js';
import { currentBranch, pictureFolder, readCaptured } from './lib/picture-folder.js';
import {
  PICTURE_BRANCH_PREFIX,
  PICTURE_LIST,
  addShown,
  formatList,
  isListed,
  parseList,
  parseNameStatus,
  pictureSlug,
  renderComment,
  shownBody,
  shownName,
  suggestScreens,
  updateList,
} from './lib/pr-pictures.js';
import { gh, putComment, refreshStatus, uploadShown } from './lib/pr-pictures-github.js';
import { answerNeeded, readAnswer, shownFolder, writeAnswer } from './lib/picture-answer.js';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const GALLERY_LOCALE = 'en_US';

function fail(message) {
  console.error(message);
  process.exit(1);
}

const option = (name) => {
  const prefix = `--${name}=`;
  return process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length) ?? '';
};

/** The branch's open pull request number, or null. */
function openPull() {
  try {
    const pull = JSON.parse(gh(['pr', 'view', '--json', 'number,state']));
    return pull.state === 'OPEN' ? pull.number : null;
  } catch (e) {
    if (/no pull requests found/i.test(e.stderr ?? '')) return null;
    throw e;
  }
}

/** Post the answer when the pull request is open, else say when it will be. */
async function post(answer) {
  const number = openPull();
  if (!number) {
    console.log('No pull request is open yet. Once it is: npm run screenshots:pr -- comment');
    return;
  }
  const body = answer.state === 'ready' ? publishBody({ ...answer, repo: SCREENSHOTS_REPO }) : '';
  const shown = answer.shown ?? [];
  for (const name of shown.flatMap((p) => [p.before, p.after]).filter(Boolean)) {
    const bytes = fs.readFileSync(path.join(shownFolder(repoRoot), name));
    await uploadShown(SCREENSHOTS_REPO, `${number}/${name}`, bytes);
  }
  const extra = shown.length ? shownBody({ shown, repo: SCREENSHOTS_REPO, number }) : '';
  console.log(putComment(number, renderComment(answer, body, extra)));
  const status = refreshStatus(number);
  if (status) console.log(`Status: ${status.description}`);
}

async function answerWith(answer) {
  writeAnswer(repoRoot, answer);
  await post(answer);
}

/** The pictures this branch shows only in its pull request: another answer keeps them. */
const shownSoFar = () => readAnswer(repoRoot)?.shown ?? [];

/** Encode one side of a picture as the gallery does, and keep it until it is posted. */
async function keepShown(title, side, file) {
  const { default: sharp } = await import('sharp');
  const bytes = await sharp(file).webp(GALLERY_WEBP).toBuffer();
  const hash = crypto.createHash('sha256').update(bytes).digest('hex');
  const name = shownName(title, side, hash);
  fs.mkdirSync(shownFolder(repoRoot), { recursive: true });
  fs.writeFileSync(path.join(shownFolder(repoRoot), name), bytes);
  return name;
}

async function showChange() {
  const [title, before, after] = ['title', 'before', 'after'].map(option);
  const remove = option('remove');
  let shown = shownSoFar();
  if (remove) {
    if (!shown.some((p) => p.title === remove)) fail(`No picture here is titled "${remove}".`);
    shown = shown.filter((p) => p.title !== remove);
  } else {
    if (!title || !after) {
      fail(
        'Give a title and the picture: show --title="<what it shows>" --before=<file> ' +
          '--after=<file>. Leave --before out for something new.',
      );
    }
    for (const file of [before, after].filter(Boolean)) {
      if (!fs.existsSync(file)) fail(`There is no file ${file}`);
    }
    const picture = { title, after: await keepShown(title, 'after', after) };
    if (before) picture.before = await keepShown(title, 'before', before);
    shown = addShown(shown, picture);
  }
  const answer = readAnswer(repoRoot);
  const beside = ['ready', 'later'].includes(answer?.state);
  if (!shown.length && !beside) {
    fail('That is the only picture. Show another first, or answer with publish, later or none.');
  }
  return answerWith({ ...(beside ? answer : { state: 'shown' }), shown });
}

async function overview() {
  const [{ SCREENS }, { readGroups }, { load }] = await Promise.all([
    import('../tests/rta/screens.js'),
    import('./lib/feature-catalog.js'),
    import('js-yaml'),
  ]);
  const { asked, files } = answerNeeded(repoRoot);
  if (!asked) {
    console.log('Pictures: no changed file can show on screen, so there is nothing to answer.');
    return;
  }
  const { fresh, likely, unmatched } = suggestScreens({
    files,
    entries: readGroups(repoRoot).flatMap((group) => load(group.text)),
    gallery: galleryScreens(SCREENS).map((s) => s.name),
    list: parseList(fs.readFileSync(path.join(repoRoot, PICTURE_LIST), 'utf8')),
  });
  if (fresh.length) console.log(`New screens, with no picture yet: ${fresh.join(', ')}`);
  if (likely.length) {
    console.log('Screens the feature catalog links to a changed file:');
    for (const { screen, entry } of likely) console.log(`  ${screen}  (${entry})`);
  }
  if (unmatched.length) {
    console.log('Changed files the catalog links to no screen, so judge these yourself:');
    for (const file of unmatched) console.log(`  ${file}`);
  }
  const answer = readAnswer(repoRoot);
  console.log(`\nAnswer so far: ${answer ? answer.state : 'none given'}`);
  if (!answer) {
    console.log(
      'Take the pictures that changed, look at each, then publish them:\n' +
        '  npm run screenshots:capture -- --screens=<names>\n' +
        '  npm run screenshots:pr -- publish\n' +
        'When a reviewer could see a difference that those pictures do not show, such as at 720p:\n' +
        '  npm run screenshots:pr -- show --title="<what it shows>" --before=<file> --after=<file>\n' +
        'Or, when nobody could see a difference, say why:\n' +
        '  npm run screenshots:pr -- none --reason="<why>"',
    );
  }
}

/** The oldest app commit the pictures were taken from: a later app change may miss from one. */
function oldestSource(sources) {
  const known = [...new Set(sources.filter(Boolean))];
  if (!known.length) return null;
  try {
    const args = ['log', '--no-walk=sorted', '--format=%H', ...known];
    return runGit(['-C', repoRoot, ...args])
      .split('\n')
      .at(-1);
  } catch {
    return known[0]; // one is gone from this checkout, after a rebase for example
  }
}

function publish() {
  const branch = currentBranch(repoRoot);
  const dir = pictureFolder(branch);
  if (!fs.existsSync(dir)) {
    fail('No pictures were taken for this branch. Run: npm run screenshots:capture');
  }
  const git = (...args) => runGit(['-C', dir, ...args]);
  const remote = `${PICTURE_BRANCH_PREFIX}${pictureSlug(branch)}`;
  const captured = readCaptured(dir);

  git('add', '-A');
  if (git('status', '--porcelain')) {
    const previous = git('rev-parse', 'HEAD');
    git('commit', '-m', `Pictures for ${branch}`);
    try {
      git('push', 'origin', `HEAD:refs/heads/${remote}`);
    } catch (e) {
      // Left as it was found, so the next publish sends the same pictures.
      git('reset', '--soft', previous);
      throw e;
    }
  }
  const headSha = git('rev-parse', 'HEAD');
  const baseSha = git('merge-base', 'origin/main', 'HEAD');
  const changes = parseNameStatus(
    execFileSync(
      'git',
      ['-C', dir, 'diff', '--name-status', '--no-renames', '-z', baseSha, headSha],
      { encoding: 'utf8' },
    ),
  );
  const changed = [...changes.added, ...changes.modified];
  if (!changed.length && !changes.deleted.length) {
    fail(
      'The pictures are the same as the live ones, so there is nothing to publish. If nothing on ' +
        'screen changed: npm run screenshots:pr -- none --reason="<why>"',
    );
  }
  const images = changed.filter((file) => file.endsWith('.webp'));
  const source = oldestSource(images.map((file) => captured.files[file]));
  const ids = Object.fromEntries(
    changed.filter(isListed).map((file) => [file, git('rev-parse', `HEAD:${file}`)]),
  );
  const listFile = path.join(repoRoot, PICTURE_LIST);
  const list = parseList(fs.readFileSync(listFile, 'utf8'));
  fs.writeFileSync(listFile, formatList(updateList(list, changes, ids, captured.server)));
  console.log(`Updated ${PICTURE_LIST}. Commit it with the change and push.`);

  const screens = [...new Set(images.map((file) => path.posix.basename(file, '.webp')))];
  return answerWith({
    state: 'ready',
    screens,
    source,
    baseSha,
    headSha,
    changes,
    sourceRef: source?.slice(0, 9) ?? 'an unknown commit',
    galleryLocale: GALLERY_LOCALE,
    shown: shownSoFar(),
  });
}

async function main() {
  const command = process.argv[2];
  if (!command) return overview();
  if (command === 'publish') return publish();
  if (command === 'show') return showChange();
  if (command === 'later') {
    const screens = option('screens').split(',').filter(Boolean);
    if (!screens.length) fail('Name the screens that are coming: later --screens=home,osd');
    return answerWith({ state: 'later', screens, shown: shownSoFar() });
  }
  if (command === 'none') {
    const reason = option('reason').replace(/\s+/g, ' ').trim();
    if (!reason) fail('Say why nobody could see a difference: none --reason="<why>"');
    return answerWith({ state: 'none', reason });
  }
  if (command === 'comment') {
    const answer = readAnswer(repoRoot);
    if (answer) return post(answer);
    if (answerNeeded(repoRoot).asked) fail('Nothing is answered yet. Run: npm run screenshots:pr');
    console.log('Pictures: nothing to answer, so no comment.');
    return;
  }
  fail(`Unknown command "${command}". It is one of: publish, show, later, none, comment.`);
}

try {
  await main();
} catch (e) {
  fail(e.stderr ? `${e.message}\n${e.stderr}` : e.message);
}
