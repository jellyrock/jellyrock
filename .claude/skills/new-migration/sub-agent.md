# Start /new-migration from a sub-agent

A parent that wants a migration drafted starts a sub-agent on Sonnet at effort `medium` (it runs this skill's steps, so it takes this skill's pin). A sub-agent cannot ask the user, so it stops where a step says to ask (the release a constant ships in, what happens when a section has both keys), and the parent asks in chat and resumes it.

The Task prompt, with the change in place of `{{change}}`:

`Read .claude/skills/new-migration/SKILL.md and follow its steps for this change: {{change}}. Show each step's diff and do not commit. Wherever a step says to ask the user, stop and report the step, its diff so far and the question.`
