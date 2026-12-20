# ADR 0072: The maintainer's journal lives outside the repo

**Status:** Accepted. Partially supersedes [ADR 0033](0033-contextual-doc-freshness.md) (the weekly workflow it kept for the journal cursor).
**Date:** 2026-12-19

**related-files**: `scripts/lint/docs-check.cjs`, `scripts/lint/known-failures.js`, `tests/rta/known-failures.json`, `.github/workflows/pr-checks.yml`, `AGENTS.md`, `docs/architecture/system-shape.md`, `docs/dev/contributing.md`

`docs/progress.md`, the journal of what is in flight, what shipped recently and the open followups, leaves the repo. The maintainer keeps it as working notes outside the repo and hands them to the next maintainer ([contributing.md](../dev/contributing.md#when-the-maintainer-changes)). Contributors never wrote it, since only the maintainer's tooling did. Yet keeping it in the tree took a workflow on every merge, local hooks and nudges, and a lint check. All of that goes with it: the post-merge sync that filled its Recently shipped list, the cursor reminder, the pre-push and session-start nudges, the weekly workflow ADR 0033 kept for its cursor, and the docs lint's check of its frontmatter. Git and the merged pull requests already hold what shipped. `docs/decisions.md`, `docs/adr/` and `docs/architecture/tech-debt.md` stay in the repo.

Tracked text cites only what a contributor can open. A known RTA failure names its issue (`#<number>`), never a followup id. A comment or doc states a gap in plain words ("not built yet", "has no test yet") with no pointer, and a gap that needs public tracking gets a GitHub issue. Earlier ADRs and decision notes keep their mentions of `docs/progress.md` and of followup ids as history: they now refer to the maintainer's notes.

Ruled out: replacing each pointer with "the maintainer's notes". A reader can't check that, and two pointers already named followups that had closed. Also ruled out: an issue for every open followup a comment cited, which would turn working notes into issues to triage.
