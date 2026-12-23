# Rules for `components/`

Roku SceneGraph components: an XML interface paired with a BrighterScript code-behind. [docs/architecture/navigation.md](../docs/architecture/navigation.md) has the router and the screen lifecycle, and [docs/architecture/global-state.md](../docs/architecture/global-state.md) the typed `ContentNode` data layer.

## File pairing and scoping

- A component is `Foo.xml` and `Foo.bs`, with the same base name in the same directory. They scope together with no `<script>` tag.
- Component XML lives only under `components/`; `source/` holds only `.bs` files.
- Pull in shared code with `import "pkg:/source/..."` in the component's `.bs`. First-party components use `import` only; don't add `<script>` tags (package-managed components under `roku_modules/` keep theirs, and so does the plain-BrightScript `components/websocket/`).
- Subfolders group by feature (`video/`, `login/`, `settings/`). Using a component from another feature is fine: components are created by name (`createObject("roSGNode", "Foo")`), not by path.

## Component hierarchy

- The root scene, one for the app's lifetime, is `JRScene`.
- Every full-screen view extends `JRScreen`, which extends `JRGroup`, which extends the router's `sgrouter_View`.
- Overlay panels and dialogs that need `JRGroup`'s fields extend it (`JRDialog`, `JRListDialog`, `OverviewDialog`, `QuickConnectDialog`, `SubtitlePanel`). Building blocks inside them extend `Group` (`JRDialogPanel`, the `ui/` widgets).
- A new screen or panel is named in its feature's [catalog entry](../docs/dev/definition-of-done.md#write-a-catalog-entry).
- [navigation.md](../docs/architecture/navigation.md) lists `JRGroup`'s fields (`lastFocus`, the overhang fields, `loadingWaits`). Don't copy that list anywhere else.

## Lifecycle hooks (`JRScreen` subclasses)

