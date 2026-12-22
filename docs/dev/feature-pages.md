---
topic: feature-pages
related-files:
  - docs/user/features
  - docs/user/jellyfin-server-plugins.md
  - tests/rta/screens.js
  - scripts/lint/docs-check.cjs
last-reviewed: 2026-12-22
---

# Document a feature

Every feature a user can see has one page in [`docs/user/features/`](../user/features/). Users read it on docs.jellyrock.app. Its frontmatter holds the facts about the feature (what it does in one sentence, what it needs, when it shipped), so other pages can reuse them instead of restating them.

## When a pull request needs a page

- A `feat` pull request that adds a feature users can see adds its page in the same pull request.
- A pull request that changes what a feature does, what it needs or how to use it updates the page.
- A refactor, a test or a tooling change needs no page.

## Write the page

1. Create `docs/user/features/<feature>.md`, named for what the user does: `manage-subtitles.md`, not `subtitle-panel.md`.
2. Start it with the frontmatter below, then a sentence-case `#` title.
3. Write these parts, and leave out one that has nothing to say:
   - An opening paragraph: what the feature does for the viewer. The feature's page on jellyrock.app leads with it under the title, and the feature's cards show the pitch instead, so the paragraph has to stand on its own. Keep it to plain text and **bold**: links in it show as their text there.
   - `## What you need`: everything the feature depends on, such as the server version, any plugin, account permissions, and Roku or TV models. Every page has it. Open it with a list, and start each bullet with one bold sentence that names the need; detail and explanations may follow. jellyrock.app lists the bold sentences on the feature's page, under the Roku OS floor. A feature that runs on any supported server says so in a bullet that starts with **Any Jellyfin server JellyRock supports.**, with no version number to go stale. `npm run lint:docs` fails when the section is missing, breaks this shape, or leaves out a need the frontmatter names: a newer `server`, each plugin, and the HTTPS server and plugins.
   - How to use it, under a heading in the user's words.
   - `## Settings`: the settings that change it, each linked to its entry in [App settings](../user/app-settings.md).
   - `## Troubleshooting`: what goes wrong and how to tell why. Start each bullet with what the user sees, in bold, as one sentence, or put it in a table's first column. The [Troubleshooting](../user/troubleshooting.md) page lists those, each linked to this section. It drops quote marks and the closing period, so the sentence must read well without them: quote an on-screen message in the guide, but name the problem first when the message is only part of the sentence (**A recording won't schedule or cancel.** JellyRock says "Failed to schedule recording").
4. Link the other user pages one folder up, for example `../app-settings.md#playback-media-segments`. The docs site rewrites the links, so they work on GitHub and on the site.
5. Run `npm run lint:docs`.

[Media segments](../user/features/media-segments.md) is a short page in this shape.

## The frontmatter

```yaml
---
pitch: Skip the intros, outros, recaps, previews and commercials your server has marked, or get a button to skip them.
since: 2.9.0
server: 10.10.0
plugins: Chapter Segments Provider, Intro Skipper
---
```

| Field | Required | What it holds |
| --- | --- | --- |
| `pitch` | yes | One sentence, at most 120 characters, saying what the viewer gets. Plain words, no claim the code doesn't back. |
| `since` | yes | The JellyRock release the feature first shipped in. Later additions to the feature don't change it. A new feature's page says `unreleased`: publishing the release that ships it changes that to the version ([Releases](../admin/releases.md#4-publish-the-release)). |
| `server` | yes | The oldest Jellyfin server the feature works with. A feature that works on every supported server takes the floor, `10.7.0`. |
| `plugins` | no | The server plugins it needs one of, separated by commas, each named as in the table in [Jellyfin server plugins](../user/jellyfin-server-plugins.md). Add a new plugin's row there first. |
| `screenshots` | no | Names of gallery screens (`capture.eligible`) in [`tests/rta/screens.js`](../../tests/rta/screens.js), separated by commas. Their images are in [jellyrock/screenshots](https://github.com/jellyrock/screenshots). |
| `httpsserver`, `httpsplugins` | no | What the feature needs on an HTTPS server when that differs from HTTP: the oldest Jellyfin server and the plugins, named as for `plugins`. Set both or neither. |
| `highlight` | no | A rank from 1 to 6: the README lists the ranked features in that order, then links the features index. Leave it out otherwise. Rank the features that best say what JellyRock does, the strongest first; no two pages share a rank. |

Write one `key: value` per line, with no quotes and no nesting. `npm run lint:docs` fails when a page has no frontmatter, misses a required field, has a field not in this table, or holds a value that doesn't match the app: a `since` newer than the app's version or with no release heading in `CHANGELOG.md`, a `server` older than the floor or above the `newest` line in [`jellyfin-version-boundaries.yml`](jellyfin-version-boundaries.yml), a plugin or screenshot key that isn't listed, a `highlight` that is not a rank from 1 to 6 or repeats another page's, or a value that YAML reads differently, such as one with a colon and a space. Reword that value.

## What the catalog adds

`npm run docs:features` writes the pages' facts to `docs/feature-catalog.json`, which the website reads. Each feature's `intro` is its opening paragraph, and its `needs` are the bold sentences of its `## What you need` list. The website builds a page for each released feature from these facts, at `jellyrock.app/features/<file name>/`. The catalog adds facts no page holds, so never write them in frontmatter:

- `sinceDate`: the date of the feature's `since` release, read from that release's heading in `CHANGELOG.md`, or `null` while the page says `unreleased`. The website marks a feature new for a while after this date.
- `app.serverNewest`: the `newest:` line in the version map. See [Claim a new major line](jellyfin-server-versioning.md#claim-a-new-major-line).
- `app.rokuOsFloor`: the oldest Roku OS, from [`roku-os-floor.yml`](roku-os-floor.yml). `npm run lint:docs` fails while the README or the store listing names another version.

The same command writes the features index, the feature list in the README and the [Troubleshooting](../user/troubleshooting.md) page, so never edit those by hand.

`docs/feature-catalog.json` is for the website. The list of every feature with its tests and screens is [`docs/dev/feature-catalog/`](definition-of-done.md#write-a-catalog-entry).

## Move or rename a page

A page's file name is its address on docs.jellyrock.app. When you move or rename one, add its old and new paths to `MOVED_PAGES` in the docs site repo ([`jellyrock/docs`](https://github.com/jellyrock/docs), `user-docs/astro.config.mjs`), so links to the old address keep working.
