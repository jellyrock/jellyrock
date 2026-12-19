# Check a title with no checker script

Read this from [Draft and check the title](SKILL.md#draft-and-check-the-title) when nothing names a script in this checkout that checks a title. Find which case holds:

- **A file that only defines the rule** (a module listing the allowed types): read the rule there and check the title against it. A command that tests it takes the title from a `"$title"` variable, read as in the next block.
- **A workflow that holds a pattern:** copy the pattern from the file as written and test the title with this:

```sh
IFS= read -r title <<'OPEN_PR_TITLE_END'
{{title}}
OPEN_PR_TITLE_END
IFS= read -r pattern <<'OPEN_PR_PATTERN_END'
{{pattern}}
OPEN_PR_PATTERN_END
printf '%s' "$title" | grep -q -E -e "$pattern"
```

- **Nothing:** follow the stated form.

Then run `check --none`, which runs no checker: it prints the commit's `SUBJECT` line, an `AMEND` line when the subject differs from the title, and the scan of the title and body. Run it again for each rescan.

```sh
bash .claude/skills/open-pr/pr-title.sh check --none <<'OPEN_PR_DRAFT_END'
=== title
{{title}}
=== body
{{body}}
OPEN_PR_DRAFT_END
```

On a one-commit branch whose commit subject is what lands, hold that `SUBJECT` line to the same rule, without typing it into a command. The push step's `{{subject}}` is `0` when it follows the rule and `1` when it does not.
