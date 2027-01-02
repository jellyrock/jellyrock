// scripts/lint/eslint-rules/rta-wait-justified.js: every RTA `waitFor` must fall in a
// justified category.
//
// WHY THIS EXISTS
// ---------------
// `roku-test-automation` ships an observer primitive (`onFieldChangeOnce`), and the
// harness polls instead. That is a deviation from the library's documented practice, so
// the project's bar is that every wait either follows that practice or carries a written
// justification for why it deviates. Four categories carry those justifications (see
// `docs/architecture/rta-harness.md`, section "Why every wait polls"); this rule makes it impossible
// for a wait to land in none of them without someone noticing.
//
// The failure it guards is specific and quiet: a poll can only miss a state that is a
// one-shot PULSE, entered and left inside one interval. Such a wait does not fail
// loudly, it fails RARELY, and the timeout blames whatever it was watching. That is the
// symptom #785 recorded as unattributable, which is why "it works" was ruled out as a
// justification in the first place.
//
// A condition built with `fieldIs()` or `fieldFrom()` (tests/rta/lib/verbs.js) is a wait, and is judged
// here where it is built, with the same keyPath and predicate positions as `waitFor`.
//
// WHAT IT CHECKS, AND WHAT IT CANNOT
// ----------------------------------
// Three categories prove themselves from the call's own syntax:
//
//   FN     first argument is a function keyPath (`...getChildCount()`, `subtype()`).
//          ODC observes a FIELD; a function call is not one, so the primitive cannot
//          apply at all.
//   ABS    the predicate tests `=== undefined` / `=== null`. The node is gone, and a
//          departed node has no field to observe.
//   ACT    an `action` option is present. The per-tick re-press IS the mechanism (see
//          `resendDroppedKeys` in `tests/rta/lib/steps.js`); an observer would sit and
//          watch for a key that never landed.
//
// The fourth cannot. "This field is not a pulse" is a claim about how the APP writes it,
// which no parser can see: it is established by reading the app source. So the rule
// ratchets on the FIELD rather than on the call site: a keyPath in
// `VERIFIED_SETTLE_KEYPATHS` has been checked and inherits that check for free, and a
// keyPath that has not trips the gate.
//
// That asymmetry is the point. Adding another `#osd.visible` wait costs nothing, because
// the expensive part was verifying `#osd.visible` once. Adding a wait on a field nobody
// has checked is exactly when the verification is owed, and that is when this fires.
//
// A wait whose keyPath is a runtime value cannot be classified here at all; its
// justification belongs in the JSDoc of the helper that owns it, and the call site
// disables this rule with a reason: the same escape hatch `no-restricted-syntax` uses
// for a named fail-fast in these files.

import { calleeName, walkAst } from './_shared.js';

/**
 * KeyPaths whose target states have been read in the app source and found to be
 * non-transient at the poll intervals these waits use. Each is either TERMINAL (held
 * until the next user action) or RECURRENT (re-entered if a tick misses it). Neither can
 * be missed by a poll; only a one-shot pulse can.
 *
 * Verified 2026-09-05 against the app source, one entry per distinct keyPath. Two are
 * worth naming because they could plausibly have gone the other way and did not:
 *
 *   - `...#buttonBorder.blendColor` is assigned DIRECTLY on focus change
 *     (`components/ui/button/TextButton.bs`), with no interpolator, so the focus/idle colors
 *     are step values that hold, not frames of an animation a poll could sample between.
 *   - `#scrollContent.translation` is likewise a direct assignment
 *     (`components/OverviewDialog.bs`), and the predicate reads "has scrolled at all"
 *     (`t[1] < 0`), which stays true once true.
 *
 * `state` is the RECURRENT one: Roku's `Video.state` re-enters `playing` after a
 * mid-stream rebuffer, so it is not terminal, but a tick that misses it gets another.
 *
 * The one state in the suite that IS a pulse is `loadState === 'skeleton'`, and it is not
 * waited for bare: `genre-skeleton.spec.js` widens the window first through the
 * `rtaSkeletonHoldMs` hook (`components/ItemGrid/LoadItemsTask2.bs`, compiled in only
 * under `ENABLE_RTA`). `loadState` is listed here because its other use waits for
 * `'loaded'`, which is terminal; the skeleton site is safe because of the hook, not
 * because the field never pulses.
 *
 * TO ADD AN ENTRY: read where the app writes the field, confirm the target state is
 * terminal or recurrent rather than a pulse, and say which in a comment if it is not
 * obvious. Do not add a keyPath you have not read the app source for: an unverified
 * entry is worse than a failing lint, because it looks like it was checked.
 */
