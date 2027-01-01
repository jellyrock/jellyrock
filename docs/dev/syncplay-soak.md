---
topic: syncplay-soak
related-files:
  - tests/rta/specs/syncplay-stress.spec.js
  - tests/rta/lib/soak-mix.js
  - scripts/syncplay-soak.js
last-reviewed: 2026-12-13
---

# Stress and soak SyncPlay on a device

These runs go through the RTA runner, so its setup, lock and registry restore apply ([`rta-tests.md`](rta-tests.md)).

- **Run one soak per server at a time.** A second soak's streams load the server the first is measured against, and the guard refuses a start while the transcode folder holds another run's files. To soak two devices at once, give each its own server.
- **Fix the defects you know about first, and run the long soak last, on the fixed code.** A soak of a build you are about to change has to be run again.

## Stress a SyncPlay race (`syncplay-stress`)

[`syncplay-stress.spec.js`](../../tests/rta/specs/syncplay-stress.spec.js) repeats one input that races the player's own seek and counts how each round ends, or mixes many inputs in a seeded order (the `mix` case, below). It is skipped unless `RTA_STRESS_ROUNDS` is set, so a normal run pays nothing for it. It needs a server with a push channel to the Roku, and a second member of the same account over REST, as [`syncplay-controls.spec.js`](../../tests/rta/specs/syncplay-controls.spec.js) does.

```bash
RTA_STRESS_ROUNDS=40 RTA_STRESS_CASE=scrub npm run test:rta -- syncplay-stress
```

