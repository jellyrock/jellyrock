# Update an open pull request

Read this from [Hand over](SKILL.md#hand-over) when `pr-title.sh state` printed `PR open`. `{{number}}` and `{{url}}` come from that line, and `{{title}}` and `{{body}}` from the indented text under `=== open title` and `=== open body`. The only `gh` call in this skill that writes is the `gh pr edit` below.

The push in [Hand over](SKILL.md#hand-over) has run by now, when the branch had commits the PR lacked. Compare the new title and body with `{{title}}` and `{{body}}`. When nothing changed, say the PR is up to date, give `{{url}}`, and stop. Otherwise show the title change and the body section by section, marking each section where the PR's current text holds something the new draft lacks as "possibly edited by hand on GitHub". Ask in chat for `apply`, `skip` (print `{{url}}` and stop) or `edit: <text>` to change the draft, such as adding or rewording why you made the change (then show the diff again). On `apply`, run this. When the title did not change, leave out the `read` with its here-document and `--title "$title"`. When the body did not change, leave out `--body-file -` with its here-document.

```sh
IFS= read -r title <<'OPEN_PR_TITLE_END'
{{title}}
OPEN_PR_TITLE_END
gh pr edit {{number}} -R {{repo}} --title "$title" --body-file - <<'OPEN_PR_BODY_END'
{{body}}
OPEN_PR_BODY_END
```

Print `{{url}}`, and say the earlier description stays in the PR's **edited** history.
