/**
 * The GitHub calls behind a pull request's pictures, through the `gh` CLI: its comment and its
 * status. The local command and the status workflow both use these, so both show the same answer.
 */
import { execFileSync } from 'node:child_process';
import { STATUS_CONTEXT, canShowOnScreen, findComment, statusFor } from './pr-pictures.js';

export const APP_REPO = 'jellyrock/jellyrock';

/** Runs gh and returns its stdout; `input` goes in on stdin. Throws when gh fails. */
export function gh(args, input = undefined) {
  return execFileSync('gh', args, {
    encoding: 'utf8',
    input,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

/** Every item of a paged list. */
const list = (path) => JSON.parse(gh(['api', '--paginate', '--slurp', path])).flat();

export const pullComments = (n) => list(`repos/${APP_REPO}/issues/${n}/comments?per_page=100`);

/** Create the pull request's pictures comment, or replace the text of the one it has. */
export function putComment(n, body) {
  const existing = findComment(pullComments(n));
  const [method, path] = existing
    ? ['PATCH', `repos/${APP_REPO}/issues/comments/${existing.id}`]
    : ['POST', `repos/${APP_REPO}/issues/${n}/comments`];
  return JSON.parse(gh(['api', '-X', method, path, '--input', '-'], JSON.stringify({ body })))
    .html_url;
}

/** Whether app files changed after `source`. False when GitHub no longer has that commit. */
function appChangedSince(source, head) {
  if (!source || source === head) return false;
  try {
    const { files = [] } = JSON.parse(gh(['api', `repos/${APP_REPO}/compare/${source}...${head}`]));
    return files.some((f) => canShowOnScreen(f.filename));
  } catch {
    return false;
  }
}

/** Read the pull request and set its status. Returns the status, or null when it needs none. */
export function refreshStatus(n) {
  const pull = JSON.parse(gh(['api', `repos/${APP_REPO}/pulls/${n}`]));
  if (pull.user.type === 'Bot') return null;
  const files = list(`repos/${APP_REPO}/pulls/${n}/files?per_page=100`).map((f) => f.filename);
  const found = findComment(pullComments(n));
  const status = statusFor({
    files,
    answer: found?.answer,
    changedSince: appChangedSince(found?.answer.source, pull.head.sha),
    outside: pull.head.repo?.full_name !== APP_REPO,
  });
  if (!status) return null;
  gh(
    ['api', '-X', 'POST', `repos/${APP_REPO}/statuses/${pull.head.sha}`, '--input', '-'],
    JSON.stringify({
      ...status,
      context: STATUS_CONTEXT,
      target_url: found?.url ?? pull.html_url,
    }),
  );
  return status;
}
