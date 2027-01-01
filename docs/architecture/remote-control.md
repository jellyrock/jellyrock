---
topic: remote-control
related-files:
  - components/remotecontrol/RemoteControlTask.bs
  - components/remotecontrol/RemoteControlTask.xml
  - components/websocket/web_socket_client/WebSocketClient.brs
  - components/websocket/README.md
  - source/remotecontrol/remoteCommand.bs
  - source/remotecontrol/remoteProtocol.bs
  - source/utils/backoff.bs
  - source/remotecontrol/remoteDispatch.bs
  - source/syncplay/syncPlayInbox.bs
  - source/replayRoute.bs
  - source/utils/deviceCapabilities.bs
  - source/main.bs
  - source/utils/globals.bs
  - source/api/userAuth.bs
  - components/home/Home.bs
  - scripts/lint/socket-auth-binding-check.js
  - docs/architecture/remote-control-longpoll-contract.md
last-reviewed: 2026-11-16
---

# Remote control: cast to JellyRock

Another Jellyfin client (web or mobile) can drive playback on JellyRock from Jellyfin's **Play On** menu: cast an item, then pause, seek, skip or stop it from that client. JellyRock is the receiving half of Jellyfin's session remote-control protocol.

## Two transports, one command stream

Jellyfin pushes remote-control commands (`Play`, `Playstate`, `GeneralCommand`) to a session over a `WebSocket`. There is no ECP, SSDP or DLNA path: with no open socket, the server drops the command. A session shows up as a cast target only when its capabilities report `SupportsMediaControl = true` and it has an active controller. On the session, Jellyfin exposes that combination as `SupportsRemoteControl`, the field its cast-target filter reads.

So JellyRock has two transports that feed one normalized command stream:

