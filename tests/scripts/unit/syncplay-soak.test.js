import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  analyzeFolder,
  analyzeLines,
  analyzeRun,
  defaultRecordName,
  attemptStep,
  hostRecord,
  outFolderRefusal,
  outFolderTrackedRefusal,
  pairOptions,
  pairRefusal,
  parseConsole,
  parseStepsFile,
  runMakeup,
  runOptions,
  serverIdentity,
  settledReading,
  shouldRunBranch,
  sleepUnless,
  signInRefusal,
  unlikeWarnings,
} from '../../../scripts/syncplay-soak.js';

const sample = path.join(import.meta.dirname, 'fixtures/syncplay-soak/sample');

describe('options', () => {
  it('needs a label and an out folder', () => {
    expect(() => runOptions(['--out', 'x'])).toThrow(/--label/);
    expect(() => runOptions(['--label', 'a'])).toThrow(/--out/);
  });

  it('defaults to 300 rounds and seed 1', () => {
    expect(runOptions(['--label', 'a', '--out', 'x'])).toEqual({
      label: 'a',
      out: 'x',
      rounds: 300,
      seed: 1,
      steps: undefined,
    });
  });

  it('refuses a rounds value that is not a whole number', () => {
    expect(() => runOptions(['--label', 'a', '--out', 'x', '--rounds', 'many'])).toThrow(/rounds/);
  });

  it('reads the steps file as one trimmed comma list', () => {
    expect(parseStepsFile(' seek , pause,\n resume \n')).toBe('seek,pause,resume');
    const o = runOptions(['--label', 'a', '--out', 'x', '--steps-file', 's.txt'], () => 'a, b');
    expect(o.steps).toBe('a,b');
  });

  it('pair needs a base and passes the rest on', () => {
    expect(() => pairOptions(['--out', 'x'])).toThrow(/--base/);
    expect(pairOptions(['--base', 'origin/main', '--out', 'x', '--rounds', '5'])).toMatchObject({
      base: 'origin/main',
      out: 'x',
      rounds: 5,
    });
  });
});

describe('pairRefusal', () => {
  it('refuses a dirty tree and a detached HEAD', () => {
    expect(pairRefusal({ porcelain: ' M a.js\n', branch: 'x' })).toMatch(/dirty/);
    expect(pairRefusal({ porcelain: '', branch: '\n' })).toMatch(/detached/);
  });

  it('allows a clean tree on a branch', () => {
    expect(pairRefusal({ porcelain: '', branch: 'feat/x\n' })).toBeNull();
  });
});

describe('settledReading', () => {
  const readings = (...counts) => {
    let i = 0;
    return async () => ({ transcodeFiles: counts[Math.min(i++, counts.length - 1)] });
  };
  const waits = () => {
    const calls = [];
    return { calls, wait: async (ms) => calls.push(ms) };
  };

  it('does not wait for a folder that is already empty', async () => {
    const w = waits();
    expect((await settledReading(readings(0), w.wait)).transcodeFiles).toBe(0);
    expect(w.calls).toEqual([]);
  });

  it('reads again after the server clears a file', async () => {
    const w = waits();
    expect((await settledReading(readings(1, 0), w.wait)).transcodeFiles).toBe(0);
    expect(w.calls).toHaveLength(1);
  });

  it('returns the count after the whole wait when files stay', async () => {
    const w = waits();
    expect((await settledReading(readings(2), w.wait)).transcodeFiles).toBe(2);
    expect(w.calls.reduce((a, b) => a + b, 0)).toBe(30000);
  });

  it('returns the last reading at once when stopped', async () => {
    const w = waits();
    expect((await settledReading(readings(2), w.wait, () => true)).transcodeFiles).toBe(2);
    expect(w.calls).toEqual([]);
  });
});

