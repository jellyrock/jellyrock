import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  appExitLine,
  findAppCrashes,
  keepFailedConsole,
  readAppCrashes,
  KEEP_FAILED_CONSOLES,
  pruneConsoles,
  startConsoleCapture,
  CONSOLE_RUN_STARTS,
  CONSOLE_CAPTURE_GAP,
} from '../../../../scripts/lib/console-capture.js';

let dir;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'console-capture-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const touch = (name, body, ageSeconds) => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, body);
  const t = new Date(Date.now() - ageSeconds * 1000);
  fs.utimesSync(file, t, t);
  return file;
};

describe('keepFailedConsole', () => {
  it('copies the console to a timestamped console-failed file beside it', () => {
    const src = touch('console.log', 'boom\n', 0);
    const kept = keepFailedConsole(src, { now: new Date('2026-11-07T12:34:56.789Z') });
    expect(kept).toBe(path.join(dir, 'console-failed-2026-11-07T12-34-56Z.log'));
    expect(fs.readFileSync(kept, 'utf8')).toBe('boom\n');
    expect(fs.readFileSync(src, 'utf8')).toBe('boom\n');
  });

  it('keeps only the newest `keep` copies and never deletes console.log', () => {
    const src = touch('console.log', 'now\n', 0);
    for (let i = 0; i < 4; i++) touch(`console-failed-old${i}.log`, 'old', 1000 + i);
    const kept = keepFailedConsole(src, { keep: 3, now: new Date('2026-11-07T00:00:00Z') });
    const left = fs.readdirSync(dir).sort();
    expect(left).toEqual([
      'console-failed-2026-11-07T00-00-00Z.log',
      'console-failed-old0.log',
      'console-failed-old1.log',
      'console.log',
    ]);
    expect(kept).toBe(path.join(dir, 'console-failed-2026-11-07T00-00-00Z.log'));
  });

  it('does not prune other console-*.log files', () => {
    const src = touch('console.log', 'x', 0);
    touch('console-server1.log', 'y', 5000);
    keepFailedConsole(src, { keep: 1 });
    expect(fs.existsSync(path.join(dir, 'console-server1.log'))).toBe(true);
  });

  it('returns null without throwing when there is nothing to copy', () => {
    expect(keepFailedConsole(path.join(dir, 'missing.log'))).toBeNull();
    expect(keepFailedConsole(undefined)).toBeNull();
  });

  it('has a small default limit', () => {
    expect(KEEP_FAILED_CONSOLES).toBeGreaterThan(0);
    expect(KEEP_FAILED_CONSOLES).toBeLessThan(20);
  });
});

describe('pruneConsoles', () => {
  it('still prunes console-*.log by default, whatever the name', () => {
    touch('console-a.log', 'a', 30);
    touch('console-b.log', 'b', 20);
    touch('console-failed-c.log', 'c', 10);
    touch('other.log', 'd', 40);
    pruneConsoles(dir, 2);
    expect(fs.readdirSync(dir).sort()).toEqual([
      'console-b.log',
      'console-failed-c.log',
      'other.log',
    ]);
  });
});

describe('appExitLine', () => {
  it('reads the title, id and code of an OS kill', () => {
    expect(
      appExitLine(
        "12-21 00:51:43.362 app  [scrpt.ctx.run.exit] UI: Exiting 'JellyRock run-1c0bed61', id 'dev', EXIT_SYSTEM_KILL, thrd 29004",
      ),
    ).toEqual({ title: 'JellyRock run-1c0bed61', id: 'dev', code: 'EXIT_SYSTEM_KILL' });
  });

  it('reads a Home exit', () => {
    const exit = appExitLine(
      "[scrpt.ctx.run.exit] UI: Exiting 'JellyRock run-ab12cd34', id 'dev', EXIT_USER_NAV, thrd 1",
    );
    expect(exit.code).toBe('EXIT_USER_NAV');
    expect(exit.title).toBe('JellyRock run-ab12cd34');
  });

  it('gives null for any other line', () => {
    for (const line of [
      "------ Running dev 'JellyRock run-1c0bed61' main ------",
      '',
      undefined,
      42,
    ]) {
      expect(appExitLine(line)).toBeNull();
    }
  });
});