const VERIFIED_SETTLE_KEYPATHS = new Set([
  // sgRouter's `sgrouter_dispatchRouterState()` holds NavigationEnd until the next navigation.
  '__router.routerState.type',
  '#buttons.buttonFocused',
  // `SetServerScreen.errorMessage`: `showConnectFailure()` and `onScreenShown()` write it, and it
  // holds until the user edits the address (`clearErrorMessage`). Terminal, not a pulse. Read
  // against the app source 2026-12-19.
  'errorMessage',
  // `user.Login` sets it last, once the session is set up, and it holds until `user.Logout`.
  // Terminal, not a pulse. Read against the app source 2027-01-01.
  'user.isLoaded',
  // The address in `SetServerScreen`'s box: the keyboard or a picked server writes it, and it
  // holds until the next. Terminal, not a pulse. Read against the app source 2027-01-01.
  'serverUrl',
  // `showKeyboardDialog` writes it before it opens the dialog, which stays until a button or Back.
  // Terminal, not a pulse. Read against the app source 2027-01-01.
  'dialog.dialogId',
  // `UserSelect.loadSplashscreen` writes the server's answer, and it holds until the next picker
  // opens. Terminal, not a pulse. Read against the app source 2027-01-01.
  'server.isSplashscreenEnabled',
  // `UserSelect` shows it once its list is empty and never hides it. Terminal, not a pulse. Read
  // against the app source 2027-01-01.
  '#emptyMessage.visible',
  // `JRDropdown.openMenu` shows it, and it holds until a key closes the menu. Terminal, not a
  // pulse. Read against the app source 2027-01-01.
  '#overhang.#userDropdown.#menuContainer.visible',
  // `OptionsSlider.onVisibleChanged` slides the panel to x 0, where it stays until the panel
  // closes. Terminal, not a pulse. Read against the app source 2027-01-01.
  '#optionsPanelOverlay.#sliderGroup.translation',
  // `ApiQueueTask.answerSnapshot` writes the answer to an ask once and nothing else writes it
  // until the next ask, which the pipeline makes once per run and the harness only on a failure.
  // Terminal, not a pulse. Read against the app source 2026-12-19.
  'apiQueue.queueSnapshot',
  // The screen readiness ledger's record (`publish()` in `source/utils/screenReadiness.bs`).
  // `settled` is terminal for a load and a new load takes a higher `load`, so a poll cannot
  // miss it: not a pulse.
  'rtaReady',
  // `ItemDetails` writes it each time it draws the item (the tagline, or "" when Hide
  // Taglines is on or the item has none), and it holds until the next draw. Terminal, not a
  // pulse. Read against the app source 2026-11-23.
  '#itemDescription.tagline',
  // `LibraryHeaderStrip.onContentChanged` sets it from what `BaseGridView.updateStrip` hands
  // over on a focus move or a load, and it holds until the next one. Terminal, not a pulse.
  // Read against the app source 2026-11-15.
  '#headerStrip.#title.text',
  // The same write as the title's: `onContentChanged` sets it from `updateStrip`, which says
  // what narrows the tab at a letter press, a voice search and a load. It holds until the next
  // one. Terminal. Read against the app source 2026-11-16.
  '#headerStrip.#narrowedBy.text',
  // The same write again: `onContentChanged` sets the count from the place and total that
  // `updateStrip` hands over on a focus move or a load, "" while the setting is off. It holds
  // until the next one. Terminal. Read against the app source 2026-11-25.
  '#headerStrip.#count.text',
  // `LibraryHeaderStrip.applyChip` sets it from what `BaseGridView.updateStripChips` hands over
  // at a load or a voice search, and nothing else writes it. Terminal. Read against the app
  // source 2026-11-16.
  '#headerStrip.#filterChip.visible',
  // Not an app field: the title of the picker's content node, which `serverPicker.markContent()`
  // sets as a marker over ODC. `SetServerScreen.onScanForServersComplete` replaces the content
  // with a fresh node whose title is empty, and nothing writes the old node again, so "the
  // marker is gone" is terminal. Read against the app source 2026-10-22.
  '#serverPicker.content.title',
  // `ItemDetails.bs` assigns `m.extrasGrid.type = item.type` on content load and on an
  // explicit extras refresh, and never clears it: terminal for the life of that
  // content, so a poll cannot miss it. Read against the app source 2026-09-06, both
  // assignment sites. It is not set when `item.type = "Person"` (both sites branch
  // to `loadPersonVideos` instead); the only gate using it is
  // `openFirstGridTileDetail`, whose three callers open Series / MusicAlbum |
  // MusicArtist / Playlist, so that branch is unreachable from it.
  '#extrasGrid.type',
  // `ExtrasRowList.loadParts` sets it to the item's id when `ItemDetails` loads the rows, and
  // nothing clears it: terminal for that content. Read against the app source 2026-12-24.
  '#extrasGrid.parentId',
  // Not an app field: the server's list of recordings in progress. A recording stays listed until
  // the spec deletes its timer. Terminal, not a pulse. Read against Jellyfin 12.4 2026-12-25.
  'LiveTv.Recordings',
  // Not an app field: the server's running time of a finished recording, which it keeps once it
  // has read the file. Terminal, not a pulse. Read against Jellyfin 12.4 2026-12-25.
  'Items.RunTimeTicks',
  // Not an app field: `scripts/capture-screenshots.js` injects this Poster over ODC and
  // waits for its image to decode. Roku's docs (dev-doc v2.0,
  // REFERENCES/scenegraph/renderable-nodes/poster.md) define `loadStatus` as READ_ONLY
  // over `none -> loading -> ready | failed`, and `ready` holds until the `uri` changes.
  // Worth stating plainly: this is the one field in the inventory whose documentation
  // explicitly suggests an OBSERVER ("set an observer so that when the field value
  // changes to ready, an action can be triggered"). The poll is justified not because an
  // observer could not work, but because `ready` is terminal, so the two are equivalent
  // here, and the call site treats the whole wait as best-effort (`.catch(() => {})`),
  // since a backdrop that never decodes should not fail a screenshot run.
  '#rtaBackdrop.loadStatus',
  '#extrasGrid.rowItemFocused',
  '#imageFader.uri',
  // `BackdropFader` forwards the uri to its `#background` Poster, whose `loadStatus` is READ_ONLY
  // `none -> loading -> ready | failed` and holds `ready` until the uri changes. Read against the
  // app source 2026-10-29 (BackdropFader.changeImage).
  '#imageFader.#background.loadStatus',
  // `BackdropFader.onBackgroundLoaded` starts `fadeinAnimation`, a linear 0.5 s interpolator that
  // ends at 1.0 on `background.opacity`; nothing lowers it until the uri changes (the fade-out
  // animations act on `oldBackground` and `shade`). Terminal at 1, not a pulse. Read against the
  // app source 2026-10-29.
  '#imageFader.#background.opacity',
  // `ItemDetails.openSubtitlePanel` sets it true before raising `isOpen`, and
  // `SubtitlePanel.openPanel` sets it true again on open; the only write back to false
  // is `SubtitlePanel.onPanelAnimeStateChanged`, at the end of the close slide. So
  // `true` holds for as long as the panel is open: terminal until the user backs out,
  // not a pulse. Read against the app source 2026-09-10, all three write sites.
  '#subtitlePanel.visible',
  // `panelAnime`'s slide writes it, and `SubtitlePanel.openPanel` starts that toward
  // `PANEL_OPEN_Y`. The slide ends there and only `closePanel` starts another, so the open
  // position holds until the user backs out: terminal, not a pulse. Read against the app
  // source 2026-12-22.
  '#panelSurface.translation',
  // `pplAnime`'s slide writes it, and `ItemDetails.onKeyEvent` starts that toward `PANEL_OPEN_Y`
  // on Down from the buttons. The slide ends there and only Up from the first row starts another,
  // so the open position holds: terminal, not a pulse. Read against the app source 2026-12-27.
  '#extrasGrp.translation',
  // `SubtitlePanel.renderResults` sets it true when a search found results, and only
  // `clearResults` (the next search, or a reopen) or a render of no results sets it false.
  // Terminal until the user acts. Read against the app source 2026-12-22.
  '#subtitlePanel.#resultsList.visible',
  // `SubtitlePanel.renderResults` builds each row with it, and only the next search replaces the
  // rows. Terminal until the user acts. Read against the app source 2026-12-22.
  '#subtitlePanel.#resultsList.content.0.threeLetterIsoLanguageName',
  // True only while a search runs (`showResultsSpinner` to `hideResultsSpinner`), so a fast
  // answer could end it between two polls. `subtitle-panel.spec.js` waits on it only behind a
  // `slow` rule that holds the answer for seconds. Read against the app source 2026-12-22.
  '#resultsSpinner.visible',
  // `SubtitlePanel.togglePerfectMatch` is its only writer, once per press of OK on the button.
  // Terminal until the next press. Read against the app source 2026-12-22.
  '#perfectMatchButton.isButtonSelected',
  // `SubtitlePanel.setSelectedLanguage` writes it when the user's preference resolves and on a
  // pick from the language list. Terminal until the next pick. Read against the app source
  // 2026-12-22.
  '#languageButton.text',
  // The panel's two "On this item" lists. A `MarkupList` moves `itemFocused` on each Up or Down
  // it handles and holds it until the next. Terminal. Read against the app source 2026-12-22.
  '#downloadedList.itemFocused',
  '#embeddedList.itemFocused',
  // `ItemDetails.updateFavoriteButton` sets it from the item on content load, and
  // `ItemDetails.toggleFavorite` writes it once, after the server's answer (or reverts it on a
  // failure). Nothing else writes it, so each state holds until the next press: terminal, not a
  // pulse. Because the write follows the response, `false` after an unfavorite also means the
  // server has applied it. Read against the app source 2026-11-12.
  '#favoriteButton.isButtonSelected',
  // `ItemDetails.manageResumeButton` creates the Resume button with `isLoading` false, or sets it
  // false once the resume position is known (a per-version server can hold it true while that
  // loads), and only a user-data refresh (`onRefreshItemDetailsData`) sets it true again, then
  // back. Terminal for the screen, not a pulse. Read against the app source 2026-12-01.
  '#resumeButton.isLoading',
  // `ItemDetails.onLogoLoadStatusChanged` shows the picture once its image has loaded and is sized.
  // Only a failed load or an item with no picture hides it again. Terminal, not a pulse. Read
  // against the app source 2027-01-01.
  '#itemLogo.visible',
  // `ItemDetails.setupButtons` appends the Delete button when the item may be deleted. Only its
  // next run removes it, and adds it again in the same call, so it holds: terminal, not a pulse.
  // Read against the app source 2026-12-24.
  '#deleteButton.id',
  // `ItemDetails.onTrailerAvailableChanged` adds the Play Trailer button once the server lists a
  // trailer, and `setupButtons` puts it back on a refresh. Only an answer with no trailer removes
  // it, so it holds: terminal, not a pulse. Read against the app source 2026-12-27.
  '#trailerButton.id',
  // `JRTabBar.onTabReady` sets it true once every tab has sized, and only a tabs change that
  // rebuilds the tabs sets it false again: terminal for a given set of tabs. Read against the
  // app source 2026-11-12. `tab-strip.spec.js` waits on it after setting the tabs.
  '#overhang.#tabBar.isReady',
  // The Animation that slides a scrolling tab strip. `JRTabBar.applyWindow` starts it in the
  // same handler that moves focus, and `stopped` then holds until the next key: terminal.
  // It also reads `stopped` before any slide, so `tab-strip.spec.js` waits on it only after
  // it has seen the focus change that would have started one. Read against the app source
  // 2026-11-12.
  '#overhang.#scrollAnimation.state',
  // `JROverhangIconBar` writes the cluster icon's `isActive` when it builds the entry and in
  // `updateEntry`, both from `JRScene.applySyncPlayIcon` on each inGroup change and screen
  // change: terminal, held until the membership changes again. `syncplay-menu.spec.js` waits
  // on it for a join and a leave.
  '#overhang.#cluster.#syncplayIcon.isActive',
  // The same bar writes the icon's `hasBadge` when it builds the entry and in `updateEntry`,
  // both from `JRScene.renderSyncPlayIcon` after a group-list read, a membership change or a
  // screen change: terminal, held until the next read finds a different answer.
  // `syncplay-menu.spec.js` waits on it around a join, a leave and an emptied list.
  '#overhang.#cluster.#syncplayIcon.hasBadge',
  // The same bar writes the icon's `isDisabled` when it builds the entry and in `updateEntry`,
  // both from `JRScene.renderSyncPlayIcon` once the server node's `remoteChannelStatus` is known
  // (`RemoteControlTask` writes it once per run, after the plugin probe): terminal, held until
  // the status changes, which only a server switch does. `syncplay-menu.spec.js` waits on it on
  // a server with no push channel.
  '#overhang.#cluster.#syncplayIcon.isDisabled',
  // `showAlertDialog` sets the dialog's `message` before `presentOverlayDialog` mounts it, and
  // nothing rewrites it: terminal for as long as the dialog is open, not a pulse.
  // `syncplay-menu.spec.js` waits on it for the plugin-needed alert.
  '#jrDialog.message',
  // `presentOverlayDialog` writes the dialog's `dialogId` once before it mounts it, and nothing
  // rewrites it: terminal for as long as the dialog is open, not a pulse. `syncplay-menu.spec.js`
  // marks one dialog's id through ODC and waits for the next dialog's own.
  '#jrDialog.dialogId',
  // `SyncPlayManager.publish` writes `sync.playingItemId` from the membership state, which only
  // a PlayQueue frame (`syncPlayState.applyGroupUpdate`) or leaving the group changes: held until
  // the group's queue moves again. `syncplay-menu.spec.js` waits on it for a cast's answer.
  'syncPlayManager.sync.playingItemId',
  // `SyncPlayManager.publish` writes `groupState` from the group's StateUpdate frames (Idle,
  // Waiting, Paused, Playing). Waiting can pass inside a tick, so no wait targets it; Paused
  // and Playing are held until the next request to the group. `syncplay-controls.spec.js`
  // waits on them after the Roku's own Play key.
  'syncPlayManager.groupState',
  // `SyncPlayManager.onCommand` sets the last group command and publishes it; each later
  // command is newer, so its `emittedAtMs` never returns to an earlier value within a membership.
  // `syncplay-controls.spec.js` waits for it to differ from a value read before a key press.
  'syncPlayManager.sync.lastCommand.emittedAtMs',
  // The whole command, read in one piece so its name, `emittedAtMs` and position belong to one
  // command. `SyncPlayManager.onCommand` replaces it on each command, so a Seek is
  // overwritten by the Unpause that follows it (the Seek is not terminal): the one wait on it
  // (`syncplay-controls.spec.js`'s Replay case) accepts the Seek or that Unpause, both
  // carrying the replay's position. Read against the app source 2026-11-14 (onCommand, its
  // halted branch, the join and leave resets).
  'syncPlayManager.sync.lastCommand',
  // `SyncPlayManager.dropsFrameQuietly()` and `withoutGapDroppedFrames()` (RTA builds) set it to ''
  // once the command is lost, and only a spec writes it again. Terminal. Read against the app
  // source 2026-12-30.
  'rtaSyncPlayDropCommand',
  // `LoadVideoContentTask` (RTA builds) counts it down once for each load it spoils, and only a
  // spec writes it again. Terminal at 0. Read against the app source 2026-12-30.
  'rtaFailVideoLoads',
  // `SyncPlayManager.onCommand` sets the last group command and publishes it; it holds until
  // the group's next command, and in the `beforeAll` of `syncplay-controls.spec.js` nothing sends
  // one between the Unpause and the first case.
  'syncPlayManager.sync.lastCommand.command',
  // `SyncPlayManager.applyQueue` counts each load it performs and `publish` writes the count; it
  // only grows, so "above the count read before" cannot revert. `syncplay-controls.spec.js` waits
  // on it for the first restart's load.
  'syncPlayManager.sync.loadCount',
  // `SyncPlayManager.converge` counts each correction of this member's own once it has ended, and
  // `publish` writes the count; it only grows, so "above the count read before" cannot revert.
  // `syncplay-controls.spec.js` waits on it after each time offset pick.
  'syncPlayManager.sync.correctionsDone',
  // `SyncPlayManager.carryOut` counts each time offset pick the comparison found the member
  // already in step (the `settled` action, once per pick since `applied` clears `pickPending`),
  // and `publish` writes the count; it only grows, so "above the count read before" cannot
  // revert. `syncplay-controls.spec.js` waits on it, beside `correctionsDone`, after each pick.
  'syncPlayManager.sync.picksSettled',
  // `SyncPlayManager.publish` writes whether a correction is under way (`correctionInFlight`: the
  // player model holds a seek or a pause owned by a hold). The waited-for `false` is
  // terminal: it holds until the next drift arms a correction, which the step's own seek is what
  // would cause, so a tick cannot miss it. `syncplay-reload.spec.js` waits on it before that seek.
  'syncPlayManager.sync.correctionInFlight',
  // `SyncPlayManager.sendRequest` counts each Ready this member sends, and `publish` writes the count; it
  // only grows, so "above the count read before" cannot revert. `syncplay-reload.spec.js` waits on it
  // for a reload's Ready, which a group command answering the reload's Buffering can come before.
  'syncPlayManager.sync.readiesSent',
  // `SyncPlayManager.converge` counts each seek still buffering when its landing budget ran out, and
  // `publish` writes the count; it only grows, so "above the count read before" cannot revert.
  // `syncplay-correction.spec.js` waits on it for the seek it gave a short budget.
  'syncPlayManager.sync.slowSeeks',
  // The same record's emission time (ODC lowercases the key): it only grows, since each command
  // that replaces `lastCommand` was emitted later (`syncPlayState.acceptsCommand` drops a command
  // from before the playing item changed), so "newer than the one read before" cannot revert.
  // `syncplay-controls.spec.js` waits on it after two restarts of the item.
  'syncPlayManager.sync.lastCommand.emittedatms',
  // `SyncPlayManager.publish` writes the group playlist's length from each PlayQueue frame:
  // held until the group's queue changes again. `syncplay-controls.spec.js` waits on it after the
  // REST member queues an item.
  'syncPlayManager.sync.playlistCount',
  // `SyncPlayManager.publish` writes the group's repeat mode from each PlayQueue frame
  // (`syncPlayState.applyGroupUpdate`), and nothing else writes it: held until the group's next
  // mode change or a leave. `syncplay-controls.spec.js` waits on it after a SetRepeatMode.
  'syncPlayManager.sync.repeatMode',
  // The group's shuffle mode, written the same way as its repeat mode (`syncPlayState.applyGroupUpdate`
  // from each PlayQueue frame, then `SyncPlayManager.publish`), and nothing else writes it: held until
  // the group's next mode change or a leave. `syncplay-controls.spec.js` waits on it after a Shuffle pick.
  'syncPlayManager.sync.shuffleMode',
  // `SyncPlayManager.publish` writes `inGroup` from the membership state, which only a GroupJoined
  // or a GroupLeft/NotInGroup frame moves: false holds until the next join. `syncplay-controls.spec.js`
  // waits on it after Leave Group in the gear.
  'syncPlayManager.inGroup',
  // `SyncPlayManager.publish` writes `following` from the membership state, which only a follow
  // (`followAgain`, a join) or a halt (`haltFollowing`, a leave) moves: false holds until the next
  // follow. `syncplay-menu.spec.js` waits on it after Back during a catch-up's load.
  'syncPlayManager.following',
  // `SyncPlayManager.publish` writes `groupId` from the membership state, which only a GroupJoined
  // or a GroupLeft/NotInGroup frame moves: a group's id holds until this member leaves it.
  // `syncplay-menu.spec.js` waits on it to know a join of one group arrived, where the icon and
  // the group's name can still be an earlier group's.
  'syncPlayManager.groupId',
  // `SyncPlayManager.publishedDriftMs` gives the drift from the group, published after every event
  // in RTA builds (`#if ENABLE_RTA` in `converge`); it is unknown unless the node plays with a
  // measured position and the group plays. Past its thresholds the manager corrects it, and it then holds inside them,
  // so "inside the thresholds" is recurrent, not a pulse. `syncplay-controls.spec.js` and
  // `syncplay-correction.spec.js` wait on it.
  'syncPlayManager.sync.playbackDiffMs',
  // `SyncPlayManager.publish` writes what the player is doing (`trackerPhase`, from the player
  // model's activity). The waited-for `ready` covers playing and paused alike, so it holds until
  // the next load, seek or stall. `syncplay-correction.spec.js` and `syncplay-reload.spec.js`
  // wait on it.
  'syncPlayManager.sync.trackerPhase',
  // `AppWaitHost.publish` rewrites the whole map on each wait's begin and end, and nothing else
  // writes it: an empty map holds until the next wait begins. `syncplay-menu.spec.js` waits on
  // it after a cast over the player, once the cast's answer has arrived.
  '#appWaitHost.openWaits',
  // `SubtitlePanel.setStatus` writes it. A search's reply sets the failed or the empty text
  // (`renderResults`), and the only write back to "" is `showResultsSpinner` when the next
  // search starts, which takes a Search press, a language pick or a reopen. Held until the
  // user acts: terminal, not a pulse. Read against the app source 2026-10-13, every
  // `setStatus` call site.
  '#statusLabel.text',
  // `JRScene.showToast` sets it and nothing ever clears it. Dismissal hides the toast but
  // leaves `message` holding the last text. Terminal, not a pulse. Read against the app
  // source 2026-09-25 (JRScene.showToast, Toast.onShouldShow).
  '#toast.message',
  // `Toast.sizeAndPosition` starts the fade-in once the box is laid out, and the opacity then
  // holds 1 until `dismissTimer` starts the fade-out seconds later, many polls away.
  // `Toast.onShouldShow` writes 0 first, so a toast before this one cannot satisfy it. Read
  // against the app source 2026-12-23, every opacity write.
  '#toastContainer.opacity',
  // `Toast.onFadeOutComplete` hides the toast, and it stays hidden until the next message. Read
  // against the app source 2026-12-30, every write of `visible`.
  '#toast.visible',
  // `SearchScreen.showSearchOutcome` sets it true when every read of a submitted search
  // failed, and `clearSearchOutcome` is the only write back to false, on the next query, a
  // retry or an emptied query. Both values hold until the viewer types or presses Try again:
  // terminal, not a pulse. Read against the app source 2026-10-14, both write sites.
  '#searchFailed.visible',
  // JRScene's overhang controller writes it: `registerOverhangData` on every view change and
  // `updateOverhangClock` when the active view's own field changes (both AND the user's
  // `uiDesignHideClock`). Nothing writes it between those, so it holds until the next view
  // change: terminal, not a pulse. Read against the app source 2026-10-19, both write sites.
  '#overhang.isClockVisible',
  // The status label's text: `JROverhang.onStatusChanged` copies the overhang's `status` into
  // it, and JRScene writes that only from the active view's `overhangStatus` (on every view
  // change, and when the view changes it). The search screen sets it on a submit, an emptied
  // query and the keyboard opening or closing; Settings on a menu change. Each value holds
  // until the viewer acts or the screen changes: terminal, not a pulse. Read against the app
  // source 2026-10-26, every write site.
  '#overhang.#status.text',
  // `JROverhang.onCurrentUserChanged` is the only writer: true when the scene, binding a
  // screen (`JRScene.applyOverhangUserDropdown`), hands it the signed-in user's name, false
  // when it hands an empty one. It holds for the screen's whole visit: terminal, not a
  // pulse. Read against the app source 2026-11-17, every write site.
  '#overhang.#userDropdown.visible',
  // `JRDropdown.sizeTriggerButton` is the only writer of the width, run when the trigger
  // renders or its name, avatar or maxWidth changes. The name changes only when the scene binds
  // a screen. maxWidth can change after that: `JROverhang.layout` sets it on every layout
  // input, and the SyncPlay icon arriving once the push channel's status is known
  // (`JRScene.applySyncPlayIcon`), or the clock shown or hidden, narrows or widens it, so a
  // long name's width can step once after the screen opens. Each value holds until the next
  // such input: terminal, not a pulse, so a poll for the final value still sees it. The
  // trigger's text is set by `JROverhang.onCurrentUserChanged` alone, at the binding. Read
  // against the app source 2026-11-18, every write site.
  '#overhang.#userDropdown.triggerWidth',
  '#overhang.#userDropdown.triggerText',
  // `SearchScreen.init` sets the help text, `showHelpText` replaces it with "No results for …"
  // for an answered empty search (submitted, or live while the keyboard is open), and
  // `onQueryChanged` writes the help text back only when the viewer empties the query. Each
  // value holds until the viewer acts: terminal. Read against the app source 2026-10-19.
  '#SearchHelpText.text',
  // `loginRouter.onCredentialsSubmitted` is the only writer (`view.alert`, a rejected sign-in).
  // Nothing clears it, so it holds until the screen closes: terminal, not a pulse. Read against
  // the app source 2026-10-22, the one write site.
  '#alert.text',
  // LoginScene's save-credentials `CheckList`: the app only reads it (`onButtonSelected`) and
  // never writes it, so only the viewer's OK changes it, and it holds until the next OK:
  // terminal, not a pulse. Read against the app source 2026-10-22.
  '#onOff.checkedState',
  // Registry keys `serverPicker.savedServer` and `signIn.savedToken` read (a custom reader, not a node) to land Back after
  // a sign-in step wrote them: `server` (`server.UpdateURL`) and `authToken` (`user.Login`). The
  // step then sleeps in `rtaSignInHold` on the main thread, the only thread that writes them,
  // so each holds for the whole hold: the window is widened in the app, as `rtaSkeletonHoldMs`
  // does. Read against the app source 2026-10-22.
  'server',
  'authToken',
  // `SearchScreen`'s query: a key, a picked suggestion, Clear or a spoken search writes it, and it
  // holds until the next of those. Terminal, not a pulse. Read against the app source 2027-01-02.
  'query',
  // SearchScreen hides the help label while a full search runs (runFullSearch) and shows it
  // through showHelpText or onExpansionChanged; nothing else writes it, so it holds until the
  // next search or overlay move: terminal, not a pulse. Read against the app source 2026-10-19.
  '#SearchHelpText.visible',
  // The first result tile's `type`: `SearchRow.showSkeleton` writes the skeleton's
  // placeholder (`Loading`) when a search starts and `SearchRow.getData` replaces the content
  // with the results when it answers. Each holds until the next search: terminal, not a
  // pulse. Read against the app source 2026-10-19.
  '#searchSelect.content.0.0.type',
  // `BaseGridView.onLoadingMoreDue` sets it true and `updateLoadingMore` is the only write
  // back to false, when the page lands (or fails, or the view is hidden). `true` holds for as
  // long as the user waits at the last loaded row, and `false` until the next wait: neither
  // is a pulse. Read against the app source 2026-09-25, both write sites.
  '#loadingMore.isShown',
  // The scene's spinner text. Written by `startLoadingSpinner` / `stopLoadingSpinner`
  // (source/utils/misc.bs) and, for a library grid's slow first page, by
  // `BaseGridView.onSlowLoadDue` at its two stages. Each value holds until the next stage or
  // the end of the load, seconds apart, so none is a pulse. Read against the app source
  // 2026-09-25, all three write sites.
  'loadingText',
  // The scene's own wait flag. Written by `startLoadingSpinner` / `stopLoadingSpinner`
  // (source/utils/misc.bs), by `JRScene` around a deep-link resolve (`startDeepLinkResolve`,
  // `cancelDeepLinkResolve`, `onDeepLinkResolved`) and by `loginRouter`'s bootstrap. Each write
  // is the start or the end of a load, so `true` holds for the load's length (seconds) and
  // `false` until the next one: neither is a pulse. Read against the app source 2026-12-11,
  // every write site.
  'isLoading',
  // The scene's spinner and the stage text under it. Both are written only by
  // `JRScene.showLoadingStage`, when a wait starts or ends, the active view changes, or a stage
  // comes due (8 s, 30 s). Each value holds until the next of those, seconds apart, so
  // neither is a pulse. Read against the app source 2026-09-25, the one write site of each.
  '#spinner.visible',
  '#loadingStageText.text',
  // RTA-only count of slowed answers the API coordinator holds (ApiQueueTask.publishHeld),
  // written on each hold and each release. A count held for the whole length of a `slow`
  // rule's hold (seconds), and 0 until the next one: neither is a pulse. Read against the
  // app source 2026-09-25, all three write sites.
  'rtaHeldRequests',
  '#jrDialog.#okButton.#buttonBorder.blendColor',
  '#jrDialog.#scrollContent.translation',
  '#jrDialog.id',
  '#jrDialog.sections',
  // `VideoPlayerView.showNextEpisodeButton` sets it `showing`, and the instance in
  // `VideoPlayerView.xml` keeps `autoDismissSeconds` at 0, so `showing` holds until the
  // viewer dismisses it or the episode ends. Terminal, not a pulse. Read against the app
  // source 2026-10-02 (VideoNotification.show / hide / dismiss).
  '#nextEpisodeNotification.state',
  // The button that skips a marked part. `VideoPlayerView.checkMediaSegments` shows it once per
  // visit to a part, for 10 seconds or the whole part, and a wait on it asks four times a second.
  // Read against the app source 2026-12-30 (VideoNotification.show / hide / dismiss).
  '#segmentNotification.state',
  // The first row's title in the open list dialog. JRListDialog.onItemsChanged sets every row's
  // title when `items` is assigned, which each dialog does once before it is shown, and nothing
  // writes it again until the dialog closes; the next dialog's list replaces it. Terminal, not
  // a pulse. Read against the app source 2026-10-23.
  '#optionList.content.0.title',
  // A checklist row's tick. `JRListDialog.onItemsChanged` writes it when the list opens, and
  // `toggleRow()` flips it on OK on a row; it holds until the next OK on that row, so it is
  // terminal, not a pulse. Read against the app source 2026-12-11.
  '#optionList.content.0.isChecked',
  '#optionList.itemFocused',
  // Roku's MarkupGrid sets it as focus moves between cells. BaseGridView writes it only
  // through jumpToItem and animateToItem (jumpToFirstItem, on Replay), and it then holds
  // until the next key or the next content swap: terminal, not a pulse. The grid keeps its
  // last value while unfocused, so gate on focus inside `#itemGrid` first. Read against
  // the app source 2026-11-15.
  '#itemGrid.itemFocused',
  // `BaseGridView.configureBackdrop` sets it on each load to whether the view on show draws
  // the presentation panel, and only an empty or a failed load clears it after that: held
  // until the layout, the view or the content changes, so a poll cannot miss it. Read
  // against the app source 2026-11-12 (`configureBackdrop` and the two clears in the load
  // handlers).
  '#presentationInfo.visible',
  '#osd.visible',
  '#quickConnectCode.text',
  '#scrollContent.translation',
  '#scrollTrack.visible',
  // The OSD gear's tint. Only OSD.applyGearState writes it (on the OSD's setup and on
  // refreshFromQueue after a gear pick), so a value holds until the next pick: terminal.
  // Read 2026-11-02.
  '#showPlaybackSettings.isButtonSelected',
  // Roku's LabelList sets it as focus moves between rows. SearchSuggestionList writes it only
  // through jumpToItem (Up from Clear History, focusItem when the overlay reopens), and an
  // unfocused list applies that only when focus enters it; a content swap leaves it as it
  // was (measured on a Stick 4K 2026-10-18). It holds until the next key: terminal, not a
  // pulse. Read against the app source 2026-10-18.
  '#suggestions.#list.itemFocused',
  // `SearchSuggestionList.updateCounter` is its one writer, called when focus moves, when
  // the rows change and from resetToTop, so it holds until the next key or the next hints:
  // terminal, not a pulse. Read against the app source 2026-10-18.
  '#suggestions.#counter.text',
  // `SearchSuggestionList.renderItems` writes each row's description from the items the screen
  // sends (recent searches, then each query's hints) and nothing else writes it, so row 0's
  // holds until the next items write, which only a keystroke, a pick or a history change
  // makes. Terminal for a query that stands still. Read against the app source 2026-10-14.
  '#suggestions.#list.content.0.description',
  // Roku's DynamicKeyGrid sets it as focus moves between keys (its reference lists it as a
  // read-only field); the app only moves focus to a key through focusEdge's jumpToKey. It
  // holds until the next key: terminal, not a pulse. Read against the app source 2026-10-14.
  '#kbd.keyGrid.keyFocused',
  '#trickplayCarousel.isVisible',
  // `TrickplayCarousel`'s `updateSinglePoster()` sets it true once the thumbnail's tile is cached
  // and placed, and false only when the thumbnail is out of range or its tile is not cached; an
  // unchanged thumbnail returns early, so it holds until the next scrub: terminal, not a pulse.
  // Read against the app source 2026-12-20.
  '#trickplayCarousel.#posterCenter.visible',
  '#userRow',
  // `Settings.LoadMenu` writes the path label from the menu levels each time a menu loads (a
  // group opened, or Back to the parent) and nothing else writes it, so it holds until the next
  // load. Terminal. Read against the app source 2026-12-12.
  '#path.text',
  '#versionLabel.text',
  '#videoTitle.text',
  // Roku's `Video.state` on the global AudioPlayer engine (m.global.audioPlayer). Two targets:
  // `playing`, held while audio plays and entered again after a rebuffer, so a tick that
  // misses it gets another chance; and `paused`, held until the next `control` write.
  // Read 2026-10-21 against AudioPlayer.bs and AudioPlayerView.bs, which write only
  // `control`, `seek` and the engine's own `finished`; `paused` read 2026-10-29.
  'audioPlayer.state',
  // Roku's `Video.position` on the same engine. The app never writes it (only `seek`,
  // `control` and `content`), and while a stream plays it only climbs, so a `> p`
  // predicate stays true once true. A seek or a new stream moves it back, so a gate on it
  // must not seek while it waits. Read 2026-12-03 against AudioPlayer.bs and
  // AudioPlayerView.bs (audio-seek.spec.js, after a refused seek).
  'audioPlayer.position',
  // The music player's repeat mode. `loopClicked()` writes it on a press or a voice command and
  // leaving the player clears it, so it holds until the next one. Terminal. Read against
  // AudioPlayerView.bs 2026-12-31.
  'audioPlayer.loopMode',
  // The song's place in the list. `setTrackNumberDisplay()` writes it when the queue moves and when
  // shuffle changes, and it holds until the next one. Terminal. Read against AudioPlayerView.bs
  // 2026-12-31.
  '#numberofsongs.text',
  // The song's time on the music player. `audioPositionChanged()` writes it on each position tick
  // and a seek writes its target, so it only climbs between a seek and the next song. A wait on it
  // asks for a range many seconds wide, longer than any tick. Read against AudioPlayerView.bs
  // 2026-12-31.
  '#positionTimestamp.text',
  // Whether the photo viewer has drawn its photo. Roku's Poster sets `ready` once the picture is
  // in, and it holds until the address changes, which takes a slide or a key. Read 2026-12-31
  // against PhotoDetails.bs.
  '#photo.loadStatus',
  // The photo in the photo viewer. `showPhoto()` writes it when the viewer moves to a photo, which
  // then stays for a whole slide of the slideshow or until a key. Read against PhotoDetails.bs
  // 2026-12-31.
  '#photo.uri',
  // The photo viewer's message. Only Play writes it, and nothing clears it, so it holds until the
  // next Play. Terminal. Read against PhotoDetails.bs 2026-12-31.
  '#status.text',
  // The music player's shuffle button. `shuffleClicked()` writes it on a press or a voice command,
  // and it holds until the next one. Terminal. Read against AudioPlayerView.bs 2026-12-31.
  '#shuffle.isButtonSelected',
  // The black behind the music screensaver. `startScreenSaver()` shows it and only
  // `endScreenSaver()`, on a key, hides it, until the Roku has been idle again. Terminal. Read
  // against AudioPlayerView.bs 2026-12-31.
  '#screenSaverBackground.visible',
  // The logo the music screensaver draws for a song with no picture. `PosterOneFadeIn` ends at 1
  // and does not repeat, and only `endScreenSaver()` writes 0. Terminal once 1. Read against
  // AudioPlayerView.bs and AudioPlayerView.xml 2026-12-31.
  '#PosterOne.opacity',
  // The music screensaver's album art. `screenSaverAlbumCoverFadeIn` ends at 1 and does not
  // repeat, and only `endScreenSaver()`, on a key, writes 0. Terminal once 1. Read against
  // AudioPlayerView.bs and AudioPlayerView.xml 2026-12-31.
  '#screenSaverAlbumCover.opacity',
  // The scrub bar's time. `processScrubAction()` writes the scrub target in scrub mode, and the
  // position observer writes it only outside scrub mode (`if not m.isInScrubMode`), so a scrub
  // target holds until the next key: terminal, not a pulse. Read 2026-12-10 against
  // AudioPlayerView.bs.
  '#seekTimestamp.text',
  // The song on the music player. `setOnScreenTextValues()` writes it when the queue moves to a
  // song and again, unchanged, when that song's details arrive, so it holds until the queue moves
  // on. Read 2026-12-31 against AudioPlayerView.bs.
  '#song.text',
  'itemId',
  'loadState',
  // A screen's selected tab, read off the active view. BaseGridView and Home write it only
  // through a tab press (the overhang proxies the bar's selection) and once when a library
  // opens, so it holds until the next tab press. Read 2026-11-12 against JRScene's
  // onOverhangTabSelected and BaseGridView.openLibrary.
  'selectedTabId',
  // The library a grid screen shows, read off the active view. BaseGridView.loadLibraryFromRoute
  // sets `parentItem` once, when the screen opens, so the id holds for the screen's life and
  // changes only when another screen becomes the active one. Read 2026-11-12.
  'parentItem.id',
  // Roku's `Video.position`, read off the player by id. While the video plays it only
  // climbs, so a `>= target` predicate stays true once true. Read 2026-10-02 against the
  // one gate using it (playback-notifications.spec.js, which seeks before it waits). A
  // `< target` after a remount (playback-advance.spec.js, Repeat One) holds from the
  // replay's start until it climbs past the target, minutes on any episode. Read 2026-11-02.
  'position',
  // The OSD's live readout (go-to-live.spec.js). OSD.updateLiveTvDisplay writes it on each position
  // and once a second: LIVE stays until the viewer falls behind, and the seconds behind only climb
  // while paused, so each value the spec waits for holds until its next key: terminal. Read
  // 2026-12-28.
  '#osd.#videoRemainingTime.text',
  // The player's `videoId`, read off it by id (playback-advance.spec.js, Cinema Mode).
  // VideoPlayerView.onVideoContentLoaded sets it once per load, and a remount is a new node
  // read under the same id, so each value holds until the next load: terminal. Read
  // 2026-11-02.
  'videoId',
  // The player's `PlaySessionId`, read off it by id (playback-advance.spec.js, Cinema Mode).
  // VideoPlayerView.onVideoContentLoaded sets it once per load from the server's answer, so a
  // value holds until the next load: terminal. Read 2026-11-02.
  'PlaySessionId',
  // The player's version, stream address and chosen subtitle, read off it by id
  // (player-lists.spec.js). A pick in PlayerHostView or VideoPlayerView.onVideoContentLoaded writes
  // each, and nothing else does until the next pick or load: terminal. Read 2026-12-30.
  'mediaSourceId',
  'content.url',
  'subtitleTrack',
  // Set true by VideoPlayerView.reloadInPlace in the same observer chain as the pick, and false
  // once the load's answer is in, where it stays until the next reload: terminal for a wait that
  // comes after the picked version is read. Read 2026-12-30.
  'isReloading',
  // Roku's own field: the track its player shows, which holds until another is chosen. Terminal.
  // Seen on a Stick 4K and a Stick 3600X 2026-12-30.
  'currentSubtitleTrack',
  // The picture of the logo over the video. VideoPlayerView gives the OSD its address once per load,
  // so a Poster that reads `ready` stays so until the next video: terminal. Read 2026-12-30.
  '#osd.#videoLogo.loadStatus',
  // The place the server keeps for a video, read over REST (player-controls.spec.js) after the
  // player closed: only playback or a post moves it, so it holds: terminal. Read 2026-12-30.
  'saved.seconds',
  // The first line CaptionRenderer.updateCaption() draws. It holds for as long as the subtitle
  // file shows the line, seconds, and the next line fills it again: recurrent. Read 2026-12-30.
  '#captionGroup.1.0.text',
  // VideoPlayerView.toggleCaption() writes it from the caption mode, so it holds until the next
  // subtitle pick: terminal. Read 2026-12-30.
  '#captionGroup.visible',
  // The app's session on the server, read over REST (playback-check-in.spec.js). Jellyfin 12.4
  // writes `PlayState.IsPaused` only from a report (SessionManager.UpdateNowPlayingItem), so
  // while the player stays paused and keeps reporting it stays true: terminal. And
  // `LastPlaybackCheckIn` only moves forward, so a "later than" predicate stays true once true.
  // Read 2026-10-29 against the server source.
  'session.LastPlaybackCheckIn',
  // `NowPlayingItem` is set from each report and cleared only by a stop, so while the song plays
  // the target id stays: terminal. Read 2026-10-29 against the same source (UpdateNowPlayingItem,
  // RemoveNowPlayingItem).
  'session.NowPlayingItem.Id',
  'session.PlayState.IsPaused',
  // Roku's `Video.trickPlayBar.visible`, read off the player by id: the bar comes up on the
  // first Right and stays until OK, Play or Back closes it (measured on a Stick 4K,
  // 2026-10-28, with a bare swallow of OK leaving it up for good). `syncplay-controls.spec.js`
  // waits for it before the OK that seeks the group.
  'trickPlayBar.visible',
  'state',
  // The OS media player's state over ECP (readMediaState() in tests/rta/lib/verbs.js), not a node
  // field. A stopped player stays stopped until the next play, and live playback returns to a
  // playing state after a rebuffer, so a poll cannot miss it: not a pulse. Read 2026-12-12
  // against waitMediaPlaying() in tests/rta/lib/steps.js.
  'mediaPlayer.state',
  // The guide's focused channel row (guide-favorites.spec.js). Roku's TimeGrid holds it until
  // the next move. A rebuilt guide passes through -1 and 0 on its way to its first page, then
  // Schedule.applyRefocus jumps once to the row it settles on: terminal. Read against the app
  // source and traced on a Stick 4K, 2026-11-30.
  '#scheduleGrid.channelFocused',
  // The guide's focused program (guide-favorites.spec.js, read with the program's PlayStart).
  // Only the TimeGrid writes it, when a program gains focus; Schedule only observes it. It holds
  // until the next move: terminal. Read 2026-11-30.
  '#scheduleGrid.programFocused',
  // The guide's left edge (guide-favorites.spec.js). The firmware writes it as the viewer scrolls
  // and Schedule writes it once when it restores a refresh; between writes it holds: terminal.
  // Read against the app source and measured on a Stick 4K, 2026-11-30.
  '#scheduleGrid.leftEdgeTargetTime',
  // The focused program's description in its grid cell (record-programs.spec.js).
  // Schedule.loadProgramDetails swaps in the cell that has one, and it holds until the guide loads
  // the program's row again: terminal. The empty cell a reload leaves lasts until the details
  // answer, which the spec holds back with a failRequests rule. Read 2026-12-28.
  '#scheduleGrid.content.overview',
  // The guide details' description. ProgramDetails.onProgramUpdated sets it from the program it is
  // given, and it holds until the next program: terminal. Read against the app source 2026-12-29.
  '#overview.text',
  // A Record button's text, in the guide's details and on a program's page (record-programs.spec.js).
  // ProgramDetails.onProgramUpdated writes the first and ItemDetails.onRecordResult the second, when
  // a program lands or a press has its answer, and each holds until the next one: terminal. Read
  // against the app source 2026-12-29.
  '#recordButton.text',
  // What the guide says over an empty grid (guide-voice-filter.spec.js). Schedule writes it when a
  // first page comes back empty or failed, and clears it when the next page lands or a reload starts:
  // terminal for an empty list. After a failure the retry replaces it, and the shortest delay
  // before that is backoff.bs's first step. Read 2026-12-29.
  '#gridMessage.text',
  // The scene's favorite counter, read off the scene (guide-favorites.spec.js). In the app only
  // favorites.request() writes it, and the spec's own ODC write models that toggle; both only
  // raise it, so a "higher than" predicate stays true once true: terminal. Read 2026-11-30.
  'favoritesVersion',
]);

