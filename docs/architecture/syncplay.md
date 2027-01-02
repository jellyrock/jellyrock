---
topic: syncplay
related-files:
  - components/syncplay/SyncPlayManager.bs
  - components/syncplay/SyncPlayManager.xml
  - components/syncplay/TimeSyncTask.bs
  - components/syncplay/TimeSyncTask.xml
  - source/syncplay/syncPlayConverge.bs
  - source/syncplay/syncPlayPlayer.bs
  - source/syncplay/syncPlayLearned.bs
  - source/syncplay/syncPlayGroup.bs
  - source/syncplay/syncPlayPlayback.bs
  - source/syncplay/syncPlayOffset.bs
  - source/syncplay/syncPlayTime.bs
  - source/syncplay/syncPlayState.bs
  - source/syncplay/syncPlayQueue.bs
  - source/syncplay/syncPlayMessage.bs
  - source/syncplay/syncPlayRequests.bs
  - source/syncplay/syncPlayInbox.bs
  - source/syncplay/syncPlayHooks.bs
  - source/syncplay/syncPlayMenu.bs
  - tests/source/shared/syncPlaySim.bs
last-reviewed: 2027-01-01
---

# SyncPlay: staying in step with a group

SyncPlay lets this Roku join a Jellyfin watch-together group and play, pause and seek with it. This doc covers the engine that keeps the player in step: its layers, its one decision function, and the rules that are easy to break.

Three other docs hold the rest, and this one links to them instead of repeating them:

