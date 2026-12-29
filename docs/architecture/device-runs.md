---
topic: device-runs
related-files:
  - scripts/device-lock.js
  - scripts/run-record.js
  - scripts/flake-baseline.js
  - scripts/rta-restore.js
  - scripts/rta-run.js
  - tests/rta/lib/registry.js
  - tests/rta/lib/seed.js
  - scripts/measure-signin.js
  - scripts/measure-matrix.js
  - scripts/lib/odc-probe.js
  - tests/scripts/unit/run-record.test.js
  - scripts/device-time-check.js
  - scripts/ci/device-time-baseline.sh
last-reviewed: 2026-12-28
---

# Device runs

Why a run on a Roku is shaped the way it is, for someone changing the device lock, the run records or the registry restore. These serve every device suite (RTA, Rooibos, `measure`, `screenshots:capture`, `package:signed` and a VS Code `F5` session), not only RTA. The steps that use them are in [`rta-tests.md`](../dev/rta-tests.md) and [`testing.md`](testing.md).

## Run records

### Where run history lives

A local device run keeps its history in one private folder per user, `$XDG_STATE_HOME/jellyrock/device-runs` (`~/.local/state/jellyrock/device-runs` when the variable is unset), which every checkout shares. It holds the run ledgers, each run's record folder and console, `measure/measurements.jsonl`, a registry snapshot and an accepted record. `deviceStateRoot()` in [`device-state-path.cjs`](../../scripts/lib/device-state-path.cjs) picks it.

- **One folder, so history outlives a worktree.** A folder inside each checkout was deleted with its worktree, and a snapshot or accepted record left there was invisible from every other checkout.
- **CI keeps it in the checkout.** A device job sets `DEVICE_STATE_IN_CHECKOUT=1` and writes `.device-runs/`. The job uploads that run's `runs.jsonl` for [the PR time check](#the-pr-time-check), and a per-user folder on the self-hosted runner is never cleared, so each upload would carry every past run. `RTA_STATE_ROOT`, RTA CI's private root, wins over both.
- **The folder is private** (mode 700), and a run refuses one that others can read, since snapshots and consoles hold auth tokens.
- **Older runs' snapshots are still found.** The checkout's `.device-runs/` and `out/rta/` stay on the snapshot search list after the state folder, so a snapshot an older run left there is still restored, and `npm run device:status` reports it and any accepted record.

Holds (`hold-<pid>.json`) and the output files a tool prints the path of for one run stay in the checkout's `.device-runs/`: they belong to one checkout's processes or one run, not to history.

### One record directory per run kind

