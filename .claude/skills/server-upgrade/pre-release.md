# The pre-release path

[Find or build the data report](SKILL.md#find-or-build-the-data-report) sends a run here when `{{to}}` is a release candidate, the literal `unstable` or `master`, or a datestamp. This path investigates locally and files no GitHub issues: the issues come from the stable run once the release ships. The design doc's [pre-release section](../../../docs/architecture/server-upgrade-automation.md#pre-release-channels-rc--unstablemaster) has the background. Labels, the digest and its counts exist for GitHub, and a pre-release has no digest, so skip them.

## Resolve the versions

Explicit arguments always win.

- **Release candidate:** the open `server-upgrade:rc` issue CI opened for it names both versions (`gh issue list --label server-upgrade:rc --state open --json number,title,body`): its body gives the exact `/server-upgrade {{from}} {{to}}` command. `{{from}}` is the previous release candidate of the same version that has an issue, else the reviewed anchor, so when `rc2` lands its issue diffs `rc1` to `rc2` and shows only what changed since.
- **Unstable or master:** pass `unstable` (or `master`) as `{{to}}`. `findings-candidates.js` resolves it to the newest immutable datestamped build and prints `resolved unstable → {{datestamp}}` to stderr; the datestamp also lands in the report's `toVersion`. Tell the user the datestamp: it makes the run reproducible and is the next `{{from}}` for a master-to-master diff. `{{from}}` defaults to the latest acknowledged stable, or a prior datestamp you pass. The mutable `jellyfin-openapi-unstable.json` pointer is never pinned.

## Build the report in memory

Commit no fingerprint: the archive is permanent, so `--fetch` can rebuild these throwaway anchors any time, and a committed fingerprint means a reviewed stable release. Tell the user this fetches any spec not already in `.api-watch/cache/`.

```bash
node scripts/generate/findings-candidates.js {{from}} {{to}} --fetch
# {{to}} may be a version, a release candidate, or the literal unstable or master.
```

The script names the cache file itself (`.api-watch/cache/findings-candidates-{{from}}..{{datestamp}}.json` for unstable) and prints that path: use it as the report path. Leave out `--stdout`: it writes no file, so you would have to name one by hand, and for unstable you would name it after the token, not the build.

## Investigate

Follow [Build the verdict template](SKILL.md#build-the-verdict-template) and [Investigate each candidate](SKILL.md#investigate-each-candidate) as written, with the printed path as the report path; they don't depend on the channel. Here a `file` verdict needs no full `draftIssueBody`, since the verdicts file is a temporary: put the fix direction in the handoff's list instead (what changed, the cited sites, how removal versus rename resolved, the suggested fix). Each verdict still needs a short `rationale`, as the record of why.

## Write the handoff, not issues

Skip the router's filing steps: they file GitHub issues, which a pre-release run never does, so make no `gh` writes. Write a handoff to `.claude/handoffs/server-upgrade-prerelease-{{resolved-to}}-{{timestamp}}.md`, named with the report's `toVersion` (the datestamp for unstable), not the word `unstable`, so the handoff is reproducible and sorts by build. Record the `{{from}}` to `{{resolved-to}}` window, each verdict with its rationale, and a **to fix proactively** list: the findings you would `file`, as fix targets, not issues. For an unstable or master run, lead that list with the breaking findings that need investigation: they are the work a new `>= N` API tier would absorb. If any warrants a new tier, point the user at `/new-api-version`.

## Close the loop

Follow [Report and capture what was deferred](SKILL.md#report-and-capture-what-was-deferred), with the handoff in place of the run summary; a pre-release run commits no fingerprint, so it acknowledges nothing. For a release candidate, offer to close its `server-upgrade:rc` issue: closing it is the acknowledgment, and the next release candidate's issue diffs from this one. For unstable, the pinned datestamp lives in the handoff, since master moves too fast for a daily cursor.
