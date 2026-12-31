/**
 * Fail a PR whose title has no changelog type, that adds a feature the feature catalog does
 * not show, or whose description is still a blank template.
 *
 * ## The title
 *
 * The title becomes the first line of the squash commit, and its type (`fix:`, `feat:`
 * …) is what places the change in CHANGELOG.md (`scripts/lib/pr-title.js`). A title
 * without one lands in Changed whatever it is, so it is held to the form here, while
 * the author can still retitle. This runs for every PR a person writes (a
 * `documentation`-labeled PR skips the description check below but its title still
 * reaches the changelog), and skips only bot PRs and generated release branches.
 *
 * ## The feature catalog
 *
 * A PR whose type lands in the changelog's Added section must change a group's file in
 * the feature catalog (docs/dev/definition-of-done.md), or say why not in its
 * description, on a line of its own:
 *
 *   No catalog change: Nothing shows until the player uses it
 *
 * The description becomes the commit message, so the reason stays in `git log`.
 *
 * Its entries also must not newly owe what a feature ships with
 * (scripts/lib/feature-gaps.js). That part reads YAML, so it needs the installed packages:
 * the workflow runs `npm ci` first when `--adds-feature` says the title is a feature's.
 *
 * ## Why this is a gate rather than a review habit
 *
 * The repo merges squash-only with `squash_merge_commit_message=PR_BODY`, so a PR
 * description is not a courtesy to reviewers: it is the **permanent commit message**
 * of everything that lands on `main`. An unfilled template therefore does not produce
 * a thin PR page that someone might nag about; it produces a commit whose whole body
 * reads `-` and `[ ] None`, forever, and nothing downstream can recover what the
 * author knew at the time.
 *
 * That failure is silent by construction: the PR still merges, CI is still green, and
 * the loss only surfaces months later when someone runs `git log` against a line they
 * do not understand. A red check at PR time is the only point where it is cheap.
 *
 * ## What it does not do
 *
 * It does not judge prose quality, length, or whether the description is *true*: a
 * lint cannot, and pretending otherwise would make it a nuisance that gets skipped.
 * It asserts only that each section the template ships was actually answered, which
 * is the part a machine can check and the part that actually goes blank.
 *
 * ## The pictures
 *
 * With `--body-file`, on a machine that takes pictures, a branch that changes app files must
 * have an answer from `npm run screenshots:pr`: taken, on the way, or not needed.
 *
 * ## Issue references to other repositories
 *
 * GitHub links a bare `#N` to THIS repo's issue N, and links another repo's only as
 * `owner/repo#N` (or a URL). So the shorthand `jellyfin#17107` renders as plain text
 * (#940, #1000, #1002) and `jellyfin-roku-legacy PR #669` links to our unrelated #669
 * (#1016), both permanently, in the squash commit. The shorthand is decidable from the
 * text alone, so it FAILS here. Whether a bare `#N` means ours is a judgment, so it
 * does not: `--list-refs` (run by hand or by a PR skill) resolves every reference
 * against GitHub and prints each one's title for a person to confirm.
 *
 * ## Skips
 *
 * Bot PRs (Renovate, the release app) and generated release branches skip both checks:
 * nobody typed their title or description. The description check also skips the PRs `shouldSkip()` names (the
 * `dependencies`, `documentation`, `docs-only`, `ci`, `automated` and `chore-only`
 * labels, and dependency-bump, Weblate and `chore(agents):` titles).
 *
 * Usage:
 *   PR_BODY="$BODY" node scripts/lint/pr-body-check.js \
 *     --pr-title "..." --pr-author "..." --pr-labels "a,b" --pr-head-ref "..." --base main
 *
 *   # Check a rendered body before posting it (by hand or a PR skill); same checks as CI.
 *   node scripts/lint/pr-body-check.js --pr-title "..." --body-file body.md
 *
 *   # Print `feature=true` when the title adds a feature, else `feature=false`.
 *   node scripts/lint/pr-body-check.js --adds-feature --pr-title "..."
 *
 *   # List every issue reference with its resolved title (needs `gh`); body on stdin.
 *   node scripts/lint/pr-body-check.js --list-refs --pr-title "..." < body.md
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { CATALOG_DIR, FEATURE_GROUPS, groupFile } from '../lib/feature-groups.js';
import { changelogSection, describeTypes, titleProblems } from '../lib/pr-title.js';

const { branchFiles } = createRequire(import.meta.url)('../lib/changed-files.cjs');

/** Head branches whose body is generated rather than authored. */
const SKIP_HEAD_REF_PATTERNS = [/^release[-/]/i, /^renovate\//i, /^dependabot\//i];

/** Labels of PRs whose description is generated or not worth a written summary. */
const SKIP_LABELS = new Set([
  'dependencies',
  'documentation',
  'docs-only',
  'ci',
  'automated',
  'chore-only',
]);

/** Bot authors. */
const SKIP_AUTHOR_PATTERNS = [
  /^app\/dependabot/i,
  /^app\/renovate/i,
  /^app\/jellyrock/i,
  /^dependabot(\[bot\])?$/i,
  /^renovate(\[bot\])?$/i,
  /^jellyrock(\[bot\])?$/i,
];

/** Titles of PRs whose description is generated: dependency bumps, Weblate syncs, shared tooling. */
const SKIP_TITLE_PATTERNS = [
  /^chore\(deps[):]/i,
  /^chore:?\s*\(deps\)/i,
  /^build\(deps[):]/i,
  /^chore:\s*bump\b/i,
  /^chore:?\s*sync\b.*weblate/i,
  /\btranslations? from weblate\b/i,
  /^renovate\b/i,
  /^update dependency\b/i,
  // Shared agent-tooling updates (skills, rules, templates).
  /^chore\(agents\):/i,
];

/** Whether `prAuthor` is one of the bots whose PRs we do not author (Renovate, the release app…). */
export function isBotAuthor(prAuthor = '') {
  return SKIP_AUTHOR_PATTERNS.some((pat) => pat.test(prAuthor));
}

/**
 * Decide whether the description check is skipped. Returns null when it should run,
 * or a string reason when it should skip.
 */
export function shouldSkip({ prTitle, prLabels = [], prAuthor = '' }) {
  if (!prTitle || !prTitle.trim()) {
    return 'empty pr-title';
  }
  for (const label of prLabels) {
    if (SKIP_LABELS.has(String(label).toLowerCase())) {
      return `label "${label}" is in skip set`;
    }
  }
  if (isBotAuthor(prAuthor)) {
    return `author "${prAuthor}" matches bot pattern`;
  }
  for (const pat of SKIP_TITLE_PATTERNS) {
    if (pat.test(prTitle)) {
      return `title matches auto-generated pattern ${pat}`;
    }
  }
  return null;
}

/**
 * The template's sections and what "answered" means for each.
 *
 * `rule` is per-section on purpose: a bare `-` is a filled Overview's worth of
 * nothing under Changes. One generic "is it non-empty" test would pass it.
 *
 * An optional section may be left out, and a PR skill leaves out any it has nothing for.
 * One that is present must be answered: the whole description becomes the commit
 * message, so an empty heading would sit in `git log` saying nothing. Sections this
 * list does not name (the Docs checklist older PRs carry) are ignored, so a PR opened
 * on an earlier template still passes.
 */
const SECTIONS = [
  {
    heading: '# Overview',
    rule: 'prose',
    required: true,
    want: 'a sentence describing what changed and why',
  },
  {
    heading: '## Changes',
    rule: 'bullets',
    required: true,
    want: 'at least one bullet with text after the "-"',
  },
  {
    heading: '## Testing',
    rule: 'prose',
    required: false,
    want: 'how it was verified — or delete the heading',
  },
  {
    heading: '## Follow-ups',
    rule: 'prose',
    required: false,
    want: 'bullets linking the journal entry of each deferral — or delete the heading',
  },
  {
    heading: '## Issues',
    rule: 'prose',
    required: false,
    want: '"Fixes #N" / "Ref #N" — or delete the heading',
  },
];

/** Strip HTML comments, including multi-line ones: they are prompts, not answers. */
export function stripComments(text) {
  return String(text ?? '').replace(/<!--[\s\S]*?-->/g, '');
}

/**
 * The lines belonging to `heading`, up to the NEXT HEADING OF ANY LEVEL.
 * Returns null when the heading is absent, which is itself a finding.
 *
 * "Any level" rather than the usual markdown "same or higher": the template's sections
 * are peers in intent but not in level: `# Overview` is an h1 and every other section
 * is an h2. Under the markdown rule an h2 does not close an h1, so Overview swallowed
 * the entire rest of the document and could never be reported empty (it inherited
 * whatever `Follow-ups` said). Caught by the shipped-template test in
 * `tests/scripts/unit/lint/pr-body-check.test.js`, which is the case that test exists for.
 *
 * The cost of the flat rule is that a `###` subheading also closes a section, so only
 * the prose ABOVE it counts. That is harmless here: this asks whether a section was
 * answered at all, and an answer that begins with a subheading and no lead-in is not a
 * shape worth supporting.
 */
export function sectionBody(body, heading) {
  const lines = stripComments(body).split('\n');
  const start = lines.findIndex((l) => l.trim() === heading);
  if (start === -1) return null;
  const rest = lines.slice(start + 1);
  const nextHeading = rest.findIndex((l) => /^#+\s/.test(l));
  return (nextHeading === -1 ? rest : rest.slice(0, nextHeading)).join('\n');
}

const RULES = {
  // Any non-blank line. "None" counts: it is a real answer to Follow-ups and Issues.
  prose: (s) => s.split('\n').some((l) => l.trim().length > 0),
  // A dash followed by actual content. The template ships a bare "-", which must not pass.
  bullets: (s) => s.split('\n').some((l) => /^\s*[-*]\s+\S/.test(l)),
};

/**
 * The text GitHub can turn into an issue link. Code, HTML comments, markdown links,
 * bare URLs and HTML entities are removed: a reference inside any of them is either
 * already a link, not a reference (`CHANGELOG.md#399`, Renovate's escaped
 * `#&#8203;433`), or literal on purpose.
 *
 * Code is a fence of three or more backticks or tildes (a backtick fence's info string
 * has no backticks, or the line is an inline span; closed by a run of the same
 * character at least as long, or by the end of the text), an inline span of any
 * backtick run length that does not cross a blank line, and a `<pre>` or `<code>`
 * element. An indented code block is
 * not removed: a four-space-indented paragraph under a list item looks the same to a
 * regex and GitHub does link inside it, so removing both would hide real references.
 */
export function referenceText(text) {
  return stripComments(text)
    .replace(
      /^ {0,3}(([`~])\2{2,})(?:(?<=`)[^`\n]*|(?<=~)[^\n]*)(?:\n[\s\S]*?)?(?:^ {0,3}\1\2*[ \t]*$|(?![\s\S]))/gm,
      ' ',
    )
    .replace(/(?<!`)(`+)(?!`)(?:[^\n]|\n(?![ \t]*\n))*?[^`]\1(?!`)/g, ' ')
    .replace(/<(pre|code)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/!?\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/<https?:\/\/[^>]*>/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/&#?\w+;/g, ' ');
}

/**
 * Every issue reference in `text`, by the form GitHub reads it in.
 *
 * @returns {{ bare: number[], shorthand: string[], qualified: string[] }} unique, in order of first use
 */
export function issueRefs(text) {
  const clean = referenceText(text);
  const unique = (re, map) => [...new Set([...clean.matchAll(re)].map(map))];
  return {
    qualified: unique(
      /(?<![\w./-])([A-Za-z0-9][\w.-]*\/[\w.-]+)#(\d+)\b/g,
      (m) => `${m[1]}#${m[2]}`,
    ),
    shorthand: unique(/(?<![\w./-])([A-Za-z][\w.-]*)#(\d+)\b/g, (m) => `${m[1]}#${m[2]}`),
    bare: unique(/(?<![\w/#-])#(\d+)\b/g, (m) => Number(m[1])),
  };
}

/**
 * One problem per shorthand reference, which GitHub renders unlinked. The word before
 * `#` need not be a repo (`PR#123`, `C#10` are unlinked too), so the message names
 * every form that does link rather than guessing which one was meant.
 *
 * @returns {string[]}
 */
export function checkIssueRefs(text) {
  return issueRefs(text).shorthand.map((ref) => {
    const n = ref.slice(ref.indexOf('#'));
    return `"${ref}" is not a link — GitHub links only ${n} (this repo's issue), owner/repo${n} or a URL; if it isn't an issue reference, put it in backticks`;
  });
}

/**
 * Resolve every reference in `text` and describe it, for a person to confirm that each
 * bare `#N` is the issue the sentence means.
 *
 * @param {(repo: string|null, n: number) => ({type: string, state: string, title: string}|null)} resolve
 *   repo null means this repo; returns null when the issue does not exist, and throws when
 *   it cannot tell (no `gh`, offline)
 * @returns {{ lines: string[], failed: boolean }} failed when a reference is unlinked or does not exist
 */
export function listIssueRefs(text, resolve) {
  const { bare, shorthand, qualified } = issueRefs(text);
  const lines = [];
  let failed = false;
  const describe = (label, repo, n) => {
    try {
      const found = resolve(repo, n);
      if (!found) {
        failed = true;
        return `  ✗ ${label} — does not exist${repo ? '' : ' in this repo; if it means another repo, write owner/repo#' + n}`;
      }
      return `  ${label} — ${found.type} (${found.state}): ${found.title}`;
    } catch (err) {
      return `  ? ${label} — could not resolve (${String(err.message ?? err).split('\n')[0]}); check it by hand`;
    }
  };
  for (const problem of checkIssueRefs(text)) {
    failed = true;
    lines.push(`  ✗ ${problem}`);
  }
  for (const n of bare) lines.push(describe(`#${n}`, null, n));
  for (const ref of qualified) {
    const [repo, n] = ref.split('#');
    lines.push(describe(ref, repo, Number(n)));
  }
  if (!bare.length && !shorthand.length && !qualified.length) lines.push('  (no issue references)');
  return { lines, failed };
}

/** The `listIssueRefs` resolver over `gh api`; `{owner}/{repo}` is filled in by gh from the checkout. */
function ghResolve(repo, n) {
  let out;
  try {
    out = execFileSync(
      'gh',
      [
        'api',
        `repos/${repo ?? '{owner}/{repo}'}/issues/${n}`,
        '--jq',
        '[(if .pull_request then "pull request" else "issue" end), .state, .title] | @tsv',
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
  } catch (err) {
    if (/HTTP 404|Not Found/.test(String(err.stderr ?? ''))) return null;
    throw new Error(String(err.stderr ?? err.message).trim() || 'gh api failed', { cause: err });
  }
  const [type, state, title] = out.trim().split('\t');
  return { type, state, title };
}

/** @returns {string[]} human-readable problems; empty means the body is filled in. */
export function checkPrBody(body) {
  if (!String(body ?? '').trim()) {
    return [
      'the PR description is empty — it becomes the squash commit message, so it cannot be blank',
    ];
  }
  const problems = [];
  for (const { heading, rule, required, want } of SECTIONS) {
    const section = sectionBody(body, heading);
    if (section === null) {
      if (required) problems.push(`"${heading}" section is missing — expected ${want}`);
    } else if (!RULES[rule](section)) {
      problems.push(`"${heading}" is empty or still the template placeholder — expected ${want}`);
    }
  }
  return problems;
}

// A line of its own, or a bullet. A reason that starts with `<` is the example, not an answer.
const NO_CATALOG_CHANGE_RE = /^[ \t]*(?:[-*][ \t]+)?No catalog change:[ \t]*[^\s<]/im;

/** Whether a PR with this title adds a feature: its type lands in the changelog's Added section. */
export function addsFeature(prTitle) {
  return changelogSection(prTitle) === 'Added';
}

/** Whether the description gives a reason for changing no catalog entry. */
export function hasNoCatalogReason(body) {
  return NO_CATALOG_CHANGE_RE.test(stripComments(body));
}

/** Whether `files` holds a group's file, where the catalog's entries are. */
export function changesCatalog(files) {
  const groupFiles = new Set(FEATURE_GROUPS.map((group) => `${CATALOG_DIR}/${groupFile(group)}`));
  return files.some((file) => groupFiles.has(file));
}

/** Print what the branch's entries newly owe. Returns whether they owe nothing. */
async function checkNewGaps(base) {
  const { branchGaps } = await import('../lib/feature-gaps.js');
  const gaps = branchGaps(process.cwd(), base);
  if (!gaps.length) {
    console.log('pr-body-check: the feature catalog is updated — OK');
    return true;
  }
  console.error('pr-body-check: this PR adds a feature, but its catalog entry still owes:\n');
  for (const { file, id, field, reason } of gaps) {
    console.error(`  ✗ ${file}: ${id} ${field} (${reason})`);
  }
  console.error(
    '\nA feature ships with its unit specs, user page, RTA test and a screen that shows it\n' +
      '(docs/dev/definition-of-done.md). For each line above, do the one that fits, then push:\n\n' +
      '  - Add what is missing, and name it in the entry.\n' +
      '  - It will never exist: change "owed" to "none", and say why.\n' +
      '  - The RTA test or the screen needs something the test server lacks: list it in the\n' +
      '    entry\'s "fixture", by its name in FIXTURE_NEEDS (tests/rta/lib/fixture-contract.js).\n' +
      '    A need with "provedBy" is on the server already, so it is no reason to owe them.\n' +
      '  - The entry is for an older feature: move it to a PR of its own, such as "docs:".\n',
  );
  return false;
}

/** Print the catalog check's result. Returns whether it passed. */
async function checkCatalogChange(prTitle, body, baseRef) {
  if (!addsFeature(prTitle)) return true;
  const branch = branchFiles(baseRef);
  if (branch && changesCatalog(branch.files)) return checkNewGaps(branch.base);
  if (hasNoCatalogReason(body)) {
    console.log('pr-body-check: the description says why the feature catalog has no change — OK');
    return true;
  }
  if (!branch) {
    console.error(
      `pr-body-check: cannot list this branch's changes, because git has no "${baseRef}" to\n` +
        `compare with. Fetch it (git fetch origin ${baseRef}) and run the check again.\n`,
    );
    return false;
  }
  console.error(
    'pr-body-check: this PR adds a feature, but no feature catalog entry changed.\n\n' +
      `  ✗ no group file in ${CATALOG_DIR}/ differs from ${branch.base}\n\n` +
      'Do the one that fits:\n\n' +
      '  - Users can see or use it: add or update its entry, then push. How:\n' +
      '    docs/dev/definition-of-done.md, "Write a catalog entry"\n' +
      '  - It is not a feature: change the type in the PR title, such as "ci:" or "refactor:".\n' +
      '  - No user sees it, or its entry is already right: add this line to the description:\n\n' +
      '      No catalog change: <why>\n\n' +
      'The last two re-run the check when you edit the PR on GitHub, with no new push.\n',
  );
  return false;
}

/**
 * Whether a branch that can change a screen has said something about its pictures. Only for a
 * rendered body on a machine that takes pictures: CI and contributors get the status on the pull
 * request instead (.github/workflows/pr-pictures.yml), which never blocks.
 */
async function checkPictures(base) {
  const { answerNeeded, canTakePictures, readAnswer } = await import('../lib/picture-answer.js');
  if (!canTakePictures()) return true;
  let asked = false;
  try {
    ({ asked } = answerNeeded(process.cwd(), `origin/${base}`));
  } catch {
    // The base is not fetched, so there is nothing to compare with.
  }
  if (!asked) return true;
  const answer = readAnswer(process.cwd());
  if (answer) {
    console.log(`pr-body-check: pictures are answered for (${answer.state}) — OK`);
    return true;
  }
  console.error(
    'pr-body-check: this branch changes files that can show on screen, and nothing says\n' +
      'whether its pictures change.\n\n' +
      '  ✗ Run: npm run screenshots:pr\n\n' +
      'It names the screens to look at and the ways to answer.\n',
  );
  return false;
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? '' : (process.argv[i + 1] ?? '');
}

function listRefsMain() {
  const text = `${arg('pr-title')}\n${readFileSync(0, 'utf8')}`;
  const { lines, failed } = listIssueRefs(text, ghResolve);
  console.log('Issue references (confirm each bare #N is the issue its sentence means):');
  for (const line of lines) console.log(line);
  if (failed) process.exitCode = 1;
}

async function main() {
  if (process.argv.includes('--list-refs')) return listRefsMain();
  const prTitle = arg('pr-title');
  if (process.argv.includes('--adds-feature')) {
    console.log(`feature=${addsFeature(prTitle)}`);
    return;
  }
  const prAuthor = arg('pr-author');
  const prLabels = arg('pr-labels')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const headRef = arg('pr-head-ref');

  // A bot PR or a generated release branch: nobody typed the title or the description.
  let generated = null;
  if (isBotAuthor(prAuthor)) generated = `author "${prAuthor}" matches bot pattern`;
  else if (SKIP_HEAD_REF_PATTERNS.some((p) => p.test(headRef))) {
    generated = `head ref "${headRef}" is a generated-body branch`;
  }
  if (generated) {
    console.log(`pr-body-check: skipped — ${generated}`);
    return;
  }

  const badTitle = titleProblems(prTitle);
  if (badTitle.length) {
    console.error(`pr-body-check: the PR title needs fixing — "${prTitle}"\n`);
    for (const p of badTitle) console.error(`  ✗ ${p}`);
    console.error(
      '\nWrite it as "type: Summary" or "type(scope): Summary". The type places the change\n' +
        'in CHANGELOG.md (scripts/lib/pr-title.js):\n',
    );
    for (const line of describeTypes()) console.error(`  ${line}`);
    console.error('\nEdit the title on GitHub and the check re-runs — no new push needed.\n');
    process.exitCode = 1;
  } else {
    console.log('pr-body-check: PR title has a changelog type — OK');
  }

  const bodyFile = arg('body-file');
  const body = bodyFile ? readFileSync(bodyFile, 'utf8') : process.env.PR_BODY;
  if (!(await checkCatalogChange(prTitle, body, arg('base') || 'main'))) process.exitCode = 1;

  if (bodyFile && !(await checkPictures(arg('base') || 'main'))) process.exitCode = 1;

  const skip = shouldSkip({ prTitle, prLabels, prAuthor });
  if (skip) {
    console.log(`pr-body-check: description check skipped — ${skip}`);
    return;
  }

  const problems = [...checkPrBody(body), ...checkIssueRefs(`${prTitle}\n${body ?? ''}`)];
  if (!problems.length) {
    console.log('pr-body-check: PR description is filled in — OK');
    return;
  }

  console.error('pr-body-check: the PR description needs fixing.\n');
  for (const p of problems) console.error(`  ✗ ${p}`);
  console.error(
    '\nThis repo squash-merges with the PR description as the commit message, so these\n' +
      'would land in `git log` on main permanently. Fix them and the check re-runs on\n' +
      'edit — no new push needed.\n' +
      '\nThe `/open-pr` skill drafts a filled body from .github/pull_request_template.md.',
  );
  process.exitCode = 1;
}

// Only run when invoked directly, so the unit tests can import the pure helpers.
if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) await main();
