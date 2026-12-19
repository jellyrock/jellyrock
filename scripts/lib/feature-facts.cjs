// Facts about the app and its feature pages, read the same way by the check
// that guards them (scripts/lint/docs-check.cjs) and the generator that
// publishes them (scripts/generate/feature-catalog.cjs).
//
// Stdlib only, like scripts/lib/frontmatter.cjs. Reading a value as real YAML is
// the check's job, not this file's: see yamlMisreading() in docs-check.cjs.

'use strict';

const fs = require('fs');
const { execFileSync } = require('child_process');
const path = require('path');
const { readFrontmatter } = require('./frontmatter.cjs');

const FEATURES_REL = 'docs/user/features';
// The generated index of the feature pages. It is not a feature page itself.
const INDEX_FILE = 'index.md';

// A feature page's frontmatter: flat `key: value` lines, a list comma-separated.
const FEATURE_FIELDS = {
  pitch: { required: true },
  since: { required: true },
  server: { required: true },
  plugins: { required: false, list: true },
  screenshots: { required: false, list: true },
  // What the feature needs on an HTTPS server when that differs from HTTP. Both or
  // neither: Roku has no secure socket, so these features go through a plugin there.
  httpsserver: { required: false },
  httpsplugins: { required: false, list: true },
  // A rank from 1 puts the page in the README's short list, in that order;
  // the field left out means no.
  highlight: { required: false },
};

// The most pages the README lists, so its features list stays a short pitch
// and the full list lives in the features index. Ranks run 1 to this.
const README_HIGHLIGHTS_MAX = 6;

function readJson(root, rel) {
  return JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
}

// The oldest supported server: the top-level `floor:` in the version map that
// scripts/lib/version-boundaries.cjs validates, read with a pattern so this
// file needs no YAML library.
function readServerFloor(root) {
  const map = fs.readFileSync(path.join(root, 'docs/dev/jellyfin-version-boundaries.yml'), 'utf8');
  const match = map.match(/^floor: '([0-9.]+)'$/m);
  if (!match) throw new Error('no `floor:` in docs/dev/jellyfin-version-boundaries.yml');
  return match[1];
}

// The newest Jellyfin major line JellyRock is verified on: the top-level
// `newest:` in the same map, read the same way.
function readServerNewest(root) {
  const map = fs.readFileSync(path.join(root, 'docs/dev/jellyfin-version-boundaries.yml'), 'utf8');
  const match = map.match(/^newest: '(\d+)'$/m);
  if (!match) throw new Error('no `newest:` in docs/dev/jellyfin-version-boundaries.yml');
  return match[1];
}

// The oldest Roku OS JellyRock runs on: `floor:` in docs/dev/roku-os-floor.yml,
// the one place that records the floor set in the Roku Developer Dashboard.
// null when the file is absent, as in a test's tree; a file without the line fails.
function readRokuOsFloor(root) {
  const rel = path.join(root, 'docs/dev/roku-os-floor.yml');
  if (!fs.existsSync(rel)) return null;
  const file = fs.readFileSync(rel, 'utf8');
  const match = file.match(/^floor: '(\d+\.\d+)'$/m);
  if (!match) throw new Error("no `floor: 'X.Y'` in docs/dev/roku-os-floor.yml");
  return match[1];
}

// Each release's date, from the `## [x.y.z](<compare link>) - YYYY-MM-DD`
// headings that scripts/changelog-syncer.js writes when a release is published.
// The date is read from the end of the line, since a link can hold dates too.
// CHANGELOG.md is in every checkout, where tags may not be, so this needs no
// git and no network.
const RELEASE_HEADING = /^## \[(\d+\.\d+\.\d+)\]\(.*\) - (\d{4}-\d{2}-\d{2})$/gm;

function releaseDates(root) {
  const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
  const dates = new Map([...changelog.matchAll(RELEASE_HEADING)].map((m) => [m[1], m[2]]));
  // A changelog with releases but no heading read means the heading format
  // changed: fail rather than publish every feature without a date.
  if (dates.size === 0 && /^## \[\d/m.test(changelog)) {
    throw new Error(
      'CHANGELOG.md has release headings, but none reads as `## [x.y.z](<link>) - YYYY-MM-DD`',
    );
  }
  return dates;
}

