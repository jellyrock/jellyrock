/**
 * Standard-dialog functional tests: prove the dialog family works end-to-end on a
 * real device through real user flows.
 *
 *   - JRDialog       (the Series "watched" confirm, opened from ItemDetails)
 *   - JRListDialog   (the OSD's video-source picker, opened during playback)
 *   - OverviewDialog (the OSD's playback-info report)
 *
 * Cancel-only on purpose: the demo server is shared, so no test confirms a
 * mutating action or actually switches the stream.
 *
 * Why the video-source picker and not the audio one: the OSD removes a picker
 * button whose menu would have nothing to choose from (`numAudioStreams < 2`
 * drops #showAudioMenu), and no item on the demo server has a second audio track
 * or any subtitles (probed 2026-08-21 across every movie there). Dracula does
 * have two media sources, so #showVideoSourceMenu is the one picker reachable
 * here. All three go through the same showTrackPicker -> showListDialog path in
 * PlayerHostView, so this covers the machinery; what it cannot cover is the
 * per-picker option builders, which are unit-tested instead
 * (tests/source/unit/utils/trackPickerOptions.spec.bs).
 */
import { beforeAll, afterAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import {
  authenticate,
  getHero,
  getLibraries,
  getMovieItems,
  libraryIdFor,
  selectBitrateCapMovie,
} from '../lib/jellyfin.js';
import { MIN_BITRATE_CAP_SOURCE_BPS } from '../lib/fixture-contract.js';
import {
  seedHome,
  seedLibraryLanding,
  assertSeedTookEffect,
  clearUserSettings,
  userSettingValues,
} from '../lib/seed.js';
import { hardRelaunch, ecp, odc } from '../lib/driver.js';
import { navSeriesDetails, navMovieDetails, focusDetailButton } from '../lib/nav.js';
import {
  waitFor,
  waitDialogClosed,
  waitFocused,
  waitFocusInside,
  walkFocusInto,
  getVal,
  getActiveVals,
  press,
} from '../lib/steps.js';
import { home, videoPlayer, listDialog, overlayDialog } from '../lib/screens/index.js';
import { Key, press as pressFor, see, read, fieldIs, focusIn, focusId } from '../lib/verbs.js';
import { captureRawUI } from '../capture.js';

const CAPTURE = process.env.RTA_CAPTURE === '1';
const LOCALE = RTA_CONFIG.languages[0];

let session;
let libraries;
let heroId;
let capMovie;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  libraries = await getLibraries(session);
  heroId = (await getHero(session)).id;
  if (!heroId) throw new Error('dialogs spec setup: could not resolve the hero movie on the demo');
  // Not thrown here: only the capped cases need it, and capMovieId() reports it.
  const moviesId = libraryIdFor(libraries, 'movies');
  capMovie = moviesId ? selectBitrateCapMovie(await getMovieItems(session, moviesId)) : null;
});

// The capped cases play the movie selectBitrateCapMovie() picks, because the hero may
// already be under the cap and then direct plays.
function capMovieId() {
  if (!capMovie) {
    throw new Error(
      `no movie at or above ${MIN_BITRATE_CAP_SOURCE_BPS / 1e6} Mbps in the Movies library on ` +
        `${RTA_CONFIG.server.url}; the capped-bitrate cases need one`,
    );
  }
  return capMovie.Id;
}

// Cleanup does not depend on a later spec in this file happening to call
// pausedOsd() again. Without this, the 1 Mbps cap seeded by the two transcode
// specs below only gets cleared as a side effect of the next test's own setup,
// and if this file's last test is one of the transcode specs, the cap survives
// into screens.spec.js's store: true capture screens.
afterAll(async () => {
  // A failed beforeAll still runs this. `session` is undefined until authenticate()
  // resolves, and the cleanup reads session.userId, so without this guard a
  // server that refused the connection reports "Cannot read properties of undefined"
  // from the hook, burying the real setup error. Nothing was seeded in that case
  // either, so there is nothing to clean up.
  if (!session) return;
  await clearUserSettings(session.userId, PLAYBACK_SETTING_KEYS);
  await expectNoPlaybackCap();
});

/**
 * Playback settings a spec in this file seeds to force a particular server
 * decision. Listed here because they have to be CLEARED again: seedHome puts the
 * user back on default settings, but a spec after this one that lands through
 * another seed would get whatever this file wrote last.
 *
 * That matters more than it looks. `rta-run.js` snapshots and restores the whole
 * registry around the RUN, so nothing leaks between runs, but within one run a
 * leaked 1 Mbps cap reaches `screens.spec.js`, whose `osd` and `trickplay`
 * entries are `store: true` capture screens. A forced transcode underneath the
 * screenshots that ship to the Roku store listing is not a test-only problem.
 */
const PLAYBACK_SETTING_KEYS = ['playbackBitrateMaxLimited', 'playbackBitrateLimit'];

/**
 * The registry holds no playback cap.
 *
 * READ BACK when we asked for a clean slate. Without this the clearing half is
 * untested: a test seeding a cap runs first and leaves it behind, and every
 * later test inherits it while still passing, which is exactly how this got
 * shipped the first time. Asserting the absence is what makes the reset real.
 */
async function expectNoPlaybackCap() {
  const saved = await userSettingValues(session.userId, PLAYBACK_SETTING_KEYS);
  for (const key of PLAYBACK_SETTING_KEYS) {
    expect(saved[key], `${key} survived the reset and will leak into later specs`).toBeUndefined();
  }
}

/**
 * The state both OSD dialog tests start from: the hero movie playing, PAUSED,
 * with the OSD up and focus in its footer button group.
 *
 * Paused is not cosmetic: OSD.inactiveCheck returns early while the playback
 * state is "paused", so the OSD stops auto-hiding after 5s and every step below
 * is untimed. The Up / Back / Play sequence mirrors nav.js's navOsd: Up only
 * OPENS the OSD (it is not a toggle), so it has to be hidden again before Play
 * can reach the player and pause it.
 */
