/**
 * The screenshot gallery's shape, from the screen registry (tests/rta/screens.js): the
 * groups in order, each capture-eligible screen's group and caption, and the screens wanted
 * but not yet capturable. The manifest writer (scripts/capture-screenshots.js) and the
 * gallery index (scripts/screenshots-index.js) both read it, so neither keeps a list.
 */
import { execFileSync } from 'node:child_process';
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
 * The folder of the screenshots clone the capture keeps each store screen's device frame in,
 * as store/<locale>/<screen>.<ext>. Publish commits it with the gallery, so every checkout and
 * machine bundles the same reviewed frames for the store.
 */
export function storeFrameDir(screenshotsDir) {
  return path.join(screenshotsDir, 'store');
}

/**
 * What `screenshots:store` does with the clone before it reads the frames: `{ action: 'read' }`,
 * `{ action: 'fast-forward' }` for a clean main behind origin, or `{ action: 'refuse', reason }`.
 * Only published frames ship: uncommitted frames, local commits and other branches are refused.
 * `frameChanges` counts uncommitted paths under store/; `dirty` is any uncommitted path at all.
 */
export function storeSourceAction({ dir, branch, frameChanges, dirty, behind, ahead }) {
  const refuse = (reason) => ({ action: 'refuse', reason });
  if (branch !== 'main')
    return refuse(`${dir} is on branch ${branch}, not main. Switch it back to main.`);
  if (frameChanges > 0) {
    return refuse(
      `${dir} has store frames that are not published. Run: npm run screenshots:publish, merge its PR, then run this again.`,
    );
  }
  if (ahead > 0) {
    return refuse(
      `${dir} has ${ahead} commit(s) that are not on origin/main. Publish or drop them first.`,
    );
  }
  if (behind > 0) {
    if (dirty) {
      return refuse(
        `${dir} is ${behind} commit(s) behind origin/main and has uncommitted files. Publish or discard them, then run: git -C ${dir} pull --ff-only`,
      );
    }
    return { action: 'fast-forward' };
  }
  return { action: 'read' };
}

/** The frame file extension for a sharp image format; throws on a format the device never sends. */
export function frameExt(format) {
  if (format === 'jpeg') return 'jpg';
  if (format === 'png') return 'png';
  throw new Error(`unexpected device frame format "${format}"`);
}

/**
 * The store frame jobs and the frames that are missing: for each language, then each store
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

/**
 * Who the capture signs in as, and whether it copies the credits, for the server it runs
 * against; `{ error }` when it must refuse. On a private server it signs in as the screenshot
 * user, because the tests' account sees media that is not cleared for screenshots, and the
 * credits for that media ship with the images. On the public demo it uses the server's own
 * account and copies nothing. It refuses there while the clone holds credits, which belong to
 * a private server's images, so demo images would ship beside credits that do not describe them.
 *
 * @param {{ isPrivate: boolean, server: {url: string, username: string, password: string},
 *   screenshotUser: {username: string, password: string} | null, creditsReadable: boolean,
 *   cloneHasCredits: boolean }} input
 * @returns {{ error: string } | { signIn: object, copyCredits: boolean }}
 */
export function captureServerPlan({
  isPrivate,
  server,
  screenshotUser,
  creditsReadable,
  cloneHasCredits,
}) {
  if (!isPrivate) {
    if (cloneHasCredits) {
      return {
        error:
          "The screenshots clone holds CREDITS.md, so its images come from a private server. A capture against the public demo would put demo images beside credits that do not describe them. Export the fixture seed's rta.env to capture against that server, or delete CREDITS.md to move the whole set to the demo.",
      };
    }
    return { signIn: server, copyCredits: false };
  }
  if (!screenshotUser) {
    return {
      error:
        "RTA_SCREENSHOT_USER is not set. On a private server the capture signs in as that user, because the tests' account sees media that is not cleared for screenshots. Export the fixture seed's rta.env, which sets it.",
    };
  }
  if (!creditsReadable) {
    return {
      error:
        "RTA_CREDITS_FILE does not name a readable file. The screenshots must ship with the credits for the media they show. Export the fixture seed's rta.env, which sets it.",
    };
  }
  return { signIn: { ...server, ...screenshotUser }, copyCredits: true };
}

