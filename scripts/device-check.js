/**
 * IS THERE A DEVICE? Answer it in one command, before claiming there isn't.
 *
 *   npm run device:check                    every device this checkout knows about
 *   npm run device:check -- 192.0.2.10      one host, ignoring .env
 *
 * ## Why this exists
 *
 * Eleven agent-facing places in this repo said "if hardware isn't reachable, say so
 * explicitly" and **not one of them said how to find out**. A rule phrased that way is
 * satisfied most cheaply by asserting unavailability, which is exactly what kept
 * happening: reviews reporting "I couldn't run the tests, no device access" on a machine
 * with a Roku answering on the LAN the whole time. That reads to whoever asked like a
 * considered result rather than a guess, which is what makes it expensive.
 *
 * So the fix is not another reminder: it is making the check cheaper than the excuse.
 *
 * ## It reuses the probes; it does not add any
 *
 * `fetchDeviceInfo` (ECP `/query/device-info`, the lock's own identity read),
 * `odcIsResident` (a TCP connect to the ODC port) and `lockReport` (the lock's own read and
 * the run's own preconditions, from `device-lock.js`) already existed and are already tested.
 * A second fetcher would be a second timeout policy and a second error vocabulary: the
 * exact argument `device-lock.js` makes for exporting the first one. This file is a CLI
 * over them and owns no probe of its own.
 *
 * ## What each answer licenses
 *
 * ECP is unauthenticated and needs neither dev mode nor "control by mobile apps", so it
 * answers on ANY powered Roku on the LAN. That makes it the right question for "is there
 * a device at all" and the wrong one for "can I deploy to it". A device answering ECP can
 * still refuse a sideload if dev mode is off or `ROKU_PASSWORD` is another device's. The
 * output says which question it answered, because reporting "reachable" and then failing to
 * deploy is its own kind of misleading.
 *
 * A device that answers but whose lock is held, or cannot be taken, is hardware that exists
 * but where a run refuses, so the verdict names a free device and the command that targets it.
 *
 * The ODC line is narrower than it looks. The component lives INSIDE the running channel,
 * so port 9000 goes quiet the moment the app closes. A device that ran `measure --deploy` an
 * hour ago reports "not answering" with the RTA build still sideloaded on it. Absence
 * therefore means "no RTA build **or** the channel is closed", and it is never on its own a
 * reason to redeploy. An open port proves the channel runs, not that the component answers
 * (`odc-probe.js` has the measured gap); every test run redeploys, which clears a stuck component.
 */
import os from 'node:os';
import path from 'node:path';

import './lib/load-env.cjs';
import envConfig from './lib/env-config.cjs';
import { fetchDeviceInfo, lockReport } from './device-lock.js';
import { odcIsResident } from './measurement-guard.js';
import { parseDeviceList } from './measure-matrix.js';
import { describeDevice, ramTierFor } from './roku-devices.js';

/**
 * Which hosts to probe: explicit arguments win, else `ROKU_DEVICES`, else `ROKU_IP`.
 *
 * Through `parseDeviceList` rather than a local `split(',')` so a `ROKU_DEVICES` value
 * that works for `measure:devices` means the same thing here.
 */
export function hostsToCheck(argv = [], env = process.env) {
  const explicit = argv.filter((a) => !a.startsWith('-'));
  if (explicit.length) return explicit;
  // Only when it is actually SET: `parseDeviceList` refuses an empty value on purpose
  // ("set but names no device" is an operator error worth refusing), and an unset variable
  // is a different state that must fall through to `ROKU_IP` rather than throw.
  if (env.ROKU_DEVICES) {
    const declared = parseDeviceList(env.ROKU_DEVICES);
    if (declared.length) return declared;
  }
  return env.ROKU_IP ? [env.ROKU_IP] : [];
}

/**
 * Where `hostsToCheck` got its list, for the first line of output. The device list can come
 * from the checkout's `.env`, the per-user env file, or the shell, and a device that was
 * parked in one of them is only obvious if the output says which one was read.
 *
 * @param {(key: string) => string|undefined} sourceOf - `envSource` from `lib/env-config.cjs`
 */
export function hostOrigin(
  argv = [],
  env = process.env,
  sourceOf = () => undefined,
  home = os.homedir(),
) {
  if (argv.some((a) => !a.startsWith('-'))) return 'the command line';
  // Same branch as `hostsToCheck`: a set ROKU_DEVICES is the list, otherwise ROKU_IP.
  const key = env.ROKU_DEVICES ? 'ROKU_DEVICES' : 'ROKU_IP';
  const source = sourceOf(key);
  // No file named it, so if it has a value at all, that value came from the environment.
  if (!source) return env[key] ? `${key}, set in the environment` : key;
  if (source === envConfig.PRESET) return `${key}, set in the environment`;
  const shown = source.startsWith(home + path.sep) ? `~${source.slice(home.length)}` : source;
  return `${key} in ${shown}`;
}

