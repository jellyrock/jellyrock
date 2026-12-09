---
name: server-upgrade
description: "Triage a Jellyfin server release against JellyRock's API usage: read each candidate in the data report against the app code it cites, write a verdict per finding, and file the real ones as sub-issues of the release's digest behind one approval. A release candidate or master build is triaged locally into a handoff, with nothing filed. Use when a Jellyfin release digest or release-candidate issue is open. Not for one filed [server-upgrade] issue, or for rebuilding the manifest, fingerprints or report."
model: opus
effort: high
user-invocable: true
allowed-tools: Bash(node scripts/server-upgrade.js:*), Bash(node scripts/generate/spec-fingerprint.js:*), Bash(node scripts/generate/findings-candidates.js:*), Bash(npm run api-watch:findings:*), Bash(npm run docs:spec-fingerprints:*), Bash(gh issue create:*), Bash(gh issue comment:*), Bash(gh issue reopen:*), Bash(gh issue edit:*), Bash(gh issue close:*), Bash(gh issue view:*), Bash(gh issue list:*), Bash(gh api:*), Bash(gh label create:*), Bash(gh label list:*), Bash(ls:*), Bash(date:*), Read, Grep, Glob, Write
---

# /server-upgrade: investigate a Jellyfin release and file the issues that matter

A run turns a release's data report into one verdict per finding and files the real ones as sub-issues of its digest: stage 4 of [the pipeline](../../../docs/architecture/server-upgrade-automation.md), around the filer `scripts/server-upgrade.js`.

**Watch for:** write issues only through `server-upgrade.js execute`, after the user's `execute` reply: the script owns finding identity, so dedup stays stable across releases, and you own the call on each finding.

## Find or build the data report

The arguments are optional: the path to a data report (`.api-watch/cache/findings-candidates-{{from}}..{{to}}.json`), or a `{{from}} {{to}}` version pair. A report path in the arguments is the report.

A `{{to}}` that is a release candidate (an `-rcN`, `-betaN` or `-alphaN` suffix), `unstable`, `master` or a datestamp (`20240402201942`) takes the pre-release path: read [pre-release.md](pre-release.md) now and follow it in place of this step and the next. A stable `{{to}}` (`10.11.10`) goes on here.

With no arguments, `{{from}}` is what `node scripts/generate/spec-fingerprint.js --anchor` prints: the newest stable version with a committed fingerprint, since committing one is the acknowledgment ([ADR 0015](../../../docs/adr/0015-server-upgrade-anchor-vs-resolved-decoupling.md)). **Read it before writing the `{{to}}` fingerprint, and keep it for the whole run:** once that file exists, `--anchor` prints `{{to}}`. `{{to}}` is the version in the open digest's title (`gh issue list --label server-upgrade:tracker --state open --json number,title`); with none open, ask in chat for it.

If `.api-watch/cache/findings-candidates-{{from}}..{{to}}.json` is missing, build it, committing the `{{to}}` fingerprint first when there is none:

```bash
ls docs/architecture/spec-fingerprints/jellyfin-{{to}}.json 2>/dev/null \
  || node scripts/generate/spec-fingerprint.js {{to}}        # fetches and writes the fingerprint
npm run api-watch:findings {{from}} {{to}}                     # writes the gitignored report
```

`spec-fingerprint.js {{to}}` fetches from Jellyfin's OpenAPI archive: tell the user before running it. For a quick preview that commits nothing, `node scripts/generate/findings-candidates.js {{from}} {{to}} --fetch --stdout` prints the report; a real triage still commits the fingerprint.

## Check the labels and find the digest

CI's tracker workflow creates the `server-upgrade:` labels on every run, but not the per-finding `server-upgrade` label: if `gh label list --search server-upgrade` lacks it, create it with the description "Filed automatically by /server-upgrade from a Jellyfin release API diff".

Find the digest CI opened for `{{to}}`, titled `[server-upgrade] Jellyfin {{to}} — release triage`, with `gh issue list --label server-upgrade:tracker --state all --json number,title,state --limit 100`. With no digest yet (you are ahead of CI), open one with `gh issue create --title "[server-upgrade] Jellyfin {{to}} — release triage" --label server-upgrade:tracker --body "Triaged manually ahead of CI."`, since the digest is the better hub.

**A digest that is closed, or already labeled `server-upgrade:triaging`, was triaged before:** `execute --digest` rewrites its body with this run's verdicts alone, erasing the earlier record and its sub-issue lines. Tell the user, and file without `--digest` unless they ask for the rewrite.

## Read the report's counts

Tell the user from the report's `counts` block: how many candidates need investigation (`needsInvestigation`), the count of each type, and how many were `floorKnown` (resolved by the endpoint-availability ledger), `suppressed` or `frozenSkip`. Respect `suppressed: true` and `needsInvestigation: false`.

## Build the verdict template

```bash
SCAFFOLD=$(mktemp --suffix=.json /tmp/server-upgrade-scaffold.XXXXXX)
VERDICTS="${SCAFFOLD%.json}.verdicts.json"   # a new path for the filled verdicts
node scripts/server-upgrade.js scaffold --report {{report-path}} --out "$SCAFFOLD"
echo "$SCAFFOLD $VERDICTS"
```

Each shell call starts fresh: write the echoed paths out in full in later steps.

