---
name: report-issue
model: sonnet
effort: medium
description: "Report a bug or suggest a feature for this project. Reads the repository's issue forms (or its organization's defaults) live, sends questions and security reports to the right place, searches open and closed issues for duplicates, drafts each field from your own words without inventing anything, flags private details, and opens the issue form in your browser with the draft filled in, so you check it and press Submit on GitHub. Needs the GitHub CLI (gh), signed in. Use when you want to open an issue here."
---

# /report-issue: draft an issue and open it on GitHub

A run turns what you noticed (a bug, an idea, a change to something that exists) into a draft of the issue the project's own form asks for, and a link that opens that form on GitHub with the draft filled in, for you to check and submit there.

**Watch for:** each filled field holds only what the user said: a device model, a version or a step they didn't give, written in to satisfy a required field, misleads whoever triages it. A private value (a home folder path, an email address, a token or key, a person's name) never reaches a command, a search, the draft or the summary: say what kind of thing it was, such as "your notes file".

## Find the repository

With no arguments, ask in chat for the report in the user's own words first. When they want to add to an existing issue, say to open it on GitHub and comment there, and stop.

```sh
bash .claude/skills/report-issue/issue-link.sh --auth && bash .claude/skills/report-issue/issue-link.sh --repo
```

When its output has no `AUTH ready` line, the sign-in check stopped it and nothing else ran: the output is the whole message for the user, already in Markdown. Make it your reply as it is, outside any code block, and stop. Add no command or reason of your own: `gh`'s own advice is wrong inside a sandbox. On `AUTH ready`, read the rest.

On `REPO unknown`, ask in chat for the `owner/name` the issue belongs to, then run `bash .claude/skills/report-issue/issue-link.sh --repo {{owner/name}}`. On `REPO FAILED`, show that line and stop.

`{{repo}}` is the `REPO` line's `owner/name`, and `{{owner}}` is its owner. A `FORK` line means this checkout is a fork and `{{repo}}` is its upstream, where the issue belongs: say so in one line. When the `ISSUES` line says `false`, say the project takes no issues on GitHub and stop. Every `gh` call in this skill reads: the user submits on GitHub.

## Read the forms