`writeRunMeta` overwrites, so each kind of run writes its own directory ([`runDir`](../../scripts/run-record.js)), and one never erases another's record. The tag comes from the directory, so the two can't disagree. Which kind writes where, and which file answers which question, is in [Find a run's record](../dev/rta-tests.md#find-a-runs-record).

**The ledger lives outside `out/`** because every `build*` script starts with `npx rimraf build/ out/`, and `test:rta` builds first: a ledger there would be deleted before each run that appends to it. [`run-record.test.js`](../../tests/scripts/unit/run-record.test.js) checks both halves.

`npm run measure` adds `measure/measurements.jsonl` in the [state folder](#where-run-history-lives), one line per series with its samples, workload and provenance ([`measuring-performance.md`](../dev/measuring-performance.md)). It is not joined to `runs.jsonl`:

- It carries its own selection keys (`variant`, `commit`, `dirty`, `deviceKey`, `startedAt`) and its own `outcome`.
- A run refused before it measured writes a `runs.jsonl` line with `outcome: "blocked"` and no measurement.
- A `--nav` that fails partway keeps the launches already taken, with a `navFailure` saying why, and folds as `blocked`, so no comparison selects it.
- `npm run measure:devices` writes one line per device ([more than one device](../dev/measuring-performance.md#more-than-one-device)).

`capture-screenshots` tags each failure with its screen, locale and retry attempt, so a screen that recovered on attempt 2 isn't counted as a failure; demos tag each with the take's name.

### What each ledger line records

A baseline is a filter over the ledger, never a deleted file. Each line carries these keys, always present (`null` when unknown, `[]` for `runnerArgs`), so a filter can't drop a row silently:

| Key | Is | Why a baseline needs it |
| --- | --- | --- |
| `variant` | The npm script that ran (`test:rta`, `test:rta:fast`, `test:unit`, …) | `:fast` skips the deploy, `:capture` adds screenshots, and the Rooibos scripts are different suites |
| `runnerArgs` | What the run passed to its test runner, verbatim; `[]` for a full suite | `test:rta:fast -- -t "moviesLibraryGenres"` runs one test, and without this its line matches a full suite's |
| `commit` | Short SHA at the start of the run | Whether the runs tested the same code |
| `dirty` | The tree was modified at that SHA, untracked files included | A bare SHA would claim more than it can |
| `tree` | The git tree hash of the code the run tested: tracked edits and untracked files included, ignored files not | A run counts for commit X only when `git rev-parse X^{tree}` prints its `tree`; `dirty: true` alone can't say what ran |
| `deviceKey` | Which Roku: the lock's `sha256(device-id)`, never an address | Devices are not interchangeable. `null` when the lock couldn't identify the device |
| `outcome` | `passed`, `failed`, `interrupted`, `crashed`, `blocked` or `stopped-early` | The only key about the run itself, not the invocation |

A dirty run also prints a line saying it tested uncommitted code, so its result is not its commit's.

`assertions` (`{ <screen>: <count> }`) records how much each content assertion checked. A content assertion can check forty pairings or four and pass either way, so watch the count across a series; nothing asserts a floor on it, because fixture churn would make that fail for the wrong reason. A case can also land a number it measured there, under its own name: `resumeWithGroupJoinMs` is the time from the OK press on Resume with Group to the member being in step, taken on the test machine's clock.

`timings` lists how long each spec file (RTA) or suite (Rooibos) took, slowest first, each as `{ name, ms, state }`. A file or suite is written as it ends, so an interrupted run keeps what it measured. A Rooibos suite is timed by the wall-clock gap between its `> SUITE:` console line and the next, so setup and hooks count. Per-test times for an RTA run are in `run-meta.json` as `testTimings`, for the latest run only. `run-meta.json` also carries `stepTimings`, each test's and each file's time per category (`relaunch`, `reset` (returning to Home instead of restarting), `wait`, `sleep`, `odc`, `ecp`, `server`), latest run only. Each entry also has `calls` per category and `sites`, the time and calls per call site for `relaunch`, `reset` and `sleep`. The categories overlap by design, so they do not add up to the test's time. `run-meta.json` also carries `launches`, one per `startFrom()` reuse and one per cold start in an RTA run, latest run only: the test, whether it reused the app or restarted it, and any live-read registry keys it put back (by name, never value). A restart's `cause` is a kind from `COLD_START_REASONS` in `tests/rta/lib/driver.js`, its `reason` the text, and its `site` the caller.

### How a flake baseline chooses, and why

`npm run flake-baseline` ([take one](../dev/rta-tests.md#take-a-flake-baseline)) is a command, not a filter to retype, because hand-written versions of it produced wrong numbers without an error ([`decisions.md`](../decisions.md), the `SAMPLE_OUTCOMES` entry).

- **Only `passed` and `failed` runs are samples.** A `crashed`, `interrupted`, `blocked` or `stopped-early` run does not give a full verdict. `SAMPLE_OUTCOMES` in [`run-record.js`](../../scripts/run-record.js) defines the set used by the baseline and the run summary.
- **`blocked` looks like an ordinary failed run,** but a request to the test server failed underneath it, so what went red after was not a fair test. `tests/rta/lib/jellyfin.js` records the failure where it happens, and it outranks `failed`. A `blocked` run in your series means the fixture failed you: take the run again.
- **The rate reads `outcome`, never `failures.length`.** An empty `failures` list is true of a passed run, a run that failed on an error outside every test (an unhandled rejection), and a run that never started. A run nobody closed is labeled `crashed`, and a run that didn't pass prints a line. The Rooibos runner leaves a run whose build never started (a refused console, a failed sideload, no `Running dev` line) for that net, so it is `crashed` as an RTA deploy failure is; one that started and ended with no result is `failed`. An app crash at launch closes the run `failed`, because the build is what broke; a crash text in a passed run's console never changes its verdict, since the harness's own exits can crash a closing app.
- **A scoped run is excluded.** A `-t` run is not a weak sample of the suite but a sample of something else. It excludes on any passed argument, not a list of the narrowing ones, because Vitest's set of narrowing flags changes between versions; a harmless flag costs a sample loudly, with the arguments printed. There is no flag to include scoped runs. A line with no `runnerArgs` predates the key and counts as a full suite (checked against the ledger; see `flake-baseline.js`).
- **Crossing the top of the hour is a warning, not an exclusion.** The demo server resets on the hour, so a run spanning it ran against a fixture that changed. Whether that matters depends on how many runs did, which only you can judge. A line missing the flag is counted separately, never read as "did not cross". A run against a server that does not reset hourly (a private one) never counts toward it.
- **A clean series bounds the rate; it doesn't show 0%.** Six clean runs bound it at 39%, ten at 26%, thirty at 10%, so report "consistent with fixed, upper bound X%". One red run is informative at once.
- **A spec's history proves a flake by a split at one commit.** It counts a spec that passed and failed at one commit, on one device, with the same runner arguments: the code and the selection were the same, so they did not decide the result. A `-t` run counts for a split, since the same filter ran the same tests, but not for the count of full-file runs at this commit, because a flag can pick cases inside the file. Only the series variants and the affected variant count, an allowlist, so a probe or a capture stays out until someone decides it measures the same thing. There is no rate across commits: this repo squash-merges, so a branch's commits never reach `main`'s history and no set of commits is known to hold the same code. A merged-code rate belongs to the CI nightly's ledger.

### A run always closes, including on Ctrl-C

`beginRun` returns a handle whose `close()` folds the run. It also arms a `process.on('exit')` handler that closes a run no entry point closed, because three of the four entry points exit through a signal handler ending in `process.exit()`. `close()` stays explicit where order matters: `rta-run` folds before the registry restore, so the summary survives a restore that throws. A subprocess test in [`run-record.test.js`](../../tests/scripts/unit/run-record.test.js) checks it.

On macOS, stdout from an `exit` handler is asynchronous for pipes, so a piped, interrupted run can lose its printed summary. The records are file writes and are unaffected: read `run-meta.json`.

### The run's time window

The summary reports the run's window and flags a run that crossed the top of the hour, but only on a server that resets hourly, which is the public demo. That server resets its content (playlists, and anything the run marked watched). A change landing mid-run fails as an unrelated nav timeout. Each failure carries `afterHourBoundary`, so you can tell which side of the reset it landed on.

In watch mode (`test:rta:tdd`) the window spans the whole session, so both the run flag and the per-failure stamp are off, and `afterHourBoundary` is absent rather than `false`: the reset may well have happened. `beginRun` writes `cumulative` into the record at open time so the Vitest child can see it.

### The PR time check

The `device-time` job in [`device-unit-tests.yml`](../../.github/workflows/device-unit-tests.yml) runs [`device-time-check.js`](../../scripts/device-time-check.js) on each PR. It compares each Rooibos suite in both runs with its slowest time in the newest 3 clean passed `test:all` runs from `main` pushes on the same device, and fails a non-required check when a suite is slower than its limit or the suites in both sum to 10% over those times. It never blocks the merge.

- **It compares per suite** because a total flags added tests and hides one suite doubling. A suite in none of those 3 runs is listed with its time and never flagged.
- **The limits sit above the run-to-run wobble of `main`'s runs:** a suite is slow at 3 s and 25% over its slowest newest time, the total at 10%. The measurement behind them is in the commit message.
- **Merging a slower PR accepts its time.** An expected slowdown turns its own PR red once, and the person merging decides. The first `main` run that has it raises the bar, so later PRs answer only for what they add. There is no label or list of accepted times to keep.
- **Creep is reported, never flagged.** Several PRs can each add a little under the limit. The job summary names a suite that is over the same limits against its median across the newest 10 runs, and the PR that crosses that line is rarely the one that caused it.
- **It runs from the base checkout on a GitHub-hosted runner.** The workflow is `pull_request_target`, so the job gets `main`'s copy of the scripts, and the token that reads other runs' artifacts never meets PR code. The PR's run record is data the PR's code wrote: suite names come from the PR, so the summary escapes them and the output runs inside `stop-commands`.

## The registry lifecycle

An RTA run drives a device someone uses, so it owns the device's registry for the run and hands it back. [`scripts/rta-run.js`](../../scripts/rta-run.js) is that owner: it deploys, snapshots, runs Vitest as a child process and restores. Every `test:rta` variant goes through it.

- **The snapshot is the whole registry,** every section and key, not a list of what the seeds write: the app writes too.
- **The restore is a diff, and it is checked.** Added keys are deleted, created sections dropped, changed values put back. Then the channel cold-starts and the whole registry is compared with the snapshot; a mismatch retries, then fails and names the keys.
- **`authToken` and `primaryImageTag` are compared on presence, not value.** The check's cold start can make the app sign in again and save a new token, so comparing bytes would never match. The rule holds only in the snapshot's active user section (`JellyRock.active_user`); other sections compare by value. `LastRunVersion` is ignored. `homeSection<N>` keys are ignored too, because the server owns them and a development build's start can delete them. Presence still fails both ways:

  | Snapshot | Device after restore | Verdict |
  | --- | --- | --- |
  | Has a token | Has a different token | Passes: the app made its own |
  | Has a token | Has none | Fails: the session was destroyed |
  | Has none | Has one | Fails: a credential was left behind |

  The restore still writes the user's own value back; only the comparison is relaxed ([`restore-compares-credentials-by-presence`](../decisions.md)).
- **A restore that finds the active user signed out after its restart says so,** and gives the recovery: `--accept`, then sign in on the device. Another restore writes the same sign-in back, so it cannot fix this.
- **The snapshot is saved to `registry-<host>.json` in the [state folder](#where-run-history-lives) before any seeding,** and deleted only by a checked restore. A file still there means the last run did not put the device back ([what to do](../dev/rta-tests.md#leaving-the-device-as-you-found-it)).
  - **Except while the run that wrote it is alive.** The file records the `pid` that wrote it, and it exists for the whole of a healthy run, so `snapshotRegistry()` refuses rather than revert a running suite's registry. The device lock keeps runs apart, but it is advisory under `RTA_SKIP_LOCK=1` and in CI.
  - **It lives outside `out/`** for the ledger's reason: a build would delete it before the next run could use it to repair the device.
  - **It is shared across entry points,** so a device stranded by `npm run demo` is repaired by the next `test:rta`, and `rta:restore` finds it with no arguments.
  - **It is your real registry, `authToken` included,** so treat it as a secret. It is gitignored, and nothing prints its contents. Only a checked restore or `rta:restore` removes it, so it can sit there indefinitely.
- **The lifecycle can't live inside Vitest, nor inside any entry point's own process.** A plain `kill` of an entry point, or an agent stopping its task, still restores, because the restore runs in a helper (`rta-restore.js --takeover`) outside the entry point's process tree. A task stop kills the whole tree about a second after its first signal, `afterAll` never runs in a killed process, and Vitest's own interrupt handler exits too soon for a restore. The helper never restores while something can still write the registry, so it waits in one of two modes:
  - **`--wait-group`, for `test:rta`.** `rta-run.js` stops Vitest's process group and stays alive; the helper waits for the group to exit, and the runner reports and frees the lock.
  - **`--wait-owner`, for `screenshots:capture` and `demo`.** These drive the device from their own process, so on a stop they close the run as `interrupted`, hand off and exit at once. The helper waits for that process to be gone, restores, reports and frees the lock, so no other run takes the device mid-restore. A demo can't run its device work in a child group instead, because it reads ENTER from the terminal.
  - **Either way, the helper starts the app first when it is closed.** A stop can land during a cold start, and the restore needs the on-device component. It launches the channel only when nothing listens on its port (`odcIsResident()`), and leaves the boot to the restore's own bounded wait, so a hand-off at the end of a run adds no fixed sleep. It also launches when the run recorded an app crash, because a crashed app stays resident, stopped in the debugger, holding the port without answering.

### The second owner: `measure:devices --sign-in`

`npm run measure:devices -- --sign-in <url> --user <name>` signs every device in `ROKU_DEVICES` into one server, measures them, and puts them back, so a device matrix really does measure one server.

- **Single-device `npm run measure` never writes the registry,** so a lone series measures the app as the device already has it. The sign-in lives in [`scripts/measure-signin.js`](../../scripts/measure-signin.js), one child process per device (`roku-test-automation` binds one host per process).
- **It reuses the lifecycle above:** `snapshotRegistry()` from [`lib/registry.js`](../../tests/rta/lib/registry.js), `seedHome` from [`lib/seed.js`](../../tests/rta/lib/seed.js), then `npm run rta:restore`, with the same `VERIFIED CLEAN` check.
- **`--sign-in <url>` implies `--server <url>`,** and the server is still checked on every device, so a sign-in that didn't take fails before a sample is written. Passing `--server` or `--no-server` with it is refused, and so is repeating a sign-in flag, because otherwise the last value would win silently.
- **The sign-in takes the device lock;** the restore does not. The sign-in is the only part that writes the registry, so it is where a concurrent run could adopt the seed as a user's state. `rta:restore` is the repair for a dead run, so a dead run's lock must not block it; its one refusal keys on the snapshot's live `pid`.
- **`hardRelaunch()` runs before the first registry read,** because an ODC read against a device not running the component hangs rather than fails, and RTA's request timeout doesn't cover a connect that never settles. The sign-in also has its own wall-clock limit, for a build with no ODC (a Rooibos test build, a `build:prod`), which `--deploy` doesn't fix because that deploy happens inside `measure`, after the sign-in.
- **The restore always runs:** after a failed sign-in, a failed measurement or an interrupt. The driver handles `SIGINT`, `SIGTERM` and `SIGHUP` through `signalPolicy` in [`measure-matrix.js`](../../scripts/measure-matrix.js). The first signal stops the run and kills the child, unless the restore is running, which is left to finish. A second abandons it and prints the device at risk (`ROKU_IP=<host> npm run rta:restore`).
- **A restore that didn't verify fails the whole run** and prints the repair command, even when every measurement succeeded.
- **Every device is seeded in `RTA_CONFIG.languages[0]` (`en_US`),** so a matrix compares hardware, not languages. `measurements.jsonl` has no locale field, so a seeded series and a plain `measure` series on one device may differ in language without saying so; the driver prints it, and recording it is tracked in tech-debt [`measure-record-assembly-untested`](tech-debt.md#measure-record-assembly-untested).

For an account with a password, set `MEASURE_SIGNIN_PASSWORD` in `.env` rather than passing a flag.

## The device lock

[`scripts/device-lock.js`](../../scripts/device-lock.js) keeps two runs off one device: `test:rta`, `test:unit`, `demo`, `screenshots:capture`, `package:signed` and a VS Code `F5` session can each take the same device, and the Rooibos path has no snapshot to fall back on. CI has its own device, so the contention is between local runs; the lock keys on the device's identity, so it also covers a local run pointed at the CI device. Which device is which is in the header of `device-lock.js`.

- **The lock is a git ref,** `refs/device-lock/<key>` in this repo. Creating a ref that exists fails with 422, which makes it a true compare-and-swap with no service to run. A commit the ref points at holds the holder (its message) and the lease clock (its date). Release, steal and the heartbeat change the ref only if it still points at the record they expect.
- **The key is a hash of the device's identity,** `sha256(device-id)` cut to 16 hex characters. Ref names are public on a public repo, and a `device-id` partly encodes the serial. An address would be worse: a new DHCP lease would give each side a different key, and both would run. A run that can't identify the device over ECP says so instead of guessing.
- **There is no check that CI is idle.** CI uses its own device, so waiting on CI would block you from your own hardware.
- **Reads can be stale; the create is not.** A 422 followed by a read saying "free" means the read is wrong. No read decides a write: every write after the create is a conditional update, and only its success proves the write.
- **A local run that cannot take or read the lock refuses.** Several checkouts share each device, and a run that went ahead unlocked once deployed over a run that held the lock. CI goes ahead, recorded as degraded, since it is alone on its device. A read that cannot resolve the repo throws rather than reading free, and `lockPrecondition()` is the one check that a run and `device:check` share.
- **The holder record names the run, not you:** `what`, a `pid`, and `local` or `ci`. No hostname, since the commit is public while held.
- **A crashed holder's lease expires after 15 minutes.** Live holders renew every 5 minutes, so a long `screenshots:capture` never expires. `device:status` and the next run judge expiry by one rule, `leaseExpired()`, so status prints `expired` exactly when the next run would take the lease.
- **An `F5` session holds the lock until it ends.** `F5` deploys through the BrightScript extension, so `.vscode/tasks.json` runs `node scripts/device-lock.js hold`, then `confirm-hold`, before the build, and `release-hold` when the debug session ends. It locks the Roku in `brightscript.debug.host`, not `ROKU_IP`, because that is where `F5` deploys. `confirm-hold` is what stops `F5`: VS Code counts a background task as succeeded once its output reaches the task's end pattern, refusal included, so only a plain task's exit code stops the chain. The refusal's reason still shows in **Problems**.
- **A campaign holds the lock for the tools it runs.** `npm run device:hold -- --what <name> -- <command…>` takes the lock, runs the command with `JELLYROCK_DEVICE_LOCK_HOLD` set to the absolute path of its hold record, and frees the lock once the command and any restore helper are gone. A tool inside records `mode: inherited` with the real device key instead of taking its own lock. The variable names an absolute path so a command that changes folder still finds it. The record's prefix is `run-hold`, not the `F5` session's `hold`, so `release-hold` never stops a campaign and `confirm-hold` never lets `F5` deploy over one. The wrapper never forwards `SIGINT`: a terminal's Ctrl-C already reaches the whole foreground group, and a second copy reads as the second Ctrl-C that abandons a run's restore. The trade-off is that a child trusts the holder's `pid` and record, not the ref, so a forced release during a campaign goes unseen. Reasons: `device-lock-campaign-hold` in [`decisions.md`](../decisions.md).
- **`rta-restore.js` takes no lock,** since it is the repair for an abandoned run, which may have left one behind.
- **`device:release` refuses while the snapshot's owner is alive.** A stopped run's restore helper holds the device until its restore ends and frees the lock itself; a release before then let the next run deploy under the restore, which reset the helper's connection and killed it. The helper's own release passes `--force`, and deletes only the record it read: it keeps a lock another run took meanwhile, one whose holder it cannot read, and one from an older checkout, and the delete is conditional on that record's object id. A read that finds no lock is repeated once after a pause, since a read of a live ref can come back 404.
- **Every run frees the lock only while it still holds it.** The lock object's `release()` is a conditional delete of its own record, with no read first, so a read that wrongly says "free" cannot make it skip the delete. It keeps a lock another run took after `device:release`, and a run whose lock was freed mid-run never deletes the next run's lock. The heartbeat is conditional the same way, so it never overwrites a lock another run took.
- **A lock record from an older checkout is reported, never taken over.** An older checkout wrote a tag object instead of a commit. It has no lease clock this code can read, so the refusal and `device:status` name it as held and point at `npm run device:release`, which frees any record kind.

What a contributor sees when the device is locked, and the commands for it, are in [When the device is locked](../dev/rta-tests.md#when-the-device-is-locked).

## Why the ODC check is a gate, not a longer timeout

Every RTA entry point checks that the on-device component answers on port 9000 before its first ODC call ([what the refusal means](../dev/rta-tests.md#nothing-is-listening-on-9000-the-run-refused-to-start)). It is a gate rather than a longer timeout because a failed connect in `roku-test-automation` leaves a rejection nothing can catch, which ends the process at an unrelated point and loses the run record ([`scripts/lib/odc-probe.js`](../../scripts/lib/odc-probe.js); `rta-odc-gated-before-bounded` in [`decisions.md`](../decisions.md)). The gate waits longer than RTA's own connect retry, so a slow but working boot passes; if it fails on a device that is coming up, the gate has a bug.
