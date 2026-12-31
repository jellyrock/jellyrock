# ADR 0066: Screenshots live in their own repository

**Status:** Accepted. Its publish step is replaced by [ADR 0074](0074-pull-request-carries-its-pictures.md).
**Date:** 2026-12-02

**related-files**: `scripts/capture-screenshots.js`, `scripts/screenshots-setup.js`, `scripts/screenshots-pr.js`, `scripts/screenshots-sync.js`, `scripts/lib/screenshot-gallery.js`, `scripts/lint/image-locations.cjs`, `docs/dev/rta-tests.md`

Captured screenshots live in [jellyrock/screenshots](https://github.com/jellyrock/screenshots), never in this repo. The capture stays here, because it needs the app build, `tests/rta/` and the screen registry; it writes into a clone of that repository, found through the per-user git setting `jellyrock.screenshotsDir` that `npm run screenshots:setup` records. `npm run screenshots:publish` opens a pull request there, and its body shows each changed image before and after, since GitHub's diff does not show WebP. The website reads that repository; the docs sites show no screenshots and read nothing from it.

Every image commit grows a repository's history for good, and every clone pays for it, so `scripts/lint/image-locations.cjs` fails pre-push and CI on a tracked image outside `images/`, `resources/` and `docs/dev/images/`. The old images stay in this repo's history: `git clone --filter=blob:none` skips them (`docs/dev/DEVGUIDE.md`).

The images carry no open license: all rights are reserved, with a note in that repository's README allowing unmodified use to write about JellyRock.

**Ruled out:** a nested git repository (`git submodule`: empty in a plain clone and in each worktree, a pointer commit per refresh, and the sites' copy steps miss it); rewriting history to drop the old images (it breaks every commit link); keeping the capture scripts in the screenshots repository (two copies of the tooling, or that repository building the app); and a refresh pushed straight to its `main` with no review.
