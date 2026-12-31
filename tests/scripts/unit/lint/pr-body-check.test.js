/**
 * Unit tests for the PR-description gate.
 *
 * The key case is `fails the shipped template`: this check only earns its CI
 * slot if an unedited template is red. If the template ever drifts into a shape that
 * passes (a placeholder that reads as prose, a pre-ticked box), the gate silently
 * becomes decorative and nothing else in the repo would notice. That test reads the
 * REAL file rather than a fixture copy, so template edits are what break it.
 */
import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  addsFeature,
  changesCatalog,
  checkIssueRefs,
  checkPrBody,
  hasNoCatalogReason,
  isBotAuthor,
  issueRefs,
  listIssueRefs,
  sectionBody,
  shouldSkip,
  stripComments,
} from '../../../../scripts/lint/pr-body-check.js';
import { spawnScript } from '../_helpers/spawn-script.js';
import { createGitFixture } from '../_helpers/temp-git-fixture.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const TEMPLATE = resolve(HERE, '../../../../.github/pull_request_template.md');

/** A body that answers every section: the shape a PR skill renders. */
const FILLED = `# Overview

Stops the router retaining screens the user backed out of.

## Changes

- Move three routes from \`keepAlive\` to \`suspendMode: "detach"\`

## Follow-ups

None

## Issues

Ref #728
`;

