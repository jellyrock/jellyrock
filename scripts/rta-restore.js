/**
 * Put a device's registry back after an RTA run that never restored it.
 *
 *   npm run rta:restore
 *
 * Every RTA entry point (`test:rta`, `screenshots:capture`, `demo`) writes the
 * device's full registry to `registry-<host>.json` in the device state root BEFORE it seeds
 * anything, and deletes that file once its own verified restore succeeds. So a
 * file still sitting there means exactly one thing: the run did not put the
 * device back. It was killed, it crashed, or its restore failed.
 *
 * The next run repairs the device automatically (see `snapshotRegistry`); this
 * script is for when you want it back NOW, without starting a run. It targets
 * `ROKU_IP` from `.env` and refuses a snapshot taken from a different host.
 *
 *   npm run rta:restore -- --accept
 *
 * ...records the differences it could not restore and clears the snapshot anyway.
 * The escape hatch for a residual that will never converge: the snapshot is KEPT
 * on failure by design, and `snapshotRegistry()` restores from it before its own,
 * so an unconvergeable one blocks every later run and this very command re-runs
 * the same loop. `--accept` is the way out that is not `rm` on the device's only
 * backup. It does not claim the device is clean: it prints what it accepted.
 *
 * Requires the RTA-enabled build sideloaded (the on-device component is the
 * only way to reach the registry from outside), so it launches the dev channel
 * first.
 *
 *   npm run rta:restore -- --force
 *
 * ...restores even though the snapshot's owning process is still alive. See the
 * refusal below for why that is normally the wrong thing to do.
 *
 *   node scripts/rta-restore.js --takeover --owner=<pid> --wait-group=<pgid> [--release-lock --lock-started=<iso>] [--relaunch]
 *   node scripts/rta-restore.js --takeover --owner=<pid> --wait-owner [--release-lock --lock-started=<iso>] [--relaunch]
 *
 * ...is how an RTA entry point restores on a stop: it starts this as a helper outside its
 * own process tree, so a stop that kills the entry point cannot cut the restore short. The
 * helper adopts the snapshot, waits for the device's last writer to exit, restores, and
 * releases the device lock. Before the restore it launches the channel only when the
 * on-device component is absent (a stop can land mid cold start), and leaves the boot to the
 * restore's own bounded wait. `rta-run.js` passes `--wait-group`, Vitest's group;
 * `screenshots:capture` and `demo` drive the device from their own process, hand off and
 * exit, and pass `--wait-owner`. `takeoverArgs()` in `lib/restore-takeover.js` builds both.
 * `--relaunch` is passed when the run recorded an app crash: the helper then relaunches the app,
 * which stays stopped in the debugger, before it restores.
 * `--lock-started` is the lock holder's start time: with the owner's pid it names the holder,
 * and the helper frees the lock only while that holder still has it.
 */
import { setupRtaEnv, ecp, device } from '../tests/rta/lib/driver.js';
import { readSnapshotFile, restoreRegistry, adoptSnapshotFile } from '../tests/rta/lib/registry.js';
import { sleep } from '../tests/rta/lib/steps.js';
import { isProcessAlive } from './lib/process-liveness.cjs';
import { odcIsResident } from './lib/odc-probe.js';
import {
  runTakeover,
  onTakeoverCrash,
  takeoverWithoutSnapshot,
  launchIfAbsent,
} from './lib/restore-takeover.js';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const takeover = process.argv.includes('--takeover');

if (takeover) {
  // A closed terminal must not crash the helper mid-restore.
  process.stdout.on('error', () => {});
  process.stderr.on('error', () => {});
}

setupRtaEnv();
const host = device.getCurrentDeviceConfig().host;

const snapshot = readSnapshotFile();
if (!snapshot && !takeover) {
  console.log(`Nothing to restore: no saved registry snapshot for ${host}.`);
  console.log('(A snapshot only survives a run that failed to restore — this is the good case.)');
  process.exit(0);
}

