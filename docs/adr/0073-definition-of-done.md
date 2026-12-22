# ADR 0073: A change is done when its feature is tested, shown and documented

**Status:** Accepted
**Date:** 2026-12-22

**related-files**: `docs/dev/definition-of-done.md`, `docs/dev/feature-pages.md`, `docs/feature-catalog.json`, `tests/rta/screens.js`, `tests/rta/lib/fixture-contract.js`, `docs/architecture/testing.md`, `AGENTS.md`

A new or changed feature ships with everything that shows it works, in the same pull request:

1. Its entry in the feature catalog, one entry per thing a user can see or do.
2. Unit specs, named by the entry, or a written reason none fits.
3. An RTA test of its main path on a device, named by the entry, or the content CI's test server lacks for it.
4. A screen that shows it in a screenshot, named by the entry.
5. For a setting, whether it changes what is on screen. One that does has a screen captured with it changed.
6. The content, plugins and permissions it needs on the test server CI runs against. The maintainer adds them. A contributor, who has no access to that server, names them in the pull request.
7. Its user page.
8. For a bug fix, a test that failed before the fix. A bug that RTA caught while the unit specs passed also gets a unit spec, where a spec can reach the logic.
9. New tests that were each seen failing once on something broken on purpose.
10. For a change to navigation or a screen, a local RTA run before the pull request.

Each layer tests one thing. Unit specs test logic. Integration specs test the registry and parts working together. RTA tests the real app on a device: screens, focus and navigation. Screenshots show what a user sees, and a person judges them.

Every clause has either a check that fails without it or a named exception with its reason. [`docs/dev/definition-of-done.md`](../dev/definition-of-done.md) lists which, and changes as checks are built. This record holds the clauses and does not change. A clause held by habit alone decays unseen: from 2026-10-29 to 2026-12-22 the rule that a feature ships with its page held for 17 of 18 `feat` commits, and nothing reported the other.

The catalog links to tests by listing spec files or name patterns in each entry, and a check fails one that matches nothing. This works the same for Rooibos and RTA specs, and one entry shows a feature's gaps.

Ruled out: linking a spec to its feature with a Rooibos `@tags("feature:…")`. RTA specs would need a second method, and a tag also decides which build runs a suite. With `rooibos-roku` 6.0.0-alpha.59 on a 512 MB Roku (2026-12-22), a suite with two `@tags` lines kept only the last, so a feature tag on its own line put a `measurement` suite back into the pull request gate. Also ruled out: a comment in each spec naming its feature, which edits many specs and scatters a feature's coverage across them. Also ruled out: the list of checks in this record, which would need a new record each time a check is built. Also ruled out: a code coverage percentage as the bar, because it counts lines, not features.