describe('defaultRecordName', () => {
  const f = (name, mtimeMs) => ({ name, mtimeMs });
  const rec = (seed, stamp) => `syncplay-stress-mix-seed${seed}-comparison-${stamp}.jsonl`;

  it('finds nothing in an empty folder', () => {
    expect(defaultRecordName([], 1, 1000)).toBeNull();
  });

  it('finds the one record written after the start', () => {
    expect(defaultRecordName([f(rec(1, 'a'), 2000)], 1, 1000)).toBe(rec(1, 'a'));
  });

  it('takes the newest of two written after the start', () => {
    const list = [f(rec(1, 'a'), 2000), f(rec(1, 'b'), 3000)];
    expect(defaultRecordName(list, 1, 1000)).toBe(rec(1, 'b'));
  });

  it('ignores records written before the start', () => {
    expect(defaultRecordName([f(rec(1, 'a'), 500)], 1, 1000)).toBeNull();
  });

  it("ignores another seed's record", () => {
    expect(defaultRecordName([f(rec(2, 'a'), 2000)], 1, 1000)).toBeNull();
  });
});

describe('sleepUnless', () => {
  const waits = () => {
    const calls = [];
    return { calls, wait: async (ms) => calls.push(ms) };
  };

  it('waits the whole time when never stopped', async () => {
    const w = waits();
    await sleepUnless(1000, () => false, { slice: 250, wait: w.wait });
    expect(w.calls.reduce((a, b) => a + b, 0)).toBe(1000);
  });

  it('returns after the first slice once stopped', async () => {
    const w = waits();
    await sleepUnless(1000, () => w.calls.length >= 1, { slice: 250, wait: w.wait });
    expect(w.calls).toEqual([250]);
  });

  it('returns at once when already stopped', async () => {
    const w = waits();
    await sleepUnless(1000, () => true, { slice: 250, wait: w.wait });
    expect(w.calls).toEqual([]);
  });
});

describe('outFolderRefusal', () => {
  it('allows a folder that does not exist or is empty', () => {
    expect(outFolderRefusal(null, '/runs/a')).toBeNull();
    expect(outFolderRefusal([], '/runs/a')).toBeNull();
  });

  it('refuses a folder that holds anything, naming it', () => {
    const r = outFolderRefusal(['record.jsonl'], '/runs/a');
    expect(r).toContain('/runs/a');
    expect(r).toContain('never deletes');
  });
});

describe('outFolderTrackedRefusal', () => {
  it('allows a folder outside the repository, or one git ignores', () => {
    expect(outFolderTrackedRefusal({ insideRepo: false, ignored: false })).toBeNull();
    expect(outFolderTrackedRefusal({ insideRepo: true, ignored: true })).toBeNull();
  });

  it('refuses a folder inside the repository that git does not ignore', () => {
    const r = outFolderTrackedRefusal({ insideRepo: true, ignored: false });
    expect(r).toContain('auth tokens');
    expect(r).toContain('.device-runs/');
  });
});

describe('attemptStep', () => {
  it('runs on a quiet host', () => {
    expect(attemptStep({ reasons: [], sawLockRefusal: false })).toBe('run');
    expect(attemptStep({ reasons: [], sawLockRefusal: true })).toBe('run');
  });

  it('refuses a busy host the first time', () => {
    expect(attemptStep({ reasons: ['x'], sawLockRefusal: false })).toBe('refuse');
  });

  it('waits on a busy host once the device lock has turned the run away', () => {
    expect(attemptStep({ reasons: ['x'], sawLockRefusal: true })).toBe('wait');
  });
});

describe('signInRefusal', () => {
  it('names the status or the error code, never the request', () => {
    expect(signInRefusal({ status: 401 })).toContain('(401)');
    expect(signInRefusal({ status: null, cause: { code: 'ECONNREFUSED' } })).toContain(
      '(ECONNREFUSED)',
    );
    expect(signInRefusal(new Error('POST http://192.0.2.1/x -> boom'))).not.toContain('192.0.2.1');
  });
});

