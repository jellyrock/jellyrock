---
topic: navigation
related-files:
  - components/JRScene.bs
  - components/JRScene.xml
  - components/JRScreen.bs
  - components/JRScreen.xml
  - components/JRGroup.bs
  - components/JRGroup.xml
  - components/auth/AuthManager.bs
  - components/auth/AuthManager.xml
  - components/data/SceneManager.bs
  - components/data/SceneManager.xml
  - components/OverviewDialog.bs
  - source/utils/dialogs.bs
  - source/replayRoute.bs
  - source/loginRouter.bs
  - source/enums/LoadingKind.bs
  - source/utils/loadingStages.bs
  - source/utils/screenWaits.bs
  - source/utils/appWaits.bs
  - components/AppWaitHost.bs
  - components/AppWaitHost.xml
last-reviewed: 2026-12-31
---

# Navigation (sgRouter)

How JellyRock moves between screens, where focus goes on the way, and how the shared top bar (the overhang) follows the active screen.

Every screen is a view of [`@rokucommunity/sgrouter`](https://github.com/rokucommunity/sgrouter), mounted into one outlet on `JRScene`: the pre-login screens, the content screens and the players. There is no scene stack. `SceneManager` survives as a shared service node for dialogs, the backdrop and the theme ([below](#scenemanager-is-a-service-node)). The router source is vendored in `components/roku_modules/sgrouter/` and `source/roku_modules/sgrouter/`.

## The component triad

Every UI component inherits from `JRGroup`, and every full-screen view from `JRScreen`:

```text
Group
  └─ sgrouter_View          (the router's view base)
      └─ JRGroup            components/JRGroup.xml + .bs
          ├─ sub-panels and dialogs (ExtrasSlider, JRDialog, OverviewDialog, ...)
          └─ JRScreen       components/JRScreen.xml + .bs
              ├─ Home, ItemDetails, BaseGridView, SearchScreen, Settings
              ├─ PlayerHostView, AudioPlayerView, PhotoDetails
              └─ SetServerScreen, UserSelect, LoginScene (pre-login)

Scene
  └─ JRScene                components/JRScene.xml + .bs (the router host)
```

`JRGroup` extends `sgrouter_View`, so every `JRScreen` is a router view with no per-screen wiring. Sub-panels and dialogs inherit the router's view interface too, but it stays inert for them: the router drives only the views it mounts in its outlet.

### `JRGroup`

`JRGroup.xml` declares the fields a view uses to describe itself:

| Field | Type | Purpose |
|---|---|---|
| `lastFocus` | node | Where focus enters the view: saved when a screen is suspended, aimed by a dialog through `setFocusEntry` |
| `overhangTitle` | string | Title in the top bar |
| `overhangStatus` | string | Dim text after the title: the screen's state (the search screen's submitted query while its keyboard is closed) |
| `isOverhangTitleUnderlined` | bool, default true | Draw the line under the title. The audio player turns it off: its title is the artist and song, not where the viewer is |
| `overhangTabs` | array | The tab bar's entries, `{ id, title }`: the screen's views as text tabs. Every strip follows one rule ([design-system.md](design-system.md#a-tab-strip-that-can-outgrow-its-slot)) |
| `selectedTabId` | string, `alwaysNotify` | The selected view |
| `isOverhangVisible` | bool, default true | Show the top bar (false during playback) |
| `shouldShowUserDropdown` | bool, default false | Show the current-user dropdown: Home, Settings and Search set it ([design-system.md](design-system.md#the-line-between-the-rows-two-sides)) |
| `isOptionsAvailable` | bool, default true | Whether the options key opens a panel for this view |
| `loadingWaits` | `assocarray` | The view's open content waits ([below](#what-kind-of-wait-a-spinner-is)) |

`JRGroup.bs` holds one function: an `onDestroy()` that calls `abandonApiPromises()`, so a late API response cannot fire into a destroyed panel.

### `JRScreen`

Screens implement four functions, and `JRScreen.bs` supplies the defaults:

| Function | When it runs | Default |
|---|---|---|
| `onScreenShown()` | The view opens, or comes back on top | Restores focus from `lastFocus`, else focuses the view |
| `onScreenHidden()` | The view is covered or closed | Nothing |
| `onSettingsChanged(names)` | The view comes back on top after settings were written while it was covered, before `onScreenShown()` | Nothing |
| `onDestroy()` | The view is closed for good | `abandonApiPromises()` |

SceneGraph does not chain an override to the base `onDestroy()`. For a screen that calls `fetchAsync`, the `auto-abandon-promises` BSC plugin injects `abandonApiPromises()` into the screen's own `onDestroy()`, and fails the build when the screen has none. A screen that reaches the API pool through a shared `source/` helper is not detected; its header lists that limit.

`JRScreen.bs` has no `init()`. `JRScene.init()` starts the `roku-log` log manager, at level 4 in debug builds and 2 otherwise, so every component can log ([logging.md](logging.md)).

#### The `JRScreen` lifecycle bridge

sgRouter drives its views through `onViewOpen`, `onViewResume`, `onViewSuspend` and `beforeViewClose`, and asks one to take focus through `handleFocus()`. `JRScreen.bs` overrides those and calls the screen's own functions, so no screen implements a router hook ([ADR 0019](../adr/0019-jrscreen-lifecycle-bridge.md)):

| Router callback | What `JRScreen` does |
|---|---|
| `onViewOpen` (first time on top) | Sets `m.global.activeRoutedView` to itself, notes the settings as they stand, then `onScreenShown()` |
| `onViewResume` (back on top after being covered) | The same, except that between the two it hands `onSettingsChanged()` the settings written since it last took note, when there are any ([a setting changed while covered](#a-setting-changed-while-a-screen-was-covered)) |
| `onViewSuspend` (covered by a new view) | `saveLastFocus()` stores the deepest focused node in `lastFocus`, then marks the view covered. The view is still visible, so `onScreenHidden()` waits for `hideCovered()` |
| `hideCovered()` (called by `JRScene`, not the router) | Hides the view. If it was covered, ends the open dialog the view or a component inside it opened ([dialogs.md](dialogs.md#presenting-and-tearing-down)), then runs `onScreenHidden()` ([the screen swap](#the-screen-swap)) |
| `beforeViewClose` (closed for good) | `onScreenHidden()`, then `onDestroy()`, then abandons an open dialog the view or a component inside it opened, unless it has answered ([dialogs.md](dialogs.md#presenting-and-tearing-down)). It first moves focus to the scene, because the router removes the view without moving focus and a key sent to a removed node reaches no handler |
| `handleFocus` | `restoreScreenFocus()`, unless the call is only a notice ([focus management](#focus-management)) |

`activeRoutedView` is set before `onScreenShown()` runs, because the overhang controller, the playback code and the options key all find the screen on show through it. `getActiveView()` in `source/utils/misc.bs` returns it.

#### A setting changed while a screen was covered

Settings opens over any screen, and the screen under it is suspended, not rebuilt, so a setting that screen read once in `init()` would stay as it was until the screen was opened again. A library's page menu can change an app-wide setting too (Item Titles), with other libraries suspended under it. So every screen that comes back on top is told which settings were written while it was covered:

- **The record.** `JellyfinUserSettings.onSettingChanged` already sees every write to a setting. It also counts them and keeps, for each setting, the count at its last write, whether or not auto-sync saves it. `changeMark()` returns the count as it stands, and `changedSince(mark)` returns `{ mark, names }`: the settings written after `mark`, and the mark to pass next. The library display settings (`displaySettings`) are not part of it.
- **The delivery.** `JRScreen` takes a mark in `onViewOpen` (`changeMark()`). In `onViewResume` it asks for the names written since, moves the mark on and calls `onSettingsChanged(names)` when the list is not empty, before `onScreenShown()`. A settings node replaced since the mark (a sign-in or sign-out) is a new start with nothing to report; both rebuild the screens anyway.
- **The screen applies.** An override compares each value with what it last used, or applies it in a way that leaves an unchanged screen as it is: a name is listed for any write, the same value included, and for a change the screen made and applied itself. It applies what is cheap at once, and leaves a redraw or a reload to its `onScreenShown()` with a flag, so it does one of them, not both. `BaseGridView` applies the item count, Return to Top and the presentation pane's backdrop at once, and marks the titles for a redraw (`m.isRelayoutDue`), which a reload due for another reason covers. `Home` lays its rows out again for Row Layout (`applyRowLayoutSetting` on the row list on show, which leaves a layout already applied as it is). `ItemDetails` reads its settings as it draws the item, so it marks a refresh for its next show (`m.isSettingsRefreshDue`); without the mark, a screen left from its description skips that refresh.

A theme or language change keeps its rebuild instead: `settings.performSettingsExit` reloads Home and the screen Settings was opened from (`JRScene.reloadRoutedHome`), so every node is built with the new colors and strings. The scene's own backdrop mode is not a screen's: Settings calls `JRScene.refreshBackdropSetting` when Backdrop Images changes.

> **Never set `m.top.id` on a routed view.** sgRouter uses the view's `id` as its history id, and changing it breaks `goBack`.

## The router host: `JRScene`

`JRScene` is the app's one scene ([bootstrap.md](bootstrap.md#the-root-scene-jrscene) has its children and fields). It owns `<sgrouter_Outlet id="routerOutlet">`, where every routed view mounts, and `<JROverhang id="overhang">`. There is no other content slot: add a screen as a route.

The `sgrouter` namespace resolves only on the render thread, so the main thread (`main.bs`, `loginRouter.bs`, `replayRoute.bs`) navigates by `callFunc` into `JRScene`. `JRScene` is a plain `Scene`, not a `sgrouter_View`, so `JRScene.bs` imports the router and promise scripts itself.

### `initRouter()`

`JRScene.initRouter()` does nothing when a router exists. Otherwise it:

1. Observes `m.global.activeRoutedView` (the overhang controller), `playbackLaunchRequest` and `photoLaunchRequest` (the launch bridges, below). Each observer is removed before it is added, so a second sign-in does not double it.
2. Builds the guard list from the `AuthManager` node on `m.global`.
3. Calls `sgrouter.initialize()` with the outlet, sets `suspendMode: "show"` on every route in a loop, then calls `sgrouter.addRoutes()`.

It does not navigate. Each entry point that navigates calls it first (`routerNavigate`, `resolveDeepLink`, `replayDeepLinkReplacingPlayer`), so it runs again after `resetRouter()` at sign-out.

### The route table

| Name | Pattern | Component | Flags |
|---|---|---|---|
| `home` | `/` | `Home` | `clearStackOnResolve`, `allowReuse`, guard |
| `server` | `/server` | `SetServerScreen` | none |
| `users` | `/users` | `UserSelect` | none |
| `login` | `/login` | `LoginScene` | none |
| `play` | `/details/:type/:id/play` | `PlayerHostView` | guard |
| `details` | `/details/:type/:id` | `ItemDetails` | guard |
| `library` | `/library/:id` | `BaseGridView` | guard |
| `search` | `/search` | `SearchScreen` | guard |
| `settings` | `/settings` | `Settings` | guard |
| `photo` | `/photo` | `PhotoDetails` | guard |
| `audio` | `/audio` | `AudioPlayerView` | guard |

"Guard" is the `AuthManager` `canActivate` check ([below](#the-auth-guard)). The pre-login routes have none: they are where a signed-out user already is. Every route also gets `suspendMode: "show"` ([the screen swap](#the-screen-swap)). Code that builds a route by name, such as `JRScene.onDeepLinkResolved` checking for `library`, depends on the names.

What the flags mean:

- **`clearStackOnResolve`** (Home): navigating to `/` clears the router's stack, so Home becomes the root. That is how the pre-login screens go once sign-in finishes, and how a theme or language change rebuilds Home.
- **`allowReuse`** (Home only): the router keeps the existing Home instead of building a new one. Details leaves it off: every navigation to details builds a new `ItemDetails`, which is what the component is written for. A navigation to the path already on screen reuses the view anyway, whatever the flags (`isSamePath` in the router's `_navigateTo`); `ItemDetails.onRouteUpdate` handles that case, when a cast targets the item already showing, and `BaseGridView.onRouteUpdate` when a link names a tab of the library already showing.
- **`suspendMode: "show"`** (every route): a covered view stays in the outlet, and `JRScene` hides it. `goBack` resumes it through `onViewResume`, which is how Back from `/play` returns to the details it was launched from.
- **`keepAlive`: never.** It reads like "keep alive while covered" and means "keep after it is closed": a cache of views by path, for the whole session, which nothing short of `sgrouter.destroy()` empties. A kept view never runs `onDestroy()`, so its Tasks, observers and textures stay. [ADR 0029](../adr/0029-destroy-routed-screens-on-pop.md) has the measurement that removed it.

> **A session reset uses `resetRouter()`, not `clearStackOnResolve`.** Only `sgrouter.destroy()` empties the router's stores and releases the router itself. Signing out by navigating Home would leave the router live under a signed-out session.

### The screen swap

Going forward, the old screen, the new screen and the overhang change in one render pass. sgRouter does not promise that: it runs the outgoing view's suspend and the incoming view's `onViewOpen` as separate promise steps, several message-loop turns apart, so with `"hide"` or `"detach"` the old screen vanished before the new one appeared. [ADR 0050](../adr/0050-same-frame-screen-swap.md) has the decision and the timings. So every route suspends with `"show"`, and `JRScene` drives the swap:

1. The router suspends the outgoing view and leaves it visible. `onViewSuspend()` saves its focus and marks it covered.
2. The router shows the incoming view and calls its `onViewOpen()`, which sets `m.global.activeRoutedView`.
3. `JRScene.onActiveRoutedViewChanged()` runs inside that write ([overhang controller](#overhang-controller)). It hides the previous view through `hideCovered()` and shows the new view's overhang.

Steps 2 and 3 run in one synchronous call, so nothing renders between them. Going back, the router closes the outgoing view instead of suspending it, so `hideCovered()` only hides it: `beforeViewClose` already ran `onScreenHidden()`.

`onScreenHidden()` runs at the swap, not at suspend, because the screen is still visible at suspend. Anything it changes on screen, such as a backdrop, would change before the new screen arrives.

### The auth guard

`setGlobalNodes()` (`source/utils/globals.bs`) creates `AuthManager` on `m.global` before the routes are added, and the same node is the `canActivate` guard on every post-login route. The router calls it on the render thread for each guarded navigation. It checks the token only, with no network call; the sign-in flow validates the token against the server.

```brightscript
function canActivate(currentRequest as object) as dynamic
  if isValidAndNotEmpty(m.global.user.authToken) then return true
  ' ...logs the requested path as a warning...
  return false
end function
```

With no token, it returns `false`. The router rejects the navigation (`sgrouter_runGuardChecks`), and `JRScene.failNavigation()` puts focus back on the current screen, so the viewer stays where they are.

**It moves the viewer nowhere and keeps nothing for after sign-in.** The session ends only through `user.Logout()`, and every caller then routes to a pre-login screen, so a signed-out viewer is always on one already. It used to redirect to `/login`, which skipped the user picker, where Quick Connect is, and landed on a sign-in screen even with no server saved. Nothing a person can do while signed out requests a guarded route, because every screen that navigates to one is torn down at sign-out. So a request that reaches the guard is a stray, such as a late remote-control command, and the warning it logs means something went wrong. The guard used to store the path and replay it after the next sign-in, which sent a user who signed in by hand to Search instead of Home. The decision is `sign-in-lands-on-home` in [`decisions.md`](../decisions.md).

#### What sign-in opens

After sign-in, `main.bs` `createAndShowHomeGroup()` calls `replayAfterLogin()` (`source/replayRoute.bs`). A deep link that arrived while signed out (`AuthManager.stashedDeepLink`) goes through `JRScene.resolveDeepLink`, which lands on Home and then opens the item: [bootstrap.md](bootstrap.md#deep-links) owns that path. Otherwise it calls `routerNavigate("/", {}, true)`: Home.

### Navigation functions on `JRScene`

The main thread reaches the ones in `JRScene.xml`'s interface by `callFunc`.

| Function | What it does | Called from |
|---|---|---|
| `routerNavigate(path, context, clearSpinner)` | `initRouter()`, then `navigateThenFocus()` | `loginRouter.routerNav()` (the pre-login routes), `replayAfterLogin()` (Home after sign-in) and the remote-control commands Home, Search and Settings (`remoteDispatch.dispatchRoute()`) |
| `navigateThenFocus(path, context, clearSpinner)` | `sgrouter.navigateTo()`; when it settles, `sgrouter.setFocus()`; when it fails, logs and takes focus again so the remote is never stranded. A refusal because another navigation is still in flight is retried once the router reads idle (`refusedNavigation` decides each poll of a Timer; after `GIVE_UP_MS` it fails like any rejection), which is how an OK on Home's search icon pressed before the Back navigation ended still opens search. A route that is not registered is never retried. With `clearSpinner`, stops the spinner at either end ([spinners](#loading-spinners-across-navigation)) | `routerNavigate`, the last step of `navigateChainStep`, deep-link resolve, Home's search and settings actions |
| `navigateChainStep(routes, index)` | Navigates one route and, when its promise settles, the next. The last step takes focus | `replayDeepLinkReplacingPlayer` |
| `resolveDeepLink(args)` | Fetches the item before navigating, then `onDeepLinkResolved` routes to it ([bootstrap.md](bootstrap.md#resolving)). `cancelDeepLinkResolve()` stops the fetch | `replayAfterLogin()`, `replayDeepLinkRuntime()` |
| `replayDeepLinkReplacingPlayer(targetRoute)` | Replaces a playing player ([below](#replacing-an-active-player)) | `onDeepLinkResolved`, for a playback cast over a player |
| `onPlaybackLaunchRequested()` | Observer of `m.global.playbackLaunchRequest`: audio goes to `/audio`, every video type to `/details/<type>/<id>/play`. The queue decides what plays. Over an open player it replaces that player first ([below](#replacing-one-player-with-the-other)) | `QueueManager.playQueue`, which cannot navigate |
| `onPhotoLaunchRequested()` | Observer of `m.global.photoLaunchRequest`: navigates to `/photo` with the request as route context | `QueueManager.onQuickPlayTaskOutput()`, `quickplay.bs` |
| `reloadRoutedHome()` | Navigates to `/`, where `clearStackOnResolve` rebuilds Home with the new theme or language, then on to the screen Settings was opened from, each with the context it asked to reopen with ([below](#the-overhang-row-up-down-and-the-cluster)) | `main.bs`, on `SceneManager.reloadHomeRequested` |
| `routerGoBack()` | `sgrouter.goBack()` | The remote-control Back command (`remoteDispatch.dispatchGoBack()`) |
| `resetRouter()` | Removes the three observers, closes the mounted views (`teardownRoutedViews`), drops the screen's waits, cancels a deep-link fetch, calls `sgrouter.destroy()`, clears `activeRoutedView` and hides the overhang | Sign-out, change user and change server in `main.bs`, and `replayRoute.onServerProbeDone` for a cast to another server |

`resetRouter()` closes the views itself because `sgrouter.destroy()` removes the view nodes without running their lifecycle. Without it, a view covered at sign-out would keep its Tasks and observers and never abandon its API promises.

> **`teardownRoutedViews` reaches covered views because no route detaches them.** It walks the outlet's `viewTarget`, where a `"show"` view stays when covered. A `"detach"` view would sit in the router's detach store (`m.__router_detachedViews`), which this loop cannot see, and `sgrouter.destroy()` would remove it without `onDestroy()`. Measured 2026-10-07 on a Streaming Stick (3600X), resetting with Home, a library and a details screen on the stack: with details and library on `"detach"` the library never got `beforeViewClose`; with every route on `"show"`, all three did. Check this before giving any route `"detach"` or `keepAlive`.

## Loading spinners across navigation

`startLoadingSpinner()` and `stopLoadingSpinner()` (`source/utils/misc.bs`) set the scene's `isLoading` and `isRemoteDisabled`. `JRScene.onIsLoadingChanged()` shows the spinner and also sets `activeRoutedView.visible = not isRemoteDisabled`, so a blocking spinner hides the screen and stopping it shows the screen again.

**A screen that loads data on open owns its spinner.** Callers only navigate. When a spinner goes missing, the destination screen is the first place to look.

| Screen | Starts | Stops |
|---|---|---|
| `BaseGridView` | `prepareDataLoad()`, from `loadView()` | `stopGridSpinner()` |
| Live TV schedule (`schedule.bs`) | a content wait on its host screen, `screenWaits.begin(m.top.hostScreen, "guide")` in `startLoading()` and `reloadChannels()` | `onChannelsLoaded()`, `onChannelPageFailed()`, `onDestroy()` |
| `ItemDetails` | a content wait, `screenWaits.begin(m.top, "details")` in `onItemIdChanged()`, before the metadata fetch | `onDetailsLoaded()` |
| `SearchScreen` | a content wait, `screenWaits.begin()` in `submitSearch()` (not the live search while typing) | `screenWaits.finish()` in `onFullSearchResults()`, or when the query is emptied |
| `PhotoDetails` | a playback start, opened by `QueueManager.launchItem()` or `launchPhotoAlbum()`, which `init()` takes | `showPhoto()`, or `onDestroy()` fails it |
| `AudioPlayerView` | a buffering wait, `screenWaits.begin(m.top, "seek", LoadingKind.BUFFERING)` in `reloadStreamAt()`, for a seek that loads a new stream | `audioPositionChanged()` once the new stream plays, `onSeekStreamLoaded()` when it fails |

`ItemDetails` opens its wait from its `itemId` observer, which runs before the empty screen draws a frame. When the route context already holds the full item, as from a resolved deep link, it opens none. The guide is a panel inside `BaseGridView`, not a routed screen, and the scene follows only the routed screen's waits, so `BaseGridView.showTVGuide()` hands it the screen as `hostScreen`. That screen outlives the guide when the viewer switches to another view, so the guide ends its wait in `onDestroy()` too. Every item type that `launchItem()` handles opens a playback start instead of a spinner, a photo included: the photo viewer takes it like a player ([below](#what-kind-of-wait-a-spinner-is)).

**A sign-in step's wait crosses screens.** Each pre-login press (Submit on `SetServerScreen` or `LoginScene`, a user tile, the last step of Quick Connect) opens a session wait at the press, `signInStep.press` (`source/utils/signInStep.bs`), and `loginRouter` takes it with the intent's payload (`signInStep.take`). The wait hides the screen and holds the keys in `AppWaitHost`, so a second OK reaches no button. The step then navigates to a different screen. `navigateTo` settles only at `NavigationEnd`, so until then `activeRoutedView` is still the outgoing screen, and ending the wait before that shows it again for a frame before the next one mounts: the "login flash" of #677. So the wait stays up across the navigation and ends when it settles: `routerNavigate` and `navigateThenFocus` take it as `signInWait`. The step to `/login`, the step to Home (`replayAfterLogin`) and the Home step of a stashed deep link (`resolveDeepLink`) all end it there. Back cancels it until the step commits ([below](#what-kind-of-wait-a-spinner-is)). `loginRouter` drops a sign-in intent that arrives with no wait, so a screen raises one only through `signInStep.press`; a navigation-only intent (Manual Login, Back) needs none.

### What kind of wait a spinner is

The spinner is one widget, but the waits it covers are not alike, and each kind has its own rules for what the viewer is told and what Back does. The kinds are `LoadingKind` (`source/enums/LoadingKind.bs`), and the text under the spinner comes from `loadingStages` (`source/utils/loadingStages.bs`). The decision and the alternatives ruled out: [ADR 0044](../adr/0044-spinner-by-kind-of-wait.md).

| Kind | The wait | Back | Text under the spinner |
|---|---|---|---|
| **Content load**, `screenWaits.begin(m.top, name)` | A screen waiting on the server for the data it shows | Leaves the screen, and its waits go with it. The pool skips a queued read nobody waits for and stops a long one already sent ([api.md](api.md#a-request-nobody-is-waiting-for), [ADR 0043](../adr/0043-pool-stops-long-reads-of-gone-callers.md)) | "Still loading…" from 8 s, "The server is taking a while to answer." from 30 s |
| **Playback start**, `QueueManager.beginPlaybackStart(label)` | From the press to the player holding a stream: a queue build (Play all, shuffle), the server opening a play session (`PlaybackInfo`, a live stream). A photo, a slideshow and an album Shuffle too, from the press to the first photo showing in `PhotoDetails` | Before a player exists, cancels the start, stops the queue build and shows the screen Play was pressed on. After, the player's teardown fails it, and a live stream still opening is allowed to finish so it is closed ([ADR 0045](../adr/0045-live-stream-open-handed-off-by-stage.md)) | The same stages, under the channel name on a channel switch |
| **Buffering**, `screenWaits.begin(m.top, "seek", LoadingKind.BUFFERING)` on the audio player; not built yet for the video player | An audio seek that loads a new stream (`AudioPlayerView.reloadStreamAt`). A native seek moves the stream in place and opens none: a paused song's position never moves, so the wait would never end | The player stays on show and ignores every other key until the wait ends (`isSeekWaiting`); Back stops the audio and leaves, as ever | None: the wait is not a server answer |
| **Pressed action**, `appWaits.begin(LoadingKind.ACTION)` | An action the viewer pressed that stays on its screen: a details Refresh (`ItemDetails.startRefresh`) or Delete (`ItemDetails.startDelete`), whose page closes once the item is gone | Cancels it and shows the screen again; the answer still on its way is dropped, and what the action set loading is put back (`onRefreshWaitEnded`). A confirmed delete still finishes (`JRScene.deleteItem`). Ends at `timeouts.ACTION_WAIT_LIMIT_MS` if nothing else ends it | None |
| **Overlay action**, `appWaits.begin(LoadingKind.OVERLAY)` | An action the viewer pressed whose answer opens over the screen it was pressed on, so nothing on the screen changes: the SyncPlay menu's group list (`JRScene.openSyncPlayMenu`) | Cancels it and drops the late answer, so no dialog opens. The screen and overhang stay in view throughout. Ends at `timeouts.ACTION_WAIT_LIMIT_MS` if nothing else ends it | None |
| **Session change**, `signInStep.press` (sign-in steps); not built yet for sign-out, switching user, the server scan or the boot-time font download | A sign-in step: a server connect, a user pick, a password or Quick Connect sign-in, a server switch | Cancels the step and shows the screen it was pressed on; the answer is dropped when it arrives, and what the attempt saved is undone. The step commits (`signInStep.commit`) when its last server call returns, which also tells it whether Back got there first. After that only local work is left and Back is ignored ([ADR 0053](../adr/0053-back-cancels-every-wait.md)) | None |

**Plain** (`startLoadingSpinner()`) is a spinner no call site has given a kind yet: the spinner and the caller's text, nothing else. A call site moves to a kind only when it meets that kind's rules.

- **A screen's waits live on the screen, by name.** `screenWaits.begin(m.top, "results")` opens a wait in the screen's `loadingWaits` field, and `screenWaits.finish(m.top, "results")` ends it. `JRScene.bindLoadingWaits()` follows the active view's field, so a screen's waits show only while it is the active view. They go when it closes, hide while another view covers it, and show again when it returns, still counting from when each began. A screen can end only its own waits, so a late answer for a screen the viewer has left cannot stop the spinner of the one they are on. The spinner stays until the last open wait ends. Beginning an open wait restarts it (a new query replaces the last), and finishing one that is not open does nothing, so every exit path can call it. Don't end a screen's wait with `stopLoadingSpinner()`: that is the scene's spinner.
- **The scene's own spinner shows over a screen's waits.** `startLoadingSpinner()` and a deep-link fetch are waits the whole app is in. While one is up it owns the spinner, and the screen's waits show again when it stops. Its stop ends whatever scene spinner is up, which is why each call site moves to a named kind.
- **App waits outlive the screen that started them, and each is a Promise.** A playback start runs from a press on one screen to a player on another, so it cannot live on either. `appWaits.begin(kind, label)` (`source/utils/appWaits.bs`) asks the scene's `AppWaitHost` for a Promise, by `callFunc`, and the scene shows the wait until it settles, over the active screen's waits. The first settle wins and later ones do nothing, so every exit path ends it without checking, and code holding one start cannot end another.
- **How a playback start runs.** `QueueManager` opens it (`beginPlaybackStart`) and hands it to the player that mounts (`takePlaybackStart`), or to the photo viewer for a photo or slideshow. The player resolves it when its stream loads and fails it on a failed load or teardown. One nobody ends fails at `timeouts.PLAYBACK_START_LIMIT_MS` and is logged as an error. While it waits, it hides the screen Play was pressed on, and the overhang with it, by `opacity`, which neither the router nor the overhang controller touches. `AppWaitHost` holds the remote focus meanwhile. It sits outside the router outlet, so the hidden screen takes no keys; Back reaches `JRScene`'s [back arbiter](#the-back-arbiter--exit-confirmation), which cancels the start and shows the screen again (`AppWaitHost.cancelOnBack`), and other keys wait. When no start hides a screen, `AppWaitHost.releaseFocus` gives the focus back through the screen's `handleFocus`. A screen that plays sets `isPlaybackScreen` (`JRScreen.xml`), the photo viewer included, and reaching it is the one screen change that does not fail a start still waiting for its player (`appWaits.leftBehind`, from `AppWaitHost.failLeftBehind`).
- **A pressed action hides its screen the same way.** A pressed-action wait hides the screen it was pressed on and holds the keys in `AppWaitHost` as a start does; Back cancels it (`cancelOnBack`) and the screen shows again with its focus. An overlay action holds the keys without hiding: the screen and overhang stay in view, and Back cancels it the same way. The registry keeps the two apart, `hidden` for the screen a wait hides and `held` for the one whose keys it holds (`appWaits.holdsKeys`). A press from the overhang, which sits outside the screen, is held too: `holdFocus` remembers the overhang's focused node and `releaseFocus` gives the focus back to it.
- **A wait pressed from a dialog still holds the keys.** The dialog has the focus when the wait opens and gives it back to its opener when it closes, which is inside the screen being hidden. So `AppWaitHost.holdFocus` points the dialog's `returnFocusTo` at itself and saves the opener as the screen's `lastFocus`. A dialog opened over a screen the viewer has since left is held the same way: closing it would give the focus to the active screen (`closeRedirectsToActiveView` in `dialogClose.bs`), which is the one the wait hides, so `holdFocus` takes that focus too and gives the dialog its own target back if the wait ends first. The reverse also happens: a wait whose answer opens a dialog (Quick Connect's code) ends after the dialog took the focus from `AppWaitHost`, so `releaseFocus` points that dialog's `returnFocusTo` back at the screen's `lastFocus`.
- **A start can pause while the viewer answers a question.** `appWaits.pause` takes a start off the spinner, shows its screen and the overhang again, and stops its time limit, because the app now waits on the viewer, not on a load; `appWaits.resume` hides the screen again and starts the limit over. The start still holds the keys, so Back cancels it as before. A halted SyncPlay member's play pauses its start while the confirm dialog asks (`SyncPlayManager.claimPlay`), so the viewer reads the question over the screen they pressed Play on.
- **The text is only ever true.** "The server is taking a while" shows only for kinds whose wait is a server answer. A kind whose wait is not (buffering, a LAN scan, local teardown) gets no stage text rather than wrong text. The stage text has its own line under the spinner (`#loadingStageText`), so a caller's text above it (a channel name, "Downloading fallback font") stays. With several waits open, it counts from the oldest one with stages: that is how long the viewer has waited.
- **Why 8 s.** A normal wait never shows text: even a 512 MB Stick draws a large library's first page in about 3.4 s from a server that keeps up (measured 2026-09-24). The usual guideline is that a wait of around 10 s needs feedback and a way out.
- **The stages reach the viewer only on a wait allowed to run long.** A screen whose wait is one request on the default limit gives up at `timeouts.API_WAIT_MS`, so it shows "Still loading…" briefly and never the 30 s stage. Search makes four requests in sequence, so a slow search can reach it. A content load that can take longer needs a longer limit on its request as well as this kind.
- **A direct write to the scene's `isLoading` resets its kind to plain when the spinner stops**, so a later direct start that names no kind cannot inherit one.

## The back arbiter & exit confirmation

The outlet takes a routed view's Back first and calls `sgrouter.goBack()`. Back reaches `JRScene.onKeyEvent()` only when `goBack` did nothing. That happens at the root of the history, and also while a navigation is running, because sgRouter refuses `goBack` mid-transition. `JRScene` then decides, in this order:

| Check | Then |
|---|---|
| The remote is disabled (`isRemoteDisabled`, a plain blocking spinner) | Swallow every key |
| A deep-link fetch is running | Cancel it (`cancelDeepLinkResolve()`): Back aborts the cast |
| `isRouterNavigating()` | Swallow: the navigation that is settling owns this Back |
| An app wait hides the screen (`AppWaitHost.cancelOnBack`) | Cancel each one that has not committed (a playback start, a sign-in step) and show the screen again; a committed one keeps the Back |
| Otherwise | `showExitConfirmation()` |

`isRouterNavigating()` reads the router's `routerState.type` field. No router, an empty type, `NavigationEnd`, `NavigationError` or `NavigationCancel` means idle; anything else means a navigation is running. The field is read, never observed: a `routerState` observer coalesces quick writes and drops the final `NavigationEnd`, which once left a mirrored "navigating" flag stuck true so Back never offered to exit. A read always sees the latest value.

A screen that takes Back itself passes a refused one on, so it reaches the scene. Grids leave Back to the outlet, and Settings' `leaveScreen()` returns what `goBack` answered. The sign-in screens are the exception: `UserSelect` and `LoginScene` hand Back to the pre-login coordinator (`preLoginIntent`), not to the router, and keep it.

A key other than Back or Options that reaches `JRScene` while the scene itself holds focus and the router navigates is dropped too. `JRScreen.beforeViewClose()` gives the scene focus when a screen closes, so a key sent during the swap lands here and not on a removed node. A key a screen acted on reaches the scene with focus on that screen, so it is never dropped. In RTA builds each drop is counted (`dropKey()`), and `press` re-sends the counted keys ([ADR 0070](../adr/0070-keys-during-a-screen-swap-end-at-the-scene.md)).

`showExitConfirmation()` shows a `showConfirmDialog` and handles the answer itself, in the scoped observer `onExitConfirmResult`, which sets `m.top.exit = true` on yes. `main.bs` sees only the `exit` field it already observes. Answering on `main.bs`'s message port instead would cross threads for every field write and gain nothing.

The options key (Star) belongs to the screen. A screen that handles it in its own `onKeyEvent` does so, and the key never reaches the scene. It reaches `JRScene` when the screen did not take it: focus was in the overhang row, which sits outside the screen, or the screen let it pass. The scene then gives the screen its focus back and calls `JRScreen.onOptionsKey()`, as Back from the row calls `leaveScreen()`. The base opens a slide-out panel when `isOptionsAvailable` is true and `nodeHelpers.findOptionsPanel()` finds one with a `panelList` (the server list): it sets `lastFocus` to the view's `focusedChild`, shows the panel and focuses its list. A screen with its own Star behavior overrides the hook with the function its key handler runs (Settings' `leaveScreen()`), so the key means the same wherever focus was. On any other screen the base makes Star do what the settings icon does: `JRScene.openSettingsIconFromStar()` calls `openPageMenu()`, which shows the page's menu where the screen declares page settings (Home, a library) and opens Settings where it declares none (details, search). It does so only while the overhang and its cluster show, so before sign-in and on a player Star does nothing. Settings opened this way, directly or from the menu's **All settings**, leaves no `overhangReturnIcon` on the screen, so Back returns to where Star was pressed, not to the settings icon: `openPageMenu`'s `isFromIcon` is true only for a press on the icon, and it rides through the menu and its pickers. The scene never opens a screen's panel itself: when it did, Star from the row on a library crashed, because a library's panel was not the slide-out kind. While the router navigates, the scene drops Star, as it drops Back. Back from a library runs the library's `onDestroy` at once, but Home becomes the active view only a turn later, so a Star in between would reach a screen already torn down. The scene also calls no hook on a screen whose `isClosed` is true, which `JRScreen.beforeViewClose()` sets before `onDestroy` runs: a closed screen can stay the active view for a moment, whatever the router reports.

## Replacing an active player

A playback cast can arrive while a player is on screen. `replayDeepLinkRuntime()` (`source/replayRoute.bs`) hands it to `JRScene.resolveDeepLink`, and once the item is fetched `onDeepLinkResolved` calls `replayDeepLinkReplacingPlayer(detailsRoute)`. That does two things:

1. Calls `teardownForDeepLink()` on the active view, which stops playback at once, so nothing keeps playing. `PlayerHostView` destroys its player, which reports the stop to the server; `AudioPlayerView` stops the audio node and leaves the rest to its `onDestroy()`.
2. `navigateChainStep(["/", targetRoute], 0)`: Home first, then the target. Home's `clearStackOnResolve` clears the stack, the player included. When its `navigateTo` promise settles, the chain mounts the target, which starts playback. Back then goes Player, Details, Home, with nothing of the old item left.

One cast skips both steps: a plain play of a video while this Roku follows a SyncPlay group (`syncPlayQueue.castGoesToGroup`). `onDeepLinkResolved` hands the fetched item to `SyncPlayManager.castToGroup` with the player left up: the group takes it as the viewer's own press without the local queue being replaced first, and its answer reloads the player in place, so a refusal leaves the queue and the viewer's picks as they were. A cast of the video this member's player is already on, in step with the group, changes nothing but the toast. A cast the group cannot take goes the springboard route. Tearing the player down would halt the member first ([playback.md](playback.md)).

The chain follows `navigateTo`'s promise, which the router always settles, not the `routerState` observer. An earlier design popped the player with `goBack()` and waited for that observer to report `NavigationEnd`. It stranded every cast on device, because the observer drops that value and `goBack` returns a Boolean with no promise to wait on ([ADR 0020](../adr/0020-router-settle-primitive.md)).

**Any other deep link over a player is dropped.** Display mirroring in `jellyfin-web` sends an `open` for every item a casting user browses, which would push `ItemDetails` over the video. `replayDeepLinkRuntime()` drops an `open` when `wouldStackOverActivePlayer()` finds a player active. The same check covers a Roku `open` deep link during playback. See [remote-control.md](remote-control.md).

## Replacing one player with the other

A queue can move from a song to a video, or back, and each has its own routed player. The open player asks for the other through `QueueManager.playQueue`, so the request reaches `onPlaybackLaunchRequested()` while a player is the active view (`isMediaPlayerSubtype`). A plain `navigateTo` would cover the open player instead of closing it, and **Back** from the new one would show the old one again, stopped.

`replacePlayer()` closes it first:

1. Every launch from a screen that is not a player sets a router checkpoint on that screen. `popToCheckpoint()` goes back to it and closes the player. Unlike `goBack()`, it returns a promise, so the next step waits for the real end of the navigation.
2. The router has to show that screen on the way. `onActiveRoutedViewChanged()` opens a playback start in the same render pass, which hides the screen and the overhang before they are drawn. The next player takes the start and ends it.
3. Once the pop settles, `AppWaitHost.holdScreenFocus()` takes the keys back from the screen the router focused, and `playQueue()` runs again, now with no player open. It asks the queue afresh, because a second **Next** during the swap can have moved it on. **Back** before that cancels the start, and the viewer stays on the screen.

A **Next** pressed while a player is still opening finds the router busy. `replacePlayer()` holds that refusal and tries once more when the router is idle, as `navigateThenFocus()` does.

## Focus management

sgRouter leaves focus to the views. `JRScene` asks a view to take focus through `sgrouter.setFocus()`, which reaches `JRScreen.handleFocus()`, and the lifecycle bridge does the rest:

1. **On suspend**, `saveLastFocus()` walks to the deepest focused node and stores it in `lastFocus`.
2. **On open or resume**, `onScreenShown()` restores `lastFocus`. A screen can override it to fetch data first, then focus.
3. **On `handleFocus`**, `restoreScreenFocus()` restores `lastFocus`, else focuses the view. A screen that restores focus some other way overrides `restoreScreenFocus()`, never `handleFocus()`.

Saving the deepest node, not only `focusedChild`, is what returns the cursor to the right row of a list inside a tab inside a screen. It works as long as `lastFocus` still names what the view shows on return, and nothing takes focus it should not. Three facts decide when it fails:

- **The router calls `handleFocus` after `onScreenShown`.** `sgrouter_showView` runs it in the `finally` of the open or resume promise, so the base restores `lastFocus` a second time. A screen that chooses focus on return from anything but `lastFocus` overrides `restoreScreenFocus()`, the function both paths reach, or the second call undoes the first. `Home.restoreHomeFocus()` and `BaseGridView.restoreGridFocus()` (a load that failed or finished while covered) do, and each calls `restoreOverhangIconFocus` first, as the base does: the cluster icon the screen was left by comes back focused on return ([the overhang row](#the-overhang-row-up-down-and-the-cluster)).
- **`handleFocus` has these callers, and one is only a notice.**

  | Caller | `routerFocused` | Takes focus |
  |---|---|---|
  | `JRScene`'s `sgrouter.setFocus()` | `true` | Yes |
  | The router, right after `onViewOpen` or `onViewResume` | the router's own flag, often `false` | Yes: this is the call that focuses the player |
  | `AppWaitHost.releaseFocus` | not set | Yes |
  | `sgrouter_onFocusChildChanged`, when focus leaves the outlet | `false` | No |
  | `JRScene.onFocusRecoveryDue`, one turn after that notice found focus on no node | not set | Yes, if focus is still on no node |

  Taking focus on the last call would pull it back from the overhang (outside the outlet), a dialog or `AppWaitHost`. So `JRScreen.handleFocus()` leaves focus alone when no show is pending (`m.isShowFocusPending`, set by `onViewOpen` and `onViewResume`, cleared by the next `handleFocus`), `routerFocused` is `false`, and another node holds focus (`isFocusHeldElsewhere()`). Focus stranded on the bare scene still gets restored, but not from the notice: the router sends it from inside the focus change that dropped the focus, and a screen that focuses a node from in there leaves two nodes reporting `hasFocus()`, one of them drawn focused until it is focused again. So the notice asks `JRScene.recoverFocusSoon()`, whose timer calls `handleFocus` one message-loop turn later if no node has taken focus meanwhile. A `setFocus(false)` followed by a `setFocus(true)` elsewhere therefore needs no recovery at all. An open overlay dialog that holds focus beats every row of the table, the first call after a show included: `handleFocus()` returns `false` (`isOverlayDialogFocused()`), because a navigation can settle under a dialog its own load raised. On a Stick 4K (2026-11-07), a cast to a halted SyncPlay member loaded `ItemDetails`, whose deep-link play opened the confirm dialog, and the router's `handleFocus` with `routerFocused` true then pulled the remote onto the details buttons. The screen's own `onScreenShown` takes focus earlier still, on open and on resume, so `onViewOpen` and `onViewResume` run it through `showScreenKeepingDialogFocus()`, which puts the focus back on the dialog's focused node afterwards. When the dialog closes, `closeOverlayDialog` hands focus to the active view's `handleFocus` if the node it would return to is in a screen the viewer has left (a screen nested in the active view, like the player's OSD, is part of it). When the screensaver ends, `main.bs` calls `onScreensaverExited` instead of `onScreenShown`: it refreshes the screen, then gives the focus back to the node that held it (a dialog, the overhang row, `AppWaitHost`), unless the refresh left the focus outside the screen. On a Stick 4K (2026-11-08), the screensaver itself left the focus where it was, and the direct `onScreenShown` call moved it from an open dialog or the overhang row onto Home's rows.
- **A detached view's nodes still report focus.** Measured 2026-09-25 on an Ultra (Roku OS 15.3.4), with `BaseGridView` detached under an `ItemDetails`: `setFocus(true)` on its grid returned `true`, and the grid's `hasFocus()` and the view's `isInFocusChain()` both read `true`, while the real focus stayed on the details Play button, which kept answering keys. Routes no longer detach, but the rule stands: `hasFocus()` and `isInFocusChain()` cannot tell whether the viewer is on a view that can be covered. A timer or observer that acts for the viewer (narration, a toast) checks a flag the view keeps from `onScreenShown` and `onScreenHidden` instead: `m.isShown` in `BaseGridView` and `schedule.bs`.

## Overhang controller

`JROverhang` is the top bar, one row: the logo (before sign-in only), the tab bar (the screen's views as text tabs, one selected) or the title in its place, the user dropdown (Home, Settings and Search), the fixed cluster (search and settings) and the clock. The cluster is the same on every screen that shows it; a control only one screen has belongs on that screen, next to its state. The cluster is a `JROverhangIconBar`, which lays out `JROverhangIcon` buttons by `iconBarNav`; Left and Right walk tab bar, dropdown and cluster as one row that wraps at both ends. Sizes, gaps and glyph rules are in [design-system.md](design-system.md#the-overhang-row). It belongs to `JRScene`, not to any view. A view describes what it wants in its `JRGroup` fields, usually in `init()`, and never touches `JROverhang` directly. The controller copies those fields onto the overhang when the active view changes, so the whole bar changes in one frame.

`JRScene.onActiveRoutedViewChanged()` runs whenever `m.global.activeRoutedView` is written:

1. If the field still holds the same node, it returns. The observer fires many times per navigation for one write (measured 2026-10-07: 23 to 46 times).
2. The previous view is hidden: `hideCovered()` for a `JRScreen`, `visible = false` for anything else ([the screen swap](#the-screen-swap)). Its overhang observers are removed (`unregisterOverhangData`).
3. If the new view is a `JRGroup`, `registerOverhangData()` copies and observes its fields.
4. `bindLoadingWaits()` follows the new view's `loadingWaits`, and `AppWaitHost.failLeftBehind` fails a playback start the viewer has left.

`registerOverhangData()` keeps these behaviors:

- **Tabs before title.** It sets `overhang.tabs` before `overhang.title`, so `onTabsChanged` can hide the title before it draws, with no flash from title to tabs.
- **`selectedTabId` both ways.** When the viewer changes tab in the overhang, `JRScene.onOverhangTabSelected()` writes the view's `selectedTabId`, which the view observes to swap its content. Home uses it for its Home and Favorites tabs, and a library for its views.
- **The selection travels with the tabs.** `JRScene.projectOverhangTabs()` writes `selectedTabId` and the tabs together, in that order, at bind and whenever the view's `overhangTabs` change. The bar reads the selection when the tabs arrive, so tabs sent alone would be drawn with the previous screen's selection, or, when that id is not among them, would select their first tab and report it as a tab press. So a view sets `selectedTabId` before `overhangTabs`, and its handler ignores the tab it already shows: the projection's write comes back to it through `onOverhangTabSelected()`.
- **A selection the screen changes itself is drawn at once, through `switchTab`.** A press travels from the bar to the screen, and the projection runs only at bind and when the tabs change. A screen can also change its own tab while it stays on show: a library when a link names a tab, and Home when it opens on the tab its route names. It does so only through `JRScreen.switchTab(tabId)`, which writes `selectedTabId` and then calls `JRScene.drawTabSelection()`. That runs the projection again for the active screen when the bar shows another tab, so the bar keeps its tabs and moves the selection, in or out of a navigation. A covered screen's change is drawn when it is bound again. The scene does not observe a screen's `selectedTabId`: unobserving it on a covered screen would remove the screen's own observer too (`ObserverRegistry.spec.bs`). The build enforces `switchTab` (`own-tab-outside-switch-tab` in `field-observer-wiring`).
- **A library declares its tabs after the bind.** `BaseGridView.openLibrary()` runs once, when the screen gets its item: it resolves the tab to open on, sets `selectedTabId`, then `overhangTabs` from the presenter's views. A screen with one view (a collection, a folder, a studio, network or genre opened inside a library) declares none and keeps its title. The tab it opens on is the one its route's context names when the library offers it (a deep link's `tab`, or the tab a reload returns to), else the default tab. After that only a tab press changes the tab (`onTabChanged`), or a link to the library on show that names one (`onRouteUpdate`, which writes `selectedTabId` as a press does): every reload goes through `loadView()`, which resolves nothing. A tab press never changes the router's address. A tab is a view plus what is fixed on it (`gridQuery.viewOfTab`): the Favorites tab of a movie or TV library is the content tab's view with favorites fixed on.
- **Logo and user dropdown.** The scene shows the logo while no user is signed in (`user.IsAuthenticated()`, as for the cluster), so no screen declares it. `shouldShowUserDropdown` is copied and observed with the tabs and title, so the bar settles in one frame. It is a boolean because the controller takes the name from the signed-in user (`applyOverhangUserDropdown`): a view says only whether the dropdown shows. Home, Settings and Search show it.
- **The cluster.** The SyncPlay, search and settings icons are not a view's to declare: the controller shows them (`isClusterVisible`) whenever a user is signed in (`user.IsAuthenticated`), so they are on every screen that shows the overhang, except a player (`appWaits.isPlaybackScreen`): the app has no now-playing control, so leaving a player through the cluster would strand its media. It also forgets where the row was last left from (`resetRowMemory`) on each screen change. The SyncPlay icon is the controller's too (`applySyncPlayIcon`): first in the cluster when the user policy's `syncPlayAccess` allows it, absent when it is None, absent too until the server's push channel is known (`remoteChannelStatus`, so a server with the channel never flashes a disabled icon), shown disabled without one (`JROverhangIcon.isDisabled`; a press explains that HTTPS needs the plugin, and no group list is read), drawn in `colorSecondary` while `SyncPlayManager.inGroup` (`JROverhangIcon.isActive`), which it observes, and marked with a dot while a group exists to join (`JROverhangIcon.hasBadge`); applied again on each screen change because the user can change, and the bar is rebuilt only when the icon comes or goes. The server tells a session about a group only once it is a member, so the badge comes from reading `/SyncPlay/List`: every `syncPlayMenu.GROUPS_POLL_MS` on `syncPlayGroupsTimer`, on each screen change and membership change, and from the menu's own fetch, one read at a time, only while `syncPlayMenu.pollsGroups` holds (the cluster is on screen, the icon is shown, the push channel is available, the viewer is in no group). A failed read clears the badge, and an answer that lands after the reads stopped is dropped.
- **Clock.** `isClockVisible` defaults to true on `JRGroup`, and a view sets it false to opt out. The controller shows the clock only when the view allows it and the viewer has not turned on Hide clock (`uiDesignHideClock`), through `resolveClockVisible`. Views don't read that setting, so it holds on every routed screen.

### The overhang row: Up, Down and the cluster

The row's keys and presses are handled once, by the scene, not by each screen:

- **Up from a screen's top** calls `JRScreen.focusOverhang()`, which saves the screen's focus and asks the overhang for `focusRow`: the element Down last left the row from on this visit, else the first shown (tabs, dropdown, cluster), chosen by `overhangRow.entryElement`. Each screen decides what its top is: Home's first row, the grid's first row (or its genre rows, or the retry button), the details description (or the track row or the buttons when nothing sits above them), the first Settings item, and the search keyboard's top row.
- **Down on any row element** sets the overhang's `requestFocusReturn`; `JRScene.onOverhangFocusReturn` calls the active screen's `returnFocusFromOverhang`, which is `restoreScreenFocus`. **Back in the row** leaves the screen, one press per screen, through `JRScreen.leaveScreen` (the row sits outside the outlet, so the key reaches the scene): focus goes back to the screen first, then the screen goes back. Settings overrides `leaveScreen` to apply its changes first, and at the history root Back is the exit prompt. **Options in the row** returns focus to the screen first (`returnFocusFromOverhangRow`) and goes on to open the screen's panel.
- **The settings icon on a screen with page settings opens a menu, not Settings.** A page setting is one whose value belongs to the screen on show (a library view's layout), or an app-wide setting a pick visibly changes there (Home's Row Layout). A screen only declares them: `JRScreen.pageSettingsEntries()` returns `{ id, title, options, selected }` per setting (plus an optional `valueTitle`, the value the menu row shows when the selected option's own title reads badly there, an optional `pickerTitle`, the heading of the entry's list when it has more to say than the entry's title, and an optional `isSelectedProvisional`, true when the selected option is what the screen draws but not what is saved, so picking it still counts as a change, and an optional `icon`, the glyph in the row's gutter), and `onPageSettingChanged(id, value)` saves and applies a pick. The rows wear their glyphs as the player's gear menu does, **All settings** always the gear (`pageSettings.ALL_SETTINGS_ICON`), so every settings menu in the app reads one way. The scene presents them through `JRScene.openPageMenu()`, the one way the menu opens: a menu hanging under the icon with the entries above **All settings**, then a list of the chosen entry's options, with Back there returning to the menu on that entry's row. A screen that declares none (the default) opens Settings in one press. The screen opens no dialog and knows nothing of the icon's position, so a new screen adopts this by writing those two functions; `source/utils/pageSettings.bs` builds the rows. An entry for an app-wide setting comes from `pageSettings.settingEntry()`, which takes the setting's title, options and their order from `settings.json`, so it reads as it does in Settings; an integer setting is offered as steps, the value in force placed among them. Home's entries are built that way (`homePageSettings.entries()`), and so is a library's Item Titles. There is no limit on the count of entries: a library offers four and Home five, in one flat menu, so every entry is one press from the icon. The dialogs are the screen's for teardown (`owner`), so covering the screen cancels them.
- **A cluster press** sets `iconAction` with the entry id. `JRScene.onOverhangIconAction` offers it to the active screen first (`onOverhangAction`), else opens the page menu for the settings icon (above) or routes it through `openClusterRoute`, which drops the press when its route is the screen on show (Search on Search, Settings on Settings: the screen's underlined title already says where the viewer is) and otherwise calls `routerNavigate`, never a bare `sgrouter.navigateTo` ([the refused-navigation retry](#navigation-functions-on-jrscene)). For a press on the icon, the screen the viewer leaves keeps the icon's id in its own `overhangReturnIcon` (Star opening the same route keeps none, above), so each screen of a chain (a library, then search, then Settings) keeps its own and the id goes with its screen. When that screen returns, its `restoreScreenFocus` focuses the icon through `restoreOverhangIconFocus` before its own restore: a peek from `onScreenShown` keeps the id, and the resume's restore clears it.
- **The SyncPlay icon** opens a dialog, not a route (`openSyncPlayMenu`): one `/SyncPlay/List` fetch under a pressed-action wait, then one list while in a group (**Resume with Group** for a halted member, then **Leave Group**; named after the group, its members in the parenthetical) or the groups to join with a New group row last, or an alert (no groups, or a failed fetch). The rows and the access rules are pure (`syncPlayMenu`); the manager posts Join, New and Leave, and the server's answer arrives as frames it publishes. Its `notice` field is the scene's toast (`onSyncPlayNotice`, texts from `syncPlayMenu.toastFor`): the manager holds no translation.
- **A dropdown item** sets `userMenuAction`, which the scene relays to its own `userMenuAction` field for `main.bs`.
- **Settings opened from another screen:** a theme or language change there reloads Home, which clears the stack, so `reloadRoutedHome` navigates on to the route Settings was opened from (`m.settingsOrigin`, a `{ path, context }` step of `navigateChainStep`). The origin mounts fresh, with Home under it. What it comes back with is the screen's to say: when Settings opens, `routeOfActiveView()` asks it (`JRScreen.reopenContext()`, empty by default) and merges the answer over its route's context (`screenReopen.contextFor`). A library and Home answer with the tab on show and read it back when they open (`screenReopen.tabOf`), so each returns to its tab. Nothing else is kept: not the scroll position, and not the tab of a Home left under a library. A player is never the origin (`appWaits.isPlaybackScreen`): it starts its queue when it mounts, so a reload from Settings over a player lands on Home.

## `SceneManager` is a service node

`components/data/SceneManager.bs` holds no navigation stack. It lives at `m.global.sceneManager` and keeps:

| Member | What it is |
|---|---|
| `isDialogOpen` | Whether a dialog is on screen, on either channel: Roku's modal `m.scene.dialog` and the overlays (`isOverlayDialogOpen`). The OSD inactivity hide (`OSD.inactiveCheck`), `VideoPlayerView` and `VideoNotification` ask it before acting |
| `setBackgroundImage` | Passes through to `JRScene.setBackgroundImage` |
| `refreshThemeColors` | Walks the overhang and applies `m.global.constants` again |
| `currentUser` | A field whose `onChange` handler, `updateUser`, updates the overhang |
| `resetTime` | Resets the overhang clock |
| `reloadHome` | Sets `reloadHomeRequested`; `main.bs` observes it and calls `JRScene.reloadRoutedHome` |

`SceneManager` shows no dialogs: every dialog goes through `source/utils/dialogs.bs`. `isDialogOpen` stays on it because it answers for both channels at once.

### The standard dialog system (`source/utils/dialogs.bs`)

Each helper creates a dialog, presents it and returns it. The answer arrives on that dialog's own `result` field, so there is no shared field for two dialogs to overwrite. [dialogs.md](dialogs.md) is the standard for how a dialog looks and behaves; this section covers the helpers, the result and how dialogs relate to navigation.

| Helper | Component | Channel |
|---|---|---|
| `showAlertDialog` | `JRDialog` | Overlay. An optional second button beside OK (`result.buttonIndex` 1) is for an action that stays on the alert's subject, such as **Details** on a playback error. Two answers to a question are `showConfirmDialog` |
| `showConfirmDialog` | `JRDialog` | Overlay |
| `showChoiceDialog` | `JRDialog` when the choices fit as buttons (`choicesFitAsButtons`), else `JRListDialog` through `showListDialog` | Overlay |
| `showStillWatchingDialog` | `JRDialog` with `anyKeyResolves`: any key answers | Overlay |
| `showListDialog` | `JRListDialog`. An optional `icons` array puts a glyph beside each row, for action lists; pickers use that space for the check on the current choice | Overlay |
| `showChecklistDialog` | `JRListDialog` with `multiSelect`: OK ticks a row, Back leaves, the ticks arrive as `result.checkedIndexes` ([dialogs.md](dialogs.md#6-ok-is-the-commit-and-back-only-leaves)) | Overlay |
| `showOverflowMenu` | `JRListDialog` anchored to a button, sized to its rows, with no title ([dialogs.md](dialogs.md#presenting-and-tearing-down)) | Overlay |
| `showInfoDialog` | `OverviewDialog` | Overlay |
| `showReportDialog` | `OverviewDialog`, with label and value rows. Setting its `sections` again with the same row ids rewrites the values in place ([dialogs.md](dialogs.md#a-read-only-body-can-be-a-paragraph-or-rows)) | Overlay |
| `showQuickConnectDialog` | `QuickConnectDialog` | Overlay |
| `showKeyboardDialog` | `JRKeyboardDialog` | Roku's modal channel (`m.scene.dialog`): the OS owns the keyboard |

Every helper takes a `DialogId` first, and the open dialog carries it in `dialogId`. That says which dialog it is. The shared `jrDialog` node id is a different thing: it says that an overlay dialog is open.

From a component, pass `onResult` (a function name in your scope) and the helper wires a scoped observer. From main-thread code, leave it out, observe the dialog on your message port, and check that the result's node is yours (`dialog.isSameNode(m.myDialog)`) before acting, as `replayRoute.onServerSwitchDialogResult` does. The result has the same shape either way: `{ cancelled, confirmed, buttonIndex, buttonText, optionIndex, value, externallyCancelled, checkedIndexes }`. `externallyCancelled` is true when code closed the dialog (`cancelOpenDialog`, or a newer overlay replacing it) and false when the viewer did, Back included. Only a handler that acts on its result needs it ([dialogs.md](dialogs.md#presenting-and-tearing-down)).

**Overlays are appended to the scene, not to the screen that opened them**, so one outlives a routed view destroyed under it. A screen that opens a dialog tears it down itself, and `JRScreen.beforeViewClose` abandons one it missed:

| Verb | Delivers | Use when |
|---|---|---|
| `abandonDialog(dialog)` | nothing | You own it and your scope is being torn down (`onDestroy`): nobody is left to receive a result |
| `cancelOpenDialog()` | a canceled result, on either channel | Someone else owns it, is still alive and waits on its answer (a main-thread flow such as the deep-link server switch). It looks the same as the viewer pressing Back |

`PlayerHostView.prepareToLeaveMount()` uses both at the end of playback: it abandons its own dialogs (the error dialog, the playback report, the track picker, the still-watching prompt), then cancels whatever else is open.

### Exactly one overlay dialog

Roku's modal channel holds one dialog: the OS replaces whatever was there. The overlay channel does not, so JellyRock keeps it to one. Two overlays would share the `jrDialog` id, so `findNode` would find the wrong one, and the lower dialog would stay visible but take no keys.

`presentOverlayDialog` therefore replaces: it cancels the overlay on screen through that dialog's own resolve guard, so its owner gets the canceled result Back would have produced, then appends the new one. That is safe at every call site: the replaced dialog's owner gets what Back would give it, and every handler acts on a yes only when `confirmed` is true. It still logs a warning, because two overlays racing points at something upstream, such as two casts at once.

- **A main-thread owner needs no code for this.** Its message port delivers the canceled result only at the next `wait(0, m.port)`, after the flow has moved on to its new dialog, so its identity check rejects the old one. `replayRoute.onServerSwitchDialogResult` is the example.
- **The modal channel is never replaced.** `cancelOpenDialog()` closes both channels, but `presentOverlayDialog` replaces only an overlay. Canceling an open keyboard throws away what the viewer typed (`ConfigList` and `SetServerScreen` apply the value only when `confirmed`), which is a worse trade than closing a yes-or-no question. The two channels can be open at once, and nothing arbitrates between them.

## Known cruft

Tracked in [`tech-debt.md`](tech-debt.md): search by `area` for navigation, `sgRouter` and `SceneManager` entries.
