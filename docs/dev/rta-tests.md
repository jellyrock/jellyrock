---
topic: rta-tests
related-files:
  - tests/rta/config.js
  - tests/rta/screens.js
  - tests/rta/lib/nav.js
  - tests/rta/lib/steps.js
  - tests/rta/lib/diagnostics.js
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
  - scripts/measure.js
  - scripts/measure-devices.js
  - scripts/measure-matrix.js
  - scripts/measure-signin.js
  - scripts/flake-baseline.js
  - tests/rta/demos/run.mjs
  - .github/workflows/rta-functional-tests.yml
  - scripts/ci/rta-nightly-dispatch.sh
  - scripts/ci/systemd/rta-nightly.service
  - scripts/ci/systemd/rta-nightly.timer
last-reviewed: 2026-12-12
---

# RTA functional tests (`tests/rta/`)

How to run, read and extend the on-device functional tests. A Node process drives a real Roku from outside through `roku-test-automation` (RTA): ECP for key presses, ODC for Scene Graph queries. It opens each screen and asserts it loaded. The store screenshots come from the same screen definitions, so a screen is defined once for both.

These are not the Rooibos tests ([`unit-tests.md`](unit-tests.md)), which are compiled into the app and assert from inside it. RTA tests are Node code in `tests/rta/`, never under `tests/source/`, and run under Vitest, not `scripts/run-roku-tests.js`. The rules for writing them are in [`tests/rta/CLAUDE.md`](../../tests/rta/CLAUDE.md).

## Commands

