// Check the log manager's initialization site in fixtures and in the app.

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, SCENE_REL } from '../../../../scripts/lint/log-manager-init-check.js';

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), '..', '..', '..', '..', '..');

const GOOD_SCENE = `
import "pkg:/source/logging/Logger.bs"

sub init()
  ' a comment ahead of the call must not count as a statement
  #if debug
    log.initializeLogManager(["log_PrintTransport"], 4)
  #else
    log.initializeLogManager(["log_PrintTransport"], 2)
  #end if
  m.log = new log.Logger("JRScene")
  m.top.backgroundColor = m.global.constants.colorBackgroundPrimary
end sub
`;

/** Start from a scene that initializes its manager in the right place. */
function baseline(extraFiles = {}) {
  const files = new Map([[SCENE_REL, GOOD_SCENE], ...Object.entries(extraFiles)]);
  return { files, scene: GOOD_SCENE };
}

describe('rule 1 — exactly one initializeLogManager call site', () => {
  it('passes on the canonical shape', () => {
    expect(check(baseline())).toEqual([]);
  });

  it('flags a second call site (the JRScreen fallback shape)', () => {
    const problems = check(
      baseline({
        'components/JRScreen.bs': `
sub init()
  log.initializeLogManager(["log_PrintTransport"], 2)
end sub
`,
      }),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('components/JRScreen.bs');
    expect(problems[0]).toContain('second');
  });

  it('flags the manager going missing entirely', () => {
    const noInit = 'sub init()\n  m.log = new log.Logger("JRScene")\nend sub\n';
    const files = new Map([[SCENE_REL, noInit]]);
    const problems = check({ files, scene: noInit });
    expect(problems.some((p) => p.includes('no `log.initializeLogManager` call'))).toBe(true);
  });

  it('is not satisfied by a mention inside a comment', () => {
    const commentedOut = `
sub init()
  ' log.initializeLogManager(["log_PrintTransport"], 2)
  m.log = new log.Logger("JRScene")
end sub
`;
    const files = new Map([[SCENE_REL, commentedOut]]);
    const problems = check({ files, scene: commentedOut });
    expect(problems.some((p) => p.includes('no `log.initializeLogManager` call'))).toBe(true);
  });
});

describe('manager initialization is the first statement in init()', () => {
  it('flags moving the manager initialization after another statement', () => {
    const lateInit = `
sub init()
  m.log = new log.Logger("JRScene")
  log.initializeLogManager(["log_PrintTransport"], 2)
end sub
`;
    const files = new Map([[SCENE_REL, lateInit]]);
    const problems = check({ files, scene: lateInit });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('not the first statement');
    expect(problems[0]).toContain('new log.Logger');
  });

  it('tolerates comments and #if/#else scaffolding before the call', () => {
    expect(check(baseline())).toEqual([]);
  });
});

describe('logging after startup', () => {
  it('allows a bootstrap node to construct a Logger for later calls', () => {
    const problems = check(
      baseline({
        'source/utils/globals.bs': `
sub setGlobals()
  serverNode = CreateObject("roSGNode", "JellyfinServer")
  m.global.addFields({ server: serverNode })
end sub
`,
        'components/data/jellyfin/JellyfinServer.bs': `
sub init()
  m.log = new log.Logger("JellyfinServer")
end sub

sub reportReady()
  m.log.info("Ready")
end sub
`,
      }),
    );
    expect(problems).toEqual([]);
  });
});

describe('smoke — the real committed tree', () => {
  function collect(relDir, out) {
    for (const entry of readdirSync(join(REPO_ROOT, relDir))) {
      const rel = join(relDir, entry);
      if (statSync(join(REPO_ROOT, rel)).isDirectory()) {
        if (entry === 'roku_modules') continue;
        collect(rel, out);
      } else if (entry.endsWith('.bs')) {
        out.set(rel.split(sep).join('/'), readFileSync(join(REPO_ROOT, rel), 'utf8'));
      }
    }
    return out;
  }

  it('passes against the committed source', () => {
    const files = collect('components', new Map());
    collect('source', files);
    const problems = check({
      files,
      scene: readFileSync(join(REPO_ROOT, SCENE_REL), 'utf8'),
    });
    expect(problems).toEqual([]);
  });

  it('JRScreen.bs really has no initializeLogManager call', () => {
    const src = readFileSync(join(REPO_ROOT, 'components/JRScreen.bs'), 'utf8');
    expect(src).not.toContain('initializeLogManager');
  });
});
