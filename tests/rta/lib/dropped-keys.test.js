/**
 * Pins the app side of the dropped-key count to the harness side: a rename on either side, or a
 * fourth drop site that skips the counter, fails here without a device.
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
        if (l === 'sgrouter.goBack()' && lines[i + 1] === 'return true') {
          offenders.push(`${path.relative(root, file)}:${i + 1}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });
});
