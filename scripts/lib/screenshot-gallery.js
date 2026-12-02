/**
 * The screenshot gallery's shape, from the screen registry (tests/rta/screens.js): the
 * groups in order, each capture-eligible screen's group and caption, and the screens wanted
 * but not yet capturable. The manifest writer (scripts/capture-screenshots.js) and the
 * gallery index (scripts/screenshots-index.js) both read it, so neither keeps a list.
 */
import path from 'node:path';

/**
 * Every way the registry breaks the gallery's rules, one line each; [] when none.
 *
 * @param {{ screens: object[], groups: {id: string, title: string}[], wanted: object[] }} registry
 * @returns {string[]}
 */
export function registryProblems({ screens, groups, wanted }) {
  const problems = [];
  const groupIds = new Set();
  for (const g of groups) {
    if (groupIds.has(g.id)) problems.push(`group "${g.id}" is listed twice`);
    groupIds.add(g.id);
  }
  const used = new Set();
  const captions = new Map();
  const checkCapture = (name, capture) => {
    if (!capture?.group) problems.push(`${name}: no capture.group`);
    else if (!groupIds.has(capture.group))
      problems.push(`${name}: unknown group "${capture.group}"`);
    else used.add(capture.group);
    if (!capture?.caption) problems.push(`${name}: no capture.caption`);
    else if (captions.has(capture.caption)) {
      problems.push(
        `${name}: caption "${capture.caption}" is also ${captions.get(capture.caption)}'s`,
      );
    } else captions.set(capture.caption, name);
  };
  const names = new Set(screens.map((s) => s.name));
  for (const s of screens) if (s.capture?.eligible) checkCapture(s.name, s.capture);
  for (const w of wanted) {
    if (names.has(w.name)) problems.push(`${w.name}: wanted, and already in SCREENS`);
    if (w.nav || w.state) {
      problems.push(
        `${w.name}: a wanted screen has no nav or state; move it to SCREENS once it can be captured`,
      );
    }
    if (!w.needs) problems.push(`${w.name}: wanted with no "needs"`);
    checkCapture(w.name, w.capture);
  }
  for (const id of groupIds) if (!used.has(id)) problems.push(`group "${id}" has no screen`);
  return problems;
}

/** Throws one error listing every problem, so no run builds a gallery that breaks the rules. */
export function assertRegistry(registry) {
  const problems = registryProblems(registry);
  if (problems.length) {
    throw new Error(`The screen registry breaks the gallery's rules:\n  ${problems.join('\n  ')}`);
  }
}

/**
 * The groups in order, each with its capture-eligible screens in registry order. A group
 * with no screen left is left out. `keep(name)` filters screens: the index keeps only
 * those with an image on disk.
 */
export function galleryGroups({ screens, groups }, keep = () => true) {
  return groups
    .map((g) => ({
      id: g.id,
      title: g.title,
      screens: screens
        .filter((s) => s.capture?.eligible && s.capture.group === g.id && keep(s.name))
        .map((s) => ({ name: s.name, caption: s.capture.caption })),
    }))
    .filter((g) => g.screens.length);
}

/** The wanted screens in group order: { name, caption, group (its title), needs }. */
export function wantedList({ groups, wanted }) {
  return groups.flatMap((g) =>
    wanted
      .filter((w) => w.capture?.group === g.id)
      .map((w) => ({ name: w.name, caption: w.capture.caption, group: g.title, needs: w.needs })),
  );
}

/** The extensions a kept store frame can have, by the content the device sent. */
export const STORE_FRAME_EXTS = ['jpg', 'png'];

/**
 * The folder the capture keeps each store screen's device frame in. Gitignored, and outside
 * out/ because every build clears out/.
 */
export function storeFrameDir(repoRoot) {
  return path.join(repoRoot, '.store-frames');
}

/** The frame file extension for a sharp image format; throws on a format the device never sends. */
export function frameExt(format) {
  if (format === 'jpeg') return 'jpg';
  if (format === 'png') return 'png';
  throw new Error(`unexpected device frame format "${format}"`);
}

/**
 * The store PNG jobs and the frames that are missing: for each language, then each store
 * screen, `frameFor(lang, name)` gives the frame path or null.
 */
export function storeBundle({ storeScreens, languages, frameFor }) {
  const jobs = [];
  const missing = [];
  for (const lang of languages) {
    for (const name of storeScreens) {
      const src = frameFor(lang, name);
      if (src) jobs.push({ lang, name, src });
      else missing.push(`${lang}/${name}`);
    }
  }
  return { jobs, missing };
}

/** The gallery screens: the registry entries with `capture.eligible`. */
export function galleryScreens(screens) {
  return screens.filter((s) => s.capture?.eligible);
}

/** The names of the gallery screens that ship to the store (`capture.store`). */
export function storeScreenNames(screens) {
  return galleryScreens(screens)
    .filter((s) => s.capture.store)
    .map((s) => s.name);
}

/**
 * What the manifest lists: the gallery screens with an image, by `hasImage(name)`. A screen
 * the registry has but no image for is left out of `screens`, `storeScreens` and `groups`,
 * so a reader of the manifest never asks for a file that is not there, and is named in
 * `withoutImage`.
 */
export function manifestScreens({ screens, groups }, hasImage) {
  const gallery = galleryScreens(screens).map((s) => s.name);
  return {
    screens: gallery.filter(hasImage),
    storeScreens: storeScreenNames(screens).filter(hasImage),
    groups: galleryGroups({ screens, groups }, hasImage),
    withoutImage: gallery.filter((name) => !hasImage(name)),
  };
}

/** The requested names that are not gallery screens (unknown names included). */
export function nonGalleryNames(screens, names) {
  const gallery = new Set(galleryScreens(screens).map((s) => s.name));
  return names.filter((n) => !gallery.has(n));
}
