/**
 * A scrolling tab strip on a real device: eight long tabs put on Home's overhang over ODC,
 * so no test screen ships in the app. Focus walks the strip one
 * tab at a time; each stop is captured and its geometry recorded. A bench, so it runs only
 * when asked for:
 *
 *   RTA_BENCH=1 npm run test:rta -- tab-strip
 *
 * The record lands in `out/rta-captures/tab-strip.json`. What it gates is the rule's shape,
 * not its pixels: every tab sizes, the focused tab is whole inside the slot at every stop,
 * the strip never shows empty space after its last tab, Right from the last tab leaves the
 * strip, and the strip returns to the selected tab when focus leaves.
 *
 * The first two tabs keep Home's own ids and nothing here presses OK, so Home's selection
 * never changes. Skipping the only `it` skips the `beforeAll` too, so a normal run pays
 * nothing.
 */
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { beforeAll, it, expect } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate } from '../lib/jellyfin.js';
import { arrange } from '../lib/arrange.js';
import { home, overhang } from '../lib/screens/index.js';
import { focusIn, Key, press, read, see } from '../lib/verbs.js';
import { captureRawUI, RAW_CAPTURE_DIR } from '../capture.js';

const BENCH_ENABLED = process.env.RTA_BENCH === '1';
const LOCALE = RTA_CONFIG.languages[0];

const TABS = [
  { id: 'home', title: 'Home' },
  { id: 'favorites', title: 'Favorites' },
  { id: 'bench2', title: 'Collections' },
  { id: 'bench3', title: 'Album Artists' },
  { id: 'bench4', title: 'Recently Added' },
  { id: 'bench5', title: 'Continue Watching' },
  { id: 'bench6', title: 'Suggestions' },
  { id: 'bench7', title: 'Playlists' },
];

const TAB = (i) => `#overhang.#tabContainer.${i}`;
const TRANSLATION = '#overhang.#tabContainer.translation';
const SLIDE_STATE = '#overhang.#scrollAnimation.state';
const SLIDE_SECONDS = '#overhang.#scrollAnimation.duration';

/** The strip as it sits now, read in one batch: its offset, the slot, each tab's box and opacity. */
async function readStrip() {
  const fields = { translation: TRANSLATION, clip: '#overhang.#tabClip.clippingRect' };
  TABS.forEach((_, i) => {
    fields[`box${i}`] = `${TAB(i)}.boundingRect()`;
    fields[`opacity${i}`] = `${TAB(i)}.opacity`;
    fields[`isFocused${i}`] = `${TAB(i)}.isFocused`;
  });
  const values = await read(fields, { from: 'scene' });
  const { translation, clip } = values;
  // An unread strip would compare undefined with undefined below and prove nothing
  if (!translation || !clip) throw new Error('tab-strip: the strip could not be read');
  const tabs = TABS.map((_, i) => {
    const box = values[`box${i}`];
    if (!box) throw new Error(`tab-strip: tab ${i} could not be read`);
    return {
      left: box.x,
      width: box.width,
      opacity: values[`opacity${i}`],
      isFocused: values[`isFocused${i}`],
    };
  });
  return { offset: 0 - translation[0], slotWidth: clip.width, tabs };
}

/** Right to tab `index`, confirmed by the tab taking focus. */
const pressRightTo = (index, opts = {}) =>
  press(Key.Right, {
    causes: overhang.tabFocused(index),
    timeout: 8000,
    interval: 200,
    label: `tab ${index} focused`,
    ...opts,
  });

/**
 * The slide is over. JRTabBar.applyWindow starts it in the same handler that moves focus, so
 * once the focus change is seen the animation has either started or was never needed, and
 * "stopped" then holds until the next key.
 */
const slideEnded = () =>
  see(overhang.slideStopped, { timeout: 5000, interval: 150, label: 'tab strip slide ended' });

/**
 * Press Right to tab `index` and watch the slide it starts, from the press to the animation
 * stopping. Returns the samples and the time from before the press, so a slide cut short shows
 * as a short time. `press` confirms the tab took focus before the first sample, so a lost key
 * fails by name instead of reading as a strip that did not move. A loop outside `waitFor`: it
 * reads two keyPaths per tick and records every sample, where `waitFor` polls one keyPath and
 * keeps only the last value.
 */
async function pressRightAndSampleSlide(index) {
  const start = (await read({ translation: TRANSLATION }, { from: 'scene' })).translation[0];
  const samples = [];
  const t0 = Date.now();
  await pressRightTo(index, { interval: 40 });
  // A press that does not move the strip ends here: the slide has had its time by then
  const deadline = t0 + 2500;
  let moved = false;
  while (Date.now() < deadline) {
    const { translation, state } = await read(
      { translation: TRANSLATION, state: SLIDE_STATE },
      { from: 'scene' },
    );
    samples.push({ ms: Date.now() - t0, x: translation[0], state });
    moved = translation[0] !== start;
    // "stopped" alone also reads before the animation has started
    if (moved && state === 'stopped') break;
    await sleep(40);
  }
  return { start, samples, moved, ms: Date.now() - t0 };
}

let session;

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
});

