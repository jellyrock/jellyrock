---
topic: testing
related-files:
  - tests/source/BaseTestSuite.spec.bs
  - scripts/run-roku-tests.js
  - scripts/device-lock.js
  - scripts/run-record.js
  - bsconfig-tests.json
  - bsconfig-tests-unit.json
  - bsconfig-tests-unit-utils.json
  - bsconfig-tests-unit-rest.json
  - bsconfig-tests-integration.json
last-reviewed: 2026-12-22
---

# Testing

How JellyRock's tests are organized and run: the Rooibos suites on a Roku, the `BaseTestSuite` they all extend, and what the runner does around a run. To write a test, see [`unit-tests.md`](../dev/unit-tests.md); to work test-first on one spec, [`unit-tests-tdd.md`](../dev/unit-tests-tdd.md). Logging is in [`logging.md`](logging.md), debug tooling in [`debug-tools.md`](debug-tools.md). What a change must ship with, and which suite tests what, is in the [definition of done](../dev/definition-of-done.md).

## Three test suites, two frameworks

- **Rooibos** ([rooibos](https://github.com/rokucommunity/rooibos)) runs the BrighterScript unit and integration tests under `tests/source/`, on a real Roku. Tests use `@suite`, `@describe` and `@it` annotations.
- **Vitest** runs two Node suites that are never compiled into the app:
  - `tests/scripts/`: tests for the build and lint tooling (see [`scripts-development.md`](../dev/scripts-development.md)).
  - `tests/rta/`: the RTA functional tests (`roku-test-automation`), which drive a real Roku from outside over ECP and ODC and check that each screen loads. The same screen list drives the store screenshots. See [`rta-tests.md`](../dev/rta-tests.md); why its harness is shaped as it is, in [`rta-harness.md`](rta-harness.md).

The rest of this page is about the Rooibos suites.

### Folder layout

```text
tests/source/
├── BaseTestSuite.spec.bs    ← the base class every suite extends
├── unit/                    ← isolated tests, no I/O
├── integration/             ← components together, real I/O allowed
│   ├── registry/            ← the real Roku registry, in "test-" sections
│   └── migration/           ← each registry migration end to end
├── mocks/                   ← mock data (API responses, registry sections, users, devices)
└── shared/                  ← shared test helpers
tests/components/            ← test-only components, mapped to components/tests in the test builds
```

A test-only component exists for a suite that must run inside a component scope (Rooibos `@SGNode`) when the real component has side effects in `init()`. `WebSocketClientHarness` loads the adopted socket client's scripts on a plain `Node`, because the component that uses them, `RemoteControlTask`, is a `Task` whose scope a suite cannot borrow.

### `BaseTestSuite`

Every suite extends `tests.BaseTestSuite` (`tests/source/BaseTestSuite.spec.bs`), which extends `rooibos.BaseTestSuite`, except a suite that runs inside a component scope: that scope cannot see `tests.BaseTestSuite`, so it extends `rooibos.BaseTestSuite` and gets none of the setup below. Rooibos runs `setup()` and `teardown()` once per `@describe` group, and `beforeEach()` and `afterEach()` once per test. The base class uses them like this:

- **Global state, per group.** `setup()` takes the global node from the test scene and fills in the app, device, server and user nodes from mock data, then loads the `en_US` translations. Re-applying the mock data for each group, with a fresh settings node, is what keeps groups apart. `setGlobals()` itself runs once per session: it writes through `m.global.addFields`, which leaves existing fields alone, so running it again would only build nodes to throw away.
- **The device, per test.** `resetDevice()` puts `m.global.device` back to the fields `setGlobals()` gave it, in `setup()` and again in `beforeEach()`. A test's `loadTestDevice()` call or direct write never reaches the next test, so a device fixture goes in `beforeEach()`, not `setup()`.
- **The registry, per test, when a suite asks.** A suite that sets `m.needsRegistrySetup = true` gets every `test-` section cleared after each test and after the suite.
- **The registry guard, per suite.** `setup()` records every section without a `test-` name once per run, and the suite's last `teardown()` compares. A change prints a `[Test registry guard]` line with the suite and the key's first segment, never a value or an id.
- **The logger.** When the test scene has no `rLog`, `setup()` creates one at the verbose level.

Test registry sections start with `test-`, and the migration runner touches only `test-` sections when any exist ([`migrations.md`](migrations.md#sections-the-user-runner-skips)). That is what keeps a test run on a personal Roku away from real user data.

## Running the suites

Each `test:` script builds one test app with `bsc`, then runs it through `scripts/run-roku-tests.js`:

| Command | bsconfig | What it runs |
|---|---|---|
| `npm run test:tdd` | `bsconfig-tdd.json` | The specs you pick, for test-first work. Copy `bsconfig-tdd-sample.json` (the copy is gitignored) and edit its `files`. |
| `npm run test:unit` | `bsconfig-tests-unit-utils.json`, then `bsconfig-tests-unit-rest.json` | Unit tests, except `measurement`, as two installs because one install of the whole suite blocks on a 512 MB Roku; a part over `PART_CASE_LIMITS` in `scripts/lib/rooibos-summary.cjs` fails |
| `npm run test:integration` | `bsconfig-tests-integration.json` | Integration tests |
| `npm run test:all` | `bsconfig-tests.json` | Everything except `measurement` and `sweep`. CI's gating run uses this. |
| `npm run test:complete` | `bsconfig-tests-complete.json` | Everything except `measurement`, `simulation` and `sweep`, with code coverage recorded |

Each has a `build:` twin that only builds (`build:tdd`, `build:tests-unit`, `build:tests-integration`, `build:tests`, `build:tests-complete`). None of them watches for changes.

**Only `test:complete` records code coverage.** Coverage slows every line it runs, and runs the code with different timing from the shipped app. Measured 2026-09-13 on a Streaming Stick 4K: `test:all` took 602 s with coverage and 68 s without. Recording coverage outside the PR gate is tracked in #541.

### What the runner does

`run-roku-tests.js` claims the device, sideloads the test app, reads the Rooibos output from the debug console and exits with the result.

**A PASS whose summary does not add up fails the run.** Every test Rooibos counts in `Total` must land in exactly one of `Passed`, `Crashed`, `Failed` or `Ignored`. The runner reads the summary ([`scripts/lib/rooibos-summary.cjs`](../../scripts/lib/rooibos-summary.cjs)) and exits 1 when a counted test was never reported. Rooibos before 6.0.0-alpha.57 left a test that is `@ignore`d on its own out of `Ignored` (an ignored group or suite was counted), so such a test showed up nowhere behind a green run. Rooibos now prints the real count and the `IGNORED TESTS:` list ([rokucommunity/rooibos#435](https://github.com/rokucommunity/rooibos/pull/435)). The gate is what notices if a counted test ever goes unreported again.

**A PASS with a hook problem fails the run.** Rooibos drops a group whose `setup()` threw from `Total` and still passes, and a registry leak is not a test failure. `hookProblem()` in [`rooibos-summary.cjs`](../../scripts/lib/rooibos-summary.cjs) reads both from the console, and the runner names the suite.

**An app that exits before its result fails the run at once.** The OS prints a `[scrpt.ctx.run.exit]` line with an exit code whenever an app ends. When this run's app ends before `[Rooibos Result]`, nothing more will print, so the runner stops there instead of waiting out its idle timer. It names the exit code, the cases that ended and the suite running, and records an `app-exited` failure; the run closes `failed`. Before this, an app the OS ended read as "Roku appears hung" once the whole idle timeout had passed. One function, `appExitLine()` in [`console-capture.js`](../../scripts/lib/console-capture.js), reads the exit line for both runners.

**A suite name Rooibos would cut is a failing test.** Rooibos prints each suite's name on a fixed-width `> SUITE:` line and cuts a long one, so a cut name cannot be found by grepping the log or the run record for the full name. A `test:scripts` case in [`rooibos-summary.test.js`](../../tests/scripts/unit/lib/rooibos-summary.test.js) reads the width from the source of Rooibos itself and fails a suite name it would cut.

**The device is claimed before the sideload.** The runner holds a lock on the device ([`scripts/device-lock.js`](../../scripts/device-lock.js)) until the run ends. Rooibos runs need it more than RTA does: they have no registry snapshot to restore, so an overlapping run corrupts the other one, and the sideload alone restarts whatever the other run was driving. The lock prevents clashes between local runs: a second terminal running `test:rta`, `demo`, `screenshots:capture` or `package:signed` against the same Roku, or a VS Code `F5` session, which holds the lock until it ends. CI drives its own Roku, so it cannot clash with a local run unless someone points `ROKU_IP` at CI's device, which the lock also covers because it keys on the device's identity. A run that finds the lock taken stops at once and names the holder. How the lock works, and why it lives on a git ref and not on the device: [`device-runs.md`](device-runs.md#the-device-lock).

**Each run leaves a record.** The runner opens a run through [`scripts/run-record.js`](../../scripts/run-record.js), which writes `run-meta.json` under `device/runs/<device key>/` in the [device state folder](device-runs.md#where-run-history-lives) for this run (who held the lock, and the start and end times) and appends one line, lock state included, to `device/runs.jsonl` there, a ledger that is never reset. RTA uses the same record. The Rooibos runner needs it too because of [#800](https://github.com/jellyrock/jellyrock/issues/800): a Rooibos test that used the shared demo server went red when a run crossed the top of the hour, and the server reset under it. The record's time window shows that. It also keeps each suite's wall time, read from the console as the suite starts. The folder is `out/device/`, not `out/rta/`, so the Rooibos runner never pulls in the RTA client. Details: [`device-runs.md`](device-runs.md#one-record-directory-per-run-kind).

Each ledger line carries an `outcome` from `RUN_OUTCOMES` in [`scripts/run-record.js`](../../scripts/run-record.js): `passed`, `failed`, `interrupted`, `blocked`, `stopped-early` or `crashed`, where `crashed` is the default when nothing closed the run. The Rooibos runner leaves a run whose build never started open, so it is `crashed` too. Only `passed` and `failed` reached a verdict and count as evidence about the app. The others never did, so a flake rate leaves them out entirely; `npm run flake-baseline` applies that split ([`device-runs.md`](device-runs.md#how-a-flake-baseline-chooses-and-why)).

### Agents run the suites too

The `test:` scripts need no IDE, so an agent runs them the same way a person does. The runner reads `ROKU_IP` and `ROKU_PASSWORD` from the checkout's gitignored `.env`, then from the per-user `~/.config/jellyrock/env` ([`env-config.cjs`](../../scripts/lib/env-config.cjs)). The TDD guide covers the fallback to VS Code's `brightscript.debug.*` settings.

`ROKU_PASSWORD` is one device's developer password, so changing `ROKU_IP` alone does not reach a different Roku. CI's device password exists only as a CI secret. With the wrong password, the sideload fails with a `401 Unauthorized`, after the lock is taken.

Before saying no device is available, run `npm run device:check`. When the runner cannot reach the device it exits with an error, and that is what to report: a fix is never called tested when only the build passed. A VS Code BrightScript debugger attached to the device makes the sideload fail; say so instead of retrying. The rules are in [`tests/CLAUDE.md`](../../tests/CLAUDE.md).

## Known cruft

Tracked in [`tech-debt.md`](tech-debt.md): `rooibos-setup-not-per-test`, the suites that still build mutated state in `setup()`.
