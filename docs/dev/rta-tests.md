---
topic: rta-tests
related-files:
  - tests/rta/config.js
  - tests/rta/screens.js
  - tests/rta/lib/nav.js
  - tests/rta/lib/steps.js
  - tests/rta/lib/verbs.js
  - tests/rta/lib/screens/
  - tests/rta/lib/arrange.js
  - tests/rta/lib/diagnostics.js
  - tests/rta/probes/example.probe.js
  - scripts/run-record.js
  - scripts/run-roku-tests.js
  - tests/rta/specs/screens.spec.js
  - vitest.rta.config.js
  - scripts/capture-screenshots.js
  - tests/rta/lib/seed.js
  - tests/rta/lib/registry.js
  - tests/rta/lib/driver.js
  - tests/rta/setup/global-setup.js
  - scripts/rta-run.js
  - scripts/rta-selection.js
  - scripts/lib/rta-execution.js
  - tests/rta/areas.js
  - scripts/rta-restore.js
  - scripts/device-lock.js
  - scripts/flake-baseline.js
  - tests/rta/demos/run.mjs
  - .github/workflows/rta-functional-tests.yml
last-reviewed: 2026-12-22
---

# RTA functional tests (`tests/rta/`)

How to run, read and extend the on-device functional tests. A Node process drives a real Roku from outside through `roku-test-automation` (RTA): ECP for key presses, ODC for Scene Graph queries. It opens each screen and asserts it loaded. The store screenshots come from the same screen definitions, so a screen is defined once for both.

These are not the Rooibos tests ([`unit-tests.md`](unit-tests.md)), which are compiled into the app and assert from inside it. RTA tests are Node code in `tests/rta/`, never under `tests/source/`, and run under Vitest, not `scripts/run-roku-tests.js`. The rules for writing them are in [`tests/rta/CLAUDE.md`](../../tests/rta/CLAUDE.md).

## Commands