1. **`ws://` (#666).** Against a plain HTTP server, JellyRock opens Jellyfin's own session socket. No server changes are needed.
2. **HTTPS long-poll (#667).** Roku has no TLS on sockets (`ifSocketOption` offers none, so there is no `wss://`), so a secure server cannot use the first transport. Instead the **JellyRock Companion** server plugin (repo `jellyfin-plugin-jellyrock`) queues the same commands, and JellyRock pulls them with an authenticated HTTP long-poll over TLS (`roUrlTransfer`). The versioned wire contract is in [`remote-control-longpoll-contract.md`](remote-control-longpoll-contract.md).

`RemoteControlTask.runReceiver` picks the transport from the server scheme (`remoteProtocol.isHttpServer`):

- **`http://`:** the `ws://` socket, with no probe.
- **`https://`:** probe the plugin with `GET /JellyRock/RemoteControl/info`. A `200` whose body carries the expected `CONTRACT_VERSION` starts the long-poll loop. A "no plugin" answer leaves JellyRock dark until a later probe succeeds: no cast target is advertised meanwhile. `buildSocketUrl` returns nothing for a non-HTTP server, so an `https://` session's token never goes out over cleartext `ws://`.

The receiver also publishes whether it has a push channel, as `m.global.server.remoteChannelStatus` (`serverCapabilities.STATUS_*`), because SyncPlay needs one. It is unknown at the start of each run, `available` once the socket opens or the plugin probe answers with the expected version, and `unavailable` when the probe answers an HTTP error or a version it does not implement, and when the session socket is down past one quick reconnect (`remoteProtocol.socketDownMarksUnavailable`), so the SyncPlay icon disables until it is back. A socket that never opened in this run leaves the status unknown, and a stable session that drops gets one reconnect first, so a blip does not flicker the icon. Pressing the disabled icon explains which channel is missing: the plugin on an HTTPS server, a reconnecting socket on an HTTP one; a member already in a group still gets its menu. A plugin transport failure with no HTTP status leaves it as it was. The HTTPS path keeps probing: with backoff after a transport failure or a server error, slowly (`remoteProtocol.PLUGIN_RECHECK_MS`) after a "no plugin" answer so a plugin installed later is found, and straight back to probing when the plugin goes away mid-session. It is written only on a change, since a Task thread writing `m.global` costs a rendezvous.

On HTTPS the plugin owns the capability. JellyRock advertises `SupportsMediaControl` as `false` there (`deviceCapabilities.bs` checks the scheme), and the plugin forces it `true` while a poll is live and revokes it when polling stops. That revocation follows the plugin's poll freshness, not `LastActivityDate`, and it is what drops a closed JellyRock from the cast list. The `ws://` path gets the same from the socket disconnect. Verified on a device: with the app closed, `SupportsRemoteControl` turned false within the grace window, though other traffic kept `LastActivityDate` recent.

## Threading: a Task owns the transport, the main thread dispatches

The socket is I/O, so it lives on a Task thread. But the seams a command drives (`stashDeepLink`, `onRuntimeDeepLink`, `getActiveView`, `roAppManager`, `m.scene.callFunc`) are main-thread code. So the flow splits:

```text
                RemoteControlTask (Task thread)                     main thread (Main() loop)
 Jellyfin  ─ws─▶ WebSocketClient ─▶ remoteCommand.parseMessage ─▶ dispatchCommand field ─▶ remoteDispatch
   server        (adopted)           (pure normalize)              (observed by main.bs)     ├─ play     → stashDeepLink + onRuntimeDeepLink
                                                                                             ├─ navigate → stashDeepLink + onRuntimeDeepLink
                                                                                             ├─ route / goback → m.scene.callFunc("routerNavigate" / "routerGoBack")
                                                                                             └─ transport→ getActiveView().handleTransport(evt)
```

- **[`RemoteControlTask`](../../components/remotecontrol/RemoteControlTask.bs)** runs the adopted `WebSocketClient` object on its own thread ([its README](../../components/websocket/README.md)). It parses each frame, answers keepalive requests, reconnects with backoff and hands normalized commands on. It never dispatches, and it never logs the socket URL, which carries the token.
- **`remoteCommand.bs` and `remoteProtocol.bs`** are pure: no node, no socket, no `m.global`. They hold the wire-protocol parser and the transport helpers (the HTTP check, URL builders, the keepalive frame), and have unit tests in `tests/source/unit/remotecontrol/`. The reconnect delay comes from the shared `backoff.nextDelayMs` ([`backoff.bs`](../../source/utils/backoff.bs)), which the TV guide's retries use too.
- **`remoteDispatch.bs`** is the main-thread adapter, the one place a remote command calls the deep-link and player seams. Voice uses the same `dispatchTransport`: the `roInputEvent` branch in `main.bs` calls it, so voice and cast control the player identically.

The command rides a field on the Task node, `dispatchCommand`, which the main loop observes. A Task-node field observed on a port delivers; an `m.global` field observed on a port does not (the delivery defect noted in `main.bs`). That is why the field lives on the Task.

**SyncPlay frames do not take that road.** The receiver writes them straight to the SyncPlay manager's `frames` field (`RemoteControlTask.sendSyncPlayFrame`), which the manager observes on the render thread, so they never wait on the main loop. The server sends a command and a group update back to back, and on the one-field road a frame has reached the manager about 20 seconds late, after the frame written behind it (seen five times, 2026-11-11 to 2026-11-15, on a Streaming Stick 4K). So the hand-off does not count on one notification per frame, the same idea as the API pool's ([api.md](api.md#the-coalescing-problem-why-children-not-fields)):

- The receiver numbers and stamps each frame and writes the last few together ([`syncPlayInbox.push`](../../source/syncplay/syncPlayInbox.bs)).
- The manager applies each number once, in order (`syncPlayInbox.take`), whichever write brings it.
- While a group may be sending, the manager's `inboxTimer` reads the field again every second, so a frame whose notification never came still lands.
- A frame that arrived any way but with its own notification, or more than two seconds after its stamp, gets a `SyncPlay frame late` warning naming its number, its age and what brought it. That line is how a late frame is located.

Cast commands keep the one-field road: they rarely arrive back to back, and their seams are main-thread code.

## Lifecycle

`setGlobalNodes` (phase 2) creates the Task node on `m.global` but does not start it, because it needs the session token.

- **Start:** `Home`'s first-run block launches it with `launchTask()` after sign-in, next to the capabilities POST and the pairing report ([below](#cold-launch-pairing-report-668)), and right after it the SyncPlay manager's `leaveStaleMembership`, so a membership the last session left behind is ended with the receiver up to carry the server's answer ([playback.md](playback.md#syncplay-the-player-follows-the-group)). First run is per Home instance, so the receiver restarts on each fresh sign-in, including after a server switch. The node is app-wide and never replaced: `main.bs` observes its `dispatchCommand` once at start-up, so a new node would go unheard. A new Home with no sign-out since the last one relaunches the node while it runs, which Roku ignores, and the one receiver keeps listening. The `no-same-node-relaunch` suppression on that launch records this.
- **Stop:** `SignOut` in `source/api/userAuth.bs`, the one teardown point for sign-out and server switch (a switch reaches `SignOut(false)` once the new server answers its probe). So the socket never outlives a session. `StopRemoteControlReceiver()` stops the receiver, and the socket goes with its thread: the client is an object on that thread, not a task of its own.
- **Commands that arrive after sign-out are dropped.** For the same reason, a command already queued on the main thread's port still drains after `SignOut`. `remoteDispatch.dispatch` drops any command while `user.IsAuthenticated()` is false, with a console line, and the SyncPlay manager drops a frame the same way (`applyFrame`). It belongs to the session that ended: kept, a route command would open after the next sign-in, and a `DisplayContent` would open the old session's item for whoever signs in next. A cold-launch cast is not affected, because the plugin wakes the app with a Roku launch, not through the receiver ([below](#cold-launch-pairing-report-668)).

### The socket runs on the receiver's own thread

`connectAndPump()` creates the adopted client as a plain object, runs it once per pass (it waits a moment for the socket, reads what the socket holds and decodes every complete frame) and then handles every event that pass produced, in order. Nothing crosses a thread between the socket and `handleFrame`.

The client once ran in a Task of its own and handed each message to the receiver through a node field the receiver waited on. Twice in a 2,000-step SyncPlay soak (2026-11-15, Streaming Stick 4K) a frame was held before the receiver had it and released when the next frame arrived, about 17 seconds later; the same kind of hand-off, one hop further on, had held frames before (see Threading above). With the client on the receiver's thread there is no hand-off left, one thread fewer, and no socket thread to release (the #728 leak class no longer applies here). Decision `syncplay-socket-runs-in-receiver` records it.

- **A reconnect is told to SyncPlay.** Every `on_open` after the first in a receiver run marks a reconnect, but the tell waits for the server's first keep-alive request after that open (`RemoteControlTask.tellSyncPlaySocketReopened`, which writes the manager's `socketReopened` field). Jellyfin accepts the socket before it attaches it to the session and drops what it would push in between, and the keep-alive request follows the attach. Frames the server sent while the socket was down are lost, and `remoteChannelStatus` does not change on a quick reconnect, so the manager is told directly and asks the server whether its group still stands (`SyncPlayManager.onSocketReopened`). A server that no longer holds the membership answers `NotInGroup`, and the manager then joins the same group again, a limited number of times (`syncPlayState.rejoinsAfterLoss`); a group that ended meanwhile is told to the viewer once.
- **Before 10.11 the receiver announces the session, then checks it.** Those servers look a device's session up and create a missing one in two steps, so the socket connect and another request arriving together can each create one, and the socket can end up on a session the server no longer uses: keep-alive frames arrive and nothing the server pushes does. So before each connect the receiver posts the device's capabilities and waits for the answer (`RemoteControlTask.announceSession`), which creates the session first. After the attach it reads the server's session list once (`remoteProtocol.socketSessionState`) and reopens the socket when the server lists this device with no socket, a limited number of times in a row. Until that check (`remoteProtocol.SESSION_CHECK_DELAY_MS` after the attach), a socket on the wrong session loses what the server pushes, the answer to a SyncPlay join included. From 10.11 the server creates sessions in one step, and neither runs (`remoteProtocol.checksSocketSession`).
- **The end of a connection** is `on_close` or `on_error`, with `ready_state = CLOSED` as a backstop for a socket that opened (`isTerminalSocketEvent`). Every `_close()` path in the client posts one of the first two today, and nothing enforces that.
- **`closeSocket()`** drops the client and closes its TCP socket (`release()`). It sends no close frame: on every path that reaches it the client has already left `OPEN`. The teardown is abrupt by design ([`remotecontrol-socket-abrupt-teardown`](tech-debt.md#remotecontrol-socket-abrupt-teardown)).

Jellyfin ends a session with a `WebSocket` close frame (code `1000`, reason `System Shutdown`), not by dropping the connection; measured against 10.11.11 with a raw upgrade that mirrors the adopted client's. That is why `on_close`, not `on_error`, is the terminal event. A close frame raises no error, so the socket goes from `OPEN` to `CLOSING` and reaches `CLOSED` (emitting `on_close`) only after `_CLOSING_DELAY`.

A connect that never completes is weaker. On a non-blocking socket, Roku's `connect()` reports only that the attempt started, and the adopted client never re-checks `isConnected()` or `eConnRefused()`, so it sits in `CONNECTING` until the handshake write fails.

Reconnects back off exponentially from 1 second to a 30-second cap. A connection that stayed up 30 seconds or more resets the backoff. The receiver re-reads the token before each reconnect and stops if it changed. When the server sends `ForceKeepAlive`, the receiver sends a `KeepAlive` at once and then every half of the requested interval, so the server does not reap the session.

### Anything sent on the socket uses quoted JSON keys

BrightScript turns a bare identifier key into lower case. Jellyfin's REST endpoints bind keys case-insensitively, but the socket path decodes case-sensitively. So a lowercased `MessageType` binds to nothing, is dropped with no server log line, and the session is reaped about 60 seconds after it connects. A casing slip that is harmless everywhere else in the app is fatal here: it left every 10.11 and later server with a socket that dropped and reconnected forever, until #934.

## Cold-launch pairing report (#668)

The companion plugin can wake a closed app through ECP `/launch` (the cast producer, [ADR 0023](../adr/0023-cold-launch-cast-producer.md)). For that, JellyRock reports its wake identity once per app open: `POST /JellyRock/RemoteControl/pair {rokuIps, appId, isDev}`.

This is not part of the receiver. `remoteProtocol.buildPairRequest` builds it, and `Home`'s first-run block sends it as a fire-and-forget `SubmitSideEffect`, next to the capabilities POST. Sending it from there keeps it off the receiver's Task thread, so a slow or stalled `/pair` can never delay the live receiver. It goes out on HTTP and HTTPS alike, because the ECP wake does not depend on the command transport. `SubmitSideEffect` queues each request as its own child node, so the two back-to-back calls from Home do not overwrite each other (#744).

The body carries no `DeviceId` or `UserId`. The plugin binds identity from the auth header `SideEffectTask` attaches, so a hostile body cannot claim another device's pairing. This depends on the `DeviceId` the header carries; the next section explains how it is bound.

### How the `DeviceId` is bound (#743)

**Jellyfin takes the `DeviceId` from the `Authorization` header.** When the header leaves it out, the server substitutes the `DeviceId` the auth token was minted under (`AuthorizationContext.GetAuthorizationInfoFromDictionary`, the same from 10.7 to 12.0). A token's device row is fixed when the token is minted; only `DeviceName` and `AppVersion` change afterwards.

The socket upgrade differs by server version:

| Server | How the socket binds its session |
|---|---|
| 10.7.x | From the query string alone: `api_key` and `deviceId`. The header is not read. |
| 10.8 to 10.10 | The header authenticates, and a `deviceId` query parameter, when present, overrides the header's `DeviceId`. |
| 10.11 and later | From the header only. A `deviceId` query parameter is ignored. |

The original `ws://` receiver sent no header and relied on `&deviceId=`. From 10.11 that parameter is ignored, so a header-less upgrade lands on the token's `DeviceId`, not the app's. On an install upgraded from a build older than #721, that was the old suffixed id. The socket then sat on a different session from the REST API, the capabilities POST and `/pair`: the cast target resolved, but commands went where the app was not listening.

So `RemoteControlTask` sends `buildAuthHeader(false)` as an `Authorization` header on the upgrade, which pins the socket to the `DeviceId` everything else advertises. `&deviceId=` stays on the URL with the same value, so every server version agrees. `npm run lint:socket-auth-binding` guards this. The device name is left out (`false`) because the handshake is written as a raw string with no header encoding, and the server already has the name on the token's device row.

The token also stays on the URL, so a proxy that strips `Authorization` falls back to the old behavior instead of failing to connect. Its parameter name depends on the version (`remoteProtocol.buildSocketUrl`):

- **`ApiKey` on 10.8.0 and later.** `api_key` is legacy authorization, behind `EnableLegacyAuthorization` since 10.11 and off by default from 12.0, so an `api_key` fallback would stop authenticating there.
- **`api_key` on 10.7.x and on an unknown version**, because it is the only name 10.7's socket listener reads.

Jellyfin keys a session on `Client` plus `DeviceId` (`GetSessionKey`), and from 12.0 on the user id too. Any future channel that opens a Jellyfin session must send this header.

### Why `/pair` has no version

The long-poll probe (`/info`) carries `CONTRACT_VERSION` and refuses a mismatch; `/pair` has no version field. It is a registration, not a command, so a misread costs at most a wrong or failed wake. Its safety across versions comes from the plugin's HTTP status codes:

- An old plugin without the route answers **404**, which reads as no producer. Safe.
- A future breaking change to `/pair` must answer old clients with **400**, or move the route so they get 404. It must never reinterpret a field silently. Version the route, not the body.
- The body only grows: the plugin ignores unknown fields, and identity comes from the auth header.
- The client never reads the response, so it cannot misread a new version. A `contractVersion` field would only repeat what 400 and 404 already say.

## Capabilities: the trap

`deviceCapabilities.bs` advertises the session as controllable:

- **`SupportsMediaControl`** is `true` only when the server URL is `http://` (see the transport choice above). It makes JellyRock appear in **Play On**, and it carries transport control: pause, seek, skip.
- **`SupportedCommands`** comes from `getSupportedRemoteCommands()` and may contain only `GeneralCommandType` values. **A `Playstate` verb (Pause, Stop, Seek) in this list makes the whole `POST /Sessions/Capabilities/Full` return 400**, so none of the capabilities stick. Transport rides on `SupportsMediaControl` instead.

The advertised commands are the navigation and messaging ones JellyRock acts on: `DisplayContent`, `GoHome`, `GoToSearch`, `GoToSettings`, `Back` and `DisplayMessage`. The web client sends display mirroring and shows its remote buttons only for commands it sees advertised, so a command JellyRock does not handle is not sent. Volume, the directional pad, `SendKey`, `SendString` and screenshots are left out (see [deferred work](#scope-and-deferred-work)).

## Command mapping

| Jellyfin frame | Normalized | What JellyRock does |
|---|---|---|
| `Play` (`PlayNow`, `PlayShuffle`, `PlayInstantMix`, `PlayNext`, `PlayLast`) | `play` | Builds the `contentId` `<itemIds[startIndex]>\|action=<verb>`, then `stashDeepLink` and `onRuntimeDeepLink`, the deep-link play path |
| `GeneralCommand{DisplayContent}` | `navigate` | Opens the item's detail screen (action `open`) through the same deep-link seam. **Dropped during playback** ([below](#displaycontent-during-playback)). |
| `GeneralCommand{GoHome, GoToSearch, GoToSettings}` | `route` | `routerNavigate(<path>)` with `/`, `/search` or `/settings`. The `/` route's `clearStackOnResolve` makes Home the root of the back stack. |
| `GeneralCommand{Back}` | `goback` | `routerGoBack`, which does nothing at the root, so it never exits the app |
| `GeneralCommand{DisplayMessage}` | `message` | With `TimeoutMs`, a **toast** (`Header` and `Text`). Without it, a **dialog** that stays until the user presses OK. |
| `Playstate{Pause, Unpause, Stop, NextTrack, PreviousTrack, Seek, Rewind, FastForward, PlayPause}` | `transport` | `getActiveView().handleTransport(evt)` on the active player |
| `ForceKeepAlive` | `keepalive` | The receiver sends `KeepAlive` on the interval. Never reaches the main thread. |
| `SyncPlayCommand{Unpause, Pause, Stop, Seek}` | `syncplaycommand` | Parsed by `syncPlayMessage.parseCommand` (`source/syncplay/`): the command name, `When` and `EmittedAt` in ms, the position in ticks, the playlist item and group. `RemoteControlTask.sendSyncPlayFrame` writes it, numbered, to the SyncPlay manager node's `frames` field (see Threading above), or drops it with a log line while no manager exists. |
| `SyncPlayGroupUpdate{GroupJoined, GroupLeft, UserJoined, UserLeft, StateUpdate, PlayQueue, NotInGroup, GroupDoesNotExist, LibraryAccessDenied, CreateGroupDenied, JoinGroupDenied}` | `syncplayupdate` | Parsed by `syncPlayMessage.parseGroupUpdate` into the group info, the queue or the state; the same hand-off as the command. One parser covers every server line from 10.7.0: the shapes are unchanged and enums travel as names on every line. |
| `GeneralCommand{volume, directional, SendKey, …}`, `KeepAlive`, `Sessions`, `RefreshProgress`, `UserDataChanged`, anything unknown | `ignore` | Dropped, never an error, so a hostile, future or unknown frame cannot break the receiver |

A SyncPlay frame JellyRock can't use becomes `ignore` too: a missing field, an unreadable time, or a command or update type it doesn't know. The receiver logs a warning naming the frame's message type and kind, because otherwise the member falls out of step with nothing in the log.

`Seek` carries an absolute `SeekPositionTicks` and becomes `seekto`, unlike voice's relative `seek`. Both players (`VideoPlayerView`, `AudioPlayerView`, reached through `PlayerHostView`) handle `previous`, `seekto` and `playpause` for the cast verbs.

### `DisplayContent` during playback

The web client's display mirroring (`enableDisplayMirroring`, `displayMirrorManager.ts`) sends a `DisplayContent` on every item-detail page the controller browses while JellyRock is the cast target. It does not check whether the target is playing. Acting on each one would stack an `ItemDetails` screen on top of playback, one per item browsed.

So `navigate` (action `open`) is dropped when the active routed view is a media player. The controller's browsing never pulls the cast target off the video, which matches the usual cast model: the receiver changes only on an explicit play. The guard sits at the shared runtime deep-link seam (`replayRoute.wouldStackOverActivePlayer`, which gates `replayDeepLinkRuntime`), so it also covers a Roku OS `open` deep link that arrives during playback. A playback action (`play`, `shuffle`, `trailer`, `instantmix`) is exempt, because it replaces the player on purpose. With no player up, mirroring still opens the item.

### Seek from the web client

The web client sends an absolute `Seek` from its jump buttons, handled here as `seekto` (verified on a device: the video jumps). It sends nothing when you drag the progress bar for a remote session. So scrub-to-seek from the web does nothing, which is web-client behavior, not a JellyRock gap.

### `DisplayMessage`: toast or dialog

The payload has no priority field, so `TimeoutMs` signals what the sender wants. Present means show it briefly, so JellyRock shows a toast reading `Header`, a dash, then `Text`. Absent means leave it up until acknowledged, so JellyRock shows a dialog the user dismisses with OK.

The dialog's title is supplied by JellyRock (`LabelCastMessage`, "Message from another device"), so a message reads as coming from another device, not as an app prompt. Jellyfin's own contract is `Header` as title and `Text` as body. The dialog keeps that role without giving away the title: `Header` shows as a bold subheading above `Text`. Putting sender text in the title would make any message from the network look like an app prompt. A `Header` with no `Text` becomes the body (`remoteDispatch.castMessageParts`).

`DisplayMessage` is not limited to admins. The command endpoints require only the default authorization, so any signed-in user with remote-control permission can send one: you, someone in your household or an admin. The fixed title makes no claim about who sent it. Showing the sender's name is not built yet. The sender is authenticated and on your network, so a dialog that interrupts the screen ("dinner's ready") is acceptable. A setting to turn messages off waits for evidence that someone wants it.

## Scope and deferred work

- **One item per cast.** A `Play` casts `itemIds[startIndex]` through the deep-link seam. The full `ItemIds` list, `StartIndex` and `StartPositionTicks` are parsed but not used. Casting an episode still gives a queue to move through, because the player builds its own next-episode queue. Casting a music album plays only the first track. Multi-item casting is not built yet.
- **Casting to an idle screen works.** A cast `navigate` or `play` ends in `m.scene.callFunc("resolveDeepLink")` or `callFunc("routerNavigate")`, which runs on the render thread, the same path Roku's runtime deep links use. Checked on a device on 2026-07-12: with JellyRock idle on Home, a cast from the web client opened the movie at once, with no delay and no lost first action. An earlier guess about a lag waking the render thread on idle screens did not reproduce.
- **HTTPS and remote servers** use the plugin long-poll transport (#667), described above and in [`remote-control-longpoll-contract.md`](remote-control-longpoll-contract.md).
- **More `GeneralCommand` types.** These are deferred, each with a known way to build it, not platform dead ends:
  - *Track selection* (`SetAudioStreamIndex`, `SetSubtitleStreamIndex`): possible through the player's existing track-switch functions; needs player work.
  - *Live TV* (`ChannelUp`, `ChannelDown`; `Guide` has no route yet).
  - *Queue modes* (`PlayNext`, `PlayLast`, `SetShuffleQueue`, `SetRepeatMode`): part of multi-item casting.
  - *Volume* (`SetVolume`, `VolumeUp`, `VolumeDown`, `Mute`): a streaming player cannot set system volume, but a Roku TV exposes more of the OS. Worth a platform check before ruling it out.
  - *Directional pad, `SendKey`, `SendString`, `TakeScreenshot`*: an app cannot inject these into SceneGraph focus, but ECP can (the transport the RTA tests use), which the companion plugin could send.