`scaffold` only reads: it lists each candidate the report marked `needsInvestigation`, with its stable `findingKey`, the `appUsage.sites` to read, a `severityGuess` and the base labels. If the template has no verdicts, tell the user nothing JellyRock uses changed from `{{from}}` to `{{to}}` and stop: that is the common, good outcome.

## Investigate each candidate

Load the scaffold with the Read tool. For every verdict entry, open each path in `appUsage.sites`, grep nearby for dispatch branches and capability guards, and decide. Read [cases.md](cases.md) first: it holds the cases the design doc lists and how each resolves.

**Cite the exact line, with a link pinned to a commit.** Every claim in a `rationale` that the app does or doesn't use something names the symbol and links the call site that proves it: the line that sends the changed surface, or the line that builds the request and leaves it out. `appUsage.sites` names files, not lines. Link `https://github.com/jellyrock/jellyrock/blob/{{sha}}/{{path}}#L{{line}}`, with `{{sha}}` from `git rev-parse origin/main` and the line read from that commit (`git show {{sha}}:{{path}}`). Pin upstream evidence the same way, through the tag's commit (`gh api repos/jellyfin/jellyfin/commits/v{{from}} --jq .sha`), since a tag can move. Never a bare `file:line` or a link to `main`: issue bodies outlive the code they cite. A rationale without its link is unfinished, since depth otherwise varies from run to run. The upstream PR behind a change is optional; don't hunt for it through rate-limited `gh search`.

Fill each entry in place, and never change its `findingKey`, since dedup across releases keys on it:

- `real` (bool), `severity` (`high`, `medium` or `low`), and `recommendedAction`:
  - **`file`:** a real problem, or an opportunity worth having. Needs a `draftIssueBody` in GitHub markdown: what changed, why it affects us, the cited sites, the suggested fix; the filer adds the provenance header and footer.
  - **`skip`:** investigated and not a real problem. No body, but a one-paragraph `rationale` records why we looked and passed.
  - **`monitor`:** real but deferred. `rationale` required; it is offered as a followup in [Report and capture what was deferred](#report-and-capture-what-was-deferred).
- Add any `labels` beyond the prefilled base set (`regression`, for example).

Write every entry, filled in, to the verdicts path with the Write tool, not back over the scaffold, which the Write tool refuses to overwrite unread. Every entry needs a `recommendedAction`: the filer reports one left blank as `missing-verdict` instead of dropping it.

## Plan the filing

```bash
PLAN=$(mktemp --suffix=.json /tmp/server-upgrade-plan.XXXXXX)
node scripts/server-upgrade.js plan --report {{report-path}} --verdicts {{verdicts-path}} --plan-out "$PLAN"
echo "$PLAN"
```

`plan` writes nothing to GitHub: it dedups each finding against existing `[server-upgrade]` issues and sorts it into `create`, `comment` (an open issue has it), `reopen` (a closed one has it) or a non-writing action.

## Show the plan and ask in chat

Read the plan file and show it as:

1. **Header:** the digest; `{{from}}` to `{{to}}` (floor `{{floor}}`); how many candidates were investigated; and the `floorKnown`, suppressed and frozen-skip counts from `reportCounts`.
2. **Sub-issue table**, one row per write action:

   | # | Action | Existing | Severity | Finding | Labels |
   |---|---|---|---|---|---|
   | 1 | create | (none) | high | endpoint removed: GET /Items/{itemId} | server-upgrade, bug |

3. **Investigated, not filing** (notes on the digest): the `skip` rows with their rationale, then the `monitor` rows.
4. **Needs attention:** any `missing-verdict` or `invalid-verdict` (its `problems` say why). Resolve these before filing, or those findings won't be filed.

Then ask in chat: `execute` files the plan as shown, `revise` goes back to [Investigate each candidate](#investigate-each-candidate) and plans again, `abort` stops with nothing filed. Recommend one with its reason, and wait for the reply: it is [the trust ratchet's](../../../docs/architecture/server-upgrade-automation.md#the-trust-ratchet) gate, one approval per release, and nothing files without it. A `create` action marked `autoFileEligible: true` is approved within this batch without a separate yes.

## File the issues

```bash
node scripts/server-upgrade.js execute --plan {{plan-path}} --digest {{digest-number}} --close-digest
```

It files each write action as a sub-issue of the digest, rewrites the digest's body with the verdicts, closes it once every candidate has a verdict, and writes a run summary to `.claude/handoffs/`. Leave out `--close-digest` to keep the digest open for discussion, and `--digest` when [Check the labels and find the digest](#check-the-labels-and-find-the-digest) said to.

## Report and capture what was deferred

Recap the run summary in a few lines: the issues filed, commented on and reopened, the counts skipped and monitored, whether the digest closed, and the summary's path.

Then close the loops:

- For each `monitor` finding worth tracking upstream, offer to record a followup, naming what to check upstream and what to do when it moves.
- If a spec-regeneration artifact recurs ([cases.md](cases.md#spec-regeneration-artifacts)), remind the user it can go in `.api-watch/suppressions.yml` so the next run drops it.
- The `{{to}}` fingerprint committed in [Find or build the data report](#find-or-build-the-data-report) is the acknowledgment, and becomes the next run's `{{from}}` once the triage merges. Nothing else moves.

Delete the temporary files: `rm -f {{scaffold-path}} {{verdicts-path}} {{plan-path}}`.
