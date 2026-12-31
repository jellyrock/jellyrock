---
topic: definition-of-done
related-files:
  - docs/feature-catalog.json
  - docs/dev/feature-catalog
  - scripts/lib/feature-catalog.js
  - scripts/lib/app-surface.js
  - scripts/lib/feature-gaps.js
  - scripts/lib/feature-groups.js
  - scripts/lint/feature-catalog-check.js
  - scripts/lint/pr-body-check.js
  - source/utils/dialogs.bs
  - docs/user/features
  - tests/rta/screens.js
  - tests/rta/lib/fixture-contract.js
  - scripts/rta-preflight.js
  - .github/workflows/device-unit-tests.yml
  - .github/workflows/rta-functional-tests.yml
last-reviewed: 2026-12-22
---

# Definition of done

What a change ships with, in the same pull request, and what checks it. Why these and not others: [ADR 0073](../adr/0073-definition-of-done.md).

## A new or changed feature

| It ships with | How | What checks it |
| --- | --- | --- |
| **Its catalog entry** | [Write a catalog entry](#write-a-catalog-entry) | `npm run lint:feature-catalog` checks each entry's form, that everything it names exists, and that every screen, dialog, setting and server-version branch is in an entry or exempt. The pull request check fails a feature that [changes no entry](#when-no-entry-changes) |
| **Unit specs** for its logic, or a reason in its entry why none fits | [Unit tests](unit-tests.md) | CI runs every spec on a Roku for each pull request. The pull request check fails a feature that [owes them](#what-a-feature-cannot-owe) |
| **An RTA test** of its main path, or the content CI's test server lacks for it | [Write a spec](rta-tests.md#write-a-spec-with-screens-and-verbs) | The suite runs every night. The pull request check fails a feature that [owes one](#what-a-feature-cannot-owe) |
| **A screen that shows it** in a screenshot | [Adding a screen](rta-tests.md#adding-a-screen) | The pull request check fails a feature that [owes one](#what-a-feature-cannot-owe). Publishing the image is an [exception](#exceptions) |
| **What CI's test server needs** to show it: content, plugins or permissions | [Name what it needs](#name-what-the-test-server-needs), and the maintainer adds it. You never need access to that server | `npm run lint:feature-catalog` fails a need that is not on the list. CI's RTA run fails when the server loses one it is proved to have. A need nobody listed is an [exception](#exceptions) |
| **Its user page** | [Document a feature](feature-pages.md) | `npm run lint:docs` checks the page's form. The pull request check fails a feature that [owes one](#what-a-feature-cannot-owe) |

A new setting also goes in its entry's `settings`, with the screens captured with it changed, or the reason it changes no screen. The check fails a setting no entry names. [Add a setting](new-user-setting.md) has the steps for the setting itself.

## Write a catalog entry

The feature catalog lists everything a user can see or do, with the tests and screens that cover it. It is in [`docs/dev/feature-catalog/`](feature-catalog/), one YAML file per group.

- **A new feature** adds an entry to its group's file. The groups are in [`scripts/lib/feature-groups.js`](../../scripts/lib/feature-groups.js). Take the first that fits:
  1. It is only about music, live TV or photos: that group.
  2. It changes the look across several screens: `look-and-language`.
  3. Anything else: the group for the screen or task where the viewer uses it.
- **A changed feature** updates its entry. If you find it has none, add one.

A new dialog adds its `DialogId` in `source/utils/dialogs.bs` and names it in its feature's entry. A new screen or panel is named in its feature's entry, and so is a new function that branches on the server's version.

One entry covers one thing at the size a user would name it, such as "a row of a movie's special features". This one is from `picture-and-sound.yml`:

```yaml
- id: dolby-vision-in-mkv
  sees: Dolby Vision is kept for MKV files, which Roku cannot play as Dolby Vision directly
  server: '10.9.0'
  page: hdr-dolby-vision
  fixture: [dolby-vision-mkv]
  settings:
    playbackPreserveDovi:
      none: It changes the stream and no screen
  screens:
    none: A screenshot cannot show Dolby Vision
  unit: [tests/source/unit/api/ItemsDoviHandling.spec.bs]
  rta:
    owed: No test plays a Dolby Vision video
```

| Field | Required | What it holds |
| --- | --- | --- |
| `id` | yes | A short name that never changes, unique across every group |
| `sees` | yes | One sentence on what the user sees or can do |
| `server` | no | The oldest Jellyfin version it needs, in quotes. Leave it out when every supported version works |
| `page` | yes | Its user page: the file name in `docs/user/features/`, without `.md` |
| `fixture` | no | What CI's test server must have to show it, by [its name in the list](#name-what-the-test-server-needs) |
| `settings` | no | Each setting it covers, with the screens captured with it changed |
| `api` | no | The functions it uses that branch on the server's Jellyfin version, with their namespace (`languageFilters.supported`) |
| `dialogs` | no | The dialogs it opens, by their `DialogId` in `source/utils/dialogs.bs` |
| `components` | no | The screens and panels it is drawn on, by component name (`SearchScreen`) |
| `screens` | yes | The screens in `tests/rta/screens.js` that show it |
| `unit` | yes | Its Rooibos spec files. A `*` matches several |
| `rta` | yes | The RTA spec files that test its main path. A `*` matches several |

When something is missing, write why in place of the value. `page`, `screens`, `unit`, `rta` and each setting take either:

- **`owed`:** it should exist and does not yet. Say what is missing.
- **`none`:** it never will. Say why.

Put the reason on its own line, as in the example: inside `{ }`, a comma would cut it in two.

The check proves a spec file exists, not that it tests the feature. That part needs a reviewer.

### Name what the test server needs

`fixture` lists needs by name. The names are in `FIXTURE_NEEDS` in [`fixture-contract.js`](../../tests/rta/lib/fixture-contract.js), grouped by subject. If yours is not there, add it with one plain sentence:

```js
'second-server': { what: 'A second Jellyfin server' },
```

Whoever adds the content to the server also adds `provedBy`, which names what fails CI's RTA run when the content is gone. That is a check in [`rta-preflight.js`](../../scripts/rta-preflight.js) or a spec in `REQUIRED_FIXTURE_CASES`:

```js
trickplay: { what: 'Trickplay images for a movie', provedBy: ['hero-trickplay'] },
```

When a screen shows the feature, the content must be there for the screenshot user too. Put its check in `checkContent()` in `rta-preflight.js`, which runs as both users.

The check fails a need no entry lists, and a `provedBy` that names neither.

A watch history or a Home arrangement is not a need: a test sets it, so its dates never go stale. `newViewer()` in [`viewer.js`](../../tests/rta/lib/viewer.js) makes an account for one test, and [`viewing-history.spec.js`](../../tests/rta/specs/viewing-history.spec.js) shows how to use it.

### What a feature cannot owe

A pull request that adds a feature cannot add an `owed` to `unit`, `page`, `rta` or `screens`. The check compares its entries with the base branch, so an `owed` that was already there can stay.

- **The RTA test or the screen needs something CI's test server lacks:** [name it in `fixture`](#name-what-the-test-server-needs), and `rta` and `screens` may be `owed`. A need with `provedBy` is on the server already, so it is no reason to owe them.
- **It will never exist:** use `none`, with the reason.
- **You found an older feature with no entry:** add it in a pull request of its own, where it may owe anything.

### When no entry changes

A pull request that adds a feature must change a group's file. That is any title whose type is in the **Added** section of `CHANGELOG.md`, such as `feat`. Two cases have nothing to change: no user sees the feature yet, or its entry is already right. Say which on a line of its own in the description:

```text
No catalog change: Nothing shows until the player uses it
```

If the change is not a feature, such as a CI job, give the title the type that fits instead.

### Exempt something

Exempt a screen, dialog, setting or version branch when no single feature owns it, or no user can reach it. Add its name and the reason to [`exempt.yml`](feature-catalog/exempt.yml), under the field it would be in:

```yaml
api:
  resolveApiVersion: >-
    Works out the API version that every other branch reads
```

The check fails an exemption whose name is gone from the app or is in an entry. Most new things need an entry, not an exemption.

The check cannot see a panel built on plain `Group` rather than `JRGroup`.

## A bug fix

- **Add a test that fails without the fix.** Use a unit spec when one can reach the logic.
- **When RTA caught the bug and the unit specs passed, add a unit spec too,** where one can reach the logic. Unit specs run on every pull request and RTA runs at night, so the spec catches it before the merge.

## Which test to write

| Test | Use it for | When CI runs it |
| --- | --- | --- |
| Rooibos unit spec (`tests/source/unit/`) | Logic: what a function returns or a component sets | Every pull request that changes app or spec files |
| Rooibos integration spec (`tests/source/integration/`) | The registry, migrations and parts working together | With the unit specs |
| RTA test (`tests/rta/`) | The real app on a device: screens, focus and navigation | Nightly, and on `release-*` branches |
| Screenshot | What a user sees. A person judges it | Never: a maintainer's command takes it, and the pull request shows it |

[Testing](../architecture/testing.md) says how the suites are built and run.

## Exceptions

No check can hold these, so each is on you and your reviewer:

- **A bug fix has its test.** Whether a test covers the bug needs reading.
- **Each new test was seen failing once,** on something broken on purpose. A test that never failed may check nothing. In BrighterScript, the broken code must still build: an unused variable or a line after a `return` is a build error, and then no test runs. Change a value in the function under test instead. Say in **Testing** what you broke. A device case has more ways to pass without checking anything ([how to prove one](rta-tests.md#prove-a-new-case)).
- **Run RTA before you open a pull request that changes navigation or a screen.** CI has one Roku for it and a full run takes about an hour, so it can't run on each pull request. Run `npm run test:rta`, or `npm run test:rta:affected` for the areas you changed ([how](rta-tests.md#run-tests-for-the-areas-you-changed)). Use your own Jellyfin server or the public demo ([how](rta-tests.md#choose-the-server)). With no Roku, say so in **Testing**.
- **Every need of the test server is in `fixture`.** Only a person knows what a feature needs. An RTA test that skips in CI is the sign of a missing one.
- **A new setting's screenshots.** They may be `owed`, because no RTA screen can change a setting yet. [#1680](https://github.com/jellyrock/jellyrock/issues/1680) tracks it.
- **A changed screen's picture.** The `Pictures` status shows whether a pull request answered for its pictures, and never blocks it: which screens changed is a judgment ([how](rta-tests.md#pictures-in-a-pull-request)).
