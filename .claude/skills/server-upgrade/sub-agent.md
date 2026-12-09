# Start /server-upgrade from a sub-agent

A parent that wants a release triaged without the conversation starts a sub-agent on Opus at effort `high` (it runs this skill's steps, so it takes this skill's pin). A sub-agent cannot ask the user, so it stops at [Show the plan and ask in chat](SKILL.md#show-the-plan-and-ask-in-chat). The parent shows the rendered plan and asks for `execute`, `revise` or `abort` in chat. On `execute` it runs [File the issues](SKILL.md#file-the-issues) and [Report and capture what was deferred](SKILL.md#report-and-capture-what-was-deferred) itself; on `revise` it starts a sub-agent again from [Investigate each candidate](SKILL.md#investigate-each-candidate) on the same verdicts and plan paths, which stay until the report step deletes them.

The Task prompt, with the report path in place of `{{report-path}}`:

`Read .claude/skills/server-upgrade/SKILL.md and follow its steps from "Find or build the data report" through "Plan the filing" with the report at {{report-path}} as the arguments; investigate each candidate against its cited sites and write verdicts; then render the plan as "Show the plan and ask in chat" lays it out and stop without running execute, since only the user's reply approves it. Return the rendered plan, the verdicts and plan file paths, the digest number, and the execute command you would run.`
