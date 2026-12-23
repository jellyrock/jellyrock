---
topic: rta-ci
related-files:
  - scripts/ci/rta-nightly-dispatch.sh
  - scripts/ci/systemd/rta-nightly.service
  - scripts/ci/systemd/rta-nightly.timer
  - scripts/lib/rta-nightly-watch.js
last-reviewed: 2026-12-23
---

# RTA in CI

How the RTA suite runs in CI, for the maintainer who operates it: the nightly schedule and its guards, the test server it needs, verifying a release candidate, recovering the CI device and installing the nightly trigger. How to run, read and write the suite is in [`rta-tests.md`](../dev/rta-tests.md).

## When it runs, and what it needs

[`rta-functional-tests.yml`](../../.github/workflows/rta-functional-tests.yml) runs every night on `main`, whether or not `main` changed, on a push to a release branch (`release-*.*.*`) and by manual dispatch. A timer on the maintainer's server starts the nightly run: it dispatches the workflow at 00:40 Eastern with `nightly` on `main` (see [Run the nightly trigger](#run-the-nightly-trigger)). A manual dispatch on `main` with **nightly** checked is the same run; in the daytime it reads `late` and does not take the device. The nightly run must finish by 02:55 Eastern. A night that starts with under 100 minutes left is reported `late` and does not take the device. When the suite is done, the SyncPlay fault sweep (`npm run test:unit:sweep`) runs on the same device. CI has one Roku, shared with the Rooibos suite, and runs one spec at a time. The suite stops 15 minutes before the job's limit or the night's end, whichever comes first, to leave time to restore the device. Use the elapsed phase times in the attempt's `rta-verdict` artifact for current CI timings.

A morning check ([`rta-nightly-watch.yml`](../../.github/workflows/rta-nightly-watch.yml), 07:20 Eastern) reads the night's run named `RTA nightly`. It keeps one issue labeled `rta:nightly` open while nights fail, run late or do not run. It comments each such night, with a possible map gap for any failed spec that no commit since the suite last passed would have picked, and closes the issue on the first green night. From 14 days before the trigger's token expires, it warns on that issue too. To read the same result locally, run `node scripts/rta-nightly-watch.js --json`.

Three guards keep it from running on a push that can't change what it tests:

| Guard | Why |
| --- | --- |
| [`changed-paths`](../../.github/actions/changed-paths/action.yml) | A push touching only screenshots, docs or `CHANGELOG.md` skips the device. Branch creation and a dispatch always run, so it can never skip wrongly |
| Release bot push | The release workflow pushes its version bump to the same branch as the bot. A manual dispatch on that branch still runs the suite |
| `concurrency` with `cancel-in-progress: false` | Concurrency is decided before any job runs, so with `true` a docs push would cancel a run started by an earlier code push and then skip itself, leaving that code untested. A skipped run costs seconds |

CI starts a fresh test server on the runner's host for each run and reads the server's URL, logins and fixture values from the host when the server starts, so no fixture value is kept in GitHub. It needs three repository secrets: `RTA_TEST_SERVER_SSH_KEY` (the private key of the host's restricted account), `RTA_TEST_SERVER_KNOWN_HOSTS` (the host's `known_hosts` line) and `RTA_TEST_SERVER_SSH_TARGET` (`user@address`). Set the `RTA_CI_PASSWORDLESS` Actions variable to `true` only when the main account is meant to have an empty password. The preflight verifies the fixture before the build and device deployment. It checks the content as the screenshot user too, so the host must also send that login, and a gap in that account stops the run.

Each self-hosted job starts with a fresh `.git` (the RTA job) or an empty workspace (the device job), because the runner's work folder persists between jobs.

Both device workflows set `DEVICE_STATE_IN_CHECKOUT=1`, so a run's records stay in the checkout's `.device-runs/` (or under `RTA_STATE_ROOT`) instead of the runner user's [device state folder](../architecture/device-runs.md#where-run-history-lives). The device job uploads that run's `runs.jsonl` for its time check, and a per-user folder on the self-hosted runner is never cleared, so each upload would carry every past run.

## Verify a release candidate

The **verdict** check on the release PR does this check for you. On a push whose RTA run was skipped (a bot push, or a push that changes nothing RTA can observe), it looks back through the branch for a passing run that still covers the head. It reports `passed, carried from <sha>` when it finds one, which means every push since that pass was a bot push or changed nothing RTA can observe. It fails as `not-run` when it finds none: dispatch **RTA Functional Tests** at the head SHA. A proof artifact expires after 30 days (`retention-days: 30`), so an older proof no longer carries.

To check by hand, or for a red run:

Check the full commit SHA of the candidate you are about to release. Open its **RTA Functional Tests** run and check that the workflow succeeded and its verdict says `passed`. The artifact must match the candidate SHA, run ID and attempt. It must show verified restoration and a pass for every required fixture case. CI only reads the device lock and never takes it, so `lockReleased` is always `true` in CI and proves nothing there.

If the candidate has no valid proof, manually dispatch **RTA Functional Tests** on a trusted branch at that SHA. Confirm the run's SHA after dispatch. A skipped push, a canceled run, a missing report or a pass on another SHA supplies no proof for this candidate. Review a red run before deciding whether to dispatch again.