async function pausedOsd(userSettings = null, itemId = heroId) {
  const expectedServer = await seedHome(session, LOCALE, { userSettings: userSettings ?? {} });
  if (!userSettings) await expectNoPlaybackCap();
  await hardRelaunch(); // never plain relaunch: only hardRelaunch confirms the cold start
  await assertSeedTookEffect(expectedServer, 'pausedOsd');
  await home.settled();

  // Cast rather than walk the grid: this spec is about the dialogs, and every
  // press between Home and the player is a chance to fail for another reason.
  await videoPlayer.cast(itemId);
  // Both gates, because they answer different questions. `mediaPlaying` reads the OS
  // media player over ECP and reports `media-player-not-started` ("did a stream open at
  // all"). `openOsd` then reads the APP's own `state`, which is what `stateAllowsOSD()`
  // consults before it will open the OSD for an Up. Dropping the first would report a
  // stream that never opened as an OSD timeout.
  await videoPlayer.mediaPlaying('osd dialogs');
  await videoPlayer.openOsd(itemId, 'osd visible');
  await pressFor(Key.Back, {
    causes: videoPlayer.osdIs(itemId, false),
    timeout: 8000,
    label: 'osd hidden',
  });
  await pressFor(Key.Play, {
    causes: videoPlayer.osdIs(itemId, true),
    timeout: 15000,
    interval: 500,
    label: 'osd visible (paused)',
  }); // pause + re-show the OSD
}

/**
 * A transcode a bitrate cap caused, checked on both sides.
 *
 * The report blames the Maximum Bitrate setting, spelled as the Settings screen spells it.
 * The server's reason code passes through verbatim and we do not maintain its vocabulary,
 * so the attribution is looked for on every reason row that names a bitrate, and a report
 * with no such row fails rather than skipping the check.
 *
 * And the server was asked for no more video than the cap. Its session reports a total
 * that carries its own audio allowance (1.256 Mbps under a 1 Mbps cap with 67 kbps audio,
 * measured 2026-10-23 on the stable demo), so the figure compared is the `VideoBitrate`
 * of the transcode URL the player was handed.
 */
async function expectBitrateCapApplied(reasons, capBps, itemId) {
  const bitrateRows = reasons.rows.filter((r) => /bitrate/i.test(r.label));
  expect(bitrateRows.length, 'a capped transcode must report a bitrate reason').toBeGreaterThan(0);
  expect(
    bitrateRows.some((r) => r.value.includes('Maximum Bitrate')),
    'the bitrate reason must name the Maximum Bitrate setting',
  ).toBe(true);

  const url = await videoPlayer.itemField(itemId, 'content.url');
  const videoBitrate = Number(new URL(url).searchParams.get('VideoBitrate'));
  expect(videoBitrate, 'the transcode must carry a video bitrate').toBeGreaterThan(0);
  expect(videoBitrate, 'the transcode must not target more than the cap').toBeLessThanOrEqual(
    capBps,
  );
}

/** Whether the report's rows still have exactly these ids, in order. */
function sameIds(sections, rowIds) {
  const ids = sections.flatMap((s) => s.rows ?? []).map((r) => r.id);
  return ids.length === rowIds.length && ids.every((id, i) => id === rowIds[i]);
}

/**
 * Playback with the OSD up and STILL PLAYING, on purpose not paused.
 *
 * `pausedOsd` pauses, and OSD.inactiveCheck returns early while paused, so the
 * 5s auto-hide never runs there. That is convenient for driving a dialog, and it
 * is exactly why the auto-hide focus-theft bug was invisible to this suite: the
 * helper avoided the only state that reproduces it.
 */
async function playingOsd(userSettings = null) {
  const expectedServer = await seedHome(session, LOCALE, { userSettings: userSettings ?? {} });
  if (!userSettings) await expectNoPlaybackCap();
  await hardRelaunch();
  await assertSeedTookEffect(expectedServer, 'playingOsd');
  await home.settled();

  await videoPlayer.cast(heroId);
  await videoPlayer.mediaPlaying('osd auto-hide');
  await videoPlayer.openOsd(heroId, 'osd visible (playing)');
}

