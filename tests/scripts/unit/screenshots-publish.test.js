import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gitSafeEnv } from './_helpers/git-env.js';

const script = path.resolve(import.meta.dirname, '../../../scripts/screenshots-publish.js');
const GITHUB = 'git@github.com:jellyrock/screenshots';

let root;
let env;
const git = (cwd, ...args) =>
  execFileSync('git', args, {
    cwd,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
const write = (dir, file, text) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
};

/** A bare origin, a clone on main with one webp, and a fake gh that records its calls. */
function scratch(openPrs, { disjoint = false } = {}) {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-publish-'));
  const bare = path.join(root, 'origin.git');
  const clone = path.join(root, 'clone');
  const bin = path.join(root, 'bin');
  const log = path.join(root, 'gh.log');
  fs.mkdirSync(bin);
  const globalConfig = path.join(root, 'gitconfig');
  fs.writeFileSync(
    globalConfig,
    `[user]\n\tname = T\n\temail = t@example.com\n[init]\n\tdefaultBranch = main\n` +
      `[jellyrock]\n\tscreenshotsDir = ${clone}\n`,
  );
  // `git remote get-url` expands insteadOf, so origin keeps its real GitHub ssh URL and a fake
  // ssh command serves it from the bare repo.
  const ssh = path.join(root, 'fake-ssh');
  fs.writeFileSync(
    ssh,
    `#!/bin/bash\n# $1 is the host, $2 the command, such as: git-upload-pack 'jellyrock/screenshots'\n` +
      `service=\${2%% *}\nexec "$service" "${bare}"\n`,
    { mode: 0o755 },
  );
  env = {
    ...gitSafeEnv(process.env),
    GIT_CONFIG_GLOBAL: globalConfig,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_SSH_COMMAND: ssh,
    PATH: `${execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim()}:${process.env.PATH}`,
  };
  git(root, 'init', '--bare', bare);
  git(root, 'clone', GITHUB, clone);
  write(clone, 'screenshots.json', '{"galleryLocale":"en_US"}\n');
  write(clone, 'en_US/home.webp', 'v1');
  git(clone, 'add', '-A');
  git(clone, 'commit', '-m', 'init');
  git(clone, 'push', 'origin', 'main');
  // An earlier publish: pushed branch, still present locally.
  git(clone, 'switch', '-c', 'refresh/2026-12-07-0338');
  write(clone, 'en_US/home.webp', 'v2');
  git(clone, 'commit', '-am', 'Refresh screenshots');
  git(clone, 'push', '-u', 'origin', 'refresh/2026-12-07-0338');
  git(clone, 'switch', 'main');
  // The new capture: uncommitted, touching the same file the branch changed.
  if (disjoint) {
    // The branch changed a.webp; the capture leaves a.webp as on main and adds b.webp.
    write(clone, 'en_US/home.webp', 'v1');
    write(clone, 'en_US/b.webp', 'b1');
  } else {
    write(clone, 'en_US/home.webp', 'v3');
  }
  fs.writeFileSync(
    path.join(bin, 'gh'),
    `#!/bin/bash\necho "$@" >> "${log}"\n` +
      `if [ "$1 $2" = "pr list" ]; then echo '${JSON.stringify(openPrs)}'; fi\n` +
      `if [ "$1 $2" = "pr create" ]; then echo https://github.com/jellyrock/screenshots/pull/9; fi\n`,
    { mode: 0o755 },
  );
  return { bare, clone, bin, log };
}

const run = (s, extra = []) =>
  spawnSync('node', [script, ...extra], {
    env: { ...env, PATH: `${s.bin}:${process.env.PATH}` },
    encoding: 'utf8',
  });

beforeEach(() => {
  root = null;
});
afterEach(() => {
  if (root) fs.rmSync(root, { recursive: true, force: true });
});

describe('screenshots-publish with an open refresh PR', () => {
  it('commits onto the PR branch, rewrites its body and leaves the clone clean on main', () => {
    const pr = {
      number: 4,
      headRefName: 'refresh/2026-12-07-0338',
      url: 'https://github.com/jellyrock/screenshots/pull/4',
    };
    const s = scratch([pr]);
    const before = Number(git(s.bare, 'rev-list', '--count', pr.headRefName));
    const result = run(s);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('https://github.com/jellyrock/screenshots/pull/4');
    expect(Number(git(s.bare, 'rev-list', '--count', pr.headRefName))).toBe(before + 1);
    expect(git(s.bare, 'show', `${pr.headRefName}:en_US/home.webp`)).toBe('v3');
    const calls = fs.readFileSync(s.log, 'utf8');
    expect(calls).toMatch(/pr edit 4 -R jellyrock\/screenshots --body-file \S+body\.md/);
    expect(calls).not.toContain('pr create');
    expect(git(s.clone, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
    expect(git(s.clone, 'status', '--porcelain')).toBe('');
    expect(git(s.clone, 'stash', 'list')).toBe('');
  });

  it('makes the branch equal the capture when the capture touches different files', () => {
    const pr = { number: 4, headRefName: 'refresh/2026-12-07-0338', url: `${GITHUB}/pull/4` };
    const s = scratch([pr], { disjoint: true });
    const result = run(s);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    // home.webp stands for a.webp: changed on the branch, equal to main in the capture.
    expect(git(s.bare, 'show', `${pr.headRefName}:en_US/home.webp`)).toBe('v1');
    expect(git(s.bare, 'show', `${pr.headRefName}:en_US/b.webp`)).toBe('b1');
    expect(git(s.clone, 'status', '--porcelain')).toBe('');
    expect(git(s.clone, 'stash', 'list')).toBe('');
  });

  it('dry run names the PR it would update and changes nothing', () => {
    const pr = {
      number: 4,
      headRefName: 'refresh/2026-12-07-0338',
      url: 'https://github.com/jellyrock/screenshots/pull/4',
    };
    const s = scratch([pr]);
    const result = run(s, ['--dry-run']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Would update PR #4');
    expect(git(s.clone, 'status', '--porcelain')).toContain('home.webp');
  });
});

describe('screenshots-publish with no open refresh PR', () => {
  it('opens a new PR from a new branch', () => {
    const s = scratch([]);
    const result = run(s);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const calls = fs.readFileSync(s.log, 'utf8');
    expect(calls).toMatch(/pr create -R jellyrock\/screenshots --base main --head refresh\/\d{4}-/);
    expect(calls).not.toContain('pr edit');
    expect(git(s.clone, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
  });
});