A red run shows what it got through in the **rta** job's summary, and its artifact carries the same data. It lists the failed spec files and cases, the required cases without a pass, how many spec files never finished, and why the run stopped early. A case name appears only when the checkout's source proves it public: it is on the required list, appears word for word in its spec file, or names a screen in [`tests/rta/screens.js`](../../tests/rta/screens.js). Any other name shows as withheld, and the raw logs stay on the runner.

Every report also carries each finished spec file's time and its case counts, so one night's spec times can be compared with earlier nights'.

A run that stops with "the Roku refused remote keys" usually means the device's **Control by mobile apps** setting blocks ECP key presses: set it to **Enabled** on the device, and run again. Since Roku OS 14.1 key presses need it, while queries still answer.

## Recover a CI device

CI's raw logs do not survive the job: the runner's container, and the state folder in it, go when the job ends. Each attempt instead uploads its private folder encrypted, as the artifact `rta-private-<run-id>-<attempt>`, kept for 30 days. It holds the install, build, preflight and suite logs, and the run record with the device console.

Open the latest attempt of a run (add `--attempt <n>` for another, or use `--file <path>` for a downloaded `.seal` file):

```bash
npm run rta:unseal -- <run-id>
```

It prints the folder it wrote, `${XDG_STATE_HOME:-$HOME/.local/state}/jellyrock/rta-ci/unsealed/<run-id>-<attempt>/`. It reads the private key from `${XDG_CONFIG_HOME:-$HOME/.config}/jellyrock/rta-ci-unseal.pem`, or from the path in `RTA_UNSEAL_KEY`. Keep the key backed up: a lost key makes every sealed artifact unreadable. Keep the unsealed files private too, since the console log holds auth tokens. A run with no sealed logs says so and names the step to check.

**A job that dies mid-suite leaves the CI Roku's registry dirty.** The registry snapshot it took then rides in the artifact as `state/registry-<host>.json`, where `<host>` is the CI Roku's address. Nothing restores it automatically. To restore it by hand from your own machine:

1. Check that the CI Roku still runs the RTA build CI installed: the restore needs its on-device component.
2. Check that your checkout has no snapshot for the same address in `.device-runs/` or `out/rta/`. With two, the restore stops and asks you to choose.
3. Point the restore at the unsealed `state` folder and the CI Roku. Variables set in the shell win over `.env`. Type the CI Roku dev password at the prompt, so it stays out of your shell history:

   ```bash
   read -rs ROKU_PASSWORD && export ROKU_PASSWORD
   RTA_STATE_ROOT=<unsealed folder>/state ROKU_IP=<host> npm run rta:restore
   ```

The restore refuses a snapshot taken from another address, and it removes the snapshot file once the device verifies clean.

## Run the nightly trigger

GitHub's own scheduler starts this repo's runs hours late, so a `systemd` timer on the maintainer's server starts the nightly instead. [`scripts/ci/rta-nightly-dispatch.sh`](../../scripts/ci/rta-nightly-dispatch.sh) dispatches the workflow on `main` with `nightly` set, and [`rta-nightly.service`](../../scripts/ci/systemd/rta-nightly.service) and [`rta-nightly.timer`](../../scripts/ci/systemd/rta-nightly.timer) run it at 00:40 Eastern. The service runs as a throwaway user and reads the token as a `systemd` credential.

To install it on the server:

1. Create a fine-grained token in GitHub's settings. Set the resource owner to the `jellyrock` organization and the repository to `jellyrock/jellyrock` only. Give it **Actions: Read and write** under Repository permissions, and nothing else. Pick the longest expiry allowed, up to one year.
2. Write the token to `/etc/jellyrock/rta-dispatch.curl` as root, mode 600, as one line: `header = "Authorization: Bearer <token>"`.
3. Record its expiry date for the morning check: `gh variable set RTA_DISPATCH_TOKEN_EXPIRES --body <YYYY-MM-DD>`.
4. Install the script and the units from a checkout of `main`:

   ```bash
   sudo install -D -m 755 scripts/ci/rta-nightly-dispatch.sh /usr/local/lib/jellyrock/rta-nightly-dispatch.sh
   sudo install -m 644 scripts/ci/systemd/rta-nightly.{service,timer} /etc/systemd/system/
   sudo systemctl daemon-reload
   ```

5. Check the real token without starting a run. It prints `active`; a 401 means the token or its file is wrong.

   ```bash
   sudo env RTA_DISPATCH_CURL_CONFIG=/etc/jellyrock/rta-dispatch.curl /usr/local/lib/jellyrock/rta-nightly-dispatch.sh --check
   ```

6. Start the timer: `sudo systemctl enable --now rta-nightly.timer`.

Check it:

- `systemd-analyze security rta-nightly.service` rates the sandbox.
- `systemctl list-timers rta-nightly.timer` shows the next start.
- `sudo systemctl start rta-nightly.service` dispatches a run now. In the daytime it reads `late` and leaves the device alone.
- `journalctl -u rta-nightly.service` shows the dispatch and the run's link.
- `node scripts/rta-nightly-watch.js --json` then reads the run back as the morning check does.

To rotate the token, write the new one into the same file and update `RTA_DISPATCH_TOKEN_EXPIRES`, then delete the old token in GitHub's settings. The server runs its installed copy, so install the script and units again after either changes.
