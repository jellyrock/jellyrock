# Open a new pull request

Read this from [Hand over](SKILL.md#hand-over) when `pr-title.sh state` printed `PR none`, once the push has run or was not needed.

The script builds the link, since encoding by eye mangles a `&`, a `#` or a newline. Never run `gh pr create`: the user creates the pull request after reading the diff.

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

A `HIT` line means the sweep missed something, and an `EMPTY` line for an optional section means it stays: take it out and run it again. On exit 3 (`TOO LONG`), build the link with the title alone and show the body in a fenced block to paste. Print the link alone in a `text` block, then: "Open it, read the diff GitHub shows, change the title or description there if you want to (such as adding why you made the change), then press **Create pull request**."
