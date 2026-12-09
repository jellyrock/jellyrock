# Start /translation-add from a sub-agent

A parent that wants a key added starts a sub-agent on Sonnet at effort `medium` (it runs this skill's steps, so it takes this skill's pin). The steps ask the user nothing, so the sub-agent runs them through, and the parent shows its diff.

The Task prompt, with the key or the English string in place of `{{key}}`:

`Read .claude/skills/translation-add/SKILL.md and follow its steps for the key or string {{key}}. Show the diff against locale/custom/en_US.json and every other file you changed, and do not commit.`