it('series watched button opens the standard confirm dialog; back cancels it', async () => {
  const expectedServer = await seedHome(session, LOCALE);
  const landing = await seedLibraryLanding(session, libraryIdFor(libraries, 'tvshows'), 'shows');
  await hardRelaunch();
  await assertSeedTookEffect(expectedServer, 'series watched dialog', { landing });
  await navSeriesDetails({ libraries });

  // The group walk, the identity gate and the pressed-on capture all live in
  // `focusDetailButton`, shared because `navSubtitlePanel` needs the identical
  // walk, and a second copy of a walk whose whole point is a subtle async-index
  // bug is how that bug comes back. Its doc comment carries the reasoning.
  const { pressedOn, pressedIndex, wantedIndex } = await focusDetailButton('watchedButton');
  await press(ecp.Key.Ok);

  // The JRDialog overlay mounts on the scene with two TextButtons under the panel.
  // #buttonRow is a child id (recursive findNode), not a field, so don't chain it off #jrDialog.
  await waitFor('#buttonRow.getChildCount()', (n) => n === 2, {
    label: 'confirm dialog button row',
    timeout: 10000,
    // No confirm appeared. `onWatchedButtonPressed` opens one for ANY `item.type =
    // "Series"`, so there are only two ways here: the press did not land on
    // `watchedButton`, or this detail is not a Series and `toggleWatched()` ran
    // silently. Both produce an identical dump, and a Movie detail has a
    // `#watchedButton` too, so read the TYPE, which separates them outright.
    // `#extrasGrid` carries it (`ItemDetails` sets `m.extrasGrid.type` from `item.type`),
    // scoped to the active view because every ItemDetails has one.
    observed: async () => {
      const [type, parentId, title] = await getActiveVals([
        '#extrasGrid.type',
        '#extrasGrid.parentId',
        '#videoTitle.text',
      ]);
      return {
        detailType: type,
        detailId: parentId,
        detailTitle: title,
        pressedOnId: pressedOn?.node?.id,
        pressedOnSubtype: pressedOn?.node?.subtype,
        pressedIndex,
        wantedIndex,
      };
    },
  });

  if (CAPTURE) await captureRawUI('confirmDialog');

  // Identify the buttons by their rendered labels rather than hardcoding the
  // translated strings. ODC can read a field off an indexed child, but not call a
  // method on one, so focus is asserted via the focused NODE (waitFocused).
  const cancelLabel = await getVal('#buttonRow.0.text');
  const confirmLabel = await getVal('#buttonRow.1.text');

  // Both labels asserted READ, and asserted DIFFERENT, before anything is compared to
  // them, otherwise every wait below is vacuous. An absent read answers `undefined`, and
  // a focused node with no `text` field reads `undefined` too, so `f.node?.text ===
  // confirmLabel` would be satisfied by focus sitting on ANY node without text: all three
  // waits pass on their first tick and the wrap behaviour is never exercised. Two labels
  // that merely matched each other would break the wrap assertion the same way. Same guard
  // the colour comparison at the bottom of this file carries, and the one
  // `demos/takes/server-switch.js` carries over the identical pair of reads.
  expect(
    cancelLabel,
    'dialog button labels must be readable or the waits below prove nothing',
  ).toBeTruthy();
  expect(
    confirmLabel,
    'dialog button labels must be readable or the waits below prove nothing',
  ).toBeTruthy();
  expect(cancelLabel, 'the two labels must differ or focus cannot be told apart').not.toBe(
    confirmLabel,
  );

  // showConfirmDialog focuses the SAFE side first
  await waitFocused((f) => f.node?.text === cancelLabel, {
    label: 'cancel focused on open',
    timeout: 5000,
  });

  // Focus WRAPS at the ends, matching JRButtonGroup (the app's other horizontal
  // button row). Two Rights on a two-button dialog must land back on Cancel; a
  // dialog that dead-ends at the last button would stay on the confirm side.
  await press(ecp.Key.Right);
  await waitFocused((f) => f.node?.text === confirmLabel, {
    label: 'confirm focused after right',
    timeout: 5000,
  });
  await press(ecp.Key.Right);
  await waitFocused((f) => f.node?.text === cancelLabel, {
    label: 'focus wrapped back to cancel',
    timeout: 5000,
  });

  // Back cancels: the overlay removes itself from the scene
  await press(ecp.Key.Back);
  await waitDialogClosed('confirm dialog dismissed', { timeout: 10000 });

  // Focus is restored to the opener, asserted as a POSITIVE signal, which is also what
  // makes the wait honest. A poll for "focus is no longer on the dialog" would be
  // satisfied by focus being nowhere in particular, so it could pass on the very state it
  // is meant to catch; waiting for focus to arrive back in the detail button group can
  // only pass by the restoration actually happening, and fails as a diagnosed timeout
  // naming this step when it does not.
  await waitFocusInside('#buttons', {
    label: 'focus restored to the opener after dismiss',
    timeout: 8000,
  });
  // Kept as well as the wait: the wait proves focus ARRIVED, this proves it did not stay
  // on a dismissed overlay that is somehow still in the chain. Different failures.
  const afterCloseFocusId = await getVal('focusedChild.id');
  if (afterCloseFocusId === 'jrDialog') throw new Error('focus stuck on dismissed dialog');
});

// FocusableOverview used to hand-roll its append (createObject + appendChild +
// setFocus) and never stamped the shared overlay id, so isOverlayDialogOpen /
// isDialogOpen / cancelOpenDialog were all blind to it. It now goes through
// showInfoDialog like every other overlay. Two things to prove: the overlay is
// findable by the shared id, and passing `returnFocusTo` explicitly still lands
// focus back on the opener rather than wherever derivation would have guessed.
it('item description opens the overview overlay; back restores focus to it', async () => {
  const expectedServer = await seedHome(session, LOCALE);
  const landing = await seedLibraryLanding(session, libraryIdFor(libraries, 'movies'), 'movies', {
    layout: 'presentation',
  });
  await hardRelaunch();
  await assertSeedTookEffect(expectedServer, 'item description overlay', { landing });
  await navMovieDetails({ libraries });

  // Guard the fixture before asserting on it: a movie with no overview leaves
  // #itemDescription hidden and every check below would pass having driven
  // nothing (tests/rta/CLAUDE.md: make it throw when it verified nothing).
  const overview = await getVal('#itemDescription.text');
  if (typeof overview !== 'string' || overview.length === 0)
    throw new Error(
      `hero movie has no overview on this fixture (#itemDescription.text = ${overview})`,
    );

  // Not a JRButtonGroup, so teleporting focus here sticks, with no index to re-assert.
  // WALKED up the ladder, not teleported. Up from the button group targets an interactive
  // track dropdown if there is one and falls through to the description if there is not
  // (the "up" branch of `ItemDetails.onKeyEvent()`, through
  // `pickTrackDropdownFromButtons()`); Up from a CLOSED dropdown gets there via
  // `requestFocusReturn` -> `ItemDetails.onDropdownRequestUp()`. So the rung count is a
  // property of the fixture's tracks, and a fixed number of presses would be wrong on one
  // server or the other. Pressing until focus ARRIVES is right on both, which is why this
  // is a guarded walk rather than a counted one.
  //
  // 8000/500 rather than the 5000 a teleport was happy with: this now spends a tick per
  // rung, and the budget has to cover the presses (see `walkFocusInto`).
  await waitFocused((f) => f.node?.id === 'itemDescription', {
    label: 'item description focused',
    timeout: 8000,
    interval: 500,
    action: walkFocusInto(ecp.Key.Up, '#itemDescription'),
  });

  await press(ecp.Key.Ok);

  // The SHARED id is the point: the hand-rolled path never set it.
  await waitFor('#jrDialog.id', (v) => v === 'jrDialog', {
    label: 'overview overlay mounted with the shared id',
    timeout: 10000,
  });

  if (CAPTURE) await captureRawUI('overviewDialog');

  await press(ecp.Key.Back);
  await waitDialogClosed('overview overlay dismissed', { timeout: 10000 });

  // returnFocusTo was passed explicitly as the FocusableOverview itself.
  await waitFocused((f) => f.node?.id === 'itemDescription', {
    label: 'focus restored to the item description',
    timeout: 5000,
  });
});