| Command | What it does |
| --- | --- |
| `npm run test:rta` | Builds (dev), deploys the RTA build and runs every screen test. The regression command |
| `npm run test:rta:affected` | Selects specs for recognized changes, then builds, deploys and runs them. Falls back to the full suite when it cannot narrow the run. Runs nothing when every change is docs, agent or lint files |
| `npm run test:rta:tdd` | Watch mode: deploys once and re-runs specs on save |
| `npm run test:rta:fast` | `RTA_NO_DEPLOY=1`: runs against the build already on the device |
| `npm run test:rta:servers -- <filter>` | Runs the suite once per server in `JELLYFIN_VERSION_SERVERS`. See [One run across several servers](#one-run-across-several-servers) |
| `npm run test:rta:capture` | Also saves a raw screenshot per screen to `out/rta-captures/` |
| `RTA_BENCH=1 npm run test:rta` | Also runs the measurement specs (`task-ledger-bench`, `task-ledger-screen-cost`, `overhang-ink`), which report numbers and gate nothing. Add `-- overhang-ink` to run one |
| `RTA_SERVER_URL=… RTA_SERVER_USER=… RTA_SERVER_PASS=… npm run test:rta` | Runs against the server you name. See [Choose the server](#choose-the-server) |
| `RTA_DEMO=1 npm run test:rta` | Runs against the public demo on purpose. The demo server is a control, not a substitute: it has a few libraries where a real server has about ten, so anything that scales with library count reads low on it |
| `RTA_HERO_MOVIE=… RTA_SEEK_SECONDS=… npm run test:rta` | Changes the content the suite expects. See [`.env.example`](../../.env.example) for all fixture inputs, including `RTA_SPARSE_HINTS_QUERY` for one to five suggestions and `RTA_AUDIO_FLAC_TRACK` and `RTA_AUDIO_MP3_TRACK` for a unique, readable track of that format (both default to the shortest track of the format long enough to seek in). `resolveContent()` in [`tests/rta/config.js`](../../tests/rta/config.js) applies the demo defaults |

Credentials are `ROKU_IP` and `ROKU_PASSWORD` from the checkout's `.env` or `~/.config/jellyrock/env`, as for the Rooibos device tests. The `RTA_*` server values can also come from a fixture file named by `JELLYROCK_RTA_ENV` ([the env sources](unit-tests-tdd.md#roku-settings-env-and-your-per-user-file)). Run `npm run device:check` first; if no device answers, say the probe failed and don't claim a pass.

### Choose the server

The suite has no default server: set one before a run. Either:

- Set `RTA_SERVER_URL`, `RTA_SERVER_USER` and `RTA_SERVER_PASS` in the checkout's `.env` or in `~/.config/jellyrock/env`.
- Or set `JELLYROCK_RTA_ENV` there to the absolute path of the file of `RTA_*` lines your test server writes. Its values change on every reseed, so read the file where it is instead of copying it. Only `RTA_*` keys are read from it.
- Or set `RTA_DEMO=1` to run against the public demo on purpose. A server you name wins over it.

With none of these, `test:rta`, `screenshots:capture` and `rta:preflight` refuse before the build or the device lock, with a message naming these settings. `measure` needs none of them: it measures the server the device is already on, named by `--server` or `--no-server`. The demo is a control, not a substitute for a server of your own.

### Check the fixture before a full run

Run `npm run rta:preflight` before taking the Roku. It reads the configured Jellyfin fixture and signs in and out under a separate session identity. It does not deploy, change the library, or update run records. Add `-- --json` for a report you can save privately.

The command reuses the main fixture sign-in if the account is visible and signs in with an empty `RTA_SERVER_PASS`. Otherwise set `RTA_PICKER_USER` to the exact visible username of a different fixture account that accepts an empty password. The command tries only that named account and signs out its separate session. It checks the login result because Jellyfin's `HasPassword` flag does not establish whether the account accepts an empty password.

`missing` means a prerequisite was absent or the picker rejected the empty password. `error` means a check could not establish a result or could not sign out. Either makes the command exit nonzero. Normal RTA runs do not invoke preflight.

On the fixture host, verify that the Jellyfin service user can read the media files. On the Roku, verify that Home has populated rows for the retry cases. Before counting coverage, inspect the completed run's named case outcomes and skips. The server checks do not verify any of these steps or that playback works.

### Run tests for the areas you changed

`npm run test:rta:affected -- --dry-run` prints the base and the selected specs or the reason for a full run. It needs no device and does not build. Use `--base <ref>` to override the local `origin/HEAD`. The selector compares from the merge base. It includes changes in the index and working tree, plus untracked files Git does not ignore. It never fetches.

`npm run test:rta:affected -- --replay <commit-id> ...` shows what the selector would choose for each local commit's first-parent patch. Supply full commit IDs. Replay uses today's map and spec inventory, so it measures selection, not run time. Its total line counts `subset`, `none` and `full` choices.

The map in [`tests/rta/areas.js`](../../tests/rta/areas.js) pairs exact files and directory prefixes with specs. Mapped directories recognize `.bs` and `.xml` changes. An existing spec selects itself, with its fixture and opt-in gates intact. A deleted spec, an unknown path, a harness change or an invalid map forces the full suite. Docs, agent files (`.claude/`, `AGENTS.md`, `CLAUDE.md`), lint tooling under `scripts/lint/`, the lint baselines and tests outside RTA add no specs. When every changed path is one of these, the command prints "no device test needed", exits 0 without building or taking the device, and records no run (decision `rta-affected-no-device-paths` in [`docs/decisions.md`](../decisions.md)). With no changed paths at all, it runs the full suite.

When you add a spec, list it under the areas its cases cover or in the appropriate full-suite or opt-in tier. The Node test checks that the map lists every spec Vitest discovers and that mapped production roots still exist. Run the full suite with `npm run test:rta` when you need coverage beyond the listed specs. Use that command with Vitest arguments for a case filter; the affected command takes no Vitest arguments.

### When cases skip

A one-shot run must report at least one passing case. If all cases skip, it returns nonzero and records `blocked` because no test ran to completion. If Vitest exits zero without a trustworthy completion record, the runner returns nonzero and records `crashed`. Both outcomes still go through registry restore and verification.

An affected or filtered run lists files with no executed cases and the skip reasons safe to print. A reason prints only when its exact text is in `PUBLIC_SKIP_NOTES` in [`scripts/lib/rta-execution.js`](../../scripts/lib/rta-execution.js), since a note can carry fixture data; any other prints as `runtime skip reason withheld`. A spec whose skip reason should be seen uses fixed text and adds it there. Other skips can coexist with a passing run. Check those files before relying on the run for coverage. Affected runs stay out of the historical flake baseline even when they run the full suite.

### When a full run stops early

An RTA run without Vitest arguments can stop after three distinct spec files fail before any case passes. Skips don't count. The runner checks whether the Roku answers ECP device-info and reports the response. The cutoff applies either way and does not identify the cause of the failures.

After a case passes, a later failed case can stop the run only after two consecutive ECP device-info checks get no valid answer. An answer means ECP responded. It does not establish that JellyRock is healthy.

The command still exits nonzero, keeps the original failures and device console, and verifies the registry restore. If restore verification fails, run `npm run rta:restore` before retrying. Check the first failures, then run `npm run device:check` if ECP didn't answer. Use `npm run test:rta -- <spec>` to reproduce one failure. Focused and watch runs do not use the cutoff.

## When CI runs it

[`rta-functional-tests.yml`](../../.github/workflows/rta-functional-tests.yml) runs every night on `main`, whether or not `main` changed, on a push to a release branch (`release-*.*.*`) and by manual dispatch. A timer on the maintainer's server starts the nightly run: it dispatches the workflow at 00:40 Eastern with `nightly` on `main` (see [Run the nightly trigger](#run-the-nightly-trigger)). A manual dispatch on `main` with **nightly** checked is the same run; in the daytime it reads `late` and does not take the device. The nightly run must finish by 02:55 Eastern. A night that starts with under 100 minutes left is reported `late` and does not take the device. When the suite is done, the SyncPlay fault sweep (`npm run test:unit:sweep`) runs on the same device. CI has one Roku, shared with the Rooibos suite, and runs one spec at a time. The suite stops 15 minutes before the job's limit or the night's end, whichever comes first, to leave time to restore the device. Use the elapsed phase times in the attempt's `rta-verdict` artifact for current CI timings.

A morning check ([`rta-nightly-watch.yml`](../../.github/workflows/rta-nightly-watch.yml), 07:20 Eastern) reads the night's run named `RTA nightly`. It keeps one issue labeled `rta:nightly` open while nights fail, run late or do not run. It comments each such night, with a possible map gap for any failed spec that no commit since the suite last passed would have picked, and closes the issue on the first green night. From 14 days before the trigger's token expires, it warns on that issue too. To read the same result locally, run `node scripts/rta-nightly-watch.js --json`.

Three guards keep it from running on a push that can't change what it tests:

| Guard | Why |
| --- | --- |
| [`changed-paths`](../../.github/actions/changed-paths/action.yml) | A push touching only screenshots, docs or `CHANGELOG.md` skips the device. Branch creation and a dispatch always run, so it can never skip wrongly |
| Release bot push | The release workflow pushes its version bump to the same branch as the bot. A manual dispatch on that branch still runs the suite |
| `concurrency` with `cancel-in-progress: false` | Concurrency is decided before any job runs, so with `true` a docs push would cancel a run started by an earlier code push and then skip itself, leaving that code untested. A skipped run costs seconds |

When a PR touches navigation, screens or `tests/rta/`, run `npm run test:rta` locally. Waiting for the release branch makes regressions harder to bisect.

### Verify a release candidate

The **verdict** check on the release PR does this check for you. On a push whose RTA run was skipped (a bot push, or a push that changes nothing RTA can observe), it looks back through the branch for a passing run that still covers the head. It reports `passed, carried from <sha>` when it finds one, which means every push since that pass was a bot push or changed nothing RTA can observe. It fails as `not-run` when it finds none: dispatch **RTA Functional Tests** at the head SHA. A proof artifact expires after 30 days (`retention-days: 30`), so an older proof no longer carries.

To check by hand, or for a red run:

Check the full commit SHA of the candidate you are about to release. Open its **RTA Functional Tests** run and check that the workflow succeeded and its verdict says `passed`. The artifact must match the candidate SHA, run ID and attempt. It must show verified restoration and a pass for every required fixture case. CI only reads the device lock and never takes it, so `lockReleased` is always `true` in CI and proves nothing there.

If the candidate has no valid proof, manually dispatch **RTA Functional Tests** on a trusted branch at that SHA. Confirm the run's SHA after dispatch. A skipped push, a canceled run, a missing report or a pass on another SHA supplies no proof for this candidate. Review a red run before deciding whether to dispatch again.

A red run shows what it got through in the **rta** job's summary, and its artifact carries the same data. It lists the failed spec files and cases, the required cases without a pass, how many spec files never finished, and why the run stopped early. A case name appears only when the checkout's source proves it public: it is on the required list, appears word for word in its spec file, or names a screen in [`tests/rta/screens.js`](../../tests/rta/screens.js). Any other name shows as withheld, and the raw logs stay on the runner.

A run that stops with "the Roku refused remote keys" usually means the device's **Control by mobile apps** setting blocks ECP key presses: set it to **Enabled** on the device, and run again. Since Roku OS 14.1 key presses need it, while queries still answer.

CI starts a fresh test server on the runner's host for each run and reads the server's URL, logins and fixture values from the host when the server starts, so no fixture value is kept in GitHub. It needs three repository secrets: `RTA_TEST_SERVER_SSH_KEY` (the private key of the host's restricted account), `RTA_TEST_SERVER_KNOWN_HOSTS` (the host's `known_hosts` line) and `RTA_TEST_SERVER_SSH_TARGET` (`user@address`). Set the `RTA_CI_PASSWORDLESS` Actions variable to `true` only when the main account is meant to have an empty password. The preflight verifies the fixture before the build and device deployment.

Each self-hosted job starts with a fresh `.git` (the RTA job) or an empty workspace (the device job), because the runner's work folder persists between jobs.

### Recover a CI device

CI's raw logs do not survive the job: the runner's container, and the state folder in it, go when the job ends. Each attempt instead uploads its private folder encrypted, as the artifact `rta-private-<run-id>-<attempt>`, kept for 30 days. It holds the install, build, preflight and suite logs, and the run record with the device console.

Open the latest attempt of a run (add `--attempt <n>` for another, or use `--file <path>` for a downloaded `.seal` file):

```bash
npm run rta:unseal -- <run-id>
```

It prints the folder it wrote, `${XDG_STATE_HOME:-$HOME/.local/state}/jellyrock/rta-ci/unsealed/<run-id>-<attempt>/`. It reads the private key from `${XDG_CONFIG_HOME:-$HOME/.config}/jellyrock/rta-ci-unseal.pem`, or from the path in `RTA_UNSEAL_KEY`. Keep the key backed up: a lost key makes every sealed artifact unreadable. Keep the unsealed files private too, since the console log holds auth tokens. A run with no sealed logs says so and names the step to check.

**A job that dies mid-suite leaves the CI Roku's registry dirty.** The registry snapshot it took then rides in the artifact as `state/registry-<host>.json`, where `<host>` is the CI Roku's address. Nothing restores it automatically. To restore it by hand from your own machine:

1. Check that the CI Roku still runs the RTA build CI installed: the restore needs its on-device component.
2. Check that your checkout has no snapshot for the same address in `.device-runs/` or `out/rta/`. With two, the restore stops and asks you to choose.
3. Point the restore at the unsealed `state` folder and the CI Roku. Variables set in the shell win over `.env`. Type the CI Roku dev password at the prompt, so it stays out of your shell history:

   ```bash
   read -rs ROKU_PASSWORD && export ROKU_PASSWORD
   RTA_STATE_ROOT=<unsealed folder>/state ROKU_IP=<host> npm run rta:restore
   ```

The restore refuses a snapshot taken from another address, and it removes the snapshot file once the device verifies clean.

### Run the nightly trigger

GitHub's own scheduler starts this repo's runs hours late, so a `systemd` timer on the maintainer's server starts the nightly instead. [`scripts/ci/rta-nightly-dispatch.sh`](../../scripts/ci/rta-nightly-dispatch.sh) dispatches the workflow on `main` with `nightly` set, and [`rta-nightly.service`](../../scripts/ci/systemd/rta-nightly.service) and [`rta-nightly.timer`](../../scripts/ci/systemd/rta-nightly.timer) run it at 00:40 Eastern. The service runs as a throwaway user and reads the token as a `systemd` credential.

To install it on the server:

1. Create a fine-grained token in GitHub's settings. Set the resource owner to the `jellyrock` organization and the repository to `jellyrock/jellyrock` only. Give it **Actions: Read and write** under Repository permissions, and nothing else. Pick the longest expiry allowed, up to one year.
2. Write the token to `/etc/jellyrock/rta-dispatch.curl` as root, mode 600, as one line: `header = "Authorization: Bearer <token>"`.
3. Record its expiry date for the morning check: `gh variable set RTA_DISPATCH_TOKEN_EXPIRES --body <YYYY-MM-DD>`.
4. Install the script and the units from a checkout of `main`:

   ```bash
   sudo install -D -m 755 scripts/ci/rta-nightly-dispatch.sh /usr/local/lib/jellyrock/rta-nightly-dispatch.sh
   sudo install -m 644 scripts/ci/systemd/rta-nightly.{service,timer} /etc/systemd/system/
   sudo systemctl daemon-reload
   ```

5. Check the real token without starting a run. It prints `active`; a 401 means the token or its file is wrong.

   ```bash
   sudo env RTA_DISPATCH_CURL_CONFIG=/etc/jellyrock/rta-dispatch.curl /usr/local/lib/jellyrock/rta-nightly-dispatch.sh --check
   ```

6. Start the timer: `sudo systemctl enable --now rta-nightly.timer`.

Check it:

- `systemd-analyze security rta-nightly.service` rates the sandbox.
- `systemctl list-timers rta-nightly.timer` shows the next start.
- `sudo systemctl start rta-nightly.service` dispatches a run now. In the daytime it reads `late` and leaves the device alone.
- `journalctl -u rta-nightly.service` shows the dispatch and the run's link.
- `node scripts/rta-nightly-watch.js --json` then reads the run back as the morning check does.

To rotate the token, write the new one into the same file and update `RTA_DISPATCH_TOKEN_EXPIRES`, then delete the old token in GitHub's settings. The server runs its installed copy, so install the script and units again after either changes.

## How it works

- **Deploy.** `device.deploy({ injectTestingFiles: true })` stages the build, sets `bs_const ENABLE_RTA=true` and `readiness=true` (the production build arrives with it off) and adds the on-device component, which `source/main.bs` creates at boot under `#if ENABLE_RTA`. It works for dev and prod builds. [`scripts/rta-run.js`](../../scripts/rta-run.js) deploys once per run, before Vitest starts. The manifest rewrite happens on every deploy, outside `injectTestingFiles`, so `injectTestingFiles: false` gives an `ENABLE_RTA=true` build with no component. A build without RTA needs a `beforeZipCallback`, which is what `deployBuild`'s `enableRta` parameter in [`driver.js`](../../tests/rta/lib/driver.js) is for.
- **Per worker,** `tests/rta/setup/env-setup.js` (Vitest `setupFiles`) configures the RTA clients from `.env`.
- **Querying nodes by property needs a reference store.** `odc.getNodesWithProperties` and `getNodesInfo` read the snapshot `odc.storeNodeReferences()` builds; without it they fail with `Invalid value supplied for 'nodeRefKey' param`. Call `storeNodeReferences()` before and `deleteNodeReferences()` after, and remember nodes created later are not in the snapshot. In a one-off script, asserting on the server response that fed the screen is often simpler.
- **After seeding, `hardRelaunch()`, never `relaunch()`.** A seed writes the device registry, which the app reads only when it starts, so the seed reaches it only through a cold start. `hardRelaunch()` exits to the Roku home screen and waits until the app has gone (ECP shows another app in front and the ODC port is closed) before it launches; `relaunch()` (ECP `/launch/dev`) confirms nothing. A seed the app never read leaves the suite driving the old server with the seeded server's item IDs, which shows as many unrelated timeouts. `assertSeedTookEffect()` fails loudly instead, and checks a seeded default tab in the app's memory when you pass it what `seedLibraryLanding()` returned. This holds for every registry write, `scripts/capture-screenshots.js` included, where a lost seed photographs the wrong library into the store set.
- **A signed-in seed starts the user on default settings.** `seedHome` and `seedHomeWithSavedServers` delete every saved setting first, as the app's own Reset does: each field of `JellyfinUserSettings.xml` in its section, and the `display.*` keys. A spec that wants a setting writes it after the seed. The registry is restored only when the run ends, so without this a setting one spec wrote, by seeding it or by changing it in the running app (which saves it), would reach every spec after it.
- **`hardRelaunch()` waits on signals, not a clock.** After the launch it waits for the ODC port, the scene, the first routed view and, on Home, for Home's rows to stop changing, so it returns on a settled landing screen. Measured 2026-10-20 on a Stick 4K (20 cold starts), that took 8 s at the median against the 14 s of fixed sleep it replaced. `hardRelaunch({ timing: 'fixed' })` keeps the sleeps for builds with no on-device component, `measure`'s sample loop and the registry restore.
- **One test at a time.** There is one device, so `vitest.rta.config.js` runs a single fork with long timeouts. Spec files run in path order every run (`tests/rta/setup/spec-sequencer.js`), so per-spec timings from two runs compare and a failure reproduces in the same position. `testTimeout` sits above the longest chain of waits, not only the longest single wait: a wait that gives up throws through `diagnosedError` and reports the device's state, while a Vitest timeout reports nothing. `screen "settings"` has the longest chain; redo the sum in the comment in the config file whenever one of its timeouts changes.
- **The waits are the assertions.** `waitFor` and `waitFocused` poll real node state and throw on timeout, and that throw is the failure. Don't wrap them in `expect`; use `expect` for value checks.
- **"Grid loaded" is the app's own signal.** `waitGridLoaded` reads `BaseGridView`'s `loadState` field (`loading`, then optionally `skeleton`, then `loaded` or `empty`) through `getActiveVal`. Anything asking whether a grid has settled should read `loadState`.
- **Scope `#id` reads to the active view.** `getVal` finds `#id` by searching from the scene root, and IDs repeat across components. A view suspended with the router's default `suspendMode: "hide"` (Home, `/settings`, `/photo`, `/audio`) stays in the tree, so its nodes can answer: a suspended Home's `#options` has beaten the active grid's options dialog. Use `getActiveVal`, or `waitFor(..., { read: getActiveVal })`, which searches `m.global.activeRoutedView`. A focus check (`waitFocused`) is unambiguous, so prefer it for "did this open?".
- **"Is focus inside X?" goes through `focusIsInside` or `waitFocusInside`,** never `keyPath.includes(...)`. RTA builds a `keyPath` from one segment per ancestor (`#id`, or the child index), and `#options` is a substring of `#optionsPanelOverlay`, so a substring test passes for focus anywhere in that overlay. `focusIsInside` matches whole segments.

## Wait for a screen to settle

Use `waitSettled()` ([`lib/steps.js`](../../tests/rta/lib/steps.js)) instead of a fixed sleep when a nav needs a screen's content to have finished loading. Each instrumented screen publishes its readiness ledger (`source/utils/screenReadiness.bs`) as the field `rtaReady` on its own node: `{ component, variant, load, painted, settled }`, every key one lowercase word, because ODC turns the keys of a record it reads whole into lowercase. `settled` means every fill the screen declared has resolved, including an image the screen declares, such as the item details logo. It does not cover an image the screen doesn't declare, such as the backdrop or a poster, so a capture or benchmark that needs pixels keeps its paint sleep (`waitsForImages()` in [`lib/nav.js`](../../tests/rta/lib/nav.js)).

- **`component`** is required: the ledger's component name (`itemDetails`, `settings`, `searchScreen`). A read can land on the previous screen while the router swaps, and that screen's record says `settled` too.
- **`variant`** narrows to one kind of load, such as the search `query` variant.
- **`after`** takes a record read before the press (`readReadiness()`), for a screen of the same component opened from another (a Season opened from its Series). Only a load numbered above it counts.

A nav serves three callers, and each needs something different after its last press. A test waits for the screen to settle. A capture waits for it to settle, then for its images to paint. `measure` waits for nothing: the span is the number it records, so it sets `RTA_MEASURE=1` and `waitSettled()` returns without reading (`isMeasuring()`).

`waitSettled()` reads the active routed view, so it serves Settings, Search, item details and the server screen. Home's row list and the video player publish `rtaReady` on their own nodes, which `waitSettled()` does not read yet. A screen with no ledger never settles, so the wait times out with `screen-settle-timeout` instead of passing. Its `readiness=` line says which fix applies: redeploy, when the build lacks the hook or has `readiness` off, or instrument the screen. The field exists only in builds with `ENABLE_RTA` and `readiness` on. The deploy turns `readiness` on for an RTA run, including over the production build the screenshot capture uses, and refuses a staged manifest without it.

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
| `waits=[…]` | The active view's `loadingWaits` | The screen's own named waits still open (`screenWaits`). They show the spinner without `isLoading` |
| `player=<state>` | The OS media player (`ecp.getMediaPlayer()`) | What the Roku player thinks is happening. `buffer` counts as playing while the app may still refuse to open the OSD |
| `videoNode=<state>` | The app's Video node | The app's side, so a mismatch with `player` says which side an unopened OSD is stuck on |
| `playerError=true` | The OS media player | The player itself faulted |
| `dialog=<type>("<title>")` | The open overlay dialog (`#jrDialog`) | Which dialog was up when the wait gave up. Focus alone only says `#jrDialog.#buttonRow.0` |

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

### Rules for the capture

- **It runs only after a wait gives up**, at the throw site, so it costs nothing on the success path.
- **It reads identity by named field**, never the whole node: `JellyfinUser` carries `authToken`, and a whole-node read would put a credential in an artifact.
- **A new timeout throws through `diagnosedError`,** not `new Error`. An ESLint `no-restricted-syntax` rule in [`eslint.config.js`](../../eslint.config.js) fails `lint:js` on a bare `throw new …` in `lib/nav.js`, `lib/steps.js`, `screens.js`, `demos/` and `scripts/capture-screenshots.js`. A fail-fast that already names its cause can stay a plain throw, with the rule disabled on that line and a reason. The rule is a tripwire: `const e = new Error(…); throw e` passes it. A new lib file that grows a wait belongs in the rule's file list.
- **In a demo take, use `ctx.waitFor`** rather than a hand-written poll, so the take gets the dump. A spec that polls until it gives up should use a shared wait or `diagnosedError` too: `waitMediaPlaying` in `lib/steps.js` is the example.
- **A new wait needs a justified category.** The harness polls where RTA offers `onFieldChangeOnce`, so `jellyrock-rta/wait-justified` ([`rta-wait-justified.js`](../../scripts/lint/eslint-rules/rta-wait-justified.js)) fails a `waitFor` that fits none. It proves three categories from the call's shape; the fourth, a plain field settle, depends on how the app writes the field, so a `keyPath` must be listed in `VERIFIED_SETTLE_KEYPATHS`. The categories are in [Why every wait polls](../architecture/rta-harness.md#why-every-wait-polls) in `docs/architecture/rta-harness.md`.
- **Register a failure `kind` first,** in the frozen `FAILURE_KINDS` set in `diagnostics.js`. It is the key a flake baseline groups by; an unregistered one is kept as is and flagged in the run summary.

Each failure also lands as a line in the run's `failures.jsonl`, which [`endRun`](../../scripts/run-record.js) folds into `run-meta.json` when the suite exits, then summarizes:

```text
[rta] 2 failure(s) captured with device state in this run → out/rta/failures.jsonl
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

## Run records

### One record directory per run kind

`writeRunMeta` overwrites, so each kind of run writes its own directory ([`runDir`](../../scripts/run-record.js)), and one never erases another's record:

| Run | Records to | Summary tag |
| --- | --- | --- |
| `npm run test:rta` (and `:tdd`, `:fast`, `:capture`) | `out/rta/` | `[rta]` |
| `npm run screenshots:capture` | `out/screenshots/` | `[screenshots]` |
| `npm run demo` | `out/demo/` | `[demo]` |
| `npm run test:unit`, `test:integration`, `test:all` (Rooibos) | `out/device/` | `[device]` |
| `npm run measure` | `out/measure/` | `[measure]` |

The tag comes from the directory, so the two can't disagree. Three files per kind; pick by the question:

| File | Where | Lifetime | Read it for |
| --- | --- | --- | --- |
| `run-meta.json` | `.device-runs/<kind>/runs/<device key>/` | This run, overwritten | One run whole: lock, time window, folded failures |
| `failures.jsonl` | `.device-runs/<kind>/runs/<device key>/` | This run, emptied at start | Failures as they land, mid-run |
| `runs.jsonl` | `.device-runs/<kind>/` | Never reset | Comparing across runs: the flake baseline reads this. Each line carries the lock state (`locked`, `mode`, `degraded`) |

**The ledger lives outside `out/`** because every `build*` script starts with `npx rimraf build/ out/`, and `test:rta` builds first: a ledger there would be deleted before each run that appends to it. [`run-record.test.js`](../../tests/scripts/unit/run-record.test.js) checks both halves.

`npm run measure` adds `.device-runs/measure/measurements.jsonl`, one line per series with its samples, workload and provenance ([`measuring-performance.md`](measuring-performance.md)). It is not joined to `runs.jsonl`:

- It carries its own selection keys (`variant`, `commit`, `dirty`, `deviceKey`, `startedAt`) and its own `outcome`.
- A run refused before it measured writes a `runs.jsonl` line with `outcome: "blocked"` and no measurement.
- A `--nav` that fails partway keeps the launches already taken, with a `navFailure` saying why, and folds as `blocked`, so no comparison selects it.
- `npm run measure:devices` writes one line per device ([more than one device](measuring-performance.md#more-than-one-device)).

`capture-screenshots` tags each failure with its screen, locale and retry attempt, so a screen that recovered on attempt 2 isn't counted as a failure; demos tag each with the take's name.

### What each ledger line records

A baseline is a filter over the ledger, never a deleted file. Each line carries these keys, always present (`null` when unknown, `[]` for `runnerArgs`), so a filter can't drop a row silently:

| Key | Is | Why a baseline needs it |
| --- | --- | --- |
| `variant` | The npm script that ran (`test:rta`, `test:rta:fast`, `test:unit`, …) | `:fast` skips the deploy, `:capture` adds screenshots, and the Rooibos scripts are different suites |
| `runnerArgs` | What the run passed to its test runner, verbatim; `[]` for a full suite | `test:rta:fast -- -t "moviesLibraryGenres"` runs one test, and without this its line matches a full suite's |
| `commit` | Short SHA at the start of the run | Whether the runs tested the same code |
| `dirty` | The tree was modified at that SHA, untracked files included | A bare SHA would claim more than it can |
| `deviceKey` | Which Roku: the lock's `sha256(device-id)`, never an address | Devices are not interchangeable. `null` when the lock couldn't identify the device |
| `outcome` | `passed`, `failed`, `interrupted`, `crashed`, `blocked` or `stopped-early` | The only key about the run itself, not the invocation |

`assertions` (`{ <screen>: <count> }`) records how much each content assertion checked. A content assertion can check forty pairings or four and pass either way, so watch the count across a series; nothing asserts a floor on it, because fixture churn would make that fail for the wrong reason. A case can also land a number it measured there, under its own name: `resumeWithGroupJoinMs` is the time from the OK press on Resume with Group to the member being in step, taken on the test machine's clock.

`timings` lists how long each spec file (RTA) or suite (Rooibos) took, slowest first, each as `{ name, ms, state }`. A file or suite is written as it ends, so an interrupted run keeps what it measured. A Rooibos suite is timed by the wall-clock gap between its `> SUITE:` console line and the next, so setup and hooks count. Per-test times for an RTA run are in `run-meta.json` as `testTimings`, for the latest run only. `run-meta.json` also carries `stepTimings`, each test's and each file's time per category (`relaunch`, `reset` (returning to Home instead of restarting), `wait`, `sleep`, `odc`, `ecp`, `server`), latest run only. Each entry also has `calls` per category and `sites`, the time and calls per call site for `relaunch`, `reset` and `sleep`. The categories overlap by design, so they do not add up to the test's time. `run-meta.json` also carries `launches`, one per `startFrom()` call in an RTA run, latest run only: the test, whether it reused the app or restarted it, the reason for a restart, and any live-read registry keys it put back (by name, never value).

### Reading a baseline out of it

Run `npm run flake-baseline`: bare to see what the ledger holds, then with a series named:

```console
$ npm run flake-baseline
.device-runs/rta/runs.jsonl — 10 line(s)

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

`--run run-roku-tests` reads the Rooibos ledger; `--variant a,b` overrides the variants. It is a command, not a filter to retype, because hand-written versions of it produced wrong numbers without an error ([`decisions.md`](../decisions.md), the `SAMPLE_OUTCOMES` entry).

How it chooses, and why:

- **Only `passed` and `failed` runs are samples.** A `crashed`, `interrupted`, `blocked` or `stopped-early` run does not give a full verdict. `SAMPLE_OUTCOMES` in [`run-record.js`](../../scripts/run-record.js) defines the set used by the baseline and the run summary.
- **`blocked` looks like an ordinary failed run,** but a request to the test server failed underneath it, so what went red after was not a fair test. `tests/rta/lib/jellyfin.js` records the failure where it happens, and it outranks `failed`. A `blocked` run in your series means the fixture failed you: take the run again.
- **The rate reads `outcome`, never `failures.length`.** An empty `failures` list is true of a passed run, a run that failed somewhere the capture doesn't cover (a plain `expect()`, a Vitest error), and a run that never started. A run nobody closed is labeled `crashed`, and a run that didn't pass prints a line.
- **A scoped run is excluded.** A `-t` run is not a weak sample of the suite but a sample of something else. It excludes on any passed argument, not a list of the narrowing ones, because Vitest's set of narrowing flags changes between versions; a harmless flag costs a sample loudly, with the arguments printed. There is no flag to include scoped runs. A line with no `runnerArgs` predates the key and counts as a full suite (checked against the ledger; see `flake-baseline.js`).
- **Crossing the top of the hour is a warning, not an exclusion.** The demo server resets on the hour, so a run spanning it ran against a fixture that changed. Whether that matters depends on how many runs did, which only you can judge. A line missing the flag is counted separately, never read as "did not cross". A run against a server that does not reset hourly (a private one) never counts toward it.
- **A clean series bounds the rate; it doesn't show 0%.** Six clean runs bound it at 39%, ten at 26%, thirty at 10%, so report "consistent with fixed, upper bound X%". One red run is informative at once.

Taking a series:

- **Run one `test:rta`, then `test:rta:fast` for the rest,** so the series tests one binary. The tool includes both variants for the RTA ledger by default. Compare durations within one variant: `:fast` skips the deploy.
- **Commit first.** A dirty tree is excluded, because `dirty` carries no content hash.
- **Don't `git pull` during a series.** `commit` is stamped per run, so a pull splits one series into two, silently.
- **Check `npm run device:status` between runs.** A failed registry restore is not in the run record: `rta-run` folds the record before it restores. A restore that doesn't converge spoils every later run, and those are the ones that look normal in the ledger.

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

### A run always closes, including on Ctrl-C

`beginRun` returns a handle whose `close()` folds the run. It also arms a `process.on('exit')` handler that closes a run no entry point closed, because three of the four entry points exit through a signal handler ending in `process.exit()`. `close()` stays explicit where order matters: `rta-run` folds before the registry restore, so the summary survives a restore that throws. A subprocess test in [`run-record.test.js`](../../tests/scripts/unit/run-record.test.js) checks it.

On macOS, stdout from an `exit` handler is asynchronous for pipes, so a piped, interrupted run can lose its printed summary. The records are file writes and are unaffected: read `run-meta.json`.

### The run's time window

The summary reports the run's window and flags a run that crossed the top of the hour, but only on a server that resets hourly, which is the public demo. That server resets its content (playlists, and anything the run marked watched). A change landing mid-run fails as an unrelated nav timeout. Each failure carries `afterHourBoundary`, so you can tell which side of the reset it landed on.

In watch mode (`test:rta:tdd`) the window spans the whole session, so both the run flag and the per-failure stamp are off, and `afterHourBoundary` is absent rather than `false`: the reset may well have happened. `beginRun` writes `cumulative` into the record at open time so the Vitest child can see it.

## Known failures

`tests/rta/known-failures.json` lists failures that are tracked already. When a failure in a run matches an entry, the run summary prints `known:` and the followup or issue under it, so you read that before you debug it. A match only prints. It never changes the outcome, skips a retry or turns a failure green.

An entry names where the failure is tracked and which failure it is:

```json
{ "ref": "fid:<slug>", "match": { "file": "tests/rta/specs/<spec>.spec.js", "test": "<test name>" } }
```

- **`ref`** is `fid:<slug>` for an open followup in `docs/progress.md`, or `#<number>` for a GitHub issue. The reason and history live there, never in the file.
- **`match`** gives any of `file`, `test`, `kind` and `label`. A failure matches when every field the entry gives equals the failure's. There are no patterns: a label with a per-server id needs a stable name instead. Copy each value from the failure's record in the failures file the run summary names after the arrow (every run's records also stay in `.device-runs/rta/runs.jsonl`), not from the spec source: the summary line never shows `file`, and Vitest records a test inside a `describe` block as `<group> > <test>`.
- **At least one of `file`, `test` or `label`** is required. `kind` alone would mark every timeout of that kind as known.
- **An entry matches only a captured failure:** one the run summary lists under "failure(s) captured with device state". Today that is a wait timeout reported through `diagnosedError()`. A plain `expect` failure and a failed server request are never captured, so no entry can match them.

Whoever investigates a recurring failure and files or finds its followup or issue adds the entry. The change that closes the followup removes it: `npm run lint:known-failures` fails when a `fid:` is not an open followup or a `file` is not a spec path that exists. Issue refs are not checked offline, so a stale one shows only through the URL the summary prints.

## The device console of a run

Every RTA run copies the device's debug console (port 8085) to `console.log` in the run's record folder, `.device-runs/rta/runs/<device key>/`, from before the deploy until the process exits. A failed run prints the path. The next run on the same device overwrites that file, but a failed run also keeps its console as `console-failed-<time>.log` beside it (the time is UTC), and the newest five survive. The failed run prints the path of the kept copy. If the connection drops, the capture marks the gap and tries to reconnect. The playback-start spec checks the `AppWaitHost` diagnostic after Back and reports a capture failure if it cannot verify the line came from that launch.

The file holds auth tokens the app printed. It lives in the gitignored `.device-runs/`. Never paste it into an issue, a PR or any public place; cut out the lines you need and check them first.

## One run across several servers

`npm run test:rta:servers -- --help` (or `npm run test:rta:servers -- -h`) prints wrapper usage without checking the server configuration, building, or deploying.

`npm run test:rta -- --help` prints the wrapper's usage and Vitest's options without taking the device, building or deploying.

`npm run test:rta:servers -- <vitest filter>` builds once, then runs `scripts/rta-run.js` for each URL in `JELLYFIN_VERSION_SERVERS`, signed in with `JELLYFIN_VERSION_SERVERS_USER` and `_PASS` (see `.env.example`). Except for a standalone help flag, everything after `--` goes to Vitest. If the [device lock](#the-device-lock) refuses a run, it waits 30 seconds and tries again, up to 20 times. Any other failure is recorded and the next server runs. It ends with one table: server number, Jellyfin version, Vitest's `Tests` line and the console file, and exits 1 if any server failed. Each server's console goes to `.device-runs/rta/servers/`, which keeps the newest 12. A spec that expects demo-server content fails on a server without it; that is a finding about the spec, not the script.

## Test hooks in RTA builds

RTA builds add fields on `m.global` under `#if ENABLE_RTA` in `setGlobalNodes()`, absent from dev and prod builds. Each lives in app memory, so the next relaunch clears it. Set them after relaunch, before navigating.

### Driving intermediate load stages (`rtaSkeletonHoldMs`)

The Genres view's skeleton stage (structure drawn, samples pending) lasts only a few hundred milliseconds against the demo server. `rtaSkeletonHoldMs` makes `LoadItemsTask2` hold it open, like a slow server:

```js
await odc.setValue({ base: 'global', keyPath: 'rtaSkeletonHoldMs', value: 5000 });
await openLibraryByType('movies', moviesId); // navLibraryByType minus the loaded-wait
```

`specs/genre-skeleton.spec.js` uses it. `openLibraryByType` is the press-into-the-library half of `navLibraryByType`, for specs like that one; everything else should use `navLibraryByType`, which waits for the grid to settle.

### Paging a grid on a small library (`rtaGridPageSize`)

A grid page is 100 items, larger than the demo server's libraries, so paging never happens there. Above 0, `rtaGridPageSize` is `LoadItemsTask2`'s page size; the task reads it when created, so set it before opening the grid:

```js
await odc.setValue({ base: 'global', keyPath: 'rtaGridPageSize', value: 4 });
```

`specs/fail-requests.spec.js` uses it to fail a later page.

### Asking "Are you still watching?" now (`rtaForceStillWatching`)

The prompt normally needs an hour or more of unattended playback. While `rtaForceStillWatching` is `true`, `PlayerHostView` asks at every automatic advance:

```js
await odc.setValue({ base: 'global', keyPath: 'rtaForceStillWatching', value: true });
```

`specs/still-watching.spec.js` uses it; when to ask is unit-tested in `tests/source/unit/utils/stillWatching.spec.bs`.

## Making requests fail or slow (`rtaFailRequests`)

A screen's failure path can't be reached against a healthy server, nor its slow path against a fast one. RTA builds let a spec fail or slow chosen requests, through [`lib/failRequests.js`](../../tests/rta/lib/failRequests.js):

```js
await failRequests([{ prefix: 'itemQuery_usersItems', kind: 'timeout', times: 1 }]);
await openLibraryByType('movies', moviesId);
```

- **`prefix`** matches the start of the request ID the app passes to `fetchRes` or `fetchAsync` (`itemQuery_usersItems`, `itemMetaData`, `genreItems_<id>`, …). Find it at the call site.
- **`kind: 'timeout'`** answers the way `roku-requests` does when it gives up; **`kind: 'http'`** needs a `status` of 400 or more.
- **`kind: 'slow'`** needs `ms`: the request is sent and its real answer held until `ms` after sending, with its pool slot busy all the while. `{ …, kind: 'slow', ms: 20000, times: 1, after: 1 }` slows a grid's page 2. `m.global.rtaHeldRequests` counts answers held now; wait for it with `heldRequests(count)` from [`lib/failRequests.js`](../../tests/rta/lib/failRequests.js) to act once a request is on a slot, and to see the slot freed when its screen closes. [`specs/playback-start.spec.js`](../../tests/rta/specs/playback-start.spec.js) is the reference.
- **`kind: 'empty'`** answers with `ok = true` and nothing in it: `[]` for a list request, an empty query result for any other. It reaches a screen's "nothing here" path, which the demo server's full libraries never show. `playback-start.spec.js`'s empty library Play is the reference.
- **`times`** is how many matching requests the rule applies to (all when omitted). `times: 1` proves recovery: the first load fails and the next reaches the server.
- **`after`** is how many matching requests pass first, for an ID that repeats faster than a spec can act: a grid's page 2 follows page 1 within a fraction of a second under the same ID, so `{ …, times: 1, after: 1 }` fails page 2 alone.
- **A rule the app can't honor exactly is dropped,** so a typo fails your assertions, not another request.

The API coordinator answers a failed request itself and never sends it; a slowed one it sends and holds ([`api.md`](../architecture/api.md#a-request-a-test-makes-fail-or-slow-rta-builds-only)). Pooled requests are covered, and so are the `SideEffectTask` writes that carry a request id (the SyncPlay actions, as `syncPlay<Action>`, for example `syncPlaySeek`). A side effect has no answer to read, so any failing kind drops it unsent, and `slow` sends it late. The start-up sync calls (`getJson`) are not covered. [`specs/fail-requests.spec.js`](../../tests/rta/specs/fail-requests.spec.js) is the reference. When the failure you want is a request failing, use this rather than a new `DebugFlags` flag.

## Write a spec with screens and verbs

A spec imports screens (`tests/rta/lib/screens/`), the verbs in `tests/rta/lib/verbs.js`, `expect` and the setup modules. It never imports the transport, `steps.js` or `nav.js`.

| Verb | What it does |
|---|---|
| `press(key, { causes })` | Sends the key, waits for the condition, and re-sends only with `resend: true`, while focus is still where it started. Refuses a condition that already holds. `times: n` sends a burst of one key and confirms the end state once; it never combines with `resend`. `while: condition` checks an invariant on every tick of the wait, and never combines with `resend`. |
| `press(key, { keeps })` | Sends a key whose correct effect is that nothing changes, then checks the condition on every tick across a window and fails the moment it breaks. Refuses a condition that does not hold before the press. Takes exactly one of `causes` and `keeps`. `for: ms` sets the window; it defaults to `STEPPED_DROP_WAIT_MS` in `steps.js`. It combines with `times`, `interval` and `label`, never with `resend`, `while` or `timeout`. |
| `see(condition)` | Waits for the condition. The one wait a spec calls. `for: ms` checks the condition on every tick across the window and fails the moment it breaks (a non-event). `while: condition` checks an invariant on every tick while it waits. |
| `read({ name: keyPath })` | Reads several fields in one round trip and returns them by name. |
| `type(text, { into, shows })` | Waits for the field's focus, reads the field, sends the text once, and confirms the field shows the text it held before plus the typed text. A fresh field and a letter added to a query already typed are the same case. |
| `settled(screen)` | Waits for the screen's own readiness signal (content, not images). |

A condition is a value: `focusIn('#itemGrid')`, `homeContent()`, `fieldIs('#videoTitle.text', nonEmpty)`, `focusOn('VideoPlayerView')`, `focusId('settingsIcon')`, `focusText('Play', { within: 'jrDialog' })`, `mediaPlaying()`, `nothingPlaying()` or `toast(message)`. `mediaPlaying()` and `nothingPlaying()` read the OS media player over ECP, and a read that did not complete meets neither. `within` also requires focus to be inside that container. `fieldIs` and `read` take `from: 'active'` (the default), `'scene'` or `'global'`. `press` re-sends a key only with `resend: true`, never by default, because a slow screen looks the same as a lost key; use it for a key sent as a navigation ends, which the app can swallow.

Use `keeps` for a key that should leave things as they are, such as a Right at the last chip or OK on the tab already selected. Reading straight after the send passes before the key has landed, so the window is what makes the check mean something. Its limit: a dropped key looks the same as an ignored one, so where a later step proves the key arrived, prefer that step.

Use `fieldFrom(keyPath, predicate, reader)` when a condition needs a specialized reader, such as the player for an item id or Jellyfin's session endpoint. The reader takes the relative `keyPath`. `jellyrock-rta/wait-justified` judges both `fieldIs` and `fieldFrom` where the condition is built.

Pass pinned registry settings as `userSettings` to `home.arrive()`. It writes them in the Home seed before the cold start. Use `arrange(keyPath, value, { from })` from [`lib/arrange.js`](../../tests/rta/lib/arrange.js) for in-memory state the remote cannot reach. It never moves focus. To ask the scene to open a route, which no remote key reaches, use `requestRoute(path)` from the same module. For a synthetic overlay, run assertions inside `withSyntheticOverlayDialog({ title, message }, body)` and check the positive control after the helper removes the fixture.

A measurement spec mounts its bench node with `mountTaskLedgerBench({ id })` from [`lib/bench.js`](../../tests/rta/lib/bench.js) in `beforeAll`, runs its functions with the handle's `call(funcName, { params, timeout })`, reads what they return with `benchField()`, and removes it with `remove()` in `afterAll`. A bench spec reads the app process's memory with `appMemoryMb()` from the same module (ECP `query/chanperf`). The leak gate reads the app's node census with `nodeCensus()` from [`lib/census.js`](../../tests/rta/lib/census.js), which returns both `getRootsCount` and `getAllCount`.

Open a place the way a viewer reaches it from outside the app with `deepLink(contentId, { causes })` from [`lib/launch.js`](../../tests/rta/lib/launch.js), which sends the runtime deep link (ECP `/input`) once and waits for `causes`. It refuses an effect that already holds, as `press` does, and never re-sends.

Its sibling `launchLink(params, { causes })` sends the ECP `/launch` that the running app may take over or restart on, so `causes` must be an effect both paths produce, and it also never re-sends.

The five verbs drive the device. Fixture helpers and named conditions are not new verbs.

A screen object holds how to arrive at a screen, where its readiness is read, and its regions as conditions. [`focus.spec.js`](../../tests/rta/specs/focus.spec.js) is the reference spec, and [`audio-seek.spec.js`](../../tests/rta/specs/audio-seek.spec.js) the reference for a player. [`playback-start.spec.js`](../../tests/rta/specs/playback-start.spec.js) is the reference for a playback start (the app's wait, held requests, `for` and `while`). [`search-navigation.spec.js`](../../tests/rta/specs/search-navigation.spec.js) is the reference for typing (`search.typeQuery`) and [`slow-search.spec.js`](../../tests/rta/specs/slow-search.spec.js) for `deepLink`. The standard is [ADR 0069](../adr/0069-rta-verbs-and-screen-objects.md).

`npm run lint:js` fails a spec that imports the transport (`roku-test-automation`, or `ecp`, `odc`, `device` or `utils` from `lib/driver.js`), `steps.js` or `nav.js`, through `no-restricted-imports` in `eslint.config.js`. An exception is an `eslint-disable-next-line no-restricted-imports -- <why>` on the import line, with the reason the screen objects cannot serve.

## Probe the device

To answer a question about the device now (what a field reads after a key, how a value moves over a second), write a probe, not a throwaway spec. Copy [`example.probe.js`](../../tests/rta/probes/example.probe.js) to `tests/rta/probes/<name>.probe.js`, edit it, and run:

```sh
npm run rta:probe -- <name>        # build, deploy, run
npm run rta:probe:fast -- <name>   # skip the build and deploy
```

A probe runs through the same runner as a spec: it takes the device lock, restores the registry and reads through the same setup, so a read uses the base a spec's would. Write it with screens and verbs, as a spec is written. `tests/rta/probes/` is gitignored except the example, ESLint skips it, and the run ledger records the run as `rta:probe`, which a flake baseline never counts. When the question becomes a check worth keeping, move it to `tests/rta/specs/` as a spec.

## Adding a screen

Add one entry to [`tests/rta/screens.js`](../../tests/rta/screens.js):

```js
{ name: 'myScreen', state: 'home', nav: navMyScreen, capture: { eligible: true } }
```

- **`state`:** `'home'`, `'userSelect'` or `'serverSelect'`, the state to seed and land on, through the matching `seed*` in [`lib/seed.js`](../../tests/rta/lib/seed.js). A new state needs a branch in both `specs/screens.spec.js` and `scripts/capture-screenshots.js`.
- **`nav`:** an async `(ctx) => {}` in [`lib/nav.js`](../../tests/rta/lib/nav.js) that presses keys and waits for the screen's loaded signal. The waits are the assertion.
- **`assert`:** optional, for a screen with no `nav` or extra checks.
- **`view`:** optional `{ collectionType, landing }` for a screen that depends on a library view. The tab a library opens on is kept in the registry (`display.<libraryId>.defaultTab`) and can come from the server's web client pick, so seed it rather than inherit one. Seed a tab id from `source/GridView/libraryTab.bs` (`movies`, `shows`, `albums`), never a name saved before those ids: the grid would not find it among its tabs. A tab's layout is its own key; pass `{ layout: 'presentation' }` to `seedLibraryLanding` for the movie presentation panel. A `view` can also carry `columns` (items per row, 3 to 11) and `titles` (true or false), which seed the grid size for the landing tab and the app-wide titles setting. The `vw(name, nav, collectionType, landing, { columns, titles })` helper builds these entries, and `seedLibraryLanding` finds the library by `collectionType` at runtime, never by a fixed ID. `seedHome` clears every `display.*` key first, with every saved setting.
- **`capture`:** screenshot settings. `eligible` captures it, `store: true` also puts it in the store set (below), `backdrop: true` puts the film frame behind the OSD, and `scope: 'shared'` captures a screen with no text once for every locale. A capture-eligible screen also needs `group` (an id from `GROUPS`) and `caption` (its gallery label and alt text, readable on its own). The registry test fails without them, and a screen's position in its group is its position in `SCREENS`.
- **`setup` and `teardown`:** optional async `(ctx) => {}` for server state the screen draws. Both consumers run them through `withScreenState()`: `setup` after the `requires` check and before seeding, and `teardown` after the rest of the screen even when it fails, so a failed nav still puts the state back. When the restore fails too, the report keeps the error from the nav. The screenshot run does both on each attempt. Two are in use, each spread into its entries: `FAVORITES_FIXTURE` makes the demo user's favorites exactly a fixed set, and `RESUME_FIXTURE` gives the hero movie a resume point, marked not watched, for `movieDetails`. Each puts back what it found. A killed run leaves the change until the demo's hourly reset.
- **`requires`:** optional `{ probe, reason }`, or a list of them, for a screen that needs something the server may not have. `probe` is a `(ctx) => boolean`, sync or async; when it answers false, the screen skips with that reason, in the suite and the screenshot run alike, through the one `firstUnmetRequirement(screen, ctx)`. Gates run in order and stop at the first that fails, so a cheap check can guard an expensive one. A probe throws on a failed request rather than answering false, so an auth error can't pass as "not available".

  | Gate | Kind of gap | Skips when |
  | --- | --- | --- |
  | `view` library (every `vw(...)` screen) | The configured content is missing | The server has no library of that `collectionType` |
  | `manageSubtitlesOffered()` (`subtitlePanel`) | User or server capability | The user can't search subtitles, or no provider plugin is installed |
  | `HERO_PRESENT` (`osd`, `trickplay`) | The configured content is missing | `RTA_HERO_MOVIE` names a film this server doesn't have |
  | `trickplayAvailable()` (`trickplay`) | Data the server derives | The server extracted no trickplay images for that film |

  Without a gate, missing content passes falsely or fails like an app bug. A film `findMovie` doesn't find returns `{ index: 0, id: '' }`, so the seek is skipped and the screen passes without being driven; trickplay extraction is off by default on Jellyfin, so the trickplay screen fails as if the scrubber were broken. A "Generate Trickplay Images" task finishing cleanly is not evidence that images exist.

The new screen becomes a functional test (the spec loops over `SCREENS`) and, if `capture.eligible`, a screenshot.

A screen the demo server cannot serve goes in `WANTED_SCREENS` with `group`, `caption` and `needs`, and no `nav`. The gallery index lists it under "Not captured yet", and it moves into `SCREENS` once a server with that content exists.

A screen with a `view` skips itself, with a reason, when the server has no library of that `collectionType`. The skip comes from `firstUnmetRequirement()`, in the suite and the screenshot run alike: the demo server's libraries come and go, so a missing one says something about the fixture. That is why the spec is a plain `for` loop and not `it.each`, which passes no Vitest `TestContext` to skip with. A clean run's pass criterion is zero failures, and the number of skips follows the demo server's libraries, so it is not a baseline.

### Workload entries

Some entries are round trips that end where they started, not screens. They are in the registry because [`scripts/measure.js`](../../scripts/measure.js) resolves `--nav` from it:

- **Round trips that keep a view:** `homeReturn`, `homeReturnAfterDetails`, `searchReturn`.
- **Cell sweeps:** `cellSweepHome`, `cellSweepGrid`, `cellSweepExtras`, `cellSweepSearch`, `cellSweepFavorites`. Each opens a screen, moves a fixed distance, waits for its cell counters to stop, and leaves, which publishes them ([cell workloads](measuring-performance.md#cell-workloads-how-much-work-did-the-cells-do)).
- **Grid paging:** `gridScroll`, a timed scroll (Down every 150 ms for 20 s) that can outrun the loaded rows; leaving prints the grid's paging line ([`home-first-paint-performance.md`](home-first-paint-performance.md#grid-paging-did-the-user-wait-at-the-last-loaded-row)).

They have no `capture`, and they still run as functional tests, so a workload that can no longer reach its screen fails like any navigation regression. When writing one:

- **Fit the fixture; never refuse it.** They run against the small demo server too. A sweep that wants 12 steps and finds 4 rows takes 3 and says so.
- **Home needs one more gate.** `waitHome()` is satisfied by skeleton rows, so `navCellSweepHome` waits on [`waitRowsSettled`](../../tests/rta/lib/steps.js) before reading its bounds. That gate is not why Home's counts vary between launches: the variation happens during page load, before the first key press ([why](measuring-performance.md#the-totals-are-cumulative-on-home-most-of-them-are-not-the-sweeps)).
- **Add a `nav` rather than change one.** `measure` records the `nav`'s name, not its path, so changing its distances splits a series without saying so.

## Screenshots

### Store set vs website gallery (the `store` flag)

The Roku store takes 6 screenshots; the captured set is larger, and the rest feed the website's gallery.

- **`eligible`:** captured, written to `<locale>/` in the screenshots clone and saved by `RTA_CAPTURE`.
- **`store`:** also one of the store 6. Only these go into `npm run screenshots:store`.

`screenshots.json` in the screenshots clone lists three: `screens` (the gallery), `storeScreens` and `groups` (the gallery's sections, each screen with its caption). Each lists only screens with an image in the `galleryLocale` folder, so the website never asks for a missing file; the capture names any registry screen it left out. Keep `store: true` on exactly the 6 that ship; a seventh is a Developer Portal decision.

A skipped screen is listed in a summary at the end of the capture run, and the run fails when a store screen was skipped.

### Set up and publish

The images live in their own repository, [`jellyrock/screenshots`](https://github.com/jellyrock/screenshots), so this repo's clone stays small.

1. Run `npm run screenshots:setup` once per machine. It clones that repository and records the folder in the `jellyrock.screenshotsDir` git setting.
2. Run `npm run screenshots:capture`. It writes into the clone, and pulls it first when it has no changes.
   Against a private server it signs in as `RTA_SCREENSHOT_USER`, not the tests' account, and refuses to run without that user and `RTA_CREDITS_FILE`. The credits and the server's name and version reach the screenshots repository with the images: the capture copies the credits to `CREDITS.md` and records the server in `screenshots.json`. Against the public demo it refuses while the clone holds `CREDITS.md`, so demo images never ship beside credits for another server's media.
3. Run `npm run screenshots:publish`. It opens a pull request on the screenshots repository, or updates the open refresh PR when there is one (it commits onto that PR's branch and rewrites its body, with before images from `main`). GitHub's own diff does not show WebP, so the body shows each change as a before and after image. Add `-- --dry-run` to print the body without changing anything.

### Image format and size

Committed images are lossy WebP at quality 95, because the device frame is already a JPEG and quality 90 visibly softens small marks such as the watched check ([decision `screenshot-lossy-webp-store-frames`](../decisions.md)). The capture also keeps each store screen's device frame in `.store-frames/<locale>/`, which builds do not clear, and `npm run screenshots:store` turns those into PNGs in `out/store/<lang>/`. It fails with the list of missing frames when a store screen has none, so run a capture on the same machine first. Only the `galleryLocale` (en_US) folder holds every screen; other store locales hold only the store screens. The manifest records `format` and `galleryLocale` so the website can find `<locale>/<screen>.<format>`.

### Two capture tiers

| | `RTA_CAPTURE=1` (test runner) | `screenshots:capture` (store) |
| --- | --- | --- |
| Output | `out/rta-captures/<screen>.png` (gitignored) | `<locale>/<screen>.webp` and `screenshots.json` in the screenshots clone |
| Locales | en_US only | All of them |
| Build | Dev | Prod, with release branding |
| OSD background | Black: the video plane can't be captured | A real film frame, composited with ffmpeg |
| SyncPlay icon | As the server leaves it (disabled on the demo, which lacks the JellyRock plugin) | Enabled, with the dot for a group to join, set on the icon once it has settled |
| For | Seeing the UI while you design it | Store and website images |

`screenshots:capture:dev` and `screenshots:capture:fast` are the alternatives ([`capture-screenshots.js`](../../scripts/capture-screenshots.js)).

### Capturing only new screens

You don't need to regenerate the whole set:

```bash
# Functional test, only the new screens (skip redeploy after the first full run):
RTA_NO_DEPLOY=1 vitest run --config vitest.rta.config.js -t 'serverSelect|settings'

# Capture ONLY the new screens, full locale matrix (leaves the other images untouched).
# DEPLOY=1 on the first run to push the build; drop it on re-captures.
DEPLOY=1 node scripts/capture-screenshots.js --screens=serverSelect,settings
```

`--screens=` overwrites only those screens' files, and `--languages=` narrows the locales. `screenshots.json` and the README index are rebuilt from the config each run, so they always describe the full set.

### Store languages

`screenshots:capture` writes every locale in `RTA_CONFIG.languages`. Only `RTA_CONFIG.storeLanguages`, the one hand-kept list of what ships, goes in the store listing. `npm run screenshots:store` copies those into `out/store/<lang>/` for upload. To add a store language, add it to `storeLanguages` and run it again; `storeLocales` in `screenshots.json` tells the website which they are.

## Load windows, and testing on a second device

A nav that presses a key right after starting playback presses into a component that ignores input until it is ready. The window from press to playable was several seconds on every device tested, set by stream start on the demo server, not device speed. Every nav has to wait for it rather than lengthen a timeout; the rule is in [`tests/rta/lib/CLAUDE.md`](../../tests/rta/lib/CLAUDE.md#establish-state-before-you-act).

- **When a failure happens on one device only, power-cycle it and run again** before chasing it. Device state drifts.
- **Before a release, run against the slowest supported device,** not only a fast one. A device with headroom hides rendering bugs and render-thread costs.

## "nothing is listening on <host>:9000": the run refused to start

Every RTA entry point checks the on-device component is there before its first ODC call, and stops within seconds when it isn't. Three things cause it, and they look the same from outside:

- **The installed build has no ODC.** A Rooibos test build (`npm run test:unit`) and a `build:prod` both leave a working channel with no component. Deploy the dev build again; `npm run test:rta` does unless you set `RTA_NO_DEPLOY=1`.
- **The channel is closed.** The component lives inside the app, so port 9000 goes quiet when the app exits. That is also why "ODC not answering" from `npm run device:check` is not on its own a reason to redeploy.
- **The device is asleep or off, or `ROKU_IP` names another host.** Run `npm run device:check`.

It is a gate rather than a longer timeout because a failed connect in `roku-test-automation` leaves a rejection nothing can catch, which ends the process at an unrelated point and loses the run record ([`scripts/lib/odc-probe.js`](../../scripts/lib/odc-probe.js); `rta-odc-gated-before-bounded` in [`decisions.md`](../decisions.md)). The gate waits longer than RTA's own connect retry, so a slow but working boot passes; if it fails on a device that is coming up, the gate has a bug.

A port that is open while the component never answers is a separate case: *"the ODC port is open but the component never answered ... within 60 s"*, an upstream defect (followup `rta-odc-connect-hang` in [`progress.md`](../progress.md)). Kill the run and deploy again.

## Leaving the device as you found it

An RTA run drives a device someone uses, so it owns the device's registry for the run and hands it back. [`scripts/rta-run.js`](../../scripts/rta-run.js) is that owner: it deploys, snapshots, runs Vitest as a child process and restores. Every `test:rta` variant goes through it.

- **The snapshot is the whole registry,** every section and key, not a list of what the seeds write: the app writes too.
- **The restore is a diff, and it is checked.** Added keys are deleted, created sections dropped, changed values put back. Then the channel cold-starts and the whole registry is compared with the snapshot; a mismatch retries, then fails and names the keys.
- **`authToken` and `primaryImageTag` are compared on presence, not value.** The check's cold start can make the app sign in again and save a new token, so comparing bytes would never match. `LastRunVersion` is ignored. Presence still fails both ways:

  | Snapshot | Device after restore | Verdict |
  | --- | --- | --- |
  | Has a token | Has a different token | Passes: the app made its own |
  | Has a token | Has none | Fails: the session was destroyed |
  | Has none | Has one | Fails: a credential was left behind |

  The restore still writes the user's own value back; only the comparison is relaxed ([`restore-compares-credentials-by-presence`](../decisions.md)).
- **The snapshot is saved to `.device-runs/registry-<host>.json` before any seeding,** and deleted only by a checked restore. A file still there means the last run did not put the device back:
  - `npm run rta:restore` applies it.
  - The next run applies it automatically before taking its own snapshot, so a stranded state never becomes the new baseline.
  - **Except while the run that wrote it is alive.** The file records the `pid` that wrote it, and it exists for the whole of a healthy run, so `snapshotRegistry()` refuses rather than revert a running suite's registry. The device lock usually keeps runs apart, but it is advisory under `RTA_SKIP_LOCK=1`, without a GitHub token, or with GitHub unreachable. If the process is gone and its number reused, `npm run rta:restore -- --force` repairs it.
  - **It lives outside `out/`** for the ledger's reason: a build would delete it before the next run could use it to repair the device.
  - **It is shared across entry points,** so a device stranded by `npm run demo` is repaired by the next `test:rta`, and `rta:restore` finds it with no arguments.
  - **It is your real registry, `authToken` included,** so treat it as a secret. It is gitignored, and nothing prints its contents. Only a checked restore or `rta:restore` removes it, so it can sit there indefinitely. When a restore won't converge and you are done with the device, `npm run rta:restore -- --accept` prints what it couldn't restore and clears the snapshot; use it rather than `rm`, which deletes the device's only backup. What you accepted is written, redacted, to `.device-runs/accepted-<host>.json`, and `npm run device:status` reports it until you delete that file.
  - **`npm run device:status` reports every snapshot on disk,** for any host, with when it was taken. It shows a live run as `IN PROGRESS` and withholds the repair command; `rta:restore` refuses then too (`-- --force` overrides). The lock is not the signal for this: a degraded run holds none, and a stale lease outlives a finished run.
- **Ctrl-C is safe.** It stops the child, and the parent restores before exiting, which takes a while; press Ctrl-C again to abandon and repair later with `npm run rta:restore`. A plain `kill` of the runner, or an agent stopping its task, is safe too, because the restore runs in a helper outside the runner's process tree. A `kill -9` is not: nothing restores, and the device stays dirty until the next run or `npm run rta:restore` repairs it. This is why the lifecycle can't live inside Vitest: `afterAll` never runs in a killed process, and Vitest's own interrupt handler exits too soon for a restore.
- **Don't run `vitest --config vitest.rta.config.js` directly.** `globalSetup` refuses, because that path takes no snapshot.

### The second owner: `measure:devices --sign-in`

`npm run measure:devices -- --sign-in <url> --user <name>` signs every device in `ROKU_DEVICES` into one server, measures them, and puts them back, so a device matrix really does measure one server.

- **Single-device `npm run measure` never writes the registry,** so a lone series measures the app as the device already has it. The sign-in lives in [`scripts/measure-signin.js`](../../scripts/measure-signin.js), one child process per device (`roku-test-automation` binds one host per process).
- **It reuses the lifecycle above:** `snapshotRegistry()` from [`lib/registry.js`](../../tests/rta/lib/registry.js), `seedHome` from [`lib/seed.js`](../../tests/rta/lib/seed.js), then `npm run rta:restore`, with the same `VERIFIED CLEAN` check.
- **`--sign-in <url>` implies `--server <url>`,** and the server is still checked on every device, so a sign-in that didn't take fails before a sample is written. Passing `--server` or `--no-server` with it is refused, and so is repeating a sign-in flag, because otherwise the last value would win silently.
- **The sign-in takes the device lock;** the restore does not. The sign-in is the only part that writes the registry, so it is where a concurrent run could adopt the seed as a user's state. `rta:restore` is the repair for a dead run, so a dead run's lock must not block it; its one refusal keys on the snapshot's live `pid`.
- **`hardRelaunch()` runs before the first registry read,** because an ODC read against a device not running the component hangs rather than fails, and RTA's request timeout doesn't cover a connect that never settles. The sign-in also has its own wall-clock limit, for a build with no ODC (a Rooibos test build, a `build:prod`), which `--deploy` doesn't fix because that deploy happens inside `measure`, after the sign-in.
- **The restore always runs:** after a failed sign-in, a failed measurement or an interrupt. The driver handles `SIGINT`, `SIGTERM` and `SIGHUP` through `signalPolicy` in [`measure-matrix.js`](../../scripts/measure-matrix.js). The first signal stops the run and kills the child, unless the restore is running, which is left to finish. A second abandons it and prints the device at risk (`ROKU_IP=<host> npm run rta:restore`).
- **A restore that didn't verify fails the whole run** and prints the repair command, even when every measurement succeeded.
- **Every device is seeded in `RTA_CONFIG.languages[0]` (`en_US`),** so a matrix compares hardware, not languages. `measurements.jsonl` has no locale field, so a seeded series and a plain `measure` series on one device may differ in language without saying so; the driver prints it, and recording it is tracked in tech-debt [`measure-record-assembly-untested`](../architecture/tech-debt.md#measure-record-assembly-untested).

For an account with a password, set `MEASURE_SIGNIN_PASSWORD` in `.env` rather than passing a flag.

## The device lock

[`scripts/device-lock.js`](../../scripts/device-lock.js) keeps two runs off one device: `test:rta`, `test:unit`, `demo`, `screenshots:capture`, `package:signed` and a VS Code `F5` session can each take the same device, and the Rooibos path has no snapshot to fall back on. CI has its own device, so the contention is between local runs; the lock keys on the device's identity, so it also covers a local run pointed at the CI device. Which device is which is in the header of `device-lock.js`.

- **The lock is a git ref,** `refs/device-lock/<key>` in this repo. Creating a ref that exists fails with 422, which makes it a true compare-and-swap with no service to run. A tag object the ref points at holds the holder and the lease clock.
- **The key is a hash of the device's identity,** `sha256(device-id)` cut to 16 hex characters. Ref names are public on a public repo, and a `device-id` partly encodes the serial. An address would be worse: a new DHCP lease would give each side a different key, and both would run. A run that can't identify the device over ECP says so instead of guessing.
- **There is no check that CI is idle.** CI uses its own device, so waiting on CI would block you from your own hardware.
- **A run that finds the device locked fails at once and names the holder.** No queue: another device on the network is usually free (`ROKU_IP=<other-ip> npm run test:rta`).
- **Reads can be stale; the create is not.** A 422 followed by a read saying "free" means the read is wrong. Never decide the device is free from a read.
- **The holder record names the run, not you:** `what`, a `pid`, and `local` or `ci`. No hostname, since the tag object is public while held.
- **A crashed holder's lease expires after 15 minutes.** Live holders renew every 5 minutes, so a long `screenshots:capture` never expires. `npm run device:status` names the holder, and `npm run device:release` drops a stuck lock.
- **An `F5` session holds the lock until it ends.** `F5` deploys through the BrightScript extension, so `.vscode/tasks.json` runs `node scripts/device-lock.js hold`, then `confirm-hold`, before the build, and `release-hold` when the debug session ends. It locks the Roku in `brightscript.debug.host`, not `ROKU_IP`, because that is where `F5` deploys. `confirm-hold` is what stops `F5`: VS Code counts a background task as succeeded once its output reaches the task's end pattern, refusal included, so only a plain task's exit code stops the chain. The refusal's reason still shows in **Problems**.
- **`rta-restore.js` takes no lock,** since it is the repair for an abandoned run, which may have left one behind.

When GitHub is unreachable or you aren't signed in, a run warns and proceeds without the lock, and records `locked: false` in `run-meta.json` and in its `runs.jsonl` line. Set `RTA_REQUIRE_LOCK=1` to make that a failure, or `RTA_SKIP_LOCK=1` to bypass the lock on purpose. CI doesn't set `RTA_REQUIRE_LOCK`: it is alone on its device, so the flag would only turn a GitHub outage into a red run.

To investigate a refusal immediately after another run ends, set `JELLYROCK_DEVICE_LOCK_TRACE=1` for both the outgoing run and the next run. The trace records GitHub's lock-ref responses, including requests sent before the run ledger opens. It runs only outside GitHub Actions.

Read the private file with:

```bash
cat "${XDG_STATE_HOME:-$HOME/.local/state}/jellyrock/device-lock-trace/requests.jsonl"
```

Each line is one request. Match the lock key and compare the release status with the next create status. A tag fingerprint lets you compare a submitted or renewed tag with one returned by a lookup. A lookup alone cannot show that a device is free. Unset the flag when you have the evidence, and keep or remove the file locally as needed.

## Stress a SyncPlay race (`syncplay-stress`)

[`syncplay-stress.spec.js`](../../tests/rta/specs/syncplay-stress.spec.js) repeats one input that races the player's own seek and counts how each round ends, or mixes many inputs in a seeded order (the `mix` case, below). It is skipped unless `RTA_STRESS_ROUNDS` is set, so a normal run pays nothing for it. It needs a server with a push channel to the Roku, and a second member of the same account over REST, as [`syncplay-controls.spec.js`](../../tests/rta/specs/syncplay-controls.spec.js) does.

```bash
RTA_STRESS_ROUNDS=40 RTA_STRESS_CASE=scrub npm run test:rta -- syncplay-stress
```

- `RTA_STRESS_CASE` is one of `scrub` (the default), `double-ok`, `replay-twice`, `member-seeks` or `late-seek`. `RTA_STRESS_LATE_MS` sets how late the `late-seek` Seek request leaves the app (5500 by default).
- Each round ends as `ok`, `frozen` (the node is not playing and the group is not Playing when the settle window ends) or `paused` (the group is Paused). A frozen round fails the test after the run; a paused round is only reported.
- Vitest hides a passing test's console output, so each round line and the closing `SUMMARY` line (the counts, plus the bar's minimum, median and maximum close time for the scrub cases) go to `.device-runs/syncplay-stress-<case>.log`, which is gitignored. The run prints the path, and a red run carries the `SUMMARY` in its failure message. The test also fails when the rounds counted are not `RTA_STRESS_ROUNDS`.
- One pass of a race proves little. Count rounds, and read the summary rather than the verdict.

### The mixed soak (`RTA_STRESS_CASE=mix`)

The `mix` case draws a seeded order of steps and checks after each that this member is at rest where the group is. A step is drawn only from those that start in the state the last one ended in, so the same seed gives the same order on every run.

```bash
RTA_STRESS_ROUNDS=150 RTA_STRESS_CASE=mix RTA_STRESS_SEED=1 npm run test:rta -- syncplay-stress
```

- `RTA_STRESS_STEPS` replays a chosen order: a comma-separated list of step names, run in that order instead of the seeded pick. The list is the whole run, so its length is the step count and `RTA_STRESS_ROUNDS` is not needed. Every name must be in `MIX_STEPS` and start in the state the step before it ended in, from a playing group, or the run fails before it starts. For example, `RTA_STRESS_STEPS=key-pause,member-unpause,scrub RTA_STRESS_CASE=mix npm run test:rta -- syncplay-stress`. After a step that froze or threw, the member is recovered to playing, so a later listed step that needs a paused group errors too.
- A step that throws (a wait that times out inside it, for example) ends as `error`, not as a failed run: its record carries `error` with the message, the member is recovered as after a frozen step, and the run goes on. The `SUMMARY` line counts `error=` and lists the steps as it does for `frozen`, and the test still fails at the end when any step threw or froze.
- The steps are in `MIX_STEPS` in [`tests/rta/lib/soak-mix.js`](../../tests/rta/lib/soak-mix.js): another member's pause, resume and seek (playing or paused), the Play key, a scrub, Replay, the race pairs above, a time offset pick, a step to the group's other item, a halt with Back and a follow again, a SyncPlay request made late or lost, and a dwell with nothing happening.
- At rest means `atRest()` in the same file. Playing: the node plays, no correction is under way, the scrub bar is down and the drift is inside the correction bars. Paused: the node is paused with the OSD up. Either way the member still follows.
- A step that is not at rest when its window ends counts as `frozen` and fails the run. So does a step during which the viewer was told the group cannot be reached (`toldUnreachable` in its record): no step of the mix fails a request three times, so that notice means a request's result never counted. Its record keeps every reading of the window and what each queued item's player node answered. The run then brings the group back to playing and goes on, or stops if that does not settle.
- A step during which the app recovered a seek stuck at a full buffer is counted in the record's `stuckSeeks` and on the `SUMMARY` line as `stuck=`, with the steps listed as for `frozen`. It does not fail the run, because the fault is in Roku's player and the recovery can free the video before the window closes. Read a count above zero from the console's `seek stuck at a full buffer` line.
- A step during which a seek of this member's own was still buffering when its landing budget ran out is counted in the record's `slowSeeks` and on the `SUMMARY` line as `slow=`, with the steps listed as for `stuck`. The app told the group it was buffering, so the group waited for this Roku: that is the app doing its job on a slow seek, and it does not fail the run. The same counter, `sync.slowSeeks`, lets the SyncPlay specs tell that wait from one they did not expect.
- Each step is one JSON line in `.device-runs/syncplay-stress-mix-seed<seed>-comparison-<start time>.jsonl`: how long it took to settle, how long the node was not playing, every drift reading, and how many corrections, group Seeks, Ready reports and loads it caused.
- The run's device console holds the rest: `request answered` and `request failed` carry how long each SyncPlay request took, and `unpause reaches this member` how long a paused member waits for the group. The next run replaces `console.log` in the run folder, so copy it out after each run.
- A clean run's console has no `Compiling 'JellyRock'` line between its first `SyncPlayManager` line and its last: the run's own compiles come before the steps (two, or three when the run deploys) and after them (two). One between them is another session's deploy, and the run is void.
- `RTA_STRESS_RECORD` names the record file instead of the default `.device-runs/` path. `npm run syncplay:soak` sets it, so it reads the run's own record and never guesses which file is newest.
- `RTA_STRESS_POLL_MS` sets how often a step is sampled (100 by default). Each sample is seven reads the app answers on its render thread, so a run at 1000 checks that the sampling is not what a result measures.
- The group's second item can take another playback path than the first (a transcode beside a direct play), so read a measurement per item (`end.itemIndex`).

#### Run a soak through the guard

A soak judges a build against a Jellyfin server on this machine, so anything else loading that machine skews it. A transcode folder left full by a leak slowed a day of soaks, and nothing recorded it. `npm run syncplay:soak` reads the host before and after a soak and keeps the result beside the record.

```bash
npm run syncplay:soak -- run --label branch --out <dir>
npm run syncplay:soak -- pair --base origin/main --out <dir>
npm run syncplay:soak -- analyze <dir>/base <dir>/branch
```

- `run` needs `RTA_SERVER_URL`, `RTA_SERVER_USER` and `RTA_SERVER_PASS` for a server on this machine, and `RTA_TRANSCODE_DIR` set to that server's transcode folder (the plain RTA runner records a host reading too for a server on this machine, with the folder's file count when the variable is set). It runs the `mix` case, 300 steps and seed 1 unless `--rounds`, `--seed` or `--steps-file` say otherwise, and keeps the run log, the step record, the device console and `host.json` in `<dir>/<label>/`.
- These refuse a start, with exit code 3 and the reason in plain words:
  - A missing variable from the list above.
  - A server that is not on this machine.
  - A run folder (`<dir>/<label>`) that already holds files. The runner never deletes a run.
  - A `--out` inside the repository that git does not ignore, because [the device console](#the-device-console-of-a-run) holds auth tokens. `.device-runs/` is ignored.
  - A server that does not answer or turns the sign-in down.
  - Leftover transcode files. The server's own `.jellyfin-transcode` marker is not counted, and the message gives the command to clear them.
  - Something already playing on the server.
- `run` waits up to half a minute for a stopped stream's files to go before it refuses. When the device lock is held by another run, it waits and reads the host again before each new try, because the run that held the lock may have left files behind.
- A finished run is labeled, never refused or thrown away: `leftover-transcode` (files still in the transcode folder half a minute after the run), `server-task` (a scheduled task ran in or touched the window), `clock-unsynchronized`, `cpu-hog` (a process other than the server, its encoder or the runner using most of a core), `load` (the 1-minute load average at or above the core count) and `unread` (a reading that could not be taken, such as the process list, so `marks: none` means every reading was taken and was clean). `analyze` prints the marks at the end of each row. These marks only label a run until one shows measured harm.
- `pair` runs `--base` first on a detached checkout and then the branch you started on, so a branch is compared with `main` on the same night. It refuses a dirty tree, a detached `HEAD`, a `base` or `branch` folder that already holds files and an `--out` the run would refuse, all before it switches, and it always switches back to the branch. The branch run is skipped only when the base run was refused, interrupted or left no record: a base run with a frozen step is still a result. A base cut before the runner existed writes its record to the default place, and the runner then takes the newest record for that seed since the run began.

## Notes

- **Seeds write the real `JellyRock` registry,** not a `test-` section, because the app reads real keys to choose a screen. This is the accepted exception to the `test-` rule, which is for Rooibos tests. [Leaving the device as you found it](#leaving-the-device-as-you-found-it) covers what puts it back.
- **The demo server** is the public `demo.jellyfin.org/stable`, with license-clear content. It resets every hour, so navigation finds tiles by `SortName` index, never by the Continue Watching row.