if (takeover) {
  const deviceLockScript = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    'device-lock.js',
  );
  const owner = Number(arg('owner'));
  const waitGroup = arg('wait-group') === undefined ? undefined : Number(arg('wait-group'));
  const waitOwner = process.argv.includes('--wait-owner');
  const releaseLock = process.argv.includes('--release-lock');
  const lockStartedAt = arg('lock-started');
  const relaunch = process.argv.includes('--relaunch');
  const deps = {
    adopt: adoptSnapshotFile,
    groupGone: (pgid) => {
      try {
        process.kill(-pgid, 0);
        return false;
      } catch (e) {
        return e.code === 'ESRCH';
      }
    },
    killGroup: (pgid) => {
      try {
        process.kill(-pgid, 'SIGKILL');
      } catch {
        /* gone meanwhile */
      }
    },
    killOwner: (pid) => {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        /* gone meanwhile */
      }
    },
    ensureChannel: () =>
      launchIfAbsent({
        resident: () => odcIsResident(host),
        launch: () => ecp.sendLaunchChannel({ channelId: 'dev', verifyLaunch: false }),
        crashed: relaunch,
      }),
    restore: (values) => restoreRegistry(values),
    relaunch: () => ecp.sendLaunchChannel({ channelId: 'dev', verifyLaunch: false }),
    ownerAlive: isProcessAlive,
    release: async () =>
      // `--force`: after a failed restore this helper still owns the snapshot, so its own
      // release would be refused. The holder flags free the lock only while the run that
      // handed off still holds it, so a run that took the device meanwhile keeps its lock.
      execFileSync(
        process.execPath,
        [
          deviceLockScript,
          'release',
          '--force',
          `--holder-pid=${owner}`,
          `--holder-started=${lockStartedAt}`,
        ],
        {
          env: process.env,
          stdio: 'inherit',
        },
      ),
    sleep,
    now: Date.now,
    log: (line) => console.log(line),
    error: (line) => console.error(line),
    snapshotLeft: () => Boolean(snapshot) && fs.existsSync(snapshot.file),
  };
  // The owner may have finished its own restore right before the stop.
  if (!snapshot) {
    process.exit(
      await takeoverWithoutSnapshot({
        owner,
        waitGroup,
        waitOwner,
        releaseLock,
        lockStartedAt,
        deps,
      }),
    );
  }
  // A reset ODC socket raises an `error` event outside runTakeover()'s await chain.
  let crashed = false;
  for (const event of ['uncaughtException', 'unhandledRejection']) {
    process.on(event, async (err) => {
      if (crashed) return;
      crashed = true;
      process.exit(
        await onTakeoverCrash({ event, err, owner, releaseLock, crashed: relaunch, deps }),
      );
    });
  }
  const code = await runTakeover({
    owner,
    waitGroup,
    waitOwner,
    releaseLock,
    lockStartedAt,
    crashed: relaunch,
    snapshot,
    deps,
  });
  process.exit(code);
}

// The premise of this whole script ("a file still sitting there means the run did
// not put the device back") is false while that run is STILL GOING. The snapshot
// is written before any seeding and removed only by a verified restore, so it is
// present for the entire suite, and restoring from it here would put the registry
// back underneath a live run and relaunch the channel mid-suite. `npm run
// device:status` used to actively recommend exactly that; it no longer does, but
// the recommendation also lives in older docs and in people's memory, so the
// refusal belongs at the destructive end and not only at the signpost.
//
// A missing `ownerPid` (a snapshot from before that field, or a truncated write)
// reads as not-alive and restores as it always did: the conservative direction,
// since those are the stranded cases.
if (isProcessAlive(snapshot.ownerPid) && !process.argv.includes('--force')) {
  console.error(
    `Refusing to restore ${host}: its snapshot belongs to a run that is STILL RUNNING ` +
      `(pid ${snapshot.ownerPid}, taken ${snapshot.takenAt}).\n` +
      '  Restoring now would revert the registry underneath that run and relaunch the\n' +
      '  channel mid-suite. The run removes this file itself once it restores.\n' +
      '  Let it finish, or stop it first. If the pid is not the run you think it is:\n' +
      '    npm run rta:restore -- --force',
  );
  process.exit(1);
}

console.log(`Restoring ${host} from a snapshot taken ${snapshot.takenAt} ...`);

// ODC lives inside the app, so the channel has to be up, and a launch also restarts an
// app stopped in the debugger after a crash. The restore's first read waits for the port
// itself (`ensureOdcReachable()`, bounded), so it reads as soon as the component answers,
// before a build that crashes later in its start reaches the crash.
await ecp.sendLaunchChannel({ channelId: 'dev', verifyLaunch: false }).catch(() => {});

const accept = process.argv.includes('--accept');
await restoreRegistry(snapshot.values, { accept });
console.log(
  accept
    ? 'Snapshot cleared. Any differences accepted above were NOT restored.'
    : 'VERIFIED CLEAN — device left as found.',
);
process.exit(0); // RTA keeps the port-9000 socket open