describe('shouldRunBranch', () => {
  const ok = { code: 0, hasRecord: true, interrupted: false };
  it('runs the branch after a base run, even one that ended non-zero', () => {
    expect(shouldRunBranch(ok)).toBe(true);
    expect(shouldRunBranch({ ...ok, code: 1 })).toBe(true);
  });

  it('skips it after a refusal, an interruption or a missing record', () => {
    expect(shouldRunBranch({ ...ok, code: 3 })).toBe(false);
    expect(shouldRunBranch({ ...ok, interrupted: true })).toBe(false);
    expect(shouldRunBranch({ ...ok, hasRecord: false })).toBe(false);
  });
});

describe('analyze', () => {
  it('counts holds, chains, picks and catch-ups from the console', () => {
    const c = parseConsole(
      [
        'comparison wrote pause owner hold driftMs -120 byPick false',
        'comparison wrote pause owner hold driftMs -60 byPick false',
        'comparison wrote seek owner group driftMs 0 byPick false',
        'comparison wrote pause owner hold driftMs -300 byPick true',
        'comparison wrote seek owner catchUp driftMs 4 byPick false',
        'holds did not bring the member in step',
      ].join('\n'),
    );
    expect(c).toEqual({ holds: [120, 60], chains: [2], picks: 1, seeks: 1, spent: 1 });
  });

  it('prints the row analyze.py printed for the synthetic run', () => {
    expect(analyzeFolder(sample)).toBe(
      'sample 6 5 4 | 25% 50% | 2 1 1 1 | 3 90/120/120 1 3 1 1 | 2 | 6 | marks: unknown',
    );
  });

  it('appends the marks from host.json, or none', () => {
    const rec = '{"step":"seek","to":"playing","outcome":"ok","end":{"drift":0}}\n';
    expect(analyzeRun('r', rec, '', ['cpu-hog: yes'])).toMatch(/marks: cpu-hog: yes$/);
    expect(analyzeRun('r', rec, '', [])).toMatch(/marks: none$/);
  });
});