/**
 * Probe one host. Never throws: an unreachable device is an ANSWER, not an error, and a
 * caller checking three devices should not lose the other two to the first failure.
 */
export async function checkHost(host) {
  try {
    const info = await fetchDeviceInfo(host);
    const modelNumber = info['model-number'] ?? null;
    // Only meaningful once ECP answered: a TCP probe of a dead host says nothing.
    const [odc, lock] = await Promise.all([odcIsResident(host), lockReport(host)]);
    return {
      host,
      reachable: true,
      model: info['model-name'] ?? null,
      modelNumber,
      osVersion: info['software-version'] ?? null,
      tier: modelNumber ? ramTierFor(modelNumber) : null,
      odc,
      lock,
      error: null,
    };
  } catch (e) {
    return { host, reachable: false, error: e?.message || String(e) };
  }
}

/** One line per device, plus the verdict a caller is actually deciding on. */
export function report(results) {
  const lines = [];
  for (const r of results) {
    if (!r.reachable) {
      lines.push(`  ✗ ${r.host} — no answer over ECP (${r.error})`);
      continue;
    }
    const known = r.modelNumber ? describeDevice(r.modelNumber) : 'unlisted model';
    lines.push(
      `  ✓ ${r.host} — ${r.model ?? 'unknown'} · Roku OS ${r.osVersion ?? '?'} · ${known}`,
    );
    lines.push(
      `      ODC ${
        r.odc
          ? 'port open: the RTA channel is running (a connect only, so it does not prove the component answers requests; a test run redeploys either way)'
          : 'not answering — either no RTA build is resident, or the channel is simply closed'
      }`,
    );
    lines.push(`      lock: ${r.lock?.line ?? 'not read'}`);
  }
  return lines;
}

/** Lock states a run can start on: an expired lease is one the next run takes. */
const FREE_STATES = new Set(['free', 'expired']);

/**
 * The sentence the caller has to be able to write honestly afterwards. A device counts as free
 * only when its lock is free or expired.
 *
 * Not a bare "OK"/"FAIL" on purpose: the thing being prevented is a REPORT, so the tool
 * hands over the wording rather than leaving it to be improvised.
 */
export function verdict(results, env = process.env) {
  const up = results.filter((r) => r.reachable);
  if (!results.length) {
    return 'No device configured — set ROKU_IP (or ROKU_DEVICES) in .env or ${XDG_CONFIG_HOME:-~/.config}/jellyrock/env. Hardware tests cannot run, and that is now a checked fact rather than an assumption.';
  }
  if (!up.length) {
    return `No device answered (${results.length} tried). Hardware tests cannot run — say so, and say the probe failed rather than that you lack access.`;
  }
  const free = up.filter((r) => FREE_STATES.has(r.lock?.state));
  const run = '(`npm run test:tdd` / `test:unit` / `test:rta`)';
  const caveat =
    'ECP answering does not prove a sideload will succeed: dev mode off or a mismatched ROKU_PASSWORD still fails at deploy, which is a different report.';
  if (!free.length) {
    return (
      `${up.length} of ${results.length} device(s) answered, and none is free: hardware IS available but in use, which is not "no device". ` +
      'Wait for the holder (`npm run device:status` names it), or fix the lock read its line names, then run the tests.'
    );
  }
  if (free.length === up.length) {
    return `${up.length} of ${results.length} device(s) answered and none is in use: hardware IS available, so run the tests ${run}. ${caveat}`;
  }
  const target = env.ROKU_IP;
  const targetBusy =
    Boolean(target) && up.some((r) => r.host === target && !FREE_STATES.has(r.lock?.state));
  return (
    `${up.length} of ${results.length} device(s) answered, ${free.length} free (${free.map((r) => r.host).join(', ')}): ` +
    `hardware IS available, so run the tests on a free one: \`ROKU_IP=${free[0].host} npm run test:rta\`` +
    (targetBusy ? `. ROKU_IP (${target}) is not free, so a run without that prefix refuses` : '') +
    `. ${caveat}`
  );
}

if (process.argv[1] && import.meta.url === `file://${path.resolve(process.argv[1])}`) {
  const hosts = hostsToCheck(process.argv.slice(2));
  if (!hosts.length) {
    console.log('[device:check] no host configured');
    console.log(`  ${verdict([])}`);
    process.exit(1);
  }
  const origin = hostOrigin(process.argv.slice(2), process.env, envConfig.envSource);
  console.log(`[device:check] probing ${hosts.length} host(s) over ECP (list: ${origin})…\n`);
  const results = await Promise.all(hosts.map(checkHost));
  for (const line of report(results)) console.log(line);
  console.log(`\n  ${verdict(results)}`);
  process.exit(results.some((r) => r.reachable) ? 0 : 1);
}
