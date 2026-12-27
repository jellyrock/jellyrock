import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  CPU_HOG_PCPU,
  TRANSCODE_MARKER_FILES,
  isThisMachine,
  marks,
  parseTop,
  parseSessions,
  parseTasks,
  probeHost,
  refusals,
  shellQuote,
} from '../../../scripts/lib/host-probe.js';

const reading = (over = {}) => ({
  phase: 'start',
  at: '2026-01-01T00:00:00.000Z',
  cores: 4,
  loadAvg: [0.5, 0.5, 0.5],
  topCpu: [],
  transcodeFiles: 0,
  clockSynchronized: true,
  playingSessions: [],
  runningTasks: [],
  tasks: [],
  ...over,
});

describe('isThisMachine', () => {
  const interfaces = {
    eth0: [{ address: '192.0.2.3' }],
    lo: [{ address: '127.0.0.1' }, { address: '::1' }],
  };

  it("accepts localhost, loopback and this machine's own address", () => {
    expect(isThisMachine('http://localhost:8096', interfaces)).toBe(true);
    expect(isThisMachine('http://127.0.0.1:8096', interfaces)).toBe(true);
    expect(isThisMachine('http://[::1]:8096', interfaces)).toBe(true);
    expect(isThisMachine('http://192.0.2.3:8103', interfaces)).toBe(true);
  });

  it('refuses any other host', () => {
    expect(isThisMachine('http://192.0.2.99:8096', interfaces)).toBe(false);
    expect(isThisMachine('https://demo.jellyfin.org/stable', interfaces)).toBe(false);
  });
});

describe('shellQuote', () => {
  it('wraps a plain path in single quotes', () => {
    expect(shellQuote('/some/transcodes')).toBe("'/some/transcodes'");
  });

  it('keeps a space inside the one word', () => {
    expect(shellQuote('/some dir/transcodes')).toBe("'/some dir/transcodes'");
  });

  it("writes an embedded single quote as '\\''", () => {
    expect(shellQuote("/it's/here")).toBe("'/it'\\''s/here'");
  });
});

describe('parsers', () => {
  const frame = (n) => `top - 22:00:0${n} up 1 day,  2 users,  load average: 1.00, 1.00, 1.00
Tasks: 10 total,   1 running
%Cpu(s):  4.7 us,  8.5 sy

    PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND
    ${n}1 someone   20   0    5964   4952   2968 R ${n}9.2   0.0   0:00.20 top
    ${n}2 someone   20   0 5435476 382344  79228 S ${n}5.5   1.2 264:47.25 busy-loop
    ${n}3 someone   20   0 2992496 223244 114668 R  3.9   0.7   4:44.02 Made Up Proc
`;

  it('parseTop reads the last frame, leaves out top itself and keeps spaced commands', () => {
    expect(parseTop(frame(1) + frame(2))).toEqual([
      { pid: 22, pcpu: 25.5, comm: 'busy-loop' },
      { pid: 23, pcpu: 3.9, comm: 'Made Up Proc' },
    ]);
    expect(parseTop(frame(2), 1)).toHaveLength(1);
  });

  it('parseTop reads null when the header lacks the columns', () => {
    expect(parseTop('top - x\n\n  PID USER S COMMAND\n 1 a b c\n')).toBeNull();
    expect(parseTop('nothing useful')).toBeNull();
  });

  it('parseSessions keeps only sessions with something playing', () => {
    expect(
      parseSessions([
        { Client: 'A', DeviceName: 'tv', NowPlayingItem: { Id: 'x' } },
        { Client: 'B', DeviceName: 'idle' },
      ]),
    ).toEqual([{ client: 'A', deviceName: 'tv' }]);
    expect(parseSessions(null)).toEqual([]);
  });

  it('parseTasks names the running tasks and every last end', () => {
    expect(
      parseTasks([
        { Name: 'Scan', State: 'Running' },
        {
          Name: 'Clean',
          State: 'Idle',
          LastExecutionResult: { EndTimeUtc: '2026-01-01T00:00:01Z' },
        },
      ]),
    ).toEqual({
      runningTasks: ['Scan'],
      tasks: [
        { name: 'Scan', endedAt: null },
        { name: 'Clean', endedAt: '2026-01-01T00:00:01Z' },
      ],
    });
  });
});

