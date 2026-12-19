---
name: open-pr
model: sonnet
effort: medium
description: "Open or update a pull request for this project the way it asks. Reads the repository's PR template, contributing guide and title rule live, runs the title check it names, drafts the title and body from your branch and your own words without inventing anything, and flags private details. On your ok it pushes the branch, then opens GitHub's new pull request page with the draft filled in, so you check the diff and press Create pull request. With a PR already open, it shows what changed and applies it on your ok. Needs the GitHub CLI (gh), signed in."
---

# /open-pr: open or update a pull request on GitHub

A run drafts a pull request from your branch the way the project asks and links GitHub's new pull request page with it filled in; with one already open, it updates that one on your `ok`.

**Watch for:** nothing private (a home folder path, an email address, a token or key, a person's name) from the diff, the commits or the user's own words appears in the title, the body or anything you show: name its kind instead. Never write in a test run, a device, a version or a reason nobody gave: a claim nobody made misleads the reviewer.

## Read the state

When the request is not a pull request, say where it goes and stop: a bug or an idea with no code yet to `/report-issue`, a comment on someone else's pull request to GitHub, a security vulnerability to the project's security policy first.

```sh
bash .claude/skills/open-pr/pr-title.sh state
```

With no `AUTH ready` line, the sign-in check stopped it: reply with its output as it is (already Markdown, outside any code block), adding no command or reason (`gh`'s own advice is wrong in a sandbox), and stop.

Otherwise act on each line as it says. A `STOP` line ends the run: say it, with any command indented under it alone in a `text` block. On `REPO unknown`, ask in chat for the `owner/name` the pull request goes to and run `state {{owner/name}}`. On `REPO FAILED`, show the line and stop.

`{{repo}}` and `{{remote}}` come from the `REPO` (the upstream, when `FORK` printed) and `TARGET` lines, and each other `{{placeholder}}` from the `state` line of its name. With `=== template none`, the body has `## Overview`, `## Changes` and, when the user gave one, `## Testing`. Take what the contributing guide, and any developer guide it links for pull requests, says about pull requests and titles. Every `gh` call here only reads, except the `gh pr edit` in [update-path.md](update-path.md): nothing is pushed, opened or edited without the user's `ok`.

## Gather the branch and the user's account

A title, body, commit subject, pattern, branch, head, base or default branch enters any command, yours included, only as a quoted here-document with a distinctive delimiter, read into a `"$variable"` or passed on standard input, since bash runs `$(…)` and backticks in command text: never between double quotes, after a flag, in an `echo` or in `node -e` code, and never the branch's name typed (a checker gets `@branch`). Shell variables do not last between tool calls: each block sets its own.

Never open, list or check a file outside this checkout that the user mentions, and never type or show its path: a notes or log file holds more than they chose to publish. Call it what it is ("your notes file") and say they can paste the useful part with `edit: <text>`.

```sh
IFS= read -r base <<'OPEN_PR_BASE_END'
{{base}}
OPEN_PR_BASE_END
bash .claude/skills/open-pr/pr-title.sh gather "$base" {{repo}}
```

Never work out what lands yourself: only when a line under `=== what lands` says it is not known or could not be read do the template's comments decide. When the commit message is the PR body, write the body for someone reading `git log`; otherwise for the reviewer.

Read the diff where the body needs it. When neither the user's words, the commits nor the diff show what the change does, ask in chat once, and in the same question ask what they ran when the template has a testing section they did not cover. A missing why never stops the draft: the `edit: <text>` offer covers it.

## Draft and check the title

Write one line under 70 characters in the form the template's first comment and the contributing guide state, from every commit, typed by what the change does to the product.

When the comment, the guide or a workflow names a script in this checkout that checks a title (it exists, and its header, the comment or the workflow shows how it takes one), run it only through the `pr-title.sh check` command `gather`'s NOTE shows, with checker words such as `bash {{script}} @title` or `node {{script}} --pr-title @title --body-file @body`, never by itself, not even to try a title. It also checks the commit subject and scans the title and body (`HIT` and `EMPTY` lines), so run it once [the body](#draft-the-body-and-sweep-for-private-material) is drafted.

When no script checks titles, read [title-rules.md](title-rules.md) now. The summary says which way the title was checked.

On a one-commit branch whose commit subject is what lands, `check`'s `SUBJECT` lines check that subject too. When it fails or differs from the title, `check` prints an `AMEND` line: say the line under `=== what lands` about the subject, word for word, and print the command after `AMEND: ` alone in a `text` block, adding that it replaces the commit's whole message and that the user runs it, then runs `/open-pr` again.

The script decides the push, never you. `{{subject}}` is the number on the `SUBJECT exit` line (from [title-rules.md](title-rules.md) when no script ran), and `0` on a branch with more than one commit:

```sh
IFS= read -r base <<'OPEN_PR_BASE_END'
{{base}}
OPEN_PR_BASE_END
bash .claude/skills/open-pr/pr-title.sh push "$base" {{repo}} {{subject}}
```

A `PUSH hold` line says what the draft then says; on `PUSH offer`, ask the push question in [Hand over](#hand-over). Never amend, rebase or force-push the user's branch: print the command for them.

## Draft the body and sweep for private material

Start from the template: keep each heading in its order and spelling, fill each section as its hint comment asks, remove the hint comments, and keep the user's wording where it fits.

- **Overview:** what changed, from the user's words, the commits and the diff. Then why, only when the user, a commit message or the open PR's Overview says why, in those words, first person included ("I got stuck" never becomes "a newcomer gets stuck"). Add no cause, effect, audience, purpose or problem of your own, and never that something was missing or undocumented unless they said so, even when true. With no why, say only what changed, even where the hint asks for why.
- **Changes:** from the user's words and what the commits and the diff show.
- **Testing:** only what the user said. When nothing ran, say so in their words, or "Not tested" with their reason when the hint asks. Leave the hint's items they did not mention out entirely, neither as not run nor as not stated, since silence says nothing; list them beside the draft as "The template also asks", to add with `edit: <text>`.
- **Issues:** only a reference the user or a commit gives: `Fixes #N` when the PR closes it, `Ref #N` when related, each confirmed with `gh issue view -R {{repo}} {{N}} --json number,title,state`.
- **A section nothing covers:** a required one stays, empty, and is named in the summary. Remove an optional one, heading included, unless its hint says to mark it (such as `None`).

A bare `#N` is `{{repo}}`'s issue N; write another repository's as `owner/name#N`. Link a file already on the default branch as `https://github.com/{{repo}}/blob/{{default}}/{{path}}`; name a file the PR adds in backticks.

Then scan the diff:

```sh
IFS= read -r base <<'OPEN_PR_BASE_END'
{{base}}
OPEN_PR_BASE_END
git diff "$base"...HEAD | bash .claude/skills/report-issue/issue-link.sh --scan
```

The title and body's scan is in `check`'s output, so a rescan runs `check` again. Show each `HIT` line from the diff and ask in chat whether it belongs, since it is the user's code; take out each one from the draft, since you wrote it. An `EMPTY` line is a section nothing covers, handled as above. Rescan until no `HIT` line is left and an `EMPTY` line only for a required section. The scan cannot see a person's name, a private host or an address: read for those yourself. Whatever you take out, name its kind and never quote it, the user's own words included.

## Hand over

Show, in this order:

1. The repository (and that it is the fork's upstream, when it is), base and head.
2. The title alone in a `text` block, and the body in a fenced `markdown` block (a longer fence when the body holds one).
3. What the template also asks for in Testing, when something is missing.
4. What lands and the push state, copied as `gather`'s NOTE says (the branch is not pushed until the push below has run).
5. Each check this run ran, by its script, and what it printed (what a check or CI does only from that or a workflow file, never when or on what CI runs it); what was taken out; and "Labels: the maintainers add them." Set no labels: that needs triage access, and a `labels=` link parameter without it fails.
6. Only when `state` printed a `SKIPPED` line: "Skipped as masked by the sandbox:" and the names. Otherwise say nothing about skipping, masking or a sandbox.

The first question after the draft, whatever it asks, offers "`edit: <text>` to change the draft, such as adding or rewording why you made the change", in those words, whether or not the Overview has a why, and never says whether a reason was given. When nothing is asked before the link, its closing sentence covers it.

A `TARGET none`, `TARGET fork` or `TARGET ask` line says what to do here. `{{n}}` is the count on `{{remote}}`'s line under `=== push state` (run `gather` again after the branch or the remotes change); when that line says the push would be refused or the remote cannot be read, say so and stop.

Unless `PUSH hold` printed, when the branch has commits the remote lacks, ask in chat: "Reply `ok` to push `{{branch}}` to `{{remote}}` ({{n}} commit(s)), or `edit: <text>` to change the draft, such as adding or rewording why you made the change." On `ok`, run `git push -u {{remote}} HEAD`; on a non-zero exit, show git's message and stop. After exit 0, run `bash .claude/skills/open-pr/pr-title.sh upstream {{remote}}`, since a sandbox can refuse the upstream and still exit 0. Act on an `UPSTREAM not set` line as it says. On `UPSTREAM set`, an error about writing the upstream needs nothing.

Then, with a `PR open` line, follow [update-path.md](update-path.md); with `PR none`, [create-path.md](create-path.md).

A reply of `edit: <text>` at any gate changes the draft and runs its checks again.
