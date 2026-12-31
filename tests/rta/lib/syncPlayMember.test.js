/**
 * Hardware-free gate on the scripted SyncPlay member: what it reads off its socket, and the body
 * of each request it sends. The server ignores a `Ready` that names no playlist item, so a member
 * that lost that id would leave every wait open.
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';

const postJson = vi.fn();
vi.mock('./jellyfin.js', () => ({
  postJson: (...a) => postJson(...a),
  tokenHeader: (token) => ({ Authorization: `token ${token}` }),
}));

const { openMember, sessionSocketUrl, TICKS_PER_MS } = await import('./syncPlayMember.js');

const session = { serverUrl: 'http://server:8096', token: 't0k' };
let sockets;

class FakeSocket {
  constructor(url) {
    this.url = url;
    this.sent = [];
    this.closed = false;
    sockets.push(this);
    queueMicrotask(() => this.onopen?.());
  }

  send(text) {
    this.sent.push(JSON.parse(text));
  }

  close() {
    this.closed = true;
  }

  receive(message) {
    this.onmessage({ data: JSON.stringify(message) });
  }
}

const queueFrame = (playlist, index) => ({
  MessageType: 'SyncPlayGroupUpdate',
  Data: { Type: 'PlayQueue', Data: { Playlist: playlist, PlayingItemIndex: index } },
});

async function open(log) {
  const member = await openMember(session, { name: 'other', deviceId: 'device-1', log });
  return { member, socket: sockets.at(-1) };
}

describe('openMember', () => {
  beforeEach(() => {
    sockets = [];
    postJson.mockReset();
    postJson.mockResolvedValue({});
    vi.stubGlobal('WebSocket', FakeSocket);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('opens the session socket of its own device', async () => {
    const { socket } = await open();
    expect(socket.url).toBe('ws://server:8096/socket?ApiKey=t0k&deviceId=device-1');
  });

  it('names the token as the server reads it: api_key on 10.7, ApiKey from 10.8', () => {
    const on = (serverVersion) => sessionSocketUrl({ ...session, serverVersion }, 'device-1');
    expect(on('10.7.7')).toBe('ws://server:8096/socket?api_key=t0k&deviceId=device-1');
    expect(on('10.8.13')).toBe('ws://server:8096/socket?ApiKey=t0k&deviceId=device-1');
    expect(on('12.4.0')).toBe('ws://server:8096/socket?ApiKey=t0k&deviceId=device-1');
  });

  it("keeps the group's playing playlist item from each queue update", async () => {
    const { member, socket } = await open();
    expect(member.playlistItemId).toBeNull();
    socket.receive(queueFrame([{ PlaylistItemId: 'p1' }, { PlaylistItemId: 'p2' }], 1));
    expect(member.playlistItemId).toBe('p2');
  });

  it('logs each command with its times in ms, and each state update', async () => {
    const rows = [];
    const { socket } = await open((row) => rows.push(row));
    socket.receive({
      MessageType: 'SyncPlayCommand',
      Data: {
        Command: 'Pause',
        PositionTicks: 1500 * TICKS_PER_MS,
        When: '2026-01-01T00:00:02.000Z',
        EmittedAt: '2026-01-01T00:00:01.000Z',
      },
    });
    socket.receive({
      MessageType: 'SyncPlayGroupUpdate',
      Data: { Type: 'StateUpdate', Data: { State: 'Waiting', Reason: 'Buffer' } },
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      kind: 'command',
      who: 'other',
      command: 'Pause',
      positionMs: 1500,
      whenMs: Date.parse('2026-01-01T00:00:02.000Z'),
      emittedMs: Date.parse('2026-01-01T00:00:01.000Z'),
    });
    expect(rows[1]).toMatchObject({
      kind: 'state',
      who: 'other',
      state: 'Waiting',
      reason: 'Buffer',
    });
  });

  it('answers a forced keep-alive, and ignores a frame that is not JSON', async () => {
    const { socket } = await open();
    socket.receive({ MessageType: 'ForceKeepAlive', Data: 30 });
    expect(socket.sent).toEqual([{ MessageType: 'KeepAlive' }]);
    expect(() => socket.onmessage({ data: 'not json' })).not.toThrow();
  });

  it("a Ready names the group's playlist item, its position in ticks and its time", async () => {
    const rows = [];
    const { member, socket } = await open((row) => rows.push(row));
    socket.receive(queueFrame([{ PlaylistItemId: 'p1' }], 0));
    await member.ask('Ready', { positionMs: 120000.4, isPlaying: false });
    expect(postJson).toHaveBeenCalledTimes(1);
    const [url, headers, body] = postJson.mock.calls[0];
    expect(url).toBe('http://server:8096/SyncPlay/Ready');
    expect(headers).toMatchObject({ Authorization: 'token t0k' });
    expect(body).toMatchObject({
      PositionTicks: 120000 * TICKS_PER_MS,
      IsPlaying: false,
      PlaylistItemId: 'p1',
    });
    expect(Number.isNaN(Date.parse(body.When)), 'When is a time').toBe(false);
    expect(rows.at(-1)).toMatchObject({ kind: 'sent', request: 'Ready', positionMs: 120000 });
  });

  it('a request with no position sends an empty body', async () => {
    const { member } = await open();
    await member.ask('Pause');
    expect(postJson.mock.calls[0][2]).toEqual({});
  });

  it('close ends the socket', async () => {
    const { member, socket } = await open();
    member.close();
    expect(socket.closed).toBe(true);
  });

  const seekCommand = (positionMs) => ({
    MessageType: 'SyncPlayCommand',
    Data: {
      Command: 'Seek',
      PositionTicks: positionMs * TICKS_PER_MS,
      When: '2026-01-01T00:00:02.000Z',
      EmittedAt: '2026-01-01T00:00:01.000Z',
    },
  });

  it('answers a group Seek with a Ready at its point only while it is told to', async () => {
    const { member, socket } = await open();
    socket.receive(queueFrame([{ PlaylistItemId: 'p1' }], 0));
    socket.receive(seekCommand(60000));
    expect(postJson).not.toHaveBeenCalled();

    member.answerSeeks(true);
    socket.receive(seekCommand(57600));
    await vi.waitFor(() => expect(postJson).toHaveBeenCalledTimes(1));
    const [url, , body] = postJson.mock.calls[0];
    expect(url).toBe('http://server:8096/SyncPlay/Ready');
    expect(body).toMatchObject({
      PositionTicks: 57600 * TICKS_PER_MS,
      IsPlaying: false,
      PlaylistItemId: 'p1',
    });

    member.answerSeeks(false);
    socket.receive(seekCommand(30000));
    expect(postJson).toHaveBeenCalledTimes(1);
  });

  it('logs a Ready it could not send for a Seek, and does not throw', async () => {
    const rows = [];
    const { member, socket } = await open((row) => rows.push(row));
    postJson.mockRejectedValue(new Error('the server refused'));
    member.answerSeeks(true);
    socket.receive(seekCommand(1000));
    await vi.waitFor(() =>
      expect(rows.find((r) => r.kind === 'error')).toMatchObject({
        who: 'other',
        request: 'Ready',
      }),
    );
  });
});
