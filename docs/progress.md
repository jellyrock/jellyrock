---
last-updated: 2026-12-19
---

# Progress

Live state cursor — repo-scoped, ~14-day rolling. The "where did I leave off, what just shipped, what's open" surface.

Sections:

- **Currently running** — 1-2 sentences on what's actively in flight
- **Recently shipped** — newest first; bullets older than 14 days are pruned automatically by the post-merge journal-sync
- **Open followups** — grouped by area; deferred work that's not yet issue-shaped or tech-debt-shaped

This file is updated through skills, not raw markdown edits:

- `/log followup "<text>" --area=<name>` to add an open followup
- `/done <slug-or-keyword>` to flip a followup → recently-shipped
- `/log decision` for decisions (ADR-grade lands in [`docs/adr/`](adr/README.md); sub-architectural in [decisions.md](decisions.md)) — not here

Drift is gated by `npm run lint:docs` — **FAILs** when `last-updated` is >7 days old AND there are commits since.

## Currently running

## Recently shipped

Newest first. Prepended by the post-merge journal-sync (and `/done`). Bullets older than 14 days are pruned automatically by that same sync; `/catchup` is only a backstop.

- 2026-12-19: chore(api): Name where a lost API request is when a wait gives up
- 2026-12-19: chore(device-lock): Report an expired lease in `device:status`
- 2026-12-19: chore(device-lock): Degrade on a failed read, hint at a dead holder
- 2026-12-19: chore(device-lock): Free a run's lock only while that run still holds it
- 2026-12-19: chore(rta): Hand capture and demo restores to the restore helper
- 2026-12-19: chore(rta): Build the checkout before every RTA deploy
- 2026-12-19: chore(device-lock): Refuse a local run that cannot take the lock
- 2026-12-19: fix(settings): Keep Home's section order out of the registry
- 2026-12-19: test(rta): Skip Home section keys in the restore and name a sign-out
- 2026-12-19: test(rta): Name the fills a stuck screen still waits on
- 2026-12-17: test(rta): Share Home starts in dialogs, slow-library and grid-paging
- 2026-12-17: test(rta): Record why every cold start happened
- 2026-12-17: test(rta): One readiness rule for every Home tab
- 2026-12-16: chore(scripts): Close the dirty-tree flake-check followup by audit
- 2026-12-16: chore(scripts): Keep `device:release` and the RTA restore helper safe
- 2026-12-16: test(rta): Share Home starts in the library-landing specs
- 2026-12-16: test(rta): Share Home starts in the four plain-seed fault specs
- 2026-12-16: test(rta): Reopen a hidden OSD before walking its buttons
- 2026-12-16: test(rta): Share Home starts in `home.arrive()` through `startFrom()`
- 2026-12-15: test(rta): Write the request-fault hook back instead of restarting
- 2026-12-15: test(rta): Restart for session filters only when a test left them set
- 2026-12-15: test(rta): Write the library landing live in the library specs
- 2026-12-15: test(rta): Write library settings live, so screens share one start
- 2026-12-15: test(rta): Wait for Home's own settled signal after a cold start
- 2026-12-15: test(rta): Bound the console capture's ready wait with a deadline
- 2026-12-15: test(rta): Skip to the end of the Cinema Mode intro in `playback-advance`
- 2026-12-15: test(rta): Count an app crash only after this run's own launch
- 2026-12-15: test(rta): Record each spec file's time in the nightly report
- 2026-12-15: ci(device-tests): Flag a PR whose device tests run slower than main
- 2026-12-15: test(rta): Record the tree each device run tested
- 2026-12-15: test(rta): Print each spec's clean-run history and name its splits
- 2026-12-14: test: Keep Rooibos suite names short enough to print whole
- 2026-12-14: chore: Delete the Rooibos coverage patch brighterscript made redundant
- 2026-12-14: test: Record a Rooibos run whose build never started as `crashed`
- 2026-12-14: test(rta): Record every failed test in the run record
- 2026-12-14: test(rta): Name an app crash and count a launch crash as failed
- 2026-12-14: test(rta): Print the server line on every RTA run
- 2026-12-14: test(rta): Let the SyncPlay direct-join case set its own focus
- 2026-12-14: test(rta): Retire the focus-guess key re-send
- 2026-12-14: test(rta): Read Home's library tiles in batches
- 2026-12-14: test(rta): Record the overhang walk's lost first Up in the run ledger
- 2026-12-14: test(rta): Keep one copy of the search hints wait
- 2026-12-14: refactor(navigation): Route keys lost in a screen swap to the scene
- 2026-12-14: chore(screenshots): Bundle store frames from the screenshots repo
- 2026-12-13: test(rta): Blame the stepped drop wait only when the index moved
- 2026-12-13: test(rta): Name the overhang in the walk's declined-press record
- 2026-12-13: test(rta): Read the grid tile walk from the active view
- 2026-12-13: test(rta): Wait for detail rows before the child-detail Down
- 2026-12-13: chore(lint): Turn off the bslint `prefer-dot-access` rule
- 2026-12-13: docs(rta): Split `rta-tests.md` by reader
- 2026-12-13: docs(rta): Move the RTA harness rationale and inventories to `rta-harness.md`
- 2026-12-13: test(rta): Add `npm run rta:probe` for throwaway device probes
- 2026-12-13: test(rta): Make the steps.js `press` refuse a second argument
- 2026-12-13: test(rta): Ban old-style imports in RTA specs with `no-restricted-imports`
- 2026-12-13: test(rta): Migrate the bench specs to screens and verbs
- 2026-12-13: test(rta): Migrate the nightly gate specs to screens and verbs
- 2026-12-13: test(rta): Migrate the library grid cell specs to screens and verbs
- 2026-12-13: test(rta): Move the leak and thread-peak gates to screens and verbs
- 2026-12-13: test(rta): Run RTA spec files in path order
- 2026-12-13: test(rta): Migrate the bench-node specs to a shared bench helper
- 2026-12-13: test(rta): Migrate the in-screen action waits spec to screens and verbs
- 2026-12-13: test(rta): Migrate the deep-link spec to screens and verbs
- 2026-12-12: fix(livetv): Open the TV guide on the half hour and keep it there
- 2026-12-12: test(rta): Migrate the Live TV guide specs to screens and verbs
- 2026-12-12: fix(livetv): Keep the Filter menu focused while the guide reloads
- 2026-12-12: test(rta): Migrate the library grid specs to screens and verbs
- 2026-12-12: docs: Update the README
- 2026-12-12: test(rta): Migrate the Settings-driven specs to screens and verbs
- 2026-12-12: test(rta): Migrate `dialogs` details and `backdrop-mode` to verbs
- 2026-12-12: test(rta): Migrate the OSD cases of `dialogs.spec.js` to screens and verbs
- 2026-12-12: test(rta): Migrate the Home specs to screens and verbs
- 2026-12-12: test(rta): Migrate the sign-in specs to screens and verbs
- 2026-12-12: test(rta): Migrate `overhang-cluster` to screens and verbs
- 2026-12-12: test(rta): Migrate the Search specs to screens and verbs
- 2026-12-12: test(rta): Migrate Page Settings and Genre Skeleton to screens and verbs
- 2026-12-12: test(rta): Migrate Library Tabs and Header Strip to screens and verbs
- 2026-12-12: test(rta): Reuse Home after returning to a later column
- 2026-12-11: chore(device-lock): Trace handoff responses on request
- 2026-12-11: chore: Prevent stale heartbeats from overwriting Roku device locks
- 2026-12-11: test(rta): Migrate SyncPlay specs to screens and verbs
- 2026-12-11: test(rta): Migrate the remaining plain playback specs
- 2026-12-10: test(rta): Migrate `playback-start` onto screens and verbs
- 2026-12-10: test(rta): Migrate `audio-seek` onto screens and verbs
- 2026-12-10: test(rta): Add spec verbs, screen objects and an old-style ratchet
- 2026-12-10: chore(scripts): Filter area PRs and issues by title in `catchup-state`
- 2026-12-09: chore(scripts): Print the area keyword in `catchup-state.js` meta
- 2026-12-09: chore(scripts): Name the server-upgrade label step by its heading
- 2026-12-09: chore(plugins): Make `no-direct-sdk` an error and name both suppression forms
- 2026-12-08: chore: File the `no-direct-sdk` severity followup
- 2026-12-08: chore: Point a test at a tracked skill path and reword a hook comment
- 2026-12-08: refactor(rta): Wait for a screen to settle instead of a fixed sleep
- 2026-12-08: chore(rta): Name the known failures a run hits
- 2026-12-08: chore(rta): Require an explicit server; read `JELLYROCK_RTA_ENV`
- 2026-12-07: ci(rta): Start the nightly run from a home-server timer
- 2026-12-07: ci(rta): Seal each attempt's private logs into an encrypted artifact
- 2026-12-07: ci(rta): Run the full suite nightly and report each night
- 2026-12-07: test(rta): Capture fully painted screenshots and reuse the refresh PR
- 2026-12-07: test(icons): Give the icon drift gate its own timeout
- 2026-12-07: test(rta): Capture the store screenshots on the fixture server
- 2026-12-06: test(rta): Stop the run at once when the Roku refuses remote keys
- 2026-12-06: ci(rta): Start the test server on the host and start git fresh
- 2026-12-06: test(rta): Warn of the hourly reset only on a server that resets
- 2026-12-06: fix(livetv): Keep the guide's window after a favorite refresh
- 2026-12-05: test(rta): Check the subtitle provider in preflight
- 2026-12-05: test(rta): Play the bitrate cases on a movie picked by bitrate
- 2026-12-05: chore(rta): Print `rta-run.js` help without taking the device
- 2026-12-05: test(rta): Pick seek tracks by need and set the Home favorites
- 2026-12-05: ci(rta): Carry a release's RTA proof or fail as not-run
- 2026-12-05: test(rta): Skip the device run when no change can reach it
- 2026-12-05: ci(rta): Prove release coverage and speed up local device tests

## Open followups

Grouped by area. Append via `/log followup "<text>" --area=<name>`. Close via `/done <slug-or-keyword>`. If the area you need isn't here, add a new `###` subsection.

### scripts

#### `device:check` reports a device as free to test on while a live run holds its lock, and its advice line says so in as many words. `[fid: device-check-ignores-device-lock]` `[captured 2026-09-09]` `[touches: scripts/device-check.js]` `[related: fid:device-check-odc-bare-tcp-connect]`

[`scripts/device-check.js`](../scripts/device-check.js) probes ECP only and never reads the device lock, so it prints `hardware IS available, so run the tests` about a device another run is mid-suite on. Observed 2026-09-06: it said exactly that about `.178` while a suite from a second checkout held the lock, and the run launched on that advice died at `acquireDeviceLock` after a full `npm run build`. The lock behaved correctly — this is the ADVICE being wrong, and it is wrong at the one moment the script exists to be right. It matters more than it looks because `device:check` is what `AGENTS.md` tells an agent to run before claiming hardware is unavailable, so a wrong answer here is laundered into a confident claim. **Fix shape:** `device-lock.js` already exports the `status` read (it powers `npm run device:status`); call it per host and downgrade the verdict line to name the holder, rather than adding a second notion of availability. Note this is separate from the existing caveat that an answering ODC port is only a TCP connect.

#### Expand automated store screenshots from the 5 marketing languages to ALL ~99 locale files, to surface the default Roku OS font's blast radius — boxes/tofu for scripts the system font doesn't cover are EXPECTED and the point of capturing them. From #642. `[fid: screenshots-expand-to-all-locales]` `[captured 2026-06-10]`

#### `.device-runs/` has no operator-facing verb, and it now holds a secret at rest indefinitely. `[fid: device-runs-dir-no-operator-verb]` `[captured 2026-08-11]` `[touches: scripts/device-lock.js]` `[related: fid:device-status-reports-expired-lease-held]`

The registry snapshot (`.device-runs/registry-<host>.json`) is the device's WHOLE registry including `authToken` for the active server. Moving it out of `out/` fixed a real recovery bug, but it also removed the incidental cleanup a `npm run build` used to perform — so nothing deletes it now except a verified restore or `npm run rta:restore`, and the case that strands it is precisely a restore that never converged (the `authToken` re-mint that caused this is fixed — see [`restore-compares-credentials-by-presence`](decisions.md) — but any residual has the same shape). The ledger `.device-runs/<kind>/runs.jsonl` is likewise append-only with nothing pruning it. **Evidence, 2026-08-11 (friction event, not speculation):** during review of this branch a stranded snapshot on `.177` was destroyed by an `rm -rf .device-runs` issued against a misread path, and recovery needed hand-writing `JellyRock.active_user` + `server` back over ODC — there was no tooling for either half, and no way after the fact to know what the directory had held. The ledger history from the 2026-08-10/11 verification runs was lost with it. That is the friction: the recovery state has no verb, so operating on it means knowing which gitignored path to delete and which registry keys to hand-write. **Fix shape:** extend [`scripts/device-lock.js`](../scripts/device-lock.js) (which already owns `status` / `release`) with a `clean` subcommand that prunes ledgers and refuses to touch a snapshot without an explicit flag plus a warning naming the device it would strand; and add a `device:status` line reporting whether a snapshot is currently stranded — that alone would have surfaced this before anything was deleted.

#### `npm run measure`'s ODC-precondition refusal has never run against real hardware. `[fid: measure-odc-refusal-untested-on-hardware]` `[captured 2026-08-12]`

The tool refuses before taking a sample when ODC does not answer (the device is not holding an RTA-deployed build) or when the app answers with no `serverUrl` (not signed in). Both paths are reasoned in the header and unit-tested, neither has been exercised on a device: all three local Roku devices happened to be carrying RTA builds when it was dogfooded, so the path could not be reached without deploying a plain `npm run build` and redeploying RTA afterwards. **Verification gap, not a design gap** — deliberately filed here rather than in `tech-debt.md` for that reason. Close it by pointing the tool at a device holding a non-RTA build, and at one that is RTA-deployed but signed out, and confirming both refuse with the documented messages.

#### Does a resident ODC component move a first-paint number? ANSWERED on all three tiers — and the answer is inverted. `[fid: resident-odc-first-paint-inverted]` `[captured 2026-08-13]`

`npm run measure` reads identity over ODC, and ODC exists only in an `ENABLE_RTA` build, so every number this tooling produces carried an unmeasured variable. **(1)(2)(3) DONE** — the sampling loop is extracted, [ADR 0030](adr/0030-non-odc-arm-identity-by-enclosure.md) settles identity-by-enclosure for the no-ODC arm, and [`npm run measure:calibrate`](../scripts/measure-calibration.js) is the harness (PR [#830](https://github.com/jellyrock/jellyrock/pull/830)). ⚠️ **ADR 0030's deploy mechanism was half wrong and is corrected there**: `injectTestingFiles: false` does NOT skip the staged-manifest `ENABLE_RTA` rewrite, so the plain arm flips the flag back to be the build the baselines were taken on. **THE RESULT — every figure below regenerated through `measure:compare`, none of it hand-arithmetic: 1 GB (+40.5 ms, p=0.67, n=30/arm) and 2 GB (+33.5 ms, p=0.053, n=30 rta vs n=25 plain — one block lost to the boot-race the harness now retries) show nothing above the ~120 ms floor. 512 MB shows the no-ODC build +130.5 ms (+4.0%) SLOWER, pooled n=60/arm across two independent runs, p=0.023; individually +153 and +101.5.** The `rta` baseline reproduced to 0.3% across three runs, which is what makes the pooling legitimate. ⚠️ **One figure here was wrong until review caught it, and the mechanism is worth more than the fix:** this entry read `+153` as `+136`, from an ad-hoc script that took `sorted(...)[len//2]` (the upper of two middle values, not a median) and filtered on `complete` rather than `indexInLaunch === 0` (so not cold-only either). It sat in a table beside a `+101.5` that HAD come from `measure:compare` — two different statistics in adjacent rows of one table, invisible because both looked plausible. Caught only by re-deriving from the ledger. **The rule that follows: every published figure comes out of `measure:compare`, including the pooled one — `--file` on a filtered copy of the ledger makes it do that too.** ⚠️ **Four caveats kept deliberately:** the pooling was decided AFTER seeing both runs (forking paths — "p=0.023, post-hoc"); the direction is opposite to the hypothesis; the decomposition arm (`no-component`: component gone, hooks kept) sits at +49.5 ms and so does NOT attribute the effect to the resident component; and no mechanism is established or named. **Practical consequence:** on the 512 MB tier a `measure` number reads ~4% faster than the same app measured without RTA, so the non-RTA baselines in [`home-first-paint-performance.md`](dev/home-first-paint-performance.md) still must not be compared against there — the `enableRta` refusal was protecting something real. Deltas between two RTA arms are unaffected. **What is left:** nothing required. A pre-registered n=60 run on 512 MB would settle the post-hoc caveat, and the mechanism is unexplained — both are optional follow-on curiosity, not blockers.

#### `checkout.agreesWithDevice` cannot detect stale CODE, only a stale FLAVOR — and it is null exactly when asked. `[fid: agrees-with-device-misses-stale-code]` `[captured 2026-08-14]`

It is derived from the `[debug=… perfTiming=…]` bracket carried BY A SAMPLE, so a zero-sample run records `null`, which is precisely the run that wants to know whether the device is holding this checkout. It also compares `bs_const` only, so a device running older code built with the same flags reads as agreeing. The stale-`build/` defect that motivated this is fixed (`--deploy` builds now), so the remaining exposure is the no-deploy mode — which is the default. **Fix shape:** have the app stamp an artifact identity into its own timing line (the commit, or a hash of the staged package) so the record compares artifacts rather than flags, and report it as unknown-with-a-reason rather than `null`.

#### An ADR's `related-files` claim is unenforced — nothing warns when you change a file an ADR says it governs. `[fid: adr-related-files-unenforced]` `[captured 2026-08-14]` `[touches: scripts/lint/check-touched-related-files.cjs]`

[`check-touched-related-files.cjs`](../scripts/lint/check-touched-related-files.cjs) scans `docs/architecture/` only (`ARCH_DIR`), and it reads `related-files` out of YAML frontmatter, while ADRs carry theirs as a body `**related-files**:` line — so ADRs are missed on both counts. **First instance already happened, not a predicted one:** the search-measurement branch changed `scripts/measure-selection.js`, `scripts/measure.js` and `tests/scripts/unit/measure-selection.test.js` — three of the six files [ADR 0028](adr/0028-mount-identity-component-and-variant.md) lists — and the end-of-turn hook reported only `system-shape.md`, matched via `docs/decisions.md`. The miss is quiet in exactly the way the architecture-doc reminder exists to prevent: the ADR that defines what `variant` means was never re-read by a branch that widened the meaning. **Fix shape:** teach the scanner the ADR line format and add `docs/adr/` to its scan set — soft reminder only, matching what it already does for architecture docs. NOT the CI gate ([`docs-stale-blocking.cjs`](../scripts/lint/docs-stale-blocking.cjs)), which keys on 120-day staleness and would fail PRs against day-old ADRs.

#### `measure:calibrate`'s remaining hardening — four small gaps, all found in review of the harness's own PR, none blocking. `[fid: measure-calibrate-remaining-hardening]` `[captured 2026-08-18]` `[touches: scripts/measure-calibration.js, scripts/measure-calibration.js#bracketRead, scripts/measure-calibration.js#takeRecord]`

(a) **No early abort on a wrong `--server`.** The RTA blocks refuse in seconds, but the enclosed arm's tier 1 is `ok: true` by construction, so every plain block still takes its full n samples and only fails at the enclosure — one wrong URL costs the whole run (~30 min at n=30) to publish nothing. A "the first two blocks both produced no record → stop" check would pay for itself the first time. (b) **`--enclosed-server` without `--record-to` is not refused**, so a hand-typed `npm run measure -- --enclosed-server <url>` publishes an `identitySource: 'enclosed'` record straight to the ledger with no `enclosure` field, and `measure:compare`'s ADR 0030 exception would accept it (it checks `identitySource`, not `enclosure.ok`). Every other contradiction in that parser is a refusal; this one is a header comment saying "not for hand use". (c) **`bracketRead`'s retry policy lives in the delivery file, where no test can reach it.** Its give-up-by-RETURNING-the-empty-read contract is subtle and load-bearing — it is what lets a device with no server on it still fail the enclosure loudly — and it has no test, in a file whose own header says "everything here is a rule" belongs in `measure-arms.js`. (d) **`takeRecord` swallows JSON parse errors**, so a malformed record is reported as "wrote no record", which sends a reader to the child's exit code instead of to the file. Also worth a pass: the line-number citations into RTA's `RokuDevice.js` in `measure-arms.js`, `driver.js` and ADR 0030 point into `node_modules` and will drift on the next RTA bump — cite `createPackage` / `deploy` by name instead.

#### The cell-load ledger's counters reset when a screen REPLACES its content root `[fid: cell-load-ledger-resets-on-replace]` `[captured 2026-08-20]` `[touches: components/ItemGrid/BaseGridView.bs, components/search/SearchRow.bs]`

**The cell-load ledger's counters reset when a screen REPLACES its content root**, so a grid's line covers "since the last rebuild" rather than "since the screen opened". [`BaseGridView`](../components/ItemGrid/BaseGridView.bs) calls `initTextureManager(m.data)` in `init()`, then again on a new root in `reloadGridItems()` (sort or filter change, and the freshness check in `onScreenShown`), `onAlphaSelectedChanged()` and `onVoiceFilter()`. [`SearchRow`](../components/search/SearchRow.bs) calls it in `init()`, `getData()` and `showSkeleton()`. Each fresh root starts a fresh set of counters and the previous root's counts are never published. Shipped that way deliberately in `4485d5fb` rather than fixed, because the fix needs an emit-before-replace at every call site and the limit is **visible in the numbers** (a line whose `binds` is implausibly low against its `items`) rather than silent — it is documented in [`source/utils/cellLoad.bs`](../source/utils/cellLoad.bs)'s header. Worth closing once the cell workload is driven by a scripted RTA run: a scripted grid run that happens to include a filter change would otherwise under-report without saying so.

**No recorded number is wrong** (merged from `cell-load-counters-zeroed-by-root-swap`, 2026-08-22): each scripted sweep opens its screen once, which is why this stays invisible until someone measures a sort, filter, alpha or voice path and compares it to one that stayed put. `SearchRow`'s `init()` root is empty, so it loses nothing unless a second query runs.

**Fix shapes, with their tradeoff:**

- **Carry the counters across the swap:** keeps one session per screen visit, but needs a call at every site, the same missing-call-site class that produced three instrument defects in two sessions.
- **Emit before replacing** (call `cellLoad.emit(oldRoot)` immediately before assigning the new `m.data`): no new call-site risk, but publishes two sessions per visit, so every consumer must name `--component`.

#### The `defer-before` arm in the measurement ledger is a naming trap: its name promises a baseline and its numbers are the fixed build. `[fid: defer-before-arm-naming-trap]` `[captured 2026-08-21]`

Left over from an abandoned pilot of the reload-guard defer experiment (2026-08-21) — one `blocked` series carrying no medians, and one `passed` series at n=5 reading `wipesReload` 6 / `loadsStarted` 43, which are the SHIPPED arm's numbers rather than the baseline's. Nothing published cites it (`grep defer-before docs/` is empty) and the three-arm campaign that settled #840 uses `preguard` / `guard` / `guarddefer`, so nothing is wrong today — the hazard is latent. `npm run measure:compare -- --a defer-before` hands a future reader post-fix numbers under a name promising the opposite, and the tool cannot catch it because an arm label is free text with no schema to violate. **Fix shape:** rename the passed series to `guard-pilot` rather than deleting the rows. The ledger is append-only by convention, and dropping a row to tidy a name is the class of provenance loss the record exists to prevent — the row is real data taken against a real build. Surfaced reviewing #840 for merge-readiness.

#### `/crash-report`'s occurrence threshold silently starves the architectural epics of evidence, because it fires before the disposition is knowable. `[fid: crash-report-threshold-starves-epics]` `[captured 2026-08-21]` `[touches: /crash-report, scripts/crash-report.js#applyThreshold]`

[`applyThreshold()`](../scripts/crash-report.js) drops any signature below `min-devices=2` OR `min-dates=2`, and only surviving rows are offered for backtrace enrichment — but the exception code that routes a crash to `file` / `aggregate` / `watch` lives *only* in the backtrace. So a crash cannot be known to belong to an epic until after the gate that already excluded it. Observed 2026-08-21: the 08-15..08-20 report carried four `&hec` themed-init crashes (`JRLabel:5`, `JRPlaceholder:11`, `ScrollingLabelSmaller:2`, `VideoProgressBar:5`), each 1 date / 1 device, so all four were skipped and **epic [#103](https://github.com/jellyrock/jellyrock/issues/103) received nothing** — even though a manually-pulled backtrace confirmed `JRPlaceholder:11` as `&hec` + `init()` + `m.global.constants`, a textbook member of that class. The threshold's real purpose is to stop noisy *filing* (a new `[crash]` issue per singleton); an epic *record* comment carries no such risk, since records are upserted per `file·function·line·version` and accumulate. Net effect: the epics under-count exactly the long-tail classes they exist to aggregate, and a low-frequency-but-persistent architectural crash looks quieter than it is. **Fix shape (needs a design call, not a one-liner):** either exempt signatures whose `pkgPath`+`function` already appear on an epic's existing records from the threshold, or split the gate into `file-threshold` vs `aggregate-threshold` with the latter at 1/1. Interim workaround is `--min-dates 1` when the intent is epic evidence, which is a manual step nobody will remember. Surfaced running `/crash-report` while closing epics #728/#729.

#### `measure:compare` can't compare any A/B whose independent variable isn't code, so the repo's own comparison tool is unusable for a whole class of real experiments. `[fid: measure-compare-non-code-variable]` `[captured 2026-08-21]` `[touches: scripts/measure-compare.js]`

It refuses two arms sharing a commit — a correct guard against the common mistake (an uncommitted change leaves both arms on the same SHA) — but that also rules out every experiment where the thing varied is *not* the checkout: server configuration, device state, network conditions, user settings. Hit directly 2026-08-21: the Home row-count campaign varied `LatestItemsExcludes` on the Jellyfin server with the build held **constant** across all 12 alternated blocks, which is exactly the design the guard forbids. The comparison had to be hand-rolled — reading `.device-runs/measure/measurements.jsonl` directly and implementing a Mann-Whitney in a throwaway script — so that campaign has no `measure:compare` provenance, no `seriesConsistency` check, and no reusable record of how it was decided, even though it produced the cost model the whole project now rests on. **Why it matters beyond one campaign:** arms that vary server configuration or device state are the natural shape for scaling questions (row count, library composition, connection speed), which are precisely what the measurement subsystem exists to answer. **Fix shape:** let an arm declare a non-code independent variable — `--variable=server-config`, or an `--allow-same-commit` that *records what differed* rather than refusing — so the guard keeps catching the accidental case while the deliberate one stays inside the tool. Surfaced running the Home row-count and `Limit` sweep campaigns.

#### Nothing asserts that a BSC plugin is actually REGISTERED, so deleting one line from a `bsconfig` plugins array silently disables it. `[fid: bsc-plugin-registration-unasserted]` `[captured 2026-08-23]` `[touches: tests/scripts/unit/bsc-plugins/plugin-registration.test.js (new)]`

[`scripts/bsc-plugins/`](../scripts/bsc-plugins/) holds seven convention plugins, three of them at **Error** severity ([`no-raw-run`](../scripts/bsc-plugins/no-raw-run.cjs), [`no-task-fanout`](../scripts/bsc-plugins/no-task-fanout.cjs), [`callfunc-interface`](../scripts/bsc-plugins/callfunc-interface.cjs)). Each is enforced only by its entry in [`bsconfig.json`](../bsconfig.json) / [`bsconfig-prod.json`](../bsconfig-prod.json), and nothing — no test, no lint step, no CI job — checks that the entry is still there. Removing it leaves the plugin file, its whole test suite, and every doc reference intact and passing, while the rule stops being enforced: the failure is total, silent, and green. Surfaced reviewing #846, where the same *class* of risk in `no-task-fanout` itself (a bare-only match on `launchTask`'s `callee`, which moving `tasks.bs` into a namespace would have disabled wholesale) was closed in that PR — this is the wider surface it pointed at. **Fix shape:** a Vitest case enumerating `scripts/bsc-plugins/*.cjs` against both configs, with an explicit allowlist for the deliberate asymmetries (`callfunc-interface` is registered in `bsconfig.json` only; `roku-log` / `translation-keys` are wired per build), so an intentional exclusion stays possible but an accidental one fails.

#### Nothing in the repo catches a journal LOSING content — the doc gates validate what is present, never what is absent. `[fid: journal-losing-content-undetected]` `[captured 2026-08-23]`

Proved the hard way 2026-08-23: a scripted edit truncated [`docs/progress.md`](progress.md) from **182 lines to 105** — five whole `###` sections and roughly sixty open followups — and `lint:docs`, `markdownlint` and `lint:spelling` **all passed**, because each validates frontmatter, schema, anchors, formatting and the prose that survived. It surfaced only by accident, when `main` moved and the merge forced a per-side diff; on a clean fast-forward it would have shipped silently and `/catchup` would have read the truncated file as authoritative. A spot-check of the lines around the insertion point does NOT substitute — the insertion was correct and the tail was gone. **Fix shape (two candidates, needs a call):** teach [`docs-check.cjs`](../scripts/lint/docs-check.cjs) a structural postcondition — the `###` heading set of `progress.md` / `signals-backlog.md` may gain sections but never lose one — or a cheaper pre-commit guard flagging any large line-count DROP in a journal for confirmation. The first is precise and journal-aware; the second is generic and catches classes the first does not. **Scoped OUT of `task-thread-budget` 2026-08-23** — the project surfaced it, but it is repo tooling work with no dependency on that project's phases.

#### `measure.js` throws away its console capture on a HEALTHY run, so any probe output a family pattern does not capture is unrecoverable. `[fid: measure-discards-healthy-console-capture]` `[captured 2026-08-25]` `[touches: scripts/measure.js]` `[ride-along]` `[related: fid:measure-loses-slow-screen-load-settle, fid:two-roku-console-readers]`

`console-window.log` is written only inside the "nothing matched" branch of [`scripts/measure.js`](../scripts/measure.js) (beside the `the console carried N line(s) and none matched` error), and raw device lines never reach stdout either — nothing `console.log`s them, so redirecting the run to a file does not capture them. **Friction event, 2026-08-24, not speculation:** a new `#if perfTiming` probe emitted a section id on its log line, documented in the code as readable from the run log; a clean 20/20 arm kept the numeric counters the pattern captured and lost every section id behind them, costing a second 11-minute arm to recover. The general shape is worse than that one loss — it means an instrument is only as durable as the regex someone remembered to widen, and the failure is silent. **Fix shape:** write `console-window.log` unconditionally (the lines are already assembled in memory, `.device-runs/` is gitignored, and the run directory already exists), or gate it behind a flag that defaults on. That file's own header already argues it is "the only evidence of why" — which is just as true of a run that succeeded and surprised you as of one that emitted nothing.

#### The at-gate cell-load counters reach stdout but never the ledger, so every campaign that needs them hand-rolls the same join — three sessions running. `[fid: at-gate-counters-never-reach-ledger]` `[captured 2026-08-26]`

Distinct from the entry above, and worth keeping apart from it: those are DEVICE lines that never reach stdout at all, while these are the harness's own `console.log` from [`reportSweep`](../tests/rta/lib/nav.js) — a redirect DOES capture them. What is missing is that nothing carries them into `.device-runs/measure/measurements.jsonl`. `readCellCounts` reads `binds`/`loadsStarted`/`unloads`/`appearances`/`popIns` over ODC at the sweep gate and `reportSweep` prints them into the `[nav] <name>:` line as `…, of which before the sweep (binds=… loadsStarted=…)`. **Why it matters:** the at-gate read is what CLASSIFIES a launch — Home's high/low bind mode is defined by it — while the ledger carries the mechanism fields, so any "which launches did the extra work, and why" question means joining a redirected console log to the ledger BY LAUNCH ORDER in a throwaway script, and a silent misalignment there looks exactly like a finding. Hit again 2026-08-25 taking the Home row-removal phase arms; that analyzer ran ~120 lines and had to assert the join itself (equal lengths, contiguous launch indices, every nav line carrying an at-gate group) because nothing else would catch a slip. **Fix shape:** have the nav emit the at-gate counters as a declared measurement line — the shape `latest-rows row removed` uses — so they land per-sample and no join exists; or have `measure.js` retain the matched nav lines beside the samples it already writes.

#### `docs-check.cjs` validates `related-files` in architecture-doc frontmatter but skips the `**related-files**:` line on `docs/decisions.md` notes, so a citation to a file that does not exist passes lint clean. `[fid: docs-check-skips-decisions-related-files]` `[captured 2026-08-27]` `[touches: scripts/lint/docs-check.cjs]`

Hit 2026-08-27 reviewing `fix/resolution-cap-ceiling`: the `resolution-cap-honors-user-choice` note cited `source/utils/transcodeCause.bs`, which exists nowhere in the repo, and `npm run lint:docs` still reported `101 file(s) clean`. The path escapes two passes at once — [`docs-check.cjs`](../scripts/lint/docs-check.cjs) lists `**related-files**` among the fields it explicitly does not validate (in `checkDecisionsSupersedeChain()`), and because the path sits in backticks rather than a markdown link, the link-resolution pass (`checkBodyLinks()`) never sees it either. **Why it matters:** `docs/decisions.md` is a surface `/catchup` and `/focus` read as authoritative, and a note's related-files is exactly what a later reader greps to find the code a decision governs; a rotted path sends them nowhere and nothing flags it. **Fix shape:** point the existing frontmatter related-files resolver at the bold-inline field on decisions.md notes too, reusing its path resolution rather than adding a second checker. **Adjacent, different script:** the `check-touched-related-files.cjs` followup above records the same bold-inline `**related-files**:` format being a blind spot there as well — same format, two scripts, worth one pass.

#### `device:check` reports "ODC answering" from a bare TCP connect, which can be true while ODC serves nothing. `[fid: device-check-odc-bare-tcp-connect]` `[captured 2026-09-09]` `[touches: scripts/device-check.js]`

Both devices were observed on 2026-09-05 accepting a connection on port 9000 while every ODC *request* hung forever — the client's per-request `timeout` does not rescue that, because it wraps the request and not the handshake (`rta-odc-connect-hang`). Either issue a real request in the probe, or say the line only proves the port is open. A fresh deploy is the known fix, so `npm run test:rta` recovers it; restarting the channel by hand does NOT — on `.177` that loaded the last package deployed to it, which was a non-RTA build, and ODC then refused outright (a fast, clean error rather than the hang).

#### The `m.top` half of the observer-accumulation class is now gated; a control-flow-aware gate for CHILD-node toggles is still deferred. `[fid: observer-accumulation-child-toggle-gate]` `[captured 2026-09-13]`

ADR 0034's `top-observer-outside-init` / `top-unobserve-outside-ondestroy` close #896 (`position`) and #898 (`state`) by construction. What stays convention-only is the balanced toggle on a node the component owns — #899 (`bufferCheckTimer.fire`) and `playbackTimer.fire` — tracked with its sizing (143 naive sites, 16 narrowed, 3 of 3 spot-checked false positives) and direction in [`observer-balanced-toggle-ungated`](architecture/tech-debt.md#observer-balanced-toggle-ungated). Revisit if a third child-node instance lands.

#### `measure` can lose the settle time of a slow `screen-load` launch, and the loss biases a comparison toward the slower build. `[fid: measure-loses-slow-screen-load-settle]` `[captured 2026-09-16]` `[touches: scripts/measure.js]`

Only the `paint` line is required for that family, so a paint-only sample already counts as complete and the 6 s quiet window (`QUIET_MS`) can close before `settled` arrives. Seen on 2 of ~560 Home launches on 2026-09-16, both in the slower width-3 arm; the run flags it only as `line coverage: settled 4/5`, and the per-launch "no complete sample" warning does not fire. Probable mechanism, unverified — no console capture exists for either launch, because the dump is written only on a zero-sample run. **Fix shape:** keep the quiet window open until the family's optional lines have had their chance (or until `settled` for families that declare one), and count a missing settle in the incomplete tally.

#### There is no supported way to hold a device lock across a multi-step campaign. `[fid: no-lock-across-multi-step-campaign]` `[captured 2026-09-16]` `[touches: scripts/device-lock.js]`

`measure`, `measure-signin` and `rta:restore` each take and release the lock, so another session can deploy between two blocks of one comparison. Holding it from a wrapper means running the tools inside with `RTA_SKIP_LOCK=1`, which records `deviceKey: null` in `measurements.jsonl` and in the run ledger (seen on the 2026-09-16 pool-width confirmation runs). **Fix shape:** let a lock holder pass its device key and an "already held by my parent" mode to child tools.

#### `measure --component <name>` waits the full watch window on every launch when the named mount never completes — a typo in the component name costs ~n × 45 s before the run says so. `[fid: measure-component-typo-waits-full-window]` `[captured 2026-09-16]` `[touches: scripts/measure-args.js]`

Since #944 a launch ends early only on the NAMED mount's sample ([`scripts/measure-loop.js`](../scripts/measure-loop.js)), which is right for a slow screen (the old any-sample break cut Home off behind `preLogin`), but a typo now waits out `MAX_WINDOW_MS` + boot per launch instead of ~`QUIET_MS`, and only then reports `withoutNamedMount`. `--component` is only format-checked (`checkLabel` in [`scripts/measure-args.js`](../scripts/measure-args.js)). The per-launch line already names the mounts it did see, so an operator can abort after launch 1. Not hit in practice yet. **Fix shape:** validate `--component` up front against the `screenLoad.begin("…")` literals in `components/` + `source/` (7 today), scanned at startup rather than kept as a list, and fail naming the known components.

#### brighterscript `1.0.0-alpha.54` (the version `package-lock.json` pins) warns `deprecated-bsconfig-option` on every build: `[fid: brighterscript-deprecated-bsconfig-option]` `[captured 2026-09-17]`

`autoImportComponentScript` and `sourceMap` belong under `compilerOptions`. The top-level keys are in all eight tracked `bsconfig*.json` files (and the local `bsconfig-tdd.json`). Move them, then confirm `npx bsc --noEmit` and each `build:*` script print no warnings and the test runners still find source maps. A checkout whose `node_modules` still has `alpha.52` shows no warning, which is how this went unnoticed; run `npm ci` first. Found 2026-09-17 while verifying #955.

#### The four Task / dialog BSC plugins each hand-roll the same `bsc-disable-line` / `-next-line` regex pair, and the reason is a real constraint, not an oversight. `[fid: bsc-plugins-duplicate-disable-line-regex]` `[captured 2026-09-18]` `[touches: scripts/lib/bsc-rule.cjs]`

[`scripts/lib/bsc-rule.cjs`](../scripts/lib/bsc-rule.cjs)'s `isSuppressed` always honors `bsc-disable-file`, which an error-severity gate must NOT — a whole-file opt-out would remove the thread-budget bound from every launch in the file — so `no-raw-run`, `no-task-fanout`, `no-same-node-relaunch` and `no-hand-rolled-dialog` all opt out of the shared lifecycle and copy the markers instead. **Fix shape:** either an `isSuppressed(file, code, line, { allowFileLevel: false })` option, or a `createFileRule` factory for the single-file rule class those four belong to (every finding derived from and anchored in one file, which BSC already clears per re-validate — so there is no staleness for the existing factories to prevent). Either would let `scripts/CLAUDE.md`, [`build-and-tooling.md`](architecture/build-and-tooling.md) and [`scripts-development.md`](dev/scripts-development.md) drop the carve-out added 2026-09-17, which currently documents the exception in three places instead of encoding it once. **Evidence:** four copies today, and the same review needed three doc edits to explain why the directive does not apply — then a second round to add the program-hook clause to each. Kept out of that branch because it touches three green, well-tested plugins and the branch's job was landing the relaunch gate.

**Added 2026-11-13:** `no-namespace-const-call`, an error gate that needs the program scope (to tell a const from a variable), so it cannot take the single-file exception and is built on `createProgramRule`, which honors `bsc-disable-file`. The `allowFileLevel: false` option above would close that for it too; a `createFileRule` factory would not, since it is not a single-file rule. Until then its row in `build-and-tooling.md`'s marker table records the whole-file marker as honored.

#### `no-same-node-relaunch` follows same-file helpers by BARE name only, so class-based code is a blind spot — measured at zero cost today, which is why it was left. `[fid: no-same-node-relaunch-class-blind-spot]` `[captured 2026-09-18]`

A class reaches its own methods as `m.loadLogo()` and never bare (see [`MoviePresenter`](../source/GridView/MoviePresenter.bs), the one class in the app that calls `launchTask`), so a STOP inside a method-helper never crosses the hop. Measured 2026-09-17 before leaving it: a variant that also followed dotted `m.<name>()` calls found **the same 16 sites and no others**, so there is no present site to justify it — only a future one. **Fix shape:** closing it properly means resolving BOTH directions by scope — a bare call to free functions, `m.x()` to methods of the *enclosing class* — because the naive version lets a bare global call inherit a same-named method's STOPs, which is the same defect mirrored. Re-measure before building it; if class-based presenters grow and the count moves off zero, that is the trigger. Related: the rule also does not cross the hop in the other direction (a function that STOPs and then calls a helper which launches is missed) — both gaps are listed in the plugin header.

#### `scripts/measure.js` drives screens from the `SCREENS` registry but ignores their `requires` gates, so a measurement can silently profile the wrong thing. `[fid: measure-ignores-screen-requires-gates]` `[captured 2026-09-20]` `[touches: scripts/measure.js]` `[ride-along]`

The registry's `requires` gates are honored by the functional suite and the screenshot orchestrator (both via `firstUnmetRequirement()`), not by `measure.js` — which documents `--nav osd` as an example, and `osd` now carries a `HERO_PRESENT` gate. Against a server lacking the configured film, `findMovie` answers a miss with tile 0, so the measurement runs against whatever sorts first and records the number under the nav name as though nothing were wrong. Pre-existing rather than new (`subtitlePanel` has had a gate all along and `measure.js` ignored that too), and adding the field regressed nothing — but `osd` is a *documented* measurement nav, which widens the surface. It matters because a ledger figure's whole value is that two records under one nav name are comparable. **Fix shape:** call the same `firstUnmetRequirement()` and refuse the run with the gate's reason, rather than teaching `measure.js` a second notion of readiness.

#### `observe-without-on-destroy` does not count `releaseTask(x, "field")` / `replaceTask(x, …, "field", …)` as releasing `x`'s observer `[fid: observe-without-on-destroy-release-task]` `[captured 2026-09-22]` `[touches: scripts/bsc-plugins/observe-without-on-destroy.cjs]`

**`observe-without-on-destroy` does not count `releaseTask(x, "field")` / `replaceTask(x, …, "field", …)` as releasing `x`'s observer**, so every migrated site (`FavoritesRows`, `BaseGridView`, `schedule`) carries an explicit `unobserveField` next to the helper that already does it. Teach the plugin the two helpers — `no-same-node-relaunch` already recognizes them as stopping their first argument. (`SearchResults`, once on this list, was retired; `SearchScreen` releases its task through `releaseTask` alone and the plugin does not flag it, so check why before generalizing from it.)

#### Nothing fails when a bare-array endpoint's builder is written with `validatedReq` instead of `listReq`. `[fid: bare-array-endpoint-validatedreq]` `[captured 2026-09-22]` `[touches: scripts/generate/api-usage-manifest.js]`

[ADR 0039](adr/0039-list-endpoint-shape-in-pool.md) has the pool hold a list request's body to its shape, but only for builders that declare it; the "List requests" group in `ApiClient.spec.bs` pins the builders that exist and cannot see a new one. The first cut of that ADR's branch missed two of seven such readers, found only by joining the Jellyfin OpenAPI spec's array-typed 200 responses against the app's endpoints by hand (2026-09-22). **Fix shape:** have [`api-usage-manifest.js`](../scripts/generate/api-usage-manifest.js) record which builder helper each endpoint uses (it already reads `validatedReq`/`listReq` for the method), and a check join that against the spec's `type: array` 200 responses — reusing `scripts/lib/spec-fetch.cjs` rather than a second spec loader. Cost to weigh: CI needs the spec (a network fetch or the `api-watch` cache).

#### `callfunc-interface` could never have caught the `captionTask` teardown bug, and still can't: it checks `callFunc` targets program-wide `[fid: callfunc-interface-misses-caption-teardown]` `[captured 2026-09-23]` `[touches: scripts/bsc-plugins/callfunc-interface.cjs]`

[`scripts/bsc-plugins/callfunc-interface.cjs`](../scripts/bsc-plugins/callfunc-interface.cjs) exists for exactly the "wrote the method, forgot the interface line" defect, but its rule is PROGRAM-WIDE: if any component declares `<function name="X" />`, no `callFunc("X")` is flagged. 11 components declare `onDestroy`, so `m.captionTask.callFunc("onDestroy")` against an interface-less `captionTask.xml` passed clean while the 100 ms caption timer survived every player exit. `onDestroy` is the most-declared name in the repo, which makes it the plugin's worst blind spot on the one call class whose failure is silent by construction. **Two halves, and neither works alone.** (1) *Receiver-awareness* — when the receiver's subtype is statically known, check THAT component's resolved interface rather than the program-wide set. Tractable: all 11 current production `callFunc("onDestroy")` receivers resolve, from either `CreateObject("roSGNode", "<literal>")` or `m.top.findNode("<id>")` against the same component's `<children>`, and [`field-observer-wiring`](../scripts/bsc-plugins/field-observer-wiring.cjs) already does union-find aliasing in-repo. It MUST walk the `extends` chain and accept an inherited declaration — measured 2026-09-23 on a Roku Ultra (OS 15.3.4) that `OSD.callFunc("onDestroy")` reaches the override on `OSD` itself through `JRScreen`'s declaration, pinned by [`callfunc-interface-inheritance.spec.bs`](../tests/source/unit/components/callfunc-interface-inheritance.spec.bs). (2) *Run it over the test bsconfigs* — `bsconfig.json` excludes `tests/**` and the `bsconfig-tests*.json` files load only rooibos, bslint and translation-keys, so no JellyRock guard reaches a spec; the old `captionTask.spec.bs` called `callFunc("updateCaption")` where `updateCaption` was declared by zero components repo-wide, which (2) would have caught. Doing (2) alone still passes on `onDestroy`; doing (1) alone leaves specs unguarded.

**Half (2) done 2026-11-13:** `callfunc-interface` now loads in every test config through `bsconfig-tests-base.json`, and `npm run validate` checks `bsconfig-tests.json`, so a spec's undeclared `callFunc` fails pre-push and CI. It found two on its first run: `ItemDetails.spec.bs` (a suite whose tests could not fail, replaced by `focusRowButton()` tests in `buttonOverflow.spec.bs`) and `OSDRepeatSteps.spec.bs` (now calls the declared `refreshFromQueue`). Half (1), receiver-awareness, is still open, so `callFunc("onDestroy")` on an interface-less component still passes.

#### `npm run measure` finds no Home first-paint sample when a launch drops two Home rows (found with #1043). `[fid: measure-home-sample-missing-dropped-rows]` `[captured 2026-09-25]` `[touches: scripts/measurements.js#assembleSamples]`

`HomeRows` logs `latest-rows row removed` once per row it drops mid-load, and `assembleSamples` (`scripts/measurements.js`) closes a sample whenever a line key repeats, so a second `row removed` splits the launch: sample #0 holds that one line and is incomplete, and the real paint lands as #1, which `selectColdSamples` (`scripts/measure-selection.js`) never picks. Seen 2026-09-25 on the 512 MB Stick against the demo server (Jellyfin 12.1.0): 5 of 5 launches painted 4 rows, 0 of 5 cold samples, run recorded `blocked`. Every Home first-paint A/B against the demo server fails until this is fixed. Fix shape: a repeated `rowRemoved` belongs to the same run rather than opening a new one, with a unit test built from that launch's line order.

#### `scripts/catchup-state.js` deletes old handoffs during a read `[fid: catchup-reader-writes-tracked-files]` `[captured 2026-10-03]` `[touches: /catchup,scripts/catchup-state.js]`

A state reader should only read. Every run deletes handoffs in `.claude/handoffs/` older than 30 days. They are gitignored, so the tree stays clean, but a briefing still destroys local state as a side effect. Move the pruning to a command of its own; the `/catchup` `## This repo` note then drops its write exception. (The signals half shipped in #1221: the reader no longer writes `docs/signals-backlog.md`.)

#### Check whether the seeded vi and fa `LabelProfile` values mean a codec profile or a personal profile `[fid: labelprofile-vi-fa-meaning-check]` `[captured 2026-10-04]`

The seeded `LabelProfile` values for `vi` (`Hồ sơ`) and `fa` (`نمایه`) came from the `jellyfin-web` key `MediaInfoProfile` (a codec profile, e.g. H.264 High). Both words can also mean a personal profile, which is how that key reads in its `ja`, `ko`, `ar` and `ta` translations; those four were excluded in `locale/seed/keymap.yml` with reasons, but nobody on #931 could judge `vi` or `fa`. Close by having a Vietnamese and a Persian speaker check the two values. If either reads as a personal profile, delete it from `locale/custom/vi.json` / `fa.json` (or have a translator delete it in Weblate): the seed ledger (`locale/seed/seeded.json`) keeps the seeder from refilling it, and the next release's three-way merge carries the deletion to the other side. Also add it to that entry's `exclude:` with the reason, so the refusal is recorded next to the mapping.

#### Nothing builds with `debug=true` automatically, so a break in `#if debug` code goes unseen `[fid: debug-build-never-built-automatically]` `[captured 2026-10-09]`

Found 2026-10-09: every `debug=true` build had failed since the dead-code rule landed (#1073, 2026-09-29), because `printTaskThreads()` had no keep kind. Nobody noticed for ten days because no hook or CI workflow builds with `debug=true`; `.github/workflows/` never sets it. The fix (decision `dead-code-debug-console-keep`) unblocked the build but not the blind spot. Any later rule or change that breaks only `#if debug` code fails the same way, as does a `debug-console` marker that drifts inside a `#if`.

**Recommended:** a CI step (or pre-push step) that runs the BrighterScript validate with `debug` on, and makes no package. A manifest edit inside the build directory, or a `bsconfig` `manifest.bs_const` override, could do it; `bsc` honors that override for its own validation, though it never reaches the artifact (see `harden-prod-manifest.js`). Cost: one more full validate per run, which took about 10 s locally on 2026-10-09.

**Alternative the operator raised:** turn `debug` on by default in the committed manifest, with `harden-prod-manifest.js` (which already forces `debug`, `perfTiming` and `ENABLE_RTA` off) keeping releases clean. Every dev build, hook and CI run would then build the debug code. The conflict to settle first: `build-and-tooling.md` keeps `perfTiming` separate from `debug` because a debug build attaches `rawApiData` inside the `emit` timing, and a debug build painted Home 178 ms slower on a 512 MB Stick (measured 2026-08-04). So debug-by-default would make every dev build's perf numbers unrepresentative. Also not checked: whether `debug` raising the log level from 2 to 4 makes the everyday console too noisy.

#### `measure:devices` same-model refusal gives a false reason `[fid: measure-matrix-same-model-false-reason]` `[captured 2026-10-10]` `[touches: scripts/measure-matrix.js#sameDeviceRefusal,tests/scripts/unit/measure-matrix.test.js,docs/dev/measuring-performance.md]`

`sameDeviceRefusal()` in `scripts/measure-matrix.js` (its printed message and its doc comment, and the comment above the `'refuses two distinct devices of the same model…'` test in `tests/scripts/unit/measure-matrix.test.js`) says `measurements.jsonl` "identifies a device by model / model number / RAM tier and by nothing else". That has been false since 2026-08-11: every series carries `deviceKey` (run ledger since `8794b2873`; a `measure:compare` selector since #810), and `measure-report.js` lists `device` in `PROVENANCE_AXES`. The text came with #802 (2026-08-10), when it was true, and was not updated. The refusal itself may still be right: two same-model devices would land in one `measure:report` column and pool with only a disclosure.

Options weighed: `reword` (keep the refusal; state the true reason in the message, doc comment and test comment, name both escapes, `--arm` per device or `--select device=<key>` afterwards; then delete the warning box in `docs/dev/measuring-performance.md`, section "More than one device"), or `allow` (drop the same-model refusal and let `measure:report` disclose the pooling; a behavior change needing a design call, possibly re-keying columns on `device`). Recommended `reword`; read `measure-report.js` first to confirm the column claim. Ships as its own PR from `main`.

Not checked: whether `measure:report` really keys its columns by model and tier (taken from the old guide's wording, not read in `measure-report.js`); whether pooling two same-model devices in one cell is a problem worth refusing, or only a disclosure. Nobody has run the refusal on real hardware: you have one device of each model.

#### `language-coverage.cjs` check 2 and `translations.md` say a missing alias shows English; it usually shows the raw code `[fid: language-coverage-tier2-fallback-wording]` `[captured 2026-10-11]` `[touches: scripts/lint/language-coverage.cjs,docs/architecture/translations.md]` `[ride-along]`

`scripts/lint/language-coverage.cjs` check 2's error message says a tier 1 language missing an alias for one of its 3-letter codes makes the app "use tier 2's English string in all UI locales", and `docs/architecture/translations.md`'s check table (row 2) says the same. `resolveLanguageName()` in `source/utils/mediaDisplayTitle.bs` misses tier 1 and then shows tier 2's English name only if tier 2 holds that 3-letter code; otherwise it shows the raw code. A check of the tables during the phase G comment pass (2026-10-11) found most aliased codes have no tier 2 entry (`slv`, for example), so the usual result is the raw code. The script's header comment is already corrected. Closes when the message and the doc row say "the English name if tier 2 has the code, else the raw code", checked against the tables.

#### `rta-wait-inventory.js` keeps its own copy of `_shared.js`'s `calleeName` `[fid: rta-wait-inventory-duplicate-calleename]` `[captured 2026-10-11]` `[touches: scripts/lint/rta-wait-inventory.js#calleeName]` `[ride-along]`

`scripts/lint/rta-wait-inventory.js` defines its own `calleeName()`, marked as mirroring `scripts/lint/eslint-rules/_shared.js`'s exported `calleeName` "for one local use". Two copies of the same AST helper drift; `_shared.js` exists to stop exactly that. Closes when `rta-wait-inventory.js` imports it from `./eslint-rules/_shared.js` and `npm run test:scripts` passes. Found in the phase G comment pass (2026-10-11).

#### `session-start-nudge` can nudge with "0 commit(s) since" when only `progress.md` commits landed `[fid: session-start-nudge-zero-commits-message]` `[captured 2026-10-11]` `[touches: scripts/lint/session-start-nudge.cjs#checkProgressStale]`

`checkProgressStale()` in `scripts/lint/session-start-nudge.cjs` decides to nudge when any commit landed since `progress.md`'s `last-updated`, but reports the count of commits other than `progress.md` ones. When every commit since is a `progress.md` commit, the nudge fires and says "0 commit(s) since". Read from the code during the phase G comment pass (2026-10-11), not seen in practice. Closes when the guard uses the same count it reports, with a test for the all-journal case.

The same function also counts differently from the other staleness checks (found in the phase G batch 4 pass, 2026-10-11, read from the code): it counts every commit since `last-updated` except `progress.md` ones, while `checkStale()` in `scripts/lint/progress-cursor-nudge.cjs` (which the pre-push and Stop-hook nudges and the weekly `docs-stale-tracker.yml` run) counts only non-maintenance commits. So the session-start nudge can call `progress.md` stale when the others call it fresh. Closing both means having `checkProgressStale()` use `checkStale()`'s count.

#### The `roku-deploy` smoke step checks functions the repo never calls, and skips `zipPackage`, `publish` and `getDevId` `[fid: smoke-test-checks-unused-roku-deploy-api]` `[captured 2026-10-12]` `[touches: .github/workflows/_smoke-test-deps.yml]`

The `roku-deploy` step in `.github/workflows/_smoke-test-deps.yml` checks that `deploy`, `createPackage` and `deployAndSignPackage` are exported functions. The repo calls `zipPackage` (`scripts/create-package.cjs`, `scripts/run-roku-tests.js`), `publish` (`scripts/run-roku-tests.js`), `getDevId` and `deployAndSignPackage` (`scripts/create-signed-package.cjs`), and never `deploy` or `createPackage`. So a dependency bump that breaks `zipPackage` passes the smoke step that exists to catch it. Found in the phase G batch 4 comment pass (2026-10-11) by grepping the call sites; not seen fail. Closes when the step checks the functions the repo calls; a test that derives the list from the call sites would keep it from drifting.

#### `docs-stale-tracker.yml`'s close comment promises the issue will reopen; the job opens a new one `[fid: docs-stale-tracker-reopen-promise]` `[captured 2026-10-12]` `[touches: .github/workflows/docs-stale-tracker.yml]`

`.github/workflows/docs-stale-tracker.yml` closes its tracker issue with a comment saying it "will reopen if it goes stale again", but its "Find existing tracker issue" step lists only open issues, so a later stale week opens a new issue instead. The message is a string, which phase G of the docs-voice pass leaves alone (found 2026-10-11, read from the workflow, not seen on a run). Closes when the comment says what happens, or when the job reopens the closed issue.

#### The `roku-log` plugin injects `m.__le = m.log.enabled` even when `guard` is off `[fid: roku-log-guard-line-ignores-config]` `[captured 2026-10-13]` `[prompt: /snag The roku-log plugin injects m.__le = m.log.enabled after every logger creation even when guard is off]` `[touches: scripts/bsc-plugins/roku-log.cjs]` `[ride-along]`

In `scripts/bsc-plugins/roku-log.cjs`, the visitor that finds `m.log = new log.Logger(...)` (and the factory form) adds `createGuardSetStatement()` without testing `config.guard`; only the call-site wrapping checks it. No bsconfig sets `guard`, so every logger creation gains a line nothing reads. Confirmed in the code 2026-10-13. A `/snag` candidate: gate the injection on `config.guard` and add a plugin test.

#### `server-upgrade.js executePlan` rewrites the body of a digest that is closed or already being triaged `[fid: server-upgrade-rewrites-closed-digest]` `[captured 2026-10-13]` `[prompt: /snag server-upgrade.js executePlan rewrites a closed or already-triaging digest body, erasing its earlier sub-issue lines]` `[touches: scripts/server-upgrade.js#executePlan]`

`executePlan` runs `gh issue edit <digest> --body … --add-label server-upgrade:triaging` with no check of the digest's state or labels, so a rerun against a closed digest (such as #897) erases its filed sub-issue lines. The skill's Step 0.3 warns; the script has no guard. Read in the code 2026-10-13. A `/snag` candidate.

#### `journal-sync.yml` never installs dependencies, so its spell-check always skips `[fid: journal-sync-spellcheck-always-skips]` `[captured 2026-10-13]` `[prompt: /snag journal-sync.yml has no npm ci, so the ship spell-check in scripts/journal-sync.js always skips in production]` `[touches: .github/workflows/journal-sync.yml]`

`.github/workflows/journal-sync.yml` checks out and sets up Node but never runs `npm ci`. `defaultSpellRunner` in `scripts/journal-sync.js` returns "skipped: spellchecker binary not found" when `node_modules/.bin/spellchecker` is missing. Only `journal-sync-precheck.yml` (which does run `npm ci`) guards `progress.md` titles. Read in the workflow and script 2026-10-13, not seen in a run log. A `/snag` candidate.

#### `server-upgrade.js` links a reused or reopened issue without `replace_parent` `[fid: subissue-attach-without-replace-parent]` `[captured 2026-10-13]` `[touches: scripts/server-upgrade.js#attachSubIssue]`

`attachSubIssue` POSTs only `sub_issue_id`, and `executePlan` calls it for `comment` and `reopen` as well as `file`. An issue that already has a parent may then fail to link; the error is stored as `subIssueError`, not fatal. Unverified: whether GitHub refuses without `replace_parent` needs a throwaway issue pair. Read in the code 2026-10-13.

#### `renovate.json` says "CLI smoke-tested", but the smoke workflow only loads the modules `[fid: renovate-cli-smoke-tested-wording]` `[captured 2026-10-13]` `[touches: renovate.json]` `[ride-along]`

The `roku-deploy` and `rooibos-roku` group and the husky and lint-staged group descriptions in `renovate.json` say "CLI smoke-tested by `_smoke-test-deps.yml`". That workflow's header says it loads modules and does not run the CLIs, and no step covers `rooibos-roku`. Related: `smoke-test-checks-unused-roku-deploy-api`. Fix the wording (or add the coverage). Checked 2026-10-13.

#### Server-upgrade triage ignores endpoints newly marked deprecated, so it reacts only at removal `[fid: server-upgrade-flag-deprecated-endpoints]` `[captured 2026-10-13]` `[touches: scripts/generate/spec-diff.js, scripts/generate/findings-candidates.js]`

Jellyfin 12.0 marked `GET /Artists`, `GET /Artists/{name}` and `GET /Artists/AlbumArtists` deprecated (`deprecated: true` in the 12.0 OpenAPI spec), and the app calls `/Artists` and `/Artists/AlbumArtists` (see `docs/architecture/api-usage-manifest.json`). The server-upgrade triage from 10.11.8 to 12.0 reported nothing about it: `scripts/generate/spec-diff.js` does not read the `deprecated` flag, so the pipeline only reacts when an endpoint is removed (`endpoint-removed`), at the release that breaks the app. Upstream deprecates at least one major release before removing, so reading the flag would give a release cycle of warning.

Close it by adding a deprecation change kind to `spec-diff.js` (an operation whose `deprecated` turns true), surfacing it from `scripts/generate/findings-candidates.js` only for endpoints the app uses, with tests beside the existing `endpoint-removed` ones. Then rerun the findings from 10.11.8 to 12.0 so the `/Artists` deprecation shows up, and decide how the app moves off those endpoints. Found while closing the Jellyfin 12 readiness project, 2026-10-13.

#### `comment-voice-ratchet.js` keeps hand-kept skip lists beside git's list of visible files `[fid: doc-citation-ratchet-scans-gitignored]` `[captured 2026-10-13]` `[touches: scripts/lint/comment-voice-ratchet.js]` `[ride-along]`

The push-blocking half is fixed: #1236 made the ratchet read only files git tracks or would track (`gitVisiblePaths()`, `git ls-files --cached --others --exclude-standard`), with tests that a gitignored file is not counted. It is now [`comment-voice-ratchet.js`](../scripts/lint/comment-voice-ratchet.js) (`npm run lint:comment-voice`), which checks code comments only.

Left: the walk still keeps the hand-kept skip lists `EPHEMERAL_RELS` and `ROOT_ONLY_SKIP_RELS` beside git's list. Closes when they are removed, or each kept with a comment saying what git's list does not already cover.

#### Upstream watch: `brighterscript-formatter` multi-line-AA indent regression `[fid: bsfmt-multiline-indent-regression]` `[captured 2026-10-20]` `[touches: package.json]`

Watching upstream: `brighterscript-formatter` releases after 1.7.28 that fix the [#140](https://github.com/rokucommunity/brighterscript-formatter/pull/140) "Multi-line Function parameters" indent regression

Last upstream version seen: 1.7.28 (checked 2026-06-28). Moved here from the retired `docs/signals-backlog.md`, where this was the `bsfmt-multiline-indent-regression` row.

Where JellyRock stands: pinned to 1.7.27. 1.7.28 over-indents every statement after a multi-line associative-array call argument (for example `fn("...", {\n ... \n})`): the indent level is never popped, so the over-indent cascades past `end sub`/`end function` into the next top-level declaration. Cosmetic only (BrightScript blocks are keyword-delimited, so it still compiles) but `bsfmt --check` enforces the corruption. Renovate re-proposes 1.7.28 as a patch (no version hold in `renovate.json` by choice); close that PR without merging until a fixed release ships

When it moves: when a release after 1.7.28 ships, format the multi-line-AA reproduction snippet under it (`npx bsfmt --write` on a `fn("x", { k: v })`-across-lines snippet followed by a top-level function); if indentation is correct, merge the Renovate bump and drop the 1.7.27 pin in `package.json`. Link the upstream issue once filed

#### The hardware sync's GitLab fetch has not run in CI yet `[fid: roku-hardware-sync-gitlab-first-ci-run]` `[captured 2026-10-21]`

`15f0377e` changed `.github/workflows/roku-hardware-sync.yml`: the fetch step no longer has `GH_TOKEN` and now reads GitLab through `npm run roku-hardware:fetch`, and the sync PR body builds a GitLab commit link from `UPSTREAM_FULL`. The fetch ran locally against GitLab (data checksum unchanged), but the workflow's shell was never run in CI, and the PR-body step only runs when device data changes. Close it after the first scheduled run following the merge: confirm the fetch step passes (`gh run list --workflow roku-hardware-sync.yml`), and trigger it with `workflow_dispatch` if no device change shows up soon. The committed dataset's provenance (`upstreamCommit` `c685ceb7`) is behind the current GitLab commit `8abc84b1` with identical data, so the next data change will also refresh it.

#### Nothing fails a tracked file that cites a gitignored path as its source `[fid: no-check-tracked-cites-gitignored-path]` `[captured 2026-10-23]`

`CLAUDE.md` says never to cite a gitignored path (`tasks/`, `docs/projects/`, `.claude/handoffs/`, `.claude/plans/`) in tracked content, source comments included, and names comments as where it keeps slipping. Nothing checks it. PR #1253 is the latest case: two source comments cited the project's `SPIKES.md`, a spec cited a `.device-runs/` file, and `syncPlayState.bs` cited the project Charter and a decision recorded only in the project folder. Every CI check passed, and the citations were caught only by a review and replaced by hand.

Closes with a lint in `npm run lint` and its CI home that fails a tracked code comment or Markdown file naming one of those folders, `.device-runs/`, or a project file (`PLAN.md`, `SPIKES.md`, a project's `DECISIONS.md`) as a source. A path named as a destination, such as a skill telling an agent where to write a handoff, stays allowed, so the check needs an allowlist for that case. Not now: it needs a design choice (extend `comment-voice-ratchet.js` or `docs-check.cjs`, or a new check) and tests, including a run against the PR #1253 text before its fix to see it fail.

#### A change to the Rooibos runner skips the device tests `[fid: device-tests-skip-runner-changes]` `[captured 2026-11-01]` `[touches: .github/workflows/device-unit-tests.yml]` `[ride-along]`

The `Detect test-relevant changes` pattern in `device-unit-tests.yml` leaves out `scripts/`, so a change to the runner skips the device suite. #1301 changed `scripts/run-roku-tests.js` and its device job reported success in 13 s without running a test.

**Fix shape:** add `scripts/run-roku-tests.js`, `scripts/lib/rooibos-summary.cjs` and the patches the run applies to the pattern.

#### Upstream watch: BrighterScript compiling a member access after a const or enum member written with its namespace `[fid: bsc-namespace-const-inlining-upstream]` `[captured 2026-11-13]`

BrighterScript 1.0.0-alpha.56 (pinned) and alpha.57 compile it wrong when a namespaced const or enum member is written with its namespace and a member access follows it: the dotted chain is read as one name. `ns.PREFIX.len()` compiles to `ns_PREFIX_len()`, `ns.Kind.Movie.len()` to `ns_Kind_Movie_len()` and `ns.CFG.width` to `ns_CFG_width`, none of which exists, so the app crashes or reads garbage at run time with no build diagnostic. A top-level enum member (`TE.A.len()` compiles to `"aaa".len()`), the relative form inside the namespace and a local that shares the name of a const all compile correctly (measured 2026-11-13 with the `bsc` CLI and the repo's compiler options). Found 2026-11-13, when the library screens' `libraryTab.serverLandings` crashed the unit suite on a Roku Ultra.

The `no-namespace-const-call` BSC plugin fails the build on the broken shapes. Its Vitest test compiles every shape through BrighterScript and fails when the output changes, which is the retirement trigger: when it fails because a broken shape now compiles correctly, retire the plugin (the file, its test, its six `bsconfig` entries in `bsconfig.json`, `bsconfig-prod.json` and the four `bsconfig-tests*.json`, its two rows in `build-and-tooling.md` and the sentence there about the test configs). No upstream issue was found in `rokucommunity/brighterscript` (searched 2026-11-13); reporting one is a public post, so it waits for the operator.

#### translations:seed context clones source code into the repo's .cache, where other tools can walk into it `[fid: seed-code-checkouts-in-repo-cache]` `[captured 2026-11-15]`

`fetchSourceCode()` in `scripts/translations-seed.js` clones each seed source's full code into the repo's `.cache/translation-seed/<id>-<sha>-code/`, so every checkout downloads its own copy, and other tools can walk into it. ESLint crashed on a cloned project's own config there, and now ignores `.cache/` (`eslint.config.js`). Prettier, markdownlint, the spellchecker and `scripts/lib/lint-excludes.cjs` still don't exclude `.cache/`, and only `.cache/translation-seed/` is gitignored.

To close: clone into the per-user cache folder (`${XDG_CACHE_HOME:-$HOME/.cache}/jellyrock/translation-seed/`, with a test and a line in `docs/dev/translations.md`), or keep the location and add `.cache/` to the other lint excludes. Not done in the PR that added `context`, because the ESLint ignore unblocked the push and moving the cache is a seeder change of its own.

#### No run has measured the gap between two Roku devices in one SyncPlay group `[fid: syncplay-two-rokus-gap-unmeasured]` `[captured 2026-11-29]` `[project: syncplay]` `[touches: scripts/syncplay-probe.js]`

The SyncPlay project's goal is about 40 ms between two Roku devices in one home. `npm run syncplay:probe` reads one Roku against the group's line, and no recorded run has measured two of them in one group against each other (operator, 2026-11-28: not measured, as far as known).

The fix is to have the probe poll two devices in one group and report the gap between them, each stamped on this machine's clock, on the Stick 4K and one other device.

Why not now: it needs a second device, which takes the operator's yes for each run, and the soak guard comes first so the reading is taken on a clean server. Closes with that reading recorded, or a recorded no.

#### Run the screenshot capture and publish from CI on the Roku runner `[fid: screenshots-capture-from-ci]` `[captured 2026-12-02]` `[waits-on: project:screenshots-own-repo]` `[touches: .github/workflows/screenshots-capture.yml (new)]`

Today a screenshot refresh is two local commands: `npm run screenshots:capture`, then `npm run screenshots:publish` (phase B of the screenshots move), which opens a PR on the screenshots repo. A `workflow_dispatch` workflow here could run both on the self-hosted Roku runner, making a refresh one click plus a PR review.

Not done now: the operator chose the local route first (2026-12-02), so a few real refreshes can run before CI owns a device job that takes tens of minutes. Open questions before building it:

- Whether the org GitHub App can write contents and open pull requests on the screenshots repo (not checked).
- How a run handles the public demo's hourly reset.
- How the capture shares the runner with the device unit tests.

Closes when the workflow exists and one dispatched run has opened a screenshots PR.

#### A device run started right after another one ends can be refused by the lock that run just released `[fid: device-lock-refuses-just-released-lease]` `[captured 2026-12-10]` `[touches: scripts/device-lock.js#acquireDeviceLock]`

On 2026-12-10 an RTA run (`npm run test:rta:fast`) started right after another run ended refused with "in use by" a local `test:rta` process while that process had already exited, and `device:status` said "free" a few seconds later. It cost one retry. Not reproduced: it happened once, and the next run overwrote that run's record.

Root cause not confirmed. Ruled out: `rta-run.js` awaits `lock.release()` before it exits, and the builder saw no "could not release the lock" warning. That leaves two causes: GitHub answering 422 to a create made seconds after the ref was deleted, or the delete not having landed yet. The process number in the holder record cannot decide it: the record carries no hostname, so a process gone here may be a live one on another machine (the header of `scripts/device-lock.js` says why).

Options: `measure-first` (time create, delete, create against a scratch ref, then pick the fix from the result); `retry` (on a 422, retry the create for a short named window before refusing; it hides a release that really fails, if that is the cause); `document` (tell runners to check `device:status` before back-to-back runs; depends on memory). Recommended: `measure-first`, since the cause decides between `retry` and the release path.

Tagged to the RTA standard-way project because phase F runs specs back to back, where this bites. That project's charter puts "the lock" out of scope as part of not rewriting the harness, so taking this on needs that line narrowed.

Not checked: GitHub's create-after-delete behavior. Not measured.

The same measurement should record how old a stale lock read's data can be, not only whether it comes back empty. `device:status` now prints `expired` for a lease whose tag date is past 15 minutes, from one read, so a read returning a ref more than about 10 minutes out of date would show `expired` for a live holder. The next run's confirming read still refuses to take a live lease; only the status line would mislead.

#### A removed worktree takes its device-run ledger with it `[fid: device-runs-ledger-lost-with-worktree]` `[captured 2026-12-14]` `[project: device-tests-reliable:trust-the-verdict]` `[touches: scripts/lib/device-state-path.cjs#deviceStateRoot]`

Each local checkout keeps its device-run state in its own `.device-runs/` folder, so removing a finished worktree deletes its run ledger, and with it the history a per-spec pass rate reads. Measured 2026-12-14: the 168 clean RTA runs with per-spec results were spread over 12 checkouts, and this project's worktree held 38 of them. The per-spec pass rate pools every checkout that still exists (decided 2026-12-14, option `pool`), so history in a removed worktree is gone for good.

CI already keeps one ledger outside the checkout through `RTA_STATE_ROOT` (`deviceStateRoot()` in `scripts/lib/device-state-path.cjs`). Closes by giving local runs one per-user root outside every checkout, the same way, and merging the existing ledgers into it once. Not now: the root also holds the lock residue, registry snapshots and per-run files that every device entry point reads, so it needs its own plan and a device check. Related: `device-runs-dir-no-operator-verb` (no verb to prune or clean the same folder).

### components

#### Consolidate the `SceneManager` `reloadHomeRequested` Home-reload signal onto `JRScene` (alongside `contentVersion`), so both view-refresh signals live on the router host instead of split across `SceneManager`. Surfaced while cleaning up a stale `JRScene.xml` comment during the #550 sgRouter PR-hardening pass. `[fid: reload-home-requested-onto-jrscene]` `[captured 2026-06-28]`

#### A queued next episode always picks the device-best version, so a deliberately chosen alternate version is not carried forward (#933 follow-up). `[fid: queued-next-episode-loses-chosen-version]` `[captured 2026-09-16]` `[project: playback-settings]`

On Jellyfin 12.0 an item's alternate versions are selectable per item, but `LoadVideoContentTask` re-selects for each queued episode independently, so picking e.g. a black-and-white or director's-cut version for one episode is forgotten by the next. jellyfin-web solves it by matching the version NAME (jellyfin-web#7984, in v12.0), which also blocks a legitimate upgrade — an episode that only exists in 1080p followed by one that has a 4K version should use the 4K. **Fix shape:** carry the preference only when the user picked the version EXPLICITLY (an auto-selected version keeps re-selecting device-best per episode), matching the next episode's versions by what distinguishes the picked one. No longer blocked: the version-label work shipped in #953. Its `versionLabels` compares the versions of ONE item, so matching a version across episodes whose files carry unrelated release names still needs its own rule.

#### Normalize audio queue items to one transformed (camelCase) shape at queue-build time — `QuickPlayTask.doAlbum/doArtist/doPlaylist/doInstantMix` + the `set()` paths store RAW Jellyfin items while single-song taps store transformed ones, so `createQueueItem` reads both shapes with raw-key fallbacks (`albumName`←`Album`, `primaryImageTag`←`ImageTags.Primary`). Transforming at queue-build kills the duality so every consumer reads one predictable shape (also removes the latent `albumName`-vs-`Album` mismatch class). Deferred from the #550 audio now-playing contract fix (A+C+D shipped: `createQueueItem` carries the now-playing display fields + `QueueItem` interface + spec gate). Bigger blast radius (video queue paths) → needs a hardware verification pass. `[fid: audio-queue-items-one-camelcase-shape]` `[captured 2026-06-28]`

#### A failed latest-media row keeps its `type: "Loading"` skeleton placeholder indefinitely `[fid: failed-latest-row-keeps-loading-skeleton]` `[captured 2026-08-03]` `[project: failure-not-empty]`

**A failed latest-media row keeps its `type: "Loading"` skeleton placeholder indefinitely**, so it reads as "still loading" when it has actually finished and failed. Deliberate as of PR #762: the alternative (removing the row) makes the next successful refresh re-insert it via `populateRowFromData`'s else-branch, which visibly pops the row in and shifts every row below it — measured on device with 8 libraries and five forced HTTP 500 responses, where the skipped rows held their single placeholder and nothing moved. Accepted cost: it only self-corrects on the next `Home.refresh()` (i.e. `onScreenShown`), so sitting on Home leaves the false loading state up. The better answer is a distinct failed/empty placeholder that keeps the row in place without lying — deferred because it needs a visual design, a translation key, and `JRRowItem` work to render a non-`Loading` placeholder type.

#### Home never removes the row of a library newly added to `latestItemsExcludes`. `[fid: home-keeps-row-of-excluded-library]` `[captured 2026-08-03]` `[touches: components/home/HomeRows.bs#onLibrariesLoaded]` `[ride-along]`

`HomeRows.onLibrariesLoaded` recomputes `m.filteredLatest` on every refresh, but that only decides which libraries get REQUESTED — nothing clears the row of a library that dropped OUT of the list, so its stale content sits on Home indefinitely. Note the setting has no JellyRock UI: it arrives from the Jellyfin server's user config (`SessionDataTransformer.bs` ← `configData.LatestItemsExcludes`), so it changes out from under the client and the app never sees an edit event. Fix shape: diff the previous `filteredLatest` against the new one in `onLibrariesLoaded` and remove the rows for dropped ids (`removeRowAtIndex` already exists). This is pre-existing and independent of the #728 orchestrator work — surfaced while reviewing PR #762, deliberately not folded in.

#### Genres view skeleton rows draw a single placeholder cell where the filled row shows up to 7 — cosmetic; flagged in PR #779 as deliberately not done. `[fid: genres-skeleton-single-placeholder-cell]` `[captured 2026-08-08]`

#### A Genres load whose per-genre sample fetches ALL fail renders titled rows with empty slots and no explanation. `[fid: genres-all-sample-fetches-fail-empty]` `[captured 2026-08-09]` `[project: failure-not-empty]`

Measured on a Stick 4K by stubbing out `LoadItemsTask2.populateGenreRow`: 14 rows delivered, every one childless — row titles, row spacing and the focus ring all still draw, but nothing sits under them and `emptyText` stays hidden, so the screen reads as broken rather than as failed. Pre-existing and deliberate on the data side: `populateGenreRow` leaves a row in place with no children when its request never answered (pool down, run budget expired) or came back `ok = false`, on the reasoning that a genre that can't be sampled still belongs in the list. The state-reporting half is now fixed — `loadState` counts ITEMS not rows, so this reports `empty` instead of claiming `loaded` — but not the pixels. Fix shape needs a design call: show `emptyText` when no row could be filled, or hold the skeleton placeholder on rows that came back empty. The latter is the same distinct failed-vs-loading placeholder the failed-latest-media-row entry above already wants, so it is worth solving once for both.

#### The movie/TV Genres view silently truncates at its query limit (100) and reports the truncated load as complete. `[fid: genres-silently-truncates-at-100]` `[captured 2026-08-09]`

Proven on device 2026-08-09 (`.178`, `tasks/probes/genre-truncation.mjs`): with the genre query's `limit` forced to 3 against an 8-genre library, 3 rows drew, no further page arrived in 25 s, and `loadState` read `loaded` — the app does not know it truncated. Mechanism: the `Genres` branch of `BaseGridView.onItemDataLoaded()` `return`s before `m.loadedItems` is set and before the `loadMoreData()` block, so it never paginates. Music genres fall through to the grid path and DO paginate correctly, which matters because music is where genre counts actually explode. Exposure is unquantified — the two servers measured hold 8–23 movie genres, and anime/multi-language metadata is the untested hypothesis for crossing 100. Do NOT "fix" it by raising the limit: 1000 genres would fire ~334 `apiPipeline` waves against a 20 s run budget, trading a hidden ceiling for a view that times out. The correct fix is Phase 2 viewport-lazy hydration (fetch the full `{id, name}` list, hydrate only the visible rows) — record it as a NAMED requirement of that work, not a hoped-for side effect, since Phase 2's stated justification today is Home at 1000+ libraries. Nothing in RTA catches this: `assertGenreRowsOwnTheirItems` checks row/item pairing, not completeness.

#### `setServer`'s `savedOnly` variant fires when there were no saved servers EITHER, so it names a third workload as the second. `[fid: set-server-saved-only-variant-misnamed]` `[captured 2026-08-15]` `[touches: components/config/SetServerScreen.bs#onScanForServersComplete]`

`SetServerScreen.onScanForServersComplete` stamps `discovered` when SSDP returned anything and `savedOnly` otherwise — but that else-branch covers two different runs: "discovery found nothing and the registry had the picker's content all along" (the measured case) and "there was nothing anywhere" — a first-run device, empty picker, focus falling through to the manual-entry field, and neither merge pass doing any work at all. By the variant's own justification (a run that cannot say which workload it was cannot be compared against one that can, per ADR 0028), that is a third population wearing the second's name. **Unreachable on any device that has ever been signed in**, because Change server clears `server` but preserves `saved_servers` — which is why all 18 launches of the n=15 series stamped `savedOnly` correctly, and why this is a latent naming bug rather than a wrong number. **Fix shape:** a three-way stamp (`discovered` / `savedOnly` / `empty`) keyed on the count of saved entries the picker was actually built from — `savedServers.serverList.Count()` is already in scope at the paint site. **Deliberately NOT folded into the `feat/measure-server-select` branch**: it is the only finding from that branch's review that touches app code, and merging it would mean the shipped build is no longer the build the n=15 numbers were taken on. Costs a re-measure to land honestly, so it belongs with the next `setServer` series rather than ahead of it.

#### A grid cell's failure-glyph wipe is counted in the BENIGN bucket, so `wipesReload` reads 0 on grids structurally. `[fid: grid-failure-glyph-wipe-benign-bucket]` `[captured 2026-08-20]` `[touches: components/ItemGrid/GridItem.bs,components/ui/rowitem/JRRowItem.bs,source/utils/cellLoad.bs]`

`GridItem.unloadGridTexture` calls `resetPlaceholderToLoading`, which fires `cellLoad.glyphWipe(WIPE_BIND)` — but an unloading cell is not changing content, it is the same item scrolling out of the render window. [`cellLoad.bs`](../source/utils/cellLoad.bs)'s own constants define `WIPE_BIND` as "a cell whose content is changing anyway" and `WIPE_RELOAD` as "a cell SITTING STILL showing a stable glyph", which is the one that reads to a user as flicker. The `RowList` twin classifies the identical event the other way: [`JRRowItem`](../components/ui/rowitem/JRRowItem.bs)'s `unloadTexture` leaves the glyph alone and `reloadTexture` wipes it as `WIPE_RELOAD`. So the two geometries file the same user-visible flicker in opposite buckets, and a grid's `wipesReload 0` is not evidence that a grid does not flicker. Also note `reloadGridTexture` calls no `glyphWipe` at all, where its `RowList` twin does. Surfaced 2026-08-20 while scoping `cellSweepGrid`'s return leg — before it the grid's reload path was unreachable (`reloads` 1 across three launches), so the wrong-bucket filing could not be measured; it now can. **Fix shape:** decide which bucket a wipe from the texture lifecycle belongs in — probably a third `WIPE_*` source for an event in the texture lifecycle, since it is neither a bind nor a reload — and make `GridItem` and `JRRowItem` agree before either counter is used as evidence. Deliberately not folded into the workload-scripting change: it is an app-side instrumentation fix with its own device-test cost.

#### Home's Continue Watching row fetches UNBOUNDED — it is the only Home row with no limit at all. `[fid: continue-watching-fetch-unbounded]` `[captured 2026-08-24]` `[touches: components/home/LoadItemsTask.bs#loadItems]`

The `continue` row in `loadItems()` ([`LoadItemsTask.bs`](../components/home/LoadItemsTask.bs)) builds `BuildGetResumeItemsRequest` with only `EnableTotalRecordCount` and never sets a limit, and nothing slices `data.Items` afterwards, so every resume item the server returns becomes a row child. `injectApiParams()` ([`misc.bs`](../source/utils/misc.bs)) merges image and `fields` defaults and adds no limit either — read, not assumed. Every other Home row carries an explicit bound: Next Up 69, On Now 16, Active Recordings 16, `channelPrograms` 20, Latest In 16. Surfaced 2026-08-24 while auditing which Home rows can cross `TEXTURE_BUFFER_THRESHOLD = 20` for `task-thread-budget` phase C — this one can, without ceiling, which is part of why that phase's "windowing never runs on Home" premise was wrong. **Not measured**: our fixture runs ~10.7 items/row, so it has never been large here, and a user with a long resume list is exactly the case nobody has looked at. **Fix shape:** decide whether the unbounded request is intentional (and say so in a comment) or give it a limit consistent with its neighbors.

#### Trim the library grid's alpha menu to only the letters that actually have media. `[fid: library-grid-alpha-menu-trim]` `[captured 2026-08-26]`

Today the A-Z jump menu offers every letter whether or not the library holds anything under it, so a user can select `Q` and land on nothing — a dead control that looks live. **What it needs first:** the grid loads items lazily, so nothing on the client currently knows the full set of first letters up front. The open question is whether that set can be obtained cheaply — a `SortName`-ordered id-only query, an existing Jellyfin filters/letters endpoint, or a first-page-per-letter probe — rather than by loading all titles, which is the naive read and would defeat the lazy loading. **Scope:** UX win, `components/ItemGrid`, NOT part of `task-thread-budget`. Raised by the user 2026-08-25 while re-scoping that project.

#### Analyze and optimize the library grid's lazy loading (`components/ItemGrid`). `[fid: library-grid-lazy-loading-optimize]` `[captured 2026-08-26]`

Home's loading path now has a validated cost model (render cost is per-row and saturates at the visible window; task-thread transform is ~1.6 ms per item, linear and uncapped — see `docs/dev/home-first-paint-performance.md`), and nothing equivalent exists for the grid. The grid is a different shape — `MarkupGrid` with no horizontal buffer, `updateGridTextureBufferRange` instead of the `RowList` path — so the Home model does NOT carry over and must be re-derived rather than assumed. The `item-grid` measurement family and the `cell-load` counters already exist for it. **Scope:** deliberately deferred by the user 2026-08-25 as NOT part of `task-thread-budget`; pick it up as its own piece of work once the Home limit/windowing work lands.

#### Both `remove-phase` arms sat at an at-gate `loadsStarted` band of 90-91 (29 of 40) against the 100-102 band published from the previous campaign, and nothing separates probe overhead from the app-version change `[fid: remove-phase-arms-loadsstarted-band]` `[captured 2026-08-26]`

(2.26.0 here against 2.25.x then). A ~10% move in the number this project CLASSIFIES launches by, so it is not cosmetic — Home's high/low bind mode is defined at that gate. **The discriminating experiment is one n=20 arm on 2.26.0 WITHOUT the probe** (~11 min on `.177`): if the band stays at 90-91 the probe is exonerated and the shift belongs to the app version. ⚠️ **The old 100-102 band cannot be re-derived to compare against** — that campaign's at-gate values were console-only and `measure.js` discards the console on a healthy run, so the comparison arm has to be taken fresh rather than re-read. Surfaced 2026-08-25 reviewing `perf/home-row-removal-phase-probe`; [`home-first-paint-performance.md`](dev/home-first-paint-performance.md) marks it Open, but a dev-doc paragraph is not a surface `/catchup` reads, which is why it is here.

#### Next Up sends NO `limit`; its row size for a real user on a large library is unmeasured. `[fid: next-up-sends-no-limit]` `[captured 2026-09-17]`

Uncapped since 2026-08-26 (Continue Watching is the precedent). First episodes of series the user has not started are now dropped on every server version (`next-up-started-series-filter`, #973), so the row holds only series with a watched episode. Still unmeasured: its size for a real user with history on a large library (count `#homeRows.content.<nextUpRow>.getChildCount()`, or read `reportSweep`'s row widths); if it is in the hundreds, give Next Up a generous cap.

#### `JRDialog` caps its button row at 3 (`MAX_BUTTONS`) but only WARNS when exceeded — the same overflow family as #788, one surface over. `[fid: jrdialog-max-buttons-only-warns]` `[captured 2026-09-07]` `[project: dialog-standardization]` `[touches: components/dialogs/JRDialog.bs]`

Enforcement was deliberately left out of #757 and the epic's own closing note flags it as wanting a consistent answer. #788 settled the row case with a derived cap plus a `More` menu (`source/utils/buttonOverflow.bs`); the dialog case is different enough not to reuse it directly — a button ROW has no menu to spill into and `showChoiceDialog` already falls back to `JRListDialog` when labels are too wide — so the open question is whether the warn should become an error, a fallback, or stay advisory.

#### A `parkPlayerAfterSupersede()` that originated in `onState`'s terminal `error` branch is not reversed by a voice/remote `play` — read from code, not reproduced. `[fid: park-player-after-supersede-not-reversed]` `[captured 2026-09-09]`

Since ADR 0034 that branch raises `m.hasPlaybackFailed` instead of unobserving `state`; the flag clears only when a new stream loads, so `onState`'s `playing` branch (which reverses the park) stays gated. Unchanged from v2.28.0 for the player; the difference is that `PlayerHostView` now still hears a later `finished`. The other three `showPlaybackErrorDialog` routes keep `onState` running. Recorded with its reasoning in [`onstate-error-branch-not-reentrant`](architecture/tech-debt.md#onstate-error-branch-not-reentrant); still open whether an error-route park is even *meant* to resume rather than exit.

#### Subtitle download from the playback OSD `[fid: subtitle-download-from-osd]` `[captured 2026-09-14]` `[project: custom-subtitles]`

(#750 follow-up, low priority — contingent on #750 shipping first): extend the `ItemDetails` subtitle-management surface to the player OSD so a user can search/download subtitles mid-playback instead of backing out to the detail screen. Larger than the detail-screen case because it needs a mid-stream subtitle track reload after the server-side download lands: verified on a local 10.11.11 server that a downloaded external subtitle is inserted at stream index 0 and **renumbers every other stream** (video/audio indices shift), so the player's `selectedAudioStreamIndex` / `subtitleTrack` state must be re-synced from a fresh item fetch, not just appended to. Cheapest if the #750 panel is built self-contained (owns its own API calls + focus, exposes `itemId`/`isOpen`/`subtitlesChanged`) so the OSD can mount the same component. Deliberately out of scope for the initial #750 implementation.

#### `ItemDetails`' refresh takes focus from an open child panel, and the panel is the only thing that noticed. `[fid: item-details-refresh-steals-panel-focus]` `[captured 2026-09-14]` `[project: custom-subtitles]` `[touches: components/ItemDetails.bs]` `[related: fid:page-settings-on-details-and-more-on-libraries]`

Setting `subtitlesChanged` makes `ItemDetails` re-fetch and rebuild, and the rebuild moves focus to its own button group even while a child panel is open and holding it. Measured on device during #750 Phase 4: after a subtitle delete, focus left the open `SubtitlePanel` and landed on `ItemDetails`' own `manageSubtitlesButton` BEHIND it, where neither UP nor DOWN recovered it — `ItemDetails.onKeyEvent()` (`if key = "down" and m.buttonGrp.isInFocusChain() and m.subtitlePanelOpen then return true`) swallows the key, so the remote simply appears dead. **Established by isolation, not argument**: with that one line removed from the delete path focus stayed in the panel across the identical sequence; with it restored it did not. Two earlier explanations were checked and are WRONG — the emptied list stealing focus, and `setupButtons`' focus restore (`isInitialLoad` is false while the panel is open and `wasButtonGroupFocused` is false), **so the exact stealing line is still unidentified**. Nothing is broken today: `SubtitlePanel` works around it by deferring `subtitlesChanged` to `closePanel()`, which is right on its own merits. The HOST behavior is unchanged, and any future child panel of `ItemDetails` that triggers a refresh while holding focus hits the same thing — the deferred OSD subtitle variant is exactly that shape. **Fix shape:** find the line, then guard the host's focus restore on `m.subtitlePanelOpen` (generally: don't take focus during a refresh when a child panel owns it). The instrument that cracked it is `odc.getFocusedNode({ includeNode: true })` on an RTA build — it names the focused node instead of inviting inference.

#### Audit `Poster.loadSync` app-wide, then fix only what needs it — do NOT convert every image. `[fid: poster-load-sync-audit]` `[captured 2026-09-14]` `[touches: components/CLAUDE.md]`

`loadSync` defaults to FALSE, which the Roku docs define as "loaded asynchronously in a background thread, and **may not appear immediately**"; with true "and the `uri` field specifies a local file (in the pkg:/images directory), the image is loaded synchronously, and appears immediately". **Measured in the subtitle panel (#750):** the async default was the badge icons visibly popping in AND the roughly 28-pixel rightward jump of whatever badge followed one, because a Poster with no bitmap yet contributes nothing to a `LayoutGroup` — 48 async `loadStatus` transitions during a single search, **0** after setting it. Fixed there for the badge icons, the row delete icon and `TextButton`'s icon; **every other local icon in the app still has the async default** (`IconButton`, `Toast`, `CommunityRating`, `CriticRating`, `JRRowItem`, the overhang icons…). **The work is an AUDIT, not a sweep.** `loadSync` pays the fetch on the RENDER THREAD — the docs' own caveat is that it "might cause brief glitches in the rendering while the image is being fetched and loaded" — so it is right for a handful of tiny local PNGs loaded once at construction and potentially wrong for anything large, numerous, or remote (a poster grid must never do this). Find the places where a local icon's late arrival is actually visible (pop-in, or the layout moving because it sits in a `LayoutGroup`) and convert those; leave the rest. **Then write the resulting rule down** — the durable form is something like "small local `pkg:/images` icon whose absence would move layout → `loadSync` = true; remote or large → never" — in `components/CLAUDE.md` beside the existing list/focus entry, so the next person does not have to re-derive the tradeoff. A lint could plausibly encode it (`loadSync` on a `pkg:/` path under some size, flagged on an `http` one), but decide that on the audit's evidence rather than up front.

#### Manage Subtitles is offered on disc-rip items where the search can never return anything `[fid: manage-subtitles-offered-on-disc-rips]` `[captured 2026-09-14]` `[project: custom-subtitles]` `[touches: components/ItemDetails.bs]`

(#750). Jellyfin's `SubtitleManager.SearchSubtitles(Video, …)` returns an empty list unless `video.VideoType` is `VideoFile` — so an ISO image or DVD / Blu-ray folder always gets "no subtitles found" — read at the `v10.7.0`, `v10.7.7`, `v10.8.13`, `v10.9.11`, `v10.10.7`, `v10.11.11` and `v12.0` tags, unchanged. `ItemDetails` does not gate the button on the targeted version's `VideoType` (its only `VideoType = "VideoFile"` check is `buildVideoDropdownItems`), so the user is told to check provider setup when setup is fine. Documented for users in [`manage-subtitles.md`](user/features/manage-subtitles.md). **Decide:** hide the button for a non-`VideoFile` version, or keep the doc as the answer. A code change, so it needs device testing — kept out of #750's docs pass for that reason.

#### Posters and Continue Watching can show a different version's progress than the one that would play (#933 follow-up; the DISPLAY half of the version-choice work, split out 2026-09-17 by user call). `[fid: posters-show-other-version-progress]` `[captured 2026-09-19]`

The playback half shipped: `versionResume.chooseResumeSource()` is the single chooser for the details screen, quick play and casts, so all of them resume the same version (most recently played, unless the in-progress versions sit within 30 s of each other, where the best version for the device among them wins — recorded as `version-resume-near-level`); episodes a queue arrives at start fresh instead (`episode-queue-starts-fresh`). What is still unresolved is DISPLAY: a library poster and the Continue Watching row bind the item's OWN `UserData`, so with an alternate in progress the bar can belong to a version other than the one Play would start, and with ONLY an alternate in progress a poster shows no bar at all. **Not a scope call to make in passing:** a per-tile `GET /UserItems/{id}/UserData` is one request per tile, exactly the crossing cost [`async.md`](architecture/async.md) warns about in a grid, and the cheap alternative — preferring the item's own version when positions are near-level — would AMEND `version-resume-near-level` rather than merely narrow it. **Also weigh (user idea, 2026-09-19): a visual cue that another version of an episode or movie is available**, on the tiles and episode rows where the choice otherwise stays hidden until the details screen; capture what those screens show today on 12.0 and 10.11 before designing it (UI screenshots work — only playback cannot be captured). **Fix shape:** weigh the options and MEASURE a per-tile read on a real grid before choosing; the signals available without any request are the item's own position and the server's source order.

#### The Cinema Mode pre-roll can play in front of an alternate version's resume on 12.0 (PR #958 follow-up; pre-existing). `[fid: cinema-pre-roll-before-alternate-resume]` `[captured 2026-09-19]` `[touches: source/utils/nodeHelpers.bs#createQueueItem,tests/source/unit/utils/nodeHelpers.spec.bs]`

`LoadVideoContentTask` decides the pre-roll before the version is chosen, so it reads `hasVersionInProgress` (the free source-order signal) as well as `startingPoint`, but only `quickplay.video` sets that field. `ItemDetails.resumeSeriesNextUp` arrives without it, so an item whose own version sits at 0 while an alternate is partway through gets the intro first. Pre-existing — before #958 no path set it — and kept out of it deliberately. Play All, shuffle and every item a queue arrives at are no longer part of this: they start fresh at an exact 0 (`nodeHelpers.startFresh`, which also clears `hasVersionInProgress`), so no resume follows the intro. **Agreed fix shape (user call, 2026-09-19):** compute it once in `nodeHelpers.createQueueItem`, which receives the source node and so covers every caller that passes one (quick play, chapter, Series Resume, Play from details). Unit-gate it on the `createQueueItem` contract.

#### The playback-info report renders a BLANK row for the transcode reason `AudioCodecNotSupported`, which its own contract forbids. `[fid: playback-info-blank-transcode-reason]` `[captured 2026-09-20]`

The `dialogs` RTA spec asserts "no row is ever a placeholder for missing data" and fails on `row reason.AudioCodecNotSupported rendered an empty value`, so the report is emitting a row it has no value for rather than omitting it. Measured 2026-09-20 on the local test servers with `The Dark Knight` as the hero: **byte-identical on 10.11.11, 12.0.0 and 12.1.0**, so this is version-independent and NOT v12 fallout. It has never surfaced on the public demo, whose fixture does not produce that reason — which is why three RTA baselines missed it and why it appeared the first time the suite was pointed at a local server. Note the nearby decision that transcode reasons keep the RAW server code (sentences were rejected) — so the question here is whether a reason with no displayable value should render label-only or be dropped, NOT whether to prose it. **Reproduce:** `RTA_SERVER_URL=http://192.168.1.3:8102 RTA_SERVER_USER=jellyrock-rta RTA_SERVER_PASS=jellyrock-rta RTA_HERO_MOVIE="The Dark Knight" node scripts/rta-run.js tests/rta/specs/dialogs.spec.js -t "osd info button"`.

#### JellyRock's own audio-language setting has no "Original language" choice (PR follow-up to the 12.0 original-language fix). `[fid: audio-language-no-original-choice]` `[captured 2026-09-21]` `[project: playback-settings]`

`playbackAudioLanguagePreference` offers `webclient` / `roku` / `custom`, so a viewer can only get the original audio by setting it in the web client. Add an `original` option that `wantsOriginalAudio()` treats like the web client's sentinel, hidden on servers older than 12.0, where no item carries `OriginalLanguage`.

#### The TV guide's channel list is paged 25 at a time; larger later pages would shorten a big lineup's load — measure before changing. `[fid: tv-guide-channel-paging-25]` `[captured 2026-09-22]`

A 2,000-channel lineup takes 18 s to finish loading idle (Stick 4K, 2026-09-21), ~180 ms per page of which the transform is now the smaller part, and while the user scrolls each page costs 3.6–4.7 s, mostly per-request overhead (see the API pool followup under `### api`). Keep page 1 small for first paint; bigger later pages trade fewer round trips for a larger single handoff, so compare both on a 512 MB device.

#### Dropping or cutting a TV guide program block blocks the render thread `[fid: tv-guide-block-drop-blocks-render]` `[captured 2026-09-22]`

**Dropping or cutting a TV guide program block blocks the render thread**: a drop 108–256 ms on a 512 MB Roku Stick (typically ~150) and 45–137 ms on a Stick 4K; a cut back to the time window 50–235 ms and 33–83 ms (one `removeChildrenIndex` per channel row, measured 2026-09-21). Once `guidePrograms.CAP` blocks are held, scrolling costs one drop per 25 rows, and scrolling in time one cut per block per ~12 h; `reconcilePrograms` applies one trim per call, so they do not stack. Deferring them until the focus settles, or spreading a block's rows across turns, would move them out of the scroll — neither is measured yet.

#### A loading indicator for the TV guide's rows. `[fid: tv-guide-rows-loading-indicator]` `[captured 2026-09-22]` `[project: blocking-spinners]`

`TimeGrid` draws program cells itself and takes no custom cell component, so a spinner can only go (a) per row, in a custom `channelInfoComponentName` channel column, or (b) once for the guide, beside the channel column header, shown while `guidePrograms.spanState` reads `GuideSpanState.LOADING`. Try (b) first: one animation, and no takeover of the channel column's logo, name, focus and fallback-font rendering. Measure it on a 512 MB Stick while scrolling — an animating render thread is what slowed every Task crossing ([`threading.md`](architecture/threading.md#measured-findings)) — before considering (a).

#### Every focused TV guide program's details are fetched twice `[fid: tv-guide-program-details-fetched-twice]` `[captured 2026-09-22]` `[touches: components/liveTv/schedule.bs#loadProgramDetails]` `[ride-along]`

(its own PR, for its own changelog line). `Schedule.loadProgramDetails`'s callback calls `channel.ReplaceChild` before `m.fullyLoadedProgramIds[node.id] = true`, and replacing the focused cell re-enters `onProgramFocused()` synchronously — probe, 2026-09-21: `replaceStart`, then `focusIn`, then `replaceEnd` — which finds the program not yet loaded and fetches it again. Pre-existing on `main`. **Fix:** mark it loaded before the `ReplaceChild`, and check the probe's focus and replace lines show one fetch per focus.

#### The TV guide's other memory levers. `[fid: tv-guide-other-memory-levers]` `[captured 2026-09-22]`

The per-block time window bounds program memory, but the 512 MB Stick still reported `generalMemoryLevel` low at 150–170 MB while swapping blocks a week ahead (2026-09-21). (a) A program cell is a full `JellyfinBaseItem` (167 fields, ~10 KB each): a lean `ContentNode` with the fields the grid and details pane read before full details load could cut that by an unmeasured factor — measure the node cost first. (b) `m.global.device.memoryLevel` is already tracked: the guide could drop its unwanted blocks when it reads `low`, as a safety valve. (c) A very dense guide (many short programs) multiplies a block's size; a program-count budget in `guidePrograms.evictions` would bound that — speculative until a lineup shows it.

#### Dialog headings cut long titles mid-word (found with the details-text fit; pre-existing). `[fid: dialog-headings-cut-mid-word]` `[captured 2026-09-22]` `[project: dialog-standardization]` `[touches: components/dialogs/JRDialogPanel.xml]`

`JRDialogPanel`, the chrome every dialog shares, draws its title on one line truncated by character, so the description dialog cuts a long item name too ("…Stays at t…" for a 118-character episode title on the Ultra, 2026-09-22). With the details title now cut to one line, that dialog is where the full name should be readable. Candidate: let the heading wrap to two lines, and check every dialog in the family still lays out (the `JRDialogPanel.xml` ordering contract).

#### A "more info" view for the metadata the details screen has no room for (user idea, raised with the details-text fit). `[fid: details-more-info-view]` `[captured 2026-09-22]`

Tags (already kept as `item.tags` by `JellyfinDataTransformer` but shown nowhere), all studios, writers and producers, external ids. The info block is full at title + three rows, so this needs its own surface and a UX design pass.

#### The caption fetch/render split left `CaptionRenderer`'s delivery path with no unit test, and there is no seam to add one. `[fid: caption-renderer-delivery-untested]` `[captured 2026-09-23]` `[project: custom-subtitles]` `[touches: components/video/CaptionRenderer.bs,tests/source/unit/components/video/CaptionRenderer.spec.bs]`

`onCaptionDataReceived` — which starts the 100 ms timer, calls `applyFont()` and populates the cue list — cannot be driven from a spec: `m.fetchTask` is private and `isCurrentTaskEvent` compares node identity, so nothing can inject a delivery. Before the split the old spec could simply write `captionData` on the node. The two `url` specs in [`CaptionRenderer.spec.bs`](../tests/source/unit/components/video/CaptionRenderer.spec.bs) only cover the CLEAR path. That leaves the font decision untested, which is the one piece of this component that has already been shipped wrong once and reverted (`setFont()` reading the setting instead of the file on disk). **Fix shape:** extract `applyCaptionData(entries, fontAvailable)` as the declared `callFunc` and leave `onCaptionDataReceived` a thin event-unwrapping wrapper — the same pure-core / thin-shell split [`source/utils/tasks.bs`](../source/utils/tasks.bs) uses so Rooibos can reach the ledger arithmetic. Test-only interface declarations already have precedent here (8 exist, including this component's own `updateCaption`).

#### The Live TV restart's wiring has no automated test (deferred from the restart-loop fix). `[fid: live-tv-restart-wiring-untested]` `[captured 2026-09-24]`

`liveTv.bs` unit-tests the rule and the progress measure, but nothing checks that `PlayerHostView` passes `isLiveRestart = true` only from `restartLiveChannel()`, or that `VideoPlayerView.onPositionChanged` feeds `liveProgressOnPosition()` for a live item. A regression that restarts through `playCurrentQueueItem()` again resets the count on every restart and brings the endless loop back, and only a manual run would see it. An RTA spec needs a Live TV fixture the harness can start; today that is `hls-fixture.sh` outside the repo plus a tuner added to the test server by hand, so moving the fixture into the repo comes first.

#### `JRPlaceholder.onSizeChanged` crashed (`&hf3`, "Interface not a member" on `m.backdrop.setFields`) during a forced app exit (found with the Live TV stall fix, 2026-09-23; not investigated). `[fid: jr-placeholder-on-size-changed-crash]` `[captured 2026-09-24]`

Seen once on a Stick 4K when the RTA harness's hard relaunch exited the app (`EXIT_UNKNOWN`) mid-load. The same runs also hit `&hec` in `JRScrollingLabel.init()` / `LabelSmall.init()` reading `m.global.constants` at exit, which looks like the init/`m.global.constants` class `/crash-report` already tracks; the `&hf3` is a different code and may be its own class. Check the weekly crash CSVs for `JRPlaceholder.brs` before deciding whether it needs a fix.

#### Check `ItemDetails`, `PhotoDetails` and `settings` for the resume-focus trap. `[fid: resume-focus-trap-other-screens]` `[captured 2026-09-25]`

Each sets focus in `onScreenShown()` but does not override `restoreScreenFocus`, which `JRScreen.handleFocus` runs right after and which restores `lastFocus` again. Home (the overhang-icon regression) and `BaseGridView` (#1033) were the two confirmed cases; for each of these three, compare what `onScreenShown()` focuses with what `lastFocus` would restore, and override `restoreScreenFocus` only where they differ. See [navigation.md → Focus management](architecture/navigation.md#focus-management). `SearchResults` was on this list and is retired; its replacement `SearchScreen` records `lastFocus` wherever it moves focus (the keyboard when its overlay opens, Try again after a failed submit), so `handleFocus` restores the same node: this check, done for it in `61e70ebe`.

#### A library grid's filter list still gives up at 10 s on a slow server (found with #1043). `[fid: grid-filter-list-10s-timeout]` `[captured 2026-09-25]` `[touches: components/ItemGrid/BaseGridView.bs#loadFilters,source/api/apiPool.bs]`

`BaseGridView.loadFilters` asks `/Items/Filters` through `fetchAsync`, and on the slow 8,643-movie fixture (Jellyfin 10.11.11, `sqlite_stat1` dropped) it timed out at 10.0 s both times it was measured (2026-09-25, 512 MB Stick) — `filter load failed`, and the options' filter lists come back empty while the page itself (60 s, `timeouts.GRID_PAGE_MS`) loads. **Not a one-line `timeoutMs`:** it is a render-thread request, which has no waiting Task for the coordinator to watch, so a 60 s filters request would hold a pool slot for up to a minute after Back — the thing #1043's 60 s is only safe without ([api.md → A long request already on a slot](architecture/api.md#a-long-request-already-on-a-slot)). **Design (agreed 2026-09-25):** for a long render-thread request, have the coordinator watch its own result node's `abandoned` field, which `abandonApiPromises()` already sets at teardown (the auto-abandon plugin injects it into `BaseGridView.onDestroy`). The in-flight stop then uses the same caller-gone rule as the queued skip (`apiRequestCallerGone`: the Task stopped, or the request was abandoned), and because the result node is per request it avoids the shared-subscription problem a Task watch has. Then give `/Items/Filters` a `timeoutMs`. Check what the user sees on a failed filter load first.

#### Find which screens other than the library grid outgrow the 10 s request limit on a slow server (from #1043). `[fid: screens-outgrowing-10s-request-limit]` `[captured 2026-09-25]`

Measured over 10 s so far: a grid's first page (fixed in #1043), a quick play's whole-library read (17.2–35.0 s, measured 2026-09-29; fixed with #811 by `timeouts.QUICKPLAY_LIBRARY_MS`, which also covers the person and artist reads, not measured — no fixture has people — but the same whole-server query), `/Items/Filters` (followup above), live `PlaybackInfo` (followup under api), and every `PlaybackInfo` of some remote `.strm` items (10.4–12.0 s, measured 2026-10-12; pinned followup `strm-first-play-probe-outlasts-10s`). Drive each spinner screen against the slow 8,643-movie fixture and record which requests exceed `timeouts.HTTP_MS`. For each one that does, give it all three parts #1043 gave the grid page, or none: a limit sized from the measurement, staged "Still loading…" text before 10 s, and a stop on Back that frees its pool slot (ADR 0043). Don't raise `HTTP_MS` for the whole app: a server that never answers would take a minute to report on every screen. The staged text now comes from a screen wait (`screenWaits.begin`, ADR 0044), so a screen gets it by opening one rather than running its own timer.

#### A genre view's rows may still give up at 10 s on a slow server — unmeasured (from #1043). `[fid: genre-rows-10s-timeout-unmeasured]` `[captured 2026-09-25]`

`LoadItemsTask2` fetches each genre row's sample items through `apiPipeline` with the default limit, inside one run budget (`timeouts.PIPELINE_RUN_MS`), so #1043's longer limit for a grid page does not reach them. The slow 8,643-movie fixture cannot show it: its movies have no metadata, so it has no genres (checked 2026-09-25). **First** measure the sample fetches against a slow server whose library has genres. **If they exceed `timeouts.HTTP_MS`:** give them a `timeoutMs` and pass `apiPipelineBegin` a larger `budgetMs`; the one-watch-per-Task stop #1043 added stops all of them on Back ([api.md → A long request already on a slot](architecture/api.md#a-long-request-already-on-a-slot)).

#### Move the remaining content loads onto screen waits (`screenWaits.begin` / `finish`, [ADR 0044](adr/0044-spinner-by-kind-of-wait.md)). `[fid: content-loads-onto-screen-waits]` `[captured 2026-09-26]` `[project: blocking-spinners]` `[touches: components/ItemGrid/BaseGridView.bs#startSlowLoadText]` `[related: fid:spinner-stops-ending-others-waits]`

**Shipped in `29c9e7b9` (#1243):** `ItemDetails` (`screenWaits.begin` in `onItemIdChanged`) and the TV guide (a guide wait through `Schedule.hostScreen`) moved onto screen waits, covered by `screen-load-waits.spec.js`, and the silent refresh on return now ends only its own app wait.

**What remains is the library grid.** #1043 gave it its own stage timer (`BaseGridView.startSlowLoadText()`) and its own teardown stop (`m.ownsSpinner`), so delete both and open a named wait for the first page, so one rule shows the text and the screen's lifecycle ends it. Add a case for it to `screen-load-waits.spec.js`.

**Open question:** `ItemDetails` and the guide still use the default `timeouts.HTTP_MS`, so the `SERVER_SLOW_MS` stage can never show there. This entry asked for a longer request limit, and #1243 did not add one.

#### Build the remaining app waits and loading kinds (ADR 0044, ADR 0046), then gate them. `[fid: remaining-app-waits-and-loading-kinds]` `[captured 2026-09-27]` `[project: blocking-spinners]` `[touches: source/main.bs#initializeFallbackFont,source/main.bs#handleMenuAction,components/JRScene.bs#routerNavigate]` `[related: fid:spinner-stops-ending-others-waits]`

Playback start is built: a `PLAYBACK_START` app wait, one Promise per start (`appWaits`, `QueueManager.beginPlaybackStart`), kept by `AppWaitHost`, with a time limit that fails and logs one nobody ended; while it hides the screen it was pressed on it holds the remote focus, and Back cancels it. The sign-in steps are built too (PR #1238): a `SESSION` app wait opened at the press (`signInStep.press`) for a server connect, a user pick, a password or Quick Connect sign-in and a server switch; Back cancels it until `appWaits.commit`, and `loginRouter` drops the late answer. ADR 0053 replaces ADR 0044's "session change blocks input": Back cancels every network wait, and only local commits ignore it. The in-screen actions are built too (blocking-spinners phase C): details Refresh is an `ACTION` app wait (`ItemDetails.startRefresh`), the photo launches open a playback start that `PhotoDetails` takes, and an audio seek that loads a new stream is a `BUFFERING` screen wait on the player (`AudioPlayerView.beginSeekWait`).

Remaining, all still on the plain blocking `startLoadingSpinner()`, where extra presses reach the hidden screen and Back reaches it only by accident:

- The boot fallback font download (`main.bs` `initializeFallbackFont`): Back shows the exit confirmation, since there is no previous screen. After a sign-in, the committed `SESSION` wait covers it for now, so Back is ignored there.
- Sign-out, change user and change server (`main.bs` `handleMenuAction`): local commits, so a committed wait with no cancel.
- Then retire `clearSpinner` on `JRScene.routerNavigate`, which stays only for the cold-start boot spinner.

A render-thread `fetchAsync` wait may be bound to its promise so it ends on success, failure, timeout or abandon (check the pool's settle guarantee first). Once no call site uses bare `startLoadingSpinner()`, add a lint against it. Details open and the TV guide are `content-loads-onto-screen-waits`.

#### Spinner stops that end someone else's wait, found by the ADR 0044 survey (2026-09-25; read from code, the first two checked against it, none run on a device). `[fid: spinner-stops-ending-others-waits]` `[captured 2026-09-26]` `[project: blocking-spinners]` `[touches: components/ItemGrid/BaseGridView.bs#onGridLoadFailed,components/JRScene.bs#resolveDeepLink]`

Each goes away when its call site moves onto a named wait, so fix it then, not separately. (1) `BaseGridView.onGridLoadFailed()` calls `stopGridSpinner()` before it checks for the first page. It can no longer end a playback launch started from that grid, because a playback start is now an app wait the plain spinner's stop does not reach (ADR 0046; read from code, not run), but it still ends whatever plain spinner is up. (2) Closed by the TV guide's move to a screen wait: `stopGridSpinner()` right after `showTVGuide()` ended the guide's spinner (on a Stick 4K the guide's first load showed none, 2026-10-22), and it cannot reach a screen wait. (3) `JRScene.resolveDeepLink()` never writes `loadingText`, so a cast arriving right after login shows the fallback-font download text. (4) Closed by #1242: the connect now runs under a session app wait that this spinner stop does not end, and the scan no longer takes the focus back from it. (5) Not reproduced (probed 2026-10-22 on a Stick 4K): `isRemoteDisabled` read false on `UserSelect`, `LoginScene` and `SetServerScreen` at a cold start and after Change User, Sign Out and Change Server. Back gives no exit dialog there by design: it scans again on `SetServerScreen` and changes server on `UserSelect`.

#### Per-item `transformBaseItem` without a server version still crosses to the render thread per item outside the grid (from the grid page-cost fix). `[fid: transform-base-item-per-item-crossing]` `[captured 2026-09-25]` `[touches: components/home/LoadItemsTask.bs#loadItems]`

Without a version, `transformBaseItem` reads `m.global.server.version` itself — two rendezvous per item. Once `LoadItemsTask2` passed the version it had already read, building a grid page on the 512 MB Stick went from 1.5–3.3 s to 0.22–0.32 s while scrolling (measured 2026-09-25, [`threading.md`](architecture/threading.md#measured-findings)). The same loop shape remains in Home `LoadItemsTask` and `source/api/items.bs`. `SearchTask` was fixed in #1216: search settled in 1040 ms instead of 1239 ms on a Stick 4K and in 1140 ms instead of 1314 ms on a 512 MB Stick (50 per read, query "a", median of 5 cold runs, measured 2026-10-18). **Fix:** read the version once and pass it (or use `transformBaseItemArray` where no per-item fix-up follows), measured before and after. **Then gate it:** a BSC rule flagging `transformBaseItem` inside a loop with no version argument, the sites not yet converted on a pending list like `no-same-node-relaunch`'s `PENDING_MIGRATIONS`. This is the third instance of the class (`LoadScheduleTask` and `LoadChannelsTask` in the TV guide, #991, then the grid), so a gate beats review.

#### Refresh on a details screen makes an in-flight Task print `Rendezvous aborted` — which Task, and does it matter? (from #1047). `[fid: details-refresh-rendezvous-aborted]` `[captured 2026-09-26]`

`BRIGHTSCRIPT: ERROR: roSGNode.<lookup>: Rendezvous aborted` 3–13 ms after the press, measured 2026-09-25 on a Stick 4K against demo 12.1.0: 1 of 6 `main` trials (`apiPipeline.brs(187)`), 2 of 6 branch trials (`LogMixin.brs(113)`); no backtrace, the screen right every time. Likely the extras run STOPped by `refreshExtrasData` mid node read — unconfirmed. Identify the Task, then decide whether a STOP landing mid-rendezvous needs handling.

#### Reuse a live channel's open stream on retry and restart, as jellyfin-web does (deferred from the fix that closes a live stream that never played). `[fid: live-channel-reuse-open-stream]` `[captured 2026-09-26]`

JellyRock asks `PlaybackInfo` again with no `LiveStreamId` on every live retry (direct play failing over to transcode, `retryPlayback`) and every restart (`PlayerHostView.restartLiveChannel()`), so the server opens or joins the stream again; the close fix releases what each attempt leaves behind but still reopens it. jellyfin-web sends the current `LiveStreamId` back instead (`changeStream` in its playback manager), and the server's `MediaInfoHelper` then looks the open stream up (`GetLiveStream`) rather than opening another — the same on 10.7.7 and 12.1. What it would buy: no reopen per retry (cheap for an `M3U` source, whose probe the server keeps per channel — 0.002 s on 10.11, measured 2026-09-26 — but unmeasured for a tuner-backed source, which may take seconds to re-tune). **Measure before building:** a restart reuses a stream the server may already consider dead (the feed that ended is why the channel is restarting), so check what the server hands back for a reused id after its upstream ended, on 10.11 and 12.1. It does not replace the close: a give-up, or Back before the first frame, still needs its one release, and a never-started stream's stop cannot be that release on every server version ([`playback.md`](architecture/playback.md#reportplayback--server-side-reporting)).

#### Does a live Program ever play without its `LiveStreamId` on the playback reports? (found with the fix that closes a live stream that never played). `[fid: live-program-missing-livestreamid-reports]` `[captured 2026-09-26]`

`LoadVideoContentTask` treats `program` as live (it plays the program's channel and sets `transcodeParams`), but `VideoPlayerView.isLiveTvPlayback()` checks the queue item's type for `tvchannel` only, and that check is what adds `MediaSourceId` / `LiveStreamId` to every `start`, progress and stop report and gates the close by id (`endClosesLiveStream()`). If a Program can reach the player with type `program`, its live stream is never linked to the session, so neither its stop nor the close releases it. **The details screen does not:** `ItemDetails.onWatchChannelButtonPressed()` queues a Program as its channel (`TvChannel`), read from code 2026-09-26. Still to check: the guide's watch path (`BaseGridView.onTVGuideWatchChannel()` passes the guide's channel node, so likely a channel too) and a cast or deep link naming a Program id; if one queues a `program` item, widen the check and measure the server's consumer count before and after.

#### The Favorites tab shows nothing at all when the user has no favorites. `[fid: favorites-tab-empty-no-favorites]` `[captured 2026-09-26]` `[touches: components/home/FavoritesRows.bs]`

`FavoritesRows.onFavoritesLoaded` / `onFavoritePeopleLoaded` remove every row whose answered list is empty, so an account with no favorites gets a blank tab with no message — no row, no text, no hint how to add one. Since the Favorites failure fix a FAILED load shows a "Couldn't load" tile instead, so empty and failed no longer look alike; this is the remaining UX gap, a separate feature rather than part of that fix. Fix shape: an empty-state message when both loads answered and no row is left (compare the library grid's "No Items" state).

#### Measure what dead-source live opens do to the API pool (from ADR 0045). `[fid: dead-source-live-opens-api-pool]` `[captured 2026-09-26]`

A live `PlaybackInfo` now waits up to `timeouts.LIVE_OPEN_MS` (120 s) and keeps its pool slot after Back, because the pool never stops a POST and the answer must be heard to close the stream. Predicted from the code, not measured: a few opens of a source that never answers (the server gives up at ~100 s) or answers with no data (the full 120 s) inside two minutes leave every slot busy, so Home, the guide, details and the next channel's own open all wait for one. **Measure first:** on the 512 MB Stick, a temporary `M3U` tuner pointing at a stalled source, several opens each left with Back, then time a Home load against a baseline. If it stalls, cap how many live opens the pool runs at once so reads keep free slots (the next channel's open would then wait behind a stalled one, so weigh that too).

#### Quick play of a Collections library still lists up to 500 box sets and picks one on the device (`QuickPlayTask.doCollectionFolder`, `qp_collectionBoxsets`); playlists and Live TV now ask the server for one at random (`sortBy=Random&limit=1`, checked 2026-09-30 on 12.1.0: 2 playlists split 5/5 over 10 calls, 10 distinct of 393 channels). Give box sets the same request after checking it on a 10.x server (from #1076). `[fid: quick-play-collections-500-box-sets]` `[captured 2026-09-30]` `[touches: components/tasks/QuickPlayTask.bs#doCollectionFolder]` `[related: fid:quick-play-multiple-series-asks-each]`

#### Quick play of a folder holding several series still asks once per series (`QuickPlayTask.doMultipleSeries`, from `doFolder`), each with the default request limit and one after another, so a slow server or a folder of many series can outlast the playback start's own limit. The TV library stopped doing this in #1076: one request for the folder's watched episodes (`quickplayLibrary.watchedEpisodesQuery`) would replace the loop; check it against a genre and a studio folder first, which filter by id rather than by parent. `[fid: quick-play-multiple-series-asks-each]` `[captured 2026-09-30]` `[touches: components/tasks/QuickPlayTask.bs#doMultipleSeries]`

#### Retry a direct play that fails before its first frame as a transcode `[fid: direct-play-failure-retry-as-transcode]` `[captured 2026-10-01]`

(safety net, deferred from the TrueHD/DTS fix). `VideoPlayerView` already has the path, `retryPlayback(false, true)` when the stream has not reported play and `isTranscodeAvailable` is set, but that flag is only set for the `h264`/`hevc` level override in `LoadVideoContentTask` and for live streams (`applyLiveDirectPlayFallback`). So an ordinary direct play the profile over-claims goes straight to the error dialog: on 2026-10-01 a DTS-HD MA + `DTS:X` 7.1 track on a Roku Ultra `4850X` failed with `-3` with `isTranscodeAvailable = false`. Arming it for every direct play would recover any hardware that says yes and then fails; it would not catch a hang, which is how TrueHD failed. It changes error behavior app-wide, so it needs its own device check.

#### Washed-out player controls after scrubbing a Dolby Vision title `[fid: dolby-vision-washed-out-after-scrub]` `[captured 2026-10-01]`

(seen 2026-10-01 on a Roku Ultra `4850X`, on a movie transcoded for Dolby Vision): after a fast-forward and two spinners, the control buttons and text draw much lighter than before the seek. The player code sets no OSD opacity or color after init, so the likely cause is how Roku or the TV composites UI over HDR or Dolby Vision video after the stream re-buffers, which the app may not be able to change. **Next step:** scrub an HDR or Dolby Vision title in another app (official Jellyfin, Netflix) and open its controls; if it washes out there too, document it as a platform limitation, and if only JellyRock does it, dig.

#### AV1 and VP9 are not transcode video targets, so converting such a file's audio re-encodes its video too. `[fid: av1-not-transcode-target]` `[captured 2026-10-01]` `[waits-on: after:2027-02-28]`

`getTranscodingProfiles` offers one HLS video profile, `ts`, and lists the video codecs `CanDecodeVideo` accepts in `ts`. AV1 is not among them, and Jellyfin carries AV1 in HLS only in `fMP4` segments, which Roku plays with no audio (decision `hls-transcodes-ts-only`). VP9 answered false in `ts` and in `mp4`, and true only in `mkv` (measured 2026-11-04 on a Streaming Stick 4K and a Roku Ultra `4850X`). So when the server must convert an AV1 or VP9 file's audio, it re-encodes the video too. Measured 2026-10-01: switching a 4K AV1 Dolby Vision movie to its DTS 7.1 track reloads as a full 4K re-encode, 19 s to the first segment on the home server, then about 4.1 s per 6 s segment.

Ruled out 2026-11-04: a progressive `mkv` transcode profile (`Protocol: http`) to copy the video. It is one continuous stream with no segments, so a seek would restart the transcode, and seeking has to keep working. Offered to every play, a second profile would also win plays on audio fit, which is the cause `hls-transcodes-ts-only` fixed. **Next step:** re-check only if Roku's media spec gains muxed CMAF, or Jellyfin serves `fMP4` HLS with audio in a separate track. Either would open AV1; VP9 also needs Roku to decode it in `mp4`.

#### `activeRoutedView`'s observer fires many times per navigation although the field does not always notify, and nobody knows why. `[fid: active-routed-view-observer-refires]` `[captured 2026-10-09]` `[touches: docs/architecture/navigation.md]`

`JRScene.onActiveRoutedViewChanged()` ran 23 to 46 times for one navigation (measured 2026-10-07 on a Streaming Stick 4K, while building PR #1137). The field is declared `addField("activeRoutedView", "node", false)` in `source/utils/globals.bs`, so a write of the same node should not notify, and only `JRScreen.onViewOpen()`, `JRScreen.onViewResume()` and `JRScene.resetRouter()` write it. PR #1137 made the handler return early when the node has not changed, so nothing breaks, but the cause is unknown and may mean something else fires too often too.

**Fix shape:** probe on device which writes or events reach the observer (log `m.global.activeRoutedView` and the caller per fire), then record the cause in `docs/architecture/navigation.md` beside the measured count, and fix it if it is a real excess.

#### A server-allowed live channel in a non-manifest container (mp4, mkv, ism) still buffers when the TV cannot reach its URL `[fid: live-non-manifest-unreachable-url-buffers]` `[captured 2026-10-12]` `[touches: components/ItemGrid/LoadVideoContentTask.bs]`

The device check before an upstream direct play (`LoadVideoContentTask.upstreamManifestAnswers()`) runs only for HLS and DASH manifests: `getUpstreamManifestBlocker()` returns `NOT_MANIFEST` for anything else and the server's answer stands. The device profile still allows direct play of `mp4`, `mkv` and `ism` (`supportedContainers` in `GetDirectPlayProfiles`), so a live channel in one of those containers over HTTP that the TV cannot reach is still handed to the Video node, which buffers instead of failing, and the transcode retry does not run in time. MPEG-TS is unaffected: it is left out of the direct-play profiles, so the server always remuxes it.

This is the non-manifest half of the closed followup `live-channel-buffers-forever-unreachable-url`, found in review of the manifest direct-play fix (decision `manifest-upstream-direct-play`). Not done there because it needs a different probe: a GET of an endless progressive stream never completes, so the check would need a ranged or HEAD request, or to read only the first bytes. Closes when an unreachable server-allowed non-manifest live URL falls back to the server's stream, measured on a device.

#### A mixed queue leaves a stopped `AudioPlayerView` under the player `[fid: mixed-queue-stopped-audio-view]` `[captured 2026-10-12]` `[touches: components/music/AudioPlayerView.bs#advanceToNextItem,components/music/AudioPlayerView.bs#previousClicked,components/music/AudioPlayerView.bs#nextClicked]`

In a mixed audio and video queue, the non-audio branches of `AudioPlayerView` (`advanceToNextItem`, `previousClicked`, `nextClicked`) stop the audio and call `playQueue`, which plain-navigates to the play route. A covered view is suspended, not closed (the route comment in `JRScene.initRouter`), so `/audio` stays under the player; `PlayerHostView.exitPlayback` (`sgrouter.goBack()`) then resumes a stopped `AudioPlayerView`, which has no `onScreenShown`. It broke in #677: before it, `previousClicked` and `nextClicked` called `sceneManager.callFunc("clearPreviousScene")` before `playQueue`. Found by the batch 9 comment pass.

Recommended fix (`close`): one `AudioPlayerView` helper for the three branches that stops, moves the queue, `goBack()`s to close `/audio`, then calls `playQueue` once that navigation settles, with an RTA spec driving a mixed queue on a device first (it must fail before the fix). Alternatives: `scene` (`JRScene.onPlaybackLaunchRequested` goes back first when the active view is `AudioPlayerView` and the target is a play route); `exit` (an `onScreenShown` that leaves when resumed with nothing playing; hides the symptom, with a flash).

Not checked: what the screen actually shows on a device; whether `PlayerHostView` can play an audio item that comes after the video in the queue; how often users build mixed playlists.

Not built now: it needs a new RTA spec and a device run, outside the comment pass.

#### The app cannot select among audio tracks muxed into one HLS variant: Roku lists none of them `[fid: muxed-hls-audio-tracks-unselectable]` `[captured 2026-10-13]` `[waits-on: after:2027-02-28]`

On an HLS stream that carries several audio tracks in one variant, Roku lists none of them (`availableAudioTracks` empty, `currentAudioTrack` ""), so the app cannot play the viewer's pick. `getRokuAudioTrackPosition()` then falls back to index + 1 and writes a track id that does not exist. Playback Info now says "Playing track: Unknown" for this case (commit `25697e39`), but the audio menu still offers every track and choosing one changes nothing audible.

Evidence (2026-10-12, Stick 4K, 12.1): the muxed fixture `vod2a` gave an empty track list for 20 s, with and without a pick; the same clip with two `#EXT-X-MEDIA` renditions (`vod2r`) listed both, and French played when picked (`currentAudioTrack` "2"). A direct-played MKV with two audio tracks lists them.

Options weighed: reload through the server's stream when Roku lists no tracks and the pick differs from what plays (the pick then plays, but the list is known only after playback starts, so it restarts the play and loads the server); leave it as a known limitation.

Not checked: which track is audible on the muxed stream; how common muxed multi-audio HLS is in real `.strm` or Live TV provider sources (no user report); Live TV TS channels.

Not done now: no real source is known to use this layout. Act when a user report or a real source shows it.

#### An external bitmap subtitle track may take the custom caption path and draw nothing `[fid: external-bitmap-subtitle-custom-path]` `[captured 2026-10-13]` `[prompt: /snag An external bitmap subtitle track may take the custom caption path and draw nothing (VideoPlayerView keys custom subtitles on IsExternal alone)]` `[project: custom-subtitles]` `[touches: components/video/VideoPlayerView.bs#shouldUseCustomSubtitlesForCurrentSelection]`

`VideoPlayerView`'s custom-subtitle decision returns `selectedSubtitle.IsExternal` and never checks the codec, so an external `.sub` or `.sup` track could be sent to the text renderer. Related but separate: `custom-subtitles-depend-on-vtt-first`. Read in the code 2026-10-13, not reproduced: whether Jellyfin marks such a track external needs a device and a library with one. A `/snag` candidate.

#### `ExtrasRowList.onDestroy` keeps `m.top.content`, so its cells may keep a retain cycle `[fid: extras-rowlist-keeps-content-on-destroy]` `[captured 2026-10-13]` `[prompt: /snag ExtrasRowList.onDestroy does not drop m.top.content, so its BrowseRowItem cells may keep the retain cycle ADR 0029 breaks elsewhere]` `[touches: components/extras/ExtrasRowList.bs#onDestroy]` `[ride-along]`

`ExtrasRowList.onDestroy` clears its task, slot and result state but never sets `m.top.content = invalid`, unlike `BaseGridView` and `SearchScreen`. Its `BrowseRowItem` cells may then keep the cycle ADR 0029 breaks. Tech-debt `observe-without-on-destroy-jrscreen-only` notes the gap but proposes no fix. The `leaks.spec.js` census on a device would settle it. A `/snag` candidate.

#### Remove the unused `transcodeReasons` field from `VideoPlayerView` `[fid: videoplayer-transcodereasons-unused]` `[captured 2026-10-13]` `[touches: components/video/VideoPlayerView.xml, components/video/VideoPlayerView.bs#init, docs/architecture/playback.md]` `[ride-along]`

`VideoPlayerView.xml` declares `transcodeReasons`, and `init()` sets it to `[]`; nothing reads it (`LoadVideoContentTask` uses its own `transcodeReasons` on an AA). `docs/architecture/playback.md` already says so. Remove the field and the line, and update that doc. Checked 2026-10-13.

#### The `livetv` placeholder is built from the outlined `liveTV.svg`, against fill Rule 4 `[fid: livetv-placeholder-outlined-source]` `[captured 2026-10-13]`

`resources/placeholders/placeholders.json` builds the `livetv` placeholder from `liveTV.svg`, the outlined (fill 0) icon source, while every other placeholder uses a filled source, as fill Rule 4 in `resources/icons/README.md` asks. The README now records it as the one exception (docs-voice Charter review, 2026-10-13); nothing recorded whether it was chosen. Close it by fetching a filled variant (`npm run icons:add -- live_tv --as liveTV_filled --filled`), pointing the `livetv` entry at it and running `npm run icons:build`, then checking the placeholder on a device; or record why it stays outlined and keep the exception in the README.

#### The scene toast is one line capped at 800 pixels, so a long message is cut off, in English already and in every longer translation `[fid: toast-one-line-clips-long-messages]` `[captured 2026-10-13]`

The scene toast is one line: `Toast.bs` sizes it to its text but clamps it at `TOAST_MAX_WIDTH` (800 pixels), which leaves about 696 pixels for text once the padding and icon are taken out. A longer message is cut off, and by length that already happens in English: `MessageContentOnUnknownServer` ("This content is on a Jellyfin server you haven't added to this device.", shown by `replayRoute.bs` through `displayToast`) and `MessageSubtitleDownloadFailed` (about 130 characters) are both far past it (estimated from the 654 pixels measured for a 39-character string; not measured themselves). A translation runs longer than English, so every toast in a long language is exposed. Measured 2026-10-13 on a Roku Ultra (Roku OS 15.3.4) with the scene's `testToast` field: the longest quick play string, "Couldn't load the slideshow. Try again.", lays out at 654 pixels; a German-length version of it lays out at the 800 pixels cap. The one-line shape dates from `eab29b03f` ("restyle Toast with icon, auto-width, and action safe anchoring").

Options, raised while building the quick play failure toasts (decision `quick-play-nothing-toast`): `wrap` lets the toast grow to two or three lines past the cap (layout work in `Toast.bs`, a device check over the player and the grids); `shorten` rewrites the long English messages to fit one line (small, but translations can still overflow); or both. Recommended: decide `wrap` vs `shorten` first, then fix it in its own change.

Not checked: the two English messages' widths on screen (estimated from length only); whether the clipped text ends in an ellipsis or is cut mid-word (Roku `Label` truncation was not looked at on screen); which other toasts overflow in English beyond the two named.

#### No toast is spoken by the screen reader: Toast never narrates and never takes focus `[fid: toast-not-spoken-screen-reader]` `[captured 2026-10-13]` `[touches: components/ui/toast/Toast.bs#onShouldShow]`

Found 2026-10-13 while adding the search failure announcement (`feat/search-failure-state`, #1199). Nothing in `Toast.bs` calls `roAudioGuide`, and a toast never takes focus, so every `displayToast` message reaches a screen-reader user as nothing: quick play's "Couldn't load that. Try again.", the grid's "couldn't load more", Search's "Some results couldn't load." and the rest of the 33 call sites.

**Root cause:** for a group the app draws, the screen reader speaks only the focused element; a dialog's title and message were never spoken until the app spoke them itself (measured 2026-08-01, recorded in `source/utils/dialogNarration.bs`). `Toast` is a group that never holds focus. Roku's text-to-speech table (`rokudev/dev-doc`, `text-to-speech.md`) says a Label "speaks `text` field", but the dialog measurement shows an unfocused label is not spoken. Narration was never there: the toast arrived in `46150743` and was restyled in `eab29b03`.

**Options:**

- `speak` (recommended): `Toast.onShouldShow` queues the message with `narrateStatus`, the helper Search's announcement and the grid's "Loading more" use. One file, about two lines; checked by ear. Covers all 33 call sites and every new one. A toast that follows a focus move is spoken after that move's speech; a caller that also speaks its own message would be heard twice (none does today: Search's announcement leaves its partial toast out for this reason).
- `per-caller`: each important caller speaks its own message beside `displayToast`. 33 sites, and each new toast is another chance to forget; it drifts.

**Not checked:** that a toast is silent when heard on a device; whether speech from inside `Toast` would be cut off by the platform's own focus speech when a toast and a focus move happen together.

#### Home's texture window has five unmeasured tails: edge churn, a buffer-row cell with no texture, scroll-direction bias, loads per unique item, and pop-in on Home `[fid: home-texture-window-tails]` `[captured 2026-10-13]`

The `task-thread-budget` project closed on 2026-10-13 with these left open. Two of them are its unmet success criteria. The rest are phase C's leftovers from the windowing audit (#919), which found no defect but measured only the window's geometry:

- Churn at the window's edge: `reloads`, `wipesReload`, `bindsRedundant` while scrolling across the boundary.
- The one cell of 8 with no texture on a buffer row (suspected cause: an item with no artwork, never checked).
- Whether the window should load further ahead in the scroll direction (weakened by the `focusXOffset` peek).
- Loads ÷ unique items traversed reaching 1.0 on Home. `ExtrasRowList` reads 1.05 after #840; never measured on Home.
- Pop-in near zero on Home. Measurable since #843 (`popIns`, read with `loadMsMax`), never shown on Home.

Why not now: each needs a pre-registered device campaign on the cell sweeps (`RTA_BENCH=1`). Closes when each is measured, and fixed where it shows a defect, on `JRRowItem` and `source/utils/textureManager.bs`.

#### Home binds about 16 more cells on some launches than others over an identical workload `[fid: home-binds-variance]` `[captured 2026-10-13]`

Over an identical, settled Home workload, `binds` still spans about 16 cells from launch to launch (224 to 240 in one 2026-09-14 run where every census field was identical). A 2026-08-22 campaign of 40 launches pinned the itinerary, the items, the unloads and the row structure, so the harness is not the cause: the variance comes from the app. It was parked inside `task-thread-budget` and carried here when that project closed on 2026-10-13.

Why not now: it needs a device campaign tracing which cells `HomeRows` / `JRRowItem` bind beyond the visible set. Closes when the extra binds are explained, and removed if they turn out redundant.

#### Search rows stop at 50 items: load more as the viewer scrolls a row, so rows can reach 100 or more without building every item up front `[fid: search-row-paging]` `[captured 2026-10-18]` `[touches: components/search/SearchRow.bs]`

Search reads each library type on its own (`searchOutcome.LIBRARY_TYPES`, #1216), so no type crowds another out, but each read stops at `SEARCH_READ_LIMIT` = 50, and so does each row. Raising it to 100 was built and measured on 2026-10-18 (median of 5 cold runs, `npm run measure -- --measurement screen-load --nav search --variant query`, per-type reads at 50 against 100): a Stick 4K on a 12.1 server went from 1561 to 2280 ms for "a" and from 1207 to 1726 ms for "the"; a 512 MB Streaming Stick on a 10.11 server went from 1396 to 1969 ms and from 1205 to 1601 ms. Timers in a throwaway build: 864 items for "a" on the Stick 4K at 100, about 2 ms each to build; on the 512 MB Stick the search ended when its two 100-item reads (episodes, people) were parsed and handed over. Each request also has a fixed device cost of about 20 ms, tracked in `api-pool-render-thread-crossings`.

A row shows only a few tiles at once, so building 100 per type up front pays for items the viewer may never scroll to. **Fix:** keep the first read per type small, and have `SearchRow` load the next page when focus nears the end of a row, up to 100 or more, keeping focus and scroll position still while items are appended. Needs RTA specs for the scroll and focus behavior. Not done in #1216 because it is new row machinery and that PR fixes the crowding. Closes when a search row can reach 100 items and a broad search settles no slower than at 50 per read, measured on a Stick 4K and a 512 MB Stick. Related: `lean-tile-node-cost` lowers the per-item cost itself.

#### Search: suggest completions of the word being typed, above the keyboard `[fid: search-word-completions]` `[captured 2026-10-18]`

Raised in manual testing of #1217 (2026-10-18). Like a phone's autocomplete, offer completions of the partial word, built from the library's own titles: typing "shre" offers "shrek". They would sit in the gap between the search bar and the keyboard (the bar ends at y=114, the keyboard's top row starts at y=186) and be reached with Up from the keyboard's top row. This is separate from the suggestion column, which lists whole items.

Needs its own design: where the words come from (the /Search/Hints names already fetched, or a dedicated query), how many fit, and how Up from the top row fits today's overlay focus loop (decision `search-overlay-horizontal-loop`). Not done in #1217: it is a new feature with its own layout and focus rules.

#### Upstream watch: sgRouter history-depth / `canGoBack()` API `[fid: sgrouter-can-go-back]` `[captured 2026-10-20]` `[waits-on: after:2027-02-28]`

Watching upstream: @rokucommunity/sgrouter releases for a public history-depth or `canGoBack()` method (none in 0.1.4; pinned)

Last upstream version seen: 0.1.4 (checked 2026-11-29). Moved here from the retired `docs/signals-backlog.md`, where this was the `sgrouter-can-go-back` row.

Where JellyRock stands: `sgrouter.goBack()` returns a bare `false` for THREE different reasons (a navigation is in flight, the history is at its root, or the previous entry's `nodeId` resolves to no view), and `JRScene`'s back arbiter must tell them apart to decide between swallowing the key and raising the Exit dialog. It infers: `isRouterNavigating()` reads `routerState.type` directly for the first, and treats what remains as "at root". A public `canGoBack()` / history-depth API would let it ask instead of infer (`m.__router_historyStack` is private, and the vendored copy is regenerated by ropm, so we did not patch it, on purpose). **Narrowed by [ADR 0029](adr/0029-destroy-routed-screens-on-pop.md) (2026-08-15):** the stale-`nodeId` case this row was originally filed against is created only by the `keepAlive` resume branch that reassigns `view.id` (`Router.brs` `addViewToStack`), and no route sets `keepAlive` any more, so that branch is unreachable and the router's `previousNodeIds` fallback is dead code in our configuration. No other path producing an unresolvable history entry was found. The inference therefore looks sound rather than merely lucky, which makes the remaining value of `canGoBack()` clarity rather than correctness. Close this entry if nothing exercises the third case

When it moves: if an official history-depth / `canGoBack()` API lands, bump the pin and gate the `JRScene` Exit confirmation on it to close the stale `nodeId` edge cleanly (replaces the navigation-in-progress mirror). Consider contributing the API upstream as a PR

#### When audiobooks are supported, the audio player must honor a resume position `[fid: audiobook-resume-in-audio-player]` `[captured 2026-10-20]` `[touches: components/music/AudioPlayerView.bs, source/constants/itemTypeOrder.bs#NO_RESUME]`

When audiobooks are supported, the audio player must honor a resume position, and an `AudioBook` details screen must offer Resume again. Neither is true today: `AudioBook` is in `itemTypeOrder.NO_RESUME` until the audio player can start where the book was left.

Why it waits: Jellyfin saves no position for an `Audio` item. `BaseItem.SupportsPositionTicksResume` is false and `Audio` does not override it, so `UserDataManager.UpdatePlayState` forces the saved position to 0 for every song, however long (read at v10.10.0 and v12.2). `AudioBook` overrides it to true, with the server's `MinAudiobookResume` and `MaxAudiobookResume` settings. JellyRock does not support audiobooks yet. An audiobook can still reach its details screen as an edge case: the Home Favorites row drops only `Book` (`LoadItemsTask`), so an audiobook marked as a favorite in another client shows there. Its Resume would have opened the audio player at the start, which is why the button is hidden for now.

What closes it, as part of audiobook support:

- `AudioPlayerView` reads the queue item's `startingPoint` (today nothing there reads it) and starts there, as the video loader sets `content.PlayStart`. Measure seeking on a transcoded audio stream first: the audio transcode is progressive HTTP, not HLS, and the server can also start a transcode at `StartTimeTicks`, so the two must not add up.
- Remove `AudioBook` from `itemTypeOrder.NO_RESUME`. Check on a real audiobook that Resume shows and goes through `launchQueueItemToPlay`, which routes audio to the audio player (decision `play-kind-single-table`).
- Decide whether a tap on a part-played audiobook tile resumes, as `quickplay.video` does for video (`quickplay.audio` sets no start).

#### Rotate through several backdrops for a focused My Media tile (the shuffle part of #1134) `[fid: library-tile-backdrop-rotation]` `[captured 2026-10-21]`

Issue #1134 asks for backdrops that change over time. `feat/library-backdrops` gives each My Media tile one backdrop from an item inside the library: `libraryBackdrop.query` asks for `Limit: 1`, and `HomeRows` caches that one URL per library for Home's lifetime. The Jellyfin web client takes up to 20 (`src/scripts/autoBackdrops.js`, `SortBy=IsFavoriteOrLiked,Random`) and rotates them. Not done now: rotating needs a timer on Home with a lifecycle to get right (pause off Home, stop on teardown), and a UX call on how often to change. Closes when a focused My Media tile cycles through several backdrops, or when we decide not to rotate.

#### The Roku FLAC seek defect behind #662 is unreported, so its workaround has no exit `[fid: roku-flac-seek-defect-unreported]` `[captured 2026-10-21]`

Roku can't finish a FLAC it starts at a non-zero position (a `seek` or a `PlayStart`) when the file's last frame is shorter than its frame size: it stalls in `playing` a moment before the end, or ends at once with "malformed data" (#662, [ADR 0052](../docs/adr/0052-flac-seek-server-stream.md)). JellyRock works around it by loading a FLAC stream the server starts at the seek target (`audioSeek.startAction()`, `AudioPlayerView.startAudioAt()`), with the `AudioPlayer` end guard as backstop. Nobody has told Roku, so no fix is tracked.

Close it by reporting the defect to Roku (developer forum or partner channel) with the minimal reproduction: the same FLAC with and without its short last frame, seeking to 50% on Roku OS 15.3.4, where only the first freezes. Link the report here. When a Roku OS release fixes it, measure again and, if native FLAC seeks then finish, remove the server-stream path and decide whether the end guard stays.

Why not now: it needs an account and a public post, which are the operator's to make.

Checked again on Roku OS 16.0.4 (Streaming Stick 4K, 2026-12-05), with `audioSeek.startAction()` forced to the native seek for every FLAC in a working tree only: the mid-track seek case in `audio-seek.spec.js` finished 6 of 6 on a test-fixture FLAC that ends on a short frame, and 5 of 5 on the demo's `Jellyfin` FLAC, which froze 13 of 13 on Roku OS 15.3.4. So the stall did not reproduce on 16.0.4. A stall rate of 50% or more would show 0 of 5 less than 5% of the time, but a rare stall is not ruled out. The Roku Stick and the Ultra were not measured.

#### A server switch confirmed over a player can't be canceled with Back `[fid: server-switch-over-player-not-cancellable]` `[captured 2026-10-22]` `[project: blocking-spinners]`

A cast naming another saved server can show the "Switch server?" prompt while a video plays: the `roInputEvent` branch in `main.bs` calls `onRuntimeDeepLink`, which reaches `promptServerSwitch` with no check of the active view (the remote-control socket's Play command takes the same path). On Switch, `performServerSwitch` opens the `SESSION` wait with the player as `launchedFrom`, and `AppWaitHost.begin` never hides a playback screen (the exception channel switches need). So the wait holds no keys: Back goes to the player while the switch goes on, and ADR 0053's "Back cancels a server switch" does not hold there. `main` behaved the same before PR #1238, so this is not a regression; found reading the code in that PR's review, not run on a device.

Before choosing a fix, measure on a device whether `opacity = 0` hides the video plane, and whether the player takes the focus back on its own events (the next episode starting, "still watching") during the probe (`ServerReachableTask`, up to 8 s). Options weighed in the review: hide the player for `SESSION` waits (keys held, Back returns to the playing video), or close the player first (loses the viewer's place when the server is unreachable). Closes when Back cancels a switch confirmed over a player, with an RTA case.

#### A server re-scan ending on a visible `SetServerScreen` takes the focus from where the viewer moved it `[fid: server-rescan-steals-visible-focus]` `[captured 2026-10-22]` `[touches: components/config/SetServerScreen.bs#onScanForServersComplete]`

A server re-scan that ends while `SetServerScreen` is on screen moves the focus to the picker (or to the URL box when no server answered), from wherever the viewer moved it meanwhile. Back on the picker, then OK, puts the focus on Submit; when the scan ends the focus jumps back to the picker, so the next OK picks a row instead of submitting. With no servers, Up then Down lands on Submit and the scan's end moves the focus to the URL box, where OK opens the keyboard. `SetServerScreen.onScanForServersComplete` assumes it owns the focus whenever the screen does. #1242 fixed only the hidden-screen case (a connect's wait holding the focus). Read from code on 2026-10-22, not run on a device.

**Not fixed now:** the server select screen is due to be redone, so this belongs in that redesign. **Fix shape:** a scan moves the focus only when it is still where the scan started (the screen itself on first load, or the node Back or Up was pressed on), and the URL box outline follows wherever the focus actually goes.

#### The OSD gear offers no quality rows for Live TV until a channel reload is shown to release its stream once `[fid: live-tv-gear-quality-rows]` `[captured 2026-10-23]` `[project: playback-settings]` `[touches: source/utils/playbackSettingsMenu.bs#rows]`

The playback-settings gear on the OSD has no rows for a Live TV channel, so `setButtonStates()` drops it there (`playbackSettingsMenu.rows()` returns nothing for a `TvChannel`). A quality pick reloads the stream through `VideoPlayerView.reloadAtCurrentPosition()`, and on a channel that reload opens a new live stream. Nobody has checked that this path keeps exactly one release per stream (`releaseVideoLoad()`, `source/utils/liveStreamHandoff.bs`): a second release can end another viewer's shared stream, and a missing one leaves a tuner open. An audio-track change on a transcoded channel already takes the same path, so start there.

Closes when a device run shows a mid-playback reload of a channel releases the old stream exactly once (the server's open live streams before and after), and the gear's quality rows then show for a `TvChannel` with an RTA case. Deferred from the PR that added the gear (branch `feat/osd-settings-menu`), because the check needs a Live TV fixture and its own design pass.

#### `handleTransport`'s `playpause` still writes `control = "play"` to a node that is buffering `[fid: playpause-plays-buffering-node]` `[captured 2026-10-24]` `[touches: components/video/VideoPlayerView.bs#handleTransport]`

`VideoPlayerView.handleTransport` routes `play` and `resume` through `voiceTransport.playControl()` since commit `4f9c48cd`, which writes nothing to a buffering node. Its `playpause` branch was left as it was: any state that is not playing or paused still gets `control = "play"`. A device probe (Streaming Stick 4K, Roku OS 15.3.4, 2026-10-23) showed that a `control = "play"` written while a seek buffers leaves the node at `buffering` for good, so a remote or voice play/pause pressed during a seek's buffering likely wedges playback the same way. Not checked on a device.

Not done in that fix: it changes voice and remote behavior outside SyncPlay, and needs its own device probe. Closes with: `playpause` decides its control through `playControl()` (or a sibling helper with a spec), and a device probe sends `playpause` during a seek's buffering and sees the node reach `playing`.

#### The vendored socket client drops a message the server sends in fragments `[fid: websocket-fragmented-message-dropped]` `[captured 2026-10-24]` `[touches: components/websocket/web_socket_client/WebSocketClient.brs#_decode_frame, tests/source/unit/remotecontrol/WebSocketClient.spec.bs]` `[ride-along]`

A message the server splits into several frames is never posted. The last frame of a fragmented message is a continuation frame (opcode 0); `WebSocketClient._decode_frame` hands it to `_handle_frame` with that opcode after appending the earlier fragments, and `_handle_frame` acts only on close, ping, text and binary, so the reassembled message is dropped. Found on 2026-10-24 while writing `tests/source/unit/remotecontrol/WebSocketClient.spec.bs` (commit `4b725d92`): a fragmented-message case failed on the code before and after that commit, and was left out. Jellyfin sends each session message as one frame, so nothing hits it today.

Not done there: it changes how every inbound message is handed over and needs its own spec. Closes with: `_decode_frame` passes the first fragment's opcode for a final continuation frame, a spec case delivers a three-fragment text message intact, and the existing cases still pass.

#### Audit every size and drawn position outside the overhang against the 3 pixel grid `[fid: app-wide-3px-grid-audit]` `[captured 2026-10-25]`

The operator's rule (2026-10-25): every size and every drawn position is a multiple of 3, the position counted as the sum of the translations above it, because the app lays out at 1080p (`ui_resolutions=fhd`) and a 720p device scales by two thirds. The overhang now meets it, gated by `JROverhangLayout.spec.bs` and measured on device with `tests/rta/lib/ink.js`; the dialogs already round onto it (`snapToGrid` in `source/utils/pixelGrid.bs`). The overhang's glyphs and every `IconButton` icon are on it too (63 pixel canvases in a 63 pixel load box). Icons still off it: the canvases at 16, 24, 35, 36 and 48 pixels, and the 96 pixel `hd`, `speed` and `versions`, whose HD copies are 64. One case to check first: a `TextButton` box's height is the font size × 0.7 plus twice its padding, which need not be a multiple of 3 (`shouldSnapToGrid` covers widths only), and the clock in the video player keeps its 64 pixel label boxes.

Not done now: it touches every screen, so it needs its own captures at 720p. What closes it: a pass over each screen's static layout (constants, XML translations and sizes, computed boxes) and every icon canvas against the grid, fixing or recording each exception in `docs/architecture/design-system.md`, with 720p captures on the low-end Stick before and after.

#### Browse while music plays: bring the overhang cluster back to playback screens `[fid: browse-while-music-plays]` `[captured 2026-10-26]`

The overhang cluster is hidden on playback screens (`JRScene.registerOverhangData`, `appWaits.isPlaybackScreen`) because the app has no now-playing control. Leaving the audio player through search or Settings left the music playing with no screen to stop it from: measured on a Stick 4K (Roku OS 15.3.4, 2026-10-25), a theme reload from Settings opened over the audio player landed on Home with the song still playing.

What closes it: a now-playing control outside the player that returns to it; a rule for starting other media while a player is suspended under another screen (untested: two `AudioPlayerView`s observing the shared `m.global.audioPlayer`); then the cluster on playback screens again. Not now: it needs its own design.

#### `UserSelect` applies 'splash disabled' before the branding answer arrives `[fid: splashscreen-flag-reads-false-unset]` `[captured 2026-10-29]` `[touches: components/data/jellyfin/JellyfinServer.xml]`

`JellyfinServer.isSplashscreenEnabled` (`components/data/jellyfin/JellyfinServer.xml`) is commented "invalid = not loaded yet", but it is `type="boolean"` with no value, so an unset field reads `false`. `UserSelect.loadSplashscreen()` therefore always takes its `isValid()` "already cached" branch and applies "splash disabled" (clearing the backdrop) before the branding fetch delivers the real value. Found while fixing the screenshot capture, whose `settleBackdrop()` reads the server's `/Branding/Configuration` for this reason; the app log shows `Splashscreen disabled - using default background` before every `Branding config cached successfully`.

Not checked: whether the flash of the default background is visible on a device. Check that first; fix by tracking "fetched" separately (an `isSplashscreenLoaded` field) or declaring the field so it starts invalid. Not done now: it needs a device check and an app change outside the screenshot work.

#### Recently Added in a library with no collection type follows the episode image setting `[fid: recently-added-follows-episode-image-setting]` `[captured 2026-10-31]`

`HomeRows` uses `JRRowItem`, so an episode in a Recently Added row for a library with no collection type follows the **Episode Images Next Up** setting. The setting's text names only Next Up and Continue Watching, so what it covers and what it says differ. Surfaced while fixing the Favorites cell in #1290.

TV libraries no longer have this gap: their Recently Added rows use a portrait slot, where an episode shows a parent poster and ignores the setting (decision `portrait-episode-shows-parent-poster`). A library with no collection type keeps the wide slot, so decide whether it should follow TV libraries too.

Not fixed there because telling each cell its row adds work per cell in Home's hot path, and rewording is a separate product choice. Closes when the row stops following the setting, or the setting's text names it.

#### The trick-play carousel's seek flag can never reset once an OK sets it `[fid: trickplay-carousel-flag-never-resets]` `[captured 2026-11-01]` `[touches: components/video/VideoPlayerView.bs#onPositionChanged]`

`VideoPlayerView.onPositionChanged` resets `m.carouselHiddenForSeek` inside a branch that runs only while that flag is false, so once an OK on the trick-play bar sets it, it stays set. Its comment expects the reset when the bar closes. The same branch resets `m.trickSeekTarget`, so that value also stays from the last scrub until the bar's text next changes. Read from the code in the branch review (2026-11-01), present since `fc1d48fab`; the effect on screen is unmeasured. The carousel may stop hiding when a later scrub is canceled, since only the key handler then drives it. Not fixed now: it needs a device run to see what the viewer gets, and it is older than the work that found it. Closes with that run and a reset outside the guard, or a decision to drop it.

#### Under Repeat One, the still-watching check counts a Cinema Mode intro's end as a new video `[fid: still-watching-counts-intro-under-repeat-one]` `[captured 2026-11-03]` `[touches: components/video/PlayerHostView.bs]`

`PlayerHostView.onPlayerStateChange()` asks `shouldAskStillWatching()` about the target item's `followsIntro` before it calls `QueueManager.advanceTo()`. Under Repeat One, a Cinema Mode intro's end targets the intro's own slot, which carries no tag, so the move into the episode counts as a new unattended video. The function's comment says that move "neither counts nor asks".

It shows today, one video early. The Repeat One pick is a gear press during the intro, so `stillWatchingOnAdvance` resets the count at the intro's end, but it also moves `itemStartedAt` to the episode's start. The press then predates the episode, so the episode's end counts as unattended: with the short preset (2 videos) the prompt comes after the second replay instead of the third. It needs Cinema Mode, a served intro, Repeat One picked during it and the prompt on. Not a regression: `main` does the same. A repeat mode set without a key press (the SyncPlay group half, reading the group's `RepeatMode`) would add one more count.

Close it by deciding "leaving an intro" from the item that ended rather than from the target's tag, with a unit case for Repeat One at an intro's end. Found reviewing the intro-slot fix that followed #1308.

#### Video repeat can't be set by voice loop or remote `SetRepeatMode` (#1334) `[fid: video-repeat-voice-loop-remote]` `[captured 2026-11-07]` `[touches: components/video/VideoPlayerView.bs#handleTransport]`

Tracked publicly as #1334. Voice "loop" while a video plays answers "That is not available": `VideoPlayerView.handleTransport()` returns `error.generic` for `shuffle` and `loop`, under a comment from the voice transport commit `e9f5887f4` (2026-05-06) saying the video player has no loop UI. #1308 (`41f14e62`) made that untrue but wired repeat only into the OSD gear, the same root cause PR #1333 fixed for voice and remote Next and Previous. On the remote side, `getSupportedRemoteCommands()` doesn't advertise `SetRepeatMode`. The `queue-aware-multi-item-casting` followup parks it under multi-item casting, but since #1308 the queue holds the server's own repeat words, so it can be built on its own.

Options: `cycle` (recommended): voice `loop` cycles Off, All, One through a unit-tested `queueRepeat` helper, then `setRepeatMode`, `refreshFromQueue` and a toast naming the mode. It answers `error.generic` on Live TV and in a SyncPlay group, and `voice-control.md` gets updated. `comment`: only correct the stale comment; the voice command still fails. Not done now because it is a small feature with open UX choices, separate from #1333.

Not checked: Roku's exact wording for a "loop" request; whether a toast should confirm the new mode; how a SyncPlay group should take a repeat change.

#### No audit of what the app does, and shows, for a user the server's access policy restricts `[fid: user-access-policy-ux-audit]` `[captured 2026-11-05]`

The app loads the user's access policy (`SessionDataTransformer` maps `EnableVideoPlaybackTranscoding`, `EnablePlaybackRemuxing` and more onto `m.global.user.policy`), but no playback code reads most of it. So every fallback that asks the server for a transcode can ask for one the policy forbids: the retry that forces a transcode after a failed direct play, and since PR #1318 the re-encode retry after a `buffer:loop:` overflow (`chooseErrorRetry()`, `capH264Resolution()`, whose second `PlaybackInfo` request since PR #1323 also runs on a first request). A restricted user then sees whatever error the refused request yields, not one that says why. What the server actually answers in that case was not checked.

Found in review of PR #1318. The user ruled out a one-off policy check on the re-encode retry: the gap needs a proper audit of user access and its UX instead. Close it with an audit that lists each policy field the server enforces, which app features and fallbacks each one affects, what the server answers when a request crosses it (measured on a server with the policy off), and what the user should see, then file the fixes it finds.

#### File an enhancement issue for an on-screen log overlay `[fid: log-screen-overlay-issue]` `[captured 2026-11-05]`

**File an enhancement issue for an on-screen log overlay in debug builds.** The old roku-log `ScreenTransport` drew the latest lines over the UI; it was deleted in #986 because nothing used it (its code is in git history, in roku-log 0.11.1's `src/components/ScreenTransport.bs`). The maintainer sees value in it beyond the console: RTA screenshots would show the log beside the screen. Draft the issue and show it before filing.

#### A live channel beyond the H.264 ceiling buffers forever, from its upstream link or the server's stream `[fid: live-4k-h264-no-1080p-check]` `[captured 2026-11-05]`

A live channel beyond the H.264 ceiling never plays when the device plays its upstream link. Measured 2026-11-05 on a Roku Ultra with a 4K output mode, against a live `M3U` channel serving H.264 High@5.1 at `3840x2160` (the local test servers' HLS fixture). The load found no blocker (`getUpstreamManifestBlocker` NONE, `deviceLoadsUpstream` true) and direct-played the upstream HLS link, so the server never transcoded it. That held on a server that does not encode HEVC and on 12.4 with `NVENC` and HEVC encoding on alike. The player then sat in `buffer` at position 0 for the 45 s watched, and the transcode fallback (`isTranscodeAvailable`) never ran, because nothing failed.

The same channel has a second path to the same hang, found by reading the code and not yet measured: when the load plays the server's stream instead (a blocker such as the user policy's remote-source transcoding, or a link the device cannot load), the server re-encodes the video to H.264 at the source's size on a server that does not encode HEVC, and nothing caps it. A live load has no playlist check (`capH264Resolution` skips it), and HEVC first never fires for a channel that lists no streams, so a hardware HEVC server sends 4K H.264 too.

Two facts limit the fix. The channel item lists no media streams before it opens (seen on 10.9.11 and 12.4), so no check can read its size from the item, and the HEVC first rule from PR #1323 never fires for such a channel. And a file's 1080p check (`LoadVideoContentTask.capH264Resolution`) does not fit live: its second `PlaybackInfo` would open a second live stream.

Not done in PR #1323: the gap is in live playback, which that PR does not change, and the fix is a design choice. For the upstream link, read the upstream playlist's `CODECS` and `RESOLUTION` before playing it (`hlsMasterVariants()` on the upstream master, where one exists) and send the stream through the server when it is H.264 beyond the ceiling. For the server's stream, read its master playlist the same way and, when it declares H.264 beyond the ceiling, close that live stream before asking again at 1080p. A stall fallback that moves to a capped server stream would cover both. Then check a 4K H.264 channel plays on both server setups, through the upstream link and through the server.

#### With a level setting on, a direct play the decoder never starts hangs at position 0 with no fallback `[fid: level-override-direct-play-hangs-no-fallback]` `[captured 2026-11-05]` `[pinned]`

With `playbackTryDirectHevcProfileLevel` or `playbackTryDirectH264ProfileLevel` on, a source whose only transcode reason is `VideoLevelNotSupported` is direct-played (`triesDirectPlayOverLevel()` in `source/utils/streamSelection.bs`), with the transcode as its fallback (`isTranscodeAvailable`). When the decoder never starts that play, the player reports playing at position 0 indefinitely and the fallback never runs.

Measured 2026-11-05 against 12.4, override on, each case a cold start and a deep-link play: on a Roku Ultra `4850X` (OS 16.0.4, 4K output) a 4K HEVC clip tagged level 6.1, whose stream fits level 5.0, sat at `play`, position 0, for 45 s and for 75 s with no fallback. In the same runs the override helped: the Ultra and the Streaming Stick 4K `3820RW` direct-played a 1080p H.264 clip tagged 5.1 (device level 4.2), and the Ultra a 4K HEVC clip tagged 5.2. The Roku Stick `3600X` refused the H.264 5.1 clip with `-3 ... no memory` after 0.6 s, and its fallback transcode played. So decoders look past an inflated tag within limits the docs do not state, and the setting only helps users who find it.

Root cause: the transcode retry runs only from the `error` branch of `VideoPlayerView`'s state handler (`chooseErrorRetry()`), and the one stall watchdog (`bufferCheck()`) starts only in `buffering`. A play the decoder never starts reports neither. The override and its error-only fallback are in the fork's initial commit, and live and upstream-link direct plays share the same fallback (followup `live-4k-h264-no-1080p-check`).

The same gap covers a file transcode. On a first request, `h264CapDecision()` keeps the answer when the master playlist cannot be read, since the video may be copied, so a 4K H.264 answer then plays and hangs the same way. Measured 2026-11-05 on 12.4 with software encoding, the read is rarely the cause: 20 of 20 answered in a median of 11 ms idle, and 30 of 30 in a median of 21 ms (max 51 ms) while the server encoded 4K at about 8 cores, against the 3 s `timeouts.HLS_MASTER_PROBE_MS`; every line from 10.7.7 to 12.4 declares `CODECS` and `RESOLUTION`. Only a network fault during the read leads there. A start watchdog whose retry asks again with a 1080p cap would cover it.

Options:

- `auto` (recommended): remove both settings; when the server's only reason is the level and the stream's own size, frame rate and bitrate fit the device's level, try direct play for everyone, backed by a start watchdog (the position must move within a measured window, or the load retries through the transcode) and the existing error fallback. Touches the settings, a registry migration to clear the saved keys, the strings and user docs, `triesDirectPlayOverLevel()`, a pure watchdog rule with tests, `VideoPlayerView`, `playback.md` and a decision record. Risk: artifacts no check sees, and a failed try costs the watchdog window before the transcode.
- `startwatch`: keep the opt-in settings and add only the watchdog.
- `remove`: remove both settings and always transcode on a level mismatch.

Not done in PR #1323: it is its own change (settings removal, migration, docs, watchdog), and the hang predates the PR.

Not checked:

- whether the picture was correct: a moving position is not a clean picture, and Roku can't capture the video plane;
- real files whose encoders inflated the tag (all the test clips are synthetic);
- other Roku models and OS versions;
- how long a healthy direct play takes to move on the slowest supported Roku, which a watchdog's window depends on;
- whether the Ultra errors on its own after more than 75 s.

Tracked publicly in [#1330](https://github.com/jellyrock/jellyrock/issues/1330).

#### Unconfirmed: a never-played `.strm` item may skip the playlist-size fit and the buffer cap on its first play `[fid: strm-first-play-stale-run-time]` `[captured 2026-11-06]`

`LoadItems_AddVideoContent` in `LoadVideoContentTask` passes `playedSource`, read before the probe, to `fitHlsPlaylist` (its `RunTimeTicks`) and `reencodeCheck.bufferCapBps` (its `Bitrate` and `RunTimeTicks`), both from #1324. `reloadProbedStreams` replaces `meta`'s sources after the first `PlaybackInfo` of a source that lists no streams, and `playedSource` is never read again. If a never-played `.strm` source has no `RunTimeTicks` before its probe, both stand down on that first play, so a long `.strm` film could hit the playlist-too-large failure #1324 fixed. Found while reviewing PR #1325, which fixed the same stale read for the Dolby Vision bypass retry.

Check first: a never-played `.strm` item's `RunTimeTicks` before the probe. If it is missing, read both from the source the current answer's request read (`m.playbackInfoRequestSource`, added by PR #1325). If it is present, close this followup. A `.strm` item's `Bitrate` describes the text file (11 bit/s, measured 2026-10-12), so `bufferCapBps` may need its own fix either way.

Not checked: any of this on a device.

#### A transcode of a source with no audio track never starts on Roku: endless buffering `[fid: video-only-transcode-never-starts]` `[captured 2026-11-06]`

A source with no audio track that the server transcodes never starts: Roku's player stays in `buffering` with no error, and JellyRock shows an endless spinner. Found while reviewing PR #1331, which does not cause it.

Measured 2026-11-06 on a Streaming Stick 4K (Roku OS 15.3.4) against Jellyfin 12.4, with four synthetic 1080p HEVC HLG clips (one variable at a time). The two without audio (24 and 60 fps) stuck in `buffer` for 60 s; the two with AAC played to the end. A one-`Video`-node channel outside JellyRock, given the same server URLs, did the same: `state=buffering errorCode=0` for 45 s on the video-only stream, with `ts` and with `fMP4` segments, while the stream with audio played. Roku never requests the first segment (the server wrote no transcode log for the video-only clip in any run, and did for the clip with audio); requested by hand, the server encodes a valid video-only segment in about 4 s. So the fault is Roku's handling of the server's video-only HLS stream (master `CODECS="avc1.42E02A"`), not the app or the server. The Dolby Vision 8.4 test files with an HLG base layer and no audio show it too.

Options:

- `notice` (recommended): before a transcode play in `LoadVideoContentTask`, if the played source lists no audio stream, show a clear message instead of starting a play that hangs. One translation key and a unit test; direct play left alone. Risk: it blocks a video-only transcode some other Roku or OS version can play.
- `watchdog`: a general stall check (a play stuck in `buffer` at position 0 for N seconds stops with an error), designed with followup `level-override-direct-play-hangs-no-fallback`.
- `report`: report it to Roku's developer forum with the one-node channel to reproduce it; can go alongside either.

Not checked:

- direct play of a video-only file;
- other Roku models and Roku OS versions;
- whether Roku plays a video-only HLS stream from another source;
- how common video-only files are in real libraries;
- whether Jellyfin can add a silent audio track.

To rebuild a clip: `ffmpeg -f lavfi -i testsrc2=size=1920x1080:rate=24 -t 20 -vf format=yuv420p10le -c:v hevc_nvenc -profile:v main10 -color_primaries bt2020 -color_trc arib-std-b67 -colorspace bt2020nc out.mkv` (add an AAC input for the control).

#### Whether Clock.textWidth's same-pass read of its layout group can be one minute stale is unsettled `[fid: clock-textwidth-same-pass-read]` `[captured 2026-11-07]`

`Clock.updateTime` measures `Clock.textWidth` as the `localBoundingRect()` of the `clockGroup` layout group on the same pass that sets the labels' text, and the overhang's cluster and the SyncPlay mark in the OSD lay out `overhangRow.CLOCK_GAP` left of it. Whether that read can hold the previous minute's layout is unsettled. A throwaway Rooibos probe on the Stick 4K (2026-11-06) set the clock's labels several times in one function and read the group's width each time: it disagreed with the labels' own widths plus spacing at every step (at 10:00, 111 against 139). A `Clock.spec.bs` case through `resetTime`, including a wider text set between two ticks, matched every time, and at 8:48 the probe's group width (99) agreed with the RTA ink measurement the overhang was laid out against while the label sum (101) did not. If the read is stale in production, the cluster loses about one digit of gap for the minute after a 12-hour rollover from 9 to 10 (and 12 to 1 gains it), so it would touch the clock's first digit.

Closes after a measurement on the real path: a capture or an ODC read of the overhang right after a width-changing tick (the device clock set to 9:59 in 12-hour format), comparing `textWidth` with the drawn digits. If they differ, measure from the labels instead (their widths plus `itemSpacings`) with a spec that fails first; if not, close as not reproduced.

#### The subtitle panel's in-flight delete pulls the focus into a covered details screen `[fid: subtitle-delete-focus-under-cover]` `[captured 2026-11-08]`

`SubtitlePanel`'s delete response focuses the panel whenever `m.top.isOpen` is true (the `panelOpen` check before `applyFocus()` in the delete's result path). If a cast, a deep link or a remote `GoToSearch` covers `ItemDetails` after the viewer confirmed a delete but before its response arrives, the panel is still open on the hidden screen, so `applyFocus()` pulls the focus into it and the visible screen stops answering the remote. No dialog is involved, so ADR 0055's cover cancel does not reach it. Found by reading the code in the PR #1336 review (2026-11-08); not reproduced. Not fixed there because it needs a reproduction and a choice: close the panel on cover in `ItemDetails.onScreenHidden`, or gate the panel's async focus on the host screen being shown (`m.isShown`, as `navigation.md` advises for timers and observers). Close it with a unit case that covers the screen while a delete is in flight.

#### No manager-level unit case reads what `SyncPlayManager` passes the comparison, and the pause landing limit rests on one device `[fid: syncplay-pause-estimate-wiring-untested]` `[captured 2026-11-10]` `[project: syncplay]`

`SyncPlayManager` forwards player events and group frames to the two pure models (`playerFact`, `tellGroupModel`, `onCommand`) and carries out what `syncPlayConverge.decide()` asks (`converge`, `carryOut`, `sendRequest`). The models and the comparison are unit-tested; nothing at the manager level reads what the manager passes the comparison (its context from `comparisonCtx()`, a report, an ask). Reports and asks go out through `fetchAsync`, which a spec with a server set cannot run, and the manager's spec has no mounted `PlayerHostView`. The pure specs, the simulator and the RTA specs carry it. One fault in that forwarding was found by reading, not by a test (`87e1e037`: the last stream's path and length kept when a new one started).

Revised 2026-11-16 for the comparison engine: the functions the first text named (`applyPendingPlan`, `dropPausedEstimate`, `syncResumeShift`) went with the old engine, and its "one Play key round in twelve settles ahead" reading was taken on that engine and is not carried over.

Not checked: how long a pause takes to land on the low-end Stick. `PAUSE_LANDED_MS` (250) rests on the Stick 4K alone, and a device whose pause lands later gets no stopped position from it. The manager logs each landing (`pause landed`, `afterMs`), so a run there reads it off the console.

Added 2026-11-17: the same gap hides the manager's count of time offset picks found in step (`sync.picksSettled`, counted in `carryOut`). The comparison answers `settled` only with a clock estimate, and the manager's estimate fills only from `onTimeSyncResults`, which needs a real time sync, so no unit case fails without the increment. The device case in `syncplay-controls.spec.js` accepts a settled pick and does not require one. The seam below would need a way to give the manager an estimate too.

Not done now because the manager-level case needs a design choice: a seam for the requests (a stub for `sendRequest`, or a request sink the spec can read) and a host stub for the writes.

Closes with: a manager-level case that drives a player event and a group command through `playerEvent` and `onCommand` and reads the action carried out, or a recorded reason no seam is worth it; and the pause's landing time read on the low-end Stick.

#### Translated labels are joined to other text in code, so word order is wrong in many languages `[fid: skip-label-joined-to-segment-name]` `[captured 2026-11-15]` `[touches: locale/custom/en_US.json,components/liveTv/ProgramDetails.bs,components/home/HomeRows.bs,components/ItemGrid/LoadItemsTask2.bs,components/video/VideoPlayerView.bs,components/ItemDetails.bs,components/music/AudioPlayerView.bs]`

Code builds sentences from a translated fragment plus a value (`translate(translationKeys.X) + " " + value`, or the template-string form), so word order follows English in every language. A search for those two forms matched 37 lines with 15 keys in 9 files (2026-11-15). Examples composed from the current locale files: Spanish `LabelStarts` + day reads `Comienza el hoy` (the translator expected a date), German `LabelViewAll` + name reads `Alle anzeigen Filme`, German `ButtonSkip` + segment name reads `Überspringen Rückblick`. Found while seeding `ButtonSkip` in `/translation-import` batch 1; batch 2 found the rest.

The sites: `ProgramDetails.bs` (`LabelStarted`, `LabelStarts`, `LabelEnded` + day + time; `LabelStartedAt`, `LabelStartsAt`, `LabelEndedAt` + time), `HomeRows.bs` (`LabelRecentlyAddedIn` + library name), `LoadItemsTask2.bs` (`LabelViewAll` + name), `VideoPlayerView.bs` (`ButtonSkip` + segment name, `LabelNextEpisode` + countdown), `ItemDetails.bs` (`LabelOn` + studio, `LabelAt` + air time, `LabelAdded` + date), `AudioPlayerView.bs` (`LabelTrack` + `LabelPositionOfTotal`). Number + unit (`LabelMins`) and the abbreviations (`LabelCh`, `LabelS`, `LabelE`) join the same way. The joins came with the fork; nothing has tried to fix them, and no test reaches the joined text (`videoNotifications.spec.bs` covers only the notice timing).

Options:

- `phrases` (recommended): turn the sentence fragments into about 11 placeholder strings ("Starts {0}, {1}", "Recently added in {0}", "Skip {0}") and update the call sites; leave number + unit and the abbreviations. About 11 strings restart untranslated until a seeding batch or Weblate fills them; needs a device pass on Live TV, Home and the OSD.
- `all`: `phrases` plus number + unit and the abbreviations (`"{0} mins"`, `"S{0}E{1}"`): about 15 new keys, more untranslated strings for little gain where the order already holds.
- `guard` (recommended with `phrases`): a lint check that flags these joins, with a baseline of today's count, so no new ones are added. It stops the spread but fixes nothing alone.

To close: build `phrases` with `guard` in its own PR, then map or translate the new strings.

Not checked: none of these strings was watched on a device (the examples are composed from the locale files); whether the seed sources offer placeholder versions that could seed the new strings; whether number + unit order (`"45 mins"`, `"Ch 5"`) holds in every language.

#### A film that restarted for the re-encode cap restarts again in every new player `[fid: reencode-verdict-forgotten-per-player]` `[captured 2026-11-16]` `[project: syncplay]` `[touches: components/video/VideoPlayerView.bs]`

The re-encode check's verdict lives on the player (`m.retryFlags.disallowVideoCopy` in `VideoPlayerView`), so a new player of a film that restarted a minute ago restarts again: Resume with Group, a halted member's Play on the group's video, or a second play outside a group. Keeping the verdict for the film version for the app run would let a later player ask for the capped re-encode at once.

Measured 2026-11-16 on a Streaming Stick 4K against Jellyfin 12.4.0 (two joins per run, one film): with the earlier read of `dabe5d11` the group sat in Waiting 10.1 to 10.6 s on three restarted joins and 12.5 s on a fourth, against 7.2 and 8.6 s with the check off. The gain from remembering is an estimate from those two sets, not a measurement.

Not built with `dabe5d11` because it adds state: the verdict has to be keyed on the version and the cap, and dropped when the gear's bitrate pick changes, or a stale one re-encodes a stream the server could have copied. Closes when a second player of the same version starts capped with no restart, shown by a unit case and a device run.

#### The photo viewer's Slideshow and Random settings should mean auto-advance and shuffle, so every combination works `[fid: photo-viewer-shuffle-autoplay-model]` `[captured 2026-11-05]` `[waits-on: fid:slideshow-wait-untested-no-album]` `[touches: components/photos/PhotoDetails.bs#nextSlide,settings/settings.json,docs/user/features/photos.md]`

The photo viewer treats Slideshow and Random as two advance modes, and Slideshow wins when both are on: `PhotoDetails.nextSlide` checks `m.slideshow` first, and Random picks a fresh random index on each tick (repeats allowed) while Left and Right still walk the album in order. The library-tab work (ADR 0056) moved the two toggles to **Settings → User Interface → Libraries → Photos** (`photosSlideshow`, `photosRandom`), where a user can turn both on, so the Random Order description now says it has no effect while Slideshow is on. Album Shuffle (`QueueManager.launchPhotoAlbum`) sets both flags, so it probably plays in order today; not checked on a device.

The agreed model: Slideshow means start playing automatically (off opens the album paused on the first photo; Play already pauses and resumes), and Random means Shuffle: shuffle the album's order once, no repeats, and have the slideshow and Left/Right walk that order. Every combination then means something, and the registry keys stay as they are. Close it by changing `PhotoDetails` to that model with a spec, rewording the two descriptions in `settings/settings.json` and `docs/user/features/photos.md`, and checking album Shuffle on a device. Why not now: it changes the viewer's behavior and needs a photo-album fixture (see `slideshow-wait-untested-no-album`).

#### A music library has no Favorites tab: build one as rows per kind `[fid: music-library-favorites-tab]` `[captured 2026-11-12]` `[touches: source/GridView/MusicPresenter.bs#getOptions,docs/user/features/favorites.md]`

A movie or TV library has a Favorites tab since the library tabs work: its content tab's view with favorites fixed on (decision `library-tab-view-plus-fixed`). A music library has no one content tab (Albums, Album Artists and Artists are peers), so it got no tab and keeps the Favorites filter on each of its tabs.

Build it as rows per kind (albums, album artists, artists, songs), the way Home's Favorites tab is (`FavoritesRows`), not as one grid. Not done with the tabs work because it is a new surface with its own loading, not a view with a filter fixed on. To close: `MusicPresenter.getOptions()` lists a `favorites` tab, the grid view draws it as rows, the Favorites filter leaves the lists it covers, and `docs/user/features/favorites.md` says so.

#### Home's Favorites tab refetches on every return even when no favorite changed `[fid: home-favorites-skip-unchanged-reload]` `[captured 2026-11-13]` `[touches: components/home/Home.bs#refresh,components/home/FavoritesRows.bs#loadFavorites]` `[ride-along]`

Home's Favorites tab reloads from the server on every return to Home (`Home.refresh()` calls `FavoritesRows.loadFavorites()`), even when no favorite changed. Since decision `favorite-toggles-bump-version`, every favorite toggle bumps `JRScene.favoritesVersion` through `favorites.request()`, so Home could skip the request when the counter has not moved since its last load, as `BaseGridView.favoritesStale()` does for the library grids. The win is one fewer request per return to Home while its Favorites tab is up; `FavoritesRows` already updates rows in place, so the viewer's place is kept either way.

Not done with the library fix because Home works correctly today; this is a cost saving. To close: record the counter when `FavoritesRows` loads, skip `loadFavorites()` in `Home.refresh()` when it has not moved, and check that a favorite toggled from a details screen still shows on return to Home.

#### Move the app's other lists onto the position line `[fid: position-line-across-lists]` `[captured 2026-11-15]` `[touches: components/subtitles/SubtitlePanel.bs#updateListCounter,components/search/SearchSuggestionList.bs#updateCounter]`

`ListPosition` (`components/ui/listposition/`, rule in `docs/architecture/design-system.md`, "A list that hides rows: the position line") is the one way a clipped list says it has more rows: "3 of 12" between two arrowheads lit by the rows hidden that way. Only `JRListDialog` uses it. Two older counters draw the count alone, each by hand: `SubtitlePanel.updateListCounter` and `SearchSuggestionList.updateCounter`. (Home's rows use Roku's own `showRowCounter`, which stays.) The Settings lists and `OverviewDialog`'s scrolling text have no cue at all.

Why not now: each surface needs its own placement and a look on a device, and the piece that added the line was the list dialog's.

Closes when each of those shows the position line (the overview dialog: the arrowheads without a count), or records why it does not. Also try a half row showing at the cut edge of a list as a second cue: it was set aside because nobody had tried Roku's `itemClippingRect` on a device.

#### The Replay key has no one rule outside playback `[fid: replay-key-one-rule-outside-playback]` `[captured 2026-11-15]` `[touches: docs/architecture/design-system.md]`

Outside playback the Replay key means "back to the start", but three ways. On Home and the Favorites rows it jumps to the first item of the focused row, sideways (`HomeRows.onKeyEvent`, `FavoritesRows.onKeyEvent`). In a library grid it jumps to item 0. On a library's Genres tab it jumps to the first row, upward. The persistence split of the library screens work made a library's Replay go to the first item from anywhere on the screen, the letter rail included (`BaseGridView.jumpToFirstItem()`), and removed the legacy branch that cleared the letter and the voice text. That settled the library and nothing else, on purpose.

Decide once: which way a row list goes; whether Replay from the letter rail should move focus to the grid, as it does now; what it does on the TV guide, where it does nothing today; and whether screens without it (details, search, settings) get it. Then apply the rule everywhere and write it into `docs/architecture/design-system.md`.

Why not now: it is a design choice for the operator across several screens, and the piece that surfaced it changes one.

#### The TV guide needs a component of its own in place of Roku's `TimeGrid` `[fid: custom-tv-guide-component]` `[captured 2026-11-15]`

The TV guide draws on Roku's own `TimeGrid` (`JRTimeGrid` in `components/liveTv/schedule.bs`), which limits what it can show and how it lays out. The library header strip worked around three of its limits: the row count is set by hand (`scheduleGrid.numRows`, seven on screen and three below the edge so logos load ahead), a fast run of Down presses still outruns that buffer, and the details pane and its picture are placed by fixed numbers. A component of the app's own would own its rows, its loading and its layout.

Why not now: it is a rewrite of the guide, with its own design and device work. What the library screen and the guide exchange is small and would stay: the favorites filter, the search term, `isAtTop()` and `focusedSummary`. Closes when a custom guide component replaces `JRTimeGrid`, or the idea is dropped.

#### Hear the library header strip, its Sort menu and its Filter checklist with the screen reader on `[fid: header-strip-screen-reader-check]` `[captured 2026-11-15]`

The library header strip has not been heard with the screen reader on. To check by ear, on a movie library: the Sort and Filter chips say their label and value ("Sort: Title", the direction, "Filter: 2"); the Sort menu says which field is in force and reads the Order row's direction in words; the Filter menu reads each category with what is set; a Filter checklist says "Checked" and "Not checked" as a row is ticked. The strip's title and metadata are not focusable, so also check whether a focused poster still names its item.

Why not now: it needs a person listening to a device. It belongs to the screen reader epic (issue 759). Closes when the check is done and anything it finds is fixed or filed.

#### The letter rail's filter cannot be reached inside the safe zone, and whether the rail should jump is undecided `[fid: letter-rail-filter-outside-safe-zone]` `[captured 2026-11-16]` `[touches: docs/architecture/design-system.md]`

The library letter rail is a filter: a press reloads the tab with `NameStartsWith` (`BaseGridView.onAlphaSelectedChanged()`, `LoadItemsTask2`), under any sort. It is drawn at x 52, outside the 5% zone, and nothing inside the zone offers the letters, so a TV that clips the margin loses the filter. `docs/architecture/design-system.md` ("The letter rail: the one thing in the margin") records that as an accepted gap, corrected on 2026-11-15 from a sentence that called the rail a jump.

Two changes to weigh together, since each alters what the rail is for:

1. **A "Starts with" category in the Filter menu.** The letters become reachable inside the zone and the rail becomes a true shortcut. Clear filters already clears the letter, and the strip already shows it.
2. **The rail jumps to the letter when the tab is sorted by name,** in place of filtering, as several other media clients' letter rails do. It needs the index of a letter's first item and paging to an arbitrary place in the grid, and a rule for the rail under any other sort.

Why not now: both are design choices for the operator, and the second needs a paging design. See also `library-grid-alpha-menu-trim`, which needs the same per-letter knowledge.

Not checked: whether any TV in use clips x 52.

#### Grid with details is offered only on a movie library's Movies tab `[fid: grid-with-details-beyond-movies]` `[captured 2026-11-16]` `[touches: source/GridView/libraryTab.bs,source/GridView/MoviePresenter.bs#configureLoadTask,source/GridView/TVShowPresenter.bs#configureLoadTask,docs/user/features/browse-a-library.md]`

Grid with details (the presentation layout) is offered only on a movie library's Movies tab, so a layout only movies get reads as unfinished. Offer it on Shows, Collections and Favorites. Each needs the fields its page asks the server for (each presenter's `configureLoadTask()`) and a look at what its details panel shows. Deferred by piece 10 of the library redesign (ADR 0061). The redesign merged in #1370; this is a pull request of its own.

#### Library grids have no List layout `[fid: library-list-layout]` `[captured 2026-11-16]`

Add the third kind of library layout, List: a cell with the poster, the title, facts and the overview beside it, where Items per row sets the column count (one wide row per line at the largest, two columns in the middle; whether it goes to three is a bench call). It needs an overview on every page of items, so measure the page cost first (`docs/dev/measuring-performance.md`). Its stored id would be `list`, a third `libraryLayout` constant that `isKnown()` and `title()` accept. Deferred by piece 10 of the library redesign. The redesign merged in #1370; this is its own pull request.

#### A library's page menu describes the previous tab while a new tab loads `[fid: page-menu-describes-previous-tab-while-loading]` `[captured 2026-11-17]` `[touches: components/ItemGrid/BaseGridView.bs#showsItemGrid]` `[related: fid:page-settings-on-details-and-more-on-libraries]`

`BaseGridView.showsItemGrid()` decides whether a library's page menu offers Items per row and Item Titles from `genreList.opacity`, which changes only when a load lands. So while a tab switch loads, the menu describes the previous tab's surface. Switching to a movie or TV library's Genres tab still offers Items per row until the genre rows draw, and a pick there saves an unused `columns_genres` and reloads. Switching from Genres back, the entry is missing until the first page arrives. Found in the review of PR 1400 (2026-11-16), read from the code.

Low impact: a short window and no lasting harm. Not fixed in that PR because the fix needs the presenter to say which views draw the genre rows; today `onItemDataLoaded` decides from the data, since music genres use the grid. Close it by giving presenters that answer and having `showsItemGrid()` ask it.

#### What the screen reader says when OK on the icon for the screen on show does nothing is unchecked `[fid: overhang-inert-icon-screen-reader]` `[captured 2026-11-17]`

Since the library screens' piece 12 (branch `feat/overhang-consistency`), a cluster icon whose route is the screen on show does nothing: `JRScene.openClusterRoute` returns early for Search on the search screen and Settings on Settings. Nobody has checked what the Roku screen reader (audio guide) says when OK lands on that icon: it may say nothing, which leaves a blind viewer unsure the press was read. Check on a device with the screen reader on; if it is silent, give the press a cue (for example announce that this is the current screen), without adding a visible mark the operator ruled out.

#### Use Web Client's Home Section Arrangement changes nothing until the next sign-in `[fid: web-arrangement-applies-at-sign-in-only]` `[captured 2026-11-18]` `[touches: source/utils/session.bs#LoadUserPreferences, components/home/Home.bs#onSettingsChanged]`

Use Web Client's Home Section Arrangement (`uiHomeUseWebArrangement`) is read only by `user.LoadUserPreferences` in `source/utils/session.bs`, at sign-in, where it decides whether the server's `homesection*` display preferences fill `homeSection0..9`. Changing it in Settings does nothing until the next sign-in or launch: Home's `onSettingsChanged` (since the settings-changed-while-covered hook) cannot apply it, because the server's preferences are not kept after sign-in. To close: on a change, fetch the display preferences again (or keep them from sign-in), rebuild the section settings, and have Home rebuild its rows (its section plan is built once per `HomeRows`, in `loadLibraries`). Found by the audit for the settings-changed-while-covered work (2026-11-18). A Home page entry for it (the planned Home page settings) needs this first.

#### A details screen opened with the clock hidden never ticks Ends At once the clock is turned on `[fid: details-ends-at-misses-clock-turned-on]` `[captured 2026-11-18]` `[touches: components/ItemDetails.bs]`

`ItemDetails.init` observes the overhang clock's `minutes` only when the clock is shown (`uiDesignHideClock` off), so a details screen built with the clock hidden never ticks its Ends At line after the clock is turned on in Settings: the line itself is rebuilt on return (the item reloads on every show and `populate*` reads the setting), but it keeps the minute it was drawn at. Low impact. Not fixed with the settings-changed-while-covered work (2026-11-18) because the fix is more than "always observe": the clock is the overhang's shared node, and `ItemDetails.onDestroy` calls `m.clock.unobserveField("minutes")`, the shape `ObserverRegistry.spec.bs` shows can remove another component's observer, so observing it on more screens widens that. To close: decide how `ItemDetails` follows the clock without an unobserve on a shared node (a scoped observer once that is measured, or a field the scene relays), then observe whatever the setting and gate the handler on it.

#### The settings icon's menu can show its first open after a cold start before its glyphs have drawn `[fid: page-menu-glyphs-late-first-open]` `[captured 2026-11-19]`

The settings icon's menu (`showOverflowMenu`, `JRListDialog` rows with an `icons` gutter) can open with its glyphs not yet drawn the first time each glyph loads after a cold start. Seen on a Streaming Stick 4K on 2026-11-18 with Home's menu: a capture right after the menu opened showed the labels and an empty gutter, including the existing All settings gear (`pageSettings.ALL_SETTINGS_ICON`); one second later every glyph had drawn, and later opens drew them at once. A second cold-start run caught them already drawn, so the delay varies. The library's menu loads its glyphs the same way, so this is not specific to Home.

Not measured: how long the gap lasts on each device class, and whether a viewer notices it. To close: measure the gap on the 512 MB Stick and the Ultra; if it is visible, load the menu's glyphs before the menu shows (a `Poster` `loadStatus` wait in the dialog, or warming the textures once after sign-in), or record that it is accepted.

#### Star does nothing on a library's letter rail `[fid: star-dead-on-letter-rail]` `[captured 2026-11-23]` `[waits-on: fid:letter-rail-filter-outside-safe-zone]` `[touches: tests/rta/specs/page-settings.spec.js]`

With focus on a library's letter rail, Star does nothing: the page menu does not open. Everywhere else on the screen it does what the settings icon does (`JRScreen.onOptionsKey`), which is the rule decision `star-does-settings-icon` sets for every signed-in screen.

Seen on a Streaming Stick 4K (Roku OS 16.0.4) on 2026-11-23 during the review of the library screens branch: with key tracing in `Alpha.onKeyEvent` and `BaseGridView.onKeyEvent`, a Left onto the rail printed in both and the Star press after it printed in neither, so the key never leaves the rail's `LabelList` (`alphaMenu` in `components/ItemGrid/Alpha.xml`). Not checked: whether Roku's `LabelList` takes the key by design, and whether `main` behaves the same (its Star dialog used the same path).

Why not now: the key cannot be caught above a node that keeps it, so the fix is a rail built on another node (a `MarkupList`, as the other lists are) or a different way to hand the key on, and the rail's future is already open in `letter-rail-filter-outside-safe-zone`. To close: Star on the rail opens the page menu, with an RTA case in `page-settings.spec.js` that presses it there.

#### A movie library's Genres and Studios tabs offer sorts and filters their lists ignore `[fid: movie-genres-studios-tabs-offer-movie-sorts]` `[captured 2026-11-23]` `[touches: source/GridView/MoviePresenter.bs#getOptions, source/GridView/TVShowPresenter.bs#getOptions, components/ItemGrid/BaseGridView.bs#onItemDataLoaded, tests/rta/specs/library-tabs.spec.js]` `[related: fid:page-menu-describes-previous-tab-while-loading]`

A movie library's Genres and Studios tabs show the Movies tab's sort and filter lists on the header strip: `MoviePresenter.getOptions()` trims them only for Collections. On Genres they apply to the list of genres, and the sample row under each genre ignores them (`LoadItemsTask2.loadItems()` builds each row's request without them), so a Favorites or Played filter there usually empties the tab. `TVShowPresenter` already gives its Genres view one sort and no filter. An empty Genres tab also shows no "no items" text: the row-list path in `BaseGridView.onItemDataLoaded` sets `loadState` to `empty` and returns before the text is set.

Found by reading the code on 2026-11-23, during the review of the library screens branch; not seen on a device. The lists are older than the branch; the strip's chips put them on screen all the time.

Why not now: which sorts and filters a genre or studio list should offer is a design choice, with captures. To close: the two tabs offer only what their lists honor, an empty Genres tab says so, and `library-tabs.spec.js` covers both.

A TV library's Networks tab has the same shape: `TVShowPresenter.getOptions()` gives it the Shows tab's sorts and its Favorites, Played and Unplayed filters, and `LoadItemsTask2` sends the view to the studios request. Read from the code on 2026-11-23; what the server does with those sorts on a list of networks was not checked. Closing this covers that tab too.

#### The details screen has no settings menu of its own, and a library's could offer more `[fid: page-settings-on-details-and-more-on-libraries]` `[captured 2026-11-24]` `[touches: components/ItemDetails.bs#pageSettingsEntries (new), components/ItemGrid/BaseGridView.bs#pageSettingsEntries, tests/rta/specs/page-settings.spec.js]` `[related: fid:watch-badge-sync-search-extras]`

The details screen shows the settings icon and declares no page settings, so the icon opens Settings there. Offer the app-wide settings that change it at once, as ADR 0062 allows: Hide Taglines, Community and Critical Ratings, Disable Community Rating for Episodes, Blur Unwatched Episodes and Disable Unwatched Episode Count, each only on the item types it changes. A library can offer more the same way: Item Count on every grid, and Ratings and Hide Taglines on Grid with details. The operator agreed to these on 2026-11-23.

Open: Backdrop Images. It changes details, Grid with details and Home alike, so decide whether it is offered on all three or stays in Settings only.

Why not now: each entry needs its glyph, a redraw in place that keeps the focus (`watch-badge-stale-on-visible-cells` is the same need for badges), and captures. To close: `ItemDetails.pageSettingsEntries()` and the added library entries, built with `pageSettings.settingEntry()`, with RTA cases in `page-settings.spec.js`, and the Backdrop Images question answered.

#### The Live TV Channels tab's letter rail never filters: `/LiveTv/Channels` ignores the letter `[fid: live-tv-channels-letter-never-filters]` `[captured 2026-11-26]` `[pinned]`

On a Live TV library's Channels tab, a letter is sent as `searchterm` with `parentid " "` to `/LiveTv/Channels` (the `ItemType = "LiveTV"` lines in `LoadItemsTask2`'s `NameStartsWith` block, then `executeItemQuery()`'s `liveTV` route). That endpoint declares no `searchTerm`, `nameStartsWith` or `parentId` parameter in the 10.7.0, 10.11.9 or 12.2 specs. The code is unchanged from the fork at v2.2.5. Found while removing `LoadChannelsTask`'s dead letter branch (#1427). #1429's "Starts with" Filter category sets the same `nameStartsWith`, so it inherits the gap on this tab: fix it there.

**Reproduced on 12.4** (2026-11-26, the local test server with `epg-fixture.sh up`, four channels named "Fixture …"): `/LiveTv/Channels` returned all 4 with no letter, with `searchterm=M` and with `searchterm=zzzqqq`, so the server ignores it.

**`/Items` cannot filter channels by letter either.** On the same server, `/Items` with `IncludeItemTypes=TvChannel` (or `LiveTvChannel`) returned all 4, but `NameStartsWith=F` returned 0, as did `NameStartsWithOrGreater=F&NameLessThan=G`. The channels' `SortName` is `-Fixture DASH`: the channel number, a dash, then the name. `searchTerm=Muxed` found 1, but that matches anywhere in a name.

**Options:** `client`: fetch every channel and keep those whose name starts with the letter, on the Roku. `LoadChannelsTask` already fetches every channel in one request for the guide's voice search (`filterByVoiceSearch()`), so it has a precedent; the cost is memory and load time on a large lineup on a 512 MB Stick. `hide`: hide the rail and the "Starts with" category on Live TV, which removes the control. `search`: send the letter as `/Items` `searchTerm`, which matches anywhere in a name, so it is not a letter filter.

**Closes when** a letter on the Channels tab shows only channels whose names start with it, or the control is gone from Live TV, checked on a server with Live TV and covered by a spec.

**Not checked:** what `SortName` holds for channels that have numbers (the fixture's have none), and whether servers before 12.4 behave the same. What the tab shows under a letter on a device. How many channels a real lineup has, which sizes the `client` cost.

#### Sorts and filters for both Live TV tabs: the guide has no sort, the Channels tab one `[fid: live-tv-tabs-sort-and-filter]` `[captured 2026-11-26]` `[touches: source/GridView/LiveTVPresenter.bs#getOptions, components/liveTv/schedule.bs]`

Both Live TV tabs are wanted with more sorts and filters (decided 2026-11-26 while closing #1427). Today the Channels tab offers Title and All or Favorites (`LiveTVPresenter.getOptions()`), and the TV Guide offers no sort: it always sends `LoadChannelsTask`'s `sortField` and `sortAscending` defaults, which #1427 kept as the guide's sort inputs.

What the server allows: `/LiveTv/Channels` takes `sortBy`, `sortOrder`, `isFavorite`, `enableFavoriteSorting` and the content flags `isMovie`, `isSeries`, `isNews`, `isKids` and `isSports` (10.7.0, 10.11.9 and 12.2 specs), and no name filter, so a letter needs `/Items` (see `live-tv-channels-letter-never-filters`). A guide sort is passed through `m.channelQuery` in `schedule.bs`, and needs a decision on `LoadChannelsTask` moving each page's favorites to the top, which a chosen sort would contradict. Filter categories for Live TV belong with #1440's per-library choice; the guide's sort and that favorites rule are this entry.

#### Gate the OSD speed setting (#1316) by device and audio path, from the SyncPlay speed measurements `[fid: osd-speed-setting-per-device-gate]` `[captured 2026-11-27]` `[project: playback-settings]`

Issue #1316 asks for a playback speed setting in the OSD. The SyncPlay speed spike measured what the Roku media player does with a rate (2026-11-26, Roku OS 16.0.4, local 12.4 server), and those numbers bear on the setting even though speed was ruled out as a SyncPlay correction tool:

- Stereo AAC (direct play and HLS transcode) honors 0.75 to 1.25 on a Stick 4K and an Ultra, within 0.25%.
- An Ultra passing AC3 or EAC3 5.1 through to the TV does not honor it: 0.95 and 1.05 played as 0.87 to 1.14, with sound up to 1.2 s off the picture.
- A low-end Stick accepts the write and keeps playing at 1.000 on every stream tried.
- Each rate change costs about 100 to 350 ms of playback on a direct-play stream.

So the setting would need a per-device and per-audio-path gate (offer it only where the rate takes effect, or force a stereo transcode when it is chosen). Not checked: 4K HEVC, Stick 4K surround passthrough, a listening test. Decide whether to post these figures on the issue (the operator's call), then design the gate. Closes with the setting built with its gate, or the issue closed with the reason.

#### Search results and the details-screen extras rows keep a stale watch badge after Disable Unwatched Episode Count changes `[fid: watch-badge-sync-search-extras]` `[captured 2026-11-27]` `[touches: components/search/SearchScreen.bs#onSettingsChanged (new), components/ItemDetails.bs#onSettingsChanged, tests/rta/specs/settings-reach-screen.spec.js]`

The fix for #1425 redraws the watch badge on cells already on screen when Disable Unwatched Episode Count (`uiTvShowsDisableUnwatchedCount`) changes, but only on library grids (`BaseGridView`) and Home's rows (`Home.onSettingsChanged`). Search results (`SearchRow`, on `SearchScreen`) and the extras rows on a details screen (`ExtrasRowList`, on `ItemDetails`) draw `BrowseRowItem` cells. Their content roots get the `watchBadgeHidden` field from `initTextureManager` (`watchBadge.attach`), and the cells observe it, but neither screen calls `watchBadge.sync`. So a cell there keeps its old badge after the setting changes in Settings, until it is bound again. Not measured on a device; reasoned from the code.

Check one thing on a device first. `SearchRow` gives the list a new content root on each search, and `JRRowItem.setupTextureObserver` keeps the first root it saw (`if isValid(m.contentRoot) then return`). If the `RowList` keeps its cells when its content is replaced, those cells observe an old root, so a sync on the current root reaches none of them; the texture fields would share the gap. Not checked either way.

To close: call `watchBadge.sync` on the list's content root from `SearchScreen.onSettingsChanged` and `ItemDetails.onSettingsChanged` when the names include the setting, after a second search on a device shows the cells follow the new root (or after fixing the latch if they do not), and add the case to `tests/rta/specs/settings-reach-screen.spec.js`.

#### A guide filter changed while the library is covered never reaches the guide `[fid: guide-filter-lost-when-covered]` `[captured 2026-11-30]` `[touches: components/ItemGrid/BaseGridView.bs#showTVGuide, components/ItemGrid/BaseGridView.bs#applyFilters, components/ItemGrid/BaseGridView.bs#onFilterChecklistClosed]`

When a screen covers the library while the guide's Filter checklist is open, `JRScreen.hideCovered()` closes the checklist with `externallyCancelled` set. `BaseGridView.onFilterChecklistClosed()` then saves the filter and sets `m.isFilterReloadDue`. On return, `onScreenShown()` calls `reloadGridItems()` and `loadView()`, which rereads `m.filters` and redraws the chips. It then calls `showTVGuide()`, which returns early for an existing guide, so `m.tvGuide.filter` is never set. The chip shows the new filter while the guide lists the old channels.

Design cause: the guide's `filter` is a copy of `m.filters` (through `guideFilter()`). Only `showTVGuide()` (on create) and `applyFilters()` write it. `loadView()` rereads the one source but never updates the copy.

Options:

- `sync` (recommended): `showTVGuide()` sets `m.tvGuide.filter = guideFilter()` on an existing guide before it returns, and `applyFilters()` drops its own write, so one writer refreshes the copy on every load. `channelFilterSet()` ignores an unchanged filter, so this adds no load. Risk: a favorite change and a filter change together load the guide twice, and the filter change wins (the focus goes to the top).
- `onshow`: set the filter in `onScreenShown()` when `m.isFilterReloadDue` is set and the guide exists. Rejected: it adds a third writer, and the copy can still drift.

Test: an RTA case that opens the guide's Filter checklist, ticks Favorites, covers the library (a deep link over ECP), presses Back and expects only favorites.

History: the deferred-filter path came with `31006879` (#1398), and the early return dates from `ae22eeef`. Found while reviewing PR #1477, read from code on 2026-11-30, not reproduced on a device. Why not now: it is on `main`, not in #1477's scope, and its test needs a new deep-link RTA case.

Not checked: that a deep link is actually routed while a checklist is open; how often this happens on real devices.

#### TV guide rows past the schedule's end can say Loading while another row says No schedule information `[fid: guide-rows-loading-past-schedule]` `[captured 2026-11-30]` `[touches: components/liveTv/schedule.bs#updateNoProgramsText]`

On a Stick 4K against the local 12.4 guide fixture (2026-11-30, 8 s after a favorites refresh), the cells past the last program (7 pm) read "Loading…" on rows 1 to 3 while row 0 read "No schedule information". `Schedule.updateNoProgramsText` sets one `channelNoDataText` for the whole grid, so the mixed text suggests the `TimeGrid` shows it per row from some other state. A row that says "Loading…" for data that will never come misleads the viewer.

Why not now: seen once, not reproduced, and not caused by the refresh work. To close: reproduce with the guide fixture (programs end a few hours out), find which state picks each row's text, and make rows with no data left to load say "No schedule information".

Not checked: whether it happens without a refresh, and whether it clears on its own.

#### The guide's catch-up to now is untested when the row's programs have not loaded `[fid: guide-catch-up-unloaded-row-untested]` `[captured 2026-11-30]` `[touches: components/liveTv/schedule.bs#catchUpToNow, components/liveTv/schedule.bs#applyRefocusProgram]`

`Schedule.catchUpToNow()` moves a guide whose focused program has ended to the program on now. When that row's programs are not loaded yet, it parks the jump in `m.refocusProgram`, and `Schedule.applyRefocusProgram()` finishes it when the block lands. That branch has no device test: in the long run on 2026-11-30 (Stick 4K, local 12.4 guide fixture, branch `fix/guide-follows-clock`), the next program was already loaded, so the jump happened at once. The favorites refresh with an ended program (`Schedule.refreshChannels()`) was not run on a device either, and neither was the landing on the next program when the channel has nothing on now (`guidePrograms.programIndexFrom()`, unit-tested only), nor the edge-only move of a row without programs (`guidePrograms.catchUpTarget()`, unit-tested only): the local guide fixture has no hole in its programs and no channel without them. The catch-up itself passed on the device (2026-11-30, local 12.4 with the fixture): with the program on now focused on row 1 and Settings over the guide across the top of the hour, the focus, the half-hour left edge and the header strip landed on the next program.

Why not now: reaching it needs a watch long enough to pass the loaded block, on a guide whose programs span the whole watch. To close: a device run that returns to the guide after the loaded programs run out, with a screenshot showing the focus and the header strip on the program on now. For the hole and the empty row, a guide fixture with a gap at the current time and a channel with no programs.

#### A library grid cell can keep its placeholder visible under a loaded poster `[fid: grid-cell-placeholder-stays-under-loaded-poster]` `[captured 2026-12-07]` `[prompt: /snag A library grid cell keeps its placeholder visible under a loaded poster (GridItem.onPosterLoadStatusChanged)]` `[touches: components/ItemGrid/GridItem.bs#onPosterLoadStatusChanged, components/ItemGrid/GridItem.bs#reloadGridTexture]` `[pinned]`

A library grid cell can keep its placeholder visible under a poster that has loaded. Live reads on 2026-12-06 on the main test Roku (a Streaming Stick 4K), on the Movies library's Favorites view against the RTA test server: tile 0 read `#itemPoster.loadStatus` "ready" with `#placeholder.visible` false, while tiles 1 and 2 read "ready" with a `uri` set but `#placeholder.visible` true and `#placeholder.itemType` "", unchanged across about 25 s of polling. `GridItem.onPosterLoadStatusChanged()` hides the placeholder when the poster turns ready, so for those cells it either did not run or returned early; its `if m.isTextureUnloaded then return` around a texture unload and reload (`unloadGridTexture()`, `reloadGridTexture()`) is one candidate, not confirmed.

What it costs: the placeholder is declared before the poster in `GridItem.xml`, so an opaque poster hides it, but a poster with transparent areas (an `RGBA` PNG such as the test server's Coffee Run poster) would show it through, and `cellLoad`'s ledger may count the cell as still loading. The store capture's artwork wait stopped trusting the placeholder for this reason (it counts a ready poster with a `uri` as painted).

Why not now: the cause needs a device reproduction and the texture manager's sequence read through, which is its own investigation. Not checked: which sequence leaves it visible; whether `JRRowItem`, which mirrors this state machine, has the same slip; whether a transparent poster shows it on screen. Closes when the cause is named, fixed with a test that fails first, and a cell that reloads its texture ends with the placeholder hidden.

#### The router removes a closing view without moving focus, so a key sent then reaches no handler `[fid: router-close-leaves-focus-on-removed-view]` `[captured 2026-12-13]` `[touches: components/JRScreen.bs#beforeViewClose]`

The vendored router removes a closing view from the tree without moving focus first (`sgrouter_closeView`, after the view's `_beforeViewClose`), so a key sent in that window goes to a focused node outside the scene and reaches no handler. Measured 2026-12-13 on the main test device: a burst of two Backs from details lost the second in 6 of 16 rounds, with no app handler or `JRScene` seeing it. The app now works around it in `JRScreen.beforeViewClose()` (clear the held node, then focus the scene), so this is a watch, not a bug in JellyRock. Not now: posting the report is public and waits for the operator's yes. Action: report it upstream with a minimal reproduction (a view closed by `goBack` while it holds focus, and a key sent before the next view takes focus); when the router moves focus itself, drop the workaround and re-run the burst probe.

#### Some user settings take effect only after a restart, so a page menu cannot offer them and tests must restart to change them `[fid: every-setting-applies-live]` `[captured 2026-12-15]` `[touches: components/data/jellyfin/JellyfinUserSettings.bs, components/JRScreen.bs, settings/settings.json]`

Some user settings still take effect only at sign-in or after a restart, so they cannot be offered on a page's settings menu (ADR 0062) and an on-device test can change them only by seeding the registry and cold-starting the app. Every user setting should apply live, as `itemGridShowTitles` and the library display settings already do, whether or not any page menu shows it today, so the app has one model for settings and the RTA harness can arrange every one without a restart.

Found 2026-12-15 while classifying, for the cold-start work in `[fid: rta-cold-starts-forced-by-settings]`, when the app reads each setting the RTA specs put in place. Read only at sign-in or by a node that lives for the session: the theme keys (`uiTheme` and the seven `uiThemeColor*` keys, copied into `m.global.constants` by `applyThemeColorOverrides()`, which only `user.Login` and the Settings screen's own handlers call), `uiHomeUseWebArrangement` (`user.LoadUserPreferences`), `translationLocale` (read from the registry by `translateLocale()` at sign-in, not from the node), and the scene backdrop mode cached by `JRScene.currentBackdropMode` until `refreshBackdropSetting()` runs. Settings Home reads when it is built (`uiRowLayout`, `homeSection*`) reach an open Home only after it is covered and shown again, because `JRScreen` delivers `onSettingsChanged` only in `onViewResume`.

To close it: for each user setting in `settings/settings.json`, name the reader and make a change to the settings node reach it on the screen in view (an observer on `m.global.user.settings`, or a `deliverSettingsChanges()` path for the screen on top), then move it from the RTA start key to the harness's live-settings table in `tests/rta/lib/launch.js`. Language may stay a sign-in setting if a live switch cannot redraw every string; record that as a decision.

#### Home's tab code branches once per tab in three places; make it one tab table before a Genres tab lands `[fid: home-tabs-table]` `[captured 2026-12-16]` `[touches: components/home/Home.bs#onTabChanged, components/home/Home.bs#destroyActiveContent, components/home/Home.bs#refresh]` `[related: fid:home-readiness-one-rule-favorites]`

Home builds a separate row-list component per tab, and its tab code branches once per tab in three places: `onTabChanged()` (create, id, observers, first load, focus), `destroyActiveContent()` (teardown) and `refresh()` (the reload on return). A third tab (Genres, planned) adds a branch to each, and the three can drift.

Found 2026-12-16 while planning `[fid: home-readiness-one-rule-favorites]`, whose `shared` choice gives the RTA harness one Home tab table and gives `HomeRows` and `FavoritesRows` one shared readiness helper; the app's tab code stays per-tab because it is shipped behavior, so it gets its own PR.

To close: one table in `Home.bs` per tab (component, id, load call, refresh call), with `onTabChanged()`, `destroyActiveContent()` and `refresh()` reading it, and the harness's Home tab table in `tests/rta/lib/home-list.js` kept in step. Genres may come in both shapes (rows, or a grid like a library's Genres view) behind a user setting; a grid shape would reuse `BaseGridView`, whose readiness is `loadState` rather than the screen-load ledger, so that is the point to weigh `unify-grids` (library tabs moving onto the ledger) and to give each harness tab row its own readiness reader.

### source

#### `inferServerUrl` (in `source/utils/misc.bs`, called from `loginRouter.bs` `onServerSubmitted` — its only call site) runs a synchronous `roUrlTransfer` probe loop up to 15 seconds during server connect. **Corrected 2026-08-15: this blocks the MAIN thread, not the render thread.** `onServerSubmitted` is reached through `handlePreLoginIntent`, which `main.bs`'s event loop dispatches, and `loginRouter.bs` is main-thread code throughout (its own header says so). The original entry named the render thread and a line number that had drifted. Same *synchronous-probe* class as #550 `A2` (fixed for the deep-link server-switch probe via `ServerReachableTask`), but a different thread, so the severity argument differs: it stalls the app's event loop rather than the render thread's frame loop. Out of scope for the current navigation-hardening project (migration cleanup not surfaced by the #550 review). Fix: move the probe to a Task like `ServerReachableTask`. The `preLogin` ledger now measures this span as the `infer` fill, so the 15 s ceiling is observable rather than theoretical. `[fid: infer-server-url-synchronous]` `[captured 2026-08-15]` `[touches: source/utils/misc.bs#inferServerUrl, source/loginRouter.bs#onServerSubmitted]`

#### Confirm (and if real, remove) the duplicate `ServerInfo()` round trip at cold start. `[fid: duplicate-server-info-cold-start]` `[captured 2026-08-15]`

Reading `beginLogin()` says the saved-server path calls `/system/info/public` TWICE: `server.UpdateURL()` → `server.Populate()` → `ServerInfo()`, and then `beginLogin` calls `ServerInfo()` again for the `.Error` check. Unconfirmed on the wire — the bootstrap's sync calls go through `roUrlTransfer` directly and emit no `[http]` log line, and the `preLogin` ledger publishes only its SLOWEST fill, so on a LAN both `serverConnect` and `serverInfo` (~30 ms each) sit far under `userLoad` and never surface. Settle it with a console probe (`npm run measure -- --deploy --measurement item-grid -n 1` dumps the timestamped window), and if confirmed, have `beginLogin` read the result `Populate` already fetched instead of re-fetching. Costs one avoidable round trip on every cold start, and doubles on a WAN server where round trips stop being cheap.

#### Queue-aware multi-item casting `[fid: queue-aware-multi-item-casting]` `[captured 2026-07-13]` `[touches: source/remotecontrol/remoteDispatch.bs#dispatchPlay, components/manager/QueueManager.bs]`

(remote control #666 follow-up): a Jellyfin `Play` carries the full `ItemIds` list + `StartIndex` + `StartPositionTicks` + `PlayCommand`, but #666 casts only the single `itemIds[startIndex]` via the deep-link seam (`remoteDispatch.dispatchPlay`). Consume the whole list to seed the queue, honor `StartPositionTicks`, and implement `PlayNext`/`PlayLast` semantics (`queueMode` is already parsed by `remoteCommand.playCommandToQueueMode` but ignored) — likely `QueueManager.insertNext`/`push` helpers. Fixes casting a music album (currently plays only track 1). Epic #669.

#### Cast command expansion — player-integrated `[fid: cast-commands-player-integrated]` `[captured 2026-07-13]` `[touches: source/utils/deviceCapabilities.bs#getSupportedRemoteCommands]`

(remote control #666 follow-up): advertise + handle more `GeneralCommandType`s that need player/Live-TV integration — `SetAudioStreamIndex`/`SetSubtitleStreamIndex` (remote audio/subtitle switching during playback, via the player's existing track APIs) and `ChannelUp`/`ChannelDown` (+ a `/guide` route for `Guide`) for Live TV. Add each to `getSupportedRemoteCommands` and a dispatch handler. #666 ships nav + messaging only (`GoHome`/`GoToSearch`/`GoToSettings`/`Back`/`DisplayMessage`). Epic #669.

#### Cast command expansion — platform + ECP `[fid: cast-commands-platform-ecp]` `[captured 2026-07-13]`

(remote control #666 follow-up): (a) `SetVolume`/`VolumeUp`/`VolumeDown`/`Mute` — a streaming player has no system-volume API, but a **Roku TV** exposes more OS surface; investigate whether volume is controllable there before advertising it. (b) directional D-pad (`MoveUp/Down/Left/Right`, `Select`, `PageUp/Down`) + `SendKey`/`SendString`/`TakeScreenshot` — not injectable into the SceneGraph focus from inside the app, but doable via **ECP** (as the RTA tests do); would need the companion plugin to send ECP `keypress`, reusing the paired Roku's address and the sender that `PhantomSessionController` already uses for the cold-launch wake (ADR 0023). It works only where the server reaches the Roku on the LAN. Also fold `SetShuffleQueue`/`SetRepeatMode` into the queue-aware casting followup above.

#### Cast `DisplayMessage` — resolve the sender name `[fid: cast-display-message-sender-name]` `[captured 2026-07-13]` `[touches: source/remotecontrol/remoteCommand.bs#parseGeneralCommand, locale/custom/en_US.json]`

(remote control #666 follow-up): the persistent-message dialog uses a static provenance title (`LabelCastMessage` = "Message from another device"). Resolve the command's `ControllingUserId` → username for "Message from `<name>`" (e.g. "Message from Dad"). A regular user often can't `GET /Users/{otherId}`, so match against the public-users list (`GetPublicUsers`) instead, off the main thread (the `RemoteControlTask` receiver enriches the command before marshalling, or a cached id→name map). Short-circuit the self-cast case via `m.global.user`. Fall back to the static title when unresolved (hidden user / fetch fails). Needs `ControllingUserId` captured in `remoteCommand.parseGeneralCommand` + a `LabelCastMessageFrom` = "Message from {0}" key. Epic #669.

#### Cast list shows the Roku MODEL name, not the friendly name `[fid: cast-list-shows-roku-model-name]` `[captured 2026-07-21]` `[touches: source/utils/globals.bs#SaveDeviceToGlobal]`

(cold-cast producer #668 follow-up): every JellyRock session (live receiver + closed-app phantom) surfaces in the web cast list as `getModelDisplayName()` + `(GetModel())` — e.g. "Roku Ultra (4800X)" — because that's the auth header's `Device=` field (`buildAuthHeader()` in `source/api/baseRequest.bs`, `globalDevice.name` = `getModelDisplayName()` in `SaveDeviceToGlobal()`, `source/utils/globals.bs`). Optional UX polish for multi-Roku households: prefer the user's friendly name ("Living Room"). The correct fix is **app-wide** — change the auth `Device=` header — so the open session and the phantom keep ONE continuous name; sending `friendlyName` only in the `/pair` payload would make the phantom's cast-list name flicker vs the open app across the open/closed swap. Out of scope for #668 (the `"JellyRock"` constant fallback at `PhantomSessionService.cs:255` essentially never shows — a session always carries the model name). Epic #669.

#### Verify the `hls` / `ism` / `dash` entries in the DIRECT-PLAY profile — do they ever match a real library item? `[fid: direct-play-hls-ism-dash-entries]` `[captured 2026-08-30]`

The AUDIO half of this followup shipped in #870: the profile was putting `codec` names in a field Jellyfin matches against `MediaSource.Container`, `m4a` / `m4b` were absent entirely, and 196 of 15,364 tracks were transcoding for `ContainerNotSupported` as a result. What remains is the VIDEO half. Half of it is now measured: on both a Stick 4K and an Ultra (2026-08-30) [`GetDirectPlayProfiles`](../source/utils/deviceCapabilities.bs) emits non-empty `hls`, `ism` and `dash` rows, so Roku's `CanDecodeVideo` does accept those container strings — that part is settled. What is still NOT verified is the Jellyfin side: whether the server ever reports `hls` / `ism` / `dash` as a `MediaSource.Container` for a library item, or whether those three rows are dead weight that has never matched anything. Settle it the same way the audio half was settled — aggregate `MediaSources.Container` across the video libraries and see whether the value ever appears.

#### The video-level probe ladders went from decorative to load-bearing — pick the ceilings deliberately. `[fid: video-probe-ladders-ceilings]` `[captured 2026-08-29]`

[`getCodecProfiles`](../source/utils/deviceCapabilities.bs) probes fixed level lists — `h264Levels = ["4.1", "4.2"]`, `hevcLevels` / `av1Levels = ["4.1", "5.0", "5.1"]` — and advertises the highest rung `CanDecodeVideo` accepted as the `LessThanEqual VideoLevel`. Before #868 the AV1 condition never bound (it shipped `120 * level`, so `LessThanEqual 612` passed every AV1 stream in existence), so that ladder's top rung was inert. Now that the scale is right, AV1 content above level 5.1 transcodes on a device that only probes to 5.1 — even if it could decode higher. The same shape is already latent for `h264` (ladder stops at 4.2, so `h264` 5.x transcodes) and `hevc` (stops at 5.1); #868 didn't introduce it, but it made it real for AV1 without anyone choosing the ceiling. Small blast radius — AV1 above 5.1 is rare — but settle whether the ladders should extend upward (probe 6.x) or whether the top rungs genuinely are the hardware ceiling on current Roku models. Nothing measures this today: `CanDecodeVideo` is the only oracle, and we only ask it about rungs we already listed. Raised reviewing #868.

#### Promote the device-profile A/B harness to `scripts/`. `[fid: device-profile-ab-harness-to-scripts]` `[captured 2026-08-29]`

Proven 2026-08-29 verifying #868: `/Items/{id}/PlaybackInfo` takes the `DeviceProfile` in the REQUEST BODY and returns the server's direct play versus transcode decision, so any profile change can be diffed against a real library with two POSTs per item and no sideload. Transcode reasons are in the `TranscodingUrl` query string — there is NO `TranscodeReasons` field on the media source object, which is a dead end worth not rediscovering. It found what nothing else could: zero decision changes across 33 `(codec, level)` buckets on a 5147-item library, plus a reproduction of all three of #868's failure modes on a live server by varying one condition. **Two named consumers already**: the audio direct-play container question above (which needs exactly this to settle whether `m4a` / `alac` match), and every future device-profile edit, none of which has any regression gate today. Shape: a dev-only script alongside `device:check`, taking server URL + credentials from `.env`, with a `--profile-a/--profile-b` diff mode and a captured-profile fixture so it can run without a Roku. Not CI-able (needs a live server with real media), which is exactly why it should be one command instead of rebuilt each time.

#### Convert `main.bs`'s post-`show()` `print`s to `m.log.*` `[fid: main-bs-prints-to-m-log]` `[captured 2026-08-02]` `[touches: source/main.bs]` `[ride-along]`

(log-manager-init follow-up): proven viable on device (Streaming Stick 4K, OS 15.2.4) — `m.global.rLog` is live immediately after `m.screen.show()` (3/3 cold starts, `show()` blocks until `JRScene.init` completes), and the `roku-log` BSC plugin *does* transform call sites in `source/main.bs` (pkg-path injected in the transpiled output, so `bsconfig-prod`'s `strip` applies there too). Scope is **post-`show()` only** — everything up to and including `setGlobals()` must stay `print`, because the log manager cannot exist before `show()` (`log_Log`'s init creates a `Timer`, which fails on the main thread pre-show). That covers the whole event loop, where most of main's prints live. Deferred from the log-manager-init PR to keep that fix isolated; blocked on nothing.

#### Tell the user when the server can't provide the fallback font `[fid: server-cannot-provide-fallback-font]` `[captured 2026-08-21]` `[touches: source/main.bs#handleFontDownloadCompletion]`

(#582 crash-fix follow-up): `FontDownloadTask` sets `errorMessage` to `Server does not support fallback fonts`, and `handleFontDownloadCompletion()` (`source/main.bs`) only `print`s it before booting Home with `uiFontFallback` still reading ON in Settings. That silence was unreachable until now — on those servers the guard *crashed* in `FontDownloadTask.downloadFallbackFont()` instead of taking this branch, so #841 is what turns it into real user-visible behavior. Fix shape: surface a toast (or a settings-level hint) for the *server does not support* reason specifically, kept distinct from a transient download failure (a URL we can't build, a font list we can't parse, a file that never lands), which shouldn't nag. Raised in review of #841.

#### Quick Connect's 10.7-only `Error`-field branch is schema-derived, not probed `[fid: quick-connect-error-field-unprobed]` `[captured 2026-08-24]`

(#847 follow-up): `quickConnectPollOutcome` (`source/utils/quickConnect.bs`) treats a non-empty `QuickConnectResult.Error` on a 200 as a terminal failure, because 10.7.0's spec fingerprint declares the field and 10.8.0's does not. What is established is that the field EXISTS on 10.7 — not when the server populates it. No 10.7 server was reachable to probe. If 10.7 sets it on an ordinary not-yet-approved poll, Quick Connect there ends after three polls with "try again shortly" instead of waiting for the user to approve. That is bounded and reported where the old behavior was an unbounded silent spinner, so it is the safer direction to be wrong in — but it is still wrong, and it is the first thing to check if Quick Connect is reported broken on 10.7. Settle it by probing a real 10.7 server (or reading the 10.7 `QuickConnectController` source) rather than the spec alone.

#### App-wide logging audit, and the diagnostics capture it gates. `[fid: app-wide-logging-audit]` `[captured 2026-09-01]` `[project: logging-audit]`

Production builds STRIP every `m.log.*` call (`bsconfig-prod.json` `"strip": true`) and effectively nobody runs dev builds, so no failure a user hits is recoverable afterwards — which is why the playback-error dialog carries its own diagnostics ([`error-details-are-the-telemetry-channel`](decisions.md)). A logger-fed ring buffer was the general answer and is blocked on this audit: `error` conflates internal invariant assertions ("`m.scene` is invalid!") with real user-facing failures, per-tile trickplay errors arrive in floods that would evict a fixed-size ring, and the two most valuable playback lines ("Direct play failed; falling back to transcode", the DoVi buffer overflow) are `warn` — so an error-only capture would miss them. Decide between a plugin rewrite (prod rewrites `error`/`warn` into `diagnostics.record` instead of deleting) and curated explicit calls AFTER the audit. Needs redaction too: `url` is passed straight into log args today. Project-shaped — start with `/start-project` from a fresh session.

#### The subtitle language picker shows two pairs of identical rows for Chinese `[fid: subtitle-picker-duplicate-chinese-rows]` `[captured 2026-09-14]` `[touches: source/utils/remoteSubtitles.bs#cultureOptions, tests/source/unit/utils/remoteSubtitlesResults.spec.bs]` `[ride-along]`

(#750 follow-up). Verified against Jellyfin's own culture table (`Emby.Server.Implementations/Localization/iso6392.txt` at v10.11.0): `zh-cn` and `zh-hans` both carry the `DisplayName` "Chinese (Simplified)", and `zh-tw` and `zh-hant` both carry "Chinese (Traditional)" — so `remoteSubtitles.cultureOptions()` emits four rows reading as two, plus a separate `ze` row reading "Chinese (Bilingual)". They are not duplicates to collapse: the codes are distinct and reach the provider distinctly, so a user picking the "wrong" one of a pair may get a different result set with no way to tell which they chose. This is the same class of problem `subtitleDropdownEntries()` already solves for tracks — make the row say what distinguishes it. **Fix shape:** in `cultureOptions()`, detect display-name collisions across the mapped set and disambiguate the colliding rows by appending their code ("Chinese (Simplified) · `zh-cn`"), leaving every non-colliding row untouched — the same "only mark what needs marking" rule the track dropdown uses. Cheap to test: the collision set is fixed per server and the function is already pure and unit-tested.

#### roku-log prints a `LongInteger` or `Double` argument as an empty string `[fid: roku-log-longinteger-double-empty]` `[captured 2026-09-19]` `[touches: source/logging/Logger.bs#toString, tests/source/unit/logging/LogManager.spec.bs]` `[ride-along]`

**The logger prints a `LongInteger` or `Double` argument as an empty string**, so any `m.log` value that is a tick count or the Video node's `position` (a Double) logs blank unless the caller `.toStr()`s it (`Logger.toString` in `source/logging/Logger.bs` handles Integer, Float, String, Boolean, node and AA only). Still blank as of 2026-09-19: `VideoPlayerView`'s "Subtitle change requires stream reload" and "Audio index changed by user" (`position`), and `LoadVideoContentTask`'s "Playback position resolved" (`startingPoint`). **Fix shape:** one change to `Logger.toString`, test-first in `tests/source/unit/logging/LogManager.spec.bs`, rather than `.toStr()` at each call site. The logger is owned code since #986 (ADR 0054), so it is edited in place.

#### Triage the Hint-severity diagnostics every bsconfig reports `[fid: bsconfig-hint-diagnostics-triage]` `[captured 2026-09-21]`

(edits span `source/` and `components/`): bslint `type-reassignment` (195–200 per config) and BSC `overrides-ancestor-function` (49). Both rules predate the alpha.53 bump that surfaced the `bsconfig` warnings — compare counts against alpha.52 first to see whether the bump added instances, then fix each or silence it deliberately.

#### A merged language-filter option takes its label from whichever ISO 639-2 spelling the server listed FIRST `[fid: merged-language-filter-label-first-spelling]` `[captured 2026-09-22]` `[touches: source/utils/languageFilters.bs#optionsFrom, tests/source/unit/utils/languageFilters.spec.bs]`

**A merged language-filter option takes its label from whichever ISO 639-2 spelling the server listed FIRST**, so a library carrying two spellings that resolve to different names gets an order-dependent label. `languageFilters.optionsFrom()` groups by `languageBaseCode()` but resolves the title from the member code, and the first one into the group wins. Latent rather than observed: every alias pair in the 52 codes the local fixture reports (measured 2026-09-22) resolves identically, so no such pair exists there. **The obvious fix is wrong — it was tried on device and reverted.** Resolving the title from the folded BASE code turns "Afar" into a bare `aa`, because `languageEnglishFallbacks` is keyed on the 3-letter forms (`aar` → "Afar") while `languageBaseCode()` folds those to a 2-letter base that no name table carries. A correct fix picks deterministically among the group's own members — sort the codes and take the first that resolves to a real name, falling back to the base — rather than collapsing the resolve call.

#### Every cold launch logs `BRIGHTSCRIPT: ERROR: ParseJSON: Data is empty` from the vendored `rr/Requests.brs`, and nobody knows which request sends the empty body. `[fid: parsejson-data-empty-cold-launch]` `[captured 2026-09-23]`

Seen once per launch, 6/6 on `main` and 6/6 on a branch (Stick 4K, BATCAVE, 2026-09-22), so it predates the latest-rows migration it was found beside. Either a real request is answering with an empty body and being parsed anyway, or it is noise that trains readers to skip `BRIGHTSCRIPT: ERROR` lines — which is the worse outcome, because it degrades every future log read. **Next step:** find the caller. Log the URL when `rr` hits the empty-body parse, then decide whether that endpoint should skip parsing (e.g. a 204) or has a real bug.

#### Decide the "DTS" choice in Preferred Surround Codec `[fid: dts-choice-preferred-surround-codec]` `[captured 2026-10-01]` `[touches: locale/custom/en_US.json]`

(`playbackPreferredMultichannelCodec`). Since `audio-profile-documented-and-reported` it has no effect: `buildVideoTranscodingAudioCodecsForContainer` never offers `dts`, and `resolveMultichannelSurroundTarget` already turned the preference into `eac3`. Its premise, that the server cannot encode DTS, was verified only on 10.11 (`docs/decisions.md`). **Next step:** re-check a DTS transcode target on 12.x; if it still yields no audio, retire the option with a registry migration of saved `dts` values and fix the setting's description, which still offers DTS "for systems that prefer it".

Found again 2026-10-29 while writing the Surround sound feature page. The setting governs only the codec of a server conversion; DTS passthrough for a DTS track played as it is (`getActualCodecSupport`, up to 5.1) is a separate path, unaffected, and must stay. Options: `drop-dts` (remove the option, reword the description to `eac3` or `ac3`, migrate a saved `dts` to `eac3` with a real-registry integration test per `/new-migration`, remove the unused `LabelDts` string, regenerate `app-settings.md`; nothing audible changes, since a DTS pick already gets `eac3`) or `reword` (keep the option and say it falls back to `eac3`; the menu still offers a choice that does nothing). Recommended: `drop-dts`, in its own fix PR. Not checked: What the Settings screen shows for a saved value that is no longer an option, which decides whether removing the option needs the migration or only benefits from it. No device run (npm run device:check not run).

#### Measure 7.1 DTS-HD without `DTS:X` `[fid: dts-hd-71-without-dts-x]` `[captured 2026-10-01]`

before treating the 6-channel DTS cap as settled. `DTS_MAX_DIRECT_PLAY_CHANNELS` caps DTS direct play at 6 channels per Roku's spec, after a DTS-HD MA + `DTS:X` 7.1 track failed on a Roku Ultra `4850X` (2026-10-01). Whether plain 7.1 DTS-HD MA also fails is unmeasured. The maintainer's library has such a file (DTS-HD MA 7.1 default, eac3 5.1, AV1 Dolby Vision), and AV1 Dolby Vision direct-plays on that Ultra (measured 2026-10-01). **Next step:** play it on its DTS track in the prod app, which still has the old profile, and record whether it starts and has sound. If it does, decide whether the cap should be narrowed to `DTS:X`; that would match on Jellyfin's audio profile label, not a channel count.

#### Cold start loads translations twice `[fid: cold-start-loads-translations-twice]` `[captured 2026-10-10]`

`Main()` in `source/main.bs` calls `loadTranslations(resolveTranslationLocale())` before the scene exists, and `reenterLogin()` in `source/loginRouter.bs` calls it again with the same pre-login locale moments later. So a cold start reads and parses `en_US.json`, and the active locale file, twice.

Not investigated: whether the early load in `Main()` is needed for strings shown before `reenterLogin()` runs (migrations, the scene's init). Not fixed now because that needs a device check of the launch path. Closes when one of the two loads is removed with that check done, or the double load is shown to be needed and the reason is written beside it.

Found 2026-10-10 by the `translations.md` fact-check (docs-voice project, session 9).

#### `TRANSCODE_CAUSE_STEREO_CAPPED_CODECS` hand-copies `getStereoOutputCodecs()`, and nothing checks the two agree `[fid: transcode-cause-stereo-codecs-hand-copy]` `[captured 2026-10-12]`

`TRANSCODE_CAUSE_STEREO_CAPPED_CODECS` in `source/utils/transcodeCause.bs` is a hand-written string of the codec list `getStereoOutputCodecs()` returns in `source/utils/deviceCapabilities.bs`. The two hold the same eight codecs on 2026-10-12, but nothing checks that they stay equal, so a codec added to one list silently drifts from the other and the explanation `transcodeCause.bs` gives stops matching what the device profile caps. Found in the docs-voice comment pass (batch 5, recorded at batch 6's PR). Not fixed now: closing it is a code change with a test (derive the constant from `getStereoOutputCodecs()`, or a unit test asserting the two agree), outside a comment-only PR. Closes when one list is derived from the other or a test holds them equal.

#### A tile's `JellyfinBaseItem` costs about 1.5 ms to build on a Task, so large rows are slow and search caps each read at 50 `[fid: lean-tile-node-cost]` `[captured 2026-10-17]`

Every tile in the app is a `JellyfinBaseItem` (167 interface fields) built on a Task by `JellyfinDataTransformer.transformBaseItem()`, and building one is the dominant cost of a large row. Measured 2026-10-17 on a Stick 4K (Jellyfin 12.1, search for "a", 100 items per read, 698 items, temporary timers in a throwaway build): network for the seven pipelined search reads about 240 ms, converting the items about 1650 ms, the handoff to the render thread about 250 ms, `SearchRow`'s row build about 80 ms more than at 50 per read. Reading the server version once instead of per item (`transform-base-item-per-item-crossing`) brought conversion to about 1290 ms, so about 1.85 ms per item remains. A 200-node benchmark on the Task thread: creating an empty `JellyfinBaseItem` about 0.7 ms, writing its 81 fields one by one about 0.8 ms more, one `setFields()` call instead saved about 10%, a plain `ContentNode` about 0.03 ms. So the cost is the node, not the writes' batching.

Because of it, search caps each read at `SEARCH_READ_LIMIT` = 50 (#1216, one read per type: 100 cost about +0.7 s for "a" on the Stick 4K and about +0.6 s on a 512 MB Stick, measured 2026-10-18; `search-row-paging` has the numbers and the other way to longer rows), and Home rows default to 32 (`HOME_ROW_LIMIT_DEFAULT`). The TV guide followup on program-cell memory names the same node from the memory side.

Not now: it changes the item every tile renderer (`BrowseRowItem` and the other row and grid cells) reads, and the path that opens an item, so it needs a design and its own measurements. Direction to evaluate: the Task sends plain associative arrays (about 0.2 to 0.4 ms each in the same benchmark, and cheap to marshal), the render thread builds a light tile node with only the fields cells read, and the full item is loaded when a tile is opened. Closes when a tile costs a small fraction of today's, measured on a Stick 4K and a 512 MB Stick, and search's limit is raised on that evidence.

#### An ECP `/launch` with a `contentId` restarts a running JellyRock instead of delivering an `roInputEvent` `[fid: ecp-launch-restarts-running-app]` `[captured 2026-10-22]`

Seen on a Streaming Stick 4K (Roku OS 15.3.4), 2026-10-22, while verifying the sign-in landing fix: an ECP `POST /launch/dev?contentId=<id>&mediaType=movie` sent while JellyRock sat on the sign-in screen made the console log the app exiting and starting again, instead of the running app receiving an `roInputEvent`. The manifest sets `supports_input_launch=1`, which Roku's `roInput` docs say lets a running app accept deep-link parameters without relaunching. The link still opened after sign-in, through the cold-start `launchArgs` path, so nothing is lost but what the user had typed on the sign-in screen. The companion plugin's wake (ADR 0023) sends this `/launch` whenever it sees no live session, which includes an app sitting on a pre-login screen. Not yet known: whether the test library's own `RTA_LAUNCH` parameter (`ECP.sendLaunchChannel` always adds it), the dev channel, or the app causes the restart. Closes with: reproduce with a plain `curl -d '' "http://<device>:8060/launch/dev?contentId=<id>&mediaType=movie"` against a running app, then `/snag` it if the restart holds.

#### With a bitrate cap set, a stream that reports no video bitrate always transcodes `[fid: capped-unknown-bitrate-transcodes]` `[captured 2026-10-23]` `[touches: source/utils/deviceCapabilities.bs#GetBitRateLimit]`

With a bitrate cap set (in Settings or picked in the OSD gear), a stream that reports no video bitrate is transcoded even when it would fit. `GetBitRateLimit()` in `source/utils/deviceCapabilities.bs` sends its `VideoBitrate` condition with `IsRequired: true`, and Jellyfin's `ConditionProcessor.IsConditionSatisfied` treats an unknown value as satisfied only when the condition is not required. This was already true for `h264`, `h265`, `av1`, `vp9` and `mpeg2video`; the fix on branch `feat/osd-settings-menu` that put the caps on every direct-played codec extended it to `mpeg4`, `vp8`, `mpeg1video` and `h263`, which more often come from old files with no bitrate in their metadata. Kept on purpose: an unknown bitrate cannot be shown to be under the cap.

Revisit if reports show needless transcodes of such sources. The choice then is `IsRequired: false` for the bitrate condition (an unknown bitrate direct-plays, and so can exceed the cap), measured against a few real files with no reported bitrate first.

#### The gear has no Auto that measures the connection with a speed test `[fid: gear-auto-bitrate-speed-test]` `[captured 2026-10-23]` `[touches: source/utils/playbackSettingsMenu.bs#bitrateOptions]`

The OSD gear's Maximum Bitrate offers No limit, a fixed ladder and the Settings value, but nothing that measures the connection. The `jellyfin-web` client's Auto does: before each remote playback, `bitrateTest.ts` downloads up to three payloads from the server's `/Playback/BitrateTest` (0.5, 1 and 3 MB, 5 s timeout each, stopping early under a threshold), sends 70% of the measured speed as `MaxStreamingBitrate`, caches the answer for an hour, and lifts it to at least 140 Mbps on the local network (read 2026-10-23 at jellyfin-web `0878e33`). It measures once at the start and does not react mid-playback. The gear labels 0 No limit, not Auto, so that the name is free for this (decision `bitrate-zero-means-no-limit`).

Not now: it is a feature, not a fix, and it puts a download of up to a few megabytes in front of every remote playback, with a Task to run it (`source/CLAUDE.md` thread rules) and a design choice about where the measured cap applies (`GetBitRateLimit()` per codec, or `MaxStreamingBitrate`). Closes when an Auto row exists in `playbackSettingsMenu.bitrateOptions()` backed by a measured cap, or when the idea is declined in a decision note.

#### The Bitrate Limit's Enable toggle is redundant now that a Maximum Bitrate of 0 means no limit `[fid: bitrate-enable-toggle-redundant]` `[captured 2026-10-23]` `[project: playback-settings]` `[touches: settings/settings.json, source/utils/playbackCaps.bs#settingsBitrateMbps]`

**Settings → Playback → Bitrate Limit** has two settings, the Enable limit toggle (`playbackBitrateMaxLimited`) and the Maximum Bitrate number (`playbackBitrateLimit`). Since 0 stopped meaning Roku's per-codec ceilings (decision `bitrate-zero-means-no-limit`), "on with 0" and "off" behave the same, so the toggle adds a step and no choice: a number alone, 0 for no limit, says everything. `playbackCaps.settingsBitrateMbps()` is the one reader of the pair.

Not now: removing a setting needs a registry migration for users who have the toggle off with a number saved (they must end up with 0), and its own PR. Closes when the toggle is gone through `/new-migration`, or a decision note keeps it on purpose.

#### Cast targets on one Roku cannot be told apart: name each the same open and closed, with dev builds marked first `[fid: cast-target-names-per-build]` `[captured 2026-10-26]` `[waits-on: after:2026-12-05]` `[touches: source/api/baseRequest.bs#buildAuthHeader, source/remotecontrol/remoteProtocol.bs#buildPairPayload]`

For the repo `jellyrock/jellyfin-plugin-jellyrock` first, then this one. The mailbox refused the message (that repo is not registered on this machine), so it waits here. The playbook repo has a pinned message (`onboard-jellyfin-plugin-jellyrock`, sent 2026-10-26) to onboard and register the plugin repo and reply when done. Step 1: once that reply arrives, move this entry across with `mailbox.sh send jellyrock/jellyfin-plugin-jellyrock --from cast-target-names-per-build`; before then, paste everything under "Message for the plugin repo" into a session there. Step 2, once the plugin settles the `/pair` field: in this repo, add one name helper used by the auth header (`source/api/baseRequest.bs`, `Device=`) and `buildPairPayload` (`source/remotecontrol/remoteProtocol.bs`), with a unit spec, so a target has one name open and closed, and a dev build's name starts with "Dev · ".

Message for the plugin repo:

Investigate, then propose a plan (no code until it is approved), for a cast-list naming problem. It spans this repo and jellyrock/jellyrock (the app).

What happened: on one Roku with two JellyRock apps installed (the published channel, app id 819325, and a sideloaded dev build, app id "dev"), the `jellyfin-web` "Play On" list showed two targets, "JellyRock" and "Streaming Stick 4K (3820X)", with nothing saying which was which. "JellyRock" was the published channel's cold-launch phantom; choosing it woke that app over the running dev build. Waking the other build is fine and intended. The problem is that the user cannot tell the targets apart.

Why the names differ (read from both repositories, 2026-10-26; app side at `jellyrock/jellyrock@861f4047`):

- Each app on a Roku gets its own roDeviceInfo.GetChannelClientId(), which JellyRock uses as its Jellyfin `DeviceId`, so the two apps pair as two devices. That part is correct.
- Open, a target's name comes from the app's auth header: Device="<`GetModelDisplayName()`> (<`GetModel()`>)" (app: source/api/baseRequest.bs, source/utils/globals.bs). It carries no dev marker, and this plugin never rewrites a live session's name.
- Closed, `PhantomSessionService.RefreshPairingAsync` reuses the existing session's `DeviceName` when one exists, else `DefaultDeviceName(record)`: "JellyRock" or "JellyRock (dev)". So one target's name changes with its state and over time, and only one state marks a dev build.
- The /pair report (app: `source/remotecontrol/remoteProtocol.bs` `buildPairPayload`) sends the IP addresses, `appId` and `isDev`, but no name.

ECP /query/device-info on three Roku devices (2026-10-26) returns user-device-name (the name set in the Roku's settings: "Roku Ultra", "Streaming Stick 4K", "3600X"), user-device-location ("Living room", "Office", "Office"), friendly-device-name (equal to user-device-name on all three), model-name, model-number and default-device-name ("<model> - <serial>"). Two of them share a location.

Proposed shape, to confirm or replace with something better:

1. One target, one name, the same open and closed.
2. The name leads with the build marker for a dev build and is unmarked for the published channel: "Dev · <Roku name>" and "<Roku name>". Dev builds are the edge case; the marker goes first so it cannot be missed or cut off.
3. The app is the single source: it builds the name once and sends it in its auth header and in /pair (a new optional field, additive per the /pair contract). This plugin stores it on `PairingRecord` and uses it for the phantom, falling back to `DefaultDeviceName` only for an older app that does not send it.
Ruled out: the phantom copying the live session's name from the same `WakeIp` (two identical names); this plugin computing a name from ECP device-info (two sources that drift).

Investigate before planning:

- What the `jellyfin-web` Play On list renders for a session (`DeviceName` only, or also the client name or an icon), on web and mobile, and whether it truncates long names. The official Jellyfin Roku app (592369) was installed on the same Roku and is listed too: decide whether the published name needs "JellyRock" in it to tell it from Jellyfin.
- Every naming state of a target (never connected, open, closed with a cached live-session name, closed after the session expired) and what each shows today, with a test per state.
- Which Roku name to use: user-device-name alone, or with user-device-location when two Roku devices share a name; and what `roDeviceInfo.GetFriendlyName()` returns in the app (the app's globals.bs treats it as "<model> - <serial>", while the ECP field friendly-device-name is the user-set name). Check on a real Roku.
- How a beta or second published channel would be marked, since `roAppInfo.IsDev()` is true only for a sideload.
- Whether `IncludeDevelopmentBuilds`' default and wording still fit once dev targets are named.
- The exact /pair field name and version handling on both sides.

The app-side half (one name helper used by the auth header and `buildPairPayload`, plus its unit spec) waits on the /pair field this plugin settles. When the contract is decided, send a message back to jellyrock/jellyrock naming the field and its rules.

#### SyncPlay in a group offers no queue edits from the Roku, and voice fast-forward and rewind are unchecked `[fid: syncplay-queue-edits-shuffle-voice-scrub]` `[captured 2026-10-29]` `[project: syncplay]`

Phase E (#1276) chose honor-only for the group's playlist: the server owns it, so the Roku offers no queue editing while following (add, remove or move an item in the group's playlist). The group's repeat and shuffle ship in the OSD gear (decision `syncplay-group-repeat-rides-queue`), so queue edits are the part left to design, in the SyncPlay project's hardening phase.

Voice fast-forward and rewind while following are now a relative group seek (`voiceTransport.groupTrickSeekDelta`, `VideoPlayerView.handleTransport`), with a unit case and an RTA case in `syncplay-controls.spec.js` that passed on the Stick 4K against the local 12.4 server (2026-11-06). Left unchecked: whether a remote fast-forward or rewind key held with the OSD closed can move this member alone before any OK; the scrub bar's own confirm already posts the group seek.

Closes when the queue-edit design ships or is declined in a decision note, and a device check shows the held remote key cannot land a scrub without an OK.

#### A SyncPlay join on a 12.2 server once left the Roku's icon inactive, cause unknown `[fid: syncplay-join-frame-never-seen]` `[captured 2026-11-01]` `[project: syncplay]`

A SyncPlay join in the RTA specs occasionally never turned the icon active, though the server recorded the join. The cause on servers before 10.11 is found and fixed; one sighting is left unexplained.

**Found and fixed (10.9 and 10.10).** A probe that relaunches the app and joins once per launch lost 6 of 15 first joins on 10.10.7, then 2 of 15 (Streaming Stick 4K, 2026-11-17), and none of 15 on 10.11.11. In each lost round the server's session list showed this device's session with no socket (`SupportsMediaControl` false) while the Roku's socket was open and receiving keep-alive frames. `SessionManager.GetSessionInfo()` at `v10.10.7` and `v10.9.11` looks the session up and stores a new one in two steps; `v10.11.0` uses one atomic step. The receiver now announces the session before each connect and checks it after the attach (`RemoteControlTask.announceSession`, `remoteProtocol.socketSessionState`). With both, 30 of 30 joins arrived on 10.9.11 and on 10.10.7, with no reopen needed.

**Left: the 12.2 sighting.** The same wait failed once in a matrix run on 12.2 (2026-11-01), with no console kept. A 12.x server creates sessions in one step, so the cause above does not explain it. It has not been seen on a 12.x server since: 15 of 15 joins arrived on 12.4.0 with the probe (2026-11-17).

Not checked: a cast or a remote-control command on 10.9 or 10.10 before the fix (the same push path, so it should have been lost the same way); a join pressed in the 2 s between the attach and the check on a launch the announce did not cover.

Close it when a run of the join probe on a 12.2 server shows no lost join, or the 12.2 loss is seen again with a console and explained.

#### Roku's analyzer still flags the custom locale folder and a deprecated API `[fid: analyzer-remaining-warnings]` `[captured 2026-11-01]`

Roku's analyzer on #1299's branch (2026-11-01) still warns `Unsupported or incorrectly configured locales found: custom`, because `translate.bs` reads `pkg:/locale/custom/` and Roku treats folders under `locale/` as locales. It also warns that `InitClientCertificates()` is deprecated, in `TimeSyncTask` and the vendored `rr` module. The analyzer exits 0 on all of them. Whether any blocks publishing was not checked.

**Fix shape:** moving the folder touches `translate.bs`, the seed and Weblate scripts and about 40 files naming the path, so it needs its own design. Check first whether the warning ever blocks a submission.

#### The app never fires the dialog beacons Roku requires before Home `[fid: appdialog-beacons-certification]` `[captured 2026-11-01]` `[pinned]`

Roku's analyzer (2026-11-01) warns that the app must fire `AppDialogInitiate` and `AppDialogComplete` if it shows a login, user selection or other dialog before the home page (certification requirement 3.2), and Roku's static analysis docs say the same. `source/` and `components/` fire neither, and the pre-login screens wait for input before `HomeRows` signals `AppLaunchComplete`. It is a warning today (exit 0). Whether it blocks publishing was not checked.

**Fix shape:** fire the pair around each pre-login view (`SetServerScreen`, `UserSelect`, `LoginScene`), then re-run the `Roku static analysis` workflow.

#### Partial lists of number type names may reject real values `[fid: number-type-name-lists]` `[captured 2026-11-01]`

Several checks compare a number's `type()` against a partial list of names. On a Stick 4K (Roku OS 15.3.4, measured 2026-10-31) an AA value reports `roInteger`, a value from a native AA or a node field `roInt`, a `ParseJson` value and a local literal `Integer`. These lists leave out at least one: `setFieldTextValue()` in `misc.bs` and `setFieldText()` in `ItemDetails.bs` (no `roInteger`), the query builder in `baseRequest.bs` (no `Integer`), and `ProgramDetails.bs` (only `roInt`). None is shown to misbehave yet: each depends on where its value comes from. `isIntSafe()` and `mediaNumber()` already handle every name.

**Fix shape:** check each site's real value on a device and move the wrong ones to those helpers. A build plugin rule only if the mistake recurs: this shape has now shipped in `GetBitRateLimit` and been caught in #1299.

#### `initializeLogManager` leaves `enabled` false, which `guard` would turn into silence `[fid: log-enabled-default-false]` `[captured 2026-11-05]` `[touches: source/logging/Logger.bs#initializeLogManager, tests/source/unit/logging/LogManager.spec.bs, source/logging/README.md]` `[ride-along]` `[related: fid:roku-log-longinteger-double-empty]`

**`log.initializeLogManager` defaults `enabled` to `false`, and `JRScene.init()` does not pass it,** so every `Logger.enabled` is `false`. Nothing reads it today, but the `roku-log` plugin's `guard` option wraps each call in `if m.__le = true`, so turning `guard` on would silence every log line without an error. Fix: default it to `true` (or pass it from `JRScene`), with a test in `tests/source/unit/logging/LogManager.spec.bs`. Listed under Known issues in `source/logging/README.md`; remove it there too.

#### Send logs to the user's Jellyfin server (epic) `[fid: log-upload-to-server]` `[captured 2026-11-05]`

**Let a user send the app's logs to their own Jellyfin server.** `POST /ClientLog/Document` takes `text/plain` up to 1,000,000 bytes and returns `{ FileName }`; it exists from 10.8.0 (absent at 10.7.7) and answers 403 when the server's `AllowClientLogUpload` is off, which defaults to on (checked in Jellyfin's source at `v10.11.0`, 2026-11-05). Jellyfin's Android TV client uses it for crash reports. Open questions: a production build strips every `m.log` call, so decide what it keeps (for example warn and error into a bounded buffer) and budget it against the thread-crossing cost model; the 10.8.0 guard and its endpoint-availability ledger entry; masking addresses and names on upload (followup `log-redact-secrets`). Next step: draft the epic issue and show it to the maintainer before filing.

**Findings from PR #1329's review (2026-11-06), for the epic draft:**

- Goal agreed with the maintainer: a sent log is safe to paste publicly as it is. Production keeps warnings and errors at least; info is undecided, and the build should force well-formed log calls (a fixed message, values limited to IDs, numbers and enums, no object dumps) at those levels.
- Masking happens when a line is written (`log.Redactor` in `Logger.log()`), so a buffer saved for a crash never holds a raw token.
- Crash detection, from Roku's docs: `main()` receives `lastExitOrTerminationReason` (`EXIT_BRIGHTSCRIPT_CRASH`, `EXIT_BRIGHTSCRIPT_TIMEOUT` and more; lost on reboot). `roAppManager.GetLastExitInfo()` (Roku OS 13.0+) returns the exit code, a timestamp and `console_log`, the last 20 raw console lines, only with `run_as_process=1` in the manifest (not set today). Keep only known-safe `console_log` lines (exit code, error line, backtrace frames); drop the rest, "Local Variables" included.
- Storage: `tmp:` is lost on exit; the registry is 32 KB for the whole app, shared with settings; `cachefs:` survives an app exit but not a reboot, and the OS may evict it, so check the file exists.
- Acceptance: missing or unknown exit info means no crash log, never a blocked or slower launch. A found log is masked, offered or sent, then deleted.
- Not checked: what else `run_as_process=1` changes (enable it, then run the device suites on all three test devices); the per-line cost of a buffer sink (today's transports `callFunc` once per line, the rendezvous-per-item shape).

#### Route every print through the log redactor `[fid: log-print-through-redactor]` `[captured 2026-11-05]` `[touches: scripts/bsc-plugins/print-locations.cjs]`

**Route every `print` through the redactor.** The `print` statements in `source/` and `components/` bypass `log.Redactor`; most print user IDs or the server URL (`inferServerUrl` in `source/utils/misc.bs`). `source/utils/session.bs` printed the access token among every user setting until PR #1329 cut that print to keys only. Agreed shape (2026-11-05): a free function such as `log.print(...)` that masks and prints, usable before the log manager exists, and the `print-locations` plugin failing any raw `print` outside `source/logging/`. The `[http]` trace this was waiting on was replaced by a masked trace in PR #1329, so nothing blocks it now.

**Added 2026-11-06:** masking cannot hide free text or a secret passed without its key. The `session.bs` settings dump showed the username and recent searches until PR #1329 cut it to keys, and `m.log` is held to that by the build (`log-personal-text`, `log-secret-value`), which a `log.print()` needs too. A `log.print()` that caches patterns must rebuild them when missing, as `log.Redactor` does: a node's `m` handed to another thread loses its `roRegex` objects.

#### A 4K H.264 source is re-encoded at 1080p even on a hardware HEVC server `[fid: h264-source-cap-limits-hevc]` `[captured 2026-11-05]` `[touches: source/api/items.bs#buildPlaybackInfoPostData]`

An H.264 source caps the H.264 codec profile at `1920x1080` in `buildPlaybackInfoPostData` (`source/api/items.bs`, the block that caps the H.264 codec profile for an H.264 source), and Jellyfin applies a codec profile's width and height to the whole transcode, so a 4K H.264 source is re-encoded at 1080p even on a server that encodes HEVC in hardware and could keep 4K. Seen 2026-11-04 on a Roku Ultra against Jellyfin 12.4 with `NVENC`: a 4K H.264 source re-encoded as HEVC at `1920x1080`. Rare (4K H.264 sources are uncommon). Not done in PR #1323 because it needs its own device check on two server setups. Fix by dropping that cap where `capH264Resolution` already guards H.264 output, then check a 4K H.264 source keeps 4K on a hardware HEVC server and gets 1080p H.264 on a default one.

#### `mediaNumber` loses the low digits of large values `[fid: media-number-long-precision]` `[captured 2026-11-04]` `[touches: source/utils/misc.bs#mediaNumber]`

`mediaNumber` in `source/utils/misc.bs` reads a long integer through a float, so a large value loses its low digits (94848001 reads as 94848000, found 2026-11-04). It is harmless for the values it serves today, but wrong for bitrate and byte values; `reencodeCheck.bitsPerSecond` was added to avoid it. Decide whether `mediaNumber` should keep integers whole, and check its callers.

#### A SyncPlay catch-up's learned lead misses on a file with sparse keyframes: size it from the file's keyframe times `[fid: syncplay-catch-up-lead-from-keyframes]` `[captured 2026-11-12]` `[project: syncplay]` `[touches: source/syncplay/syncPlayConverge.bs#catchUp]` `[related: fid:syncplay-stuck-seek-wait-thin-headroom]`

A SyncPlay catch-up seeks ahead of the group by a lead it learns from the stream's last five landed seeks (the slowest plus a margin, between `syncPlayPlayback.CATCH_UP_LEAD_MS` and `CATCH_UP_LEAD_MAX_MS`), and holds for whatever the seek did not use. The player seeks exactly, so seek time depends on how far the target sits past its keyframe, not on the seeks before it: on a Stick 4K it was 421 ms plus 235 ms per second past the keyframe (94 direct-play seeks, 2026-11-11).

On a file with sparse keyframes the learned lead is wrong in both directions. Measured 2026-11-18 on a Streaming Stick 4K (Jellyfin 12.4.0, a 100 Mbps direct play with keyframes about 8 s apart, 20 catch-ups made by a throwaway probe): 6 seeks whose target sat just before a keyframe took 7.8 to 8.3 s against a lead of 3.0 to 3.9 s, so each outlasted its lead and the whole group waited on the member; the 2 whose target sat just after one took 1.1 s; the other 12 took 2.6 to 3.4 s, all under the 6 s lead a slow seek before had taught, and the picture then stayed frozen 2.7 to 3.5 s. Every round ended within 50 ms of the group, and the member never asked the group to come to it.

With the file's keyframe times, `syncPlayConverge.catchUp()` could size each lead as the seek's own time plus a margin, or move the target to the next keyframe: one jump, a shorter freeze and no group wait. It needs its own design. The 12.4.0 server's API has no keyframe data (its OpenAPI description, searched 2026-11-12), so the app would read the file's own index, per container.

Not checked: other server versions, transcodes (HLS segment boundaries), what parsing an index costs on the device, and how common keyframes this far apart are in real libraries. Closes with a measured design, or a recorded no.

#### Rename negatively worded settings to positive names, with migrations `[fid: positive-setting-names]` `[captured 2026-11-14]` `[touches: settings/settings.json, locale/custom/en_US.json, docs/dev/translations.md, locale/CLAUDE.md]`

Four settings are named in the negative: `uiDesignHideClock`, `uiDetailsHideTagline`, `uiTvShowsDisableCommunityRating` and `uiTvShowsDisableUnwatchedCount`. The user turns a setting on or off, so a "Disable" or "Hide" name reads as a double negative. Rename them to positive names in the house style, and check the other `settingName` values against the same rule.

Each rename needs a registry migration (`/new-migration`), because settings are saved under `settingName`. A flip to positive wording must also invert the stored boolean, so test each one on a device.

Afterward, run `npm run update-translations -- --rename Old=New` so each `SettingDesc` key matches its setting's new name. Then tighten the key-name rule in `docs/dev/translations.md` and `locale/CLAUDE.md` back to "`SettingDesc` plus the `settingName` without its area prefix". The rename-key PR (`refactor/translation-key-names`) loosened that rule, because the names it would derive from were about to change. Related: `in-app-settings-copy` (the description wording itself).

#### Back-to-back cast commands ride one field with one notification each, the road that held SyncPlay frames `[fid: cast-commands-one-notification-each]` `[captured 2026-11-15]`

Cast commands (play, navigate, transport, route, message) still travel from the receiver task to the main thread on one field, `RemoteControlTask.dispatchCommand`, with one notification per command. SyncPlay frames left that road on 2026-11-15 after a frame reached the manager about 20 seconds late, after the frame written behind it (five sightings on a Streaming Stick 4K, see "SyncPlay frames do not take that road" in `docs/architecture/remote-control.md`). Two cast commands sent back to back, such as a play and a seek, could be held the same way.

Not seen with cast commands, and not tried. Why not now: the SyncPlay fix was sized to the frames that showed the fault, and a cast command's seams are main-thread code, so it cannot use the manager's road.

Closes with a device run that sends cast commands back to back in a long loop and either shows none is held, or moves them to a numbered hand-off (`syncPlayInbox` is the model: the main loop would apply each number once and check the field again on a timer).

#### The early-Logger fix sits on a local branch with no PR `[fid: logger-rebind-branch-unshipped]` `[captured 2026-11-17]` `[project: syncplay]`

The fix for a `log.Logger` built before the log manager exists is committed on its own branch, `fix/logger-rebind-late-manager` (worktree `.claude/worktrees/logger-rebind`, commit `766ab917`), and is not pushed and has no PR. Without it `AppWaitHost` and the startup `JellyfinUserSettings` write no log line on a device. A Logger with no manager now looks again on each call (`Logger.attach()`).

Checked 2026-11-17 on a Streaming Stick 4K: the new `LogManager.spec.bs` cases failed before the fix and pass after; the same RTA spec with and without the change printed 0 and 1 `AppWaitHost` lines.

Not done now: it was found during SyncPlay work and kept off PR #1355. Its PR goes through `/pr` from a Claude session started in that worktree. `/pr`'s decision pass should record the choice not to buffer lines written before the manager exists.

Close it when the branch's PR is open.

#### A load in a SyncPlay group can fail to reach a first frame, and the buffer check ends it with a playback error `[fid: syncplay-load-never-reaches-first-frame]` `[captured 2026-11-18]` `[project: syncplay]`

Three sightings, all while following a group: a soak on 2026-11-12; on 2026-11-17 a direct-play restart at a full buffer in `syncplay-controls` ("another member's Seek while this Roku loads a restart"), and a transcode restarting for the re-encode at 33% in `syncplay-menu` (Resume with Group). The viewer sees Error During Playback after the buffer check's window.

Root cause not confirmed. In the direct-play sighting SyncPlay wrote nothing to the node before the stall, and the server resumed the group only by its own give-up (`waited 30273 ms … giving up` in its log). 40 plus 200 rounds of the two restart cases on a Stick 4K at `7329cf94` (2026-11-17) did not reproduce it.

Since `28e49f7c` the buffer check logs the node when it stops a stream (`stalled stream buffer`, `stalled stream node`, `stalled stream reports`). To close: read those lines in every soak console, and decide the fix from the next sighting.

Options weighed and not built:

- Reload once a load stuck at a full buffer (`syncPlayConverge.seekIsStuck()` covers seeks only). It treats a result whose cause is unknown, misses the 33% sighting, and nothing forces a stuck load on a device to prove it (followup `rta-cannot-stall-video-stream`).
- Loop the full `syncplay-controls` spec with a throwaway node trace: about nine hours of device time.

Healthy loads, for a threshold (Stick 4K, direct play, 2026-11-17, 417 loads): buffering 2.4 s at most, at a full buffer 0.41 s at most; a seek sat at a full buffer 0.57 s at most (395 seeks).

Not checked: why the node stalls; whether plain playback outside a group stalls the same way; how long a healthy transcode load buffers.

Why not now: the cause is unknown and the stall cannot be forced.

#### The SyncPlay stuck-seek wait has under 2 s of headroom over a healthy seek on an Ultra `[fid: syncplay-stuck-seek-wait-thin-headroom]` `[captured 2026-11-18]` `[project: syncplay]` `[touches: source/syncplay/syncPlayConverge.bs#seekIsStuck]`

The comparison writes a seek again once the node has sat at a full buffer for `stuckFullBufferMs` (10 s, `syncPlayConverge.defaultPolicy`), on the reading that a healthy seek never waits that long. On an Ultra a healthy seek comes close: measured 2026-11-18 against Jellyfin 12.4.0 on a 100 Mbps direct play with keyframes about 8 s apart, 60 plain seeks all landed, 47 of them filled the buffer first, and the longest then sat full for 8.2 s (median 2.8 s); whole seeks ran 2.8 to 11.9 s. On a Streaming Stick 4K the longest on the same file was 6.4 s (2026-11-16). A healthy seek that passed 10 s would be written twice, and a group seek that sticks twice reloads the stream.

Nothing was counted stuck in 20 catch-up rounds on the Ultra the same day, so no viewer-facing fault is shown yet. The direction that fits the other limits here is a wait the member learns from the stream's own healthy seeks, with the fixed number as its floor, in place of a larger fixed number.

Not checked: files past 100 Mbps, the low-end Stick on a heavy file it can direct play, and whether time at a full buffer grows with the distance past the keyframe as the whole seek does. Closes with a learned wait and its device run, or a recorded no with a measurement that shows the headroom holds.

#### A SyncPlay member can sit 30 to 55 ms behind the group after a Seek, and nothing corrects it `[fid: syncplay-member-behind-after-seek-uncorrected]` `[captured 2026-11-21]` `[project: syncplay]`

After some group Seeks a member plays a few tens of milliseconds behind the group and nothing corrects it, because a playing member is corrected only past `syncPlayPlayback.SKIP_TO_SYNC_MIN_MS` behind. Measured 2026-11-21 on an Ultra (Jellyfin 12.4.0 over HTTP, one film, eight group Seeks with about 29 s of play after each): after four of the eight the member sat 30 to 55 ms behind for the whole stretch, and across all readings the median was 20 ms behind. After a pause and resume the same device sat within about 12 ms. The engine released as v3.5.0 sat 85 to 117 ms behind after every one of the same Seeks, so this is not a regression.

The measurement came from outside the app: a throwaway script joined the group as a silent member to hear the server's commands, and timed the steps of the device's ECP `query/media-player` position against the group's line, on the machine that runs the server. Each reading is good to about 25 ms. The app's own drift figure cannot show this, since it rests on the app's own clock estimate. Since PR #1416 that probe is a kept tool, `npm run syncplay:probe`.

The likely place is the resume a landing ends with (the `landing` kind of resume lag in `syncPlayPlayer.learnResumeLag`), which is not confirmed. Not checked: other devices after a Seek, a transcode, a server over HTTPS, and whether a viewer notices an offset this size. Measure with the probe before changing anything. Closes with a tighter landing shown by that measurement, or a recorded no.

#### Write a library's default tab back to the server's display preferences `[fid: library-default-tab-write-back]` `[captured 2026-11-13]`

The library screens' default tab reads the web client's pick (`landing-<libraryId>`, or `landing-livetv`, in the `usersettings` display preferences, client `emby`) at sign-in, and keeps a Roku pick in the registry (`display.<libraryId>.defaultTab`, decision `library-default-tab-precedence`). Nothing is written back, so a pick made in the gear menu's Default tab entry stays on this Roku. Writing it back would make one pick follow the user across clients, but it would also change what the web opens on, so it needs a design call first: whether the Roku's pick replaces the web's or stays an override, and what the gear entry's first option then means. A write would POST the whole `DisplayPreferences` record with one key changed, as the web does. Deferred from piece 07 of the library screens work, by design.

#### Nothing deletes a removed library's saved display keys `[fid: library-display-keys-never-pruned]` `[captured 2026-11-24]`

`deleteLibraryDisplaySettings()` in `source/utils/displaySettings.bs` has no caller outside its spec, on `main` too, though ADR 0058 says removing a library deletes every key under its prefix. So the sort, layout, items per row and default tab saved for a library stay in the registry after the library is gone. The grid saves them under `parentItem.Id` (`BaseGridView.applyColumns()`), which for an opened genre, studio or network is that folder's id, so each folder a viewer changes adds keys too.

Read from the code on 2026-11-23, during the audit before the library screens branch lands. Not measured: how many keys a real registry holds.

Why not now: when to prune is a design choice (at sign-in against the user's libraries is one answer), and whether a folder should save keys of its own is a second. To close: decide both, call the delete where a library is found gone, and cover it with a spec.

#### Only movie libraries offer the Genres, Parental Ratings, Years and language filters `[fid: library-filters-beyond-movies]` `[captured 2026-11-24]`

Only a movie library's Filter menu offers the server's lists: Genres, Parental Ratings, Years and the two language categories. `MoviePresenter.configureLoadTask()` is the one caller of `GridPresenterBase.loadFilters()`. A TV library offers Favorites, Played and Unplayed, and music, photo, Live TV and every other library offer Favorites alone, so a viewer cannot narrow shows or albums by genre or year.

Read from the presenters' `getOptions()` on 2026-11-23, during the audit before the library screens branch lands.

Why not now: each library type needs its own choice of categories, a check of what the server answers for its item types, and captures. To close: each presenter offers the categories that suit its lists, decided for the best experience on a TV and not copied from another client, with specs for the query each builds.

#### Which tabs each library type should have is undecided past the ones it had `[fid: library-tabs-still-to-decide]` `[captured 2026-11-24]`

A library's tabs are the ones JellyRock had before the redesign. The presenters' comments list tabs the web client has and JellyRock lacks: Suggestions (movies, TV, music), Upcoming and Episodes (TV), Playlists and Songs (music). A Live TV library has Channels and TV Guide only. Read from `getOptions()` in the presenters on 2026-11-23; the web client's current source was not compared.

Decide per library type which tabs earn a place. The test is the best experience on a TV, never parity with another client for its own sake: a tab that repeats a Home row or holds a list nobody browses by remote stays out. See also `music-library-favorites-tab`.

Why not now: each tab is a surface of its own, with its loading, its sorts and filters, and its captures. To close: a decision per candidate tab (build or decline, with the reason), and a followup or issue for each one to build.

#### Re-run the #1341 probe table on the installed brighterscript before the typecast trial `[fid: bsc-v1-probe-rerun-on-alpha58]` `[captured 2026-11-24]`

Epic #1341's table of what BrighterScript v1 checks was measured on 1.0.0-alpha.56. The repo is on alpha.58, which adds checks the table does not list: missing observer callbacks (it found two dangling `observeField` calls in `IconButton.bs`), a warning when assigning to a member of an AA read from a node field, and optional chaining on `callFunc`. alpha.57 also stopped putting functions in an inactive `#if` branch in scope.

To close: run the epic's probe project again on the installed version, update the table in the issue, and note which rows changed. Do it before the Settings `typecast` trial, and start that trial on a release that carries brighterscript PR #1998, since `typecast` leans on the same symbol tables a statement inserted by a plugin can disturb. Not now: it belongs to the epic's first step, not to the dependency bump.

#### Blur Unwatched Episodes still blurs the show's wide art for an episode with no image of its own `[fid: blur-setting-blurs-series-fallback-art]` `[captured 2026-11-27]` `[touches: source/utils/rowItemImage.bs#getRowItemArt, tests/source/unit/utils/rowItemImage.spec.bs]`

With Blur Unwatched Episodes on, an episode not yet watched that has no image of its own is still blurred while its cell shows the show's wide art. `getRowItemImageUrl()` falls back from the episode's own Primary to wide art through `getItemWidePosterUrl()`, which can return the series' image, and `getRowItemArt()` reports that cell as `STANDARD`, so `shouldBlurRowItem()` blurs it. This happens on any screen that draws `JRRowItem` or `BrowseRowItem`: Home, Favorites, Search and the details rows. The blur hides spoilers, and a show's art has none.

Left out of the fix that gave the show's wide art its own value when Episode Images Next Up asks for it (`RowItemArt.SERIES_WIDE_ART`, branch `fix/home-blur-show-art`, 2026-11-26), to keep that fix to the setting's case. Found by reading the code; not seen on a device.

Why not now: the art value is decided before the image is resolved, and this case is known only once the fallback order has run, so the fix needs `getRowItemArt()` to know which image the order picked (own Thumb or Backdrop, or the series').

Not checked: a rendered Home row with Blur Unwatched Episodes on and Episode Images Next Up set to show art. The fix above is covered by `rowItemImage.spec.bs` only.

To close: a cell showing a series image for an episode is never blurred, whichever path picked the image, with a case in `rowItemImage.spec.bs`, and one look at a Home row on a device with the setting on.

#### SyncPlay resume lag: a second reading outside the band throws away the first reading's good sample `[fid: syncplay-resume-lag-second-reading-out-of-band]` `[captured 2026-11-27]` `[project: syncplay]` `[touches: source/syncplay/syncPlayPlayer.bs#learnResumeLag]`

When a resume's second reading says the resume came earlier but falls outside the band, `syncPlayPlayer.learnResumeLag()` takes back the first reading's sample, which was inside the band, and keeps nothing, so that resume teaches the lag nothing. PR #1463 (the move onto `syncPlayLearned`) kept this behavior unchanged on purpose. On the low-end Stick the samples ran from -428 to -340 ms (2026-11-27), the lowest 72 ms inside the -500 ms edge (`RESUME_LAG_MIN_MS`), so a corrected second reading past that edge is plausible there. `resumeLagDropped` in the soak record, and the "reading" value in the dropped-sample warning, now show how often it happens.

Decide whether the first reading's sample should stand when the second, earlier-saying reading is outside the band. Closes with a rule change shown by the trace pins and a low-end Stick run, or a recorded no.

#### One SyncPlay resume-lag sample at or above zero turns the learned lag off, and a run-on device spends every hold `[fid: syncplay-one-late-sample-turns-lag-off]` `[captured 2026-11-28]` `[project: syncplay]` `[touches: source/syncplay/syncPlayPlayer.bs#lagInUse]` `[related: fid:syncplay-resume-lag-second-reading-out-of-band]`

`syncPlayPlayer.lagInUse()` uses a lag below zero only when every kept sample is below zero. One sample at or above zero makes the lag the median of the samples at or above zero, and clearing it takes five newer samples (`RESUME_LAG_SAMPLES`). The hold budget is four (`holdLimit` in `syncPlayConverge.defaultPolicy()`), so a device whose node runs on past its stops spends every hold and plays on ahead.

Seen once, on a low-end Stick in a traced 300-step soak (2026-11-27). The steady list was `[-465,-422,-350,-345]`, so a hold's resume was written with -386 ms. That resume came out 404 ms behind, a catch-up seek fixed it, and its sample was `0`. With `[-465,-422,-350,-345,0]` the lag in use dropped to 0. Four holds followed, each landing 193 to 198 ms ahead, then the console said `holds did not bring the member in step, it plays on ahead aheadMs 195 holds 4 resumeLagMs 0`. The member stayed there until the next group command, and the soak counted the step as frozen.

The all-below-zero rule came in on purpose with `411090a5` (2026-11-13) to protect the Stick 4K, where about one sample in five is below zero and a median of one or two sent resumes out 158 to 203 ms late. A fix has to keep that protection. No unit case covers one sample at or above zero among ones below it.

Options weighed on 2026-11-27:

- `tolerate` (recommended): use the median of all samples when at least four are kept and at most one is at or above zero. It works on any device with no table. Its risk is a Stick 4K meeting the condition in under 1% of windows and sending a resume out tens of ms late.
- `tier`: on a low-memory device, always use the median of all samples. A run-on device outside the low tier keeps the flaw, and a low-tier device that does not run on gets late resumes.
- `leave`: no code change, recorded as a known limit.

Not filed as a fix now: a change to `lagInUse()` needs the two-device series every resume-lag rule takes (the low-end 40-resume check and 20 `syncplay-controls` runs on the Stick 4K, against `main` run for run). `syncPlayPlayer.carryResumeLag()` reads `lagInUse()` too, so a fix also changes which learners a new stream keeps.

Not checked:

- Whether the throwaway trace line caused the `0` sample. The resume that came out behind and produced it happened once in the traced run (148 holds) and never in the three low-end runs without the trace (496 holds).
- Whether a real sample at or above zero ever occurs without the trace. The consoles of the runs without it don't print samples.
- The unit-level reproduction, which needs a device.
- Whether any device other than the low-end Stick runs on past its stops.
- The Stick 4K risk figure. It is computed from the commit's one-in-five rate, assuming samples are independent, not measured.

Measured after filing (2026-11-27, same device, same 300-step list, with a print placed after the sample is taken and outside the write path): 318 resumes sampled and none at or above zero. Steady samples ran from -596 to -203 ms and landing samples from -589 to -83 ms. No hold was followed by a catch-up seek and the hold budget was never spent. This answers the first two items above for one run: the `0` sample is most likely the trace line's doing, since it sat between a write's time stamp and the node write. One clean run cannot rule out a real rate under about 1 in 100 resumes. The rule in `lagInUse()` is unchanged and would still act the same way on a real sample at or above zero.

Closes with a rule change that has a unit case that failed first and the two-device series, or a recorded no.

#### SyncPlay intervals use the wall clock, not a monotonic timer `[fid: syncplay-intervals-on-wall-clock]` `[captured 2026-11-28]` `[project: syncplay]`

SyncPlay measures every interval on the wall clock (`syncPlayTime.nowMs()`). A monotonic timer for intervals was put off on 2026-11-27 because no clock step had been seen.

A `clock step seen` line (a counted step from `syncPlayOffset.addRound()`) does not reopen this by itself: the estimator sees only the difference between the device's clock and the server's, so a step on the server, or a server correcting its clock quickly, prints the same line. Reopen it when a step line comes with evidence that the device's clock moved.

The first task when it reopens: prove on a device that `roTimespan` does not jump when the wall clock is set. Roku's reference pages for it say only that it measures from a mark. Once that holds, a step can be attributed by logging how far the wall clock moved against the timer since the last burst.

### api

#### Tier-1 API task loops (`ApiTask.runApiLoop` / `ApiQueueTask.runQueueLoop`) are persistent continuous-server loops that die permanently on an uncaught error, silently stalling the pool for the session — the same failure mode #744 fixed for `SideEffectTask` via per-request `try/catch`. Consider adding equivalent per-request isolation to the Tier-1 loops. This is pre-existing (not introduced by #744) and deferred to keep #744 scoped. `[fid: api-task-loops-die-permanently]` `[captured 2026-07-25]` `[touches: components/api/ApiTask.bs#runApiLoop, components/api/ApiQueueTask.bs#runQueueLoop]`

#### Nine of `ItemDetails`' extras requests build their params in `components/extras/LoadExtrasRowsTask.bs`, where the API usage manifest cannot see them. `[fid: extras-params-hidden-from-api-manifest]` `[captured 2026-09-15]` `[touches: components/extras/LoadExtrasRowsTask.bs#buildRowRequest, source/api/items.bs]`

Its request-field scan reads `source/api/` only, so a Jellyfin change to those fields would not be flagged by server-upgrade triage. The nine are `buildRowRequest`'s `likeThis`, `artistSimilar`, `seasons`, episodes, `boxSetItems`, `playlistItems`, `photoAlbumItems`, `channelPrograms` and `personVideosRequest`. Not a regression — the same params lived in `components/home/LoadItemsTask.bs` on `main`; #922 kept the four music requests in the API layer (`BuildArtistAlbumsRequest` & co. in `source/api/items.bs`) and left the rest. **Fix shape:** move those nine param sets into builders beside the music ones, then confirm with the regenerated manifest that the request-field list only grows.

#### Pool widths above 6 are untested for server load. `[fid: pool-width-above-6-untested]` `[captured 2026-09-16]`

[ADR 0036](adr/0036-api-pool-width-by-device-class.md) stops the non-low-memory width at 6: 8 beat 6 by only 0–7 % (never significant), and above 6 the app sends more concurrent requests than jellyfin-web does over plain HTTP. **Before going wider:** measure server response time under that load on a weak server (e.g. a CPU-limited Jellyfin container), then re-run width 6 vs 8 at n ≥ 30 per arm.

#### Dispatching the visible rows' requests first might let low-memory devices run a wider pool. `[fid: dispatch-visible-rows-first-wider-pool]` `[captured 2026-09-16]`

ADR 0036 gives them width 4 because 6 and 8 delayed Home's first paint ~12 % at +150 ms there; the mechanism is unmeasured (a guess: more concurrent responses competing with the visible rows on a slow CPU). A priority lane in `ApiQueueTask` for above-the-fold rows is the untested idea.

#### The API pool's own render-thread crossings slow EVERY Task while the render thread is busy. `[fid: api-pool-render-thread-crossings]` `[captured 2026-09-22]`

Measured 2026-09-21 on a Stick 4K while the TV guide scrolled at 400 ms per row: a ~70 ms channel fetch through `fetchRes` took 2.5–8.8 s, and a Task's first few `m.top` / `m.global` reads before it took up to 1.4 s — each crossing waits on the animating grid ([`threading.md`](architecture/threading.md#measured-findings)). The guide's own per-item crossings are fixed; this is the shared remainder. `fetchRes` appends a result node to the render-owned coordinator and observes it per request; find which of those crossings dominate before designing anything.

The cost shows on an idle screen too, as a fixed price per request. Measured 2026-10-18 (median of 5 cold runs, `npm run measure -- --measurement screen-load --nav search --variant query`): search reading 15 requests instead of 7, for the same 129 items ("the" on a 10.11 server), settled 221 ms later on the 512 MB Stick (pool width 4); on the Stick 4K (width 6, a 12.1 server) "the" went 978 to 1207 ms. The server accounts for about 50 to 65 ms of it (13 against 5 concurrent `/Items` searches from the dev machine, at width 4 and 6), so roughly 20 ms per request is spent on the device. Not yet split by crossing; this entry's two candidates (the coordinator's result node and observer, `api-slot-http-wait-event-driven`) are where to look. Search pays it on every query since #1216 (one read per type), and Home pays it per row.

#### The API pool slot's HTTP wait crosses to the render thread on every pass — replace it with an event-driven wait (#1043 follow-up; user call 2026-09-25). `[fid: api-slot-http-wait-event-driven]` `[captured 2026-09-25]` `[touches: source/api/baseRequest.bs#requestWithJsonOnSuccess]`

`rr_Requests_run` (roku-requests) polls `GetMessage()` without sleeping and reads `m.top.quit` on each pass, and the slot's node is render-owned, so every pass is a rendezvous. Measured 2026-09-25 on the 512 MB Stick, 60 requests, throwaway counters: 98.7% of the loop's time was inside that read — ~270 µs per pass against a fast local server, and up to 469 ms for a single read while Home was building. It is one named candidate for the crossings in the followup above. #1043 stops a long request whose caller has gone by ADDING a `quit` field to the slot for the length of the stop (`apiSlotQuit` / `apiSlotClearQuit`), not by declaring one: a declared field costs more to read on every pass (measured 2026-09-25, 512 MB Stick, local 10.11 server, 4 alternating rounds of 5 Home launches, 300 requests per arm: 6.9 ms against 3.7 ms median per read, and more total request wait in all 4 rounds, +3% to +28%). The replacement waits on one port for the transfer's `roUrlEvent` or a `quit` change, keeping the stop and dropping the per-pass crossing for every request in the app; with no per-pass read left, `quit` can be declared on `ApiTask` again, which an observer needs. It also takes the stop over from `roku-requests`, whose quit check reads `m.cancel_and_return` instead of its local variable, so today a stop ends through the timeout path and is one cancel only because the pool passes no `retryCount` (the note in `ApiTask.xml`). **Measure before and after** (render-thread time across a Home load and grid scrolling): it changes the path every request takes, which is why it is its own PR.

#### Video `PlaybackInfo` may be rejected outright by Jellyfin 10.7 `[fid: playbackinfo-rejected-jellyfin-10-7]` `[captured 2026-10-01]`

(found 2026-10-01, not yet seen in the app). POSTing the device profile a Roku Ultra builds to the 10.7.7 test server returns HTTP 400, `$.DeviceProfile.CodecProfiles[34].Conditions[1].Property ... could not be converted to MediaBrowser.Model.Dlna.ProfileConditionValue`, which is the `VideoRangeType` condition on the `h264` codec profile. 10.7 has no `VideoRangeType` (`docs/dev/jellyfin-server-versioning.md`), and nothing found strips it for `apiVersion` 1. Identical with and without the TrueHD/DTS fix. **Next step:** play any video against the 10.7.7 test server in the app; if it fails, drop `VideoRangeType` conditions for 10.7, the way `dropConditionsUnevaluableOnAudioFiles` does for audio files.

#### A promise rejection from a transport failure has no `reason`, so 26 `.catch` handlers log INVALID `[fid: promise-rejection-missing-reason]` `[captured 2026-10-09]` `[touches: source/api/apiPromise.bs#settleApiPromiseIn, tests/source/unit/api/apiPromise.spec.bs, docs/dev/promises.md]`

Found 2026-10-09 while rewriting `docs/dev/promises.md` (docs-voice, Phase C) .

**Root cause:** `fetchAsync` rejects with two shapes. Only the adapter-built error (`buildApiPromiseError()`, used for a timeout and for an unavailable pool) carries `reason`. When the pool's own response comes back with `statusCode` 0 or below, or with no `statusCode`, `settleApiPromiseIn()` in `source/api/apiPromise.bs` rejects with that response itself, which has no `reason`. All 26 `.catch` handlers log `err.reason`: `ItemDetails` 8, `SubtitlePanel` 7, `UserSelect` 5, `BaseGridView` 2, `VideoPlayerView` 2, `Home` 1, `schedule` 1. The logger prints a missing value as `INVALID`, so a network failure's cause is lost. Nothing branches on `reason`; every use is a log argument. The form dates from #624 (2026-06-06) and was copied by every later conversion to `fetchAsync`.

**Options:**

- `reason` (recommended): before `settleApiPromiseIn()` rejects with the pool's response, set `res.reason = apiResponse.jsonFailure(res)` ("network error -28", "not sent", "timed out", "abandoned"), so every rejection carries a `reason`. Add a case to `tests/source/unit/api/apiPromise.spec.bs` that asserts the transport-failure rejection's `reason`. Then fix the "What lands where" text in `docs/dev/promises.md`, which says `reason` can be missing. The 26 handlers stay as they are. This fixes the contract in one place and needs low upkeep. Risk: it changes `source/api/` (a shared mechanism), so run the spec on a Roku with `test:tdd`.
- `callers`: add `err.statusCode` to all 26 log calls. This doesn't fix the contract, and new callers would copy the old form.
- `helper`: add `apiPromiseFailureText(err)` and change all 26 sites to use it. This makes a second way to read a rejection.

Filed `later` because it is a runtime change in the API layer, which should not ride in the docs-only voice PR.

**Not checked:**

- I haven't seen the `INVALID` line on a device.
- My earlier count of 27 included a comment in `apiPromise.bs`; the real count is 26.

#### The API pool's caller watch drops every observer of a Task's `state`; measure whether the scoped pair isolates it on device `[fid: api-pool-watch-scoped-observer]` `[captured 2026-10-10]` `[pinned]`

`ApiQueueTask`'s caller watch (`watchCaller()` / `forgetCaller()`) subscribes with `observeField("state", m.port)` and unsubscribes with `unobserveField("state")`, which drops every observer of the Task's `state`. It is safe only because nothing else observes a Task's `state` (the task ledger reads it instead). Rechecked 2026-10-09 by grepping every `observeField("state"`: the only other observed Task is `TrickplayCarousel`'s `tileLoader`, which does not use the pool.

ADR 0043 ruled out the scoped pair (`observeFieldScopedEx` / `unobserveFieldScoped`) as needing Roku OS 12. That reason is gone since #1126 raised the floor to Roku OS 15.1. The true reason now is that scoped isolation is unproven on device: [`components/CLAUDE.md`](../components/CLAUDE.md) records `unobserveFieldScoped` removing a parent's observer (#898).

**Work:** an on-device record test of this exact case (Task thread, message port, `observeFieldScopedEx` on another Task's `state`, plus a second plain observer from a render component; `unobserveFieldScoped`; does the other observer still fire?). If isolation holds, swap the two calls and drop the invariant; if not, keep the code and record why. Not now because it needs a new test component and device runs, and it ships as its own PR.

First filed 2026-10-07 in `89c8185c`, which never reached `main` (PR #1126 merged without it). The docs-voice project states the true reason in [`api.md`](architecture/api.md#a-long-request-already-on-a-slot) and the `forgetCaller()` comment.

#### Some remote `.strm` items fail on every play because the server's `PlaybackInfo` outlasts the 10 s request limit `[fid: strm-first-play-probe-outlasts-10s]` `[captured 2026-10-12]` `[project: failure-not-empty]` `[touches: components/ItemGrid/LoadVideoContentTask.bs#LoadItems_AddVideoContent]` `[pinned]`

Some remote `.strm` items fail on every play with "There was an error retrieving playback information from the server": their `PlaybackInfo` takes longer than the app's default request limit (`timeouts.HTTP_MS`, 10 s). `LoadItems_AddVideoContent` in `LoadVideoContentTask` gives only a live item its own limit (`openLimitMs`).

Evidence (2026-10-12): on a device (`.176` and `.177`, Jellyfin 12.1), `.strm` items pointing at a public HLS stream failed with `[http] Timeout= 10000`, then `Event Timed Out` and `PlaybackInfo failed cause timed out isLive false`, on a first play and on a later one. With curl, every `PlaybackInfo` for those items took 10.4 to 11.5 s on 12.1 and 10.7 to 12.0 s on 10.11, before and after the server had saved their streams (44.6 s once while a library scan ran). The same stream answered a plain GET in 0.6 s from inside both server containers, so the time is the server's own work. A `.strm` item served from the LAN answered `PlaybackInfo` in under 0.3 s and played.

Options weighed (`unprobed-limit` was recommended, then disproved: it assumed only the first play was slow):

- A per-source limit for remote `.strm` sources (an `Http` source whose `Path` is not the server's), sized from measurements. The `PLAYBACK_START` app wait already shows "Still loading…". Back is the open design: the pool never stops a POST, so the slot stays held up to the limit. That is the third part the `screens-outgrowing-10s-request-limit` rule asks for.
- `all-playback-info`: a longer limit for every non-live `PlaybackInfo`. Rejected: a dead server would take that long to report on every Play.
- `retry-once`: ask again after a timeout. Rejected: every request for the source is slow, so a retry fails the same way.

Not checked: what the server spends the 10 s on (log lines show a metadata refresh for the item finishing as the answer arrives; not confirmed as the cause); whether it depends on the stream (a public HLS stream with 14 streams, against a local one with 2); how long the server takes at most; versions 10.7 to 10.10.

Not done now because the Back and pool-slot design belongs with the `failure-not-empty` project's slow-server work, and the cause should be found first.

#### `AudioStream()` and `setupVideoContentWithAuth()` can send the text `null` in stream URL params `[fid: stream-url-params-send-null]` `[captured 2026-10-13]` `[touches: source/api/items.bs#AudioStream, components/ItemGrid/LoadVideoContentTask.bs#setupVideoContentWithAuth]` `[ride-along]`

`items.AudioStream()` passes `mediaSources[0].container` and `.id` straight into `params`, and `LoadVideoContentTask.setupVideoContentWithAuth()` passes `PlaySessionId` and `Container`, which can be `invalid`. `buildParams` turns `invalid` into `k=null` (tech-debt `buildparams-no-array-support` records that behavior but says no caller sends such values; these two can). Found by the docs-voice comment pass, checked against the code 2026-10-13. Close it by guarding the fields (omit a missing one) and adding a spec case for each caller.

#### Upstream watch: server keeping not-yet-started series out of Next Up again `[fid: jellyfin-next-up-first-episode-filter]` `[captured 2026-10-20]` `[waits-on: after:2026-12-28]` `[touches: source/api/items.bs#buildHomeNextUpParams, source/api/items.bs#nextUpNeedsStartedFilter]`

Watching upstream: Jellyfin restoring a server-side way to keep the first episode of a series with no played regular episode out of `GET /Shows/NextUp`: a new query parameter, or `DisableFirstEpisode` acting again. jellyfin/jellyfin#13687 removed the filter in 10.11; its report, jellyfin/jellyfin#13743, was closed by the stale bot

Last upstream version seen: Jellyfin `v12.2`: Next Up takes no filter parameter (checked 2026-10-06). Moved here from the retired `docs/signals-backlog.md`, where this was the `jellyfin-next-up-first-episode-filter` row.

Where JellyRock stands: Home's Next Up drops those episodes client-side wherever the request does not ask the server to (`nextUpNeedsStartedFilter()`: 10.8-10.10 with Max Days on, and every 10.11+ server), at one extra round of lookups on Home's first paint (measured 2026-10-06 on a Stick 4K against 12.1: +377 ms). Decision `next-up-started-series-filter`

When it moves: verify the new filter with `npm run jellyfin:matrix`, register it as a version-gated parameter (decision `version-gated-query-parameters`), send it from `buildHomeNextUpParams()`, and recognize it in `nextUpNeedsStartedFilter()` so those servers skip the client lookups

#### Nobody has checked whether Roku's FLAC seek defect also hits FLAC in an Ogg container, which the workaround skips `[fid: ogg-flac-seek-unchecked]` `[captured 2026-10-21]`

The FLAC seek workaround (#662, ADR 0052) marks a stream `isFlac` only when its container is `flac` (`AudioStream` in `source/api/items.bs`). The device profile also direct-plays an `ogg` container probed for `flac` (`deviceCapabilities.bs`), so FLAC audio in an Ogg file seeks natively, with no server stream, and nobody has checked whether Roku's short-last-frame seek defect hits it too. Found in the PR #1234 review, 2026-10-21.

Close it on a device: seek to 50% in an Ogg file holding FLAC whose last frame is shorter than its frame size. If it stalls before the end like a `.flac` does, extend the check to the audio codec and cover it in `audio-seek.spec.js`; if it ends cleanly, record that here and drop the entry. Why not now: it needs such a fixture, which the demo server does not have.

#### `fetchAsync` overwrites a pending request that reuses its `requestId`, so the first promise never settles and the second can settle early `[fid: fetchasync-reused-requestid-orphans-promise]` `[captured 2026-10-28]` `[touches: source/api/apiPromise.bs#fetchAsync, tests/source/unit/api/apiPromise.spec.bs]` `[related: fid:promise-rejection-missing-reason]` `[pinned]`

**Root cause:** `fetchAsync()` in `source/api/apiPromise.bs` keys its pending registry (`m.__apiPromisePending`) by the caller's `requestId` alone and overwrites an existing entry without checking. The result node and the timeout timer are tagged with that id, and the handlers find the entry through `event.getNode()`. So a second request under an id still pending (1) leaves the first promise with no entry, so it never settles and a `promises.all` over it hangs; (2) leaves the first `isDone` observer in place, which on firing settles the second entry from the second result node's `result`, usually still `invalid`, so the second promise rejects as `"timeout"` before its own answer arrives; (3) leaves the first timer running, which on firing abandons the second request in the pool through `timeoutApiPromiseIn()`.

**History:** in place since `f712a9d3` (#624, the promises adoption); never fixed and undone. It already bit once: `fe48a073` fixed the SyncPlay menu's double OK, where a second group-list fetch under the same id left the first wait open and the screen blank, by giving that caller unique ids and a guard. Callers work around it one by one (`VideoPlayerView.fetchNextEpisode()` says "a reused `requestId` is a pool-contract bug").

**Depends on it:** about 35 `fetchAsync` call sites. Several use an id that can repeat while pending: `"favoriteToggle-" + item.id` and `"watchedToggle-" + item.id` (an `isLoading` guard protects them), `"filters-" + parentid`, `"libraryBackdrop-" + libraryId`, `"nextEpisode-" + m.top.id`, the five `"subtitle…-" + m.top.itemId` ids, `"quickConnectEnabled"`, and `SyncPlayManager.fetchQueue()`'s `"syncplay-queue-<lastUpdateMs>-<page>"` into `promises.all`. The RTA fault injection (`apiFaults.take` in `ApiQueueTask`) matches on the `requestId` the pool sees, so a fix keeps that string. `tests/source/unit/api/apiPromise.spec.bs` has no case for two requests under one id.

**Caller audit (2026-10-27, read from the code):** one caller is exposed with no guard: `schedule.loadProgramDetails()` uses `"liveTvProgram-" + programId` and marks a program loaded only on success, so focusing program A, then B, then A again while the first A is pending reuses the id; the first A's observer then settles the second as a `"timeout"` and the details pane does not fill on that focus. `SyncPlayManager.fetchQueue()` is exposed only if a queue update repeats a `lastUpdateMs`. The rest are guarded by hand: `isLoading` (favorite, watched), `GridPresenterBase`'s `filtersInFlightFor` (its comment names this flaw), `libraryBackdropPendingId`, `checkedForNextEpisode`, `claimMutation()` in `SubtitlePanel`, and once-per-mount calls; the rest use a sequence number.

**Options:**

- `unique` (recommended): `fetchAsync` makes a private registry key from a per-`m` counter (`requestId + "#" + n`) and tags the result node and timer with it; the pool, logs, fault injection and error AAs keep the caller's `requestId`. Each request settles on its own. `apiPromise.bs` plus one spec case. Risk: anything that reads a result node's or timer's `id` as the caller's id sees the new key; grep that nothing outside `apiPromise.bs` does.
- `supersede`: on a collision, reject the earlier promise with `reason: "superseded"` and tear it down first. Every caller's `.catch` fires on an ordinary double press, which can toast errors.
- `refuse`: reject the new call at once as `"duplicate"`. A caller that retries or re-fetches under the same id gets a rejection instead of data.
- `warn`: a debug-build print on a collision. Fixes nothing.

**Close it:** build `unique` test first (a spec that submits two requests under one id and asserts both settle with their own result), run it on a Roku with `npm run test:tdd`, then drop the caller-side workarounds' comments that call this a contract bug only if they become wrong. Filed rather than fixed during SyncPlay phase D because it is a shared-mechanism change outside that work.

**Not checked:** whether any of those callers fires twice under the same id while the first is pending (for example, `fetchQueue` seeing the same `lastUpdateMs` twice through a re-follow); the early settle of the second promise by the leftover observer is from reading the code, not a device run.

**Tracked in** [#1272](https://github.com/jellyrock/jellyrock/issues/1272); close it with the fix.

#### Out-of-spec Dolby Vision `mp4` files may still direct-play into Dolby Vision mode on 10.9 and 10.10 `[fid: dovi-out-of-spec-mp4-before-1011]` `[captured 2026-11-06]`

Jellyfin 10.9 and 10.10 report a Dolby Vision profile 8 stream with compatibility ID 6 as `DOVIWithHDR10`, which the HEVC range list already takes, so `allowHdr10DoviInvalid` (`source/api/items.bs`, MKV only since PR #1325) never sees it and an `mp4` file of it direct-plays. On 10.11.11 the same file tagged `hvc1` played with the Roku in Dolby Vision mode, carrying the out-of-spec configuration (measured 2026-11-05 on a Roku Ultra `4850X`, decision `dovi-invalid-hdr10-direct-play`), so it most likely does the same on 10.9 and 10.10, as it did before PR #1325. A `dvh1`-tagged one is repackaged on every server from 10.9 by `refuseDvh1DolbyVision`; that conversion keeps the Dolby Vision data in the video, and on 10.9 and 10.10 no server code strips it.

Check first: play the compatibility ID 6 `hvc1` and `dvh1` clips under `dovi-invalid/` in the test servers' Testing library from 10.9.11 and 10.10.7 on a Roku with a Dolby Vision TV, and read `Video.streamingSegment.hdrModeStr`. If either plays in Dolby Vision mode and the picture is wrong, or fails, have those requests drop the Dolby Vision range types for a stream `isOutOfSpecHdr10Dovi` marks, as `refuseDvh1DolbyVision` does.

Not checked: any of this on 10.9 or 10.10 on a device; whether a Roku shows the out-of-spec Dolby Vision with the right colors.

#### A network blip at startup signs the user out and deletes the saved token, as if the server had rejected it `[fid: saved-token-cleared-on-network-error]` `[captured 2026-12-18]` `[project: device-tests-reliable:trust-the-verdict]` `[touches: source/loginRouter.bs#validateSavedToken, source/loginRouter.bs#resolveUser, source/api/baseRequest.bs#getJson, source/api/sdk.bs]` `[pinned]`

At a cold start with a saved user, `resolveUser()` in `source/loginRouter.bs` checks the saved token with `validateSavedToken()`, which calls `AboutMe()` (`sdk.users.Get`, through `getJson()` in `source/api/baseRequest.bs`). `getJson()` returns `invalid` on a timeout, a canceled wait or an empty body, and never reads the HTTP status, so `validateSavedToken()` returns the same `false` for a network blip as for a 401. `resolveUser()` then tries a no-password login, which fails on the same network, and deletes `authToken`, `username`, `primaryImageTag` and `active_user`, then calls `user.Logout()`. The window: `ServerInfo()` answered, then `/Users/{id}` timed out or came back empty. Inherited from upstream v2.2.5 (present since `56ba33be0`).

Design cause: `getJson()` is a second request path beside `requestWithJsonOnSuccess()` (same file), which returns `ok`, `statusCode` and `json`, and whose failures `apiResponse.jsonFailure()` classifies. Only `sdk.bs` still calls `getJson()`, from three places (`users.Get`, `users.GetPublic` and one more).

Callers: every cold start with a saved user, the user picker's `onUserSelected` (falls back to a no-password login), and the server-connect path. No test reaches the network-failure branch; `SessionIsAuthenticated.spec.bs` covers only the node state.

Why it belongs to device-tests-reliable: a sign-in that fails on a server blip signs the RTA device out mid-suite, so a sign-in or restart case can fail for a reason that is not the code under test.

Options (from a /snag on 2026-12-18, session 36):

- `one-path` (recommended): move the three `sdk.bs` callers to `requestWithJsonOnSuccess()` and delete `getJson()`; `validateSavedToken()` returns valid, rejected or unreachable; only a 401 or 403 clears the token, and unreachable keeps it and shows the server screen with the existing "Server not found, is it online?" message. Touches `baseRequest.bs`, `sdk.bs`, `loginRouter.bs`, `ApiClient.bs`, with Rooibos cases per outcome and a device sign-in check. Risk: server info and the public user list change how they report errors, so the sign-in flows need a device pass.
- `login-only`: a status-carrying request and the three outcomes for the token check only; `getJson()` stays for the other two callers, so the weaker path stays.
- `doc`: a hazard comment above `getJson()`; users keep losing their sign-in.

Not done at capture: it needs its own plan, Rooibos cases and a device pass.

Not checked: whether Jellyfin sends a JSON body with a server error status, in which case `getJson()` returns it as if it were a user (a second wrong path); how often the window is hit in the field.

Closes when a timeout or empty answer during the token check keeps the saved sign-in, and only a rejected token clears it, with a Rooibos case for each outcome.
NOTE: saved-token-cleared-on-network-error is not on origin/main yet (as of the last fetch): uncommitted. A worktree started from origin/main (a project's or a build's) will not have it: push or land that first.

### tests

#### Remaining RTA gallery screens after #621 (`personDetails`/`seasonDetails`/`episodeDetails`/`audioDetails` are now done via the `openChildDetailByRowType` content-based row helper). Content-blocked on the richer custom server (zero demo content): `BoxSet`, `Photo`/`PhotoAlbum`, `MusicVideo`, Live TV, OSD per-button dialogs, and the non-cast extras rows (trailers/special features/similar). The `Networks` TV view is captured when the demo's series has a network, which varies, and skipped otherwise (`TV_NETWORK_PRESENT`). `[fid: rta-gallery-screens-remaining]` `[captured 2026-06-11]`

#### The `ws://` `DeviceId` session binding has no end-to-end gate `[fid: ws-deviceid-session-binding-ungated]` `[captured 2026-07-30]`

(#743 follow-up): RTA drives the `https://` demo server (`tests/rta/config.js`), but the `ws://` receiver only runs against an `http://` server (`remoteProtocol.isHttpServer`), so RTA takes the long-poll branch and never exercises the socket at all. The real binding was verified manually against a local 10.11.11 server using a token deliberately minted under a mismatched `DeviceId` (PR #747); `scripts/lint/socket-auth-binding-check.js` now gates only the SOURCE SHAPE those runs validated. Closing the gap needs RTA to target a local `http://` Jellyfin, which conflicts with the demo server's license-clear screenshot role — so the open question is whether a second RTA target is worth standing up. **2026-08-06: promote this to its own tracked project (`/start-project`) rather than growing it as a bullet — it now has FOUR independent drivers and carries a real decision (second RTA target vs. re-pointing the existing one) that reads like an ADR.** Driver 2, from PR #770: the public demo server cannot exercise the `View All` row affordance at all — it renders only above 5 items in a genre, and measured against `demo.jellyfin.org/stable` on 2026-08-06 the maxima are 4 (movies, 14 genres), 5 (music, 3 genres) and 1 (`tvshows`, 3 genres), so `populateGenreRow`'s View All + `collectionType`-inference block is unreachable by any automated test on that fixture. Driver 3: the fixture keeps shrinking out from under us (it reset away the playlists library, and the vacuous-assertion rule now in `tests/rta/CLAUDE.md` exists because of it), so content-dependent coverage is capped by a server we do not control. **Driver 4, from the #288 phase-3 dialog PR (2026-08-22): the cast-message dialog has ZERO functional coverage for the same structural reason — showing it needs a `GeneralCommand{DisplayMessage}` from a real sender, and the only route to one is the `ws://` receiver this entry is already about.** That PR's new `JRDialog` subheading slot could only be seen on a device by hand-patching a throwaway build to give a REACHABLE dialog a subheading; it ships gated by unit specs and an eyeballed capture, with nothing driving the real flow. This driver is **narrower** than a second RTA target, though, and worth checking first: Jellyfin's `POST /Sessions/{id}/Message` reaches the session over `https://` too, so a session-message helper in `tests/rta/lib/jellyfin.js` may close it without any fixture work — and it would be the first end-to-end exercise of `remoteDispatch` either way. **Driver 5, from the #288 phase-4 playback-info PR (2026-08-25): the report's richest paths cannot be rendered on this fixture at all.** The rebuilt playback-info report shows Dolby Vision profile labels, spatial-audio format, bit-depth conversion and a scrolling body — and `demo.jellyfin.org/stable` serves a single 1080p `h264` / stereo AAC file, so every one of those rows is either absent or trivially short in the only capture anyone can take. The transcoding half had to be forced by seeding a 1 Mbps bitrate cap, which exercises the code path but not the CONTENT: nobody has seen a Dolby Vision / TrueHD report render, and the two defects this PR shipped-then-fixed were both found by looking at a screenshot. This driver is about fixture *richness* rather than protocol reach, which is a different axis from drivers 1 and 4 and argues the same way. A local seeded fixture is achievable license-clear — the demo server itself runs on public-domain film (Dracula, Night of the Living Dead, The Great Train Robbery) plus Blender's freely-licensed open-movie shorts; the problem is control, not sourcing. Not scaffolding it now — this bullet is the capture.

#### RTA playback specs cannot run on the Ultra `.178`: a runtime deep-link cast does not navigate to the player, so nothing ever plays. `[fid: rta-playback-specs-cannot-run-ultra]` `[captured 2026-08-29]` `[pinned]`

Narrowed on 2026-08-26 — the symptom LOOKS like "the OSD never opens" (`nav timed out waiting for osd visible`), but a probe that waits blind instead of gating on ECP shows the app still on Home: focus is `#overhang`, `#osd` DOES NOT EXIST, and `/query/media-player` reads `close`. No player is mounted, so there is no OSD to open. **This may be a real user-facing bug rather than a harness one** — it is the runtime deep-link path (`main.bs`'s `roInputEvent` branch → `stashDeepLink` → `onRuntimeDeepLink`), which is how a cast from another Jellyfin client starts playback. **INTERMITTENT**: earlier runs the same day DID reach `PlayerHostView`, and it reproduces on BOTH the demo server and a healthy LAN server, so it is neither fixture content nor server load. **Not the branch** — a control run of the commit before the #859 review round failed identically, and that same commit passed 8/8 on `.177` the same morning. **Start here, do not re-derive:** four explanations were tried and all four disproved by measurement — a hidden dialog swallowing keys (focus was on `VideoPlayerView`), a buffering stall (`player=play`), `stateAllowsOSD()` refusing (`videoNode=playing`, which it accepts), and a flaky demo server (reproduces on a local server too). Failure records now carry `player=` and `videoNode=`; read them first. Untested candidates: whether the cast is ignored by the server-match branch in `onRuntimeDeepLink` (a mismatch stashes or toasts rather than playing), whether the ECP input arrives at all, and whether `hardRelaunch` races the app's readiness to accept one. Worth an issue if it reproduces by hand.

**A second shape, 2026-11-10, with a player mounted.** Two runs of `syncplay-controls`, `syncplay-correction`, `syncplay-reload` and `syncplay-menu` on the Ultra (Roku OS 16.0.4) against a local 12.4 server, one with the SyncPlay shadow hooks and one at the commit before them, failed the same 15 cases. Each is a key press during playback that does not reach the player: Play, Right, Up and Replay, sent by `press()` in `tests/rta/lib/steps.js`. Examples: `nav timed out waiting for the trick-play bar up after three Right presses (last=false)` and `waiting for the group paused on this member's Play key (last="Playing")`. Unlike the shape above, the player is there: the failure dump reads `view=PlayerHostView`, focus on `VideoPlayerView`, `state: playing`, `player: play`, `isRemoteDisabled: false`. The 36 cases that pass move the player by group commands, and the menu cases that walk the overhang with keys pass, so ECP keys work outside playback. Root cause not confirmed. Ruled out: the shadow hooks (the control fails the same way) and the merge of `main` before the runs (it changed no app code). The same specs passed 49 with 1 skipped on a Stick 4K (Roku OS 15.3.4) the same morning; no record of them ever being run on the Ultra was found.

Options: `remote` (the operator presses Up and Play on the Ultra's own remote during any video in the dev build and reports what happens, which splits "the app ignores keys on this device" from "ECP keys behave differently there"); `probe` (run one playback spec outside SyncPlay on the Ultra and the same four specs on the Stick 4K, then add throwaway key logging if it is still unclear). Recommended: `remote`. Pinned 2026-11-10 at the operator's `ok`: if the real remote is affected this is an app bug on that device.

Not checked: whether the physical remote works during playback on the Ultra; whether playback specs outside SyncPlay fail the same way there; whether it is the OS version or the model; whether the same specs still pass on the Stick 4K today.

**The low-end Stick too, 2026-11-13, outside any group.** In plain playback of a direct-play movie, ECP Right, Right, Fwd, Left and OK each did nothing: no scrub bar, no OSD, the node stayed `playing`, and the Back after each did not leave the player (a throwaway probe; its spec is in the SyncPlay project's spikes). So the second shape is not the Ultra's alone, and not specific to SyncPlay. The same keys reached the player on the Stick 4K the same day. Still not checked: the physical remote on either device.

**The low-end Stick, 2026-11-17: the physical remote works, and the OS takes the focus at playback start.** The operator confirmed that on the low-end Stick the remote's Up opens the OSD during playback, and that nothing is drawn over the picture. A throwaway probe (local 12.4 server, outside any group) sent single presses through `press()` with the video playing, the position advancing and focus on the player: 0 of 120 (20 each of Up, OK, Right, Left, Play and Back) and 0 of 24 in earlier runs reached it. Temporary prints in `VideoPlayerView.onKeyEvent` and `JRScene.onKeyEvent` printed nothing during playback, while the same print fired for presses on Home. In each of those playbacks whose console was kept, Roku sent the app an `roDeviceInfoEvent` with `appFocused: false` as the video started (Roku's docs: "the System Overlay takes focus"), and `appFocused: true` only at exit; in the one playback without that event, every press arrived. Sending each key as a separate press and release changed nothing. So on that device it is not the app: something in the OS takes the focus at playback start and keeps network-sent keys from the app. What takes it, and whether the Ultra's failures share the cause, is not known. Member-driven SyncPlay cases run there (80 of 80 steps, 2026-11-17).

#### Exercise `scripts/capture-screenshots.js` and `tests/rta/demos/run.mjs` on hardware against the new `lib/registry.js` snapshot/restore. `[fid: capture-screenshots-demos-registry-hardware]` `[captured 2026-08-10]`

Both were migrated off the removed `snapshotSession`/`restoreSession` pair and their imports verified statically, but neither was RUN this session — a screenshot matrix is ~15 min × 5 locales and the demo runner needs an operator at its stop gate. They keep the in-process `armRestoreOnInterrupt` path, which is correct for main-process scripts (nothing else installs an exiting SIGINT handler there) but is now the only interrupt path not proven end-to-end; `scripts/rta-run.js`'s parent-owned path was verified on `.178` 2026-08-10.

#### The demo server's hourly reset is a candidate cause for WHOLE-SUITE flake, not just the two screens it was filed against. `[fid: demo-server-hourly-reset-suite-flake]` `[captured 2026-08-11]`

The reset itself is already recorded (2026-08-02, above: `demo.jellyfin.org/stable` resets hourly, which is why `playlistsLibrary`/`playlistDetails` are content-flaky) — what was never drawn from it is the consequence for a full run. A `npm run test:rta` pass is ~13 min (13.6 and 13.7 min measured on `.177`, 2026-08-10), so any run starting after roughly 46 minutes past the hour has the reset land **mid-run**, and that surfaces as an unrelated-looking nav/lookup timeout rather than as an obvious fixture error. **Precision, because the original wording implied a seeding step that does not exist:** the suite seeds only the *registry* (`lib/seed.js` — which server/user to sign into); it makes no server-side writes beyond auth (`postJson` is called once, from `authenticate`). What the reset actually changes underneath a run is the demo server's *own* content (playlists have come and gone) plus state the run creates *through the app* — the watched toggle in `dialogs.spec.js`, resume points from `deeplink.spec.js`. The mechanism holds; "its seeded state" was the wrong name for it. That makes it a named, testable candidate for [#789](https://github.com/jellyrock/jellyrock/issues/789)'s intermittent `screens.spec.js` failures, and a third candidate for #785's *"four back-to-back full suites degraded into unrelated failures"* alongside cumulative polling load. **It does not explain #800** — that window (15:45–15:52 UTC) never crossed the top of the hour, and there is now a unit test asserting exactly that, so this entry cannot quietly hand that open investigation a cause it does not have. **The cheap first probe now exists** ([#803](https://github.com/jellyrock/jellyrock/pull/803)): `scripts/rta-run.js` records each run's wall-clock window in `out/rta/run-meta.json`, flags a run that crosses the top of the hour, and stamps `afterHourBoundary` on every captured failure — which also gave that file the reader its "written by four entry points, read by nothing" debt asked for. So this is now a **measurable** question rather than a speculative one, and answering it falls out of the Phase-3 flake baseline rather than needing its own experiment. Working around a fixture that resets under you is recurring effort that belongs on the self-hosted-fixture project's ledger, next to its existing three drivers — the demo server is still the right call today at ~98% and it is the only license-clear source for store screenshots.

#### Why the overhang walk's first Up is sometimes lost is open: the run ledger now records each re-press with the evidence `[fid: focus-overhang-item-index-dead]` `[captured 2026-08-19]`

The first Up from Home to the overhang is sometimes lost, and nobody knows why yet. `focusOverhangIcon` recovers by re-pressing Up (`overhangWalkKey` picks the key from where focus is), so a lost Up no longer fails a run, but a silent recovery would hide the cause. Since 2026-12-14 each re-press writes a recovery to the run ledger, `what: 'first Up did not leave Home'`. Its `observed` fields answer the question: `keysDroppedSinceUp` above zero means the app dropped a key on purpose during a screen swap ([ADR 0070](adr/0070-keys-during-a-screen-swap-end-at-the-scene.md)), so the next step is to send the first Up through `press` with `causes`; zero with a short `msToResend` means the Up was slow, not lost, so the re-press is benign; zero with a long `msToResend` is still unexplained, and `focusAtResend` says where focus was. Home resting off row 0 before the escape is recorded too (`what: 'Home off row 0 before the overhang'`). Act when the first such record appears; until then there is nothing to do. Ruled out already: the item index (`Home.onKeyEvent` reads only `rowItemFocused[0]`, and the old `[0,2]` records were the old walk's own Right presses), and Home still filling (a held skeleton escaped fine on the first Up).

#### Re-baseline the `.177` RTA full-suite timing band — every recorded figure now predates a test-population change, and the population has moved TWICE in two days. `[fid: rta-177-timing-band-rebaseline]` `[captured 2026-09-09]`

The original 1289.9–1330.2 s band was measured at **60 passed / 2 skipped**. It then ran **58/4** when the demo server reported Quick Connect disabled, so `quick-connect.spec.js`'s two `testCtx.skip('server reports Quick Connect disabled')` tests stopped running (the other two skips are the `BENCH_ENABLED` bench specs, as before) — three consecutive runs at 1263.66 / 1256.13 / 1266.45 s were written up across two sessions as an unexplained sub-baseline drift and were simply a smaller suite. **As of 2026-09-08 it has moved again, in the other direction:** the demo server re-enabled Quick Connect (those two tests run again) AND `dialogs.spec.js` gained a NEW skip — Jellyfin **`v12`** landed on the demo server and dropped Dracula's color version, so the hero reports one `MediaSource`, `OSD.setButtonStates()` correctly removes `#showVideoSourceMenu`, and the `osd video-source` test now skips its absent precondition (0 of 11 demo movies have >1 `MediaSource`, so no other item can stand in for it). **So neither the 1289.9–1330.2 s band nor the 58/4 figure describes a current run — treat both as unverified.** **Still not established:** that the two Quick Connect tests account for the whole ~25–30 s. That is now answerable, since QC is enabled again — but it needs a run on a QUIET device (a parallel local session caused a mid-run sign-out on 2026-09-08) with a HEALTHY fixture (the same day's third run self-classified `blocked` on a 503 from the freshly-upgraded server). Until then, do not read a sub-1290 s run as an anomaly, and do not treat any recorded band as a floor the suite is beating.

#### No spec in the repo instantiates a SceneGraph cell component, so cell BEHAVIOR is unreachable by unit test — only the pure helpers around it are covered. `[fid: no-spec-instantiates-cell-component]` `[captured 2026-08-21]`

Every existing spec tests namespace or pure functions (`cellLoad`, `textureManager`, `rowItemImage`, `rowItemText`); none creates a `JRRowItem` / `GridItem` node, so anything reading or writing `m.poster` / `m.itemPoster` has no unit-level home. **Concrete instance, not a hypothetical:** #840's `deferTextureLoad()` fix is a genuine behavior change on the bind path — it clears the poster URI so `isTextureUnloaded` is true by construction, which stops `unloadTexture()` early-returning forever on a recycled cell and stops the previous item's poster surfacing under a new item. Its only verification is `validate` + `test:rta` 48/48 + a measured four-field null on device (`loadsStarted` p=1.0000, `wipesReload` p=1.0000, `binds`/`unloads` p=0.17). That is real evidence, but the null is the weakest kind — it says nothing changed measurably, not that the right thing happens. The ORDER inside that sub is load-bearing and untested: the flag must be set BEFORE the URI is cleared, or `onPosterLoadStatusChanged` sees Roku's synthetic `failed` status without the guard that swallows it. **Fix shape:** establish one Rooibos pattern that builds a cell node with a stubbed content root and asserts against its fields, then backfill the two or three cases that matter (defer clears the URI; the flag precedes the clear; a failed image does not reload while an unloaded one does). Filed as a harness gap rather than against #840 — the pattern is missing repo-wide, not in that PR.

#### Two integration tests report neither pass nor fail, so the suite cannot add up its own results. `[fid: two-integration-tests-no-result]` `[captured 2026-08-21]`

`npm run test:integration` reads **Total: 57 / Passed: 55** with `Crashed: 0`, `Failed: 0`, `Ignored: 0` and `RESULT: Success` — 2 tests are counted in the total and land in no outcome bucket. Reproduced standalone on a Stick 4K (OS 15.3.4) 2026-08-21, and it composes into `test:all` exactly (2757 unit + 57 = 2814 total; 2757 + 55 = 2812 passed), so **CI has been reporting the same gap on every run and passing**. Pre-existing and unrelated to the branch that surfaced it — #841 adds one unit spec and touches no integration test. **Why it matters:** a test reporting no outcome is indistinguishable from a test that silently did not run, and this is the suite covering registry + migration behavior, where a silently-skipped test is most expensive. Note also that only **57 of 142** declared `@it` cases under `tests/source/integration/` execute at all; that may be deliberate config scoping or the same hole one level up, and it is unexplained either way. **Fix shape:** identify the 2 by diffing declared `@it` decorators against the runner's per-test report lines, then either make their outcome explicit or make the harness fail when the total doesn't reconcile — a suite that can't account for its own tests can't be trusted to report a regression. Found while verifying #841 for merge.

#### A mutation-testing pass must verify the mutation ACTUALLY APPLIED, or it reports false survivors. `[fid: mutation-pass-must-verify-applied]` `[captured 2026-08-23]` `[touches: tests/CLAUDE.md]` `[ride-along]` `[related: fid:sub-floor-measurement-not-a-result]`

In PR #846 two `sed`/`python` replacements silently matched nothing, so the file was unchanged and the suite passed — which is indistinguishable from a well-tested line, and reads as "this guard is redundant" when in fact it was never probed. Hit **twice in one pass**; re-run properly, one mutation was caught and one exposed a real gap. **Fix shape:** the harness diffs the mutated file against a pristine copy and refuses to run the suite on a no-op (prints `!! NO-OP` instead). Fold the rule into [`tests/CLAUDE.md`](../tests/CLAUDE.md) beside the existing mutation guidance, since the harness is hand-rolled per session and the lesson otherwise dies with the transcript. Related but distinct from the vacuous-test class this repo has hit three sessions running: there the test was real and asserted nothing useful; here the *check on the test* was the thing that verified nothing.

#### A sub-floor or zero measurement is not a result, and two candidates proved it in one session. `[fid: sub-floor-measurement-not-a-result]` `[captured 2026-08-23]` `[touches: tests/CLAUDE.md]` `[ride-along]`

Building the Task-thread ceiling (ADR 0031), an append into `GetGlobalAA()` measured BELOW the apparatus floor and `m.global.taskLedger.push(x)` measured a plausible 58 µs — and the second one **did nothing**, leaving the field at its original length after 200 pushes, because reading a node's array field returns a COPY. Both are indistinguishable from a correct cheap operation unless the postcondition is asserted; had the second shipped, the ledger would have been permanently empty and the ceiling silently disabled with every test still green. **Fix shape:** fold the rule into [`tests/CLAUDE.md`](../tests/CLAUDE.md) beside the existing mutation guidance — a benchmark cell must return something that proves the work happened (a resulting length, a count), and a reading at or below the floor is a prompt to add that proof, not a result to report. Sibling of the mutation-no-op entry above: there the check on the test verified nothing; here the check on the *measurement* did.

#### The RTA specs cannot run against an `.env` server that has been re-pointed, and the failure does not say so. `[fid: rta-specs-repointed-env-server-silent]` `[captured 2026-08-24]` `[touches: tests/rta/specs/dialogs.spec.js]`

`RTA_CONFIG.heroMovie` is `"Dracula"` and the other content-dependent expectations (`trickplayMovie`, `searchQuery`) likewise describe the PUBLIC DEMO's library — `tests/rta/config.js`'s own header says as much — but `RTA_SERVER_URL` changes only the SERVER. So a contributor who points `.env` at their own Jellyfin gets `tests/rta/specs/dialogs.spec.js` dying in `beforeAll` with *"could not resolve the hero movie on the demo"*, which reads like a device fault or a flake and is neither. Cost two full runs to diagnose on 2026-08-24 before `RTA_SERVER_URL=https://demo.jellyfin.org/stable RTA_SERVER_USER=demo RTA_SERVER_PASS=` was used instead. **Fix shape:** the setup already knows both facts it needs — the configured server is not `PUBLIC_DEMO_SERVER`, and the expected title is absent — so it can say *that* ("`heroMovie` 'Dracula' is not on <server>; content-dependent expectations describe the public demo") or skip the content-dependent specs outright rather than failing them. Related to the self-hosted-fixture entry above, but much narrower: this is a diagnostics/ergonomics gap, not a fixture-sourcing one.

#### The other three cell sweeps still publish conflated totals. `[fid: other-cell-sweeps-conflated-totals]` `[captured 2026-08-24]` `[touches: tests/rta/lib/nav.js#navCellSweepGrid,tests/rta/lib/nav.js#navCellSweepExtras,tests/rta/lib/nav.js#navCellSweepSearch]`

`cellSweepHome` now reads the cell-load counters at the settle gate (`readCellCounts` in [`tests/rta/lib/steps.js`](../tests/rta/lib/steps.js)), so its report line separates what the screen did loading ITSELF from what the sweep provoked. That split is why the separation matters: measured on `.177` against the 13-library server, n=40, the sweep’s contribution is **exactly constant on the two fields that carry the argument** — `binds` +16 and `appearances` +75 on every launch, in both modes — while the published total spans `binds` 222-251, so **all** the run-to-run spread is page load. (The other four counters move by ±1-2 and the mechanism is unresolved: the page-load tail crossing the gate was measured and rejected, corr = 0.275.) `cellSweepGrid`, `cellSweepExtras` and `cellSweepSearch` still emit one end-of-session total each, so any figure of theirs that moves between launches cannot be attributed the same way Home’s was, and a reader has no way to tell. **Fix shape:** `readCellCounts` is already batched and unit-tested, so the work is picking the gate to read at — unlike Home each of those three calls `reportSweep` without a settle object, so there is no established "structure has stopped moving" instant to subtract from. Deferred from the `task-thread-budget` session that built it because the Home question did not need them.

#### `ordering-asserts-presence` re-walks the enclosing test body once per ordering assertion. `[fid: ordering-asserts-presence-rewalks-body]` `[captured 2026-09-09]` `[touches: scripts/lint/eslint-rules/ordering-asserts-presence.js#provenPresentIn]` `[ride-along]`

`provenPresentIn(enclosingBody(node))` runs inside the `CallExpression:exit` handler, so a test block with N ordering assertions does N full walks of the same body — O(N x body) instead of O(body) — on every lint run. Deferred in the same audit for a measured reason: the whole JS lint is 2.3 s, so this is invisible today. **Fix shape:** cache the per-body result in a `WeakMap` keyed on the body node. Revisit only if lint time becomes a complaint.

#### `demo.jellyfin.org/stable` now runs 12.1.0: default RTA + `SessionManagement.spec` no longer exercise 10.11 (only local servers do) `[fid: demo-server-12-1-no-10-11-coverage]` `[captured 2026-09-15]`

#### RTA's `screens.spec` intermittently fails `nav timed out waiting for <type> grid (last=undefined)`, and it is NOT branch-specific. `[fid: screens-spec-grid-timeout-flaky]` `[captured 2026-09-19]`

Measured 2026-09-17 on `.177` against the public demo: untouched `main` (252a851b) failed `musicLibraryGenres` this way, while a feature branch failed 2 then 3 DIFFERENT screens across consecutive runs, and a full run on the same branch was clean apart from a genuinely absent playlists library. The app is on a loaded screen when the wait expires, so the navigation never happened rather than the grid failing to load; `task-thread-peak` reads 8-9 live (gate 30) and the demo server answers in under a second, so neither thread exhaustion nor server health explains it. Suspects not yet separated: the demo's hourly reset churning library ids mid-suite, and the spec's rapid screen-to-screen navigation. Worth pinning down before anyone reads a red `screens.spec` as a regression — it costs a full A/B against `main` every time, as it did here.

#### The test bsconfigs load 3 BSC plugins where the dev build loads 19, so a rule violation in `source/` / `components/` is invisible to `test:tdd` and `test:unit`. `[fid: test-bsconfigs-load-3-of-19-plugins]` `[captured 2026-09-20]` `[touches: bsconfig-tests-base.json,docs/architecture/build-and-tooling.md]`

All five test configs (`bsconfig-tests.json`, `-tests-unit`, `-tests-integration`, `-tests-complete`, `-tdd-sample`) carry only `rooibos-roku`, `bslint` and `translation-keys`; `bsconfig.json` carries all the custom ones (`no-raw-run`, `no-task-fanout`, `no-same-node-relaunch`, `unobserve-before-release`, …). The omission looks deliberate rather than a gap in any one file — it is identical across all five, and `bsconfig.json`'s `files` never includes `tests/**`, so several plugins would fire on spec code where their rule does not apply. Nothing is ungated (pre-push and CI both run the full build), but the feedback arrives a cycle later: observed 2026-09-20 when new `source/utils/` code was only checked against those plugins by the RTA run's full build, after `test:tdd` and `test:unit` had both gone green. **Fix shape:** add the pure-diagnostic plugins to the test configs with a `diagnosticFilters` entry scoping them off `tests/**`, and write the rationale down either way — no doc currently states why the lists differ.

#### `dialogs` "a user-capped bitrate transcodes" passes in ISOLATION and fails inside the full suite — it is order/state-dependent, not flaky-random. `[fid: dialogs-bitrate-test-order-dependent]` `[captured 2026-09-20]`

Measured 2026-09-20 with `The Dark Knight` on the local servers: **9/9 passes in isolation** (three runs each on 10.11.11, 12.0.0, 12.1.0) against **2 of 3 failures in-suite** (failed on 10.11 and 12.1, passed on 12.0). The isolation result is what rules out a server-version cause, and it is worth keeping: the in-suite pattern looked exactly like a 12.1 regression until the isolated runs were done, and a spec that only fails in company is a gate nobody will trust. The failing assertion is that the transcode reasons contain a label matching `Bitrate`/`BitRat`, so the likely mechanism is residual state from an earlier `dialogs` test (the report/OSD is left open, or the capped user setting has not settled) rather than the cap itself. **Fix shape:** find what the preceding tests leave behind before touching the assertion — the assertion is probably right. Reproduce either way with `node scripts/rta-run.js tests/rta/specs/dialogs.spec.js` (fails) vs adding `-t "user-capped bitrate"` (passes).

#### The TV guide has no automated regression test. `[fid: tv-guide-no-regression-test]` `[captured 2026-09-22]` `[touches: docs/dev/rta-tests.md]` `[related: rta-test-server]`

The bug #991 fixed — the guide stopped at 25 channels, since pagination was added — was caught by a hand-run device probe, not a gate. Promote the probe's `cold` trial (every channel page delivered; each held block's programs equal one `/LiveTv/Programs` query for its range) to an RTA spec with a `requires` gate on a Live TV library, so it skips on the public demo server, which has no Live TV, and runs against a local fixture (a synthetic `M3U` + `XMLTV` lineup on a throwaway Jellyfin). Document the fixture in `docs/dev/rta-tests.md` too, or the spec will only ever skip.

#### The per-library Collections view has no permanent RTA coverage, and the blocker is the fixture, not the spec. `[fid: collections-view-no-rta-coverage]` `[captured 2026-09-23]`

Its device verification — 12.0.0 and 12.1.0 loading each library's own collections, 10.11.11 withholding the entry and falling back to `MoviesGrid` — ran through a throwaway spec against a temporary `ZZ Probe TV Collection` seeded and torn down inside the session that built it, so nothing on `main` asserts the view again. A permanent spec needs a permanent collection in the local fixture, which was deliberately NOT created: seeding collections is what made the `Collections[boxsets]` and `Playlists[playlists]` libraries non-empty in the first place, so they began appearing in `/UserViews` on all three servers and moved the RTA baseline. **Decide the fixture question first** — a permanent movie collection plus a permanent TV one, and a re-taken baseline — then write the spec. A spec written before that either has nothing to assert against or silently re-perturbs the baseline.

#### The playback report's slow-fetch races have no permanent RTA gate. `[fid: playback-report-slow-fetch-races-ungated]` `[captured 2026-09-23]` `[touches: components/GetPlaybackInfoTask.bs]`

Two bugs have now come from the window while `GetPlaybackInfoTask` is in flight: the report reopening after you close it (decision `playback-report-fetch-per-run`) and a late answer replacing a dialog opened meanwhile (decision `playback-report-newest-dialog-wins`). Both were proven only by throwaway probe builds. The hook this needs already exists in shape: an `ENABLE_RTA`-only hold on `m.global`, the `rtaSkeletonHoldMs` pattern, read by `GetPlaybackInfoTask`, plus a spec that opens a picker or dialog during the hold and asserts the report does not appear. Deferred 2026-09-23 by user call, as fragile relative to its value; revisit if a third bug lands in this window.

#### Every OSD RTA spec fails on the 512 MB Stick (`3600X`): the video plays, but the OSD never comes up. `[fid: osd-specs-fail-on-512mb-stick]` `[captured 2026-09-25]`

Found 2026-09-25 in a full `test:rta` run on the low-end Stick (Roku OS 15.3.4, demo server): `screens` "osd" and "trickplay", and the five `dialogs` specs that open the OSD first, all time out in `waitOsdUp` with `#osd.visible` false while `player=play` / `videoNode=playing`. **Pre-existing, not device noise:** `screens -t 'screen "osd" loads'` fails the same way on `main` (`9c43ebad`) on the same device, and passes on a Stick 4K.

**The key never reaches the app** (measured 2026-11-01, Roku OS 15.3.4). With a temporary `print` at the top of `onKeyEvent` in `VideoPlayerView`, `OSD` and `JRScene`, a Play press during playback printed nothing on this Stick, in `syncplay-controls` and in `playback-check-in`, and printed every key on a Stick 4K. ECP answers 200, and a key on Home does change the screen, so only playback loses them. The same cause takes out every key-driven case in `syncplay-controls` and `syncplay-correction` on this Stick, and both cases of `playback-check-in`.

Not checked: whether a physical remote works there, and whether the cause is the OS, the model or the way ECP reaches the node. Closes when a press during playback reaches `onKeyEvent` on this Stick, or the cause is shown to be the device and the suite says so instead of timing out.

#### Gate that a render-thread callback is not split by a Task's node access (from ADR 0045). `[fid: gate-callback-split-by-task-node-access]` `[captured 2026-09-26]` `[touches: components/testing/TaskRelaunchProbeHost.bs, docs/architecture/threading.md]`

The live-stream handoff never leaves a stream open with nobody to close it only if `VideoPlayerView.releaseVideoLoad()`'s read of the load's `liveStream` and its write of `isAbandoned` cannot have the load's write of `open` and read of `isAbandoned` land between them. That is assumed from how the render thread serves a Task's node access, not measured. **Probe:** a `TaskRelaunchProbeHost` function that reads one field, spins a few ms, then writes a second, run while a probe Task loops write-first-then-read-second on the same pair; assert the Task never reads the old second value after its write landed between the host's read and write. Add it with no tag next to `TaskStopProgress.spec.bs`, with a control, and record the result in `threading.md`.

#### Verify the channel-switch playback start on a device. `[fid: channel-switch-playback-start-device-check]` `[captured 2026-09-27]`

`VideoPlayerView.switchToQueueItem()` opens a labeled `PLAYBACK_START` wait that the next player takes (ADR 0046); only the label wiring was checked on a device (2026-09-26). The `M3U` fixture's channels are converted by the 12.1 server and never reach `playing`, so the channel list never loads and "next" returns `error.generic`. Use the HLS Live TV fixture (`hls-fixture.sh`) to switch channels and check the label, the stage text on a slow channel, and that the old player's teardown does not end the new start.

#### `ItemDetailsBoxSet.spec.bs` fails on the Stick 4K and passes on the Ultra (found with #1076, 2026-09-30). `[fid: item-details-boxset-spec-fails-stick-4k]` `[captured 2026-09-30]`

`falls back to the movie placeholder when both logoImageTag and primaryImageTag are empty` reads `itemLogo.uri` right after setting `itemContent` and got `""` on the Stick 4K (3820, OS 15.3.4) 4 of 4 runs, alone and in the full `test:unit` run (4781 of 4782), on the branch with and without its changes; the same build passed 20 of 20 on the Ultra (4850X). Not yet known whether the app sets the placeholder later on the slower device (then the test should wait for it) or never sets it there (an app bug on that device): log `itemLogo.uri` over time on the Stick first.

#### `user.Login()`'s registry-load loop has no test for its skip rules `[fid: login-registry-load-routing-untested]` `[captured 2026-10-04]` `[touches: source/utils/session.bs#user.Login]`

`user.Login()` ([`source/utils/session.bs`](../source/utils/session.bs)) loads the user's registry section in an inline loop that routes each key: it skips global keys (`isGlobalSetting`), `display.*` (handled by `TransformDisplaySettings`), `homeSection*` (server-authoritative) and `authToken` / `primaryImageTag` (set by the login flow itself), sets user-node fields, and passes settings-node fields to `user.settings.Save()`. No test exercises that routing. The registry specs used to test a parallel loader, `SessionDataTransformer.transformUserSettings`, that production never ran; the #1072 cleanup removed it and pointed them at `BaseTestSuite.loadSettingsFromRegistry`, which covers `user.settings.Save()`'s type conversion but not the routing. A key rename or a new prefix can therefore break loading silently. Closing it needs the loop pulled out of `user.Login()` into a named function a spec can call (a login-path change, so test on a device), then specs for each skip rule.

#### `SubtitlePanel.shouldOfferPerfectMatchFilter()` has no test `[fid: perfect-match-filter-rule-untested]` `[captured 2026-10-04]` `[touches: components/subtitles/SubtitlePanel.bs#shouldOfferPerfectMatchFilter, source/utils/remoteSubtitles.bs]`

`SubtitlePanel.shouldOfferPerfectMatchFilter()` ([`components/subtitles/SubtitlePanel.bs`](../components/subtitles/SubtitlePanel.bs)) decides whether the "perfect matches only" toggle appears: kept while the filter is on, hidden when the result set fits on screen, and offered only when some but not all results are hash matches. It has no test. Its only coverage was the removed `remoteSubtitles.hasAnyHashMatch` spec, which tested a helper the panel no longer called (removed in the #1072 cleanup). The function is not declared in the component's interface, so a spec cannot call it as is. Closing it means moving the rule into `remoteSubtitles` as a pure function of the results, the filter state and `subtitleLayout.VISIBLE_ROWS` that the panel calls, then a spec for each case.

#### `MockDataLoader` has two loaders for a mock folder that does not exist `[fid: mockdataloader-roku-loaders-no-mocks]` `[captured 2026-10-10]` `[touches: tests/source/shared/MockDataLoader.bs#LoadRokuDeviceInfo, tests/source/shared/MockDataLoader.bs#LoadRokuCapabilities]` `[ride-along]`

`MockDataLoader.LoadRokuDeviceInfo()` and `MockDataLoader.LoadRokuCapabilities()` in `tests/source/shared/MockDataLoader.bs` read from `tests/source/mocks/roku/`, which does not exist, and no spec calls either (`git grep -n -E 'LoadRokuDeviceInfo|LoadRokuCapabilities'` finds only their definitions). The old `docs/dev/registry-migrations.md` listed them with mock names that were never created; the rewrite (`f2c8bc2b`) dropped them. Close it by deleting both loaders, or by adding the mocks when a spec needs them.

#### No automated test covers the post-login deep-link flash `[fid: post-login-deeplink-flash-untested]` `[captured 2026-10-10]`

The `fix(deeplink)` commit that keeps the sign-in screen hidden until Home mounts (it showed again for about 100 ms under the spinner when signing in with a deep link stashed) was checked only with a throwaway on-device console probe. Polling over ODC cannot see a state that short, and a Rooibos test of the sequence guard in `JRScene.resolveDeepLink` cannot see render order, so nothing stops it coming back. Not done now: it needs a design for an on-device recorder.

Closes when an RTA spec covers it: for example an `ENABLE_RTA`-only timeline in `JRScene.onIsLoadingChanged` and `onActiveRoutedViewChanged` (`isLoading`, `isRemoteDisabled`, the active view) that the spec reads after a Quick Connect sign-in with a stashed deep link, asserting no pre-login view is visible with the remote enabled before Home is active.

#### Five test bsconfigs exclude `!source/Main.bs`, which matches nothing since the file became `main.bs` `[fid: test-bsconfigs-dead-main-exclusion]` `[captured 2026-10-11]` `[touches: bsconfig-tests-unit.json, bsconfig-tests.json, bsconfig-tests-complete.json, bsconfig-tests-integration.json, bsconfig-tdd-sample.json, scripts/lint/log-manager-init-check.js]`

Five test bsconfigs (`bsconfig-tests-unit.json`, `bsconfig-tests.json`, `bsconfig-tests-complete.json`, `bsconfig-tests-integration.json`, `bsconfig-tdd-sample.json`) exclude `"!source/Main.bs"`, which has matched nothing since the 2026-04-06 rename (`git log --diff-filter=R -- source/main.bs`) renamed the file to `source/main.bs`; the match is case-sensitive on Linux. Found in phase G of docs-voice (s19).

Root cause: The 2025-10-24 test-structure refactor (`git log -S'!source/Main.bs'`) added the line to keep the app's `Main` out, so the Rooibos plugin would generate its own `source/rooibosMain.brs`. Since the rename, `npm run build:tests-unit` produces `build/source/main.brs` with `Rooibos_init("RooibosScene")` injected first, and every test run since has used that. The `log-manager-init-check.js` header ("WHY A LINT GATE RATHER THAN A TEST") and its diagnostic message state the old reason ("Rooibos excludes source/Main.bs"); the conclusion still holds, because `keepAppOpen` defaults to true and `Rooibos_init` loops until the screen closes.

Options: `drop` (recommended): delete the line from the five configs and correct the lint header and message; the build output doesn't change. `restore`: change it to `!source/main.bs` to return to the generated main; brings back warning 2213, changes the test environment, and needs `test:unit` and `test:integration` on a device. `leave`: fix only the lint text.

Not checked: on a device, whether the app's `Main` code after `Rooibos_init` runs when the test screen closes, and whether that has any effect; whether any spec has come to depend on the app's `Main` being in the build.

Closes when the line is gone from every tracked config, the lint text is corrected, and `npm run test:unit` passes. Ships as its own PR from `main`.

#### A `crash-report` test runs a real `git worktree add` against the checkout `[fid: crash-report-test-real-worktree-add]` `[captured 2026-10-13]` `[touches: tests/scripts/unit/crash-report.test.js, scripts/crash-report.js#buildAnalysisInWorktree]` `[ride-along]`

The `getOrBuildAnalysis` case with a TTL of 0 in `tests/scripts/unit/crash-report.test.js` reaches `buildAnalysisInWorktree`, which runs `git worktree add --detach` on the real repo with a fake tag; it is expected to fail before registering. A unit test should not run git against the checkout: inject the git runner for that step. Checked in the code 2026-10-13; not run.

#### `BaseTestSuite.setTestDisplaySetting()` has no callers and is still documented `[fid: set-test-display-setting-unused]` `[captured 2026-10-13]` `[touches: tests/source/BaseTestSuite.spec.bs#setTestDisplaySetting, docs/dev/unit-tests.md]` `[ride-along]`

`tests/source/BaseTestSuite.spec.bs` defines `setTestDisplaySetting()`; nothing in `tests/` calls it, and `docs/dev/unit-tests.md` lists it in the helper table and an error row. Remove it and both doc mentions, or use it in the suites that set display settings by hand. Checked 2026-10-13.

#### The `SubtitlePanel` Perfect match toggle after a failed search has no automated guard `[fid: subtitle-toggle-after-failure-unguarded]` `[captured 2026-10-14]` `[touches: source/api/apiFaults.bs, tests/source/unit/api/apiFaults.spec.bs, tests/rta/lib/failRequests.js, tests/rta/specs/subtitle-search-failure.spec.js]`

`SubtitlePanel`'s Perfect match toggle after a failed search has no automated guard. Found in review of PR #1203: `togglePerfectMatch()` re-rendered without the failed flag, so turning the filter off after a failed search showed "No subtitles found". The fix is structural (`m.searchFailed` beside `m.allResults`, written only by `showSearchOutcome()`, and `renderResults()` takes no flag), but nothing fails if a later render path bypasses it.

Why not now: the toggle appears only with more than `subtitleLayout.VISIBLE_ROWS` results, some but not all hash matches. `failRequests` can inject only an empty list, a provider without credentials answers `[]`, and a Rooibos `@sgnode` suite is blocked (see `no-spec-instantiates-cell-component`).

Close it with a `results` kind in `source/api/apiFaults.bs` that answers a matching request with a list the rule carries (the shape `responseFor` builds, with `apiFaults.spec.bs` cases), documented in `tests/rta/lib/failRequests.js`. Then add a case to `tests/rta/specs/subtitle-search-failure.spec.js`: canned mixed results, Perfect match on, a failed search, the filter off, and the status still reads the failed text. Canned results also lower the panel's fixture from "a provider with credentials" to "the plugin installed", which is what the deeper focus and scroll spec in tech-debt `subtitle-panel-rta-fixture-gated` waits on. Related: `perfect-match-filter-rule-untested` (the toggle's visibility rule as a pure function).

The same RTA case should also press the toggle while a search is in flight (a `slow` rule on the search), now that `togglePerfectMatch()` skips the redraw then: that path's guard today is only the pure predicate `remoteSubtitles.shouldRerenderOnPerfectMatchToggle()`, not the wiring.

#### Voice search on `SearchScreen` is unverified under the router, and a unit suite cannot verify it `[fid: search-screen-voice-path-unverified]` `[captured 2026-10-14]`

Roku grants `voiceEnabled` to one node at a time. Navigating Home -> `/search` covers Home rather than destroying it (ADR 0029, ADR 0050), so Home's hidden `VoiceTextEditBox`, which `Home.initVoiceBox` sets `voiceEnabled = true` once and deliberately never sets back to false, is still alive and may still hold the route when `SearchScreen.initVoiceBox` asks for it. Observed on `.178`: a standalone `SearchScreen` built in a suite where another voice node exists reads back `voiceEnabled = false`, which is why `SearchScreenVoiceEntry` no longer asserts it (its sibling `HomeVoiceSearch` never did either, for the same reason). A unit suite cannot reproduce the covered-Home arrangement, so that assertion could not have answered the question anyway.

Since ADR 0050 (#1137) the order is also new: `SearchScreen.init` claims the route when the node is created, and Home's `onScreenHidden` (which sets its box `active = false`) runs only later, from `hideCovered()` in the step `SearchScreen` opens. And a covered view now stays in the outlet, hidden, rather than being detached, which is why `SearchScreen` now toggles its own box's `active` in `OnScreenShown` / `OnScreenHidden` as Home does (so voice on a details screen above it cannot run a hidden search). Whether the firmware delivers voice to a hidden, active box at all is not measured.

**Closes it:** an RTA case that drives Home -> `/search`, confirms the search screen's voice box actually holds the route, and confirms voice entry fills in the query; and one that speaks on a details screen opened from search and confirms no search runs behind it. Until then the voice path on the redesigned search screen is untested on a device. Not done now because it needs device-side voice injection designed for RTA. First captured 2026-09-04 on `redesignSearch` (`f2bd8076`), and re-captured in the current journal format during the main sync.

#### Upstream watch: demo server has no movie with two video sources `[fid: jellyfin-demo-single-mediasource]` `[captured 2026-10-20]` `[waits-on: after:2026-12-15]` `[touches: tests/rta/specs/dialogs.spec.js]` `[related: fid:rta-specs-repointed-env-server-silent]`

Watching upstream: `demo.jellyfin.org/stable` regaining any movie that reports `numVideoSources >= 2`, or JellyRock standing up its own demo server, which is the plan (owner, 2026-09-07) and would let the fixture be seeded rather than waited on

Last upstream version seen: Jellyfin `v12` on demo.jellyfin.org/stable: 0 of 11 movies with >1 `MediaSource` (checked 2026-09-09). Moved here from the retired `docs/signals-backlog.md`, where this was the `jellyfin-demo-single-mediasource` row.

Where JellyRock stands: `tests/rta/specs/dialogs.spec.js`'s `osd video-source button opens the list dialog; back cancels it` skips at runtime, because `OSD.setButtonStates()` correctly removes `#showVideoSourceMenu` when `numVideoSources < 2`. Jellyfin **`v12`** landed on the demo server and dropped Dracula's color version, so the hero reports one `MediaSource` and **0 of its 11 movies** carry more than one (checked 2026-09-08). The skip is therefore not conditional: the test **cannot run against the only fixture the suite has**, and has not run since `v12` landed. That is coverage which reads as present in the suite listing and is inert, which is the same "green for a reason nobody chose" class the rest of this harness work is about; it is tracked here rather than as a followup because the trigger is an EXTERNAL fixture change nobody here controls. The four `#showVideoInfoPopup` callers beside it still throw on a missing button, because they have no content precondition, so a missing button there is a real defect

When it moves: re-point the test at whichever item reports two sources and DELETE the `testCtx.skip`: a skip that outlives its cause is worse than a red, because nothing reports it. If the fixture moves to a `JellyRock`-owned demo server instead, seed one item with two video sources and delete the skip the same way. Either move also invalidates the run-count figures in the RTA timing followup in `docs/progress.md`, which counts this skip

#### The slideshow's playback-start wait has never run on a device: no test server has a photo album `[fid: slideshow-wait-untested-no-album]` `[captured 2026-10-23]` `[project: blocking-spinners]`

The slideshow and album Shuffle launch moved onto the playback-start wait in blocking-spinners phase C (`QueueManager.launchPhotoAlbum`, `PhotoDetails` taking the start), and `tests/rta/specs/in-screen-action-waits.spec.js` has two cases for it: Back mid-load cancels it and shows the album again, and a load left alone opens the photo viewer. Both skip everywhere today: neither the demo server nor the local Docker matrix nor the home test server has a `PhotoAlbum` item (the home server's photos sit in a home-videos library, so its folders are plain folders). The single-photo path did run on a device.

Close it by adding a photo album to a test server (a library of the photos type), then run the two slideshow cases, red-first against a branch where `launchPhotoAlbum` keeps the plain spinner if a before-state is wanted. Why not now: it needs a fixture no available server has.

#### The RTA gear test's reload sometimes ends on an error dialog, and the failure dump does not say which `[fid: rta-gear-reload-error-dialog]` `[captured 2026-10-23]`

The `dialogs` gear test (`osd gear caps the bitrate for this playback…`) failed 1 run in 4 on `.177` (2026-10-23, branch `feat/osd-settings-menu`, against the stable demo server): after the 1 Mbps pick the reload ended on a `JRDialog` instead of playback (`nav timed out waiting for player playable (pre-OSD) (last="stopped")`, focus on `#jrDialog.#buttonRow.0`, `player=close`). The same build passed the test in the other three runs. The run started at 14:12 and failed about two minutes in, so it did not cross the top of the hour and `demo-server-hourly-reset-suite-flake` does not explain it. It has the shape of the suite's other intermittent demo-server failures (a shared server that transcodes in software, 8 fps by its own `TranscodingInfo`), but the cause was not captured: the failure dump does not say what the dialog was.

Seen a second time the same day, in a draft case making two gear picks 0.5 s apart: `nav timed out waiting for player settled after two gear picks (last="stopped")`, focus again on `#jrDialog.#buttonRow.0`. A temporary capture of the dialog's text was in place for a later run, which passed.

**Seen again 2026-11-01** (merged from `rta-playback-report-dialog-over-stopped-player`): the test "the playback report scrolls, hands focus to OK, and only closes from the button" (`tests/rta/specs/dialogs.spec.js`) timed out in `pausedOsd()` at `waitOsdUp` at 05:46 UTC, in a full run on #1299's branch, with `nav timed out waiting for player playable (pre-OSD) (last="stopped")` and focus on `#jrDialog.#buttonRow.0`, before the hourly reset (`afterHourBoundary: false`). It then passed 3 of 3 alone on that branch. The same wait failed in this test on 2026-10-23 at `d963b1ee`, after a reset. The sibling followup `dialogs-bitrate-test-order-dependent` records a test with the same 1 Mbps cap that passes alone and fails in the suite, so order may matter here too.

Since `06c5901d0` (#1299), the failure record names the dialog: `tests/rta/lib/diagnostics.js` records `dialog=<type>("<title>")` and leaves the message out on purpose (see "What it never reads" there).

**To close:** at the next failure, read the `dialog=` value. If it is "Error during playback", capture the console for that run, since the message holding the cause and error code is not in the record. Then fix the cause, or show it belongs to `dialogs-bitrate-test-order-dependent` and fold this entry into it. Not now: it needs a run that fails, and it isn't worth holding the shared Roku for repeated runs before then.

**Also seen in the same run, 05:48 UTC:** "Play on a song's details opens the audio player" timed out waiting for focus in `#extrasGrid` (`wait-focused-timeout`, view `ItemDetails`, focus on an `IconButton`), then passed 3 of 3 alone. Cause not found, and this exact timeout has no earlier record. File it separately if it comes back.

**Not checked:** which dialog appeared; whether the failure repeats in `dialogs.spec.js` run alone; whether the sibling followup has the same cause; whether the memory monitor plays any part, though the same wait failed on a commit without it.

#### A time-suffix spec fails in the first hour of the day daylight saving ends `[fid: spec-disambiguated-time-dst]` `[captured 2026-11-01]` `[touches: tests/source/unit/utils/misc-disambiguatedTime.spec.bs]` `[ride-along]`

`misc-disambiguatedTime.spec.bs` assumes now + 12 hours is always the opposite half of the day. On the day daylight saving ends that fails for the first hour: at 00:57 EDT on 2026-11-01, +12 hours is 11:57 AM EST, so `getDisambiguatingTimePeriod()` correctly returns `""` and two cases fail ("suffixes a time in the opposite half of the day", "appends a space-separated suffix when it isn't"). Both cases passed in a `test:unit` run at 01:09 EDT that day, once that hour had ended. The spring change was not checked.

**Fix shape:** build the anchor and target times from fixed values, or skip the opposite-half cases when the offset between now and the target changes.

#### RTA cannot reach the ready branch of the SyncPlay duplicate-restart fix `[fid: syncplay-absorb-ready-branch-no-rta]` `[captured 2026-11-04]` `[project: syncplay]` `[touches: tests/rta/specs/syncplay-controls.spec.js]`

`syncPlayQueue.restartAbsorbed` has two branches (decision `syncplay-duplicate-restart-absorbed`). The RTA case in `tests/rta/specs/syncplay-controls.spec.js` covers the loading branch only. The ready branch (a duplicate restart that finds the Roku already ready at the start, so it sends `Ready` again) has unit tests alone: the REST second member ignores the wait, so the group's `Unpause` follows the Roku's `Ready` within about 100 ms and a poll cannot land in that window. Not done now because it needs the REST member to send its own `Ready` (`IgnoreWait` off) so the wait stays open. Closes when an RTA case drives the ready branch.

#### Document the BrightScript simulator for one-spec and boot checks `[fid: brs-simulator-howto]` `[captured 2026-11-05]` `[touches: docs/dev/unit-tests-tdd.md]` `[ride-along]`

**Document the BrightScript simulator (`brs-node`, `brs-cli`) as a no-device check.** Tried 2026-11-05 with `brs-node` 2.6.2: a dev build boots to pre-login and prints log lines in the device format, then the engine faults (`e.registerCallback is not a function`) when the first Task (`ServerDiscoveryTask`) starts. A single-spec TDD build runs cleanly (the logger spec, 6 of 6). The whole unit suite ran 90 suites (697 pass, 67 fail) before the process ran out of memory with an 8 GB heap; failures cluster in focus and visual suites, Task-relaunch platform suites and codec answers, and none was checked against a device. So it suits one spec at a time and boot checks, never as a replacement for `test:all` on a device. Add a short how-to to `docs/dev/unit-tests-tdd.md` (zip `build/`, `npx brs-cli <zip> -c 0`). The maintainer does not want upstream bug reports filed.

#### A `SyncPlayManager` spec cannot send a queue frame after a catch-up: the Rooibos run crashes on a stripped state `[fid: rooibos-frame-after-catchup-crash]` `[captured 2026-11-08]` `[project: syncplay]`

A Rooibos spec in `SyncPlayManager.spec.bs` that sends a queue frame after a halted member's catch-up crashes the run (seen 2026-11-08 on the Stick 4K, while building the catch-up's `QueueNext` addition). The manager's membership state reaches `syncPlayQueue.isStaleQueueUpdate()` with its `LongInteger` and `invalid` fields gone (`lastupdatems`, `joinedatms`, `playbackqueueatms`, `startpositionticks`, `isplaying`), and the comparison raises a type mismatch. The console also logs "promises_Promise is inaccessible from render thread" right after the catch-up, from the `start` promise the spec creates on its own thread. The app does not crash on the same sequence: the `syncplay-menu` RTA case for the addition runs a catch-up followed by a `QueueNext` frame on the device.

So the confirmation check became a pure function (`syncPlayQueue.queuedNextCount()`), and no manager spec sends a frame after a catch-up. Not checked: which thread copies the state, and whether creating `start` on the render thread (a helper node) avoids it. Close it when a manager spec can send a frame after a catch-up, or when docs/dev/unit-tests.md says why it cannot.

#### Capture a SyncPlay group's stream restart after a real playback error `[fid: syncplay-error-restart-uncaptured]` `[captured 2026-11-09]` `[project: syncplay]` `[touches: tests/rta/specs/syncplay-reload.spec.js]`

The stream restart after a playback error (`PlaybackErrorRetry.RESTART_STREAM`, from #1339) reports itself to a SyncPlay group through the reload path of decision `syncplay-reload-reports-its-start` (`VideoPlayerView.reloadInPlace()`, then `SyncPlayManager.playerEvent()` with the `reloaded` event), which `tests/rta/specs/syncplay-reload.spec.js` covers for a gear-pick reload. The error-triggered restart itself was never captured inside a group on that build: twice on 2026-11-08 (Streaming Stick 4K, Roku OS 15.3.4, Jellyfin 12.4, the server's ffmpeg killed and its segments deleted until the player reacted) Roku reported a stall instead of the `-5` error, and Roku decides which. Not done now because no way to make a stream error on demand exists yet (tech debt `playback-error-dialog-untestable-on-device`). Close it by capturing one error restart while following a group, checking it sends one Buffering and one Ready at the group's position with no corrective Seek (`syncPlayManager.sync.groupSeeks` unchanged), and adding that step to the spec once the error can be produced.

Captured once on 2026-11-16 (Streaming Stick 4K, Jellyfin 12.4.0, commit `fe2d3f16`): with the server's ffmpeg killed and its segments deleted for about 20 s while the Roku followed a playing group on a transcode, Roku raised the `-5` error (code 950) 54 s after the stall began. The server's 30 s group wait had already ended, so the restart ran while the group played on: one Buffering and one Ready, both at the group's position, with no Seek from the server. The member's catch-up seek then ran past its limit and the member asked the group to seek to it (`groupSeeks` 0 to 1, its own request), and it ended 40 ms from the group. Still open: a restart that lands inside the group's wait has not been seen, and the step is not in a spec, because producing the error needs control of the server's ffmpeg.

#### The two-pick reload fix has no device step outside SyncPlay `[fid: two-pick-reload-rta-outside-syncplay]` `[captured 2026-11-09]`

Decision `reload-in-place-one-path` fixed a second gear, track or version pick made while a reload loads restarting the video from 0, for every viewer, not only in a group. Its only RTA step (the two-pick step in `tests/rta/specs/syncplay-reload.spec.js`) runs inside a SyncPlay group, so it skips on any server without a push channel to the Roku, including the public demo server a plain `npm run test:rta` uses; unit tests reach only `reloadStartTicks()`. Not done in #1344 because whether the demo server can drive it is unchecked: the closed followup `reload-during-reload-stale-position` recorded the hero sitting at 300 s after a seek, and the OSD auto-hiding there. Close it with an RTA step that plays an item partway in with no group, makes two gear picks with the second landing while the first reload's node reads 0 and has not played, asserts the second reload's `content.PlayStart` is near the position before the picks, and fails once with `reloadStartTicks()` broken on purpose.

#### The RTA suite cannot stall a real video stream, so stall recovery has no device test `[fid: rta-cannot-stall-video-stream]` `[captured 2026-11-11]`

The RTA suite's request-failure rules (`rtaFailRequests`) reach only requests the app sends through its own API pool and `SideEffectTask`. The Video node fetches the stream itself, so no case can make playback stall for real.

Found 2026-11-11: the `syncplay-correction` case "a member's own stall recovery keeps its place" stages its stall by pausing the node over ODC and injecting a `buffering` player event. The SyncPlay comparison engine (`DECIDE_BY_COMPARISON`) reads that as a pause and undoes it, so the case is skipped under that engine (`skipUnderComparison`). Stall behavior (the Buffering and Ready reports of a SyncPlay member, the frozen-position watchdog, playback check-ins while buffering) therefore has no device test.

Why not now: it needs a new piece of test infrastructure and a choice of approach. Closes when an RTA case can make the stream itself stall (for example a local throttling proxy in front of the test server, or a server fixture that serves a segment slowly) and the stall-recovery case runs under the comparison engine.

#### The SyncPlay simulator never delivers a late result from an earlier try of a request `[fid: syncplay-sim-no-late-request-result]` `[captured 2026-11-11]` `[project: syncplay]` `[touches: tests/source/shared/syncPlaySim.bs]`

The SyncPlay simulator never delivers a late result from an earlier try, so the stale-result flaw fixed in `bc9bcb4d` (a request's result matched to the try it belongs to) has only unit cases behind it, in `syncPlayGroup.spec.bs`.

`tests/source/shared/syncPlaySim.bs` delivers each request's result once, within about a tenth of a second of the send, and a lost request draws no result at all. So `syncPlayConvergeSim.spec.bs` cannot reach a result that arrives after the request limit has called its try failed and the retry is in flight.

Not done with the fix because it needs a new fault kind and its own invariants. To close it: add a fault that delivers a try's result after the limit and the retry, and assert the retry stays in flight and the run still ends in step.

While there: a simulator whose results never match their requests hangs the device run and no case fails (seen with its numbering broken on purpose, Stick 4K, 2026-11-11). It takes its number from `syncPlayGroup.nextRequestId` now, so that cannot happen by a reordering, but a run that cannot end should fail a case with a step limit, not hang.

#### Details-mode backdrop: no RTA test for Back from an item straight to Home `[fid: backdrop-details-home-back-untested]` `[captured 2026-11-12]` `[touches: tests/rta/specs/backdrop-mode.spec.js]`

`tests/rta/specs/backdrop-mode.spec.js` checks that Back from an item clears the backdrop in the Backdrop Images `details` mode on the library grid and on search, but not on Home. The direct check was dropped in `test(backdrop): Open the details-mode item from the poster grid, not a Home Latest row`: the public demo account excludes every library from Latest (`LatestItemsExcludes`, checked 2026-11-12), so Home has no stable row that opens an item, and reaching Home through the grid is vacuous because the grid clears the backdrop first.

Not now: it needs a Home row that opens an item on every run, which the shared demo server does not promise. Closes when such a row is available (for example a Continue Watching fixture the spec seeds itself) and the spec opens an item from Home, presses Back, and waits for `#imageFader.uri` to read empty.

#### The SyncPlay simulator never lets a seek fall back to the stream's start, so the reload that answers it has no sweep `[fid: syncplay-sim-seek-never-falls-back]` `[captured 2026-11-15]` `[project: syncplay]` `[touches: tests/source/shared/syncPlaySim.bs]`

The unit simulator (`tests/source/shared/syncPlaySim.bs`) lands every seek at or near its target. On a device, a catch-up seek on a transcode a few seconds old comes back playing from the stream's start (decision `syncplay-catch-up-fell-back-reloads`, traced 2026-11-15 on a Streaming Stick 4K), and the rule that answers it (`catchUpFellBack` in `syncPlayConverge.bs`) is covered only by three direct unit cases and a device run of `item-step, lost-seek, lost-seek`.

Why not now: the fix was proven on the device, and teaching the simulator a stream's start and age is its own change with its own sweep to re-baseline.

Closes when the simulator can make a seek fall back to the stream's start on a young transcode, and its sweep shows the member brought in by the reload.

#### RTA specs still clear the settings they wrote by hand, which the signed-in seeds now reset `[fid: rta-hand-setting-cleanups-redundant]` `[captured 2026-11-18]` `[touches: tests/rta/specs/dialogs.spec.js, tests/rta/specs/theme.spec.js, tests/rta/specs/still-watching.spec.js, tests/rta/specs/playback-advance.spec.js]`

Since the settings-reach-screen work (2026-11-18), `seedHome` and `seedHomeWithSavedServers` in `tests/rta/lib/seed.js` put the user back on default settings before each seed: every field of `JellyfinUserSettings.xml` in its registry section, and the `display.*` keys. Before that, specs cleaned up the settings they wrote by hand, and four still do: `dialogs.spec.js` (`PLAYBACK_SETTING_KEYS`, `seedPlaybackSettings(null)` in `afterAll`), `theme.spec.js` (`clearThemeKeys`, before each seed and in `afterAll`), `still-watching.spec.js` (an `afterAll` deleting `playbackPlayNextEpisode`) and `playback-advance.spec.js` (one deleting it and `playbackCinemaMode`).

They were kept because a spec after them that lands through a seed that signs nobody in (`seedUserSelect`, `seedServerSelect`) and then signs in through the UI would still see the setting. To close: check which specs after these four land that way and whether any reads a playback or theme setting; if none does, remove the hand cleanups (and the comments explaining them), then run the full `npm run test:rta` to prove the seed reset carries them. Not done in the same change because it widens a fix PR into four unrelated specs.

#### `test:complete` stalls in the SyncPlay simulation spec, and two cases fail only under coverage `[fid: test-complete-stalls-in-syncplay-sim]` `[captured 2026-11-24]` `[touches: tests/source/unit/syncplay/syncPlayConvergeSim.spec.bs, tests/source/unit/components/ItemDetailsEpisode.spec.bs]`

`npm run test:complete` stalls in `tests/source/unit/syncplay/syncPlayConvergeSim.spec.bs`, at "with no faults, every run ends in step with no forbidden write". Measured 2026-11-24 on a Streaming Stick 4K: the case takes 21 s without coverage, and with coverage it printed nothing for 15 minutes (`ROKU_TEST_IDLE_TIMEOUT_MS=900000`), on rooibos-roku 6.0.0-alpha.56 and alpha.58 alike. The spec arrived in #1355, after the coverage build last ran clean. Not checked: whether the case is very slow under coverage or never ends.

With the spec left out of the build, the coverage run finishes with one failure, and which one differs by Rooibos version: `ItemDetailsEpisode.spec.bs` "omits community and critic rating nodes when Disable Community Rating for Episodes is on" on alpha.58 (twice), a dialog focus case ("leaves focus alone when a dialog opened by its result handler...") on alpha.56. Both pass without coverage. The `ItemDetailsEpisode` case resets its settings right after writing `itemContent`, which an observer handles, so a timing dependence is likely and not proven.

To close: decide how the simulation suite and coverage coexist (a tag that `bsconfig-tests-complete.json` leaves out, as it does `measurement`, or a smaller seed range under coverage), then make the two timing-dependent cases wait for the state they assert. Run `npm run test:complete` to a full pass. Not now: it is broken on `main` already and needs a design choice. Findings are on issue #945.

#### The SyncPlay time offset pick case fails 1 to 2 runs in 20 on main after a slow seek `[fid: syncplay-time-offset-pick-case-flaky]` `[captured 2026-11-27]` `[project: syncplay]`

The RTA case "a time offset picked in the gear corrects the drift at once, without an `Unpause`" in `tests/rta/specs/syncplay-controls.spec.js` fails now and then on `main`. Measured 2026-11-27 on a Stick 4K against the local 12.4 server: 1 of 20 runs on `main` (`f76625c2`), alternating run for run with a build of the shared learned-value helper, which passed 20 of 20; an earlier straight series of that build failed it 2 of 20. Every failure came after the 200 ms pick: twice at the step "the hold brought the node back in step" (the drift last read 55 and 68 ms, against the 50 ms pick bar, `PICK_BAR_MS`), once when the catch-up seek fell back and reloaded the stream, which sent the `Unpause` the case forbids. Both builds' failing runs had slow seeks right before (learned leads of 2,054 and 2,334 ms).

So either the engine misses the pick bar on a slow seek, or the case's bar is tighter than this device's landing scatter. Not checked: other devices, the low-end Stick, whether the fall-back reload is the stuck player's known trigger. Start from the failing runs' device consoles (kept under `.device-runs/rta/runs/`), then decide engine or test. Closes with a fix shown by 20 of 20 alternating runs, or a recorded bar change with its measurement.

#### The SyncPlay replay spec decodes a recorded trace in two copies of the same loop `[fid: syncplay-replay-spec-duplicate-trace-loop]` `[captured 2026-11-27]` `[project: syncplay]` `[touches: tests/source/unit/syncplay/syncPlayPlayerReplay.spec.bs]`

`tests/source/unit/syncplay/syncPlayPlayerReplay.spec.bs` decodes a recorded trace twice: `replay()` and `lagHistory()` hold the same loop over the records (seeks, pauses, resumes, node states, readings and the player's removal). PR #1463 copied it so its first commit could change tests only and leave `replay()` alone. A new record kind now has to be added in both places, and a copy that misses it would silently feed the model a different trace.

Merge them into one walker that feeds the player model and calls back before each record, then rebuild `replay()` and `lagHistory()` on it. Closes when both pinned lag histories and the replay tolerance cases pass unchanged on a device over the one loop.

#### The SyncPlay wait for a member ahead that cannot seek has no simulator sweep and no device step `[fid: syncplay-ahead-wait-no-device-run]` `[captured 2026-11-28]` `[project: syncplay]` `[touches: tests/source/shared/syncPlaySim.bs, tests/rta/specs/syncplay-stress.spec.js]` `[related: fid:syncplay-sim-seek-never-falls-back]`

The rules for a paused member ahead of the group (`syncPlayConverge.lineAction()`: it waits up to `aheadWaitMaxMs`, writes nothing while its own ask is in flight, and past the wait with nothing left to try plays on with `leftAhead`) are proven only by unit cases. The flaw they fix was seen on a Streaming Stick 4K (control soak at `dc6f0555`, 2026-11-28, step 28 `replay-twice`), and traced from that run's console. It was never reproduced on a device.

Nothing exercises the path end to end. The simulator's node (`tests/source/shared/syncPlaySim.bs`) never lands a catch-up seek fast after slow ones, which is what put the member more than 5 s ahead. No step of `syncplay-stress.spec.js` forces a member to land that far ahead.

Why not now: it needs a design choice (a simulator sweep, a soak step, or both) and device time.

Closes when the simulator or a soak step drives a member with slow seek samples to land a catch-up fast, and a run shows it resuming in step with the group, with no second seek, no ask to the group, and neither `holds did not bring the member in step` nor `nothing could bring the member in step` in the console.

Two things such a run should also watch. The wait is judged with the learned resume lag included, and a low-end Streaming Stick's lag is about -250 to -340 ms: the tightest landing seen (5427 ms ahead, 573 ms inside the 6000 ms wait) would have had about 230 ms to spare there, and a landing past the wait costs a second seek. And a wait-on-me ask the server refuses (403) gets no command, so the member holds until the request limit (3 s from the send) before it plays on: accepted in #1469, worth a refusal path only if a console shows it happening.

#### No device test sees whether a torn-down player reported its stop `[fid: playback-stop-report-no-device-test]` `[captured 2026-11-28]` `[project: syncplay]` `[touches: components/video/PlayerHostView.bs#destroyPlayer, components/video/VideoPlayerView.bs#reportTeardownStop]`

Nothing in the RTA or unit harness can see the requests the app sends, so no test fails when a stream's end goes unreported. That is how `PlayerHostView.destroyPlayer()` dropped every stop on a teardown of a playing player from the router move (#677) until #1468: the server kept each stream's transcode, and each Live TV stream's consumer.

The fix was proven by reading the test server's own log by hand (2026-11-28, Streaming Stick 4K): a SyncPlay group item change, a deep link replacing a movie, a deep link replacing a live channel, and a live stream that ended each logged one stop and one release per stream. A device test should assert the same: after each of those the server's session, or a recorder of the app's requests, shows one stop for the item left.

A teardown right after a stream is handed to the node was forced once with a throwaway edit (the node still reads `none` there for 33 to 449 ms): a live channel then logged one stop and one release, where the first version of the fix logged neither. Nothing forces that window without the edit.

Still checked by reading only, and worth a case each: voice "stop", sign-out while playing, and the stall detector's call site (`PlayerHostView.onLiveStreamStalled()`), whose separate report was removed because `restartLiveChannel()` now makes it. A dead encoder ends the stream, so it takes the "stream ended" restart and never reaches that call site; a stall needs a playlist that stops growing while the connection stays up.

Why not now: it needs a design choice (a request recorder in the RTA build, or a reader of the server's `Sessions`), and the Live TV cases need a live fixture running beside the test server.

#### The `ScheduleLoadingWait` spec prints Rendezvous aborted for `LoadChannelsTask` `[fid: schedule-loading-wait-spec-rendezvous]` `[captured 2026-11-30]` `[touches: tests/source/unit/components/liveTv/ScheduleLoadingWait.spec.bs]`

`ScheduleLoadingWait.spec.bs` passes, but its run prints `BRIGHTSCRIPT: ERROR: roSGNode.<lookup>: Rendezvous aborted for LoadChannelsTask`: 3 times on 2026-11-30 on a Stick 4K, at commit `c92fc33f`, before the guide refresh work (46/46 passed). The spec starts a real `LoadChannelsTask` on the harness; likely the Task is still reading its node when the test ends, not confirmed. It is noise today, and the shape of noise that hides a real error in the same output, as `details-refresh-rendezvous-aborted` describes for the details screen.

Why not now: it needs a choice of how the spec should stop the Task (stub it, or let its run end first) and a device run to confirm the lines go. Closes when the spec's run prints no `Rendezvous aborted` line.

#### Row-list titles still scroll in a screenshot (Home, Favorites, extras) `[fid: row-list-titles-scroll-in-captures]` `[captured 2026-12-01]` `[touches: tests/rta/lib/still-titles.js#stillFocusedTitles, components/ui/rowitem/JRRowItem.bs]`

A focused tile's title in a row list (Home, Home's Favorites tab, the details screen's extras rows) is a `ScrollingLabel` that `JRRowItem` sets to `repeatCount = -1` on focus, so it scrolls without end and a screenshot can catch it mid-scroll. Seen 2026-12-01 on a Roku Ultra: `homeFavorites` captured its title cut off, with a fragment of the scroll after it.

Commit `967afa58` holds grid titles still before each shot (`stillFocusedTitles()` in `tests/rta/lib/still-titles.js`, called from both capture paths), but it cannot reach a row list's cells: on the device a `HomeRows`/`FavoritesRows` node's only child is a `Timer`, every cell address tried (`.0.0`, `.0.0.#title`, `.0.#title` and others) came back not found, and a scene-wide `#title` finds the overhang's label instead. So the harness cannot set the row item's label itself.

Closes when row-list screenshots draw the focused title at rest. The way there needs a design call, so it is not done now: a switch for RTA builds only in the app (compiled only under `ENABLE_RTA`, as `rtaSkeletonHoldMs` is) that `JRRowItem` reads on focus to keep `repeatCount` at 0, set by `stillFocusedTitles()` before the shot. Until then, re-take an affected shot by hand. The store set's own `home` image focuses the "My Media" row, whose titles are short (not checked against `home.png`).

#### The series, season, episode and playlist detail screenshots draw the demo's visitor watch state `[fid: detail-screens-demo-watch-state]` `[captured 2026-12-01]` `[touches: tests/rta/screens.js#RESUME_FIXTURE]`

The gallery's other detail screens still photograph whatever watch state visitors left on the shared public demo, so their Resume, Watched and Play buttons can change from run to run. `RESUME_FIXTURE` in `tests/rta/screens.js` (commit `bd379913`) fixes this for the hero movie on `movieDetails` only. Seen by the fix's builder on 2026-12-01; not yet measured screen by screen. Why not now: each screen draws a different item (a series, a season, an episode, a playlist), so each needs its own state to set and restore, and some (a series' Resume button follows Next Up) may not be settable through user data at all. Action: for each of `seriesDetails`, `seasonDetails`, `episodeDetails` and `playlistDetails`, decide whether its button row should be fixed, and give it a fixture in the shape of `RESUME_FIXTURE` where it should.

#### The SyncPlay gear-and-leave RTA test failed once on Jellyfin 10.10.7, assertion unknown `[fid: syncplay-gear-leave-rta-one-failure]` `[captured 2026-12-02]` `[project: syncplay]` `[touches: tests/rta/specs/syncplay-controls.spec.js, components/syncplay/SyncPlayManager.bs#leaveLocally]`

`syncplay-controls` "the gear shows the group rows while following, and its Leave Group leaves with the video playing on and repeat off" failed once in 13 runs on Jellyfin 10.10.7 (2026-12-02, Roku Ultra, commit `27c68e4e`, first pass of `npm run test:rta:servers`). The 12 reruns there passed, and the other six local servers passed.

Ruled out: the gear's menu-image wait (`openOsdGearMenu()`), since in the failed run the gear opened and Leave Group was picked first. Also ruled out: the app closing the video on Leave, since a passing run shows the same log ending (hold, leave, GroupLeft, release resume, carousel cleanups, Home), which is the spec's `afterAll` `stopPlayback()`.

Hypothesis, unproven: `leaveLocally()` writes the release resume before it publishes `inGroup` false, and the test reads `playerState()` once with no wait, so a leave during a hold can read `paused` or `buffering`. A passing run had the same hold-before-leave timing.

Options: file (this entry, chosen because the cause is unconfirmed), or bounded, labeled waits for `playerState` and the server's participant count after the leave, which fix it only if the race is the cause and could hide a slow resume.

To close: at the next sighting, run `npm run test:rta:servers` without truncating its output, so Vitest's assertion is kept, then decide the fix from it.

Not checked: which assertion failed (the output was cut by a tail pipe; `test:rta:servers` prints it in full); whether the player read paused or buffering at the check; whether the server's participant count lags on 10.10.7.

#### Slow Search can miss the three held answers on the Library grid `[fid: slow-search-grid-held-request-timeout]` `[captured 2026-12-03]` `[touches: tests/rta/specs/slow-search.spec.js#waitHeld]`

On 2026-12-03, `npm run test:rta -- tests/rta/specs/slow-search.spec.js` timed out on the late Search answer case while the Library grid was loading. It expected three held answers and last observed one. The device log showed both Search slowdown rules and the grid rule matched. The count reports answers currently held, so the log does not show whether all three overlapped. Reruns of the parent and `2c1282c6` each passed all five cases with verified registry restoration. An older run recorded the same timeout.

If the timeout recurs, trace the hold and release events for all three answers. Use that trace to distinguish a missed overlap from an answer that was never held. Keep coverage that a late Search answer cannot stop the grid spinner or take focus. The cause remains unconfirmed, and the focused reruns passed, so no test change was made for this timeout.

#### The RTA test server has no film with external and embedded subtitles, so the subtitle panel's two-section spec has no fixture `[fid: subtitle-panel-two-section-fixture]` `[captured 2026-12-05]` `[touches: tests/rta/specs/subtitle-panel.spec.js (new)]`

The RTA test server's films have no subtitle track of any kind (probed 2026-12-05: no `Subtitle` stream on any movie or episode). So the deeper spec that tech-debt `subtitle-panel-rta-fixture-gated` asks for has no fixture. That spec checks that both panel sections render and take focus, and that Down crosses from External files into In the video file. Not now: it needs fixture content (one film with a committed external `.srt` beside it, and one with an embedded text track), which lands in the test server's own repo, and then a new gated spec here. Closes when the spec runs and passes against the test server.

#### `driver.test.js` re-binds a released port, so a parallel test taking it hangs the polling case until the 10 s timeout `[fid: driver-test-freed-port-race]` `[captured 2026-12-06]` `[touches: tests/rta/lib/driver.test.js#freePort]`

The `ensureOdcReachable` case "POLLS a refused port instead of failing on the first answer" in `tests/rta/lib/driver.test.js` can hang until the 10 s Vitest timeout. `freePort()` binds port 0, reads the number and releases it; the case re-binds that port 250 ms later through `listening()`, which has no `'error'` handler. When another test in the parallel suite takes the freed port first, the re-bind never settles and `await appearing` never returns. Seen in CI run 47584563281 (attempt 1, on #1494): `listen EADDRINUSE: address already in use 127.0.0.1:41195` beside the timeout; a rerun passed, and the case passed alone 6 of 6 locally. A script with the same `listening()` against a taken port printed `uncaught: EADDRINUSE`, then stayed pending.

Recommended fix, `stub`: drive the two polling cases through the file's existing `probe.impl` swap (refuse N times, then answer), so no released port is reused; keep "returns as soon as the component is answering" on a real `listen(0)` socket, and update the comment saying these cases use real sockets. Rejected: `retry` (re-bind on a new port when the port is in use; narrows the race, does not remove it), `fail-loud` (reject on `'error'` only; fails as often, just clearer).

Not now: it needs its own branch and PR, and it has cost one CI rerun so far (the run above); how often it hits is not measured.

Not checked: whether "gives up with the CAUSES" has ever failed this way (if another test takes and accepts on its freed port, the probe resolves and that case fails rather than hanging; inferred, not measured). Which test took port 41195.

#### The screenshot capture has no image-readiness check that covers every screen `[fid: capture-one-image-readiness-check]` `[captured 2026-12-07]` `[touches: scripts/capture-screenshots.js#capture, tests/rta/capture.js#readGridArtwork, tests/rta/lib/nav.js#waitMenuImagesPainted]`

The store screenshot capture should wait until every image a viewer can see has loaded, on any screen, through one check rather than one reader per surface. Today there are two such readers: `readGridArtwork()` in `tests/rta/capture.js` (grids, used by the store capture's `capture()` in `scripts/capture-screenshots.js` and by `captureRawUI()`) and `waitMenuImagesPainted()` in `tests/rta/lib/nav.js` (list dialogs). Home's `RowList` and the detail screens have none, so a slow poster there can still be captured blank. The app's own readiness ledger cannot serve: it is compiled only under `perfTiming`, which `build:prod` turns off.

A probe on 2026-12-06 on the main test Roku (a Streaming Stick 4K), on Home, found `odc.storeNodeReferences({ includeArrayGridChildren: true, includeBoundingRectInfo: true })` returns 1765 to 1789 nodes with 314 to 320 Posters in 564 to 626 ms, and one `getValues` with `base: 'nodeRef'` reads every Poster's `uri` and `loadStatus` in 181 to 199 ms. But filtering to Posters that are visible up the `parentRef` chain, with opacity above 0, a `sceneRect` on screen and a non-empty `uri`, found 7, all `ready`, while a screenshot of that Home showed about 14 visible tiles: `RowList` cells drop out of that filter. Why not now: the filter needs its own design and a check that it counts what a screenshot shows before it can gate a capture. Closes when one check covers grids, rows, menus and detail screens, the per-surface readers call it or are deleted, and it has failed on a screen with an image held back.

#### The Movies grid can stay loading after a cold RTA relaunch `[fid: movies-grid-stuck-loading-after-cold-start]` `[captured 2026-12-07]` `[touches: tests/rta/specs/screens.spec.js]` `[related: fid:start-from-warm-column-one]`

In the full CI run 47786439999 (2026-12-07, commit `9dd101d`, the fixture server), the `screens.spec.js` case `screen "moviesLibraryFilterMenu" loads` failed: after a cold relaunch the Movies grid stayed at `loadState` `loading` for the whole 20-second wait, with the spinner showing "Still loading…", no active waits and no action or read errors. The relaunch was cold because the warm return to Home landed at row 0, column 1 (followup `start-from-warm-column-one`). Every other case in the run passed. Whether the cold start matters is unproven: the grid load itself hung, and nothing in the run record says why.

Not now: it happened once, and the nightly reports each failing night on the `rta:nightly` issue. If it repeats, read that night's sealed logs (`npm run rta:unseal -- <run-id>`) for the grid's load request and its answer, and reproduce it with a cold start straight into the Movies library. Keep it apart from followup `slow-search-grid-held-request-timeout` until a trace links them. Closes when the cause is found and fixed, or when a month of nights passes without it.

#### Nothing checks that `settings/settings.json` and `JellyfinUserSettings.xml` agree, so a mismatched setting name saves where nothing loads it `[fid: settings-json-fields-unchecked]` `[captured 2026-12-09]` `[touches: tests/scripts/unit/settings-fields.test.js (new), /new-setting]` `[pinned]`

Each setting's name and type are written twice: as the entry in `settings/settings.json` (`settingName`, `type`, `default`) and as the `<field id type>` in `components/data/jellyfin/JellyfinUserSettings.xml`. `user.Login()` and `user.settings.Save()` (`source/utils/session.bs`) load a registry key only into a field of the same name, and `isGlobalSetting()` picks the registry section by the `global` prefix, so a mismatch saves a setting where nothing loads it, silently. Only `docs/dev/new-user-setting.md` and `/new-setting`'s **Watch for:** line state the rule; no script, lint or spec compares the two files (grepped `scripts/`, `tests/scripts/`, `tests/source/`). A read-only comparison on 2026-12-09 found them in agreement today: all 61 entries have a same-named field of the type the guide's table maps their `type` to, every entry has a `default`, and the `global` prefix matches the Global category; the 14 fields with no entry are state, not settings (`homeSection0`-`9`, `displaySettings`, `isLoaded`, `loadedAt`, `uiHomeSplashBackground`). Surfaced by `/snag` during agent-files-fit slice `E4` (#1534).

Options: `check` (recommended): a Vitest file in `tests/scripts/unit/` that reads both files and fails on a missing field, a wrong field type, a missing `default` or a wrong `global` prefix; CI runs `test:scripts` on every PR; then an agent-only PR replaces `/new-setting`'s Watch-for line with the check's name. Pre-push runs `test:scripts` only when the push range has JS, so a `settings.json`-only change is caught in CI, not locally. `lint`: the same rules as a `scripts/lint/` script in `npm run lint`, with a CI home and a `ci-parity` entry (four places to wire). `generate`: build the XML's setting fields from `settings.json` at build time, which removes the second copy but rewires a SceneGraph interface that also holds state fields and `alwaysNotify` (several sessions). It should land before `fid:positive-setting-names` renames settings, the change most likely to break the pairing.

Not checked: whether a mismatch has ever reached a release; I searched commit messages only, not issues.

#### Tests cannot run the same fixture on every supported Jellyfin version `[fid: test-fixture-every-server-version]` `[captured 2026-12-12]` `[prompt: /start-project test-fixture-matrix fid:test-fixture-every-server-version]` `[related: fid:live-tv-restart-wiring-untested]`

Device TDD, integration and RTA runs cannot test JellyRock the same way on every supported Jellyfin version. The RTA fixture server is one version (12.4) by design. The version-line servers the maintainer runs for cross-version checks are a local setup outside version control that reads its media from network storage, and that media lacks what the app needs tested (local trailers, multiple versions and the rest). The Live TV guide, playable HLS channels and 4K clips are scripts in that same setup, so a test that needs one cannot run the same way on every version, or in CI. Found 2026-12-12 in the `rta-standard-way` session that set out to move RTA to the always-on fixture.

Goal: the fixture server takes a Jellyfin version, 10.7 to latest. The open-source media, committed metadata and seed are identical on each. It needs a seed path and a fixtures-plugin build per API line (the plugin targets 12.4's `Jellyfin.Controller` today, and the seed calls the 10.9+ API). The harness tools join it as pinned steps: the guide, playable HLS channels, version-grouped episodes, and 4K clips built ahead and pinned, with any missing ones generated on the maintainer's NVIDIA card first. A GPU switch on `up` covers hardware-encode tests. A run then picks a version through `JELLYROCK_RTA_ENV` alone, since device TDD, integration and RTA all read the `RTA_*` values.

Scope beyond the fixture: 24/7 instances per version on the home server, on their own ports, renewed daily for the 48-hour guide, with CI's per-job server untouched; fixture CI that proves a Jellyfin image bump and merges a passing patch or minor, with the home server's pin following and a major left to a person; then retire the local version-line servers. No network storage in any test path. Not now: it spans two other repositories and needs a design pass first; the open design questions go in the project's PLAN.
NOTE: test-fixture-every-server-version is not on origin/main yet (as of the last fetch): uncommitted. A worktree started from origin/main (a project's or a build's) will not have it: push or land that first.

#### Epic #945 needs its own tracked project to make device tests reliable `[fid: device-tests-reliable-project]` `[captured 2026-12-13]` `[prompt: /start-project device-tests-reliable fid:device-tests-reliable-project]`

Epic #945 ("Device tests must be reliable") is what stands between today's nightly runs and a verdict anyone can trust, and the RTA standard-way project, which built the verbs, screen objects and readiness signal it needs, closed on 2026-12-13. Goal: the epic's "Done when", every group closed or moved out with a reason and 14 nightly full runs green in a row with no re-run, so that no harness item is left open afterward. Scope, in this order: group 2's remainder in the shared walks of `tests/rta/lib/nav.js` and `steps.js` (#1142, #1143, `walk-focus-until-overhang-gap`, `stepped-walk-drop-wait-one-device`, `rta-press-resend-needs-accept-signal`, `rta-search-hints-wait-two-copies`, `focus-overhang-item-index-dead`, `swallowed-back-nav-home-return-unproven`, `scan-home-library-tiles-sequential`, `item-details-eight-buttons-index-reads`); then groups 1 and 3 to 6 in the epic's order, including the harness followups a 2026-12-13 sweep found missing from it (group 1: `vitest-rta-lib-fabricates-failure-records`, `two-roku-console-readers`, `rta-run-uncaught-econnreset`, `rta-video-subset-slow-specs`; group 4: `acquire-lock-unguarded-read-throws`, `device-lock-refuses-just-released-lease`, `device-status-reports-expired-lease-held`, `device-check-ignores-device-lock`, `device-check-odc-bare-tcp-connect`, `killed-measure-holds-device-lock`, `no-lock-across-multi-step-campaign`, `device-runs-dir-no-operator-verb`, `capture-screenshots-demos-registry-hardware`, `capture-one-image-readiness-check`, `row-list-titles-scroll-in-captures`, `detail-screens-demo-watch-state`; group 5: `rta-wait-inventory-duplicate-calleename`, `rta-hand-setting-cleanups-redundant`, `rta-probe-skip-notes-hidden`, `nightly-trigger-scripts-no-doc`; group 6: `thread-peak-band-six-libraries`, `test-complete-stalls-in-syncplay-sim`), with `rta-odc-connect-hang` and `rta-closed-socket-patch-upstream` moved out as upstream watches, and `demo-server-hourly-reset-suite-flake`, `demo-server-12-1-no-10-11-coverage` and `jellyfin-demo-single-mediasource` checked and closed if the suite's move off the demo server made them obsolete. #1366 stays open until nightly runs show its guard holds; `release-rta-verdict-required` comes last, once CI's run can pass. Last phase: create a new epic and project for test coverage gaps (a test a feature lacks, such as `tv-guide-no-regression-test`), which are not harness work and stay out of this project; the operator decided the boundary on 2026-12-13, and the classified list was kept with the RTA standard-way project's files. Design: epic #945's body, ADR 0069, `docs/architecture/rta-harness.md` and `docs/architecture/device-runs.md`.

#### One unnamed test in `tests/rta/lib/` failed once in 76 runs, and its name was lost `[fid: rta-lib-unit-flake-unnamed]` `[captured 2026-12-14]` `[project: device-tests-reliable:ci-checks-harness]`

The first of 76 runs of `npm run test:scripts -- tests/rta/lib/` (2026-12-14, in the device-tests-reliable worktree) reported `1 failed | 740 passed`, and the test's name and output were cut off by a `| tail`. 75 reruns did not fail: 52 in a row, 5 with the Vitest cache cleared, 18 three at a time. Root cause not confirmed. The failing run's total time was 6.28 s, the same as passing runs, so a hang into the 10 s test timeout (followup `driver-test-freed-port-race`) is unlikely; that race can also fail fast and is not ruled out. `tests/rta/lib/driver.test.js` and `tests/rta/lib/verbs.test.js` use real timers with timing assertions (`toBeLessThan`) and are possible sources. `test:scripts` runs in pre-push and CI, so a flake here gives false reds.

Options: `hunt` (recommended): run the folder many times with full logs kept, under shuffled order and parallel load, name the test, then fix it. `fold`: add this sighting to `driver-test-freed-port-race`; it rests on a guess and could hide a different flake. Not now: Phase B of the device-tests-reliable project was in hand. Close when the failing test is named and fixed, or folded into an entry that names it.

Not checked: which test failed, and whether CI's history shows other one-off fails in this folder.

#### After an app crash, the RTA runner's restore advice fails until a working build is deployed `[fid: rta-restore-after-app-crash-needs-clean-build]` `[captured 2026-12-14]` `[project: device-tests-reliable:leave-device-clean]` `[touches: scripts/rta-run.js]`

When a run's app crashes (at launch, or in the middle of the suite), the run ends with `the device registry restore failed` and the advice `Recover: npm run rta:restore`. That advice fails while the crashing build is still installed, because the restore reads and writes the registry through the app. Recovery needs a working RTA build deployed first, then `npm run rta:restore`. Seen twice on 2026-12-14 on the Streaming Stick 4K, in the device checks of the branch that added the `app-crash` failure record (`scripts/rta-run.js`, the registry restore after the suite): both the launch-crash and the crash-in-the-suite runs left the registry as the suite had set it, and the restore came back clean once a build without the crash was deployed. Not done in that branch: whether the runner should deploy a working build itself, or only say to when the run recorded an `app-crash`, is a design choice. Close when a run that recorded an `app-crash` leaves the device restored, or tells the operator the exact steps that restore it.

#### A Home cold start stalled on one Recently Added row with no answer, cause unknown `[fid: home-latest-row-stall-unexplained]` `[captured 2026-12-18]` `[project: device-tests-reliable:nightly-watch]` `[touches: source/api/apiQueueSnapshot.bs, components/home/LoadLatestRowsTask.bs]`

In the nightly of 2026-12-17 (run 49985498042, at `40fa29ba2`), `playback-advance`'s first cold start painted Home's rows in 773 ms and never settled in the 20 s `waitHome()` allows (`screen-settle-timeout`). The device console shows the Recently Added run never finishing, and the record could not name the row.

It recurred in the nightly of 2026-12-19 (run 50450059832), on `guide-favorites`' cold start. The readiness record's `open` named one row (`latest_f137a2dd…`). The console shows that row's request got no answer and no HTTP failure: no `http request failed` WARN, which a 10 s HTTP timeout always prints. `LoadLatestRowsTask` waited out the pipeline's whole 20 s budget (`timeouts.PIPELINE_RUN_MS`), logged `latest-media row failed`, and Home settled at 20,902 ms, just after `waitHome()` gave up. No fault rule was set in that start. Across 11 unsealed nightly runs no other Latest wait passed about 3 s outside specs that slow requests on purpose. The followup's earlier guess, a request outliving its 10 s HTTP limit, is ruled out; where the request was could not be told from the device record, and the nightly server's log was deleted with each night's server.

Both gaps are closed now. Decision `api-queue-snapshot-on-ask` adds a snapshot of where every request is: a pipeline that drops a request logs an `api-queue snapshot` line with `where=` (unread, queued, held, answerMissed, pastLimit, onSlot, delivered or unknown) and prints its own `drained` facts on the `latest-media row failed` WARN, and any harness wait that times out records the snapshot as `apiQueue` in `failures.jsonl`. The test server now keeps each night's Jellyfin log for a week, request logging on.

When it recurs: read the failure's `apiQueue` and the console's `api-queue snapshot` line, read `delivered` together with `drained.isDone`, search that night's server log for the row's `/Items/Latest` request, find whether the pool, the pipeline or the server held it, and fix that. Closes on a fix proven by a reproduction, or after ten nightly runs with no recurrence counted from 2026-12-19, closing it as not reproduced.

#### A demo take once failed to find its hero movie on the demo server, cause unknown `[fid: demo-cast-play-hero-unresolved]` `[captured 2026-12-18]` `[touches: tests/rta/demos/takes/cast-play.js]`

One run of `npm run demo -- cast-play` (with `DEMO_NO_WAIT=1`) on a Stick 4K on 2026-12-18 failed on its own, with no stop sent, with `could not resolve the hero movie on the demo server`. It restored in-process and was recorded `crashed`. Other runs of the same take that day got past that step. Not investigated: whether the public demo server's content changed (it resets hourly) or the take's lookup in `tests/rta/demos/takes/cast-play.js` is fragile. Close when the cause is named and fixed, or the take is shown to fail only while the server is mid-reset.

### docs

#### Add the observed-field clause to `async.md`'s rendezvous cost model — but measure the grid path first. `[fid: async-md-observed-field-clause]` `[captured 2026-08-10]` `[touches: docs/architecture/async.md]`

That section prices a crossing by how often you cross and how much you carry. Measured on Home 2026-08-09 (`.177`, 11 rows, n=10): a crossing into a field the receiving thread OBSERVES also costs that observer's **entire callback body**. Proven with a dose-response, not a contrast — three writes in one build differing only in what observed them cost **0.8 ms/row** (unobserved), **1.8 ms/row** (observed, empty callback) and **40.1 ms/row** (observed, callback sleeping a known 40 ms); slope 1.00, intercept ~1 ms. Matches `rokudev/dev-doc` v2.0 `DEVELOPER/core-concepts/threads.md` ("the response appears synchronous to the invoking thread"; "all observer callbacks on the fields are executed in the Render thread"). This is an **ADDITION, not a correction** — the doc's existing framing is confirmed by the same session's `appendChildren` result (176 crossings → 11 cut attach 849→328 ms), and its "expect a busy render thread to slow the Task down" warning correctly predicted a failed prototype. **GATE before editing anything:** run the same `xform`/`append`/`notify` split on `LoadItemsTask2` first. `decisions.md`'s `genre-skeletons-batched-not-per-row` attributes #779's `emit` 220→734 ms purely to crossing count, and blocking-on-the-receiver's-callback fits that data equally well — the two explanations prescribe different fixes (fewer crossings vs. less work in the receiver). Do NOT edit `async.md`, `AGENTS.md`, `components/CLAUDE.md` or the decision record until the grid path is measured; the evidence today is Home only.

#### Prune `dictionary.txt` from [`build-and-tooling.md`](architecture/build-and-tooling.md)'s `related-files`. `[fid: prune-dictionary-from-build-tooling-related-files]` `[captured 2026-09-04]` `[touches: docs/architecture/build-and-tooling.md]` `[ride-along]`

Same rule [ADR 0033](adr/0033-contextual-doc-freshness.md) applies to `en_US.json`: it is pure content data — one row per new spelling word, **42 commits in 90 days** — so it indicates no shape change, but it now fires the end-of-turn related-files reminder on every dictionary addition, and that reminder was just widened to `docs/dev/`. Measured while auditing the tracker, not folded into that branch under `isolate-the-fix` (the doc genuinely documents `package.json`, so the list needs a per-entry call rather than a blanket sweep — `package.json`'s 84 commits are mostly Renovate, but it also carries the npm scripts the doc describes).

#### Replace the free-text language-code settings with the existing `LanguagePicker` `[fid: free-text-language-codes-use-picker]` `[captured 2026-09-14]` `[touches: settings/settings.json,components/settings/settings.bs,source/utils/languages.bs]`

(#750 follow-up): `playbackAudioLanguageCustom` and `playbackSubtitleLanguageCustom` are `type: "alpha"` settings whose description literally reads *"Enter a 3-letter ISO 639-2 language code (e.g., eng, jpn, fra, deu, spa)"* — the user has to know ISO codes and type them on a remote. [`components/settings/LanguagePicker`](../components/settings/LanguagePicker.bs) already solves this (type-to-filter `DynamicMiniKeyboard` + `RadioButtonList`, 8 rows, matches on `name`/`nativeName`/`code`) but is wired to exactly one consumer: the sign-in-screen UI locale, with `settings.init()` hard-coding `m.languagePicker.languages = m.availableLanguages` from `locale/languages.json`. Fix: add a `languageSource` field to the setting definition so `settings.bs` can pick the list, and feed these two a media-language list (3-letter ISO 639-2 codes, matching `MediaStream.Language`) built from the local [`languages.bs`](../source/utils/languages.bs) map — no network call needed. #750 proves the second-consumer path by reusing the same component unchanged for the subtitle-search picker; this closes the loop so all three language pickers in the app look and behave identically. Kept out of #750 per `isolate-the-fix` — the subtitle feature doesn't need it.

#### Setting descriptions on the TV are outside the house voice, and the settings docs copy them from a second source that has drifted `[fid: in-app-settings-copy]` `[captured 2026-10-09]` `[touches: locale/custom/en_US.json,settings/settings.json,scripts/generate/settings-docs.cjs,docs/dev/writing-style.md,docs/user/app-settings.md]` `[related: fid:positive-setting-names]`

The setting text on the TV comes from `locale/custom/en_US.json` (each entry's `titleKey` and `descriptionKey`), but `docs/user/app-settings.md` is generated from the `description` copies in `settings/settings.json`. The two have drifted: on 2026-10-09, 2 of 74 descriptions differed (`uiTheme` and Custom Theme Colors). The docs-voice project left these strings alone, because changing them changes what users see in the app and what translators must redo.

To close it, as its own project:

- Add rules for TV text to `docs/dev/writing-style.md` (length, casing, tone), building on the casing convention in `locale/CLAUDE.md`.
- Rewrite the setting descriptions in `en_US.json`. Change values, not keys; to rename a key, use `npm run update-translations -- --rename Old=New`, which keeps its translations. Settings are saved under `settingName`, so a wording change needs no registry migration.
- Have `scripts/generate/settings-docs.cjs` read the English text from `en_US.json` through `descriptionKey`, so the docs show what the TV shows, and drop the duplicate `description` fields.
- Check the new text on a Roku for fit, and confirm what Weblate does to existing translations when an English value changes.

`settingName`, `type` and the generated-file note stay on the page: it serves users and contributors alike (decided 2026-10-09).

#### The task-thread peak band in global-state.md has no reading for a 6-library fixture `[fid: thread-peak-band-six-libraries]` `[captured 2026-12-12]` `[touches: docs/architecture/global-state.md, tests/rta/specs/task-thread-peak.spec.js]`

`docs/architecture/global-state.md`, "The real peak", gives the task-thread peak as 9 to 11 for 3 to 4 libraries and says to read it against the run's `libraryCount`, but has no reading for a larger fixture. Measured 2026-12-12 on a Streaming Stick 4K against the 6-library local fixture: `task-thread-peak` peaked at 14 in all six runs, three at `fec129e39` and three at `83af8689a` (seven-screens 14, extras-sweep 11, median 9), so it is the fixture, not a change. The spec's failure message still says "Baseline is 7-11". Close it by adding the 6-library reading to that section and making the spec's message point at the section instead of a fixed band. Not done now: it is outside batch 19's plan.

#### The nightly trigger scripts are listed in no doc's related-files `[fid: nightly-trigger-scripts-no-doc]` `[captured 2026-12-13]` `[touches: docs/admin/rta-ci.md]`

After the Phase H split of `docs/dev/rta-tests.md` (commit `7b694fe29`, branch `docs/rta-tests-split`), the nightly trigger's install steps moved to `docs/admin/rta-ci.md`, and `docs/admin/` pages carry no frontmatter. So `scripts/ci/rta-nightly-dispatch.sh`, `scripts/ci/systemd/rta-nightly.service`, `scripts/ci/systemd/rta-nightly.timer` and `scripts/lib/rta-nightly-watch.js` are now named in no doc's `related-files`: changing them prompts no re-read of the runbook that documents them, which `rta-tests.md`'s frontmatter used to give. Not done in that PR because it is a choice about the docs layout: either `docs/admin/` pages take `related-files` frontmatter (and `lint:docs` validates it there), or the files are listed in an architecture doc that covers CI (`docs/architecture/build-and-tooling.md` or `testing.md`). Close it by picking one and adding the four paths.

### ci

#### Commits from a cloud session can carry a Claude identity and add a Claude co-author on squash `[fid: cloud-commit-identity-anthropic]` `[captured 2026-11-01]`

Five commits on #1299's branch had `noreply@anthropic.com` as author and committer, with the user's name. GitHub showed them under the `claude` account. Squashing #1073, whose branch commits had that identity and no trailers, put `Co-authored-by: Claude <noreply@anthropic.com>` on `main` in `0deef5b2`. The `attribution` setting in `.claude/settings.json` controls trailers and session links, and nothing shows it changes the git identity.

**Options:** `gate`: fail a PR in CI when a commit's author or committer is `noreply@anthropic.com`, and name the commits to fix. `setup`: set the git identity in the cloud environment, if it allows that. `manual`: check before each merge.

**Recommended:** `gate`, because it holds wherever a commit was made.

**Not checked:** where cloud sessions get this identity; whether the environment can override it; whether GitHub adds the line on every squash, since #1073 is the only example found.

#### Confirm the next release run picks only new Weblate translator commits `[fid: weblate-ancestor-pick-dogfood]` `[captured 2026-12-02]` `[waits-on: after:2026-12-16]` `[touches: .github/workflows/release-management.yml#merge-translations, scripts/translations-merge.js]`

Commit 72176577 (branch `fix/weblate-cherry-pick-ancestor`) makes the release workflow's "Cherry-pick translator commits from Weblate" step skip Weblate branch history up to the last shipped release's sync commit, through the new `translations:merge ancestor` mode. It was checked in Vitest and against real refs locally, but the step has not run in CI, and only a release run exercises it. Not doable now: it needs the next release.

Close when the next release-management run's log shows the `ancestor` call printing a commit, and the step picking only translator commits made after that release's previous sync (`8fe906f86` from 2026-11-11 must not appear again).

#### Make the release RTA verdict a required check once CI RTA can pass `[fid: release-rta-verdict-required]` `[captured 2026-12-05]` `[touches: .github/workflows/rta-functional-tests.yml]`

The release `verdict` check in `.github/workflows/rta-functional-tests.yml` is advisory by choice (2026-12-04): it turns red with "RTA did not run" when no passing RTA proof covers the release head, but nothing blocks the release PR's merge. Its precondition is met: the suite passed in CI against the fixture server on 2026-12-06 (run 47699916227), and it runs every night on `main`. Making it required is not a plain entry in `main`'s required checks: the `verdict` job runs only on a `release-*` push or a dispatch, so a required context would never report on an ordinary PR and would block it. The fix needs a rule scoped to release PRs, or a check that reports on every PR and passes when the head is not a release branch. Decide it after the nightly has a run of green nights, since a required check that flakes blocks a release. Closes when the release PR cannot merge without a passed or carried `verdict`.

### Components

#### A SyncPlay previous step right after a transcoding item's Ready can leave the old stream playing `[fid: syncplay-previous-reload-never-swaps]` `[captured 2026-11-08]` `[project: syncplay]`

`syncplay-controls`' case "next and previous from the remote step the whole group" failed once at `2d6dac7b` (2026-11-07, Stick 4K, local Jellyfin 12.4.0 server), waiting 90 s for "the first movie playing again on this Roku". It is 1 failure in 25 full runs at committed heads (10 of 11 passed at `2d6dac7b`, 14 of 14 at `7e5f8a5d`), on a path that branch does not change (`PlayerHostView` untouched; the only `SyncPlayManager` change on it is the no-op `endUnansweredRefollow()` at the top of each queue fetch).

The server log: the Roku sent `PreviousItem` 1.2 s after its Ready on the second movie, whose stream was transcoding; it reported Buffering and posted `PlaybackInfo` for the first movie, but never started that stream, and its progress reports for the second movie's play session went on for 35 s until the server's 30 s wait for Ready gave up. So the reload in place (`PlayerHostView.skipToCurrentQueueItem`, `destroyPlayer` then `mountPlayer`) apparently never swapped the stream.

Not checked: the Roku console for the failed run (the next run overwrote it); why the reload did not swap; whether `main` can fail the same way (5 passing runs there, too few to rule out a 1-in-25 failure).

Next time it fails: read the kept `console-failed-<time>.log` beside the run's `console.log` (`.device-runs/rta/runs/<device key>/`) around the `PreviousItem` frame, and the server log for the same minute, then run /snag on what they show.

### locale

#### en_US.json has no punctuation rule by string role, which blocks seeding keys whose punctuation differs `[fid: punctuation-standard-by-string-role]` `[captured 2026-11-15]` `[touches: locale/CLAUDE.md]`

`en_US.json` has no punctuation rule by string role. Setting descriptions end with a period, but toasts, badges, buttons and status phrases are mixed, and `locale/CLAUDE.md` covers casing only. Since `/translation-import` batch 1, punctuation counts as shape when mapping (`.claude/skills/translation-import/SKILL.md`, `docs/dev/translations.md`), so a key whose punctuation differs from a source's can't be seeded.

The case that surfaced it: `LabelRecordingScheduled` ("Recording scheduled", the toast in `source/utils/liveTv.bs`). the web client's `RecordingScheduled` is the same toast but reads "Recording scheduled." with a period, so batch 1 left it unmapped (about 53 cells).

To close: decide the punctuation for each role, write it in `locale/CLAUDE.md` beside the casing rule, then map `LabelRecordingScheduled` if its punctuation now matches. Not done now because it needs the owner's call on each role, and changing an English string means re-review for any seed map entry that matched it.

#### Mapped count keys seed nothing until their Zero forms are mapped `[fid: count-keys-need-zero-forms]` `[captured 2026-11-15]` `[touches: locale/seed/keymap.yml]` `[related: fid:translation-import-batch-1-leave-list]`

The first `/translation-import` batch mapped 11 count keys (`LabelAlbumCountMany`, `LabelEpisodeCountOne` and the like), but they seed nothing: `planSeed()` fills a plural form only when its locale gets all three forms, and no source has the `Zero` strings ("No songs", "No albums" …) as exact text. `LabelAlbumCountOne` also has an exact candidate (the web client's `ValueOneAlbum`).

To close: find the `Zero` forms in the sources by meaning (a manual search, since `suggest` matches English text only), map them with `LabelAlbumCountOne`, and check the dry run fills the count sets.

#### Three seed candidates from translation-import batch 1 need a person's call `[fid: translation-import-batch-1-leave-list]` `[captured 2026-11-15]` `[touches: locale/seed/keymap.yml]`

The first `/translation-import` batch left these candidates for a person, writing no entry:

- `LabelPlaybackErrorPlayMethod`: the web client's `LabelPlayMethod` matches by name and values, but has no use in its code.
- `LabelPlaybackErrorSectionMedia`: every candidate names the media-libraries section; ours heads the playing file's details (pt "Multimédia").
- `ButtonContinueWatching`: the iOS client's `continueWatching` has no use in its code, so whether it is a heading or a button is unclear.

To close: decide each, then map it or add a `reject:` line in `locale/seed/keymap.yml`.
