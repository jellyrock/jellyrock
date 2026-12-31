# Architecture Decision Records

Numbered, dated, **immutable** records of architectural / hard-to-reverse /
cross-component decisions. ADRs are **superseded, not edited** — a later
decision that changes an earlier one is written as a new ADR that references
(and flips the status of) the one it supersedes. The old record stays as the
historical account of what was believed, and why, when it was made.

Sub-architectural decisions — narrow, single-component, or implementation-level
choices that still have a non-obvious *why* worth keeping — live as lightweight
notes in [`../decisions.md`](../decisions.md), not here.

| ADR | Title | Status | Date |
|---|---|---|---|
| 0001 | Withdrawn | Withdrawn | 2026-05-06 |
| 0002 | Withdrawn | Withdrawn | 2026-05-06 |
| [0003](0003-icons-material-rounded-house-style.md) | Icon house style — Material Symbols Rounded, weight 500, `24px` | Accepted | 2026-05-09 |
| [0004](0004-icons-outlined-by-default.md) | Icons default to outlined (fill 0), with documented fill-1 exceptions | Accepted | 2026-05-09 |
| [0005](0005-jrplaceholder-themed-composition.md) | Placeholder cards as runtime themed SceneGraph composition | Accepted | 2026-05-09 |
| [0006](0006-per-issue-crash-enrichment.md) | Crash workflow split — per-issue enrichment, not bulk | Superseded by [0024](0024-crash-report-enrich-before-file.md) | 2026-05-20 |
| [0007](0007-server-upgrade-anchor-strategy.md) | Server-upgrade join diffs committed spec fingerprints, never a live fetch | Accepted | 2026-05-29 |
| [0008](0008-server-upgrade-issue-filing.md) | Server-upgrade issue filing — version-independent dedup, script-owned template, all human-gated | Accepted | 2026-05-29 |
| [0009](0009-server-upgrade-proactive-ci.md) | Server-upgrade proactive-CI tracker — one announce-only digest issue | Accepted | 2026-05-30 |
| [0010](0010-server-upgrade-phase5-maturation.md) | Server-upgrade Phase 5 — coverage-symmetry check and graduation semantics | Accepted | 2026-05-30 |
| [0011](0011-server-upgrade-phase6.md) | Server-upgrade Phase 6 — per-version release-triage digest and endpoint-availability registry | Accepted | 2026-05-30 |
| [0012](0012-promise-native-interface-fetchres-exception.md) | Promise-native async interface over the existing task pool (Option A), retaining blocking `fetchRes` | Accepted | 2026-06-05 |
| [0013](0013-auto-abandon-promises-bsc-plugin.md) | Auto-abandon promises via a build-time BSC plugin | Accepted | 2026-06-05 |
| [0014](0014-non-pool-http-stays-task-blocking.md) | Non-pool HTTP consumers stay blocking Tasks; no generic `roUrlTransfer`-to-promise wrapper | Accepted | 2026-06-06 |
| [0015](0015-server-upgrade-anchor-vs-resolved-decoupling.md) | Decouple the server-upgrade diff anchor from the review cursor | Accepted | 2026-06-07 |
| [0016](0016-global-signin-language.md) | Separate device-wide sign-in language setting, pre-login only | Accepted | 2026-06-07 |
| [0017](0017-rta-functional-tests-vitest.md) | RTA functional tests in Node/Vitest, not Rooibos | Accepted | 2026-06-08 |
| [0018](0018-deep-link-cast-contract.md) | Deep-link / cast contract + validate-before-navigate resolution | Accepted | 2026-06-20 |
| [0019](0019-jrscreen-lifecycle-bridge.md) | Keep the `JRScreen` lifecycle bridge, not raw `sgRouter` View overrides | Accepted | 2026-06-23 |
| [0020](0020-router-settle-primitive.md) | Replace an active player off `navigateTo`'s promise, not a `routerState` settle observer | Accepted | 2026-06-23 |
| [0021](0021-remote-control-ws-receiver.md) | Native "Cast to JellyRock" — `ws://` remote-control receiver (Option-B threading) | Accepted | 2026-07-09 |
| [0022](0022-remote-control-https-longpoll.md) | HTTPS "Cast to JellyRock" — companion-plugin HTTP long-poll transport | Accepted | 2026-07-13 |
| [0023](0023-cold-launch-cast-producer.md) | Cold-launch cast producer — phantom session, device-validation gate, `net9`/10.11 floor | Accepted | 2026-07-17 |
| [0024](0024-crash-report-enrich-before-file.md) | Crash workflow — enrich before file, disposition routing to epics (supersedes 0006) | Accepted | 2026-07-22 |
| [0025](0025-gradient-rendering-ramp-posters.md) | Gradients render as stretched tinted ramp posters, not Rectangle stacks | Accepted | 2026-08-08 |
| [0026](0026-no-worker-pool-for-task-ui-handoff.md) | No worker-pool tier for Task→UI handoffs; the render thread is the shared bottleneck | Accepted | 2026-08-09 |
| [0027](0027-screen-readiness-ledger.md) | A screen declares its pending fills; paint and settle fall out of the ledger | Accepted | 2026-08-13 |
| [0028](0028-mount-identity-component-and-variant.md) | A mount's identity is component AND variant; one selection rule serves every reader (partially supersedes 0027) | Accepted | 2026-08-14 |
| [0029](0029-destroy-routed-screens-on-pop.md) | Routed screens suspend while covered and are destroyed on pop; never `keepAlive` | Accepted | 2026-08-14 |
| [0030](0030-non-odc-arm-identity-by-enclosure.md) | A measurement arm with no ODC asserts its identity by enclosure, and records that it did | Accepted (unimplemented) | 2026-08-16 |
| [0031](0031-task-thread-ceiling.md) | A production Task-thread ceiling that refuses, backed by a pre-ship peak gate | Accepted | 2026-08-23 |
| [0032](0032-teardown-key-guard-injected.md) | Key events after teardown are guarded by transpile-time injection, not per-screen discipline | Accepted | 2026-09-02 |
| [0033](0033-contextual-doc-freshness.md) | Doc-freshness pressure is contextual; there is no calendar backlog of stale docs (partially superseded by 0072) | Accepted | 2026-09-04 |
| [0034](0034-component-observers-init-to-ondestroy.md) | A component's own observers live from `init()` to `onDestroy()`; handlers gate, observers never toggle | Accepted | 2026-09-13 |
| [0035](0035-server-plugin-capabilities.md) | Features that need a server plugin are gated by a per-sign-in capability check; each capability chooses its own failure policy | Accepted | 2026-09-14 |
| [0036](0036-api-pool-width-by-device-class.md) | The API pool width is chosen per device class — 4 on low-memory devices, 6 elsewhere | Accepted | 2026-09-16 |
| [0037](0037-task-run-replacement.md) | A Task run that can restart gets a new node, and its handler ignores events from nodes it replaced | Accepted | 2026-09-18 |
| [0038](0038-queue-arrival-starts-fresh.md) | An item the queue arrives at starts fresh, and the queue owns that rule | Accepted | 2026-09-19 |
| [0039](0039-list-endpoint-shape-in-pool.md) | A bare-array endpoint's body is held to its shape in the pool, declared by its request | Accepted | 2026-09-22 |
| [0040](0040-pool-skips-abandoned-reads.md) | The API pool skips a queued read whose caller has stopped waiting | Accepted | 2026-09-22 |
| [0041](0041-task-launch-queue.md) | A Task launch past the thread watermark waits in a queue instead of being refused | Accepted | 2026-09-23 |
| [0042](0042-pr-title-type-places-changelog.md) | A PR title's type decides where the change lands in the changelog | Accepted | 2026-09-24 |
| [0043](0043-pool-stops-long-reads-of-gone-callers.md) | The API pool stops a long read whose caller has gone (partially supersedes 0040) | Accepted | 2026-09-25 |
| [0044](0044-spinner-by-kind-of-wait.md) | A loading spinner is started by the kind of wait it covers (partially superseded by 0046, 0053) | Accepted | 2026-09-25 |
| [0045](0045-live-stream-open-handed-off-by-stage.md) | A live stream's open is handed off by stage, and waits as long as the server can | Accepted | 2026-09-26 |
| [0046](0046-playback-start-wait-is-a-promise.md) | A playback start's wait is a Promise per start (partially supersedes 0044) | Accepted | 2026-09-27 |
| [0047](0047-dead-code-gate.md) | Dead code is a build error, judged the way SceneGraph resolves names | Accepted | 2026-09-28 |
| [0048](0048-translation-seeding-and-weblate-merge.md) | Missing translations are seeded from other Jellyfin clients, and release prep merges Weblate instead of overwriting | Accepted | 2026-10-04 |
| [0049](0049-house-voice-ratchet.md) | Every doc is held to one house voice by a per-file ratchet | Accepted | 2026-10-07 |
| [0050](0050-same-frame-screen-swap.md) | Screens change in one render pass: every route suspends with "show" and JellyRock drives the swap | Accepted | 2026-10-08 |
| [0051](0051-retire-signals-backlog.md) | Upstream watches are CI issues, and the server-upgrade anchor is the newest committed fingerprint | Accepted | 2026-10-20 |
| [0052](0052-flac-seek-server-stream.md) | A seek in a direct-played FLAC loads a FLAC stream the server starts at the target | Accepted | 2026-10-21 |
| [0053](0053-back-cancels-every-wait.md) | Back cancels every wait; only a local commit ignores it (partially supersedes 0044) | Accepted | 2026-10-22 |
| [0054](0054-owned-code-gets-every-check.md) | Code kept in the repo gets every check; only package-managed code is exempt | Accepted | 2026-11-05 |
| [0055](0055-dialog-ends-with-its-screen.md) | A dialog ends with the screen that opened it, and screen hooks run only through `JRScreen` | Accepted | 2026-11-08 |
| [0056](0056-library-tab-ids-and-layout.md) | Library tabs have JellyRock's own ids, and layout is a setting of its own (partially superseded by 0058 and 0061) | Accepted | 2026-11-05 |
| [0057](0057-page-settings-declared-by-screen.md) | Page settings are declared by a screen and presented by the scene (partially superseded by 0062 and 0064) | Accepted | 2026-11-12 |
| [0058](0058-library-layout-saved-per-view.md) | A library's layout is saved per view (partially supersedes 0056; partially superseded by 0061) | Accepted | 2026-11-12 |
| [0059](0059-roku-audio-track-ids-from-mkv-header.md) | A Roku audio track id comes from the MKV header, read alongside `PlaybackInfo` | Accepted | 2026-11-13 |
| [0060](0060-ok-commits-back-leaves.md) | In a dialog, OK is the commit and Back only leaves | Accepted | 2026-11-14 |
| [0061](0061-library-grid-count-per-row.md) | A library grid's size is a count per row, and every cell is derived (partially supersedes 0056 and 0058) | Accepted | 2026-11-16 |
| [0062](0062-app-setting-offered-on-a-page.md) | An app-wide setting may also be a page entry where a pick visibly changes the page (partially supersedes 0057) | Accepted | 2026-11-16 |
| [0063](0063-syncplay-compares-two-models.md) | SyncPlay keeps a Roku in step by comparing two models and taking one action at a time | Accepted | 2026-11-21 |
| [0064](0064-page-menu-flat-at-any-count.md) | The page menu stays one flat list at any count of entries (partially supersedes 0057) | Accepted | 2026-11-21 |
| [0065](0065-library-tab-in-a-link.md) | A library's tab is screen state that a link or a reload can name (extends 0018 and 0056) | Accepted | 2026-11-27 |
| [0066](0066-screenshots-in-their-own-repo.md) | Screenshots live in their own repository | Accepted | 2026-12-02 |
| [0067](0067-flac-seek-refused-without-transcoding.md) | Without audio transcoding, a FLAC seek is refused (partially supersedes 0052) | Accepted | 2026-12-03 |
| [0068](0068-readiness-flag-and-per-screen-signal.md) | Screen readiness has its own build flag, and each screen publishes it (partially supersedes 0027) | Accepted | 2026-12-07 |
| [0069](0069-rta-verbs-and-screen-objects.md) | RTA specs drive the device through verbs and screen objects | Accepted | 2026-12-10 |
| [0070](0070-keys-during-a-screen-swap-end-at-the-scene.md) | Keys sent during a screen swap end at the scene, which drops and counts them | Accepted | 2026-12-13 |
| [0071](0071-rta-settings-applied-live.md) | RTA tests put settings the app reads on use in place live, and cold-start only for state it reads once | Accepted | 2026-12-15 |
| [0072](0072-journal-outside-the-repo.md) | The maintainer's journal lives outside the repo | Accepted | 2026-12-19 |
| [0073](0073-definition-of-done.md) | A change is done when its feature is tested, shown and documented | Accepted | 2026-12-22 |
| [0074](0074-pull-request-carries-its-pictures.md) | A pull request carries its pictures as a committed list (partially supersedes 0066) | Accepted | 2026-12-30 |
| [0075](0075-guessed-seek-server-stream.md) | A seek the Roku would guess at loads a stream the server starts at the target (partially supersedes 0052) | Accepted | 2026-12-31 |
