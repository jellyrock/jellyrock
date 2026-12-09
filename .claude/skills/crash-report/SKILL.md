---
name: crash-report
description: "Turn Roku's weekly crash-report CSV, or a zip holding it, into tracked GitHub state: stage a worksheet (each cited version built, its lines mapped to source, existing issues found), fold in the backtraces you paste from Roku's dashboard, then route each crash by its exception code to a new [crash] issue, a record on its architectural epic, or counted noise. Nothing reaches GitHub before your go-ahead, and a rerun files nothing twice. Use when a fresh weekly crash report arrives. Not for one crash log from a device, a crash issue already filed, or a CI failure log."
model: opus
effort: high
---

# /crash-report: the weekly Roku crash CSV, into tracked issues and epic evidence

A run turns one weekly crash report into new `[crash]` issues, records on the architectural epics and a run-summary handoff, each crash routed by the exception code in its pasted backtrace.

**Watch for:** Roku keeps a crash's backtrace for 7 days, one click per crash, with no bulk export. Ask for every backtrace the run needs as soon as the worksheet is shown, each as the exact `<basename>.brs:<line>` and date, and only for crashes inside the report's window: an older one can never be enriched, so it stays held.

[`scripts/crash-report.js`](../../../scripts/crash-report.js) does the mechanical work through its subcommands `stage`, `enrich` and `file`: parsing, building, source maps, routing, the dedup search, the GitHub writes and the handoff. You show its results, gather the backtraces and hold the gate before any GitHub write. [`docs/dev/crash-reports.md`](../../../docs/dev/crash-reports.md) explains the workflow, [the three dispositions](../../../docs/dev/crash-reports.md#the-three-dispositions) and the routing table [`.crash-report/known-noise.yml`](../../../.crash-report/known-noise.yml).

## Check the labels, dependencies and epics

1. **The labels exist:** `gh label list --search crash`, `--search known-issue`, `--search epic`. For any that is missing, show the user its command from [crash-reports.md, "One-time setup"](../../../docs/dev/crash-reports.md#one-time-setup) and run it on their go-ahead.
2. **Dependencies:** `ls node_modules/source-map/source-map.js && ls node_modules/adm-zip/package.json`; run `npm ci` if either is missing.
3. **The epics are open:** each `aggregate` pattern's `tracker_issue` in `known-noise.yml` names a real epic (`gh issue view {{N}} --json state`).
4. **The working tree:** uncommitted changes are fine, since the build uses `git worktree`. Mention them, but don't stop.

## Stage the worksheet

The arguments are a path to the CSV, a path to a Roku zip (several CSVs and unrelated files are fine; the header filter sorts them), or pasted CSV text, which you save to a temporary file first: that path is `{{input}}` below. Pass `--min-devices N` or `--min-dates N` to change [the threshold](../../../docs/dev/crash-reports.md#threshold) (default 2 each).

```bash
WS=$(mktemp /tmp/crash-report-worksheet.XXXXXX.json)   # no --suffix: mktemp rejects it unless the template ends in X
node scripts/crash-report.js stage --input "{{input}}" --plan-out "$WS"
```

Nothing is written to GitHub. Every crash above the threshold starts `pending` and `needs-backtrace`, with a `mechanismHint` (`task-launch`, `network` or `other`). Expect about a minute per cited version.

## Show the worksheet

Read `$WS` and show:

1. An **input summary**: kind, source, CSVs found, ignored files, window dates, total rows, unique signatures, above and below the threshold.
2. An **action table**, one row per crash above the threshold: the signature and its source, function, mechanism, crashes, devices, dates and dedup match, ordered by `mechanismHint` (`task-launch` and `network` first, then `other`).
3. The rows **filtered out** below the threshold, with the reason.
4. Any **build errors**, prominently (the affected rows show `—`).

The `mechanismHint` only orders which backtraces to pull first: `task-launch` and `network` sites are the likeliest architectural classes (`&h29`, `&h23`), `other` sites the likeliest scoped bugs. Never route a crash on it: even an ordinary-looking line can be a compute-bound `&h23` timeout, and only the backtrace's exception code decides.

## Gather the backtraces and enrich

For every `needs-backtrace` row, ask the user to open its `<basename>.brs:<line>` on its date in Roku's dashboard (**View report → Backtrace**) and paste it back. One backtrace per signature is enough, since the code is stable per site. Batching is fine: collect the pastes (as `@file` references or inline), save each to a temporary file, then:

```bash
node scripts/crash-report.js enrich --worksheet "$WS" {{backtrace1.txt}} [{{backtrace2.txt}} ...]
```

`enrich` reads each `&hNN`, maps the frames to source and routes each crash. Read `$WS` again and show the table with each crash's `disposition` and exception code. Nothing is written to GitHub.

## Confirm the dispositions

Present the final plan: which crashes will **file** (new issues), which will **aggregate** (and to which epic), which still lack a backtrace and so are **held** (the `file` phase skips them), and the crashes below the threshold. Ask in chat, with the replies `proceed`, `restage {{thresholds}}` and `hold {{rows}}`, and wait.

## File the crashes

On `proceed`:

```bash
node scripts/crash-report.js file --worksheet "$WS"
```

`file` creates, comments on or reopens the issue for each `file` crash, upserts one record comment per `aggregate` crash onto its epic, and writes a run-summary handoff to `.claude/handoffs/crash-report-{{timestamp}}.md`.

## Report the summary

Read the handoff and recap: N filed (#…), N commented, N reopened, N aggregated to epics (#…), N suppressed, N skipped. Name any action that failed, for a retry by hand. Offer to investigate a filed issue in depth. Delete the worksheet: `rm "$WS"`.
