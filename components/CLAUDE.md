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
- [navigation.md](../docs/architecture/navigation.md) lists `JRGroup`'s fields (`lastFocus`, the overhang fields, `loadingWaits`). Don't copy that list anywhere else.

## Lifecycle hooks (`JRScreen` subclasses)

- Override `onScreenShown()` to restore focus and refresh data when the screen is shown again; the base version restores focus. Override `onScreenHidden()` to pause Tasks and hide UI while keeping state; the base version does nothing.
- After `init()`, a screen changes its own tab only through `switchTab(tabId)` (gate: `own-tab-outside-switch-tab` in [`field-observer-wiring`](../docs/architecture/build-and-tooling.md#convention-plugins)).
- **Override `onSettingsChanged(names)` when the screen reads a setting once, in `init()`.** Settings opens over any screen, and the screen under it comes back suspended, not rebuilt; `JRScreen` hands it the settings written meanwhile, before `onScreenShown()`. A name is listed for any write, a same-value one included, so compare with what you last used: apply what is cheap at once, and leave a redraw or reload to `onScreenShown()` with a flag. Don't observe `m.global.user.settings` fields from a screen instead. A setting read where it is used (each load, each cell) needs nothing. [navigation.md](../docs/architecture/navigation.md#a-setting-changed-while-a-screen-was-covered) has the contract.
- Override `onDestroy()` to release Task nodes, unobserve fields and drop large data, unobserving everything before releasing anything (see Input handling). SceneGraph doesn't chain it to the base version ([navigation.md](../docs/architecture/navigation.md#the-jrscreen-lifecycle-bridge)); the `auto-abandon-promises` and `jrscreen-on-destroy` plugins cover the `abandonApiPromises()` call and a missing override.
- **A routed screen owns its own load spinner:** it starts the wait when its fetch begins and ends it when the data arrives; callers only navigate. Don't stop a spinner right after a `navigateTo` to a different view: the outgoing view shows again for a frame ([navigation.md](../docs/architecture/navigation.md#loading-spinners-across-navigation)).
- **Name the wait by its kind.** A screen waiting on the server for its own data opens `screenWaits.begin(m.top, "results")` and ends it on every exit path with `screenWaits.finish(m.top, "results")`.
- **A pre-login press opens its own wait.** A screen that raises a sign-in `preLoginIntent` calls `signInStep.press(m.top, intent)` (`source/utils/signInStep.bs`, ADR 0053) instead of setting the intent itself; `loginRouter` drops an intent that arrives with no wait. A navigation-only intent (Manual Login, Back) needs none.
- **Starting playback is not a screen's wait.** Open it with `QueueManager.beginPlaybackStart(label)`, or through `launchItem`, `launchQuickPlayAction` or `launchShuffle`, which do; never with a spinner of your own (`source/utils/appWaits.bs`). While the wait hides the screen it was pressed on, `AppWaitHost` holds the remote focus, so don't give that screen focus or keys meanwhile. `startLoadingSpinner()` is the plain spinner for call sites not yet given a kind. [navigation.md](../docs/architecture/navigation.md#what-kind-of-wait-a-spinner-is) has the kinds and their rules.

## Observing a field on a long-lived node

**An observer registration is not private to the component that made it.** On a device, a component calling `m.top.unobserveField` or `unobserveFieldScoped` on its own field removed the plain observer its parent held on that field (#898, recorded in [`ObserverRegistry.spec.bs`](../tests/source/unit/platform/ObserverRegistry.spec.bs)). That spec records one configuration, and `observeFieldScoped` is not understood, so treat the plain and scoped forms the same and build nothing on scoped behavior until it is measured. Who else can observe the node decides what you may do.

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

- **Start every Task through `launchTask(node)`** (`source/utils/tasks.bs`), never a raw `control = "RUN"` (`no-raw-run`). It is the one place a thread starts, so debug builds count the live threads with [`printTaskThreads()`](../docs/architecture/debug-tools.md); Roku OS raises `&h29` past 100 concurrent threads (epic #728). `Animation` and `Video` use a `control` field too, and the rule leaves them alone.
- **Never launch one Task per item.** Serve every item from one orchestrator Task through [`apiPipeline`](../source/api/apiPipeline.bs); [`LoadLatestRowsTask`](home/LoadLatestRowsTask.bs) is the reference. `no-task-fanout` fails a launch from a loop, and its message says how a helper that keeps at most one run live states its bound (`HomeRows.startResumeLoad`).
- **An invalid node is a silent no-op:** `launchTask` returns `false`, and debug builds print a `[TASKS] launchTask() called with an invalid node` line. Check the return only where a failed launch needs handling, typically a loading flag that only the run's delivery clears (`m.isLoadingResume = launchTask(…)` in `HomeRows`).
- **Past the thread watermark a launch waits, and `launchTask` still returns `true`** ([ADR 0041](../docs/adr/0041-task-launch-queue.md)). The node waits in `m.global.taskLaunchQueue` reading `state = "init"`, so `false` means only an invalid node or a full queue. **To ask whether a run is still going, call `isTaskInFlight(node)`, not `node.state = "run"`,** which calls a waiting run finished. A node STOPped while it waits is dropped, except a node relaunched after a finished run (the ADR lists those sites).
- **Stopping needs no wrapper:** `node.control = "STOP"` stays as it is.
- **A run that can restart mid-flight needs a new Task node, not a relaunch.** Launching the same node again while its function runs (after a STOP, from its own delivery handler, or from a later callback on a node kept for the component's life) is sometimes or always ignored ([threading.md](../docs/architecture/threading.md#relaunching-and-stopping-a-task)). Use `m.task = replaceTask(m.task, "<Type>", "<observedField>", { inputs })` (`source/utils/tasks.bs`), and make `isCurrentTaskEvent(event, m.task)` the handler's first statement, before a `screenLoad.resolve` or a spinner stop. The `no-same-node-relaunch` plugin fails the build on each shape it can see; suppress only a launch that provably can't overlap a running one, with the reason (`TrickplayCarousel`).
- **The guard rejects only a replaced run's event.** Where the context changes (a new song, a new item) and the new context may start no run of its own, release the old run there, or its late delivery passes the guard. `AudioPlayerView.pageContentChanged` does this on every track change (decision `audio-metadata-release-on-track-change`); no gate sees this case. `SearchScreen.runFullSearch` and its handler `onFullSearchResults` are the reference, and `tests/source/unit/platform/TaskRelaunch.spec.bs` pins the behavior.

## Input handling: `onKeyEvent`

- Signature: `function onKeyEvent(key as string, press as boolean) as boolean`. `return true` consumes the event; `return false` (or no return) passes it to the parent.
- By convention, child components return `false` for `press = false` so key releases can travel up. **Don't build a feature on key releases reaching `JRScene`,** though: Roku built-ins (`RowList`, for example) and the vendored sgRouter `Outlet` consume them. [`debug-flags.md`](../docs/dev/debug-flags.md) has toast-test paths that work on routed screens.
- **Don't write a destroyed-guard by hand.** A closing view can still get a key press after its `onDestroy`, and the [`auto-destroyed-guard`](../docs/architecture/build-and-tooling.md#scriptsbsc-pluginsauto-destroyed-guardcjs) plugin adds `m.isDestroyed` and the early return to any component declaring both `onDestroy` and `onKeyEvent`. `isValid(m.node.field)` is no substitute: it guards the field, not the node.
- **In `onDestroy`, every `unobserveField` first, then every `= invalid`.** A writer can deliver an observed field one last time while `onDestroy` runs, the component's own `fetchAsync().then()` or Task observer included, and a handler using a released reference throws `&hec` (#733). Reorder to clear the `unobserve-before-release` warning; never add an early return, since some observers must run during teardown (stop reporting, dialog cleanup).
- **Wire an interface field to its handler once, and let `onDestroy` decide which form.** With no `onDestroy` in the code-behind, use XML `onChange`. With one, use `m.top.observeField()` in `init()` and a matching `unobserveField()` before every release in `onDestroy`. The rule keys on `onDestroy` because that is provable, where "can a writer outlive teardown?" is not; the [`field-observer-wiring`](../scripts/bsc-plugins/field-observer-wiring.cjs) header has the reasoning, and its `undetachable-observer`, `duplicate-field-observer` and `ineffective-unobserve` codes fail the build.

  ⚠️ **`unobserveField` does not appear to remove an XML `onChange`,** and it returns `true` anyway, so its return value won't tell you. Treat this as the safe assumption, not settled platform behavior: Roku's docs say an `onChange` "is equivalent to calling ... `m.top.ObserveField()`", and only current firmware has been tested. If you need a handler detached, use `observeField`.

## Showing a dialog

**The full contract and its reasons are in [`docs/architecture/dialogs.md`](../docs/architecture/dialogs.md).** Read it before building or restyling a dialog. What follows is what you need so you don't get it wrong by accident.

- **Always go through `source/utils/dialogs.bs`:** `showAlertDialog`, `showConfirmDialog`, `showChoiceDialog`, `showStillWatchingDialog`, `showListDialog`, `showChecklistDialog`, `showOverflowMenu`, `showInfoDialog`, `showReportDialog`, `showKeyboardDialog`, `showQuickConnectDialog` ([navigation.md](../docs/architecture/navigation.md#the-standard-dialog-system-sourceutilsdialogsbs) says which component each shows). The helpers are the only path that stamps the shared overlay id; a dialog that skips them is invisible to `isOverlayDialogOpen`, `SceneManager`'s `isDialogOpen` and `cancelOpenDialog`. The `no-hand-rolled-dialog` plugin makes a hand-built overlay a build error. Reference call sites: `ItemDetails.onWatchedButtonPressed` and `onDeleteButtonPressed`.
- **Never build your own chrome or layout.** Chrome comes from `JRDialogPanel`, geometry from `source/utils/dialogLayout.bs` (pure and unit-tested). A dialog supplies a body and a footer, nothing else. Private copies of this are how the app once had two dialog looks that passed every gate.
- **OK is the commit and Back only leaves: never add an Apply button.** A checklist (`showChecklistDialog`) counts a tick when it is made and reports the set in `result.checkedIndexes`; `result.cancelled` there means nothing changed. An action over the ticked rows opens a confirm from the result handler ([dialogs.md](../docs/architecture/dialogs.md#6-ok-is-the-commit-and-back-only-leaves)).
- **The result arrives on the dialog node's own `result` field,** shaped `{ cancelled, confirmed, buttonIndex, buttonText, optionIndex, value, externallyCancelled, checkedIndexes }`. **Read `externallyCancelled` if your handler acts:** it is true when code closed the dialog (`cancelOpenDialog`, or `presentOverlayDialog` replacing it) rather than the user, which `cancelled` alone can't tell you. It works for overlay dialogs only: the keyboard dialog resolves through Roku's modal `close`, which can't tell the two apart, so it reports `false` even when `cancelOpenDialog` closed it. Don't build an acting handler on a keyboard dialog. From a component, pass `onResult` (a function name in your scope) and the helper wires the scoped observer. Main-thread code (`source/*.bs` in `Main()`'s scope) has no component scope: leave out `onResult`, observe with `dialog.observeField("result", m.port)`, and compare node identity (`node.isSameNode(m.myDialog)`) before acting. `replayRoute.onServerSwitchDialogResult` is the reference.
- **Set every text field before presenting, never after.** A dialog lays out once, when `renderTracking` first reports it fully rendered, so text set later draws over the old layout.
- **Tearing one down takes one of two verbs, and they are not interchangeable.** `abandonDialog(dialog)` delivers nothing: right in your `onDestroy`, where the scope that would receive the result is going away. `cancelOpenDialog()` delivers a cancelled result: right when you need the screen clear but someone else owns the dialog and is holding state until it answers. The wrong one strands a flow with no symptom at the call site. **Your overlay dialogs end with your screen:** when another screen covers it, `JRScreen.hideCovered` cancels the open dialog your screen or a component inside it opened (`presentOverlayDialog` records the opener as `owner`); when it closes for good, `beforeViewClose` abandons it after your `onDestroy`. You write nothing for either, but on a cover your handler gets a cancelled result with `externallyCancelled` set, so a handler that acts must decline it. The keyboard dialog is not covered. **If your result handler acts (navigates, changes state), order matters too:** abandon yours before anything else can cancel it, because a cancel looks the same as the user pressing Back and would fire your action inside someone else's flow. The rule and its test are in [`dialogs.md`](../docs/architecture/dialogs.md#presenting-and-tearing-down).
- **Overlay dialogs are appended to the scene,** not to your screen, so they survive your `onDestroy` until `JRScreen` ends them (above). Abandon one you hold in your `onDestroy` anyway, so your handler can't run during teardown. Only one is on screen at a time: `presentOverlayDialog` replaces the current one, so your call site needs no re-entry guard. A dialog opened from another dialog's result handler takes over from it instead, focus target included, so open it straight from the handler.
- **Key behavior belongs in `source/utils/dialogKeys.bs`,** not in a component's `onKeyEvent`: it is pure, so a test can reach it. `listDialogKeyAction` and `buttonDialogKeyAction` are the models.
- **`SceneManager` has no dialog methods left** except `isDialogOpen`, which is a query.

## Theme colors, borders, sizes and gaps

The visual standard is a human doc: [docs/architecture/design-system.md](../docs/architecture/design-system.md). It says which theme color means what (`colorPrimary` is focusable, `colorSecondary` is not), the 3 pixel static and 6 pixel focusable border weights, the overhang row's sizes and its two box gaps, glyph sizes and gutters beside text, and the icon density to pin. Read it before placing, sizing or coloring anything; pick a color by meaning, never by what looks right in the default theme.

## Common patterns

- **`isValid(x)`** for invalid checks; never compare to `invalid` with `=`.
- **`alwaysNotify="true"`** on an interface field makes its observers fire even when the value didn't change.
- **Set then clear** (`field = node`, then `field = invalid`) fires the same value twice in a row on a field without `alwaysNotify`. [user-journey.md](../docs/architecture/user-journey.md) explains it.
- **Inheritance:** XML `extends="JRScreen"` inherits every parent interface field and child.
- **`callFunc` needs an interface declaration.** To call a component method with `node.callFunc("methodName")` (main-thread code delegating to the render thread, as in `loginRouter`'s `m.scene.callFunc("routerNavigate", …)`), the component's XML `<interface>` must declare `<function name="methodName" />`. Without it the call does nothing, with no compile or runtime error. The `callfunc-interface` plugin fails the build when a `callFunc("X")` names a method a component defines but no component's interface declares. Reference: `JRScene.routerNavigate` and its `<function>` line in `JRScene.xml`.

## `RowList` and grid item components (focus-indicator layout)

Building or changing the `itemComponentName` for a `RowList` (a poster with a title below it)? The focus indicator pins to the poster slot (`rowItemSize`) **only when `rowHeights` is taller than the slot**. Without `rowHeights` it wraps the item's whole bounding box, poster and title, so the border reaches past the image and covers the title. Set `rowHeights` to the slot height plus a title area and put the title below the poster, in that area. `JRRowItem` with `HomeRows` is the reference: the poster fills the slot from its origin, and the title sits `FOCUS_PADDING` below it.

**A `MarkupGrid` is the other way round:** it frames the poster with `rowHeights` equal to `itemSize`, and the title sits in the row gap (`itemSpacing`). The library grid gets all of it from `libraryGrid.cell()`, so a presenter sets no cell size. The full contract and its evidence are in [list-grid-item-layout.md](../docs/architecture/list-grid-item-layout.md); this has been rediscovered the hard way more than once.

## Custom list rows: let the list draw the focus indicator

Building an `itemComponentName` for a `MarkupList`? **Don't draw focus chrome in the row.** `drawFocusFeedback` defaults to `true`, and the list's own indicator glides between rows; a border per row can only blink on and off, which reads as lag. Call [`applyListFocusChrome(list)`](../source/utils/listTheme.bs) and leave the flag alone.

Three consequences follow, all measured in [list-grid-item-layout.md](../docs/architecture/list-grid-item-layout.md):

- The indicator draws outside the row, so give the list enough `itemSpacing` to keep it off the next row's text.
- Keep `rowHeight + itemSpacing` divisible by 3 for the 720p grid.
- On a screen with two focusable lists, set `focusFootprintBitmapUri` to `pkg:/images/1px-transparent.png`: the footprint draws only while a list lacks focus, so otherwise the idle one sits filled and reads as selected.

## What does not belong here

- No synchronous network call from a component: always go through the task pool.
- No direct registry access: use the helpers in `source/utils/config.bs`.