// THE OPENING FOCUS, on a body that actually scrolls: the one property no unit
// spec in this repo can reach.
//
// A rooibos spec cannot see it: `m.wait()` blocks the render thread, so a wrapped
// label never finishes laying out and the dialog is still measuring when the
// assertions run. Measured on a Stick 4K: a 5000-character overview still
// reported a 218px label and `scrollTrack.visible = false` after 3s of waiting.
// So this is the only place the question can be asked.
//
// It is worth asking because the answer was wrong and everything stayed green:
// OverviewDialog latched its opening focus on the layout pass that runs inside
// init(), before a single field is set, which sent every scrolling dialog to the
// OK button. `down` on the OK button is swallowed, so the description the user
// is looking straight at would not scroll until they pressed UP first.
//
// The overview is FORCED rather than taken from the fixture: no item on the demo
// server has a description long enough to scroll (the hero's fits with ~350px to
// spare), so a content-dependent version of this test would silently assert the
// non-scrolling branch, which is the branch that passes either way.
it('a scrolling overview overlay opens focused on the text, not on OK', async () => {
  const expectedServer = await seedHome(session, LOCALE);
  const landing = await seedLibraryLanding(session, libraryIdFor(libraries, 'movies'), 'movies', {
    layout: 'presentation',
  });
  await hardRelaunch();
  await assertSeedTookEffect(expectedServer, 'scrolling overview overlay', { landing });
  await navMovieDetails({ libraries });

  const overview = await getVal('#itemDescription.text');
  if (typeof overview !== 'string' || overview.length === 0)
    throw new Error(
      `hero movie has no overview on this fixture (#itemDescription.text = ${overview})`,
    );

  // App-memory only: the next relaunch resets it, so no restore step is needed.
  const long = `${overview} `.repeat(40);
  await odc.setValue({ base: 'scene', keyPath: '#itemDescription.text', value: long });

  // WALKED up the ladder, not teleported. Up from the button group targets an interactive
  // track dropdown if there is one and falls through to the description if there is not
  // (the "up" branch of `ItemDetails.onKeyEvent()`, through
  // `pickTrackDropdownFromButtons()`); Up from a CLOSED dropdown gets there via
  // `requestFocusReturn` -> `ItemDetails.onDropdownRequestUp()`. So the rung count is a
  // property of the fixture's tracks, and a fixed number of presses would be wrong on one
  // server or the other. Pressing until focus ARRIVES is right on both, which is why this
  // is a guarded walk rather than a counted one.
  //
  // 8000/500 rather than the 5000 a teleport was happy with: this now spends a tick per
  // rung, and the budget has to cover the presses (see `walkFocusInto`).
  await waitFocused((f) => f.node?.id === 'itemDescription', {
    label: 'item description focused',
    timeout: 8000,
    interval: 500,
    action: walkFocusInto(ecp.Key.Up, '#itemDescription'),
  });
  await press(ecp.Key.Ok);

  await waitFor('#jrDialog.id', (v) => v === 'jrDialog', {
    label: 'overview overlay mounted',
    timeout: 10000,
  });

  // Guard the premise before asserting on it: if this body did not scroll, the
  // focus assertion below would be asserting the wrong branch (tests/rta/CLAUDE.md).
  await waitFor('#scrollTrack.visible', (v) => v === true, {
    label: 'overview body scrolls',
    timeout: 10000,
  });

  await waitFocused((f) => f.node?.id === 'textClip', {
    label: 'opening focus on the scroll area',
    timeout: 5000,
  });

  // And it holds: `down` scrolls rather than being swallowed by a focused OK.
  await press(ecp.Key.Down);
  await waitFor('#scrollContent.translation', (t) => Array.isArray(t) && t[1] < 0, {
    label: 'down scrolled the body',
    timeout: 5000,
  });

  await press(ecp.Key.Back);
  await waitDialogClosed('overview overlay dismissed', { timeout: 10000 });
});

// The playback-time pickers moved off SceneManager's shared returnData onto
// JRListDialog, whose result is per-instance. This drives the one picker the demo
// server can populate and proves the overlay opens over the player, lists the real
// options, and cancels cleanly without disturbing playback.
it('osd video-source button opens the list dialog; back cancels it', async (testCtx) => {
  await pausedOsd();

  // The ONE button in this file whose presence is a FIXTURE precondition rather than an
  // app invariant: `OSD.bs` removes #showVideoSourceMenu when `numVideoSources < 2`, so a
  // single-source item correctly has no button and there is nothing for this test to drive.
  // Skipped rather than failed, on the same grounds as quick-connect's
  // `server reports Quick Connect disabled`: a precondition the server has to supply is
  // not an app defect, and a red suite that means "the demo library changed" is the
  // run-to-run inconsistency this suite exists to remove.
  //
  // Verified 2026-09-08: the demo server's hero (`Dracula`) reports 1 MediaSource, and
  // 0 of its 11 movies carry more than one, so this is not retunable to another item.
  // `focusOsdButton` still THROWS for the four #showVideoInfoPopup callers below, which
  // have no content precondition and where a missing button is a real defect.
  if (!(await videoPlayer.hasOsdButton('showVideoSourceMenu'))) {
    testCtx.skip('demo item has a single video source — the OSD correctly drops the button');
  }
  await videoPlayer.focusOsdButton('showVideoSourceMenu');
  // Focus opens ON the list: the picker's job is picking, and there is no
  // footer button to compete for it.
  await pressFor(Key.Ok, {
    causes: listDialog.open,
    timeout: 10000,
    label: 'list focused on open',
  });

  // The overlay mounts on the SCENE (not on the player), with one row per source.
  await see(
    fieldIs('#optionList.content.getChildCount()', (n) => typeof n === 'number' && n > 1, {
      from: 'scene',
    }),
    { label: 'video-source dialog rows', timeout: 10000 },
  );

  if (CAPTURE) await captureRawUI('videoSourceDialog');

  // The list wraps in BOTH directions and Back is the only exit. This is the one
  // place that runs against a real LabelList, whose own wrap mode would swallow
  // both keys if it were ever re-enabled, which is the bug this replaced.
  const { rows } = await read({ rows: '#optionList.content.getChildCount()' }, { from: 'scene' });

  await listDialog.walkTo(rows - 1, 'focus walked to the last row');

  // Past the end -> wraps
  await pressFor(Key.Down, {
    causes: listDialog.focused((n) => n === 0),
    timeout: 8000,
    label: 'DOWN on the last row wrapped to the top',
  });
  // ...and it must not have dismissed on the way
  expect(
    await overlayDialog.open.met(),
    'DOWN past the last row dismissed the dialog instead of wrapping',
  ).toBe(true);

  // ...and UP on the first row wraps the other way, which is the reason wrapping
  // is worth having: one press reaches the end of a long list.
  await pressFor(Key.Up, {
    causes: listDialog.focused((n) => n === rows - 1),
    timeout: 8000,
    label: 'UP on the first row wrapped to the bottom',
  });

  // Back is the only exit, so it has to work from anywhere in the list.
  await pressFor(Key.Back, {
    causes: overlayDialog.closed,
    timeout: 10000,
    label: 'Back dismissed the dialog',
  });
  await see(focusId('showVideoSourceMenu'), {
    label: 'focus restored to the osd button',
    timeout: 8000,
  });

  await videoPlayer.stop();
}, 240000);