/** The repository the screenshots live in, and the per-user git setting that finds its clone. */
export const SCREENSHOTS_REPO = 'jellyrock/screenshots';
export const SCREENSHOTS_CONFIG_KEY = 'jellyrock.screenshotsDir';
const SETUP_HINT = 'Run: npm run screenshots:setup';

/** Where `npm run screenshots:setup` puts the clone when nothing says otherwise. */
export function defaultScreenshotsDir(env = process.env) {
  const dataHome = env.XDG_DATA_HOME || path.join(env.HOME, '.local', 'share');
  return path.join(dataHome, 'jellyrock', 'screenshots');
}

/** True for the screenshots repository's GitHub https or ssh URL, with or without `.git`. */
export function isScreenshotsRemote(url) {
  return [
    `https://github.com/${SCREENSHOTS_REPO}`,
    `https://github.com/${SCREENSHOTS_REPO}.git`,
    `git@github.com:${SCREENSHOTS_REPO}`,
    `git@github.com:${SCREENSHOTS_REPO}.git`,
  ].includes(url);
}

/** Runs git with the arguments and returns its trimmed stdout; throws when git fails. */
export function runGit(args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/**
 * The folder of the screenshots clone, from the per-user git setting. Throws a message that
 * says how to fix it when the setting is missing or the folder is not that clone. `git(args)`
 * is injectable so tests need no repository.
 */
export function resolveScreenshotsDir({ git = runGit } = {}) {
  let dir;
  try {
    dir = git(['config', '--global', '--get', SCREENSHOTS_CONFIG_KEY]);
  } catch {
    dir = '';
  }
  if (!dir) throw new Error(`No screenshots clone is set up. ${SETUP_HINT}`);
  let remote;
  try {
    remote = git(['-C', dir, 'remote', 'get-url', 'origin']);
  } catch {
    throw new Error(
      `${SCREENSHOTS_CONFIG_KEY} points at ${dir}, which is not a git clone. ${SETUP_HINT}`,
    );
  }
  if (!isScreenshotsRemote(remote)) {
    throw new Error(
      `${SCREENSHOTS_CONFIG_KEY} points at ${dir}, whose origin is ${remote}, not ${SCREENSHOTS_REPO}. ${SETUP_HINT}`,
    );
  }
  return dir;
}

/**
 * What `screenshots:setup` does. `keySet`: the setting resolves to the right clone.
 * `folder`: the default folder is `missing`, `clone` of the screenshots repo, or `other`.
 */
export function setupAction({ keySet, folder }) {
  if (keySet) return 'already';
  if (folder === 'missing') return 'clone';
  if (folder === 'clone') return 'set-key';
  return 'blocked';
}

/**
 * The changes in `git status --porcelain=v1 -z --untracked-files=all` output, as path lists.
 * A rename counts as a delete of the old path plus an add of the new one.
 */
export function parsePorcelain(z) {
  const added = [];
  const modified = [];
  const deleted = [];
  const entries = z.split('\0');
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.length < 4) continue;
    const xy = entry.slice(0, 2);
    const file = entry.slice(3);
    if (xy.includes('R') || xy.includes('C')) {
      const from = entries[++i];
      if (xy.includes('R')) deleted.push(from);
      added.push(file);
    } else if (xy === '??' || xy.includes('A')) added.push(file);
    else if (xy.includes('D')) deleted.push(file);
    else modified.push(file);
  }
  return { added, modified, deleted };
}

const BODY_LIMIT = 60000;
const isImage = (file) => file.endsWith('.webp');

