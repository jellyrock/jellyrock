/**
 * An example probe. Copy it to `tests/rta/probes/<name>.probe.js`, edit it, and run
 * `npm run rta:probe -- <name>` (`rta:probe:fast` skips the build and deploy). Every probe but
 * this one is gitignored: a probe answers a question you have now. A check worth keeping is a
 * spec in tests/rta/specs/. See docs/dev/rta-tests.md, "Probe the device".
 */
import { it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { authenticate } from '../lib/jellyfin.js';
import { read } from '../lib/verbs.js';
import { home } from '../lib/screens/index.js';

it('probe: what the overhang shows on Home', async () => {
  const session = await authenticate(RTA_CONFIG.server);
  await home.arrive({ session, locale: RTA_CONFIG.languages[0], label: 'probe' });
  const seen = await read(
    { clock: '#overhang.#clock.visible', cluster: '#overhang.#cluster.visible' },
    { from: 'scene' },
  );
  console.log('[probe]', JSON.stringify(seen));
});
