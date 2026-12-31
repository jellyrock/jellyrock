# ADR 0074: A pull request carries its pictures as a committed list

**Status:** Accepted
**Date:** 2026-12-30

**related-files**: `docs/screenshots.json`, `scripts/screenshots-pr.js`, `scripts/screenshots-sync.js`, `scripts/lib/pr-pictures.js`, `.github/workflows/pr-pictures.yml`, `.github/workflows/publish-pictures.yml`, `docs/dev/rta-tests.md`

`docs/screenshots.json` names the current version of every picture in [jellyrock/screenshots](https://github.com/jellyrock/screenshots). A pull request that changes a screen changes the list, and merging it publishes: a workflow makes that repository match the whole list. A failed run is repaired by the next one, and a revert brings the old pictures back. This replaces the separate publish step of [ADR 0066](0066-screenshots-in-their-own-repo.md). The images still live in their own repository.

The pull request shows each picture before and after in one comment, never in its description, which becomes the commit message. A `Pictures` status says whether anyone answered for them. It never blocks a merge, because which screens changed is a judgment and contributors cannot take these pictures.

**Ruled out:** the images in this repository, where every version stays in its history (the screenshots repository reached about 50 MB between 2026-12-02 and 2026-12-30). Two linked pull requests, which must be kept in step. A required check, which adds friction to every pull request.
