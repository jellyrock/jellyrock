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
last-reviewed: 2026-12-31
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

Each round has an uncertainty (`syncPlayOffset.uncertaintyMs()`): half its delay, the stamp resolution, and an allowance for the two clocks drifting apart that grows with the round's age. A new round that disagrees with the best by more than both uncertainties together is a clock step, not drift. The older rounds describe a clock that no longer exists, so `addRound()` drops them, counts the step and the manager logs it. The estimate is still the round with the shortest delay, and the uncertainty feeds only the step rule and the log. A round whose delay reads lower than whole-millisecond stamps allow means a clock moved during it, and `addRound()` ignores it (`syncPlayOffset.isRealRound()`).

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
- `CONVERGE_ROUNDS` caps the actions one event may cause. Past it the manager logs `the comparison did not settle` and looks again later.
- Every node write goes through `tellPlayer()`, which marks the verb `fromGroup` and brackets it with `ownWrite`. Without the mark, the player would send a group's `Seek` back to the group as a new request.
- Every `Buffering`, `Ready` and ask goes through `sendRequest()`. The group model has two slots, `report` and `ask`, so at most one of each is in flight.

The actions are `pause`, `resume`, `seek`, `reload`, `stop`, `leave`, `report`, `ask`, `halt` and `notice`, plus four that change only the models (`settled`, `inStep`, `holdsSpent`, `catchUpSpent`). A `notice` tells the viewer one of two things: the group cannot be reached (`unreachable`), or this member stays out of step (`outOfStep`). `decide()` can also return `load`, but the manager never asks for one: the queue layer performs each load itself (`SyncPlayManager.applyQueue()`), and `comparisonCtx()` passes `loadOwed: false`.

### Why it replaced the first engine

The first engine reacted to each event in its own handler. Members drifted after pauses, froze on corrections, lost seeks, and could be left behind after a reload. PR #1355 deleted it for the comparison.

Its PR records both engines on a Streaming Stick 4K against Jellyfin 12.4.0. After a group pause, the old engine left the member 51 to 195 ms ahead over 14 rounds (2026-11-10). The new one stayed within 30 ms over 20 resumes (2026-11-18). A 2,000-step mixed soak on 2026-11-18 ended every step at rest.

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

It does not change the playback speed instead, because the change costs more than the gap it would close. On direct play, one trim (a speed change and the change back) lost 165 to 350 ms of playback on a Streaming Stick 4K and an Ultra (measured 2026-11-26, Roku OS 16.0.4). The loss was the same at 1% as at 25%. Of 40 trims that started 200 ms off, none landed within 50 ms. `Video.playbackSpeed` takes effect only when `control = "resume"` is written after it, and a low-end Stick ignores it.

The lead is learned. The player model keeps how long the stream's last few seeks took (`seekSamples`). The lead is the slowest of them plus `leadMarginMs`, kept between `leadMs` and `leadMaxMs`. The seek's landing budget is its lead, so the group hears of a stall only when the seek runs past it.

Each correction has a budget, so nothing is written for good to a node it does not help:

- `holdLimit` holds in a row. After that the member plays on ahead, and the log says so once (`holdsSpent`).
- A paused member ahead of the group waits for it, up to `aheadWaitMaxMs`, which is the largest lead a catch-up takes (`CATCH_UP_LEAD_MAX_MS`), so a member a catch-up lands ahead needs no second seek and no ask. The wait is counted from the group's start when that is still to come: a server dates a start many seconds ahead for a member with a slow link, and a member standing at the start's position waits for it however far off it is. After its own ask to the group it writes nothing until the group's command answers, the request fails or the request limit passes (`awaitsWaitAnswer()`). Past the wait it seeks back, or with nothing left to try resumes where it stands and is not held again (`leftAhead`) until a reading in step or a group command. That resume waits for the group's start too: one written before it would add the time until the start to the member's lead.
- `catchUpLimit` catch-ups in a row. After that the member asks the group to wait (below). When that ask brings no command either, it plays on behind, and the log says so once (`catchUpSpent`).
- A reading in step makes both budgets whole again (`inStep`), and so does any group command.

A catch-up seek the node did not take is not repeated. When it lands nearer its start than its target (`catchUpFellBack()`), the stream is reloaded once at the group's point. Decision `syncplay-catch-up-fell-back-reloads` has the case.

After a time offset pick, both bars narrow to `pickBarMs` until the next settled reading (`group.pickPending`).

### The resume lag

A resume takes effect a little after it is written. The player model learns how late from the first two readings after each resume (`learnResumeLag()`), and the comparison writes the next resume that much early (`lineAction()`).