const DOC = 'docs/architecture/rta-harness.md → "Why every wait polls"';

/** The literal string a node denotes, or null if it is not a static string. */
function staticString(node) {
  if (!node) return null;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  // A template literal with no interpolation is still a static string; one WITH
  // interpolation is a runtime value and is treated as such.
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis[0].value.cooked;
  }
  return null;
}

/** Does this options object literal carry an `action` property? */
function hasActionOption(node) {
  if (!node || node.type !== 'ObjectExpression') return false;
  return node.properties.some(
    (p) => p.type === 'Property' && !p.computed && (p.key.name ?? p.key.value) === 'action',
  );
}

/**
 * Does the predicate test for absence? Walks the predicate's own subtree looking for a
 * `=== undefined` / `=== null` comparison. Scoped to the predicate argument, so an
 * `undefined` check elsewhere in the call cannot wave a wait through.
 */
function testsForAbsence(node) {
  let found = false;
  walkAst(node, (n) => {
    if (found) return;
    if (n.type === 'BinaryExpression' && (n.operator === '===' || n.operator === '==')) {
      for (const side of [n.left, n.right]) {
        if (side.type === 'Identifier' && side.name === 'undefined') found = true;
        if (side.type === 'Literal' && side.value === null && side.raw === 'null') found = true;
      }
    }
  });
  return found;
}

