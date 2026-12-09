# Start /new-api-version from a sub-agent

A parent that wants a tier stood up starts a sub-agent on Sonnet at effort `medium` (it runs this skill's steps, so it takes this skill's pin). A sub-agent cannot ask the user, so it stops after each step with its diff, and the parent shows the diff, gets the go-ahead in chat and resumes it. It also stops at [Confirm a new tier is warranted](SKILL.md#confirm-a-new-tier-is-warranted) when the prompt names no breaking change.

The Task prompt, with the tier and the server version in place of `{{N}}` and `{{X}}`, and the breaking changes in place of `{{changes}}`:

`Read .claude/skills/new-api-version/SKILL.md and follow its steps to stand up apiVersion tier {{N}} for server version {{X}}, for these breaking changes: {{changes}}. Keep jellyfin-version-boundaries.yml, resolveApiVersion() and the sdkVN.bs manifest clamp in step. Wherever a step says to wait for the user, stop and report the step, its diff and what you would do next.`
