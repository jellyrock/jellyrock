# Rules for `tests/rta/lib/`

These rules govern code under `tests/rta/lib/`: the verbs, the screen objects, `steps.js` and `nav.js`. A spec author's rules are in [`../CLAUDE.md`](../CLAUDE.md), and why the harness is shaped this way is in [`rta-harness.md`](../../../docs/architecture/rta-harness.md).

## Establish state before you act

[The north star](../CLAUDE.md#-the-north-star-establish-the-state-that-makes-an-action-or-a-read-meaningful-before-doing-it) holds here as four shapes, each a way `lib/` code can act or read before the app can answer:

- **Driving input too early.** Gate the first key on the state that accepts it, because the app swallows keys on purpose while loading: the player ignores Up until `stateAllowsOSD()` passes, and playback start takes several seconds, set by stream start rather than device speed.
- **Reading too early.** Gate on content, not on its placeholder, because a screen can render before its data arrives. `waitHome()` passes on skeleton rows whose tiles carry no `.id` yet, and `rowItemFocused` / `itemFocused` keep their last value while the list is not focused, so "grid loaded" is not "grid focused".
- **Acting from a position the app gates on.** Check the position, not only that the screen loaded, because `Home.onKeyEvent` hands focus to the overhang only when the active row list reports `rowItemFocused[0] = 0`; at any other index Up goes nowhere. A healthy Home and a stuck one show the same focused keyPath (`#homeRows`); only the row index tells them apart, which is why the failure dump keeps it.
- **A walk that decides whether to press from its own read of a lagging field.** Bracket the press, because `waitFor` runs `action()` and then its predicate read, so an action can read `[0,1]` while the device is already at `[0,2]` and send an extra Right. No read taken before the press can catch this.

How to satisfy it:

- Gate on the state that makes the step meaningful (`state = playing`, focus inside `#itemGrid`), settle, then act. Not on a proxy for it.
- Poll a scan inside a bounded wait instead of scanning once, and put the retry in the shared helper so every caller inherits it.
- Tell "not there yet" (retry) from "wrong" (throw now): an ambiguous match across several libraries can't be fixed by waiting, so it still fails fast.
- Never cover it with a longer timeout or a fixed `sleep`. The wait was not timing out; it was succeeding too early.
- **A walk presses through [`scrollFocus`](steps.js),** which sends the exact distance as one burst and re-presses only a key it can show was dropped (the index unchanged across a whole tick). A loop that reads an index and presses toward a target is the fourth shape; use the helper. Where a stray key does damage a retry can't undo (a surplus Up from row 0 leaves Home), pass `stepped: true` and `within`, the list the walk must not leave; the walk then ends by checking focus is still there, because the index keeps its last value after a key leaves.
- A guarded re-press re-sends the key still owed, because re-sending the wrong key can make one lost press unrecoverable. `overhangWalkKey` in [`steps.js`](steps.js) picks the key from the focused node, and `focusOverhangIcon` records each re-press as a recovery in the run ledger, because a silent recovery tells you nothing next time.

The references: `waitOsdUp` ([`steps.js`](steps.js)) for input, `findHomeLibraryTile` ([`nav.js`](nav.js)) for a scan, the focus gates in `navLibraryByType`, `navMovieDetails` and `openChildDetailByRowType` for stale reads, and `walkHomeToFirstRow` ([`steps.js`](steps.js), unit-tested against a mocked device in `steps.test.js`) for the gated position. `waitHome` is the Home precondition they build on.

## Name a dynamically created node by `subtype`, never by `id` or `#name`

Ask a node created without an id for its `subtype`, because RTA builds each keyPath segment from `node.id` when it is set and from the child index otherwise, so a predicate keyed on its name silently falls through to its `else` branch and quietly restores the bug you fixed.

Home's row list is the other case: only one list is in the scene at a time, because `Home.onTabChanged` removes the old one before building the new, so under another tab `#homeRows` is absent and a read of it resolves to `undefined`, which a scan then reports as "0 rows". The reads resolve the active list instead, and [`home-list.js`](home-list.js) records the mechanism and the measurements.

Never name Home's row list by id. `jellyrock-rta/home-list-resolved` ([rule](../../../scripts/lint/eslint-rules/rta-home-list-resolved.js)) allows `#homeRows` and `#favoritesRows` only in [`home-list.js`](home-list.js), at a fixed count of two. Ask instead:

- **"Where do I read Home's content?"** Use `homeListId()` ([`steps.js`](steps.js)). It reads `subtype()` off both candidate ids in one round trip and returns whichever is in the scene, whatever tab is selected. Absence becomes a named failure (`HOME_LIST_ABSENT`) instead of an `undefined` a caller turns into zero rows.
- **"Is focus inside Home's content?"** Use `focusIsInHomeContent` or `waitFocusInHomeContent`, which ask the focused node its `subtype`.

## Ask "is focus inside X?" through `focusIsInside`

Use `focusIsInside` / `waitFocusInside`, never a hand-written `keyPath.includes(...)`, because a substring test is weaker than the question: a container id always fills a whole keyPath segment, and `#options` is a substring of `#optionsPanelOverlay`, the reparenting host in [`components/JRScene.xml`](../../../components/JRScene.xml). A substring gate succeeds early, so the blame lands on whatever times out next. `focusIsInside` adds a missing `#` for you (`dialogs.spec.js` asks for `jrDialog`), and [`steps.test.js`](steps.test.js) gates it against keyPaths taken from a device.

## Focus is walked, never teleported

Walk with `walkFocusInto(key, containerId)` from [`steps.js`](steps.js), never `odc.focusNode`, because setting focus straight onto a node skips the key handler that would have moved it there, so a spec can arrange a state the remote can't reach and still pass. `no-restricted-syntax` in `eslint.config.js` bans it.

The paths are real and reachable both ways:

- UserSelect focuses `UserRow` in `UserRow.init()`, and one Down reaches the button group (the `"down"` branch of `UserSelect.onKeyEvent()`).
- ItemDetails has two branches. Up from the button group goes to an interactive track dropdown when there is one and to the description when there isn't (the `"up"` branch of `ItemDetails.onKeyEvent()`, through `pickTrackDropdownFromButtons()`). Up from a closed dropdown arrives through `requestFocusReturn` and `ItemDetails.onDropdownRequestUp()`. So the number of presses depends on the fixture's tracks, not on the app.

A walk is a guarded loop, not a counted run of presses, because a fixed number of Ups is right on one server and wrong on another.

**Two properties make a walk safe, and both live in `walkFocusInto`.** It presses only while focus is not yet inside the target, so arriving stops it before it can press into whatever the target opens. And its containment test goes through `focusIsInside`, never a substring match. Its unit tests gate both.

A walk costs a tick per press, so a site that used to teleport budgets for the presses instead of keeping the instant timeout `focusNode` allowed (`itemDetails.focusDescription()` uses 8 s for this reason). A converted site that kept its old timeout is the shape that goes flaky on the slower device.

## Signals that replace a fixed settle

A fixed wait before an action usually stands in for a state you can read. These are the ones the suite uses:

| Before | Wait for | Why it is the right signal |
|---|---|---|
| Typing text (specs type through the `type` verb, which calls `ecp.sendText`) | `waitFocusInside('#kbd')` | `sendText` types into whatever holds focus, and `SearchScreen.bs` focuses the keyboard only once `onScreenShown` (a later turn of the event loop) opens its overlay. |
| The first OSD press | `waitOsdUp`'s state gate | `stateAllowsOSD()` reads `m.top.state` on the player node, and `VideoPlayerView` stamps that node with the item id, so the key's precondition is readable. |
| Reading `#buttons.buttonFocused` | `waitFocusInside('#buttons')` | `onGroupFocusChanged` re-asserts the group's index when it takes focus, so focus arriving is what makes the index meaningful. |
| Reading focus after a dialog closes | `waitFocusInside` on the opener | The dialog restores focus to its opener, so waiting for focus to arrive there can only pass once that has happened. |
| Recording a scroll position | `scrollFocus` | It sends the exact distance and re-presses only a dropped key, so the position it returns has stopped moving. |

Two waits look like gates and are not:

- **`#buttons.buttonFocused` is not a gate.** Polling until it reads as a number can't fail, because [`JRButtonGroup.bs`](../../../components/ui/buttongroup/JRButtonGroup.bs) sets it to `0` in `init()`. The wait returns on its first tick having proved nothing, and the read after it describes the group's previous index. Gate on focus.
- **Waiting for a state to stop being true is not a gate either.** "Focus is not on the dialog" is satisfied by focus being nowhere at all, so it passes on the very state it exists to catch. Wait for focus to arrive at the opener, and keep the "not on the dialog" assertion beside it: they catch different failures.

## Rules

- **Check a `lib/` change on the device with a spec whose call path reaches the changed function,** traced from the spec through `screens/` to the nav, because two paths often reach one screen: `overhang.walkTo` reaches the gear without `focusOverhangIcon`, so a spec that only visits the screen can pass without running the change.
- **Every wait lands in a justified category** ([Why every wait polls](../../../docs/architecture/rta-harness.md#why-every-wait-polls)). For a new plain-field wait on a keyPath `jellyrock-rta/wait-justified` doesn't know, read where the app writes that field, confirm the target state is not a one-shot pulse, then add it to `VERIFIED_SETTLE_KEYPATHS`. Never add a keyPath you haven't checked: an unchecked entry is worse than a red lint, because it looks checked.
- **A fixed `sleep` is never the fix for a flake** ([Why the surviving sleeps are not arbitrary waits](../../../docs/architecture/rta-harness.md#why-the-surviving-sleeps-are-not-arbitrary-waits)). The wait was succeeding too early, so gate on the state that makes the next step meaningful. `jellyrock-rta/sleep-budgeted` makes a new arbitrary wait a change to its budget table, and removing one fails the rule until the budget is lowered.
- **`waitFor` and `waitFocused` throw on timeout: that is the assertion.** Don't wrap them in `expect`. Use `expect` only for value checks (label text, focus subtype).
- **A predicate that compares one device read with another must check the second was read,** because an absent read is `undefined`, and so is a focused node without that field: `f.node?.text === confirmLabel` with `confirmLabel` unread is `undefined === undefined`, so the wait passes on its first tick with focus anywhere. Reading a value off the screen and waiting for something to equal it is still a good pattern (`dialogs.spec.js` finds the confirm buttons by their rendered labels, so it survives a locale change). It takes only one absent read: a dialog with one button leaves `#buttonRow.1.text` undefined while `.0.text` reads fine. Check the reads before comparing, and check they differ where the test tells them apart. Not gated: the existing guards use different idioms, so if this recurs, move them onto one shared guarded reader and gate on that.
- **A timeout must report what it saw: throw through `diagnosedError`, never a bare `new Error`.** `diagnostics.js` attaches the device's actual state (the active view and its `loadState`, the app shell's `isLoading` and `isRemoteDisabled`, the focused node, the open dialog's type and title, row counts, the seeded server and user) and appends a record to the run's `failures.jsonl`, which the run record folds into `run-meta.json` at the end of the run ([`scripts/run-record.js`](../../../scripts/run-record.js)). The capture runs only at the throw, after a poll loop has given up, so it costs nothing when the wait succeeds. This applies to timeouts; a fail-fast that already names its cause (the ambiguous-library refusal in `nav.js`) can stay a plain throw.
  - **This is enforced.** The bare-`throw` `no-restricted-syntax` block in [`eslint.config.js`](../../../eslint.config.js) names the files, and fails `lint:js` on a `throw new …` in them. A real fail-fast disables it on that line with a reason. Add a new lib file that grows a wait to that list; `specs/` stays out, because most spec-level throws are assertions, not timeouts.
  - **In a take, use `ctx.waitFor` rather than a hand-written poll:** it already throws through `diagnosedError`, so you get the dump for free.
  - **`kind` comes from the frozen `FAILURE_KINDS` set, never an inline string:** a flake baseline groups by it, and an invented slug splits a group. An unregistered one is recorded and called out in the run summary.
  - **Prefer passing state the loop already read as `observed`** over reading it again: that is what turns `2 row(s) present` into `rowTypes=[Chapter, Person]`, the difference between late and absent.
  - **`loadState=—` on a detail screen is correct:** that field is `BaseGridView`'s, and `ItemDetails` extends `JRScreen`. Read `detail=<n>` and the shell fields there instead. `input=BLOCKED` means `JRScene.onKeyEvent` was swallowing every key sent, the north-star failure made visible.
  - **Never dump a whole node into a record:** `JellyfinUser` carries `authToken`, so read identity by named field.
  - The full shape is in [`rta-tests.md`](../../../docs/dev/rta-tests.md#when-a-wait-times-out-it-reports-what-it-saw).
- **Guard every repeated `action`, and never let one fail silently.** Press only while the target state is not yet reached (the focus-walk navs and `waitOsdUp` read first), because a blind re-press can disturb a UI that already responded. `waitFor` and `waitFocused` count actions that throw and name them in the timeout message; keep that, because "the key never landed" and "the screen never rendered" otherwise look the same.
- **A read that never completed is not a field that never changed, and the waits count both.** `getVal` and `getActiveVal` still turn a failed read into `undefined` (right for a poll: the loop retries and `waitFor` owns the timeout), but `waitFor` and `waitFocused` count reads that didn't complete and name them (`readErrors=<n>` in the message and in `observed`). The distinction is real on the wire: ODC answers `found: false` for a keyPath it resolved and didn't find, and rejects only when the request itself failed, so an ordinary "not there yet" timeout reports `readErrors=0`. **A custom `read` gets no attribution** (only `getVal` and `getActiveVal` are mapped); add a new shared reader worth attributing to `ATTRIBUTING_READS` in [`steps.js`](steps.js) instead of wrapping it at a call site.
- **A one-shot assertion reads the screen in one batch, not field by field.** Use `getActiveVals([...])` from [`steps.js`](steps.js): ODC's `getValues` handles every request in one on-device message, so many keyPaths cost one round trip. This is a correctness rule, not a speed win, because reads taken one after another observe a still-settling screen, so the last field need not describe the same frame as the first. Poll loops keep the single-read `getActiveVal`: they retry by design, and `waitFor` owns their timeout.
- **Never swallow a failed server request into an empty result: report absence only from a request that succeeded.** `jellyfin.js` throws a typed `JellyfinRequestError` on any non-2xx or transport error; don't wrap a call in `.catch(() => null)` or `.catch(() => [])` to tolerate a flaky fixture, because a sentinel looks exactly like a real empty result and every caller reads it as a fact about the demo server. Returning `{ index: 0, id: '' }` or `[]` is still right after the server answers. A run that failed with a `server-request-failed` record folds as `outcome: blocked` instead of failed, so a broken fixture leaves the flake population instead of counting as app flake.
- **Authenticate with your own role; never share a `DeviceId`.** `authenticate(server, { role, deviceKey })` builds `jellyrock-<role>-<deviceKey>`. Jellyfin keys a session to its `DeviceId`, and a second sign-in under the same one ends the first token, so two tools (or one tool on two devices) sharing an id silently sign each other out mid-run. A new entry point passes its own `role`; see decision `session-identity-per-role-and-device` in [`decisions.md`](../../../docs/decisions.md).
- **Library navs target a library by id.** Pass `libraryIdFor(ctx.libraries, ct)` into `navLibraryByType`, and pass `ctx` through every chained nav. Matching on `collectionType` alone picks the first Home tile of that type, while seeding picks the first `/UserViews` entry; on a server with several libraries of one type they disagree, and a screen seeded for library A gets driven to library B, silently. The demo server has one library per type, so the suite can't catch this: it shows up only on a real server with several.
- **Add a screen** with one entry in `screens.js` and a `nav` in `nav.js`. It becomes a functional test and, if `capture.eligible`, a store screenshot. Keep navs free of screenshot concerns (no backdrop or ffmpeg work: that is the store orchestrator's job).
- **`hardRelaunch()` returns on a settled landing screen.** It waits for the first routed view and, when that is Home, for Home to report its rows settled (its readiness ledger's `rtaReady` record). Pass `{ timing: 'fixed' }` only where nothing can be polled or the timing is the point: a build with no on-device component, `measure`'s sample loop, the registry restore.
- **A predicate on a whole-record read uses lowercase keys.** ODC lowercases the keys of an associative array read whole (`emittedatms`, `positionticks`), while a single field read by keyPath keeps its case. A predicate written in camel case reads `undefined` and the wait times out, blaming the app for a key the harness mangled.
