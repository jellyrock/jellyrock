# Start /new-setting from a sub-agent

A parent that wants a setting drafted starts a sub-agent on Sonnet at effort `medium` (it runs this skill's steps, so it takes this skill's pin). A sub-agent cannot ask the user, so it stops where [Confirm a setting is the right answer](SKILL.md#confirm-a-setting-is-the-right-answer) says to ask (an existing setting that already covers the behavior), and the parent asks in chat and resumes it.

The Task prompt, with the setting in place of `{{setting}}`:

`Read .claude/skills/new-setting/SKILL.md and follow its steps for adding the setting {{setting}}. Show each step's file paths and diff and do not commit. Wherever a step says to ask the user, stop and report the step, its diff so far and the question.`