- The lag is kept per kind of stop, `landing` or `steady`, because a node stopped straight after a landing resumes differently.
- The lag in use is a median of the last few samples (`lagInUse()`), so one late reading does not move it.
- Each kind of stop has its own learner from `syncPlayLearned` (the ring, the band and the median). The learner counts a sample outside the band, and `SyncPlayManager` logs it ("resume lag sample dropped").
- A sample can be below zero: the node ran on past the stop the model took. A lag below zero is used only when at least two samples are kept and all are below zero. A low-end Stick's node ran on at every resume measured, and on other devices one such sample is noise.
- A new stream keeps a learner whose lag in use is at or below `RESUME_LAG_CARRY_BELOW_MS`, and starts any other empty (`syncPlayPlayer.mounted()`). A lag that far below zero is the device's own trait, where a lag near zero is one stream's noise. The player model lasts for the app run, so the first stream after launch still learns from nothing.

The carry is gated on size because sign does not tell the devices apart. Samples on a Streaming Stick 4K dip below zero too, and a carry gated on sign changed what that device did (declined on 2026-11-20, decision `syncplay-resume-lag-not-carried`). A low-end device still holds a few times at the start of its first video after launch.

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
- The asks of one pause are capped by `landingAskLimit`. Two members whose sync frames differ could otherwise pull the group back in turns for good. The count is whole again when the group plays or stops.
- The `Ready` is held while the ask's answer is awaited, up to `requestLimitMs` (`awaitsLandingAnswer()`).
- With no ask left, the `Ready` names the point (`readyTicks()`), and the offset is taken back as a catch-up when the group plays.

`landingAskLimit` is a chosen number, not a measured one. The per-Seek ask was measured on a low-end Streaming Stick on 2026-11-20 (direct play, Jellyfin 12.4.0, ten rounds of two seeks inside one pause). Before it, 3 of 10 resumes froze and the member resumed up to 7.4 s behind. After it, 10 of 10 ended at rest.

A load of this member's own gets the same care with different rules. Its first frame seeks to the group's point once when it reads short (`landedShortOfLoadPoint()`, once per load through `group.seekForLoad`).

### When the group is asked to wait

The member that is behind pays first. It asks the group to wait only when it cannot catch up alone:

- its catch-up budget is spent;
- its last seek never landed (`player.lastSeekGaveUp`); or
- its seeks as a rule need a longer lead than `leadMaxMs` (`seeksTooSlow()`, judged on the median so one slow seek does not say so).

The ask is again a `Seek` request to its own position, marked `waitOnMe`. It goes once (`group.askedWait`) until the member is next in step, the group pauses, or the member stalls. A failed one goes again. Decision `syncplay-slow-seek-waits-on-member` has the case that started it.

### A member that stays out of step is told to the viewer

Every correction has a budget, so a member can be left out of step with nothing more to try: its catch-ups or its holds are spent, it was left ahead, or no command says where the group is. A refused ask counts as answered, so one refusal is enough. The viewer is told once, by a toast, whichever of these it was, when the member has been out of step for `outOfStepLimitMs` (`outOfStepAction()`, the last rule in `decide()`).

`noteStep()` keeps the time, in `group.outSinceMs`:

- It runs while the member follows, a video is on, the viewer is not scrubbing, and the group plays. A group whose state update says it plays counts even when `wants()` answers "unknown" (`ctx.groupPlaying`).
- A measured reading inside the drift bars clears it, and ends the episode (`group.toldOutOfStep`). A member with no reading counts as out of step, because nothing says it is in.
- A group `Pause`, a scrub or a halt clears it and leaves the episode open. A command does not say the member came in, so the viewer is not told twice for one problem.
- A new item, a follow again or a new group ends the episode too.
- A start an `Unpause` names in the future is a time `decide()` looks again (`want.startsAtMs`). So the time runs from the group's start for a member that is stalled or loading then.

It is a step of the loop beside the two `advance()` calls, not an action. An action for it would take a round of the loop on nearly every reading. A write inside `decide()` would make the answer depend on how often it was asked.

Nothing is written to the player at the limit. The toast names pause and play, because a group `Pause` makes every budget whole again and the `Unpause` gives the member a new line to join.

