/**
 * A pull request's pictures from the folder they were taken into to the live gallery, with real
 * git repositories and a fake `gh`: scripts/screenshots-pr.js, then scripts/screenshots-sync.js.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gitSafeEnv } from './_helpers/git-env.js';
import { formatList, parseList } from '../../../scripts/lib/pr-pictures.js';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const GITHUB = 'git@github.com:jellyrock/screenshots';
const LIST = 'docs/screenshots.json';

let root;
let env;
let s;

const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' }).trim();
const write = (dir, file, text) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
};
const node = (script, ...args) =>
  spawnSync('node', [path.join(s.app, 'scripts', script), ...args], {
    cwd: s.app,
    env,
    encoding: 'utf8',
  });
const publish = () => {
  const r = node('screenshots-pr.js', 'publish');
  expect(r.stderr).toBe('');
  expect(r.status).toBe(0);
};
const list = () => parseList(fs.readFileSync(path.join(s.app, LIST), 'utf8')).files;
const calls = () => fs.readFileSync(s.log, 'utf8');
const live = (file) => git(s.bare, 'show', `main:${file}`);

/**
 * `gh`, for pull request 7 of the app, open once `open` exists. A merge moves the gallery's main
 * to the pull request's head: a squash leaves the same files.
 */
const FAKE_GH = `#!/bin/bash
echo "$*" >> "$LOG"
case "$1 $2" in
  "pr view")
    [ -e "$OPEN" ] || { echo 'no pull requests found' >&2; exit 1; }
    echo '{"number":7,"state":"OPEN"}'; exit ;;
  "pr create")
    while [ "$1" != --head ]; do shift; done
    echo "$2" > "$LOG.head"; echo https://github.com/jellyrock/screenshots/pull/9; exit ;;
  "pr merge") git -C "$BARE" branch -f main "$(cat "$LOG.head")"; exit ;;
esac
case "$*" in
  *"-X PUT"*contents/*)
    if [ -e "$LOG.busy" ]; then rm "$LOG.busy"; echo 'gh: is at x but expected y (HTTP 409)' >&2; exit 1; fi
    cat > "$LOG.up.$(basename "$4")" ;;
  *contents/*)
    name=$(basename "$2"); [ -e "$LOG.up.\${name%%\\?*}" ] || { echo 'gh: Not Found (HTTP 404)' >&2; exit 1; } ;;
  *statuses*) cat > "$LOG.status" ;;
  *"-X "*comments*) cat > "$LOG.comment"; echo '{"html_url":"https://github.com/c/1"}' ;;
  *issues/7/comments*)
    if [ -e "$LOG.comment" ]; then
      node -e 'const {body}=JSON.parse(require("fs").readFileSync(process.argv[1]));console.log(JSON.stringify([[{id:1,html_url:"https://github.com/c/1",author_association:"MEMBER",body}]]))' "$LOG.comment"
    else echo '[[]]'; fi ;;
  *pulls/7/files*) echo '[[{"filename":"components/home/Home.bs"}]]' ;;
  *pulls/7*) echo '{"user":{"type":"User"},"html_url":"u","head":{"sha":"abc","repo":{"full_name":"jellyrock/jellyrock"}}}' ;;
  *compare*) echo '{"files":[]}' ;;
esac
`;