/**
 * The categories a `waitFor` can land in, in the order they are tested.
 *
 * `UNVERIFIED` is the failing residual: the rule reports it, and a passing lint run
 * therefore has none. That is what lets the inventory checker treat a non-zero count as
 * its own bug rather than as a number to print.
 */
export const WAIT_CATEGORIES = Object.freeze({
  ACT: 'ACT',
  DYN: 'DYN',
  FN: 'FN',
  ABS: 'ABS',
  SETTLE: 'SETTLE',
  UNVERIFIED: 'UNVERIFIED',
});

/**
 * Which category does this `CallExpression` fall in? `null` when it is not a `waitFor`
 * call at all.
 *
 * EXPORTED, and the rule below is one of its two callers. The other is
 * `scripts/lint/rta-wait-inventory.js`, which counts the waits per category and checks that
 * the wait inventory in `docs/architecture/rta-harness.md` has a row for each. They must not be able to
 * answer differently: a checker with its own copy of this ladder would drift from the gate, and the doc would then be
 * verified against something other than the rule it claims to describe. Same argument, and
 * the same fix, as `scripts/lib/process-liveness.cjs` and `_shared.js` in this directory.
 *
 * The ORDER matters and is the rule's, not a convenience: `ACT` holds whatever the
 * keyPath looks like, and a dynamic keyPath cannot be classified further.
 */