describe('checkPrBody', () => {
  it('passes a fully answered description', () => {
    expect(checkPrBody(FILLED)).toEqual([]);
  });

  it('fails the shipped template — the gate is pointless if this ever passes', () => {
    const problems = checkPrBody(readFileSync(TEMPLATE, 'utf8'));
    expect(problems.length).toBeGreaterThan(0);
    // Named explicitly: these are the sections the template ships unanswered, and a
    // template change that fills one should force a deliberate update here.
    expect(problems.join('\n')).toMatch(/# Overview/);
    expect(problems.join('\n')).toMatch(/## Changes/);
    // The optional sections ship as headings with only a hint: left like that, they
    // would put empty headings in `git log`, so they fail until filled or deleted.
    expect(problems.join('\n')).toMatch(/## Testing/);
    expect(problems.join('\n')).toMatch(/## Issues/);
  });

  it('rejects an empty body outright', () => {
    expect(checkPrBody('')).toHaveLength(1);
    expect(checkPrBody(null)[0]).toMatch(/empty/);
  });

  it('does not accept a bare "-" as a change', () => {
    const problems = checkPrBody(
      FILLED.replace('- Move three routes from `keepAlive` to `suspendMode: "detach"`', '-'),
    );
    expect(problems.join('\n')).toMatch(/## Changes/);
  });

  it('accepts "None" as a real answer for Follow-ups and Issues', () => {
    expect(checkPrBody(FILLED.replace('Ref #728', 'None'))).toEqual([]);
  });

  it('reports a required section that was deleted rather than filled', () => {
    const problems = checkPrBody(
      FILLED.replace(
        '## Changes\n\n- Move three routes from `keepAlive` to `suspendMode: "detach"`\n\n',
        '',
      ),
    );
    expect(problems.join('\n')).toMatch(/"## Changes" section is missing/);
  });

  it('lets an optional section be left out', () => {
    const body = FILLED.replace('## Follow-ups\n\nNone\n\n', '').replace(
      '## Issues\n\nRef #728\n',
      '',
    );
    expect(body).not.toMatch(/## Issues|## Follow-ups/);
    expect(checkPrBody(body)).toEqual([]);
  });

  it('fails an optional section left as an empty heading', () => {
    const problems = checkPrBody(
      `${FILLED}\n## Testing\n\n<!-- Optional: how you verified it -->\n`,
    );
    expect(problems.join('\n')).toMatch(/"## Testing" is empty/);
  });

  // A PR opened on the previous template still carries the Docs checklist; it must not
  // go red the day this check changes.
  it('still passes a body written on the previous template', () => {
    const legacy = `${FILLED}\n## Docs / context updates\n\n- [ ] None — this PR doesn't change any of the above\n`;
    expect(checkPrBody(legacy)).toEqual([]);
  });

  it('ignores content that lives only inside HTML comments', () => {
    const commentedOut = FILLED.replace(
      'Stops the router retaining screens the user backed out of.',
      '<!-- Stops the router retaining screens the user backed out of. -->',
    );
    expect(checkPrBody(commentedOut).join('\n')).toMatch(/# Overview/);
  });
});

describe('sectionBody', () => {
  it('stops at the next heading', () => {
    expect(sectionBody(FILLED, '## Follow-ups').trim()).toBe('None');
  });

  it('returns null for an absent heading', () => {
    expect(sectionBody(FILLED, '## Nope')).toBeNull();
  });

  // Regression: the template's `# Overview` is an h1 and every other section an h2, so
  // the markdown "same or higher level" rule never closed it. Overview absorbed the
  // whole document and inherited another section's content, so it could never be
  // reported empty. Any heading must close a section.
  it('closes a section at the next heading of ANY level', () => {
    const doc = '# Overview\n\n## Changes\n\n- a real change\n';
    expect(sectionBody(doc, '# Overview').trim()).toBe('');
    expect(checkPrBody(doc).join('\n')).toMatch(/# Overview/);
  });
});

describe('stripComments', () => {
  it('removes multi-line comments', () => {
    expect(stripComments('a\n<!-- one\ntwo -->\nb').replace(/\n+/g, '\n')).toBe('a\nb');
  });
});

// The shapes below are the real ones: #940 / #1000 / #1002 wrote Jellyfin's issues as the
// unlinked shorthand, and #1016's "legacy PR #669" linked to our own unrelated #669.
describe('issueRefs', () => {
  it('sorts references by the form GitHub reads them in', () => {
    const refs = issueRefs(
      'Adds creators (jellyfin#17107) as the legacy app did (jellyfin-archive/jellyfin-roku-legacy#669); Ref #988.',
    );
    expect(refs).toEqual({
      shorthand: ['jellyfin#17107'],
      qualified: ['jellyfin-archive/jellyfin-roku-legacy#669'],
      bare: [988],
    });
  });

  it('reads a bare #N after a repo name as bare — that is the #1016 mis-link', () => {
    expect(issueRefs('from jellyfin-roku-legacy PR #669').bare).toEqual([669]);
  });

  // One case per test, so no case can hide another: a single joined fixture once put
  // every later case inside an unclosed fence, where they passed without being read.
  // Each shape renders unlinked through GitHub's renderer (`gh api markdown`, mode gfm,
  // context jellyrock/jellyrock, 2026-09-23).
  it.each([
    ['an inline code span', 'see `jellyfin#1` here'],
    ['a code span with a longer backtick run', 'see ``C#10 and `jellyfin#1` `` here'],
    ['a code span over a line break', 'see `a\njellyfin#1` here'],
    ['a backtick fence', 'text\n```\njellyfin#2\n```\ntext'],
    ['a tilde fence', 'text\n~~~\njellyfin#2\n~~~\ntext'],
    ['a longer fence that contains a shorter one', '````\njellyfin#2\n```\njellyfin#3\n````'],
    ['an unclosed fence, which runs to the end', 'text\n```\njellyfin#2'],
    ['a code span at the start of a line, not a fence', '```jellyfin#1```\nnext'],
    ['a <pre> element', '<pre>jellyfin#4</pre>'],
    ['a <code> element', 'a <code>jellyfin#5</code> b'],
    ['an HTML comment', '<!-- jellyfin#3 -->'],
    ['a markdown link', '[jellyfin-web#8209](https://github.com/jellyfin/jellyfin-web/pull/8209)'],
    ['a bare URL', 'https://example.com/docs?page#12'],
    ['an escaped reference', 'Renovate writes #&#8203;433 to stop a link'],
    ['a heading', '## Changes'],
  ])('ignores %s', (_label, text) => {
    expect(issueRefs(text)).toEqual({ shorthand: [], qualified: [], bare: [] });
  });

  // Shapes that look like code to a regex but are text to GitHub, which links them
  // (same renderer check): removing them would hide real references.
  it.each([
    ['a four-space paragraph under a list item', '- item\n\n    jellyfin#6 nested'],
    ['backticks that open mid-line, before a fence line', 'x and ```\njellyfin#2\n``` y'],
    ['a code span broken by a blank line', 'x `a\n\njellyfin#3 b`'],
    ['the line after a backtick span that starts a line', '```code```\nthen jellyfin#2'],
  ])('still reads %s', (_label, text) => {
    expect(issueRefs(text).shorthand.length).toBe(1);
  });

  it('lists each reference once', () => {
    expect(issueRefs('#5, #5 and jellyfin#7 twice: jellyfin#7').bare).toEqual([5]);
    expect(issueRefs('jellyfin#7 twice: jellyfin#7').shorthand).toEqual(['jellyfin#7']);
  });
});

describe('checkIssueRefs', () => {
  it('flags a shorthand reference with the owner/repo form to use', () => {
    const [problem] = checkIssueRefs('saved per version (jellyfin#17044)');
    expect(problem).toContain('"jellyfin#17044" is not a link');
    expect(problem).toContain('owner/repo#17044');
  });

  // Each of these rendered as plain text through GitHub's own renderer (`gh api markdown`,
  // mode gfm, context jellyrock/jellyrock, 2026-09-23), so failing them is right; the
  // message must not assume the word before `#` is a repo.
  it.each(['PR#123', 'issue#12', 'C#10', 'v2.2.5#3', 'CHANGELOG.md#399'])(
    'flags %s with every form that links and the backtick escape',
    (text) => {
      const [problem] = checkIssueRefs(text);
      const n = text.slice(text.indexOf('#'));
      expect(problem).toContain(`"${text}" is not a link`);
      expect(problem).toContain(`only ${n} (this repo's issue), owner/repo${n} or a URL`);
      expect(problem).toContain('put it in backticks');
    },
  );

  it('passes bare and fully qualified references', () => {
    expect(checkIssueRefs('Fixes #12, see jellyfin/jellyfin#17044')).toEqual([]);
  });
});

describe('listIssueRefs', () => {
  const known = {
    'this#669': { type: 'issue', state: 'open', title: 'Cast to JellyRock' },
    'jellyfin-archive/jellyfin-roku-legacy#669': {
      type: 'pull request',
      state: 'closed',
      title: 'Auto Reload LiveTv when feed Errors',
    },
  };
  const resolve = (repo, n) => known[`${repo ?? 'this'}#${n}`] ?? null;

  it("prints each bare #N with our issue's title, so a mis-link is visible", () => {
    const { lines, failed } = listIssueRefs('from jellyfin-roku-legacy PR #669', resolve);
    expect(lines).toEqual(['  #669 — issue (open): Cast to JellyRock']);
    expect(failed).toBe(false);
  });

  it('confirms a qualified reference exists in its repo', () => {
    const { lines, failed } = listIssueRefs('jellyfin-archive/jellyfin-roku-legacy#669', resolve);
    expect(lines[0]).toContain('pull request (closed): Auto Reload LiveTv');
    expect(failed).toBe(false);
  });

  it('fails a reference that does not exist, and a shorthand one', () => {
    expect(listIssueRefs('Jellyfin #17107', resolve).failed).toBe(true);
    expect(listIssueRefs('jellyfin/jelyfin#669', resolve).failed).toBe(true);
    expect(listIssueRefs('jellyfin#17107', resolve).failed).toBe(true);
  });

  it('reports an unresolvable reference without failing', () => {
    const offline = () => {
      throw new Error('error connecting to api.github.com');
    };
    const { lines, failed } = listIssueRefs('#5', offline);
    expect(lines[0]).toContain('could not resolve (error connecting to api.github.com)');
    expect(failed).toBe(false);
  });
});

// The CLI is what CI and the PR skills actually run, so its wiring is gated here, not only the
// helpers: dropping the reference check from main(), leaving the title out of it, or
// letting --list-refs exit 0 must each fail. No case below reaches `gh`: CI mode never
// resolves, and the --list-refs inputs carry no bare or qualified reference.
describe('pr-body-check CLI', () => {
  const SCRIPT = 'scripts/lint/pr-body-check.js';
  const ciRun = ({ title = 'fix: Keep the router from retaining screens', body = FILLED } = {}) =>
    spawnScript(
      SCRIPT,
      [
        '--pr-title',
        title,
        '--pr-author',
        'contributor',
        '--pr-labels',
        'bug-fix',
        '--pr-head-ref',
        'fix/router',
      ],
      { env: { PR_BODY: body } },
    );
  const listRefs = (input) =>
    spawnScript(SCRIPT, ['--list-refs', '--pr-title', 'fix: x'], { input });

  it('passes a filled body with no shorthand reference', () => {
    const { exitCode, stdout } = ciRun();
    expect(exitCode).toBe(0);
    expect(stdout).toContain('PR title has a changelog type');
    expect(stdout).toContain('PR description is filled in');
  });

  it('fails a title with no type, and lists the types', () => {
    const { exitCode, stderr } = ciRun({ title: 'Keep the router from retaining screens' });
    expect(exitCode).toBe(1);
    expect(stderr).toContain('the PR title has no type');
    expect(stderr).toMatch(/Fixed: fix,/);
  });

  // The title reaches CHANGELOG.md even when the description check is skipped.
  it('checks the title of a documentation-labelled PR', () => {
    const { exitCode, stderr } = spawnScript(
      SCRIPT,
      [
        '--pr-title',
        'Tidy the README',
        '--pr-author',
        'contributor',
        '--pr-labels',
        'documentation',
      ],
      { env: { PR_BODY: '' } },
    );
    expect(exitCode).toBe(1);
    expect(stderr).toContain('the PR title has no type');
  });

  it('--body-file checks a rendered body the way CI checks PR_BODY', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pr-body-'));
    const file = join(dir, 'body.md');
    writeFileSync(file, FILLED);
    // No screenshots clone, so this checkout's own branch is never asked about its pictures.
    const env = { GIT_CONFIG_GLOBAL: '/dev/null' };
    const ok = spawnScript(SCRIPT, ['--pr-title', 'fix: x', '--body-file', file], { env });
    expect(ok.exitCode).toBe(0);
    writeFileSync(file, '# Overview\n\n## Changes\n\n-\n');
    const bad = spawnScript(SCRIPT, ['--pr-title', 'fix: x', '--body-file', file], { env });
    expect(bad.exitCode).toBe(1);
    expect(bad.stderr).toContain('"## Changes" is empty');
    rmSync(dir, { recursive: true, force: true });
  });

  it('skips a bot PR entirely', () => {
    const { exitCode, stdout } = spawnScript(
      SCRIPT,
      ['--pr-title', 'Prepare for v2.33.0 release', '--pr-author', 'app/jellyrock'],
      { env: { PR_BODY: '' } },
    );
    expect(exitCode).toBe(0);
    expect(stdout).toContain('skipped');
  });

  it('fails a shorthand reference in the body', () => {
    const { exitCode, stderr } = ciRun({ body: `${FILLED}\nSee jellyfin#17107.\n` });
    expect(exitCode).toBe(1);
    expect(stderr).toContain('"jellyfin#17107" is not a link');
  });

  it('fails a shorthand reference in the title, which becomes the squash commit subject', () => {
    const { exitCode, stderr } = ciRun({ title: 'fix: Match the server (jellyfin#17107)' });
    expect(exitCode).toBe(1);
    expect(stderr).toContain('"jellyfin#17107" is not a link');
  });

  it('--list-refs exits 1 on a shorthand reference', () => {
    const { exitCode, stdout } = listRefs('Matches jellyfin#17107.');
    expect(exitCode).toBe(1);
    expect(stdout).toContain('"jellyfin#17107" is not a link');
  });

  it('--list-refs exits 0 when there is nothing to confirm', () => {
    const { exitCode, stdout } = listRefs('No references here.');
    expect(exitCode).toBe(0);
    expect(stdout).toContain('(no issue references)');
  });
});

describe('shouldSkip', () => {
  it('skips on dependencies label', () => {
    expect(shouldSkip({ prTitle: 'feat: add foo', prLabels: ['dependencies'] })).toMatch(
      /dependencies/,
    );
  });

  it('skips on documentation label', () => {
    expect(shouldSkip({ prTitle: 'feat: add foo', prLabels: ['documentation'] })).toMatch(
      /documentation/,
    );
  });

  it('skips on dependabot author', () => {
    expect(shouldSkip({ prTitle: 'chore: bump deps', prAuthor: 'app/dependabot' })).toMatch(
      /bot pattern/,
    );
  });

  it('skips on Renovate-shaped title', () => {
    expect(shouldSkip({ prTitle: 'chore(deps): update foo' })).toMatch(/auto-generated/);
  });

  it('skips on weblate sync title', () => {
    expect(shouldSkip({ prTitle: 'chore: sync translations from weblate' })).toMatch(
      /auto-generated/,
    );
  });

  it('skips on shared agent-tooling title', () => {
    expect(shouldSkip({ prTitle: 'chore(agents): Update shared skills and rules' })).toMatch(
      /auto-generated/,
    );
  });

  it('proceeds for other agent-tooling titles', () => {
    expect(shouldSkip({ prTitle: 'chore(skills): tighten the PR title rule' })).toBe(null);
    expect(shouldSkip({ prTitle: 'feat(agents): add a skill' })).toBe(null);
  });

  it('proceeds (returns null) for a normal feature title', () => {
    expect(shouldSkip({ prTitle: 'feat(catchup): auto-maintain signals' })).toBe(null);
  });

  it('rejects empty title', () => {
    expect(shouldSkip({ prTitle: '' })).toMatch(/empty/);
  });
});

describe('isBotAuthor', () => {
  it('is true for a bot login', () => {
    expect(isBotAuthor('renovate[bot]')).toBe(true);
  });

  it('is false for a person', () => {
    expect(isBotAuthor('cewert')).toBe(false);
  });
});

describe('addsFeature', () => {
  it('is true for every type the changelog lists under Added', () => {
    for (const type of ['feat', 'add', 'new', 'implement', 'create', 'Feat']) {
      expect(addsFeature(`${type}: Show chapters`), type).toBe(true);
    }
    expect(addsFeature('feat(player)!: Show chapters')).toBe(true);
  });

  it('is false for any other type, and for a dependency scope', () => {
    for (const title of ['fix: x', 'update: x', 'refactor: x', 'ci: x', 'feat(deps): x', 'x']) {
      expect(addsFeature(title), title).toBe(false);
    }
  });
});

describe('hasNoCatalogReason', () => {
  it('takes a line of its own or a bullet, in any case', () => {
    expect(hasNoCatalogReason(`${FILLED}\nNo catalog change: Nothing shows yet\n`)).toBe(true);
    expect(hasNoCatalogReason('- no catalog change: `foo()` is not called yet')).toBe(true);
    expect(hasNoCatalogReason('# Overview\r\nNo catalog change: Not shown\r\n')).toBe(true);
  });

  it('refuses a missing reason, the example, a comment and a line inside a sentence', () => {
    expect(hasNoCatalogReason(FILLED)).toBe(false);
    expect(hasNoCatalogReason(undefined)).toBe(false);
    expect(hasNoCatalogReason('No catalog change:\r\nNext line')).toBe(false);
    expect(hasNoCatalogReason('No catalog change: <why>')).toBe(false);
    expect(hasNoCatalogReason('<!--\nNo catalog change: Not shown yet\n-->')).toBe(false);
    expect(hasNoCatalogReason('There is No catalog change: none')).toBe(false);
  });

  it('is false for the shipped template, whose hint names the line', () => {
    const template = readFileSync(TEMPLATE, 'utf8');
    expect(template).toContain('No catalog change:');
    expect(hasNoCatalogReason(template)).toBe(false);
  });
});

// The job that runs this file skips a PR none of whose files match its path filter.
it('CI runs these tests for a PR that changes only the template', () => {
  const workflow = readFileSync(
    resolve(HERE, '../../../../.github/workflows/_test-scripts.yml'),
    'utf8',
  );
  const pattern = new RegExp(workflow.match(/^\s*pattern:\s*'([^']+)'/m)[1]);
  expect(pattern.test('.github/pull_request_template.md')).toBe(true);
});

describe('changesCatalog', () => {
  it('counts a group file only', () => {
    expect(changesCatalog(['source/main.bs', 'docs/dev/feature-catalog/home.yml'])).toBe(true);
    for (const file of ['exempt.yml', 'schema.json', 'exempt-schema.json', 'unknown.yml']) {
      expect(changesCatalog([`docs/dev/feature-catalog/${file}`]), file).toBe(false);
    }
    expect(changesCatalog([])).toBe(false);
  });
});

describe('pr-body-check CLI: the feature catalog', () => {
  const ENTRY = 'docs/dev/feature-catalog/home.yml';
  let repo;

  beforeEach(() => {
    repo = createGitFixture();
    mkdirSync(join(repo.dir, dirname(ENTRY)), { recursive: true });
    repo.commit('start', { [ENTRY]: 'a\n' });
    repo.git('switch', '--quiet', '-c', 'work');
  });
  afterEach(() => repo.cleanup());

  const run = ({ title = 'feat: Show chapters', body = FILLED, args = [] } = {}) =>
    spawnScript('scripts/lint/pr-body-check.js', ['--pr-title', title, ...args], {
      cwd: repo.dir,
      env: { PR_BODY: body },
    });

  it('fails a feature that changes no group file, and says what to do', () => {
    repo.commit('work', { 'app.bs': 'x\n' });
    const { exitCode, stdout, stderr } = run();
    expect(exitCode).toBe(1);
    expect(stderr).toContain('no feature catalog entry changed');
    expect(stderr).toContain('No catalog change: <why>');
    // The other checks still report, so one run shows everything to fix.
    expect(stdout).toContain('PR description is filled in');
  });

  it('passes a feature that changes its group file', () => {
    repo.commit('work', { [ENTRY]: 'b\n' });
    const { exitCode, stdout } = run();
    expect(exitCode).toBe(0);
    expect(stdout).toContain('the feature catalog is updated');
  });

  it('ignores a catalog change that is not committed, which the PR would not have', () => {
    repo.commit('work', { 'app.bs': 'x\n' });
    writeFileSync(join(repo.dir, ENTRY), 'b\n');
    expect(run().exitCode).toBe(1);
  });

  it('passes a feature whose description says why', () => {
    repo.commit('work', { 'app.bs': 'x\n' });
    const { exitCode, stdout } = run({ body: `${FILLED}\nNo catalog change: Not shown yet\n` });
    expect(exitCode).toBe(0);
    expect(stdout).toContain('says why the feature catalog has no change');
  });

  it('fails an entry that newly owes a part, and says what to do', () => {
    repo.commit('work', { [ENTRY]: '- id: chapters\n  unit:\n    owed: No spec covers it\n' });
    const { exitCode, stdout, stderr } = run();
    expect(exitCode).toBe(1);
    expect(stderr).toContain('home.yml: chapters unit (No spec covers it)');
    expect(stderr).toContain('change "owed" to "none"');
    expect(stdout).not.toContain('the feature catalog is updated');
  });

  it('fails a new gap even when the description gives a reason for no change', () => {
    repo.commit('work', { [ENTRY]: '- id: chapters\n  unit:\n    owed: No spec covers it\n' });
    expect(run({ body: `${FILLED}\nNo catalog change: Not shown yet\n` }).exitCode).toBe(1);
  });

  it('lets a PR that is not a feature add a gap, for an older feature', () => {
    repo.commit('work', { [ENTRY]: '- id: chapters\n  unit:\n    owed: No spec covers it\n' });
    expect(run({ title: 'docs: List chapters' }).exitCode).toBe(0);
  });

  it('--adds-feature says whether the title is a feature, for the workflow to install', () => {
    expect(run({ args: ['--adds-feature'] }).stdout).toBe('feature=true\n');
    expect(run({ title: 'fix: x', args: ['--adds-feature'] }).stdout).toBe('feature=false\n');
  });

  it('leaves other types alone', () => {
    repo.commit('work', { 'app.bs': 'x\n' });
    expect(run({ title: 'fix: Keep the chapter' }).exitCode).toBe(0);
  });

  it('checks a feature whose label skips the description check', () => {
    repo.commit('work', { 'app.bs': 'x\n' });
    const { exitCode, stdout } = run({ args: ['--pr-labels', 'ci'] });
    expect(exitCode).toBe(1);
    expect(stdout).toContain('description check skipped');
  });

  it('compares with --base, for a PR into another branch', () => {
    repo.commit('entry', { [ENTRY]: 'b\n' });
    repo.branch('integration');
    repo.commit('work', { 'app.bs': 'x\n' });
    expect(run().exitCode).toBe(0);
    expect(run({ args: ['--base', 'integration'] }).exitCode).toBe(1);
  });

  it('fails when git has nothing to compare with', () => {
    repo.git('branch', '-D', 'main');
    const { exitCode, stderr } = run();
    expect(exitCode).toBe(1);
    expect(stderr).toContain('git fetch origin main');
  });

  it('skips a bot PR and a release branch', () => {
    repo.commit('work', { 'app.bs': 'x\n' });
    expect(run({ args: ['--pr-author', 'app/renovate'] }).exitCode).toBe(0);
    expect(run({ args: ['--pr-head-ref', 'release-3.8.0'] }).exitCode).toBe(0);
  });
});
