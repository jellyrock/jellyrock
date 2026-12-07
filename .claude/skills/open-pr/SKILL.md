---
name: open-pr
model: sonnet
effort: medium
description: "Open or update a pull request for this project the way it asks. Reads the repository's PR template, contributing guide and title rule live, runs the title check it names, drafts the title and body from your branch and your own words without inventing anything, and flags private details. On your ok it pushes the branch, then opens GitHub's new pull request page with the draft filled in, so you check the diff and press Create pull request. With a PR already open, it shows what changed and applies it on your ok. Needs the GitHub CLI (gh), signed in."
---

# /open-pr: open or update a pull request on GitHub

A run turns the commits on your branch into a pull request titled and described the way the project asks, and gives you a link that opens GitHub's new pull request page with the draft filled in, for you to read the diff and create it there; with a pull request already open from the branch, it brings that one's title and body up to date on your `ok`.

**Watch for:** nothing private (a home folder path, an email address, a token or key, a person's name), whether it came from the diff, the commits or the user's own words, appears in the title, the body or anything you show: say what kind of thing it was instead. A test run, a device, a version or a reason why that nobody gave is never written in: a claim nobody made misleads the reviewer.

## Read the state

First, when the request is not a pull request, say where it goes and stop: a bug or an idea with no code yet goes to `/report-issue`; a comment on someone else's pull request is made on GitHub; a security vulnerability follows the project's security policy before any public pull request.

```sh
bash .claude/skills/open-pr/pr-title.sh state
```

When its output has no `AUTH ready` line, the sign-in check stopped it and nothing else ran: the output is the whole message for the user, already in Markdown. Make it your reply as it is, outside any code block, and stop. Add no command or reason of your own: `gh`'s own advice is wrong inside a sandbox.

Otherwise act on each line as it says. A `STOP` line ends the run: say what it says, and print a command indented under it alone in a `text` block. On `REPO unknown`, ask in chat for the `owner/name` the pull request goes to, then run `bash .claude/skills/open-pr/pr-title.sh state {{owner/name}}`. On `REPO FAILED`, show that line and stop. A `SKIPPED` line stops nothing: keep it for the summary.

From its lines: `{{login}}` is the `AUTH ready` line's login, `{{repo}}` the `REPO` line's `owner/name` (the upstream, when a `FORK` line printed), `{{owner}}` its owner, `{{name}}` its name, `{{default}}` the `DEFAULT` line, `{{branch}}` the `BRANCH` line, `{{base}}` the `BASE` line, and `{{remote}}` and `{{head}}` the `TARGET` and `HEAD` lines. The PR template and the contributing guide print under `=== template` and `=== contributing`, read live from the repository or its owner's `.github` repository. With `=== template none`, the body has a `## Overview`, a `## Changes` and, when the user gave one, a `## Testing` section. From the contributing guide, and any developer guide it links for pull requests, take what they say about pull requests and titles. Every `gh` call in this skill reads, except the `gh pr edit` in [update-path.md](update-path.md): nothing is pushed, opened or edited without the user's `ok`.

## Gather the branch and the user's account

A title, body, commit subject, pattern, branch, head, base or default branch enters a command only as the body of a quoted here-document with a distinctive delimiter, read into a `"$variable"` or passed on standard input. Bash runs `$(…)` and backticks written into command text, so that holds for every command, one you add yourself included: never type those words between double quotes, after a flag, into an `echo` or into `node -e` code, and never type the branch's name: a checker gets it as `@branch` ([Draft and check the title](#draft-and-check-the-title)). Shell variables do not last between tool calls, so each command block sets what it uses.

Never open, list or check a file outside this checkout that the user mentions, and never type or show its path: a notes or log file holds more than they chose to publish. Call it what it is, such as "your notes file", and say they can paste the useful part with `edit: <text>`. The draft comes from their message and the branch.

```sh
IFS= read -r base <<'OPEN_PR_BASE_END'
{{base}}
OPEN_PR_BASE_END
bash .claude/skills/open-pr/pr-title.sh gather "$base" {{repo}}
```

It reads the merge settings and prints what lands, a sentence per line under `=== what lands`: never work that out yourself. Only when a line says it is not known or could not be read do the template's comments decide. When the commit message is the PR body, write the body for someone reading `git log`; otherwise it is for the reviewer.

Read the diff itself where the body needs it. The user's words come from the arguments. When neither they, the commits nor the diff show what the change does, ask in chat once. When the template has a testing section and the user did not say what they ran, ask in the same question. A missing why never stops the draft: the `edit: <text>` offer in [Hand over](#hand-over) covers adding one. An answer of nothing is written as "Not tested" with their reason, as the template asks.

## Draft and check the title

Write one line under 70 characters, in the form the template's first comment and the contributing guide state. Synthesize it from every commit, typed by what the change does to the product. Then check it:

- **The comment, the guide or a workflow names a script in this checkout that checks a title** (it exists, and its header, the comment or the workflow shows how it takes one): run it only through `pr-title.sh check`, which reads the draft on standard input and checks the commit subject from git in the same call. Never run the checker yourself, not even to try a title or the subject first: that call reports both. In the checker's command write `@title` where the title goes, `@body` where a file of the body goes and `@branch` where the branch's name goes (`bash {{script}} @title`, or `node {{script}} --pr-title @title --body-file @body`). The script fills each one in, and refuses a command with the branch's name typed into it. It always needs the body, so run it once the body is drafted ([Draft the body and sweep for private material](#draft-the-body-and-sweep-for-private-material)). It also scans the title and body for private material and prints that scan's `HIT` and `EMPTY` lines, then `SCAN exit <n>`:

```sh
bash .claude/skills/open-pr/pr-title.sh check bash {{script}} @title <<'OPEN_PR_DRAFT_END'
=== title
{{title}}
=== body
{{body}}
OPEN_PR_DRAFT_END
```

- **It names a file that only defines the rule** (a module listing the allowed types): read the rule there and check the title against it. A command you run to test it takes the title from a `"$title"` variable read as in the next block.
- **It names a workflow that holds a pattern:** copy the pattern from the file as written and test the title with this:

```sh
IFS= read -r title <<'OPEN_PR_TITLE_END'
{{title}}
OPEN_PR_TITLE_END
IFS= read -r pattern <<'OPEN_PR_PATTERN_END'
{{pattern}}
OPEN_PR_PATTERN_END
printf '%s' "$title" | grep -q -E -e "$pattern"
```

- **Nothing is named:** follow the stated form.

The summary says which of these happened.

On a one-commit branch where the commit's subject is what lands (the lines under `=== what lands`), check that subject too: with a script, the result is that call's `SUBJECT` line; otherwise hold what `git log -1 --format=%s` prints to the same rule, without typing it into a command.

When it fails or differs from the title, say what lands (the line under `=== what lands` about the subject, word for word). Run the block below, then print the one line it prints, as it is, alone in a `text` block, adding that it replaces the commit's whole message and that the user runs it, then runs `/open-pr` again:

```sh
bash .claude/skills/open-pr/pr-title.sh amend <<'OPEN_PR_TITLE_END'
{{title}}
OPEN_PR_TITLE_END
```

Then let the script decide the push; never decide it from the lines yourself. `{{subject}}` is the number on the `SUBJECT exit` line, or, when no script checks titles, `0` when the commit's subject follows the rule and `1` when it does not; on a branch with more than one commit, use `0`:

```sh
IFS= read -r base <<'OPEN_PR_BASE_END'
{{base}}
OPEN_PR_BASE_END
bash .claude/skills/open-pr/pr-title.sh push "$base" {{repo}} {{subject}}
```

It prints one line. On `PUSH hold`, offer no push and give no reason beyond the one that line states: end the draft with the command and "Reply `edit: <text>` to change the draft, such as adding or rewording why you made the change." On `PUSH offer`, follow the push question in [Hand over](#hand-over).

Never amend, rebase or force-push the user's branch: print the command and let them run it.

## Draft the body and sweep for private material

Start from the template. Keep each heading it has, in its order and spelling, and fill each section the way its hint comment asks, then remove the hint comments. Keep the user's wording where it fits.

- **Overview:** what changed, from the user's words, the commits and the diff. Then why, only when the user, a commit message or the open PR's current Overview says why, and in those words, first person included: "I got stuck" stays "I got stuck", never "a newcomer gets stuck". Add no cause, effect, audience, purpose or problem of your own, and never that something was missing or undocumented unless they said so, even when it is true. With no why, the Overview says only what changed, even where the hint asks for why.
- **Changes:** from the user's words and from what the commits and the diff show.
- **Testing:** only from what the user said. When they said nothing ran, the section says so in their words, or as "Not tested" with their reason when the hint asks for that. The hint's items they didn't mention stay out of the section altogether, neither as not run nor as not stated, because silence doesn't say what they did. List those items beside the draft as "The template also asks", for the user to add with `edit: <text>`.
- **Issues:** only from a reference the user or a commit gives. Write `Fixes #N` when the PR closes it and `Ref #N` when it is related, and confirm each with `gh issue view -R {{repo}} {{N}} --json number,title,state`.
- **A section nothing covers:** a required one stays, empty, and is named in the summary. An optional one is removed, heading included, unless its hint says to mark it (for example `None`).

A bare `#N` is always `{{repo}}`'s issue N; write another repository's as `owner/name#N`. Links are absolute `https://github.com/{{repo}}/blob/{{default}}/{{path}}` URLs for files already on the default branch; name a file the PR adds in backticks.

Then sweep and check. Pass the diff through the scan:

```sh
IFS= read -r base <<'OPEN_PR_BASE_END'
{{base}}
OPEN_PR_BASE_END
git diff "$base"...HEAD | bash .claude/skills/report-issue/issue-link.sh --scan
```

When [Draft and check the title](#draft-and-check-the-title) ran no checker script, pass the title and body through the scan too:

```sh
bash .claude/skills/report-issue/issue-link.sh --scan <<'OPEN_PR_DRAFT_END'
{{title}}

{{body}}
OPEN_PR_DRAFT_END
```

When a checker script ran, the scan of the title and body is the `HIT` and `EMPTY` lines in `pr-title.sh check`'s output, and running it again means running that `check` command again. A `HIT` line from the diff is a line of it that looks private (a home folder path, an email address, a token or key). Show each and ask in chat whether it belongs in the PR: that is the user's call, since it is their code. A `HIT` line from the draft is a private value you wrote: take it out. An `EMPTY` line is a heading with nothing under it: remove that section, heading included, when it is optional and its hint does not say to mark it; a required one stays and is named in the summary. Run the draft through the scan again until it prints no `HIT` line and an `EMPTY` line only for a required section. The scan cannot see a person's name, a private host or an address: read the title and body yourself for those, and take out what is private. Whatever you take out, say what kind of thing it was and never quote it. The same holds for the user's own words: a path or a name they gave is never repeated in what you show.

## Hand over

Show, in this order: the repository (and that it is the fork's upstream, when it is), base and head, the title alone in a `text` block (a title may hold backticks), the body in a fenced `markdown` block (a longer fence when the body holds one), what the template also asks for in Testing (when something is missing), what lands (each line under `=== what lands`, word for word and without the heading, with nothing of your own about what lands; the template's comments only when a line says it is not known or could not be read), the push state (the push target's line under `=== push state`, word for word: the branch is not pushed until the push below has run), each check this run ran, by the script it ran, and what it printed, what was taken out, and "Labels: the maintainers add them." Say what a check or CI does only from what this run printed or what a workflow file says, never when or on what CI will run it. Set no labels: they need triage access, and a `labels=` link parameter without it fails.

Only when `state` printed a `SKIPPED` line, add one line: "Skipped as masked by the sandbox:" and the names. With no such line, say nothing about skipping, masking or a sandbox.

The first question you ask after the draft, whatever it asks, offers "`edit: <text>` to change the draft, such as adding or rewording why you made the change", in those words. Write it the same way whether or not the Overview has a why, and never say whether a reason was given. When the path asks nothing before the link, the link's closing sentence covers it.

With a `PR open` line, follow [update-path.md](update-path.md) now in place of the rest of this step. With `PR none`, open it as follows.

A `TARGET none`, `TARGET fork` or `TARGET ask` line says what to do here. `{{n}}` is the count on `{{remote}}`'s line under `=== push state` from `gather` (run `gather` again after the branch or the remotes change). When that line says the push would be refused or the remote cannot be read, say so and stop.

Unless `PUSH hold` printed, when the branch has commits the remote lacks, ask in chat: "Reply `ok` to push `{{branch}}` to `{{remote}}` ({{n}} commit(s)), or `edit: <text>` to change the draft, such as adding or rewording why you made the change." On `ok`, run `git push -u {{remote}} HEAD`. When the push exits non-zero, show git's message and stop. After one that exits 0, run `bash .claude/skills/open-pr/pr-title.sh upstream {{remote}}`, since a sandbox can refuse the upstream and still exit 0. On `UPSTREAM not set`, say the branch was pushed but a plain `git push` will not know where to go, print the command it printed alone in a `text` block for the user to run in their own terminal, and go on. On `UPSTREAM set`, an error about writing the upstream needs nothing.

Then build the link, with the draft on standard input as `=== title` and the title, then `=== body` and the body. The script builds it, since encoding by eye mangles a value with a `&`, a `#` or a newline in it; the user opens the pull request after reading the diff, so never run `gh pr create`:

```sh
IFS= read -r default <<'OPEN_PR_DEFAULT_END'
{{default}}
OPEN_PR_DEFAULT_END
IFS= read -r head <<'OPEN_PR_HEAD_END'
{{head}}
OPEN_PR_HEAD_END
bash .claude/skills/report-issue/issue-link.sh --compare {{repo}} "$default" "$head" <<'OPEN_PR_DRAFT_END'
=== title
{{title}}
=== body
{{body}}
OPEN_PR_DRAFT_END
```

A `HIT` line means the sweep missed something: take it out and run it again. An `EMPTY` line for an optional section means the same: remove that section, heading included, and run it again. On exit 3 (`TOO LONG`), build the link with the title alone, and show the body in a fenced block to paste. Print the link alone in a `text` block, then say: "Open it, read the diff GitHub shows, change the title or description there if you want to (such as adding why you made the change), then press **Create pull request**."

A reply of `edit: <text>` at any gate changes the draft and runs its checks again.
