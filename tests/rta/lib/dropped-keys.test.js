/**
 * Pins the app side of the dropped-key count to the harness side, without a device: a rename on
 * either side, a change in the number of counted drop sites, or a key handler that swallows a
 * Back the router refused fails here. A new drop site that skips the counter is not caught.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { DROPPED_KEYS_FIELD } from './steps.js';

const root = path.resolve(import.meta.dirname, '../../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('dropped-key count in the app', () => {
  it('JRScene drops keys at exactly four counted sites', () => {
    const scene = read('components/JRScene.bs');
    expect(scene.match(/return dropKey\(\)/g)).toHaveLength(4);
  });

  it('dropKey counts inside the ENABLE_RTA block', () => {
    const scene = read('components/JRScene.bs');
    const fn = scene.slice(scene.indexOf('function dropKey()'));
    const body = fn.slice(0, fn.indexOf('end function'));
    const block = body.slice(body.indexOf('#if ENABLE_RTA'), body.indexOf('#end if'));
    expect(block).toContain(`m.global.${DROPPED_KEYS_FIELD} = m.global.${DROPPED_KEYS_FIELD} + 1`);
  });

  it('globals declares the dropped-key field', () => {
    const globals = read('source/utils/globals.bs');
    const line = globals
      .split('\n')
      .find((l) => l.includes('m.global.addFields') && l.includes('rtaReadyLoad'));
    expect(line).toContain(`${DROPPED_KEYS_FIELD}: 0`);
  });
});

describe('key handlers and the dropped-key count', () => {
  function bsFiles(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) return e.name === 'roku_modules' ? [] : bsFiles(p);
      return e.name.endsWith('.bs') ? [p] : [];
    });
  }

  it('no key handler swallows a refused goBack', () => {
    const offenders = [];
    for (const file of bsFiles(path.join(root, 'components'))) {
      const lines = fs
        .readFileSync(file, 'utf8')
        .split('\n')
        .map((l) => l.trim());
      lines.forEach((l, i) => {
        if (
          l.toLowerCase() === 'sgrouter.goback()' &&
          (lines[i + 1] ?? '').toLowerCase() === 'return true'
        ) {
          offenders.push(`${path.relative(root, file)}:${i + 1}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });

  // A screen's key handler returns leaveScreen(), so a leaveScreen that answers true whatever
  // the router did swallows a refused Back as the grid's handler once did.
  function bodyOf(source, signature) {
    const start = source.indexOf(signature);
    if (start === -1) return undefined;
    const rest = source.slice(start);
    return rest.slice(0, rest.search(/^end (function|sub)/m));
  }

  it('no leaveScreen answers true whatever the router said', () => {
    const offenders = bsFiles(path.join(root, 'components'))
      .filter((file) => {
        const body = bodyOf(fs.readFileSync(file, 'utf8'), 'function leaveScreen(');
        return body !== undefined && /^\s*return true\s*$/m.test(body);
      })
      .map((file) => path.relative(root, file));
    expect(offenders).toEqual([]);
  });

  it("Settings' exit passes on the router's answer", () => {
    const settings = read('components/settings/settings.bs');
    expect(bodyOf(settings, 'function leaveScreen(')).toContain('return performSettingsExit()');
    expect(bodyOf(settings, 'function performSettingsExit(')).toContain(
      'return sgrouter.goBack() = true',
    );
  });
});
