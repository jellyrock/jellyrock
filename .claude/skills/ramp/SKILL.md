---
name: ramp
description: "Brief one JellyRock area before working in it: its scoped CLAUDE.md, architecture doc, tech-debt entries, recent commits, open PRs and issues, and the skills that mention it. Use when coming back to components, components/video, components/data, source, source/api, source/utils, tests, locale or scripts after more than two weeks away, or to brief a sub-agent before research there. Not for a first look at the whole repo (get a repo-wide state briefing), an area outside that list, or one question a full briefing would bury."
model: sonnet
effort: low
---

# /ramp: an area briefing

A run reads one area's rules, docs, tech debt and recent activity, changes nothing, and produces one Markdown briefing that a person or a sub-agent can act on.

## Pick the area

The arguments name one area from the description's list: the folders with a scoped `CLAUDE.md`. With no arguments, list the areas and ask in chat which one. For any other area, say it is cross-cutting and suggest a repo-wide state briefing or the closest area.

## Load the area's state

Run the aggregator once, scoped to the area:

```bash
node scripts/catchup-state.js --area=<area> --pretty
```

Its JSON holds the open PRs and issues whose titles match the area, the current branch's CI, pending handoffs, open upstream-watch issues, recent decisions, tech-debt counts and stale docs. Its `meta.keyword` is the area's search pattern: use it as `<keyword>` below.

Then read what the aggregator does not carry:

```bash
# Recent activity: the last 10 commits in the area
git log --oneline -10 -- <area>

# Scoped rules, full content
cat <area>/CLAUDE.md 2>/dev/null

# Architecture docs whose related-files name the area: find, then Read
grep -lE "^  - <area>" docs/architecture/*.md

# Tech-debt entries that mention the area
grep -B1 -A4 "^#### " docs/architecture/tech-debt.md | grep -i -E -B1 -A4 "<keyword>"

# Skills that mention the area
grep -l "<area>" .claude/skills/*/SKILL.md

# Pending handoffs that mention the area
grep -l -i -E "<keyword>" .claude/handoffs/*.md 2>/dev/null | head -5
```

## Compose the briefing

Write one Markdown briefing that a person and a sub-agent can both read, in this shape, with plain file references and no decoration. An empty section reads "(none)", so the shape stays the same.

```markdown
# Ramp briefing: <area>

## Scoped rules (auto-loaded when working in `<area>/`)

<full text of <area>/CLAUDE.md, or "no scoped CLAUDE.md exists yet">

## Architecture topic doc

<topic-name>: [`docs/architecture/<topic>.md`](docs/architecture/<topic>.md), last reviewed <its last-reviewed date>
<a one-paragraph summary of the doc's opening section>

(If more than one topic doc matches the area, list each.)

## Active tech debt for this area

- [`<slug>`](docs/architecture/tech-debt.md#<slug>): <one-line summary>

## Recent activity (last 10 commits in `<area>/`)

<git log --oneline output>

## Open issues and PRs touching this area

- Issues: #N, <title>; ...
- PRs: #N, <title> by @author; ...

## Related skills

- [`/<skill>`](.claude/skills/<skill>/SKILL.md): <one-line description>

## Pending handoffs touching this area

- `<path>`: <skill>, <relative-time>

## Suggested entry points

<two or three files to read first for the work likely needed; the architecture doc's `related-files:` is the strongest hint>
```

## Name the next step

If the briefing turns up something to act on (an open issue with traction, a tech-debt entry in files the user recently touched), end with one line naming it: investigate issue #N, or sweep the area's tech debt when a feature there is finished.