/** A gallery with two pictures, and an app checkout on a branch that changes Home. */
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-pr-'));
  s = Object.fromEntries(
    ['bare', 'clone', 'app', 'bin', 'log', 'open'].map((name) => [name, path.join(root, name)]),
  );
  write(
    root,
    'gitconfig',
    `[user]\n\tname = T\n\temail = t@example.com\n[init]\n\tdefaultBranch = main\n` +
      `[jellyrock]\n\tscreenshotsDir = ${s.clone}\n`,
  );
  // origin keeps its real GitHub URL, and a fake ssh command serves it from the bare repo.
  write(root, 'fake-ssh', `#!/bin/bash\nservice=\${2%% *}\nexec "$service" "${s.bare}"\n`);
  write(s.bin, 'gh', FAKE_GH);
  for (const file of [path.join(root, 'fake-ssh'), path.join(s.bin, 'gh')])
    fs.chmodSync(file, 0o755);
  const gitExec = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim();
  env = {
    ...gitSafeEnv(process.env),
    GIT_CONFIG_GLOBAL: path.join(root, 'gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_SSH_COMMAND: path.join(root, 'fake-ssh'),
    XDG_STATE_HOME: path.join(root, 'state'),
    PATH: `${s.bin}:${gitExec}:${process.env.PATH}`,
    LOG: s.log,
    OPEN: s.open,
    BARE: s.bare,
  };
  git(root, 'init', '-q', '--bare', s.bare);
  git(root, 'clone', '-q', GITHUB, s.clone);
  write(s.clone, 'en_US/home.webp', 'home 1');
  write(s.clone, 'en_US/osd.webp', 'osd 1');
  git(s.clone, 'add', '-A');
  git(s.clone, 'commit', '-qm', 'init');
  git(s.clone, 'push', '-q', 'origin', 'main');

  // The app checkout runs the real scripts, with a list of its own.
  for (const dir of ['scripts', 'tests/rta', 'locale'])
    fs.cpSync(path.join(repoRoot, dir), path.join(s.app, dir), { recursive: true });
  fs.copyFileSync(path.join(repoRoot, 'package.json'), path.join(s.app, 'package.json'));
  fs.symlinkSync(path.join(repoRoot, 'node_modules'), path.join(s.app, 'node_modules'));
  const files = Object.fromEntries(
    ['en_US/home.webp', 'en_US/osd.webp'].map((f) => [f, git(s.clone, 'rev-parse', `HEAD:${f}`)]),
  );
  write(s.app, LIST, formatList({ files }));
  write(s.app, '.gitignore', 'node_modules\n');
  git(s.app, 'init', '-q');
  git(s.app, 'add', '-A');
  git(s.app, 'commit', '-qm', 'init');
  git(s.app, 'fetch', '-q', '.', 'HEAD:refs/remotes/origin/main');
  git(s.app, 'switch', '-qc', 'fix/home');
  write(s.app, 'components/home/Home.bs', "' changed");
  git(s.app, 'add', '-A');
  git(s.app, 'commit', '-qm', 'fix: Change Home');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** Stand in for a capture: the branch's folder, with these pictures in it. */
function take(pictures) {
  const code = `
    import { preparePictureFolder, recordCaptured, currentBranch } from './scripts/lib/picture-folder.js';
    const dir = preparePictureFolder(currentBranch('.'));
    recordCaptured(dir, { files: ${JSON.stringify(Object.keys(pictures))}, source: '${git(s.app, 'rev-parse', 'HEAD')}' });
    console.log(dir);`;
  const r = spawnSync('node', ['--input-type=module', '-e', code], {
    cwd: s.app,
    env,
    encoding: 'utf8',
  });
  expect(r.stderr).toBe('');
  for (const [file, text] of Object.entries(pictures)) write(r.stdout.trim(), file, text);
}

/** Merge the list as the app's main would hold it, then run the workflow's step. */
function sync() {
  git(s.app, 'commit', '-qm', 'fix: Change Home (#7)', '--', LIST);
  const checkout = path.join(root, 'ci');
  fs.rmSync(checkout, { recursive: true, force: true });
  git(root, 'clone', '-q', GITHUB, checkout);
  return node('screenshots-sync.js', checkout);
}
const syncs = () => {
  const r = sync();
  expect(r.status, r.stderr).toBe(0);
};

describe('a pull request with pictures', () => {
  it('shows them in one comment, and goes live only when the list is synced', () => {
    write(root, 'open', '');
    take({ 'en_US/home.webp': 'home 2' });
    publish();

    const { body } = JSON.parse(fs.readFileSync(`${s.log}.comment`, 'utf8'));
    const [before, after] = [...body.matchAll(/screenshots\/([0-9a-f]{40})\/en_US\/home\.webp/g)];
    expect(git(s.bare, 'show', `${before[1]}:en_US/home.webp`)).toBe('home 1');
    expect(git(s.bare, 'show', `${after[1]}:en_US/home.webp`)).toBe('home 2');
    expect(JSON.parse(fs.readFileSync(`${s.log}.status`, 'utf8'))).toMatchObject({
      state: 'success',
      context: 'Pictures',
    });
    expect(live('en_US/home.webp')).toBe('home 1');

    syncs();
    expect(live('en_US/home.webp')).toBe('home 2');
    expect(live('en_US/osd.webp')).toBe('osd 1');
    expect(calls()).toContain('--title Update home (jellyrock/jellyrock#7)');
    expect(calls()).toContain('--body From "fix: Change Home", jellyrock/jellyrock@');
    // Its branch is gone, and the live history still holds the commit the comment shows.
    expect(git(s.bare, 'for-each-ref', 'refs/heads/pictures')).toBe('');
    expect(git(s.bare, 'branch', '--contains', after[1])).toContain('main');
  });

  it('updates the same comment when a picture is taken again', () => {
    write(root, 'open', '');
    take({ 'en_US/home.webp': 'home 2' });
    publish();
    take({ 'en_US/home.webp': 'home 3' });
    publish();
    expect(calls().match(/-X POST \S+issues\/7\/comments/g)).toHaveLength(1);
    expect(calls().match(/-X PATCH \S+issues\/comments\/1/g)).toHaveLength(1);
    syncs();
    expect(live('en_US/home.webp')).toBe('home 3');
  });

  it('says the oldest commit its pictures show, so a later app change is never hidden', () => {
    write(root, 'open', '');
    const first = git(s.app, 'rev-parse', 'HEAD');
    take({ 'en_US/osd.webp': 'osd 2' });
    write(s.app, 'components/home/Home.bs', "' changed again");
    env.GIT_COMMITTER_DATE = '2035-01-01T00:00:00Z';
    git(s.app, 'commit', '-qam', 'fix: Change Home again');
    take({ 'en_US/home.webp': 'home 2' });
    publish();
    const { body } = JSON.parse(fs.readFileSync(`${s.log}.comment`, 'utf8'));
    expect(body).toContain(`"source":"${first}"`);
  });

  it('puts the old picture back when the list is reverted', () => {
    const before = fs.readFileSync(path.join(s.app, LIST), 'utf8');
    take({ 'en_US/home.webp': 'home 2', 'en_US/extra.webp': 'extra 1' });
    publish();
    syncs();
    expect(live('en_US/extra.webp')).toBe('extra 1');
    write(s.app, LIST, before);
    syncs();
    expect(live('en_US/home.webp')).toBe('home 1');
    expect(() => live('en_US/extra.webp')).toThrow();
  });

  it("keeps two branches' pictures apart", () => {
    take({ 'en_US/home.webp': 'home 2' });
    publish();
    git(s.app, 'restore', LIST);
    git(s.app, 'switch', '-qc', 'fix/osd');
    take({ 'en_US/osd.webp': 'osd 2' });
    publish();
    expect(list()['en_US/home.webp']).toBe(git(s.clone, 'rev-parse', 'main:en_US/home.webp'));
    syncs();
    expect(live('en_US/osd.webp')).toBe('osd 2');
    expect(live('en_US/home.webp')).toBe('home 1');
    const left = git(s.bare, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/pictures');
    expect(left).toBe('pictures/fix-home');
  });

  it('fails, and publishes nothing, when a listed version does not exist', () => {
    const files = { ...list(), 'en_US/home.webp': 'f'.repeat(40) };
    write(s.app, LIST, formatList({ files }));
    const synced = sync();
    expect(synced.status).toBe(1);
    expect(synced.stderr).toContain('does not have the listed version of: en_US/home.webp');
    expect(live('en_US/home.webp')).toBe('home 1');
  });
});

describe('a change the gallery does not show', () => {
  const comment = () => JSON.parse(fs.readFileSync(`${s.log}.comment`, 'utf8')).body;
  const show = (...args) => node('screenshots-pr.js', 'show', ...args);
  const uploads = () => calls().match(/-X PUT \S+/g) ?? [];
  let old;
  let now;
  beforeEach(async () => {
    [old, now] = [path.join(root, 'old.png'), path.join(root, 'new.png')];
    const flat = (background) =>
      sharp({ create: { width: 8, height: 8, channels: 3, background } });
    await flat('#000').png().toFile(old);
    await flat('#fff').png().toFile(now);
  });

  it('is kept until the pull request is open, then uploaded once and shown', async () => {
    const first = show('--title=Logo', `--before=${old}`, `--after=${now}`);
    expect(first.stderr).toBe('');
    expect(first.stdout).toContain('No pull request is open yet');
    write(root, 'open', '');
    expect(node('screenshots-pr.js', 'comment').stderr).toBe('');
    expect(node('screenshots-pr.js', 'comment').status).toBe(0);
    expect(uploads()).toHaveLength(2);

    const [, name] = comment().match(/pr-pictures\/7\/(logo-after-[0-9a-f]{8}\.webp)/);
    const sent = JSON.parse(fs.readFileSync(`${s.log}.up.${name}`, 'utf8'));
    expect(sent).toMatchObject({
      branch: 'pr-pictures',
      message: 'Pictures for jellyrock/jellyrock#7',
    });
    const image = await sharp(Buffer.from(sent.content, 'base64')).metadata();
    expect(image).toMatchObject({ format: 'webp', width: 8 });
    expect(JSON.parse(fs.readFileSync(`${s.log}.status`, 'utf8')).state).toBe('success');
    expect(git(s.app, 'status', '--porcelain')).toBe('');
  });

  it('tries an upload again when another one moved the branch', () => {
    write(root, 'open', '');
    write(root, 'log.busy', '');
    const r = show('--title=Logo', `--after=${now}`);
    expect(r.stderr).toBe('');
    expect(uploads()).toHaveLength(2);
    expect(comment()).toContain('### Logo');
  });

  it('stays beside gallery pictures, in either order', () => {
    write(root, 'open', '');
    expect(show('--title=Logo', `--after=${now}`).status).toBe(0);
    take({ 'en_US/home.webp': 'home 2' });
    publish();
    expect(show('--title=Trickplay', `--after=${now}`).status).toBe(0);
    for (const text of ['Merging this pull request publishes these', '### Logo', '### Trickplay'])
      expect(comment()).toContain(text);
    expect(comment()).toContain('"state":"ready"');
  });

  it('can be taken out again, but not when it is the whole answer', () => {
    write(root, 'open', '');
    show('--title=Logo', `--after=${now}`);
    expect(show('--remove=Logo').status).toBe(1);
    show('--title=Trickplay', `--after=${now}`);
    expect(show('--remove=Logo').status).toBe(0);
    expect(comment()).not.toContain('### Logo');
    expect(show('--remove=Logo').stderr).toContain('No picture here is titled "Logo"');
  });

  it('is refused without a title, a picture or a file that exists', () => {
    expect(show(`--after=${now}`).status).toBe(1);
    expect(show('--title=Logo').status).toBe(1);
    expect(show('--title=Logo', '--after=missing.png').stderr).toContain('no file missing.png');
  });
});

describe('an answer given before the pull request is open', () => {
  it('is kept, and posted with `comment` once it is', () => {
    const none = node('screenshots-pr.js', 'none', '--reason=Only a log line changes');
    expect(none.status).toBe(0);
    expect(none.stdout).toContain('No pull request is open yet');
    write(root, 'open', '');
    expect(node('screenshots-pr.js', 'comment').status).toBe(0);
    expect(fs.readFileSync(`${s.log}.comment`, 'utf8')).toContain('Only a log line changes');
  });

  it('is refused with no reason or no screens', () => {
    expect(node('screenshots-pr.js', 'none').status).toBe(1);
    expect(node('screenshots-pr.js', 'later').status).toBe(1);
  });

  it('is what the pull request check asks for, only where pictures can be taken', () => {
    const body = path.join(root, 'body.md');
    write(root, 'body.md', '# Overview\nChanges Home.\n\n## Changes\n- Home\n');
    const check = () =>
      node('lint/pr-body-check.js', '--pr-title', 'fix: Change Home', '--body-file', body);
    const refused = check();
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain('npm run screenshots:pr');
    expect(node('screenshots-pr.js', 'later', '--screens=home').status).toBe(0);
    expect(check().status).toBe(0);
    git(s.app, 'switch', '-qc', 'fix/other');
    expect(check().status).toBe(1);
    git(root, 'config', '--global', '--unset', 'jellyrock.screenshotsDir');
    expect(check().status).toBe(0);
  });
});
