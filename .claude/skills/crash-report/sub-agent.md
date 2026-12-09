# Start /crash-report from a sub-agent

A parent that wants a weekly report staged without the conversation starts a sub-agent on Opus at effort `high` (it runs this skill's steps, so it takes this skill's pin). A sub-agent cannot ask the user, and every step after [Show the worksheet](SKILL.md#show-the-worksheet) needs the user's pasted backtraces or go-ahead, so it stops there. The parent shows the worksheet, asks for any missing label's go-ahead, and runs [Gather the backtraces and enrich](SKILL.md#gather-the-backtraces-and-enrich) and the steps after it itself, on the same worksheet path.

The Task prompt, with the CSV or zip path in place of `{{input}}`:

`Read .claude/skills/crash-report/SKILL.md and follow its steps from "Check the labels, dependencies and epics" through "Show the worksheet" for the input {{input}}. Create no label: report any missing one with its command. Then stop, since every later step needs the user. Return the worksheet path, the rendered worksheet, and the backtraces to ask for, each as its <basename>.brs:<line> and date.`