describe('unlike runs', () => {
  // Made-up ids: no real server's or film's.
  const SERVER = { id: 'aaaaaaaa11112222', version: '12.4.0' };
  const step = (name, film, playlistEntry) =>
    JSON.stringify({ step: name, end: { readAs: film, itemId: playlistEntry } });
  const record = (...lines) =>
    `${['{"step":"reset"}', ...lines, '{"note":"not a step"}'].join('\n')}\n`;
  const made = (name, over = {}) => ({
    name,
    steps: ['seek', 'pause'],
    films: ['film-one', 'film-two'],
    server: SERVER,
    ...over,
  });

  it('reads the steps in order, the films by their library id and the server', () => {
    const text = record(step('seek', 'film-two', 'p1'), step('pause', 'film-one', 'p2'));
    expect(runMakeup(text, SERVER)).toEqual({
      steps: ['seek', 'pause'],
      films: ['film-one', 'film-two'],
      server: SERVER,
    });
  });

  it('reads a part the files do not hold as unknown', () => {
    const text = record('{"step":"seek","end":{"itemId":"p1"}}');
    expect(runMakeup(text, undefined)).toEqual({ steps: ['seek'], films: null, server: null });
    expect(runMakeup(text, { id: 'aaaaaaaa11112222', version: null }).server).toBeNull();
    expect(runMakeup(text, { id: null, version: '12.4.0' }).server).toBeNull();
  });

  it('keeps the id and the version of the sign-in, and nothing else of it', () => {
    const session = {
      serverUrl: 'http://192.168.1.50:8096',
      serverName: 'a name',
      token: 'a token',
      serverId: SERVER.id,
      serverVersion: SERVER.version,
    };
    expect(serverIdentity(session)).toEqual(SERVER);
    expect(serverIdentity({ serverId: SERVER.id, serverVersion: '' })).toEqual({
      id: SERVER.id,
      version: null,
    });
  });

  it('writes a host.json that analyze reads the server back from', () => {
    const session = { serverUrl: 'http://192.168.1.50:8096', token: 'a token' };
    const host = hostRecord({
      label: 'a',
      commit: 'c0ffee',
      branch: 'main',
      session: { ...session, serverId: SERVER.id, serverVersion: SERVER.version },
      start: { phase: 'start' },
      end: { phase: 'end' },
      marks: [],
    });
    expect(Object.keys(host)).toEqual([
      'label',
      'commit',
      'branch',
      'server',
      'start',
      'end',
      'marks',
    ]);
    expect(JSON.stringify(host)).not.toMatch(/192\.168|a token/);
    const text = record(step('seek', 'film-one', 'p1'));
    expect(runMakeup(text, JSON.parse(JSON.stringify(host)).server).server).toEqual(SERVER);
  });

  it('says nothing on two runs alike, or on one run alone', () => {
    expect(unlikeWarnings([made('a'), made('b')])).toEqual([]);
    expect(unlikeWarnings([made('a', { films: null, server: null })])).toEqual([]);
  });

  it('says nothing when only the playlist entries differ', () => {
    const a = runMakeup(record(step('seek', 'film-one', 'p1')), SERVER);
    const b = runMakeup(record(step('seek', 'film-one', 'p9')), SERVER);
    expect(
      unlikeWarnings([
        { name: 'a', ...a },
        { name: 'b', ...b },
      ]),
    ).toEqual([]);
  });

  it('warns on other steps, and on the same steps in another order', () => {
    expect(unlikeWarnings([made('a'), made('b', { steps: ['seek'] })])).toEqual([
      'WARNING: not the same steps: a (2 steps) | b (1 steps)',
    ]);
    expect(unlikeWarnings([made('a'), made('b', { steps: ['pause', 'seek'] })])).toEqual([
      'WARNING: not the same steps: a (2 steps) | b (2 steps)',
    ]);
  });

  it('warns on other films, naming which runs share them', () => {
    const other = { films: ['film-nine', 'film-two'] };
    expect(unlikeWarnings([made('a'), made('b', other), made('c')])).toEqual([
      'WARNING: not the same films: a, c (film-one and film-two) | b (film-nin and film-two)',
    ]);
  });

  it('warns on another server, by its id or by its version', () => {
    const upgraded = { server: { ...SERVER, version: '12.5.0' } };
    expect(unlikeWarnings([made('a'), made('b', upgraded)])).toEqual([
      'WARNING: not the same server: a (Jellyfin 12.4.0, id aaaaaaaa) | b (Jellyfin 12.5.0, id aaaaaaaa)',
    ]);
    const another = { server: { ...SERVER, id: 'bbbbbbbb33334444' } };
    expect(unlikeWarnings([made('a'), made('b', another)])).toEqual([
      'WARNING: not the same server: a (Jellyfin 12.4.0, id aaaaaaaa) | b (Jellyfin 12.4.0, id bbbbbbbb)',
    ]);
  });

  it('reads a run with no server as unknown, never as the same', () => {
    expect(unlikeWarnings([made('a'), made('b', { server: null })])).toEqual([
      'WARNING: server unknown (not recorded) for: b',
    ]);
    expect(unlikeWarnings([made('a', { server: null }), made('b', { server: null })])).toEqual([
      'WARNING: server unknown (not recorded) for: a, b',
    ]);
  });

  it('prints the warnings after the rows, naming each run by its folder', () => {
    const lines = analyzeLines([sample, sample]);
    expect(lines).toHaveLength(5);
    expect(lines[1]).toBe(analyzeFolder(sample));
    expect(lines.slice(3)).toEqual([
      `WARNING: films unknown (not recorded) for: ${sample}, ${sample}`,
      `WARNING: server unknown (not recorded) for: ${sample}, ${sample}`,
    ]);
    expect(analyzeLines([sample])).toHaveLength(2);
  });
});
