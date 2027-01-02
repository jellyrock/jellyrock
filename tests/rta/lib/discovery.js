/**
 * Jellyfin's search of the local network: a client broadcasts a question, and each server that
 * hears it answers with its address. JellyRock asks it in `ServerDiscoveryTask`.
 */
import dgram from 'node:dgram';

const PORT = 7359;
const QUESTION = 'Who is JellyfinServer?';

/**
 * The servers that answer a search from this machine within `ms`, as Jellyfin describes them
 * (`{ Address, Id, Name }`). A test whose list of servers must be its own asks this first. A
 * machine that may not broadcast, such as CI's runner, finds none, so the test runs there and
 * its own checks decide.
 */
export async function serversOnNetwork({
  ms = 1500,
  address = '255.255.255.255',
  port = PORT,
} = {}) {
  const found = [];
  const socket = dgram.createSocket('udp4');
  try {
    await new Promise((resolve, reject) => {
      socket.once('error', reject);
      socket.on('message', (answer) => found.push(JSON.parse(answer.toString())));
      socket.bind(0, () => {
        socket.setBroadcast(true);
        socket.send(QUESTION, port, address, (error) => error && resolve());
        setTimeout(resolve, ms);
      });
    });
  } finally {
    socket.close();
  }
  return found;
}
