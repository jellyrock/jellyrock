// scripts/rta-server-check.js: refuse a device run with no Jellyfin server set, before the
// build. `test:rta`, `test:rta:capture` and the two `screenshots:capture` scripts build first,
// so without this the refusal in their entry points would come only after a full build.
//
// Prints where the server came from: the demo, or the url's host and the file that set it.
// Never the user or the password.
import { createRequire } from 'node:module';
import { NoServerError, PUBLIC_DEMO_SERVER, RTA_CONFIG } from '../tests/rta/config.js';

const { envSource } = createRequire(import.meta.url)('./lib/env-config.cjs');

let server;
try {
  server = RTA_CONFIG.server;
} catch (error) {
  if (!(error instanceof NoServerError)) throw error;
  console.error(error.message);
  process.exit(1);
}

if (server === PUBLIC_DEMO_SERVER) {
  console.log('[rta] Server: demo (RTA_DEMO=1)');
} else {
  const source = envSource('RTA_SERVER_URL') ?? 'environment';
  console.log(`[rta] Server: ${new URL(server.url).host} (from ${source})`);
}