// The playback-info report is built from a live /Sessions round-trip merged with
// the cached PlaybackInfo, so a rendered non-empty report proves the whole chain:
// task fetch -> render-thread composition -> structured body -> laid-out rows.
//
// It asserts the MODEL on the dialog rather than a blob of text. The old report
// was one string in #overviewText; this one is `sections`, and checking that the
// rows actually arrived is the part a screenshot cannot tell you.
it('osd info button opens the playback-info report; back dismisses it', async () => {
  await pausedOsd();
  await videoPlayer.focusOsdButton('showVideoInfoPopup');
  await pressFor(Key.Ok, {
    causes: overlayDialog.report,
    timeout: 25000,
    label: 'playback info report reached the dialog',
  });

  const { sections, tagline: status } = await read(
    { sections: '#jrDialog.sections', tagline: '#jrDialog.tagline' },
    { from: 'scene' },
  );
  const rows = sections.flatMap((s) => s.rows ?? []);

  // Every row carries a stable id: that is what lets a refresh rewrite the live
  // figures in place instead of rebuilding the body under the user's scroll.
  const ids = rows.map((r) => r.id);
  expect(ids.length).toBeGreaterThan(3);
  expect(new Set(ids).size).toBe(ids.length);

  // Presence-based rendering: no row is ever a placeholder for missing data.
  for (const row of rows) {
    expect(row.value, `row ${row.id} rendered an empty value`).toBeTruthy();
  }

  // The status line ("Direct playing" / "Direct streaming" / "Transcoding") goes
  // in the tagline slot, and is what the opening screen-reader announcement reads
  // first.
  // An EMPTY status is now meaningful rather than merely absent: the report leaves
  // it blank when the /Sessions fetch returned nothing, precisely so a dropped
  // request can never render as "Direct playing". So this assertion doubles as a
  // gate that the session actually arrived.
  expect(typeof status).toBe('string');
  expect(
    status.length,
    'blank status line — the report never received a session from /Sessions',
  ).toBeGreaterThan(0);

  // REGRESSION. A scrolling report opens with focus on the SCROLL AREA, and the
  // OK button must not merely lack focus; it must not LOOK focused either.
  //
  // Both halves are needed because the bug had them apart: focus was correctly on
  // #textClip while the OK button rendered its `focusBorder` ring, so the dialog
  // opened appearing to have two focused things and read as unresponsive. It came
  // from init()'s layout pass, which runs before any field is set, deriving
  // `scrolls = false` from an empty body and focusing OK on the strength of it.
  // Every other gate passed on this: nothing asserted opening focus APPEARANCE.
  expect(
    await overlayDialog.focusOn('textClip').met(),
    'a scrolling report opens focused on the scroll area',
  ).toBe(true);

  // Compare against the button's OWN color fields rather than a literal. The
  // theme is user-overridable, so a hard-coded colour would assert the default
  // palette rather than the focus state.
  const { ring, focusBorder, idleBorder } = await read(
    {
      ring: '#jrDialog.#okButton.#buttonBorder.blendColor',
      focusBorder: '#jrDialog.#okButton.focusBorder',
      idleBorder: '#jrDialog.#okButton.border',
    },
    { from: 'scene' },
  );
  expect(ring, 'the unfocused OK button must not paint its focus ring').not.toBe(focusBorder);
  expect(ring, 'the unfocused OK button paints its idle border').toBe(idleBorder);

  if (CAPTURE) await captureRawUI('playbackInfoDialog');

  await pressFor(Key.Back, {
    causes: overlayDialog.closed,
    timeout: 10000,
    label: 'playback info dismissed',
  });

  await videoPlayer.stop();
}, 240000);

