# Rules for `tests/rta/`

On-device **RTA functional tests** (roku-test-automation): Node ESM under Vitest that drives a real Roku from the dev machine over ECP and ODC. [docs/dev/rta-tests.md](../../docs/dev/rta-tests.md) is the how-to.

**This is not Rooibos.** The `tests/` rules for Rooibos don't apply here: this is Node under Vitest, not BrightScript compiled into the app. Don't put `.spec.js` files under `tests/source/**` (that tree is compiled as BrightScript); RTA tests live here.

## ⭐ The north star: establish the state that makes an action or a read meaningful, before doing it

If you remember one thing when writing or editing an RTA test, remember this. It is the largest single source of flakes in this suite, and each instance first looked like an app bug: a key pressed while the app swallows input, a read taken before the data arrived, an action from a position the app ignores, or a walk that pressed again on a stale read.

**The tell:** a timeout that blames a component ("tile not found", "screen never loaded") when the real cause is that the test acted before the app could respond. If a failure says something is missing, ask whether it was ever asked at a moment it could have answered.

How `lib/` code establishes that state (the four shapes, the walks and the gates) is in [`lib/CLAUDE.md`](lib/CLAUDE.md#establish-state-before-you-act).

## Layout

- `config.js`: `RTA_CONFIG` (demo server, hero movie, seek position, locales), shared with the store screenshot generator.
- `screens.js`: the screen registry (`SCREENS`), the single source for both the tests and the screenshots. Add a screen here.
- `areas.js`: where specs and probes live, and the named groups of specs a run can select.
- `known-failures.json`: failures a run can hit that are tracked already, each pointing at its followup or issue.
- `capture.js`: the `RTA_CAPTURE` raw-capture helper.
- `setup/`: the Vitest global and per-worker setup, the spec order and the reporters.
- `specs/`: the Vitest specs. Screens run in a `for` loop over `SCREENS`, not `it.each`, so a case that depends on content can skip itself at run time.
- `probes/`: throwaway device questions that `npm run rta:probe` runs.
- `demos/`: hands-free video-capture takes (`npm run demo`) for marketing and PR demos, against the public demo server only: the runner refuses any other host. `run.mjs` owns the privacy-safe lifecycle (snapshot, record, restore and relaunch); each `takes/*.js` declares only its choreography. These are not tests.
- `lib/`: the harness, with its own [rules](lib/CLAUDE.md). `verbs` (the verbs and conditions specs use) and `screens/` (one object per screen) are what a spec imports. Beneath them: `driver` (environment, deploy, relaunch), `steps` (press, reads, `waitFor` and the shared waits), `nav` (per-screen navigation), `launch` (`startFrom()`), `seed` (registry seeds), `registry` (snapshot and verified restore), `jellyfin` (demo server REST), `arrange` (state the remote cannot reach), `failRequests` (requests made to fail or slow), `diagnostics` (the failure dump and `FAILURE_KINDS`), `timeout` (a bound on a promise that may never settle), `home-list` (Home's active row list), `bench` (a measurement spec's bench node), `census` (the leak census and the screen-swap check), `resolution` (the node-resolution audit), `step-timing` (where each test's time goes), `user-select` (the user-select screen's readiness), `still-titles` (titles held still for a shot), `ink` (where overhang ink sits in a capture), `fixture-contract` (bounds the demo fixtures must meet), `syncPlayFixture` (SyncPlay server calls) and `soak-mix` (the SyncPlay stress mix). The run record the harness writes into (directories, lifecycle, ledger, summary) lives in [`scripts/run-record.js`](../../scripts/run-record.js), shared with the Rooibos runner and knowing nothing about devices.

## Rules

- **A spec drives the device through screens and verbs** ([`lib/verbs.js`](lib/verbs.js), [`lib/screens/`](lib/screens/index.js); [ADR 0069](../../docs/adr/0069-rta-verbs-and-screen-objects.md)), so it reads as what a viewer does. `no-restricted-imports` in `eslint.config.js` bans the transport (`driver.js`'s transport names included), `steps.js` and `nav.js` in a spec or a probe; an exception is a disable comment on the import line that says why.
- **To ask the device a question, write a probe, not a throwaway spec.** `npm run rta:probe -- <name>` runs `tests/rta/probes/<name>.probe.js` through the runner ([rta-tests.md](../../docs/dev/rta-tests.md#probe-the-device)), because a file left in `specs/` can be committed, and the ledger counts it as a real run.
- **Run `npm run test:rta` to check for navigation and screen regressions** after touching `tests/rta/`, `scripts/capture-screenshots.js`, or app navigation and screens. It needs a device and `.env` (`ROKU_IP`, `ROKU_PASSWORD`); run `npm run device:check` first, and if the probe fails, say so: don't claim a pass.
- **CI runs this suite only on a push to a release branch, or by hand** ([`rta-functional-tests.yml`](../../.github/workflows/rta-functional-tests.yml)), because there is one CI device and a full pass is long. So your local run is the only feedback a PR gets; a regression you miss surfaces at release, after several merged PRs, where it is much harder to bisect ([`rta-tests.md`](../../docs/dev/rta-tests.md#when-ci-runs-it)).
- **A failure a run marks `known:` is tracked already.** Read its followup or issue before debugging it; add an entry when you triage a recurring one ([rta-tests.md](../../docs/dev/rta-tests.md#known-failures)).
- **Use `npm run test:rta:capture` (or `RTA_CAPTURE=1`) to see the screens** when changing or designing UI: it writes `out/rta-captures/<screen>.png`. The OSD's video plane is black there, as expected; the polished store images come from `screenshots:capture`.
- **An ordering assertion over `indexOf` or `findIndex` must also check its operands were found,** because `-1` is less than every real index. `jellyrock-tests/ordering-asserts-presence` ([rule](../../scripts/lint/eslint-rules/ordering-asserts-presence.js)) gates this across `tests/**/*.{test,spec}.js`, this directory's `*.test.js` files included, with no escape hatch: add `expect(haystack).toContain(needle)`, or `expect(idx).toBeGreaterThan(-1)` for a `findIndex`.
- **A spec that measures across a journey must assert the journey happened,** because a number taken over an app sitting still reads as coverage. Record a phase failure instead of throwing when the sample series is the deliverable, then assert the recorded failures are empty after the artifact is written. A quiet, unexpectedly low measurement is the signature: suspect the driving before you believe the number.
- **Preconditions before actions and reads:** see [the north star](#-the-north-star-establish-the-state-that-makes-an-action-or-a-read-meaningful-before-doing-it).
- **Check an assertion that depends on content against the demo server's actual content before writing it, and make it throw when it verified nothing.** The demo library is small and shrinks, and an assertion keyed on content it never has passes forever while reading as coverage. Query the server first (`getJson` in `lib/jellyfin.js`), then assert, with a `verified` counter that throws at zero.
- **After any registry write, relaunch with `hardRelaunch()`, not `relaunch()`,** because the app reads the registry only when it starts, and `hardRelaunch()` is the path that confirms a cold start: it waits for the app to exit before launching it, while `relaunch()` confirms nothing. A seed the app never read shows up as dozens of unrelated timeouts, not as a seed error. Keep calling `assertSeedTookEffect()` (in `lib/seed.js`), and pass it the `landing` a `seedLibraryLanding()` returned, since `server` alone can't tell two Home seeds apart. The same rule holds in `scripts/capture-screenshots.js`, where the failure silently captures the wrong library into the store set.
- **A spec whose tests share a start uses `startFrom()`** ([`lib/launch.js`](lib/launch.js)), because a cold start costs seconds per test. It restarts only when the start, the registry, a test hook or the hour changed on a server that resets hourly, the last test failed, or the last test ended on a sign-in view (`SIGN_IN_VIEWS`), where Back can sign the device out; otherwise it returns to Home with Back and checks focus is on Home's first row. Registry keys the app reads on use (`LIVE_REGISTRY_KEYS`, each with its reason) are put back instead of forcing a restart, and a key goes on that list only with the app code that reads it named. A test that changes server-side state the app caches calls `invalidateLaunch()`.
- **Seeds write the real `JellyRock` registry,** not `test-*` sections, because the app reads real keys to pick a screen. This is the accepted exception to the `tests/CLAUDE.md` `test-*` rule, which governs in-process Rooibos tests.
- **Never put the device-registry lifecycle in a spec.** Specs seed; [`scripts/rta-run.js`](../../scripts/rta-run.js) snapshots the whole registry before any seeding, runs Vitest as a child, and hands the restore and its verification to a helper outside its process tree, on Ctrl-C and a kill too, because a per-spec `afterAll` never runs on a killed process and Vitest exits too soon after its own SIGINT for a restore to finish. A new RTA entry point snapshots through `lib/registry.js` from the main process.
- **Build flavor:** tests run against the dev build (`npm run build`); store screenshots use prod (`build:prod`). Never use `build:prod` for a path that needs source maps or logs for debugging.

## Where the rest lives

- [`lib/CLAUDE.md`](lib/CLAUDE.md): the rules for code under `lib/`.
- [`docs/architecture/rta-harness.md`](../../docs/architecture/rta-harness.md): why the harness is shaped this way, the inventories its gates check, and the incidents behind the rules.
- [`docs/dev/rta-tests.md`](../../docs/dev/rta-tests.md): how to run, read and debug the suite.
- [`docs/dev/syncplay-soak.md`](../../docs/dev/syncplay-soak.md): the SyncPlay stress and soak runs.
- [`docs/architecture/device-runs.md`](../../docs/architecture/device-runs.md): why the device lock, the run records and the registry restore are shaped as they are.
- [`docs/admin/rta-ci.md`](../../docs/admin/rta-ci.md): how CI runs the suite, and its runbooks.
