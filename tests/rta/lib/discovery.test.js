import dgram from 'node:dgram';
import { afterEach, describe, expect, it } from 'vitest';
import { answerSearches, serversOnNetwork } from './discovery.js';

const open = [];

/** A server on this machine that answers the question with `reply`, or hears it and stays silent. */
async function server(reply) {
  const heard = [];
  const socket = dgram.createSocket('udp4');
  open.push(socket);
  socket.on('message', (question, from) => {
    heard.push(question.toString());
    if (reply) socket.send(JSON.stringify(reply), from.port, from.address);
  });
  await new Promise((resolve) => socket.bind(0, '127.0.0.1', resolve));
  return { heard, port: socket.address().port };
}

afterEach(() => open.splice(0).forEach((socket) => socket.close()));

describe('serversOnNetwork', () => {
  const ask = (port) => serversOnNetwork({ ms: 200, address: '127.0.0.1', port });

  it("asks Jellyfin's question and returns what answers", async () => {
    const reply = { Address: 'http://192.0.2.1:8096', Id: 'abc', Name: 'Home' };
    const { heard, port } = await server(reply);
    expect(await ask(port)).toEqual([reply]);
    expect(heard).toEqual(['Who is JellyfinServer?']);
  });

  it('returns nothing when no server answers', async () => {
    const { heard, port } = await server();
    expect(await ask(port)).toEqual([]);
    expect(heard).toHaveLength(1);
  });

  it('returns nothing when this machine cannot send the question', async () => {
    // An IPv6 address on an IPv4 socket: the send fails at once, as a firewall's refusal does.
    const started = Date.now();
    expect(await serversOnNetwork({ ms: 5000, address: '::1' })).toEqual([]);
    expect(Date.now() - started).toBeLessThan(4000);
  });
});

describe('answerSearches', () => {
  it('answers a search with the server until it is closed', async () => {
    const server = { serverUrl: 'http://192.0.2.1:8096', serverId: 'abc', serverName: 'Home' };
    const answers = await answerSearches(server, { port: 0 });
    const ask = () => serversOnNetwork({ ms: 200, address: '127.0.0.1', port: answers.port });
    expect(await ask()).toEqual([{ Address: server.serverUrl, Id: 'abc', Name: 'Home' }]);
    expect(answers.heard()).toBe(1);
    answers.close();
    expect(await ask()).toEqual([]);
  });
});