- Override `onScreenShown()` to restore focus and refresh data when the screen is shown again; the base version restores focus. Override `onScreenHidden()` to pause Tasks and hide UI while keeping state; the base version does nothing.
- After `init()`, a screen changes its own tab only through `switchTab(tabId)` (gate: `own-tab-outside-switch-tab` in [`field-observer-wiring`](../docs/architecture/build-and-tooling.md#convention-plugins)).
- **Override `onSettingsChanged(names)` when the screen reads a setting once, in `init()`:** the screen under Settings comes back suspended, not rebuilt. Don't observe `m.global.user.settings` fields from a screen instead. [navigation.md](../docs/architecture/navigation.md#a-setting-changed-while-a-screen-was-covered) has how to apply the names.
- Override `onDestroy()` to release Task nodes, unobserve fields and drop large data, unobserving everything before releasing anything (see Input handling). SceneGraph doesn't chain it to the base version ([navigation.md](../docs/architecture/navigation.md#the-jrscreen-lifecycle-bridge)); the `auto-abandon-promises` and `jrscreen-on-destroy` plugins cover the `abandonApiPromises()` call and a missing override.
- **A routed screen owns its load spinner, and every wait has a kind:** `screenWaits.begin(m.top, name)` for the screen's own data, ended on every exit path; `signInStep.press(m.top, intent)` for a sign-in press; `QueueManager.beginPlaybackStart(label)`, or a launcher that opens it, for playback. Never a spinner of your own, and callers only navigate. Read [navigation.md, "Loading spinners across navigation"](../docs/architecture/navigation.md#loading-spinners-across-navigation) before you start or end one.

## Observing a field on a long-lived node

**An observer registration is not private to the component that made it.** On a device, a component unobserving its own field, plain or scoped, removed its parent's observer (#898, recorded in [`ObserverRegistry.spec.bs`](../tests/source/unit/platform/ObserverRegistry.spec.bs)). Scoped behavior is not understood beyond that one configuration, so treat both forms the same. Who else can observe the node decides what you may do.

### `m.top`: register in `init()`, release in `onDestroy()`, nothing in between

Any parent can observe your node, and nothing inside the component can tell ([ADR 0034](../docs/adr/0034-component-observers-init-to-ondestroy.md)).

- Observe an `m.top` field with a handler only in `init()` itself, and unobserve it only in `onDestroy()`. Both halves are build errors in [`field-observer-wiring`](../docs/architecture/build-and-tooling.md#convention-plugins); message-port observers are outside its scope.
- When a handler must sometimes not act, gate it with a flag instead of toggling the observer: readiness (`VideoPlayerView`'s `m.isContentLoaded`), the component's own write (`VideoPlayerView`'s `m.isApplyingOwnSelection`, `JRPoster`'s `m.isResettingBadge`), or a mode (`JellyfinUserSettings`' `m.isAutoSyncEnabled`).

### A child node only this component observes: two shapes

A member bound once from `m.top.findNode()` (a `Timer`, say) is private to the component, so toggling its observer is allowed, in exactly one of two shapes. Anything else piles up registrations, and the handler then runs once per registration, silently while it is idempotent.

- **Register once in `init()`**, drive the node with `control` alone, and unobserve only in `onDestroy()`. [`PhotoDetails.slideshowTimer`](photos/PhotoDetails.bs) is the reference. [`register-once-observer`](../scripts/bsc-plugins/register-once-observer.cjs) fails the build on a detach anywhere else.
- **Balanced toggle:** observe on the way in and `unobserveField` on every exit path, not only the common one. [`OSD.inactivityTimer`](video/OSD.bs) is the reference: `onVisibleChanged` observes in the `true` branch and unobserves in the `false` branch. If a toggle has an exit that can't unobserve (an `else` for an unhandled state, an early return), put an `unobserveField` right before the `observeField`, as `VideoPlayerView`'s `bufferCheckTimer` does. **This is safe only on a node nobody else observes, never on `m.top`.** Nothing gates this half ([`observer-balanced-toggle-ungated`](../docs/architecture/tech-debt.md#observer-balanced-toggle-ungated)), so check every exit path yourself.

## Render thread protection

- Roku's render thread runs the UI. Network and large file I/O **must run on a Task thread**. A small registry write on a user action (a setting, a recent search) is the exception; a large or repeated one goes on a Task too (decision `search-history-render-thread-write`). Which thread is which (there are three, and main is not render), and the measured list of what can be created where, are in [threading.md](../docs/architecture/threading.md).
- For HTTP from a component, build the request with `GetApi().Build*Request()` and send it with `fetchAsync()`, which returns a promise ([api.md](../docs/architecture/api.md)). `fetchRes()` blocks and is for Task threads only.
- What a node access costs across threads, and how to hand data from a Task to the UI: [roku-runtime.md](../.claude/rules/roku-runtime.md), which loads with this file.

## Starting a Task thread

- **Start every Task through `launchTask(node)`** (`source/utils/tasks.bs`), never a raw `control = "RUN"` (`no-raw-run`). It is the one place a thread starts, so debug builds count the live threads with [`printTaskThreads()`](../docs/architecture/debug-tools.md); Roku OS raises `&h29` past 100 concurrent threads (epic #728).
- **Never launch one Task per item.** Serve every item from one orchestrator Task through [`apiPipeline`](../source/api/apiPipeline.bs); [`LoadLatestRowsTask`](home/LoadLatestRowsTask.bs) is the reference. `no-task-fanout` fails a launch from a loop, and its message says how a helper that keeps at most one run live states its bound (`HomeRows.startResumeLoad`).
- **An invalid node is a silent no-op:** `launchTask` returns `false`, and debug builds print a `[TASKS] launchTask() called with an invalid node` line. Check the return only where a failed launch needs handling, typically a loading flag that only the run's delivery clears (`m.isLoadingResume = launchTask(…)` in `HomeRows`).
- **Past the thread watermark a launch waits, and `launchTask` still returns `true`** ([ADR 0041](../docs/adr/0041-task-launch-queue.md)). The node waits in `m.global.taskLaunchQueue` reading `state = "init"`, so `false` means only an invalid node or a full queue. **To ask whether a run is still going, call `isTaskInFlight(node)`, not `node.state = "run"`,** which calls a waiting run finished. A node STOPped while it waits is dropped, except a node relaunched after a finished run.
- **Stopping needs no wrapper:** `node.control = "STOP"` stays as it is.
- **A run that can restart mid-flight needs a new Task node, not a relaunch.** Launching the same node again while its function runs (after a STOP, from its own delivery handler, or from a later callback on a node kept for the component's life) is sometimes or always ignored ([threading.md](../docs/architecture/threading.md#relaunching-and-stopping-a-task)). Use `m.task = replaceTask(m.task, "<Type>", "<observedField>", { inputs })` (`source/utils/tasks.bs`), and make `isCurrentTaskEvent(event, m.task)` the handler's first statement, before a `screenLoad.resolve` or a spinner stop. The `no-same-node-relaunch` plugin fails the build on each shape it can see; suppress only a launch that provably can't overlap a running one, with the reason (`TrickplayCarousel`).
- **The guard rejects only a replaced run's event.** Where the context changes (a new song, a new item) and the new context may start no run of its own, release the old run there, or its late delivery passes the guard. `AudioPlayerView.pageContentChanged` does this on every track change (decision `audio-metadata-release-on-track-change`); no gate sees this case. `SearchScreen.runFullSearch` and its handler `onFullSearchResults` are the reference, and `tests/source/unit/platform/TaskRelaunch.spec.bs` pins the behavior.

## Input handling: `onKeyEvent`

- Signature: `function onKeyEvent(key as string, press as boolean) as boolean`. `return true` consumes the event; `return false` (or no return) passes it to the parent.
- Child components return `false` for `press = false` so key releases can travel up, but don't build a feature on a release reaching `JRScene`: Roku built-ins and the sgRouter `Outlet` consume them ([`debug-flags.md`](../docs/dev/debug-flags.md)).
- **Don't write a destroyed-guard by hand.** A closing view can still get a key press after its `onDestroy`, and the [`auto-destroyed-guard`](../docs/architecture/build-and-tooling.md#scriptsbsc-pluginsauto-destroyed-guardcjs) plugin adds `m.isDestroyed` and the early return to any component declaring both `onDestroy` and `onKeyEvent`. `isValid(m.node.field)` is no substitute: it guards the field, not the node.
- **In `onDestroy`, every `unobserveField` first, then every `= invalid`.** A writer can deliver an observed field one last time while `onDestroy` runs, the component's own `fetchAsync().then()` or Task observer included, and a handler using a released reference throws `&hec` (#733). Reorder to clear the `unobserve-before-release` warning; never add an early return, since some observers must run during teardown (stop reporting, dialog cleanup).
- **Wire an interface field to its handler once, and let `onDestroy` decide which form.** With no `onDestroy` in the code-behind, use XML `onChange`. With one, use `m.top.observeField()` in `init()` and a matching `unobserveField()` before every release in `onDestroy`. The rule keys on `onDestroy` because that is provable, where "can a writer outlive teardown?" is not; the [`field-observer-wiring`](../scripts/bsc-plugins/field-observer-wiring.cjs) header has the reasoning, and its `undetachable-observer`, `duplicate-field-observer` and `ineffective-unobserve` codes fail the build.

  ⚠️ **`unobserveField` does not appear to remove an XML `onChange`,** and it returns `true` anyway, so its return value won't tell you. Treat this as the safe assumption, not settled platform behavior: Roku's docs say an `onChange` "is equivalent to calling ... `m.top.ObserveField()`", and only current firmware has been tested. If you need a handler detached, use `observeField`.

## Showing a dialog

Read [`dialogs.md`](../docs/architecture/dialogs.md) before building, restyling or tearing down a dialog, and [navigation.md](../docs/architecture/navigation.md#the-standard-dialog-system-sourceutilsdialogsbs) for the helpers and the result. The rules that bite most:

- **Always go through the helpers in `source/utils/dialogs.bs`** (gate: `no-hand-rolled-dialog`), and never build your own chrome or layout.
- **A new dialog adds a `DialogId`** in that file and names it in its feature's [catalog entry](../docs/dev/definition-of-done.md#write-a-catalog-entry).
- **OK is the commit and Back only leaves:** never add an Apply button.
- **A result handler that acts** (navigates, changes state) returns early on `result.externallyCancelled`, and its owner abandons the dialog with `abandonDialog` in `onDestroy`.

## Theme colors, borders, sizes and gaps

The visual standard is a human doc: [docs/architecture/design-system.md](../docs/architecture/design-system.md). It says which theme color means what (`colorPrimary` is focusable, `colorSecondary` is not), the 3 pixel static and 6 pixel focusable border weights, the overhang row's sizes and its two box gaps, glyph sizes and gutters beside text, and the icon density to pin. Read it before placing, sizing or coloring anything; pick a color by meaning, never by what looks right in the default theme.

## Common patterns

- **`isValid(x)`** for invalid checks; never compare to `invalid` with `=`.
- **`alwaysNotify="true"`** on an interface field makes its observers fire even when the value didn't change.
- **Set then clear** (`field = node`, then `field = invalid`) fires the same value twice in a row on a field without `alwaysNotify`. [user-journey.md](../docs/architecture/user-journey.md) explains it.
- **`callFunc` needs an interface declaration.** A method called through `node.callFunc("methodName")` must be declared `<function name="methodName" />` in the component's XML `<interface>`, or the call does nothing, with no error (gate: `callfunc-interface`).

## `RowList` and grid item components (focus-indicator layout)

Building or changing a `RowList` or `MarkupGrid` item component? Read [list-grid-item-layout.md](../docs/architecture/list-grid-item-layout.md) first: where the focus indicator draws depends on `rowHeights`, and the two lists frame it in opposite ways.

## Custom list rows: let the list draw the focus indicator

In a `MarkupList` row, don't draw focus chrome: call [`applyListFocusChrome(list)`](../source/utils/listTheme.bs) and leave `drawFocusFeedback` alone. [list-grid-item-layout.md](../docs/architecture/list-grid-item-layout.md) has the spacing and two-list rules that follow.

## What does not belong here

- No synchronous network call from a component: always go through the task pool.
- No direct registry access: use the helpers in `source/utils/config.bs`.