// Languages: the entries in locale/languages.json with a code ("Automatic" has
// none and is not a language). Themes: the uiTheme presets, without Custom,
// which is the viewer's own colors.
function appFacts(root) {
  const languages = readJson(root, 'locale/languages.json').filter((l) => l.code).length;
  let themes = null;
  const walk = (entries) => {
    for (const e of entries) {
      if (e.settingName === 'uiTheme') themes = e.options.filter((o) => o.id !== 'custom').length;
      if (e.children) walk(e.children);
    }
  };
  walk(readJson(root, 'settings/settings.json'));
  return {
    languages,
    themes,
    floor: readServerFloor(root),
    rokuOsFloor: readRokuOsFloor(root),
  };
}

function appVersion(root) {
  return readJson(root, 'package.json').version;
}

function compareVersions(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] || 0) - (y[i] || 0);
  return 0;
}

// The plugin names in the first column of the plugins page's table.
function listedPlugins(root) {
  const page = fs.readFileSync(path.join(root, 'docs/user/jellyfin-server-plugins.md'), 'utf8');
  return new Set([...page.matchAll(/^\| \[([^\]]+)\]\(/gm)].map((m) => m[1]));
}

// The gallery screen names from this repo's registry, whatever `root` is. A test
// that runs this check many times sets GALLERY_SCREENS (a JSON array) in place of
// the registry, since reading it starts a process.
function screenshotKeys(_root) {
  if (process.env.GALLERY_SCREENS) return new Set(JSON.parse(process.env.GALLERY_SCREENS));
  const script = path.join(__dirname, 'gallery-screen-names.js');
  return new Set(JSON.parse(execFileSync(process.execPath, [script], { encoding: 'utf8' })));
}

// The feature pages' file names, sorted, without the generated index.
function featurePageFiles(root) {
  const dir = path.join(root, FEATURES_REL);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md') && f !== INDEX_FILE)
    .sort();
}

// Parse one feature page: its title (the first H1), its fields, and the lines
// that are not a known `key: value` (each a message). `fields` is null when the
// page has no frontmatter.
function parseFeaturePage(content) {
  const fm = readFrontmatter(content);
  const body = fm === null ? content : content.slice(content.indexOf('\n---', 3) + 4);
  const h1 = body.match(/^#\s+(.+)$/m);
  const title = h1 ? h1[1].trim() : null;
  if (fm === null) return { title, fields: null, raw: null, problems: [] };
  const fields = {};
  const raw = {}; // each value as written, a list still one string
  const problems = [];
  for (const line of fm.split(/\r?\n/)) {
    const match = line.match(/^([a-z]+): (.+)$/);
    if (!match) {
      problems.push(`frontmatter line is not \`key: value\`: ${line}`);
    } else if (!(match[1] in FEATURE_FIELDS)) {
      problems.push(
        `unknown field \`${match[1]}:\` (known: ${Object.keys(FEATURE_FIELDS).join(', ')})`,
      );
    } else {
      const value = match[2].trim();
      raw[match[1]] = value;
      fields[match[1]] = FEATURE_FIELDS[match[1]].list
        ? value
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean)
        : value;
    }
  }
  return { title, fields, raw, problems };
}

// A page's text after its frontmatter.
function pageBody(content) {
  return readFrontmatter(content) === null
    ? content
    : content.slice(content.indexOf('\n---', 3) + 4);
}

// Markdown links read as their text: `[Playback Info](../x.md)` becomes `Playback Info`.
const unlink = (text) => text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');