export function classifyWait(node) {
  const name = calleeName(node);
  if (!['waitFor', 'fieldIs', 'fieldFrom'].includes(name) || !node.arguments?.length) return null;

  const [keyPathArg, predicateArg] = node.arguments;
  // The condition builders do not take `action`, so their third argument is not read.
  const options = name === 'waitFor' && node.arguments.length > 2 ? node.arguments[2] : null;

  // ACT: the per-tick re-press is the mechanism. Checked first because it holds
  // whatever the keyPath looks like.
  if (hasActionOption(options)) return { category: WAIT_CATEGORIES.ACT, keyPath: null };

  const keyPath = staticString(keyPathArg);
  if (keyPath === null) return { category: WAIT_CATEGORIES.DYN, keyPath: null };

  // FN: ODC observes a field, and a function call is not one.
  if (keyPath.includes('()')) return { category: WAIT_CATEGORIES.FN, keyPath };

  // ABS: the node is gone; there is nothing left to observe.
  if (testsForAbsence(predicateArg)) return { category: WAIT_CATEGORIES.ABS, keyPath };

  // SETTLE: the residual, justified per FIELD rather than per site.
  if (VERIFIED_SETTLE_KEYPATHS.has(keyPath)) return { category: WAIT_CATEGORIES.SETTLE, keyPath };

  return { category: WAIT_CATEGORIES.UNVERIFIED, keyPath };
}

