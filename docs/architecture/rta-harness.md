---
topic: rta-harness
related-files:
  - tests/rta/lib/steps.js
  - tests/rta/lib/nav.js
  - tests/rta/lib/verbs.js
  - scripts/rta-run.js
  - scripts/lint/rta-capability-coverage.cjs
  - scripts/lint/rta-wait-inventory.js
  - scripts/lint/eslint-rules/rta-wait-justified.js
  - scripts/lint/eslint-rules/rta-sleep-budgeted.js
last-reviewed: 2026-12-22
---

# The RTA harness

Why the on-device test harness in `tests/rta/` is shaped the way it is, for someone changing its design: why every wait polls, why the surviving sleeps stay, which loops sit outside `waitFor`, how the ODC client is configured, which of its methods the suite uses, how a run reaches the device, how a screen reports it settled, and the incidents behind the rules. The device lock, the run records and the registry restore, which every device suite shares, are in [`device-runs.md`](device-runs.md). Two gates read the inventories on this page, so keep their markers. The rules for writing a spec are in [`tests/rta/CLAUDE.md`](../../tests/rta/CLAUDE.md), and the rules for code under `tests/rta/lib/` in [`tests/rta/lib/CLAUDE.md`](../../tests/rta/lib/CLAUDE.md).

## Why every wait polls

`roku-test-automation` ships a field observer (`onFieldChangeOnce`), and this harness polls instead. That departs from the library's documented practice, so the standing bar is that **every wait either follows that practice or says why it departs**. "It works" is not a reason; "the library's primitive is wrong here because X" is.

The failure being guarded is quiet. **A poll can only miss a state that is a one-shot pulse,** entered and left inside one interval. Such a wait doesn't fail loudly, it fails rarely, and the timeout blames whatever it watched rather than the wait that sampled between frames. That is the symptom [#785](https://github.com/jellyrock/jellyrock/issues/785) recorded as unattributable, and why "it passes" doesn't count as evidence.

Each category below carries its reason. `FN`, `ABS` and `ACT` are properties of the call and prove themselves from the syntax; the rest are properties of the field or of focus. The token opening each row is the gate's category name and is what `npm run lint:rta-waits` keys on: the label beside it can be reworded, the token is a contract.

<!-- rta-wait-inventory:start -->

| Category | Why a poll, not an observer |
|---|---|
| `FN` Function `keyPath` | ODC observes a **field**. `getChildCount()` and `subtype()` are calls, not fields, so the primitive can't apply. |
| `ABS` Waits for absence | The node is gone, and a departed node has no field left to observe. This is `waitDialogClosed`, whose JSDoc carries the argument for the dialog-dismiss sites that route through it. |
| `ACT` `action:` retry loops | The re-press on each tick **is** the mechanism (see `resendDroppedKeys`). An observer would sit and watch for a key that never landed. |
| `SETTLE` Plain field settle | The primitive could apply; it is ruled out below. |
| `DYN` Dynamic `keyPath` | `scrollFocus`, whose `keyPath` is its caller's, and `waitHome`'s settle gate, whose list id is resolved at run time. Syntax can't classify them, so each carries a rule disable naming the reason, and the argument lives in its docblock. |
| `FOCUS_INSIDE` Focus containment (`waitFocusInside`) | ODC has no "observe global focus" primitive. Its requests offer `getFocusedNode`, `hasFocus` and `isInFocusChain`, all reads, and one observer, `onFieldChange`, which needs a node `keyPath` and a field name and so can't express "wherever focus now is". |
| `FOCUS_SUBTYPE` Focus containment by subtype (`waitFocusInHomeContent`) | No primitive, as above. A separate row because the question differs: Home's content is whichever of `HomeRows` and `FavoritesRows` the selected tab put in the scene, so it can't be asked by container id at all. |
| `FOCUS_IDENTITY` Focus identity (`waitFocused`) | No primitive, as above, and focus stays where it landed until the next key. There is no pulse to miss. |

<!-- rta-wait-inventory:end -->

