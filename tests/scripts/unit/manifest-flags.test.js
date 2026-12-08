// Invariants between the committed manifest's `bs_const` flags.
//
// `perfTiming` (log lines and clocks) nests inside `readiness` (the ledger and its RTA
// signal) in `source/utils/screenReadiness.bs`, so a manifest with timing on and
// tracking off would emit nothing. `readiness` is also a dev flag, so the release
// hardener must force it off.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

/** Parse a manifest body's `bs_const=` line into a Map of name to string value. */
function parseBsConst(body) {
  const line = body.split(/\r?\n/).find((l) => l.startsWith('bs_const='));
  const consts = new Map();
  if (!line) return consts;
  for (const pair of line.slice('bs_const='.length).split(';')) {
    if (!pair.trim()) continue;
    const [key, value] = pair.split('=');
    consts.set(key.trim(), (value || '').trim());
  }
  return consts;
}

/** The invariant: why it fails, or `null` when the flags agree. */
function flagProblem(consts) {
  if (!consts.has('readiness')) return 'readiness is not declared';
  if (consts.get('perfTiming') === 'true' && consts.get('readiness') !== 'true') {
    return 'perfTiming=true needs readiness=true';
  }
  return null;
}

describe('manifest bs_const flags', () => {
  it('the committed manifest declares readiness and keeps timing inside it', () => {
    const consts = parseBsConst(readFileSync('manifest', 'utf8'));
    expect(flagProblem(consts)).toBeNull();
  });

  it('rejects perfTiming=true with readiness=false', () => {
    const consts = parseBsConst('bs_const=debug=false;perfTiming=true;readiness=false\n');
    expect(flagProblem(consts)).toMatch(/perfTiming=true needs readiness=true/);
  });

  it('rejects a manifest that does not declare readiness', () => {
    const consts = parseBsConst('bs_const=debug=false;perfTiming=true\n');
    expect(flagProblem(consts)).toMatch(/not declared/);
  });

  it('the release hardener forces readiness off', () => {
    const src = readFileSync('scripts/harden-prod-manifest.js', 'utf8');
    const match = src.match(/const FORCED_OFF = \[([^\]]*)\]/);
    expect(match).not.toBeNull();
    expect(match[1]).toMatch(/'readiness'/);
  });
});