it.skipIf(!BENCH_ENABLED)('scrolls a strip of eight tabs by the rule', async () => {
  await home.arrive({ session, locale: LOCALE, label: 'tab-strip' });

  await arrange('#overhang.tabs', TABS, { from: 'scene' });
  await see(overhang.tabsSized, {
    timeout: 10000,
    interval: 250,
    label: 'every tab sized',
  }).catch(async (error) => {
    // Which tabs did not size, and what the renderer said of them: a tab sizes only once it
    // reports renderTracking "full"
    const diagnostic = {};
    TABS.forEach((_, i) => {
      diagnostic[`ready${i}`] = `${TAB(i)}.isReady`;
      diagnostic[`tracking${i}`] = `${TAB(i)}.renderTracking`;
      diagnostic[`box${i}`] = `${TAB(i)}.sceneBoundingRect()`;
    });
    const values = await read(diagnostic, { from: 'scene' });
    const rows = TABS.map((_, i) =>
      JSON.stringify([values[`ready${i}`], values[`tracking${i}`], values[`box${i}`]]),
    );
    error.message += `\n        ↳ tabs [isReady, renderTracking, box]:\n          ${rows.join('\n          ')}`;
    throw error;
  });

  const record = {
    resolution: (await read({ resolution: 'currentDesignResolution' }, { from: 'scene' }))
      .resolution,
    stops: [],
  };
  const stop = async (name) => {
    const strip = await readStrip();
    await captureRawUI(`tab-strip-${name}`);
    record.stops.push({ name, ...strip });
    return strip;
  };

  // At rest: Home is selected, so the strip sits at its start, and every tab has a real width
  const rest = await stop('rest');
  expect(rest.slotWidth).toBeGreaterThan(0);
  for (const tab of rest.tabs) expect(tab.width).toBeGreaterThan(60);
  const last = rest.tabs[rest.tabs.length - 1];
  const total = last.left + last.width;
  // The bench proves nothing unless the strip overflows its slot
  expect(total).toBeGreaterThan(rest.slotWidth);
  expect(rest.offset).toBe(0);

  await overhang.enterRow('Home');
  await see(focusIn('#tabBar'), { label: 'focus in the tab bar' });
  await see(overhang.tabFocused(0), { timeout: 8000, interval: 200, label: 'tab 0 focused' });
  await slideEnded();

  // The first press that moves the strip runs slowed, and its slide must last: a slide cut
  // short by a tab sizing again mid-way stops and jumps to its end
  const shippedSeconds = (await read({ seconds: SLIDE_SECONDS }, { from: 'scene' })).seconds;
  const slowSeconds = 1;
  await arrange(SLIDE_SECONDS, slowSeconds, { from: 'scene' });
  let slideChecked = false;

  for (let i = 0; i < TABS.length; i++) {
    if (i > 0) {
      if (!slideChecked) {
        const slide = await pressRightAndSampleSlide(i);
        if (slide.moved) {
          record.slide = slide;
          const startX = slide.start;
          const endX = slide.samples[slide.samples.length - 1].x;
          // Some sample is part-way, so the strip slid and did not jump
          expect(
            slide.samples.some((p) => (p.x - startX) * (p.x - endX) < 0),
            'a sample strictly between start and end',
          ).toBe(true);
          // And the slide ran its length
          expect(slide.ms, 'the slide ran its length').toBeGreaterThanOrEqual(slowSeconds * 800);
          slideChecked = true;
          await arrange(SLIDE_SECONDS, shippedSeconds, { from: 'scene' });
        }
      } else {
        await pressRightTo(i);
      }
      await slideEnded();
    }
    const strip = await stop(`focus-${i}`);
    const tab = strip.tabs[i];
    // The focused tab is whole inside the slot, and never dimmed
    expect(tab.left).toBeGreaterThanOrEqual(strip.offset);
    expect(tab.left + tab.width).toBeLessThanOrEqual(strip.offset + strip.slotWidth);
    expect(tab.opacity).toBe(1);
    // Never past the last tab
    expect(strip.offset).toBeLessThanOrEqual(total - strip.slotWidth);
    expect(strip.offset % 3).toBe(0);
  }

  // The bench proves nothing about the slide unless a press moved the strip
  expect(slideChecked).toBe(true);

  // Right from the last tab leaves the strip for the next element in the row, and the strip
  // goes back to the selected tab
  await press(Key.Right, {
    causes: focusIn('#userDropdown'),
    label: 'Right from the last tab reached the dropdown',
  });
  await slideEnded();
  const left = await stop('left-the-strip');
  expect(left.offset).toBe(0);

  // Back to two tabs that fit, as Home's do: the strip sits at its start, nothing is dimmed,
  // and both tabs draw whole inside the clip
  await arrange('#overhang.tabs', TABS.slice(0, 2), { from: 'scene' });
  await see(overhang.tabsSized, {
    timeout: 10000,
    interval: 250,
    label: 'the two tabs sized',
  });
  await slideEnded();
  await captureRawUI('tab-strip-fits');
  const fits = await read(
    {
      clip: '#overhang.#tabClip.clippingRect',
      offsetX: TRANSLATION,
      tracking0: `${TAB(0)}.renderTracking`,
      tracking1: `${TAB(1)}.renderTracking`,
      opacity0: `${TAB(0)}.opacity`,
      opacity1: `${TAB(1)}.opacity`,
    },
    { from: 'scene' },
  );
  const { clip, offsetX, tracking0, tracking1, opacity0, opacity1 } = fits;
  record.fits = fits;
  // Not an empty clip: that stops the tabs drawing (seen on a Roku Stick, 2026-11-12)
  expect(clip.width).toBe(left.slotWidth);
  expect(offsetX[0]).toBe(0);
  expect([tracking0, tracking1]).toEqual(['full', 'full']);
  expect([opacity0, opacity1]).toEqual([1, 1]);

  fs.writeFileSync(
    path.join(RAW_CAPTURE_DIR, 'tab-strip.json'),
    `${JSON.stringify(record, null, 2)}\n`,
  );
});
