# ADR 0068: Screen readiness has its own build flag, and each screen publishes it

**Status:** Accepted (partially supersedes [ADR 0027](0027-screen-readiness-ledger.md): its gate, `perfTiming`, is now `readiness`)
**Date:** 2026-12-07

**related-files**: `source/utils/screenReadiness.bs`, `source/utils/globals.bs`, `manifest`, `scripts/harden-prod-manifest.js`, `tests/scripts/unit/manifest-flags.test.js`, `tests/rta/lib/driver.js`, `tests/rta/lib/steps.js`, `tests/rta/lib/nav.js`

The screen readiness ledger compiles under its own flag, `readiness`. `scripts/harden-prod-manifest.js` forces it off in every release, and the RTA deploy turns it on, so the ledger runs in test and screenshot builds and never in the store build. The log lines stay under `perfTiming`, which nests inside it: `tests/scripts/unit/manifest-flags.test.js` fails a manifest with `perfTiming=true` and `readiness=false`. Under `ENABLE_RTA`, `publish()` puts each load's state on the screen's own node as `rtaReady` (`component`, `variant`, `load`, `painted`, `settled`). `load` comes from the global counter `rtaReadyLoad`, so a reader can tell a parent screen's load from its child's. RTA's `waitSettled()` waits on that field. `settled` covers content, not images, so the paint sleeps it replaced still run for capture, benchmark and standalone callers (`waitsForImages()`). `measure` sets `RTA_MEASURE=1`, and `waitSettled()` then reads nothing: the paint-to-settle span is the number it records, and its console reader already says when the span ends.

The flag is its own because BrighterScript rejects a two-constant `#if` (`#if perfTiming or ENABLE_RTA`), and the screenshot build runs with `perfTiming` off. A field on each screen, not one global, because a global is shared: two overlapping loads overwrite each other, and a spike on 2026-12-07 (Stick 4K) found one global field still showing Home's row list as settled while Home favorites loaded. That spike measured `settled` landing 1.2 to 3 s before the fixed sleeps ended.

**Ruled out:** the deploy turning `perfTiming` on (it brings timing and log lines into screenshots); writing each block twice, under `#if perfTiming` and `#else if ENABLE_RTA` (two copies that drift); compiling tracking into every build (a cost to every store user); one global `rtaReady` field (shared by every screen).