describe('findAppCrashes', () => {
  const RELAUNCH = "------ Running dev 'JellyRock' main ------";
  const EXIT = "[scrpt.ctx.run.exit] UI: Exiting 'JellyRock', id 'dev', EXIT_USER_NAV";
  const CRASH =
    "'Dot' Operator attempted with invalid BrightScript Component or interface reference. (runtime error &hEC) in pkg:/components/ui/label/sizes/ScrollingLabelSmaller.brs(2)";

  it('ignores the debugger banner of a harness exit', () => {
    const text = [RELAUNCH, 'BrightScript Micro Debugger.', EXIT, RELAUNCH].join('\n');
    expect(findAppCrashes(text)).toEqual([]);
  });

  it('finds a crash in a closing app, ended by the exit', () => {
    const text = [RELAUNCH, CRASH, 'Backtrace:', 'Thread detached', EXIT, RELAUNCH].join('\n');
    expect(findAppCrashes(text)).toEqual([
      {
        error: CRASH,
        code: '&hec',
        location: 'pkg:/components/ui/label/sizes/ScrollingLabelSmaller.brs(2)',
        endedBy: 'exit',
      },
    ]);
  });

  it('gives endedBy null when nothing follows the crash but its backtrace', () => {
    const text = [RELAUNCH, CRASH, 'Backtrace:', '#0 Function init() As Void'].join('\n');
    expect(findAppCrashes(text)[0].endedBy).toBeNull();
  });

  it('gives endedBy relaunch for a crash followed by a relaunch and no exit', () => {
    const text = [RELAUNCH, CRASH, 'Backtrace:', RELAUNCH].join('\n');
    expect(findAppCrashes(text)[0].endedBy).toBe('relaunch');
  });

  it('ignores a previous run crash replayed before the first launch line', () => {
    const text = [
      CRASH,
      "[scrpt.ctx.run.exit] UI: Exiting 'JellyRock', id 'dev', EXIT_BRIGHTSCRIPT_CRASH",
      RELAUNCH,
      'ok',
    ].join('\n');
    expect(findAppCrashes(text)).toEqual([]);
  });

  it('gives [] for a runtime error with no launch line anywhere', () => {
    expect(findAppCrashes([CRASH, 'Backtrace:'].join('\n'))).toEqual([]);
  });

  it('ignores a replayed launch line and crash before the capture marker', () => {
    const text = [RELAUNCH, CRASH, 'Backtrace:', CONSOLE_RUN_STARTS, RELAUNCH, 'ok'].join('\n');
    expect(findAppCrashes(text)).toEqual([]);
  });

  it('still finds a crash after the launch that follows the marker', () => {
    const text = [RELAUNCH, 'old', CONSOLE_RUN_STARTS, RELAUNCH, CRASH, 'Backtrace:'].join('\n');
    expect(findAppCrashes(text).map((c) => c.code)).toEqual(['&hec']);
  });

  it('gives [] for a marker with no launch line after it', () => {
    expect(findAppCrashes([RELAUNCH, CRASH, CONSOLE_RUN_STARTS, CRASH].join('\n'))).toEqual([]);
  });

  it('returns [] for empty or non-string input', () => {
    expect(findAppCrashes('')).toEqual([]);
    expect(findAppCrashes(undefined)).toEqual([]);
  });
});

describe('readAppCrashes', () => {
  it('returns [] for a missing file', () => {
    expect(readAppCrashes(path.join(dir, 'nope.log'))).toEqual([]);
  });
});