export default {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Every RTA `waitFor` must fall in a justified category: a function keyPath, a ' +
        'test for absence, an `action` retry loop, or a keyPath verified not to pulse.',
    },
    schema: [],
    messages: {
      unverifiedField:
        'RTA wait: `{{keyPath}}` is not in VERIFIED_SETTLE_KEYPATHS. A poll can only miss ' +
        'a state that is entered and left inside one interval, so read where the app ' +
        'writes this field and confirm the target state is terminal (held until the next ' +
        'user action) or recurrent (re-entered if a tick misses it) — then add it to the ' +
        'list in scripts/lint/eslint-rules/rta-wait-justified.js. If it IS a pulse, widen ' +
        'the window in the app under `#if ENABLE_RTA` the way `rtaSkeletonHoldMs` does. ' +
        'See ' +
        DOC +
        '.',
      dynamicKeyPath:
        'RTA wait: this keyPath is a runtime value, so its justification cannot be checked ' +
        'here. Put it in the JSDoc of the helper that owns the wait and disable this rule ' +
        'on the line with that reason. See ' +
        DOC +
        '.',
    },
  },

  create(context) {
    return {
      CallExpression(node) {
        // The ladder itself lives in `classifyWait` so the inventory checker shares it
        // (see that function). Only the two REPORTING categories are handled here; the four
        // justified ones are silence, exactly as before.
        const verdict = classifyWait(node);
        if (!verdict) return;
        const keyPathArg = node.arguments[0];

        if (verdict.category === WAIT_CATEGORIES.DYN) {
          context.report({ node: keyPathArg, messageId: 'dynamicKeyPath' });
          return;
        }
        if (verdict.category === WAIT_CATEGORIES.UNVERIFIED) {
          context.report({
            node: keyPathArg,
            messageId: 'unverifiedField',
            data: { keyPath: verdict.keyPath },
          });
        }
      },
    };
  },
};