- [playback.md](./playback.md#syncplay-the-player-follows-the-group): what the player and the queue do differently in a group, and how a play is handed to the group.
- [remote-control.md](./remote-control.md): the socket, the plugin long poll, and the receiver Task that carries the group's frames.
- [The user page](../user/features/syncplay.md): what the viewer sees.

## What SyncPlay is on the wire

The server owns the group. A member never tells another member anything.

- The server sends a command: `Unpause`, `Pause`, `Seek` or `Stop`. Each carries a position in ticks, a server time (`When`) and the time it was sent (`EmittedAt`).
- An `Unpause` is a line: at `When` the group is at that position, and it plays forward from there. A `Pause` or a `Seek` is a point the group stands at.
- A member reports `Buffering` when it cannot play (a load, a seek, a stall) and `Ready` when it can. The server pauses the group while any member it waits on is buffering.
- For a group `Seek` and for a new item, the server marks every member buffering and waits for each `Ready`.
- The server takes a `Ready` only near the point it names. It answers one further off than its tolerance with a corrective `Seek` (`syncPlayPlayback.READY_TOLERANCE_MS` mirrors that tolerance).
- A viewer's control is a request (`Pause`, `Unpause`, `Seek`, `NextItem` and more). The server answers with a frame to every member, never in the HTTP reply.
- Queue changes arrive as `PlayQueue` group updates, and the group's state (`Idle`, `Waiting`, `Paused`, `Playing`) as `StateUpdate`.

Two consequences shape the code. A request that fails draws no frame at all, so each request's HTTP result has to be tracked. And every position has to be placed on the server's clock, so the member measures the offset between its clock and the server's.

### How frames reach the manager

Frames come over the session socket on an `http://` server, and over the companion plugin's long poll on an `https://` server. Both end in the same receiver Task ([remote-control.md](./remote-control.md#two-transports-one-command-stream)).

1. `remoteCommand.parseMessage()` hands a `SyncPlayCommand` or `SyncPlayGroupUpdate` to `syncPlayMessage.parseCommand()` or `parseGroupUpdate()`. A frame it cannot use becomes `ignore`, and the receiver logs it.
2. `RemoteControlTask.sendSyncPlayFrame()` numbers and stamps the frame and writes the last few together to the manager's `frames` field (`syncPlayInbox.push()`).
3. `SyncPlayManager.drainInbox()` applies each number once, in order (`syncPlayInbox.take()`). Its `inboxTimer` reads the field again while a group may be sending.

The numbered hand-off exists because one notification per frame was not reliable. [remote-control.md](./remote-control.md#threading-a-task-owns-the-transport-the-main-thread-dispatches) has the evidence, and decision `syncplay-frames-numbered-handoff` records the choice.

Requests go out through `ApiClient.BuildSyncPlayRequest(action, body)`, one method for every `/SyncPlay/<action>` route. The bodies come from `syncPlayRequests.bs`.

## The layers

| Layer | Where | Thread | Owns |
|---|---|---|---|
| The pure layer | `source/syncplay/` | Its caller's | Parsing, time, the clock estimate, the membership state, the queue mapping, the two models and the decision. No node, no HTTP, no Timer. |
| The manager | `components/syncplay/SyncPlayManager.bs`, at `m.global.syncPlayManager` | Render | The loop around the decision, every write to the player, every request, the Timers, the published fields. |
| The player hooks | `source/syncplay/syncPlayHooks.bs`, called by `PlayerHostView`, `VideoPlayerView` and the OSD | Render | The one file in the pure folder that reads `m.global`. Events go up through `notify()`, and the viewer's controls through `control()`. |
| The time sync | `components/syncplay/TimeSyncTask.bs` | Task | One burst of `GET /GetUtcTime` rounds, each stamped at send and receive. |
| The menu and icon | `syncPlayMenu.bs`, driven by `JRScene.openSyncPlayMenu()` and `applySyncPlayIcon()` | Render | What the overhang icon shows and what the group menu offers. |

Most of the pure layer runs on the render thread, because the manager calls it. The parser and `syncPlayInbox.push()` run on the receiver's Task thread.

Three things about the manager are easy to get wrong:

- Its working state is built in `ensureReady()`, not in `init()`. `setGlobalNodes()` creates the node from the main thread, and an AA built there loses its `LongInteger` entries on the way to the render thread ([threading.md](./threading.md#measured-findings)). Every entry point calls `ensureReady()` first.
- It never observes the player. The host and the player push events to `playerEvent()`, and the manager acts through the host's `handleTransport` verbs. An observer on the player's `state` could be removed by another component's `unobserveField` (#898).
- Every time is a `LongInteger`: epoch milliseconds or Jellyfin ticks. A `Double` loses precision inside an AA (decision `syncplay-time-longinteger`, and the header of `syncPlayTime.bs`).

### The clock estimate

`syncPlayOffset.bs` keeps the last few rounds and uses the one with the shortest delay, as jellyfin-web does. A join starts a burst of `FIRST_SYNC_ROUNDS`, and later bursts of `SYNC_ROUNDS` follow at `syncPlayOffset.nextBurstSeconds()`. After a burst that has an estimate, the manager posts a `Ping` with half the measured round trip.

The manager takes its own bursts from its task (`onTimeSyncResults()`). Its `timeSyncRows` field feeds the same code (`takeTimeSyncRows()`) and exists for the unit spec, which no task can answer. Nothing in the app writes it.

Each round has an uncertainty (`syncPlayOffset.uncertaintyMs()`). A new round that disagrees with the best by more than both uncertainties together is a clock step, not drift. The older rounds describe a clock that no longer exists, so `addRound()` drops them. The uncertainty feeds only that step rule and the log: the estimate is still the round with the shortest delay.

Until the first estimate, the group model answers "unknown" and the member applies no command. The viewer's SyncPlay Time Offset setting is added to every conversion (`syncPlayOffset.setExtraOffsetMs()`).

## The comparison engine

The manager keeps two models and asks one pure function what to do.

- The player model (`syncPlayPlayer.bs`) holds what the `Video` node was told, what it has confirmed, and where it is. The node's own fields cannot answer that: `state` lags a write, and `position` moves only on a notification and reads stale while paused.
- The group model (`syncPlayGroup.bs`) holds what the group wants (`wants()`), what the server waits for from this member, and the life of each request.
- `syncPlayConverge.decide()` compares them and returns at most one action, plus a time to look again (`wakeAtMs`).

`SyncPlayManager.converge()` is the loop:

1. A fact arrives: a player event, a frame, a request's result or the timer. It updates a model and nothing else.
2. `converge()` advances both models to now (`syncPlayPlayer.advance()`, `syncPlayGroup.advance()`), keeps how long the member has been out of step (`syncPlayConverge.noteStep()`) and calls `decide()`.
3. `carryOut()` performs the action, and `syncPlayConverge.applied()` tells the models it was done.
4. The loop asks again until `decide()` returns no action, then sets `convergeTimer` to `wakeAtMs`.

No handler decides anything. Two events in either order end in the same place, which is what makes the engine testable without a device. To add behavior, add a fact to a model and a rule to `decide()`. A handler that writes to the player on its own breaks that property.

The loop holds a few guards:

- An event that arrives while the loop runs only sets `m.convergeAgain`. The player answers a write from inside the write, so the loop would otherwise be entered twice.
- `CONVERGE_ROUNDS` caps the actions one event may cause.
- Every node write goes through `tellPlayer()`, which marks the verb `fromGroup` and brackets it with `ownWrite`. Without the mark, the player would send a group's `Seek` back to the group as a new request.
- Every `Buffering`, `Ready` and ask goes through `sendRequest()`. The group model has two slots, `report` and `ask`, so at most one of each is in flight.

`decide()` can return `load`, but the manager never asks for one: the queue layer performs each load itself (`SyncPlayManager.applyQueue()`), and `comparisonCtx()` passes `loadOwed: false`.

### Why it replaced the first engine

The first engine reacted to each event in its own handler. Members drifted after pauses, froze on corrections, lost seeks, and could be left behind after a reload. PR #1355 deleted it for the comparison, and its description records both engines measured on a device.

[ADR 0063](../adr/0063-syncplay-compares-two-models.md) records the choice.

## The rules that are easy to break

The header of `syncPlayConverge.bs` lists the rules in the order `decide()` applies them. This section says why each one is there.

### A node in flight is not written to

While the node loads, seeks, lands, pauses or resumes (`syncPlayPlayer.isInFlight()`), the comparison waits. A write to a node with a write in flight can leave it buffering for good. The device facts are in [playback.md](./playback.md#syncplay-the-player-follows-the-group).

There are two exceptions. A load from the item's start is paused at its first frame for its `Ready` (`holdsFirstFrame()`). A seek stuck at a full buffer is recovered (below).

### Holds and waits are pauses nobody pressed

The player model records who owns each pause (`pauseOwner`):

- `group`: the group's `Pause`. The OSD shows.
- `viewer`: the viewer's own press, asked of the group.
- `wait`: the group is getting ready (a load or a seek). No OSD.
- `hold`: a correction of this member's own, waiting for the group to arrive. No OSD.
- `scrub`: the node paused itself for the trick-play bar.

`SyncPlayManager.pausedForViewer()` answers false for a hold or a wait, so the Play key and the OSD never treat one as a pause. A member that stops following while held is resumed once (the first branch of `decide()`), since nothing else would resume it.

### How a member catches up

A playing member is judged against the group's line on each position reading. Only a clock that a notification measured counts (`clock.measured`).

- Ahead past `aheadBarMs`: it holds. The node pauses, and resumes as the line reaches where it stopped.
- Behind past `behindBarMs`: it catches up (`syncPlayConverge.catchUp()`). It seeks ahead of the group by a lead, lands, and then holds until the group arrives.
- Inside the bars it is left alone. A correction would show more than the difference.

A seek on a paused node resumes it, so the catch-up always seeks a playing node ahead and then holds. It never seeks to where the group is now, because the seek takes time and the group would be past that point when it landed.

It does not change the playback speed instead. A speed change and the change back lose more playback than the gap they would close, whatever the size of the change. `Video.playbackSpeed` takes effect only when `control = "resume"` is written after it, and a low-end Stick ignores it.

The lead is learned. The player model keeps how long the stream's last few seeks took (`seekSamples`). The lead is the slowest of them plus `leadMarginMs`, kept between `leadMs` and `leadMaxMs`. The seek's landing budget is its lead, so the group hears of a stall only when the seek runs past it.

Each correction has a budget, so nothing is written for good to a node it does not help:

- `holdLimit` holds in a row. After that the member plays on ahead (`holdsSpent`).
- A paused member ahead of the group waits for it, up to `aheadWaitMaxMs`. That is the largest lead a catch-up takes, so a member a catch-up lands ahead needs no second seek and no ask.
- That wait is counted from the group's start when the start is still to come. A server dates a start many seconds ahead for a member with a slow link.
- Past the wait the member seeks back. With nothing left to try, it resumes where it stands and is not held again (`leftAhead`) until a reading in step or a group command.
- `catchUpLimit` catch-ups in a row. After that the member asks the group to wait (below). When that ask brings no command either, it plays on behind (`catchUpSpent`).
- A reading in step makes both budgets whole again (`inStep`), and so does any group command.

A catch-up seek the node did not take is not repeated. When it lands nearer its start than its target (`catchUpFellBack()`), the stream is reloaded once at the group's point. Decision `syncplay-catch-up-fell-back-reloads` has the case.

After a time offset pick, both bars narrow to `pickBarMs` until the next settled reading (`group.pickPending`).

### The resume lag

A resume takes effect a little after it is written. The player model learns how late from the first two readings after each resume (`learnResumeLag()`), and the comparison writes the next resume that much early (`lineAction()`).

- The lag is kept per kind of stop, `landing` or `steady`, because a node stopped straight after a landing resumes differently.
- The lag in use is a median of the last few samples (`lagInUse()`), so one late reading does not move it.
- A sample can be below zero: the node ran on past the stop the model took. A lag below zero is used only when at least two samples are kept and all are below zero. A low-end Stick's node ran on at every resume measured, and on other devices one such sample is noise.
- A new stream keeps a learner whose lag in use is at or below `RESUME_LAG_CARRY_BELOW_MS`, and starts any other empty (`syncPlayPlayer.mounted()`). A lag that far below zero is the device's own trait, where a lag near zero is one stream's noise.

The carry is gated on size because sign does not tell the devices apart: a carry gated on sign changed what a Streaming Stick 4K did (decision `syncplay-resume-lag-not-carried`). The player model lasts for the app run, so a low-end device still holds a few times at the start of its first video after launch.

`lateLagMs()` guards one trap: a lag below zero applied to "now" would put the resume off at every look, for good.

### A group standing still, and the short landing

When the server waits for this member's `Ready` at a point, the node has to be at that point, paused.

1. A node off the point seeks to it once (`group.pointSoughtTicks`). A second seek to the same place has preceded every frozen player seen, so there is no second.
2. A direct play gets one more seek (`group.pointRetried`), because it can start from the keyframe before its target and the second seek lands on it. A transcode lands as short the second time, so it gets none.
3. Nothing is sought while this wait's `Ready` is in flight (`readyInFlightForWait()`). A seek then would send a `Buffering` behind the `Ready` and flip the group out of its pause.
4. A node paused past the point after its seek loads its stream again at the point, once (`group.pointReloaded`). It played on while the group's state was lost. The first rule rules out a second seek, and an ask would move the whole group past film it has not seen.

A short landing is what is left: the node is paused further short of the point than the server's tolerance, and its seeks are spent. Some devices cannot seek exactly. They start from the sync frame before the target, and every seek there lands the same way.

A `Ready` naming the point would start this member behind by the shortfall. So the member asks the group to come to where it stands (`syncPlayConverge.landingAsk()`). The ask is a `Seek` request to its own position. The server sends every member a `Seek` there, and this node is already at it.

- One ask per group `Seek`. `syncPlayGroup.command()` clears `landingAsked` on each `Seek`, since a node can land short of every point a paused group is sent to.
- The asks of one pause are capped by `landingAskLimit`, a chosen number. Two members whose sync frames differ could otherwise pull the group back in turns for good.
- The `Ready` is held while the ask's answer is awaited, up to `requestLimitMs` (`awaitsLandingAnswer()`).
- With no ask left, the `Ready` names the point (`readyTicks()`), and the offset is taken back as a catch-up when the group plays.

A load of this member's own gets the same care with different rules. Its first frame seeks to the group's point once when it reads short (`landedShortOfLoadPoint()`, once per load through `group.seekForLoad`).

### When the group is asked to wait

The member that is behind pays first. It asks the group to wait only when it cannot catch up alone:

- its catch-up budget is spent;
- its last seek never landed (`player.lastSeekGaveUp`); or
- its seeks as a rule need a longer lead than `leadMaxMs` (`seeksTooSlow()`, judged on the median so one slow seek does not say so).

The ask is again a `Seek` request to its own position, marked `waitOnMe`. It goes once (`group.askedWait`) until the member is next in step, the group pauses, or the member stalls. A failed one goes again. Decision `syncplay-slow-seek-waits-on-member` has the case that started it.

### A member that stays out of step is told to the viewer

Every correction has a budget, so a member can be left out of step with nothing more to try. The viewer is told once, by a toast, when the member has been out of step for `outOfStepLimitMs` (`outOfStepAction()`, the last rule in `decide()`). A refused ask counts as answered, so one refusal is enough.

`noteStep()` keeps the time, in `group.outSinceMs`:

- A member with no reading counts as out of step, because nothing says it is in. So does one in a group whose state update says it plays while `wants()` answers "unknown".
- A measured reading inside the drift bars ends the episode (`group.toldOutOfStep`).
- A group `Pause`, a scrub or a halt clears the time and leaves the episode open. A command does not say the member came in, so the viewer is not told twice for one problem.
- The time runs from the group's start when an `Unpause` names one in the future (`want.startsAtMs`).

`noteStep()` is a step of the loop beside the two `advance()` calls, not an action. An action for it would take a round of the loop on nearly every reading. A write inside `decide()` would make the answer depend on how often it was asked.

Nothing is written to the player at the limit. The toast names pause and play, because a group `Pause` makes every budget whole again and the `Unpause` gives the member a new line to join.

The rule trusts the group model, so a member whose model is wrong about the group is not told. [Known gaps](#known-gaps) lists the cases.

### A state update that contradicts the command

The group model holds two facts that can disagree: the last command and the group's state. The server sends a command before the state update it causes, so when the two disagree, the command never reached this member:

- A `Playing` update over a command that is not an `Unpause`.
- A `Paused` update over a command that is not a `Pause`.
- A `Waiting` update whose `Reason` is `Seek`, with no `Seek` command since the last state update. The server sends the pair for every `Seek`, so a second one in a group that already waits counts too.

`syncPlayGroup.stateChanged()` then forgets the command for the first two, and `syncPlayGroup.stateUpdated()` for the third. `wants()` answers "unknown", and the member asks where the group is with a `Ready`, which the server answers with the current command.

After a missed `Seek`, this member asks until a command comes (`commandMissed`), whatever else it is doing. Each `Ready` it sends meanwhile says its node is not playing. Servers up to 12.0 take a playing member's `Ready` from any position, and would then resume the others late by the distance to the point.

A lost `Stop` is not caught here. The server sends no state update with it, so nothing contradicts the old command. One lost in a reconnect or an inbox gap is caught, by the rule below.

Why both directions have one rule: decision `syncplay-state-contradicts-command` in [decisions.md](../decisions.md).

### A Ready the server may have refused

The server refuses a `Ready` from the wrong place in two steps. It sends a `Seek` to that member alone, then a `Waiting` update whose `Reason` is `Ready` to the whole group. The request itself succeeds either way, so a member whose `Seek` was lost believes its `Ready` was taken. The server keeps waiting for that member: for good up to 12.0, and for its wait limit of 30 s from 12.1.

The update names no member, so it can also be about another member's `Ready`. The group model treats it as its own only when it could be: `readyStands` says a `Ready` of this member's went out and nothing since shows the server dealt with it. `syncPlayGroup.stateUpdated()` then calls `startWait()`, and the member owes one more `Ready`:

- If this member was the refused one, the server refuses again and sends the `Seek` again.
- If another member was, the server checks this `Ready` as it checks any. A member that plays on after a stall can be far enough off to be refused. The `Seek` it then gets brings it to the point.

Each update owes one `Ready`, and `resendIsHeld()` sets the pace: the first goes at once, and any further one no sooner than `whereEveryMs` after the last. Each refusal also sends the update to the whole group, so with every `Seek` lost and no pace, a member would send both as fast as the round trip. Only this rule's `Ready` is held (`group.resendsReady`): one owed for a load, a `Seek` or a stall goes as soon as it is ready.

A new wait, rather than the old one kept open, means the result of a `Ready` still in flight cannot settle it.

Four things clear `readyStands`: a `Seek`, the group leaving `Waiting`, an item change and a new follow. A `Pause` or an `Unpause` does not. The server may have sent it before it handled the `Ready`, and it then says nothing about a refusal still to come. No clock on this side can tell the two apart, so the rule reads only the order frames arrive in (decision `syncplay-late-command-keeps-ready`).

In a group of three or more, the correction of one member can draw an extra `Ready` from another Roku that sent a `Ready` in the same wait. That is the cost of an update that names no member, not a fault.

The rule does not catch a `Seek` and its update both lost. That falls to the next section's rule, when the app sees a reconnect or an inbox gap.

### Frames lost around a reconnect or an inbox gap

When a command and its state update are both lost, nothing arrives to contradict what the group model holds. The app sees two events that can mean such a loss:

- The session socket reopened (`SyncPlayManager.onSocketReopened()`). A server that kept the membership may have sent frames to the socket that died.
- The inbox skipped numbers (`SyncPlayManager.drainInbox()`), so frames were lost between the receiver and the manager.

Which frames were lost is not known, so `syncPlayGroup.framesLost()` forgets everything that says where the group is: the standing command and this member's own hold on the group. It also sets `commandMissed`, so this member asks as after a missed `Seek`, and says its node is not playing for the same reason.

The ask recovers any lost command, because the server answers by the state the group is in:

- An idle group answers with a `Stop`, a paused one with a `Pause` and a playing one with an `Unpause`, each to this member alone.
- A waiting group answers a wrong position with a `Seek`, and a wrong item with the queue.
- A group that waits to pause answers a right position with nothing while another member still loads. This member asks again until a command comes.

The answer is a command with no state update, so the state the app keeps can stay behind the group's. That is why `syncPlayGroup.stateChanged()` is told of every state update, and not only of one that names a new state.

A press of the viewer's that the server may not have heard goes before the ask (`syncPlayGroup.isViewerAskUndelivered()`). A command that answers the press ends it, so the answer could otherwise undo a pause pressed while the link was down.

A halted member asks nothing until it follows again.

Why these two events and no time limit on a hold: decision `syncplay-lost-frames-ask-where` in [decisions.md](../decisions.md).

### Slow seeks and stuck seeks

A seek has a landing budget (`syncPlayPlayback.SEEK_SETTLE_MS`, or the lead for a catch-up). Past it, two things can be true:

- The node still buffers. The seek is slow (`seekSlow`): it stays in flight, and the group is told `Buffering` as a stall. When it lands, its time is one more sample.
- The node is not buffering. The seek is given up (`lastSeekGaveUp`), and the model takes the node where its state says.

A stuck seek is one that never lands. Roku's player sits at a full buffer, still `buffering`. The manager tells the model when the buffer first reads full (`syncPlayPlayer.bufferFull()`). After `stuckFullBufferMs` there, `stuckSeekAction()` recovers in two steps:

1. The same seek is written again, once per group command (`group.recoverSeeks`).
2. If that sticks too, the stream is reloaded once (`group.stuckReloads`).

After both, nothing more is written, and the player's own buffer check ends playback. On a file with a very high bitrate a healthy seek can sit at a full buffer past `stuckFullBufferMs`, so it is written again too. The figures are beside the value in `syncPlayConverge.bs`.

Two more recoveries share the `recoverSeeks` count. A node that reads playing but sends no reading for `silentPlayingMs` is sought once. A node that takes no pause after `pauseWriteLimit` writes is sought once when its clock is unknown, and otherwise the member halts. While a command may have been missed and none stands, the member asks where the group is first, because the recovery seek has no target until the answer.

### Reports and requests

- `Buffering` goes out once per load (`group.bufferingForLoad` against the player's `loadCount`), once per group `Seek`, and for a stall that outlasts `syncPlayPlayback.STALL_MS`.
- The `Buffering` for a group `Seek` repeats what the server already did: it marks every member buffering as it sends the `Seek`, back to Jellyfin 10.7.0. The report stays, since no fault is traced to it. Measure a removal with the soak, before and after.
- `Ready` goes out from a paused node. A playing node reports `Ready` only when it plays on purpose: after a stall, in a playing group, or with nothing known.
- No `Ready` goes out while the queue layer still owes the new item's load (`ctx.loadPending`). The node is on the item before, and the server would correct its position with a `Seek`.
- No `Ready` goes out while a press of the viewer's may not have reached the server. The server answers a `Ready` with a command, and a command that answers the press ends it, so the press would never be sent again. The press goes again first (`askAction()`).
- That wait has a limit (`syncPlayConverge.pressHoldsReady()`), because the whole group waits for that `Ready` and a waiting server answers a pause with no command.
- A `Ready` settles only the wait it was sent in (`waitCount`), and a result is matched to its try by number (`requestCount`). A late result from an earlier try changes nothing.
- A failed request goes again while it is wanted. After `requestTries` the viewer is told once, and it keeps going every `retryEveryMs`. It never stops, because a `Ready` the server waits for holds the whole group.
- A client-error status (400 to 499) to an ask counts as answered: the server heard it and said no (`SyncPlayManager.onRequestResult()`).
- When nothing says where the group is, the member sends a `Ready` every `whereEveryMs`. The server answers it alone with the current command.

### The viewer's controls

- A pause, play or seek is asked of the group (`SyncPlayManager.viewerAsk()`), and the group model holds the press (`viewerAsk`). A play or a seek is over once the server took it. A pause is held until the group answers, because `wants()` answers "paused" at once and the comparison pauses the node as the viewer's own.
- A command from the group ends a pause the server took. A press the server may not have heard (`syncPlayGroup.isViewerAskUndelivered()`) ends only on what answers it (`answersViewerAsk()`): an `Unpause` for a play, a `Seek` to the asked position for a seek, and for a pause a `Pause` in a group that says it is paused. The server may have sent any other command before the press reached it, and no clock on the member's side can tell. Such a command still says where the group is.
- A `Pause` alone does not answer a pause press. The server sends the same one to every ready member when another member stalls, and plays on after. The state update behind it tells the two apart: `Paused` ends the press, `Waiting` does not (`stateChanged()`).
- That lasts while the press is on its usual tries (`isOnUsualTries()`), which each press counts for itself. After them, any command ends the press: the group has moved on without it, and a later command from another member wins. A `Stop` always ends it.
- A new or restarted item ends a seek or a play press made before it (`endAsksForLastItem()`). The seek would move the new item. The server starts a new item by itself, and takes a play press during that wait as forcing the start. A pause press stands.
- While the viewer's pause stands, `wants()` still names the point a `Seek` or a `Pause` gives. A `Seek` that crosses the press on its way is followed at once, and the `Ready` names the right place.
- The member's own asks (to wait on it, or to come to a short landing) share the `ask` slot with the press. They wait until the press has reached the server (`syncPlayConverge.askIsTaken()`), or they would take its place and it would never go again.
- The player writes the pause itself only when the ask cannot be sent (`viewerPause()` answers true).
- A scrub sets `player.scrubbing`. The node pauses itself under the trick-play bar, and the comparison leaves it alone: no resume, hold or catch-up. The one write allowed is a seek to where the group stands.
- OK on the bar posts the target to the group and writes nothing to the node. The group's `Seek` closes the bar. `VideoPlayerView`'s `groupSeekFallbackTimer` closes it when no `Seek` comes.
- Back during group playback halts the member (`haltFollowing()`). It stays in the group, posts `SetIgnoreWait` so the server stops waiting on it, and records commands without applying them.
- A halted member follows again from the menu, on its own play, or on another member's new playlist. `syncPlayGroup.followedAgain()` drops what the server held from it before the halt.

A halt is also the engine's way out when it cannot follow: the group plays something the video player cannot, the queue cannot be loaded, the node will not stay paused, or the group never moves on from an item that ended.

### An item that ended and a group that does not move on

- When the item ends, the member asks the group for the next one (`askAction()`), once per load. The server answers every member with a new queue, never in the reply.
- A server that took the ask and sent no new queue leaves nothing to react to. The ask goes once more after `nextAgainMs`, in case the ask or its answer was lost. The server ignores a repeat that names an item the group has left, so a second ask cannot skip a video.
- Past `nextGiveUpMs` from the item's end the member halts and its player closes (`gaveUpOnNext()`, a `halt` with `closesPlayer`). A finished player draws nothing, so without this the viewer sat at a blank screen until Back.
- `applied()` records that the player is gone for that halt itself. A member that no longer follows is not told of its player (`syncPlayHooks.notify()`), and a model left at `finished` would give up again in the next group the member joins.
- On the playlist's last item the member leaves the player as soon as its ask is taken, and stays following.

### A lost membership

A reopened socket makes the manager sync the clock and ping at once (`onSocketReopened()`). The member also asks where the group is, in case the server kept the membership ([Frames lost around a reconnect or an inbox gap](#frames-lost-around-a-reconnect-or-an-inbox-gap)).

- **The rejoin.** A server that no longer holds the membership answers `NotInGroup`, and the manager joins the group again (`syncPlayState.rejoinsAfterLoss()`), up to `REJOIN_LIMIT` times inside `REJOIN_WINDOW_MS`.
- **More `NotInGroup` answers can follow.** The server answers each request the member sent before it learned of the loss with its own `NotInGroup`. Those are ignored while the rejoin's Join is unanswered (`syncPlayState.answersRequestBeforeRejoin()`): taken as a new loss, one would forget the rejoin.
- **A rejoin with no answer.** The Join's answer is a frame, so a lost Join or a lost answer says nothing by itself. The manager counts the inbox check's looks (`checkRejoin()`, `syncPlayState.rejoinStep()`). After `REJOIN_ANSWER_CHECKS` looks it sends the Join once more. After as many again it gives up, tells the viewer, and posts a Leave. The Join may have landed with only its answer lost, and a server before 12.1 would wait on this member.
- **A lost queue update takes the same path.** The group's commands then name a playlist item this member does not hold, and `acceptsCommand()` sets each aside. A playing group answers a `Ready` with that same command and no queue, so asking again teaches nothing, while a Join brings the queue. After `STALE_QUEUE_COMMANDS` such commands in a row the manager joins its group again (`onUnknownItemCommand()`, `rejoinGroup()`), inside the same limit on rejoins.
- **A membership left behind by an app exit** is ended at the next launch (decision `syncplay-stale-membership-at-launch`).
- **A group update is acted on only in a group,** or while a join or new group this app run asked for waits for its answer (`syncPlayState.takesUpdate()`). The Companion plugin sends an unconfirmed batch again after a relaunch, and Jellyfin 10.7.0 to 10.7.2 rejoin a session when its socket connects. A leave is always taken.
- **A queue update that arrives before a join's answer is held** (`syncPlayState.waitsForJoin()`), and applied once the group answers if it is that group's (`applyHeldQueue()`, `heldQueueIsFor()`). A server sends one as its answer to a request that crossed the join. Applied at once, it is written for a member in no group, and the join's own queue, stamped the same, then reads as stale and is dropped, so the group's item never loads.
- **A first join has no such count.** A join or new group that gets no answer stays asked for the rest of the app run (`m.joinAsked`), so a join update that arrives later is still taken.

## Limits and where they live

`syncPlayConverge.defaultPolicy()` is the one place the comparison reads its thresholds, so a soak can compare candidates. Its own comment says which are measured and which are provisional. Read the values there.

The constants the policy does not hold sit beside the code that uses them:

- `syncPlayPlayback.bs`: what a device needs (a seek's landing budget, a stall, a pause's confirmation), and the source values of the drift bars.
- `syncPlayPlayer.bs`: the learners (the resume lag's band and carry limit, the seek samples).
- `syncPlayOffset.bs`: the clock rounds and the clock step rule.
- `syncPlayInbox.bs`: the frames written together.
- `syncPlayState.bs`: the rejoin limits.

`CATCH_UP_LEAD_MAX_MS` is a viewing choice, not a measurement: it is the longest a catch-up freezes this member's picture alone. Its comment keeps it under `stuckFullBufferMs`.

## How it is tested

Each layer of tests answers a different question. Start a rule change at the first.

- **Pure unit specs,** one per file of the pure layer, in `tests/source/unit/syncplay/`. `syncPlayConverge.spec.bs` holds a case for each rule.
- **A replay of recorded device traces** (`syncPlayPlayerReplay.spec.bs`). It feeds the player model what a real node reported and compares the model's position with each reading.
- **The simulator** (`syncPlayConvergeSim.spec.bs` over `tests/source/shared/syncPlaySim.bs`). A fake node and a fake server run the manager's loop on a virtual clock, over seeded random orders of steps and faults. Each run has to end in step, and a failing seed replays. A write the real node would wedge on is a violation. So is a stretch out of step past the limit with the viewer not told, and a press the member lets go of too early.
- **The fault sweep** (`syncPlayConvergeSweep.spec.bs`). It runs the simulator's seeds again with group commands lost, and with runs of frames lost and the app told after each.
- **Scripted runs of the simulator** (`syncPlayConvergeScripted.spec.bs`), for the states random orders hardly reach: each way the comparison gives up, each single lost command, and a press made while the link is down. A lost `Seek` runs against both ways a server checks a `Ready`, the one up to 12.0 and the one from 12.1.
- **A check of the simulator's server against a real one** (`syncPlaySimServer.spec.bs`). `npm run syncplay:record-server` plays scenarios with two scripted members on a real server and saves what each sent and received. The spec replays each file into the simulator's server and compares. A file marked `differs` is a known gap: the spec fails once the gap is closed, so the mark cannot outlive it.
- **A manager spec** (`tests/source/unit/components/SyncPlayManager.spec.bs`) for the wiring around the loop. It answers the manager's requests through a stand-in for the API pool and gives it a clock estimate on `timeSyncRows`. It reads each verb the manager hands the player through `PlayerHostStandIn`, the real host with a recording player. Nothing plays, so it shows what was written and not what a node does with it.
- **RTA specs on a device,** in `tests/rta/specs/`. They differ in who the second member is. In most, a second member of the same account drives the group over REST and ignores the wait. In `syncplay-wait`, it has its own session socket and honors the wait, so the group waits on it for real. In `syncplay-web-member`, it is jellyfin-web in a headless Chrome, a real second player.
- **The mixed soak** (`syncplay-stress.spec.js`, the `mix` case). It draws a seeded order of steps and checks after each that the member is at rest where the group is.

The commands, the soak's records and how to read them are in [syncplay-soak.md](../dev/syncplay-soak.md).

The specs read the manager through its published `sync` field, which carries counters made for them. An RTA build publishes after every event, which a release build does not pay for. Fields named `rtaSyncPlay…` let a spec shorten a limit or lose one group command or one group update, and `rtaCloseSessionSocket` drops the session socket so the server ends the membership.

The device console tells the same story in order, so read it before you guess at a failure. `carryOut()` logs `comparison wrote` with the write, its owner and the drift it acted on. `sendRequest()` logs `sent`, and the result logs `request answered`, `ask refused by the server` or `request failed`. A group command this member accepts logs `command taken`.

### What the tests cannot show

- **Two real players.** Only `syncplay-web-member` has two, and it reads each player's position one after the other, so it shows both at one point to about a second and no closer. It does not hold the Roku to the drift bars at a film's start, where a new video starts off the group's line by an amount of the device's own. No spec has two Roku devices in one group.
- **Two screens from outside.** The drift in the app is the Roku's own reading (`SyncPlayManager.publishedDriftMs()`), under its own clock estimate. An error in the estimate or in a TV's output delay does not show. `npm run syncplay:probe` ([`scripts/syncplay-probe.js`](../../scripts/syncplay-probe.js)) measures one Roku against the group's line from outside the app. Run it by hand to judge a change to tightness. It sees an error in the estimate, and still not a TV's delay.
- **Sound against picture.** No test says whether sound stays with picture, and `positionInfo` cannot say it from one reading: its audio and video times move apart in plain playback too. Compare a change with an unchanged run of the same length, never with a fixed limit.
- **What the simulator leaves out.** Its fake node behaves as one device's records did. Its playlist has one item and its group one other member, and the times that member takes are the simulator's own choice. Its server matches the files recorded from a 12.4 server. No other server version is recorded, so how an older server dates a start is modeled from its source. Decision `syncplay-sim-models-start-delay` in [`docs/decisions.md`](../decisions.md) lists what the fake server does not model.
- **A stream restart after a real playback error** in a group has not been captured.

## Known gaps

The user page's [Known limits](../user/features/syncplay.md#known-limits) lists what a viewer can meet. The rest, by what they are about:

- A member can play a few tens of milliseconds behind after a group `Seek`, inside the bars, so nothing corrects it.
- The learned lead misses on a file with sparse keyframes.
- A frame lost with neither a reconnect nor an inbox gap seen is still not caught in three cases: a `Stop`, the state updates of a wait this member caused, and an `Unpause` lost with its state update (decision `syncplay-lost-frames-ask-where`). One known path loses frames that way: a Companion plugin older than 0.3.0 does not deliver an unconfirmed batch again ([at-least-once delivery](remote-control-longpoll-contract.md#at-least-once-delivery)).
- An `Unpause` the server sent before it handled this member's `Buffering` ends the member's hold on the group. The member seeks to where it takes the group to be, is refused with a `Seek` and comes back, so the group stands longer (decision `syncplay-press-outlives-other-commands`).
- A play press a waiting server took, with its reply lost, goes a second time when another member's command arrives during its usual tries. A wait due to play takes the second press as forcing the start (the same decision).
- A catch-up seek on a young transcode can fall back to where its stream started, and two shapes of that are not handled. After the group seeks back, that start is ahead of the group, so the member plays on far ahead. In a playing group, each reload draws a command that makes the budget whole, so the member can reload over and over (decision `syncplay-catch-up-fell-back-reloads` has the handled shape).
- No queue edits from the Roku, and voice fast-forward and rewind are unchecked.
- After a `Buffering` the server ignored, the member still counts itself as holding the group, with no point to wait at. Seen in the simulator only.
- After a stall and a pause pressed during its wait, the server pauses the group ahead of where every member stands. A paused member does not follow the point there, and catches up at the next play (decision `syncplay-moved-pause-point-stays`).

The drift bars and the write limits came from the first engine, and the request limits are provisional. `defaultPolicy()` says so in its own comment. Treat a change to any of them as a change to measure with the soak, before and after.
