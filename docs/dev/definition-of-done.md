---
topic: definition-of-done
related-files:
  - docs/feature-catalog.json
  - docs/user/features
  - tests/rta/screens.js
  - tests/rta/lib/fixture-contract.js
  - .github/workflows/device-unit-tests.yml
  - .github/workflows/rta-functional-tests.yml
last-reviewed: 2026-12-22
---

# Definition of done

What a change ships with, in the same pull request, and what checks it. Why these and not others: [ADR 0073](../adr/0073-definition-of-done.md).

Some checks are not built yet. [#1680](https://github.com/jellyrock/jellyrock/issues/1680) tracks them, and until then a reviewer looks for these by hand.

## A new or changed feature

| It ships with | How | What checks it |
| --- | --- | --- |
| **Its catalog entry** | Nothing to do yet: the list of every feature is not built. [`docs/feature-catalog.json`](../feature-catalog.json) is generated from the user pages, so it covers only features that have one | Not built yet |
| **Unit specs** for its logic, or a reason in the pull request why none fits | [Unit tests](unit-tests.md) | CI runs every spec on a Roku for each pull request. A feature with no spec: not built yet |
| **An RTA test** of its main path, or the content CI's test server lacks for it | [Write a spec](rta-tests.md#write-a-spec-with-screens-and-verbs) | The suite runs every night. A feature with no test: not built yet |
| **A screen that shows it** in a screenshot | [Adding a screen](rta-tests.md#adding-a-screen) | A feature no screen shows: not built yet. Publishing the image is an [exception](#exceptions) |
| **What CI's test server needs** to show it: content, plugins or permissions | Name them in the pull request, and the maintainer adds them. You never need access to that server | A test listed in `REQUIRED_FIXTURE_CASES` fails CI's RTA run when it is skipped. A need nobody listed: not built yet |
| **Its user page** | [Document a feature](feature-pages.md) | `npm run lint:docs` checks the page's form. A missing page: not built yet |

A new setting also says in the pull request whether it changes what is on screen. If it does, capture a screen with it changed. No check holds this yet. [Add a setting](new-user-setting.md) has the steps for the setting itself.

## A bug fix

- **Add a test that fails without the fix.** Use a unit spec when one can reach the logic.
- **When RTA caught the bug and the unit specs passed, add a unit spec too,** where one can reach the logic. Unit specs run on every pull request and RTA runs at night, so the spec catches it before the merge.

## Which test to write

| Test | Use it for | When CI runs it |
| --- | --- | --- |
| Rooibos unit spec (`tests/source/unit/`) | Logic: what a function returns or a component sets | Every pull request that changes app or spec files |
| Rooibos integration spec (`tests/source/integration/`) | The registry, migrations and parts working together | With the unit specs |
| RTA test (`tests/rta/`) | The real app on a device: screens, focus and navigation | Nightly, and on `release-*` branches |
| Screenshot | What a user sees. A person judges it | Never: it is captured by hand |

[Testing](../architecture/testing.md) says how the suites are built and run.

## Exceptions

No check can hold these, so each is on you and your reviewer:

- **A bug fix has its test.** Whether a test covers the bug needs reading.
- **Each new test was seen failing once,** on something broken on purpose. A test that never failed may check nothing. Say in **Testing** what you broke.
- **Run RTA before you open a pull request that changes navigation or a screen.** CI has one Roku for it and a full run takes about an hour, so it can't run on each pull request. Run `npm run test:rta`, or `npm run test:rta:affected` for the areas you changed ([how](rta-tests.md#run-tests-for-the-areas-you-changed)). Use your own Jellyfin server or the public demo ([how](rta-tests.md#choose-the-server)). With no Roku, say so in **Testing**.
- **Publishing a screenshot.** The images live in another repository and are captured by hand ([how](rta-tests.md#screenshots)).
