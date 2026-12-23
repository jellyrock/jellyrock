/**
 * What the app has that the feature catalog must account for: its screens and panels, and its
 * functions that act differently by Jellyfin version. docs/dev/definition-of-done.md says what
 * each is.
 */
import fs from 'node:fs';
import path from 'node:path';
import fg from 'fast-glob';

/** The app's own files matching a pattern, without the test-only and vendored ones. */
export function appFiles(root, pattern) {
  return fg
    .sync(pattern, { cwd: root, ignore: ['components/testing/**', '**/roku_modules/**'] })
    .sort()
    .map((file) => ({ file, text: fs.readFileSync(path.join(root, file), 'utf8') }));
}

/** A line with its strings emptied and its comment cut. */
const codeOf = (line) => line.replace(/"[^"]*"/g, '""').replace(/'.*/, '');

const VERSION = String.raw`(?:\bapiVersion\b|\bgetApiVersion(?:FromGlobal)?\(\))`;
// A comparison with 0 asks whether the version is known, not which one it is.
const COMPARED = new RegExp(
  String.raw`${VERSION}\s*(?:<>|<=|>=|<(?![>=])|>(?!=)|=)(?!\s*0\b)|[<>]=?\s*(?:\w+\.)*${VERSION}`,
  'i',
);
const ASSIGNED = /^\s*[\w.]*\bapiVersion\s*=/i;
const FUNCTION = /^\s*(?:(?:public|private|protected|override)\s+)*(?:function|sub)\s+(\w+)\s*\(/i;

/**
 * Each function that compares the server's version, by name (with its namespace), and its file.
 * `versionChecker()` compares the app's own version too, so what it is given has to say which.
 */
export function versionBranches(files) {
  const names = new Map();
  const problems = [];
  for (const { file, text } of files) {
    let namespace = '';
    let current;
    for (const line of text.split('\n')) {
      const code = codeOf(line);
      const opened = code.match(/^\s*namespace\s+([\w.]+)/i);
      if (opened) namespace = `${opened[1]}.`;
      else if (/^\s*end\s*namespace\b/i.test(code)) namespace = '';
      const start = code.match(FUNCTION);
      if (start) {
        current = namespace + start[1];
        continue;
      }
      let branches = COMPARED.test(code) && !ASSIGNED.test(code);
      for (const [, version] of code.matchAll(/\bversionChecker\(([^,)]*)/gi)) {
        if (/server/i.test(version)) branches = true;
        else if (!/lastRunVersion$/i.test(version.trim())) {
          problems.push(
            `${file}: ${current} compares "${version.trim()}", which could be the server's version or the app's. Name it serverVersion or lastRunVersion`,
          );
        }
      }
      if (!branches) continue;
      if (names.has(current) && names.get(current) !== file) {
        problems.push(`${file}: ${current} has the name of a function in ${names.get(current)}`);
      }
      names.set(current, file);
    }
  }
  return { names, problems };
}

/**
 * Each component built on JRGroup, the base every screen and panel shares, and its file. Leaves
 * out the dialog components that `dialogsSource` creates, because a DialogId names each dialog.
 */
export function screenComponents(files, dialogsSource) {
  // Keyed in lower case, because SceneGraph ignores the case of a component's name.
  const components = new Map();
  for (const { file, text } of files) {
    const tag = text.match(/<component\b[^>]*>/)?.[0] ?? '';
    const name = tag.match(/\bname="([^"]+)"/)?.[1];
    const parent = tag.match(/\bextends="([^"]+)"/)?.[1]?.toLowerCase();
    if (name) components.set(name.toLowerCase(), { name, parent, file });
  }
  const onJRGroup = ({ parent }) =>
    parent === 'jrgroup' || (components.has(parent) && onJRGroup(components.get(parent)));
  const dialogs = new Set(
    [...dialogsSource.matchAll(/createObject\("roSGNode",\s*"(\w+)"\)/gi)].map(([, name]) =>
      name.toLowerCase(),
    ),
  );
  return new Map(
    [...components]
      .filter(([key, component]) => key !== 'jrscreen' && onJRGroup(component) && !dialogs.has(key))
      .map(([, { name, file }]) => [name, file]),
  );
}