- `RTA_STRESS_CASE` is one of `scrub` (the default), `double-ok`, `replay-twice`, `member-seeks`, `late-seek` or `seek-at-fallback`. `RTA_STRESS_LATE_MS` sets how late the `late-seek` Seek request's answer reaches the app (5500 by default). The server gets that request at once. The app logs `request failed` about 5 s after it sent it, and the group model calls it failed sooner, at `requestLimitMs`.
- `seek-at-fallback` races a group Seek against the scrub bar's own fallback. The Roku's Seek request is refused, so the bar closes by a seek to the player's own position 5 s after **OK**. The other member's Seek is posted the moment that seek is seen in flight. Each round is also counted as `raced` (the app took the group's Seek while the fallback seek was in flight) or `missed`, and as off target when the player ends away from the member's Seek. A missed or off-target round fails the test after the run: a round that did not race tested nothing.
- Each round ends as `ok`, `frozen` (the node is not playing and the group is not Playing when the settle window ends) or `paused` (the group is Paused). A frozen round fails the test after the run; a paused round is only reported.
- Each round line and the closing `SUMMARY` line (the counts, plus the bar's minimum, median and maximum close time for the scrub cases) are printed, and kept in `.device-runs/syncplay-stress-<case>.log`, which is gitignored. The run prints the path, and a red run carries the `SUMMARY` in its failure message. The test also fails when the rounds counted are not `RTA_STRESS_ROUNDS`.
- One pass of a race proves little. Count rounds, and read the summary rather than the verdict.

## The mixed soak (`RTA_STRESS_CASE=mix`)

The `mix` case draws a seeded order of steps and checks after each that this member is at rest where the group is. A step is drawn only from those that start in the state the last one ended in, so the same seed gives the same order on every run.

```bash
RTA_STRESS_ROUNDS=150 RTA_STRESS_CASE=mix RTA_STRESS_SEED=1 npm run test:rta -- syncplay-stress
```

- `RTA_STRESS_STEPS` replays a chosen order: a comma-separated list of step names, run in that order instead of the seeded pick. The list is the whole run, so its length is the step count and `RTA_STRESS_ROUNDS` is not needed. Every name must be in `MIX_STEPS` and start in the state the step before it ended in, from a playing group, or the run fails before it starts. For example, `RTA_STRESS_STEPS=key-pause,member-unpause,scrub RTA_STRESS_CASE=mix npm run test:rta -- syncplay-stress`. After a step that froze or threw, the member is recovered to playing, so a later listed step that needs a paused group errors too. To reproduce a fault, repeat the few steps around it here: that takes minutes, where a soak of 2,000 steps takes about three hours.
- A step that throws (a wait that times out inside it, for example) ends as `error`, not as a failed run: its record carries `error` with the message, the member is recovered as after a frozen step, and the run goes on. The `SUMMARY` line counts `error=` and lists the steps as it does for `frozen`, and the test still fails at the end when any step threw or froze.
- On the low-end Streaming Stick (3600X), key presses sent over the network did not reach the player during playback (0 of 120, measured 2026-11-17). Give that device a list of `member-` steps, which another member drives, and `item-step` for a new stream: that step calls the player's own function (`playerCall` in the spec), so it needs no key. To count the holds of one load, count the console's `comparison wrote pause owner hold` lines between one `sent ready` line and the next.
- The steps are in `MIX_STEPS` in [`tests/rta/lib/soak-mix.js`](../../tests/rta/lib/soak-mix.js): another member's pause, resume and seek (playing or paused), the Play key, a scrub, Replay, the race pairs above, a time offset pick, a step to the group's other item, a halt with Back and a follow again, a SyncPlay request made late or lost, and a dwell with nothing happening.
- At rest means `atRest()` in the same file. Playing: the node plays, no correction is under way, the scrub bar is down and the drift is inside the correction bars. Paused: the node is paused with the OSD up. Either way the member still follows.
- A step that is not at rest when its window ends counts as `frozen` and fails the run. So does a step during which the viewer was told the group cannot be reached (`toldUnreachable` in its record): no step of the mix fails a request three times, so that notice means a request's result never counted. Its record keeps every reading of the window and what each queued item's player node answered. The run then brings the group back to playing and goes on, or stops if that does not settle.
- A step during which the app recovered a seek stuck at a full buffer is counted in the record's `stuckSeeks` and on the `SUMMARY` line as `stuck=`, with the steps listed as for `frozen`. It does not fail the run, because the fault is in Roku's player and the recovery can free the video before the window closes. Read a count above zero from the console's `seek stuck at a full buffer` line.
- A step during which a seek of this member's own was still buffering when its landing budget ran out is counted in the record's `slowSeeks` and on the `SUMMARY` line as `slow=`, with the steps listed as for `stuck`. The app told the group it was buffering, so the group waited for this Roku: that is the app doing its job on a slow seek, and it does not fail the run. The same counter, `sync.slowSeeks`, lets the SyncPlay specs tell that wait from one they did not expect.
- Each step is one JSON line in `.device-runs/syncplay-stress-mix-seed<seed>-comparison-<start time>.jsonl`: how long it took to settle, how long the node was not playing, every drift reading, and how many corrections, group Seeks, Ready reports and loads it caused.
- The run's device console holds the rest: `request answered` and `request failed` carry how long each SyncPlay request took, and `unpause reaches this member` how long a paused member waits for the group. The next run replaces `console.log` in the run folder, so copy it out after each run.
- A clean run's console has no `Compiling 'JellyRock'` line between its first `SyncPlayManager` line and its last: the run's own compiles come before the steps (two, or three when the run deploys) and after them (two). One between them is another session's deploy, and the run is void.
- `RTA_STRESS_RECORD` names the record file instead of the default `.device-runs/` path. `npm run syncplay:soak` sets it, so it reads the run's own record and never guesses which file is newest.
- `RTA_STRESS_POLL_MS` sets how often a step is sampled (100 by default). Each sample is seven reads the app answers on its render thread, so a run at 1000 checks that the sampling is not what a result measures.
- The group's second item can take another playback path than the first (a transcode beside a direct play), so read a measurement per item (`end.itemIndex`). `RTA_TRANSCODE_VIDEO` names a video to use as that second item. The test server's `rta.env` sets it to a film that transcodes on every Roku. Unset, the second item is the second movie of ten minutes or more. A set name the server lacks fails the run.
- Two identical runs do not read the same. The share of playing steps within 30 ms of the group moved by up to 5 points between repeats on a Stick 4K (measured 2026-11-27), so run a value twice before you rank it against another. Judge a change on at least two seeds, each against several runs of the build before it.

### Read a soak's result

- **A pass says nothing about tightness.** A step counts as at rest up to 400 ms behind the group or 150 ms ahead (`BEHIND_BAR_MS` and `AHEAD_BAR_MS` in `soak-mix.js`). To judge tightness, run `npm run syncplay:soak -- analyze <run folder>`, which prints the share of steps within 30 and 50 ms. Compare `settleMs`, `notPlayingMs` and `corrections` by `step` in the record too, never as one median over all steps: a lost request waits seconds for its failure, and a reload is a full load. A total can also fall while the kind of step you fixed improves.
- **Before you call one step slower on another build, check that both seeks went to the same place.** Two builds reach the same step of one seed at slightly different positions. One can then seek to a point right before a keyframe and the other to one right after it, the same way on every run. Two targets 0.3 s apart took 2.5 s and 0.47 s (Stick 4K, 2026-11-14).
- **Compare only runs of the same steps, films and server.** After its rows, `analyze` prints a `WARNING:` line for each of the three that differs between the runs, and for each that a run does not record: a part that is not recorded is unknown, never the same. The steps are the record's `step` values in order, and the films its `end.readAs` values, the library's ids (`end.itemId` is the group's playlist entry, which is new in every run). The server is the `server` of `host.json`: its id and its Jellyfin version, never its address. Then compare by kind of step: one kind, such as the start of a new video, can carry most of a device's gap.
- **Change one thing between two runs before you name a cause.** Two runs that differ in both the file and the server cannot say whether the transcode, the network path or the server made the difference.
- **Know which way each number points.** In the record, `end.drift` is above zero when this member is behind the group. In the console, `waitMs` on an `unpause reaches this member` line is below zero when the group had already passed this member.
- **A `sent ready` at the group's exact point is not a measured place.** The app names the point when its player is further off than the server's tolerance, or has no reading. The `waitMs` that follows shows where the member really was.
- **Match the console to the record by its `Playback path:` lines.** There is one for each load. The first is the run's setup, so the rest add up to the record's `loads`.
- **A step that ends ahead with `resumeLagMs` at 0 was resumed with no lag to use,** so it was not written too early. It is the first resume of its kind, or the only sample so far was below zero. `resumeLagKind` says which kind of stop the last sample came from.
- **Count two seeks to one point as a repeat only with no play between them.** An `Unpause`, a `Stop`, a resume or a catch-up seek makes the next one a new seek. Counting any two group seeks finds repeats that are not there.
- **A frozen player shows as seeks and pauses that do not land.** Look for two or more `comparison wrote seek owner group` lines with no `command taken` between them and a `pause landed` after. A second `comparison wrote pause` with no `pause landed` then follows. Count the `playing node sent no reading` lines too: each is a recovery from a silent player. A `halting` line whose reason is `the player would not stay paused` means the member was dropped.
- **Judge a catch-up change on a film with keyframes up to 10 s apart.** A seek takes longer the further its target is past a keyframe, and a catch-up lands in step only when the seek is shorter than its lead. Read each `catch-up lead` line beside the hold that follows it. On the low-end Stick (3600X) that film has to be H.264: the Stick cannot play HEVC, so the server transcodes it, and those seeks took under a second (measured 2026-12-21).
- **Look for `SyncPlay frame late` in the console.** It names a group update that reached the manager late, with its age and what brought it. An update that came late with no such line was held before the app's receiver had it, in the socket or the server.
- **Add the clock offset before you compare a server time with a Roku time.** The two clocks differ, by hundreds of milliseconds on some devices. The console's `time sync` lines print the offset as `offsetMs`, the server's clock minus the Roku's.
- **An app that stops answering can be a Roku that restarted.** The steps then end in `Failed to connect to Roku` and the console stops. Read `uptime` (in seconds) from `curl -s http://<ROKU_IP>:8060/query/device-info`: a small number means it restarted. Then run `npm run device:status`, which says whether the registry still needs `npm run rta:restore`.

### Run a soak through the guard

A soak judges a build against a Jellyfin server on this machine, so anything else loading that machine skews it. A transcode folder left full by a leak slowed a day of soaks, and nothing recorded it. `npm run syncplay:soak` reads the host before and after a soak and keeps the result beside the record.

```bash
npm run syncplay:soak -- run --label branch --out <dir>
npm run syncplay:soak -- pair --base origin/main --out <dir>
npm run syncplay:soak -- analyze <dir>/base <dir>/branch
```

- `run` needs `RTA_SERVER_URL`, `RTA_SERVER_USER` and `RTA_SERVER_PASS` for a server on this machine, and `RTA_TRANSCODE_DIR` set to that server's transcode folder (the plain RTA runner records a host reading too for a server on this machine, with the folder's file count when the variable is set). It runs the `mix` case, 300 steps and seed 1 unless `--rounds`, `--seed` or `--steps-file` say otherwise, and keeps the run log, the step record, the device console and `host.json` in `<dir>/<label>/`. `host.json` names the server by the id and the Jellyfin version its sign-in returned.
- These refuse a start, with exit code 3 and the reason in plain words:
  - A missing variable from the list above.
  - A server that is not on this machine.
  - A run folder (`<dir>/<label>`) that already holds files. The runner never deletes a run.
  - A `--out` inside the repository that git does not ignore, because [the device console](rta-tests.md#the-device-console-of-a-run) holds auth tokens. `.device-runs/` is ignored.
  - A server that does not answer or turns the sign-in down.
  - Leftover transcode files. The server's own `.jellyfin-transcode` marker is not counted, and the message gives the command to clear them.
  - Something already playing on the server.
- To soak another Roku than the one in `.env`, put its address in front: `ROKU_IP=<device> npm run syncplay:soak -- run …`. For the low-end Stick, add `--steps-file <file>`, a file that holds one comma-separated list of steps with no key press in it: `member-` steps, `item-step`, `lost-ready` and the dwells.
- Compare a timing figure only with runs that have a `host.json`. A figure without one cannot say whether the server was clean when it was measured.
- `run` waits up to half a minute for a stopped stream's files to go before it refuses. When the device lock is held by another run, it waits and reads the host again before each new try, because the run that held the lock may have left files behind.
- A finished run is labeled, never refused or thrown away: `leftover-transcode` (files still in the transcode folder half a minute after the run), `server-task` (a scheduled task ran in or touched the window), `clock-unsynchronized`, `cpu-hog` (a process other than the server or its encoder using most of a core; `node-MainThread` is another Node program, such as a test suite, never the soak), `load` (the 1-minute load average at or above the core count) and `unread` (a reading that could not be taken, such as the process list, so `marks: none` means every reading was taken and was clean). `analyze` prints the marks at the end of each row. These marks only label a run until one shows measured harm.
- `pair` runs `--base` first on a detached checkout and then the branch you started on, so a branch is compared with `main` on the same night. It refuses a dirty tree, a detached `HEAD`, a `base` or `branch` folder that already holds files and an `--out` the run would refuse, all before it switches, and it always switches back to the branch. The branch run is skipped only when the base run was refused, interrupted or left no record: a base run with a frozen step is still a result. A base cut before the runner existed writes its record to the default place, and the runner then takes the newest record for that seed since the run began. Run no other soak of that seed in the same checkout meanwhile, even on another Roku, or it can take the wrong record.

## Record the server's answers again

`syncPlaySimServer.spec.bs` checks the simulator's server against files recorded from a real one. To record them again:

```bash
JELLYROCK_RTA_ENV=<your test server's env file> npm run syncplay:record-server
```

- It needs a test server on this machine with a movie longer than five minutes, and no Roku. `-- --only <name>` records one scenario.
- Record again after a Jellyfin release the app will support, and after a change to the simulator's server. A scenario is in `scripts/syncplay-record-server.js`, with whether the simulator is expected to match it. The first case of `syncplay-wait` fails when a recording is older than the server the run talks to, and names each such file. It skips on a release candidate or a master build, since the recordings follow releases.
- A scenario whose recording does not hold what it is for is not written, and the run fails naming it.