The rule trusts the group model, so a member whose model is wrong about the group is not told. [Known gaps](#known-gaps) lists the cases.

### A state update that contradicts the command

The group model holds two facts that can disagree: the last command and the group's state. The server sends a command before the state update it causes, so when the two disagree, the command never reached this member:

- A `Playing` update over a command that is not an `Unpause`.
- A `Paused` update over a command that is not a `Pause`.
- A `Waiting` update whose `Reason` is `Seek`, with no `Seek` command since the last state update. The server sends the pair for every `Seek`, so a second one in a group that already waits counts too.

`syncPlayGroup.stateChanged()` then forgets the command for the first two, and `syncPlayGroup.stateUpdated()` for the third. `wants()` answers "unknown", and the member asks where the group is with a `Ready`, which the server answers with the current command. While it waits for that answer in a group that plays, `noteStep()` counts it as out of step.

After a missed `Seek`, this member asks until a command comes (`commandMissed`), whatever else it is doing. A pause of the viewer's own that the server has and no command has answered does not stop the ask, and neither does a node with no known position. Each `Ready` it sends meanwhile says its node is not playing. Servers up to 12.0 take a playing member's `Ready` from any position, and would then resume the others late by the distance to the point.

The manager logs `group state forgot the command` when a state update does this, with the command, the new state, whether this member held the group and the update's reason.

A lost `Stop` is not caught here. The server sends no state update with it, so nothing contradicts the old command. One lost in a reconnect or an inbox gap is caught, by the rule below. [Known gaps](#known-gaps) says what it leaves behind.

Why both directions have one rule: decision `syncplay-state-contradicts-command` in [decisions.md](../decisions.md).

### A Ready the server may have refused

The server refuses a `Ready` from the wrong place in two steps. It sends a `Seek` to that member alone, then a `Waiting` update whose `Reason` is `Ready` to the whole group. The request itself succeeds either way, so a member whose `Seek` was lost believes its `Ready` was taken. The server keeps waiting for that member, and the group stays in `Waiting`. Before this rule it stayed there for good on a server up to 12.0. From 12.1 the server gives up after its wait limit of 30 s (`DefaultGroupWaitTimeout` in its `Group.cs`), each time this happens.

The update names no member, so it can also be about another member's `Ready`. The group model treats it as its own only when it could be: `readyStands` says a `Ready` of this member's went out and nothing since shows the server dealt with it. `syncPlayGroup.stateUpdated()` then calls `startWait()`, and the member owes one more `Ready`:

- If this member was the refused one, the server refuses again and sends the `Seek` again.
- If another member was, the server checks this `Ready` as it checks any. It takes one from a paused member at the point. With the group due to pause, it refuses one more than 500 ms from the point (`MaxPlaybackOffset`), even from a member that plays. A member that plays on after a stall can be that far off. The `Seek` it then gets brings it to the point.

Each update owes one `Ready`, and `resendIsHeld()` sets the pace. The first goes at once. Any further one goes no sooner than `whereEveryMs` after the last, until a `Seek`, the end of the wait or an item change. Each refusal also sends the update to the whole group, so with every `Seek` lost and no pace, a member would send both as fast as the round trip. Only this rule's `Ready` is held (`group.resendsReady`): one owed for a load, a `Seek` or a stall goes as soon as it is ready. The ask after a missed command keeps a pace of its own, so a member that also missed the group's own `Seek` can send both in that time.

A new wait, rather than the old one kept open, means the result of a `Ready` still in flight cannot settle it. A `Seek` that did arrive clears `readyStands`, so the update after it starts nothing.

Four things clear `readyStands`: a `Seek`, the group leaving `Waiting`, an item change and a new follow. A `Pause` or an `Unpause` does not. The server may have sent it before it handled the `Ready`, even after the `Ready` left this member, and it then says nothing about a refusal still to come. No clock on this side can tell the two apart, since the server sends its answer the moment it handles the `Ready`. So the rule reads only the order frames arrive in.

In a group of three or more, the correction of one member can draw an extra `Ready` from another Roku. It comes from any Roku that sent a `Ready` in the same wait and has had no `Seek` since, whether or not a `Pause` answered it. Each such update draws one, held to the pace above, and the wait's end stops it.

The manager logs `group may have refused this member's ready: it goes again` for each such update, with the group's state and the update's reason.

The rule does not catch a `Seek` and its update both lost. That falls to the next section's rule, when the app sees a reconnect or an inbox gap.

### Frames lost around a reconnect or an inbox gap

When a command and its state update are both lost, nothing arrives to contradict what the group model holds. The app sees two events that can mean such a loss:

- The session socket reopened (`SyncPlayManager.onSocketReopened()`). A server that kept the membership may have sent frames to the socket that died.
- The inbox skipped numbers (`SyncPlayManager.drainInbox()`), so frames were lost between the receiver and the manager.

Which frames were lost is not known, so `syncPlayGroup.framesLost()` forgets everything that says where the group is. It drops the standing command and ends this member's own hold on the group (`heldByMe`, `heldFor`, `waitPointTicks`). It also sets `commandMissed`, so this member asks as after a missed `Seek`, and says its node is not playing for the same reason.

The ask recovers any lost command, because the server answers by the state the group is in:

- An idle group answers with a `Stop`, a paused one with a `Pause` and a playing one with an `Unpause`, each to this member alone.
- A waiting group answers a wrong position with a `Seek`, and a wrong item with the queue.
- A group that waits to pause answers a right position with nothing while another member still loads. This member asks again until a command comes.

The answer is a command with no state update, so the state the app keeps can stay behind the group's. That is why `syncPlayGroup.stateChanged()` is told of every state update, and not only of one that names a new state.

A press of the viewer's that the server may not have heard goes before the ask (`syncPlayGroup.isViewerAskUndelivered()`). A command that answers the press ends it, so the answer could otherwise undo a pause pressed while the link was down.

The manager logs `frames may be lost: forgot where the group is`, with which event it was, the command it forgot, the group's state and whether this member follows. A halted member asks nothing until it follows again.

Why these two events and no time limit on a hold: decision `syncplay-lost-frames-ask-where` in [decisions.md](../decisions.md).

### Slow seeks and stuck seeks

A seek has a landing budget (`syncPlayPlayback.SEEK_SETTLE_MS`, or the lead for a catch-up). Past it, two things can be true:

- The node still buffers. The seek is slow (`seekSlow`): it stays in flight, and the group is told `Buffering` as a stall. When it lands, its time is one more sample.
- The node is not buffering. The seek is given up (`lastSeekGaveUp`), and the model takes the node where its state says.

A stuck seek is one that never lands. Roku's player sits at a full buffer, still `buffering`. The manager tells the model when the buffer first reads full (`syncPlayPlayer.bufferFull()`). After `stuckFullBufferMs` there, `stuckSeekAction()` recovers in two steps:

1. The same seek is written again, once per group command (`group.recoverSeeks`).
2. If that sticks too, the stream is reloaded once (`group.stuckReloads`).

After both, nothing more is written, and the player's own buffer check ends playback. On a file near 100 Mbps a healthy seek can sit at a full buffer past `stuckFullBufferMs`, so it is written again too. The figures are beside the value in `syncPlayConverge.bs`.

Two more recoveries share the `recoverSeeks` count. A node that reads playing but sends no reading for `silentPlayingMs` is sought once. A node that takes no pause after `pauseWriteLimit` writes is sought once when its clock is unknown, and otherwise the member halts. While a command may have been missed and none stands, the member asks where the group is first, because the recovery seek has no target until the answer.

### Reports and requests

- `Buffering` goes out once per load (`group.bufferingForLoad` against the player's `loadCount`), once per group `Seek`, and for a stall that outlasts `syncPlayPlayback.STALL_MS`.
- `Ready` goes out from a paused node. A playing node reports `Ready` only when it plays on purpose: after a stall, in a playing group, or with nothing known.
- No `Ready` goes out while the queue layer still owes the new item's load (`ctx.loadPending`). The node is on the item before, and the server would correct its position with a `Seek`.
- No `Ready` goes out while a press of the viewer's may not have reached the server (`syncPlayGroup.isViewerAskUndelivered()`). The server answers a `Ready` with a command. A command that answers the press ends it, so the press would never be sent again. The press goes again first (`askAction()`), and the `Ready` follows once its request arrives. The wait has a limit (`syncPlayConverge.pressHoldsReady()`), because the whole group waits for that `Ready` and a waiting server answers a pause with no command. After the press's usual tries, the `Ready` goes out beside its next slower try.
- A `Ready` settles only the wait it was sent in (`waitCount`), and a result is matched to its try by number (`requestCount`). A late result from an earlier try changes nothing.
- A failed request goes again while it is wanted. After `requestTries` the viewer is told once, and it keeps going every `retryEveryMs`. A press made after that is told of again if it fails too. A failed `Ready` that only asked where the group is, and a failed ask for the next item, are over once a command or the new item answers them, so nothing is told of them later. It never stops, because a `Ready` the server waits for holds the whole group.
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
- The member's own ask for where the group is waits for such a press, and so does its owed `Ready`, for a limited time.
- The player writes the pause itself only when the ask cannot be sent (`viewerPause()` answers true).
- A scrub sets `player.scrubbing`. The node pauses itself under the trick-play bar, and the comparison leaves it alone: no resume, hold or catch-up. The one write allowed is a seek to where the group stands.
- OK on the bar posts the target to the group and writes nothing to the node. The group's `Seek` closes the bar. `VideoPlayerView`'s `groupSeekFallbackTimer` closes it when no `Seek` comes.
- Back during group playback halts the member (`haltFollowing()`). It stays in the group, posts `SetIgnoreWait` so the server stops waiting on it, and records commands without applying them.
- A halted member follows again from the menu, on its own play, or on another member's new playlist. `syncPlayGroup.followedAgain()` drops what the server held from it before the halt.

A halt is also the engine's way out when it cannot follow: the group plays something the video player cannot, the queue cannot be loaded, the node will not stay paused, or the group never moves on from an item that ended.

### An item that ended and a group that does not move on

- When the item ends, the member asks the group for the next one (`askAction()`), once per load. The server answers every member with a new queue, never in the reply.
- A server that took the ask and sent no new queue leaves nothing to react to. The ask goes once more after `nextAgainMs`, in case the ask or its answer was lost. The server ignores a repeat that names an item the group has left, so a second ask cannot skip a video.
- Past `nextGiveUpMs` from the item's end the member halts and its player closes (`gaveUpOnNext()`, a `halt` with `closesPlayer`). That holds whether the ask was taken or kept failing. A finished player draws nothing, so without this the viewer sat at a blank screen until Back.
- `applied()` records that the player is gone for that halt itself. A member that no longer follows is not told of its player (`syncPlayHooks.notify()`), and a model left at `finished` would give up again in the next group the member joins.
- On the playlist's last item the member leaves the player as soon as its ask is taken, and stays following.

### A lost membership

A reopened socket makes the manager sync the clock and ping at once (`onSocketReopened()`). The member also asks where the group is, in case the server kept the membership ([Frames lost around a reconnect or an inbox gap](#frames-lost-around-a-reconnect-or-an-inbox-gap)). A server that no longer holds the membership answers `NotInGroup`, and the manager joins the group again (`syncPlayState.rejoinsAfterLoss()`), up to `REJOIN_LIMIT` times inside `REJOIN_WINDOW_MS`. The server answers each request the member sent before it learned of the loss with its own `NotInGroup`, so more can arrive while the rejoin's Join is unanswered. Those are ignored (`syncPlayState.answersRequestBeforeRejoin()`): taken as a new loss, one would forget the rejoin, and the group's answer would read as an ordinary join by a member that follows. The Join's answer is a frame, so a lost Join or a lost answer says nothing by itself. While the rejoin waits, the manager counts the inbox check's looks (`checkRejoin()`, `syncPlayState.rejoinStep()`). After `REJOIN_ANSWER_CHECKS` looks it sends the Join once more. After as many again it gives up, tells the viewer it could not get back, and posts a Leave: the Join may have landed with only its answer lost, and a server before 12.1 would wait on this member. A lost queue update takes the same path. The group's commands then name a playlist item this member does not hold, and `acceptsCommand()` sets each aside. A playing group answers a `Ready` with that same command and no queue, so asking again teaches nothing, while a Join brings the queue. After `STALE_QUEUE_COMMANDS` such commands in a row (`syncPlayState.namesUnknownItem()`) the manager joins its group again (`onUnknownItemCommand()`, `rejoinGroup()`), inside the same limit on rejoins. A membership left behind by an app exit is ended at the next launch (decision `syncplay-stale-membership-at-launch`). A group update is acted on only in a group, or while a join or new group this app run asked for waits for its answer (`syncPlayState.takesUpdate()`): the Companion plugin sends an unconfirmed batch again after a relaunch, and Jellyfin 10.7.0 to 10.7.2 rejoin a session when its socket connects. A leave is always taken.

## Limits and where they live

`syncPlayConverge.defaultPolicy()` is the one place the comparison reads its thresholds, so a soak can compare candidates. Its own comment says which are measured and which are provisional. Read the values there.

| What it bounds | Name | Lives in |
|---|---|---|
| The drift bars: behind, ahead, after a pick | `behindBarMs`, `aheadBarMs`, `pickBarMs` | `defaultPolicy()`, from `SKIP_TO_SYNC_MIN_MS`, `SETTLE_CORRECTION_MS` and `PICK_CORRECTION_MS` in `syncPlayPlayback.bs` |
| How near the point a `Ready` must be | `pointToleranceMs` | `defaultPolicy()`, from `READY_TOLERANCE_MS` |
| A catch-up's lead: floor, ceiling, margin | `leadMs`, `leadMaxMs`, `leadMarginMs` | `defaultPolicy()`, from `CATCH_UP_LEAD_MS`, `CATCH_UP_LEAD_MAX_MS` and `CORRECTION_LEAD_MARGIN_MS` |
| Corrections in a row | `catchUpLimit`, `holdLimit` | `defaultPolicy()` |
| Asks to come to a short landing in one pause | `landingAskLimit` | `defaultPolicy()` |
| A paused member's longest wait for the group, counted from the group's start when that is still to come | `aheadWaitMaxMs` | `defaultPolicy()` |
| A stuck seek, and how often a seek is looked at | `stuckFullBufferMs`, `stuckPollMs` | `defaultPolicy()` |
| A playing node with no reading | `silentPlayingMs` | `defaultPolicy()` |
| How long a member is out of step before the viewer is told | `outOfStepLimitMs` | `defaultPolicy()`, from `OUT_OF_STEP_LIMIT_MS` in `syncPlayPlayback.bs` |
| Pause writes before a recovery | `pauseWriteLimit` | `defaultPolicy()`, from `PAUSE_ATTEMPTS` |
| Requests: time limit, tries, retry pace, the "where" ask | `requestLimitMs`, `requestTries`, `retryEveryMs`, `whereEveryMs` | `defaultPolicy()` |
| After an item ends: the second ask for the next one, and when the member gives up | `nextAgainMs`, `nextGiveUpMs` | `defaultPolicy()` |
| A seek's landing budget, a stall, a pause's confirmation | `SEEK_SETTLE_MS`, `STALL_MS`, `PAUSE_CONFIRM_MS`, `PAUSE_LANDED_MS` | `syncPlayPlayback.bs` |
| How long a clock may run forward unread | `PAUSE_ESTIMATE_MAX_AGE_MS`, `LANDING_READING_MAX_MS` | `syncPlayPlayback.bs` |
| A landing's first reading | `ARRIVAL_READING_MS` | `syncPlayPlayer.bs` |
| The resume lag's band, sample count and carry limit | `RESUME_LAG_MIN_MS`, `RESUME_LAG_MAX_MS`, `RESUME_LAG_SAMPLES`, `RESUME_LAG_CARRY_BELOW_MS` | `syncPlayPlayer.bs` |
| Seek samples kept | `SEEK_SAMPLES` | `syncPlayPlayer.bs` |
| Clock rounds kept, and the burst pace | `RING_SIZE`, `BURST_INTERVAL_SECONDS` | `syncPlayOffset.bs` |
| What counts as a clock step: the drift allowed between two clocks (the Linux kernel's ceiling on a clock's frequency correction) and a stamp's resolution | `DRIFT_ALLOWANCE_PPM`, `STAMP_RESOLUTION_MS`, `LOWEST_REAL_DELAY_MS` | `syncPlayOffset.bs` |
| Rounds per burst, actions per event | `FIRST_SYNC_ROUNDS`, `SYNC_ROUNDS`, `CONVERGE_ROUNDS` | `SyncPlayManager.bs` |
| Frames written together, and the late-frame log | `WINDOW`, `LATE_MS` | `syncPlayInbox.bs` |
| Rejoins after a lost membership or a lost queue update, and how long one waits for its answer | `REJOIN_LIMIT`, `REJOIN_WINDOW_MS`, `REJOIN_ANSWER_CHECKS`, `REJOIN_JOINS`, `STALE_QUEUE_COMMANDS` | `syncPlayState.bs` |

`CATCH_UP_LEAD_MAX_MS` is a viewing choice, not a measurement: it is the longest a catch-up freezes this member's picture alone. Its comment keeps it under `stuckFullBufferMs`.

## How it is tested

- Pure unit specs, one per file of the pure layer, in `tests/source/unit/syncplay/`. `syncPlayConverge.spec.bs` holds a case for each rule. A rule change starts there.
- A replay of recorded device traces (`syncPlayPlayerReplay.spec.bs`). It feeds the player model what a real node reported and compares the model's position with each reading.
- The simulator (`syncPlayConvergeSim.spec.bs` over `tests/source/shared/syncPlaySim.bs`). A fake node and a fake server run the manager's loop on a virtual clock, over seeded random orders of pauses, seeks, scrubs, stalls and reloads in place. The fault runs add seeks that land far off, lost requests, results that arrive after their try was called failed, and, on a run that plays a transcode, a catch-up seek that falls back to its stream's start. The fault sweep (`syncPlayConvergeSweep.spec.bs`) runs its seeds again with some of the group's `Seek` commands lost, and again with runs of frames lost and the app told after each. Each run has to end in step. A run is also checked before its last pause and play, where only a halted member and one whose catch-up budget is spent may be out of step. A write the real node would wedge on is a violation, and so is a stretch out of step past the limit with the viewer not told (`noteStretch()`, which reads the fake node and server and not the models). So is a press the fake server never heard that the member lets go of before its usual tries are spent, unless the group stood where the press asks (`notePress()`). One sweep case adds many presses, seeks among them, and loses half of this member's asks. A failing seed replays. The fake server ends a wait as the real one does. It dates a start twice the highest ping a member reported ahead, at least 500 ms, as a server from 12.0 does, and a run has that least unless a case gives a member a higher ping. An older server has no minimum after a wait, so with fast links it dates that start about when its command arrives: a scripted case and the fault sweep's old-server runs have it do so (`startsSoonAfterWait`). After a wait that began in a paused group it pauses at the point the wait stood at. After one that began in a playing group, with a pause pressed during it, it moves the point ahead by the wait's length (seen on a 12.4 server, 2026-12-24).
- Scripted runs of the same simulator (`syncPlayConvergeScripted.spec.bs`), for the states random orders hardly reach. One is a member that a fast catch-up seek lands seconds ahead of the group, which has to wait in place. Others are the ways the comparison gives up: catch-ups spent and the ask refused, holds spent, left ahead, and a playing group whose commands never arrive. Each of those has to tell the viewer once, and a pause and play has to bring the member in. Others are a single command that never arrives while its state update does: an `Unpause` after a `Pause`, a `Pause`, an `Unpause` after a `Seek`, and a `Seek` in a group that plays, is paused or already waits. One more loses a `Seek` as the viewer presses pause. Each lost `Seek` runs against both ways a server checks a `Ready`, the one up to 12.0 and the one from 12.1. The last lose a command and its state update together, and then tell the app that frames may be lost: an `Unpause` after a `Pause`, every update of a wait this member's stall caused, and a `Seek` in a group that plays, against both servers. One more loses a `Pause` after such a recovery, and another has the viewer press pause or play while the link is down. In each the member has to find the group by itself. Others press pause while the group waits for this member's `Ready`. In one the link is down, and the group has to pause once it returns. In the others the pause never reads as delivered, and the group has to be freed all the same. Three press play during a wait. In one the press is lost while a group due to pause waits for this member's `Ready`, and the group has to play once the link returns. In the other two the other member's press forces the start before this member is ready, once in a stall and once mid-seek with its stream loaded again, and the member has to come in step. One more stalls, has the other member pause during the wait, and then play: the member has to stay where the wait stood and catch up at the play. A last group gives the other member its own readiness: ready after this member, stalling, or never ready.
- A check of the simulator's server against a real one (`syncPlaySimServer.spec.bs` over `tests/source/shared/syncPlayServerReplay.bs`). `npm run syncplay:record-server` plays scenarios with two scripted members on a real server and saves what each sent and received. The spec replays each file into the simulator's server and compares the commands and state updates one member got. A file marked `differs` is a known gap: the spec fails once the gap is closed, so the mark cannot outlive it.
- A manager spec (`tests/source/unit/components/SyncPlayManager.spec.bs`) for the wiring around the loop.
- RTA specs on a device, in `tests/rta/specs/`. In `syncplay-menu`, `syncplay-controls`, `syncplay-correction`, `syncplay-reload` and `syncplay-stand-down`, a second member of the same account drives the group over REST and ignores the wait. In `syncplay-wait`, that member has its own session socket (`openMember()` in `tests/rta/lib/syncPlayMember.js`, which the server recorder shares) and honors the wait, so the group waits on it for real. In `syncplay-web-member`, the other member is jellyfin-web itself, as the server serves it, in a headless Chrome on the machine running the suite (`openWebMember()` in `tests/rta/lib/webMember.js`): a viewer there plays, pauses, plays again, seeks and moves to the next item, and both players are read. `syncplay-stand-down` turns on every setting that acts by itself outside a group (Cinema Mode, the next episode, a segment's skip, the still-watching prompt) and checks that none of them moves a member that follows. `syncplay-membership` covers who is in a group and who may be: the notice for another member's join and leave, the icon on a screen other than Home, and the two restricted `SyncPlayAccess` values, each on an account the spec makes for itself.
- The mixed soak (`syncplay-stress.spec.js`, the `mix` case). It draws a seeded order of steps and checks after each that the member is at rest where the group is.

The commands, the soak's records and how to read them are in [syncplay-soak.md](../dev/syncplay-soak.md).

The specs read the manager through its published `sync` field. It carries counters made for them (`groupSeeks`, `landingSeeks`, `readiesSent`, `correctionsDone`, `stuckSeeks`, `slowSeeks`, `giveUps`, `outOfStepNotices` and more). An RTA build publishes after every event, which a release build does not pay for. `rtaSyncPlaySeekBudgetMs` shortens one seek's budget so a spec can force a slow seek, and `rtaSyncPlayOutOfStepLimitMs` shortens the time before the viewer is told, so a spec need not leave a member out of step for the real limit. `rtaSyncPlayDropCommand` loses the next group command of one kind, once. Alone, the command arrives and is not applied, as when the server's push never reached this member. With `rtaSyncPlayDropAsGap`, its entry leaves the inbox, which then skips a number. `rtaSyncPlayInboxGaps` counts the skipped numbers the manager saw. The `syncplay-correction` spec uses them for a lost `Pause`, a lost `Seek` and a command lost before the inbox.

The device console tells the same story in order, so read it before you guess at a failure. `carryOut()` logs `comparison wrote` with the write, its owner and the drift it acted on. `sendRequest()` logs `sent`, and the result logs `request answered`, `ask refused by the server` or `request failed`. A group command this member accepts logs `command taken`.

### What the tests cannot show

- In every spec but `syncplay-web-member`, the second member is not a real client. It is scripted requests, and it never plays and has no screen. In every such spec but one it ignores the wait and never reports `Ready`. In `syncplay-wait` it reports `Buffering` and `Ready` when the spec says so, at positions the spec gives it, and once ready it answers each later group Seek with a `Ready` at that Seek's point, as a player does. `syncplay-web-member` is the one spec with two players, and it reads each player's position one after the other, so it shows that both stand at one point to about a second and no closer. It holds the Roku to the drift bars after a pause, a resume and a seek, and not at a film's start: a new video starts off the group's line by an amount of the device's own, and on the low-end Stick the holds once left it ahead until the viewer was told (about 160 ms ahead, one start in about ten, measured 2026-12-30 on Jellyfin 12.4). It skips on a machine with no Chrome. No spec has two Roku devices in one group.
- The drift in the app is the Roku's own reading: `SyncPlayManager.publishedDriftMs()` sets the player model's clock against the group's line, under the Roku's own clock estimate. No test measures two screens from outside. An error in the estimate or in the output delay of a TV does not show. `npm run syncplay:probe` ([`scripts/syncplay-probe.js`](../../scripts/syncplay-probe.js)) measures one Roku against the group's line from outside the app, on a server that runs on the machine measuring. Run it by hand to judge a change to tightness. It sees an error in the estimate, and still not a TV's delay.
- No test says whether sound stays with picture, and `positionInfo` cannot say it from one reading. In plain playback its audio and video times moved more than 45 ms apart in 18 of 88 stretches (Streaming Stick 4K and Ultra, measured 2026-11-26). Compare a change with an unchanged run of the same length, never with a fixed limit.
- The simulator's fake node behaves as one device's records did, and it has known gaps: its playlist has one item, so it never steps to the next one (unit cases cover what a new item does to a press), and it has one other member. In a seeded run that member takes a drawn time to report ready after a seek. In a fault run it also stalls. Those times are the simulator's own choice, not a measurement. How long a transcode stays young enough for a seek to fall back is its own choice, not a measurement. Its server ends a wait at 30 s as servers from 12.1 do, and not at all in an old-server run. Every file recorded from a 12.4 server in `tests/source/mocks/syncplay/server-transcripts/` matches, and a later gap is marked `differs`. No other server version is recorded. The fake server leaves out what no recorded file covers (decision `syncplay-sim-models-start-delay` in [`docs/decisions.md`](../decisions.md)). It does not clamp a position to the film's length, and it keeps the elapsed time of a `Ready` whose clock is far off. It never answers a `Ready` that names the wrong item. It has no Idle state, `Stop`, new queue, next or previous, queue edit, repeat, shuffle or `SetIgnoreWait`, and no member joins or leaves.
- No manager-level unit case reads what the manager does with a group command. A manager spec reads each request the manager sends, through a stand-in for the API pool. It has no clock estimate and no player to write to, since both come only from the running app.

## Known gaps

The user page's [Known limits](../user/features/syncplay.md#known-limits) lists what a viewer can meet, each with its device and date. The rest, by what they are about:

- A member can play a few tens of milliseconds behind after a group `Seek`, inside the bars, so nothing corrects it.
- The learned lead misses on a file with sparse keyframes.
- A load in a group that never reaches a first frame, cause unknown.
- A previous step right after a transcoding item's `Ready`.
- A join whose frame never arrived, seen once.
- A frame lost with neither a reconnect nor an inbox gap seen is still not caught in three cases: a `Stop`, the state updates of a wait this member caused, and an `Unpause` lost with its state update. One known path loses frames that way: a Companion plugin older than 0.3.0 does not deliver an unconfirmed batch again, so a lost poll answer takes its frames with it ([at-least-once delivery](remote-control-longpoll-contract.md#at-least-once-delivery)).
- A group's stream restart after a real playback error has not been captured.
- An `Unpause` the server sent before it handled this member's `Buffering` ends the member's hold on the group. The member then seeks to where it takes the group to be, is refused with a `Seek` and comes back. In the simulator the group stood about 6.8 s where it would have stood about 4.0 s, and ended in step (Streaming Stick 4K, 2026-12-28).
- A play press a waiting server took, with its reply lost, goes a second time when another member's command arrives during its usual tries. A wait due to play takes the second press as forcing the start (simulator, 2026-12-28).
- A catch-up seek on a young transcode can fall back to where its stream started, and two shapes of that are not handled. After the group seeks back, that start is ahead of the group, so the member plays on far ahead. In a playing group, each reload draws a command that makes the budget whole, so the member can reload over and over. Both were seen in the simulator only (Streaming Stick 4K, 2026-12-28).
- No queue edits from the Roku, and voice fast-forward and rewind are unchecked.
- After a `Buffering` the server ignored, the member still counts itself as holding the group, with no point to wait at. Seen in the simulator only.
- After a stall and a pause pressed during its wait, the server pauses the group ahead of where every member stands, by the length of the wait. A paused member does not follow the point there. It catches up at the next play, about 3 s late in the simulator (Streaming Stick 4K, 2026-12-24). The film that passed during the wait is skipped for the whole group, which is the server's doing.

The drift bars and the write limits came from the first engine, and the request limits are provisional. `defaultPolicy()` says so in its own comment. Treat a change to any of them as a change to measure with the soak, before and after.