/**
 * The pull request body for a screenshots refresh: a summary line, then for each locale a
 * Before and After table of images pinned to commit SHAs (GitHub's diff does not show WebP),
 * then the non-image files. Past BODY_LIMIT characters only the gallery locale keeps images.
 */
export function publishBody({ repo, baseSha, headSha, sourceRef, changes, galleryLocale }) {
  const { added, modified, deleted } = changes;
  const url = (sha, file) => `https://raw.githubusercontent.com/${repo}/${sha}/${file}`;
  const img = (sha, file) =>
    `<img width="400" src="${url(sha, file)}"><br>${path.posix.basename(file)}`;
  const rows = [
    ...added.map((f) => ({ f, before: null, after: f })),
    ...modified.map((f) => ({ f, before: f, after: f })),
    ...deleted.map((f) => ({ f, before: f, after: null })),
  ];
  const imageRows = rows.filter((r) => isImage(r.f));
  const otherRows = rows.filter((r) => !isImage(r.f));
  const locales = [...new Set(imageRows.map((r) => r.f.split('/')[0]))].sort((a, b) =>
    a === galleryLocale ? -1 : b === galleryLocale ? 1 : a.localeCompare(b),
  );
  const summary =
    `${added.length} added, ${modified.length} changed, ${deleted.length} removed. ` +
    `Captured from jellyrock/jellyrock@${sourceRef}`;
  const build = (withImages) => {
    let out = `${summary}\n\n`;
    for (const locale of locales) {
      const mine = imageRows.filter((r) => r.f.split('/')[0] === locale);
      out += `### ${locale}\n\n`;
      if (!withImages(locale)) {
        out += mine.map((r) => `- \`${r.f}\``).join('\n') + '\n\n';
        continue;
      }
      out += '<table>\n  <tr><th>Before</th><th>After</th></tr>\n';
      for (const r of mine) {
        const before = r.before ? img(baseSha, r.before) : '';
        const after = r.after ? img(headSha, r.after) : '';
        out += `  <tr><td>${before}</td><td>${after}</td></tr>\n`;
      }
      out += '</table>\n\n';
    }
    if (otherRows.length) {
      out += '### Other files\n\n' + otherRows.map((r) => `- \`${r.f}\``).join('\n') + '\n';
    }
    return out;
  };
  const full = build(() => true);
  return full.length <= BODY_LIMIT ? full : build((locale) => locale === galleryLocale);
}

/** The gallery locale named by a screenshots.json text, or null when it is unreadable or has none. */
export function galleryLocaleFrom(manifestText) {
  try {
    const locale = JSON.parse(manifestText).galleryLocale;
    return typeof locale === 'string' && locale ? locale : null;
  } catch {
    return null;
  }
}

/**
 * The open refresh PR a publish should update, from the parsed `gh pr list --json
 * number,headRefName,url` output: the newest one whose head branch starts with `refresh/`
 * (older ones are already stale), or null when none is open.
 */
export function openRefreshPr(prs) {
  const refresh = (prs || []).filter((p) => String(p.headRefName).startsWith('refresh/'));
  return refresh.reduce((best, p) => (!best || p.number > best.number ? p : best), null);
}

/** What a failed publish left behind, and the commands that finish it by hand. */
export function publishRecovery({ dir, branch, pushed, bodyFile, title, prNumber = null }) {
  const lines = [
    `The changes are committed on branch ${branch} in ${dir}, ${pushed ? 'and pushed' : 'not pushed yet'}.`,
    'To finish by hand:',
  ];
  if (!pushed) lines.push(`  git -C ${dir} push -u origin ${branch}`);
  lines.push(
    prNumber
      ? `  gh pr edit ${prNumber} -R ${SCREENSHOTS_REPO} --body-file ${bodyFile}`
      : `  gh pr create -R ${SCREENSHOTS_REPO} --base main --head ${branch} --title "${title}" --body-file ${bodyFile}`,
    `  git -C ${dir} switch main`,
  );
  return lines.join('\n');
}
