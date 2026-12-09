# Start /ramp from a sub-agent

A parent that wants an area briefing starts a sub-agent on Sonnet at effort `low` (it runs this skill's steps, so it takes this skill's pin). The steps ask the user only when no area is given, so the prompt always names one. The parent uses the briefing as its source for that area's rules and recent state.

The Task prompt, with the area in place of `{{area}}`:

`Read .claude/skills/ramp/SKILL.md and follow its steps for the area {{area}}; report the briefing.`