describe('refusals', () => {
  it('has none for a quiet host', () => {
    expect(refusals(reading())).toEqual([]);
  });

  it('refuses a transcode folder that is not named or readable', () => {
    const r = refusals(reading({ transcodeFiles: null }));
    expect(r).toHaveLength(1);
    expect(r[0]).toContain('RTA_TRANSCODE_DIR');
  });

  it('refuses a non-empty transcode folder, with the count and the clear command', () => {
    const r = refusals(reading({ transcodeFiles: 848 }), '/some/transcodes');
    expect(r).toHaveLength(1);
    expect(r[0]).toContain('holds 848 files.');
    expect(refusals(reading({ transcodeFiles: 1 }))[0]).toContain('holds 1 file.');
    expect(r[0]).toContain("find '/some/transcodes' -mindepth 1 -delete");
  });

  it('refuses while something is playing, naming it', () => {
    const r = refusals(reading({ playingSessions: [{ client: 'Roku', deviceName: 'Stick' }] }));
    expect(r[0]).toContain('Roku on Stick');
  });

  it('refuses when the server did not answer', () => {
    expect(refusals(reading({ playingSessions: null, serverError: 'status 500' }))[0]).toContain(
      'did not answer',
    );
  });

  it('does not refuse for load, hogs, tasks or the clock', () => {
    const busy = reading({
      loadAvg: [99, 99, 99],
      topCpu: [{ pid: 1, pcpu: 100, comm: 'yes' }],
      runningTasks: ['Scan'],
      clockSynchronized: false,
    });
    expect(refusals(busy)).toEqual([]);
  });
});

describe('marks', () => {
  const quiet = {
    start: reading(),
    end: reading({ phase: 'end', at: '2026-01-01T01:00:00.000Z' }),
  };
  it('has none for a quiet run', () => {
    expect(marks(quiet)).toEqual([]);
  });

  it('marks a leftover transcode file', () => {
    const m = marks({ ...quiet, end: { ...quiet.end, transcodeFiles: 3 } });
    expect(m).toHaveLength(1);
    expect(m[0]).toBe('leftover-transcode: 3 files left after this run');
    const one = marks({ ...quiet, end: { ...quiet.end, transcodeFiles: 1 } });
    expect(one[0]).toBe('leftover-transcode: 1 file left after this run');
  });

  it('marks a task running at a reading, or ended between them', () => {
    expect(marks({ ...quiet, start: reading({ runningTasks: ['Scan'] }) })[0]).toMatch(
      /server-task: Scan/,
    );
    const ended = marks({
      ...quiet,
      end: { ...quiet.end, tasks: [{ name: 'Clean', endedAt: '2026-01-01T00:30:00Z' }] },
    });
    expect(ended[0]).toMatch(/server-task: Clean/);
    const before = marks({
      ...quiet,
      end: { ...quiet.end, tasks: [{ name: 'Old', endedAt: '2025-12-31T00:00:00Z' }] },
    });
    expect(before).toEqual([]);
  });

  it('marks an unsynchronized clock', () => {
    expect(marks({ ...quiet, end: { ...quiet.end, clockSynchronized: false } })).toEqual([
      'clock-unsynchronized',
    ]);
  });

  it("marks a stray hog but not the soak's own processes", () => {
    const hog = { pid: 7, pcpu: CPU_HOG_PCPU, comm: 'yes' };
    expect(marks({ ...quiet, start: reading({ topCpu: [hog] }) })[0]).toMatch(/cpu-hog: yes/);
    const own = [
      { pid: 1, pcpu: 300, comm: 'jellyfin' },
      { pid: 2, pcpu: 300, comm: 'ffmpeg' },
    ];
    expect(marks({ ...quiet, start: reading({ topCpu: own }) })).toEqual([]);
  });

  it('marks a Node hog, which is never the soak: its test run is over at both readings', () => {
    for (const comm of ['node', 'node-MainThread']) {
      const hog = { pid: 3, pcpu: 112, comm };
      expect(marks({ ...quiet, end: { ...quiet.end, topCpu: [hog] } })).toEqual([
        `cpu-hog: ${comm} (pid 3, 112%)`,
      ]);
    }
  });

  it('names each reading that could not be taken, once, with its reason', () => {
    const blind = {
      cpuError: 'top failed',
      clockSynchronized: null,
      transcodeFiles: null,
      transcodeError: 'EACCES',
      playingSessions: null,
      runningTasks: null,
      serverError: 'status 403',
    };
    const m = marks({
      start: reading(blind),
      end: reading({ ...blind, phase: 'end', at: '2026-01-01T01:00:00.000Z' }),
    });
    expect(m).toEqual([
      'unread: processes (top failed), clock, transcode folder (EACCES), sessions (status 403), tasks (status 403)',
    ]);
  });

  it('names a reading that failed at only one phase', () => {
    const m = marks({ ...quiet, end: { ...quiet.end, clockSynchronized: null } });
    expect(m).toEqual(['unread: clock']);
  });

  it('marks a load average at or above the core count', () => {
    const m = marks({ ...quiet, end: { ...quiet.end, loadAvg: [4, 1, 1] } });
    expect(m[0]).toMatch(/^load:/);
    expect(marks({ ...quiet, end: { ...quiet.end, loadAvg: [3.9, 1, 1] } })).toEqual([]);
  });
});

