# JellyRock agent rules

JellyRock is a Jellyfin client for Roku, written in **BrighterScript** (`.bs`, transpiled to `.brs`) with **Roku SceneGraph** (`.xml`) for the UI. The Jellyfin REST API is wrapped by an in-house client and a persistent Task pool: see [`source/api/CLAUDE.md`](source/api/CLAUDE.md) and [`docs/architecture/api.md`](docs/architecture/api.md).

**JellyRock's upstream is [jellyfin-roku-legacy](https://github.com/jellyfin-archive/jellyfin-roku-legacy), forked at v2.2.5.** The repo now named `jellyfin/jellyfin-roku` is a separate fork (viv) that branched from the development line after v2.1.4, the last release in its history, so its issues and PRs are a sibling project's, not upstream's. History up to that branch point is shared by both.

## ⚠️ Mandatory rules

1. Don't make things up or assume them.
2. Ask a clarifying question when you're not sure.
3. Aim for best practice, industry standards, easy long-term maintenance, no regressions, and excellent UX and DX.
4. Look for the best possible solution to a problem, then give the user their best options.
5. Iterate on a plan with the user until they approve it, and only then start coding.
6. Verify a fix with the tests in [Verification commands](#verification-commands) before you commit it, never on reasoning alone. After an approved plan, give a manual test plan only for UI and runtime behavior the tests don't cover, with any debug-log output to expect.

## Agent rules

- **A new git worktree has no git hooks until `npm ci` runs in it,** so it commits and pushes with no checks. Put it under `.claude/worktrees/<name>`, never in a session scratchpad (npm masks the UUID in that path and `npm ci` fails). Run `npm ci` and confirm `.husky/_/pre-push` exists before committing; never symlink `node_modules`, or the branch runs the main checkout's dependencies. Creating one prompts the user (`permissions.ask` in [`.claude/settings.json`](.claude/settings.json)), so say why first. A hook step that runs git must clear `GIT_DIR`, as `.husky/pre-push` does.
- **Name a branch `<type>/<short-slug>`,** with the type the work's PR title will take: `feat/`, `fix/`, `chore/`, `docs/`, `refactor/`, `test/` or `ci/`. For example, `fix/roku-certification-package`.
- **Start a branch from `origin/main` with `--no-track`, after `git fetch`:** `git switch -c <branch> --no-track origin/main`, or `git worktree add --no-track -b <branch> <path> origin/main`. With `origin/main` as its upstream, one click of VS Code's Sync pushes the branch to `main` with no PR. Diff and count against `origin/main` too, since the local `main` lags. Never move a branch another checkout has checked out (`git update-ref` can): that checkout shows the commits it missed as reversed staged changes.
- **Never modify `CHANGELOG.md`:** CI writes it.
- **Don't re-run lint, build or format by reflex.** The pre-commit and pre-push hooks and CI run them, pre-push and CI run `test:scripts` too, and editors show BSC diagnostics. Run one to debug a failure or before any hook has run. No hook runs the device suites, so running them to finish device work is expected.
- **Guidance for later sessions goes in a `CLAUDE.md`,** never agent-private memory, which is per folder, uncommitted and reaches no other contributor.
- **Name no real server host, LAN or device address, or person in anything public:** tracked files, commits, PRs, issues. Name them by role ("a local HTTP server", "a Stick 4K"), and use an example address (`192.168.1.50`) where a test or guide needs one.
- **Never cite a gitignored path as a source in tracked content** (`tasks/`, `docs/projects/`, `.claude/handoffs/`, `.claude/plans/`), source comments included: a reviewer can't open it, and it is deleted when its work ends. Move a rationale worth citing to a tracked doc or decision record first. Naming one as a destination is fine.
- **A change ships with what the definition of done lists,** in the same PR: a feature's unit specs, RTA test, screenshot and user page, or a bug fix's test. Read [`docs/dev/definition-of-done.md`](docs/dev/definition-of-done.md) before you plan a feature, a setting or a fix, because CI does not check all of it.
- **A feature users can see ships with its page** in `docs/user/features/`, in the same PR: a `feat` PR adds it, and a change to what the feature does, needs or how it is used updates it. How: [`docs/dev/feature-pages.md`](docs/dev/feature-pages.md).

## Landing

How far an agent may land a change here without asking. Landing is a push to `main`, a PR merge, a deploy command or a change on a live host; a throwaway test in a scratch copy is not.

- **Level: `ask`.** Nothing reaches `main` without the operator's yes. Never push to `main` directly or force-push (branch protection lets the owner's login bypass it, so this rule is the gate), and never merge a PR without the operator's direct approval, even when every check passed. Opening a PR is fine.
- **Always ask:** before publishing a release or tag, and before anything posted publicly.
- **When waiting costs something** (harm due before the operator is likely back): get the fix ready short of landing it, try to reach the operator (a push notification, when the session has one), then wait. The report leads with the deadline.

## Repo facts

The facts the shared skills read, one slot each (they link `AGENTS.md#<slot>`).

### Capture types

