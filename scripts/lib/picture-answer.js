/**
 * Whether a branch must say something about pictures, and what it said. The answer is kept in
 * the checkout's git directory, because it can be given before the pull request exists. Node
 * built-ins only, because the pull request check loads it with no install.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { canShowOnScreen } from './pr-pictures.js';

const git = (repoRoot, ...args) =>
  execFileSync('git', ['-C', repoRoot, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

const gitPath = (repoRoot, name) =>
  path.resolve(repoRoot, git(repoRoot, 'rev-parse', '--git-path', name));

const answerFile = (repoRoot) => gitPath(repoRoot, 'jellyrock-pictures.json');

/** Where the pictures shown only in a pull request wait, since it may not be open yet. */
export const shownFolder = (repoRoot) => gitPath(repoRoot, 'jellyrock-pictures-shown');

const branchOf = (repoRoot) => git(repoRoot, 'rev-parse', '--abbrev-ref', 'HEAD');

/** This branch's answer, or null. One given on another branch of the checkout does not count. */
export function readAnswer(repoRoot) {
  try {
    const { branch, answer } = JSON.parse(fs.readFileSync(answerFile(repoRoot), 'utf8'));
    return branch === branchOf(repoRoot) ? answer : null;
  } catch {
    return null;
  }
}

export function writeAnswer(repoRoot, answer) {
  const record = { branch: branchOf(repoRoot), answer };
  fs.writeFileSync(answerFile(repoRoot), `${JSON.stringify(record, null, 2)}\n`);
}

/** Whether the branch changes anything that can show on screen, with its changed files. */
export function answerNeeded(repoRoot, base = 'origin/main') {
  const files = git(repoRoot, 'diff', '--name-only', `${base}...HEAD`).split('\n').filter(Boolean);
  return { asked: files.some(canShowOnScreen), files };
}

/** Whether this machine can take pictures: `screenshots:setup` ran on it. */
export function canTakePictures() {
  try {
    execFileSync('git', ['config', '--global', '--get', 'jellyrock.screenshotsDir'], {
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}