The form folder is the first of these that answers, in {{repo}} and then in `{{owner}}/.github` (the organization's defaults): `.github/ISSUE_TEMPLATE`, `ISSUE_TEMPLATE`, `docs/ISSUE_TEMPLATE`.

```sh
gh api repos/{{repo}}/contents/.github/ISSUE_TEMPLATE --jq '.[] | select(.type == "file") | .name'
```

Read each file in it with `gh api repos/{{repo}}/contents/{{folder}}/{{file}} --jq '.content | @base64d'` (the organization's repository in place of {{repo}} when the folder came from there). A `.yml` or `.yaml` file other than `config.yml` is a form; `config.yml` holds `blank_issues_enabled` and `contact_links`. With no form folder anywhere, there are no forms. Field ids, required fields and options come from the forms as they are today, read in this run, never from a copy.

## Decide whether it is an issue

- **A question:** point to `https://github.com/{{repo}}/discussions` when the `DISCUSSIONS` line says `true`, and to the `contact_links` in `config.yml`; stop.
- **A security vulnerability:** never in a public issue. Find the security policy: `SECURITY.md` at the root, in `.github/` or in `docs/` of {{repo}}, else in `{{owner}}/.github` (`gh api repos/{{owner}}/.github/contents/SECURITY.md --jq '.content | @base64d'`). Give its link and what it says to do, and stop. With no policy, say to reach the maintainers privately, and stop.

Otherwise continue.

## Pick the form

Read each form's `name`, `description` and its intro `markdown` block: they say what each is for. Match the report to one. When two fit equally, show both with why and ask in chat which; that is the one question this skill asks. When none fits and `blank_issues_enabled` is false, name the forms there are, give `https://github.com/{{repo}}/issues/new/choose`, and stop. When none fits and blank issues are allowed, or there are no forms, continue without a form.

## Search for duplicates

Words from the report, and words you write from them (keywords, a title, a field), enter a command only as the body of a quoted here-document, read into a `"$variable"` or passed on standard input. That holds for every command, a second search included: never type them between double quotes or after a flag, because bash runs `$(…)` and backticks written into command text.

Search open and closed issues with two or three keywords from the report, none of them private, through the script only: never type `gh issue list` yourself. It takes one search on each line and runs each by title, then broadly. To try other or more keywords, put them in the here-document, as a line of their own:

```sh
bash .claude/skills/report-issue/issue-link.sh --search {{repo}} <<'REPORT_ISSUE_KEYWORDS_END'
{{keywords}}
REPORT_ISSUE_KEYWORDS_END
```

On `SEARCH FAILED`, say in the summary that the search for duplicates did not work, never that there are none.

Keep each likely match (number, state, title, link) for the summary. A match closed as fixed may mean a regression: say so there. Never stop here: the user decides on GitHub.

## Draft the fields

Never open, list or check a file the report mentions, and never type or show its path: a log or a notes file holds more than the user chose to publish, so they paste the part they choose. Files this skill names are read as its steps say. Keep the user's wording where it fits: a polished summary loses the details that find the bug.

Walk each field in the form's `body`, skipping `type: markdown`:

- **`input` and `textarea`:** fill from the report, keeping its wording. Numbered steps hold only the steps it gives, in its order. Fill an optional field only when the report covers it.
- **`dropdown` and `checkboxes`:** a link cannot fill them. When the report answers one, note the option to pick, spelled as the form spells it; otherwise note the field to fill.
- **`upload`, or a field with no `id`:** a link cannot fill it; note it to fill (a field with no `id` with its draft, to paste).
- **A file the report mentions** (a log, notes, a screenshot): leave it out of the draft, and note which field to paste its useful part into or attach it to, or the body when there is no form.
- **A required field the report doesn't cover:** leave it out of the draft and note it to fill. Never write a guess or a placeholder.

The title is one line that names the problem or the change specifically: what fails, and where.

With no form, the draft is a `title` and a `body`. The body has a `### What happened`, `### How to see it`, `### What you expected` and `### Version` section, each only when the report covers it.

## Build the link

Pass the draft to the script, which builds the link: encoding by eye mangles a value with a `&`, a `#` or a newline in it. Give it a line `=== title` and the title, then for each filled field a line `=== {{its id}}` and its text (with no form, `=== body` and the body). Give the form's file name as the second argument; with no form, leave it off.

```sh
bash .claude/skills/report-issue/issue-link.sh {{repo}} {{form file}} <<'REPORT_ISSUE_DRAFT_END'
=== title
{{title}}
=== {{field id}}
{{text}}
REPORT_ISSUE_DRAFT_END
```

It prints a `HIT {{field}}: {{line}}` line for each line that looks private, then `LENGTH` and `URL`. Take out of the draft each hit that is private (a home folder path, an email address, a token or key: describe it instead, such as "my log file"), read the draft yourself for a person's name or a private host or address, and run the script again. A hit that is not private, such as an API path that starts `/Users/`, stays: say why in the summary. On exit 3 (`TOO LONG`), move the longest optional field out of the draft, note it to paste on the form, and run it again.

## Hand it over

The user submits the issue on GitHub, never this skill: `gh issue create` drops the form's labels for anyone without write access and skips the form's required-field checks.

Show, in this order: the repository (and that it is your fork's upstream, when it is), the form, the title, each filled field (a plain issue's body in a fenced `markdown` block, a longer fence when it holds one), "Pick on the form" (each dropdown or checkbox answer, then "Make these picks on the form."; "nothing" when there are none), "Fill on the form" (each required field left empty, each upload, each field moved out of the link), what looked private (its kind, never the value) and what was done, and the possible duplicates, each with its link, and when it lists any, "If one of them is yours, comment there instead." Then the link alone in a `text` block, and: "Open it, check each field, then press **Submit new issue**."

A reply of `edit: <text>` changes the draft: run [Build the link](#build-the-link) again and show the new link.