describe('startConsoleCapture ready marker', () => {
  const QUIET = 300;
  const CAP = 3000;
  const fakeSocket = () => {
    const s = new EventEmitter();
    s.destroy = vi.fn();
    return s;
  };
  const start = (socket, file) =>
    startConsoleCapture({ host: 'h', file, connect: () => socket, log: () => {} });
  const read = (file) => fs.readFileSync(file, 'utf8');

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('stays pending while replay keeps arriving, then writes the marker after the quiet period', async () => {
    const file = path.join(dir, 'c.log');
    const s = fakeSocket();
    const cap = start(s, file);
    let done = false;
    cap.ready.then(() => (done = true));
    s.emit('connect');
    s.emit('data', 'replay1\n');
    await vi.advanceTimersByTimeAsync(QUIET - 50);
    s.emit('data', 'replay2\n');
    await vi.advanceTimersByTimeAsync(QUIET - 50);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(done).toBe(true);
    s.emit('data', 'live\n');
    expect(read(file)).toBe(`replay1\nreplay2\n\n${CONSOLE_RUN_STARTS}\nlive\n`);
  });

  it('resolves at the cap when data never stops', async () => {
    const file = path.join(dir, 'c.log');
    const s = fakeSocket();
    const cap = start(s, file);
    let done = false;
    cap.ready.then(() => (done = true));
    s.emit('connect');
    for (let t = 0; t < CAP + 400; t += 100) {
      s.emit('data', 'x\n');
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(done).toBe(true);
    expect(read(file).split(CONSOLE_RUN_STARTS).length).toBe(2);
  });

  it('does not write a second marker after a reconnect', async () => {
    const file = path.join(dir, 'c.log');
    const sockets = [fakeSocket(), fakeSocket()];
    const [first, second] = sockets;
    const cap = startConsoleCapture({
      host: 'h',
      file,
      connect: () => sockets.shift(),
      log: () => {},
    });
    first.emit('connect');
    await vi.advanceTimersByTimeAsync(QUIET + 10);
    await cap.ready;
    first.emit('close');
    await vi.advanceTimersByTimeAsync(1100);
    second.emit('connect');
    second.emit('data', 'replay\n');
    await vi.advanceTimersByTimeAsync(QUIET + 10);
    expect(read(file)).toBe(`\n${CONSOLE_RUN_STARTS}\n\n${CONSOLE_CAPTURE_GAP}\nreplay\n`);
    cap.close();
  });

  it('resolves at once when the file cannot be written', async () => {
    const file = path.join(dir, 'missing-dir-is-a-file', 'x', 'c.log');
    fs.writeFileSync(path.join(dir, 'missing-dir-is-a-file'), '');
    const cap = start(fakeSocket(), file);
    await expect(cap.ready).resolves.toBeUndefined();
  });

  it('resolves at once, with the marker, when close() comes before connect', async () => {
    const file = path.join(dir, 'c.log');
    const cap = start(fakeSocket(), file);
    cap.close();
    await expect(cap.ready).resolves.toBeUndefined();
    expect(read(file)).toBe(`\n${CONSOLE_RUN_STARTS}\n`);
  });

  it('resolves at once when connect throws', async () => {
    const file = path.join(dir, 'c.log');
    const cap = startConsoleCapture({
      host: 'h',
      file,
      connect: () => {
        throw new Error('nope');
      },
      log: () => {},
    });
    await expect(cap.ready).resolves.toBeUndefined();
    expect(read(file)).toContain(CONSOLE_RUN_STARTS);
  });
});

describe('startConsoleCapture in a real process', () => {
  const modulePath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../../../scripts/lib/console-capture.js',
  );

  // Fake timers hide `unref`, so this runs the capture in its own Node process. The device is
  // not in the process's event loop, so the server is unref'd: once the socket closes, only
  // the capture's own timers can keep Node alive until `ready` settles.
  it('settles ready and exits 0 when the console closes during the replay window', () => {
    const file = path.join(dir, 'c.log');
    const script = path.join(dir, 'child.mjs');
    fs.writeFileSync(
      script,
      `import net from 'node:net';
const { startConsoleCapture } = await import(${JSON.stringify(pathToFileURL(modulePath).href)});
const server = net.createServer((s) => {
  s.write('replayed line\\n');
  setTimeout(() => s.destroy(), 100);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
server.unref();
const port = server.address().port;
const cap = startConsoleCapture({
  host: '127.0.0.1',
  file: ${JSON.stringify(file)},
  connect: (h) => net.connect({ host: h, port }),
  log: () => {},
});
await cap.ready;
console.log('ready settled');
cap.close();
`,
    );
    const r = spawnSync(process.execPath, [script], { encoding: 'utf8', timeout: 20000 });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('ready settled');
    expect(fs.readFileSync(file, 'utf8')).toContain(CONSOLE_RUN_STARTS);
  });
});