// The TRANSCODING half of the report, which is the half that exists for a reason:
// arrows, a Reasons section, and the one thing no server can tell you: that the
// constraint came from a switch in our own settings screen.
//
// A 1 Mbps cap forces it. That doubles as the only functional coverage of the
// Maximum Bitrate setting actually reaching the device profile: until it was
// fixed, the user's number was discarded and this would have direct-played.
it('a user-capped bitrate transcodes, and the report says which setting did it', async () => {
  const itemId = capMovieId();
  await pausedOsd({ playbackBitrateMaxLimited: 'true', playbackBitrateLimit: '1' }, itemId);
  await videoPlayer.focusOsdButton('showVideoInfoPopup');
  await pressFor(Key.Ok, {
    causes: overlayDialog.report,
    timeout: 25000,
    label: 'playback info report reached the dialog',
  });

  const { sections, tagline: status } = await read(
    { sections: '#jrDialog.sections', tagline: '#jrDialog.tagline' },
    { from: 'scene' },
  );
  expect(status, 'a 1 Mbps cap must not direct play').not.toBe('Direct playing');

  const reasons = sections.find((sec) => sec.id === 'reasons');
  expect(reasons, 'a transcode must report why').toBeTruthy();

  await expectBitrateCapApplied(reasons, 1000000, itemId);

  // An arrow appears only where something actually changed, so a transcode must
  // produce at least one.
  const values = sections.flatMap((sec) => sec.rows).map((r) => r.value);
  expect(
    values.some((v) => v.includes('→')),
    'a transcode must show a source -> target arrow',
  ).toBe(true);

  // The live section only exists during a real transcode, so this is the only
  // place its rows can be proven to render at all.
  const rowIds = sections.flatMap((sec) => sec.rows).map((r) => r.id);
  expect(rowIds).toContain('transcode.speed');
  expect(rowIds).toContain('transcode.progress');
  // The encoder's lead over the playhead, which explains a frozen progress figure
  // when the server races ahead and its throttle parks ffmpeg.
  expect(rowIds).toContain('transcode.ahead');

  if (CAPTURE) await captureRawUI('playbackInfoTranscoding');

  // Let at least one refresh land. Reconciliation must rewrite values in place;
  // if it rebuilt instead, the row set would churn under the user's scroll. The hold
  // checks the shape on every tick of the window, and a closed dialog has no sections,
  // so it also proves the dialog survived its own refresh.
  const sameShape = fieldIs('#jrDialog.sections', (s) => Array.isArray(s) && sameIds(s, rowIds), {
    from: 'scene',
  });
  await see(sameShape, { label: "the report's shape before the refresh window" });
  await see(sameShape, {
    for: 7000,
    interval: 500,
    label: "a refresh did not change the report's shape",
  });

  await pressFor(Key.Back, {
    causes: overlayDialog.closed,
    timeout: 10000,
    label: 'playback info dismissed',
  });

  await videoPlayer.stop();
}, 240000);

// The OSD's gear: the whole Maximum Bitrate round trip a viewer makes. The menu shows
// the value that applies, Back in a picker steps out one level onto the row it came from,
// and a pick applies to this playback by a reload, which the report attributes to the cap.
// It is not saved: Settings stays the default, so the registry must still hold no cap. The
// trim, label and lifetime rules are unit-gated (playbackSettingsMenu.spec.bs,
// playbackCaps.spec.bs, queueArrival.spec.bs); this proves the flow on a device.
it('osd gear caps the bitrate for this playback without saving it, and Back steps out one level', async () => {
  const itemId = capMovieId();
  await pausedOsd(null, itemId);
  await videoPlayer.focusOsdButton('showPlaybackSettings');

  // The gear menu, carrying each value (No limit: pausedOsd cleared any bitrate cap). Waited on
  // by its first row's title, because a row count cannot tell it from a short picker.
  await pressFor(Key.Ok, {
    causes: videoPlayer.gearMenu,
    timeout: 10000,
    label: 'gear menu open',
  });
  await see(listDialog.open, { label: 'gear menu focused', timeout: 5000 });
  const { bitrateRow, resolutionRow, bitrateIcon, resolutionIcon } = await read(
    {
      bitrateRow: '#optionList.content.0.title',
      resolutionRow: '#optionList.content.1.title',
      // Each row wears its glyph in the gutter, the way the More menu's rows do.
      bitrateIcon: '#optionList.content.0.icon',
      resolutionIcon: '#optionList.content.1.icon',
    },
    { from: 'scene' },
  );
  expect(bitrateRow).toBe('Maximum Bitrate (No limit)');
  expect(resolutionRow).toMatch(/^Maximum Resolution \(.+\)$/);
  expect(bitrateIcon).toContain('speed_');
  expect(resolutionIcon).toContain('hd_');
  if (CAPTURE) await captureRawUI('playbackSettingsMenu');

  // OK opens the bitrate picker, with No limit first and checked.
  await pressFor(Key.Ok, {
    causes: listDialog.firstRow((t) => t === 'No limit'),
    timeout: 10000,
    label: 'bitrate picker open',
  });
  // FOCUSED, not only mounted: the picker opens from the gear menu's result handler,
  // and the gear menu closes after that, so a close that restored its own focus would
  // leave this picker on screen and deaf. Reading rows cannot see that.
  await see(listDialog.open, { label: 'bitrate picker focused', timeout: 5000 });
  // Scene-rooted: the dialog is appended to the scene, not to the routed view.
  expect(await listDialog.rowSelected(0), 'No limit is the current value').toBe(true);

  // Back returns to the gear menu, not to the OSD, on the bitrate row.
  await pressFor(Key.Back, {
    causes: videoPlayer.gearMenu,
    timeout: 10000,
    label: 'Back from the bitrate picker reopened the gear menu',
  });
  await see(listDialog.open, { label: 'reopened gear menu focused', timeout: 5000 });
  await see(
    listDialog.focused((n) => n === 0),
    { label: 'reopened on the bitrate row', timeout: 5000 },
  );

  // The same from the resolution picker: Back lands on the resolution row.
  await pressFor(Key.Down, {
    causes: listDialog.focused((n) => n === 1),
    timeout: 5000,
    label: 'resolution row focused',
  });
  await pressFor(Key.Ok, {
    causes: listDialog.firstRow((t) => typeof t === 'string' && !t.startsWith('Maximum')),
    timeout: 10000,
    label: 'resolution picker open',
  });
  await see(listDialog.open, { label: 'resolution picker focused', timeout: 5000 });
  await pressFor(Key.Back, {
    causes: videoPlayer.gearMenu,
    timeout: 10000,
    label: 'Back from the resolution picker reopened the gear menu',
  });
  await see(
    listDialog.focused((n) => n === 1),
    { label: 'reopened on the resolution row', timeout: 5000 },
  );

  // Into the bitrate picker again, down to the lowest step, and pick it.
  await pressFor(Key.Up, {
    causes: listDialog.focused((n) => n === 0),
    timeout: 5000,
    label: 'bitrate row focused',
  });
  await pressFor(Key.Ok, {
    causes: listDialog.firstRow((t) => t === 'No limit'),
    timeout: 10000,
    label: 'bitrate picker open (second time)',
  });
  await see(listDialog.open, { label: 'bitrate picker focused (second time)', timeout: 5000 });
  const { rows } = await read({ rows: '#optionList.content.getChildCount()' }, { from: 'scene' });
  await listDialog.walkTo(rows - 1, 'focus walked to the lowest bitrate');
  const { lowest } = await read(
    { lowest: `#optionList.content.${rows - 1}.title` },
    { from: 'scene' },
  );
  expect(lowest).toBe('1 Mbps');
  await pressFor(Key.Ok, {
    causes: overlayDialog.closed,
    timeout: 10000,
    label: 'the pick closed the picker',
  });

  // The reload plays again, and Settings were left alone: the pick lasts for this queue.
  await videoPlayer.mediaPlaying('reload after the bitrate pick');
  const saved = await userSettingValues(session.userId, PLAYBACK_SETTING_KEYS);
  expect(saved.playbackBitrateMaxLimited, 'a gear pick must not be saved').toBeUndefined();
  expect(saved.playbackBitrateLimit, 'a gear pick must not be saved').toBeUndefined();

  // ...and applied: the stream now transcodes, and the report names the cap.
  await videoPlayer.openOsd(itemId, 'osd visible after the reload');
  await videoPlayer.focusOsdButton('showVideoInfoPopup');
  await pressFor(Key.Ok, {
    causes: overlayDialog.report,
    timeout: 25000,
    label: 'playback info report reached the dialog',
  });
  const { sections, tagline } = await read(
    { sections: '#jrDialog.sections', tagline: '#jrDialog.tagline' },
    { from: 'scene' },
  );
  expect(tagline, 'a 1 Mbps cap must not direct play').not.toBe('Direct playing');
  const reasons = sections.find((sec) => sec.id === 'reasons');
  expect(reasons, 'a transcode must report why').toBeTruthy();
  // The cause is the picked cap, which the report must see although Settings hold none.
  await expectBitrateCapApplied(reasons, 1000000, itemId);

  await pressFor(Key.Back, {
    causes: overlayDialog.closed,
    timeout: 10000,
    label: 'playback info dismissed',
  });

  // The gear menu now reads the picked value.
  await videoPlayer.focusOsdButton('showPlaybackSettings');
  await pressFor(Key.Ok, {
    causes: videoPlayer.gearMenu,
    timeout: 10000,
    label: 'gear menu open after the pick',
  });
  const { pickedRow } = await read({ pickedRow: '#optionList.content.0.title' }, { from: 'scene' });
  expect(pickedRow).toBe('Maximum Bitrate (1 Mbps)');
  await pressFor(Key.Back, {
    causes: overlayDialog.closed,
    timeout: 10000,
    label: 'gear menu dismissed',
  });
  await see(focusId('showPlaybackSettings'), {
    label: 'focus restored to the gear',
    timeout: 8000,
  });

  await videoPlayer.stop();
}, 300000);