*(`npm run lint:rta-waits -- --json` prints how many waits each category has today. `FOCUS_IDENTITY` counts sites that call `waitFocused` directly: the calls inside `waitFocusInside` and `waitFocusInHomeContent` are those rows' implementations.)*

**[`npm run lint:rta-waits`](../../scripts/lint/rta-wait-inventory.js) checks that every category has a row and that no row names a category that doesn't exist.** It imports `classifyWait` from the `wait-justified` rule and runs ESLint with the repo's config, so the categories can't disagree with the gate. The doc carries no counts because a hand-kept count was wrong several times before the gate. Add a category and the check fails until its row exists.

### The plain-field waits, and the gate that keeps them honest

These are the waits an observer could serve, so they need the real argument. Each target field was read in the app source, and **none is a one-shot pulse.** Each is either:

- **terminal**, held until the next user action (`#osd.visible`, `#jrDialog.sections`, `#videoTitle.text`, the focus-index fields), or
- **recurrent**, entered again if a tick misses it. `state` is the one case: Roku's `Video.state` returns to `playing` after a rebuffer, so it is not terminal, but a tick that misses it gets another chance.

Two looked like animations a poll could sample between frames, and neither is: `#buttonBorder.blendColor` is assigned directly on focus change ([`TextButton.bs`](../../components/ui/button/TextButton.bs)) with no interpolator, and `#scrollContent.translation` is a direct assignment too ([`OverviewDialog.bs`](../../components/OverviewDialog.bs)).

**The one real pulse in the suite is `loadState === 'skeleton'`,** and it is not waited for bare: `genre-skeleton.spec.js` widens the window first through the `rtaSkeletonHoldMs` hook ([`LoadItemsTask2.bs`](../../components/ItemGrid/LoadItemsTask2.bs), compiled only under `ENABLE_RTA`). Widening the window in the app beats observing it from the harness, because it keeps one answer to "how do we wait".

**This is gated.** `jellyrock-rta/wait-justified` ([`rta-wait-justified.js`](../../scripts/lint/eslint-rules/rta-wait-justified.js)) fails `lint:js` on a `waitFor` it can't place. It proves `FN`, `ABS` and `ACT` from the syntax, but "this field is not a pulse" is a fact about how the app writes the field, so it ratchets on the **field**, not the call site: a `keyPath` in `VERIFIED_SETTLE_KEYPATHS` inherits its check, and one not there trips the gate. Another `#osd.visible` wait costs nothing; a wait on a field nobody has read the app source for is exactly when the check is owed, and that is when it fires. A wait whose `keyPath` is a run-time value can't be classified: its reason goes in the owning helper's JSDoc, and the call site disables the rule with that reason. The gate covers [`scripts/capture-screenshots.js`](../../scripts/capture-screenshots.js) too, since it uses the same `waitFor` on the same device.

## Why the surviving sleeps are not arbitrary waits

`roku-test-automation`'s README says arbitrary waiting "is almost never needed", and [the north star](../../tests/rta/CLAUDE.md#-the-north-star-establish-the-state-that-makes-an-action-or-a-read-meaningful-before-doing-it) says never to cover a flake with a fixed `sleep`. So every `sleep()` either has no signal to gate on, or it is a defect.

**Many are not waits at all.** A `sleep` inside a bounded loop that exits on its own predicate is a poll tick: it sets the sampling rate and nothing else. [`lib/steps.js`](../../tests/rta/lib/steps.js), which owns every wait primitive, has sleeps but no arbitrary waits.

The bare ones fall into seven categories:

| Category | Why no signal was available |
|---|---|
| Paint or texture settle | A `waitFor` gate has already passed, and this waits for **pixels**. Content readiness is `waitSettled()` on the screen ledger's `rtaReady` field (compiled under `readiness`, on in test and screenshot builds; see [How a screen reports it settled](#how-a-screen-reports-it-settled)), and the navs' paint sleeps gave way to the image check. Every capture and list-dialog wait also asks the app which images on screen are still loading (`waitImagesPainted()` in [`lib/images.js`](../../tests/rta/lib/images.js)), and so does every screen test, in warning mode (`settleImages()`); no field reports it, so the scene answers through `callFunc` in RTA builds. The `cellLoad*` counters cover grids only, are compiled under `perfTiming`, and `build:prod` forces them off. The check also asks each backdrop component (`BackdropFader`, `PresentationBackdrop`), which loads at opacity 0 and fades in, whether it has settled. |
| Timer window | Waiting out a period to prove a **non-event**. A non-event is checked with `see(condition, { for })` where a condition can name the state that must hold, as [`deeplink.spec.js`](../../tests/rta/specs/deeplink.spec.js) does after Back from the player; a bare sleep is left only where no condition can. The only signal would be the thing being disproved, and a dialog that must survive its own auto-hide can't be gated on the timer under test. |
| App lifecycle | [`lib/driver.js`](../../tests/rta/lib/driver.js)'s `bootMs` and `exitMs`, in `relaunch()`, the deploy and `hardRelaunch({ timing: 'fixed' })`. Those also run against builds with no on-device component, where nothing can be polled. The default `hardRelaunch()` has signals for each step (ECP, the port, the scene, the landing screen) and waits on those instead. |
| Measurement window | The wait is the quantity being measured (a baseline phase, an extras-launch window, `navGridScroll`'s rest before and drain after its timed scroll). Gating it would change what is measured. |
| Async teardown | `retainedAfter` in `leaks.spec.js`: no app field reports that the teardown the last Back started has finished. |
| Server-side delay | `newViewer()` in [`viewer.js`](../../tests/rta/lib/viewer.js): Jellyfin announces a watch data change after a delay, and its process exits when the account is gone by then. No client can read whether an announcement is still due, so the old account is switched off and the delay is waited out before it is deleted. |
| Demo footage | `hold(ms, label)` in [`demos/run.mjs`](../../tests/rta/demos/run.mjs) is a beat in the shot list, not a wait on app state, and not a test. |

### The gate

`jellyrock-rta/sleep-budgeted` ([`rta-sleep-budgeted.js`](../../scripts/lint/eslint-rules/rta-sleep-budgeted.js)) holds the bare sleeps to a declared count per file (its `BUDGETS` table); a file with no entry has a budget of zero. Poll ticks prove themselves from the syntax and are never counted.

**Why a count rather than a tag on each site.** The sibling rule ratchets on the field because "this field is not a pulse" is reusable: check `#osd.visible` once and every wait on it inherits the check. An arbitrary wait has no such key: the argument belongs to the call site's purpose, and most sites are anonymous spec arrows with no stable name. A `// sleep: <category>` tag on each would be the same per-site annotation the plain-field waits rejected, saying nothing a reader of the code needs. A count can't say which argument a site claims (the table above does that per category), but it makes adding an arbitrary wait a deliberate act with a second file to edit and a diff a reviewer sees. That is the failure being guarded: a covering `sleep(2000)` and a real paint settle are the same three tokens, and review can't tell them apart.

**The match is exact, not a ceiling.** Removing a sleep fails the rule until the budget is lowered, emptying a file included, so the table stays an inventory instead of drifting upward into permission.

## The loops that are not `waitFor`, and why

`waitFor`, `waitFocused`, `scrollFocus` (and the `steppedWalk` it runs), `waitCellsQuiet` and `waitRowsSettled` are the polling layer, so the question doesn't apply to them. The loops below sit outside `waitFor`, and so outside `jellyrock-rta/wait-justified`, so each needs its reason written down.

The reasons are structural. `waitFor` polls one `keyPath`, on ODC, and throws through `diagnosedError`, which reads the device to attach a state dump. A loop that breaks any of those three can't use it.

| Loop | Why not `waitFor` |
|---|---|
| `findHomeLibraryTile` ([`lib/nav.js`](../../tests/rta/lib/nav.js)) | A multi-read **scan**: several reads per tick over a tree that changes under it, with a third exit for real ambiguity. `waitFor` polls one `keyPath` and has two outcomes. |
| `focusDetailRow` ([`lib/nav.js`](../../tests/rta/lib/nav.js)) | The same scan shape. |
| `waitMediaPlaying` ([`lib/steps.js`](../../tests/rta/lib/steps.js)) | Reads the OS media player over **ECP** (`ecp.getMediaPlayer()`). There is no `keyPath` because there is no node. |
| `stopPlayback` ([`lib/steps.js`](../../tests/rta/lib/steps.js)) | It reads the app's active routed view and presses Back while that is a player view. That is a read-then-act loop, not a wait for one `keyPath`. It does not throw on purpose: it is cleanup on the way out of a step that already passed or failed, and a throw here would replace a real failure with a teardown one. `waitFor` always throws. |
| `waitSceneAnswering` ([`lib/driver.js`](../../tests/rta/lib/driver.js)) | Polls for the scene answering at all, before the app has a screen. `diagnosedError` reads the device, so its diagnostic would fail on the same condition and bury the real message. |
| the `gaaProbeResult` poll ([`specs/gaa-thread-scope.spec.js`](../../tests/rta/specs/gaa-thread-scope.spec.js)) | Polls the return value of a `callFunc`, a Task's own state, not a field. |
| the bar-and-state sampler ([`specs/syncplay-controls.spec.js`](../../tests/rta/specs/syncplay-controls.spec.js)) | Not a wait: it asserts a condition holds on every sample over a fixed window (the bar stays up and the node is not buffering), so the window ending is the exit, not a state arriving. |
| the settle, bar and fallback-race samplers ([`specs/syncplay-stress.spec.js`](../../tests/rta/specs/syncplay-stress.spec.js)) | Not waits: each round ends in one of three outcomes (`ok`, `frozen`, `paused`), and the window running out is a result to count, not a failure to throw. A `waitFor` throws at the window's end through `diagnosedError`, which would end the run at the first frozen round instead of counting it. The bar sampler records how long the bar took to close, so the time is the measurement. The fallback-race sampler (`raceFallback()`) counts a round whose window ends as missed. |
| `pressRightAndSampleSlide` ([`specs/tab-strip.spec.js`](../../tests/rta/specs/tab-strip.spec.js)) | Not a wait: once `press` confirms the tab took focus, it records every sample of the slide's position and state until the animation stops, timed from before the press, and the elapsed time is the measurement. `waitFor` polls one `keyPath` and keeps only the last value. |
| `startPolling` ([`specs/task-thread-peak.spec.js`](../../tests/rta/specs/task-thread-peak.spec.js)) | Not a wait: a sampler with no exit predicate that collects a series until told to stop. The series is the measurement. |
| `see`'s `for` and `while` ([`lib/verbs.js`](../../tests/rta/lib/verbs.js)) | `for` passes when its window ends, and `while` reads two conditions each tick, so neither is one `keyPath` with one predicate. Both throw through `diagnosedError`. `press`'s `keeps` uses the same window as `for`. |
| `ensureOdcReachable` ([`lib/driver.js`](../../tests/rta/lib/driver.js)) | Polls a raw TCP connect, not ODC: it runs before the registry reads that open a run, to show a component is there to call. Like `waitSceneAnswering`, `waitFor` would have to reach the device to poll and again to diagnose, on exactly the condition being tested. |
| `settleImages` ([`lib/images.js`](../../tests/rta/lib/images.js)) | Polls the return value of a `callFunc` (`readImageReadiness()`), not a field, and must not throw: a screen test in warning mode records a screen whose images did not settle, and a `waitFor` timeout would write a failure record. `waitImagesPainted()` throws on its result through `diagnosedError`. |
| `waitChannelExited` ([`lib/driver.js`](../../tests/rta/lib/driver.js)) | Polls ECP and a TCP connect while the app shuts down, so there is no ODC to read: the component is going away by design, and an ODC call against a closed port crashes the process. It throws a plain `Error` for the same reason. |

A loop with one `keyPath`, one predicate and one reader that throws on timeout belongs in `waitFor`; give it its own `kind` so its failures keep their own bucket (`waitGridLoaded` uses `grid-load-timeout`). Share a loop two specs need instead of copying it: two copies of "wait until the scene answers" once disagreed about whether to throw, so a scene that never answered failed later and blamed the wrong step. Both now use `waitSceneAnswering`, which throws.

**`waitSceneAnswering` replaces `bootMs` only in the default `hardRelaunch()`,** after `ensureOdcReachable` has shown the port open. `relaunch()` and `hardRelaunch({ timing: 'fixed' })` keep sleeping, because they also run against `ENABLE_RTA=false` builds, where ODC never answers and polling would burn the whole timeout on every call instead of sleeping once.

## Why the ODC transport config is left unset

[`lib/driver.js`](../../tests/rta/lib/driver.js)'s `setupRtaEnv()` gives the device entry only `host`, `password` and `screenshotFormat`. The library's three transport settings, `defaultTimeout`, `timeoutMultiplier` and `disableCallOriginationLine`, stay unset, and the last one must.

**`disableCallOriginationLine` stays off; it is not a deferred optimization.** The library builds an `Error` per request to capture a stack, and that buys what this suite needs: on a failed request the client rejects with that error, so the stack names your call site instead of the library's async internals. Turning it off would trade attributable failures for about a microsecond and a half per request (measured 2026-09-09). Read any capability list that calls it a pending win as already answered: no.

**`defaultTimeout` and `timeoutMultiplier` have no value worth setting.** Unset, every request gets a 10 s ceiling, far above a healthy round trip (a few milliseconds on `.177`, measured 2026-08-12). Raising it only delays a failure no run has recorded; lowering it is not a question per device, which is what `timeoutMultiplier` is for. And the failure that does take a device out, described at `REGISTRY_READ_TIMEOUT_MS` in [`registry.js`](../../tests/rta/lib/registry.js), is a socket handshake that never settles, while the timeout wraps the request. Neither setting reaches it.

**What does reach it sits outside the config, in two pieces covering different halves.** Neither is enough alone, so don't delete one on the strength of the other:

- `ensureOdcReachable` ([`lib/driver.js`](../../tests/rta/lib/driver.js)) refuses to make the registry reads that open a run until a raw TCP probe finds the component. It is the only thing that handles the common case: a connect RTA can't complete rejects a promise the library then orphans through its own unattached `.finally()` (in `OnDeviceComponent.setupClientSocket()`), and an unhandled rejection is a hard `exit 1`, even for a caller that awaits and catches (measured 2026-09-06). Our code can't reach the orphan, so no `try`/`catch` or `withTimeout` fixes it: the call must not be made. [`scripts/lib/odc-probe.js`](../../scripts/lib/odc-probe.js) has the mechanism and the control that proved it.
- `REGISTRY_READ_TIMEOUT_MS` ([`lib/registry.js`](../../tests/rta/lib/registry.js)) then bounds the read itself, because the probe answers "is the port open" and the hang happens with the port open (measured 2026-09-09: the probe answered `true` at once against a socket that accepts and never replies, while the ODC call beside it was still pending).

**The 10 s ceiling is longer than some of the waits that contain it.** `waitFor` checks its deadline at the top of a tick and then awaits a read the loop doesn't bound, and many waits have budgets of 5 or 8 s. So one request that times out can outlast the whole wait, and a `waitFor(…, {timeout: 5000})` can report `waitedMs: 10500`. That is two layers keeping their own clocks, not a broken wait, and the message says which one moved: a read that didn't complete is counted and named (`readErrors=n`). It stays as it is because no run has recorded such a timeout, and a ceiling low enough to fit the shortest wait would be a guess with no device baseline behind it.

A few calls set their own timeout: `readIdentity` in [`scripts/measurement-guard.js`](../../scripts/measurement-guard.js) at 5 s, and the bench specs' long `callFunc`s at 10 to 30 s. Every other ODC call runs on the 10 s default.

## The ODC capability inventory: what we use, and why we don't use the rest

`roku-test-automation`'s client exposes the public methods on `OnDeviceComponent` listed below, and this suite calls a few of them. The bar: *an unused primitive is fine with a recorded reason, and a defect without one.* "We never needed it" is a reason; silence is not.

**It is gated.** `npm run lint:rta-capabilities` reads the method names from the installed `client/dist/OnDeviceComponent.d.ts` and fails if any is missing from the block below, or if a table row names a method the library no longer ships. The second direction matters most: the library once removed `getNodeReferences` for `getNodesInfo`, which is how an inventory written once drifts into fiction.

<!-- rta-capability-inventory:start -->

### Used

| Primitive | Where, and what for |
|---|---|
| `getValues` | The batch reader every wait goes through (`getVals`, `getActiveVals`). A `keyPath` that doesn't resolve comes back `found: false` instead of failing the batch, so one fixed request set covers every screen. |
| `getValue` | Single reads in [`lib/driver.js`](../../tests/rta/lib/driver.js) and [`lib/steps.js`](../../tests/rta/lib/steps.js) where there is one `keyPath`. |
| `getFocusedNode` | Every focus predicate (`focusIsInside`, `waitFocused`, `focusIsInHomeContent`) and the failure dump. |
| `callFunc` | The bench and probe specs' harness node, through `mountTaskLedgerBench()` in [`lib/bench.js`](../../tests/rta/lib/bench.js), the manager and queue setup in [`lib/syncPlayFixture.js`](../../tests/rta/lib/syncPlayFixture.js), the transport actions in [`lib/screens/videoPlayer.js`](../../tests/rta/lib/screens/videoPlayer.js), `activeScreenHasPageMenu` ([`lib/nav.js`](../../tests/rta/lib/nav.js)), which asks the screen on show for its page entries before the gear is pressed, and `readImageReadiness()` ([`lib/images.js`](../../tests/rta/lib/images.js)), which asks the scene which images on screen are still loading, and `stillTitles()` ([`lib/still-titles.js`](../../tests/rta/lib/still-titles.js)), which asks the scene to hold every scrolling label still before a shot. |
| `setValue` | Arranging state the app can't be walked into: [`lib/nav.js`](../../tests/rta/lib/nav.js), [`lib/failRequests.js`](../../tests/rta/lib/failRequests.js) (requests made to fail), `dialogs.spec.js`, `genre-skeleton.spec.js`. |
| `createChild` / `removeNode` | The bench and probe specs create a measurement node under the scene and remove it again, in pairs, through [`lib/bench.js`](../../tests/rta/lib/bench.js), since a node left behind would read as an app leak in the leak gate. `capture-screenshots.js` creates one too, and `withHeldImage()` in [`lib/arrange.js`](../../tests/rta/lib/arrange.js) adds a Poster whose image never arrives until the test lets one through, for `image-readiness.spec.js`. |
| `readRegistry` / `writeRegistry` / `deleteRegistrySections` | [`lib/registry.js`](../../tests/rta/lib/registry.js)'s snapshot and verified restore, [`lib/seed.js`](../../tests/rta/lib/seed.js)'s session seeds, and a few specs that set or read one key (`dialogs`, `still-watching`, the playback specs). |
| `getRootsCount` / `getAllCount` | The leak gate's two censuses, read through `nodeCensus()` in [`lib/census.js`](../../tests/rta/lib/census.js) (`specs/leaks.spec.js`). `getRoots()` is asserted; `getAll()` is recorded but not asserted, and that file says why. |
| `storeNodeReferences` | [`lib/resolution.js`](../../tests/rta/lib/resolution.js)'s node-resolution audit (one whole-scene census per audited read, behind `RTA_AUDIT_RESOLUTION=1`, report-only), and `assertOneScreenShowing` ([`lib/census.js`](../../tests/rta/lib/census.js)), one census per screen in `screens.spec.js`, which throws unless the router shows exactly one view; and `readUserSelect` ([`lib/user-select.js`](../../tests/rta/lib/user-select.js)), which includes `RowList` cells to read each user tile's `#profileImage` Poster, since a `RowList`'s cells have no `keyPath`. |
| `writeFile` | `capture-screenshots.js` pushing an image to the device: the only device filesystem call this repo makes. |

### Evaluated and rejected

These look like they should be used. Each was tried or read against the device and turned down for a reason.

| Primitive | Why not |
|---|---|
| `focusNode` | Teleports focus, skipping the key handler a viewer's remote exercises. `no-restricted-syntax` bans it; see [Focus is walked, never teleported](../../tests/rta/lib/CLAUDE.md#focus-is-walked-never-teleported). |
| `onFieldChangeOnce` | The library's observer primitive and the obvious answer to "why poll?". Ruled out per category in [Why every wait polls](#why-every-wait-polls); decision `rta-waits-poll-not-observe`. |
| `isInFocusChain` / `hasFocus` | Both resolve through the same recursive id lookup, which a suspended Home's hidden `OptionsSlider` wins, so `isInFocusChain` is wrong at the `#options` site. `focusIsInside` answers locally, off the `keyPath` the focus read already returned, with no extra round trip. |
| `disableScreenSaver` | Declined in favor of detecting a running screensaver in the failure dump. It adds a hidden `Video` node whose effect outside the render tree was never measured, must be sent again after every relaunch, and would delete the signal the dump reports. Decision `rta-screensaver-detect-not-suppress`. |
| `isShowingOnScreen` | Looks made for the resolution audit and answers quickly, but **hung indefinitely on one probe run with no cause found**. The `storeNodeReferences` census carries `visible` and `opacity` anyway, so it would add nothing but an unexplained hang in the wait path. |
| `getNodesWithProperties` | Needs a prior whole-tree `storeNodeReferences` walk and returns `nodeRefs`, never the `[row, col]` a focus walk needs. |
| `getNodesInfo` | Its purpose is field-type introspection for the VS Code SceneGraph Inspector, and a field's declared type is in the app's own XML. Worse, it dumps every field: on `.177` (2026-09-08) it returned `m.global.user`'s `authToken` with its live value, and expands node-valued fields one level. That is the whole-node read [`lib/diagnostics.js`](../../tests/rta/lib/diagnostics.js) refuses, because `runs.jsonl` is never reset. `getValues` covers batch reads without it. |

### Not applicable

Grouped, because the argument is per family.

**Device filesystem: `createDirectory`, `deleteFile`, `getDirectoryListing`, `getVolumeList`, `readFile`, `renameFile`, `statPath`.** These address the device's storage, not the SceneGraph. The suite asserts UI state; its one filesystem need, pushing a screenshot to the device, is `writeFile`. Artifacts are written on the dev machine by [`scripts/run-record.js`](../../scripts/run-record.js).

**Responsiveness testing: `startResponsivenessTesting`, `getResponsivenessTestingData`, `stopResponsivenessTesting`.** Undocumented in the library README, and the repo already has a measurement stack (`scripts/measure*.js`, the task-ledger benches, the app's own instrumentation) whose numbers compare across the historical record. A second, undocumented one would fork that record.

**Node-reference lifecycle: `assignElementIdOnAllNodes`, `deleteNodeReferences`, `convertKeyPathToSceneKeyPath`.** The audit takes its census under one fixed `nodeRefKey` (and `assertOneScreenShowing` under its own, `screenSwap`), and the device replaces that array on each call, so references can't pile up and there is nothing to delete between censuses. A census left holding nodes does not inflate the leak gate's roots count (measured on `.177`, 2026-09-08), because it walks from the scene and can capture only parented nodes, which `getRoots()` excludes. It doesn't cover a census taken while a view is open and the view then closed, which would leave an unparented node in the array; the leak gate prevents that ordering with the `hardRelaunch()` at the head of each measurement and a walk that ends on Home. **If the audit is ever asserted on, or its census budget is raised so it can run out mid-walk, `deleteNodeReferences` becomes owed.** `assignElementIdOnAllNodes` serves `base: 'elementId'`, which nothing here uses, and `convertKeyPathToSceneKeyPath` converts `appUI` paths, which nothing here produces.

**Coordinate hit-testing: `findNodesAtLocation`.** Answers "what is at x,y". A Roku is driven by a directional remote, not a pointer, so a test asserting by screen position would assert something no user can do and break on every layout change.

**Component-private state: `getComponentGlobalAAKeyPath`, `setComponentGlobalAAKeyPath`.** These read and write a component's own `m`. Coupling assertions to private state is the opposite of the north star: a test that reads `m` passes on a component whose declared interface is broken. `m.global` is different and is used through `getValue` and `setValue`: it is a declared surface the app owns.

**Client and transport lifecycle: `cancelRequest`, `setSettings`, `shutdown`, `getServerHost`.** The client drives these itself: `setSettings` is part of RTA's handshake after connecting, `cancelRequest` backs its request bookkeeping, and `getServerHost` reports a host we configured. [`scripts/rta-run.js`](../../scripts/rta-run.js) ends a run by process exit after restoring the registry, so the suite never calls `shutdown`.

**Whole-registry deletion: `deleteEntireRegistry`.** Never issued. `lib/registry.js` restores by explicit section with `APP_OWNED_KEYS` kept out, and a blanket wipe once destroyed a device's registry beyond recovery, since no run record holds the registry as it was before the run. The narrower `deleteRegistrySections` is what restore needs.

**Repeating observer: `onFieldChange`.** The repeating sibling of `onFieldChangeOnce`, retired by the same argument (see [Why every wait polls](#why-every-wait-polls)), and further still from polling, since a repeating observer also has to be torn down.

**Redundant with a cheaper read: `isSubtype`, `getApplicationStartTime`.** `isSubtype` answers about one node per request, while `subtype()` is a function `keyPath` that rides inside an existing `getValues` batch: `homeListId()` reads it off both candidate ids in one round trip, which would cost two `isSubtype` calls. `getApplicationStartTime` exposes `roAppManager.getUptime()` for performance work the app's instrumentation and `bootMs` already cover; it is the one entry here with a plausible future use, if boot timing ever needs the device's own clock.

**Node surgery: `removeNodeChildren`.** The bench specs own one node each and remove it whole with `removeNode`. Stripping a node's children while leaving it in the tree is an app operation, and this suite doesn't reach into the app's structure to do it.

<!-- rta-capability-inventory:end -->

## How a run reaches the device

What happens between `npm run test:rta` and a spec's first read. Why a run owns the registry, the device lock and the run records is in [`device-runs.md`](device-runs.md).

- **Deploy.** `device.deploy({ injectTestingFiles: true })` stages the build, sets `bs_const ENABLE_RTA=true` and `readiness=true` (the production build arrives with it off) and adds the on-device component, which `source/main.bs` creates at boot under `#if ENABLE_RTA`. It works for dev and prod builds. [`scripts/rta-run.js`](../../scripts/rta-run.js) deploys once per run, before Vitest starts. The manifest rewrite happens on every deploy, outside `injectTestingFiles`, so `injectTestingFiles: false` gives an `ENABLE_RTA=true` build with no component. A build without RTA needs a `beforeZipCallback`, which is what `deployBuild`'s `enableRta` parameter in [`driver.js`](../../tests/rta/lib/driver.js) is for.
- **Per worker,** `tests/rta/setup/env-setup.js` (Vitest `setupFiles`) configures the RTA clients from `.env`.
- **Querying nodes by property needs a reference store.** `odc.getNodesWithProperties` and `getNodesInfo` read the snapshot `odc.storeNodeReferences()` builds; without it they fail with `Invalid value supplied for 'nodeRefKey' param`. Call `storeNodeReferences()` before and `deleteNodeReferences()` after, and remember nodes created later are not in the snapshot. In a one-off script, asserting on the server response that fed the screen is often simpler.
- **`hardRelaunch()` confirms the cold start.** It exits to the Roku home screen and waits until the app has gone (ECP shows another app in front and the ODC port is closed) before it launches; `relaunch()` (ECP `/launch/dev`) confirms nothing.
- **A signed-in seed starts the user on default settings.** `seedHome` and `seedHomeWithSavedServers` delete every saved setting first, as the app's own Reset does: each field of `JellyfinUserSettings.xml` in its section, and the `display.*` keys. A spec that wants a setting writes it after the seed. The registry is restored only when the run ends, so without this a setting one spec wrote, by seeding it or by changing it in the running app (which saves it), would reach every spec after it.
- **One test at a time.** There is one device, so `vitest.rta.config.js` runs a single fork with long timeouts. Spec files run in path order every run (`tests/rta/setup/spec-sequencer.js`), so per-spec timings from two runs compare and a failure reproduces in the same position. `testTimeout` sits above the longest chain of waits, not only the longest single wait: a wait that gives up throws through `diagnosedError` and reports the device's state, while a Vitest timeout reports nothing. `screen "settings"` has the longest chain; redo the sum in the comment in the config file whenever one of its timeouts changes.
- **"Grid loaded" is the app's own signal.** `waitGridLoaded` reads `BaseGridView`'s `loadState` field (`loading`, then optionally `skeleton`, then `loaded` or `empty`) through `getActiveVal`. Anything asking whether a grid has settled should read `loadState`.
- **Scope `#id` reads to the active view.** `getVal` finds `#id` by searching from the scene root, and IDs repeat across components. Every route suspends with `"show"` (`JRScene.initRouter`), so a covered view stays in the tree and its nodes can answer: a suspended Home's `#options` has beaten the active grid's options dialog. Use `getActiveVal`, or `waitFor(..., { read: getActiveVal })`, which searches `m.global.activeRoutedView`. A focus check (`waitFocused`) is unambiguous, so prefer it for "did this open?".
- **The bare-`throw` rules are a tripwire, not a proof.** The `no-restricted-syntax` blocks in [`eslint.config.js`](../../eslint.config.js) match `throw new …`: any in the listed files that own waits, and elsewhere one in or right after an open-ended loop. So `const e = new Error(…); throw e` passes both.

## How a screen reports it settled

Use `waitSettled()` ([`lib/steps.js`](../../tests/rta/lib/steps.js)) instead of a fixed sleep when a nav needs a screen's content to have finished loading. Each instrumented screen publishes its readiness ledger (`source/utils/screenReadiness.bs`) as the field `rtaReady` on its own node: `{ component, variant, load, painted, settled, open }`, every key one lowercase word, because ODC turns the keys of a record it reads whole into lowercase. `open` lists the ids of the fills still outstanding, sorted and as declared, and the record is republished each time that list changes before settle, so a timeout that prints the record names the fill that never resolved. `settled` means every fill the screen declared has resolved, including an image the screen declares, such as the item details logo. It does not cover an image the screen doesn't declare, such as the backdrop or a poster, so a capture asks the image check (`waitImagesPainted()` in [`lib/images.js`](../../tests/rta/lib/images.js)) for those.

- **`component`** is required: the ledger's component name (`itemDetails`, `settings`, `searchScreen`). A read can land on the previous screen while the router swaps, and that screen's record says `settled` too.
- **`variant`** narrows to one kind of load, such as the search `query` variant.
- **`after`** takes a record read before the press (`readReadiness()`), for a screen of the same component opened from another (a Season opened from its Series). Only a load numbered above it counts.

A nav serves three callers, and each needs something different after its last press. A test waits for the screen to settle. A capture waits for it to settle, then for its images to paint. `measure` waits for nothing: the span is the number it records, so it sets `RTA_MEASURE=1` and `waitSettled()` returns without reading (`isMeasuring()`).

`waitSettled()` reads the active routed view, so it serves Settings, Search, item details and the server screen. Home's row list and the video player publish `rtaReady` on their own nodes, which `waitSettled()` does not read: `waitHome()` reads the active row list's record itself (the one rule for every Home tab, shared by the cold-start landing through `waitLandingSettled()`), and the video player's is not read yet. A screen with no ledger never settles, so the wait times out with `screen-settle-timeout` instead of passing. Its `readiness=` line says which fix applies: redeploy, when the build lacks the hook or has `readiness` off, or instrument the screen. The field exists only in builds with `ENABLE_RTA` and `readiness` on. The deploy turns `readiness` on for an RTA run, including over the production build the screenshot capture uses, and refuses a staged manifest without it.

## The incidents behind the rules

Each rule in the two `CLAUDE.md` files keeps its reason in one clause. The dated incidents, measurements and findings that proved it are here, under the rule's name.

### Establish state before you act

A walk that decides whether to press from its own read of a lagging field: on `.177` (2026-09-07) the extra press opened a different library about one run in four, after a check of the tile at the walked-to cell had passed.

A guarded re-press re-sends the key still owed: `focusOverhangIcon` once pressed Up and then re-sent Right, which walks the row instead of leaving Home, so one lost Up could never be recovered (reproduced 2026-08-18).

### Name a dynamically created node by `subtype`, never by `id` or `#name`

`JROverhang` appended its `JRTabBar` with no id until 2026-10-25, which is why `overhangWalkKey` matches `HOME_ROW_LIST_SUBTYPES` and not `#homeRows`; the bar is `#tabBar` now, and the rule stands for the next node created bare.

Asking by subtype is no weaker than the `keyPath` test it replaced: probed on `.177` (2026-09-08), the focused node is the row list at every state the walks reach.

### A read that never completed is not a field that never changed

This came from [#785](https://github.com/jellyrock/jellyrock/issues/785), where degrading runs left only `last=undefined` and couldn't be attributed.

### A one-shot assertion reads the screen in one batch

The suite's run time doesn't change noticeably; what shrinks is the observation window. Reads taken one after another observe a still-settling screen across hundreds of milliseconds, so the 50th field need not describe the same frame as the first (measured 2026-08-12 on `.177`: 303 ms for 57 sequential reads, 58 ms batched).

### Never swallow a failed server request into an empty result

Both ways it landed were seen on 2026-08-12: a swallowed 401 in `getLibraries` made `libraryIdFor` return `null`, which drove `screens.spec.js`'s fixture-shortfall skip and reported the run green; and a session evicted partway through `genreItemNames`' loop produced a coherent, fictional picture of a shrunken demo server that was written up as a finding.

### A spec that measures across a journey must assert the journey happened

On `.177` (2026-09-08), both journey phases of [`task-thread-peak.spec.js`](../../tests/rta/specs/task-thread-peak.spec.js) timed out returning to Home, the test passed, and it reported a peak below the band [`global-state.md`](global-state.md) documents, because the peak was taken over an app sitting still. That spec is the primary defense against the `&h29` fan-out class ([ADR 0031](../adr/0031-task-thread-ceiling.md)).

### Check an assertion that depends on content

A genre-row check once keyed on the `View All` child, which no demo genre was large enough to show, so it never checked anything.

### After any registry write, relaunch with `hardRelaunch()`

Measured 2026-10-20, a launch restarted a running app cold on Roku OS 15.3.4 and 16.0.4, which contradicts the older claim that it "only foregrounds" one; that is the OS's choice, and nothing here should depend on it.

### `hardRelaunch()` returns on a settled landing screen

Home's rows having stopped changing is the state its old 14 s sleep handed every caller; since 2026-12-15 the landing reads it from Home's readiness ledger rather than waiting out a quiet window, and `waitHome()` reads the same ledger on whichever tab's row list is active (`HOME_TABS` in `lib/home-list.js` names the tabs, and each list opens its ledger through `rowListReadiness`). A Home that never settles fails the start instead of warning. Measured 2026-10-20 on a Stick 4K (20 cold starts), waiting on signals took 8 s at the median against the 14 s of fixed sleep it replaced.

### Never put the device-registry lifecycle in a spec

Vitest exits shortly after its own SIGINT handler fires, too soon for a restore to finish (measured 2026-08-10: a SIGINT partway through a run left `.178` signed in to the demo server).