decision, followup, running (the one-paragraph note of what is in flight, in the maintainer's notes)

### Public posture

`public`

### Docs check

`npm run lint:docs`

### Verification commands

- `npm run test:scripts`: the Vitest suite (scripts, BSC plugins, lint scripts), no device. Pre-push runs it when the push range has JS, and CI on every PR.
- `npm run validate`: the BrighterScript type check, of the app and then of `bsconfig-tests.json` (`validate:tests`).
- `npm run lint`: the lint chain CI runs; pre-push mirrors it, scoped to the files in the push range.
- `bash scripts/voice-check/voice-check.sh [<file.md>…]`: the house voice of `.claude/rules/writing-style.md`, per tracked Markdown file against `.voice-baseline.tsv` (a file may only go down); lint-staged runs it on each staged `.md`, and `npm run lint` on every file. `--lower` lowers a file's allowance to its current count.
- `npm run lint:comment-voice`: the same voice for code comments, per file against `.doc-voice-baseline.json`; `npm run lint` runs it too. `node scripts/lint/comment-voice-ratchet.js --lower-voice-baseline` lowers the allowances.
- On a Roku: **`npm run device:check` first**, before you ever say no device is reachable. It probes every device in `.env` over ECP, and a device that answers with a free lock is one you test on; for a device in use, it names the holder and a free device to run on instead. Then `npm run test:tdd` (one spec, fastest), `test:unit`, `test:integration` or `test:all`, and `npm run test:rta` for navigation and screen regressions (`test:rta:capture` to see the screens; [`rta-tests.md`](docs/dev/rta-tests.md)). No hook runs these; setup and debugger conflicts are in [`unit-tests-tdd.md`](docs/dev/unit-tests-tdd.md). A failed probe is reported as the probe failing, never as having no access; an install that fails after ECP answers is its own checked report. A fix is never called tested when only the build was checked.
- Never bare `bsc`, `vitest`, `markdownlint-cli2` or `spellchecker`: the npm wrappers carry the project files, plugins and config.
- Never `--no-verify`.

### Test failure lines

`^[[:space:]]*× `: a failed case in Vitest's default reporter
`^ FAIL  `: Vitest's failure heading, which names the file and the case

### Plan path

`.claude/plans/` (gitignored)

### Forge

backend: github
prs: always

## Capture & state discipline

**The journals are the maintainer's.** Contributors don't edit [`docs/decisions.md`](docs/decisions.md) or [`docs/architecture/tech-debt.md`](docs/architecture/tech-debt.md): the maintainer's own tooling writes them. The hooks, nudges and gates that keep them current print their own advice; [`system-shape.md`](docs/architecture/system-shape.md#4-enforcement-so-rules-dont-depend-on-memory) lists each one.

## Doc maintenance discipline

When you change a file in an architecture doc's `related-files:` frontmatter, re-read the doc. If the subsystem's shape or why changed, update the doc and bump its `last-reviewed` to today; otherwise say that neither changed and leave the date alone, since it records a real review. The end-of-turn hook lists those docs, and [`docs-stale-blocking.cjs`](scripts/lint/docs-stale-blocking.cjs) fails a PR that changes the territory of an architecture doc more than 120 days old without updating it.

## Where the rules live

This file holds only rules that apply across the repo. A folder with rules of its own has a `CLAUDE.md`, which loads when an agent reads a file in that folder; `git ls-files '*/CLAUDE.md'` lists them.

**The working principles for any change** are in [`.claude/rules/`](.claude/rules/), one rule per file. They load in every Claude Code session, except [`roku-runtime.md`](.claude/rules/roku-runtime.md), which loads when you read a file in `components/` or `source/`. Read them before any non-trivial change; an agent that doesn't load `.claude/rules/` reads them from that folder.

Why each subsystem is shaped the way it is: [`docs/architecture/README.md`](docs/architecture/README.md). How to do a task (tests, settings, migrations, debug flags): [`docs/dev/`](docs/dev/).

## Workflow

### Looking up Roku platform docs

Read Roku's developer docs from [`rokudev/dev-doc`](https://gitlab.com/rokudev/dev-doc) on GitLab, branch `v2.0`: the archived GitHub repo of that name serves stale data, and the rendered site at `developer.roku.com` blocks fetches and cuts off tables. To search, `git clone --depth 1 -b v2.0` it into the session scratchpad and grep; to read one file, fetch `https://gitlab.com/rokudev/dev-doc/-/raw/v2.0/<path>`. Start in `docs/REFERENCES/scenegraph/`, `docs/REFERENCES/brightscript/` or `docs/DEVELOPER/` (feature guides).

### Commit messages

Conventional Commits, as in `git log`: `type(scope): summary`. A PR's title becomes the squash commit's first line, and its type places the change in `CHANGELOG.md`; CI rejects a title whose type isn't one of those in [`scripts/lib/pr-title.js`](scripts/lib/pr-title.js).

### Pull requests

[`/open-pr`](.claude/skills/open-pr/SKILL.md) drafts a PR from `.github/pull_request_template.md` and the title rule. By hand, follow the template and [Commit messages](#commit-messages).