| Command | What it does |
| --- | --- |
| `npm run test:rta` | Builds (dev), deploys the RTA build and runs every screen test. The regression command |
| `npm run test:rta:affected` | Selects specs for recognized changes, then builds, deploys and runs them. Falls back to the full suite when it cannot narrow the run. Runs nothing when every change is docs, agent or lint files |
| `npm run test:rta:tdd` | Watch mode: builds, deploys once and re-runs specs on save |
| `npm run test:rta:fast` | `RTA_NO_DEPLOY=1`: runs against the build already on the device |
| `npm run test:rta:servers -- <filter>` | Runs the suite once per server in `JELLYFIN_VERSION_SERVERS`. See [One run across several servers](#one-run-across-several-servers) |
| `npm run test:rta:capture` | Also saves a raw screenshot per screen to `out/rta-captures/`. Every build deletes `out/`, a unit test build and the next `test:rta` included, so copy the captures you want to keep first |
| `npm run rta:probe -- <name>` | Builds, deploys and runs one throwaway probe from `tests/rta/probes/`. See [Probe the device](#probe-the-device) |
| `npm run rta:probe:fast -- <name>` | Runs a probe against the build already on the device |
| `RTA_BENCH=1 npm run test:rta` | Also runs the measurement specs (`task-ledger-bench`, `task-ledger-screen-cost`, `overhang-ink`), which report numbers and gate nothing. Add `-- overhang-ink` to run one |
| `RTA_SERVER_URL=… RTA_SERVER_USER=… RTA_SERVER_PASS=… npm run test:rta` | Runs against the server you name. See [Choose the server](#choose-the-server) |
| `RTA_DEMO=1 npm run test:rta` | Runs against the public demo on purpose. The demo server is a control, not a substitute: it has a few libraries where a real server has about ten, so anything that scales with library count reads low on it |
| `RTA_HERO_MOVIE=… RTA_SEEK_SECONDS=… npm run test:rta` | Changes the content the suite expects. See [`.env.example`](../../.env.example) for all fixture inputs, including `RTA_SPARSE_HINTS_QUERY` for one to five suggestions and `RTA_AUDIO_FLAC_TRACK` and `RTA_AUDIO_MP3_TRACK` for a unique, readable track of that format (both default to the shortest track of the format long enough to seek in). `resolveContent()` in [`tests/rta/config.js`](../../tests/rta/config.js) applies the demo defaults |

Every command that deploys builds this checkout first, the runner included when you call `node scripts/rta-run.js` yourself, so a run never sideloads a Rooibos test build or an older build left in `build/`. Each build starts by deleting `build/` and `out/`, so run device jobs from one checkout one after another, even on different devices.

Credentials are `ROKU_IP` and `ROKU_PASSWORD` from the checkout's `.env` or `~/.config/jellyrock/env`, as for the Rooibos device tests. The `RTA_*` server values can also come from a fixture file named by `JELLYROCK_RTA_ENV` ([the env sources](unit-tests-tdd.md#roku-settings-env-and-your-per-user-file)). Run `npm run device:check` first; if no device answers, say the probe failed and don't claim a pass.

### Choose the server

The suite has no default server: set one before a run. Either:

- Set `RTA_SERVER_URL`, `RTA_SERVER_USER` and `RTA_SERVER_PASS` in the checkout's `.env` or in `~/.config/jellyrock/env`.
- Or set `JELLYROCK_RTA_ENV` there to the absolute path of the file of `RTA_*` lines your test server writes. Its values change on every reseed, so read the file where it is instead of copying it. Only `RTA_*` keys are read from it. Its values may be in single quotes, which `cut` keeps and `curl` then rejects as a malformed URL: load it in a shell with `. <file>`.
- Or set `RTA_DEMO=1` to run against the public demo on purpose. A server you name wins over it.

With none of these, `test:rta`, `screenshots:capture` and `rta:preflight` refuse before the build or the device lock, with a message naming these settings. `measure` needs none of them: it measures the server the device is already on, named by `--server` or `--no-server`. The demo is a control, not a substitute for a server of your own.

### Run against an HTTPS server

A Roku has no TLS on sockets, so on an `https://` server the app has no session socket. What the server pushes (a SyncPlay group's commands, a cast) reaches the app only through the long poll of the JellyRock Companion plugin: see [`remote-control.md`](../architecture/remote-control.md). To run the suite that way:

- **Install the plugin on the server.** Without it, each spec that waits for a pushed command skips: it asks `commandChannelAvailable()` first.
- **Give the server a certificate the Roku trusts.** A reverse proxy that holds a certificate from a public authority, in front of an `http` test server, is one way.
- **Name the address on the command line:** `RTA_SERVER_URL=https://<host> npm run test:rta -- <specs>`, with the user and password of the same server's `http` address. Keep a private host name out of every tracked file.

The run used the long poll when [the device console](#the-device-console-of-a-run) holds `long-poll plugin present; starting poll loop`. Copy `console.log` out of the run's record folder when the run ends: the next run on that device replaces it.

### Check the fixture before a full run

Run `npm run rta:preflight` before taking the Roku. It reads the configured Jellyfin fixture and signs in and out under a separate session identity. It does not deploy, change the library, or update run records. Add `-- --json` for a report you can save privately.

The command reuses the main fixture sign-in if the account is visible and signs in with an empty `RTA_SERVER_PASS`. Otherwise set `RTA_PICKER_USER` to the exact visible username of a different fixture account that accepts an empty password. The command tries only that named account and signs out its separate session. It checks the login result because Jellyfin's `HasPassword` flag does not establish whether the account accepts an empty password.

When `RTA_SCREENSHOT_USER` is set on a server of your own, the command also signs in as that user, with `RTA_SCREENSHOT_PASS`. It checks that both accounts have the content the screens need, because a screenshot shows only what that user can see. Those checks start with `screenshot-`.

`missing` means a prerequisite was absent or the picker rejected the empty password. `error` means a check could not establish a result or could not sign out. Either makes the command exit nonzero. Normal RTA runs do not invoke preflight.

On the fixture host, verify that the Jellyfin service user can read the media files. On the Roku, verify that Home has populated rows for the retry cases. Before counting coverage, inspect the completed run's named case outcomes and skips. The server checks do not verify any of these steps or that playback works.

If the server does not answer at all, check that it is running before you suspect the app. For one in Docker, `docker ps -a` shows a container left at `Created` when an earlier start failed partway. `Up Less than a second` that never grows can mean the host's clock was set back after the container started, not a restart loop: `docker inspect -f '{{.RestartCount}}' <name>` tells the two apart. When others use that server, start a second copy for your run instead of rebuilding theirs.

For a case that must direct play a 4K file, check the Roku's Display Type. At 1080p, the app's default **Maximum Resolution** makes the server transcode the file, with the reason `VideoResolutionNotSupported`.

### Run tests for the areas you changed

`npm run test:rta:affected -- --dry-run` prints the base and the selected specs or the reason for a full run. It needs no device and does not build. Use `--base <ref>` to override the local `origin/HEAD`. The selector compares from the merge base. It includes changes in the index and working tree, plus untracked files Git does not ignore. It never fetches.

`npm run test:rta:affected -- --replay <commit-id> ...` shows what the selector would choose for each local commit's first-parent patch. Supply full commit IDs. Replay uses today's map and spec inventory, so it measures selection, not run time. Its total line counts `subset`, `none` and `full` choices.

The map in [`tests/rta/areas.js`](../../tests/rta/areas.js) pairs exact files and directory prefixes with specs. Mapped directories recognize `.bs` and `.xml` changes. An existing spec selects itself, with its fixture and opt-in gates intact. A deleted spec, an unknown path, a harness change or an invalid map forces the full suite. Docs, agent files (`.claude/`, `AGENTS.md`, `CLAUDE.md`), lint tooling under `scripts/lint/`, the lint baselines and tests outside RTA add no specs. When every changed path is one of these, the command prints "no device test needed", exits 0 without building or taking the device, and records no run (decision `rta-affected-no-device-paths` in [`docs/decisions.md`](../decisions.md)). With no changed paths at all, it runs the full suite.

When you add a spec, list it under the areas its cases cover or in the appropriate full-suite or opt-in tier. The Node test checks that the map lists every spec Vitest discovers and that mapped production roots still exist. Run the full suite with `npm run test:rta` when you need coverage beyond the listed specs. Use that command with Vitest arguments for a case filter; the affected command takes no Vitest arguments.

**Run a new or changed spec on both the fastest and the slowest Roku you have before its pull request.** They fail differently. A low-end Stick starts from the video's sync frame before a seek's target, so it lands seconds short, and it shows the effect of a key later than a fast Roku does. A spec proved on one of them can fail on the other.

### When cases skip

A one-shot run must report at least one passing case. If all cases skip, it returns nonzero and records `blocked` because no test ran to completion. If Vitest exits zero without a trustworthy completion record, the runner returns nonzero and records `crashed`. Both outcomes still go through registry restore and verification.

An affected or filtered run lists files with no executed cases and the skip reasons safe to print. A reason prints only when its exact text is in `PUBLIC_SKIP_NOTES` in [`scripts/lib/rta-execution.js`](../../scripts/lib/rta-execution.js), since a note can carry fixture data; any other prints as `runtime skip reason withheld`. A spec whose skip reason should be seen uses fixed text and adds it there. Other skips can coexist with a passing run. Check those files before relying on the run for coverage. Affected runs stay out of the historical flake baseline even when they run the full suite.

### When a full run stops early

An RTA run without Vitest arguments can stop after three distinct spec files fail before any case passes. Skips don't count. The runner checks whether the Roku answers ECP device-info and reports the response. The cutoff applies either way and does not identify the cause of the failures.

After a case passes, a later failed case can stop the run only after two consecutive ECP device-info checks get no valid answer. An answer means ECP responded. It does not establish that JellyRock is healthy.

The command still exits nonzero, keeps the original failures and device console, and verifies the registry restore. If restore verification fails, run `npm run rta:restore` before retrying. Check the first failures, then run `npm run device:check` if ECP didn't answer. Use `npm run test:rta -- <spec>` to reproduce one failure. Focused and watch runs do not use the cutoff.

## When CI runs it

[`rta-functional-tests.yml`](../../.github/workflows/rta-functional-tests.yml) runs the suite every night on `main`, on a push to a release branch (`release-*.*.*`) and by manual dispatch. A morning check keeps one issue labeled `rta:nightly` open while nights fail, run late or do not run.

When a PR touches navigation, screens or `tests/rta/`, run `npm run test:rta` locally. Waiting for the release branch makes regressions harder to bisect.

The schedule, the guards, the test server CI needs, verifying a release candidate, recovering the CI device and the nightly trigger are in [RTA in CI](../admin/rta-ci.md).

## Wait for a screen to settle

A spec waits for a screen with the `settled(screen)` verb, which reads the screen's own readiness signal: its content, not its images. A capture still waits for paint after that, through the image check (`waitImagesPainted()` in [`lib/images.js`](../../tests/rta/lib/images.js)). How a screen publishes the signal, and why a read times out with `screen-settle-timeout`, is in [How a screen reports it settled](../architecture/rta-harness.md#how-a-screen-reports-it-settled).

## When a wait times out, it reports what it saw

A wait's message is the only account of a failure anyone gets, and "timed out waiting for X" says nothing about the cause. So every timeout in the harness throws through `diagnosedError` ([`lib/diagnostics.js`](../../tests/rta/lib/diagnostics.js)), which adds the device's state. Real output from forced failures (from before `readErrors=` was added):

```text
nav timed out waiting for a detail row count that can never happen (last=3)
        ↳ view=ItemDetails#91e3d867… loadState=— · focus=ResumeButton@#routerOutlet.#viewTarget.#91e3d867-….#buttons.#resumeButton
        ↳ home=5 · detail=3 · keyPath="#extrasGrid.content.getChildCount()" · last=3 · actionErrors=0
        ↳ server=https://demo.jellyfin.org/stable (id f0b33816…) user=4ed1b8b4…
```

```text
nav timed out waiting for a grid item count that can never happen (last=11)
        ↳ view=BaseGridView#649e2164… loadState=loaded · focus=JRMarkupGrid@#routerOutlet.#viewTarget.#649e2164-….#itemGrid
        ↳ home=5 · keyPath="#itemGrid.content.getChildCount()" · last=11 · actionErrors=0
        ↳ server=https://demo.jellyfin.org/stable (id f0b33816…) user=4ed1b8b4…
```

### Reading the dump

**`loadState=—` on a detail screen is correct.** `loadState` exists only on `BaseGridView`. `ItemDetails` extends `JRScreen`, a sibling, so it has none; there the load signal is `detail=<n>`.

The app shell's fields answer on every screen. Each prints only when set:

| Printed | Field | Tells you |
| --- | --- | --- |
| `spinner=on("…")` | `isLoading` / `loadingText` | The app was still waiting on a fetch, and which |
| `input=BLOCKED` | `isRemoteDisabled` | **The app was swallowing our key presses** |
| `dropped=<n>` | `rtaDroppedKeys` | The app dropped n keys on purpose since launch. The verb `press` re-sent each one it sent; a plain `press` in `lib/` is not re-sent |
| `waits=[…]` | The active view's `loadingWaits` | The screen's own named waits still open (`screenWaits`). They show the spinner without `isLoading` |
| `player=<state>` | The OS media player (`ecp.getMediaPlayer()`) | What the Roku player thinks is happening. `buffer` counts as playing while the app may still refuse to open the OSD |
| `videoNode=<state>` | The app's Video node | The app's side, so a mismatch with `player` says which side an unopened OSD is stuck on |
| `playerError=true` | The OS media player | The player itself faulted |
| `dialog=<type>("<title>")` | The open overlay dialog (`#jrDialog`) | Which dialog was up when the wait gave up. Focus alone only says `#jrDialog.#buttonRow.0` |
| `queue: <n> on slots (<id> <ms>ms <state>, …) · <n> queued · <n> unread` | The request coordinator's snapshot (`apiQueue.queueSnapshot`) | Where every API request was when the wait gave up. Printed only when a slot is busy or something is queued or unread; `queue: no answer in 2s` means the coordinator's thread did not answer. The record keeps the whole snapshot, with the lowercased keys ODC returns. What each state means: [Finding a lost request](../architecture/api.md#finding-a-lost-request) |

The dialog's `message` is never read: it can hold a search term or cast text. Its title can hold server data, such as an item name or a SyncPlay group, so keep waits behind their seed. Keyboard dialogs open through `scene.dialog` without the overlay id, so they aren't named.

`input=BLOCKED` is the most useful. `JRScene.onKeyEvent` returns `true` while `isRemoteDisabled` is set, so every key sent was consumed: the "we pressed before it was ready" failure [`tests/rta/CLAUDE.md`](../../tests/rta/CLAUDE.md) opens with.

**A screensaver looks like a dead device.** A screensaver runs in its own BrightScript context, and ODC can't talk to the app while one is up, so the dump's ODC reads fail. The capture also asks ECP (`query/active-app`), which the OS answers, and prints this above the ODC line when one is up:

```text
nav timed out waiting for home rows (last=undefined)
        ↳ a SCREENSAVER is running ("Aquatic Life") — the app is not on screen, so treat every reading below as describing a backgrounded app
        ↳ device did not answer ODC: timed out after 5000ms
```

A screensaver starts only after the device's idle timeout, which a healthy run never reaches; it appears when a run has already stalled. The suite detects it rather than suppressing it ([`rta-screensaver-detect-not-suppress`](../decisions.md)).

**A failed read and an unchanged field are different timeouts.** `getVal` and `getActiveVal` turn a failed read into `undefined`, which is right for a poll but makes "the app never set the field" and "the device stopped answering" both print `last=undefined`. So the waits count reads that did not complete and say so:

```text
… (last=undefined) — 12 read(s) did not complete; the device may have stopped answering
```

`readErrors=<n>` is in the `observed` payload too. ODC answers `found: false` for a path it resolved and didn't find, and fails only when the request did, so an ordinary "not there yet" timeout reports `readErrors=0`.

Each failure also lands as a line in the run's `failures.jsonl`, and so does a failed test the wait capture does not cover, as `test-failed` with its test, spec file and the error's message. [`endRun`](../../scripts/run-record.js) folds the file into `run-meta.json` when the suite exits, then summarizes:

```text
[rta] 2 failure(s) recorded in this run → out/rta/failures.jsonl
[rta]   00:55 probe B: forced timeout on ItemDetails — wait-for-timeout; view=ItemDetails focus=ResumeButton
[rta]   00:56 probe C: forced timeout on a library grid — wait-for-timeout; view=BaseGridView loadState=loaded focus=JRMarkupGrid
```

## A green wait can still have read the wrong node (`RTA_AUDIT_RESOLUTION=1`)

`getVal('#homeRows…')` searches the whole scene, so a read can succeed against something other than the call site means, and a green gate says nothing. Two ways:

- **Duplicate:** several nodes share the ID, so tree order picks the answer. Seven components declare a node with ID `buttons`.
- **Not presented:** one node has the ID, in a view sgRouter has hidden. This is the one that has caused real false passes: `waitHome()` passed from a library grid by finding a suspended Home.

Set `RTA_AUDIT_RESOLUTION=1` and every scene-rooted read is checked against a census of the live scene ([`lib/resolution.js`](../../tests/rta/lib/resolution.js)), at one extra round trip per read. Findings go to the run's `resolutions.jsonl` and the run summary, on a passing run, the only time they can appear:

```text
[rta] 4 scene-rooted read(s) did not resolve to what the call site names, out of 538 audited.
      The suite is green either way — that is the defect, not the reassurance.
[rta]   OFF-SCREEN #homeRows.content.0.0.id (#homeRows) — hidden at #routerOutlet.#viewTarget.#d5e10d7e-…
```

- **It only reports.** It may not fail a healthy suite until its false-alarm rate is known.
- **It checks "presented", not "inside `activeRoutedView`".** `#jrDialog`, the most-read ID in the suite, is appended to the scene by `presentOverlayDialog`, as is `#imageFader`; an active-view rule would flag both.
- **It flags a node hidden by an ancestor, not one hidden itself.** `waitFor('#osd.visible', v => v === false)` waits for exactly that state.

`waitFocusInside` is outside it: it matches the focused node's own path.

## A screen whose images did not load

Every `screen "<name>" loads` test in `screens.spec.js` asks the app whether the screen's images finished loading (`settleImages()` in [`lib/images.js`](../../tests/rta/lib/images.js)) and writes one line per screen to the run's `images.jsonl`. For now it only warns: the test passes either way, and the end of the run prints a line for each kind of miss, on a passing run too:

```text
[rta] 1 of 24 screen(s) did not settle their images in time: movies. The run's images.jsonl names what stayed pending.
[rta] 1 of 24 screen(s) counted no image: settings. One that shows images is a blind spot of the image check.
```

- **Did not settle:** read that screen's line in `images.jsonl`. Its `pending` list names each image still loading (`id`, `subtype`, `status`, `uriPath`), so you can tell a slow server image from one that never loads.
- **Counted no image:** right for a screen with no images. For a screen that shows some, the check cannot see them: fix the walk in [`imageReadiness.bs`](../../source/utils/imageReadiness.bs), or skip that node there with a reason.

The nightly seals `images.jsonl` with the rest of the record, since it holds image paths; read it with `npm run rta:unseal`. A miss does not fail the test yet.

## Find a run's record

Each kind of run writes its own record directory, and its summary lines carry the tag of that directory ([why](../architecture/device-runs.md#one-record-directory-per-run-kind)):

| Run | Records to | Summary tag |
| --- | --- | --- |
| `npm run test:rta` (and `:tdd`, `:fast`, `:capture`) | `out/rta/` | `[rta]` |
| `npm run screenshots:capture` | `out/screenshots/` | `[screenshots]` |
| `npm run demo` | `out/demo/` | `[demo]` |
| `npm run test:unit`, `test:integration`, `test:all` (Rooibos) | `out/device/` | `[device]` |
| `npm run measure` | `out/measure/` | `[measure]` |

Three files per kind; pick by the question. Each path is under your device state folder, `$XDG_STATE_HOME/jellyrock/device-runs/` (`~/.local/state/jellyrock/device-runs/` when the variable is unset), which every checkout shares ([why](../architecture/device-runs.md#where-run-history-lives)):

| File | Where | Lifetime | Read it for |
| --- | --- | --- | --- |
| `run-meta.json` | `<kind>/runs/<device key>/` | This run, overwritten | One run whole: lock, time window, folded failures |
| `failures.jsonl` | `<kind>/runs/<device key>/` | This run, emptied at start | Failures as they land, mid-run |
| `runs.jsonl` | `<kind>/` | Never reset | Comparing across runs: the flake baseline reads this. Each line carries the lock state (`locked`, `mode`, `degraded`, and `lockReason` when it ran without the lock) |

What each ledger line holds is in [What each ledger line records](../architecture/device-runs.md#what-each-ledger-line-records).

## Take a flake baseline

Run `npm run flake-baseline`: bare to see what the ledger holds, then with a series named:

```console
$ npm run flake-baseline
~/.local/state/jellyrock/device-runs/rta/runs.jsonl — 10 line(s)

  variant     test:rta ×8   test:rta:fast ×2
  device      (unrecorded) ×4   ac4701ca4a5d8a0b ×4   1f9118827848036c ×2
  commit      27279e75 ×3   f45eebd7 ×2   ad1908cb ×2   …
  outcome     (unrecorded) ×6   crashed ×2   passed ×1   failed ×1
  tree        dirty ×9   clean ×1
  scope       full suite ×9   -t moviesLibraryGenres ×1
  hour        inside one hour ×10

$ npm run flake-baseline -- --commit HEAD --device ac4701ca4a5d8a0b
  samples     6   (6 passed, 0 failed)
  excluded    4   1 dirty tree · 1 other device · 1 scoped run (-t moviesLibraryGenres) · 1 not a sample (1 crashed)

  flake rate  0/6 = 0.0%   95% upper bound 39.3%
  ⚠ 4 of 6 samples crossed the top of the hour.
  The demo server resets then, so those ran against a fixture that changed underneath
  them. NOT excluded — whether it matters is the proportion, …
  A clean series BOUNDS the rate, it does not measure 0% — …
```

`--run run-roku-tests` reads the Rooibos ledger; `--variant a,b` overrides the variants. Which runs count as samples, and why: [How a flake baseline chooses](../architecture/device-runs.md#how-a-flake-baseline-chooses-and-why).

Taking a series:

- **Run one `test:rta`, then `test:rta:fast` for the rest,** so the series tests one binary. The tool includes both variants for the RTA ledger by default. Compare durations within one variant: `:fast` skips the deploy.
- **Commit first.** A dirty tree is excluded: the baseline does not yet match a run's `tree` to a commit.
- **Don't `git pull` during a series.** `commit` is stamped per run, so a pull splits one series into two, silently.
- **Check `npm run device:status` between runs.** A failed registry restore is not in the run record: `rta-run` folds the record before it restores. A restore that doesn't converge spoils every later run, and those are the ones that look normal in the ledger.
- **Budget the device time first.** `durationMs` in the ledger's `runs.jsonl` says how long each past run took. Multiply it by the runs you plan before you take the device.
- **To judge a change, alternate it with the build before it,** one run of each per round, and swap which goes first each round. A pass rate from an earlier series was set on other code, and maybe on another Roku OS version, so it is no bar for today's build.
- **Take each verdict from `outcome` in the ledger, never from the printed summary.** A search for `passed (25)` also matches `24 passed (25)`. In a script, a pipe or an `echo` after the run replaces the run's exit code with its own. `jq -c 'select(.commit == "<short sha>") | {startedAt, outcome}' ~/.local/state/jellyrock/device-runs/rta/runs.jsonl` lists one commit's verdicts.
- **Stop at the first failure and read its console,** before you spend device time on more runs. A plain `for` loop starts the next run after a failed one, so end its body with `|| break`. Killing the loop's shell leaves the current run going: stop that run itself.

### Read a spec's history

A local `test:rta` run ends by printing each spec's clean-run history. A spec shows in full when it failed at this commit or split. There are two parts:

- **This commit:** how many clean full-file runs of the spec passed at the commit you are on, with the 95% upper bound on its failure rate. A run with a flag such as `-t` does not run the whole file, so it stays out of this count.
- **Flaky:** the spec passed and failed at one commit, on one device, with the same runner arguments. The code and the selection were the same, so they did not decide the result. A `-t` run counts here, since the same filter ran the same tests. The newest such commit is named with its arguments.

The failed tests are named from the failure records. There is no rate across commits: this repo squash-merges, so no set of commits is known to hold the same code, and a rate across commits would count a branch's broken code as flakiness. A spec with no failure folds into one line.

Ask for one spec with `npm run flake-baseline -- --spec <file> --device <key>`; it prints in full even with no failure. The history reads the one ledger every checkout shares, read-only, so a removed worktree's runs stay in it. It counts runs on the one device, on a clean tree.

### Where a baseline runs

| Device | Reached through | Can you deploy to it? |
| --- | --- | --- |
| Your device | `ROKU_IP` and `ROKU_PASSWORD` in your `.env` | Yes |
| The CI device | The org secrets `ROKU_DEVICE_IP` and `ROKU_DEVICE_PASSWORD` | No |

**Take the series on your device, and cross-check on the CI device** by dispatching [`rta-functional-tests.yml`](../../.github/workflows/rta-functional-tests.yml). The public report gives the verdict and phase times. An authorized operator reads the private ledger on the runner when a comparison needs more detail.

- **You can't deploy to the CI device.** Its password is an org secret, so the deploy fails with `401 Unauthorized`, after the lock is taken.
- **Holding its lock blocks CI.** CI's device jobs only read the lock and fail rather than wait, so a long series would fail every PR's device check meanwhile. Running the series inside CI has the same problem: the one self-hosted runner takes one job at a time.

Six to eight runs on your device and about three dispatches answer whether the device matters at all; the CI arm is not a second baseline. `npm run device:status` prints the ledger key of the device you can reach, and bare `npm run flake-baseline` lists every key with runs, including the CI device's.

**One red in three CI runs is not a signal.** With one red among 11 runs (8 and 3), it lands in the group of 3 about 27% of the time by chance:

| CI-device result | Read it as |
| --- | --- |
| 0/3 | Agreement: stop |
| 1/3 | Not separable: extend that arm to 6 first |
| 2+/3 | A real difference: chase it |

## Known failures

`tests/rta/known-failures.json` lists failures that are tracked already. When a failure in a run matches an entry, the run summary prints `known:` and the issue under it, so you read that before you debug it. A match only prints. It never changes the outcome, skips a retry or turns a failure green.

An entry names where the failure is tracked and which failure it is:

```json
{ "ref": "#<number>", "match": { "file": "tests/rta/specs/<spec>.spec.js", "test": "<test name>" } }
```

- **`ref`** is `#<number>`, the GitHub issue that tracks the failure. The reason and history live there, never in the file.
- **`match`** gives any of `file`, `test`, `kind` and `label`. A failure matches when every field the entry gives equals the failure's. There are no patterns: a label with a per-server id needs a stable name instead. Copy each value from the failure's record in the failures file the run summary names after the arrow (every run's records also stay in `rta/runs.jsonl` in your device state folder), not from the spec source: the summary line never shows `file`, and Vitest records a test inside a `describe` block as `<group> > <test>`.
- **At least one of `file`, `test` or `label`** is required. `kind` alone would mark every timeout of that kind as known.
- **An entry matches any recorded failure:** a wait timeout (with device state), a failed server request, a plain `expect` failure (`test-failed`), a failed suite hook or a spec file that failed to load (`suite-failed`). Every failed test leaves one record.

Whoever investigates a recurring failure and files or finds its issue adds the entry, and removes it when the issue closes. `npm run lint:known-failures` fails an entry that is malformed or whose `file` is not a spec path that exists. Issue refs are not checked offline, so a stale one shows only through the URL the summary prints.

## The device console of a run

Every RTA run copies the device's debug console (port 8085) to `console.log` in the run's record folder, `rta/runs/<device key>/` in your device state folder, from before the deploy until the process exits. A failed run prints the path. The next run on the same device overwrites that file, but a failed run also keeps its console as `console-failed-<time>.log` beside it (the time is UTC), and the newest five survive. The failed run prints the path of the kept copy. On connect the console replays the previous app's last output, so the capture waits for that replay to end and writes `[rta] console capture: this run starts` before the run deploys or relaunches. A run that fails reads its console and prints each BrightScript runtime error after the first launch past that line as `[rta] app crash: …`, also kept as an `app-crash` failure record. A crash left by the previous run is not counted, even when its launch line was replayed too. A run that stops before its suite because the app crashed at launch is recorded `failed`, not `crashed`. If the connection drops, the capture marks the gap and tries to reconnect. The playback-start spec checks the `AppWaitHost` diagnostic after Back and reports a capture failure if it cannot verify the line came from that launch.

The app logs its playback reports only at debug level, so a console at info level shows none. Count them in the Jellyfin server's log instead: `grep -a "started playback\|stopped playback"` for each start and stop, and `consumer count is now` for each release of a Live TV stream.

Read the file, and never open port 8085 yourself while a run is going. The device serves one reader at a time, so the run's `console.log` would hold only `Console connection is already in use.` and none of the app's output.

The console shows what arrived, not what is missing. Compare it with a passing run's console before you name a cause.

When every case after some point fails with `Failed to connect to Roku`, look for a `Compiling 'JellyRock'` line between the run's own launches. One you cannot match to the run is an install from somewhere else, and it replaced the app under test. Run `npm run rta:restore`, then run the suite again before you blame the code.

The file holds auth tokens the app printed. It lives in your private device state folder. Never paste it into an issue, a PR or any public place; cut out the lines you need and check them first.

## One run across several servers

`npm run test:rta:servers -- --help` (or `npm run test:rta:servers -- -h`) prints wrapper usage without checking the server configuration, building, or deploying.

`npm run test:rta -- --help` prints the wrapper's usage and Vitest's options without taking the device, building or deploying.

`npm run test:rta:servers -- <vitest filter>` runs `scripts/rta-run.js` for each URL in `JELLYFIN_VERSION_SERVERS`, signed in with `JELLYFIN_VERSION_SERVERS_USER` and `_PASS` (see `.env.example`). The first run builds and deploys, and the rest reuse that build. Except for a standalone help flag, everything after `--` goes to Vitest. If the [device lock](#when-the-device-is-locked) refuses a run, it waits 30 seconds and tries again, up to 20 times. Any other failure is recorded and the next server runs. It ends with one table: server number, Jellyfin version, Vitest's `Tests` line and the console file, and exits 1 if any server failed. Each server's console goes to `.device-runs/rta/servers/`, which keeps the newest 12. A spec that expects demo-server content fails on a server without it; that is a finding about the spec, not the script.

## Test hooks in RTA builds

RTA builds add fields on `m.global` under `#if ENABLE_RTA` in `setGlobalNodes()`, absent from dev and prod builds. A spec sets one with `arrange(field, value, { from: 'global' })` from [`lib/arrange.js`](../../tests/rta/lib/arrange.js). Each lives in app memory, so the next relaunch clears it, and `startFrom()` restarts the app when a hook differs from its last cold start, unless `LIVE_HOOKS` in `launch.js` lists it (`rtaFailRequests`, `rtaFailVideoLoads`, `rtaGridPageSize`, `rtaSkeletonHoldMs`): it writes those back instead. Set them after the start, before navigating.

### Driving intermediate load stages (`rtaSkeletonHoldMs`)

The Genres view's skeleton stage (structure drawn, samples pending) lasts only a few hundred milliseconds against the demo server. `rtaSkeletonHoldMs` makes `LoadItemsTask2` hold it open, like a slow server:

```js
await arrange('rtaSkeletonHoldMs', 5000, { from: 'global' });
await libraryGrid.open('movies', moviesId); // presses OK, does not wait for loaded
```

`specs/genre-skeleton.spec.js` uses it. `libraryGrid.open()` returns once the key is sent, so the spec can watch the skeleton stage; a spec that needs the loaded grid uses `libraryGrid.arrive()` or waits for `settled(libraryGrid)`.

### Paging a grid on a small library (`rtaGridPageSize`)

A grid page is 100 items, larger than the demo server's libraries, so paging never happens there. Above 0, `rtaGridPageSize` is `LoadItemsTask2`'s page size; the task reads it when created, so set it before opening the grid:

```js
await arrange('rtaGridPageSize', 4, { from: 'global' });
```

`specs/fail-requests.spec.js` uses it to fail a later page.

### Asking "Are you still watching?" now (`rtaForceStillWatching`)

The prompt normally needs an hour or more of unattended playback. While `rtaForceStillWatching` is `true`, `PlayerHostView` asks at every automatic advance:

```js
await arrange('rtaForceStillWatching', true, { from: 'global' });
```

`specs/still-watching.spec.js` uses it; when to ask is unit-tested in `tests/source/unit/utils/stillWatching.spec.bs`.

### Starting the music screensaver soon (`rtaScreensaverSeconds`)

The music player shows its screensaver when no key was pressed for as long as the Roku waits before its own: whole minutes, or never when the Roku's is off. Above 0, `rtaScreensaverSeconds` is what `LoadScreenSaverTimeoutTask` answers in place of that setting. The player reads it once, as it opens, so set it first. The screensaver starts 2 seconds before the time is up:

```js
await arrange('rtaScreensaverSeconds', 10, { from: 'global' });
```

`specs/music-player.spec.js` uses it.

### Making a video fail (`rtaFailVideoLoads`)

`rtaFailRequests` reaches the app's own requests, never the stream, which the Roku fetches itself. `rtaFailVideoLoads` is how many of the next video loads go to an address the server has nothing at. `LoadVideoContentTask` counts it down, so a second try plays:

```js
await arrange('rtaFailVideoLoads', 1, { from: 'global' });
await videoPlayer.cast(id);
```

Wait for it to reach 0 before you trust a video that plays. [`specs/player-messages.spec.js`](../../tests/rta/specs/player-messages.spec.js) is the reference.

### Dropping the session socket (`rtaCloseSessionSocket`)

Each new number above 0 makes `RemoteControlTask` drop its session socket once, with no close frame, as a lost connection does. The app then reconnects by itself. The server ends a session that has no socket, so a Roku in a SyncPlay group is answered `NotInGroup` and joins the group again:

```js
await arrange('rtaCloseSessionSocket', (Date.now() % 1_000_000_000) + 1, { from: 'global' });
```

It does nothing on an HTTPS server, where the long poll stands in for the socket. [`specs/syncplay-membership.spec.js`](../../tests/rta/specs/syncplay-membership.spec.js) is the reference.

## Making requests fail or slow (`rtaFailRequests`)

A screen's failure path can't be reached against a healthy server, nor its slow path against a fast one. RTA builds let a spec fail or slow chosen requests, through [`lib/failRequests.js`](../../tests/rta/lib/failRequests.js):

```js
await failRequests([{ prefix: 'itemQuery_usersItems', kind: 'timeout', times: 1 }]);
await libraryGrid.open('movies', moviesId);
```

- **`prefix`** matches the start of the request ID the app passes to `fetchRes` or `fetchAsync` (`itemQuery_usersItems`, `itemMetaData`, `genreItems_<id>`, …). Find it at the call site.
- **`kind: 'timeout'`** answers the way `roku-requests` does when it gives up; **`kind: 'http'`** needs a `status` of 400 or more.
- **`kind: 'slow'`** needs `ms`: the request is sent and its real answer held until `ms` after sending, with its pool slot busy all the while. `{ …, kind: 'slow', ms: 20000, times: 1, after: 1 }` slows a grid's page 2. `m.global.rtaHeldRequests` counts answers held now; wait for it with `heldRequests(count)` from [`lib/failRequests.js`](../../tests/rta/lib/failRequests.js) to act once a request is on a slot, and to see the slot freed when its screen closes. [`specs/playback-start.spec.js`](../../tests/rta/specs/playback-start.spec.js) is the reference.
- **`kind: 'empty'`** answers with `ok = true` and nothing in it: `[]` for a list request, an empty query result for any other. It reaches a screen's "nothing here" path, which the demo server's full libraries never show. `playback-start.spec.js`'s empty library Play is the reference.
- **`times`** is how many matching requests the rule applies to (all when omitted). `times: 1` proves recovery: the first load fails and the next reaches the server.
- **`after`** is how many matching requests pass first, for an ID that repeats faster than a spec can act: a grid's page 2 follows page 1 within a fraction of a second under the same ID, so `{ …, times: 1, after: 1 }` fails page 2 alone.
- **A rule the app can't honor exactly is dropped,** so a typo fails your assertions, not another request.

The API coordinator answers a failed request itself and never sends it; a slowed one it sends and holds ([`api.md`](../architecture/api.md#a-request-a-test-makes-fail-or-slow-rta-builds-only)). Pooled requests are covered, and so are the `SideEffectTask` writes that carry a request id (the SyncPlay actions, as `syncPlay<Action>`, for example `syncPlaySeek`). A side effect has no answer to read, so any failing kind drops it unsent, and `slow` sends it late. The start-up sync sign-in calls are not covered. [`specs/fail-requests.spec.js`](../../tests/rta/specs/fail-requests.spec.js) is the reference. When the failure you want is a request failing, use this rather than a new `DebugFlags` flag.

## Drop the socket or break a stream from the server

To drop only the Roku's own socket, in a spec, use [`rtaCloseSessionSocket`](#dropping-the-session-socket-rtaclosesessionsocket). To see what the app does when the server itself fails, act on the test server's container. Do it only on a server that is yours to stop, and check that no other run is using it. These are steps for a probe, not for a spec that CI runs.

- **Restart the server to drop the socket:** `docker stop <container>`, then `docker start <container>`. The app marks the push channel unavailable 21 to 29 s after the stop (Jellyfin 12.4, measured 2026-11-16).
- **Freeze the server to drop the socket while it stays up:** `docker pause <container>`, wait 90 s, then `docker unpause <container>`. The socket closed 44 s after the freeze ended (Jellyfin 12.4, measured 2026-11-17). A freeze of 40 s is too short to rely on: it dropped the socket in one run and lost nothing in another.
- **Kill the transcode to raise a real stream error:** while the Roku plays a transcode, end the encoder and delete its files each second for about 20 s. Roku raised error `-5` 54 s after the video stalled (measured 2026-11-16). Jellyfin's own image has no `pkill`, so use `pidof`, with the transcode folder of your server:

```sh
docker exec <container> sh -c 'kill -9 $(pidof ffmpeg); rm -f /cache/transcodes/*'
```

## A SyncPlay member that is jellyfin-web

`syncplay-web-member` puts a real second player in the group: jellyfin-web, as the server under test serves it, in a headless Chrome on the machine that runs the suite. [`webMember.js`](../../tests/rta/lib/webMember.js) starts Chrome on a profile of its own, signs in through the page's form, and presses the page's own controls. It removes the profile when the spec ends, since the profile holds that session's token.

- **It needs Chrome or Chromium on the machine that runs the suite.** `findChrome()` takes the first of `google-chrome`, `google-chrome-stable`, `chromium` and `chromium-browser` on `PATH`. Set `RTA_CHROME` to the file to use another one. A set `RTA_CHROME` that names no executable file fails the spec.
- **With no Chrome, its cases skip** with the reason "this machine has no Chrome to run a jellyfin-web member in", which a filtered run prints. CI's device runner is such a machine until it gets a Chrome, so there only a local run covers a real jellyfin-web member.
- **It signs in as the suite's own user** under its own device id, so it shares no session with the Roku or with another spec's member.
- **It reads the web player's item from a direct-play stream's address.** A film the browser has to transcode has no item id there, so use films a browser plays directly.
- **It depends on the page jellyfin-web serves.** The names it presses are the sign-in fields, the SyncPlay button in the header and its **New group** row, a film page's Play button, and the player's pause button, position slider and next button. When a Jellyfin release renames one, the wait for it times out and names what it waited for.

## Write a spec with screens and verbs

A spec imports screens (`tests/rta/lib/screens/`), the verbs in `tests/rta/lib/verbs.js`, `expect` and the setup modules. It never imports the transport, `steps.js` or `nav.js`.

| Verb | What it does |
|---|---|
| `press(key, { causes })` | Sends the key, waits for the condition, and re-sends each key the app counted as dropped. Refuses a condition that already holds. `times: n` sends a burst of one key and confirms the end state once, and each counted drop in it is re-sent. `while: condition` checks an invariant on every tick of the wait. Refuses an option it does not take. |
| `press(key, { keeps })` | Sends a key whose correct effect is that nothing changes, then checks the condition on every tick across a window and fails the moment it breaks. Refuses a condition that does not hold before the press. Takes exactly one of `causes` and `keeps`. `for: ms` sets the window; it defaults to `STEPPED_DROP_WAIT_MS` in `steps.js`. It combines with `times`, `interval` and `label`, never with `while` or `timeout`. |
| `see(condition)` | Waits for the condition. The one wait a spec calls. `for: ms` checks the condition on every tick across the window and fails the moment it breaks (a non-event). `while: condition` checks an invariant on every tick while it waits. |
| `read({ name: keyPath })` | Reads several fields in one round trip and returns them by name. |
| `type(text, { into, shows })` | Waits for the field's focus, reads the field, sends the text once, and confirms the field shows the text it held before plus the typed text. A fresh field and a letter added to a query already typed are the same case. |
| `settled(screen)` | Waits for the screen's own readiness signal (content, not images). |

A condition is a value: `focusIn('#itemGrid')`, `homeContent()`, `fieldIs('#videoTitle.text', nonEmpty)`, `focusOn('VideoPlayerView')`, `focusId('settingsIcon')`, `focusText('Play', { within: 'jrDialog' })`, `mediaPlaying()`, `nothingPlaying()` or `toast(message)`. `mediaPlaying()` and `nothingPlaying()` read the OS media player over ECP, and a read that did not complete meets neither. `within` also requires focus to be inside that container. `fieldIs` and `read` take `from: 'active'` (the default), `'scene'` or `'global'`. `press` re-sends each key the app counted as dropped on purpose (`dropKey()` in `JRScene`, counted in RTA builds), because a counted key was never accepted and a slow screen is never counted.

Use `keeps` for a key that should leave things as they are, such as a Right at the last chip or OK on the tab already selected. Reading straight after the send passes before the key has landed, so the window is what makes the check mean something. Its limit: a dropped key looks the same as an ignored one, so where a later step proves the key arrived, prefer that step.

Use `fieldFrom(keyPath, predicate, reader)` when a condition needs a specialized reader, such as the player for an item id or Jellyfin's session endpoint. The reader takes the relative `keyPath`. `jellyrock-rta/wait-justified` judges both `fieldIs` and `fieldFrom` where the condition is built.

Pass pinned registry settings as `userSettings` to `home.arrive()`, which writes them in the Home seed and makes them part of the start's key. A setting in `LIVE_SETTINGS` goes in `live`, and `home.arrive()` refuses it in `userSettings`. `arrive` reuses the running app when it can, and `fresh` names why a caller needs a cold start. An `arrange()` on `m.global` makes the next start restart unless that write is a test hook or a live setting. Use `arrange(keyPath, value, { from })` from [`lib/arrange.js`](../../tests/rta/lib/arrange.js) for in-memory state the remote cannot reach. It never moves focus. To ask the scene to open a route, which no remote key reaches, use `requestRoute(path)` from the same module. For a synthetic overlay, run assertions inside `withSyntheticOverlayDialog({ title, message }, body)` and check the positive control after the helper removes the fixture.

A measurement spec mounts its bench node with `mountTaskLedgerBench({ id })` from [`lib/bench.js`](../../tests/rta/lib/bench.js) in `beforeAll`, runs its functions with the handle's `call(funcName, { params, timeout })`, reads what they return with `benchField()`, and removes it with `remove()` in `afterAll`. A bench spec reads the app process's memory with `appMemoryMb()` from the same module (ECP `query/chanperf`). The leak gate reads the app's node census with `nodeCensus()` from [`lib/census.js`](../../tests/rta/lib/census.js), which returns both `getRootsCount` and `getAllCount`.

Open a place the way a viewer reaches it from outside the app with `deepLink(contentId, { causes })` from [`lib/launch.js`](../../tests/rta/lib/launch.js), which sends the runtime deep link (ECP `/input`) once and waits for `causes`. It refuses an effect that already holds, as `press` does, and never re-sends.

Its sibling `launchLink(params, { causes })` sends the ECP `/launch` that the running app may take over or restart on, so `causes` must be an effect both paths produce, and it also never re-sends.

The five verbs drive the device. Fixture helpers and named conditions are not new verbs.

A screen object holds how to arrive at a screen, where its readiness is read, and its regions as conditions. [`focus.spec.js`](../../tests/rta/specs/focus.spec.js) is the reference spec, and [`audio-seek.spec.js`](../../tests/rta/specs/audio-seek.spec.js) the reference for a player. [`playback-start.spec.js`](../../tests/rta/specs/playback-start.spec.js) is the reference for a playback start (the app's wait, held requests, `for` and `while`). [`search-navigation.spec.js`](../../tests/rta/specs/search-navigation.spec.js) is the reference for typing (`search.typeQuery`) and [`slow-search.spec.js`](../../tests/rta/specs/slow-search.spec.js) for `deepLink`. The standard is [ADR 0069](../adr/0069-rta-verbs-and-screen-objects.md).

`npm run lint:js` fails a spec that imports the transport (`roku-test-automation`, or `ecp`, `odc`, `device`, `utils` or `relaunch` from `lib/driver.js`), `lib/registry.js`, `steps.js` or `nav.js`, through `no-restricted-imports` in `eslint.config.js`. An exception is an `eslint-disable-next-line no-restricted-imports -- <why>` on the import line, with the reason the screen objects cannot serve.

## Prove a new case

A case that passes may be checking nothing. Before you call a new or changed case done, see it fail for its own reason, and see it pass on both kinds of Roku.

1. **Break the one rule the case covers, and only that one.** With several rules broken at once, the first case can fail and leave a state that fails the next ones, so a case that checks nothing looks proven.
2. **Break it with code that still builds.** Change a value or add a condition to an existing line. Taking out a function's only call fails the build's dead-code check, and an `and false` fails its unreachable-code check. The run then ends with `npm run build failed: refusing to deploy a stale build/`, and no case ran.
3. **Read the case's own failure line in the log,** never the exit code alone: a refused build and a failed case both exit non-zero.
4. **Keep each timeout under any limit of the server's that would rescue the case.** Jellyfin 12.1 and later stops waiting for a SyncPlay member after 30 seconds, so a case that allows 45 passes with its rule broken.
5. **Compare each case's time on a fast Roku and on a low-end one,** which you run it on anyway ([Run tests for the areas you changed](#run-tests-for-the-areas-you-changed)). A case several times slower on one of them may be passing on a timeout. In `syncplay-wait`, the first case took 39 s on a low-end Stick, where only the server's limit started the group, and 9 s on a Stick 4K (measured 2026-12-30).

## Probe the device

To answer a question about the device now (what a field reads after a key, how a value moves over a second), write a probe, not a throwaway spec. Copy [`example.probe.js`](../../tests/rta/probes/example.probe.js) to `tests/rta/probes/<name>.probe.js`, edit it, and run:

```sh
npm run rta:probe -- <name>        # build, deploy, run
npm run rta:probe:fast -- <name>   # skip the build and deploy
```

A probe runs through the same runner as a spec: it takes the device lock, restores the registry and reads through the same setup, so a read uses the base a spec's would. Write it with screens and verbs, as a spec is written. `tests/rta/probes/` is gitignored except the example, ESLint skips it, and the run ledger records the run as `rta:probe`, which a flake baseline never counts. When the question becomes a check worth keeping, move it to `tests/rta/specs/` as a spec.

To make a playing video reload in place, call the player's own function: ``odc.callFunc({ keyPath: `#${itemId}`, funcName: 'reloadAtCurrentPosition', funcParams: [] })``. It runs the same `reloadInPlace()` as the restart that re-encodes the video, so you need no film that overflows the buffer.

To make a video transcode, seed a 1 Mbps cap before it plays: pass `userSettings: { playbackBitrateMaxLimited: 'true', playbackBitrateLimit: '1' }` to `home.arrive()`. Play the item `selectBitrateCapMovie()` picks, because a file under the cap still plays directly. Then read `isTranscoded` on the player before you trust the run: a transcode you only asked for may not have happened.

When the answer needs prints inside the app's own code, add them on top of a commit and save them as a patch outside the repository (`git diff > <file>`), so you can apply them again. After the run, take them out with `git checkout -- components source`, which drops every uncommitted change in those folders, and check that `git status` is clean before you commit anything.

A probe that casts the same film on every run starts where the last run stopped, and a long one then meets the film's end. Call `markUnplayed()` from [`lib/jellyfin.js`](../../tests/rta/lib/jellyfin.js) first: it clears the saved place.

When a probe needs a clip your test server lacks, add it to a scratch copy of the server's files and run that copy as a second server, so nothing in the original changes. Name the clip anything but `sample`: Jellyfin skips a file called `sample.mkv` or `<name>.sample.mkv`, and everything in a folder called `sample`.

## Adding a screen

Add one entry to [`tests/rta/screens.js`](../../tests/rta/screens.js):

```js
{ name: 'myScreen', state: 'home', nav: navMyScreen, capture: { eligible: true } }
```

- **`state`:** the state to seed and land on: `'home'`, or a signed-out one from `SIGN_IN_SEEDS` in [`lib/seed.js`](../../tests/rta/lib/seed.js). A new signed-out state is one entry there, which the specs and the screenshots both read.
- **`nav`:** an async `(ctx) => {}` in [`lib/nav.js`](../../tests/rta/lib/nav.js) (`lib/nav-sign-in.js` for a signed-out screen, `lib/nav-search.js` for a question or message of Search) that presses keys and waits for the screen's loaded signal. The waits are the assertion.
- **`assert`:** optional, for a screen with no `nav` or extra checks.
- **`view`:** optional `{ collectionType, landing }` for a screen that depends on a library view. The tab a library opens on is kept in the registry (`display.<libraryId>.defaultTab`) and can come from the server's web client pick, so seed it rather than inherit one. Seed a tab id from `source/GridView/libraryTab.bs` (`movies`, `shows`, `albums`), never a name saved before those ids: the grid would not find it among its tabs. A tab's layout is its own key; pass `{ layout: 'presentation' }` to `seedLibraryLanding` for the movie presentation panel. A `view` can also carry `columns` (items per row, 3 to 11) and `titles` (true or false), which seed the grid size for the landing tab and the app-wide titles setting. The `vw(name, nav, collectionType, landing, { columns, titles })` helper builds these entries, and `seedLibraryLanding` finds the library by `collectionType` at runtime, never by a fixed ID. `seedHome` clears every `display.*` key first, with every saved setting. The functional test writes the `view` live at a shared start, through `liveLanding` and `startFrom()`'s `live` ([ADR 0071](../adr/0071-rta-settings-applied-live.md)), so screens that differ only in their view need no restart, and `library-tabs` and `header-strip` write their landing the same way; the store capture still seeds it.
- **`capture`:** screenshot settings. `eligible` captures it, `store: true` also puts it in the store set (below), `backdrop` puts a film frame behind the OSD (`true` for the hero at its seek position, `{ film, seconds }`, or `{ need, seconds }` for the film with the most of what `need` names, as `filmWith()` picks it, or `{ find }` for a function that takes the session and answers `{ id, seconds }`), `spinner: true` is for a screen whose picture is of the loading spinner, which any other picture is taken again for, and `scope: 'shared'` captures a screen with no text once for every locale. A capture-eligible screen also needs `group` (an id from `GROUPS`) and `caption` (its gallery label and alt text, readable on its own). The registry test fails without them, and a screen's position in its group is its position in `SCREENS`.
- **`setup` and `teardown`:** optional async `(ctx) => {}` for server state the screen draws. Both consumers run them through `withScreenState()`: `setup` after the `requires` check and before seeding, and `teardown` after the rest of the screen even when it fails, so a failed nav still puts the state back. When the restore fails too, the report keeps the error from the nav. The screenshot run does both on each attempt. Five pairs are in use, each spread into its entries: `FAVORITES_FIXTURE` makes the demo user's favorites exactly a fixed set, `HOME_BACKDROP_FIXTURE` makes them one film, which the app then draws behind the **Movies** tile on Home, and `RESUME_FIXTURE` gives the hero movie a resume point, marked not watched, for `movieDetails`. Each puts back what it found. A killed run leaves the change until the demo's hourly reset. The show, season and episode pages have a `setup` alone, `markFirstEpisodeWatched`, which writes only to the account made for the screen (`viewer`, below) and so needs no `teardown`. `OWN_PLAYLIST_FIXTURE` gives the account made for `playlistDetails` a private playlist of its own, because only a playlist's owner or an administrator can delete it. Its `teardown` deletes that playlist, since deleting the account leaves the playlist's folder on the server's disk. `RECORDING_FIXTURE` records a series on now for `homeActiveRecordings` and `recordingPage`. Its `teardown` ends the recording and deletes it, with the show the server filed it under when nothing else is in it. A spec that records uses the same `newRecording()` in [`live-tv.js`](../../tests/rta/lib/live-tv.js). A spec that needs a whole watch history or a Home arrangement makes an account of its own with `newViewer()` in [`viewer.js`](../../tests/rta/lib/viewer.js) instead, which takes an administrator and is skipped without one.
- **`viewer`:** optional rights, fields of Jellyfin's user policy, such as `{ EnableContentDeletion: true }`. The screen is drawn as an account made for it, which sees what the consumer's own account sees plus those rights, though its Home also lists libraries that account hides. The account is switched off after the screen and replaced by the next one, not deleted at once, because Jellyfin gives a deleted newest account's watch history to the next account ([jellyfin/jellyfin#18698](https://github.com/jellyfin/jellyfin/issues/18698)). Use it in place of `setup` when the screen needs a right or a state that must not be left on a shared account. A spec that deletes media makes its own account with that right through `newViewer()`, deletes as that account, and checks that the item is gone. The tests' administrator may lack the right, and Jellyfin then answers its delete with a 401. Never give a shared account the right instead: every other test would then see a **Delete** button on every item. Making the account needs an administrator, so the screen skips without one. With `viewerOptional: true` beside it, the screen is drawn as the consumer's own account there instead, as every screen that shows the Delete button (`DELETE_RIGHT`) is on the demo server. Home, Search and Settings show the account's name, so a screen that draws them shows the made name in the suite, and the screenshot run draws the screenshot account's name over it.
- **`asAdmin`:** `true` for a screen only an administrator can open, where no right in `viewer` opens it, such as the question before a subtitle is deleted. It is drawn as the tests' own administrator, and `ctx.shownTo` holds the consumer's own session: choose what the screen shows through that one, so a screenshot never shows media kept from the screenshot account. The nav stops before anything that changes the server.
- **`requires`:** optional `{ probe, reason }`, or a list of them, for a screen that needs something the server may not have. `probe` is a `(ctx) => boolean`, sync or async; when it answers false, the screen skips with that reason, in the suite and the screenshot run alike, through the one `firstUnmetRequirement(screen, ctx)`. Gates run in order and stop at the first that fails, so a cheap check can guard an expensive one. A probe throws on a failed request rather than answering false, so an auth error can't pass as "not available".

  | Gate | Kind of gap | Skips when |
  | --- | --- | --- |
  | `view` library (every `vw(...)` screen) | The configured content is missing | The server has no library of that `collectionType` |
  | `MAY_MAKE_VIEWER` (every screen with a `viewer`, unless `viewerOptional`) | User capability | The tests' user is not an administrator |
  | `HAS_ADMIN` (every `asAdmin` screen) | User capability | The tests' user is not an administrator |
  | `SUBTITLES_OFFERED` (`subtitlePanel`, `subtitleLanguages`, `subtitleDeleteQuestion`) | User or server capability | The user can't search subtitles, or no provider plugin is installed |
  | `SUBTITLE_RESULTS` (`subtitlePanel`, `subtitleLanguages`, `subtitleDeleteQuestion`) | The configured content is missing | No movie has both subtitle files and built-in subtitle tracks, or the provider finds nothing for it |
  | `HERO_PRESENT` (`osd`, `trickplay`, `movieSimilar`) | The configured content is missing | `RTA_HERO_MOVIE` names a film this server doesn't have |
  | `collectionsIn()` (`moviesLibraryCollections`, `tvLibraryCollections`) | Server version, or the configured content is missing | The library holds no collection, or the server is older than 12.0 and can't say which library a collection is in |
  | `itemsIn()`, `PHOTOS_PRESENT`, `HOME_VIDEO_FOLDER_PRESENT`, `CHANNEL_PRESENT` (the other library and Live TV screens) | The configured content is missing | The library is empty, has no photo or no folder of videos, or Live TV has no channel |
  | `SERIES_ON_NOW` (`guideProgramDetails`, `channelPage`, `programPage`, `homeOnNow`) | The configured content is missing | No channel has a series with a description on now |
  | `SERIES_TO_WATCH` (`livePlayer`, `liveChangeChannel`, `liveBehind`) | The configured content is missing | No channel that keeps playing has a series with a description on now |
  | `CHANNELS_TO_CHANGE` (`liveChangeChannel`) | The configured content is missing | The server has no two channels that keep playing |
  | `CHANNEL_THAT_STOPS` (`liveChannelStopped`) | The configured content is missing | No channel's address is the test server's `channel-that-stops` |
  | `SERIES_TO_RECORD` (`homeActiveRecordings`, `recordingPage`) | The configured content is missing, or in use | No such series is on, or another run on this server is recording it |
  | `MAY_RECORD` (`guideProgramDetails`) | User capability | The user may not manage recordings |
  | `CHANNELS_TO_FILTER` (`guideFavorites`) | The configured content is missing | The server has too few channels for the Favorites filter to hide one |
  | `VOICE_MATCH` (`guideVoiceSearch`), `PROGRAM_TO_FIND` (`searchPrograms`) | The configured content is missing | `RTA_PROGRAMS_QUERY` matches no channel or every channel now or soon, or no program in the guide |
  | `filmHas()`, `SIMILAR_TITLES`, `FILM_IN_COLLECTION` (the item details screens) | The configured content is missing | No movie has what the screen shows, such as chapters or a second version. The nav opens the movie with the most of it, through [`lib/detail-content.js`](../../tests/rta/lib/detail-content.js) |
  | `filmHas()` (`playerChapters`, `playerVersions`, `playerAudio`, `playerSubtitles`, `playbackInfo`) | The configured content is missing | No movie has what the player's list or report shows |
  | `ALBUM_TO_PLAY` (`nowPlaying`, `musicSeek`, `musicRepeat`, `musicScreensaver`) | The configured content is missing | No album has a picture and three songs. The nav plays the album [`lib/music.js`](../../tests/rta/lib/music.js) picks |
  | `SONG_WITH_LYRICS` (`songLyrics`) | The configured content is missing | No song has lyrics, or the server is older than 10.9 |
  | `PHOTO_ALBUM` (`photoAlbum`), `PHOTO_WITH_CAMERA` (`photoPage`, `photoViewer`) | The configured content is missing | No album has a photo, or no photo in an album names its camera |
  | `MUSIC_VIDEO_TO_OPEN` (`musicVideoDetails`), `HOME_VIDEO_TO_OPEN` (`homeVideoDetails`) | The configured content is missing | No music video names its artist and year, or no video in the first folder of home videos has a description |
  | `VERSION_POSITIONS` (`movieVersionMenu`), `FILM_IN_COLLECTION` (`movieCollections`) | Server version | The server is older than 12.0 |
  | `trickplayAvailable()` (`trickplay`) | Data the server derives | The server extracted no trickplay images for that film |

  Without a gate, missing content passes falsely or fails like an app bug. A film `findMovie` doesn't find returns `{ index: 0, id: '' }`, so the seek is skipped and the screen passes without being driven; trickplay extraction is off by default on Jellyfin, so the trickplay screen fails as if the scrubber were broken. A "Generate Trickplay Images" task finishing cleanly is not evidence that images exist.

The new screen becomes a functional test (the spec loops over `SCREENS`) and, if `capture.eligible`, a screenshot.

A screen no server can show yet has no entry: its feature's `screens` in the [feature catalog](feature-catalog/) says `owed` and what is missing.

A screen with a `view` skips itself, with a reason, when the server has no library of that `collectionType`. The skip comes from `firstUnmetRequirement()`, in the suite and the screenshot run alike: the demo server's libraries come and go, so a missing one says something about the fixture. That is why the spec is a plain `for` loop and not `it.each`, which passes no Vitest `TestContext` to skip with. A clean run's pass criterion is zero failures, and the number of skips follows the demo server's libraries, so it is not a baseline.

### Workload entries

Some entries are round trips that end where they started, not screens. They are in the registry because [`scripts/measure.js`](../../scripts/measure.js) resolves `--nav` from it:

- **Round trips that keep a view:** `homeReturn`, `homeReturnAfterDetails`, `searchReturn`.
- **Cell sweeps:** `cellSweepHome`, `cellSweepGrid`, `cellSweepExtras`, `cellSweepSearch`, `cellSweepFavorites`. Each opens a screen, moves a fixed distance, waits for its cell counters to stop, and leaves, which publishes them ([cell workloads](measuring-performance.md#cell-workloads-how-much-work-did-the-cells-do)).
- **Grid paging:** `gridScroll`, a timed scroll (Down every 150 ms for 20 s) that can outrun the loaded rows; leaving prints the grid's paging line ([`home-first-paint-performance.md`](home-first-paint-performance.md#grid-paging-did-the-user-wait-at-the-last-loaded-row)).

They have no `capture`, and they still run as functional tests, so a workload that can no longer reach its screen fails like any navigation regression. When writing one:

- **Fit the fixture; never refuse it.** They run against the small demo server too. A sweep that wants 12 steps and finds 4 rows takes 3 and says so.
- **Home needs one more gate.** `waitHome()` now waits for the first load to settle, and `navCellSweepHome` still waits on [`waitRowsSettled`](../../tests/rta/lib/steps.js) before reading the row shape it measures. That gate is not why Home's counts vary between launches: the variation happens during page load, before the first key press ([why](measuring-performance.md#the-totals-are-cumulative-on-home-most-of-them-are-not-the-sweeps)).
- **Add a `nav` rather than change one.** `measure` records the `nav`'s name, not its path, so changing its distances splits a series without saying so.

## Screenshots

### Store set vs website gallery (the `store` flag)

The Roku store takes 6 screenshots; the captured set is larger, and the rest feed the website's gallery.

- **`eligible`:** captured, published as `<locale>/<screen>.webp` and saved by `RTA_CAPTURE`.
- **`store`:** also one of the store 6. Only these go into `npm run screenshots:store`.

`screenshots.json` in the screenshots repository lists three: `screens` (the gallery), `storeScreens` and `groups` (the gallery's sections, each screen with its caption). Each lists only screens with an image in the `galleryLocale` folder, so the website never asks for a missing file; the publish run names any registry screen it left out. [`screens.test.js`](../../tests/rta/screens.test.js) holds `store: true` to exactly the 6 that ship; a seventh is a Developer Portal decision.

A skipped screen is listed in a summary at the end of the capture run, and the run fails when a store screen was skipped.

### Pictures in a pull request

A pull request that changes what a screen looks like carries its new pictures. You see each one before and after in a comment, and merging the pull request makes them live.

The images live in their own repository, [`jellyrock/screenshots`](https://github.com/jellyrock/screenshots), so this repo's clone stays small. This repo keeps [`docs/screenshots.json`](../screenshots.json), the list of which version of each picture is current. When a merge changes the list, a workflow makes that repository match it, and the website rebuilds.

**Contributors have nothing to do here.** Pictures come from the maintainer's own test server and a Roku that draws at 1080p, so a maintainer adds them to your pull request.

Maintainers run `npm run screenshots:setup` once per machine. Then, on the pull request's branch, with the app change committed:

1. Run `npm run screenshots:pr`. It names the new screens, the screens the feature catalog links to your change, and the changed files you must judge yourself.
2. Run `npm run screenshots:capture -- --screens=home,osd` with the screens that changed. It takes the device lock, builds the release build and takes each picture. Add `--wait` to wait for a busy Roku, up to two hours.
3. Look at each picture in the folder it prints. To take one again, run the capture for that screen again.
4. Run `npm run screenshots:pr -- publish`. It uploads the pictures and updates the list. Commit the list and push.
5. Open the pull request, then run `npm run screenshots:pr -- comment`. With one already open, step 4 posts the comment itself.

**When a reviewer could see a difference that the gallery doesn't show,** show it in the pull request alone. The gallery is taken at 1080p and holds one picture of each screen, so it misses a change at 720p, on one Roku model, or on a screen it doesn't have:

1. Take the picture before and after: `npm run test:rta:capture` on `main` and then on the branch saves every screen in `out/rta-captures/`, on any Roku. Crop both the same way when the change is small.
2. Look at each picture. They are public, so show nothing but the test server's own media and accounts.
3. Run `npm run screenshots:pr -- show --title="Trickplay at 720p" --before=old.png --after=new.png`, once for each difference. Leave `--before` out for something new. The same title replaces a picture, and `--remove="Trickplay at 720p"` takes it out.

It works beside gallery pictures too, in the same comment. These images go to one shared branch of `jellyrock/screenshots`, `pr-pictures`, in a folder for each pull request. Nothing merges or publishes them. Don't delete or rename a file there, because old comments link to it.

When nobody could see a difference, answer with the reason instead: `npm run screenshots:pr -- none --reason="Only a log line changes"`. When every Roku is busy, open the pull request, run `npm run screenshots:pr -- later --screens=home,osd`, and take the pictures with `--wait`.

**To take pictures for someone else's pull request,** read its code first, because the capture builds and runs it. Then `gh pr checkout <number>` and follow the same steps.

**The `Pictures` status** on each pull request shows the answer: not answered, on the way, not needed and why, shown in the comment, or ready. It never blocks a merge. A pull request that changes no app file has no such status. On a machine set up for pictures, `pr-body-check.js --body-file` also refuses a description while the branch has no answer.

**Two pull requests that change the same picture** conflict in `docs/screenshots.json`. Merge `main` into the second one, keep `main`'s version of the list, then take its pictures again.

**When the publish run fails,** it says so on the merged pull request. Run the **Publish pictures** workflow again: it compares the whole list, so it repairs whatever an earlier run missed.

**Who the capture signs in as.** Against a private server it signs in as `RTA_SCREENSHOT_USER`, not the tests' account, and refuses to run without that user and `RTA_CREDITS_FILE`. The credits and the server's name and version are published with the images. Against the public demo it refuses while the gallery holds `CREDITS.md`, so demo images never ship beside credits for another server's media.

### Image format and size

Committed images are lossy WebP at quality 95, because the device frame is already a JPEG and quality 90 visibly softens small marks such as the watched check ([decision `screenshot-lossy-webp-store-frames`](../decisions.md)). The capture also keeps each store screen's device frame in `store/<locale>/`, and it is published with the gallery. `npm run screenshots:store` copies the published frames, unchanged, into `out/store/<lang>/` from any checkout or machine: the store takes a 1920 by 1080 JPEG or PNG, and a re-encode would only add artifacts. It fast-forwards a clean clone to `origin/main` first. Only merged frames ship. It fails with the list of missing frames when a store screen has none. Only the `galleryLocale` (en_US) folder holds every screen; other store locales hold only the store screens. The manifest records `format` and `galleryLocale` so the website can find `<locale>/<screen>.<format>`.

### Two capture tiers

| | `RTA_CAPTURE=1` (test runner) | `screenshots:capture` (store) |
| --- | --- | --- |
| Output | `out/rta-captures/<screen>.png` (gitignored) | `<locale>/<screen>.webp` in the branch's picture folder |
| Locales | en_US only | Every screen in en_US, the store screens in all of them |
| Build | Dev | Prod, with release branding |
| OSD background | Black: the video plane can't be captured | A real film frame, composited with ffmpeg |
| SyncPlay icon | As the server leaves it (disabled on the demo, which lacks the JellyRock plugin) | Enabled, with the dot for a group to join, set on the icon once it has settled |
| For | Seeing the UI while you design it | Store and website images |

### Store languages

`screenshots:capture` writes every locale in `RTA_CONFIG.languages`. Only `RTA_CONFIG.storeLanguages`, the one hand-kept list of what ships, goes in the store listing. `npm run screenshots:store` copies those into `out/store/<lang>/` for upload. To add a store language, add it to `storeLanguages`, then take the store screens again in the same pull request; `storeLocales` in `screenshots.json` tells the website which they are.

## Load windows, and testing on a second device

A nav that presses a key right after starting playback presses into a component that ignores input until it is ready. The window from press to playable was several seconds on every device tested, set by stream start on the demo server, not device speed. Every nav has to wait for it rather than lengthen a timeout; the rule is in [`tests/rta/lib/CLAUDE.md`](../../tests/rta/lib/CLAUDE.md#establish-state-before-you-act).

- **When a failure happens on one device only, power-cycle it and run again** before chasing it. Device state drifts.
- **Before a release, run against the slowest supported device,** not only a fast one. A device with headroom hides rendering bugs and render-thread costs.
- **A Roku plays surround sound as it is only when what it is plugged into can decode it.** So the same file plays directly on one Roku and is converted for another: on 2026-12-27, AC-3, E-AC-3 and DTS played directly on a Streaming Stick (3600X), and the server converted all three for a Streaming Stick 4K. HDR10 video was converted for both, so on those two it tests only the conversion. A spec that plays such a file accepts either play method, or first checks what the Roku reports.

## "nothing is listening on <host>:9000": the run refused to start

Every RTA entry point checks the on-device component is there before its first ODC call, and stops within seconds when it isn't. Four things cause it, and they look the same from outside:

- **The installed build has no ODC.** A Rooibos test build (`npm run test:unit`) and a `build:prod` both leave a working channel with no component. Deploy the dev build again; `npm run test:rta` does unless you set `RTA_NO_DEPLOY=1`.
- **Another build ran in this checkout at the same time.** Every build writes to the same `build/`, so this run can install what another command built, such as a Rooibos test build for another Roku. Run them one after another, or run one from a second worktree.
- **The channel is closed.** The component lives inside the app, so port 9000 goes quiet when the app exits. That is also why "ODC not answering" from `npm run device:check` is not on its own a reason to redeploy.
- **The device is asleep or off, or `ROKU_IP` names another host.** Run `npm run device:check`.

Why the run refuses rather than waiting longer: [Why the ODC check is a gate](../architecture/device-runs.md#why-the-odc-check-is-a-gate-not-a-longer-timeout).

A port that is open while the component never answers is a separate case: *"the ODC port is open but the component never answered ... within 60 s"*, either an app crash (the run prints it as `app crash:`) or an upstream defect, described at `REGISTRY_READ_TIMEOUT_MS` in [`registry.js`](../../tests/rta/lib/registry.js). The recovery is the same: run `npm run test:rta` once the build starts.

## Leaving the device as you found it

An RTA run owns the device's registry for the run and hands it back: [`scripts/rta-run.js`](../../scripts/rta-run.js) snapshots it before any seeding and restores it when the run ends, and every `test:rta` variant goes through it. How the snapshot, the checked restore and the snapshot file work is in [The registry lifecycle](../architecture/device-runs.md#the-registry-lifecycle).

The restore also relaunches the app, so after a run the device shows its own sign-in and server, not the test's. To read a field or take a capture in the state a test sets up, do it inside a [probe](#probe-the-device) or a spec, never after the run.

- **Ctrl-C is safe.** In `test:rta` it stops the child, and the parent restores before exiting, which takes a while; press Ctrl-C again to abandon and repair later with `npm run rta:restore`. A plain `kill` of the runner, or an agent stopping its task, is safe too. A `kill -9` is not: nothing restores, and the device stays dirty until the next run or `npm run rta:restore` repairs it.
- **An app crash.** A run that recorded an app crash relaunches the app before it restores, so a crash mid-suite still leaves the device as found. If the app crashes before the restore reaches the registry, the run says so: fix the crash, then run `npm run test:rta` again, which puts the device back first.
- **A stop hands `screenshots:capture` and `demo` to a restore helper.** The prompt returns at once, and the helper prints its result in the same terminal when the restore ends, then frees the device. The stop line names the helper's process ID: to abandon the restore, `kill` that process, then run `npm run rta:restore`.
- **A snapshot left in `registry-<host>.json` in your device state folder means the last run did not put the device back.** One an older run left in a checkout's `.device-runs/` counts too. It is your real registry, `authToken` included, so treat it as a secret.
  - `npm run rta:restore` applies it.
  - The next run applies it automatically before taking its own snapshot, so a stranded state never becomes the new baseline.
  - While the run that wrote it is alive, the next run and `rta:restore` refuse to touch it. If the process is gone and its number reused, `npm run rta:restore -- --force` repairs it.
  - When a restore won't converge and you are done with the device, `npm run rta:restore -- --accept` prints what it couldn't restore and clears the snapshot; use it rather than `rm`, which deletes the device's only backup. What you accepted is written, redacted, to `accepted-<host>.json` in your device state folder, and `npm run device:status` reports it until you delete that file.
    - When the restore says the app signed out its user, run `npm run rta:restore -- --accept`, then sign in again on the device, because another restore writes the same sign-in back.
  - **`npm run device:status` reports every snapshot on disk,** for any host, with when it was taken. It shows a live run as `IN PROGRESS` and withholds the repair command; `rta:restore` refuses then too (`-- --force` overrides). The lock is not the signal for this: a degraded run holds none, and a stale lease outlives a finished run.
- **Don't run `vitest --config vitest.rta.config.js` directly.** `globalSetup` refuses, because that path takes no snapshot.

## When the device is locked

A run that finds the device locked fails at once and names the holder. There is no queue: another device on the network is usually free (`ROKU_IP=<other-ip> npm run test:rta`), but some specs cannot run on two devices at once ([Two runs on one server](#two-runs-on-one-server)). `npm run device:check` shows every device's lock state and names a free one. `npm run device:status` names the holder. A local one can be a run you left in the background, so read `ps -o args= -p <pid>` and `readlink /proc/<pid>/cwd` before you take it for someone else's. `npm run device:release` drops a stuck lock. It refuses while a run, or the restore helper of a stopped run, still owns the device's registry snapshot, since that process frees the lock itself; `npm run device:release -- --force` overrides. When the holder is a local run that is no longer running on your machine, the refusal says so and names `npm run device:release`. A lock taken by a checkout older than yours is never taken over, even after its lease: the refusal says so, and `npm run device:release` frees it once that run has stopped. `npm run device:status` starts with the lock's state: `free`, `held` (with when the lease was last renewed) or `expired` (a lease past its 15 minutes, which the next run takes). A script waiting for the device matches that first word. Another run can take a `free` device before yours starts, so the script also tries again when its run refuses with `is in use by`, as `npm run test:rta:servers` does. How the lock works, and why it lives on a git ref and not on the device, is in [The device lock](../architecture/device-runs.md#the-device-lock).

When GitHub is unreachable, you aren't signed in to `gh`, or the device doesn't answer, a run can't take the lock and refuses before it deploys. The message names the reason. Fix it and run again, or set `RTA_SKIP_LOCK=1` to run without the lock at your own risk: the run records `locked: false` and the reason in `run-meta.json` and its `runs.jsonl` line. CI runs without the lock in those cases, since it is alone on its device; `RTA_REQUIRE_LOCK=1` makes that a failure.

### Two runs on one server

The lock is for one Roku, so two runs can share a test server and its test account. Keep each of these on one Roku at a time, or give each run a server of its own:

- **Specs and screens that record:** `record-programs`, `recordings`, and the screens `homeActiveRecordings` and `recordingPage`. `record-programs` counts every timer added since it started, and deletes them all at its end, another run's included.
- **Specs that play the same film.** Both runs read and put back one saved place, so a run can fail on the other's position, or leave the film at a place nobody stopped at. `mixed-playlist`, `player-controls`, `player-lists` and `player-messages` do this. The server's log shows which run reported which stop.
- **Specs and screens that set favorites:** `guide-favorites`, `home-failure`, `library-tabs`, and every screen in `tests/rta/screens.js` with `HOME_BACKDROP_FIXTURE` or `FAVORITES_FIXTURE`, such as `home`. Each run sets the account's favorites and puts back what it found. So one run can clear the favorite another still needs, or leave the other's favorite set.
- **`syncplay-menu` and `syncplay-web-member`.** `syncplay-menu` counts every group the server lists to know how many rows the menu shows, so another run's group changes its count. `syncplay-web-member` makes its group from the menu in jellyfin-web, under a name the spec cannot choose, and takes the first new group the server lists. The other SyncPlay specs name their group for the run (`uniqueGroupName()` in `tests/rta/lib/syncPlayFixture.js`) and can share a server.

### Hold the device across several commands

Each device command takes the lock and frees it when it ends, so another checkout can deploy between two commands of one comparison. To keep the device for the whole sequence, wrap it:

```bash
npm run device:hold -- --what pool-width -- bash -c 'npm run measure -- …; npm run measure -- …'
```

`--what` names the campaign for anyone who is refused. The hold takes the lock once, runs the command after `--`, and frees the lock when the command and any restore helper it left have ended. Each tool inside prints `using the device lock held by pool-width` and records `mode: inherited` with its device in its `runs.jsonl` line. A tool aimed at another Roku takes that Roku's lock itself. Press **Ctrl-C** to stop the command as usual: the hold frees the lock after it.

To investigate a refusal immediately after another run ends, set `JELLYROCK_DEVICE_LOCK_TRACE=1` for both the outgoing run and the next run. The trace records GitHub's lock-ref responses, including requests sent before the run ledger opens. It runs only outside GitHub Actions.

Read the private file with:

```bash
cat "${XDG_STATE_HOME:-$HOME/.local/state}/jellyrock/device-lock-trace/requests.jsonl"
```

Each line is one request. Match the lock key and compare the release status with the next create status. The tag fingerprint is the record the lock points at after the request. For a heartbeat or a run's own release, the expected fingerprint is the record it had to point at before. Together they follow one record from its create through each heartbeat to its release. A lookup alone cannot show that a device is free. Unset the flag when you have the evidence, and keep or remove the file locally as needed.

## Notes

- **Seeds write the real `JellyRock` registry,** not a `test-` section, because the app reads real keys to choose a screen. This is the accepted exception to the `test-` rule, which is for Rooibos tests. [Leaving the device as you found it](#leaving-the-device-as-you-found-it) covers what puts it back.
- **The demo server** is the public `demo.jellyfin.org/stable`, with license-clear content. It resets every hour, so navigation finds tiles by `SortName` index, never by the Continue Watching row.