describe('probeHost', () => {
  let server;
  let dir;
  let mode = 'ok';
  let base;
  const hang = new Set();
  const topText = `top - 22:00:02 up 1 day,  2 users,  load average: 1.00, 1.00, 1.00

    PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND
    22 someone   20   0 5435476 382344  79228 S 25.5   1.2 264:47.25 busy-loop
`;
  const exec = async (cmd) => (cmd === 'top' ? topText : 'yes\n');

  beforeEach(async () => {
    mode = 'ok';
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-probe-'));
    server = http.createServer((req, res) => {
      if (mode === 'hang') {
        hang.add(res);
        return;
      }
      if (mode === '500') {
        res.statusCode = 500;
        res.end('no');
        return;
      }
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/Sessions') {
        res.end(JSON.stringify([{ Client: 'A', DeviceName: 'tv', NowPlayingItem: {} }]));
      } else {
        res.end(JSON.stringify([{ Name: 'Scan', State: 'Running' }]));
      }
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  afterEach(async () => {
    for (const res of hang) res.destroy();
    hang.clear();
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('reads the server and the transcode folder', async () => {
    fs.writeFileSync(path.join(dir, 'a.ts'), '');
    const r = await probeHost({
      serverUrl: base,
      token: 't',
      transcodeDir: dir,
      phase: 'start',
      exec,
    });
    expect(r.phase).toBe('start');
    expect(r.transcodeFiles).toBe(1);
    expect(r.playingSessions).toEqual([{ client: 'A', deviceName: 'tv' }]);
    expect(r.runningTasks).toEqual(['Scan']);
    expect(r.cores).toBeGreaterThan(0);
    expect(r.topCpu).toEqual([{ pid: 22, pcpu: 25.5, comm: 'busy-loop' }]);
    expect(r.clockSynchronized).toBe(true);
  });

  it('reads the process list and the clock as unread when the commands fail', async () => {
    const r = await probeHost({ transcodeDir: dir, exec: async () => null });
    expect(r.topCpu).toBeNull();
    expect(r.cpuError).toBe('top failed');
    expect(r.clockSynchronized).toBeNull();
  });

  it('runs the real commands and still resolves', async () => {
    const r = await probeHost({ transcodeDir: dir });
    expect(Array.isArray(r.topCpu) || r.cpuError !== undefined).toBe(true);
  });

  it('reads null for the server fields when it answers 500', async () => {
    mode = '500';
    const r = await probeHost({ serverUrl: base, transcodeDir: dir, exec });
    expect(r.playingSessions).toBeNull();
    expect(r.serverError).toBe('status 500');
  });

  it('resolves inside the timeout when the server never answers', async () => {
    mode = 'hang';
    const started = Date.now();
    const r = await probeHost({ serverUrl: base, transcodeDir: dir, timeoutMs: 300, exec });
    expect(Date.now() - started).toBeLessThan(3000);
    expect(r.playingSessions).toBeNull();
  });

  it("leaves the server's own marker out of the transcode count", async () => {
    fs.writeFileSync(path.join(dir, TRANSCODE_MARKER_FILES[0]), '');
    expect((await probeHost({ serverUrl: base, transcodeDir: dir, exec })).transcodeFiles).toBe(0);
    fs.writeFileSync(path.join(dir, 'seg0.ts'), '');
    expect((await probeHost({ serverUrl: base, transcodeDir: dir, exec })).transcodeFiles).toBe(1);
  });

  it('reads null for a missing or unset transcode folder', async () => {
    const missing = await probeHost({
      serverUrl: base,
      transcodeDir: path.join(dir, 'nope'),
      exec,
    });
    expect(missing.transcodeFiles).toBeNull();
    expect(missing.transcodeError).toBeDefined();
    expect((await probeHost({ serverUrl: base, exec })).transcodeFiles).toBeNull();
  });
});