// The gear's Repeat row: the third row, reading the queue's mode, whose picker offers Off,
// Repeat all and Repeat one. A pick records on the queue and reloads nothing, so the row
// reads the pick on the next open, and lights the gear. Where next and previous go under
// each mode is unit-gated (queueRepeat.spec.bs), the step buttons in OSDRepeatSteps.spec.bs,
// and the replay at the end of an item in playback-advance.spec.js.
it('osd gear repeat row offers Off, Repeat all and Repeat one, and reads the pick back without a reload', async () => {
  await pausedOsd();
  await videoPlayer.focusOsdButton('showPlaybackSettings');
  await pressFor(Key.Ok, {
    causes: videoPlayer.gearMenu,
    timeout: 10000,
    label: 'gear menu open',
  });
  await see(listDialog.open, { label: 'gear menu focused', timeout: 5000 });
  const { rows } = await read({ rows: '#optionList.content.getChildCount()' }, { from: 'scene' });
  const repeatIndex = rows - 1;
  const { repeatTitle, repeatIcon } = await read(
    {
      repeatTitle: `#optionList.content.${repeatIndex}.title`,
      repeatIcon: `#optionList.content.${repeatIndex}.icon`,
    },
    { from: 'scene' },
  );
  expect(repeatTitle).toBe('Repeat (Off)');
  expect(repeatIcon).toContain('repeat_');

  await listDialog.walkTo(repeatIndex, 'repeat row focused');
  await pressFor(Key.Ok, {
    causes: listDialog.firstRow((t) => t === 'Off'),
    timeout: 10000,
    label: 'repeat picker open',
  });
  await see(listDialog.open, { label: 'repeat picker focused', timeout: 5000 });
  const { all, one, offSelected } = await read(
    {
      all: '#optionList.content.1.title',
      one: '#optionList.content.2.title',
      offSelected: '#optionList.content.0.isSelected',
    },
    { from: 'scene' },
  );
  expect(all).toBe('Repeat all');
  expect(one).toBe('Repeat one');
  expect(offSelected, 'Off is the current mode').toBe(true);
  if (CAPTURE) await captureRawUI('playbackSettingsRepeat');

  // Pick Repeat all: the picker closes and nothing reloads, so the OSD is still up and paused.
  await pressFor(Key.Down, {
    causes: listDialog.focused((n) => n === 1),
    timeout: 5000,
    label: 'Repeat all focused',
  });
  await pressFor(Key.Ok, {
    causes: overlayDialog.closed,
    timeout: 10000,
    label: 'the pick closed the picker',
  });
  await see(focusId('showPlaybackSettings'), {
    label: 'focus restored to the gear',
    timeout: 8000,
  });
  // The hero plays alone: under RepeatAll it wraps to itself, so next is a replay and stays
  // enabled; and the gear lights up while a gear row differs from the defaults.
  const { osdVisible, nextEnabled, gearLit } = await read(
    {
      osdVisible: '#osd.visible',
      nextEnabled: '#itemNext.isEnabled',
      gearLit: '#showPlaybackSettings.isButtonSelected',
    },
    { from: 'scene' },
  );
  expect(osdVisible, 'no reload: the OSD stays up').toBe(true);
  expect(nextEnabled).toBe(true);
  expect(gearLit).toBe(true);
  if (CAPTURE) await captureRawUI('playbackSettingsGearLit');

  // The row reads the pick back.
  await pressFor(Key.Ok, {
    causes: videoPlayer.gearMenu,
    timeout: 10000,
    label: 'gear menu open after the pick',
  });
  const { pickedRow } = await read(
    { pickedRow: `#optionList.content.${repeatIndex}.title` },
    { from: 'scene' },
  );
  expect(pickedRow).toBe('Repeat (All)');
  await pressFor(Key.Back, {
    causes: overlayDialog.closed,
    timeout: 10000,
    label: 'gear menu dismissed',
  });

  await videoPlayer.stop();
}, 240000);