// The paragraph right under a page's `#` title, on one line, links read as their
// text and bold kept. null when a heading or nothing comes first.
function openingParagraph(content) {
  const lines = pageBody(content).split(/\r?\n/);
  const h1 = lines.findIndex((l) => /^#\s/.test(l));
  if (h1 === -1) return null;
  const paragraph = [];
  for (const line of lines.slice(h1 + 1)) {
    if (!line.trim()) {
      if (paragraph.length) break;
      continue;
    }
    if (/^(#|[-*|>]|\d+\.|<|```)/.test(line.trim())) break;
    paragraph.push(line.trim());
  }
  return paragraph.length ? unlink(paragraph.join(' ')) : null;
}

// What goes wrong, as the page's `## Troubleshooting` section names it: the lead
// sentence of each top-level bullet, or the first cell of each table row. Bold
// marks and links are read as plain text. Empty when the page has no section.
function troubleshootingSymptoms(content) {
  const lines = pageBody(content).split(/\r?\n/);
  const start = lines.findIndex((l) => /^## Troubleshooting\s*$/.test(l));
  if (start === -1) return [];
  const symptoms = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,2}\s/.test(line)) break;
    let text = null;
    const bullet = line.match(/^- (.+)$/);
    if (bullet) {
      text = leadSentence(bullet[1]);
      // A bullet whose only fix is a link to another page sends the reader on twice: skip it, so
      // the list links straight to fixes. The Troubleshooting page leads with Playback troubleshooting.
      if (POINTER_ONLY.test(bullet[1].slice(text.length).trim())) text = null;
    }
    const row = line.match(/^\|([^|]+)\|/);
    if (row && !/^\|\s*-/.test(line) && !/^\|\s*Symptom\s*\|/i.test(line)) text = row[1];
    if (text) symptoms.push(listEntry(text));
  }
  return symptoms;
}

// The bullets that open a page's `## What you need` section, each as its bold lead
// sentence, as written. `found` is false when the page has no such section;
// `problems` names each way the section breaks its shape: it opens with a list,
// and every top-level bullet in that list starts with one bold sentence.
// Explanations may follow the list; only the list is read.
function whatYouNeed(content) {
  const lines = pageBody(content).split(/\r?\n/);
  const start = lines.findIndex((l) => /^## What you need\s*$/.test(l));
  if (start === -1) return { found: false, leads: [], problems: [] };
  const leads = [];
  const problems = [];
  let i = start + 1;
  while (i < lines.length && lines[i].trim() === '') i++;
  if (i >= lines.length || !/^- /.test(lines[i])) {
    problems.push('`## What you need` must open with a list of what the feature needs');
    return { found: true, leads, problems };
  }
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (/^- /.test(line)) {
      const bold = line.match(/^- (\*\*[^*]+?[.?!]\*\*)/);
      if (bold) leads.push(bold[1].replace(/\*\*/g, ''));
      else problems.push(`bullet doesn't start with one bold sentence: ${line.slice(0, 80)}`);
    } else if (line.trim() === '' || /^#{1,2}\s/.test(line) || !/^\s/.test(line)) {
      break; // the list ends at its first blank line, heading or paragraph
    }
  }
  return { found: true, leads, problems };
}

// What a page needs, as the website lists it: each lead sentence with its links,
// bold and quote marks gone and no closing period.
const needsEntries = (content) => whatYouNeed(content).leads.map(listEntry);

// A symptom as the Troubleshooting page lists it: no links, bold, or quote marks, and no closing
// period. The guides quote on-screen messages so the reader can match the exact words; in a list
// of problems the quotes only make the entries uneven.
function listEntry(text) {
  return unlink(text).replace(/\*\*/g, '').replace(/["“”]/g, '').trim().replace(/[.]$/, '');
}

// What follows a bullet's lead sentence when the bullet only points to another page.
const POINTER_ONLY = /^See \[[^\]]+\]\([^)]+\)\.?$/;

// A bullet's first sentence: up to the first `.`, `?` or `!` that, past any closing
// quote or bold mark, is followed by a space and a capital letter, or ends the line.
function leadSentence(text) {
  const end = text.match(/^.*?[.?!]["”]?(?:\*\*)?["”]?(?= [A-Z"“]|$)/);
  return end ? end[0] : text;
}

module.exports = {
  FEATURES_REL,
  INDEX_FILE,
  FEATURE_FIELDS,
  README_HIGHLIGHTS_MAX,
  readServerFloor,
  readServerNewest,
  readRokuOsFloor,
  releaseDates,
  appFacts,
  appVersion,
  compareVersions,
  listedPlugins,
  screenshotKeys,
  featurePageFiles,
  parseFeaturePage,
  openingParagraph,
  troubleshootingSymptoms,
  whatYouNeed,
  needsEntries,
};