// The report's KEY MODEL, driven for real rather than inspected. The focus-ring
// fix above is about appearance; this asserts the dialog actually WORKS: that it
// scrolls, that focus reaches the button, and that OK does not close the dialog
// from the scroll area. None of that was covered, which is how a dialog that
// looked broken shipped through every gate.
it('the playback report scrolls, hands focus to OK, and only closes from the button', async () => {
  const itemId = capMovieId();
  await pausedOsd({ playbackBitrateMaxLimited: 'true', playbackBitrateLimit: '1' }, itemId);
  await videoPlayer.focusOsdButton('showVideoInfoPopup');
  await pressFor(Key.Ok, {
    causes: overlayDialog.report,
    timeout: 25000,
    label: 'playback info report reached the dialog',
  });

  // Only meaningful on a body that actually overflows.
  const { thumbVisible, translation } = await read(
    {
      thumbVisible: '#jrDialog.#scrollThumb.visible',
      translation: '#jrDialog.#scrollContent.translation',
    },
    { from: 'scene' },
  );
  expect(thumbVisible, 'this report must scroll').toBe(true);
  expect(translation).toEqual([0, 0]);

  // 1. DOWN scrolls the body.
  await pressFor(Key.Down, {
    causes: overlayDialog.bodyScrolled,
    timeout: 8000,
    label: 'down scrolled the body',
  });

  // Resolve both colours ONCE, up front, so the condition below compares against
  // fixed values rather than reading the theme on every tick.
  const { focusColor, idleColor } = await read(
    {
      focusColor: '#jrDialog.#okButton.focusBorder',
      idleColor: '#jrDialog.#okButton.border',
    },
    { from: 'scene' },
  );
  expect(focusColor, 'focus and idle colours must differ or nothing below is meaningful').not.toBe(
    idleColor,
  );

  // 2. OK from the SCROLL AREA moves focus to the button and does not close.
  await pressFor(Key.Ok, {
    causes: overlayDialog.okRingIs(focusColor),
    timeout: 8000,
    label: 'OK moved focus to the button',
  });
  expect(await overlayDialog.open.met(), 'OK from the scroll area must NOT close the dialog').toBe(
    true,
  );
  expect(await overlayDialog.focusOn('okButton').met()).toBe(true);

  // 3. UP hands focus back to the scroll area (only because this body scrolls).
  await pressFor(Key.Up, {
    causes: overlayDialog.okRingIs(idleColor),
    timeout: 8000,
    label: 'up returned focus to the scroll area',
  });

  // 4. OK twice from the scroll area: first focuses the button, second closes.
  await pressFor(Key.Ok, {
    causes: overlayDialog.okRingIs(focusColor),
    timeout: 8000,
    label: 'first OK re-focused the button',
  });
  expect(await overlayDialog.open.met(), 'still open after the focusing press').toBe(true);

  await pressFor(Key.Ok, {
    causes: overlayDialog.closed,
    timeout: 10000,
    label: 'OK from the button closed the dialog',
  });

  await videoPlayer.stop();
}, 240000);

// REGRESSION. The OSD auto-hides 5s after the last keypress, and hiding used to
// take focus back from whatever held it, including a dialog opened FROM the OSD.
// The dialog stayed on screen but stopped receiving keys, so Back fell through to
// the player and exited playback without ever closing it.
//
// Everything here happens with playback RUNNING: paused, OSD.inactiveCheck
// returns early and the auto-hide never fires at all.
it('a dialog keeps focus when the osd auto-hides underneath it', async () => {
  await playingOsd();
  await videoPlayer.focusOsdButton('showVideoInfoPopup');

  // The report's body is `sections`, not the string label it used to be. This
  // only needs the dialog to be UP and populated before the auto-hide window.
  await pressFor(Key.Ok, {
    causes: overlayDialog.report,
    timeout: 25000,
    label: 'playback info rendered',
  });

  // The dialog must still own input, across a window longer than the 5s inactivity
  // timer. Asserted via the focused node rather than "#jrDialog exists": the bug left
  // the dialog on screen and only took its focus, so presence alone would have passed
  // while the dialog was already dead. The hold checks focus on every tick and sends no
  // key, since a keypress would reset the very timer under test.
  await see(focusIn('jrDialog'), {
    label: 'the dialog holds focus before the auto-hide window',
  });
  await see(focusIn('jrDialog'), {
    for: 9000,
    label: 'focus stayed in the dialog while the osd auto-hide window ran',
  });

  // ...and Back still closes the dialog rather than leaving playback.
  await pressFor(Key.Back, {
    causes: overlayDialog.closed,
    timeout: 10000,
    label: 'back closed the dialog after the osd auto-hide window',
  });

  // Back must not exit playback: the player is still running.
  await videoPlayer.mediaPlaying('back left playback running');

  await videoPlayer.stop();
}, 240000);
