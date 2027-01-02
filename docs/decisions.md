# Decision notes (sub-ADR)

Lightweight notes for **sub-architectural** decisions — narrow, single-component,
or implementation-level choices that still carry a non-obvious *why* worth
keeping, but don't rise to an architectural / hard-to-reverse / cross-component
**Architecture Decision Record**. Those live as numbered, immutable ADRs in
[`docs/adr/`](adr/) — see [`docs/adr/README.md`](adr/README.md) for the index.

## When to add a note here

- **Has a non-obvious rationale** that wouldn't be apparent from the code alone.
- **Closes off alternatives** that someone else might reasonably re-propose.
- **Has a constraint or trade-off** worth re-evaluating later.

…but is **local in blast radius** (one component / file / tooling surface). If a
decision is architectural, hard-to-reverse, or cross-component, it's an **ADR**,
not a note. If every decision became an ADR, no decision would be architectural.

Don't add an entry for routine bug fixes, obvious choices, or time-bound state.

## Format

Each note is its own `H2` section: `## decision-id: <stable-kebab-slug>`, then
`**date**` / `**status**` (`accepted` | `superseded` | `withdrawn`), optional
`**supersedes**` / `**superseded-by**` / `**partially-supersedes**` /
`**partially-superseded-by**` / `**related-files**`, then 1-2 short paragraphs.
Slugs are unique, each field appears at most once, and **fields must sit in the
contiguous block directly under the heading** — the linter stops reading at the
first line of prose.

**Notes are append-only in their prose** — a superseded note gets a *new* note
that references it; you never rewrite the old note's body, and you never insert
mid-file. The one exception is the **supersede ritual**, which is a three-part
edit. [`docs/adr/README.md`](adr/README.md) states the same convention for ADRs:
a later decision "is written as a new ADR that references (and flips the status
of) the one it supersedes."

1. the new note declares `**supersedes**: <old-slug>`;
2. the old note's `**status**` flips `accepted` → `superseded`;
3. the old note gains `**superseded-by**: <new-slug>`.

Miss any part and the chain lies — a note still reading `accepted` while a
successor exists is worse than no record at all, since the maintainer's state briefing and every
future reader treat these journals as authoritative. The same holds in reverse:
a note reading `superseded` that names no successor leaves a reader no way to
find what replaced it.

### Partial supersedes, and the two statuses that aren't `accepted`

When only *part* of a note is replaced, the full ritual would be a lie — the
rest of it is still live. Use the partial pair instead, and leave **both notes
`accepted`**. This mirrors what the ADR tier already does ([ADR 0003](adr/0003-icons-material-rounded-house-style.md)
/ [0004](adr/0004-icons-outlined-by-default.md), [ADR 0008](adr/0008-server-upgrade-issue-filing.md)
/ [0011](adr/0011-server-upgrade-phase6.md)), where the partially-superseded
record keeps `**Status:** Accepted`:

- the successor declares `**partially-supersedes**: <old-slug> (<what moved>)`;
- the predecessor gains `**partially-superseded-by**: <new-slug> (<what moved>)`.

The scope annotation is **required** — a partial supersede that doesn't say
which part moved isn't a usable record. A note can be partially superseded by
one record and later fully superseded by another; both relationships coexist.

`**status**: withdrawn` is **terminal**: the decision was abandoned rather than
replaced, so a withdrawn note has no successor. It can neither be superseded nor
supersede anything — those are different fates, and collapsing them loses the
distinction between "we changed our minds" and "we replaced this."

Every pointer resolves **within this file**. A note superseded by an *ADR* has
no field for it — cross-tier relationships are written as prose markdown links
(`Refines [ADR 0023](adr/0023-cold-launch-cast-producer.md)`), which the link
checker already validates. If a note has grown ADR-grade, that promotion is a
judgment call made when the decision is recorded, not a
field.

`npm run lint:docs` validates all of the above — unique slugs, one value per
field, the status enum, both pairs resolving and symmetric, `superseded` naming
its successor, `withdrawn` staying terminal, and nothing pointing at itself — so
a half-applied ritual fails at push time rather than silently. ADR supersede
chains are prose and are **not** machine-checked. Use
the maintainer's capture tool, which applies all three
parts; raw markdown edits to this file are not the sanctioned path.

## decision-id: signals-backlog-scope

**date**: 2026-05-08
**status**: withdrawn
**related-files**: docs/signals-backlog.md, scripts/catchup-state.js, scripts/lib/signals-fetch.cjs

Withdrawn 2026-10-20: the journal this note scoped was retired by [ADR 0051](adr/0051-retire-signals-backlog.md). npm dependencies stay Renovate's.

`docs/signals-backlog.md` tracks external platform and upstream version signals (Jellyfin server, Roku OS) but explicitly excludes npm package dependencies. The exclusion holds because Renovate already tracks and proposes bumps for npm packages (`brighterscript`, `rooibos`, `roku-log` and the rest) — two systems tracking the same thing produces noise, not signal. The signal rows that were deleted (`brighterscript`, `rooibos`, `roku-log`) were manual-update-only and always stale; Renovate PRs surface the same information more reliably and sooner.

The auto-maintained design (aggregator fetches `latest_upstream` on each run of the maintainer's state briefing) required a second user-controlled field, `latest_acknowledged`, to separate "what's out there" from "what a human reviewed". A row is stale (banner-worthy) only when `latest_upstream != latest_acknowledged` and `status == watching`, which lets the aggregator update freely without triggering false-positive banners on rows the user already reviewed. The `--no-network` flag makes the aggregator testable offline. Considered: manual-only `last_checked` staleness (the prior approach, which worked for Renovate-covered deps but failed for platform signals because no Renovate bot tracks Roku OS or Jellyfin server major bumps).

## decision-id: placeholder-logo-tint

**date**: 2026-05-15
**status**: accepted
**related-files**: components/ItemDetails.bs

`ItemDetails` surfaces placeholder PNGs in the logo slot (via `getPlaceholderImagePath`) when no server image resolves. Unlike real server images — which render in their native colors and should stay white-blend — placeholder glyphs at logo size compete visually with the nearby title text when left at full-white. `onLogoLoadStatusChanged` tints any logo whose URI starts with `pkg:/images/placeholders/` to `colorBackgroundSecondary`, making it recede like a watermark rather than dominate the composition.

Detection via `Left(uri, 24)` prefix was chosen over a `m.isPlaceholder` flag because the flag would need to be cleared and reset at each `setItemLogo` call site (8+ branches) and could fall out of sync if the logo URI is reassigned without going through `setItemLogo`. The prefix is an invariant of the asset layout — every placeholder PNG lives under `pkg:/images/placeholders/` by build-pipeline convention — so the check is always accurate without coordination. Constraint worth re-evaluating if the placeholder asset directory is ever reorganized.

## decision-id: multichannel-audio-fallback-codec

**date**: 2026-06-03
**status**: accepted
**related-files**: source/api/items.bs, source/utils/deviceCapabilities.bs

When `optimizeAudioCodecListForSource` would strip every codec from a video transcoding profile's `AudioCodec` list for a multichannel (>2ch) source, it leads the list with the user's `playbackPreferredMultichannelCodec` (default `eac3`) rather than falling back to stereo `aac` (PR #574's first approach, for issue #573). The empty-list condition only ever fires on a passthrough device playing surround content, so `aac` — a stereo-output codec the optimizer exists to strip — merely avoids the crash while abandoning the bitstream surround path the hardware was set up for; a surround codec preserves it. The same logic also rescues the `truehd,opus` mp4 shape, which the server otherwise resolves to `opus` (an on-device-decode path, not bitstream surround).

The fallback is clamped to `{eac3, ac3}`. `dts` is excluded even though the setting offers it: the Jellyfin server emits no audio stream for a `dts` transcode target (its ffmpeg encoder is experimental — verified via `/Items/{id}/PlaybackInfo` probes against 10.11), so a `dts` fallback would itself re-trigger the empty-`AudioCodec` → `m3u8` server fallback that is issue #573. Both `eac3` and `ac3` are valid HLS audio targets in every video transcoding container (ts and mp4), so no per-container clamp is needed. Ruled out: the `aac` fallback (preserves no surround); honoring `dts` literally (unencodeable, re-triggers the bug).

## decision-id: rta-screenshot-store-website-split

**date**: 2026-06-10
**status**: accepted
**related-files**: tests/rta/screens.js, scripts/capture-screenshots.js, scripts/screenshots-store.js, docs/screenshots/screenshots.json, docs/dev/rta-tests.md

The RTA screen registry originally conflated "captured" with "ships in the Roku store" — every `capture.eligible` screen landed in `docs/screenshots/<locale>/` and `screenshots-store.js` bundled whole locale folders. The Roku store caps a listing at **6 screenshots** (we have exactly 6), but we want to grow the captured set well past 6 for a website screenshot *gallery* (a UX preview users can browse/share) plus functional-test regression coverage — which would silently push the store bundle past its cap. Split the one flag into two: `capture.eligible` (captured at all — written to `docs/screenshots/<locale>/` for the website gallery + dumped by `RTA_CAPTURE`) and `capture.store` (additionally part of the frozen Roku-store / homepage 6). `screenshots.json` now emits `screens` (the full gallery superset, in registry order) and `storeScreens` (the curated 6); `screenshots-store.js` copies only store-flagged screens, so `out/store/` stays at 6 regardless of how many gallery screens are added. The website renders the full `screens` set on its gallery page; its homepage teaser keeps its own list and does not read `storeScreens` (corrected 2026-12-01).

Ruled out: keeping one flat `eligible` set and curating the store bundle by hand (or by locale only) — that re-introduces the silent-overflow risk every time a screen is added. Adding a 7th store screen is now a deliberate Developer-Portal decision (flip `store: true` on one screen), not a code default. Extends `rta-functional-tests-vitest`; landed alongside the first website-gallery-only screens (Server Select, Settings), with more gallery screens (library views, the grid options dialog, per-item-type detail screens) following on the same branch. This supersedes the earlier intent (the #642 progress followup) to make capture-the-default turn *every* covered screen into a store image — the split deliberately decouples gallery breadth from the frozen store 6.

## decision-id: companion-net9-floor

**date**: 2026-07-17
**status**: accepted
**related-files**: (`jellyfin-plugin-jellyrock` repo) Jellyfin.Plugin.JellyRock/Jellyfin.Plugin.JellyRock.csproj, Jellyfin.Plugin.JellyRock/build.yaml

For the cold-launch producer (#668, phase `P2`) the JellyRock companion plugin floor-bumps from `net8` / Jellyfin.Controller 10.9 to **`net9` / 10.11**, dropping 10.9/10.10 support for all *future* companion releases — existing 10.9/10.10 servers stay on the last 10.9-`ABI` release, gated by the plugin-manifest `targetAbi`, and simply stop being offered newer versions. The phantom cast session must name the `User` entity (`ISessionManager.LogSessionActivity(User)` + `IUserManager.GetUserById`), which moved to `Jellyfin.Database.Implementations` in the 10.11 DB refactor, so a 10.9-floor build throws `TypeLoadException` the moment the phantom `JIT`-compiles on a 10.11 server. `jprm` ships **one `DLL` per manifest entry** and Jellyfin does no target-framework probing, so a single assembly cannot both carry the phantom and load on 10.9/10.10 — cold-cast is 10.11-only under every option.

Ruled out: (a) a **two-track `net8;net9` release** — keeps 10.9/10.10 receiving future *non*-cold-cast updates, but needs real release-pipeline surgery (two `jprm` invocations at different `targetAbi`, merged into one manifest) on the current single-track pipeline; deferred as revisit-if-demand. (b) a **reflection-based phantom in a single `net8` build** — fragile on exactly the version-sensitive surface that changed, unverified on 10.9, low reward. The floor-bump was chosen for simplicity given a young plugin (v0.2.0) whose install base skews to current-stable 10.11; the project's deliberate 10.9 compile-floor is the evidence weighed against it. Empirically confirmed: the `net9`/10.11 build loads and runs on a real 10.11.11 server with no `TypeLoadException`. To be absorbed into the forthcoming cold-launch **producer ADR** (which will cover the phantom architecture, the device-validation gate, and the `3rd-party-ECP` policy caveat); promote to a numbered ADR there.

## decision-id: deviceid-suffix-gate-10.11

**date**: 2026-07-17
**status**: superseded
**superseded-by**: `deviceid-header-authoritative`
**related-files**: source/utils/session.bs, source/api/baseRequest.bs, `source/remotecontrol/remoteProtocol.bs`, `docs/adr/0023-cold-launch-cast-producer.md`

JellyRock derives its server `DeviceId` as `serverDeviceName = device.id + user.friendlyName` (`user.SetServerDeviceName()` in `source/utils/session.bs`). Appending the username was a workaround for **old Jellyfin servers that revoked a device's sibling auth tokens on re-authentication**, so multiple users' saved tokens could coexist on one Roku for fast user-switching. The suffix makes `serverDeviceName` **unstable across startup** — bare `device.id` before login, `device.id + username` after (`SetServerDeviceName` runs post-login, from `Login()`) — and the auth-header `DeviceId`, the `ws://` socket URL, and the `/pair` report each capture it at a different moment, splitting one physical device+user into **two** Jellyfin sessions. On the HTTP (`ws://`) path this breaks the #668 cold-launch producer: the phantom keys on the `/pair` `DeviceId` while the live `ws://` `WebSocketController` lands on the *other* `DeviceId`, so the phantom never sees the app as open (double-presence). Reproduced on-device against a real Jellyfin 10.11.11 container.

Decision: **version-gate the suffix at server ≥ 10.11.** On 10.11+ use a bare, stable `device.id` (known pre-auth, so every session-creating channel agrees → identity continuity holds); on <10.11 keep `device.id + username` (unchanged behavior — and those servers have no cold-cast producer anyway, since the plugin is `net9`/10.11-floored per `companion-net9-floor`). The 10.11 boundary needs no version archaeology: cold-cast already lives *only* at 10.11+, and 10.11.11 was **empirically shown to allow multiple auth tokens per `DeviceId`** (two users authenticated on the same `DeviceId` both kept valid tokens), so the suffix is provably unneeded there. Ruled out: (a) disabling cold-launch on suffix-needing servers — unnecessary, no cold-cast-capable server needs the suffix; (b) hunting the exact pre-10.11 version where the server token-revoke bug was fixed — unnecessary, the 10.11 floor is a safe conservative gate; (c) keeping the suffix but finalizing `serverDeviceName` before auth — blocked, `friendlyName` comes from the post-auth user object. Pending client implementation in `session.bs`; must verify multi-user switching still works on 10.11+ and nothing else keyed on the suffixed name regresses. Cross-referenced from [ADR 0023](adr/0023-cold-launch-cast-producer.md).

## decision-id: cold-cast-admin-toggle

**date**: 2026-07-19
**status**: accepted
**related-files**: (`jellyfin-plugin-jellyrock` repo) Jellyfin.Plugin.JellyRock/Configuration/PluginConfiguration.cs, Jellyfin.Plugin.JellyRock/Configuration/configPage.html, Jellyfin.Plugin.JellyRock/Plugin.cs, Jellyfin.Plugin.JellyRock/RemoteControl/PairingDecision.cs, Jellyfin.Plugin.JellyRock/RemoteControl/PhantomSessionService.cs

The cold-launch cast producer (ADR 0023, #668) publishes a phantom cast target for every validated, reachable, closed Roku. This lets a server admin control that visibility on the companion plugin via two default-on switches on the plugin's first dashboard config page: `EnableColdLaunchCasting` (master — hide all closed devices) and `IncludeDevelopmentBuilds` (hide sideloaded `IsDev` builds, the test/CI-device case). Both default `true`, so existing installs and users without a sideloaded build see no behavior change; the admin who wants closed or dev targets hidden toggles once.

The gate lives **purely server-side at the publish layer** — a pure `PairingDecision.ConfigAllowsPublish(record, master, includeDev)` composed into `PhantomSessionService.RefreshPairingAsync`, which also skips the live ECP reachability probe when publishing is disallowed. Because the phantom is minted 100% server-side, a plugin-only gate needs **no Roku client change** and leaves the frozen long-poll wire contract untouched; the client keeps reporting `/pair` as before. Gating at *publish*, not at `/pair`, keeps the pairing store lossless, so toggling is instant and reversible with no re-pair wait (flip back on → republished on the next 30s tick; flip off → the existing `ShouldPublish==false` revoke path drops live phantoms on the same tick).

Ruled out: (a) **per-device admin selection** — deferred as more UI surface than v1 needs; the per-record `IsDev` / decision evaluation stays per-device-ready so a future per-device flag slots in with no schema break. (b) **client-side reporting suppression** — adds client↔plugin coupling and a cache-invalidation problem to save one cheap best-effort LAN POST, and on HTTP the client doesn't even probe `/info`, so it'd save nothing. (c) **purge-on-disable** — destructive, breaks reversibility (every device re-pairs on its next open, up to the 14-day window), and couples the toggle to the pairing subsystem it should stay orthogonal to. Refines [ADR 0023](adr/0023-cold-launch-cast-producer.md).

## decision-id: plugin-config-machine-state

**date**: 2026-07-19
**status**: accepted
**related-files**: (`jellyfin-plugin-jellyrock` repo) Jellyfin.Plugin.JellyRock/Configuration/PluginConfiguration.cs, Jellyfin.Plugin.JellyRock/Plugin.cs, Jellyfin.Plugin.JellyRock.Tests/PluginConfigurationPersistenceTests.cs

Non-admin-editable **machine state** stored in a Jellyfin plugin's `PluginConfiguration` (here, the cold-cast `Collection<PairingRecord> Pairings`, populated by `/pair` reports — see [`cold-cast-admin-toggle`](decisions.md) and [ADR 0023](adr/0023-cold-launch-cast-producer.md)) must be **`[JsonIgnore]` + re-injected on `UpdateConfiguration`**, or an admin settings save silently wipes it. Root cause, found live while testing the plugin's first config page: `System.Text.Json` serializes a get-only collection on the config API **GET** but cannot repopulate it on **deserialize** (default `Replace` handling), so every `updatePluginConfiguration` POST (what the config page's Save does) rebuilds the config with an **empty** `Pairings` and persists that. This wiped every validated pairing; with zero pairings the phantom service iterates nothing, so an already-published cast phantom was never revisited or revoked and lingered in "Play On" regardless of the toggle. A real data-loss regression introduced purely by adding the config page — the plugin had no admin save path before.

Fix (two parts, both load-bearing): (a) `[System.Text.Json.Serialization.JsonIgnore]` on `Pairings` keeps machine state off the admin JSON API entirely — the `XmlSerializer` that persists the plugin XML ignores the `System.Text.Json` attribute, so on-disk persistence is unaffected; (b) override `Plugin.UpdateConfiguration` to copy the server's current `Pairings` into the incoming config before `base` persists, so a settings save can never clobber it even from a stale config page snapshot or a raw POST. Ruled out: a plain setter on `Pairings` (would round-trip via the page, but a stale page snapshot or concurrent `/pair` could still overwrite the live set — the override is race-safe by always preferring server-owned state). Verified live on a real 10.11.11 server (save preserves pairings; toggling flips `SupportsRemoteControl` within the 30s phantom tick) plus a 3-case unit regression test exercising the real override. **Reusable rule:** any future non-admin state added to `PluginConfiguration` needs this same `[JsonIgnore]` + preserve-on-update treatment.

## decision-id: deviceid-header-authoritative

**date**: 2026-07-25
**status**: accepted
**supersedes**: `deviceid-suffix-gate-10.11`
**related-files**: `components/remotecontrol/RemoteControlTask.bs`, source/api/baseRequest.bs, `source/remotecontrol/remoteProtocol.bs`, `components/vendor/BrightWebSocket/web_socket_client/WebSocketClientTask.brs`, `docs/architecture/remote-control.md`

Jellyfin resolves a request's `DeviceId` from the `Authorization` header and **nowhere else** — it never reads the query string, and when the header omits `DeviceId` it silently substitutes the id the auth **token** was minted under (`AuthorizationContext.GetAuthorizationInfoFromDictionary`, verified identical in 10.7.7 / 10.8.13 / 10.9.11 / 10.10.7 / 10.11.11). A token's device row is fixed at mint time and never rewritten afterwards; only `DeviceName` and `AppVersion` are. The superseded note assumed the opposite — that the auth header, the `ws://` socket URL and the `/pair` report each capture the `DeviceId` at a different moment, so stabilizing the *computed* name would be enough. It is not: the `&deviceId=` parameter on the socket URL is inert, so a header-less `ws://` upgrade inherits the token's binding. On an install upgraded from a build older than #721 that is the old suffixed id, which put the command channel on a different Jellyfin session than the REST API, the capabilities POST and the `/pair` report — the cast target resolved but commands were delivered where the app wasn't listening (#743). #721 did not fail to engage on those installs; it **introduced** the split, and passed on-device testing only because a fresh install mints a bare-bound token so the advertised id and the binding coincide by construction.

Decision: **the advertised `DeviceId` is authoritative, and every channel that opens a Jellyfin session must send the `Authorization` header** — `RemoteControlTask` sends `buildAuthHeader(false)` on the `ws://` upgrade handshake. Sessions are keyed `GetSessionKey(client, deviceId)`, so "same `Client` + same `DeviceId`" is the whole invariant, and the token's stale binding becomes irrelevant rather than something to repair. Ruled out: (a) a registry migration clearing saved tokens to force a re-mint — forces a Roku-remote password re-entry across the entire install base to fix a subset, and doesn't remove the split, so the next `DeviceId` change re-breaks it; (b) adopting the server's binding by omitting `DeviceId` from the header — also needs no re-login, but it inverts control to the server, leaves the app unable to filter `/Sessions?deviceId=` for its own session, and rests on a fallback Jellyfin's own source marks `// TODO: Remove these checks`. Accepted trade-offs: the free-text device name is omitted from the socket header (the handshake is written as a raw string with no header-encoding layer, and the server already holds the name on the token's device row), and `api_key` stays on the socket URL so a reverse proxy that strips `Authorization` degrades to the old behavior instead of failing to connect. Refines [ADR 0023](adr/0023-cold-launch-cast-producer.md).

## decision-id: ci-lint-parity-meta-gate

**date**: 2026-07-30
**status**: accepted
**related-files**: `scripts/lint/ci-parity-check.js`, `package.json`, `.husky/pre-push`, `.github/workflows/_lint-docs.yml`, `docs/architecture/build-and-tooling.md`

CI does **not** run the `npm run lint` aggregate and will not be changed to. It stays assembled from ~11 path-filtered per-domain reusable workflows (`_lint-*.yml`), and the two surfaces are kept honest by a meta-gate — [`scripts/lint/ci-parity-check.js`](../scripts/lint/ci-parity-check.js) fails when any aggregate member has no CI home, with a `LOCAL_ONLY` allowlist that requires a written reason per entry and treats a stale entry as a failure. The problem this solves was real and had been live for a long time: three checks (`lint:promise-ratchet`, `docs:api-manifest:check`, `lint:dictionary`) were in the aggregate and in no workflow, so they gated nothing — and `.husky/pre-push`, `promise-ratchet.cjs`, `scripts/CLAUDE.md`, `build-and-tooling.md` and `async.md` all asserted the opposite, four of them by inferring "it's in `npm run lint`, therefore CI-blocking." The #551 anti-backslide ratchet in particular blocked nothing from the day it landed.

Ruled out: **making CI run `npm run lint` in one job**, which is the obvious fix and genuinely tempting ("CI runs exactly what you run", and the whole class disappears). Rejected on cost: the aggregate includes `validate` (a full BrighterScript compile) plus Prettier and spellcheck over the whole tree, which today run as parallel path-filtered jobs. Collapsing them means a docs-only PR pays a full BSC compile, CI wall-clock rises materially, and 11 granular job results become one opaque red "lint" — a real DX regression traded for conceptual tidiness. The meta-gate buys the same guarantee at the cost of one small script that uses only the Node standard library — no new dependency, and no `npm ci` added to the job that runs it. Also ruled out: fixing the three gaps without the gate (leaves the class intact — the next check added to the aggregate silently repeats it). Accepted trade-off: a new check must still be wired in **both** places by hand; the gate catches the omission but can't pick the right workflow, so the docs now say so explicitly. Two known residual gaps, both filed as [`ci-path-filters-unverified`](architecture/tech-debt.md#ci-path-filters-unverified): the gate proves a check has *a* CI home, but not that that home's path filter actually matches the files the check reads, nor that its status-check context is **required** on `main` (a non-required context runs and reports red without blocking a merge — `floor-system` and `issue-templates` were both in that state, and were added to branch protection alongside this change). Directly mirrors [`validate-deps-workflow-sync.cjs`](../scripts/lint/validate-deps-workflow-sync.cjs), which guards the same class one layer down, and is wired beside it in `_lint-docs.yml`.

## decision-id: decisions-supersede-schema

**date**: 2026-07-31
**status**: accepted
**related-files**: `docs/decisions.md`, `scripts/lint/docs-check.cjs`, `.claude/skills/docs-lint/SKILL.md`, `docs/architecture/build-and-tooling.md`

`docs/decisions.md` recognizes **two** validated supersede shapes rather than one. The **full** ritual is the three-part edit it always was — the successor declares `**supersedes**`, and the predecessor flips to `**status**: superseded` and gains `**superseded-by**`. The **partial** shape is new: when only part of a note is replaced, both records stay `accepted` because both are still live, and the relationship is carried by `**partially-supersedes**` / `**partially-superseded-by**`, each requiring a `(scope)` annotation naming what moved. That mirrors the ADR tier, where [ADR 0003](adr/0003-icons-material-rounded-house-style.md)/[0004](adr/0004-icons-outlined-by-default.md) and [ADR 0008](adr/0008-server-upgrade-issue-filing.md)/[0011](adr/0011-server-upgrade-phase6.md) both keep `**Status:** Accepted` on the partially-superseded record. `withdrawn` is terminal — abandoned, not replaced — so a withdrawn note can neither be superseded nor supersede anything; collapsing the two would lose the distinction between "we changed our minds" and "we replaced this." Every pointer resolves to a slug **within this file**; note↔ADR relationships stay prose markdown links, which the link checker already validates. [`docs-check.cjs`](../scripts/lint/docs-check.cjs) enforces all of it under category `decisions-supersede-chain`.

Ruled out: **forbidding partial supersede in notes and routing it to an ADR.** Cheaper (a message string instead of two fields) and defensible on evidence, since no note has ever needed one. Rejected on the shape of the bad path: an author who has a partly-replaced note hits a hard push failure whose only sanctioned remedies are promoting a two-paragraph note to a numbered ADR (wrong-sized) or marking it fully `superseded`, and the second passes the gate silently while destroying the "still partly live" truth. A gate that makes the journal-corrupting move the path of least resistance re-introduces exactly the harm it was built to prevent. The ADR tier's base rate pointed the same way: of its three supersede events, two are partial. Also ruled out: **letting `**superseded-by**` accept an ADR target.** It would invent a second cross-tier mechanism beside the prose-link convention already in constant use in both directions, for a lifecycle with zero instances: no note has ever been promoted out of this file, and the capture tool's one-tap "promote to an ADR" is capture-time routing of a *new* record, not a lifecycle on an existing one. Accepted trade-off: the partial fields may go unused; that cost is two fields in a validator, against a failure mode that corrupts the journal.

## decision-id: ws-socket-thread-release

**date**: 2026-07-31
**status**: superseded
**superseded-by**: `syncplay-socket-runs-in-receiver`
**related-files**: `components/vendor/BrightWebSocket/web_socket_client/WebSocketClientTask.brs`, `components/remotecontrol/RemoteControlTask.bs`, `source/api/userAuth.bs`, `scripts/lint/socket-thread-release-check.js`, `docs/architecture/remote-control.md`

A Roku OS Task thread is not released by dropping the node reference, so the vendored `WebSocketClient` — one fresh node per connect attempt — leaked a thread per reconnect toward the 100-thread hard cap (the `&h29` class in #728). Three mechanisms now release it, and the node is **single-connection** as a result: reopening after close needs a fresh one. The load-bearing detail is *where* the loop's exit test sits. `m.ws.run()` both performs the CLOSED transition and posts the final `ready_state`/`on_close`/`on_error` messages to the port, so a drained-port observation taken before `run()` says nothing about what `run()` then enqueued — an exit test placed after `run()` releases the thread with the terminal events still queued, `m.top.on_close` never lands, and `RemoteControlTask.connectAndPump` blocks forever instead of reconnecting. The test therefore sits at the head of the loop body, armed by a flag set after `run()`. `SignOut` reads the published `socketNode` into a local before stopping it, because `control = "STOP"` does not join the receiver thread and re-reading the field races `closeSocket()` clearing it.

Ruled out: **reverting the vendored change and relying only on `closeSocket()`'s `control = "STOP"`.** It does cover every reconnect — `connectAndPump` returns only through that path — and it avoids narrowing an upstream contract. Rejected because it leaves a child orphaned by an abnormal receiver exit running forever, and because it rests on `STOP` reliably killing a thread parked in `wait()`, which is asserted throughout this codebase but never measured; keeping both mechanisms is correct under either answer. Also ruled out: **keying the exit on having forwarded `on_close`/`on_error` rather than on a drained port** — a benign mid-session `on_error` (a failed send while still OPEN) would arm it early, and the invalid-URL path posts no `on_close` at all. Accepted constraint: this is vendored code no test can reach (RTA drives `https://`, the receiver only runs on `http://`, and Rooibos cannot hold a real socket open and drop it), so the ordering is gated statically by `npm run lint:socket-thread-release` and exercised by a Vitest model whose loop ordering is read back out of the real file. Re-evaluate on any upstream `BrightWebSocket` re-sync.

## decision-id: latest-rows-failure-vs-empty

**date**: 2026-08-02
**status**: accepted
**partially-superseded-by**: home-row-failure-tile (the five-row asymmetry; recovery by user retry)
**related-files**: `components/home/LoadLatestRowsTask.bs`, `source/home/latestRows.bs`, `components/home/HomeRows.bs`, `source/api/apiPipeline.bs`

A request that never answered says nothing about what a library holds, so Home's latest-media rows distinguish it from an authoritative empty result. Result children carry a status: `ok` may act on the list (an empty one still removes the row — that is how a genuinely empty library clears), while a timeout or transport failure is skipped and the existing row stands untouched. Before this, any empty result removed the row, so a flaky network deleted good content on refresh — the failing path emitted an empty row and `populateRowFromData` removes a row it is handed an empty list for.

Ruled out: retry-in-place, which adds a second timeout budget to a path that already recovers. The safety rests on `Home.refresh()` firing from `onScreenShown` on every return to Home, so a failed row self-heals on the next navigation instead of sticking — re-evaluate this note if that trigger ever becomes conditional. Note the asymmetry this introduces: the other five Home rows still feed `populateRowFromData` directly and DO clear on failure; only the latest rows carry the status. Verified on device by pointing the server URL at a closed port mid-load — 11 injected failures left all 9 rows intact with unchanged item counts.

## decision-id: latest-rows-no-mid-run-restart

**date**: 2026-08-02
**status**: superseded
**superseded-by**: latest-rows-new-node-per-run
**partially-superseded-by**: pipeline-budget-charges-wait-only (the stalled-run backstop now measures silence since the last delivered row, not time since the run started)
**related-files**: `components/home/HomeRows.bs`, `source/home/latestRows.bs`, `source/constants/timeouts.bs`

A Home refresh that lands while a latest-rows run is in flight now SKIPS, leaving the running orchestrator to finish, instead of STOPping it and setting `control = "RUN"` again on the same reused Task node — the rule `updateHomeRows()` already applies to the other five persistent tasks. Roku documents the hazard the old shape carried: "if a Task node is already in a given state as indicated by its state field, including RUN, setting its control field to that same state value has no effect" (dev-doc `DEVELOPER/core-concepts/threads.md`, "Re-running a task"). The restart therefore worked only if the STOP had already moved `state` to `stop` by the time the RUN was written; STOP-via-control is a documented path to that state, but nothing documents the transition as synchronous with the field write, and under the losing ordering the refresh silently did nothing. The guard removes the dependency — a running task is never STOPped, and a task that has returned is in `stop`, where RUN is documented to take.

The collision is reachable by construction, not by luck: sgRouter SUSPENDS Home on a forward push rather than destroying it (`Router.brs` routes the outgoing active view through `suspendView`, not `beforeViewClose`), `Home.onScreenHidden` stops no tasks, and teardown lives in `onDestroy`, which a revisit never reaches. Any return during a run overlaps it — the pool is FIFO over 3 slots, so the libraries fetch gating `startLatestMediaLoads` lands about one round trip after a slot frees, while the run still owes `(N-3)/3` more waves. How often real users land in that window is deliberately NOT claimed here: it needs telemetry, and one local server is a data point rather than evidence. It also does not need claiming — the guard is a safety property, and the old path had no mechanism preventing the collision at all.

Ruled out: **cancel-and-restart with run-id stamping** (the `m.programDetailsSeq` idiom from `components/liveTv/schedule.bs`) — it fixes the stale-child replay but leaves the documented no-op above in place. Also ruled out: **a fresh Task node per run** — unambiguous, and thread count would still be one, but it trades the file's persistent-task convention for an allocation per refresh to solve what the guard solves for free. Accepted constraint: the guard must never wedge, so `latestRows.runIsStalled` reclaims a run past `PIPELINE_RUN_MS + API_WAIT_MS` — a crashed orchestrator never delivers its last child, and without the backstop one dead thread would freeze these rows for the life of that Home instance. One reuse trap checked and currently clear: the same doc section warns that non-cloneable references created in a Task's `init()` reach only the FIRST thread the node launches. `LoadLatestRowsTask.init()` holds only `m.log` (an AA of functions plus an `roSGNode` — all on the cloneable list), and `apiPipeline` creates its `roMessagePort` and `roTimespan` inside the task function, so each run gets its own. Keep it that way; an `roXxx` added to that `init()` would be `invalid` from the second run onward.

## decision-id: photo-unresolvable-failure-policy

**date**: 2026-08-03
**status**: accepted
**related-files**: `components/photos/PhotoDetails.bs`

A photo whose URI won't resolve now raises a non-blocking toast and advances to the next slide, and after `MAX_CONSECUTIVE_PHOTO_FAILURES` (3) consecutive failures stops advancing rather than cycling. The reason skipping is the right default is a property of this screen specifically: `PhotoDetails.xml` draws exactly one full-bleed `Poster` plus a status label that is opacity-0 outside the slideshow-paused flash, and `init` sets `isOverhangVisible = false`. There is no title, date, or chrome — so a failed photo shows the user nothing new, and `photo.uri` is left untouched, meaning the previous frame stays up. Skipping therefore hides nothing, which is the usual argument against silently skipping.

Ruled out: **a blocking modal** (the prior behavior) — it interrupts a slideshow the user is passively watching, which is the wrong shape for a per-item failure. That path was almost certainly never exercised anyway: the pre-existing guard tested `isValid()` on a SceneGraph `string` field, which never goes invalid.

> **Correction (2026-08-09).** This entry originally also ruled the modal out as *non-viable*, on the grounds that `showDialog` builds an `roFontRegistry` for text metrics and that "is a MAIN|TASK-only component Roku refuses to construct on the render thread." **That is false** — measured on device (Streaming Stick 4K, Roku OS 15.2.4): constructing `roFontRegistry` inside a component `init()`, which is unambiguously the render thread, succeeds and returns usable font metrics. The claim was reasoned from the component's category rather than measured, and its phrasing only parses if main and render are the same thread, which they are not. The decision above stands on its remaining grounds; only that rationale was wrong. See [threading.md](architecture/threading.md). Also ruled out: **unbounded skipping**, because random mode has no end-of-list terminator, so a wholesale failure (an unset server URL fails every photo) would cycle a blank screen indefinitely; the bound converts that into a stop. Constraint worth re-evaluating: the bound of 3 is a judgment call with no measurement behind it, and once #757's render-thread-safe `JRDialog` lands the terminal case could become a real dialog instead of simply halting.

## decision-id: no-refill-on-completion

**date**: 2026-08-04
**status**: accepted
**related-files**: `source/api/apiPipeline.bs`, `docs/dev/home-first-paint-performance.md`

`apiPipelineNext` tops the pool up ONCE per call, at the top of its loop, and deliberately does not refill again immediately after taking a completion. The rejected design is intuitive and will be re-proposed by anyone reading the slot accounting: the caller does real per-result work (transform, build `ContentNode`s, `appendChild`) on the same thread between calls, so the slot a completion just freed sits idle for all of it — at `SLOT_COUNT = 3` that reads as a third of the pool parked for the length of the run.

It was implemented, measured and reverted. Across six independent comparisons on three device tiers (n=30 on a 512 MB Stick over four separate build/deploy passes, n=10 each on a Stick 4K and an Ultra, same server, 11 libraries) it was slower every time and never faster — roughly 1-3%, sign test p=0.031. Per-device Mann-Whitney was not significant, so this is evidence of NO BENEFIT rather than proof of harm, and the original justification (a 2673 to 2586 ms median at n=4) did not reproduce. Two things worth knowing before re-opening it: the per-column split is noise-dominated at these sample sizes — at n=10 `wait` appeared to confirm the mechanism and at n=30 it reversed — and the method resolves only ~120 ms and up, so a genuine sub-1% win would be invisible either way. Re-propose it only with a measurement that clears that floor.

## decision-id: rta-interrupt-restore-scripts-only

**date**: 2026-08-07
**status**: superseded
**superseded-by**: `rta-registry-lifecycle-outside-vitest`
**related-files**: `tests/rta/lib/seed.js`, `scripts/capture-screenshots.js`, `tests/rta/demos/run.mjs`

`armSessionRestoreOnInterrupt` is armed only from MAIN-PROCESS scripts — `scripts/capture-screenshots.js` and `tests/rta/demos/run.mjs` — and deliberately NOT from the Vitest specs, even though all five call `snapshotSession` and all five are interruptible. Without this note the omission looks like one someone should "finish".

Measured 2026-08-07 rather than assumed. Vitest 4 runs specs in forked child processes (`isMainThread=true`, `ppid != pid`) that share the parent's process group, so a terminal Ctrl-C genuinely reaches them — the handler is not unreachable. It is simply too slow: Vitest tears the child down before a ~30s restore (cold restart plus verify) can complete. A deliberately interrupted run — SIGINT to the whole process group, matching Ctrl-C — produced no restore output and left the device signed into `demo.jellyfin.org`. Arming there would read as protection that does not exist, which is the failure mode this repo has already paid for twice (a code comment guarding the seed path in the `relaunch`/`hardRelaunch` split, and the same shape again in `findHomeLibraryTile`).

The fix that WOULD work is moving the session lifecycle out of the three per-spec `snapshotSession`/`restoreSession` pairs into `globalSetup`, which runs in Vitest's main process. Declined for now, and this is a closed decision rather than an open followup: the exposure is a Ctrl-C during an otherwise unattended 13-minute suite, and recovery is a two-minute registry rewrite that the handler's snapshot-print makes mechanical. **Tripwire:** re-open if a device is actually stranded by an interrupted spec run, or if the suite becomes something people routinely sit and watch.

## decision-id: retire-hd-native-layout-refactor

**date**: 2026-08-07
**status**: accepted
**related-files**: `manifest`, `docs/architecture/build-and-tooling.md`, `resources/icons/README.md`

Retired the `hd-native-layout-refactor` tech-debt slug (and closed #419) instead of implementing it. Hardware verification on a device with a 720p UI (Roku Stick `3600X`) disproved its premise: the FHD design space + OS framebuffer downsample renders 720p correctly (it's supersampling, not "lossy autoscale"), and `$$RES$$` autosub selects per-resolution assets by *device* UI resolution even under `ui_resolutions=fhd` (`r2d2_bitmaps` showed the `_hd` triples loaded, decoded at physical output size) — so the #560 icon pipeline already delivers native-resolution bitmaps with no layout refactor. A second finding hardens the call: `GetUIResolution()` returns the *device's* resolution (1280×720) even when the manifest declares only `fhd`, which made the parked foundation branch's "no-op until the manifest flips" scaling actively wrong on 720p devices.

Closes off: declaring `ui_resolutions=hd,fhd` and converting ~223 hardcoded `1920`/`1080` coordinates to runtime reads. Scope limit: this verdict covers 720p only — SD/480p output (CRT displays, non-square pixels) remains unverified on real hardware and may need a different strategy; that stays tracked as tech-debt slug `sd-resolution-native-support`. Re-open trigger for the HD side: concrete low-end-device perf/memory data implicating rendering in the FHD design space — and evaluate a root-scene `scale` field before any coordinate rewrite. The 720p `Gradient` banding found during the same verification is tracked separately as #777.

## decision-id: genre-skeletons-batched-not-per-row

**date**: 2026-08-07
**status**: accepted
**related-files**: `components/ItemGrid/LoadItemsTask2.bs`, `components/ItemGrid/BaseGridView.bs`, `docs/architecture/async.md`

The Genres view paints its rows early by publishing genre ids and titles in ONE cheap write, then filling them from the single `content` batch it always used. It deliberately does NOT deliver each genre's items as that genre's fetch lands, even though the per-row shape is what "progressive" usually means and is what `LoadLatestRowsTask` does for Home.

Per-row delivery was built and measured before being rejected, so this is a closed question rather than an untried idea. Same data, same nodes, 9 thread crossings instead of 1: task-thread `emit` went 220 → 734 ms and the whole run 520 → 1403 ms on a Streaming Stick 4K. Rendezvous cost is paid per crossing well before it is paid per byte, and the grid's per-genre transform (~26 ms) is far too small to hide a ~64 ms handoff — which is exactly why Home can afford the same shape and this screen cannot: Home's per-row transform is ~120 ms. Shipping built `ContentNode`s for the skeletons instead of `{ id, title }` AAs cost a further ~136 ms on that one crossing, hence the render thread building its own row nodes (`HomeRows.createSkeletonRows` does the same). The general cost model lives in [`async.md`](architecture/async.md); this note records the choice for this screen.

Accepted trade-off: total load grows ~280 ms (520 → 844 ms at 8 genres, 802 → 1081 ms at 23) to buy first paint at ~210 ms regardless of genre count. That holds because first paint tracks the single genre-list query while the blank time it replaces scales with genre count and round-trip latency — measured flat at 206 ms / 221 ms across 8 and 23 genres, with the blank time removed nearly doubling. **Tripwire:** re-open if a measurement shows the added total time growing with genre count (it did not between 8 and 23), or if per-row fill becomes worth its crossings on a high-latency server, where the wait between samples is long enough to hide the handoff cost.

## decision-id: rta-registry-lifecycle-outside-vitest

**date**: 2026-08-10
**status**: accepted
**supersedes**: `rta-interrupt-restore-scripts-only`
**partially-superseded-by**: `registry-snapshot-outside-build-output` (snapshot location)
**related-files**: `scripts/rta-run.js`, `scripts/rta-restore.js`, `tests/rta/lib/registry.js`, `tests/rta/setup/global-setup.js`, `tests/rta/lib/seed.js`, `vitest.config.js`

An RTA run owns the device's registry for its duration, so that ownership lives in `scripts/rta-run.js` — a parent process that deploys, snapshots, runs Vitest as a CHILD, and restores — rather than anywhere inside Vitest. The snapshot is the WHOLE registry, every section and key, written to `out/rta/registry-<host>.json` before any seeding. The restore is a verified diff: delete sections the run created, null keys it added, put changed values back, cold-restart, compare everything, retry, then throw naming the differing keys. `LastRunVersion` is the single documented exception, because the app rewrites it on boot by design. Specs no longer touch the lifecycle at all.

Both of the designs this replaces were measured, not reasoned about. The five-key allow-list snapshot could not express "delete a section", so months of runs left `.178` carrying a demo-user registry section with a live `authToken` and a seeded `display.<libraryId>.landing`, plus a `demo` entry appended into `available_users` — and reported `VERIFIED CLEAN` every time, because it only ever verified its own five keys. An allow-list of "keys the seeds write" is structurally blind to everything the APP writes under a seeded session, which is why the replacement snapshots everything rather than a longer list. Separately, a SIGINT ~15 s into `npm run test:rta` left the device signed into `demo.jellyfin.org` with no restore output at all: `afterAll` does not run on a terminated process. That was the superseded note's own stated tripwire — "re-open if a device is actually stranded by an interrupted spec run" — and it fired in normal use, not in a contrived test.

The superseded note named `globalSetup` as the fix that WOULD work. It is not, and that is the load-bearing correction here: Vitest's reporter installs its own SIGINT handler that calls `process.exit()` on a 1 ms timer (`addCleanupListeners`, `vitest/dist/chunks/cli-api.*.js`), so a ~30 s restore armed anywhere inside the Vitest process is racing an exit it cannot win. Only a parent owning Vitest as a child escapes it; `globalSetup` now just refuses a bare `vitest` invocation, which would otherwise drive a device with no snapshot and no restore. Persisting the snapshot before seeding is what makes this recoverable rather than merely careful — a leftover file means the last run did not restore, so `npm run rta:restore` reapplies it and the next run repairs the device BEFORE taking its own snapshot, closing the compounding failure where a stranded run's dirty state silently becomes the next run's baseline. Verified on `.178` 2026-08-10: a mid-suite SIGINT restored the full registry to 0 differences, as did two full suites; dropping four redundant per-spec restores also took the suite 800 s → 728 s. **Tripwire:** re-open if Vitest ever exposes a teardown that survives its own interrupt handler, which would let the parent process go away.

## decision-id: device-lock-scoped-to-local

**date**: 2026-08-10
**status**: accepted
**related-files**: scripts/device-lock.js, docs/dev/rta-tests.md, docs/architecture/testing.md

The shared-Roku lock serializes LOCAL device runs against each other, and does not
try to serialize local work against CI. An ECP sweep of the LAN on 2026-08-10 found
three Roku devices: CI drives `.200` (the org-level `ROKU_DEVICE_IP` secret,
unmodified since 2026-03-18 and read by both device workflows and by RTA), while
local development drives `.177`. The two parties cannot contend through the
hardware at all, so a lock keyed on the device's own identity — which this one is
— cannot detect a collision that never happens. What it does catch is a second
terminal on the same device, and a local run deliberately pointed at `.200`.

Ruled out: **polling the Actions API so a local run yields to any in-flight device
workflow.** That was the original design and it shipped in an earlier revision of
this work. Its observable behavior was "you may not use `.177` because CI is busy
on `.200`" — blocking a developer from their own hardware to protect a device
nobody was touching — and it carried a hardcoded workflow-filename list that rots
silently on rename, a wait budget, and a poll loop whose anonymous-rate-limit
workaround existed only to afford the polling. Also ruled out: a device-resident
lock (ECP has no persistent write, and the ODC registry path is circular because
the lock must be taken before the deploy that installs ODC), and a filesystem
lockfile (the contending parties are different hosts).

The justification originally offered for the CI-yield check was PR #800, whose CI
run reddened while a local `npm run test:rta` was running. That reading is refuted
by the sweep: a `hardRelaunch()` on `.177` cannot reach `.200`. What both parties
genuinely shared was `demo.jellyfin.org`, so the live candidates are demo-account
contention and plain flake. **Tripwire:** re-open if that investigation (tracked
in `docs/progress.md`) shows real cross-host contention — but note the resource to
lock would then be the demo server account rather than the device, so the answer
still would not be to restore the Actions-API check.

## decision-id: run-record-per-run-kind

**date**: 2026-08-10
**status**: accepted
**related-files**: scripts/run-record.js, scripts/device-lock.js, scripts/rta-run.js, scripts/run-roku-tests.js, scripts/capture-screenshots.js, tests/rta/demos/run.mjs, tests/rta/lib/diagnostics.js

The device run record (`run-meta.json`, `failures.jsonl`, `runs.jsonl`) lives in a
directory keyed on the RUN KIND — `out/rta/`, `out/screenshots/`, `out/demo/`,
`out/device/` — and its lifecycle (`beginRun` / `endRun`) belongs to
`scripts/run-record.js`, not to the RTA diagnostics module that writes into it.

The directory split is not tidiness. `writeRunMeta` is a full overwrite against a
module-level constant, so while all four entry points shared `out/rta/run-meta.json`
any device run destroyed the previous one's record. Harmless while the file held
only lock provenance; a live data-loss path once it carries folded failure records,
because the flake baseline's documented workflow is to read them back across N runs
— so a `npm run test:unit` between two RTA runs silently ate the first one's. An
unmapped run kind gets its own sanitized directory rather than defaulting to
`out/rta/`, since a default that aliases onto a known kind reintroduces exactly that
clobber for the case nobody tested.

The module split follows from the Rooibos runner needing the same record: #800
reddened on `SessionManagement.spec.bs` → "connects to Jellyfin stable demo server",
a Rooibos test against the same fixture, so its run window is evidence for the open
re-derivation. Ruled out: having `run-roku-tests.js` import
`tests/rta/lib/diagnostics.js`, which would drag the whole `roku-test-automation`
client into a runner that drives the device over telnet and never touches ODC, and
would invert the layering. Also ruled out: leaving `run-roku-tests.js` alone — that
does not dodge the clobber, it only forgoes the instrumentation.

This closes the "(b)" half of the `run-meta.json` followup in `docs/progress.md`;
the CI-artifact half stays open.

## decision-id: registry-snapshot-outside-build-output

**date**: 2026-08-11
**status**: accepted
**partially-supersedes**: `rta-registry-lifecycle-outside-vitest` (the snapshot's location, and the recovery guarantee that depended on it)
**related-files**: `tests/rta/lib/registry.js`, `scripts/rta-restore.js`, `tests/rta/lib/registry.test.js`

The RTA device-registry snapshot lives at `.device-runs/registry-<host>.json`, outside
`out/`, and stays SHARED across every entry point rather than being split per run kind.

The move fixes a live defect, not a tidiness concern. `snapshotRegistry()` repairs a
device the previous run left dirty by restoring from a leftover snapshot BEFORE taking
its own — that is what stops a stranded run's state silently becoming the next run's
baseline. But the file lived in `out/rta/`, every `build*` script opens with `npx rimraf
build/ out/`, and `npm run test:rta` is `npm run build && node scripts/rta-run.js`. So
"abandon a run, then re-run the suite" — the natural next move — deleted the recovery
file before it could be used, and the run then captured the demo-server state as the
user's real session and restored that from then on. Reproduced without a device: plant
the file, `npm run build`, it is gone. Every path that actually EXERCISED the recovery
(`demo`, `test:rta:fast`, `test:rta:tdd`, `rta:restore`) is a path that never builds,
which is why it stayed invisible. Same root cause as the run ledger: a file whose
contract is "survives across runs" cannot live in the build output directory.

Ruled out: splitting the snapshot per run kind the way the run record is split. That
symmetry is a trap, because the two want opposite things — the record is per-run
evidence, so a shared path CLOBBERS it, while the snapshot is cross-run recovery state,
so a device stranded by `npm run demo` must be repairable by the next `npm run test:rta`
and `rta:restore` must find it with no arguments. Splitting it would have broken the
recovery this change restores. `readSnapshotFile` falls back to the old location (and
`clearSnapshotFile` clears both) so upgrading across the move cannot orphan the snapshot
of a device that is stranded right now; the fallback is removable once none can exist.
**Tripwire:** re-open if a build script stops wiping `out/` (a test pins that they do),
or if concurrent device runs against one host ever become possible — the shared path is
safe only because the device lock serializes writers.

## decision-id: restore-compares-credentials-by-presence

**date**: 2026-08-11
**status**: accepted
**related-files**: tests/rta/lib/registry.js, tests/rta/lib/registry.test.js, scripts/rta-restore.js, scripts/device-lock.js

The verified restore compares the two registry keys the app re-mints for ITSELF —
`authToken` and `primaryImageTag` — on **presence**, not on value. Everything else
stays byte-equal.

It has to. `resolveUser()` validates the stored token over REST on every cold boot
and falls back to `getToken(username, "")` on rejection, and the restore's verify
step IS a cold boot — so the restore wrote the snapshot's token, the app replaced
it, and the compare failed on every attempt. The snapshot is deliberately KEPT on
failure and `snapshotRegistry()` restores from it first, so one occurrence wedged
every later run, and `npm run rta:restore` re-ran the same non-converging loop.
Reproduced deliberately on `.177`, before and after.

What keeps this an exemption rather than a hole is that presence still fails in
both directions: a session DESTROYED (snapshot had one, device has none) is the
"signed my device out" damage the module exists to prevent, and a credential LEFT
BEHIND (device has one the snapshot never did) is the leak. Only "both present,
values differ" is accepted, which is the app doing its own job for the same user on
the same server.

Ruled out: **ignoring them outright** the way `LastRunVersion` is — that would drop
both failing directions, and losing a session is exactly what must stay red.
**Widening to the app's whole `sessionKeys` list** (`settings.bs`) — `username` and
`serverId` are re-written by the same login with STABLE values, so they compare
equal already and the assertion is free to keep. **Skipping the write in
`planRestore`** when the device already has a credential — this shipped in an
interim cut and the hardware reproduction refuted it: with an invalid token planted, the
restore left that token in place and reported converged. "As we found it" means the
user's value, so the exemption is on the COMPARE only.

`primaryImageTag` is included on the shared code path rather than an observed
failure — it rides the same `if saveCredentials` block in `session.bs` — because the
failure it would produce is the wedging one, and finding out the expensive way costs
more than exempting an avatar tag.

**Tripwire:** re-evaluate if the app ever stops re-authenticating on boot (the
exemption would then be unnecessary), or if a third key joins that write block —
add it here rather than widening to a category. `npm run rta:restore -- --accept`
exists for the residual case this cannot anticipate: without it, any diff that
will never converge blocks every later run and the only way out is `rm` on the
device's sole backup.

`--accept` clears the snapshot, and that clearing is the half that needed a
counterweight: it also removes the only durable signal that the device is dirty, so
the next `snapshotRegistry()` captures the accepted state as if it were the user's —
the compounding damage the module header describes (run N leaks, run N+1 adopts the
leak), reached from the other direction. So accepting writes
`.device-runs/accepted-<host>.json` — redacted, because it is evidence rather than a
backup, and appended to rather than overwritten, because an earlier accept is still
live damage when a later one lands — and `npm run device:status` reports it until a
human deletes it. Nothing
clears it automatically: a later verified restore proves the device matches the last
snapshot, which after an accept IS the accepted state, so it cannot prove the
original value came back. It is gone, and only a person can close that.

## decision-id: ledger-records-run-outcome

**date**: 2026-08-12
**status**: accepted
**partially-superseded-by**: outcomes-partition-into-samples (how a baseline consumes the field)
**related-files**: scripts/run-record.js, scripts/rta-run.js, scripts/run-roku-tests.js, scripts/capture-screenshots.js, tests/rta/demos/run.mjs

A ledger line records what BECAME of a run — `passed` / `failed` / `interrupted` /
`crashed` — as a field separate from the failures it diagnosed. `failures[]` fills
only from the five RTA throw sites that capture device state, so an empty list is
equally true of three different runs: one that passed, one that went red somewhere
the diagnostics do not reach (a plain `expect()`, or any error raised by Vitest
itself), and one that never executed at all. A flake baseline whose entire output is
"how many of N runs were red" cannot infer its own answer from the absence of
records.

The third case is what forced it. A deploy 401 appended `durationMs: 621,
failures: []` on a CLEAN tree — the first line ever to satisfy all four selection
keys (`variant`/`commit`/`dirty`/`deviceKey`), from a run where nothing ran, and it
printed nothing on the way out because a run with no failures had nothing to say.

`crashed` is **inferred from the absence of a close**, not from an error signal.
Every entry point closes explicitly on the paths it can reach, so `armCloseOnExit`
firing on a still-open run *is* the definition of dying before one of them ran. That
inversion is what makes it robust to the entry points that die in ways they cannot
themselves report — which is precisely the case that produced this note.

Deliberately NOT the raw exit code, and NOT per-test pass/fail counts. One derived
field cannot disagree with itself the way a raw-plus-derived pair can, and the
question the baseline asks is run-level. A per-test flake rate is the trade-off
worth re-evaluating later: if it is ever wanted, this is the field to extend rather
than a second one to add beside it.

## decision-id: outcomes-partition-into-samples

**date**: 2026-08-12
**status**: accepted
**partially-supersedes**: ledger-records-run-outcome (how a baseline consumes the field)
**related-files**: scripts/run-record.js, scripts/flake-baseline.js, docs/dev/rta-tests.md

The four outcomes are not four peers. `passed` and `failed` reached a verdict, so they
are SAMPLES — in the population, and in the numerator respectively. `crashed` and
`interrupted` never reached one — a deploy that 401'd, an operator's Ctrl-C — so they
are not evidence about the app in either direction and leave the population entirely.
Counting a non-sample red inflates the rate; counting it green hides a real failure.
`ledger-records-run-outcome` established the field but described consuming it as
"counts `outcome === 'passed'`", which is the second of those two errors.

`SAMPLE_OUTCOMES` is that partition, exported rather than restated by each reader: the
run summary's operator advice and `npm run flake-baseline` both consume it, so the
advice and the arithmetic cannot disagree. They did on first cut — the documented
recipe counted a crashed run as a failure while the summary told the operator to
exclude it.

The aggregation itself moved out of doc prose into `flake-baseline.js` for the same
reason: as a snippet a human retypes it was wrong three times in one PR cycle — the
variant filter, the sample partition, and a stale copy in a gitignored project plan —
and every one produced a plausible number rather than an error. An unrecognized outcome
is deliberately NOT coerced into a sample: it records as given, warns, and falls out of
the population, so a typo cannot score green.

## decision-id: session-identity-per-role-and-device

**date**: 2026-08-12
**status**: accepted
**related-files**: tests/rta/lib/jellyfin.js, scripts/run-record.js, scripts/capture-screenshots.js, tests/rta/demos/run.mjs

Jellyfin keys a session to its `DeviceId`, and a second `AuthenticateByName` under the same
one EVICTS the first token — measured against the demo server, where session A went from
OK to 401 the instant session B was minted. Every Node-side caller authenticated as the
literal string `"jellyrock-screenshots"`, so any two running at once logged each other
out. Sessions are now minted as `jellyrock-<role>-<deviceKey>`.

Per role AND per device because either axis alone leaves a live collision: per-role only
still breaks one tool driving two Roku devices, which is exactly the two-suite contention
experiment. Stable rather than random-per-process, deliberately — a random id is
collision-free but mints a new session on a shared public server every invocation, and a
stable one is also readable in a session list, which is what makes a stray session
traceable to the tool that opened it. The `deviceKey` comes from the lock (already resolved by an ECP lookup) via the
child's env; the degraded-lock fallback hashes `ROKU_IP` rather than sending a LAN address
to a third party.

This was unreachable before two devices were driven at once — `device-lock.js` serialized
every tool onto one device, which is why a shared `DeviceId` survived this long. Worth
re-evaluating if a caller ever needs two concurrent sessions on ONE device: the id has no
per-invocation component, so they would collide by design.

## decision-id: batch-reads-for-the-observation-window

**date**: 2026-08-12
**status**: accepted
**related-files**: tests/rta/lib/steps.js, tests/rta/screens.js, tests/rta/CLAUDE.md

A one-shot RTA assertion reads the screen through `getActiveVals` (one ODC `getValues`)
rather than a `getActiveVal` per field. **The reason is NOT speed, and the measurement
is what settled that.** On `.177`, 5 alternating rounds of 57 `keyPath`s: 57 sequential
reads take a median 303 ms, one batched read 58 ms — about **5.4 ms per round trip**.
Inside a ~20 s screen test that is a ~245 ms saving, and before/after full runs of the
genre screen confirmed it is invisible (19.87 s vs 20.24 s mean, n=3 each, the batched
arm nominally slower). Batching was folded into this phase partly on the theory that
The harness's own timing could distort the app-performance work RTA is used to validate; at this scale it does not, and that justification is retired. If harness timing ever
does distort a measurement, look at poll intervals and boot waits, not read patterns.

What the same numbers DO establish is the observation window. 57 sequential reads
observe a still-settling screen across 303 ms, so the field read 50th need not describe
the same frame as the field read 1st; batching collapses that to 58 ms. That is the
suite's north-star rule — establish the state that makes a read meaningful — applied to
reads instead of to input, and it is a correctness property. It also leaves the whole
view in memory, so the failure record carries it at no extra device cost.

The keep/skip constant is the 5.4 ms: restructuring a read pattern is worth it when the
reads must describe ONE moment, and not worth it for speed. Poll loops keep the
single-read form — they retry by design and `waitFor` owns their timeout.

## decision-id: measurement-identity-is-observed-not-declared

**date**: 2026-08-12
**status**: accepted
**related-files**: scripts/measurement-guard.js, scripts/measure.js, scripts/device-lock.js

An on-device performance sample is only worth the answer to "what was it taken against?", and
this note records two calls about where that answer comes from: it is **observed from the
running app**, never declared by the repo.

**Tier 1 asserts `serverUrl`, not the `serverId`/`userId` pair.** The original design called
that pair immune to content drift, because only a real server switch moves it — true for a
switch to a *different* server, and false for the mistake most likely here. Measured
2026-08-12: `demo.jellyfin.org/stable` and `/unstable` are genuinely different backends
(Jellyfin 10.11.11 vs 12.0.0, different `ServerName`) **cloned from one seed database, so they
report an identical `serverId` AND `userId`**. `RTA_CONFIG` points at `/stable` while the
API-version work targets `/unstable`, so that is the live confusion, and the pair cannot see
it. `serverUrl` can. The other two are kept as recorded provenance, where being equal across
two servers costs nothing. A mutation test pins it — making the URL normalizer one step more
eager turns three tests red on exactly that case — because the tempting future change is
"normalize a bit harder", and that is precisely what re-blinds it.

**`ENABLE_RTA` is derived from ODC answering, not read from the manifest.** The first revision
read it from the checkout and got it backwards on every run: RTA's deploy rewrites the flag in
the STAGED build directory, never in the repo, so the committed value is always `false` — and
the record carried `manifestFlags.ENABLE_RTA: false` two fields away from `enableRta: true`.
One record, two contradictory answers about one flag, manufactured by consulting a file that
structurally cannot know. The on-device ODC component exists only in a build deployed with
`injectTestingFiles`, so an identity read that ANSWERS is itself proof the running build has
the flag on — strictly more than a manifest read can say, and true whether or not this
invocation performed the deploy. The general rule this leaves behind: the checkout may only
speak for itself, which is why `appVersion` / `commit` / `dirty` now sit under a `checkout`
key beside `deployedFromCheckout` and an `agreesWithDevice` comparison against the app's own
`[debug=… perfTiming=…]` bracket.

## decision-id: comparison-refuses-identity-reports-drift

**date**: 2026-08-13
**status**: accepted
**related-files**: scripts/measure-compare.js, scripts/measurements.js, docs/dev/home-first-paint-performance.md

Tier 3 pairs two measurement series, and the rule for what makes them incomparable is the
guard's own rule one level up — **assert identity, record everything else**. An identity
difference REFUSES the comparison (measurement family, screen, server URL, device model, RAM
tier, build flags, `ENABLE_RTA`): those are two experiments, not two arms of one. Everything
else is REPORTED and never refused — workload drift, a series crossing the top of the hour, a
dirty tree, two units of the same model, an n below what the method resolves.

Both symmetric alternatives were considered and both fail. **Refuse on any difference** breaks
exactly where the tool earns its keep: an arm that rendered 9 rows against 10 is the case a
human most needs to see, and a tool that swallowed it would have nothing to say about the
failure it exists for. **Report everything, refuse nothing** fails the other way: a
`debug=true` arm is +121 ms on a Stick 4K before the change under test does anything, and no
amount of printing turns that into a comparison. The re-evaluation trigger is a legitimate
comparison being refused — that means an axis is on the wrong list, and the lists are one
function (`comparability`) pinned by tests, so moving one is a small diff.

The rank test moved into code for a reason worth recording beside it. Re-deriving the two
p-values then in `home-first-paint-performance.md` (removed in #1163; the values are quoted below) found
they were computed by **different methods and neither said so**: the `apiPipeline` pair
(n=5/6) is genuinely exact at 2/C(11,5) = 0.00433, while the batched-attach pair's
"U = 0.0, p = 0.0002" is the normal approximation with a continuity correction (z = 3.742 →
1.83e-4) whose exact value is 2/C(20,10) = 1.08e-5, seventeen times smaller. Both conclusions
are unaffected — they only get stronger — but a reader deriving one from the other would have
concluded the arithmetic was broken. So the tool reports which method produced a number, both
methods are reachable and pinned by tests, and the doc now says which produced its recorded
value.

## decision-id: roku-device-dictionary-generated

**date**: 2026-08-13
**status**: accepted
**related-files**: scripts/generate/roku-hardware.js, scripts/data/roku-hardware.json, scripts/roku-devices.js, .github/workflows/roku-hardware-sync.yml

The Roku device lookup is a GENERATED dataset derived from `rokudev/dev-doc`
`SPECIFICATIONS/hardware.md`, not a table anyone types. It replaced a 38-entry
`DEVICE_RAM_TIERS` literal that was *accurate* and still wrong: it keyed on `/^(\d{4})/`, so
all sixteen letter-prefixed Roku TV and Projector families (`J000X`, `A000X`, `K8PXX`)
resolved to `null` forever, spanning 512 MB to 2 GB — the largest device class Roku ships. It
also could not notice upstream commit `0cddfa29`, which added a supported device (`K000X`,
Roku TV "Roxton", 512 MB, 2024).

Three sub-decisions carry the design. **The parser refuses what it does not recognize**
rather than emitting null, so an upstream change of spelling fails the sync loudly instead of
silently degrading a device to unknown-tier — a dataset that degrades quietly is the
hand-typed table with extra steps. **The sync PR is gated on the derived DATA, not the
upstream file**: of four commits to `hardware.md` in three months one touched only the
document's own frontmatter and search metadata, so a file-watch would have been 25% noise,
and noise is what kills a watch nobody has to read. **A scheduled PR was chosen over a signals-backlog row** for the same
reason — a journal row someone must remember to read is a worse version of a diff that
arrives in the review queue.

The strict parser earned itself immediately by refusing to overwrite a key: one `GetModel()`
value can map to two physical devices (`8000X` is both Roku TV and Roku TV (Brazil); `4800X`
is both Roku Ultra LT and Roku Ultra). So `models` carry a `variants[]` array, with only RAM
and support tier hoisted and asserted invariant across them. The four-character family key is
the constraint worth re-evaluating: verified unambiguous across all 70 families today, and
re-checked on every generate — if Roku ships a 2 GB revision under an existing prefix,
`familyOf` needs revisiting.

## decision-id: measurement-navigates-via-screen-registry

**date**: 2026-08-13
**status**: accepted
**related-files**: scripts/measure.js, scripts/measure-args.js, tests/rta/screens.js

`npm run measure` reaches a non-Home screen by running the nav declared on that screen's
entry in `tests/rta/screens.js` (`--nav <screen>`), making measurement the THIRD consumer of
that registry after the functional suite and the store screenshots. A private nav registry
was rejected: the other two consumers already drive this same nav code against a real device on
every run, so reusing them means a broken nav surfaces as a red test rather than as a
measurement that quietly stopped reaching the screen it names. Before this, `measure`
reached a screen by RELAUNCHING, so the app was always on Home and 26 of the 29 registered
screens were unreachable.

It adopts that nav code WITHOUT the seeding. They read their context defensively
(`libraryIdFor(ctx?.libraries, …)`, `ctx?.heroIndex || 0`), so the detail screens navigate
with no session, no `ctx`, and no registry write — which is what lets `measure` keep the
invariant its header states: it never writes the registry, and it measures the developer's
own server rather than the demo. The cost is bounded and stated rather than discovered: the
two music-detail screens are distinguished only by a seeded landing view, so unseeded they
collapse into whichever view the device last persisted, and the recorded `variant` is the
only thing that says which was measured. Adopting `lib/registry.js` to fix that was rejected
— it would buy two screens and cost the invariant. Screens needing a signed-out state are
refused at parse time with the reason, rather than attempted and timed out on.

`--library <id>` threads an explicit library into `navLibraryByType`'s existing parameter.
Not speculative: the FIRST real run against the developer's server refused, because that
server has four movie libraries (and, separately, two TV ones) and the `collectionType` scan
will not guess between them. The refusal is correct — it fails rather than measuring the
wrong library — so the flag is the way out of it, not a loosening of it. It binds to the
TARGET SCREEN's own collection type rather than being mapped onto every type at once: the
blanket form handed a movies id to a TV nav without a word, which is the same silent
misreading the refusal exists to prevent. It is also recorded, because two arms that
opened different libraries are two workloads wearing one name and nothing else in the record
can say so. A nav failure abandons the series rather than retrying, since a nav that cannot
reach its screen once will not reach it on the remaining launches.

A CHAINED nav (a Season reached through its Series) mounts one component several times per
launch, and all of those loads really happened, so all are recorded. What the tool refuses is
to guess which one was meant: a launch carrying more than one variant publishes no median
until `--variant` names one, and `--variant` is refused when no sample carried it. Selecting
by position was the alternative, and it is how the tool would confidently report the screen
you passed THROUGH as the screen you asked for.

## decision-id: screen-with-two-loads-is-two-runs

**date**: 2026-08-14
**status**: accepted
**related-files**: components/search/SearchResults.bs, components/search/SearchRow.bs, source/utils/screenReadiness.bs

A screen whose two loads are separated by a USER is measured as TWO readiness-ledger runs,
told apart by `variant`, rather than as one run. `search` is the first: it opens a keyboard
(`open`) and then runs a query (`query`), and a person types in between. One run spanning
both was rejected on a measurement rather than an argument — its `settled` would include the
typing, and the RTA harness alone sits 1.2 s in that gap on `.177`, which is a property of
whatever did the typing and not of this screen. Not instrumenting the open was also
rejected: the screen paints in 3 ms and cannot ACCEPT A KEYSTROKE for another ~200 ms, because nothing
takes focus until the router shows the view, so a single number would have published "search
opens in 4 ms" and hidden 98% of the wait — the flattering-first-paint failure the ledger
exists to prevent, and the same one the `settings` screen had already produced once.

This EXTENDS [ADR 0028](adr/0028-mount-identity-component-and-variant.md) rather than
competing with it. There `variant` answers "what KIND of thing this load was" (an item type,
a library type); here it also answers "WHICH of this screen's loads". Both are the same job —
separating the samples of one component so a reader can name the one it meant — so no new
field and no tooling change was needed, and the existing ambiguity refusal does the work: a
bare `--nav search` publishes no median and names `searchResults/open, searchResults/query`.
The cost is that every search measurement must pass `--variant`, which is accepted because
the tool prints exactly what to pass. Recorded because 0028 read narrowly would suggest this
is a misuse of the field, and the convention would then get "corrected" out by someone
instrumenting the next multi-load screen.

## decision-id: prelogin-paint-is-a-handoff

**date**: 2026-08-15
**status**: accepted
**related-files**: source/loginRouter.bs, source/utils/screenReadiness.bs

The readiness ledger is used for `preLogin`, which is NOT a screen, and there its `paint`
marks the moment the COORDINATOR stopped blocking and handed a route to the router — not a
moment the user can act on. Everywhere else `paint` means a screen rendered something
actionable, so this stretches [ADR 0027](adr/0027-screen-readiness-ledger.md) and is recorded
rather than left for a reader to discover from a number that looks like every other paint.
The user is on a spinner for the whole run; the destination view's own paint is a SEPARATE
run, which is the shape `screen-with-two-loads-is-two-runs` already established. `variant`
names WHICH load — `start` for a cold start or session reset, `connect` for a submitted
server — because the fills already say where it routed.

Two alternatives were rejected. **Painting at `NavigationEnd`**, which would be a true paint,
is unreachable: sgRouter resolves on the RENDER thread and this ledger's state lives on the
main thread's `m`, so closing the run there would mean a scene field plus an event-loop branch
— shipped app code existing only for measurement, which the ledger's own header reserves for
milestones genuinely worth it. **A second measurement family** with no paint/settle at all
would be the most literal answer, and it was rejected because it buys honesty this note buys
for free while giving up the property that has held for three component shapes: one
`screen-load` family, `scripts/measurements.js` unchanged.

The constraint worth re-evaluating: **for this component the paint/settle split says nothing
— read the FILLS.** Every fill is a synchronous main-thread call already resolved by the time
the handoff happens, so `settled` lands on the same millisecond as `paint`, exactly like the
`query` variant of `search`. That is not a defect of the instrument, it is what makes it
useful here: measured on `.177` the run's own 490-552 ms decomposes into `session` (the
`AboutMe` round trip, 29-47 ms) and `userLoad` (`user.Login` reading the user's settings out
of the registry on the main thread, ~350-460 ms). A single fill read as "the server took
460 ms" when the server took 40. If a future change makes the handoff itself expensive, or
moves the bootstrap off the main thread, revisit whether the split starts carrying meaning.

## decision-id: flag-names-assert-state-not-action

**date**: 2026-08-15
**status**: accepted
**related-files**: scripts/measure-args.js, scripts/measurement-guard.js

A measurement flag is named for the STATE it asserts, never for the user action that
produces that state — because the action's ambiguity is inherited by the name. The flag
declaring that the app has no server was first called `--signed-out`, borrowing the app's
own word, and that word describes a DIFFERENT state: `SignOut()` (app menu → Sign out) and
`SignOut(false)` (→ Change user) both clear `active_user` and leave `server` in place, so
both land on `userSelect` — where the flag refuses. Only Change server
(`unsetSetting("server")` + `server.Delete()`) produces what it asserts.

The cost was paid before anyone typed it: four wrong sentences across the arg parser, two
error messages and the project plan, plus a closed loop where an operator measuring
`userSelect` is told to sign out, does, is refused by tier 1, and is pointed at the one menu
item that takes them off the screen they were trying to measure. Renamed to `--no-server`,
which reads as the plain negation of `--server <url>` and cannot drift, because the state it
names is the state tier 1 checks.

Rejected: keeping the name and fixing the prose around it. The prose had already been written
four times and was wrong four times, which is the evidence that the name — not the writing —
was doing it. Related to the house rule on naming by intent,
which covers naming by goal over mechanism; this is the narrower case where two nearby STATES
share one colloquial word, so the fix is precision about which state, not intent-vs-mechanism.

## decision-id: environment-keyed-variant-is-two-populations

**date**: 2026-08-15
**status**: accepted
**related-files**: scripts/measure-selection.js, components/config/SetServerScreen.bs

A measurement series whose LAUNCHES stamped different `variant` values is REFUSED a median,
not warned about. This extends [ADR 0028](adr/0028-mount-identity-component-and-variant.md),
which established `variant` as half of a mount's identity on the assumption — true of every
instrument until now — that it is a property of what the navigation opened (the item type,
the library type) and therefore constant across a series by construction. `setServer` breaks
that: it stamps `discovered` when SSDP answered THAT launch and `savedOnly` when it did not,
so which one you get is decided by the ENVIRONMENT, and an intermittent LAN yields a series
that is two populations with nothing per-launch to flag.

Refused rather than warned because the failure is in the RECORD, not the console: with no
variant named, `measure.js` writes `screenVariant` from the FIRST sample, so a six-and-nine
split publishes a median over both populations, carrying the name of whichever variant
the first launch happened to draw — well-formed, and undetectable by any later reader. A warning prints once and is
gone; the record persists. The refusal nulls both selection fields and leaves
`observedVariants` to say what was actually seen.

Counted over the SELECTED samples, never all of them: a no-server launch legitimately mounts
`preLogin/start` alongside `setServer/savedOnly`, so the naive form fires on every correct run
of the screen that motivated the check — and a refusal that fires routinely is worse than
none, the same reasoning the readiness ledger uses to stay silent on an ordinary post-settle
refresh. Checked AFTER the per-launch ambiguity refusal, so a launch offering several mounts
is reported as that instead, since its message already asks for the flag that resolves both.

## decision-id: measure-loop-throws-not-exits

**date**: 2026-08-16
**status**: accepted
**related-files**: scripts/measure-loop.js, scripts/measure.js

`runSeries` throws a typed `NavFailedError` when a navigation cannot reach its screen,
where the inline loop it replaces called `refuse()` and exited the process. The entry point
catches it and refuses with the identical message, so single-device behavior is unchanged —
this changes a contract, not what an operator sees.

Two things forced it. A `process.exit` inside the loop cannot be caught, so the rule it
implements could not be tested at all: a nav that cannot reach its screen once will not reach
it on the remaining launches, so the series is ABANDONED rather than retried — one of the few
behaviors in this subsystem worth pinning, and there was nowhere to pin it. And the
multi-device driver that `measure-single-device-only` described (since shipped as
[`npm run measure:devices`](../scripts/measure-devices.js), and the slug retired) has to
record one device as blocked and carry on; an exit inside the per-device loop takes the
whole matrix down with it. Rejected: keeping `refuse()` inside the extracted
loop, which would have preserved today's behavior exactly and left both problems in place.

## decision-id: matrix-seed-pins-the-locale

**date**: 2026-08-16
**status**: accepted
**related-files**: scripts/measure-signin.js, scripts/measure-devices.js, tests/rta/lib/seed.js

`measure:devices --sign-in` seeds every device with `RTA_CONFIG.languages[0]`, so a matrix
measures every tier in one language regardless of what each device carried. Rejected:
preserving each device's own `globalTranslationLocale`, which the snapshot already has in
hand and which costs two lines. That option reads as the more conservative one — the seed
would then change only the session, matching the mode's own "restored to the state it was
found in" promise — and it is in fact the confounded choice: a matrix exists to compare
HARDWARE, so a row measured in `fr` beside one in `en_US` differs in workload as well as in
silicon, which is the same class of confound `--server` was made a hard refusal over.

The cost is real and is disclosed rather than dismissed: a seeded series and a plain
`npm run measure` series on one device need not have run in the same language, and
`measurements.jsonl` carries no locale field to tell them apart. Both tools print the locale
and [`rta-tests.md`](dev/rta-tests.md) documents the pin; carrying it in the record is
tracked under `measure-record-assembly-untested`, deliberately blocked on checking whether
the app exposes the active locale where `IDENTITY_REQUESTS` could batch-read it. Re-evaluate
if the matrix ever needs to COMPARE locales rather than hold them still — that is a different
measurement, and it wants `--locale` as an explicit arm rather than this default flipped.

## decision-id: restore-path-stays-lock-free

**date**: 2026-08-16
**status**: accepted
**related-files**: scripts/measure-signin.js, scripts/rta-restore.js, scripts/measure-devices.js

The sign-in child of `measure:devices --sign-in` takes the device lock, as `measure.js` does
for the series it drives. The restore that follows it — `rta-restore.js`, spawned per device
— deliberately does not, even though it writes the registry too. Rejected: locking both,
which is the symmetric-looking answer.

The asymmetry is about what each window can damage, and about who needs the tool. The
sign-in window is the one that POISONS: a concurrent run whose `snapshotRegistry()` lands
while a device is seeded adopts our seed as that user's own state and then restores it
faithfully forever — the compounding damage [`registry.js`](../tests/rta/lib/registry.js)
was written to prevent, reached from outside. The restore window cannot do that; the worst
it hands a contender is a mid-write registry, and the common case is a cleaner one. Against
that, `rta:restore` is the documented repair for a device stranded by a run that DIED — and
a repair tool the dead run's own leftover lease can block is unavailable exactly when it
is needed, leaving `node scripts/device-lock.js release` or a ~15-minute wait as the only way
out. Worth re-evaluating if the lock ever grows a "steal for repair" mode, which removes the
objection entirely.

## decision-id: overhang-username-trigger-stays-fixed-width

**date**: 2026-08-16
**status**: accepted
**partially-superseded-by**: one-overhang-signed-in (how wide the user name may be)
**related-files**: `components/ui/dropdown/JRDropdown.xml`, `components/ui/dropdown/JRDropdown.bs`, `components/JROverhang.bs`

The overhang user menu's trigger label keeps a fixed `width="150"`, and long usernames
truncate mid-character. Both obvious improvements were measured and rejected. **Widening**
is blocked on the right: the trigger is anchored at x=1450, putting its right edge at
x=1660, and the clock's left edge sits at x=1691 for a two-digit hour — `31px` of gutter, so
the cap cannot move while that anchor holds. **Shrinking the trigger to its text** is worse
than it looks: the menu is left-aligned to the trigger and expands rightward at
`max(300, buttonWidth)`, and in clock-hidden mode `JROverhang.positionUserDropdown` computes
the left edge as `1824 - triggerWidth - 15`, so a narrower trigger pushes the menu *right* —
a prototype put a short username's menu at 1678..1978, i.e. `58px` off a 1920 screen.

The cost is a fixed `150px` box that reserves space short names don't use, which shows as a
gap inside the focus highlight and as the name sitting left of the action-safe edge when the
clock is hidden. That is accepted. Measured on device at `fontSizeMedium`, `150px` holds about
9 mixed-case characters, so truncation is common rather than exceptional — the trigger must
therefore never set `ellipsizeOnBoundary`, which drops a too-long single-word name entirely
(issue #798). Worth re-evaluating if the trigger is ever re-anchored to grow leftward, which
removes both objections at once but moves the search/settings icons with it.

## decision-id: calibration-plain-arm-flips-the-flag

**date**: 2026-08-17
**status**: accepted
**related-files**: `scripts/measure-arms.js`, `tests/rta/lib/driver.js`, `docs/adr/0030-non-odc-arm-identity-by-enclosure.md`

The ODC calibration's `plain` arm drops the on-device component AND restores
`ENABLE_RTA=false` in the staged manifest, rather than dropping the component alone as
[ADR 0030](adr/0030-non-odc-arm-identity-by-enclosure.md) originally specified. That ADR
assumed `injectTestingFiles: false` skips both jobs; it skips only the injection — the
manifest rewrite sits outside that option's guard (the `createPackage` callback in RTA's
`RokuDevice.createPackage()`) and `#if` is
evaluated on the device from the shipped manifest, so the component-only arm would still
run every `#if ENABLE_RTA` block. Three reasons to flip it: the resulting build is
byte-for-byte the state the non-RTA n=30 baselines were taken on, which is the
comparability harm this calibration exists to close; nothing then has to be argued
negligible, since the leftover hooks (`m.global.addFields({rtaSkeletonHoldMs: 0})` and a
`createObject` for a node type that is no longer there) are removed rather than dismissed;
and `provenance.enableRta` stays a true statement about the build instead of reading
`false` about a manifest saying `true`.

The cost is that a delta cannot say WHICH of the two it was. **Rejected: taking all three
arms up front** to decompose it — at n=30 the method resolves ~120 ms and up, and the
leftover hooks are one field-add, so that arm could only ever report "below the floor".
Revisit if a delta ever lands at or above the floor, which is the one case where the
decomposition can return an answer.

## decision-id: calibration-harness-out-of-process

**date**: 2026-08-17
**status**: accepted
**related-files**: `scripts/measure-calibration.js`, `scripts/measure-loop.js`, `scripts/measure.js`

`measure-calibration.js` spawns `measure.js` per block rather than calling `runSeries`
in-process. This is the same conclusion `measure-devices.js` reached, minus its decisive
reason: that driver had to go out-of-process because `roku-test-automation` binds its
client singletons to one host, and this tool only ever talks to one device. What remains
is decisive on its own — a series also needs the device lock, the console socket and its
replay defense, mount selection, the medians, the launch audit and the record assembly,
and that last one is the layer deliberately left untested
([`measure-record-assembly-untested`](architecture/tech-debt.md#measure-record-assembly-untested)).
An in-process harness would have doubled the subsystem's one untested surface to avoid
passing flags to a process that already does the job.

**Rejected: the in-process shape `measure-loop.js`'s own header predicted.** That
extraction named the multi-device driver and this harness as the two callers that would
otherwise duplicate the replay defense; both went the other way, so the module has one
caller and its header is corrected rather than left claiming otherwise. The extraction
still earned itself on testability (16 unit tests over window arithmetic that had none) —
which is worth separating from the reuse argument, because the reuse argument is the one
that did not hold. Consequence: the record a block publishes is assembled by the same code
a single-device run uses, so the calibration cannot drift from `measure` in what it records.

## decision-id: matrix-report-is-a-reader

**date**: 2026-08-16
**status**: accepted
**related-files**: scripts/measure-report.js, scripts/measure-matrix.js, scripts/measure-devices.js, scripts/measure.js, docs/dev/measuring-performance.md

The screen × RAM-tier matrix is a **reader over `.device-runs/measure/measurements.jsonl`**,
following the `flake-baseline.js` pattern — not a report the multi-device driver prints at the
end of its run. Every `measure` invocation appends one line per series, so a reader can rebuild
the matrix from runs taken weeks apart, on devices that were never on the LAN at the same time.
No matrix has ever in fact been taken in a single run: the three tiers were measured on separate
days, and the 512 MB device had to be signed in and restored around its block.

**Rejected: an in-process report from `measure:devices`.** It can only ever describe the run
that just finished, which is the one shape the data does not have. It would also have to hold
every device's samples in memory to compare them, re-implementing selection rules that
`measure-compare.js` already owns — and a second implementation of "which sample is the cold
one" is exactly what `measure-selection.js` exists to prevent (that rule was implemented three
times and two were wrong).

**The consequence is what makes this worth recording.** `measure.js`'s record assembly does NOT
need extracting for any phase of this work, because the reader consumes the artifact rather than
the code that writes it. That is why
[`measure-record-assembly-untested`](architecture/tech-debt.md#measure-record-assembly-untested)
stays filed as tech debt rather than becoming project work. Re-evaluate if a matrix ever needs a
figure the ledger does not carry — that would be a reason to change what `measure` RECORDS, not
a reason to move the report in-process.

## decision-id: home-row-removals-deferred

**date**: 2026-08-10
**status**: accepted
**related-files**: `components/home/HomeRows.bs`, `source/home/latestRows.bs`

During a latest-rows run, a Home row **that run delivers** whose library returned nothing is QUEUED for removal rather than removed on the spot, and the queue is drained — followed by a single `setRowItemSize()` — when the run ends. An empty library therefore keeps its skeleton for the rest of the run, which is already how a FAILED library's row behaves.

Two cheaper-looking shapes were built and measured before this one, so both are closed questions rather than untried ideas. Flushing the recompute at `onLatestRowsReady`'s drain loop coalesces nothing — the orchestrator delivers one row per observer wake, so 11 rows arrive over 11 wakes. Deferring only the RECOMPUTE while removing rows immediately is a visible bug: the row list shrinks while the three geometry arrays still describe the old one, so rows below a removal draw at their neighbor's size for ~1 s of first paint. Keeping tree and arrays in step is what makes the batching safe. Evidence and numbers live in [`home-row-size-recompute-per-row`](architecture/tech-debt.md#home-row-size-recompute-per-row).

**The batch stops at the run's own rows, and that scope is deliberate rather than inherited.** `populateRowFromData` serves every Home section, so a component-wide flag also swallows `resume` / `nextup` / `livetv` / `activeRecordings` removals — which it silently did at first, because the flag arrived by substituting `rowStructureChanged()` at every existing call site. Two reasons it does not stay that way. Those four are fired by `startParallelLoads`, which RACES the orchestrator, so whether a Continue Watching row collapses immediately or at the end of a run would depend on which HTTP response won — the same server, twice, two behaviors. And the queue is keyed by `sectionId` and held to the end of the run while `onProgramsExpired` and `Home.refresh()` can both re-fire those tasks mid-run, so a stale entry could delete a row that had just been repopulated. `latestRows.removalIsDeferrable` is the seam and is unit-tested.

Accepted trade-off: an empty library's skeleton persists to the end of the run instead of vanishing mid-load, in exchange for one row-size recompute per load instead of one per empty library. The re-insert branch is deliberately NOT batched — an insertion is the same defect mirrored (row list longer than the arrays), and it is rare where removals are one per empty library on every load. Nor are the four parallel sections: a recompute only fires for a section that returned EMPTY, and at most four exist (two only with Live TV configured), so declining to batch them costs 0 for a user with watch history and ~2 on a fresh account. **Tripwire:** re-open if the lingering skeleton ever reads as a stall, if a measurement shows the single recompute dominating on a large library set, or if a measurement shows those eager per-section recomputes exceeding the bound above — which would justify batching the whole Home load, at the cost of a multi-condition close and a watchdog.

## decision-id: spellchecker-sentence-final-dictionary

**date**: 2026-08-19
**status**: accepted
**related-files**: `.spellcheckerrc.yaml`, `dictionary.txt`, `dictionary-sentence-final.txt`, `scripts/generate/sentence-final-dictionary.js`

`retext` looks a paragraph's final word up with its period attached when the next block is a lowercase heading, a list, or a blockquote. Base-dictionary words survive that; `dictionary.txt` entries are matched as anchored regular expressions and do not, so a paragraph ending on one of our own words fails the lint. The `## decision-id: <slug>` schema of this very file is that shape, which put the trap inside the sanctioned path for recording a decision. The fix is a generated companion dictionary holding each entry's sentence-final form, not a rule that ignores the reported token.

**The `ignore:` regex shape is ruled out, and it was tried first here.** An `ignore` entry broad enough to cover a glued sentence-final period also stops reporting genuine typos in the same position — measured at 47 paragraph-above-a-list sites across 24 of 88 linted files, growing with the docs, and its own comment understated the loss as "directly above a lowercase heading" when a list or a blockquote does it too. Adding the period-forms to `dictionary.txt` by hand is ruled out for a second reason: that had already happened ad-hoc (`codebase.`, `globals.`, `lifecycle.`, `lookups.`) and each one also accepted `codebaseX`, because the period was left as a wildcard rather than escaped.

Accepted cost: a committed generated artifact that can go stale, paid for by `dictionary:sentence-final:check` in the `lint` aggregate, in CI ahead of the spell lint, and in pre-push as both an auto-fix regen and a check. **Tripwire:** re-open if the generated file ever needs to diverge from a pure transform of `dictionary.txt`, or if `spellchecker-cli` gains an option controlling how it splits tokens, which would remove the need. Re-proposing the `ignore` shape needs a measurement showing the coverage loss is acceptable — the behavioral suite in `spellchecker-config.test.js` will fail until then.

## decision-id: failed-poster-no-scroll-retry

**date**: 2026-08-21
**status**: accepted
**related-files**: `components/ui/rowitem/JRRowItem.bs`, `components/ItemGrid/GridItem.bs`, `source/utils/textureManager.bs`, `source/utils/cellLoad.bs`

`reloadTexture` / `reloadGridTexture` gate on `isTextureUnloaded` rather than comparing the live poster URI to the cached one. Three paths leave a poster URI empty with the real URL still cached — eviction to free memory, a deferred off-screen bind, and the failure glyph — and only the first two want the image back. The URI compare could not tell the third from the other two, so a broken image was re-requested every time its cell came back into range: 103 glyph wipes per extras sweep on cells that were not moving, which is what reads to a user as blinking.

**What this closes off is retrying on scroll position.** It had no backoff, no attempt limit, and keyed on which way the user was scrolling rather than on elapsed time; it was a side effect of using URI equality as a proxy for "needs a texture" rather than a retry policy anyone designed. A deliberate one would be bounded and timed, and is left open as tech debt rather than folded in here.

**The constraint worth re-evaluating is the failure population, and the first answer to it was wrong.** The suppressed retries ARE the failed loads, so on a library whose artwork fails transiently this would suppress real recoveries. Measured 2026-08-21 on a 1 GB Stick 4K across three commit-pinned arms at n=10 each, it suppresses ~97 retries per extras sweep and costs zero recovered images: `loadsSucceeded` reads exactly 1 on all 30 launches in every arm. That figure is only trustworthy because the same branch added the counter — the earlier inference `loadsStarted - loadsFailed` put successes near 23, and the gap was requests still outstanding at the emit boundary rather than images that had arrived. Unmeasured on any other library, so the tripwire is a library whose person artwork exists and fails intermittently.

## decision-id: appearance-signal-gates-departure-only

**date**: 2026-08-22
**status**: accepted
**related-files**: `source/utils/cellLoad.bs`, `components/ui/rowitem/JRRowItem.bs`, `components/ItemGrid/GridItem.bs`, `tests/rta/specs/cell-load.spec.js`

The pop-in ledger scores an appearance off the compositor's `renderTracking`, not the app's own `getRowPosition()` + `isInHorizontalBuffer()`. The horizontal half of that model assumes the focused column is the leftmost visible one — an assumption the buffer arithmetic makes and that has never been verified — so scoring the buffer against its own coordinate system would bake an unverified premise into the number the buffer is judged by.

**Only the DEPARTURE is gated on `textureManagerState = "active"`, and the asymmetry is the decision.** `evaluateTextureState` already refuses `renderTracking` in `init` (a layout recalculation) and `hidden` (`visible=false` propagating when a screen is pushed over), and `noteAppearance` has to refuse it in the same two states: closing an episode there re-arms the once-per-episode gate, so the screen's return scores appearances nobody saw. Measured on the demo server before the gate, backing out of one item detail with no scrolling — 18 appearances against 10 binds, 0 pop-ins. Because `hidden` deliberately freezes textures loaded, every one of those is a guaranteed non-pop-in, so the error is one-way: it inflates the denominator of `popIns / appearances` in the buffer's own favor.

**What this closes off is gating `appeared()` as well, which is the symmetric-looking fix and is wrong.** An appearance is idempotent within its episode, so an ungated `appeared()` cannot double-count; and first paint legitimately happens while the manager is still `init`, because `activateTextureManager` runs only once initial content has loaded. Gating it would have silently deleted `popInsFirst` — 17 of the 24 pop-ins on a grid sweep. The constraint worth re-evaluating is that this rests on `textureManagerState` remaining the app's authority on whether a screen is really on screen; a fifth state means revisiting the gate, not extending it.

**No sweep measurement can catch a regression here**, which is why the invariant is gated on device instead. `cellSweepGrid` reads identically with and without the gate — 46 appearances, 24 pop-ins, 6 cold, 1 reload, 17 first, on every one of 5 launches in both arms — because a sweep never suspends its screen. [`tests/rta/specs/cell-load.spec.js`](../tests/rta/specs/cell-load.spec.js) asserts `appearances <= binds` for a resume with no scrolling, which fails at 18 vs 10 when the gate is removed.

## decision-id: settle-gate-kept-for-its-null

**date**: 2026-08-22
**status**: accepted
**related-files**: `tests/rta/lib/steps.js`, `tests/rta/lib/nav.js`, `docs/dev/measuring-performance.md`

`waitRowsSettled` was built to remove `cellSweepHome`'s bind variance and does not remove it. It is kept anyway, and the null result is the reason rather than a caveat attached to one. A 40-launch alternated campaign (n=20/arm, `.177`, build `ad944494`) put `binds` at 235–255 in BOTH arms, medians 242 and 242, |z| < 1.7 on every field — so the gate buys no dispersion at all, and the n=5 pilot that appeared to pin four fields was noise.

**What it is kept for is the precondition it prints, which nothing else could certify.** On all 20 gated launches it reported Home's rows already stable at gate-open (`settled in 1983–2048 ms`, the `quietMs` floor plus one poll), which is what converts "the sweep might be reading a half-built screen" from an untested hypothesis into a fact on every run. The ledger's `items` cannot do this: `cell-load` counts it at EMIT time, so it certifies the structure the sweep ENDED on and reads identically whether the sweep traveled a whole screen or a half-built one. Cost is ~2 s per `cellSweepHome` launch, on a nav that also runs once per full `test:rta` pass.

**This closes off two things.** Deleting the gate and keeping only the write-up: that leaves the strongest harness-side refutation resting on a paragraph, where the next session re-derives it — the campaign cost 40 launches and a printed line inherits it for free. And threading the settled sample into `sweepRowList` to save its re-read: the gate's one self-undetectable failure is firing early during a mid-build lull, and two independent observations are the only thing that can catch it. Made authoritative, the itinerary would agree with the settle BY CONSTRUCTION — reintroducing, one layer up, exactly the weakness that makes the ledger's `items` a poor certificate. The re-read costs two round trips against the ~2000 ms the gate already spends.

**The constraint worth re-evaluating is the justification itself, not the gate's cost.** It rests entirely on the printed precondition being worth ~2 s per launch, which holds while Home's spread is unexplained. If Phase B finds the app-side mechanism in `HomeRows` / `JRRowItem`, that premise expires and the gate should be re-examined rather than kept by inertia — the null result stays true either way, but "we still don't know why" stops being the reason to keep paying for the check.

## decision-id: one-overlay-dialog-supersedes

**date**: 2026-08-22
**status**: accepted
**related-files**: `source/utils/dialogs.bs`, `source/replayRoute.bs`, `components/dialogs/JRDialog.bs`, `components/dialogs/JRListDialog.bs`, `components/OverviewDialog.bs`

`presentOverlayDialog` cancels an already-open overlay before appending a new one, so exactly one is ever on screen. Roku's modal channel (`m.scene.dialog`) is single-slot — the OS replaces the incumbent — and the #288 phase-3 migration moved the four main-thread flows off it without replacing that guarantee. Two overlays then stacked under the shared `jrDialog` id, leaving `findNode` resolving to the corpse and the lower dialog visible but deaf. Reachable via remote control, which is sender-driven rather than human-paced: two casts in flight, or a `DisplayMessage` landing while the server-switch prompt is up.

**What this closes off is a per-caller guard.** The obvious fix — the guard `JRScene.showExitConfirmation` already carries — is wrong for the server-switch flow and would have to be written correctly at every future main-thread call site. `dispatchPlay` overwrites the stashed deep link *before* `promptServerSwitch` runs, so ignoring the second cast freezes a prompt naming item A over a stash holding item B. Superseding also means callers need no code at all: port delivery is asynchronous, so a superseded dialog's canceled result reaches `Main()` only after the flow has re-pointed at its new dialog, and the existing `isSameNode` guard rejects the stale one. The earlier choice — warn and stack — was correct only while there was no way to close someone else's dialog without stranding its owner; `cancelDialog()` is that missing primitive.

**The constraint worth re-evaluating is that this covers the OVERLAY channel only.** `cancelOpenDialog()` reaches both channels; the supersede deliberately does not. Canceling an open keyboard dialog is action-safe — all ten `result.confirmed` consumers in app code gate positively — but it discards what the user has typed, a materially worse trade than closing a yes/no prompt. So both channels can still be open at once with nothing arbitrating between them; that gap is filed separately in `tech-debt.md`.

## decision-id: task-fanout-keys-on-argument

**date**: 2026-08-22
**status**: accepted
**related-files**: `scripts/bsc-plugins/no-task-fanout.cjs`, `bsconfig.json`, `bsconfig-prod.json`, `docs/architecture/build-and-tooling.md`

The `no-task-fanout` plugin keys on the launched ARGUMENT's stability, not on the presence of a loop. A `launchTask()` inside a `for` / `for each` / `while` body is an Error unless its argument is a stable dotted path rooted at `m` **that the loop body does not rebind** — such a path names ONE node however many times the loop turns, so the thread count is bounded by the number of distinct field paths written in source rather than by the collection being iterated. An indexed step (`m.tasks[i]`), a loop variable, or a call result is flagged. So is a stable path the body reassigns (`m.loader = createObject(…)` then `launchTask(m.loader)`): that is a fresh node per turn wearing a stable name, and it is the first thing someone reaches for to clear the diagnostic, so leaving it exempt would have left the rule one token away from being bypassed. All three write spellings are read — `m.loader = …`, the literal-key `m["loader"] = …`, and a literal-AA `setFields` / `addFields`, which is the spelling `globals.bs` actually uses to park a Task node — so the exemption cannot be recovered by changing how the assignment is written.

**This closes off two rules that are more obvious and both wrong.** A blanket "no `launchTask` in a loop" would have failed the codebase on day one: `HomeRows.startParallelLoads()` legitimately loops over `m.sectionPlan` and launches four fixed singleton slots, each flag-guarded. A construction-site rule ("no `CreateObject(..Task)` inside a loop") is simpler to implement but guards the wrong event — construction costs nothing, the launch spends the thread — and misses a helper that builds the node outside the loop body. Validated against the real crash rather than a synthetic case: run over `HomeRows.bs` as it stood at `c59e96a1^` — with that file's raw `control = "RUN"` writes rewritten to the `launchTask()` form, since the `no-raw-run` migration came later — the rule reports exactly one diagnostic, the per-library `launchTask(loadLatest)` that caused `&h29`, and leaves the six in-loop `m.LoadXTask` launches in that same file alone.

**The constraint worth re-evaluating is the two accepted interprocedural gaps**, neither closable without call-graph analysis: a loop calling a helper that launches internally, and a local aliased to a stable slot before the loop (flagged though safe — contrived, absent from the codebase, and covered by the escape hatch). Alias-awareness is what `observe-without-on-destroy` pays real complexity for; there its false positives are routine, here they are hypothetical. If either gap produces a real miss or a real false positive, that is the evidence to revisit — not the theoretical incompleteness.

## decision-id: quickconnect-flow-owned-by-the-screen

**date**: 2026-08-23
**status**: accepted
**related-files**: `components/login/UserSelect.bs`, `components/dialogs/QuickConnectDialog.bs`, `source/utils/dialogs.bs`, `source/utils/quickConnect.bs`

Quick Connect's three requests — initiate, poll for approval, exchange the secret — run in `UserSelect`, and `QuickConnectDialog` is a pure view that shows a code and a Cancel button. The dialog used to own all of it, plus a `QuickConnect` Task node it re-created on every 3-second poll and a `user.Login()` call on that task thread.

**This split is forced, not stylistic, and that is the part worth keeping.** `fetchAsync` bridges the pool to a promise through a *named* render-thread `observeField`, which has no closure — so the pending-request registry lives on the `m` of the component that called it (`m.__apiPromisePending`, see `source/api/apiPromise.bs`). A dialog therefore cannot own a promise chain whose results a screen must act on: the callbacks would run in the dialog's `m`, and the dialog is a node the flow deletes halfway through. The same property is what makes `abandonApiPromises()` correct in the owner's `onDestroy` and nowhere else. So the general rule this closes off is "make the dialog self-contained": for any dialog-driven async flow, the SCREEN owns the chain and the dialog owns presentation and a `result`.

**The constraint worth re-evaluating is the main-thread hand-off at the end.** `user.Login()` reads and writes the registry, so it cannot move to the render thread, and `fetchAsync` cannot move to the main thread — the flow is split across both by construction, joined by one `preLoginIntent`. If BrighterScript ever ships `await`, or the registry gains an async read path, that seam is the thing to revisit; nothing else here would change.

## decision-id: prelogin-sync-is-a-call-site-constraint

**date**: 2026-08-23
**status**: accepted
**related-files**: `source/api/ApiClient.bs`, `source/loginRouter.bs`, `docs/architecture/tech-debt.md`, `docs/architecture/api.md`

The remaining synchronous `sdk.*` calls on the bootstrap path stay synchronous because of where they are CALLED, not because the API pool is unavailable. Both `api.md` and the `apiclient-sync-pool-coexistence` tech-debt entry said the opposite — "the persistent task pool isn't available pre-login" — and it was measurably wrong: `setGlobalNodes()` starts the three `ApiTask` slots and `ApiQueueTask` inside `Main()` *before* `reenterLogin()`, and `UserSelect` has issued pre-login `fetchAsync` calls since #551.

The real constraint is narrower. `fetchAsync` registers a named render-thread observer, which Roku dispatches only inside a SceneGraph component; `main.bs` and `source/loginRouter.bs` run on the main thread, where named observers never fire. **So migrating one of the survivors is a call-site move, not a plumbing change** — push the request down into the render-thread component that wants the answer and hand the coordinator only the finished result. That closes off the direction the entry used to imply (make the pool reachable from the main thread, or wire `promises.setMessagePort`/`wait2` into `Main()`'s loop), which would have been real work aimed at a problem that does not exist. Quick Connect is the worked example: three endpoints moved to `Build*Request()` builders driven from `UserSelect`, while `user.Login()` stayed on the main thread because it touches the registry.

The premise survived this long because it is plausible and nothing could contradict it — no gate reads a prose claim. Worth re-checking the same way if another "the pool can't do X" statement turns up.

## decision-id: rta-approves-its-own-quickconnect-code

**date**: 2026-08-23
**status**: accepted
**related-files**: `tests/rta/specs/quick-connect.spec.js`, `tests/rta/lib/jellyfin.js`

The RTA suite tests Quick Connect end to end by approving its own code: `POST /QuickConnect/Authorize?code=` with the authenticated session the suite already holds. Quick Connect had shipped for years with no functional coverage because approval is, by design, a human on a second device — and there is no second device in the harness.

**The move that generalizes is to ask what the missing actor actually needs to be.** "Needs a second device" was really "needs a second authenticated API caller", and the suite had been one since it started seeding registries. Verified against the live server before the test was written (initiate → authorize → connect reports `Authenticated` → exchange returns an `AccessToken`), per the `tests/rta/CLAUDE.md` rule about checking a capability-dependent assertion against the real server first; an unknown code answers 404, so the helper throws rather than returning false.

**Two constraints ride along.** The spec skips rather than fails when the server reports Quick Connect disabled, because that is a fact about the fixture — which matters more now that `RTA_CONFIG.server` can be aimed at another server via `RTA_SERVER_URL`. And it answers the save-credentials prompt "No", so a run signs in without writing an `authToken` into the device registry; `scripts/rta-run.js` would restore it either way, but the test does not lean on that.

## decision-id: session-established-is-its-own-signal

**date**: 2026-08-24
**status**: accepted
**related-files**: `source/utils/session.bs`, `source/loginRouter.bs`, `components/data/jellyfin/JellyfinUser.xml`

"Is a user signed in?" is answered by one field that ONLY a completed `user.Login()` sets — `JellyfinUser.isLoaded`, read through `user.IsAuthenticated()` — and it is checked in exactly one place, `finishLogin()`, which every login path converges on.

**The alternative this closes off is the obvious one, and it does not work.** `user.Login()` is a `sub`, so it cannot report that it refused; the natural fix is to make it `function ... as boolean` and branch at all five call sites, which is what the `userlogin-failure-unreportable` tech-debt entry proposed. That fixes who-can-ask but not what-they-can-ask-about: `m.global.user` is written **speculatively** before any authentication — `onUserSelected` sets `id` off the picker, and `validateSavedToken` sets `authToken` as its first statement — and neither is rolled back on failure, because the failure path clears the registry rather than the node. So after a rejected token the node still carries both fields, and the rule `JellyfinUser.xml` states ("if `user.id <> ""`, user IS authenticated") is false in practice. A boolean return would have left every later reader — Home, `buildAuthHeader()` — still unable to tell.

**The speculative writes are the constraint worth re-evaluating, and they are not sloppiness.** `validateSavedToken`'s is load-bearing: `AboutMe()` reads the token straight back off the node through `buildAuthHeader()`, so removing it means threading the token explicitly through the bootstrap path both cold start and user-pick depend on. That was judged too much risk for the same user-visible outcome, so the decision is a signal only a *completed* login sets, rather than an attempt to stop the node from ever lying. If that path is refactored for another reason, dropping the speculative writes would let `IsAuthenticated()` fall back to the simpler rule.

**Guarding at the choke point rather than at the five call sites is the other half.** All five converge on `finishLogin()` — the two bootstrap paths via `enterDecision`'s `status = "success"` branch — so one guard covers every path and a sixth login path inherits it instead of having to remember it. A return value nobody is forced to check is weaker than a guard nobody can bypass.

## decision-id: dialog-family-has-one-layout-shape

**date**: 2026-08-24
**status**: accepted
**related-files**: `source/utils/dialogLayout.bs`, `components/OverviewDialog.bs`, `components/dialogs/JRDialog.bs`, `scripts/bsc-plugins/no-hand-rolled-dialog.cjs`, `docs/architecture/dialogs.md`

`computeDialogLayout` has exactly one shape: the footer flows INSIDE the panel, and the panel is derived from its content. The `footerInside` and `panelHeight` parameters are deleted, not deprecated — both existed for `OverviewDialog` alone, and a dialog that does not fit is now answered by clamping the body at the ceiling rather than by adding a third mode.

**Both exceptions were recorded decisions, and neither survived a render.** The outside footer was justified on the grounds that a panel this large still reads as owning a button beneath it; a before/after capture on device showed the opposite — the button read as floating on the dimmed backdrop, with roughly 350 pixels of dead panel above it, which is the space it now occupies. It also cost a SECOND ceiling: a footer below the panel is not part of `panelHeight`, so `PANEL_MAX_HEIGHT` said nothing about it, and a panel at exactly the ceiling put a 72-pixel button 18 pixels off screen while reporting no overflow. One footer placement means one ceiling covers both.

**The fixed panel was half-true reasoning, and it was the wrong half.** "A scrolling body cannot decide its own size" is correct about height and irrelevant to the decision: the panel WIDTH is what decides where text wraps, and the width is fixed, so the text's natural height is fully known before any height decision. `JRDialog` had been sizing itself this way all along. What the scroll viewport actually needs is a body height it can compare content against, and the clamp supplies exactly that — so `overflows` now means "the body did not fit", and the two answers to it stay with the callers who differ: `JRDialog` truncates to `body.height` worth of lines, `OverviewDialog` scrolls at that height. Neither re-derives the ceiling.

**What this closes off is the cheap answer, not a considered one.** The next dialog that does not fit the flow will be tempting to serve with another parameter, which is how the two deleted modes arrived. The rule is that a bespoke dialog may bring its own BODY (`QuickConnectDialog`'s code at `fontSizeLargest` is the worked example) and never its own geometry. Convention already failed here once — three components each held a private copy of the chrome, and restyling one silently left two behind with every gate green — so the rule is backed by the `no-hand-rolled-dialog` BSC plugin rather than by agreement. The plugin catches structure (a hand-rolled backdrop, a hand-rolled scene append) and cannot catch a bad interaction design; `docs/architecture/dialogs.md` carries that judgment.

**The constraint worth re-evaluating is the clamp's silence.** A body that gets clamped is told only through `overflows`, and a caller that ignores the flag gets a quietly shortened body rather than an error. That is the right default for the two callers that exist, both of which read it. A third caller that wants neither truncation nor scrolling would need a real answer rather than a third mode.

## decision-id: home-feeds-are-sized-worklists-are-not

**date**: 2026-08-26
**status**: accepted
**related-files**: `components/home/LoadItemsTask.bs`, `components/home/LoadLatestRowsTask.bs`, `source/utils/config.bs`, `settings/settings.json`

`uiHomeRowLimit` sizes Home's browse FEEDS — Recently Added, On Now, Active Recordings — and deliberately does not reach Continue Watching or Next Up. The line is feed vs worklist. A feed is a SAMPLE of a larger set, so a limit picks how much of the sample to show and raising it hides nothing. A worklist is a set the user is trying to get THROUGH, where any cap hides something they have already started and no number is the right one to hide at. Next Up's `limit = 69` is therefore REMOVED rather than folded into the setting; Continue Watching has always sent none, and that silence is now an explicit comment on both rather than an omission a reader has to guess at.

**What this closes off is the tidy answer.** The three feeds previously agreed on 16 only because three files said so in comments (*"16 to be consistent with Latest In"*, *"parity with `onNow`"*), and the obvious cleanup is to sweep every Home row onto the one setting so nothing is special-cased. That would be a regression in two directions at once: it would put a cap on Continue Watching where none has ever existed, and it would re-cap Next Up at whatever the user picked. The Favorites tab is out on a different ground — `itemsToLoad = "favorites"` is loaded by `FavoritesRows` and is not a Home row at all, so capping it would truncate the user's whole favorites list.

**The rationale is not cost, and that matters for re-evaluation.** Measured 2026-08-26 on a Stick 4K against a 13-library server, `attachMs` is FLAT across a 7.4x change in item count (248 ms at 177 items, 271 ms at 1308) because only `TEXTURE_BUFFER_THRESHOLD` textures per row are ever resident and `RowList` virtualizes attach — so an uncapped worklist is not expensive to render, and the marginal cost is 0.76 ms/item of task-thread transform plus server wait. Uncapping Next Up was affordable; it is kept uncapped because capping a worklist is wrong, not because it is cheap. If the cost model ever inverts, that is a reason to revisit the NUMBER, not this rule.

**The constraint worth re-evaluating is the unmeasured tail.** Nobody has measured what Next Up returns on a very large library now that it sends no limit — `disableFirstEpisode: false` may mean it approaches one episode per series rather than only series the user has started, and the cached spec fingerprint carries parameter names without defaults so it cannot answer it. Tracked as an open followup in `docs/progress.md` with the reading that would close it. If it comes back in the hundreds, the answer is a generous cap on a row nobody can scroll to the end of — which is a different decision from this one.

## decision-id: playback-report-target-evidence-tiers

**date**: 2026-08-25
**status**: accepted
**partially-superseded-by**: playback-report-unidentified-audio (the silence, when the source lists audio the report cannot tie to the playing track)
**related-files**: `source/utils/playbackReport.bs`, `source/utils/transcodeCause.bs`, `docs/architecture/playback.md`

The playback-info report renders a `source → target` pair for an aspect ONLY where the server declared the target. Where it did not, the row shows the source alone and no arrow. The arrow is a claim that something changed, and the report has no business making that claim from inference.

**Three tiers of evidence, and they are not interchangeable.** `TranscodingInfo` off the live session is the actual output — codec, channels, container, width/height, bitrate — and is authoritative. A handful of `TranscodingUrl` parameters (`&AudioBitrate`, `&AudioSampleRate`, `&SubtitleMethod`) are exact declarations. The per-codec stream options are CONSTRAINTS, and read as targets only where they collapse to one unambiguous answer: Jellyfin's `StreamBuilder` writes `<codec>-rangetype` as a comma-joined permitted set — in one branch the complement of a set — and `<codec>-videobitdepth` as a ceiling rather than an output. So a single-valued `rangetype` is a target, a list is not, and a bit-depth ceiling is a target only when the source exceeds it.

**What this closes off is the cheap answer.** The obvious alternative is to infer the target from the fact that a transcode is running: it is transcoding, therefore Dolby Vision became SDR. That is usually right and occasionally a confident lie, and it is the single most convincing wrong thing this report could say — a viewer opens it precisely because they do not trust what is happening. The next row added here will be tempting to fill the same way.

**The trade-off worth re-evaluating is the silence.** When the evidence is missing the report says nothing rather than guessing, so a user sees a bare source value and cannot tell "unchanged" from "unknown" — the two render identically. That is the right default while the alternative is fabrication, but if Jellyfin ever declares output range and bit depth exactly, those move to tier 1 and the ambiguity disappears rather than needing a new convention.

## decision-id: resolution-cap-honors-user-choice

**date**: 2026-08-27
**status**: accepted
**related-files**: `source/utils/deviceCapabilities.bs`, `settings/settings.json`

The Maximum Resolution setting caps at exactly the height the user picked, and is NOT clamped against anything — not against the 1080 fallback the function starts from, and not against the device's current video mode. `getResolutionConditions()` had been comparing the chosen height against `maxVideoHeight`, which at that point is the "in case all our validation checks fail" default rather than a ceiling. So `2160` and `4320` — both offered in `settings.json` — collapsed to a 1080p cap, and on a 4K device the EXPLICIT choice came out more restrictive than the `auto` default it overrides, forcing every 4K source to transcode. A regression from `fd6ed367`; the dead `"2160"` / `"4320"` rows in the function's own `heightToWidth` table are the tell that they were written to be reached.

**Not clamping to the device is the deliberate half, and it turns on a platform fact.** Roku exposes no API for the attached display's maximum video resolution: `GetVideoMode()` reports the CURRENT output mode — the Roku's own Display Type setting, not the panel — and `GetDisplayProperties()` reports physical centimeters plus HDR flags, nothing in pixels. So a 4K TV left on a 1080p Display Type is indistinguishable from a genuine 1080p panel, and a clamp would leave that user no way to say otherwise. This setting is how they say it.

**What this closes off is the restoration.** The obvious fix is to clamp to `m.global.device.videoHeight` — which is what the code did before `fd6ed367`, and is what anyone reading the regression will propose first. It is wrong for the reason above. The other candidate, honoring the value but falling back to the output mode when `CanDecodeVideo()` refuses, was rejected on cost: that API takes codec + profile + level while this cap applies across every codec, so it would need a guessed resolution-to-level mapping feeding a safety mechanism nobody could test cheaply.

**Safe because the ladder already carries a more permissive rung.** `off` returns `[]` and sends no height or width condition at all, so honoring `4k` is strictly NARROWER than an option that already ships. That is also the invariant the tests now pin: a rung at or above what `auto` resolves to must never be more restrictive than `auto`.

**The clamp is rejected on a MEASUREMENT, not on the argument above alone.** Measured 2026-08-27 on a Streaming Stick 4K with Roku's Display Type set to 1080p: `A Man Called Otto` (`3840x2072`, `HEVC` Main 10, `SDR`) with the cap set to `off` played with its video stream COPIED — the playback report's Resolution row read `3840x2072` with no arrow, and the sole transcode reason was `AudioCodecNotSupported`. A 1080p output mode therefore does not stop the device accepting a 4K stream, so honoring `4k` cannot produce the failed direct play a clamp would exist to prevent. The test needed an `SDR` source specifically: every `HDR10` / DoVi 4K file trips an independent range-profile reason first, because `hevcVideoRangeTypes` only gains `HDR10` inside `if canPlay4k()` and `canPlay4k()` returns false below a `2160p` output mode.

**What it does to the transcode path — the one the setting is actually named for.** The setting's own description is *"the maximum resolution when transcoding"*, so the direct-play measurement above does not on its own settle it. Read against Jellyfin `master`: a `LessThanEqual` `Height` condition becomes `item.MaxHeight = Math.Min(...)` in `StreamBuilder.cs`, ships as `&MaxHeight=N` on the transcode URL from `StreamInfo.cs`, and is applied by a resize that only ever SHRINKS — `if (maxHeight > 0 && maxHeight < newHeight)` in `DrawingUtils.cs`. It is a ceiling, never a target, so a 1080p source still transcodes at 1080p under a `2160` cap and nothing is scaled up. The change makes the common case CHEAPER rather than costlier: a failed `Height` condition raises `VideoResolutionNotSupported`, so under the old 1080 collapse the 4K file measured above carried that reason ALONGSIDE `AudioCodecNotSupported` and was forced into a real 4K→1080p video transcode; honoring `4k` lets the video stream be copied and only the audio transcoded. The one case that gets more expensive is a source above 1080 that must transcode video for a NON-resolution reason (unsupported codec, profile, or level) — previously downscaled to 1080, now transcoded at its native height. That is precisely what picking `4k` asks for, and `off` already does the same.

## decision-id: device-profile-omits-unscaled-video-level

**date**: 2026-08-28
**status**: accepted
**related-files**: `source/utils/deviceCapabilities.bs`

A codec whose `VideoLevel` scale is not established in `jellyfinVideoLevel()` ships NO `VideoLevel` condition, rather than a number derived from a plausible-looking guess. The asymmetry is the whole decision, and it is about **which way each choice can fail**. Omitting can only fail one way — permissively, because a condition we never send constrains nothing — and that direction is still bounded by the `Height` / `Width`, bitrate and `VideoProfile` conditions the codec profile keeps sending. A wrong number fails EITHER way, silently, for every stream of that codec: too high permits a direct play the device cannot decode (AV1 shipped `612`), too low forces a transcode that was never needed (MPEG-2 shipped `"main|high"`, which parses as nothing, so the condition could never be satisfied). Verified against `ConditionProcessor.cs` at both ends of the server range JellyRock supports (`v10.7.0` and `master`): `VideoLevel` dispatches to the `double?` overload and the condition value goes through `double.TryParse`, so a condition value that does not parse falls through to `return false`; a stream whose level is *unknown* instead short-circuits to `!condition.IsRequired`, and ours are `IsRequired: false`.

**What this closes off is the MPEG-2 mapping.** Roku names MPEG-2's levels `"main"` / `"high"` and we shipped them straight into a numeric field, so every MPEG-2 stream carrying a level failed the condition and transcoded. The obvious repair — map the words onto MPEG-2's real numeric level scale — is rejected, and the blocking reason is that **nobody here has established which value `ffprobe` reports for it**, so the mapping would be exactly the guess this decision exists to refuse. The scale also runs BACKWARDS (High = 4, Main = 8), which would need `GreaterThanEqual` rather than the `LessThanEqual` every other codec here uses — expressible, so not a blocker on its own, but one more thing to get wrong. Jellyfin's own reference client ships no `mpeg2video` codec profile at all. Dropping the level is safe rather than merely permissive: MPEG-2's level tiers are essentially resolution tiers (Main ≤ 720×576, High ≤ 1920×1152), and we keep sending `Height` / `Width`, bitrate and `IsAnamorphic`. The residual gap is a user who sets Maximum Resolution to `off`, which sends no height condition either.

**The constraint worth re-evaluating** is that the scale table is an allowlist: `h264` (x10), `hevc` (x30) and `av1` (`seq_level_idx`) have scales, and `vp9`, `vp8`, `mpeg4` and `mpeg2` deliberately do not. A codec added to the device profile later inherits "no level" by default, which is the safe direction but is silent — the gate in `tests/source/unit/utils/DeviceCapabilities.spec.bs` is what makes it visible, by failing any codec that ships a level without a scale.

## decision-id: audio-direct-play-containers-not-codecs

**date**: 2026-08-29
**status**: accepted
**partially-superseded-by**: `audio-direct-play-surround-containers` (which containers ship)
**related-files**: `source/utils/deviceCapabilities.bs`

The audio half of the device profile advertises **containers** in `Container` and **codecs** in `AudioCodec`, and it probes Roku under Roku's container name while advertising Jellyfin's. Both halves of that are the decision, because the two vocabularies do not agree and the old code collapsed them. Jellyfin matches `DirectPlayProfile.Container` against `MediaSource.Container` and `.AudioCodec` against the audio stream's codec, both through `ContainerHelper.ContainsContainer` (comma-list, case-insensitive, and an EMPTY field matches anything) — so the single entry we used to ship, `Container: "mp3,mp2,pcm,lpcm,flac,alac,aac,vorbis,mpg123"`, was a list of codec names sitting in a container field. It worked at all only by coincidence, because `"mp3"` and `"flac"` happen to name both a codec and a container. Everything whose container name differs from its codec name never matched: measured against a 15,346-track library, 196 tracks were forced to transcode — `m4a`/`aac` 157 and `m4a`/`alac` 39 — for `ContainerNotSupported`. Roku is the other half: `CanDecodeAudio` answers **false** for the container strings `"m4a"` and `"m4b"` for every codec, while answering true for the same codecs under `"mp4"`, so the capability has to be probed under the Roku name and published under the Jellyfin ones. `streamFormat` needs no matching change — measured on a Streaming Stick 4K, an audio file in an `mp4` container plays under `""`, `"mp4"`, `"m4a"`, `"m4b"` and even a deliberate `"bogusformat"`, so Roku sniffs it; the field is only load-bearing where sniffing fails, which is why a `flac` file needs `"flac"` and errors `-5 "malformed data"` without it.

**The asymmetry between the entries is deliberate and was forced by a measurement.** `m4a,m4b` ships bounded (`AudioCodec: "aac,alac"`); `mp3` and `flac` ship with no `AudioCodec` field at all, matching any codec. The tempting symmetric design — give every container an explicit codec list built from the same probe — was built, probed and **rejected**: Jellyfin's codec vocabulary is wider than the list we probe, and the library's one `mp1`-in-`.mp3` file direct-plays today on Roku's `mpg123` decoder (confirmed on device: `state=playing`, `audioFormat=mpg123`). An explicit list has no `mp1` in it, so the symmetric version newly transcoded a file that plays. The rule that survives is about direction of failure: an unbounded container over-claims, which is the status quo for `mp3` / `flac` and is proven fine; a NEW container is bounded, because there over-claiming reaches files nobody has played. That same reasoning is why `wav`, `ogg`/`oga`, `mka` and elementary `.aac` were left out even though the device probe says it can decode them — there is no such media to play, and a `streamFormat` Roku does not honor would ship broken playback rather than the working transcode it replaced.

**A second, independent bug had to be fixed in the same change, and it is the reason the two cannot be separated.** Our `aac` codec profile shipped `AudioProfile NotEquals` conditions under BOTH `Type: "VideoAudio"` and `Type: "Audio"`. Jellyfin evaluates the latter with `ConditionProcessor.IsAudioConditionSatisfied`, whose switch handles only `AudioBitrate` / `AudioChannels` / `AudioSampleRate` / `AudioBitDepth` and ends in `default: throw new ArgumentException("Unexpected condition on audio file: " + …)` — there is no default-allow branch, and the API turns that into **HTTP 400 for the whole `/Items/{id}/PlaybackInfo` request**, so the track does not play at all. It was latent only because no aac audio file ever matched a container; fixing the container bug alone would have turned 157 transcoding tracks into 157 hard failures. Reproduced against a live 10.11.11 server before and after, and it is reachable on the shipped profile today for anyone holding an elementary `.aac` file, since `aac` was in that joined container string. The strip is applied as an invariant over the finished `codecProfiles` list rather than at each push site, so a condition added later cannot silently reintroduce the 400; `AudioProfile` legitimately survives on `Type: "VideoAudio"`, which is the only place Jellyfin can evaluate it.

## decision-id: audio-direct-play-surround-containers

**date**: 2026-08-30
**status**: accepted
**partially-supersedes**: `audio-direct-play-containers-not-codecs` (which containers ship)
**partially-superseded-by**: `audio-opus-transcoded-in-ogg` (opus in the ogg row)
**related-files**: `source/utils/deviceCapabilities.bs`

The standalone-audio profile advertises `ac3` and `eac3` and deliberately does NOT advertise `dts` or `truehd`, and the asymmetry is a measurement rather than caution. All four are elementary bitstreams whose container name IS their codec name — the same shape as `mp3` and `flac`, which is why the old joined string of codec names covered them by accident on a surround-capable device and why the per-container table dropped them. They probe **bare** (`CanDecodeAudio({ Codec: … })` with no `Container`), because Roku has no container name for an elementary bitstream; bare is also the honest question, since "can this device put ac3 out at all" is exactly the capability that makes the file playable. Measured on a Streaming Stick 4K in Stereo out — where every surround codec answers false, `PassThru` included — and on a Roku Ultra with a 5.1 soundbar, where `ac3` / `eac3` / `dts` / `dtshd` answer true and `mat` answers true bare only. So the probe gates the rows per device as intended, and the Ultra ships two rows the Stick does not. Container strings confirmed against a live 10.11.11: a `.ac3` reports `ac3`, a `.eac3` reports `eac3`, and a `.ec3` resolves to `eac3` at `/PlaybackInfo`, so the single token `eac3` covers both extensions.

**`dts` is excluded on evidence that no probe can express, which is why the absence is a test rather than a comment.** `CanDecodeAudio` answers true for `dts` and the device really can decode it — but Roku's Audio node cannot *demux* a raw DTS elementary stream. A `.dts` errors `-5 "malformed data"` under all eight `streamFormat` values tried (`dts`, unset, `dca`, `mp4`, `mkv`, `wav`, `bogusformat` — and `mp3`, which "succeeds" only by handing the bytes to `mpg123` and finishing instantly), while the IDENTICAL bitstream muxed into `.mka` plays on the same device seconds later reporting `audioFormat=dts`. So `dts` belongs in the `mkv` row, where it already is, and a container row of its own would ship broken playback in place of the working transcode it replaced. **`truehd` is excluded because advertising it HANGS playback**, which is a stronger reason than the one first recorded here. A raw `.thd` indeed cannot be matched — Jellyfin does not index one at all — but that covers only `.thd`. TrueHD muxed into `.mka` **is** indexed (`container: "mkv"`, `codec: "truehd"`) and would therefore match an `mkv` row carrying `truehd`; on a Roku Ultra `4850X` it reaches `state=buffering` with `audioFormat=mat` and `errorCode 0` and never reaches `playing` — still buffering after 45 s, under `streamFormat` `mkv` / `mka` / unset alike — while a control holding DTS in `mka` played at 0.5 s in the same run. An endless spinner is strictly worse than the transcode it would replace, so `mat` is refused in every container row. Two corrections land alongside: the standing claim that Roku cannot play standalone `opus` was false and was costing the audio `mkv` row a codec the video `mkv` row kept, and container-scoped probes for `mat` are refused rather than sent, because Roku answers them `{ container: ["mat"], updated: "container" }` — a rejected question rather than a real "no". Note that refusing the probe KEEPS truehd out of the container rows rather than restoring it: that is the intended outcome per the paragraph above, and the bare-probe fallback that would restore it is the repair to avoid.

## decision-id: error-details-are-the-telemetry-channel

**date**: 2026-08-31
**status**: accepted
**related-files**: `source/utils/playbackErrorInfo.bs`, `components/video/VideoPlayerView.bs`

The playback error dialog carries its own diagnostics — a plain-language cause plus a compact code for everyone, and an opt-in [Details] readout with Roku's `category` / `source` / `dbgmsg`, the selected streams, app version and device model. The reason it lives in the DIALOG rather than in a log is that production builds STRIP every `m.log.*` call (`bsconfig-prod.json` → `"strip": true`), and effectively no users run dev builds, so nothing a user hits is recoverable after the fact. A screenshot is the only telemetry channel this project actually has, so the dialog has to be worth photographing. The two tiers exist because one surface cannot serve both audiences: the cause line keeps the default experience calm, and Details makes the screenshot diagnostic. The compact code rides on the FIRST tier deliberately — most people photograph the dialog they are looking at and never press Details, so a casual screenshot still classifies the failure.

**BrightScript `try`/`catch` was considered as the capture mechanism and rejected — it is the wrong tool twice over.** Playback failures are not exceptions: Roku signals them as a `state = "error"` transition carrying `errorCode` / `errorMsg` / `errorInfo`, so there is nothing for a `try` to catch. Neither are the failures we most want reported (HTTP status, task `errorMsg`, "no compatible streams") — those are return values. `try`/`catch` catches our own runtime faults, and a broad net would actively REDUCE signal by converting crashes that currently reach Roku's crash dashboard — which the weekly `/crash-report` flow mines with real backtraces — into dialogs a user dismisses. Roku's own docs call exception trapping "a last-recourse alternative" that is "ill-advised to deal with normal cases". A logger-fed error ring buffer was the other candidate and is DEFERRED rather than rejected: the same `strip` finding kills the naive version (no log calls survive in prod to hook), and an audit showed `error`/`warn` are used inconsistently today — internal invariant assertions sit beside user-facing failures, per-tile trickplay errors would flood a fixed-size ring, and the two most valuable playback lines ("Direct play failed; falling back to transcode", the DoVi buffer overflow) are `warn`, so an error-only capture would miss them. That work is its own tracked project, gated on an app-wide logging audit.

## decision-id: alert-dialog-optional-secondary-action

**date**: 2026-08-31
**status**: accepted
**related-files**: `source/utils/dialogs.bs`, `components/video/VideoPlayerView.bs`

The alert helper takes an OPTIONAL secondary button beside OK, rather than the family growing a fourth dialog type or callers routing a two-button alert through `showChoiceDialog`. The gap was found the way gaps get found: `showAlertDialog` hardcoded a one-button row, the playback error dialog needed `[Details]` beside OK, and the first pass BYPASSED the helper layer to hand-build a `JRDialog` and call `presentOverlayDialog` directly — the only such call site in the app, and a shape the `no-hand-rolled-dialog` plugin does not catch (it gates full-screen backdrops and scene appends, not construction of a family member). Nothing the helper layer protects was actually lost in that bypass, which is what made it comfortable: `presentOverlayDialog` is the function that stamps the shared overlay id, so the dialog kept the one-overlay supersede and stayed visible to `isOverlayDialogOpen` / `cancelOpenDialog`. Documenting the exception was the other option and was rejected — an exception in the standard licenses the next bypass, and the bypass is what the standard exists to prevent. `components/CLAUDE.md` says "always go through `source/utils/dialogs.bs`", so the honest fix is to make that sentence true rather than to carve out of it.

**`showChoiceDialog` is the near miss, and it is the wrong fit for two separate reasons.** It falls back to `JRListDialog` when the labels are too wide for a button row — which for a long translation would turn an error MESSAGE into a scrollable list, a presentation nobody chose and nobody would notice until it shipped in a locale nobody reads. And its contract deliberately marks nothing as current, because a choice dialog is asking the user to pick; an alert is not asking, OK is already the default and the secondary sits beside it. The dividing line for future callers: two ANSWERS to a question are `showConfirmDialog`, three or more are `showChoiceDialog`, and one answer plus one action that does not leave the alert's subject is this parameter.

## decision-id: rta-waits-poll-not-observe

**date**: 2026-09-05
**status**: accepted
**related-files**: `tests/rta/lib/steps.js`, `tests/rta/CLAUDE.md`, `scripts/lint/eslint-rules/rta-wait-justified.js`, `eslint.config.js`

The RTA harness POLLS in every one of its waits rather than using `roku-test-automation`'s `onFieldChangeOnce` observer, and that is now settled rather than pending. (This record deliberately carries no COUNT. It said 101 while `tests/rta/CLAUDE.md` said 95 and the AST said 96 — a decision record is a point-in-time statement, so a live figure in one rots by construction and cannot be gated. Today's per-category counts come from `npm run lint:rta-waits -- --json`; that file lists only the categories, and the same gate checks that each has a row.) Three of the four `waitFor` categories cannot use the observer at all: ODC observes a FIELD, so a function `keyPath` (`getChildCount()`) has nothing to observe; a wait for absence is watching a node that is gone; and an `action:` retry loop's per-tick re-press IS the mechanism, so an observer would sit and watch for a key that never landed. The focus waits have no applicable primitive either — the ODC request table offers `getFocusedNode` / `hasFocus` / `isInFocusChain`, all reads, and one observer that needs a node `keyPath` plus a field name, which cannot express "wherever focus now is". Only the 37 plain-field waits had a real choice, and every one was checked against the app source: each target state is either terminal (held until the next user action) or recurrent (re-entered if a tick misses it), and a poll can only miss a one-shot PULSE. The single genuine pulse in the suite, `loadState === 'skeleton'`, is handled by widening the window in the app under `ENABLE_RTA` (`rtaSkeletonHoldMs`) rather than by observing it — which keeps one answer to "how do we wait" instead of two competing ones. This reverses the hedge in `docs/dev/rta-tests.md`, which had deferred to [#785](https://github.com/jellyrock/jellyrock/issues/785) possibly migrating the poll loops; #785 is closed and that migration is not happening.

**The justification is gated per FIELD, not per call site.** The first three categories prove themselves from the call's syntax, but "this field is not a pulse" is a fact about how the APP writes it, which no parser can see. So `jellyrock-rta/wait-justified` ratchets on the `keyPath`: one in `VERIFIED_SETTLE_KEYPATHS` inherits its verification for free, and one that is not there fails `lint:js`. That asymmetry is deliberate — a sixth `#osd.visible` wait costs nothing because the expensive part was verifying `#osd.visible` once, while a wait on an unchecked field trips the gate at exactly the moment the verification is owed. A per-site annotation was the alternative and was rejected: 37 annotations that say nothing a reader needs, against a ~20-entry allowlist that IS the inventory. It is a local ESLint rule module rather than a `no-restricted-syntax` selector because "matches none of four shapes" needs stacked `:not(:has(…))` plus a long alternation — writable, but not safely editable by the next reader, and a selector cannot have `RuleTester` unit tests.

## decision-id: rta-screensaver-detect-not-suppress

**date**: 2026-09-05
**status**: accepted
**related-files**: `tests/rta/lib/diagnostics.js`, `tests/rta/lib/diagnostics.test.js`, `docs/dev/rta-tests.md`

The RTA harness DETECTS a running screensaver in its failure dump rather than suppressing it with `roku-test-automation`'s `disableScreenSaver`, the primitive the capability inventory had flagged for this phase. A screensaver is a real state on these devices — one was observed running on `.178` (`Aquatic Life`, `type="ssvr"`) — and Roku runs it in its own BrightScript context, so every ODC read fails while nothing is wrong with the app: the dump said `device did not answer ODC` and nothing in it separated that from a crashed app or a device off the network. ECP `query/active-app` answers from the OS rather than from inside the channel, so it still reports the screensaver when ODC cannot, and the library already models it as a typed field (`ActiveAppResponse.screensaver`). `captureFailureState` reads it as a fourth parallel probe with `retryCount: 0` — ECP options carry no timeout, and a diagnostic may not stretch the failure path — and prints it ABOVE the ODC line, because it explains it.

**Suppression was declined on three grounds.** Its benefit is unverified in our topology: RTA builds its ODC node with `createObject` and never adds it to the scene, so the hidden `Video` node sits outside the render tree, and whether the field takes effect there was never measured — the device probe confirmed only that the node is created and removed (`Video` 0→1→0 on `.177`, with the arg spelling the client type documents, which works because BrightScript AA lookups are case-insensitive by default). Adopting it would owe a re-issue after every relaunch, on a `relaunch()` shared with `ENABLE_RTA=false` builds where an ODC call cannot succeed. And suppressing the screensaver would delete the very signal the detector reports. **What is NOT claimed is that a screensaver CAUSES the ODC failure on our hardware**: the one observation carrying both also had the hang survive dismissing the screensaver AND a clean channel restart, so that device had an independent fault — the causal link is cited to RTA's README and Roku's screensaver guide, not to our own measurement. Both new gates were confirmed by mutation, one of which was passing vacuously (`findIndex` returns -1, which is less than every real index). Revisit if the detector ever reports a screensaver in a real run — a healthy run never reaches the devices' 10-minute idle timeout, because the suite presses keys throughout — and verify suppression actually works before adopting it.

## decision-id: rta-odc-transport-config-unset

**date**: 2026-09-06
**status**: accepted
**related-files**: `tests/rta/lib/driver.js`, `tests/rta/CLAUDE.md`, `tests/rta/lib/steps.js`, `scripts/measurement-guard.js`

`setupRtaEnv()` leaves all three of `roku-test-automation`'s transport knobs unset — `defaultTimeout`, `timeoutMultiplier` and `disableCallOriginationLine` — and the capability inventory's flag on them is answered rather than deferred. **`disableCallOriginationLine` must stay off, and it is the opposite of the optimization it looks like.** The library bills it as a small overhead because it constructs an `Error` per request purely to capture a stack; what that `Error` buys is that a failed request rejects with THAT error instead of one built inside the client's own socket callback, so the stack names the harness call site rather than the library's async internals. Enabling it would trade this suite's central property — a failure you can attribute — for a measured **1.54 µs per request** (the `.stack` string is only materialized on the failure path, at 6.22 µs), under 154 ms even at a wildly generous 100,000 requests. **`defaultTimeout` and `timeoutMultiplier` have no value worth setting either.** Unset, every request carries a 10 s ceiling; on `.177` — the *slower* of the two devices — a healthy round trip is ~5.4 ms and the two-round-trip failure capture runs a median 21 ms (18–30 ms, n=20), so the ceiling already sits some 1800× above what it bounds, with no tail at n=20 to argue about. Scaling it up only delays a failure no run has recorded, and scaling it down is not a per-device question, which is what `timeoutMultiplier` is for. The mode that genuinely takes a device out — `rta-odc-connect-hang` in `docs/signals-backlog.md` — is a socket handshake that never settles, while the per-request timeout wraps the request, so neither field can reach it.

**One coherence gap is recorded as known rather than fixed.** `waitFor` checks its deadline at the top of a tick and then awaits a read the loop does not bound, and 23 wait sites carry a total budget under the 10 s ceiling (8 at 5 s, 15 at 8 s, derived from the syntax tree). So a single request that times out can outlast the whole wait, and a `waitFor` given `timeout: 5000` can report `waitedMs: 10500`. The bounded fix exists and was considered — pass the wait's REMAINING budget down as the read's own timeout, which needs no constant and would make "waited no longer than asked" an invariant a gate could check. It was declined on evidence: no run in the ledger has recorded such a timeout, the `readErrors` counter already attributes one when it happens, and any global ceiling low enough to fit the shortest wait would be chosen with no device baseline behind it — manufacturing the flake class this harness exists to remove. **Reopen on the first recorded read timeout on either device.**

## decision-id: rta-focus-walked-not-teleported

**date**: 2026-09-06
**status**: accepted
**related-files**: `tests/rta/lib/steps.js`, `tests/rta/specs/dialogs.spec.js`, `tests/rta/specs/quick-connect.spec.js`, `tests/rta/CLAUDE.md`, `eslint.config.js`

The RTA suite WALKS focus with real key presses and does not teleport it with `roku-test-automation`'s `focusNode`, now gated by `no-restricted-syntax` rather than left to convention. `focusNode` sets focus straight onto a node, skipping the key handler that would have moved it — so a spec can arrange a state the remote cannot reach and still pass, which is the one failure a device suite exists to make impossible. The capability inventory recorded this primitive as "0, correctly unused" while it was being used FOUR times: once in `quick-connect.spec.js`, three times in `dialogs.spec.js`. All four now press the keys a viewer presses, through one shared `walkFocusInto(key, containerId)` action, and the claim the inventory made is finally true.

**What the teleport calls stood in for was untested app code, and it is two-branched.** Up from `ItemDetails`' button group targets an interactive track dropdown when one exists and falls through to the description when none does (the `key = "up"` branch of `ItemDetails.onKeyEvent()`, via `pickTrackDropdownFromButtons()`); Up from a closed dropdown arrives by way of `requestFocusReturn` -> `ItemDetails.onDropdownRequestUp()`. So the number of rungs is a property of the FIXTURE's tracks, which is why the walks are guarded loops rather than counted presses — a fixed count is right on one server and wrong on another, while pressing until focus arrives is right on both. Converting was preferred over justifying the teleport calls because it removes the deviation instead of licensing it: no allowlist, no per-site disable, just a banned primitive. The costs are real and accepted — a walk spends a poll tick per rung (the two description sites went 5 s to 8 s), and specs now depend on the nav ladders they traverse, a dependency that buys coverage those ladders did not previously have. The containment test routes through `focusIsInside` rather than a hand-rolled `keyPath.includes(...)`, gated by unit tests including the `#options` inside `#optionsPanelOverlay` substring case.

## decision-id: rta-odc-gated-before-bounded

**date**: 2026-09-06
**status**: accepted
**related-files**: `scripts/lib/odc-probe.js`, `tests/rta/lib/driver.js`, `tests/rta/lib/registry.js`, `scripts/measurement-guard.js`, `tests/rta/CLAUDE.md`

A run's first ODC call is now **gated on a raw TCP probe and only then bounded by a wall clock**, in that order, and the order is the decision rather than an implementation detail. `tech-debt.md`'s `rta-odc-connect-unbounded` framed this as one failure ("an ODC call can hang FOREVER") with one obvious fix — wrap it in `withTimeout`, plus a no-op `.catch()` on the cached promise. Measured against the real client on 2026-09-06, with no device, it is three failures and that fix reaches none of the common one. A **closed port** — no RTA build resident, or the channel simply exited — does not hang at all: RTA rejects at 10 s and then **hard-crashes the process, `exit 1`**, because `setupClientSocket` orphans its own rejection through the unattached `.finally()` in `OnDeviceComponent.setupClientSocket()`. A caller that awaits, catches and carries on still dies. Proven by control: patching `.catch(() => {})` onto that one derived promise removes the crash and changes nothing else. The prescribed no-op `.catch()` **cannot be written** — `setupClientSocket` returns the ORIGINAL promise, so the orphan is unreachable from our code, and `withTimeout` is irrelevant because the crash is not on our promise. The only escapes are a global `unhandledRejection` handler, which would mask real bugs, or not making the call. We do not make the call.

So `ensureOdcReachable` polls `odcIsResident` before the first read, and the two remaining modes decide the rest of the shape. **Host unreachable** (device asleep, wrong `ROKU_IP`) is genuinely unbounded — `setupClientSocket` never calls `socket.setTimeout` — and the gate answers it in 2 s with a cause instead of an elapsed time. **Port open but the handshake unanswered** is the `rta-odc-connect-hang` mode, and the gate is BLIND to it by construction (`true` in ~1 ms against a socket that accepts and never replies, while the ODC call beside it was still pending at 45 s), which is why `REGISTRY_READ_TIMEOUT_MS` bounds the reads as well. Neither mechanism is sufficient alone; deleting either on the strength of the other reopens a different hole.

Three things were considered and ruled out. **Per-entry-point gates** — the shape the debt entry itself predicted would "be forgotten by the fifth entry point" — were unnecessary once it turned out all four entry points reach the device through two functions in `lib/registry.js`, and they would also have missed `armRestoreOnInterrupt`'s SIGINT restore, which is the path that actually hung 8+ minutes. **Wrapping the `odc` export in a Proxy** would generalize to a fifth caller but adds a layer to every ODC call on a hot path, against a measured property `rta-odc-transport-config-unset` deliberately protects — that a rejection carries the CALLER's stack. **A one-shot gate** was rejected as a regression: `odcIsResident` answers `false` the instant a port is refused, so it would fail a device 200 ms from finishing its boot, where RTA retries for 10 s. The gate is therefore deliberately *more patient* than what it stands in front of (30 s vs 10 s), which is the whole no-regression argument — nothing RTA would have survived can fail here. **Reopen if upstream fixes the `.finally()` orphan**: the gate's reason narrows to speed and diagnosis, but does not vanish.

## decision-id: scoped-runs-are-not-samples

**date**: 2026-09-07
**status**: accepted
**related-files**: `scripts/run-record.js`, `scripts/flake-baseline.js`, `scripts/rta-run.js`, `docs/dev/rta-tests.md`

The run ledger records `runnerArgs` — what a run forwarded to its test runner, verbatim — and `npm run flake-baseline` excludes any run that forwarded ANYTHING from a baseline population, with no override. `variant` names the npm script, not the scope, and `rta-run.js` passes its own passthrough straight to Vitest, so `test:rta:fast -- -t "moviesLibraryGenres"` runs ONE test and, before this, appended a line identical in every other filter key to a full suite. Hit live 2026-08-12: three targeted single-screen runs each wrote a line a baseline would have counted as a clean sample, and only a moved `HEAD` excluded them — by accident rather than by design. This does not reopen `outcomes-partition-into-samples`, which deliberately declined to store per-test counts; that partitions on the OUTCOME a run reached, this filters on the SCOPE it declared, and a baseline needs both.

**The args are recorded verbatim rather than reduced to a `scoped: true` at write time.** Vitest 4.1.10 narrows scope eight ways — positional filters, `-t`, `--dir`, `--shard`, `--changed`, `--exclude`, `--project`, `--tagsFilter` — and that set MOVES between majors (`--tagsFilter` is new in v4; `--related` is gone). An allowlist in our code would be a list that silently stops matching on a dependency bump, which is precisely the silent miscount this key exists to close. Recording what was typed has one source of truth, no version coupling, and leaves the policy with the reader that has to defend a number. It is a caller-supplied parameter to `beginRun`, not derived from `process.argv` inside it, for the reason `cumulative` is: five entry points open runs and argv means a different thing in each — `run-roku-tests.js` takes none at all (its scope is a build choice, already separated by `variant`), while `measure`, `capture-screenshots` and the demo runner parse their own options, which narrow no test suite.

**The reader therefore excludes on ANY argument, and there is deliberately no `--include-scoped`.** The conservative rule fails loudly — a purely non-narrowing flag costs a sample, with the args printed beside the count, and the fix is one re-run — where an allowlist fails silently by counting a one-test run as a clean suite. It also catches `--bail`, which truncates execution without narrowing intent. An override would invert that asymmetry: the recovery for a lost sample is a re-run, and the recovery for a wrong number nobody questioned is nothing. `flake-baseline.js`'s own header is a list of three selection recipes that each produced a plausible number rather than an error, and a fourth knob is a fourth chance at it.

**Excluded, not warned — the opposite call from `crossedHourBoundary` in the same selector, because that precedent does not transfer.** An hour-crossing run IS a sample of the whole suite, merely contaminated, so how much it matters is a proportion only the operator can weigh. A `-t` run is not a weak sample of the suite; it is a sample of something else, and there is nothing to weigh. Two smaller consequences follow the same reasoning. `runnerArgs` is ALWAYS emitted, as `[]` for a full suite, rather than omitted-when-empty like `assertions` / `recoveries` / `fixture`: those are instruments reporting what they saw, this is a selection key, and a selection key that vanishes at its default is how a row silently lands on the wrong side of a filter. And an ABSENT `runnerArgs` counts as a full suite — the opposite reading from an absent `outcome`, which is a non-sample — because that was checked rather than assumed: all 26 ledger lines predating the key were full suites, so nothing historical is wrongly admitted, whereas reading them as unknown would invalidate every baseline taken to date.

## decision-id: rta-reads-audited-not-gated

**date**: 2026-09-07
**status**: accepted
**related-files**: `tests/rta/lib/resolution.js`, `tests/rta/lib/steps.js`, `scripts/run-record.js`, `tests/rta/CLAUDE.md`, `docs/dev/rta-tests.md`

A scene-rooted `#id` read is now checked against a census of the live scene under `RTA_AUDIT_RESOLUTION=1`, and the audit **records rather than throws**. `getVal('#homeRows…')` is `scene.findNode`, a search of the WHOLE scene, so a read can resolve against something other than what the call site names and the gate still goes green — no retry, no dump, nothing to notice. Phase 9 was scoped to hunt the duplicate-id half of that. Re-reading the six known instances killed the scoping: the one that bit — `waitHome()` passing from a library grid — was a UNIQUE `#homeRows` inside a SUSPENDED Home, as is every site under `rta-home-active-list-hardcoded`. Counting ids would have called both clean. The first audited suite settled it by measurement: 538 reads, **zero** with `count > 1` anywhere, and five real findings, all of them the suspended-view kind.

**The predicate is "no hidden ANCESTOR", not "inside `activeRoutedView`",** which is the obvious choice and is wrong — the device said so before the code was written. `#jrDialog`, the most-read id in the suite at 29 sites, is appended to the SCENE by `presentOverlayDialog`, and `#imageFader` sits at scene level too (`parentRef: 0`), so an active-view rule would false-fail both and teach its readers to skip the line. A node hidden in its OWN right is likewise not flagged, for the same reason found the same way: 14 of the first suite's 19 records were `#osd` reported against `waitFor('#osd.visible', v => v === false, { label: 'osd hidden' })` — a gate whose whole job is to wait until the OSD is hidden. Walking strictly upward removed all 14 and kept both real findings; a re-run of that spec audited 18 `#osd` reads and flagged none.

**One `storeNodeReferences` census answers both questions, and `isShowingOnScreen` is deliberately unused** despite being the primitive that looks built for this. The census walks from `m.top.getScene()` — the same tree `findNode` searches — and returns `id`, `parentRef`, `keyPath`, `visible` and `opacity` per node, so uniqueness is a count and whether it is presented is a parent walk, both client-side, in one round trip at a median 30 ms (n=15 on `.177`, 25–64). `isShowingOnScreen` answers in 5–10 ms when it answers, and one probe run hung on it indefinitely with no mechanism found; depending on it would buy nothing over fields already in hand and import an unexplained hang into the wait path. `convertKeyPathToSceneKeyPath` (~6 ms) is unused on the same economy — where the id is unique the single match IS what `findNode` resolved, and where it is not, the ambiguity is already the finding.

**Report-only is a posture with a scheduled end, not a permanent choice.** It runs inside the wait path of the only per-PR feedback nav changes get, and a check whose false-alarm rate has never been measured must not be able to red a healthy suite — the rule `probeFixture` was built under, one layer up: instrumentation must never move a verdict. The `#osd` episode is that rule earning itself, in the first run. Findings land in a fourth ledger stream (`resolutions.jsonl`, beside failures / assertions / recoveries, on those two entries' own split reasoning) and print on a PASSING run, the only time they can appear. Promote to a throw once a suite says the rate is zero. There is deliberately **no allowlist** yet: `getVals`' own doc comment says `#homeRows` is read scene-rooted on purpose during a drill-down, so seeding one from that guess would launder the assumption the audit exists to test.

## decision-id: rta-home-list-ban-not-budget

**date**: 2026-09-08
**status**: accepted
**related-files**: `tests/rta/lib/home-list.js`, `tests/rta/lib/steps.js`, `scripts/lint/eslint-rules/rta-home-list-resolved.js`, `tests/rta/CLAUDE.md`

The 30 sites naming Home's row list by `#id` are converted to zero, and the gate that froze them is now a **ban with one capped exemption** rather than the per-file ratcheting budget it shipped as. Both the tech-debt entry and the rule's own header prescribed "delete the rule when every number reaches zero". That premise is false: resolving Home's active list means reading BOTH candidate ids and taking whichever is in the scene, so something must know them, and nothing in the app offers an id-free route — `getActiveRows()` is not in Home's `<interface>` and no node-typed field exposes `m.activeContent`. The reachable answer is not "no module names them" but "exactly one does", which is what the rule now enforces.

**A budget was rejected on its message, not its cost.** Keeping the table with the resolver's file pinned at 2 was the cheaper edit, and it answers the wrong question: `overBudget` tells a developer to "lower the number", which is right if they converted a site and wrong if they added one, and the rule cannot tell those apart. A per-FILE budget also has to trust a whole file — the resolver's natural home was 1611-line `steps.js`, where an allowance of 2 permits any two sites anywhere in it. The import graph then forced the better shape anyway (`steps.js` imports `diagnostics.js`, so the ids had to move to a module both could import), and a ~40-line module is an exemption a reviewer can check at a glance. Deleting the rule outright was rejected on evidence: `nav.js` grew 21 → 26 sites unnoticed, each addition made by a session working on something else.

**The cap is exact in BOTH directions, and the lower bound is the load-bearing one.** Over two means reads have crept into the exempt module. Under two means `HOME_ROW_LIST_IDS` lists one id, which makes the resolver probe one list and silently revert to the original bug — because the read it drops is the one that does not throw: a hardcoded `#homeRows.content.getChildCount()` resolved in 8 ms to `undefined`, callers turned that into `|| 0` rows, and the run blamed a tile on a healthy Home. The rule lost its `staleBudget` failure mode entirely (~179 → ~135 lines): an allowlist carries no state that can drift from the code, which is the whole reason that failure mode existed. Retires the `rta-home-active-list-hardcoded` tech-debt entry.

## decision-id: rta-row-walk-instrumented-not-converted

**date**: 2026-09-08
**status**: accepted
**partially-superseded-by**: `rta-row-walk-stepped` (the row half's read-then-press loop)
**related-files**: `tests/rta/lib/nav.js`, `tests/rta/lib/nav.test.js`

`walkHomeRowsTo` walks the COLUMN axis through `scrollFocus` and the ROW axis with a read-then-press loop, and that asymmetry stays — the row half is instrumented rather than converted. The symmetry argument is the obvious one and it is wrong, which is why this is recorded: `scrollFocus` computes one burst from a SINGLE index read, so a stale base sends several presses at once. On the column axis the row's own ends bound that. On the row axis they do not — past row 0 the burst walks into the overhang and leaves Home, while `rowItemFocused` keeps RETAINING its last value, so the recovery loop cannot see that focus left the list. The current loop presses at most one key before re-reading. Converting would trade a detectable failure for an undetectable one.

**The library offers no third option**, checked rather than assumed: `focusNode` sets focus directly, skipping the key handler and is banned by `no-restricted-syntax`, `onFieldChangeOnce` is ruled out per-category (`rta-waits-poll-not-observe`), and `sendKeypressSequence` is an unverified fixed burst with the same stale-base property and no read-back.

**What was actually defective was that the decision could not be revisited.** The function's own comment deferred converting "if a row over-press is ever captured" and nothing could capture one: the row half returned no metrics, and `navLibraryByType`'s recovery record is outcome-level and strictly narrower — it fires only when a wrong library actually OPENED and the caller passed an id. The fix compares the walk's target against a reading `pressProbe` already batches one read before the press, recording an `axis` of `row` / `column` / `both`. It costs no device call, and a full green suite recorded zero, so it does not fire on the success path. Re-open this note if the instrument ever records `axis: 'row'` — the candidate then is guarded stepping (`scrollFocus` with the burst disabled), whose cost is a slower walk on every Home nav.

## decision-id: button-overflow-tail-cut

**date**: 2026-09-05
**status**: accepted
**related-files**: `source/utils/buttonOverflow.bs`, `components/ItemDetails.bs`, `components/video/OSD.bs`

When a button row exceeds its cap and the last slot becomes `More`, the buttons that move into the menu are simply the tail — the row keeps its natural order and the visible set is the first `cap - 1` buttons. Issue #788 left this open explicitly, offering the alternative of PINNING a specific button (it suggested Refresh) into the second-to-last slot so it stays reachable. That was rejected.

Three reasons, in the order they mattered. **The cap is derived per surface, not fixed** — `maxVisibleButtons()` yields 8 on `ItemDetails` and 10 on the OSD from the same arithmetic over different geometry, so "the second-to-last slot" is not one identity across surfaces and a pin list would have to be written per surface. That reintroduces exactly the hard-coded constant the derived cap exists to remove, and it would need updating whenever the geometry moves. **Pinning inverts the row's own ordering intent** — `setupButtons()` appends deliberately, and Refresh is the LAST button it appends, with Delete immediately before it; the tail cut therefore removes buttons in the reverse of the order the row itself considers important, which is the right direction. Pinning Refresh would preserve the button the row places last at the cost of one placed earlier. **And a rule with one exception is harder to predict than none** — "everything past the second-to-last slot is inside `More`" is a rule a user can learn from one encounter, whereas one button that jumps somewhere else is a special case they have to discover separately.

Cheap to revisit: the split lives in one pure function (`splitForOverflow`), so pinning would be a change there plus a per-surface pin list, not a redesign. Re-open if a specific action turns out to be needed often enough from an overflowing row that a menu hop is a real cost — that is a usage question, and no usage data exists today, which is itself part of why the simpler rule won.

## decision-id: button-overflow-load-box

**date**: 2026-09-06
**status**: accepted
**related-files**: `source/utils/buttonOverflow.bs`, `components/ui/button/IconButton.xml`, `tests/source/unit/components/ui/IconButtonWidth.spec.bs`

The row cap budgets every button at one uniform width, and what guarantees that is `IconButton`'s icon **Poster load box** — `loadWidth`/`loadHeight` 64 with `loadDisplayMode="limitSize"` — NOT an assumption that every icon asset is `64px`. Two icons on the capped `ItemDetails` row ship a `96x96` FHD asset (`album`, `person`) and still render a `64px` bitmap in a `124px` plate, because `limitSize` scales them down as they load. Measured via RTA against a rendered `IconButton` on a Streaming Stick 4K (OS 15.3.4, 1080p UI): `person_fhd.png` reports `bitmapWidth` 64 and `buttonBackground.width` 124 — exactly `iconButtonBackgroundWidth(64)`.

Recorded because the constant's original comment claimed 64 was "the FHD icon asset's edge length" — false for those two icons — and the natural fix on noticing that is to clamp `iconWidth` inside `IconButton.setIconSize()`. **That clamp was considered and rejected**: it is a no-op while the load box is 64, and in the one case where it could fire — someone widening the load box — it would hold the plate at `124px` while the glyph grew past it, turning a visible failure into a silent one. Belt-and-braces makes the failure worse here, so the load box is pinned instead by `IconButtonWidth.spec.bs`, which asserts the static XML fields directly and therefore needs no image load (a Rooibos test cannot complete one synchronously, which is why the measurement above had to go through RTA). Re-evaluate if a capped row ever needs a control that is not an `IconButton` — `ResumeButton` extends it and qualifies; `TextButton` extends `Group` and sizes differently.

## decision-id: register-once-observer-gate

**date**: 2026-09-10
**status**: accepted
**related-files**: `scripts/bsc-plugins/register-once-observer.cjs`, `components/video/VideoPlayerView.bs`, `components/ui/button/ResumeButton.bs`, `components/CLAUDE.md`

`VideoPlayerView.playbackTimer` lost its `fire` observer whenever `onState` passed through `stopped` — measured on a Roku Ultra, a reload-triggering audio-track switch left the 10 s progress timer running with no listener and Jellyfin received 0 of ~7 expected `update` reports across 73 s. The fix DELETES both `unobserveField("fire")` calls rather than adding a re-observe. A re-observe was **considered and is not unsafe** — the sanctioned idiom of unobserving immediately before observing is accumulation-proof by construction and is exactly what `bufferCheckTimer` does in the same file — so this is a choice between two legal shapes, not a correctness fix. Register-once wins because this timer's useful life IS the node's life, which makes `control` alone the whole lifecycle; `bufferCheckTimer` is a toggle because it is only meaningful while buffering. The safety of leaving the observer attached across a stop is measured rather than assumed: the `paused` branch already does exactly this and produced zero stray reports across three pause/resume cycles in the same session.

The same change **supersedes the recorded finding that this class could not be gated**. `components/CLAUDE.md` had documented a lint attempt that flagged 143 sites (16 after narrowing, 3 of 3 spot-checked false positives) and concluded a useful gate needed control-flow-aware analysis nobody had built. That conclusion was wrong about the cause: the problem was the POPULATION, not the analysis. Asking "is there a preceding unobserve in the same function" puts every balanced toggle in scope, and toggles are what the false positives were. Identifying the register-once SHAPE first — a member bound from `m.top.findNode()` in `init()` and observed exactly once, there — excludes toggles by construction, because a toggle's observe is not a lone call in `init()`. Measured over 292 files: 53 pass, 20 toggles ignored, 2 flagged (the defect, and one genuine one-shot). A carve-out for self-detaching one-shots was **considered and rejected** — legitimate as a shape, but it occurs exactly once in this population, so a general clause would buy one known-good site while silently admitting every future one, including a handler that detaches on a path where notifications were still needed. `ResumeButton.buttonIcon` carries an explicit suppression instead, naming the two facts no linter can see. Only the register-once half is gated; the balanced-toggle half still needs real control-flow analysis and is tracked as [`observer-balanced-toggle-ungated`](architecture/tech-debt.md#observer-balanced-toggle-ungated).

## decision-id: device-test-gate-without-coverage

**date**: 2026-09-13
**status**: accepted
**related-files**: `bsconfig-tests.json`, `bsconfig-tests-complete.json`, `.github/workflows/device-unit-tests.yml`, `tests/source/BaseTestSuite.spec.bs`, `docs/architecture/testing.md`

The gating device test build (`bsconfig-tests.json` — `npm run test:all`, and CI's default `device-unit-tests` run) does not record Rooibos code coverage. Coverage is recorded only by `bsconfig-tests-complete.json` (`npm run test:complete`, the workflow's `complete` dispatch type); recording it on `main` and posting an on-demand PR delta is #541. Measured on a Streaming Stick 4K, the CI device's model: `test:all` on `main` took 602 s with coverage and 68 s without, so instrumentation was ~89% of device test time. It multiplies the cost of every executed line — #913's ~10 ms of extra work per `@describe` group became ~430 ms per group — which is what pushed #913 past the 15-minute job timeout; it also runs the code under test with different timing than the shipped app. Nothing consumed the coverage output: the report only printed a total at the end of the log.

Ruled out: **raising the job timeout** (hides a measured +57% regression and lengthens the single device's queue); **per-PR coverage in a separate job** (doubles device time with one CI device); **excluding the slow component from coverage** (hides the cost rather than removing it). **Re-evaluate if a second CI device is added** — per-PR coverage then stops competing with the gate for the same hardware.

## decision-id: extras-rows-single-commit

**date**: 2026-09-14
**status**: accepted
**related-files**: `components/extras/ExtrasRowList.bs`, `components/extras/LoadExtrasRowsTask.bs`, `source/extras/extrasRows.bs`, `tests/source/unit/extras/extrasRows.spec.bs`, `tests/source/unit/platform/TaskRelaunch.spec.bs`

`ItemDetails`' extras rows load from one orchestrator Task (`LoadExtrasRowsTask`, over `apiPipeline`) and reach the `RowList` in ONE commit per run, which writes nothing to a row whose title, slot shape and source-content digest are unchanged. The digest is an `MD5` of the response body taken on the Task thread. The reason is a platform behavior measured on device: `RowList` redraws its "X of Y" row counter on any write to a row already on screen, even when the count it shows does not change, and that redraw is the flicker. **Committing rows as they resolve was the agreed design and is ruled out by measurement**: in display order, each row once it and every row above it had resolved, it blinked once per commit after the first (3 commits, 2 blinks), and hiding the counter until the last row still left one. A single commit that rewrote unchanged rows blinked once on Refresh. One commit plus skipping unchanged rows measured 0 blinks on first open and Refresh (user eyeball on `.178`, console-confirmed). That result is for the item types measured: a **Person**'s rows are requested with `SortBy: "Random"`, so their response body — and digest — differs on every request, and a Refresh there rewrites them and blinks once. Accepted: the content really did change (it is reshuffled). **Comparing every item field on the render thread** was the first way to decide "unchanged" and is ruled out on cost: 252-306 ms per Refresh on a Stick 4K, against 6-9 ms for the digest. A row whose server data did change is still rewritten (verified by toggling a favorite: `written=1`, badge correct).

**Each run launches a NEW `LoadExtrasRowsTask` node** rather than relaunching the previous one. Measured on a Stick 4K (Roku OS 15.3.4): a Task stopped while its function is still running ignores a launch made in the same callback — nothing starts and nothing errors — so a Refresh pressed mid-run left extras that never committed and `contentReady` never set. A new node launched in that callback does start, and the stopped function makes no further progress, so threads do not stack. Pinned in `TaskRelaunch.spec.bs`; row in [threading.md](architecture/threading.md#measured-findings).

**The cost accepted** is that Chapters and the Down key arrive with the whole run (~0.3-0.4 s after paint on `.177`) instead of immediately. Interleaved against `main` (n=10 per arm, `.177`): `settledMs` 1041 → 566.5 (−45.6%, p=0.0002), extras fill 751 → 295 (−60.7%, p=0.0002), paint 323.5 → 297 (not distinguishable, p=0.23). Sizes now come from the rows actually committed, which also fixes a Movie-path bug confirmed on device: the old `addRowSize` left a phantom entry that gave Special Features a PORTRAIT slot inside a WIDE-height row whenever the movie had no Additional Parts. **Re-evaluate** if Roku ships a way to update a `RowList` row without redrawing the counter, or if one endpoint proves much slower than the rest. Rows are fetched concurrently, so a uniformly slow server delays every row alike and the single commit still wins; only skewed latency makes the whole-run wait hold back rows that would otherwise be ready (the 295 ms extras fill above bounds that skew on `.177`). That case would favor committing the rows that are ready at a deadline, accepting one blink.

## decision-id: home-screen-load-visible-span

**date**: 2026-09-15
**status**: accepted
**related-files**: `components/home/HomeRows.bs`, `source/home/homeScreenLoad.bs`, `tests/source/unit/home/homeScreenLoad.spec.bs`, `docs/dev/measuring-performance.md`

Home joins the `screen-load` family ([ADR 0027](adr/0027-screen-readiness-ledger.md)) with `paintMs` = the first moment every row in the **visible span** has landed, and `settledMs` = every row landed. Each row declares one fill, keyed by its `sectionId`, when its skeleton row is created. The fill resolves when the row's answer arrives: data, an empty result, or a failure (a failed latest row keeps its skeleton but its wait is over). Paint is not decided until the libraries answer, because before that the latest-media rows are not in the list. The visible span is the app's own `loadedRowRange` definition, `[focusedRow, focusedRow + numRows − 1]` with `numRows = 3`: the same signal texture loading uses and lazy row hydration would key on, not a pixel measurement (the third row is only partly on screen at 1080p). **Ruled out:** a third `visibleMs` milestone, which needs parser, report and compare changes for one screen when the two existing milestones fit; and declaring only the visible rows, which would make `settledMs` stop meaning "the screen stopped changing".

**Consequence, read off a Stick 4K:** with the default section order (My Media, Continue Watching, Next Up, Active Recordings, On Now, Latest Media) the span is My Media, Continue Watching and Next Up, so **no latest-media row gates Home's `paintMs`**. Latest rows enter the span only with a reordered layout, or when rows above them come back empty and are removed. A Home `paintMs` is therefore only comparable across runs with the same section order. **Re-evaluate** if `numRows` or the default section order changes, or if paint should also wait for poster textures.

## decision-id: per-version-resume-selection

**date**: 2026-09-16
**status**: accepted
**partially-superseded-by**: version-resume-near-level (which version wins when several are in progress)
**related-files**: `source/utils/versionResume.bs`, `components/ItemDetails.bs`, `components/ItemGrid/LoadVideoContentTask.bs`, `source/utils/quickplay.bs`, `components/video/VideoPlayerView.bs`, `components/data/jellyfin/JellyfinServer.xml`

From Jellyfin 12.0 each alternate version of an item keeps its own playback position (jellyfin#17044), so a client has to choose which version a Resume targets. **Quality decides fresh starts; position decides resumes.** With nothing in progress, playback picks the file that suits the device (`findBestVideoSource`, unchanged). Once a position exists, it continues the file that HOLDS it, and when several versions are in progress the most recently played one wins — the same rule the server applies (`VersionPlaybackSelector.SelectMostRecentlyPlayed`), so the details screen and the Continue Watching row never disagree about where an item resumes.

**Ruled out: resuming the device-best file at another version's position.** Two releases of one episode measured 47 s apart in runtime on the 12.0 test server, and neither the names (user-controlled) nor the runtime lengths tell a re-encode from a different cut — so the app cannot know that a timestamp means the same moment in another file. Picking by quality when two versions are both in progress is worse still: their positions differ, so it silently moves the viewer to a different, and usually older, place in the story.

**Ruled out: the never-carry rule `jellyfin-web` uses, and always-carry.** When the user EXPLICITLY picks a version that has no position of its own, the in-progress position is carried onto it; web instead offers nothing and leaves the viewer to scrub back, which is the common "started on the phone, finishing on the 4K TV" case. The carry is bounded by the server's own played rule, mirrored branch for branch from `UserDataManager.UpdatePlayState` (`versionResume.wouldMarkPlayed`): past `MaxResumePct`, inside the last second, or onto a version shorter than `MinResumeDurationSeconds`. Its thresholds are read once per server into `JellyfinServer.resumePolicy`, both or neither, and the guard fails closed when they cannot be read. Every one of those branches sets `Played`, and finishing ANY version marks every version played and clears every position (`Video.PropagatePlayedState`, verified on 12.0) — so an unguarded carry onto a shorter cut would erase the place being resumed from. `MinResumePct` is deliberately not a branch: the server zeroes a position below it without setting `Played`, so it cannot erase anything. The in-player version switch does not apply this guard yet; that is a #933 follow-up.

**The cost accepted** is that an upgrade is never automatic: a viewer resuming a 1080p file on a 4K TV stays on it until they pick otherwise, so the version labels are what make the choice legible. Today those labels lead with the full `MediaSource.Name` and the stream info is cut off on screen, a #933 follow-up. **Re-evaluate** if the server ever returns per-version positions in one item response — today a version other than the queried item costs its own `GET /UserItems/{id}/UserData` — or if it begins declaring which versions share a cut.

## decision-id: row-focus-explicit-claim

**date**: 2026-09-16
**status**: accepted
**related-files**: `source/utils/buttonOverflow.bs`, `components/ItemDetails.bs`, `tests/source/unit/components/ItemDetailsRowFocus.spec.bs`

A button-row mutation that moves focus to a different button on purpose declares it with `claimRowFocus(stash, id)` between the two halves of the `unsplitButtons()` / `applyOverflow()` bracket. The bracket's focus capture (#918) puts focus back on the button that had it when the mutation began — right for changes that must not move focus, and it silently reverted every deliberate move: a new Resume never took focus from Play, on every item with progress, in v2.29.0 and v2.29.1.

**Only a Resume-slot insert moves focus, and only off Play.** Resume taking over from Play swaps two actions that play the same item, so a mistimed OK costs nothing. Every other insert keeps focus on the button the user is on: a Person's Shuffle inserted ahead of Favorite shifts the index like the Playlist Watched insert instead of claiming, because Shuffle replaces no action and moving onto it would turn a pending OK into shuffled playback. This follows WCAG 2.2 SC 3.2.5 (Change on Request): focus moves only when the user asks it to.

**Ruled out: setting focus after `applyOverflow()`.** It works today, but every future row change has to remember the ordering, and `button-row-bracket` proves only that both halves are present, not where the focus write sits — so nothing would catch the regression coming back. **Ruled out: skipping the restore when the focus index changed inside the bracket.** An index that shifts because a button was inserted or removed to its left is exactly what the capture exists to correct, so that rule reintroduces the bug #918 fixed. **The cost accepted** is one more per-call-site obligation that fails silently when missed — one claim in `ItemDetails` today, because every Resume-slot insert goes through one shared helper (`insertButtonAtFront`); `ItemDetailsRowFocus.spec.bs` pins it, and pins that Favorite keeps focus when Shuffle is inserted ahead of it. **Re-evaluate** with the [`button-row-model`](architecture/tech-debt.md#button-row-model) refactor, which removes the bracket and this obligation with it.

## decision-id: pipeline-budget-charges-wait-only

**date**: 2026-09-16
**status**: accepted
**partially-supersedes**: latest-rows-no-mid-run-restart (the stalled-run backstop now measures silence since the last delivered row, not time since the run started)
**related-files**: `source/api/apiPipeline.bs`, `source/home/latestRows.bs`, `components/home/HomeRows.bs`, `source/constants/timeouts.bs`

`apiPipeline` charges its run budget only for time spent inside `apiPipelineNext`, waiting on the server — not for the caller's per-result work between calls. Charged by wall clock, a caller's legitimate per-row work (~200 ms/row on the 512 MB tier) spent the budget that exists to bound a slow or dead server, and the rows past it were silently left as `Loading` skeletons at large library counts. Proven on a Stick 4K with a forced 1.5 s budget and 400 ms of per-row work: 2–3 of 6 rows left as skeletons before, 0 after, in each of three rounds; a default-budget control read 0.

Ruled out: **scaling `budgetMs` with the entry count** — a tuned constant tied to per-tier costs, which api.md already warns against. **Only improving the failed-row placeholder** — a real UX gap, but a separate followup that leaves the rows undelivered. **Constraint:** a live run can now outlast `PIPELINE_RUN_MS` end to end, so anything that watches a run from outside must judge it by silence since its last delivery — `latestRows.runIsStalled` does.

## decision-id: per-user-env-file

**date**: 2026-09-16
**status**: accepted
**related-files**: `scripts/lib/env-config.cjs`, `scripts/lib/load-env.cjs`, `eslint.config.js`, `.env.example`

Tooling reads device settings and secrets from a per-user `~/.config/jellyrock/env` beneath each checkout's `.env`, so several checkouts share one device list and one set of credentials. Precedence is: variables already set, then the checkout's `.env`, then the user file — a local file overrides the global one, as with git config. An empty value in a file counts as unset, because `.env.example` ships blank keys that would otherwise hide the user file; the two passwords where blank means "no password" are the exception. The user file is skipped under GitHub Actions, so a self-hosted runner's home directory cannot change a CI run.

Ruled out: **exporting the values from a shell profile** — shell variables outrank every checkout's `.env`, which removes the per-checkout override, and it puts secrets in shell startup files. **Making each checkout's `.env` a symbolic link to one file** — still a manual step for every new checkout or worktree, and a checkout can no longer override a single value. **Constraint:** every script must load settings through `load-env.cjs`; a direct `dotenv` import would silently ignore the user file, so ESLint now rejects one.

## decision-id: same-node-relaunch-gate

**date**: 2026-09-17
**status**: accepted
**related-files**: `scripts/bsc-plugins/no-same-node-relaunch.cjs`, `bsconfig.json`, `bsconfig-prod.json`, `docs/architecture/build-and-tooling.md`

The `no-same-node-relaunch` plugin is an Error from day one, and the 16 sites that predate it are listed in the plugin's `PENDING_MIGRATIONS` (file, function, launched path) rather than suppressed inline. An inline marker can be copied onto a new site; the list cannot, and a listed site that no longer fires is itself an error naming the entry to delete, so the list only shrinks. **This closes off a Vitest ratchet**: the CI Vitest job's path filter skips PRs touching only `.bs` files, which is exactly where a copied marker would land. Suppression is line / next-line only, like `no-raw-run` and `no-task-fanout`, and the plugin hooks `afterValidateFile` directly rather than `lib/bsc-rule.cjs`, because every finding is single-file and `bsc-rule` honors `bsc-disable-file`.

**The constraint worth re-evaluating is the analysis depth.** Source order stands in for control flow, per function, with each inline `sub(...)` callback a function of its own (it runs in a later callback). Same-file helpers are followed one hop by bare name, counting only `m.` paths the helper leaves stopped. Accepted gaps: a STOP and a launch in exclusive branches are flagged, a STOP through a local alias is missed, and a namespaced helper shares its bare name. The evidence for the rule is the same-node relaunch row in [threading.md](architecture/threading.md#measured-findings).

## decision-id: version-label-forms

**date**: 2026-09-16
**status**: accepted
**related-files**: `source/utils/versionLabels.bs`, `components/ItemDetails.bs`, `source/utils/trackPickerOptions.bs`, `components/video/VideoPlayerView.bs`, `components/video/OSD.bs`

An alternate version is labeled in two forms. The **full** label (the video fields that differ between versions, first, then the name without the words every version shares, or the words at either end that repeat a label the stream info already shows, so `Movie - 1080p` reads `1080p`) is used where a viewer **chooses**: the `ItemDetails` Video menu and the in-player Select Video Source dialog. The **short** label (that stream info alone when it identifies the version, the full label otherwise) is used where the app only says **which is current**: the collapsed Video trigger and the player. The player shows it as its own segment on the line below the title, right after what identifies the item (the episode, or a movie's year), and never on the title line: an episode's title line is the series name (before this, the tag never showed for an episode at all), and a version appended to a movie's name reads as part of it (`AV-1 90mbps`). On 12.0+ the menu marks the version Resume continues (`versionResume.inProgressSourceIndex`) `· In progress`. The reason for two forms: a name is free text, sometimes the only thing that matters (an edition) and sometimes a whole release filename. Jellyfin returns the full filename when a version's file shares no naming pattern with the others (`silicon.valley.s04e06.720p.web.h264-tbs`, measured on 12.0), and `MediaSourceInfo` has no edition field to read instead (12.0 OpenAPI spec).

**Ruled out:** name only, as `jellyfin-web`, `jellyfin-androidtv`, `Swiftfin` and `Kodi` show it (relies on names describing quality); always appending the full stream summary (`1080p AV1` six times on a bitrate ladder); the full label everywhere (release filenames in the player); the short label everywhere (an edition that also differs in quality loses its name even where it is chosen); reading quality or an edition out of a name (user-controlled, and `2160p` never matches `4K`). **The cost accepted** is that two editions that also differ in quality are named by quality alone once picked (`4K HEVC`, not `Director's Cut`), and that only one in-progress version is marked, the one Resume continues. **Re-evaluate** if the server adds an edition field, or returns every version's position in one response.

## decision-id: version-gated-query-parameters

**date**: 2026-09-17
**status**: accepted
**related-files**: `source/api/items.bs`, `docs/dev/jellyfin-endpoint-availability.yml`, `scripts/lint/endpoint-availability-check.cjs`, `scripts/jellyfin-matrix.js`

A query parameter whose effect differs by Jellyfin version is sent only to the versions whose behavior was checked. The check has two parts: read the controller at each release tag, and send a live request whose results differ depending on whether the server acted on it (`npm run jellyfin:matrix`). A guard function that takes the server version decides whether to send it, and the parameter is registered under `parameters:` in the endpoint-availability ledger. The first case is Next Up's `DisableFirstEpisode`. It is honored on 10.7–10.10, where it also drops `NextUpDateCutoff` on 10.8–10.10. 10.11 ignores it, and 12.0 removes it. `buildHomeNextUpParams()` sends `true` only where that costs nothing: 10.7, and 10.8–10.10 with Max Days off. The first episodes still arrive on 10.8–10.10 with Max Days on, and from 10.11 for any series with an episode started but none finished; Home's row drops them on every version (`next-up-started-series-filter`).

Ruled out: **sending it everywhere because newer servers ignore it**. An ignored parameter is still type-checked (a bad value returns HTTP 400 through 10.11), and nothing guarantees a later release will keep ignoring it. **Gating it through `api-usage-manifest.json`**: the manifest has no per-endpoint parameter binding and scans only `source/api/`, while request params are also built in `components/`. **Matching only quoted string literals in the lint**: BrightScript AA keys are case-insensitive and often unquoted (`{ Limit: 1 }`), so the lint matches the name case-insensitively in code with comments stripped. **Constraint:** the lint is per FILE. A file that calls the guard anywhere can still send the parameter unguarded elsewhere in that file.

## decision-id: doc-citations-cite-symbols

**date**: 2026-09-17
**status**: accepted
**related-files**: `.claude/rules/derive-dont-duplicate.md`, `scripts/voice-check/voice-check.sh`, `.voice-baseline.tsv`

Tracked prose cites a **symbol**, never a line number, and does not store a quantity the repo can derive; a number that genuinely is the point is framed as a dated measurement instead. A line number rots on any edit above it rather than only on edits to the thing described, so it decays faster than review or the contextual freshness gates ([ADR 0033](adr/0033-contextual-doc-freshness.md)) can catch — a reader re-reading the prose cannot see that a number drifted underneath it. Of a 14-reference sample taken 2026-09-17, three were already wrong: two past end-of-file, and one citing the `quickPlayNode` self-observer at a line that reads `m.trailerCheckSeq = 0`, in a doc reviewed that same day. Citing the symbol is strictly better rather than merely more durable, because a human or an agent can search the codebase for a symbol and cannot search it for a line number.

Enforced as a **per-file** ratchet (`doc-citation-ratchet.js`, since cut to code comments as [`comment-voice-ratchet.js`](../scripts/lint/comment-voice-ratchet.js); Markdown citations moved to `voice-check.sh`) over the 55 grandfathered references, drained under issue #959. Ruled out: **one global total**, like `.promise-ratchet-baseline` — the population spans 13 files, so a single integer lets an unrelated cleanup fund a fresh citation elsewhere while the gate stays green, which is the slack-refill failure that ratchet's own advisory warns about. **A hard zero-tolerance gate**, which could not land without one mechanical PR rewriting 13 docs at once. **Convention with no gate**, which is what already failed — 55 accumulated under it. Deliberately NOT gated: whether a quantity is a live claim or a dated measurement, since telling them apart needs reading, so clauses 2 and 3 stay convention. Exempt by construction: fenced code blocks (a quoted transcript would be falsified by a rewrite), gitignored ephemeral prose, and append-only `AUDIT-LOG.md` records.

## decision-id: version-resume-near-level

**date**: 2026-09-17
**status**: accepted
**partially-supersedes**: per-version-resume-selection (which version wins when several are in progress)
**partially-superseded-by**: version-resume-primary-order (how "most recently played" is read)
**related-files**: `source/utils/versionResume.bs`, `source/utils/streamSelection.bs`, `components/ItemDetails.bs`, `components/ItemGrid/LoadVideoContentTask.bs`, `source/utils/quickplay.bs`, `source/utils/nodeHelpers.bs`

With several versions of one item in progress, `per-version-resume-selection` gave it to the most recently played. That is now the rule only while the versions are CLEARLY apart: within `versionResume.NEAR_LEVEL_MARGIN_TICKS` (30 s) of the most recent one they count as being at the same place, and the best version for the device among them wins instead. A version is still only ever resumed at its OWN position. Using only which version played last made the app disagree with itself: with the local pair at 1080p 318 s and 720p 319 s on a 12.0 server, the details screen resumed 720p while quick play, a cast and the Continue Watching bar all used 1080p — a one-second difference deciding which file plays. **The margin IS the worst-case misplacement a viewer can feel**, because the chosen version resumes at its own position; 30 s absorbs the constant offset between two releases of one cut (4 s on that pair), the 10 s progress-report cadence when a session ends without a stop report, and the latency of a carry, while staying under what reads as a jump.

The second half is that ONE function now answers the question for every entry point — `versionResume.chooseResumeSource()`, used by the details screen, quick play, casts and queued items — because the split between them is what got the rule pulled from #953. `quickplay.video` runs on the render thread and cannot read a position, so on a per-version server it stands down by CLEARING `mediaSourceId`: the transformer already sets it to `MediaSources[0].Id`, which would otherwise reach the loader looking like an explicit pick. `LoadVideoContentTask` then chooses with the positions in hand over `apiPipeline`, so N versions cost about one round trip, and nothing is read at all unless something is already in progress. **Most recently played is read from the server's source ORDER, never a timestamp:** 12.0 copies the newest version's `LastPlayedDate` onto the item's own user data (`VersionResumeData.ApplyTo`), so the local pair reports identical dates to the 100 ns digit and the item's real play time is unreadable.

Ruled out: **a percentage margin** — 1% is 108 s on a three-hour film and 13 s on a 22-minute episode, and misplacement is felt in seconds, not proportion. **Pairwise near-level comparison** — each version is compared to the leader, which is the reference the most-recently-played rule would have picked; chaining would let a version 60 s away tie through an intermediate. **Scoring the whole source list for the tie** — `findBestVideoSourceAmongIds()` scores only the tied versions, or a 4K version nobody has started would win a tie between two the viewer is partway through. **Deciding the display side here** — posters and Continue Watching still bind the item's own `UserData`, so a bar can belong to a version other than the one Play would start; a per-tile read is one request per tile, so that half is a `docs/progress.md` followup with measurement owed. **Constraint:** 30 s is a judgment, not a measurement — re-evaluate if viewers report resuming noticeably off, or if the server ever declares which versions share a cut.

## decision-id: version-switch-position-mapping

**date**: 2026-09-17
**status**: accepted
**related-files**: `source/utils/versionResume.bs`, `components/video/VideoPlayerView.bs`

Switching version DURING playback maps the position into the new version's own timeline (`versionResume.switchTicksFor()`): the exact time when the new version reaches it, otherwise the same percentage. Before this, `onVideoSourceChange` seeded the raw position unconditionally, so switching from a 1843 s version at 1803 s into a 1796 s one asked the player to start past the end of the stream. Time-first is the accurate mapping because two releases of one cut are offset by a CONSTANT rather than stretched: the local pair runs 47 s apart yet matches at 1080p = 720p + 4 s at start, middle and end (thumbnail cross-correlation, error ~1 vs ~22 for ±1 s), so the extra footage sits at the edges. Percentage would be 19 s out at 15:00 and 35 s at 25:00; it only wins once the exact time does not exist in the new file, where it lands near the end instead of past it. Verified on 12.0: 603 s → 605 s into the shorter file, and 1803 s → 1758 s where the time does not exist.

Deliberately **not** guarded by `versionResume.wouldMarkPlayed()`, unlike the details-screen carry in `per-version-resume-selection`. Past the server's resume ceiling but still inside the new file, the viewer continues at the exact time and the item counts as watched — what finishing it would have done anyway. The asymmetry is that refusing costs nothing on the details screen, which can simply offer Play instead of Resume, while the player has no such out: its only alternative is dropping the viewer to the start of a file they were 97% through. Ruled out: **always-percentage**, **starting from 0**, **refusing the switch**, and **a [Start from beginning]/[Cancel] dialog** — all four interrupt a deliberate action to solve a 4 s discrepancy. Not done for want of evidence: scaling by the frame-rate ratio for sped-up 25 fps releases, the one case where percentage is exact and which `RealFrameRate` would make detectable. ⚠️ **Tick arithmetic here must stay integer** — `abs()` and `getEffectiveDuration()` return floats, and a 24-bit mantissa cannot hold a ~`1e10` tick count: a 300000001-tick delta rounded to the 30 s margin and tied a version past it, caught only by a boundary spec.

## decision-id: version-resume-primary-order

**date**: 2026-09-19
**status**: accepted
**partially-supersedes**: version-resume-near-level (how "most recently played" is read)
**related-files**: `source/utils/versionResume.bs`, `components/ItemGrid/LoadVideoContentTask.bs`, `components/ItemDetails.bs`, `source/utils/nodeHelpers.bs`, `components/manager/QueueManager.bs`, `components/video/VideoPlayerView.bs`

`version-resume-near-level` read the first in-progress version in an item's source order as the most recently played. That holds only for a PRIMARY: `MediaSourceManager.SetAlternateVersionResumeStates` (read at `v12.0`, unchanged at `v12.1`) moves the most recent in-progress version to the front of a primary's sources, and "a directly queried alternate version keeps its own source first" — and the DTO has no primary pointer (`PrimaryVersionId` is server-side only). It matters because on 12.0 Continue Watching lists the version played last, so an alternate's id is what gets queued; measured 2026-09-19 on 12.0.0 with the primary played last, the alternate still listed itself first, and quick play resumed the wrong file. So another version in front is trusted as before; the item's own source in front is ambiguous, and with two versions in progress `chooseResumeSource` asks (`needsMostRecent`), answered by `GET /UserItems/Resume?parentId=` — the server's own `VersionPlaybackSelector` — lean and parent-scoped (850 bytes for a season, measured 2026-09-19). A reply that cannot say falls back to the order and is not re-asked. Ruled out: **reading `LastPlayedDate`** (`VersionResumeData.ApplyTo` copies the newest onto the primary, so dates tie), **probing which source a library listing returns** (undocumented, a request per source), and **an unfiltered resume query** (all of Continue Watching). **Constraint:** if a future DTO exposes `PrimaryVersionId`, trust the order for primaries and drop the query for them.

Two shell rules land with it, because the device run that found the order flaw found them too. **A start position declares its intent**: `startingPointIsExact`, written only through `nodeHelpers.setResumeStart` / `setExactStart` (or `setCurrentStartingPoint`'s `isExact`), and the loader replaces only a *resume* start with the chosen version's own position — a chapter, the details screen's Play/Resume and a position saved before a reload are exact. Ruled out: "no `startingPoint` means resume" (three more call sites would need `isPerVersionServer`), and an enum for a binary. **A reload names its version**: `VideoPlayerView.keepLoadedVersionOnReload` passes the loaded version as an input of each reload run, rather than leaving it on the reused task node ([ADR 0037](adr/0037-task-run-replacement.md)); without it a subtitle change re-chose from the server's lagging positions and moved the viewer to another file and place.

## decision-id: version-display-progress

**date**: 2026-09-19
**status**: accepted
**partially-superseded-by**: version-display-two-requests (where the sibling ids come from)
**related-files**: `source/utils/versionResume.bs`, `components/ItemGrid/LoadItemsTask2.bs`, `components/extras/LoadExtrasRowsTask.bs`, `components/home/LoadItemsTask.bs`, `source/api/items.bs`

A tile shows the progress of the version played LAST, read from `GET /UserItems/Resume` and matched back to the tile through the item's sibling version ids. (Those ids came from `Fields=MediaSources` on the resume row itself until `version-display-two-requests` moved them to a separate by-id lookup; everything else here still stands.) `version-resume-near-level` answered which version PLAYS and explicitly left the display side as a followup with measurement owed; this answers it. From 12.0 a list response carries the item's own file's position, not the one that would play, so measured on 12.0.0 against a 360 s two-version episode: with only the alternate in progress at 120 s the row reports 0% and the tile shows NO bar; with the item's own version at 60 s and the alternate at 240 s and played last, the row reports 16.7% while Play resumes at 67%. Servers before 12.0 store one position per item whichever file played — verified on 10.7.7, 10.9.11 and 10.11.11 — so none of this runs there.

The matching goes through the resume row's own `MediaSources` because the DTO exposes no primary pointer (`version-resume-primary-order`); name-and-year is not an identity. `MediaSourceCount` gates the work so no extra request is made for a page with nothing grouped, and the server emits it only for items that have several versions (+85 bytes across a 100-item page, measured 2026-09-19). **Display and playback diverge in one bounded case, deliberately:** playback prefers the device-best version within `NEAR_LEVEL_MARGIN_TICKS` (30 s) while display always takes the one played last, so where they differ the versions are at most 30 s apart — under half a percent of a feature, about 8% of a six-minute episode. Agreeing exactly would need `MediaSources` on the grid page itself, measured at +87 ms and +326 KB per 100 items, which is the cost this shape exists to avoid. Ruled out: **a per-tile `/UserItems/{id}/UserData` read** (836–951 ms sequential for 100 tiles, and it still needs the alternate ids first); **preferring the item's own version when near-level**, which against the two real states (0 vs 120 s, 60 vs 240 s) fixes neither, both being far outside any defensible margin. **Constraint:** if a future DTO exposes `PrimaryVersionId`, the sibling-id matching can go.

## decision-id: version-display-two-requests

**date**: 2026-09-20
**status**: accepted
**partially-supersedes**: version-display-progress (where the sibling ids come from)
**related-files**: `source/utils/versionDisplay.bs`, `source/utils/mediaSources.bs`, `source/utils/versionResume.bs`, `components/ItemGrid/LoadItemsTask2.bs`, `components/extras/LoadExtrasRowsTask.bs`, `components/home/LoadItemsTask.bs`

The tile correction reads a PLAIN `GET /UserItems/Resume` and gets each grouped tile's sibling ids from a second, gated `GET /Items?Ids=<the page's grouped tiles>&Fields=MediaSources` — not from `Fields=MediaSources` on the resume list itself. `version-display-progress` chose the one-request shape on the reasoning that the resume list "holds only what the user is part-way through, not the page"; that is true, it bounds nothing, and the measurement ran the other way. Per resume row against a local 12.0 server (2026-09-20): 1.1 KB plain against 7.3 KB with `MediaSources`, widening to 62 KB against 567 KB at 61 in-progress items. End to end at 61 in-progress items and 4 grouped tiles: 567 KB / 68 ms for one request against 84 KB / 42 ms for two — 6.8x fewer bytes AND faster despite the extra round trip, because payload dominates. The one-request cost scales with the viewer's BACKLOG, which nothing bounds; by-ids scales with the grouped items on the page, which `multiVersionIds()` has already counted.

The resume list is fetched FIRST so an empty one skips the second request: the ladder is 0 requests on a pre-12 server or a page with nothing grouped, 1 when grouped items exist but nothing is in progress, 2 otherwise. "Played last" is now an explicit `rank` over the list's `DatePlayed`-descending order — hard-coded in `ItemsController.GetResumeItems`, and the endpoint takes no `sortBy`, so a client cannot pin it. **Scoping is per-caller by design**, not by accident: the grid scopes the resume list to its container (verified 2026-09-20 that a resume query scoped to a `BoxSet` returns its members), while extras rows stay unscoped because More Like This and person-videos rows legitimately cross libraries. Ruled out: **capping the resume list with `Limit`**, which bounds the cost by silently dropping the correction in the tail — the exact defect this feature exists to fix.

## decision-id: original-language-client-side-parity

**date**: 2026-09-21
**status**: accepted
**related-files**: `source/utils/streamSelection.bs`, `source/api/items.bs`, `source/utils/quickplay.bs`

For the Jellyfin 12.0 web client's "Original language" audio preference, JellyRock keeps choosing the track itself and follows the server's rules for that mode: an episode with no `OriginalLanguage` of its own takes its series' (`Episode.GetInheritedOriginalLanguage`), and with "Play default track" off a stream flagged `IsOriginal` wins; with it on, the flag is ignored, as on the server. Ruled out: **taking `MediaSource.DefaultAudioStreamIndex`**, which the per-user item fetch already carries and which would need no series request. The server computes it from ITS `PlayDefaultAudioTrack`, ignoring JellyRock's own override (`resolvePlayDefaultAudioTrack()`); it skips JellyRock's hardware ranking (channel count, direct-play codec) and commentary demotion (#500); and it applies `RememberAudioSelections`, which JellyRock parses but uses nowhere else — so this one preference would behave differently from every other.

The cost accepted is one series `GET` per episode that lacks its own `OriginalLanguage`, made only for viewers who chose "Original language" (`needsSeriesOriginalLanguage()`): 53–90 ms per fetch, measured 2026-09-21 on a Stick 4K against the local 12.0 server (4 samples). It is needed because `DtoService` sends the item's own value, not the inherited one, at 12.0 and 12.1, and on the 12.0 test server 354 of 1767 episodes carried none. Re-evaluate if the server starts sending the inherited value in the DTO, which would remove the fetch.

## decision-id: live-hls-upstream-direct-play

**date**: 2026-09-21
**status**: superseded
**superseded-by**: `manifest-upstream-direct-play`
**related-files**: `source/utils/liveTv.bs`, `source/enums/UpstreamHlsBlocker.bs`, `components/ItemGrid/LoadVideoContentTask.bs`, `source/constants/timeouts.bs`

When Jellyfin 12.x declines direct play for a live `m3u` HLS channel (jellyfin/jellyfin#17768) but still returns the channel's absolute upstream `Path`, JellyRock plays that URL itself, as it did on 10.11 (`getUpstreamHlsBlocker()`). The server's replacement, remuxing on the server, drops audio carried as a separate HLS rendition and starts ~31 s slower, and the relay bug #17768 fixed never affected JellyRock, which already played the absolute URL. Ruled out: reporting upstream instead (not viable for this project); a player stall watchdog (a Roku handed an unreachable URL buffers indefinitely with no error, so a watchdog could only guess at a timeout); trusting the server's `IsRemote` as a reachability test (it says where the server sees the host, not whether the TV can reach it).

The server's "no" does not say which rule declined, so the override keeps the server's stream wherever a rule older than 12.0 applies: the retry that forces a transcode, the tuner's "Auto-loop live streams" (`RequiresLooping`), the user's "Force transcoding of remote media sources" on a remote source (`IsRemote`), and the internet streaming bitrate limit (`ContainerBitrateExceedsLimit`). Other transcode reasons are ignored: for a manifest, 12.x skips its direct-play check, and its codec reasons say only whether its own transcode can copy the stream. Accepted, invisible to the client: the tuner's "Simultaneous stream limit". The server counts it when the live stream opens, and a retry of the same channel joins that stream instead of taking a second slot.

The override is gated by a device preflight (`upstreamPlaylistAnswers()`): direct play only on HTTP 200 with an `#EXTM3U` body within `timeouts.LIVE_UPSTREAM_PREFLIGHT_MS`, `gzip` decoded because the player decodes it too. Anything else stays on the server's stream. Cost accepted: one playlist GET before each live start (57–129 ms measured on a Roku Ultra, 2026-09-21), up to 3 s added when the upstream is unreachable. Known limit, accepted: a playlist that answers while its segments do not. Re-evaluate if the server restores direct play for these channels or says why it declined.

## decision-id: extras-rows-discovery-last

**date**: 2026-09-21
**status**: accepted
**related-files**: source/extras/extrasRows.bs

Item details put the rows about the item itself first and the rows that lead away from it last, in the same order on every type that has them: Collections, then More Like This (`extrasRows.appendDiscovery`). The Movie plan moved Special Features up to satisfy it: Chapters, Additional Parts, Cast & Crew, Special Features, Collections, More Like This. That is jellyfin-web 12.1's relative order for those four rows. Considered and ruled out (user pick, #926): inserting Collections above More Like This with nothing moved, which left Special Features below both discovery rows, and a larger reorder putting Cast & Crew first.

The Collections row (Jellyfin 12.0+, `extrasRows.supportsItemCollections`) is planned on every item type except Person, and stays off screen when the answer is empty. The server accepts any item into a collection (`CollectionManager.AddToCollectionAsync` checks only that the collection and items exist; an Audio track added on a local 12.0.0, 2026-09-22, came back from `GET /Items/{id}/Collections`), and jellyfin-web asks for every item. Ruled out: gating on web's add menu (`supportsAddingToCollection`), which hid membership that exists. Person is excluded because `ExtrasRowList.finishRunIfResolved` reads any row on screen as `personHasMedia`, which shows Shuffle. The row is keyed on the item itself, even for an episode: the server lists only direct links, as web does. Cost, measured 2026-09-22 on a local 12.0.0 (median of 10, 5 movies): 7.7–9.1 ms against 25.9–40.1 ms for `/Similar`, and every plan with the row also has that slower row, so it never delays the commit. Re-evaluate if the server returns inherited membership, or if Person rows stop driving `personHasMedia`.

## decision-id: tv-guide-windowed-programs

**date**: 2026-09-21
**status**: accepted
**related-files**: `components/liveTv/schedule.bs`, `source/utils/guidePrograms.bs`, `components/liveTv/LoadSheduleTask.bs`

The TV guide loads every channel row but programs only near the focus, on both axes: 25-channel blocks around the focused row (`guidePrograms.wantedBlocks`), each holding only a time window around the grid's left edge — 6 h before to 30 h after, fetched again once it covers less than 3 h before or 12 h after, trimmed 12 h outside it (`guidePrograms.timeWindow`, `guidePrograms.trims`). Blocks are fetched one at a time on a new `LoadScheduleTask` node, each landing re-deciding from the focus and the left edge as they are then; at most `guidePrograms.CAP` blocks hold programs and the farthest are dropped; a fetch whose block has left the window is abandoned. Ruled out: **every channel's programs up front** — measured 2026-09-21 on a Streaming Stick 4K, 393 channels × 24 h took channel memory from 37 to ~160 MB, so a 2,000-channel lineup would not fit a 512 MB device (300 MB channel limit); **explicit channel pages with previous / next buttons**, as `jellyfin-web` (500) and `jellyfin-androidtv` (75) do — bounded, but it needs page UI the `TimeGrid` does not have and is a worse remote experience; **the row-by-row model of `SGDEX`'s `TimeGridView` as it ships** — no eviction, no canceling of stale loads, and "Loading…" standing in for "no data"; and **blocks holding every program up to a horizon that only grows**, this design's first version — measured 2026-09-21 on a 512 MB Roku Stick against 500 channels with Jellyfin's default 7 days of guide: 55 MB at open, 153 MB with the left edge at day 6, then `EXIT_OUT_OF_MEMORY` (300 MB limit) as the fourth block loaded while scrolling down, 2 of 2 runs. A program node, a full `JellyfinBaseItem`, costs ~10 KB.

Measured with the design, 2026-09-21: 2,000 channels on the 512 MB Stick at 72 MB cold and 124–152 MB at the cap (24 h of programs per block). With the time window, the scenario that ran out of memory peaks at 136–167 MB, and swapping blocks at day 6 stays in a 143–170 MB band, reclaimed in batches rather than climbing; the OS reported `generalMemoryLevel` low twice in that band. Applying a block costs 6–59 ms of render thread on a Stick 4K and 16–75 ms on the 512 MB Stick, except the block holding the rows on screen: 99–255 ms and 111–348 ms, nearly all of it `TimeGrid` taking the programs into visible rows (the details pane is 6–15 ms of it). Dropping a block costs 45–137 ms and 108–256 ms; a cut, 33–83 ms and 50–235 ms. Re-evaluate `CAP`, `BLOCK_SIZE`, the window and the single fetch in flight if any of these hurts; the channel list itself still grows with the lineup (~15 KB per row), and the ~10 KB program node is the next lever.

## decision-id: tv-guide-load-retry

**date**: 2026-09-22
**status**: accepted
**related-files**: `components/liveTv/schedule.bs`, `source/utils/guidePrograms.bs`, `source/utils/backoff.bs`, `components/liveTv/LoadChannelsTask.bs`

A TV guide load that fails retries on its own after a backoff delay (`backoff.afterFailure`: 1 s, doubling to a 30 s cap), per program block and per channel page, and says so: rows without programs read "Schedule unavailable" while a block near the focus waits to retry — that wins over "Loading…", since the wait can be 30 s — and a failed first page puts the same text over the whole grid and stops the spinner, which holds the remote. Moving the focus does not cut a delay short (a held key would otherwise hammer a failing server), a block the focus leaves forgets its failures, and retries wait while the guide is off screen. Ruled out: **retrying only when the user moves the focus**, the previous behavior — hard to discover, and it paused every block, not just the one that failed; **a toast per failure** — noise for a state the rows already show; and **per-row placeholder cells** — `TimeGrid` has no per-row status text, and a placeholder node per row would need guarding in every program handler.

Re-evaluate the 30 s cap if servers take longer than that to come back, and whether some failures (a `4xx`) should stop retrying rather than back off.

## decision-id: latest-rows-new-node-per-run

**date**: 2026-09-22
**status**: accepted
**supersedes**: latest-rows-no-mid-run-restart
**partially-superseded-by**: home-section-loads-new-node-per-run (its out-of-scope clause: `HomeRows`' five section loads keeping one node each)
**related-files**: `components/home/HomeRows.bs`, `source/home/latestRows.bs`, `source/utils/tasks.bs`

Each Home latest-rows run gets a NEW `LoadLatestRowsTask` node (`startLatestMediaLoads` via `replaceTask()`), and `onLatestRowsReady` drops any wake that fails `isCurrentTaskEvent()` — [ADR 0037](adr/0037-task-run-replacement.md) applied here. What `HomeRows` reads off the node (the delivered result children and the drain cursor over them) belongs to one run, so it is released with the node; unlike `BaseGridView` and `schedule`, there is no cross-run query state to move onto the component. The refresh still SKIPS while a run is in flight, and `latestRows.runIsStalled` still reclaims a run silent past `PIPELINE_RUN_MS + API_WAIT_MS` since its last row (`pipeline-budget-charges-wait-only`). The skip's reason has changed: a new node always starts, so it no longer guards against a dropped relaunch. It stays because a restart would discard a run already fetching fresh data, delaying first paint and spending pool slots twice.

This reverses the predecessor's "ruled out: a fresh Task node per run". Both of its reasons are gone: the persistent-node convention was replaced app-wide by ADR 0037 after a same-node STOP-then-relaunch was measured losing up to 10 of 10 runs, and "an allocation per refresh" is one node per return to Home, far rarer than the node per keystroke ADR 0037 accepts in `SearchResults` (the allocation itself is not measured). Its "a running task is never STOPped" never held: the stall reclaim STOPped a node that could still read `run` and relaunched that same node, the one path its guard did not cover. Forced wedge, Stick 4K, 2026-09-22 (run 1 sleeps 60 s after its first row, reclaim at ~45 s): `main` 6/6 relaunches honored, new node 6/6, wedged run never resumed — migrated without a reproduction, as `SearchResults` was. Its warning about non-cloneable objects in `LoadLatestRowsTask.init()` no longer applies: each node launches once. Out of scope: `HomeRows`' five other Task nodes keep one node each; they relaunch only after delivering, from a later callback, which [threading.md](architecture/threading.md#measured-findings) measured as reliable.

## decision-id: accept-language-not-sent

**date**: 2026-09-22
**status**: accepted
**related-files**: `source/utils/mediaDisplayTitle.bs`, `source/utils/remoteSubtitles.bs`

JellyRock does not send `Accept-Language`, although Jellyfin 12.0 localizes per request (jellyfin/jellyfin#16488). Measured 2026-09-22 against a local 12.0.0 (`fr`, `de`, `ja` against no header, 22 endpoints JellyRock calls plus `PlaybackInfo`): the server honors it (`Content-Language` is echoed), but the only content that changes is the flag words inside audio and subtitle `DisplayTitle` and the `Localized*` stream fields (`Default` became `Par défaut`). Language names stay English; season and chapter names are written in the server's language at scan time; views, genres, Next Up, Resume, Latest, Search and Live TV come back byte-identical. The server source agrees: every other request-culture string is a scheduled-task name, an admin surface.

JellyRock renders none of it. `mediaDisplayTitle.bs` builds every track label from its own translation keys, and the one `DisplayTitle` read (`remoteSubtitles.subtitleStreamKey()`) is an identity key the header would make language-dependent. Ruled out: sending it anyway as future-proofing, which means a header on every request plus a `ui-culture` query parameter on the `ws://` connection (the server captures its culture at upgrade), for no change on screen. Re-evaluate if a `/server-upgrade` triage finds a release that localizes a string JellyRock displays.

## decision-id: details-text-fits-logo-size

**date**: 2026-09-22
**status**: accepted
**related-files**: `components/ItemDetails.bs`, `source/utils/logoLayout.bs`, `source/utils/infoRowFit.bs`, `source/api/ApiClient.bs`

`ItemDetails` fits each line of its text to the logo's real box, and learns that box before the image arrives by asking for the image's original size (`GetItemImageInfos`, on the 10.7.0 floor) — one extra request per details open. The title, info rows and description are held at opacity 0 until the box is known, capped at 0.5 s, then shown already fitted; past the cap they show fitted to the widest possible logo and are not refitted. Measured 2026-09-22 against a LAN Jellyfin 12.1: a first request for a resized logo took 0.26 s median and 3 s worst (12 logos), the size request 28–56 ms; the served size is the original scaled to fit and rounded to nearest (15 of 15 matched).

Ruled out: waiting on the image itself (blank text for seconds on a first open); one widest-logo bound for every line (wastes the room a short or narrow logo leaves); refitting after the logo lands (a visible jump); a spinner for the hold (sub-second waits, so it would only flash). Re-evaluate if the size request proves costly, if servers commonly report a size of 0 (the text then waits on the image, up to the cap), or if the cap is hit often on remote servers.

## decision-id: relaunch-gate-no-stop-shapes

**date**: 2026-09-22
**status**: accepted
**related-files**: `scripts/bsc-plugins/no-same-node-relaunch.cjs`, `tests/scripts/unit/bsc-plugins/no-same-node-relaunch.test.js`, `tests/source/unit/GridView/MoviePresenter.spec.bs`, `docs/architecture/build-and-tooling.md`

`no-same-node-relaunch` also flags two shapes with no STOP in them. The first is a `launchTask(m.x)` in a function that has not assigned `m.x` a new node first (directly, or through a same-file helper, one hop). Launching a still-running node is ignored every time: 40 of 40 trials on a Stick 4K and a 512 MB Stick ([threading.md](architecture/threading.md#measured-findings)). `MoviePresenter.loadLogo` hit this, and so did the TV guide's own-handler paging (#991). The second is a same-file handler of a `replaceTask()` node whose first statement, logging aside, is not the `isCurrentTaskEvent()` guard; until now only review enforced that part of [ADR 0037](adr/0037-task-run-replacement.md). **Ruled out: recognizing safe guard shapes structurally** (`state <> "stop"` checks, `HomeRows`' `isLoading*` flags). Detecting them would be heuristic, and one of those guards is cleared inside the node's own delivery handler, where it still reads `run`. So a site audited as safe carries a line suppression that states the reason (`TrickplayCarousel.startTileLoader`), and a site not yet audited goes in `PENDING_MIGRATIONS`, as [`same-node-relaunch-gate`](#decision-id-same-node-relaunch-gate) requires. That note's no-inline-marker rule covers sites awaiting migration, not ones audited safe. An entry covers every finding at the first launch it names, and a second launch of the same path is still flagged. **Also ruled out: a unit test per site** instead of the gate. A test protects one site; the gate covers every present and future one.

**The constraint worth re-evaluating is reach.** Only `m.`-rooted paths are checked (a local alias of a long-lived node is missed), helpers are followed one hop by bare name, and a handler in another file is not followed. `MoviePresenter`'s logo handler is reached through `BaseGridView.onPresenterLogoLoaded`, so `MoviePresenter.spec.bs` pins that one instead.

## decision-id: details-credits-follow-people

**date**: 2026-09-22
**status**: accepted
**related-files**: `components/ItemDetails.bs`, `source/utils/people.bs`

The `ItemDetails` credits row shows "Created by …", then "Directed by …" (the order `jellyfin-web` uses), for ANY item type whose own `People` carry those credits, via one `displayPeopleCredits()` call after the type dispatch. Chosen by the user over a Series-only rule for creators, then applied to directors too: a type the server starts crediting later needs no change, and a type it doesn't credit shows nothing. Measured 2026-09-22: Creator credits exist on 12.0 / 12.1 Series only; 22 Seasons carry Director credits on 10.11 AND 12.0, so seasons now show "Directed by" on every server version. The row is fitted to the logo for every type by `fitInfoRow()`.

Ruled out: gating by type (the old "Directed by" on Movie, Episode and `MusicVideo` only), and showing a PARENT's credits — a Season or Episode listing its series' creators. **The cost argument holds for an Episode only**, and the first draft of this note got that wrong: an Episode screen does not fetch its series, so the fallback would cost a request per open, but a Season screen ALREADY has the series in memory (`m.loadSeasonSeriesTask` loads it as `metaDataDetails`, which requests `People`) and `populateInfoGroupSeason()` already falls back to it for the official rating, the ratings, the runtime and the studio. The Season case was declined on repetition rather than cost (user call 2026-09-22, after a review caught the wrong rationale): the creators belong to the show, the series screen already says who they are, and repeating the line on every season adds nothing. Re-evaluate if some type's `People` start carrying credits that read wrong on its details screen, or if the season fallback is ever wanted — it is a `populateInfoGroupSeason()` change with no new request.

## decision-id: credit-row-kinds-in-people

**date**: 2026-09-22
**status**: accepted
**related-files**: `source/utils/people.bs`, `components/ItemDetails.bs`

WHICH credits the details screen's credits row shows, and in WHAT order, is a table in `people.bs` (`creditRowKinds()`) beside the other `PersonKind` tables; `creditRowSpecs()` builds every line from it in ONE pass over `People` and returns render-ready specs, leaving `ItemDetails.displayPeopleCredits()` owning only the nodes — the same split as `castCardSpecs()` / `transformPersonCard()`. The single pass is not cosmetic: `people` is a node ARRAY field, so each read copies the whole array and a scan per kind cost a copy per kind; with `populateInfoGroup()` running twice per open (load, then `rebuildDetailsText()` when the logo box lands) that was 4 copies and 4 walks per details open, now 2 and 2. The table's ORDER is also the overflow policy — `fitInfoRow()` keeps the earlier credit and drops the later one, so a series with a long creator list loses "Directed by", which is intended: creators are the headline credit on the one type carrying both. The dedupe is per kind, so someone credited as both Creator and Director appears on both lines, and a `Name` that is blank or only whitespace is not a credit, so the row never renders a bare "Created by".

Ruled out: a per-kind `creditNames(people, kind)` helper called once per kind (deleted — a copy and a walk per kind, and a second home for `PersonKind` knowledge to drift from), and keeping the kind literals in `ItemDetails.bs`. Parity with `jellyfin-web` is explicitly NOT maintained or verified — show what the server gives us and pick the best-reading order ourselves. The constraint worth re-evaluating: `creditRowKinds()` names `PersonKind` values but sits OUTSIDE `npm run lint:language-coverage`, which parses `personKindTranslationKeys()` and `unlabeledPersonKinds()` by function name — so an upstream rename of `Creator` would silently empty the line, the failure that gate exists to prevent.

## decision-id: filter-option-delimiter-split

**date**: 2026-09-22
**status**: accepted
**related-files**: `source/utils/languageFilters.bs`, `source/GridView/gridQuery.bs`, `source/GridView/MoviePresenter.bs`

A library filter category's saved query is its checked options' values joined by the category's delimiter, and that same string is what the registry stores and what the request carries. Decoding it on restore is a plain split, which is correct only while an option's value never contains that delimiter. Every category was built to satisfy that — Genres and `OfficialRatings` use `|` because their values are free text, Years uses `,` because a year is digits — but the rule was never written down, and the 12.0 language filters broke it: one option's value is several ISO codes joined by `,` (`fra,fre`, because the server matches the literal tag and will not fold 639-2/T and /B together) under a category the server forces to use `,` between values as well. The saved form and the sent form are therefore no longer the same string: `PANEL_DELIMITER` (`|`) separates options in the panel and the registry, `CODE_DELIMITER` (`,`) separates codes inside one value, and `languageFilters.toWire()` flattens one into the other in `gridQuery.build()` — the single place a saved `filterOptions` becomes a request, since `LoadItemsTask2` appends whatever keys it is handed.

Ruled out: matching set-wise on restore (splitting the option's own value too and testing for intersection), which keeps one string for both roles but repeals the rule the other three categories still rely on and leaves the saved query readable only by consulting the current option list; and making option values atomic base codes expanded to their alias spellings at request time, which is the strongest invariant but needs an inverse of `mediaLanguageAliases()` and sends codes `/Items/Filters2` never advertised. Splitting the delimiters restores the rule the codebase already followed rather than replacing it with a subtler one, and the conversion stays at one seam. The constraint worth re-evaluating: the rule is now enforced by a round-trip unit test over the shapes we construct, not by anything that can see a value the server invents — a future category whose values can contain `|` would break the same way, silently, with the filter applying while no box is ticked.

## decision-id: caption-fetch-render-split

**date**: 2026-09-22
**status**: accepted
**related-files**: `components/video/LoadCaptionTask.bs`, `components/video/CaptionRenderer.bs`, `components/video/VideoPlayerView.bs`

Custom subtitles were one `captionTask` holding both halves of the job: a Task `functionName` that fetched and parsed the VTT, and — on the render thread — a 100 ms timer, the font and style lookups, the parsed cue list and the label building, all sharing one unsynchronized `m`. That sharing is what produced the `&hf3` crash on `m.tags.replaceAll()`, and the raw `roUrlTransfer` + `WaitMessage` dialect ([ADR 0014](adr/0014-non-pool-http-stays-task-blocking.md) reason 2) exists to dodge it. It is now split: `LoadCaptionTask` fetches and nothing else, and `CaptionRenderer` — a `Group`, so it has no `functionName` and exactly one thread writing `m` — owns the timer, the `currentPos` / `playerState` playback bridge, and the fetch node itself. The race is now impossible by construction rather than avoided by picking the right HTTP client, which is the half of ADR 0014's reason 2 that no longer applies to captions; its conclusion is untouched and still rests on reasons 1 and 3.

**The renderer owning the fetch node is the load-bearing choice.** `VideoPlayerView` writes a `url` and launches nothing, so its two `no-same-node-relaunch` `PENDING_MIGRATIONS` entries were DELETED rather than migrated — the gate holds because there is no launch site left to get wrong, not because a correct one was written. It also collapses the delivery to one hop, and makes `url = ""` a real clear verb, replacing a hand-written `captionData = { entries: [] }` poke and a comment saying the obvious spelling was a no-op. Two facts here were measured, not reasoned: `callFunc("onDestroy")` on the old `captionTask` never dispatched at all — 0 of 8 calls against 8 of 8 once `<function name="onDestroy" />` was declared — so the 100 ms timer and the data observer survived every player exit, and the six specs covering that teardown passed vacuously for a simpler reason than first recorded here: with no `<function>` declared at all, NEITHER `callFunc("onDestroy")` NOR `callFunc("updateCaption")` dispatched, so every assertion held against an untouched node whatever the lifecycle scoping. The shared `setup()` node is a real but SEPARATE hazard, reachable only once the declaration exists — which is why the rebuilt spec builds per test in `beforeEach`. Separately, `CreateObject("roFileSystem")` returns `Invalid` in a `Group`'s `init()` while the identical code was fine in the `Task` it came from ([threading.md](architecture/threading.md#measured-findings)), so the renderer cannot probe for the downloaded font itself: `LoadCaptionTask` answers instead, publishing `fontAvailable` before it publishes `captionData`, and `applyFont()` reads it on delivery. Reading the SETTINGS that trigger the download (`playbackSubsCustom` / `uiFontFallback`) was tried first and reverted — the setting being on is what STARTS the download, not proof it finished, and a server with `EnableFallbackFont = False` (whose `GET /FallbackFont/Fonts` returns `[]`) leaves the setting on with no file on disk, which is exactly when non-Latin subtitles need the fallback most.

Ruled out: **`VideoPlayerView` owning the fetch node** (the conventional `SearchResults` migration — but the player is not the consumer here, and it would add a second hop plus task lifecycle to a file already carrying four other pending entries); **keeping `extends="Task"`** (zero rename churn, but the name teaches the wrong model and leaves the shared-`m` hazard reachable); **the renderer drawing its own labels** instead of publishing `currentCaption` for `captionGroup` (cleaner end state, but it moves layout and visibility on a playback-critical path for no measured gain). **Constraints worth re-evaluating:** the fetcher's URL regex accepts only `.vtt` although the device profile advertises `srt` / `ttml` / `sub` as External delivery, so a delivery URL that is not `.vtt` renders nothing — inherited verbatim, not introduced here; and writing the same `url` twice is now idempotent where the old code force-relaunched, which is correct only while `url` is non-empty exactly when custom subs are active for that track.

## decision-id: home-section-loads-new-node-per-run

**date**: 2026-09-23
**status**: accepted
**partially-supersedes**: latest-rows-new-node-per-run (its out-of-scope clause: `HomeRows`' five section loads keeping one node each)
**related-files**: `components/home/HomeRows.bs`, `components/home/LoadItemsTask.bs`, `source/utils/tasks.bs`

Home's five section loads (libraries, Continue Watching, Next Up, On Now, Active Recordings) each get a NEW `LoadItemsTask` per run through one `start*Load()` helper per section: `replaceTask`, handlers open with `isCurrentTaskEvent` and release the node on delivery, and the flag takes `launchTask()`'s result so a launch refused at the thread watermark leaves the section able to retry. The `isLoading*` skip-while-running stays, so a section never has two runs. The predecessor's "they relaunch only after delivering, from a later callback, measured as reliable" did not hold: the handler clears the flag while the node still reads `run`, a relaunch before the function returns is ignored, and the section then never refreshes again. Measured 2026-09-23 on a Stick 4K, with Continue Watching held 30 s after its write: `main` 6/6 stuck, this change 6/6 recovers.

Ruled out: launching in a fixed order with no launch inside the `m.sectionPlan` loop, so that `no-task-fanout` could see every launch. The fix never needed an order change, and on a 512 MB Stick with a reversed layout it read +5.3 % paint (p = 0.28) against −3.2 % (p = 0.44) for keeping the user's order, both inside that device's ~200 ms block-to-block drift. Constraints worth re-evaluating: release-on-delivery stops the Task at its next statement, so it relies on `content` being `LoadItemsTask.loadItems()`'s last write (stated there and on `releaseTask`); and each helper's own `isLoading*` guard is the one-run bound — `no-task-fanout` follows the section loops' helper calls one hop and requires that bound to be stated on the helper's launch line, so it is declared rather than checked.

## decision-id: task-fanout-follows-helpers

**date**: 2026-09-23
**status**: accepted
**related-files**: `scripts/bsc-plugins/no-task-fanout.cjs`, `scripts/lib/bsc-rule.cjs`, `tests/scripts/unit/bsc-plugins/no-task-fanout.test.js`, `components/home/HomeRows.bs`, `components/extras/ExtrasRowList.bs`

`no-task-fanout` follows a loop's bare calls to same-file functions one hop, judging the helper's body as though written in the loop, and reports on the call. A helper that keeps at most one run live however often it is called states that bound with a suppression on its **launch line**, which every caller inherits. Moving `HomeRows`' section launches into `start*Load()` helpers had taken them out of the gate's view, and the one-hop reach is the one `no-same-node-relaunch` already has. Measured 2026-09-23 on the branch tree: 7 new errors, exactly the call sites a parser scan predicted (`HomeRows` ×6, `ExtrasRowList.onProgramsExpired` → `startRun` ×1), and 0 once 5 launch lines stated their bound.

Ruled out: **a suppression at each call site** (7 markers instead of 5, each pointing at a guard in another function, so deleting the guard would not mean walking past the claim); **recognizing guards structurally** (already ruled out as heuristic by `relaunch-gate-no-stop-shapes`). Constraints worth re-evaluating: reach is one hop, one file, bare name, so a second hop, another file or a class method called as `m.helper()` is missed; and a stated bound is a claim, not a proof.

## decision-id: playback-report-fetch-per-run

**date**: 2026-09-23
**status**: accepted
**related-files**: `components/video/PlayerHostView.bs`, `scripts/bsc-plugins/observe-without-on-destroy.cjs`, `tests/scripts/unit/bsc-plugins/observe-without-on-destroy.test.js`, `scripts/bsc-plugins/no-same-node-relaunch.cjs`

`PlayerHostView`'s playback-report fetch gets a NEW `GetPlaybackInfoTask` per run (ADR 0037), and its two callers treat a run still in flight differently: the "i" press replaces it (a fresh answer), while the 5 s poll tick skips while the current node reads `state = "run"`. It checks state rather than whether a node exists, so a launch refused at the thread watermark does not block every later tick. Closing the report releases the node, which also fixes an older bug: a poll in flight at close delivered onto no dialog and opened the report again by itself. Measured 2026-09-23 on a Stick 4K, local Jellyfin 10.10.7 behind a latency toxic, polling forced in a probe build: close with a poll in flight at +3000 ms, `main` 8/8 reopened, this change 0/8; at +7000 ms with the report open 45 s, `main` 4 of 9 tick launches ignored and 4 deliveries, this change 4 ticks skipped, 0 ignored, 4 deliveries.

Ruled out: `replaceTask` on every tick, the standard migration. On a server slower than the poll (`HTTP_MS` is 10 s), each tick would abandon the request before it answered and the report would never update. Alongside it, `observe-without-on-destroy` now counts `releaseTask(X, "f")` as an unobserve of `X`/`f`, but not `replaceTask`, which releases only the previous node: a file that only replaces still leaves the last run observed when the screen is destroyed.

## decision-id: playback-report-newest-dialog-wins

**date**: 2026-09-23
**status**: accepted
**related-files**: `components/video/PlayerHostView.bs`

`PlayerHostView` treats the "i" press as a request to open a dialog that has to wait for the network, so it follows `presentOverlayDialog`'s newest-wins rule. The report has its own slot (`m.reportDialog`) apart from the pickers (`m.trackPickerDialog`). Opening a track picker releases a pending fetch, and an answer that finds another overlay open is dropped instead of replacing it. Measured 2026-09-23 on a Stick 4K with a probe build that delays the fetch 6 s, three runs per case: with another dialog open when the answer arrived, the report replaced it 3/3 before the fix and 0/3 after; with a picker opened and canceled first, the report opened by itself 3/3 before and 0/3 after.

Ruled out: keeping the shared slot and relying on `showTrackPicker` releasing the fetch. That works, but it depends on a rule across two functions that nothing enforces. Also ruled out: letting the report open after the picker closes, which is the same "opened by itself" problem as `playback-report-fetch-per-run`.

## decision-id: live-restart-progress-and-stall-rule

**date**: 2026-09-23
**status**: accepted
**related-files**: `source/utils/liveTv.bs`, `components/video/PlayerHostView.bs`, `components/video/VideoPlayerView.bs`

A Live TV mount counts as healthy (so an end resets the restart count, and a stall restarts the channel) after 30 s of **progress**, measured by the player from its 0.5 s `position` notifications: only forward steps of at most `LIVE_PROGRESS_MAX_STEP_MS` (2 s) past the furthest position count. Ruled out, both measured on a Stick 4K against 12.1 (2026-09-23): **time spent in `playing`**, because a playlist that stops growing is replayed before the player buffers, so a stale upstream looked healthy and restarted forever; and **the position at state changes**, because the first `playing` reports the live-edge seek sentinel (999999) in some runs and 0 in others, which made a healthy stall read `played=0` or counted the join offset as play. The 2 s cap is a tuned value with headroom for late notifications (steps measured 500-516 ms); each live mount logs its step sizes at teardown so it can be re-evaluated.

A **stall** restarts only after healthy progress; it does not share the end's three-restart budget, because each stall is only detected at least 30 s into the buffering spinner (later if the percentage keeps rising), so three restarts would keep a viewer waiting for minutes (user call). The mount a stall restart started must play `LIVE_STALL_REPROVE_MS` (2 min) before its own stall restarts again, and that bar stays raised through restarts that end without playing until a mount plays 2 min: a restart into a playlist that stopped growing counts its leftover as progress, measured 2026-09-23 on a Stick 4K against 12.1 (encoder killed without `ENDLIST`) at 19.5 s with 4 s segments (32 s and 64 s windows alike) and 29.6 s with 10 s segments, so it grows with the segment length and would soon pass the 30 s bar and restart forever (2 min, about four times the 10 s case, user call). The give-up error says the channel "isn't sending any video" when no mount since the viewer chose it made progress, and that its stream "stopped" when one did. An **end** keeps the budget: past three ends in a row without healthy progress, the player shows the error. No delay between restarts: an upstream outage surfaced as a stall or, on the restart, a Video `error`, never as repeated quick ends (measured), so a delay would only slow the give-up on a stream that really ended.

## decision-id: never-started-stream-failed-stop

**date**: 2026-09-24
**status**: accepted
**partially-superseded-by**: live-stream-released-once (which request releases a never-started stream's Live TV live stream)
**related-files**: `source/utils/playbackEnd.bs`, `source/enums/PlaybackEndReport.bs`, `components/video/VideoPlayerView.bs`

A video stream that never reported `start` still reports its end, as a stop marked `Failed`, and every stream's end is reported exactly once (`VideoPlayerView.reportPlaybackEnd()` → `classifyPlaybackEnd()`). Ruled out: **skipping the stop** for a never-started stream, because the stop is also what makes Jellyfin kill the session's transcode jobs and close a Live TV live stream (the retry and stall paths rely on it); and **sending the queue's starting point as the position**, because a starting point can be exact (a chapter, play-from-start) and it would write user data for a playback that never happened. `Failed` makes Jellyfin's `OnPlaybackStopped` skip only the per-user `UpdatePlayState`/`SaveUserData`; `KillTranscodingJobs`, the live-stream close and the `PlaybackStopped` event still run (read in source at v10.7.7, v10.9.0, v10.10.0, v12.0, v12.1).

The once-per-stream guard (`m.isEndReported`, reset when a stream loads and when `start` is sent) is required by the `Failed` rule, not optional: after a stop `isPlayReported` is false, so a following `finished` would otherwise read as never-started and send a second stop. Measured 2026-09-24 on a Stick 4K against 12.1: before this, a transcode whose ffmpeg failed stalled into the error dialog and its unmarked stop at 0 ms wiped a 300 s resume point to 0 (#969); a real direct-play error's transcode retry surfaced its stop as `finished`, reported the same way. After it, both keep the resume point, with one stop per stream.

## decision-id: grid-load-failure-retry-policy

**date**: 2026-09-25
**status**: accepted
**related-files**: `components/ItemGrid/BaseGridView.bs`, `components/ItemGrid/LoadItemsTask2.bs`, `source/GridView/gridPaging.bs`, `source/api/apiResponse.bs`

A library grid whose first page (or Genres list) fails shows its own failure state with a Try again the USER presses; it never retries on its own. The query that failed may still be running on the server — #869's slow count is the case that prompted this — and an unprompted retry stacks a second copy on it. A failed later page keeps the items shown and the known total, raises one toast until a page loads, and is asked for again by the paging rule (`grid-paging-runway`) — the next time focus moves, or the user comes back to the grid from another screen, with the runway still short — both user-driven, one request at a time (`m.loading`). While another screen covers the grid it neither toasts nor moves focus; those rules are `gridPaging`'s, unit-tested. Focus landing back in the grid already asked on return as a side effect (the grid re-reports its focused item; measured 2026-09-25, Ultra, Roku OS 15.3.4), but only when focus returns there — the resume check makes it the rule. `LoadItemsTask2.status` is `ok`/`failed` per `latest-rows-failure-vs-empty`; the cause goes to the log (`apiResponse.jsonFailure`), not to the screen.

Ruled out: auto-retry with backoff (the stacking above), and `latest-rows-failure-vs-empty`'s no-retry, which rests on Home refreshing on every return — a grid has no such trigger, so a failure would stick until the user left and re-entered. Also ruled out: a cause-specific failure message (would route the cause through a status field, against the note above).

## decision-id: grid-paging-runway

**date**: 2026-09-25
**status**: accepted
**related-files**: `source/GridView/gridPaging.bs`, `source/GridView/gridPage.bs`, `components/ItemGrid/BaseGridView.bs`, `components/ItemGrid/LoadItemsTask2.bs`, `components/ui/progress/ProgressPill.bs`

A library grid loads the rows near the user, not every page upfront (reverses #444). The next page is asked for when the loaded rows left below the user's row would run out before a page could arrive (`gridPaging.shouldLoadMore`): speed is the rate over the last second of movement, read from `currFocusRow` because `itemFocused` fires only where a scroll stops (measured 2026-09-25: 15 reports over 66 rows); page time is a running average; one screen ahead at rest; one page in flight. The total is counted on the first page only — an uncounted reply's total is the page's size or 0 depending on server and endpoint, so later totals are ignored. "#" is two exact sort-name ranges (`< A`, `>= {`) paged as one list, with no version guard: A–Z plus both ranges partition a library exactly on 10.7.7–12.0.0, and 10.11.0–10.11.2 are wrong server-side whatever is sent. "Loading more…" (`ProgressPill`) shows after 0.3 s at the last loaded row. The constants are starting values; the `perfTiming` per-grid log line is what tunes them.

Why: #444's reason — only visible rows hold textures — covered texture memory, not the item nodes (113 MB for 8,643 on the 512 MB Stick), and on a slow server it kept a pool slot busy for about an hour. Measured 2026-09-25 against the 8,643-movie fixture, Down every 150 ms for 20 s: Stick 4K 0 s at the last row, 35 MB after 700 items. The 512 MB Stick stalled 4.5–5.6 s at the last row under that probe, and paging was not the cause: `LoadItemsTask2` read from the render thread for every item. Once #1046 read those values once per page, it stalled 0–70 ms and built a page in 0.22–0.32 s while scrolling (3 runs per arm, fixture database optimized so the server answers fast). Ruled out: a user page-size setting (`jellyfin-web`'s is browser-only and means Next/Previous pages; the app can measure what a user would guess at), and a placeholder grid of the full count (the non-serial model of Roku's `SGDEX`) until stalls on fast servers show the runway is not enough. Re-evaluate: if the 512 MB Stick stalls again. The per-grid `perfTiming` lines split a page into build, handoff and render-side add; page size stays at 100 because handoff (56–123 ms) and the add (34–36 ms at worst) measured small.

## decision-id: audio-metadata-release-on-track-change

**date**: 2026-09-25
**status**: superseded
**superseded-by**: song-shown-from-its-stream-answer
**related-files**: `components/music/AudioPlayerView.bs`, `scripts/bsc-plugins/no-same-node-relaunch.cjs`

`AudioPlayerView`'s song-metadata fetch gets a NEW `LoadItemsTask` per run ([ADR 0037](adr/0037-task-run-replacement.md)), created at the launch in `onAudioStreamLoaded`, and every track change releases the run in flight in `pageContentChanged`, whether or not the next song launches one. The field starts `invalid` (`init()` no longer creates a node), and `releaseTask` releases any run on every track change and in `onDestroy()`. Measured 2026-09-25 on a Stick 4K against the public demo (12.1.0), with the metadata load forced and its fetch held 4 s after the id read: skipping mid-fetch showed the previous song's title 6/6 on `main` and 0/6 with this change, both when the next song needs metadata and when it does not.

Ruled out: the standard migration alone (`replaceTask` at the launch plus the `isCurrentTaskEvent` guard). When the next song is fully tagged, nothing launches, so the old run is still the current node, the guard passes its delivery, and the old title wins (6/6 on `main` in that shape). Also ruled out: keeping the `init()` node and replacing in both places, which works but leaves a node nobody launches and needs a comment to explain the double replace.

## decision-id: live-stream-released-once

**date**: 2026-09-26
**status**: accepted
**partially-supersedes**: never-started-stream-failed-stop (which request releases a never-started stream's Live TV live stream)
**related-files**: `source/utils/playbackEnd.bs`, `components/video/VideoPlayerView.bs`, `components/ItemGrid/LoadVideoContentTask.bs`

Every Live TV live stream JellyRock opens gets exactly one release. A stream that reported `start` is released by its stop, which names it (`LiveStreamId`); one that never did is released by `POST /LiveStreams/Close`, and its `Failed` stop leaves `LiveStreamId` out (`endClosesLiveStream()`, `liveStreamReportFields()`); a load that fails before handing the stream to the player has it closed by the view (`openLiveStreamId()`, [ADR 0045](adr/0045-live-stream-open-handed-off-by-stage.md)). The stop cannot be the release for a never-started stream, because what the server does with it depends on its version and on who else is watching: 10.7–10.10 always release, 10.11 never ([jellyfin#13220](https://github.com/jellyfin/jellyfin/pull/13220)), 12.0–12.1 only while no other session is linked ([jellyfin#17178](https://github.com/jellyfin/jellyfin/pull/17178)). A second release ends another viewer's shared stream. `jellyfin-kodi` ends every live stream the same way (a stop without `LiveStreamId`, then `LiveStreams/Close`).

Measured 2026-09-26 against local 10.7.7, 10.8.13, 10.9.11, 10.10.7, 10.11.11, 12.0.0 and 12.1.0 with an `M3U` tuner sharing one stream between two sessions: a stop naming the stream plus a close ended the other session's stream on every version but 10.11; a stop without it plus a close released exactly one consumer on all seven. On a Stick 4K through a logging proxy (10.7.7, 10.10.7, 10.11.11, 12.1.0), every never-started mount sent a `Failed` stop without `LiveStreamId` plus one close, and the server closed each stream it opened. Ruled out: sending the close only to 10.11.x (12.x still leaks when another viewer is linked, measured), and a stop naming the stream plus a close (#1050 as first pushed).

## decision-id: home-row-failure-tile

**date**: 2026-09-26
**status**: accepted
**partially-supersedes**: latest-rows-failure-vs-empty (the five-row asymmetry; recovery by user retry)
**related-files**: `source/home/homeRowFailure.bs`, `components/home/HomeRows.bs`, `components/home/LoadItemsTask.bs`, `components/ui/rowitem/JRRowItem.bs`, `source/utils/skeleton.bs`, `source/home/latestRows.bs`

Every Home section now follows `latest-rows-failure-vs-empty`, not just the latest-media rows: `LoadItemsTask` publishes `status` for the libraries, Next Up, Continue Watching, On Now and Active Recordings loads, and `HomeRows.applySectionResult` fills or removes a row only on `"ok"`. A failed load keeps a row's items. A row still on its FIRST load stops spinning and shows a "Couldn't load. Press OK to try again." tile (`skeleton.createFailedPlaceholder`; the rules are `homeRowFailure`'s); OK re-runs Home's refresh, so every failed row retries at once and the `isLoading*` guards keep a running section from being asked twice. Failed latest-media rows are also retried directly, from the libraries Home already has (`HomeRows.retryFailedLatestRows`): through the refresh they would wait on the libraries request, which may fail again. A row pressed while a latest-rows run is still going shows the spinner and loads when that run ends, since a run cannot take more rows. A failed first libraries load leaves `m.initialLoadComplete` false, so the retry builds the latest-media rows as a first load instead of re-inserting each; with no My Media row in the layout, one "Recently Added" stand-in row carries the failure. An answered empty libraries list now removes My Media, which the missing status used to leave spinning forever.

Ruled out: a spinner until the next Home visit (a failure that reads as loading, the `docs/progress.md` stall followup this closes), removing the row with a toast (the row pops back in and shifts everything below it on recovery), automatic retry (it stacks a second query on a server that may still be computing it), and, for the latest-media rows, waiting on the libraries answer before retrying (two round trips, and no retry at all when the libraries fail again). The cost of the direct retry: a failed row can be fetched twice, when the libraries answer triggers the normal refresh. Measured 2026-09-26 on `.177` (Stick 4K, Roku OS 15.3.4) against the demo server: `home-failure.spec.js` failed 5/5 on the old app code (Continue Watching deleted, My Media stuck loading with no Recently Added rows, a failed Recently Added row stuck loading) and passed 5/5 with the change. The two OK-retry cases added later failed 2/2 on the code without the direct retry and passed with it (`.178`, Ultra, Roku OS 15.3.4).

## decision-id: favorites-row-failure-stand-in

**date**: 2026-09-26
**status**: accepted
**related-files**: `components/home/FavoritesRows.bs`, `components/home/LoadItemsTask.bs`, `source/home/homeRowFailure.bs`

The Favorites tab follows `home-row-failure-tile`: a failed load never removes a row, a row with items keeps them, and OK on a failed tile retries. Its two requests are two `LoadItemsTask` loads, `favorites` (/Items, every row but People) and `favoritePeople` (/Persons, People), each publishing its own `status`, so one failing says nothing about the other's rows; they now run in parallel, and People no longer waits behind a slow /Items. A failed FIRST /Items load does not put a failed tile on each of its up-to-fifteen spinning type rows: they give way to one "Favorites" stand-in row carrying the tile (`homeRowFailure.needsFavoritesStandIn`), as the Recently Added stand-in does on Home; People keeps its own row. OK on either tile runs the reload a return to Home runs (`FavoritesRows.loadFavorites`): each load not still running starts again, as `HomeRows`' `isLoading*` guards do.

Ruled out: one combined status (a People-only failure would hide fifteen answered rows on a first load, which the old code showed), a Favorites-only `peopleStatus` field on the shared Task, a tile on every type row (up to fifteen identical messages), a full-screen failure view like the library grid (a second failure pattern on a Home tab), and restarting both loads on every OK (stopping a Task does not stop its default-limit request, so a load still running went to the server twice). Cost: two Task threads and two render-thread handoffs per Favorites load instead of one. Measured 2026-09-26 on `.178` (Ultra, Roku OS 15.3.4) against the demo server: the new Favorites cases in `home-failure.spec.js` failed on the old app code (the tab went blank on a failed first load; the People row was removed on a People-only failure) and pass with the change; a separate probe showed the old code removing the Movies row on a failed refresh. OK on People while /Items was still running put a second /Items request on the server beside the first when both loads restarted (2 held requests), and one with the guard (3/3 runs, same device and date).

## decision-id: audio-opus-transcoded-in-ogg

**date**: 2026-09-27
**status**: accepted
**partially-supersedes**: `audio-direct-play-surround-containers` (opus in the ogg row)
**related-files**: `source/utils/deviceCapabilities.bs`

The standalone-audio `ogg` row probes `vorbis` and `flac` only: Opus in `ogg` (`.opus`, and `.ogg` / `.oga` holding Opus) is transcoded, although every device answers `CanDecodeAudio` true for it (#1061). Advertised since #870, it hung the player: plain Opus in `ogg` on a Roku Ultra `4850X`, Opus in `ogg` carrying 45 KB of embedded cover art on a Streaming Stick 4K `3820` — where leaving the hang restarted the device — while a Roku Stick `3600X` played both (Jellyfin 12.1, Roku OS 15.3.4 build 2402, measured 2026-09-26; the Stick 4K case also reproduced with a real album on a 12.1 server). All three report `GetAudioDecodeInfo` `OPUS: 6:0:0:0` and `CanDecodeAudio` true for opus in ogg, so no probe can say which device will hang. When the server transcodes them, the same tracks play. Roku's media spec documents `ogg` only "with `vorbis` audio" and Opus only inside `mkv` / `webm`, so Opus direct play now matches the documentation exactly; the `mkv` / `webm` rows are unchanged. This is the failure `audio-direct-play-containers-not-codecs` warned of when it first left `ogg` out.

Ruled out: transcoding only Opus in `ogg` that carries art (the Ultra hangs without it); a per-model allowlist (it cannot be kept current, and on the Stick 4K the failure depends on the file); dropping the whole `ogg` row (`vorbis` in `ogg` is documented and played on all three). `flac` in `ogg` stays direct although Roku does not document it, because it played on all three models with and without the same art — the same trust that failed for Opus, accepted on that measurement. Revisit if Roku documents Opus in `ogg`, or a model is found where `vorbis` or `flac` in `ogg` fails.

## decision-id: editor-lang-server-projects

**date**: 2026-09-27
**status**: accepted
**related-files**: `.vscode/settings.json`

The editor's BrighterScript language server loads only `bsconfig.json` (dev: every lint plugin) and `bsconfig-tests.json` (the only config covering `tests/`). `bsconfig-prod.json` stays listed with `"disabled": true`; the unit and integration test configs are no longer listed. The language server holds one full program per `brightscript.projects` entry and, on every save, re-validates each entry containing the file in parallel (`ProjectManager.flushDocumentChanges`). The configs we dropped add nothing to what the editor reports: unit and integration are file subsets of all-tests with the same plugins, and prod's plugins are a subset of those in `bsconfig.json`, with the CI `build.yml` prod job building it on every PR. Measured 2026-09-27 with `bsc --noEmit` (brighterscript 1.0.0-alpha.55): the five configs peaked at ~6.0 GB and 66 s of full validation combined; the two kept peak at 2.46 GB and 29 s. The dev machine (31 GB, no swap) had killed a VS Code process for lack of memory the day before, with two ~2.1 GB language-server-sized processes resident.

Ruled out: one merged editor bsconfig (all-tests plus the plugins in `bsconfig.json`). It measured 1.52 GB and 19 s but raised 29 false diagnostics in spec files (`callfunc-interface` 25, `print-outside-allowlist` 3, `no-task-fanout` 1), and it would add a third plugin list to keep in step with the one in `bsconfig.json`. Also ruled out: `brightscript.languageServer.maxWorkerThreads: 1`, which keeps all five programs in memory and only serializes validation. Re-evaluate if a prod-only plugin or file set starts producing diagnostics dev does not; then flip prod's `disabled` off.

## decision-id: audio-profile-documented-and-reported

**date**: 2026-10-01
**status**: accepted
**partially-superseded-by**: `hls-transcodes-ts-only` (its ruled-out "dropping the `fmp4` transcode profile")
**related-files**: `source/utils/deviceCapabilities.bs`

The device profile advertises an audio format only where Roku's media spec documents it AND the device reports it, and `dts` / `truehd` are never transcode targets. This carries `audio-direct-play-surround-containers` from the audio rows to the video rows: TrueHD, absent from the spec, is direct-played nowhere; DTS-HD and `DTS:X` (`dtshd`, `dtsx`), also absent, are direct-played nowhere either, and the DTS-HD MA tracks measured were reported by Jellyfin as `dts` and played as their DTS core; DTS, which the spec lists as passthrough and whose core carries at most 5.1, is direct-played up to 6 channels; and neither appears in a transcode profile's `AudioCodec`, because Jellyfin copies a source codec it finds there rather than converting it. The mid-play track switch (`isStreamDirectPlayable`) asks the same question, `getActualCodecSupport` plus the same refusals, the Decode Multichannel Audio cap and the AAC profile rule, so a switch goes native only where the server would have direct-played the track, and otherwise reloads. Measured on a Roku Ultra `4850X` whose soundbar advertises `MAT`, `DTS` and `DTSHD` at 8ch: TrueHD failed to start, direct or copied into `fmp4` HLS; a `DTS-HD MA + DTS:X` 7.1 track failed to start (error -3); DTS copied into `fmp4` HLS played silent (#821, #892) while the same soundbar plays direct DTS with sound. With this change each converts to `eac3` in ts and plays with sound. (Where the earlier note says the device "really can decode" DTS, that is passthrough: the spec lists DTS as passthrough only.) `getSupportedPassthruCodecs` still counts a `dtshd` sink: it only detects surround passthrough for choosing a transcode target, and never adds a direct-play row.

Ruled out: trusting `CanDecodeAudio` and the EDID alone (both say yes to `mat` and to `dts` at 8ch); a per-soundbar override; dropping the `fmp4` transcode profile, which the Dolby Vision transcode uses; and a general "retry failed direct play as a transcode" as the fix, which would hide an inaccurate profile rather than correct it (logged as a separate safety-net follow-up). To re-evaluate: 7.1 DTS-HD on a setup that could bitstream it is converted to lossy `eac3`, and a direct-playable 7.1 DTS-HD track without `DTS:X` has not been measured.

## decision-id: still-watching-prompt

**date**: 2026-10-02
**status**: accepted
**related-files**: `source/utils/stillWatching.bs`, `components/video/PlayerHostView.bs`, `source/utils/dialogKeys.bs`

"Are you still watching?" (#982) asks over the next video, not before it. When the queue moves on by itself, `PlayerHostView` asks once N videos in a row have played with no remote button pressed, or once at least two have and the time since the last press reaches a limit, so one long video such as a movie never prompts on its own. It covers every kind of queue (episodes, movies, mixed playlists), where jellyfin-web and Android TV count only episodes, because JellyRock plays mixed playlists. The presets are the ones jellyfin-web and Android TV use (2 videos/60 min, 3/90 default, 5/150, 8/240, off). Any voice or Jellyfin app command counts as activity too, since it presses no button. The player's next / previous starts the count over, like the Play press. A press within 1 s of a video's start is taken as the press that started it, because `TimeSinceLastKeypress` counts whole seconds. The next video plays under a centered `JRDialog` that takes focus; any key answers it, Back included, and the press does nothing else. With no answer in 30 s the video pauses with its normal paused OSD. The design serves the viewer who is there: one press, nothing lost. Checked against the server source (Jellyfin 12.1, `UserDataManager.UpdatePlayState`): at the default `MinResumePct` of 5, 30 s under the prompt leaves no resume point on a video of 10 minutes or more; a video under 5 minutes (`MinResumeDurationSeconds` 300) played past 5% is marked played, as any unattended playback already is.

Ruled out: a "Use Web Client Setting" option, because jellyfin-web 12.x keeps `stillWatchingPrompt` in the browser's `localStorage` (`userSettings.set(..., false)`), so the server has nothing to read. Holding the next video paused on its first frame: the countdown would time nothing the viewer can see, and they would land on 0:00 of a video they never saw. Asking at the end of the current video, or in a corner card: one covers the end of the episode, the other is easy to miss. The counting rule jellyfin-web uses, whose count resets only when the prompt is answered, so it prompts viewers who are using the remote. Applying the time limit only to queues of episodes: a Play All of 2-hour movies would run 6 h unattended, and the setting's "or N minutes" would silently not apply to movies. Rewinding after the timeout, and a 60 s window. Re-evaluate if jellyfin-web starts saving the setting on the server, which would make a web-client default possible.

## decision-id: home-slots-follow-web-client

**date**: 2026-10-06
**status**: accepted
**related-files**: `source/constants/homeSlots.bs`, `components/data/jellyfin/JellyfinUserSettings.xml`, `tests/source/unit/utils/homeSlots.spec.bs`

JellyRock reads as many Home-section slots as the Jellyfin web client shows (`homeSlots.SLOT_COUNT`, mirroring `jellyfin-web`'s `MAX_SECTIONS`, ten since server 10.10.0), not as many as the server stores. The server's `DisplayPreferencesController` keeps any `homesectionN` a client sends and has no cap, so reading every key would show sections the web client hides and break the parity "Use Web Client's Home Section Arrangement" promises. Each slot is its own `homeSection<N>` field on `JellyfinUserSettings`, because `user.settings.Save()` refuses an undeclared name; `homeSlots.spec.bs` fails when the constant and the fields disagree.

Ruled out: one ordered-list field in place of the per-slot fields (a cleaner model, but a restructure beyond #937, and the RTA spec would rely on an ODC array write nothing had verified), and reading every `homesectionN` uncapped. Re-evaluate if jellyfin-web changes `MAX_SECTIONS`: the spec compares the constant with the fields, not with the web client.

## decision-id: subtitle-track-label-shared

**date**: 2026-10-06
**status**: accepted
**related-files**: `source/utils/mediaDisplayTitle.bs`, `source/utils/subtitles.bs`, `source/utils/remoteSubtitles.bs`, `source/utils/translate.bs`

Every subtitle list labels a track through `formatSubtitleTrackLabel()`, never the server's `DisplayTitle` directly. The playback picker passed `DisplayTitle` through from `sortSubtitles()`, so a track with no language led with the server's "Undefined" placeholder and read differently from the same track on the details screen (#1004). The label follows the server's own rule minus that placeholder: the track's `Title` first, then each of language, codec and flags it does not already say, so "Spanish (Latin America)" and "Spanish (Spain)" stay apart. `DisplayTitle` stays as the fallback when a track has no Title, language or codec. A file kept outside the video is marked "External" and the panel's section is "External files": that is Jellyfin's word, already translated in 82 of 98 locales, and it covers a download (saved beside the video or in the server's metadata folder) and a file placed by hand alike, which "Downloaded" did not. On `LoadVideoContentTask` the labels read the translations table once per list, and the pass that only picks the default track builds none (measurements in the `perf(subtitles)` commit).

Ruled out: formatting the label only in the playback picker, which keeps two label paths, the drift that caused #1004; calling `formatSubtitleDisplayTitle()` on the picker's records as the issue suggested, because the slim records `sortSubtitles()` builds carry no codec or language, so every row would read "N/A"; language, codec and flags alone, which drop the Title the picker used to show; and a per-key `translateCached()` memo for the labels, which still reads the table once per distinct language.

## decision-id: next-up-started-series-filter

**date**: 2026-10-06
**status**: accepted
**related-files**: `source/api/items.bs`, `components/home/LoadItemsTask.bs`, `source/enums/NextUpSeriesStart.bs`

Home's Next Up row shows a series only once a regular (non-special) episode of it is played, on every server version: the rule 10.10 applied for `DisableFirstEpisode=true`. Jellyfin 10.11 dropped that filter (jellyfin/jellyfin#13687; the report of it, jellyfin/jellyfin#13743, was closed as stale), so from 10.11 any series with an episode started but none finished adds its first episode: measured 2026-09-20 on a local 12.0.0, Silicon Valley `S1E1` for a user 320 s into `S4E6` (#973). Where the request already asks the server to drop them (`DisableFirstEpisode=true` on 10.7, and on 10.8–10.10 with Max Days off) the client does nothing; everywhere else `LoadItemsTask.keepStartedSeries()` drops them (`nextUpNeedsStartedFilter()`), so a filter Jellyfin restores later only has to be recognized there. It sends a played-specials lookup alongside Next Up, then one round: the series' counts (`Fields=RecursiveItemCount`, `apiIds.PER_REQUEST` ids to a request) and, for a series with a played special, its own `hasWatchedRegularEpisode()` request, because series counts include specials. Measured 2026-10-06: applied to the unfiltered response, it returns exactly the server's `DisableFirstEpisode=true` set on 10.7.7, 10.8.13, 10.9.11 and 10.10.7. None of those servers had a played special, so that comparison covered the count path only. Live check 2026-10-08 on a Stick 4K against 12.0.0: with specials played, the row matched one exact query per series (drop and keep cases). Both counts skip folders and missing episodes (`Folder.FillUserDataDtoValues` and `Series.GetRecursiveChildCount`, read 2026-10-08 at v10.8.13, v10.10.7, v10.11.0 and master), so equal counts mean nothing is played. The whole filter gets one request's wait (`timeouts.API_WAIT_MS`). A lookup with no answer by then, or a specials lookup that could not be sent early, keeps the items it would have judged. The cost is that round on Home's first paint: +377 ms (p = 0.009) on a Stick 4K against 12.1, with Home's fully settled time no different.

Ruled out: **Two rounds after Next Up** (lookups, then checks): +776 ms. **A second round when the specials lookup could not be sent early:** it ran only while the pool was starting, and it added a second wait to the filter. **Sending the lookups ahead of queued requests:** no gain (p = 0.68); nothing was queued when they went out. **Leaner lookup requests, without the fields the request builder adds:** −67 ms at n = 20, under the ~120 ms the method can detect. **Showing what the server returns**, as `jellyfin-web` and `jellyfin-androidtv` do. It offers an episode before the one the user is on, and the row then depends on the server version. **One `hasWatchedRegularEpisode()` request per series:** exact, but N requests on every Home load. **Series counts alone:** they include specials, so a series with only a special played would keep its first episode. **Dropping the `DisableFirstEpisode` gate now that the client filters:** on 10.8–10.10 with Max Days off it would download every series' first episode only to discard them (39 items, about 60 KB, on a local 10.8.13). Re-evaluate if a Jellyfin release restores the filter on the server.

## decision-id: router-focus-left-notice

**date**: 2026-10-08
**status**: accepted
**related-files**: `components/JRScreen.bs`, `components/home/Home.bs`, `components/ItemGrid/BaseGridView.bs`, `components/video/PlayerHostView.bs`

`JRScreen.handleFocus` ignores the focus-left notice from sgRouter: the call `sgrouter_onFocusChildChanged` makes with `routerFocused: false` when focus leaves the outlet for the overhang, a dialog or `AppWaitHost`. It still takes focus when a show is pending (set by `onViewOpen` / `onViewResume`) or when focus is stranded on the bare scene. Screens override `restoreScreenFocus`, never `handleFocus`, so the rule lives in one place. Before this, Home's late `setFocus` occasionally pulled focus back from the tab bar. Measured 2026-10-08 on a Stick 4K (Roku OS 15.3.4), 371 router focus calls over 7 RTA specs: the post-show call carried `routerFocused: false` 81 times, and it is what focuses the player while `AppWaitHost` holds focus (8 of 8); the notice recovered stranded focus 26 of 33 times.

Ruled out: skipping every `routerFocused: false` call, which leaves the player unfocused; ignoring the notice outright, which drops the stranded-focus recovery; patching sgRouter, which forks upstream logic and needs `postinstall` reordered, since `ropm copy` runs before `patch-package`; and fixing Home only, which leaves every other screen exposed. Revisit when an sgRouter upgrade changes who calls `handleFocus` or the `navigationInProgress` guard.

## decision-id: rta-row-walk-stepped

**date**: 2026-10-08
**status**: accepted
**partially-supersedes**: `rta-row-walk-instrumented-not-converted` (the row half's read-then-press loop)
**related-files**: `tests/rta/lib/nav.js`, `tests/rta/lib/steps.js`, `tests/rta/lib/nav-row-walk.test.js`, `tests/rta/lib/nav-grid-walk.test.js`

`walkHomeRowsTo`'s row half now goes through `scrollFocus` in a stepped mode: one key in flight, the next chosen only after the index has moved off the value it had before the press, and a re-press only after `STEPPED_DROP_WAIT_MS` with no movement. The old note kept a read-then-press loop because it "presses at most one key before re-reading", but the re-read was of a lagging field. On `.177` (Stick 4K, Roku OS 15.3.4) a Down or Up took 350-444 ms to show in `rowItemFocused` (measured 2026-10-08, two runs of 24 presses), and the loop re-read about 390-410 ms after each press, so a late key drew a second one. The RTA ledger run of 2026-10-08 (commit `295fadab`) caught it: "Favorites: People failing alone" aimed at row 1 and opened an Audio item on row 2. `focusHomeRow` bypasses the drift instrument, so this surfaced as a wrong outcome rather than a drift record.

The old note's case against a burst still holds, and it is why the mode is stepped: a surplus Up from row 0 leaves Home while `rowItemFocused` keeps its last value. Two alternatives were rejected. Settling on the target and correcting still sends the surplus key, and a late Up at row 0 leaves Home. A longer tick only out-waits one measured device. The cost is a row step of about one device delay instead of a 350 ms tick. The drift instrument in `navHomeLibraryTile` stays.

The walk also guards against a key it took as dropped that was only late. Once it has re-sent a key, reaching the target is followed by one quiet `STEPPED_DROP_WAIT_MS` window, and the walk goes back if the index moves: the late copy was sent one drop wait after the first, so it lands inside that window. Every stepped walk names `within`, the list it may not leave, and ends with `waitFocusInside` on it, because a surplus Up from Home's row 0, or a Left that reaches `BaseGridView.onKeyEvent` from the grid, moves focus out while the index keeps its last value. A device slower than the drop wait on every key cannot finish, and the timeout names `STEPPED_DROP_WAIT_MS`. Adapting the wait at runtime was rejected because it would hide the slow device that followup `stepped-walk-drop-wait-one-device` exists to find. Hardware-free tests on 2026-10-08, with a first key at 1100 ms, showed the walk without these guards returning success with focus one row too far, and with focus out of Home after a walk to row 0.

## decision-id: dead-code-debug-console-keep

**date**: 2026-10-09
**status**: accepted
**related-files**: `scripts/bsc-plugins/dead-code.cjs`, `source/utils/tasks.bs`, `tests/scripts/unit/bsc-plugins/dead-code.test.js`

The dead-code rule ([ADR 0047](adr/0047-dead-code-gate.md)) gains a sixth keep kind, `debug-console`, for code that only a developer calls, from the BrightScript console in a debug build. `printTaskThreads()` is the first use. It had no kind that fit, so every `debug=true` build failed from the day the rule landed. Nothing builds with `debug=true` automatically, so nobody noticed. A valid `debug-console` marker inside a `#if` block is also exempt from the "not directly above a declaration" check. A `debug=false` build leaves the block out, but the plugin reads markers from the raw text, so the marker has nothing under it there.

Ruled out: asking `bsc` which blocks it excluded, which is exact but depends on internals of an alpha `bsc` that nobody has verified expose this; and moving `printTaskThreads()` out of `#if debug`, which ships it to release builds and contradicts `debug-tools.md`. The cost: a `debug-console` marker that drifts off its function inside a `#if` is caught only by a debug build. Revisit if the drift turns out to matter, or once something builds `debug=true` automatically.

## decision-id: voice-gate-covers-code-comments

**date**: 2026-10-09
**status**: accepted
**related-files**: `scripts/lint/comment-voice-ratchet.js`, `scripts/voice-check/voice-check.sh`, `.voice-baseline.tsv`, `.doc-voice-baseline.json`, `docs/dev/writing-style.md`, `.github/workflows/_lint-docs.yml`

Code comments follow the house voice, and the voice ratchet enforces the five mechanical categories in them per file, beside the docs in `.doc-voice-baseline.json`. Comments are read by a parser per language so a quote or `//` inside a string never counts; shell has no parser here, so only whole-line `#` comments are read. Ruled out: a guide change with no gate, because a marker with an em dash landed the day the gap was noticed; and counting developer-facing strings too, because a script cannot tell a string that must keep its dash (test data, a parser's accepted separator) from prose. Strings can follow once the comment gate has run for a while.

## decision-id: api-pool-plain-state-observer

**date**: 2026-10-09
**status**: accepted
**related-files**: `components/api/ApiQueueTask.bs`, `docs/architecture/api.md`

The API pool's caller watch keeps the plain `observeField` / `unobserveField` pair on a Task's `state`, for a new reason. [ADR 0043](adr/0043-pool-stops-long-reads-of-gone-callers.md) ruled out the scoped pair because it needs Roku OS 12 while the app supported 11. That reason went when #1126 raised the store floor to Roku OS 15.1. The pair stays out because its isolation is unproven on device: `unobserveFieldScoped` has removed another component's observer (#898, `components/CLAUDE.md`). The plain pair is safe while nothing else observes a Task's `state`, rechecked 2026-10-09. Followup `api-pool-watch-scoped-observer` measures the exact case before any swap.

## decision-id: still-watching-default-on

**date**: 2026-10-11
**status**: accepted
**related-files**: `settings/settings.json`

The still-watching prompt stays on by default (`playbackStillWatching` is `default`: 3 videos or 90 minutes), although jellyfin-web 12.2 changed its fallback to off (`userSettings.stillWatchingPrompt()` returns `StillWatchingOptions.Disabled` at `v12.2` and `StillWatchingOptions.Default` at `v12.0`). A TV app is where unattended auto-play runs on with nobody watching, so the prompt earns its place on by default; a browser tab is a different setting. It builds on `still-watching-prompt`, which set the presets. Ruled out: following jellyfin-web to off by default.

## decision-id: manifest-upstream-direct-play

**date**: 2026-10-11
**status**: accepted
**supersedes**: `live-hls-upstream-direct-play`
**related-files**: `source/utils/upstreamManifest.bs`, `source/enums/UpstreamManifestBlocker.bs`, `components/ItemGrid/LoadVideoContentTask.bs`, `components/video/VideoPlayerView.bs`, `source/api/items.bs`, `source/constants/timeouts.bs`

Jellyfin 12.x declines direct play for every manifest source (`StreamBuilder.ManifestContainers`: `hls`, `applehttp`, `dash`), not only live `m3u` HLS channels, so `.strm` items always went through a server transcode and live DASH channels never played on 12.1. JellyRock now plays any source whose `Path` is an absolute upstream HLS or DASH manifest from that URL (`getUpstreamManifestBlocker()`), keeping the server's stream only where a rule older than 12.0 applies (the retry that forces a transcode, auto-loop, remote-source policy, bitrate limit), and sets `StreamFormat` from the manifest's own format instead of giving every live item `hls`. Considered and ruled out: a separate `.strm` rule beside the live one (two copies of the same checks), and leaving `.strm` unset as on 10.11 (relies on the Roku guessing the format from the URL).

The device check (`upstreamManifestAnswers()`) now runs on a server "yes" too, since a Roku handed an unreachable URL buffers until the live stall error (~62 s on 10.11) where the server's own stream plays (~36 s); a failed check after a "yes" hands off to the server's stream before the Video node sees the URL (`needsServerStream`, then `retryPlayback`). For that retry to work on non-live items, every retry that forces a transcode now sends `EnableDirectPlay=false`; before, only live retries did, so a `.strm` the server allowed got the same "yes" back. Cost accepted: up to `UPSTREAM_PREFLIGHT_MS` (3 s) added when an upstream URL is unreachable; no measurable cost on a reachable LAN URL (measured 2026-10-11, Stick 4K, 10.11.11 and 12.1.0).

## decision-id: playback-report-unidentified-audio

**date**: 2026-10-12
**status**: accepted
**partially-supersedes**: playback-report-target-evidence-tiers (the silence, when the source lists audio the report cannot tie to the playing track)
**related-files**: `source/utils/playbackReport.bs`, `docs/architecture/playback.md`

The playback-info report shows an Audio section whenever the source lists audio, even when the server does not say which track plays. One audio stream with no index (a Live TV channel's `m3u` tuner sends `-1` for every stream) is the track playing, and the section describes it. Several give "Playing track: Unknown" and the tracks by the server's own titles (`unidentifiedAudioSection()`). A source that lists no audio still gets no section, because none listed is not the same claim as none there.

Silence was ruled out because a missing Audio section reads as "this has no audio", which is how the live gap was first reported. A bare "Unknown" row was ruled out because it hides tracks the server did list. Showing the first audio stream was ruled out because it names a track nobody may be hearing, which is the bug `findStreamByIndex()` exists to prevent.

## decision-id: playback-report-stream-origin

**date**: 2026-10-12
**status**: accepted
**related-files**: `source/utils/streamOrigin.bs`, `source/utils/playbackReport.bs`, `docs/architecture/playback.md`

The playback-info report tells every viewer where the stream comes from ("Streaming from": this Jellyfin server, or the host of the URL the player was handed), and shows administrators the playback URL and the path with their secrets hidden. A server URL's `ApiKey` (or `api_key`) is masked, since it is the user's access token (measured in the `TranscodingUrl` of 10.11 and 12.1); a provider's URL has every query value masked, because its token names are unknown; and any `user:password@` is masked on every URL, the server's own included, because the host comparison ignores it. The report is the screen users photograph for a bug report.

Chosen over an admin-only raw URL (answers nobody else, and puts the token on screen) and over the origin row alone (left provider tokens visible in the admin Path row). The cost: an administrator can no longer copy a provider URL's query values from the TV; the server's dashboard still has them.

## decision-id: playback-report-reason-explanations

**date**: 2026-10-12
**status**: accepted
**related-files**: `source/utils/playbackReport.bs`, `locale/custom/en_US.json`, `docs/architecture/playback.md`

Each transcode reason in the playback-info report keeps the server's code as its label, untranslated so it can be searched, and explains it in plain words: one string for each of the 28 codes Jellyfin's `TranscodeReason` defines (10.7.7, 12.1, 12.2), written from where `StreamBuilder` sets each code rather than from its name (`DirectPlayError` means no direct-play profile fitted and no reason was found). The wording says what needs converting, not that the device cannot play it, because one of our settings can be the cause, and the row then names it. A code the app does not know shows no explanation.

This reverses the earlier rule of showing codes with no gloss, which left a bare code beside an empty column on every transcode the app's settings did not cause. Ruled out: a "Reason" label with the code as the value (repeats the label for each reason), and exempting reason rows from the RTA check that no row is empty (kept the unexplained rows). The cost is 28 strings to translate, and a string to add when Jellyfin adds a code; until then the new code shows unexplained.

## decision-id: playback-report-strm-by-path

**date**: 2026-10-13
**status**: accepted
**related-files**: `source/utils/streamOrigin.bs`, `source/utils/playbackReport.bs`, `components/video/VideoPlayerView.bs`, `docs/architecture/playback.md`

The playback-info report recognizes a `.strm` item by the item's own path ending in `.strm` (`isShortcutPath()`), and then hides its size and total bitrate, which describe the text file. This is the server's own test: `BaseVideoResolver` sets `IsShortcut` from the extension, but sends it to no client. The item's `Path` does reach the app, for an admin and a non-admin (measured 2026-10-12 on 10.11.11 and 12.1.0). Without a path, the figures show as they did before.

Ruled out: `Protocol = Http`, which shipped first in #1184 and was replaced, because a shortcut takes its URL's protocol (a `.strm` holding an `rtsp://` URL kept showing 101 B) and a channel plugin's `Http` source can carry real figures. Also ruled out: `IsRemote`, which misses a `.strm` that points at a local path and depends on what each channel plugin sets.

## decision-id: playback-report-unlisted-audio-tracks

**date**: 2026-10-13
**status**: accepted
**related-files**: `source/utils/playbackReport.bs`, `components/video/PlayerHostView.bs`, `docs/architecture/playback.md`

When the device plays a stream itself and Roku lists none of its audio tracks, and the source lists more than one, the report says "Playing track: Unknown" and lists the tracks (`unidentifiedAudioSection()`), rather than describing the app's pick. Roku lists no tracks for audio muxed into one HLS variant, so the app cannot select one (measured 2026-10-12 on a Stick 4K against 12.1). With `#EXT-X-MEDIA` renditions, or a direct-played MKV, Roku lists the tracks, the pick plays, and the section describes it. This extends `playback-report-unidentified-audio` to a second way the playing track is unknown.

Ruled out: reloading through the server's stream so the pick plays. The track list is known only after playback starts, so it would restart the play and load the server, and it assumes which muxed track Roku plays by default, which is unmeasured. Also ruled out: leaving the pick in the report, which names a track nobody may be hearing. Making the pick selectable is followup `muxed-hls-audio-tracks-unselectable`.

Partly superseded 2026-11-13 by `mp4-secondary-audio-remux`: a direct-played `mp4`, `mov` or `m4v` file names its first embedded audio track, which Roku plays, instead of "Unknown".

## decision-id: adr-0009-tracker-partly-superseded

**date**: 2026-10-13
**status**: accepted
**related-files**: `docs/adr/0009-server-upgrade-proactive-ci.md`, `docs/adr/0011-server-upgrade-phase6.md`, `docs/architecture/server-upgrade-automation.md`

ADR 0011 replaced part (b) of ADR 0009, but its header names only ADR 0008. Part (b) was the single rolling tracker issue and its close-on-caught-up lifecycle; 0011 replaced it with one digest issue per server release and removed close-on-caught-up. The rest of ADR 0009 stands. ADRs are never edited, so this note is the pointer. `server-upgrade-automation.md` already says 0011 replaces parts of 0008 and 0009.

## decision-id: adr-0041-pending-list-stale

**date**: 2026-10-13
**status**: accepted
**related-files**: `docs/adr/0041-task-launch-queue.md`, `scripts/bsc-plugins/no-same-node-relaunch.cjs`

ADR 0041 lists the `PENDING_MIGRATIONS` entries of `no-same-node-relaunch` as `VideoPlayerView`'s `LoadMetaDataTask`, `AudioPlayerView`'s, two in `ItemDetails` and `Home`'s remote-control receiver. As of 2026-10-13 the list is empty: `VideoPlayerView`'s four `LoadMetaDataTask` entries were the last, moved to a new node per run by `startVideoLoad()`, and followup `pending-migrations-same-node-relaunch` is closed. The sites ADR 0041's gap still applies to are those tech-debt `queued-relaunch-stale-stop` lists: `TrickplayCarousel.m.tileLoader`, `VideoPlayerView.m.liveTvRefreshTask`, and `Home`'s remote-control receiver, suppressed for good.

## decision-id: persons-exclude-music-artists

**date**: 2026-10-13
**status**: accepted
**related-files**: `source/api/ApiClient.bs`

`BuildGetPersonsRequest()` sends `ExcludePersonTypes=Artist,AlbumArtist` unless the caller passes its own. From 12.0 the server lists music artists as people (jellyfin#16721): search showed a musician twice, as a Person and as the `/Artists` hit, and an artist Person marked as a favorite reached the Favorites people row. The app lists artists from `/Artists`, so a person here never means an artist. The default sits in the builder, not at the two callers (search and the Favorites people row), so a future caller inherits it and removing it is one edit. Filtering search only was ruled out because it leaves the Favorites row wrong.

It is not version-gated: 10.7.7, 10.8.13, 10.9.11, 10.10.7, 10.11.11, 12.0.0 and 12.1.0 all accepted it with the same results before 12.0 (checked live 2026-10-13). jellyfin-web sends the same filter, marked to go once artists move to the persons endpoint; when upstream does that, drop the default and revisit how the app lists artists. The key is PascalCase so the API usage manifest records it, and a change upstream reaches server-upgrade triage.

## decision-id: quick-play-nothing-toast

**date**: 2026-10-13
**status**: accepted
**related-files**: `source/utils/quickplayOutcome.bs`, `source/api/apiRead.bs`, `components/manager/QueueManager.bs`, `components/tasks/QuickPlayTask.bs`, `components/GetShuffleItemsTask.bs`

A quick play, Shuffle, trailer or slideshow that finds nothing to play ends its start, shows the screen it was pressed on again, and says why in a one-line toast (`QueueManager.showNothingToPlay`). A read that did not answer is a failure to try again ("Couldn't load that. Try again.", error style); a result the server answered as empty is nothing there ("Nothing to play here.", info style). A launch nothing builds, an action or shuffle type no dispatch branch matches, can't be done ("Can't play this.", "Can't shuffle this.", info style); it is reachable because a Jellyfin sender's Shuffle arrives as a deep link for any item. The text names what the build was (`quickplayOutcome.kindOf` reads the Task's output action, so Play on a photo library is a slideshow). Each Task reads through an `apiRead.Reader`, one per build with the Task's logger, which records a read that did not answer, and publishes a `status` (`quickplayOutcome.statusOf`). A failed read never falls back to a guess: `doSeries` stops when its resume or Next Up read fails, and `doSeason` when its continue-watching read fails. Back, leaving the screen, a newer press and the start's time limit stop the Task before it answers, so none of them shows a toast. The queue is still cleared before the read: once a quick play fails no player reads it, since Back from the music player stops the music.

Ruled out: a retry dialog (it blocks the remote, and no failure before a player exists uses one), failure text on the spinner screen (`AppWaitHost` holds the focus and Back for every start), one message for both (an empty result would ask for a retry that cannot work), and naming server-rule reasons such as the TV library's watched-only rule (the toast is one line capped at 800 pixels, and the reasons drift as the server changes). Measured 2026-10-13 on `.178` (Ultra, Roku OS 15.3.4) against the demo server: the new `playback-start.spec.js` cases for a failed library Play and a failed series Shuffle failed on the old app code (no toast), and the Back case passed there, as it must. With the change, the full `playback-start` spec passes 10/10, and the Back assertion fails when Back is made to show the toast on purpose.

## decision-id: search-failure-state

**date**: 2026-10-13
**status**: accepted
**related-files**: `source/utils/searchOutcome.bs`, `source/api/apiRead.bs`, `components/search/SearchTask.bs`, `components/search/SearchResults.bs`

A search whose four reads all failed shows "Couldn't load search results." where the results go, with a Try again that runs the same query through the keystroke path; an answered empty search shows "No results." in the help text's place, which used to stay blank. A search where some reads failed shows what answered and raises one toast, "Some results couldn't load.", only while the screen is shown; a partial search that found nothing is a failure, never empty (`searchOutcome.view`). `SearchTask` reads through an `apiRead.Reader` and publishes `status` in its one `results` assignment. The failure does not take focus from the keyboard (the viewer may be typing); Right reaches Try again. Since the screen reader speaks only what has focus, a failed search and an empty one are announced when they land, queued rather than cutting off speech and only while the screen is shown, and the failure names Try again (`searchOutcome.view` returns the `announceKey`). The partial toast is not spoken: no toast in the app is. The Live TV program read is skipped for a user without Live TV access, since Jellyfin's `LiveTvAccess` policy refuses it and every search would count as partial.

Ruled out: a toast alone for a full failure (failed would look like empty once it fades), hiding answered results when one read fails (the Favorites precedent, `favorites-row-failure-stand-in`), and counting only the library read (a missing People row would stay silent). Measured 2026-10-13 on `.178` (Ultra, Roku OS 15.3.4) against the demo server: all four `search-failure.spec.js` cases failed on the old code and pass on the new.

## decision-id: video-load-release-not-stop

**date**: 2026-10-13
**status**: accepted
**related-files**: `components/video/VideoPlayerView.bs`, `source/utils/liveStreamHandoff.bs`

`VideoPlayerView.startVideoLoad()` lets a replaced video load go through `releaseVideoLoad()`, then creates the new node with `replaceTask(invalid, …)`, rather than passing the old node to `replaceTask()`. `replaceTask()` releases with a bare STOP, and a load still opening a Live TV stream must instead be marked abandoned so it closes the stream itself once `PlaybackInfo` answers: a STOP loses the only answer that names the stream, and the server keeps it open. Passing `invalid` keeps the `no-same-node-relaunch` guard check on the handler.

Ruled out: an optional release hook on the shared `replaceTask()`, which would touch every caller and the build rule's tests for one component's need.

## decision-id: subtitle-search-failure-state

**date**: 2026-10-13
**status**: accepted
**related-files**: `source/utils/remoteSubtitles.bs`, `components/subtitles/SubtitlePanel.bs`

A subtitle search that got no usable reply (a timeout, an HTTP or network error, or a body that is not a list) shows "Couldn't search for subtitles. Press Search to try again." where the results go, in place of "No subtitles found…". The Search button above it is the retry, so the panel gets no new control. An answered empty list keeps "No subtitles found…" and its provider hint, because Jellyfin catches each provider's error and still answers `200 []` (`SubtitleManager.SearchSubtitles`, read in 10.11.0 and master): a provider that is down or has no credentials looks the same as no match. The panel keeps the failure in `m.searchFailed` beside `m.allResults`, and `showSearchOutcome` alone writes both, so a re-render from the Perfect match toggle keeps the failed text. `SubtitlePanel.setStatus` speaks every status it shows through `narrateStatus`, queued and only while the panel is open, since focus stays on the header and the screen reader speaks only what has focus (the rule `search-failure-state` set); that covers the cannot-search statuses as well as the failed and empty texts. `apiResponse.jsonFailure` decides what failed and `remoteSubtitles.searchStatusKey` picks the text; the search is a list request, so the pool already turns a body that is not a list into a failure (`apiResponse.enforceShape`).

Ruled out: a Try again button in the results column (a second retry beside Search, and new focus paths in a modal panel), and a toast alone (a failure would look empty once it faded). Measured 2026-10-13 on `.178` (Ultra) against a local 10.11.11 server with Open Subtitles 24.0.0.0 and no credentials: the plugin's login fails, the server logs it and answers `200 []` in 14 to 29 ms; `subtitle-search-failure.spec.js` failed 3 of 4 cases on the old code and passes 4 of 4 on the new. The spec skips on the public demo, whose user cannot manage subtitles.

## decision-id: search-spinner-on-submit-only

**date**: 2026-10-14
**status**: accepted
**related-files**: `components/search/SearchScreen.bs`, `tests/rta/specs/slow-search.spec.js`

`SearchScreen` opens its `results` screen wait (ADR 0044) only on a submit, not for the live search that runs while typing. A wait on every full search, as `SearchResults` had, was ruled out because the scene spinner at [897, 477] draws over the expanded overlay's bottom edge (the overlay spans y 130–530: the keyboard's bottom row and the suggestion list's Clear History button). Hiding a screen's waits while its overlay is expanded was ruled out for now, because it needs a new rule in the shared `screenWaits` / `JRScene` code.

Cost accepted: a slow search while typing shows no "Still loading" text, and the updating suggestion list is the only feedback. If that turns out to matter, revisit by hiding the waits while the overlay is expanded. `slow-search.spec.js` submits before it asserts.

## decision-id: search-outcome-on-submit-only

**date**: 2026-10-14
**status**: accepted
**related-files**: `components/search/SearchScreen.bs`, `tests/rta/specs/search-failure.spec.js`

`SearchScreen` reports a search's outcome (`searchOutcome.view`: the failed state with Try again, the no-results label, the partial toast, the screen-reader announcement) only for a submitted search, never for the live search that runs 0.15 s after each pause in typing. Reporting every search, as `SearchResults` did, was ruled out because on a slow or flaky server it toasts and announces mid-word. A failed submit with the overlay collapsed moves focus to Try again (OK runs it again through `submitSearch`, Up reopens the keyboard). With the overlay open, focus stays and the failure is announced. A submit skipped because the live results already answer its query raises the stored partial toast then.

Cost accepted: a server that dies while the viewer types leaves the live results empty until they submit. The visible empty text stays `MessageNoResultsFor1` and is what the screen reader reads. Same submit-only rule as `search-spinner-on-submit-only`.

## decision-id: search-overlay-horizontal-loop

**date**: 2026-10-16
**status**: accepted
**related-files**: `components/search/SearchScreen.bs`, `components/search/SearchKeyboard.bs`, `components/search/SearchSuggestionList.bs`

`SearchScreen`'s overlay is one horizontal loop: suggestion column, keyboard, suggestion column. Left on the keyboard's left edge and Right on its right edge both go to the suggestions. From the suggestions, Right enters the keyboard's left edge and Left its right edge, on the row focus left the keyboard from (else the bottom row from Clear History, the top row otherwise). With an empty column the loop is the keyboard alone: Left on Space reaches Clear. The grid's `horizWrap` is set false explicitly, so the edge keys reach `SearchKeyboard.onKeyEvent`.

Wrapping the keyboard on itself (Left on Space straight to Clear) was ruled out: it leaves the suggestions with no one-press route from either edge. Cost accepted: Space to Clear goes through the suggestion column, two presses. Entering the keyboard on the row nearest the focused suggestion was dropped, because `LabelList` does not expose its scroll offset, so the nearest row can't be computed exactly.

## decision-id: search-keyboard-alphabetical

**date**: 2026-10-18
**status**: accepted
**related-files**: `components/keyboards/SearchKeyboardKDF.json`, `components/search/SearchKeyboard.bs`

The search keyboard is alphabetical in a 10 by 4 grid: Space, A to G, Backspace and Clear on the top row, then H to Q, R to Z and 0, and 1 to 9. It opens on A. QWERTY was ruled out: on a remote its order helps only someone who already knows it, and its Space and Clear sat at the bottom right, far from where focus starts. Counted D-pad presses (every letter pair weighted alike, a loop crossing counted as two) put letter to letter at 3.62 for QWERTY and 3.58 here, so the gain is finding a letter, not fewer presses; A to Space is 1 press where Q to Space was 7. An 8 by 5 grid (3.19) was ruled out: about a quarter press per letter, for an overlay 86 pixels taller or smaller keys.

Cost accepted: Backspace is a little farther on average (4.12 presses against 3.88), and Left from the suggestions on the top row lands on Clear, so a stray OK there clears the query.

## decision-id: search-history-render-thread-write

**date**: 2026-10-19
**status**: accepted
**related-files**: `source/utils/searchHistory.bs`, `docs/architecture/threading.md`

Recent searches are read and written in the registry on the render thread, not on a Task. Measured 2026-10-19 on a Streaming Stick 4K (Roku OS 15.3.4) with a 10-term list, 60 runs each: read and parse took a median 0.22 ms (worst 0.78), write and flush 18 ms (worst 37), a whole `searchHistory.push` 19 ms (worst 38). The write happens once per submitted search, inside the key press and before the overlay's close animation starts, and every setting already writes and flushes the registry on the render thread (`JellyfinUserSettings.onSettingChanged`). `searchHistory.push` skips the write when the term is already first as typed. So `threading.md`, `components/CLAUDE.md` and `source/CLAUDE.md` now name a small registry write on a user action as the exception to the I/O-on-a-Task rule.

Ruled out: a fire-and-forget Task per write, which adds a thread start per search against the 100-thread ceiling, an ordering race between overlapping writes, and a pattern no other writer uses. Also one long-lived registry-writer Task for the whole app: the right fix if registry writes ever show up as dropped frames across the app, but its own project. Not measured: the low-end Roku. Revisit if a measurement there, or a report of dropped frames, shows the write.

## decision-id: play-kind-single-table

**date**: 2026-10-20
**status**: accepted
**related-files**: `source/utils/playKind.bs`, `components/ItemDetails.bs`, `components/manager/QueueManager.bs`

Every Play decision reads one table, `playKind`: the details screen shows Play only for a type it lists, `ItemDetails.isPlayAllType` reads it, and `QueueManager.playQueue` picks the player from it. The details screen never navigates to a player itself; `launchQueueItemToPlay` fills the queue and calls `playQueue`. Before this, three type lists decided Play with nothing linking them, and #677 had the details screen go straight to the video route, so a song's Play opened the video player while every other entry point played it in the audio player.

An allow-list was chosen over the old exclusion list so a type the app can't play (Book) gets no Play button instead of one that fails. A per-type audio check in the details screen was ruled out as a second copy of the routing. Recheck: a newly supported playable type needs a `playKind` entry, or it gets no Play button.

## decision-id: sign-in-lands-on-home

**date**: 2026-10-22
**status**: accepted
**partially-superseded-by**: signed-out-guard-refuses-strays (the guard's redirect to `/login`)
**related-files**: `components/auth/AuthManager.bs`, `source/replayRoute.bs`, `source/remotecontrol/remoteDispatch.bs`, `components/JRScene.bs`

After sign-in the app opens a deep link that arrived while signed out (`AuthManager.stashedDeepLink`), else Home, and nothing else. The auth guard (`AuthManager.canActivate`) still redirects a signed-out request for a guarded route to `/login`, but no longer keeps the path: `stashedRoute`, its replay in `replayAfterLogin`, `buildReplayRoutes` and `JRScene.replayRoutedDeepLink` are gone. `remoteDispatch.dispatch` drops remote-control commands while `user.IsAuthenticated()` is false. Nothing a person can do while signed out requests a guarded route, because every screen that navigates to one is torn down at sign-out, so a kept path was only ever a stray. Replaying it sent a manual sign-in to Search instead of Home. On a Stick 4K (2026-10-22), a `/search` requested on the sign-in screen and a late remote route command each landed on Search, and a late `DisplayContent` opened the old session's item. The receiver's STOP is not a join, so commands already queued on the main port drain after `SignOut`, and they belong to the session that ended.

Ruled out: clearing the stash at each sign-in attempt, because a stray that arrives while on the sign-in screen still replays; and keeping a late cast queued, because it opens the previous session's item for whoever signs in next. Deep links are unaffected: cold start, `roInputEvent`, a server switch and the companion plugin's ECP `/launch` wake (ADR 0023) all use `stashedDeepLink`. Recheck if the app ever signs a user out mid-session (on a 401, say): resuming where they were then needs its own intent, captured at that point, not a guard stash.

## decision-id: photo-launch-is-a-playback-start

**date**: 2026-10-23
**status**: accepted
**related-files**: `components/manager/QueueManager.bs`, `components/photos/PhotoDetails.bs`, `source/utils/appWaits.bs`

A photo, a slideshow and an album Shuffle open the playback-start wait (`QueueManager.beginPlaybackStart`), and `PhotoDetails` takes it like a player (`isPlaybackScreen`, `takePlaybackStart`) and ends it once a photo shows. The start already does what a photo launch needs: Back cancels it and stops the album's `QuickPlayTask` (`onPlaybackStartEnded`), and a Play pressed meanwhile replaces it. Ruled out: a photo kind of its own, which would need a second slot and cancel path in `QueueManager` to keep in step with the start's; and leaving a single photo's launch without a wait because it makes no request, since the wait is for the slow case and opening the viewer was never timed. Cost: logs and the kind's name say "playback start" for a photo, and a start pressed while the photo viewer is up (a cast) no longer hides it, as a channel switch does not hide a player.

## decision-id: gear-picks-last-for-the-queue

**date**: 2026-10-23
**status**: accepted
**related-files**: `source/utils/playbackCaps.bs`, `components/manager/QueueManager.bs`, `components/video/VideoPlayerView.bs`, `source/utils/deviceCapabilities.bs`, `components/video/PlayerHostView.bs`

A quality cap picked in the playback-settings gear on the OSD (Maximum Bitrate, Maximum Resolution) applies to the playback and the rest of its queue, and is never saved; Settings stays the default. `QueueManager` holds it beside the version pick (`setPlaybackCaps`): `clear()` forgets it when a new queue starts, `set()` keeps it through a shuffle, and a pick equal to the Settings value records nothing (`playbackCaps.withPick()`). It reaches the request as the `caps` argument of `getDeviceProfile()`, which passes it to `GetBitRateLimit()` and `getResolutionConditions()`; with no argument they read Settings, so every other caller is unchanged. The playback report lays the picked caps over Settings (`PlayerHostView.reportSettings()`), so a transcode the gear caused is still attributed to the cap.

Ruled out: saving the pick as the Bitrate Limit setting, which the first cut of the gear did. A bitrate dropped for one bad connection then stays for every later video until changed back, and a viewer cannot lower quality for one playback without changing their default. The version pick is the in-repo model. Recheck if viewers ask for a pick to stick across queues: that is a "save as default" action beside the pick, not a change to this lifetime.

## decision-id: bitrate-zero-means-no-limit

**date**: 2026-10-23
**status**: accepted
**related-files**: `source/utils/deviceCapabilities.bs`, `source/utils/playbackCaps.bs`, `source/utils/transcodeCause.bs`, `source/utils/playbackSettingsMenu.bs`, `settings/settings.json`

A Maximum Bitrate of 0 means no limit. With the Bitrate Limit setting on and its value at 0, `GetBitRateLimit()` used to send Roku's per-codec ceilings (10 Mbps `h264`, 40 Mbps `h265`, `av1` and `vp9`); it now sends no condition, the same as the limit switched off, and one positive limit caps every codec. `playbackCaps.settingsBitrateMbps()` is the one reading of the setting: `GetBitRateLimit()` builds the condition from it and `causedByBitrateLimit()` attributes a transcode to it, so the two cannot drift. The gear's 0 choice had meant two things (the ceilings for a user on 0, no limit for a user with a number), and the ceilings were hard to explain and did not work as expected. The gear labels 0 "No limit" rather than "Auto", because Auto suggests the app measures the connection and nothing here does.

Ruled out: keeping the ceilings as a separate "Roku default" choice, which is hard to explain to a viewer. Cost: a user who had the limit on with 0 loses the ceilings and plays as the default does. Recheck if a device is shown to fail direct play above one of the old ceilings.

## decision-id: dialog-close-keeps-new-focus

**date**: 2026-10-23
**status**: accepted
**related-files**: `source/utils/dialogClose.bs`, `source/utils/dialogs.bs`, `components/dialogs/JRDialog.bs`, `components/dialogs/JRListDialog.bs`, `components/OverviewDialog.bs`, `components/dialogs/QuickConnectDialog.bs`

A dialog opened from another dialog's result handler is a hand-off. A dialog delivers its result before it closes, so the handler opens the next one while the first is still mounted and focused. Two rules cover that window. `presentOverlayDialog()` recognizes an incumbent that has answered (`dialogHasAnswered()`: its `result` is set): it skips the cancel and the supersede warning, moves the shared overlay id to the new dialog at once, and gives it the incumbent's `returnFocusTo`. Then `closeOverlayDialog()`, which all four overlay dialogs close through, restores focus only if the dialog still held it, reading `isInFocusChain()` before the detach. Before, the close took focus back and left the new dialog deaf, and the new dialog's derived `returnFocusTo` landed inside the closing one, so focus went nowhere when it closed (device probe, Streaming Stick 4K, 2026-10-23). The OSD gear had worked around the first per call site with `handOffFocus`, now removed.

Ruled out: calling `handOffFocus` in each More handler for the button ids that open a dialog (a list every new button must update, and nothing checks it); only inheriting `returnFocusTo` (a false supersede warning on every gear step, and two dialogs sharing the id); and closing before delivering the result (focus would pass through the opener on every answer, running its focus observers, and it reverses the result-before-close contract). Cost: a code-made close (`cancelOpenDialog`, a supersede) no longer refocuses the opener when focus has moved elsewhere. Recheck if a flow is found that relied on a dialog pulling focus back after something else took it.

## decision-id: syncplay-time-longinteger

**date**: 2026-10-23
**status**: accepted
**related-files**: `source/syncplay/syncPlayTime.bs`, `source/syncplay/syncPlayOffset.bs`, `source/syncplay/syncPlayMessage.bs`

Epoch milliseconds and Jellyfin ticks in the SyncPlay layer are `LongInteger`s, never `Double`s, and every value is coerced through `syncPlayTime.asLong` before any arithmetic, not only one parsed from JSON. Measured on the Stick 4K (Roku OS 15.3.4) on 2026-10-23 with a throwaway spec: a `#` literal and an `as double` parameter stay Double, but the same value read back out of an AA or array is a 32-bit `roFloat`, and `Int()` rounds a Double through a float, so epoch milliseconds (about 1.8e12) lost up to 31 s both ways. A `LongInteger` survives an AA, an array, `ParseJson` (an `Integer` below 2^31, a `LongInteger` above) and `FormatJson` exactly, `\` and `mod` stay in 64 bits on a `LongInteger` (on a whole Double, `\` returns a 32-bit Integer capped at 2^31 - 1: on the same device and day `1792788447877# \ 1000` gave `2147483`, so `formatServerTimeMs` wrote a 1970 date until it converted first), and `FromSeconds` takes one. A ten-digit literal is a Double in BrightScript, so spec fixtures write `&`, and the coercion accepts a whole Double and refuses a Float.

Ruled out: the phase A spike's conclusion to keep server time in a double, which the AA demotion falsifies; a 32-bit Integer, which overflows at 2^31 ms. Recheck if a future Roku OS keeps a Double intact through an AA, which would make the coercion unnecessary but not wrong.

## decision-id: manager-state-on-first-use

**date**: 2026-10-23
**status**: accepted
**related-files**: `components/syncplay/SyncPlayManager.bs`, `source/utils/globals.bs`, `docs/architecture/threading.md`

A manager node that `setGlobalNodes()` creates builds the AAs its handlers use on first use, from a render-thread entry point (`SyncPlayManager.ensureReady`), never in `init()`. Created from the main thread, the node runs `init()` there, and what that `init()` leaves in `m` reaches the render thread, where every observer and `callFunc` then runs, without its `LongInteger` and `invalid` entries. Measured on the Streaming Stick 4K (Roku OS 15.3.4) on 2026-10-23 in the live app: a 12-key state AA built in `init()` read back with 8 keys at the first handler, and the offset estimator and the ready tracker each kept only their non-`LongInteger` entries. The same literal built in a component the Rooibos thread created, or assigned later on the render thread, kept every entry, which is why no unit spec saw it. `init()` still sets the published interface fields, which marshal whole.

Ruled out: assigning each entry after the literal in `init()` (whether a plain assignment survives the hand-over was not measured, and a rule that depends on the value's kind is one nobody remembers); keeping the state in a node field instead of `m` (every handler would pay a field read and write per step). Decision `syncplay-time-longinteger` measured that a `LongInteger` survives an AA within one thread; this is the crossing it did not cover. Recheck if a Roku OS release lets the main thread's `m` cross intact, which would make the lazy build unnecessary but not wrong.

## decision-id: no-play-on-buffering-video

**date**: 2026-10-23
**status**: accepted
**related-files**: `source/utils/voiceTransport.bs`, `components/video/VideoPlayerView.bs`, `source/syncplay/syncPlayPlayback.bs`

A `play` or `resume` never writes a control to a `Video` node that is buffering. `voiceTransport.playControl()` decides the control for `VideoPlayerView.handleTransport`: `resume` for paused, nothing for playing or buffering, and `play` for any other state. A SyncPlay `Unpause` sends `resume` only to a paused node with no seek in its plan (`syncPlayPlayback.applyPlan`), because a seek on a paused node resumes it. Measured on the Streaming Stick 4K (Roku OS 15.3.4) on 2026-10-23 with plain local playback: a seek on a paused node buffers, then plays by itself in about 2 s; a `control = "play"` written while that seek buffers left it at `buffering`, with a full buffer, for the whole 20 s window; a `resume` after the seek settled played normally.

Ruled out: fixing only `applyPlan`, which leaves voice and remote `play` able to wedge a buffering node; fixing only `handleTransport`, which leaves `applyPlan` writing a `resume` mid-seek, an order no probe has run. `playpause` pauses a buffering node instead of writing `play` (since #1296). Measured 2026-12-26 on a Streaming Stick 4K and a low-end Streaming Stick (Roku OS 16.0.4), outside a SyncPlay group, direct play of one film: a press sent while a seek buffered paused the video or played on as asked in 20 of 20 tries, and a `play` written there froze or restarted it in 6 of 6. Recheck if a Roku OS release lets a `play` written during buffering recover.

## decision-id: late-join-ready-reports-start

**date**: 2026-10-23
**status**: accepted
**related-files**: `source/syncplay/syncPlayPlayback.bs`, `components/syncplay/SyncPlayManager.bs`

A SyncPlay load that starts partway into an item reports its first `Ready` at the start it was asked for, not at the node's position, whenever the node reads further below that start than `READY_TOLERANCE_MS`. `SyncPlayManager` records the start (`m.loadStartTicks`) when `applyQueue` starts the load, passes it at mount, and starts `m.playerPositionTicks` from it. The tracker's loading phase reports it at the first `playing`. Measured on the Stick 4K on 2026-10-23: a load asked to start at 349 s read position 0.0 while buffering and 349.0 right after, and the `Ready` at 0 drew a corrective `Seek` from the server. With the start reported, the next command was the `Unpause`.

Ruled out: holding the `Ready` until a position notification lands near the start (the seek path's rule), because no probe has shown a paused node sends one; and reading the node's position at report time, which reads the same 0. Recheck if the start of a transcode lands seconds away from the one asked for: it was measured on direct play only (0.37 s short).

## decision-id: syncplay-hold-group-pause

**date**: 2026-10-24
**status**: accepted
**related-files**: `source/syncplay/syncPlayPlayback.bs`, `components/syncplay/SyncPlayManager.bs`, `components/syncplay/SyncPlayManager.xml`

While a SyncPlay group is paused, the manager holds its player paused, and a pause may go to a buffering `Video` node. `syncPlayPlayback.applyPlan` sends a Pause to a playing or buffering node, but not during a load, whose first-frame pause owns it. `SyncPlayManager` remembers the group is paused (a `Pause` or `Seek` applied, no `Unpause` or `Stop` since). Through `syncPlayPlayback.owesPause` and `pauseTimer`, it pauses again a node that plays on, `PAUSE_CONFIRM_MS` after each write, at most `PAUSE_ATTEMPTS` writes per command. This retires the 2026-10-23 rule "never pause a buffering node". Measured on the Streaming Stick 4K on 2026-10-24 (direct play, a seek to 150 s, two runs per case): a pause written while a seek buffers lands paused at once, and a later resume plays within 0.25 s. The recorded wedge was a play or resume written mid-buffer, which `no-play-on-buffering-video` prevents. Before the change, a group Pause sent while the node buffered left it playing, and a player that resumed by itself played on, both with the group Paused.

Ruled out: confirming a pause once without remembering the group's state, which misses a later drift; holding a Pause until the node reports playing, which rests on the disproved rule. Recheck if a pause during a network stall, while a transcode buffers, or on another device misbehaves: none were measured.

## decision-id: syncplay-load-owed-at-arrival

**date**: 2026-10-24
**status**: accepted
**related-files**: `source/syncplay/syncPlayQueue.bs`, `components/syncplay/SyncPlayManager.bs`

The player load a SyncPlay `PlayQueue` frame owes is decided when the frame arrives (`syncPlayQueue.owedLoadAfter`), while the playing item before and after it is still known, and kept in `SyncPlayManager`'s `m.owedLoad` until `applyQueue` performs it, or a halt, a leave or a join clears it. Deciding once the items fetch returned lost the load: a `StateUpdate`, `UserJoined` or `UserLeft` landing mid-fetch moved the baseline, and a newer update that keeps the item was judged by its own reason. Measured on the Streaming Stick 4K on 2026-10-24 against Jellyfin 12.2: `NextItem` then `Pause` back to back left the old item's player paused under the group's `Pause` and never mounted the new one; with the record, the new item mounts.

Ruled out: carrying the previous item through the fetch's context, which misses a newer update that supersedes the fetch; comparing the group's item with the one the mounted player loaded, which still needs the reason rule with no player mounted (a `Queue` after a `Stop` would start playback) and adds bookkeeping to the player hooks.

## decision-id: socket-drain-per-pass

**date**: 2026-10-24
**status**: accepted
**related-files**: `components/vendor/BrightWebSocket/web_socket_client/WebSocketClient.brs`, `components/vendor/BrightWebSocket/README.md`

The vendored socket client's `_read_socket_data` takes everything the socket holds in one pass of its task loop, never past `_buffer_size`, and decodes every complete frame through `_decode_frame`; a frame whose header and payload exceed `_buffer_size` is refused with error 18. The client read 1024 bytes and decoded one frame per pass, and the loop waits up to 100 ms per pass (JellyRock's #707 replaced upstream's 1 ms busy loop to save CPU, with no throughput measurement). So a large frame arrived at about 1 KB per 100 ms: measured on the Streaming Stick 4K on 2026-10-24, a 300-entry SyncPlay `PlayQueue` frame reached the manager 3196 ms after the `NextItem` post, and 284 ms after the change. The whole-frame bound replaced a payload-only check, under which a frame near the limit stalled or the pad write at `_buffer_size` overwrote a real byte.

Ruled out: an event-driven loop with the socket on the task's port, which reshapes the client's event routing for no further gain; skipping the 100 ms wait while bytes are pending, which relies on Roku re-posting a readable event after a partial read, not measured. Recheck if a server sends fragmented messages (followup `websocket-fragmented-message-dropped`) or frames near 512 KB.

## decision-id: refused-navigation-retried-on-message

**date**: 2026-10-25
**status**: accepted
**related-files**: `components/JRScene.bs`, `components/JRScene.xml`, `components/home/Home.bs`, `source/utils/refusedNavigation.bs`

`JRScene.navigateThenFocus` retries a navigation sgRouter rejected only when the rejection's `message` is the router's "Navigation already in progress" text, held once as `refusedNavigation.IN_PROGRESS_MESSAGE`; any other rejection, such as an unregistered route, fails as before. The retry polls the public `routerState` on a Timer every `POLL_MS` and gives up after `GIVE_UP_MS`, reading the field rather than observing it because the observer drops the terminal `NavigationEnd` (decision `router-focus-left-notice` records the same finding). One refusal waits at a time; a newer one replaces it. A Rooibos case pins the constant against the text `Router.brs` builds, so an sgRouter upgrade that rewords it fails a test instead of silently disabling the retry. Home's search and settings actions go through the scene's `routerNavigate`. Measured 2026-10-25 on the Streaming Stick 4K: `search-navigation.spec.js` passed 10 of 10 runs, and the retry fired in 2 of them, each right after `Home.onScreenShown`.

Ruled out: classifying the rejection by reading `isRouterNavigating()` in the catch, which runs on a later tick by which a short navigation can have ended, so a real refusal would read as a route error and the press would be lost again; retrying every rejection once, which surfaces a programming error one poll loop late with two log lines for one cause; patching sgRouter, already ruled out by `router-focus-left-notice`. The other direct `sgrouter.navigateTo` calls keep their bare calls: tech debt `bare-router-navigate-calls-skip-refusal-retry`. Recheck when an sgRouter upgrade changes `_rejectNavigationInProgress` or exposes a rejection code.

## decision-id: icon-sizes-multiple-of-three

**date**: 2026-10-25
**status**: accepted
**related-files**: `resources/icons/icons.json`, `components/ui/button/IconButton.xml`, `source/utils/buttonOverflow.bs`, `components/JROverhang.bs`

Every icon canvas and icon box is a multiple of 3: 63 pixels, not 64. The app lays out at 1080p and a 720p device scales by two thirds, so a 63/45 icon draws as exactly 42/30 where the old 64 pixel canvas drew at 42.67. The overhang's seven glyphs are pinned at 63/45 in `icons.json`. `IconButton` draws its icon at 63 pixels (`ICON_BUTTON_ICON_SIZE`), so its background, the icon plus 30 pixels of padding on each side, is 123 pixels wide, and with its caption it takes 135 pixels of the row. The 28 icons built on 64 pixel canvases were rebuilt at 63 with each glyph's size kept. The overflow caps did not move (8 buttons on the details row, 10 on the player's left row).

Ruled out: keeping 64, off the grid at 720p; pinning `search` and `settings` at 64/46 to match the tabs, consistent but still off the grid. Recheck when adding an `IconButton` icon: one built below 63 pixels makes a narrower button than its neighbors, because `limitSize` scales a large image down but never a small one up. The canvases still off the grid (16, 24, 35, 36 and 48 pixels, and the 96 pixel `hd`, `speed` and `versions`, whose HD copies are 64) are followup `app-wide-3px-grid-audit`.

## decision-id: router-claim-keeps-overhang-focus

**date**: 2026-10-26
**status**: accepted
**related-files**: `components/JRScreen.bs`, `components/JRScene.bs`

After a screen's show-time call, `JRScreen.handleFocus` leaves focus on the overhang row when the row holds it, and clears the screen's `overhangReturnIcon`. The router claims focus once a navigation settles (`JRScene.startNavigation` calls `sgrouter.setFocus`, which reaches `handleFocus` with `routerFocused: true`), and a viewer who pressed Up into the row in between was pulled back into the screen. Measured 2026-10-26 on a Stick 4K (Roku OS 15.3.4): on search opened from the cluster, focus went back to the keyboard about 0.2 s after reaching the row, 3 of 3 runs. It adds one exception beside `router-focus-left-notice`, which still governs the focus-left notice.

Ruled out: skipping the settle `setFocus` when the destination already took focus. Every navigation goes through it, and skipping it leaves the router's focus bookkeeping false, which changes when its later focus-left notices fire. Recheck when an sgRouter upgrade changes who calls `handleFocus`.

## decision-id: overhang-return-icon-on-screen

**date**: 2026-10-26
**status**: accepted
**related-files**: `components/JRScreen.xml`, `components/JRScreen.bs`, `components/JRScene.bs`

The overhang icon a screen was left by is a field on that screen (`JRScreen.overhangReturnIcon`, the icon's id), written by `JRScene.onOverhangIconAction` and read by `restoreOverhangIconFocus`. Each screen of a chain (a library, then search, then Settings) keeps its own, and it goes with the screen.

Ruled out: one record in the scene, which a second press overwrote and which held a closed screen's node. Measured 2026-10-25 on a Stick 4K: Back out of search to the library focused the grid, not the search icon. Also ruled out: a node reference on the screen, which a string id makes unnecessary.

## decision-id: no-cluster-on-playback-screens

**date**: 2026-10-26
**status**: accepted
**related-files**: `components/JRScene.bs`, `components/music/AudioPlayerView.bs`

The overhang cluster shows on every screen once a user is signed in, except a playback screen (`appWaits.isPlaybackScreen`), and a player is never the screen a theme reload returns to (`JRScene.routeOfActiveView`). The app has no now-playing control. Search or Settings opened over the audio player left its music playing with nothing on screen to stop it (measured 2026-10-25 on a Stick 4K: a reload from Settings landed on Home with the song still playing), and a player starts its queue when it mounts.

Ruled out: stopping the music on a cluster press, which surprises a listener; browsing while music plays, which needs a now-playing design (followup `browse-while-music-plays`). Revisit when that followup ships.

## decision-id: back-from-row-leaves-screen

**date**: 2026-10-26
**status**: accepted
**related-files**: `components/JRScene.bs`, `components/JRScreen.bs`, `components/settings/settings.bs`

Back with focus in the overhang row leaves the screen, one press per screen: `JRScene` returns focus to the screen, then calls its `JRScreen.leaveScreen` (the router's `goBack` by default; the exit prompt at the history root). The row is the app's chrome and sits outside the router's outlet, so the key never reaches the screen. Settings overrides `leaveScreen` with its existing exit, which applies a theme or language change first, and its own top-level Back shares it, so no way out skips that. Back inside a screen still closes its innermost layer first (a Settings level, the grid's options panel). Before this, Back from the row only returned focus to the screen, and since a screen comes back with focus on the icon it was left by, a chain of screens took two presses each (reported on a Stick 4K, 2026-10-26).

Ruled out: Back from the row acting as the screen's own Back, which would make it go up a Settings level there and leave the screen elsewhere; focusing the screen's content instead of the icon on return, which still takes two presses after a deliberate Up and drops Home's return to the gear.

## decision-id: theme-presets-never-overwrite-custom

**date**: 2026-10-26
**status**: accepted
**related-files**: `source/utils/globals.bs`, `components/settings/settings.bs`, `settings/settings.json`

A theme preset never writes the seven `uiThemeColor*` settings. `applyThemeColorOverrides` reads the colors from the chosen `uiTheme`'s `presetValues` in `settings.json` (`themePresetValues`), or from those settings for Custom, an empty or an unknown theme, so the settings hold the user's custom colors and nothing else, and Custom brings them back at any time. A theme or color choice applies when made, and `Settings.onScreenHidden` restyles the background and the overhang when Settings is covered or closed. Before this, a preset wrote its values over the custom colors and kept the old ones only in memory on the Settings screen, behind a "Replace custom colors?" prompt on Settings' own exit, so leaving Settings any other way dropped them. No migration: every saved state resolves to the colors it showed before (Custom users read their settings, preset users get the values the preset wrote, and users with no theme get jellyrock, whose values equal the defaults).

Ruled out: moving the prompt to the moment a preset is picked, which keeps a destructive step and loses the custom colors after Yes; a theme node on `m.global`, which is tech debt `manual-theme-cascade`'s own project.

## decision-id: syncplay-play-handed-to-group

**date**: 2026-10-27
**status**: accepted
**partially-superseded-by**: `syncplay-halted-play-confirm` (a halted member's play is held for a confirm instead of posted at the press)
**related-files**: `components/manager/QueueManager.bs`, `components/syncplay/SyncPlayManager.bs`, `source/syncplay/syncPlayQueue.bs`

A video play pressed while in a SyncPlay group is the group's, decided at `QueueManager.playQueue` (decision B of the SyncPlay project): `SyncPlayManager.claimPlay` posts `SetPlaylistItem` for a current item already in the group's playlist and `SetNewQueue` for anything else (`syncPlayQueue.handoff`), and the group's `PlayQueue` answer loads it for every member. The manager's own group load is told apart by the playlist id stamped on its current item (`syncPlayQueue.isGroupItem`), never by a flag: every launcher clears the queue, so a stamp means the manager built it. The frame that answers a claimed play owes a load even when the group's item did not change (`syncPlayQueue.owedLoadForClaimedPlay`). The claim holds the start the press opened (`QueueManager.groupClaimsPlay` passes it to `claimPlay`) and lasts as long as it (`appWaits.isOpen`): the load's own start replaces it, a reload in place hands it to the reloaded player (which takes the pending start, `QueueManager.takePlaybackStart`), a refusal, the membership ending or a halt fails that start and no other, and Back or the start's time limit ends the claim with it. A halted member's claim posts `SetIgnoreWait(false)` before the hand-off, because the server's wait skips a member still ignoring it. A halted member follows again on its own play and on any member's `NewPlaylist`, as jellyfin-web does, and stays halted on a jump, an append or a removal. A queue the video player could not follow (music, Live TV, one such item among videos) plays locally. A trailer is a play like any other and goes to the group too: in a group, Play means play for the group whatever is pressed, which leaves one rule to learn. A current item already in the group's playlist is a jump rather than a new queue; that path drops the press's start point and the rest of its queue. The item the group is playing now is never posted: the server answers `SetPlaylistItem` by starting it over for every member (`Group.SetPlayingItem`), so a play of it from any launcher loads the group's item at the group's position instead (`SyncPlayManager.catchUp`, the load **Resume with Group** runs), following again first when halted. The videos the play queued after it are added right after the group's (`POST /SyncPlay/Queue` with `QueueNext`, `syncPlayQueue.queueNextIds`), which restarts and replaces nothing, and the viewer is told once the group's `QueueNext` update holds them, since the server refuses an addition silently. A member whose player is already on that video in step with the group loads nothing: a reload would make it buffer again, and its Buffering report would pause every member. It keeps playing with a "You're already watching this with {group}" toast; a cast of it changes nothing (`SyncPlayManager.castToGroup`, from `JRScene.onDeepLinkResolved`, asks `keepsPlayingFor` first), and any other cast over the player reaches the group without replacing the local queue, so a refusal leaves it as it was, so the queue and the viewer's gear picks stay. The cast is the one launcher that runs over the player; any other that could asks `keepsPlayingFor` first, since `claimPlay` runs after a launcher has replaced the queue. A group that stopped is the exception: Jellyfin keeps its queue on a Stop and sends only the Stop command, so a `Stop` emitted at or after the queue's last update means the group plays nothing (`syncPlayQueue.isGroupsPlayingItem`), and the play is posted, which starts it for everyone; with the update time unknown, the group counts as playing, since a wrong "stopped" would restart it for everyone. Measured 2026-11-07 on a Streaming Stick 4K against a local Jellyfin 12.4 server: a confirmed play of the group's movie restarted the group at 0 from 300 s. A claim that re-followed a halted member and ends with no load from the group (a refusal, Back, the start's time limit, a lost post) halts it again, quietly (`SyncPlayManager.endUnansweredRefollow`). It is checked after a refusal and at every frame and player event: every group-wide wait starts with a frame to all members, and a following member with no player never posts Ready.

Ruled out: a `performingGroupLoad` flag around the manager's own call (new state to keep in step with every load path, and a leak if the call ever became asynchronous); a manager timer failing the pending start a few seconds after the claim (a slow HTTPS long poll trips it on a good answer); failing the start at the claim and opening another at the load (a spinner flicker); a flag cleared at each end, with `QueueManager` telling the manager when a start fails (a second node kept in step, and the flag shipped first: the remount branch, Back and a failed post each left it set); a trailer-only exception, and trailers to the group only while it plays nothing (the server returns a group to Playing or Paused after its last item, so a finished movie looks like a playing one); re-following only on the `NewPlaylist` answer (the group would not wait for the presser); undoing the follow in the start's `onFinally` (Rooibos takes a promise only from a node test, so that path would go untested). A **Play for everyone** or **Only for me** prompt for a halted member is a phase F followup. Measured on the Stick 4K against a local 12.2.0 server on 2026-10-27: the phase C device check's halted-cast step loaded nothing until the claimed-play load rule, because `SetPlaylistItem` for the group's current item answers with the same playing item and `owedLoadAfter` saw no change; 14 of 14 after it; and, for the rest of a queue led by the group's video, posting it as a new queue at the group's position (every member buffers again, and other members' queued videos are replaced) and dropping it (operator, 2026-11-08).

## decision-id: syncplay-stale-membership-at-launch

**date**: 2026-10-27
**status**: accepted
**related-files**: `components/syncplay/SyncPlayManager.bs`, `components/home/Home.bs`

A SyncPlay membership the app exit leaves behind is ended at the next launch, from the app side (decision C of the SyncPlay project, app half). Home on the remote ends the app with no `Leave`, and on HTTPS through the companion plugin the session outlives the long poll, so the server keeps the member in its group. The manager writes the group as `groupId|groupName` to the user-scoped registry key `syncPlayGroup` on `GroupJoined`, removes it on `GroupLeft`, `NotInGroup` and `reset()` (which runs before sign-out clears the user), and `Home`'s first run calls `leaveStaleMembership` right after it launches the receiver, so the server's `GroupLeft` can reach the viewer as a toast naming the group. A `NotInGroup` answer (on HTTP the socket drop ended it already) says nothing. The plugin half, leaving a long-poll session whose polls went stale, shipped in the companion plugin's PR #33 (its reaper); no followup was ever filed for it here.

Ruled out: relying on the socket drop alone (true on HTTP only); posting `Leave` before the receiver starts (the answer would be lost, and the toast with it). Checked on the Stick 4K against a local HTTP 12.2.0 server on 2026-10-27: after a hard relaunch while in a group, Home's first run posted the Leave and the key was gone.

## decision-id: syncplay-one-toast-per-load

**date**: 2026-10-27
**status**: accepted
**related-files**: `components/syncplay/SyncPlayManager.bs`, `source/syncplay/syncPlayQueue.bs`

Each SyncPlay group load tells the viewer one thing, decided as its `PlayQueue` frame arrives (`syncPlayQueue.noticeForQueueFrame`) and said when the load runs (`noticeAtLoad`), because `Toast` has one slot and a second message replaces the first. The queue that answers the viewer's own join says nothing past Joined: the server sends a join to a playing or paused group its queue before any command (`WaitingGroupState.SessionJoined`), and an idle group a `Stop` first. A halted member brought back by another member's new playlist is told once, at the load, and a halt before that load stays quiet.

Ruled out: a queue in `Toast` (late, out-of-date toasts, and an app-wide timing change), severity-based replacement (both doubles were info then info), and keeping both toasts. Measured on a Stick 4K against a local 12.2.0 server on 2026-10-27: before the change, joining a playing group never showed Joined, since the RTA poll read the group-start toast within 250 ms.

## decision-id: overlay-wait-holds-keys-not-screen

**date**: 2026-10-27
**status**: accepted
**related-files**: `components/AppWaitHost.bs`, `source/utils/appWaits.bs`, `source/enums/LoadingKind.bs`, `components/JRScene.bs`

An app wait records the screen it hides apart from the screen whose keys it holds (`AppWaitHost` entries carry `hidden` and `held`; `appWaits.holding` and `cancellable` read `held`), because a pressed action whose answer is a dialog over an unchanged screen needs the keys held and Back to cancel ([ADR 0053](adr/0053-back-cancels-every-wait.md)) without the screen going blank. `LoadingKind.OVERLAY` is that kind; the SyncPlay menu's group list is its first user. A press from the overhang is held too: `holdFocus` remembers the overhang's focused node and `releaseFocus` returns to it. The overhang comes back when no wait hides a screen, and the focus when none holds the keys.

Ruled out: ending the hiding wait after the dialog shows (the page still blanks during the fetch), and a screen wait (it holds no keys, and Back on it leaves the screen). Measured on a Stick 4K on 2026-10-27: under the hiding kind the screen and overhang read opacity 0 for 90 to 430 ms while the focus stayed on the overhang icon, and a second press orphaned a wait that blanked the screen for about 64 s.

## decision-id: syncplay-icon-badge-by-shape

**date**: 2026-10-27
**status**: accepted
**related-files**: `source/syncplay/syncPlayMenu.bs`, `components/ui/button/JROverhangIcon.bs`, `components/JRScene.bs`, `source/utils/overhangRow.bs`

The cluster's SyncPlay icon tells its two states apart by shape. In a group the glyph is tinted `colorSecondary` (`JROverhangIcon.isActive`); outside one, while a group exists to join, an 18 pixel `colorSecondary` dot sits on the white glyph's top-right (`JROverhangIcon.hasBadge`, `overhangRow.BADGE_SIZE`). The server tells a session about a group only once it is a member (every `SyncPlayBroadcastType` is group-scoped, read on Jellyfin master 2026-10-27), so `JRScene` reads `/SyncPlay/List` every `syncPlayMenu.GROUPS_POLL_MS` (the interval jellyfin-web uses), on each screen and membership change and from the menu's own fetch, one read at a time and only while `syncPlayMenu.pollsGroups` holds; a failed read clears the dot. The size came from captures on a Streaming Stick 4K at 1080p on 2026-10-27 at 12, 15, 18 and 21 pixels: 12 read as a speck, 21 crowded the glyph and its focus ring.

Ruled out: the two dots jellyfin-web draws (green for groups to join, blue `primary` for in a group), because the themes have no green, a fixed color falls outside the palette a viewer can recolor, `colorPrimary` means focusable here, and two dots told apart by color alone fail WCAG 1.4.1 and merge for a viewer whose `colorSecondary` is green. A group-name chip (the epic's original status chip), because a variable-width entry in the cluster's fixed slots reopens the row alignment of #1262. The tint alone, because it cannot show groups to join.

## decision-id: syncplay-icon-follows-push-channel

**date**: 2026-10-28
**status**: accepted
**related-files**: `components/remotecontrol/RemoteControlTask.bs`, `source/syncplay/syncPlayMenu.bs`, `source/remotecontrol/remoteProtocol.bs`

SyncPlay is offered only where the server has a push channel to the Roku, because membership, commands and queue updates arrive only as pushed messages (the session socket on an HTTP server, the companion plugin's long poll on HTTPS). `RemoteControlTask` publishes `server.remoteChannelStatus`. The icon is hidden while it is unknown, so a server with a channel never flashes a disabled icon, and shown disabled when it is unavailable; a press explains that an HTTPS server needs the plugin. Measured on the public demo on 2026-10-28: a join there put the Roku in the group on the server (`GET /SyncPlay/List` listed it, and the Roku's session read `SupportsRemoteControl: false`) while the app never learned of it. The HTTPS probe retries with backoff after a transport failure or a server error, and checks again every 5 minutes after a "no plugin" answer.

Ruled out: hiding the icon without a channel, as for access None, because a viewer on two servers would see SyncPlay vanish on one with no reason; posting `Leave` when no `GroupJoined` arrives in time, because it offers the feature and takes it back and leaves the member stranded until the timer fires; and `roku-requests`' `retryCount` for the probe, because it retries at once with no delay.

## decision-id: syncplay-controls-go-to-group

**date**: 2026-10-28
**status**: accepted
**related-files**: `components/syncplay/SyncPlayManager.bs`, `source/syncplay/syncPlayHooks.bs`, `components/video/VideoPlayerView.bs`

While following a SyncPlay group, the viewer's own controls go to the server, not the node: the Play key, the OSD play-pause button, trickplay, replay, chapter skips, the media-segment button, voice and remote transport, and the OSD buttons for previous and next post `Pause`, `Unpause`, `Seek`, `NextItem` or `PreviousItem` through `SyncPlayManager.control`, and the server's command moves every member, this one included. A pause is also written locally at once (the one exception jellyfin-web makes too); a resume or a seek waits for the server. The manager's own verbs reach the player marked `fromGroup` and are applied as they are, never posted again: without the mark a group `Seek` came back as a new request and went round for good, and the load's first-frame pause paused the whole group (Stick 4K, 2026-10-28). The OK on the trick-play bar posts the scrubbed target and writes nothing to the node, and the group's `Seek` closes the bar. If no `Seek` comes within 5 s, a one-shot timer seeks to the node's own position, the one write that closes the bar without moving (a bare swallow leaves it up for good, a resume plays on under it, a play wedges the node; Stick 4K, 2026-10-28). A segment auto-skip stands down in a group, since one member's setting would move everyone, but the skip button stays and seeks the group.

Ruled out: routing transport alone and keeping scrubs, chapters and the segment button local, because a member then drifts with nothing told to the server; waiting for the server on a pause too, which reads as lag over HTTPS when the pause hold already exists; and a local seek at once to close the bar, which overlapped the group's `Seek` and froze the group in 2 of 52 scrubs (Stick 4K, 2026-11-01).

## decision-id: syncplay-one-item-group-queue

**date**: 2026-10-28
**status**: accepted
**related-files**: `components/syncplay/SyncPlayManager.bs`, `source/syncplay/syncPlayQueue.bs`, `components/video/OSD.bs`, `components/ItemGrid/LoadVideoContentTask.bs`

While following, the local queue holds the group's playing item alone: a queue update fetches that one item (`syncPlayQueue.playingEntry`), never the playlist, and the group's playlist length and playing index published by the manager give the previous and next buttons of the OSD their enabled state (`syncPlayQueue.stepBounds`). In a group the next item is the server's answer to `NextItem`, never a local advance, so the other items' metadata has no reader. The whole-playlist build cost about 1.1 s at 300 entries against 0.4 s at two (Stick 4K, 2026-10-24), and a one-item queue of an episode grew to 50 items through the following-episode append until the load skipped a stamped group item (Stick 4K, 2026-10-28).

Ruled out: fetching the rest of the playlist during playback, because nothing reads it and the queue manager has no insert-before, so items ahead of the playing one would move the position on every update.

## decision-id: syncplay-resume-from-menu

**date**: 2026-10-28
**status**: accepted
**related-files**: `components/JRScene.bs`, `source/syncplay/syncPlayMenu.bs`, `components/syncplay/SyncPlayManager.bs`, `source/syncplay/syncPlayPlayback.bs`

A halted SyncPlay member (its player left the group's item on Back) follows the group again from the SyncPlay menu, which in a group is one list in every state: **Resume with Group** while halted, then **Leave Group**, titled with the group's name and its members in the parenthetical the join rows use. `SyncPlayManager.resumeFollowing` follows again first, so the fetched queue applies, then loads the group's item as a new queue at the position the state kept while halted; `syncPlayPlayback.startPositionTicks` takes a newer `Pause` or `Seek` at its own position and estimates an `Unpause` forward, so a resume into a paused group lands where the group waits.

Ruled out: a toast-only path, which leaves a halted member with no way back short of leaving or a play of its own; deferring the control to phase F's in-player surface, since a halted member has no player on screen; and keeping the confirm dialog while following, so the menu's shape would change with the member's state.

## decision-id: feature-pages-are-the-source

**date**: 2026-10-29
**status**: accepted
**related-files**: `docs/user/features`, `scripts/lib/feature-facts.cjs`, `scripts/generate/feature-catalog.cjs`, `scripts/lint/docs-check.cjs`

Each feature users can see has one page in `docs/user/features/`, and its frontmatter (`pitch`, `since`, `server`, `plugins`, `screenshots`) is the one place its facts are written. `npm run docs:features` derives the features list in the README, the docs site's `/features/` index and `docs/feature-catalog.json` for the marketing site, and `npm run lint:docs` checks every field against the app. Feature pages are user docs, so they sit under `docs/user/`, which the docs site already builds recursively.

Ruled out: a separate root folder for features, which would need three pipeline changes on the docs site and split a user's docs in two; the marketing site keeping its own card list, which drifted (it said 99 languages; the app has 98); nested YAML frontmatter, which adds nothing: flat `key: value` lines hold every fact, and the generator reads them with no YAML library. `docs-check.cjs` loads the `yaml` package only to check that each value reads back unchanged, as the docs site's parser would read it.

## decision-id: portrait-episode-shows-parent-poster

**date**: 2026-10-31
**status**: accepted
**related-files**: `source/utils/rowItemImage.bs`, `source/home/latestRows.bs`, `components/ui/rowitem/JRRowItem.bs`

An episode in a portrait slot shows a parent poster (the server's parent image, then the series poster) and ignores the **Episode Images Next Up** setting, because a wide image would be cropped. The spoiler blur is skipped on these posters, since a poster shows no spoilers. An episode with no parent poster shows its own image, fitted rather than cropped. Rows that bypass the setting (`usesHomeEpisodeArt = false`, the extras rows) keep the episode's own image, so playlist and box set rows don't change.

Only Recently Added in TV libraries goes portrait; Next Up and Continue Watching stay wide. Ruled out: putting the series poster first, which would hide a season's own poster.

## decision-id: syncplay-settle-correction

**date**: 2026-10-31
**status**: accepted
**related-files**: `components/syncplay/SyncPlayManager.bs`, `source/syncplay/syncPlayPlayback.bs`, `source/syncplay/syncPlayOffset.bs`

After an `Unpause`, a SyncPlay member off the group corrects itself with a hold. A member more than 150 ms ahead pauses and resumes as the group reaches it, with no seek. A member more than 400 ms behind seeks past the group, pauses as it lands, and resumes as the group reaches where it stopped. The lead is 2 s, or the last seek's time plus 500 ms when that is longer. A silent seek still buffering after both of its 3 s budgets reports a stall, so the group waits. Each correction gets one more reading, so an `Unpause` costs at most two. The **SyncPlay Time Offset** setting is 0 to 500 ms, non-negative as web's field is: the server's `Unpause` leads by at least 500 ms, and at 800 ms, 8 of 8 resumes had to seek (Stick 4K, 2026-11-01).

Ruled out: a running correction loop, since nothing drifted over a steady minute (Stick 4K, 2026-10-31); a plain corrective seek, which landed 364 to 667 ms behind on the slow transcode path; a seek for a member ahead, a visible jump and freeze to fix 158 ms, while 29 no-seek holds settled within 19 ms; a fixed lead, which a slow seek outlasted; and staying silent on a slow seek, where a run went 18.8 s, 39.9 s, then 23.1 s behind for good. Recheck if a device or path shows drift growing during steady playback, or if one slow seek's long lead holds a frozen picture often.

## decision-id: syncplay-seeks-never-overlap

**date**: 2026-11-01
**status**: accepted
**related-files**: `components/syncplay/SyncPlayManager.bs`, `source/syncplay/syncPlayPlayback.bs`

A SyncPlay node never runs two seeks at once. A `Seek` due while one is in flight waits in the tracker (`heldSeek`), the newest wins, and it is written when the first lands. A hold within 500 ms of the target in flight merges into it. An `Unpause` drops a hold, and a remount or halt clears it. Two overlapping seeks froze the group in 3 to 5 of 20 rounds, and 0 of 210 after this (Stick 4K, 12.2, 2026-11-01). The cost is one more landing when a member sends a second `Seek`.

Ruled out: a watchdog that nudges a stuck node, which recovers but leaves the group frozen for seconds; and ignoring a second key press, which leaves two `Seek`s from another member freezing and stops a second Replay stepping back. Recheck if a seek outlasting its settle budget is seen overlapping a held one.

## decision-id: syncplay-slow-seek-waits-on-member

**date**: 2026-11-01
**status**: accepted
**related-files**: `components/syncplay/SyncPlayManager.bs`, `source/syncplay/syncPlayPlayback.bs`

A SyncPlay member behind the group whose last seek the tracker gave up (`trackPlayerEvent`'s `seekGaveUp`: the landing budget ran out with the node still buffering, which it reports as a stall, or without the node ever reaching `playing`; kept as `SyncPlayManager.lastSeekGaveUp`, cleared by a seek that lands and settles) does not seek to catch up: it posts a Seek to its own position, so the server brings the others to it, and the Seek that comes back finds the node where it asked (`seekIsWhereWeAre`), so the node pauses and reports Ready with no seek. Once per pause chain, so a member that keeps falling behind rewinds the group once, not every few seconds; after that the correction is skipped until a group Pause. The hold for a member ahead is unchanged. On a direct-played 100 Mbps file (Stick 4K, local 12.2 server, 2026-11-01) every seek-correction was given up at the landing budget: a frozen picture for them, a stall the whole group waited on, and the member behind anyway; with this, the group's Seek came back to the member's position, no seek was written, and the drift settled at 0 to 4 ms (a run with an injected seek the node never landed). The bar was first a 6 s time proxy (`seekOutlastsBudgets`, replaced in commit `677d6c70`): the manager records how long the tracker took to end a seek, and a real slow seek reports its target position at once so only the landing budget runs (the records show seeks timed at 3.7 s and 10.4 s recorded as about 3.1 s and 3.2 s), so that bar fired only for a seek whose position never reached the target. Ruled out: a cap on the lead alone (only a seek that landed recorded its time, so the lead was already bounded at about 6.5 s by accident, and the freeze and the stall stay); a plain skip (the member stays behind until the next command); Buffering then Ready (`WaitingGroupState.HandleRequest(ReadyGroupRequest)` answers a Ready more than 500 ms off the group's position with a corrective Seek on servers through 12.0 and after any Seek; from 12.1 a Ready with `IsPlaying` true and no position jump is accepted up to a 60 s catch-up offset, so that alternative only fails on the older lines the app still supports). Playback-rate catch-up, web's speed-to-sync, would need Roku's undocumented `Video.playbackSpeed`, which the Stick 4K and the Ultra follow for stereo AAC but a Roku Stick `3600X` ignores (measured 2026-11-03, #1316).

## decision-id: catalog-release-dates-newest-line

**date**: 2026-11-02
**status**: accepted
**related-files**: `scripts/lib/feature-facts.cjs`, `scripts/generate/feature-catalog.cjs`, `docs/dev/jellyfin-version-boundaries.yml`, `scripts/server-upgrade-tracker.js`

The feature catalog dates each feature (`sinceDate`, which the website uses to mark a feature new) from its release's heading in `CHANGELOG.md`: the line `changelog-syncer.js` writes at release, which ends with the date as `YYYY-MM-DD`. A date in frontmatter would be a second copy that drifts, and git tags are missing from a shallow checkout while `--check` must stay offline. A released `since` with no heading fails the generator and `lint:docs` rather than publishing `null`, and so does a heading format the parser no longer reads.

`newest:` in the version map is the newest Jellyfin major line JellyRock is verified on, published as `app.serverNewest`. It is a major line, so a minor release never makes it stale, and a person sets it, because a spec diff can't show JellyRock runs on a new line. So a release above it is never auto-closed as clean, and `execute --close-digest` leaves its digest open until `newest` is raised. Ruled out: reading it from `JELLYFIN_VERSION_SERVERS` (local, not committed); a full version such as 12.4 (stale at every minor release, and it reads as an upper limit); a bump step in prose only (the 12.4 digest, #1271, closed with no person, so a clean 13.0 would too).

## decision-id: video-repeat-belongs-to-queue

**date**: 2026-11-02
**status**: accepted
**related-files**: `components/manager/QueueManager.bs`, `source/utils/queueRepeat.bs`, `components/video/PlayerHostView.bs`, `components/video/OSD.bs`

Video repeat is a property of the queue being played, held beside the quality caps (`QueueManager.setRepeatMode`: kept through `set()`, forgotten by `clear()`), and never saved. Its values are the server's own `RepeatMode` words (`RepeatNone`, `RepeatAll`, `RepeatOne`), so a SyncPlay group's `PlayQueue` update and the viewer's pick in the OSD gear read the same value with no mapping. `queueRepeat.bs` holds one rule per direction, `nextIndex` and `previousIndex`, for an item that finishes and a press of the player's buttons alike: `RepeatAll` wraps, and under `RepeatOne` both play this item again, as `getNextItemInfo` in jellyfin-web and the SyncPlay server's `Next()` and `Previous()` do, so the control reads the same in and out of a group; a toast says so on the manual replay only, never on the automatic one. The gear lights up (`IconButton.isButtonSelected`, the music screen's idiom) while a gear row differs from the defaults (`playbackSettingsMenu.hasPicks`, beside the repeat labels in the gear's own module).

Ruled out: sharing the audio player's `loopMode` (a video queue would inherit a loop set on the music screen, the audio exit paths clear that field, and its words would need a mapping at the group boundary); a press that steps under `RepeatOne`, which the music screen does but web and the server do not; a badge count on the gear (says how many, not what, and a notification idiom on a settings control); a persistent repeat glyph in the OSD bar (the bar holds controls, not status). The operator chose `queue` over `shared`, then `replay` over `step` (project `2026-10-syncplay`, phase F step 2, 2026-11-02).

## decision-id: signed-out-guard-refuses-strays

**date**: 2026-11-02
**status**: accepted
**partially-supersedes**: sign-in-lands-on-home (the guard's redirect to `/login`)
**related-files**: `components/auth/AuthManager.bs`, `source/loginRouter.bs`, `components/login/UserSelect.bs`

The auth guard (`AuthManager.canActivate`) refuses a guarded route requested while signed out, and the viewer stays on the sign-in screen they are on. Sign-in always starts on the user picker, even when the server lists no users and none are saved here: `resolveUser()` returns `users` with an empty list, and `onLoginBack()` and `finishLogin()`'s fallback return there. The session ends only through `user.Logout()`, whose callers all route to a pre-login screen, so a signed-out guarded request is always a stray and the viewer is already signing in. The redirect to `/login` skipped the user picker, where Quick Connect has lived since #466, and, going by the code, could land on a sign-in screen with no server saved.

Ruled out: redirecting to `/users` with `UserSelect` fetching its own list, which still moves the viewer, is still wrong with no server and adds a second list builder; and refusing, then running `reenterLogin()` on the main thread, which pulls a viewer typing a password back to the picker. Recheck if the app ever signs a user out mid-session (on a 401, say): that viewer is on a guarded screen, and a refusal would strand them there, so that path needs its own route to sign-in.

## decision-id: remux-overflow-reencode-retry

**date**: 2026-11-03
**status**: accepted
**related-files**: `components/video/VideoPlayerView.bs`, `components/ItemGrid/LoadVideoContentTask.bs`, `source/utils/playbackRetry.bs`, `source/utils/hlsMaster.bs`, `source/utils/playbackReport.bs`

A `buffer:loop:` error on a transcoded HLS stream (Live TV aside) retries once with the video re-encoded (`AllowVideoStreamCopy = false`), because a copied video can only be cut at the source's keyframes and segment length cannot bound it. Measured 2026-11-03 on a Roku Ultra against a 12.2 server: a 140 Mbps HEVC source with keyframes 8.34 s apart asked for 1 s segments and got a 165 MB one, against a 31.6 MB buffer. The retry lists HEVC first, so a server that encodes HEVC keeps 4K. A default server (`AllowHevcEncoding` off) encodes 4K H.264 instead, which froze in buffering on the Ultra (Roku documents AVC to level 4.2), and a width limit in a codec profile caps every codec, not H.264 alone. So the retry's load reads the master playlist's `CODECS` and `RESOLUTION` and asks once more at 1080p for H.264 above it, or for a source above 1080p whose playlist cannot be read; with it, the same source played 7 s after the retry. A retry's flags then last for the rest of the version's playback: every audio, subtitle or gear reload carries them, and only a version switch resets them. The server still allows direct play when it may not copy the video (`MediaInfoHelper`), so a re-encode that dropped an earlier forced transcode could be offered the direct play that had failed, and the retries could cycle. Live TV is left out until a live overflow is measured: a live re-encode would need its own 1080p check, and the playlist read skips live loads, whose second `PlaybackInfo` opens a second stream.

Ruled out: a progressive MKV remux (reverted 2026-04-27: no duration, so no scrubbing); always capping the retry at 1080p, which loses 4K on servers that encode HEVC; HEVC first alone, which still stalls on default servers; starting each reload without the retry's flags, which repeats a recovered failure on every track or gear change; and choosing the retry from bitrate before playing, since the client cannot see keyframe spacing and a 55 Mbps short-GOP remux plays as copied. To re-evaluate: if Jellyfin gains per-codec resolution limits, or reports the encoder it will use.

## decision-id: syncplay-group-repeat-rides-queue

**date**: 2026-11-03
**status**: accepted
**related-files**: `components/syncplay/SyncPlayManager.bs`, `source/syncplay/syncPlayQueue.bs`, `source/syncplay/syncPlayHooks.bs`, `source/utils/playbackSettingsMenu.bs`, `components/video/OSD.bs`

In a SyncPlay group the group's repeat mode is written onto the local queue: `SyncPlayManager.syncGroupModes` copies each `PlayQueue` update's `RepeatMode` to `QueueManager.setRepeatMode` while the queue holds the group's item (and `applyQueue` does as it sets the queue), then publishes and tells the player `queuechanged`, so an open OSD reads again. The OSD, the gear's tint and the step buttons keep one holder in and out of a group, which `video-repeat-belongs-to-queue` chose the mode's words for. A pick while following goes to the server (`control({ kind: "repeat" })`) and comes back as the update that writes every member. Published first, told after: the OSD reads the group's modes off `sync` as it refreshes, and told first it read the modes from before the update (RTA, Stick 4K, 2026-11-03).

Ruled out: a published `sync.repeatMode` the OSD reads only while following, which leaves two readers to keep in step and a race between them after a leave. The shuffle mode stays the group's alone (`sync.shuffleMode`): no local video shuffle exists to mirror into. The operator chose `mirror` over `sync-field` (project `2026-10-syncplay`, phase F step 2, 2026-11-03).

## decision-id: syncplay-offset-applies-at-pick

**date**: 2026-11-03
**status**: accepted
**related-files**: `components/syncplay/SyncPlayManager.bs`, `source/syncplay/syncPlayPlayback.bs`, `source/utils/playbackSettingsMenu.bs`

A SyncPlay Time Offset picked in the player's gear takes effect at once. The pick sends a `timeOffset` control that arms the drift check with a bar of its own, `PICK_CORRECTION_MS` (50 ms either way), so a member behind seeks ahead with a "Syncing with the group" toast and one ahead holds, without waiting for the next `Unpause`. Normal drift keeps the resume bars (150 ms ahead, 400 ms behind), so the drift reading's own noise never seeks.

The bar is half the gear's 100 ms step (`playbackSettingsMenu.TIME_OFFSET_STEP_MS`; a unit test pins the two), halfway between the reading's noise and one step. Settled readings ran from −8 to +2 ms and one step read 74 to 106 ms (Stick 4K, 12.4 server, 2026-11-04), so every step starts a correction and noise alone never does. The drift reading uses the notified `Video.position`, so a step down crosses the bar only while that reading's phase error after the last resume is under 50 ms. Readings after resumes and seeks sat 49 to 73 ms off in some runs (Stick 4K, 2026-11-04), and whether that is the node or the reading is an open question. A value between the steps is typed in Settings and applies at the next resume. A pick promises a correction, not a landing inside the bar: a seek resumes a little late (one landed about 55 ms behind in the same run). The gear's label shows the offset alone, so the drift is published per position in RTA builds only. The cost is the seek's frozen picture when the offset is raised (2.1 to 2.6 s on a Stick 4K, measured 2026-10-31).

Ruled out:

- Applying the pick at the next resume, which made a change seem to do nothing.
- The resume bars for a pick, which left any raise under 400 ms uncorrected.
- A bar equal to the step (the first version), which corrected 1 of 10 one-step raises in the 2026-11-04 run.
- A 200 ms step, which leaves three choices to tune by ear.
- Matching playback speed, deferred to #1316.

50 ms steps were first ruled out as sitting at the reading's noise. The 2026-11-04 noise allows them (a 25 ms bar would keep about 15 ms of margin), so they stay open if 100 ms proves too coarse by ear. The operator chose `midpoint` over `coarser` (2026-11-04).

## decision-id: syncplay-leave-ends-group-repeat

**date**: 2026-11-03
**status**: accepted
**related-files**: `components/syncplay/SyncPlayManager.bs`, `components/manager/QueueManager.bs`, `source/utils/queueRepeat.bs`

When following ends, by a halt or a leave, the repeat a SyncPlay group wrote onto the local queue goes off (`SyncPlayManager.releaseGroupRepeat`, from `haltFollowing` and `leaveLocally`), then the manager publishes and tells the player `queuechanged` so an open OSD reads it again. The queue records who set its mode (`QueueManager.setRepeatMode(mode, by)`, with `queueRepeat.BY_VIEWER` or `BY_GROUP`; `set()` keeps the setter and `clear()` forgets it), and `releaseRepeatMode(BY_GROUP)` turns the mode off only while the group still holds it. So a mode the viewer picked after a halt, or a new local queue, keeps its own, and a follow again writes the group's mode back (`applyQueue`). Once following ends, what plays is the viewer's own, and jellyfin-web restores its own queue on leave, so a group's mode never carries into local playback.

Ruled out: deciding by whether the queue's current item is the group's (the first version). It kept the group's repeat after a halt, missed a queue still on the group's previous item after a failed load, and wiped a halted viewer's own pick at leave; all three were reproduced as failing unit tests (Stick 4K, 2026-11-04). Also ruled out: a boolean on the manager, which can't see a `clear()` and so could write onto a queue it never touched. The operator chose `owner` over `flag` and `proxy` (2026-11-04).

## decision-id: syncplay-duplicate-restart-absorbed

**date**: 2026-11-03
**status**: accepted
**partially-superseded-by**: `syncplay-restart-pause-at-start` (when the ready branch ends)
**related-files**: `components/syncplay/SyncPlayManager.bs`, `source/syncplay/syncPlayQueue.bs`

A `NextItem` or `PreviousItem` update whose playlist id is unchanged reloads nothing when it finds this member still loading that restart or ready at its start before the group's `Unpause` (`syncPlayQueue.restartAbsorbed`). While loading, the `Ready` at the load's end answers both; when the `Ready` already went out, it is sent again, because the server started a new wait. Under `RepeatOne` the server's `Next()` keeps the index and bumps `LastChange`, and drops a duplicate only by `PlaylistItemId` (`WaitingGroupState` and `PlayQueueManager`, read 2026-11-03), so two members pressing next restarted the group twice. Reproduced on a Stick 4K against a 12.2 server: a second `NextItem` sent while the Roku loaded the first restart reloaded the item twice, and once with this. Two frames arriving together never showed it, since the newer fetch supersedes the older.

## decision-id: hls-transcodes-ts-only

**date**: 2026-11-03
**status**: accepted
**partially-supersedes**: `audio-profile-documented-and-reported` (its ruled-out "dropping the `fmp4` transcode profile")
**related-files**: `source/utils/deviceCapabilities.bs`

The device profile offers one HLS video transcoding profile, `ts`; the `mp4` (`fMP4`) one is gone. Roku's media spec lists TS as the only HLS chunk format that may mux audio and video ("muxing audio and video not supported for CMAF"), and Jellyfin's `fMP4` HLS puts both tracks in the same fragments, so video plays and audio never starts. Measured 2026-11-03 against a 12.2 server on a Streaming Stick 4K, a Roku Ultra `4850X` and a Roku Stick `3600X`: every `fMP4` variant tried (AAC copied or re-encoded, stereo or 5.1, H.264 or HEVC) reported `audioFormat` none with the audio clock at 0, while TS with AAC played with sound. With TS only, the AAC 5.1, AC3 5.1 and EAC3 5.1 titles that were silent in `fMP4` on the Stick 4K play AAC in TS; the Ultra is unchanged.

Array order was not enough: from 10.8 the server ranks profiles by video and audio fit and uses order only to break a tie, so the `mp4` profile's longer audio list (`alac`, `flac`, `opus`) won whenever it fit the source better. #573 (stereo) and #1079 (copied DTS) were this one cause, patched per trigger. The older note kept `fMP4` for Dolby Vision; on the Ultra the Dolby Vision 8.1 remux was already TS (`-hls_segment_type mpegts`, video copied, `eac3` with sound), and nothing in the server or the profile sends Dolby Vision to `fMP4`. Ruled out: equalizing the two audio lists so the tie goes to TS, which still routes HEVC and some sources to `fMP4`. To re-evaluate: if Roku's spec gains muxed CMAF, or Jellyfin serves `fMP4` HLS with audio and video in separate tracks.

## decision-id: playable-default-audio-track

**date**: 2026-11-03
**status**: accepted
**related-files**: `source/utils/streamSelection.bs`, `source/utils/deviceCapabilities.bs`

With "Play default audio track" on, a default track this Roku cannot direct-play (TrueHD, for one) gives way to a same-language, non-commentary track it can play, with no fewer channels than the viewer would get from the default once the server converts it: the least of its channels, the device maximum and `SURROUND_TRANSCODE_MAX_CHANNELS` (6), because the server's `eac3` and `ac3` encoders stop at 5.1. So a 7.1 default gives way to a 5.1 track even on a 7.1 system, and a playable 7.1 track still beats a 5.1 one; `playableAlternativeToDefault()` decides. The 5.1 limit is read from Jellyfin 12.2's source (`_audioTranscodeChannelLookup`), not measured on a 7.1 system. The server converts an unplayable default anyway, and a playable track lets the video direct-play or copy, which avoids remuxing long-GOP 4K sources at all. Measured 2026-11-03 on a Roku Ultra: a 4K HDR10 file with a TrueHD default and an `AC3` 5.1 track went from a remux to `PlayMethod: DirectPlay ... Reasons: 0`. A playable default is kept, so a playable AAC 2.0 default still beats an `AC3` 5.1. Ruled out: leaving the choice to the server, which converts the audio and can lose the original video; a setting for it, which most viewers would never find.

## decision-id: audio-description-never-auto-picked

**date**: 2026-11-04
**status**: accepted
**related-files**: `source/utils/streamSelection.bs`

Commentary and audio-description tracks stay out of the automatic audio pick while the file has another track (#500, `isHiddenFromAutoPick()`), so a stereo narration track can't win on channel count. Audio description is the main track for blind and low-vision viewers, so it is kept where its viewer has asked for it: the file flags it default and "Play default audio track" is on, or the Roku's Audio Guide (screen reader) is on, when it ranks like a main track. The swap in `playableAlternativeToDefault()` replaces a default only with a track of the same kind and never with commentary. Detection is by title only ("description", "descriptive" or "described" anywhere, or "AD" as a capitalized whole word): Jellyfin 12.2's media probe sets `IsHearingImpaired` from the `hearing_impaired` disposition ffmpeg reports and never reads `visual_impaired`, so `MediaStream` carries no audio-description flag. Ruled out: hiding audio description in every case, which made a viewer who flagged it default in their own files pick it for each video; hiding it only in the swap, since the channel ranking could already pick it by accident; and preferring it whenever Audio Guide is on, since some screen-reader users don't want narration. Re-evaluate if Jellyfin adds an audio-description flag, or if viewers ask for a setting to prefer it.

## decision-id: transcode-codec-follows-server

**date**: 2026-11-04
**status**: accepted
**related-files**: `source/utils/deviceCapabilities.bs`, `source/utils/serverCapabilities.bs`, `source/api/items.bs`, `components/ItemGrid/LoadVideoContentTask.bs`, `components/home/Home.bs`

A transcode of a source above 1080p never comes out as H.264 above `1920x1080`, and lists HEVC first only when the server's own settings say it encodes HEVC in hardware. Roku decodes H.264 only up to `1920x1080`: measured 2026-11-04 on a Roku Ultra, direct 4K H.264 files fail with "Image width too high", 4K H.264 re-encodes at 24 and 30 fps and 15 and 40 Mbps never leave buffering, and through the app the player sits at "play" position 0 with no error; a 1080p re-encode plays. A server that does not encode HEVC (Jellyfin's default) re-encodes such a source to 4K H.264, so the load reads the master playlist and asks again at 1080p when it declares H.264 above the ceiling (`capH264Resolution`). When the playlist cannot be read, the re-encode retry still caps a source above 1080p, while a first request keeps its answer: it may be copying the video, and a cap would turn a 4K copy into a 1080p re-encode. The server's encoding settings are readable by any signed-in user (`GET /System/Configuration/encoding`, every version from 10.7.7 to master), so HEVC first follows them: with `NVENC` and HEVC on, a 4K HDR re-encode played at 4K; with software HEVC on, `libx265` ran at 0.54x to 0.74x and a 1080p HDR re-encode stalled, where H.264 plays. Home reads these settings at each sign-in (`Home.checkServerCapabilities`), and a video load reads them only while still unread, so every play follows them from the start without waiting on them. Live TV takes the same rule only when the channel item lists its video stream: an `M3U` channel lists no media streams before it opens (seen on 10.9.11 and 12.4), so it keeps H.264 first. A reply without `HardwareAccelerationType` reads as `none` and is stored: measured 2026-11-05 on fresh servers after the setup wizard, 10.7.7, 10.8.13 and 10.9.11 leave the field out while 10.10.7 sends `none`, and the dashboard of 10.7 to 10.9 saves its None as an empty value and reads a missing one the same way. The playlist check runs only for a load that plays the server's transcode (`playsServerTranscode`). It does not run when the device plays the upstream link, or when the viewer's level override tries direct play (`triesDirectPlayOverLevel`). The override is decided first, because Jellyfin combines every failing condition's reason, so a 1080p answer for a 4K source adds `VideoResolutionNotSupported` and turned the override off. A re-encode recorded on 2026-11-03 as playing 4K H.264 was a misread: the probe read the player's state, and its position never moved.

Ruled out: a width limit on the H.264 codec profile (Jellyfin applies it to every codec, which would also stop 4K HEVC copies); HEVC first for every source (stalls on software HEVC servers); trying HEVC on software servers and falling back on a stall (a server fast enough still pays for it in its other work); capping a first request whose playlist cannot be read (it would downgrade a 4K copy to a 1080p re-encode); keeping Live TV on H.264 first (a 4K channel that lists its video stream, on a hardware HEVC server, would come out as 4K H.264 with no playlist check to catch it; a channel that lists none still does, followup `live-4k-h264-no-1080p-check`); remembering a failed settings read for the session (no evidence of lasting failures, and one network blip would keep H.264 first all session); letting the override ignore a resolution reason the cap added (fragile, and it could direct-play a source truly beyond the device). To re-evaluate: if Jellyfin gains per-codec resolution limits.

## decision-id: hls-playlist-byte-budget

**date**: 2026-11-04
**status**: accepted
**related-files**: `source/utils/deviceCapabilities.bs`, `components/ItemGrid/LoadVideoContentTask.bs`

The HLS playlist is sized against Roku's byte limit from the server's own `TranscodingUrl`, not against an entry count. Measured 2026-11-04 with synthetic playlists on a Streaming Stick 4K (Roku OS 15.3.4) and a Roku Ultra (16.0.4): 4,188,113 bytes plays and 4,200,113 fails with `mpr playlist file is too large` on both, and 40,000 short entries play, so the limit is 4 MiB of text. Jellyfin repeats the whole request query in every entry (about 1,060 bytes with a TV that reports HDR), so the old 5,000-entry cap let Knives Out (2 h 10 min) reach 4,272,699 bytes and fail; with the budget it asks again at 3 s segments, 2,767,739 bytes, and plays copied. The profile's range type lists also lose the values they repeated. Ruled out: a fixed per-entry size guessed before the request (too cautious on an SDR TV, wrong when the URL grows); removing the repeats alone (a 2.5-hour film still fails). Shortening entries further and playing a film in parts are #1321.

## decision-id: reencode-bitrate-checked-from-session

**date**: 2026-11-04
**status**: accepted
**partially-superseded-by**: `syncplay-reload-reports-its-start` (its SyncPlay group skip)
**related-files**: `components/video/VideoPlayerView.bs`, `source/utils/reencodeCheck.bs`

A re-encode the server runs above the buffer bitrate is found from the server's own session and restarted once with the cap. Jellyfin copies video only when the requested bitrate is at or above the source's, so the request keeps a high bitrate for a source above the cap, and a server that cannot copy re-encodes at it: measured 2026-11-04 on a Roku Ultra with `NVENC`, 4K HEVC re-encodes at 140 Mbps with 1 s segments never left buffering, at 95 Mbps and below they played. The session's `TranscodingInfo` says whether the video is copied and at what bitrate; a 120 Mbps re-encode was restarted at 94.7 Mbps and played, and an 89 Mbps copy was left alone. The first read comes 1 s after the stream reaches the player and repeats each second while the session shows nothing to judge, eight reads at most. It was 4 s with one repeat until 2026-11-16, when a Streaming Stick 4K against Jellyfin 12.4.0 showed the encode on the session 1.5 s into a SyncPlay group's wait, and the group waited through the rest. The restart is the re-encode retry (`retryPlayback(PlaybackErrorRetry.REENCODE_VIDEO)`), which keeps the resume point of a stream that never played. Its flag stays for the rest of the version's playback (`retryFlagsWith`), so every later reload of that version, an audio, subtitle or quality pick included, also asks for a re-encode and runs no check: a load has a cap only when even its shortest segment overflows the buffer at the source bitrate, so a copy would overflow too. Skipped in a SyncPlay group, where the reload's Ready would carry position 0. Ruled out: predicting the server's copy decision before the request (it repeats server rules that differ by version); always applying the cap (every source above about 86 Mbps would be re-encoded, copies included).

## decision-id: playing-stall-shares-buffer-window

**date**: 2026-11-04
**status**: accepted
**related-files**: `components/video/VideoPlayerView.bs`, `source/utils/bufferStall.bs`

A player that reports "playing" while its position does not move counts as a stall after the same 30 s window as a buffering stall, and takes the same exits: the error dialog for a movie or episode, the restart rule for Live TV. Seen 2026-11-04 on a Roku Ultra: a 4K H.264 re-encode sat at "play" position 0 with no error; with the check, the player stopped 31 s later, and a normal remux played 52 s without a false stall. Ruled out for now: retrying one step down the transcode ladder before the error, since nothing yet shows a lower step rescues a server too slow for the stream.

## decision-id: dovi-invalid-hdr10-direct-play

**date**: 2026-11-04
**status**: accepted
**related-files**: `source/api/items.bs`, `source/utils/deviceCapabilities.bs`, `source/utils/transcodeCause.bs`

An HEVC video Jellyfin marks `DOVIInvalid` (Dolby Vision profile 8 or 10 with an out-of-spec base-layer compatibility ID) direct-plays when the file is MKV, it carries the HDR10 color tags (`bt2020nc`, `smpte2084`, `bt2020`) and the display takes HDR10: `allowHdr10DoviInvalid()` adds `DOVIInvalid` to that request's HEVC `VideoRangeType` list, before the choice to list HEVC first reads it, and `isDoviRemuxCandidate()` leaves it out of the remux, since a remux cannot make it play as Dolby Vision. Servers before 10.11 call the same stream `DOVIWithHDR10`, so `isDoviRemuxCandidate()` also leaves a stream out by its own fields (`isOutOfSpecHdr10Dovi()`: profile 8 or 10 with a profile and compatibility ID other than 8.1, 8.2, 8.4, 10.0, 10.1, 10.2 and 10.4, and the HDR10 tags), and it direct-plays there with no range-list change. The playback report asks the same `isDoviRemuxCandidate()` (`causedByPreserveDovi()`), so it blames Preserve DoVi only when the request applied it. Measured 2026-11-04 on a Roku Ultra: a profile 8 file with compatibility ID 6 and HDR10 tags went from a remux that stopped with `mpr playlist file is too large` to direct play from MKV, on 10.9.11, 10.10.7, 10.11.11 and 12.4 servers. Only MKV: measured 2026-11-05 on a Roku Ultra (`4850X`, Roku OS 16.0.4) on a TV that shows Dolby Vision, against 10.11.11, a 2-minute clip of such a file direct-played from `mp4` played in Dolby Vision mode (`hdrModeStr` `dolby_vision`) when tagged `hvc1`, and was refused (error -5, `invalid DV entry=dvh1`) when tagged `dvh1`. Limited to MKV, the server converts both, leaving the Dolby Vision out for a request that lists it, and they played as HDR10 with the video copied. On 10.9 and 10.10 the same `mp4` file reads `DOVIWithHDR10` and still direct-plays, as before this change; not measured. Ruled out: advertising `DOVIInvalid` for every request on an HDR10 display, as jellyfin-web does on the smart-TV platforms it found play the HDR10 fallback, which would also direct-play `DOVIInvalid` files whose color tags don't match; leaving the remux; the same rule for AV1, since no AV1 file of this kind was played on a Roku, and a Roku that decodes AV1 direct-plays it from MKV; and allowing it for every container, or for other files only when the device lacks Dolby Vision, which was not tested on a TV that shows HDR10 but not Dolby Vision. Re-evaluate if a `DOVIInvalid` file with HDR10 tags shows wrong colors on a Roku, or if Jellyfin changes what it marks invalid.

## decision-id: dvh1-profile8-repackaged

**date**: 2026-11-05
**status**: accepted
**related-files**: `source/api/items.bs`

A Dolby Vision profile 8 `mp4` file whose video is tagged `dvh1` is repackaged by the server, not direct-played: `refuseDvh1DolbyVision()` removes every Dolby Vision type from that request's HEVC `VideoRangeType` list, after the choice to list HEVC first, which still counts the source as HDR the display takes. Roku refuses a `dvh1` sample entry with a profile 8 configuration. Measured 2026-11-05 on a Roku Ultra (`4850X`, Roku OS 16.0.4) against 10.11.11: a `dvh1` copy of a valid 8.1 `mp4` file failed with error -5, `invalid DV entry=dvh1 cfg=dvvC profile=8`, while the same video tagged `hev1` direct-played in Dolby Vision. With the rule, 10.9.11, 10.10.7, 10.11.11 and 12.4 all answered with a copy of the video into HLS, and on 10.11 it played in Dolby Vision mode, because the Dolby Vision data stays in the video. Ruled out: a `VideoCodecTag NotEquals dvh1` codec condition, since the server's conversion then kept `dvh1` and the Dolby Vision box; and a convert-and-retry fallback after the failed start, since it would ask for that same stream and could not avoid the failure. Not covered: servers before 10.9, which have no range types; `dvhe`-tagged files; a TV without Dolby Vision. Re-evaluate if Roku starts playing `dvh1` profile 8 entries, or if a converted stream fails.

## decision-id: hls-cap-judges-shown-variant

**date**: 2026-11-05
**status**: accepted
**related-files**: `source/utils/hlsMaster.bs`, `components/ItemGrid/LoadVideoContentTask.bs`

The 1080p cap check (`capH264Resolution()`) judges the first variant of the server's HLS master playlist that the display shows, not the first variant listed: `hlsVariantShown()` counts a `PQ` variant only when the device profile's HEVC `VideoRangeType` list has `HDR10`, `HDR10Plus` or `DOVI`. An `HLG` variant always counts, because the Roku plays one on a display without HDR: measured 2026-11-06 on a Streaming Stick 4K whose list was `SDR|DOVIWithSDR`, against Jellyfin 12.4 with default encoding, a 4K Dolby Vision 8.4 clip (HLG base layer, AAC) played its 4K HEVC `HLG` copy to the end, where hiding that variant made it a 1080p H.264 re-encode. A plain HLG file's playlist listed no `HLG` variant with either default or hardware HEVC encoding, so only Dolby Vision 8.4 sources reach that rule. The list is built from what the display shows, as the request's is, without the request's per-file changes. It caps when that variant is H.264 above 1080p, or when the display shows none and the source is above 1080p, since a 1080p cap cannot change a smaller source's answer. With no range list (a server before 10.9) every variant counts. The list is built only when the playlist has a `PQ` variant (`hlsMasterNeedsRangeList()`); the build measured 48 to 51 ms per load on the Stick, 2026-11-06. Measured 2026-11-05 on a Streaming Stick 4K on a display without HDR, against Jellyfin 12.4: two 4K Dolby Vision MKV files whose playlists listed HEVC `PQ` before 4K H.264 failed with "all streams filtered" and now play as 1080p H.264. Measured 2026-11-06 on a Roku Ultra (Roku OS 16.0.4) with an HDR TV on, whose list has `HDR10`, against Jellyfin 12.4 with default encoding: a 4K HDR10 file counted its `PQ` variant as shown, was not capped, and played its 4K HEVC copy. Ruled out: capping whenever any variant is 4K H.264, which on an HDR TV turns a playable 4K HEVC copy into a 1080p re-encode; and asking with video copy off whenever the display lacks the source's HDR, a second rule about copying for every HDR file on an SDR display. Re-evaluate if a Roku plays a variant whose range its display cannot show, if a Roku stops playing an `HLG` variant on a display without HDR, or if the server stops listing a `PQ` variant for an SDR range list.

## decision-id: syncplay-halted-play-confirm

**date**: 2026-11-06
**status**: accepted
**partially-supersedes**: `syncplay-play-handed-to-group` (a halted member's play is held for a confirm instead of posted at the press)
**related-files**: `components/syncplay/SyncPlayManager.bs`, `components/JRScene.bs`, `source/syncplay/syncPlayQueue.bs`, `source/utils/appWaits.bs`

A halted SyncPlay member's video play, a cast included, replaces what the whole group watches, so it asks first. The video the group is playing is the exception: a play of it asks nothing and catches the member up (`syncplay-play-handed-to-group`). `SyncPlayManager.claimPlay` holds it (`m.heldClaim`, published as `playHeld`) and `JRScene` shows a confirm dialog with **Cancel** focused and **Play for Everyone** beside it. While it asks, the press's start is paused (`appWaits.pause`): the screen the viewer pressed Play on shows behind the dialog, no spinner runs and the start's time limit stops. Confirmed, the start resumes and becomes a claim: the member follows again (`SetIgnoreWait`) and the play is posted, unless the group moved to that video while the dialog was open (a step or a jump, which leave the hold in place). `confirmPlay` asks `syncPlayQueue.isGroupsPlayingItem` again and catches up instead, since a post would start the video over for every member. Canceled, the start fails as for a refusal and nothing plays, and a cast's opening title is cleared with it (`QueueManager.onPlaybackStartEnded`), so the next player does not toast it. Any other end fails the start and clears `playHeld`, which closes the dialog: the start ending, a newer press, a leave, a refusal, or another member's new playlist, whose pick then stands. Only the dialog asking about the current hold acts on its answer. A cast over the player while this Roku follows the group is not a halted member's play: it goes to the group as the viewer's own press (`syncPlayQueue.castGoesToGroup`, from `JRScene.onDeepLinkResolved`), and the group's answer reloads the player in place. The springboard route used to tear the player down first, which halted the member and made the cast ask (`syncplay-menu` RTA, Stick 4K, local Jellyfin 12.4.0, 2026-11-07).

Ruled out: an "Only for me" button that plays on this Roku while staying halted (operator, 2026-11-06). The confirm already stops the accidental takeover it was meant for, nobody has asked to watch alone while in a group, and another member's new playlist would replace the private video partway through, since `onQueueUpdate` brings a halted member back. Reconsider when a viewer asks to watch something alone while staying in a group. Also ruled out: telling a cast apart from a press (a marker threaded from the deep-link seam through the queue, and the person casting is usually in the room), and "Leave and play" (it waits on the server's `GroupLeft` and needs a timeout path).

## decision-id: rta-restore-outside-tree

**date**: 2026-11-07
**status**: accepted
**related-files**: `scripts/rta-run.js`, `scripts/rta-restore.js`, `scripts/lib/process-group.js`, `scripts/lib/restore-takeover.js`, `tests/rta/lib/registry.js`, `tests/rta/setup/global-setup.js`

`rta-run.js` hands every registry restore to `rta-restore.js --takeover`, started through `spawnOutsideTree()`. That launcher exits at once, so the helper leaves the runner's process tree. Claude Code's task stop signals every descendant of a task, detached ones included, then kills them about 1.4 s later (measured 2026-11-07). A restore takes far longer, so one running in the runner or any child of it was always cut off. The helper adopts the snapshot's `ownerPid`, so `device:status` and the next run see the run as in progress. It waits for Vitest's group to exit, restores, relaunches the channel, and releases the lock if the runner is gone. A second signal abandons the restore and kills the helper, unless it arrives within 500 ms of the first: then it is the same stop delivered twice (npm forwards `SIGINT` and `SIGTERM` to a script that bash runs in place of the shell), and `interruptGate()` ignores it.

Rejected: a rule to stop runs with `kill -INT` (it relies on every agent remembering it), a plain detached child as in `measure-devices.js` (the task stop kills it too), and, for the repeated signal, letting only `SIGINT` abandon (a Ctrl-C under bash still arrives twice). Check this again if a tool starts killing by session or control group instead of by process tree: the double fork would no longer escape.

## decision-id: report-every-10s-while-paused

**date**: 2026-11-07
**status**: accepted
**related-files**: `source/utils/playbackCheckIn.bs`, `components/video/VideoPlayerView.bs`, `components/mediaPlayers/AudioPlayer.bs`

Both players report playback every `playbackCheckIn.REPORT_SECONDS` (10 s) while a stream is open, paused or playing, as Jellyfin Web does (its `playbackmanager.js` stops its 10 s progress timer only on stop or a change of item). This replaces the 60 s paused interval #1282 chose against the 5-minute idle-session limit. That choice missed a second server rule: Jellyfin kills an HLS transcode that gets no ping for 60 s and deletes its segments (`TranscodeManager.OnTranscodeKillTimerStopped`). Reports ping it, and so do the server's own every-second copies, but the copies stop once a pause is held, and a paused Roku with a full buffer requests no segments. Measured 2026-11-07 on Jellyfin 12.4 (Streaming Stick 4K): with the 60 s interval the transcode was killed 60.001 s after a pause and resuming needed two ffmpeg restarts; with 10 s, a 3-minute pause kept it and resumed with none.

Ruled out: a separate `POST /Sessions/Playing/Ping` every 30 s while paused, which adds a second mechanism beside the reports and picks an interval with no evidence behind it, where the reference client's 10 s has years of use. Re-evaluate if Jellyfin changes the transcode kill timer or stops its auto-progress copies.

## decision-id: restart-once-on-server-segment-failure

**date**: 2026-11-07
**status**: accepted
**related-files**: `source/utils/playbackRetry.bs`, `source/utils/playbackErrorInfo.bs`, `components/video/VideoPlayerView.bs`

When Roku gives up on a stream because the server keeps failing its segment requests (`-5`, `no valid bitrates`, `errorInfo.source` `buffer:loop:demux`, `dbgmsg` with `Errors seen on all bitrates` and `last_err:<code>`), a stream that has played is restarted from its position (`PlaybackErrorRetry.RESTART_STREAM`). The restart re-arms 60 s of clock time after the restarted stream first reaches playing. So a restart that fails before its first frame ends in the dialog. A later failure can get another restart, because Roku reports a failure some time after the server's last failed answer: a server that fails now and then costs a short wait to buffer each time, never a fast loop. The dialog names the server instead of the `-5` mapping, which said the device can't play the format: it gives the HTTP status, or, for a code of Roku's own (961, 950, none documented), only that the server stopped sending the video. Jellyfin starts a new ffmpeg on the next segment request once the old one has exited (`GetCurrentTranscodingIndex` returns null for an exited job), but Roku can stop asking after one failed answer, so the client's restart is what recovers the stream. Measured 2026-11-07 on a Streaming Stick 4K against Jellyfin 12.4 through a proxy failing segments: four 404 answers recovered with one restart and no dialog; 404 answers that never stopped ended in the dialog after one restart. Measured 2026-11-08 on a Streaming Stick 4K (Roku OS 15.3.4) against Jellyfin 12.4, by killing the server's ffmpeg and deleting its segments until the player reacted: twice the server answered one segment request with 500 (`FFmpeg exited with code 255`), Roku sent no further segment request, and 120 s later gave up with `last_err:950`. Both restarts played on from the same position (198 s, then 382 s); the second followed a failure that began 64 s after the restarted stream reached playing. A Live TV channel whose ffmpeg was killed ended as `finished` and took the existing Live TV restart, so it never reaches this path.

Ruled out: the official Roku client's approach of restarting from the current position on any mid-play error, up to 3 times, which hides a server that keeps failing; showing the dialog at once, which gives up with video buffered when the server could recover; and a cap on restarts per playback, which would show a dialog where a restart would have worked. Re-evaluate if Roku documents this error or its own `last_err` codes, or changes how long it waits before giving up.

## decision-id: syncplay-reload-reports-its-start

**date**: 2026-11-08
**status**: accepted
**partially-supersedes**: `reencode-bitrate-checked-from-session` (its SyncPlay group skip)
**partially-superseded-by**: `syncplay-reload-starts-where-group-is` (the node loading at its own position, and the Ready at the estimate)
**related-files**: `source/syncplay/syncPlayPlayback.bs`, `components/syncplay/SyncPlayManager.bs`, `components/video/VideoPlayerView.bs`, `source/utils/reencodeCheck.bs`

While following a SyncPlay group, a reload in place (an audio, subtitle or quality change, a version switch, a retry, the stream restart, the re-encode check's restart) tells `SyncPlayManager`, once the stream has played, before the player writes `stop` (`VideoPlayerView.reloadInPlace()`, event `reloaded`), and the tracker treats it as a load: `Buffering` at once, the first frame paused, one `Ready`. That `Ready` carries the group's own position (`syncPlayPlayback.groupPositionTicks()` over `clockReference()`), which is where the server paused the group for the `Buffering`, whenever the node reads more than 500 ms below it, as at a late join, which a node still reading 0 at its first frame always does; with no clock reference (this member reported `Buffering`) it carries the player's reading, where the group waits. The group's paused state stays, unlike at a mount, and a correction or held seek on the old stream is dropped. The re-encode check runs in groups again. Measured 2026-11-08 on a Streaming Stick 4K (Roku OS 15.3.4) against Jellyfin 12.4 with a REST second member: before the fix a quick reload (a gear pick) reported nothing and fell behind the group in silence, a slow one (the stream restart, about 3 s of buffering) sent `Ready` at 0 and drew a corrective `Seek`, and a reload under a paused group never sent a `Ready`, leaving the group `Waiting`. The player's last reading lagged the group's clock by 0.28 to 0.55 s, and the 0.555 s case drew a `Seek` past the server's 500 ms `MaxPlaybackOffset`; the group's position was accepted with no `Seek` in both RTA cases.

Ruled out: reporting the node's real first-frame position, since Roku starts at the keyframe or segment start at or before `PlayStart` (120.4 began at 119.83 direct and 120.15 HLS; 300.75 at 299.01 and 300.33) and direct-play seeks land 2 to 6 s before their target, so a server correction could not land and would repeat; a fractional `PlayStart`, which Roku documents as Float but which starts at the same keyframe; and the player's last position, which lags. The gap left after the `Unpause` (up to a keyframe or a segment, 0.8 to 1 s in the runs) is the drift correction's, as at a late join. Re-evaluate if Roku starts or seeks exactly where asked, or if Jellyfin changes `MaxPlaybackOffset`.

## decision-id: reload-in-place-one-path

**date**: 2026-11-08
**status**: accepted
**related-files**: `components/video/VideoPlayerView.bs`, `components/video/PlayerHostView.bs`, `source/utils/playbackRetry.bs`, `components/syncplay/SyncPlayManager.bs`

Every reload in place (a track, quality or version change, a retry) goes through `VideoPlayerView.reloadInPlace()`. Until the stream's first frame it keeps the start its load was given (`reloadStartTicks()`; `m.hasStreamPlayed` is set at `playing` and cleared by the reload itself, not by the stop's later state), and a version switch then maps that start into the new version (`versionResume.unplayedSwitchTicksFor()`), so a second switch during the first one's load is not seeded past the new file's end. It tells a SyncPlay group once the stream has played (before that the load's own `Buffering` stands), and it sets `isReloading` (formerly `isRetrying`, which only `retryPlayback()` set), so a `stop` that surfaces as `finished` doesn't advance the queue. Before, the gear, track and version-switch reloads saved `int(m.top.position)` with no check, so a second pick during a reload restarted the video from 0: on a Streaming Stick 4K against Jellyfin 12.4 (2026-11-08), the second reload started at 0 s rather than near 8.967 s. `SyncPlayManager.startStreamTracking()` likewise resets what the manager learned about a stream (its seek history, drift, a correction or a settle check) for a mount and a reload alike, since a reload can switch between direct play and HLS, which seek differently.

Ruled out: patching each path (the three copies had already drifted apart); clearing the flag when the reload's content arrives (it misses a pick after the stream arrives but before it plays); skipping the save by `Video` state (it depends on Roku's state timing); and ignoring picks while a reload loads (it drops the viewer's pick).

## decision-id: changelog-credits-pr-author

**date**: 2026-11-09
**status**: accepted
**related-files**: scripts/changelog-syncer.js

A changelog line credits the account GitHub's API names as the PR's author, for every PR, with no rule for any one agent. A PR an app opened, an AI agent's included, credits that app, linked to its app page. Ruled out: the "by @person with @Copilot" form GitHub's generated notes use for its own agent, which needs code for one agent while nothing shows how others open PRs. Also ruled out: crediting a human assignee of an app PR, since assignment is not authorship and a self-assigned Renovate PR would credit its reviewer.

Checked 2026-11-09 against GitHub's notes for all 83 tag ranges: every PR credit matched except three Copilot PRs (#142, #143, #144). Re-evaluate if an agent's PR lines read wrong to users.

## decision-id: syncplay-reload-starts-where-group-is

**date**: 2026-11-09
**status**: accepted
**partially-supersedes**: `syncplay-reload-reports-its-start` (the node loading at its own position, and the Ready at the estimate)
**related-files**: `source/syncplay/syncPlayHooks.bs`, `source/syncplay/syncPlayPlayback.bs`, `components/syncplay/SyncPlayManager.bs`, `components/video/VideoPlayerView.bs`

A reload in place while following a group starts the node where the group is (`syncPlayHooks.reloadStart`, the group's position from `SyncPlayManager.groupPositionNow()`), not where the node was, so a member that fell behind comes back with one load instead of resuming behind the group and being seek-corrected seconds later. In sync the two positions agree. The Ready does not carry that estimate: the server pauses the group at its own clock when it handles the Buffering, later than the estimate by the report's latency (0.3 to 0.6 s in the 2026-11-09 runs on a Stick 4K against 12.4.0, two of eight Readies past the server's 500 ms and seek-corrected). The server's Waiting state update is the one signal that comes back, so it anchors where the group paused (`syncPlayPlayback.groupPauseAnchorTicks`: the clock run forward to the update's arrival less half the round trip), the tracker moves a load in flight's Ready there, and while the Buffering holds the group that anchor is the group's position, so a stall's or a stream restart's reload starts there too. The gap left between the node and the group, the report's latency plus the keyframe, is the drift correction's after the `Unpause`, as at a late join; a correction after a reload is the accepted design, not something this removes. The version switch maps the group's position into the new version, so a shorter version still clamps. When no command names the group's position yet, the reload starts at the player's own and the Ready carries the load's start.

Ruled out: keeping the node's position as the start (a second visible jump whenever this member was behind); holding the first frame paused until a correction lands (a second wait state in the tracker, and a long hold trips the group-wait timeout on 12.1 and later); holding the reload's load until the anchor arrives and loading exactly there (an asynchronous load in the player to save 0.3 to 0.6 s of a gap the keyframe already dominates); leading the estimate by a constant. Jellyfin Web is no precedent either way: its player reports the browser's exact position on `playing`, which Roku cannot, since it starts at the keyframe before. Operator: `group-start`, then `anchor` over `hold-load` and `revert-a` after PR #1354's review, 2026-11-09.

## decision-id: syncplay-halted-cast-asks-too

**date**: 2026-11-09
**status**: accepted
**related-files**: `components/syncplay/SyncPlayManager.bs`, `components/JRScene.bs`

A cast to this Roku while it is in a group but halted is held and asked about on the TV like any halted member's play (`SyncPlayManager.castToGroup` feeds `claimItems`, whose `confirmPlay` notice opens the dialog). A following member sees the group's video, so its play goes to the group with a toast; a halted member may not know the group still runs, and a phone casting to the TV never does, so both would replace everyone's playback silently. One rule for every halted play, since telling a cast apart would thread a marker from the deep-link seam through the queue, and the person casting is usually in the room; when nobody answers, the start times out and nothing plays. Cancel keeps the group's playback and plays nothing: a member watching their own video while staying in a group is not a use anyone has, so the dialog has no "on this TV only" outcome (operator, 2026-11-09).

Ruled out: a flag on `QueueManager.groupClaimsPlay` to tell casts apart (`queue`); sending a cast to the group with no question (the phone cannot know the TV is in a group). Operator: `manager`, 2026-11-06; shipped in #1335.

## decision-id: overhang-clock-gap-measured

**date**: 2026-11-09
**status**: accepted
**related-files**: `source/utils/overhangRow.bs`, `components/Clock.bs`, `components/video/OSD.bs`

The overhang's icon cluster and the SyncPlay mark on the OSD sit a fixed gap (`overhangRow.CLOCK_GAP`) left of the clock's digits as measured (`Clock.textWidth`, reported at each tick, `overhangRow.leftOfClock`), replacing a fixed slot sized for the widest time. The gap is always the same to the eye, and the dead space a fixed slot left most of the day is gone. The icons move when the digits' width changes (an hour digit gained or lost, and whatever a proportional font does per minute); the operator weighed that against the honest gap and kept the measured gap: a few pixels of movement is no big deal (2026-11-09).

Ruled out: a fixed slot in both bars (`slot`), and leaving the overhang's old fixed slot beside a measured OSD mark (`leave`), both for the dead space; measuring the widest string the format can produce once, which would stop the movement but was declined as not worth it. Operator: `measure`, 2026-11-06; shipped in #1335.

## decision-id: syncplay-pause-position-reckoned

**date**: 2026-11-10
**status**: accepted
**related-files**: `source/syncplay/syncPlayPlayback.bs`, `components/syncplay/SyncPlayManager.bs`, `components/video/VideoPlayerView.bs`

After a pause, a SyncPlay member's `Unpause` resumes off the command's `When` by the lead the pause left, and its seek check reads a reckoned position, not the node's. A `Video` node's `position` and `positionInfo` move only on a position notification, every half second, and read stale while paused, so the manager works out where a pause stopped the node: the last known position in the current run of playing, run forward to the instant the player reports writing the pause (`syncPlayPlayback.newPausePosition`, the `pauseWritten` player event). This departs from jellyfin-web, which resumes at `When` after seeking back to the `Pause`'s position. Measured on a Stick 4K against a 12.4 server (2026-11-10): before, each pause left the member 50 to 115 ms further ahead until the 150 ms correction froze the picture, and one `Unpause` in 14 wrote a seek for a member that was in step; after, 20 rounds had no correction and no seek.

Ruled out: the seek back that jellyfin-web makes on a `Pause`, since a seek on a paused node resumes it; reading the paused position from the node, since it reads stale; lowering `SETTLE_CORRECTION_MS`, which freezes the picture after nearly every pause and leaves the cause; taking the pause's time in the manager before the player writes it, which rests on nothing sitting between the two. A pause with no known position (after a stall, a seek or a load, before a notification) keeps the old behavior. Re-evaluate if Roku makes `position` live while paused, or if a camera measurement shows the node's own clocks mislead.

## decision-id: backdrop-owner-declared

**date**: 2026-11-12
**status**: accepted
**related-files**: `components/JRScene.bs`, `source/utils/backdrop.bs`, `source/utils/queueBackdropHelper.bs`

In the Backdrop Images `details` mode, `JRScene.setBackgroundImage` decides which writes show from an `owner` the writer declares, its own subtype. `isItemBackdropOwner()` holds the one list of item screens (`ItemDetails`, `PlayerHostView`, `VideoPlayerView`, `AudioPlayerView`), and `backdropUriFor()` turns any other write into a clear. So Back from an item clears through the browse screen's own write as it is shown again: a new browse screen must write its backdrop, or `""`, when shown again.

Ruled out: deciding by `m.global.activeRoutedView`, because `AudioPlayerView.init()` writes its backdrop before `JRScreen.onViewOpen` makes it active, so Now Playing would lose its backdrop when music starts from a browse screen; a mode check in every browse screen, about 20 call sites in 6 files where a new screen that forgets leaks backdrops; and a clear in `onActiveRoutedViewChanged` on reaching a browse screen, dropped because no test could fail it (measured on a Roku Ultra 2026-11-11: with it disabled, Back to the library grid, to Home with its refresh held 15 s, and to search results all still cleared). Requested in discussion 1361.

## decision-id: mp4-secondary-audio-remux

**date**: 2026-11-13
**status**: accepted
**related-files**: `source/utils/deviceCapabilities.bs`, `source/utils/streamSelection.bs`, `components/video/VideoPlayerView.bs`

Roku's player can't switch audio inside an `mp4`, `mov` or `m4v` file: it lists no `availableAudioTracks` and ignores `audioTrack`. So a pick that wasn't the file's first audio track played the first one (#1381). `getCodecProfiles()` now declares a `VideoAudio` profile for that container family, with no codec, holding `IsSecondaryAudio` `Equals` `false` (`IsRequired` false). jellyfin-web declares the same condition when its player can't switch tracks. Jellyfin's own rule then decides (`SecondaryAudioNotSupported`), and the server sends the video and the picked track as HLS. On a Roku Ultra against Jellyfin 12.4 (2026-11-13), that job was a remux with video and audio copied. `audioPickNeedsReload()` reloads a pick from **Audio** in a direct-played `mp4`, `mov` or `m4v` file (`isMp4FamilyContainer()` matches any name in the server's list, such as `mov,mp4,m4a,3gp,3g2,mj2`). Playback Info names that file's first embedded audio track, the one Roku plays. MKV switches natively and stays out of the condition. Audio muxed into one HLS variant lists no tracks either, but a pick there doesn't reload: the server would send the same stream (decision `playback-report-unlisted-audio-tracks`, followup `muxed-hls-audio-tracks-unselectable`).

Known limits, read from server source and not run on a device. Jellyfin 10.7.0 to 10.8.8 treat the first track flagged default as primary, not the first track (`MediaSourceInfo.IsSecondaryAudio`; 10.8.9 and later skip to the first embedded track). On those servers, an `mp4` file whose default is a later track still direct-plays a pick of that track, and Roku plays track 1. Picking it from **Audio** reloads into the same direct play, and picking track 1 goes through a remux. Files with no default flag, or the flag on track 1, behave as on newer servers. This is accepted: which track plays is no worse than before. With **Try direct play** for H.264 or HEVC level on, an over-level `mp4` file with a pick that isn't the first track gets `VideoLevelNotSupported` and `SecondaryAudioNotSupported` together. So `triesDirectPlayOverLevel()` skips it, and the server re-encodes the video to carry the picked track. A user with remuxing, video transcoding and audio transcoding all disabled gets no `TranscodingUrl` (`MediaInfoHelper`). That user's pick that isn't the first track, automatic or from **Audio**, ends in the generic playback error instead of playing the wrong track. The message that names the permission belongs to followup `user-access-policy-ux-audit`.

Ruled out: having JellyRock force a transcode when the container is `mp4` and the pick isn't the first track. That re-implements Jellyfin's rule on the client and turns off direct play wholesale, so the server may re-encode where a copy does. Also ruled out: declaring the condition for every container as jellyfin-web does, which would remux MKV picks for nothing. Also ruled out: reloading on any empty track list, which restarts an HLS stream with muxed audio, or a live channel, and still plays the same track. To re-evaluate: fragmented `mp4` and `m4v` files have not been played on a device with this rule.

## decision-id: translation-key-rename-mode

**date**: 2026-11-14
**status**: accepted
**related-files**: scripts/lint/update-translations.cjs, scripts/lib/locale-files.cjs, docs/dev/translations.md

A translation key is renamed only through `npm run update-translations -- --rename Old=New`. It moves the key in `en_US.json`, every locale file, the seed map (`keymap.yml`) and ledger, `settings.json` and `translationKeys.*` in code, so translations survive. Release prep's three-way merge then carries the rename to Weblate, because `main` deleted `Old` and added `New`. Renaming in `en_US.json` alone, the documented path until now, dropped every translation of the key. `translations-merge.test.js` runs the rename through a release with and without the cleanup in Weblate.

The merge cannot carry Weblate work on `Old` made since the last release: it exists only on `weblate`, under a key `main` dropped. So the rename refuses while any exists. It fetches `weblate`, finds the last release with `findAncestor()` (the merge's own lookup, moved to `scripts/lib/locale-files.cjs`), and compares each old key against it. It also refuses when `weblate` cannot be read; `--skip-weblate-check` overrides both. Rejected: a committed rename record that release prep applies to the Weblate side. It closes the window from the rename to the Weblate sync too, but adds state and a new path through release prep for a rare event. The rename check costs neither.

Keys are named for what the string is for, not its first words. A setting description is `SettingDesc` plus a short name for the setting; followup `positive-setting-names` renames the negatively worded settings first, then derives these from `settingName` again. First applied to 75 machine-named keys, moving 695 cells with none lost.

## decision-id: syncplay-frames-numbered-handoff

**date**: 2026-11-15
**status**: accepted
**related-files**: `source/syncplay/syncPlayInbox.bs`, `components/remotecontrol/RemoteControlTask.bs`, `components/syncplay/SyncPlayManager.bs`

SyncPlay frames go from the receiver task straight to the SyncPlay manager, numbered and with the last few frames in every write, and the manager checks the field again every second while a group may be sending. Before, each frame rode `dispatchCommand` to the main thread, one write and one notification per frame, and five times a frame reached the manager about 20 seconds late (2026-11-11 to 2026-11-15, Streaming Stick 4K); in the one sighting traced end to end it arrived after the frame written behind it. Three traced runs on 2026-11-15 (9,004 frames, one with random delays at both hops) never showed it, so the hop was removed and the hand-off made not to depend on a notification at all, as the API pool does for requests.

Ruled out: the straight write alone, which has nothing to catch a miss on the new hop and no line to say one happened; and a child node per frame, the API pool's own shape, which gives the same guarantee for a node made and removed per frame. Cast commands stay on the old road (followup `cast-commands-one-notification-each`). Worth checking again if a `SyncPlay frame late` warning ever names a rescue: that would show which notification is the one that goes missing.

## decision-id: syncplay-socket-runs-in-receiver

**date**: 2026-11-15
**status**: accepted
**supersedes**: `ws-socket-thread-release`
**related-files**: `components/remotecontrol/RemoteControlTask.bs`, `components/websocket/web_socket_client/WebSocketClient.brs`, `source/api/userAuth.bs`, `scripts/lint/socket-auth-binding-check.js`

The receiver task runs the adopted socket client as an object on its own thread; the client's Task wrapper and the `socketNode` field are gone. The numbered hand-off (`syncplay-frames-numbered-handoff`) did not end the late frame: a 2,000-step soak on it (2026-11-15, Streaming Stick 4K) held the group's "Playing" update about 17 seconds at steps 867 and 1989, and neither printed the late-frame warning, so both were held before the receiver had them. The one hand-off left there was the wrapper's: a node field written per message, with the receiver waiting on a port for it, the same shape as the hop already removed. Running the client in the receiver leaves no hand-off between the socket and `handleFrame`, and one thread fewer.

What the old decision guarded is moot, not dropped: there is no socket Task thread to release, so its three mechanisms and `lint:socket-thread-release` went with the wrapper. Ruled out: numbering the wrapper's messages and checking its field every second (a second copy of the numbering, inside adopted code, and a crossing per second for good), and a time stamp alone (it locates, it fixes nothing). If a frame is late again with no late-frame warning, the hold is in the socket or the server, and a capture on the server side is the next step.

## decision-id: syncplay-catch-up-fell-back-reloads

**date**: 2026-11-15
**status**: accepted
**related-files**: `source/syncplay/syncPlayConverge.bs`, `source/syncplay/syncPlayPlayer.bs`, `source/syncplay/syncPlayGroup.bs`

A catch-up seek that lands nearer to where it started than to its target is followed by one reload of the stream at the group's point, and a member measured in step again may ask the group to wait once more. On a transcode a few seconds old, a seek some seconds ahead came back playing from the stream's start in about 200 ms (traced 2026-11-15, Streaming Stick 4K). Both catch-ups went that way, so the member asked the group to come to it and the whole group jumped back about 13 seconds; the next time, with the ask spent, the member played on about 10.5 seconds behind. A run of `item-step, lost-seek, lost-seek` ten times failed 5 of 5 on the transcoded item before the change and passed 30 of 30 after it, with the reload written five times and no group seek.

Why the node refuses that seek is not known (the server's log was not read). The reload costs that member, and the group that waits for it, some seconds: the step settled in about 19 seconds against about 11.5. Ruled out: letting the ask repeat with no reload (the group is pulled back every time), and a longer wait before the second seek (11 seconds into a stream the same seek still fell back).

## decision-id: home-rows-policy-gated

**date**: 2026-11-17
**status**: accepted
**related-files**: `source/home/homeSections.bs`, `source/utils/userPolicy.bs`, `components/home/HomeRows.bs`, `source/utils/searchOutcome.bs`

A Home section the user's policy denies is left out of the section plan (`homeSections.plan`), never shown as a failed row. For a user without Live TV access, On Now and Active Recordings are dropped: the server refuses their reads (403 on both, probed 2026-11-17 against 12.4.0 with a temporary restricted user; 10.7.7 answered 200 with no items), so the failure tile's retry could never succeed. The check moved from `searchOutcome.canSearchLiveTv` to `userPolicy.hasLiveTvAccess`, shared by Home and Search. `jellyfin-web` and `jellyfin-androidtv` skip On Now the same way.

Ruled out: **treating a 403 as "remove the row"**. It sends a read on every Home load that can only fail, misses older servers that answer instead of refusing, and reverses `home-row-failure-tile` for one status. Accepted: the policy is read at sign-in, so an access change made mid-session shows after the next sign-in. Re-evaluate if users report that delay.

## decision-id: changelog-translations-from-locale-files

**date**: 2026-11-17
**status**: accepted
**related-files**: scripts/changelog-syncer.js, docs/admin/changelog.md

Translations get one changelog section, last above Dependencies, fed by no PR-title type. `translationLines()` writes one line counting the strings new to each translated locale file (every one but `en_US`) since the previous tag, so the draft notes, built on the release branch, and the final notes, rebuilt from `main` after the squash merge, agree. Ruled out: placing `Translated using Weblate (…)` commits by their subject. Weblate squashes several languages under the subject of one and names itself the author, and the commits leave `main`'s history with the `release-prep` squash, so translations showed in the draft as a Changed line credited to `@weblate`, then vanished from the published notes. This adds a section to [ADR 0042](adr/0042-pr-title-type-places-changelog.md)'s list without changing its rule that a PR's title type places a PR's line.

Credit is the names in the `Co-authored-by` trailers of the commits that touched a translation, minus Weblate and bots. An anonymous suggestion accepted in Weblate arrives as one of those, so a line with no names credits "translators", and every line ends "on Weblate", linked, so the notes always say where to help. Re-evaluate if the count misleads: most of 3.5.0's 4,567 strings came from the other-client imports, not from Weblate.

## decision-id: syncplay-resume-lag-not-carried

**date**: 2026-11-20
**status**: superseded
**superseded-by**: `syncplay-resume-lag-carried-far`
**related-files**: `source/syncplay/syncPlayPlayer.bs`

A new stream starts its resume lag again (`syncPlayPlayer.mounted()`); the lag learned on the stream before is not carried. Carrying only a lag below zero was tried and declined: it did not leave other devices on the behavior that passed. In the new-stream records of 2026-11-18, the carried steady samples of a Streaming Stick 4K were all below zero in 6 of 13 and 2 of 10 windows, and with the carry in place in 9 of 10 (8 of 9 on an Ultra). The samples were split from repeated readings, so the counts are approximate. Each try costs 20 runs of `syncplay-controls`, on the device where the first carry failed 1 run in 14. The cost accepted: a low-end Streaming Stick holds three or four times, each under half a second, as a video starts (the user page's Known limits).

If it is taken up again, size separates the devices where sign does not. Steady samples were -228 to -429 ms on the low-end Stick and -37 to +16 ms on the Stick 4K and the Ultra, so a carry gated on a lag far below zero is the shape to try. It closed followup `syncplay-hold-leaves-lead`.

## decision-id: tab-strip-one-rule-dimmed

**date**: 2026-11-12
**status**: accepted
**related-files**: `source/utils/tabStrip.bs`, `components/ui/tabbar/JRTabBar.bs`, `components/ui/tabbar/JRTab.bs`

A scrolling tab strip follows one rule (`tabStrip.window`): the active tab (focused while the bar has focus, else selected) sits first in its slot with the previous tab peeking, and the strip never scrolls past its last tab. Two alternatives were ruled out. "Selected first at rest, least movement while walking" is two rules, slides the strip a second time on OK and on Down, and needs the current offset as an input. "Least movement only" opens a default tab late in the strip at the slot's right edge. A tab the slot's edge cuts is drawn dimmed. A fade to transparent was ruled out: it needs a `MaskGroup`, which the app does not use anywhere, whose cost is unmeasured, and which Roku's `maskgroup.md` says draws unmasked on a player without OpenGL. A painted gradient would show as a band, because a library draws a backdrop behind the overhang. Revisit the fade if the dimmed tab reads badly in use.

Two things seen on a Roku Stick on Roku OS 16.0.4 (2026-11-12) shape the code. A tab past its slot, or past the screen's edge, never reports `renderTracking` as `full`, so `JRTab` sizes when its title is set instead of waiting for the renderer as `TextButton` does. Setting a `clippingRect` back to an empty rectangle stops the tabs drawing, so a bar that leaves its slot takes a clip the size of the screen (`JRTabBar.clearWindow`).

## decision-id: library-tab-view-plus-fixed

**date**: 2026-11-12
**status**: accepted
**related-files**: `source/GridView/gridQuery.bs`, `source/GridView/libraryTab.bs`, `source/GridView/MoviePresenter.bs`, `source/GridView/TVShowPresenter.bs`, `components/ItemGrid/BaseGridView.bs`, `components/ItemGrid/LoadItemsTask2.bs`

A library tab is a view plus what is fixed on it. A presenter lists most tabs as their own view; the Favorites tab names its content tab's view with favorites fixed on, and `gridQuery.viewOfTab()` resolves the pair. Presenters are only ever handed a view id, so no presenter method learns a tab that is not a view, and the Favorites tab draws as its content tab does. `LoadItemsTask2` takes `isFavorite` apart from `filter`, so favorites combine with the played filters (asked of local servers 10.7.7 to 12.4.0 on 2026-11-12: the parameter filters alone and beside `Filters`). A library resolves its tab once, when it opens (`BaseGridView.openLibrary()`); after that only a tab press changes it, and a tab press does not write the saved tab. Refines [ADR 0056](adr/0056-library-tab-ids-and-layout.md).

Favorites is a tab only in a movie or TV library, which have one content tab (Movies, Shows): it shows that tab's favorites, as the web client's movie Favorites tab does. Every list the tab does not cover keeps the Favorites filter: Collections, all of Music, Live TV, Photos and folders. A studio, network or genre opened inside a library has one view (`libraryTab.isFolder()`), so it shows its name, no tabs, and keeps the filter. Ruled out: a Favorites tab for Music now (it has no one content tab and needs rows per kind), and "one kind of item to favorite" as the rule, which a movie library's collections and a TV library's episodes contradict.

## decision-id: guide-grid-no-vertical-wrap

**date**: 2026-11-12
**status**: accepted
**related-files**: `components/liveTv/schedule.bs`, `components/ItemGrid/BaseGridView.bs`

The TV guide's `TimeGrid` sets `vertFocusAnimationStyle` to `fixedFocus`. Its default, `fixedFocusWrap`, wraps Up on the first channel to the last inside the grid and keeps the key, so no screen code sees it and the overhang row (a Live TV library's tabs, search, settings) could not be reached from the guide. Measured on a Roku Ultra, 2026-11-12, with four channels: the focused channel went from the first to the fourth under the default, and Up reached the tab bar under `fixedFocus` and `floatingFocus`. Roku's `TimeGrid` reference names no wrap setting. `fixedFocus` keeps the focus row where the default has it.

The cost is that the guide no longer wraps between its first and last channel. Ruled out: detecting the wrap after it happens (a guide with one or two channels cannot tell a wrap from a move), and a key other than Up for reaching the tabs from the guide only.

## decision-id: favorite-toggles-bump-version

**date**: 2026-11-12
**status**: accepted
**partially-superseded-by**: guide-refreshes-on-favorite-change (the TV guide is now covered)
**related-files**: `source/utils/favorites.bs`, `components/JRScene.xml`, `components/ItemGrid/BaseGridView.bs`, `source/GridView/gridQuery.bs`, `scripts/bsc-plugins/no-direct-favorite-request.cjs`

Every favorite toggle builds its request through `favorites.request()`, which bumps `JRScene.favoritesVersion`. A grid that lists favorites (`gridQuery.showsFavorites`: the Favorites tab or the Favorites filter) reloads on resume, only when that counter moved. The `no-direct-favorite-request` plugin fails the build on a direct `BuildMarkFavoriteRequest` or `BuildUnmarkFavoriteRequest` call anywhere else, so a new toggle site cannot skip the bump. The counter moves when the request is built, not when it succeeds: a failed request costs one extra reload, which shows the server's true state.

Ruled out: reloading the Favorites tab on every return, as Home does, which loses the viewer's place when nothing changed; and bumping `contentVersion`, which would send every library grid back to the top after any favorite toggle. The TV guide is not covered: a reload does nothing on a guide already built.

## decision-id: library-default-tab-precedence

**date**: 2026-11-13
**status**: accepted
**related-files**: `source/GridView/gridQuery.bs`, `source/GridView/libraryTab.bs`, `components/ItemGrid/BaseGridView.bs`, `source/utils/session.bs`, `source/migrations.bs`

A library opens on the tab picked for it on this Roku (`display.<libraryId>.defaultTab`, from the gear menu's Default tab entry), else the tab the user picked for it in the web client, else the library type's default (`gridQuery.resolveView`). The web's pick is `landing-<libraryId>` (`landing-livetv` for Live TV) in the `usersettings` display preferences, read at every sign-in into `m.global.user.config.serverLibraryLanding` and never written to the registry. The web saves its own default as an empty string, so only a real pick is followed. A tab press never changes the default, as on the web. Web tab ids are translated in one place, `libraryTab.fromServerTab`.

There is no app-wide toggle for the web's picks: the gear entry's first option follows the web and any tab overrides it for that library, the pattern the playback settings' Use Web Client Setting follows. Its menu row names the tab in force alone (an entry's `valueTitle`), since the first option's own title would nest brackets there. A `landing` value saved from the old Star dialog becomes `defaultTab` unless it is a type default, which says nothing about what the viewer wants, and it wins over a stored `defaultTab` as the newer choice. `displayLiveTvLanding`, a registry copy of `landing-livetv` that nothing read, is removed. Ruled out: writing the default back to the server (a followup), and remembering the last tab, which the web does not do either.

## decision-id: library-default-tab-type-defaults

**date**: 2026-11-13
**status**: accepted
**related-files**: `source/GridView/libraryTab.bs`

A library's type default is everything in it to browse: Movies, Shows, Album Artists, Channels, Photos (`libraryTab.defaultFor`); recommendation pages are Home's job. Two depart from the web client's defaults. Music opens on Album Artists, not the web's Albums: the better way to browse a music library on a TV (operator's call, 2026-11-13). Live TV opens on Channels, not the web's Programs, which the app has no tab for. A user who wants the web's tab picks it in the web client or in the gear menu.

## decision-id: library-sort-saved-filters-session

**date**: 2026-11-15
**status**: accepted
**related-files**: `source/utils/sessionFilters.bs`, `source/utils/displaySettings.bs`, `source/GridView/gridQuery.bs`, `components/data/jellyfin/JellyfinUser.xml`

A library tab's sort is saved in the registry per library and tab, and its filters last for the signed-in session only, as the web client splits them. Losing a filter on a tab switch or a trip to details is what had to stop; losing it at a restart is understood. Filters sit on the user node and not the scene, because `user.Logout()` resets that node on every session end, so no exit path can leak one user's filters to the next. Ruled out: saving filters to the registry (a filter from last week narrows a library with little on screen saying so), and a scene field cleared by a call each sign-out path must remember.

A sort saved before this is kept. The registry migration cannot know a library's type, so it parks a sort with no saved view under a key with no tab in it and the library moves it to its default tab when it opens. Ruled out: dropping it, which loses the common case, and writing it under every type's default key.

## decision-id: library-header-strip

**date**: 2026-11-15
**status**: accepted
**related-files**: `components/ItemGrid/LibraryHeaderStrip.bs`, `components/ItemGrid/BaseGridView.bs`, `source/utils/headerStrip.bs`, `source/GridView/librarySortMenu.bs`, `source/GridView/libraryFilterMenu.bs`, `source/GridView/libraryGrid.bs`

A library's own controls and the caption for its focused item live on one header strip under the tabs (`LibraryHeaderStrip`). Its left side describes the focused item, with a metadata line built and cut as the details screen builds its info rows; its right side holds the count and the Sort and Filter chips. Where a layout has a panel of its own the strip yields: the title alone in the presentation layout, the focused program on the TV guide. Its title stays Medium on every layout, because it is a caption under the tabs and the details screen's title is that page's heading. The strip owns the count and what narrows the tab; the overhang's title, on a screen with no tabs, is the name alone, under a selected tab's underline on every screen that shows a title.

Ruled out: keeping sort and filter behind the Star key, or listing them in the Star menu as well (Star does what the settings icon does, with no rule of its own on a library, and Replay then Up reaches the strip from deep in a grid); Back clearing a filter (Back always goes back; Clear filters in the Filter menu clears the filters, the voice search and the letter); flipping the sort by picking it again (an Order row makes the direction visible and lets a screen reader say it); the old panel's Favorite button for the focused item, which is not carried over (an item is marked a favorite on its own page). The portrait cell is 252 by 378 and its second row's titles may sit in the bottom margin, since the strip names the focused item inside the 5% zone; the letter rail is the one shortcut drawn in the margin.

## decision-id: library-grid-three-image-sizes

**date**: 2026-11-16
**status**: accepted
**related-files**: `source/GridView/libraryGrid.bs`, `components/ItemGrid/GridItem.bs`

A library grid cell asks the server for the smallest of three fixed image sizes per shape that covers it (`libraryGrid.imageSizeFor`: portrait 180 by 270, 295 by 440, 564 by 846; square 280, 440, 564), and scales it to its own size as it loads. It used to ask for 295 by 440 at every size, which drew 324 to 564 pixel cells enlarged. A size per count was measured on the 512 MB Stick (2026-11-16) and rejected: the first request for a size the server has not made was far slower for every image (11 per row took 11.4 s to fill the first time, then about 2.8 s), and nine counts and two shapes would pay that eighteen times for about a tenth less time at the densest count. Three sizes pay it three times per shape.

## decision-id: one-overhang-signed-in

**date**: 2026-11-17
**status**: accepted
**partially-supersedes**: overhang-username-trigger-stays-fixed-width (how wide the user name may be)
**related-files**: `components/JROverhang.bs`, `components/JRScene.bs`, `source/utils/overhangRow.bs`, `components/ui/tabbar/JRTabBar.bs`, `components/ui/tabbar/JRTab.bs`, `components/ui/dropdown/JRDropdown.bs`, `components/home/Home.bs`

The overhang reads the same on every signed-in screen. Tabs are text everywhere: few views have a symbol a viewer reads at a glance, and a glyph costs a tab's width, so Home's glyphs and the tab's glyph support went. Every strip follows the one scrolling rule, and a strip that fits never moves, so the fixed mode Home used went too. The logo shows only before sign-in, decided by `JRScene` from sign-in state as the cluster is, so every signed-in screen starts at x 96. A cluster icon for the screen on show does nothing, as a selected tab does, and Star on Home does what the settings icon does; Home's side panel, whose entries the row already had, is gone.

The user menu shows on Home, Settings and Search only, and never crosses the row's line (`overhangRow.LINE_X`, x 1068): a name has no known width, and the room is worth more to tabs, which keep more than half the row. A long name ends in an ellipsis; a short one leaves its room to the tabs. Ruled out: the menu on every signed-in screen (a long name would take library tabs' room), a line at exactly half the row (it gives names more room than the 300 pixel cap did), a mark on the own-screen icon (the underlined title already says it, a tint means a SyncPlay group), and Settings' status line (the menu names the user).

## decision-id: page-menu-row-glyphs

**date**: 2026-11-18
**status**: accepted
**related-files**: `source/utils/pageSettings.bs`, `components/ItemGrid/BaseGridView.bs`, `components/JRScene.bs`, `resources/icons/README.md`

The settings icon's page menu gives every row a glyph, as the player's gear menu does, so the app's two settings menus read one way: they are the same overflow menu (`showOverflowMenu`). A page entry declares an optional `icon`, and **All settings** is always the gear (`pageSettings.ALL_SETTINGS_ICON`, the `settings_menu` copy at the menu's density). A library's rows: Layout `space_dashboard`, Items per row `grid_view`, Item Titles `title`, Default tab `push_pin`. The first two are both square, so they fill the same box: `icons:build` fits a glyph by its longest side, so a wide glyph draws shorter beside square ones. A pin says which tab the library opens on.

Ruled out: plain text rows, the pattern a 2026-11-16 survey found inside other Jellyfin clients' view options (the player menu's precedent won); `view_quilt` with `view_module`, which looked alike, and `view_module` alone draws short and wide; `dashboard`, a 2×2 of tiles like `grid_view`; `tab`, which shows a tab rather than the choice; `bookmark`, which reads as save-for-later beside Favorites.

## decision-id: settings-changed-while-covered

**date**: 2026-11-18
**status**: accepted
**related-files**: `components/JRScreen.bs`, `components/data/jellyfin/JellyfinUserSettings.bs`, `components/ItemGrid/BaseGridView.bs`, `components/home/Home.bs`

A screen covered while a setting changes (Settings opened over it, or another library's page menu) is told when it comes back. `JellyfinUserSettings.onSettingChanged` records each setting write, saved or not, and `JRScreen.onViewResume` hands the screen's `onSettingsChanged(names)` the settings written since it last took note, before `onScreenShown()`. The screen compares each with what it last used, applies cheap changes in place and leaves a redraw to `onScreenShown()` with a flag. This replaces the checks each screen made by hand on every show: `BaseGridView` called `titlesSettingChanged` and reapplied the presentation backdrop each time it was shown, and now does each only when the hook names its setting.

Ruled out: a screen observing `m.global.user.settings` fields itself (the node is shared, so an `unobserveField` at teardown can remove another component's observer, as `ObserverRegistry.spec.bs` records, and a covered screen would redraw while nobody sees it); rebuilding the screen under Settings on every change, as a theme change does (loses the scroll position and focus, and fetches again); keeping the record on the scene beside `contentVersion` (the scene never sees a setting write; the settings node sees every one). A theme or language change keeps its rebuild, since colors and strings are set when each node is built.

## decision-id: page-entry-from-setting

**date**: 2026-11-18
**status**: accepted
**related-files**: `source/utils/pageSettings.bs`, `source/home/homePageSettings.bs`

An app-wide setting offered on a page (Home's five, a library's Item Titles) gets its entry from the setting's own `settings.json` entry (`pageSettings.settingEntry()`), so it reads as in Settings. An integer setting is offered as steps with the value in force placed among them, as the player's Maximum Bitrate is. How many entries the menu holds is [ADR 0064](adr/0064-page-menu-flat-at-any-count.md).

Ruled out: a number-entry dialog for integer settings, which is slower with a remote than a list and is what Settings is for.

## decision-id: ratings-one-setting-episode-spoiler

**date**: 2026-11-18
**status**: accepted
**related-files**: `source/utils/ratingsDisplay.bs`, `components/ItemDetails.bs`, `components/video/OSD.bs`, `source/GridView/MoviePresenter.bs`

Community and Critical Ratings (`uiMoviesShowRatings`) is one app-wide setting: it shows or hides community and critic ratings on every details screen, in Grid with details and in the player. It sat under Libraries › Movies and read as a movie setting, while the details screen already applied it to every item type. Disable Community Rating for Episodes (`uiTvShowsDisableCommunityRating`) also hides an episode's ratings, on its details screen as in the player, where only the player obeyed it before. One rule, `ratingsDisplay.isShown`, serves all three. The setting names are unchanged, so nothing is migrated. A viewer with ratings off now has them off in the player on episodes too.

Ruled out: each setting covering its own item type (movies, then series, seasons and episodes) with every other type always showing ratings, which would bring ratings back on shows for a viewer who had turned them off.

## decision-id: star-does-settings-icon

**date**: 2026-11-18
**status**: accepted
**related-files**: `components/JRScreen.bs`, `components/JRScene.bs`, `components/settings/settings.bs`

On a signed-in screen, Star does what the overhang's settings icon does, unless the screen gives Star a meaning of its own. `JRScreen.onOptionsKey` opens the screen's slide-out panel when it has one (the server list, the photo viewer), and otherwise calls `JRScene.openSettingsIconFromStar`, which opens the page's menu or Settings while the cluster shows; before sign-in and on a player Star does nothing. Settings keeps Star as its way out (`leaveScreen()`), so Star toggles Settings. Details and search, where Star did nothing, now open Settings.

Ruled out: Star doing nothing on Settings, as its own settings icon does there, which would leave the key dead on the one screen where users press it to go back; a per-screen override on each screen, which Home and the library had, and which left details and search behind.

## decision-id: validate-inactive-branches

**date**: 2026-11-24
**status**: accepted
**related-files**: `bsconfig-validate-rta.json`, `package.json`, `scripts/lint/ci-parity-check.js`

`npm run validate` ends with a second type-check of the app, `validate:rta`, over `bsconfig-validate-rta.json`. That config extends `bsconfig.json` and turns `ENABLE_RTA` and `debug` on through `compilerOptions.manifest.bs_const`. BrighterScript reports nothing inside an inactive `#if` branch, the committed manifest has both flags off, and the RTA deploy turns `ENABLE_RTA` on in the staged manifest after the compiler has finished, so that code reached a device unchecked. The variable tracking in bslint caught an undefined name there on alpha.56 and skips inactive branches from alpha.58 (measured 2026-11-24 with a call to a missing function planted in an `#if debug` block: 186 `uninitialized-variable` errors on alpha.56, none on alpha.58). `validate-rta-pass.test.js` fails if the override stops making those branches active.

Ruled out: compiling the RTA build with the flag on, which changes how every RTA, measurement and screenshot build is produced and runs only when someone runs RTA, so CI would still miss a mistake; and leaving the device's own compile as the only check. Not covered: the test configs, and the `#else` side of the `perfTiming` blocks. The pass took about 10 s (measured 2026-11-24 with `time npm run validate:rta`, alpha.56).

## decision-id: header-strip-count-digit-box

**date**: 2026-11-25
**status**: accepted
**related-files**: `components/ItemGrid/LibraryHeaderStrip.bs`, `source/utils/headerStrip.bs`

The library header strip's count ends at the row's right edge, with the Sort and Filter chips before it, so the count's width places the chips. Its box is the count with every digit of the place drawn as the font's widest digit, and the text is right-aligned in it (`headerStrip.reservedPosition`, `LibraryHeaderStrip.countBoxWidth()`). The chips then move only when the place gains or loses a digit: in a library of 12,000 items, four times from start to end.

Sizing the box by the text moved the chips on most focus steps: Roku's system font has proportional digits, and Roku's `Font` node has no tabular-digit setting. Measured 2026-11-25 on a Streaming Stick 4K: "1 of 240" is 101 pixels wide, "9 of 240" 104, "10 of 240" 119 and "11 of 240" 114. Sizing it by the total holds the chips still but leaves about 60 pixels empty beside "1 of 12000". Moving the count back before the chips undoes the choice in #1418 to place it as a row's counter sits on Home.

## decision-id: video-frame-first-image

**date**: 2026-11-26
**status**: accepted
**related-files**: `source/utils/rowItemImage.bs`, `components/ItemGrid/GridItem.bs`

A video or a music video shows its Primary image first in every row and in a wide grid cell (`getRowItemImageUrl()`, through `getItemPosterUrl()`), and in a wide slot its Thumb, then its Backdrop, only when it has no Primary. Its Primary is its own 16:9 frame, as an episode's is: on a 12.4 server (2026-11-26), 105 of the 107 videos and music videos with a Primary had a wide one, and none had a Thumb or a Backdrop. The wide grid cell asks the rows' picker, so Home, Search, Favorites and a library show one picture for an item. The library pages of jellyfin-web also put Primary first (`getCardImageUrl`, read 2026-11-26).

Ruled out: wide art first, the order rows had copied from the Home rows of jellyfin-web, which lets one list mix frames with title cards on a server that fetched a Thumb for some items; and Primary first in the grid alone, which lets a row and a library differ. Movies and shows keep wide art first in a wide slot, since their Primary is a 2:3 poster. Revisit if a wide surface needs art without text for a video.

## decision-id: generic-library-tabs

**date**: 2026-11-26
**status**: accepted
**related-files**: `source/GridView/GenericPresenter.bs`, `source/GridView/libraryGrid.bs`, `source/home/latestRows.bs`

The libraries `GenericPresenter` draws get tabs by type (#1439). The Collections library has Collections and Favorites, and the Playlists library has Playlists and Favorites. A music video library has Folders, Music Videos and Favorites, and opens on Folders, the view it had before. Favorites is the Music Videos list with favorites fixed on, so it finds a video in any folder. This changes the line in #1439 that gave these libraries their content and Favorites only: the operator chose the three tabs on 2026-11-26. A home video library keeps one view until #935, and a mixed library and a plain folder keep one view.

Ruled out for music videos: folders alone, which leaves no flat list to sort by date or shuffle and makes Favorites ask a different question than its content tab; and a flat list alone, which drops the grouping by artist a library on disk has. The cells follow the art (`libraryGrid.shapeForLibrary()`): wide for music videos and home videos, square for playlists, a portrait for the rest, a mixed library included. Home's Latest row for a mixed library is a portrait for the same reason (`latestRows.slotSizeFor()`); it was wide.

## decision-id: syncplay-resume-lag-carried-far

**date**: 2026-11-28
**status**: accepted
**supersedes**: `syncplay-resume-lag-not-carried`
**related-files**: `source/syncplay/syncPlayPlayer.bs`

A new stream keeps a resume-lag learner whose lag in use is at or below `RESUME_LAG_CARRY_BELOW_MS` (-150 ms) and starts any other empty (`syncPlayPlayer.mounted()`). The gate is on size, which the earlier note named as the shape to try: a low-end Streaming Stick's lags sit near -250 to -340 ms, and on a Streaming Stick 4K and an Ultra the carry never fired in a 300-step soak each (2026-11-28). On the low-end Stick a 300-step soak went from 142 holds to 40, and from 40 events with more than one hold to 5, with every step at rest and the hold budget never spent (2026-11-27 and 2026-11-28). On the Stick 4K, 20 runs of `syncplay-controls` passed 20 of 20 against 19 of 20 for `main`, run in turn.

The cost accepted: the low-end Stick rests looser, with 43% of playing steps within 50 ms against 63%, and more steps over 100 ms behind. Its plain resume lands loosely with or without the carry, and the holds the carry removes were what trimmed it. Fewer freezes were ranked above a tighter rest, which one viewer on one screen cannot perceive. Ruled out: carrying the steady learner only (73 holds and no tighter), a starting value from the device tier table (one 512 MB model measured), and lowering the ahead bar on capable devices, which would add small holds for tightness. The first group stream after launch still learns from nothing. Not measured: any 512 MB model other than the one low-end Streaming Stick, and a transcoded stream against a direct-play one on the same device.

## decision-id: syncplay-ahead-member-waits

**date**: 2026-11-28
**status**: accepted
**related-files**: `source/syncplay/syncPlayConverge.bs`, `source/syncplay/syncPlayGroup.bs`

A paused member ahead of the group waits for it, up to `aheadWaitMaxMs`, which now reads `CATCH_UP_LEAD_MAX_MS` (6000 ms) where it was a literal 5000. A catch-up may seek that far ahead, so a member it lands ahead needs no second seek and no ask to the group. Past the wait the member seeks back. With nothing left to try it resumes once and is not held again (`leftAhead`) until a reading in step or a group command. After its own ask to the group it writes nothing until the group's command answers, the request fails or the request limit passes. Before this, a member ahead that `catchUp()` could not help was resumed where it stood, which is right only for a member behind.

Evidence: one control soak on a Streaming Stick 4K (2026-11-28, at `dc6f0555`). Three catch-ups at the 6000 ms lead landed 5310 to 5427 ms ahead after slow seeks. One ended with four holds and the member left 5325 ms ahead; two ended with a Seek sent to every member, one of them for a 300 ms time offset pick. Ruled out: a wait with no ceiling (a member 60 s ahead would sit frozen for 60 s), and keeping 5000 (it keeps the group-wide Seek). The cost accepted: a paused member 5 to 6 s ahead waits where it sought back. Not reproduced on a device: four unit cases failed first, and 300-step soaks before and after (2026-11-28) passed without reaching that band. Not changed: the lead itself, sized on the slowest of the last five seeks.

## decision-id: syncplay-clock-step-rule

**date**: 2026-11-28
**status**: accepted
**related-files**: `source/syncplay/syncPlayOffset.bs`, `components/syncplay/SyncPlayManager.bs`

A clock step is a new time-sync round that disagrees with the best round by more than both rounds' uncertainties (`syncPlayOffset.isStep()`). The older rounds are then dropped and the step is counted and logged. A round's uncertainty (`uncertaintyMs()`) is half its delay, `STAMP_RESOLUTION_MS`, and `DRIFT_ALLOWANCE_PPM` of its age, as the Network Time Protocol ages a sample. The estimator catches the step itself; intervals stay on the wall clock until a counted step shows on a device (followup `syncplay-intervals-on-wall-clock`). Which round is the estimate stays the shortest delay (followup `syncplay-clock-estimate-stairs-under-drift`).

Ruled out: uncertainty as half the delay alone. Replayed over the project's recorded time-sync lines (2026-11-28), it called drift a step in 3 of 2,426 burst-to-burst comparisons, for example a best offset of 69 ms then 53 ms with 7 ms delays. Also ruled out: a fixed slack in milliseconds, which fits one drift rate and one round age. The allowance is the Linux kernel's ceiling on a clock's frequency correction, read from its manual and not measured on a Roku; the steepest drift recorded was about 60 parts per million, if bursts were 60 s apart. The cost accepted: a step smaller than the grown uncertainty, up to about 100 ms against a round three minutes old, goes unseen. Not reproduced on a device: unit cases failed first, and 300-step soaks on a Streaming Stick 4K and a low-end Stick (2026-11-28) counted no step. Reopen if a device or server drifts faster than the allowance without stepping.

## decision-id: syncplay-clock-pick-shortest-delay

**date**: 2026-11-29
**status**: accepted
**related-files**: `source/syncplay/syncPlayOffset.bs`

The SyncPlay clock estimate stays the round with the shortest delay among the last 8 (`syncPlayOffset.addRound()`). It is the rule of RFC 5905's clock filter, which keeps 8 samples and picks the lowest delay. A round's uncertainty feeds the step rule and the log, not the pick.

Ruled out: picking the smallest `uncertaintyMs()` aged at 500 parts per million. Measured 2026-11-29 on a Streaming Stick 4K, a low-end Stick and an Ultra (every raw round of one 300-step soak each, replayed at the app's pace against a line through the fast rounds), its error's 95th percentile was 17.3, 9.1 and 4.9 ms against 2.5, 2.2 and 1.9 ms, because it takes a fresh slow round over an older fast one. Aging at 15 or 50, the newest of equal delays and a drift-carried line were no better than the reference could resolve. Drift in those runs was 1 to 8 parts per million. Not tested: a remote server, a server over HTTPS, a device with fast drift. Steps counted on the `time sync estimate` log line would be the evidence to look again.

## decision-id: lost-focus-recovered-next-turn

**date**: 2026-11-29
**status**: accepted
**related-files**: `components/JRScene.bs`, `components/JRScreen.bs`

When focus leaves the active screen for no node, the screen gets it back one message-loop turn later (`JRScene.recoverFocusSoon()`, called from `JRScreen.handleFocus()`), and only if nothing has taken it meanwhile. sgRouter reports the loss from inside the focus change that dropped it, and a screen that focused a node there left Roku with two nodes reporting `hasFocus()`, one drawn focused until it was focused again (a library's Genres tab left the header strip's chip that way). Measured 2026-11-29 on a Streaming Stick 4K: in a bare node tree on the scene, `setFocus(false)` left no node focused or stuck, so the nested restore is the cause, not the platform.

Ruled out: banning `setFocus(false)` with a build gate. The player's OSD needs it: during a key event the button is handling, `setFocus(true)` on `VideoPlayerView` did not take focus from the OSD button, and only `osd.setFocus(false)` first emptied it (measured the same day; the ban broke every OSD and playback RTA case). With the restore deferred, a `setFocus(false)` followed by a `setFocus(true)` needs no recovery at all.

## decision-id: guide-refreshes-on-favorite-change

**date**: 2026-11-30
**status**: accepted
**partially-supersedes**: favorite-toggles-bump-version (the TV guide is now covered)
**related-files**: `components/ItemGrid/BaseGridView.bs`, `components/liveTv/schedule.bs`, `source/utils/guidePrograms.bs`

The TV guide refreshes its own channel list on return when `favoritesVersion` moved, on any filter, through `Schedule.refreshChannels()`, called from `BaseGridView.onScreenShown()` (`guideFavoritesStale()`). Every filter, not only Favorites, because the guide marks each favorite channel in its details pane and lists favorites first. The focus goes back to the channel the viewer was on, or the row it was on, clamped, when that channel left the list (`guidePrograms.refocusRow()`). A viewer who moves before the list arrives is not pulled back. `favoritesStale()` answers false while the guide shows, because `m.gridQuery` describes the last grid tab, not the guide.

Ruled out: refreshing an existing guide from `loadView()`, because `applyFilters()` already reloads the guide through its `filter` field and then calls `reloadGridItems()`, so every filter change would load twice. Refreshing on Favorites only, which leaves All stale and, without keeping the focus, puts the viewer on the first channel after every toggle. Patching `isFavorite` on the loaded channel nodes in place, which fixes the badge but not the order or the Favorites list.

## decision-id: screenshot-lossy-webp-store-frames

**date**: 2026-12-01
**status**: accepted
**partially-superseded-by**: `store-frames-in-screenshots-repo` (where the store frames are kept)
**related-files**: `scripts/capture-screenshots.js`, `scripts/screenshots-store.js`, `scripts/lib/screenshot-gallery.js`, `docs/dev/rta-tests.md`

Gallery screenshots are lossy WebP at quality 95, and the store PNGs come from the Roku's own frame. The Roku saves each screenshot as a baseline JPEG at about quality 75, so lossless WebP only stored that JPEG's artifacts at 3 to 6 times the size: the 30 en_US images were 16.0 MB lossless and 5.2 MB at quality 95, measured 2026-12-01 with sharp 0.35.6. The operator chose quality 95 from a side-by-side because quality 90 visibly degrades the watched check mark. The capture keeps each store screen's device frame in the gitignored `.store-frames/` folder at the repo root, outside `out/`, which every build clears, and `npm run screenshots:store` makes the PNGs from those frames, not from the gallery WebP, so the store listing never takes a second lossy step and the gallery's quality never affects it. The store step fails, naming each missing frame, when a store screen's frame is absent.

Ruled out: quality 90 (the check mark), and decoding the lossy gallery WebP for the store (one more lossy step on the most visible images).

## decision-id: rta-launch-reuse

**date**: 2026-12-01
**status**: accepted
**partially-superseded-by**: `rta-reuse-reads-session-filters` (session filters are read, not declared)
**related-files**: tests/rta/lib/launch.js, tests/rta/lib/nav.js

RTA tests that share a start reuse the running app through `startFrom()` and cold-restart only when something they depend on changed: the first test in a file, a different start, a registry key outside `LIVE_REGISTRY_KEYS`, a changed test hook (`RTA_HOOK_FIELDS`, gated against the specs by a scan), a passed hourly demo reset, or a failed previous test. Otherwise it writes live-read keys back to their post-start values, returns to Home with Back (`backToHome()` never presses Back on Home, where it opens the exit prompt), and reuses only when focus is on Home's row 0, column 0, the state a cold start gives. Measured on the Ultra test device on 2026-12-01: cold restarts were 52% of the seven slowest spec files (129 restarts in 128 tests, about 7 s each), and `search-navigation` went from 4.1 minutes and 18 restarts to 1.97 minutes and 3, all 18 tests passing.

Ruled out: an app-side reset hook (product test code, and it skips the path a viewer takes) and per-spec opt-in marks (each is a judgment a later edit can make wrong, coupling tests silently). Its blind spot is app state cached in memory but not in the registry; a test that changes such state calls `invalidateLaunch()`.

## decision-id: rta-early-stop-policy

**date**: 2026-12-03
**status**: accepted
**related-files**: tests/rta/setup/early-stop-reporter.js, scripts/rta-run.js, scripts/run-record.js

Full RTA runs distinguish an all-red startup from a device that stops answering after tests have passed. A cumulative failure limit could cut short a working run after unrelated test failures. Requiring an outage at startup would miss a stuck app or fixture while ECP still answers. Early stops retain their original failures and exit nonzero, but stay out of the full-suite flake baseline because the suite did not finish.

## decision-id: rta-affected-no-device-paths

**date**: 2026-12-04
**status**: accepted
**related-files**: scripts/rta-selection.js, scripts/rta-run.js

When every changed path is one that never reaches the device, `npm run test:rta:affected` prints "no device test needed" with the paths and exits 0 before it builds or takes the device lock. It writes no run-ledger row, so the result can never be read as a pass. Those paths are docs, agent files (`.claude/`, `AGENTS.md`, `CLAUDE.md`), lint tooling under `scripts/lint/` and the lint baselines (`.voice-baseline.tsv`, `.doc-voice-baseline.json`, `.promise-ratchet-baseline`). None of them is in the app build (`bsconfig-base.json`'s `files`) or imported by the RTA harness, so a run would only test what `main` already has. With no changed paths at all, the command still runs the full suite. A replay of the 50 most recent merged PRs on 2026-12-04 showed agent-file-only PRs (#1397, #1454) falling back to the full suite.

Ruled out: keeping the full fallback for these paths, since the commit that added it gave no reason, and a separate non-zero exit code, which would break `&&` chains and hooks on a correct outcome. Revisit if the build or the RTA harness ever imports a file under `scripts/lint/` or `.claude/`: that path then leaves the list.

## decision-id: rooibos-sweep-tag-tier

**date**: 2026-12-06
**status**: accepted
**related-files**: bsconfig-tests.json, bsconfig-tests-unit.json, bsconfig-tests-sweep.json, .github/workflows/device-unit-tests.yml, .github/workflows/rta-functional-tests.yml

A heavy seeded sweep (first, the SyncPlay fault sweep in `syncPlayConvergeSweep.spec.bs`) is its own suite tagged `sweep`, left out of `test:unit` and `test:all`, and run by `npm run test:unit:sweep`, the nightly device run, and a PR whose changes reach its code. It has to be a whole suite in its own file: Rooibos 6 checks an exclude tag per test, but an include-only build drops every suite without the tag, and a file holds one suite. Rejected: keeping the sweep in every run (it grows with SyncPlay, and measured 2026-12-01 on a Stick 4K the seeded runs took 65 s of a 333 s `test:unit`), and selecting Rooibos files by changed paths as RTA does (a second area map to keep true, when the cost sits in a few heavy sweeps). A SyncPlay change from outside the sweep's paths waits for the night.

## decision-id: ci-rta-logs-sealed

**date**: 2026-12-07
**status**: accepted
**related-files**: scripts/lib/rta-seal.js, scripts/rta-unseal.js, scripts/lib/rta-ci-seal.pub.pem, .github/workflows/rta-functional-tests.yml

A CI RTA attempt's private logs leave the runner only sealed. The attempt folder is encrypted to the public key committed in `scripts/lib/rta-ci-seal.pub.pem`, with an `AES-256-GCM` key wrapped by `RSA-OAEP` with `SHA-256` using Node's `crypto`. It is uploaded as `rta-private-<run>-<attempt>`, and `npm run rta:unseal` opens it with the operator's private key. The logs hold auth tokens, and approved fork PR jobs run as root in the same runner container. Rejected: a host folder mounted into the runner (fork jobs could read it), shipping the folder to the test-server host over the restricted SSH key (a fourth command word to secure, plus storage on the host), and correcting the docs only (a red run still cannot be diagnosed). A stranded registry snapshot is not restored automatically, because persisting it would put sign-in tokens where fork jobs read them. It rides inside the sealed artifact for a hand restore. Revisit if the runner stops being shared with fork jobs, or if the key is lost, since a lost key makes every sealed artifact unreadable.

## decision-id: rta-nightly-host-dispatch

**date**: 2026-12-07
**status**: accepted
**related-files**: .github/workflows/rta-functional-tests.yml, .github/workflows/rta-nightly-watch.yml, scripts/ci/rta-nightly-dispatch.sh, scripts/lib/rta-nightly-watch.js

The nightly RTA run starts from a `systemd` timer on the maintainer's server, not from GitHub's `schedule` event. Measured 2026-12-07 with `gh api repos/jellyrock/jellyrock/actions/runs?event=schedule --paginate`: none of 483 runs of this repo's two daily scheduled workflows (2026-02-16 to 2026-12-07) started within 20 minutes of its time; the monthly median delay grew from 149 minutes in February to 511 in December, worst 1,347. GitHub documents that it can delay the event with no bound, and the nightly must start by 01:15 Eastern. The timer dispatches the workflow at 00:40 Eastern with a `nightly` input, honored on `main` only and decided once as `check-skip`'s `night` output; those runs are named `RTA nightly`. Its token is fine-grained, for this repository only, with only Actions: write, and reaches a hardened `DynamicUser=` service through `LoadCredential=`.

The morning check stays on GitHub's scheduler, so a dead host is still reported. It reports the night of "now minus 7 hours", so a check GitHub delays past midnight still names the right night, and it warns from 14 days before the token expires (the `RTA_DISPATCH_TOKEN_EXPIRES` Actions variable). Ruled out: widening the window (runs drift into the day), keeping `schedule` (the night is never on time), a GitHub App key or an outside scheduling service on the host (broader or third-party credentials), and a dedicated host account (more upkeep than `systemd` credentials).

## decision-id: rta-no-default-server

**date**: 2026-12-07
**status**: accepted
**related-files**: `tests/rta/config.js`, `scripts/lib/env-config.cjs`, `scripts/rta-server-check.js`

RTA runs have no default Jellyfin server. With none set, reading `RTA_CONFIG.server` throws `NoServerError`. `test:rta`, `screenshots:capture` and `rta:preflight` refuse before the build or the device lock, and the public demo needs `RTA_DEMO=1`. A URL with no user, or one that is not HTTP or HTTPS, is refused the same way (`ServerSettingError`, one line naming the variable). `measure` needs no RTA server: it measures the server the device is on, named by `--server` or `--no-server`, and takes the run record's hourly-reset flag from that. A quiet fallback to the demo let full runs drive the wrong server unnoticed for a month (2026-10-31 to 2026-12-03). The refusal lives in a getter on `RTA_CONFIG`, so every reader is covered, including one added later. A guard in each entry point was ruled out because a new entry point that forgot it would bring back the silent demo. Refusing while `config.js` loads was ruled out because it breaks the video demos, `rta:restore` and `screenshots:store`, which never read the server. The opt-in is an environment variable, because `rta-run.js` passes its arguments to Vitest and the other entry points parse their own.

A server's `RTA_*` values may come from a file named by `JELLYROCK_RTA_ENV`, read after `.env` and the per-user file, because a test server's seed rewrites them on every reseed and a copy goes stale. Only `RTA_*` keys are read from it, so a fixture file can never change the device settings.

## decision-id: rta-known-failures-file

**date**: 2026-12-07
**status**: accepted
**related-files**: `tests/rta/known-failures.json`, `scripts/lib/known-failures.js`, `scripts/lint/known-failures.js`, `scripts/run-record.js`

Known RTA failures are listed in `tests/rta/known-failures.json` as `{ ref, match }` entries. `ref` is `fid:<slug>` for an open followup or `#<n>` for an issue, and the reason lives only there. A failure matches when every field the entry gives (`file`, `test`, `kind`, `label`) equals the failure record's, and an entry must give at least one of `file`, `test` or `label`, because `kind` alone would mark every timeout known. A match only prints, in the run summary and the ledger; it never changes an outcome or skips a retry. `npm run lint:known-failures` fails an entry whose `fid:` is not an open followup or whose `file` does not exist, so the change that closes a followup removes its entry. The file shipped empty: no followup had match values backed by a failure record.

Ruled out: patterns, since a loose one hides a real regression (a label carrying a per-server id gets a stable name instead); a list in prose, which nothing checks; a tag on the followup heading, which can't cover a flake tracked only as an issue and ties the runner to the journal's format; and deriving known failures from nightly history, which says a failure recurs, not why or where it is tracked.

## decision-id: guide-grid-starts-half-hour

**date**: 2026-12-12
**status**: accepted
**related-files**: `components/liveTv/schedule.bs`, `source/utils/guidePrograms.bs`

The TV guide's grid starts on a half hour (`guidePrograms.gridStartTime()`: the open time floored to the half hour, less 30 minutes), and the first open sets its own edge to the current half hour in `onChannelsLoaded()`. Roku's `TimeGrid` cannot scroll before `contentStartTime`. With the old start (the open time less 30 minutes), the firmware could put a first open's edge on that start, and a refresh's floored edge then fell before it and stayed there. Considered and ruled out: clamping inside `refocusEdge()`, which leaves an edge off the half hour that overlaps the time header's labels, and hiding the grid until the edge is set, which is not needed since the edge write runs in the same callback as the first content. Filter and search reloads set no edge, since the firmware's choice there is not measured.

The fix stays minimal because the guide is to be replaced by a component of its own: the `TimeGrid` screen gets fixes, not refinement.

## decision-id: paused-seek-resumes-playback

**date**: 2026-12-12
**status**: accepted
**related-files**: components/music/AudioPlayerView.bs, tests/rta/specs/in-screen-action-waits.spec.js

A committed seek resumes a paused song, and the RTA spec pins that rather than a paused state. A native seek sets only `m.audioPlayer.seek`, and the Roku `Audio` node resumes by itself; a server seek resumes through `control = "play"` in `onSeekStreamLoaded()`. So `in-screen-action-waits` checks that OK on a paused MP3 causes playing, then that Play pauses the song, which shows no seek wait held the key. Keeping a paused seek paused was ruled out: it would change what every seek does in two paths, for a behavior both paths already agree on. The probe that found it is in the batch 17 commit. Check it again if a Roku OS update changes how the `Audio` node seeks.

## decision-id: bslint-prefer-dot-access-off

**date**: 2026-12-13
**status**: accepted
**related-files**: `bslint.json`, `docs/dev/code-style.md`

The bslint rule `prefer-dot-access`, new in 1.0.0-alpha.59 at `warn`, is off. It asks for `aa.key` in place of `aa["key"]` only where the key's case cannot matter (reads and lowercase sets; it skips an uppercase set on an AA), so it catches no bug. On arrival it flagged 135 sites in 25 files. The key-casing bugs this repo has had were writes it exempts: an unquoted literal key sent the session socket's keep-alive as `messagetype` (#974), and a dot-assignment lowercased `conditions` and was harmless only because that endpoint ignores case (#870). The guard for that class stays the one in code-style.md's Associative array keys section: quoted keys, and a test that checks the casing through `FormatJson()`.

Ruled out: fixing every site and raising the rule to `error`, a 25-file churn for style alone, where 2 of the 135 suggested rewrites fail the BrighterScript type check (`dialog.items` collides with the node's `Items()` method, and dot access on a field added at runtime to a typed `roSGNodeNode`) and the message points at neither `setFields()` nor `getField()`. Also ruled out: fixing the sites and keeping `warn`, since nothing fails on a warning and they come back. Check it again when the rule leaves alpha, or if it starts to catch a write whose case reaches the outside.

## decision-id: store-frames-in-screenshots-repo

**date**: 2026-12-13
**status**: accepted
**partially-supersedes**: `screenshot-lossy-webp-store-frames` (where the store frames are kept)
**related-files**: `scripts/capture-screenshots.js`, `scripts/screenshots-store.js`, `scripts/lib/screenshot-gallery.js`, `scripts/screenshots-index.js`, `docs/dev/rta-tests.md`

The capture keeps each store screen's device frame in the screenshots repo, as `store/<locale>/<screen>.jpg`, and `npm run screenshots:publish` commits it with the gallery. `npm run screenshots:store` reads only published frames from the clone: it fast-forwards a clean main and refuses unpublished frames, local commits or another branch. It copies each frame unchanged: the store takes a 1920 by 1080 JPEG or PNG, and the Roku's JPEG converted to PNG has identical pixels at 5 to 12 times the size, measured 2026-12-13 on the 30 seed frames. The gitignored `.store-frames/` lived in the checkout that ran the capture, so a capture in a worktree left the main checkout with nothing to bundle, and the frames died with the worktree. The cost is repo growth on each store re-capture: 4.8 MB for 30 frames, measured 2026-12-13 with `du -sh`. jellyrock.app clones the repo blob-less and sparse, so its build skips them.

Ruled out: preferring local frames when their file times are newer (two sources, file times are unreliable, and an unpublished capture could ship), the gallery WebP (a second lossy step), converting the frames to PNG (no gain, and a bigger upload), and a per-user frame folder (one machine only, and unreviewed).

## decision-id: rta-failure-records-throw-site-tag

**date**: 2026-12-14
**status**: accepted
**related-files**: tests/rta/setup/run-record-reporter.js, scripts/run-record.js, tests/rta/lib/diagnostics.js, tests/rta/lib/jellyfin.js

Every failed RTA test leaves exactly one failure record. A throw site that writes its own record (`diagnosedError()`, a failed server request in `jellyfin.js`) marks the error it throws with `markRecorded()`. The run-record reporter, renamed from the timing reporter because it already writes the run record as each spec file ends and every run includes it, records the rest: a failed case as `test-failed`, and a failed suite hook or a spec file that failed to load as `suite-failed`. The hook case is needed because a failing `beforeAll` leaves its cases skipped with no error, so a reporter that read only cases would record nothing. Ruled out: recording every failed case even when its throw site already recorded one, which doubles the line and the count for every wait timeout; matching cases against `failures.jsonl` by test name, which ties two name formats together across processes; and a separate reporter, which a run passing `--reporter` drops unless it is also forced into the run. Evidence: on 2026-12-14, 180 of 501 failed runs across every checkout's ledger had an empty failure list, and a Vitest 5.1.2 probe showed that a property set on a thrown error reaches the reporter intact.

## decision-id: suite-names-capped-by-test

**date**: 2026-12-14
**status**: accepted
**related-files**: scripts/lib/rooibos-summary.cjs, tests/scripts/unit/lib/rooibos-summary.test.js

A `test:scripts` case fails any Rooibos `@suite` name too long for Rooibos to print whole. The Rooibos console reporter prints each suite on a fixed-width `> SUITE:` line that our `lineWidth` setting does not reach, and cuts a longer line to its start and `...`. A cut name cannot be found by grepping the console, `roku-test-output.log` or the run record's `timings` for the full name. The case reads the width and the cut rule from the source of Rooibos itself, so it follows a Rooibos change and fails when that source changes shape. Ruled out: having the runner swap cut names back to full ones in the run record, which leaves the console and log cut and depends on the exact output format; a docs-only note, which relies on being read; and patching Rooibos, whose only local patch was deleted in #1598. Evidence: on 2026-12-14, 12 suite names on `main` were cut, and a `test:all` run named all 342 suites it selects, so the cut was the only gap left.

## decision-id: spec-flake-proof-is-split

**date**: 2026-12-14
**status**: accepted
**related-files**: scripts/flake-baseline.js, scripts/rta-run.js

A spec's clean-run history calls a spec flaky only when it split at one commit: it passed and failed there on the same device, with the same runner arguments and a clean tree. That matches the usual definition of a flake (same code, different result). There is no pass rate across commits: this repo squash-merges, so branch commits never reach `main`, and a rate over "merged code" would skip most clean runs. A rate across commits would also mix code changes in with flakiness. `specHistory()` in `scripts/flake-baseline.js` reads the one run ledger every local checkout shares (decision `device-history-one-root`) without changing it.

## decision-id: run-records-tested-tree

**date**: 2026-12-14
**status**: accepted
**related-files**: scripts/run-record.js, docs/architecture/device-runs.md

Each device run records `tree`, the git tree hash of the code it tested, in place of a free-text note beside `dirty`. Epic #945 asked for a `--note` after a reviewer of #1354 counted a run made with its fixes disabled on purpose as a failure of the branch: `dirty: true` was its only sign, and 1,615 of 2,294 runs in every checkout's ledger carry it (counted 2026-12-14). A note helps only when someone remembers to type it. The tree is derived: a run tested commit X exactly when `git rev-parse X^{tree}` prints its `tree`, and it can later let a dirty run count for the commit it matches (followup `flake-check-counts-matching-dirty-tree`). It is hashed through a copy of the index, so the real index is never written. Ruled out: a `--note` flag (`rta-run.js` forwards every argument to Vitest, and three other entry points parse their own), a `RUN_NOTE` variable (it relies on memory), and closing the item by audit (someone reading the raw ledger could still be misled).

## decision-id: device-time-check-limits

**date**: 2026-12-14
**status**: accepted
**partially-superseded-by**: `device-time-newest-runs` (what a PR is compared with)
**related-files**: scripts/device-time-check.js, .github/workflows/device-unit-tests.yml, docs/architecture/device-runs.md

A PR whose device unit tests run slower than `main` turns the non-required `device-time` check red, and the job summary names the slow suites; the merge is not blocked (#915). The check compares per suite: a suite is slow when it is both 3 s and 25% over its median across the newest 10 clean passed `test:all` runs from `main` pushes on the same device, and the total is slow when the suites present on both sides sum to 10% over their medians. A suite without a baseline is listed and never flagged, so added tests never count as a slowdown, and under 5 baseline runs the check passes. The limits sit above the wobble of 25 clean `main` runs measured 2026-12-14 (totals 207.8 to 217.3 s, the largest suite excess +1.9 s, suites of 2 s or more at most +11%). Ruled out: a warning annotation (missed unless someone opens the run), a PR comment (a write token in a `pull_request_target` workflow), a total-only comparison (it flags added tests and hides one suite doubling), and a rank test per suite (with 342 suites, some cross by chance on every PR).

## decision-id: rta-spec-times-record-first

**date**: 2026-12-14
**status**: accepted
**related-files**: scripts/lib/rta-ci.js, scripts/lib/rta-execution.js, scripts/rta-run.js

The nightly RTA report (version 3) carries each finished spec file's time and case counts, so the morning check can name the spec that slowed (#915's nightly half). The slow-night check and its limits come in a second change, once about 10 nights show the real spread: local ledgers held 3 clean full runs, on another device, so no limit could be measured first. A reader accepts a spec time by the shape of its path, never by the spec files where it reads, so a rename never makes an old passed report unverified; the release proof reads reports up to 30 days old, and a version 2 report still reads byte for byte. Measured 2026-12-14: 7 nights ran 55 specs with a suite phase of 4044 to 4270 s, so one average spec doubling moves the total under 2%, and 63 commits touched the specs in the month before. Ruled out: the phase total alone (it misses one spec doubling and goes silent after every spec-set change), per-test times (a spec's `beforeAll` time belongs to no test, and the tests build on each other), and limits set before the data.

## decision-id: home-landing-reads-ledger

**date**: 2026-12-15
**status**: accepted
**related-files**: tests/rta/lib/steps.js, components/home/HomeRows.bs

After a cold start, `waitLandingSettled()` waits for Home's row list to publish a readiness record (`rtaReady`, component `homeRows`) that says `settled`, instead of waiting for the row structure to hold still for 1.5 s. `HomeRows` already declares a fill per row and resolves it when the row's data lands, failed or empty included, so `settled` is the app's own answer. Its three ledger blocks moved from `perfTiming` to `readiness`, the gate ADR 0068 set, so the screenshot build settles too. Measured 2026-12-15 on a Stick 4K, n=20: the rows last changed 4.55 to 5.15 s after the Home press, `settled` came at 4.5 to 5.0 s, and nothing changed after it on any start. A full `test:rta` then landed on Home 221 times at a mean of 4.55 s.

Ruled out: keeping the 1.5 s window, about a quarter of each cold start. Lowering it, since a sampled pause of up to 0.7 s between two changes leaves no headroom. Sharing `home.arrive()` starts through `startFrom()`, which could reuse at most 32 starts, and `deeplink.spec.js` relies on a fresh router. Re-evaluate if `HomeRows` gains a load that declares no fill.

## decision-id: rta-reuse-reads-session-filters

**date**: 2026-12-15
**status**: accepted
**partially-supersedes**: `rta-launch-reuse` (session filters are read, not declared)
**related-files**: tests/rta/lib/launch.js, tests/rta/specs/header-strip.spec.js, tests/rta/specs/library-tabs.spec.js

`startFrom()` reads the session's library filters (`user.libraryFilters`) with the rest of the app state and restarts only when a test left one set, since a cold start has none. Tests no longer call `invalidateLaunch()` for filters. State the library view owns, the letter rail and the voice box, needs no restart at all: Back destroys the view (ADR 0029), and `header-strip`'s open helper asserts each library opens with nothing narrowing it. A test that restarts the app itself no longer forces another restart, because the reuse check still restarts on any registry or hook change. Measured 2026-12-15 on a Stick 4K: `header-strip` went from 7 cold starts to 1 (107.9 s to 88.3 s), and `library-tabs` from 6 to 4 (151.8 s to 142.9 s).

Ruled out: resetting the filters live at each start (it writes app-internal state outside the settings ADR 0071 covers), and keeping one `invalidateLaunch()` per test (a declaration a later edit can make wrong; the letter-rail call had already outlived its reason).

## decision-id: rta-fail-requests-live

**date**: 2026-12-15
**status**: accepted
**related-files**: tests/rta/lib/launch.js

A reused RTA start writes `rtaFailRequests` back to its cold-start value instead of restarting, because the app reads it on each change: `ApiQueueTask` and `SideEffectTask` observe `m.global.rtaFailRequests` and swap in the new rules (`LIVE_HOOKS` in `launch.js`, each hook with its reader named). Two things a restart cleared are guarded instead. Reuse restarts while a slowed answer still holds a pool slot (`m.global.rtaHeldRequests` above 0), and it falls back to a cold start when Home shows a failed row or holds a section result in `rtaSectionResults` other than `ok`, which a failed refresh leaves with nothing on screen. Measured 2026-12-15 on the Stick 4K, running playback-start, home-failure and search-navigation: 42 passed on `main` and on the branch, restarts for a changed `rtaFailRequests` went from 19 to 0, and the three files took 329.6 s against 368.9 s. This extends `rta-launch-reuse`.

Ruled out: waiting for held answers to drain, which can take up to a test's hold and costs more than a restart; reloading Home's tab after every write-back, which pays a tab rebuild for what the fault check already catches; making every test hook live, since each other hook's reader is unchecked.

## decision-id: rta-arrange-tracks-global-writes

**date**: 2026-12-15
**status**: accepted
**related-files**: tests/rta/lib/arrange.js, tests/rta/lib/launch.js, tests/rta/lib/screens/home.js, tests/rta/lib/nav.js

`home.arrive()` starts through `startFrom()`, so a spec that arrives on Home reuses the running app like the other shared starts. The state a reuse cannot read is handled by tracking, not by declarations: `arrange()` records each `m.global` key path it writes, and the next `startFrom()` restarts unless that path is a test hook (compared by value) or a setting in `LIVE_SETTINGS` (written back). This replaced the two `invalidateLaunch()` calls that came right before such a write. The `deeplink` spec passes `fresh`, because its dedup reads the router's per-navigation `route.id`, which no read can compare. `playbackCinemaMode`, `playbackNextUpButtonSeconds` and `playbackPlayNextEpisode` joined `LIVE_SETTINGS`, each with its reader named. `backToHome()` now refuses an open dialog or an empty Favorites tab before any wait, since `waitHome()` would wait out its row timeout on either. Measured 2026-12-15 on the Stick 4K over the ten `home.arrive()` specs: 43 of 43 passed on `main` and in two passes of the branch, cold starts in tests went from 42 to 27, and the files took 630.0 s and 628.0 s against 654.7 s, before the `backToHome()` fix took home-page-settings from 67.6 s back to 47.2 s. This extends `rta-launch-reuse` and `rta-reuse-reads-session-filters`.

Ruled out: a `fresh` flag on each caller with unseen state, and an `invalidateLaunch()` in each test that leaves it, since a forgotten declaration shares state silently while a tracked write fails safe into a restart. Also ruled out: leaving `home.arrive()` cold, which gives up the reuse, and teaching `selectHomeTab()` to leave an empty Favorites tab, an unmeasured focus path that would save one cold start. Its blind spot is state set outside `arrange()` and scene-rooted writes to nodes that outlive a view (`#overhang.tabs`, `favoritesVersion`), neither used by a spec that shares starts today. The source fix for Home's two readiness rules is not built yet.

## decision-id: rta-library-landing-reuse

**date**: 2026-12-16
**status**: accepted

The RTA specs that open a library start through `home.arrive()`, with the landing written live by `liveLanding()`. Three of them needed a call. `rtaSkeletonHoldMs` joined `LIVE_HOOKS`, because `LoadItemsTask2` reads it on each genre load. Moving the `page-settings` test that sets it to the end of the file was rejected, since a later test added after it would bring the restart back unnoticed.

`backdrop-mode` keeps `uiShowBackdrop` as a seed, because the scene keeps the mode it decided until Home is next shown, and a shared start ends on Home. So its tests run grouped by the mode they start in, and a test placed out of its group costs a cold start.

`leaks` keeps its own cold start. Its per-visit delta compares two walks that each start cold, the condition `PER_VISIT_ROOT_BUDGET` was measured in, so sharing its starts was rejected.

Measured 2026-12-16 on the Stick 4K over the four specs: 25 of 25 passed on `main` (51e91ef7a) and on the branch. Cold starts went from 25 to 10, and the files took 246.8 s against 295.4 s. This extends `rta-arrange-tracks-global-writes`.

## decision-id: home-tabs-one-readiness-rule

**date**: 2026-12-16
**status**: accepted
**related-files**: source/home/rowListReadiness.bs, tests/rta/lib/home-list.js, tests/rta/lib/steps.js

Every Home tab's row list reports readiness through one per-row ledger (`rowListReadiness`): a fill per row, resolved when its load answers, painted when the visible span has resolved and checked again whenever the span is recomputed, settled when every row has. `waitHome()` and the cold-start landing both wait for the active list's ledger to settle, and the harness names Home's tabs in one table (`HOME_TABS`), so a new tab is one row there plus its own `begin`, `declareRow` and `resolveRow` calls; a unit test fails a tab whose list opens no ledger under its name. Rejected: `either` (pass on rows or on settled, which keeps the skeleton-row early pass), `minimal` (copy `HomeRows`' code into each list) and `unify-grids` (move library grids off `loadState` onto the ledger now), which is weighed again when a Genres tab is designed, since it may come in a grid shape.

## decision-id: rta-cold-start-reason-kinds

**date**: 2026-12-16
**status**: accepted
**related-files**: tests/rta/lib/driver.js, tests/rta/lib/step-timing.js, tests/rta/lib/launch.js

Every RTA cold start writes a `launch` record with a `cause` and its call `site`: `hardRelaunch()` takes a `reason` from the frozen `COLD_START_REASONS` set (`reuse-check`, `seed`, `under-test`, `sign-in`, `server-state`, `restore`) and writes the restart record itself, so no call site can skip it, and a scan test in `driver.test.js` fails a call that names none. Rejected free-text reasons at the call sites: a new wording would split a group, the same reason `FAILURE_KINDS` is frozen. `startFrom()` keeps its verdict text as `reason`, since its detail explains each restart; `cause` is the field to group by.

## decision-id: local-run-refuses-without-lock

**date**: 2026-12-18
**status**: accepted
**related-files**: scripts/device-lock.js, scripts/run-record.js, docs/dev/rta-tests.md

Outside CI, a device run that cannot take the lock (GitHub unreachable, no `gh` token, a device it cannot identify) refuses before it deploys, naming the reason and the override `RTA_SKIP_LOCK=1`. CI still goes ahead, recorded as degraded, since it is alone on its device; the run ledger records why as `lockReason`. Going ahead unlocked let a `run-roku-tests` run deploy over an RTA run that held the lock on 2026-11-10, and the ledger could not say why that run had no lock.

Ruled out: reading the lock before going ahead unlocked and refusing only if it is held, which misses the cases where the read fails too (GitHub down, the device not identified); and only recording the reason, which leaves the next run free to deploy over a held lock. The cost: a GitHub outage or a signed-out `gh` stops local device runs until it is fixed or the override is set.

## decision-id: rta-run-builds-before-deploy

**date**: 2026-12-18
**status**: accepted
**related-files**: scripts/rta-run.js, scripts/lib/rta-execution.js, package.json, scripts/rta-servers.js

`scripts/rta-run.js` runs `check:install` and `build` itself before every local deploy (`buildStepsBeforeDeploy()`), so a direct `node scripts/rta-run.js`, watch mode and a probe never sideload a Rooibos test build or an older build left in `build/`. It builds after taking the device lock, so a contended run is refused before it spends a build. CI builds in its own timed workflow step and `RTA_NO_DEPLOY=1` deploys nothing, so neither builds here; the npm scripts and `rta-servers.js` no longer build on their own.

Ruled out: refusing a `build/` that holds Rooibos files, which misses a build from an older commit (`measure --deploy` shipped one before it built for itself); and a build stamp checked at deploy, which every build config would have to write. A Rooibos build cannot be told apart by its manifest: `build:tdd` and `build` write the same `bs_const` line. The cost: a direct run builds first, which takes seconds.

## decision-id: restore-handoff-in-process-entries

**date**: 2026-12-18
**status**: accepted
**related-files**: `scripts/lib/restore-on-stop.js`, `scripts/lib/restore-takeover.js`, `scripts/rta-restore.js`, `scripts/device-lock.js`, `scripts/capture-screenshots.js`, `tests/rta/demos/run.mjs`

`screenshots:capture` and `demo` now hand their restore to `rta-restore.js --takeover` on a stop, as `rta-run.js` does since `rta-restore-outside-tree`. They drive the device from their own process, so they hand off and exit at once (`--wait-owner`). The helper waits for that process to be gone, killing it past the wait, and never restores while it lives. It launches the channel first only when nothing listens on the on-device component's port (`odcIsResident()`), with no fixed boot wait, because `rta-run.js` hands off at the end of every run. It frees the lock only while the run that handed off still holds it (`--holder-pid` and `--holder-started` against the lock's holder record), and leaves a lock whose holder it cannot read.

Ruled out: running the device work in a child process group, which keeps "Ctrl-C again to abandon" but cannot work for `demo`, whose ENTER prompt a background group cannot read; shipping the handoff without the holder check, which would add two callers of a release that deleted any run's lock; and always launching then waiting 10 s, which adds that wait to every `test:rta`. Left open: GitHub has no conditional ref delete, so a holder change between the read and the DELETE is not caught. Device evidence, 2026-12-18, Stick 4K: capture and demo stopped by a task stop restored clean and freed the lock, a forced closed-app takeover restored, and a lock another run took was left.

## decision-id: api-queue-snapshot-on-ask

**date**: 2026-12-19
**status**: accepted
**related-files**: source/api/apiQueueSnapshot.bs, components/api/ApiQueueTask.bs, source/api/apiPipeline.bs, tests/rta/lib/diagnostics.js

The request coordinator describes where every request is only when asked: a pipeline whose budget ran out, or the RTA harness when any wait gives up, writes `snapshotRequest`, and `ApiQueueTask.answerSnapshot()` answers with its slots, queue, unread children and recent deliveries. `apiQueueSnapshot.where()` names one request's place. The busy path pays two thread-local timestamps, a dispatch counter and one list push; every read that crosses threads happens inside the ask. `answerMissed` compares a per-dispatch sequence the slot echoes, never the request id, because ids repeat across loads; `delivered` is read with the pipeline's `drained.isDone` for the same reason. The harness asks too, not only the app, because a request with a long limit of its own (a grid page's 60 s) outlasts the harness's wait, so no app-side budget would fire.

Ruled out: logging each request on the busy path, which costs every request the app makes; raising `waitHome()` past the pipeline's 20 s budget, which would pass a test while users wait on a stuck row; and an asking from the app alone. Why now: followup `home-latest-row-stall-unexplained` recurred, and the readiness record's `open` list named the row, but no layer could say where its request was.

## decision-id: device-lock-conditional-writes

**date**: 2026-12-19
**status**: accepted
**related-files**: scripts/device-lock.js, tests/scripts/unit/device-lock.test.js, docs/architecture/device-runs.md

The device lock writes only conditionally. The holder record is a commit on the empty tree (the message holds the holder JSON, the committer date is the lease clock) instead of a tag object, and release, steal and heartbeat change the ref through `GraphQL updateRefs` with the expected old object id, so no read decides a write. Measured 2026-12-19 against this repo on scratch refs: a conditional move or delete succeeds on a commit ref and leaves the ref untouched when the expected object id is wrong or the ref is gone (5 of 5 each way), but the refusal is an untyped "Something went wrong" error, so any non-success means not done; a ref pointing at a tag object is refused with "Invalid object type tag, expected commit". The same day, a read right after a create came back 404 in 1 of 80 tries (2 of 24 on an older ref on 2026-08-10), and since #1634 such a read made `release()` skip its DELETE and leave the lock for its 15-minute lease. The heartbeat's `PATCH force: true` also overwrote another run's lock after `device:release --force` and a retake, and the steal's two-read gap only narrowed a race a conditional delete removes.

Ruled out: `reread` (keep tags, read again when release reads free), which shrinks the release leak but leaves the steal race and the heartbeat overwrite; and `delete-on-null` (delete when release reads free), which reopens what #1634 closed. For the changeover, `commit-only` over `compat`: new code reads only commit records and reports a tag record as held by a run from an older checkout, freed with `device:release` and never stolen, since that failure is safe and a second steal path would serve only stale checkouts. The 2026-12-10 refusal of `device-lock-refuses-just-released-lease` did not reproduce (create right after delete: 201 in 40 of 40; read right after delete: 404 in 40 of 40) and is closed; a recurrence is investigated as a new flaw, with this note as its history.

## decision-id: device-lock-campaign-hold

**date**: 2026-12-19
**status**: accepted
**related-files**: scripts/device-lock.js, tests/scripts/unit/device-lock.test.js, docs/architecture/device-runs.md, docs/dev/rta-tests.md

A multi-step device campaign holds the lock through one wrapper, `npm run device:hold -- --what <name> -- <command…>`. It takes the lock, runs the command with `JELLYROCK_DEVICE_LOCK_HOLD` set to the absolute path of its hold record (`run-hold-<pid>.json`, which carries the device key), and releases only once the command and any restore helper it left (`liveSnapshotOwner()`) are gone. A lock-taking tool inside that finds the variable, a live holder `pid` and its own device's key records `mode: inherited`, `locked: true` and the real `deviceKey`, and releases nothing. A tool on another device takes its own lock as before, and a dead holder or a missing record refuses. Before this, the only way to hold the device across tools was `RTA_SKIP_LOCK=1` inside a wrapper, which recorded every child as unlocked with no `deviceKey`. The record's prefix differs from the `F5` session's `hold-<pid>.json`, so `release-hold` never stops a campaign and `confirm-hold` never lets `F5` deploy over one.

Ruled out: `env` (start `device-lock.js hold` by hand and export the variable), which takes two terminals and leaves a forgotten hold renewing indefinitely; and `checkout` (any tool joins a live hold record in its checkout), which would let a `test:rta` deploy over an `F5` session in the same checkout, a case that is refused today. Worth re-evaluating: a child trusts the holder's `pid` and record, not the GitHub ref, so a `device:release --force` during a campaign goes unseen, as a single run's failed heartbeat does today.

## decision-id: device-check-reads-lock

**date**: 2026-12-19
**status**: accepted
**related-files**: scripts/device-check.js, scripts/device-lock.js

`device:check` says whether a run on each device would go, through the run's own checks: `lockPrecondition()` (the repo resolves, and there is a token outside CI) is the one check that `acquireDeviceLock()` and `device:check` share, and each device's line prints `device:status`'s state line. A device counts as free only when its lock is free or expired; when some are in use, the verdict names a free one with the `ROKU_IP=<host>` prefix. `readDeviceLock()` throws on an unresolved repo, since its `null` means free and nothing was read. Ruled out: calling `readDeviceLock()` alone, a second notion of whether a run can go that misses the refusals for a missing token or repo. The ODC line claims only an open port: a real ODC request per host was ruled out, since it needs RTA's client and owns the handshake hang and the closed-port crash `odc-probe.js` documents, and every test run redeploys, which clears a stuck component.

## decision-id: rta-restore-relaunch-after-crash

**date**: 2026-12-19
**status**: accepted
**related-files**: scripts/lib/restore-takeover.js, scripts/rta-run.js, scripts/rta-restore.js

A run that recorded an app crash has the restore helper relaunch the app before it restores (`launchIfAbsent()` with `crashed`, passed as `--relaunch`), because a crashed app stays resident, stopped in the debugger, holding the on-device component's port without answering. A restore that still fails after a crash names the one recovery that works, `restoreRecovery()`: fix the crash, then run `npm run test:rta` again, which restores the snapshot first. Ruled out: relaunching on every hand-off, which adds a cold start to the end of every run, and deploying a known-good build to restore, which costs minutes of build and depends on the state of `main`. The limit to recheck: a crash the runner never read (a stop before its crash read) still goes through the absent-only launch, and the kept snapshot is restored by the next run.

## decision-id: active-user-bound-to-server

**date**: 2026-12-19
**status**: accepted
**related-files**: source/loginRouter.bs, tests/rta/specs/sign-in-unreachable.spec.js

A saved token belongs to the server the user signed in on, so `resolveUser()` compares the active user's saved `serverId` with `m.global.server.id` before checking the token. When they differ, it shows the user picker and deletes nothing, so the user still opens on their own server later. Checking the token anyway was ruled out: another server answers 401, and the rejected path deleted the saved sign-in. Removing the user was ruled out for the same reason. A user saved without a `serverId` keeps the old behavior. The RTA case "a user saved for another server opens the user picker and keeps their token" pins it.

## decision-id: capture-readiness-render-tracking

**date**: 2026-12-19
**status**: accepted
**related-files**: `components/JRScene.bs`, `components/ui/rowitem/JRRowItem.bs`, `components/ItemGrid/GridItem.bs`, `tests/rta/capture.js`

The screenshot capture's image-readiness check decides that an image is on screen from Roku's `renderTracking` on the list cell that holds it, and from the visible and opacity chain up to the scene for an image outside any list. A cell whose list's texture manager is `hidden` or `destroyed` does not count. The check runs in the app, compiled only under `ENABLE_RTA`, and switches `enableRenderTracking` on for any list cell found with it off, so a new cell type needs no edit and the shipping app does no extra tracking work.

Two other sources were ruled out. Node positions: on Home on a Streaming Stick 4K (2026-12-19), RTA's tree left all 7 cells of the focused row unplaced, and `sceneBoundingRect()` put every row at the same height. The texture manager's window (`loadedRowRange`, `focusedColumns`): it says which images should be loaded, the visible rows plus two buffer rows each side, not which are on screen, and its column model is the unverified premise `appearance-signal-gates-departure-only` already refused to score against. Measured the same day, 10 of Home's 28 cells reported `renderTracking` other than `none`, and they were exactly the 10 tiles in the screenshot. Worth re-checking if a Roku OS release changes when `renderTracking` settles.

## decision-id: backdrop-reports-own-settle

**date**: 2026-12-20
**status**: accepted
**related-files**: `source/utils/imageReadiness.bs`, `components/ui/BackdropFader.bs`, `components/ItemGrid/PresentationBackdrop.bs`, `tests/rta/specs/image-readiness.spec.js`

A backdrop component reports its own settle to the image-readiness check. `BackdropFader` and `PresentationBackdrop` load each new image at opacity 0 and fade it in, so the walk, which skips any image at opacity 0, could not see a backdrop while it loaded and never waited for its fade. Each answers `imageSettled()`, computed live by `imageReadiness.backdropSettled()`: no fade running, no change queued, and the image cleared, failed, or loaded at full opacity. The walk asks every visible backdrop component on the scene and lists an unsettled one as `settling`. It follows the walk's `imageDeferred()` call on cells rather than a stored field, so there is nothing to keep in step and no race between the load and the fade's start.

Two other shapes were ruled out. A walk rule that waits on any running animation: the audio player restarts its position animation every second while it plays, so that screen would never settle without an exception list. A harness wait on the components' node paths: the shape `capture-readiness-render-tracking` turned down, since every capture path and the nightly gate would need it. A new component that fades an image in from opacity 0 must answer `imageSettled()` and join the walk's subtype check, or the check is blind to it.

## decision-id: held-image-reserved-address

**date**: 2026-12-20
**status**: accepted
**related-files**: `tests/rta/lib/arrange.js`, `tests/rta/specs/image-readiness.spec.js`

The image-readiness tests hold an image by pointing it at `http://192.0.2.1/held.png`, an address in RFC 5737's TEST-NET-1 block that no host answers, and let it through by pointing the same node at an image from the Jellyfin server. The test machine serves nothing. The earlier shape served the image from the test machine, so the Roku had to connect back to it, and CI's runner is an isolated container that nothing on the device's network can connect into. On 2026-12-20 a Streaming Stick 4K and a Roku Stick `3600X` (Roku OS 16.0.4) held such a load pending for 31 s before failing it; the tests hold an image for at most 8 s.

Two other shapes were ruled out. Opening a port into the runner would weaken a runner that CI keeps locked down because it runs on the maintainer's own hardware. Skipping the held cases where the device cannot reach the test machine would drop the nightly run's only coverage of the backdrops' `imageSettled()`. If a Roku OS release starts failing such a load within a few seconds, the held cases fail on "listed as pending", and this choice needs revisiting.

## decision-id: vitest-mocks-reset-config

**date**: 2026-12-20
**status**: accepted
**related-files**: `vitest.config.js`

The Vitest unit suite resets every mock to its default before each test (`mockReset: true` in `vitest.config.js`), so no test runs on a setup another test left behind, and test files do not reset mocks themselves. `vi.clearAllMocks()` clears call history but keeps each mock's implementation: that is how a `nav.test.js` block that set an empty Favorites tab broke `backToHome` and `navLibraryByType` whenever it ran first, which the fixed run order hid.

Two other shapes were ruled out. Resetting in each file needs every new file to remember it. A permanent shuffled order (`sequence.shuffle`) catches coupling the reset cannot, but it turns rare leaks into red runs on whichever PR reorders the tests, not the one that added the coupling. A shuffled run stays a one-off check: Vitest prints its seed, and `--sequence.seed` replays it. If a coupling that is not a mock recurs (a shared file, a module-level variable), revisit the shuffle.

## decision-id: dialogs-aim-focus-not-take

**date**: 2026-12-20
**status**: accepted
**related-files**: `source/utils/misc.bs`, `source/utils/dialogs.bs`, `source/utils/dialogClose.bs`, `components/dialogs/JRDialog.bs`, `components/dialogs/QuickConnectDialog.bs`, `components/dialogs/JRListDialog.bs`, `components/OverviewDialog.bs`

An overlay dialog never takes focus by itself. It records where focus enters it in `lastFocus` through `setFocusEntry()`, which moves focus only while the dialog already holds it, and `presentOverlayDialog()` and `closeOverlayDialog()` hand focus over through `restoreFocus()`, the contract screens already follow. Each dialog used to set focus on its own button from its layout, and layout runs again from late observers (a button's `isReady`, a text's `renderTracking`). A pass that landed after another node took focus pulled it back, so the closing dialog saw itself focused and gave focus to its opener. Under code coverage that broke a dialog focus test at random.

Two other shapes were ruled out. A `focusedChild` observer in each dialog that forwards focus to its button would add a second focus mechanism beside the screens' one. Guarding the layout's focus call and reordering `presentOverlayDialog()` would leave two rules to keep in step, and the reorder reaches every overlay dialog anyway. A new dialog or panel gets correct focus by setting its entry through `setFocusEntry()`.

## decision-id: app-exit-run-closes-failed

**date**: 2026-12-20
**status**: accepted
**related-files**: `scripts/run-roku-tests.js`, `scripts/run-record.js`, `scripts/lib/console-capture.js`

A Rooibos run whose app exits before its result closes `failed`, with an `app-exited` failure record carrying the exit code, the cases that ended and the suite running. `app-exited` is not in `BLOCKING_KINDS`, as `app-crash` is not, so the run counts in flake rates as the build's failure.

Two other outcomes were ruled out. `crashed` means nobody closed the run, but the runner closes it and names the exit. `blocked` would claim a dependency failed it, and what ends the app (an OS kill, for example `EXIT_SYSTEM_KILL`) is not known to be outside the build. Revisit if kills are shown to be the OS's own fault: adding `app-exited` to `BLOCKING_KINDS` then takes those runs out of the rates.

## decision-id: device-history-one-root

**date**: 2026-12-21
**status**: accepted
**related-files**: scripts/lib/device-state-path.cjs, scripts/flake-baseline.js, tests/scripts/setup/no-durable-writes.js, .github/workflows/device-unit-tests.yml

Local device runs keep their history (run ledgers, run records and consoles, measurements, registry snapshots, accepted records) in one private per-user folder, `$XDG_STATE_HOME/jellyrock/device-runs`, which `deviceStateRoot()` picks for every checkout. A folder inside each checkout was deleted with its worktree: the clean RTA history sat in 12 checkouts on 2026-12-14 and in 5 on 2026-12-21, and a snapshot left in one checkout was invisible from the others. One folder replaces reading every live checkout's ledger, which could never recover a removed one. Hold records and one run's output files stay in the checkout, since they belong to its processes.

CI device jobs set `DEVICE_STATE_IN_CHECKOUT=1` and keep `.device-runs/` in the checkout: the job uploads that run's `runs.jsonl` for the PR time check, and on a self-hosted runner a per-user ledger is never cleared, so each upload would carry every past run. `RTA_STATE_ROOT` still wins over both. The script suite points `XDG_STATE_HOME` at a temporary folder, and its isolation cases prove the redirect; its write guard does not watch the shared folder, because a device run in another checkout writes there legitimately and failed the suite in a reproduction. Ruled out: merging each checkout's old history on its first run, since a checkout with no further runs never merges and two that start together race.

## decision-id: syncplay-join-only-when-asked

**date**: 2026-12-22
**status**: accepted
**related-files**: `source/syncplay/syncPlayState.bs`, `components/syncplay/SyncPlayManager.bs`

A SyncPlay group update is acted on only when the member is in a group, or while a join or new group this app run asked for waits for its answer (`syncPlayState.takesUpdate()`). `GroupLeft` and `NotInGroup` are always taken, since the Leave posted at launch for the last session's group is answered to a member in no group. A leave does not clear a pending ask: a join made right after launch must survive that answer.

Why: a join can arrive that this app run never asked for. The Companion plugin sends its last unconfirmed batch again, and a relaunched app has confirmed nothing, so on an HTTPS server a relaunch seconds after an exit received the old `GroupJoined`, `PlayQueue` and `Unpause`, mounted the player, and was then dropped from the group by its own launch-time Leave. Jellyfin 10.7.0 to 10.7.2 also rejoin a session when its socket connects (`OnSessionControllerConnected()` in the server's `SyncPlayManager.cs`); from 10.7.3 to 12.4 a `GroupJoined` answers only that session's own New or Join (read from the server's source at those tags, 2026-12-22).

Ruled out: saving the plugin confirmation to the registry (it misses frames queued while the app was closed and adds a registry write per batch); having the plugin drop its held batch when a new app run polls (older plugins stay as they are, and a cast sent to wake the app could be dropped); answering an unasked join with a Leave (it can race a real join made right after launch); and a carve-out for 10.7.0 to 10.7.2 (the flaw would stay there).

Check again if a server version starts joining sessions by itself, for example to restore a group after a server restart: the rule would ignore that join. The 10.7.0 to 10.7.2 path is by reading only; no such server was run.

## decision-id: feature-groups-by-task

**date**: 2026-12-22
**status**: accepted
**related-files**: scripts/lib/feature-groups.js, docs/dev/feature-catalog, docs/dev/definition-of-done.md

Features are grouped by what the viewer is doing (Home, Libraries, Player), in one fixed list that the feature catalog uses now and the features index and screenshot gallery will share. The gallery's own groups are mostly kinds of media, which suits pictures of libraries but not features: sorting a library would fit Movies, Shows, Music or Playlists equally well, and casting or themes would fit none. Music, Live TV and Photos stay as groups for features that are only about them.

Ruled out: adding feature groups to the gallery's list, because the groups would overlap and some would have no feature page; and a separate list for the gallery, because two lists have to be kept in step. The cost is that the gallery's Movies and Shows sections will merge into one long Libraries section when it changes over.

## decision-id: dialogs-named-by-typed-list

**date**: 2026-12-22
**status**: accepted
**related-files**: `source/utils/dialogs.bs`, `scripts/lib/feature-catalog.js`, `tests/rta/lib/screens/overlayDialog.js`

Every dialog has a permanent name from one typed list, the `DialogId` enum in `source/utils/dialogs.bs`. Each helper requires one, and the open dialog carries it in `dialogId`. The feature catalog, the device tests and the failure reports read it; the app never branches on it. The two names a dialog already had cannot do this: every overlay shares the node id `jrDialog`, which closing and replacing rely on, and titles are translated and repeat (four SyncPlay dialogs are titled "SyncPlay").

Ruled out: ids typed as plain text, because a call that leaves its id out can still compile; naming the function that opens the dialog, because one function opens three and a rename would change the name; and the list in its own file in `source/enums/`, because the build keeps the empty file an enum compiles to and every component that imports it would load it. The enum itself compiles to no code, so the list can grow without cost to the app.

## decision-id: catalog-check-both-ways

**date**: 2026-12-22
**status**: accepted
**related-files**: `docs/dev/feature-catalog/exempt.yml`, `scripts/lib/app-surface.js`, `scripts/lib/feature-catalog.js`, `docs/dev/definition-of-done.md`

The feature catalog check goes both ways: what an entry names exists, and what the app has is in an entry. Every setting, dialog, screen or panel, and function that branches on the server's version is named by an entry or listed with a reason in one file, `exempt.yml`. An exemption fails once its name is gone from the app or in an entry. A screen or panel is a component built on `JRGroup`, the base the app's screens share, except the dialog components, which `DialogId` covers. A panel built on plain `Group` is not seen.

Ruled out: a comment beside each exempt item, because `settings.json` cannot hold comments and every other file type would need its own reader; a catalog entry marked `none` throughout, because it lists things that are not features and would inflate the features index built from the catalog later; and requiring an entry for every RTA spec, because most of the ones no entry names are benches, and an unnamed spec does not mean a missing feature.

## decision-id: syncplay-out-of-step-told

**date**: 2026-12-23
**status**: accepted
**related-files**: `source/syncplay/syncPlayConverge.bs`, `source/syncplay/syncPlayGroup.bs`, `source/syncplay/syncPlayPlayback.bs`, `components/syncplay/SyncPlayManager.bs`, `tests/source/shared/syncPlaySim.bs`, `tests/rta/specs/syncplay-correction.spec.js`

A SyncPlay member that follows a playing group and has no measured reading inside the drift bars for `OUT_OF_STEP_LIMIT_MS` (30 s) is told to the viewer once, by a toast that names pause and play. Nothing is written to the player. Every correction has a budget, so a member could be left out of step with nothing said: catch-ups spent and its ask refused, holds spent, left ahead, or a group that plays with no command saying where. The limit sits above every healthy stretch found. A simulator sweep of 2,000 seeds on a Streaming Stick 4K on 2026-12-22 had its longest stretch out of step at 3.7 s on clean seeds and 10.2 s with faults. Device soak records from 2026-11-29 on, 4,844 steps on three devices, had a longest settle of 21.4 s. `syncPlayConverge.noteStep()` keeps the time as a step of the loop, so `decide()` stays pure. The give-up in `catchUp()` that logged nothing now logs once (`catchUpSpent`).

Ruled out: a log line and a counter alone, which leave the viewer untold; a stream reload before the toast, because no run shows it helps where two catch-ups and an ask did not, and it freezes the picture and pauses the group; stopping the follow, which drops a member that may be half a second off; and a recorded no. The toast names pause and play because a group `Pause` makes every budget whole and the `Unpause` gives a new line. Four scripted simulator cases show that; no device run has started from a real give-up. The device test shortens the limit through `rtaSyncPlayOutOfStepLimitMs`, a field in RTA builds alone, to 1,500 ms: at 500 ms an ordinary resume raised the toast in 1 run of 10, and at 1,500 ms all 10 came from the forced correction (Streaming Stick 4K, 2026-12-23). Not covered: a group `Unpause` lost after a `Pause` that arrived leaves the member paused and not watched. Look again on a viewer report of the toast during ordinary play, or a soak that raises it.

## decision-id: preflight-checks-both-accounts

**date**: 2026-12-23
**status**: accepted
**related-files**: `scripts/rta-preflight.js`, `scripts/lib/rta-ci.js`, `tests/rta/lib/fixture-contract.js`

The RTA preflight checks the test server's content as both of its accounts. One list of checks, `checkContent()` in `scripts/rta-preflight.js`, runs as the test user and then as the screenshot user, and CI stops when the screenshot account was not checked. Once a need in `FIXTURE_NEEDS` is proved, it no longer excuses a feature from its screenshot, and the screenshot user takes that picture, so a check of the test user alone would let CI ask for a picture the account cannot show.

Ruled out: checking the test user alone, because the two accounts see different content and permissions. Cost accepted: a content gap in the screenshot account stops the whole night's run, the functional tests included, before the build.

## decision-id: syncplay-state-contradicts-command

**date**: 2026-12-23
**status**: accepted
**partially-superseded-by**: `syncplay-missed-seek-asks-paused` (the lost `Seek` it left open)
**related-files**: `source/syncplay/syncPlayGroup.bs`, `tests/source/shared/syncPlaySim.bs`, `tests/source/unit/syncplay/syncPlayConvergeScripted.spec.bs`

A group state update that contradicts the standing command makes `syncPlayGroup.stateChanged()` forget that command: a `Playing` update needs an `Unpause`, a `Paused` update a `Pause`. The member then asks where the group is, as it does whenever it holds no command. Before this, a member that missed an `Unpause` after a `Pause` stayed paused while the group played, asked nothing, and was never told. A missed `Pause` was the mirror: it played on alone while its model said it was in step. Both were reproduced in the simulator on 2026-12-23. One rule covers both directions because the cause is one: the model trusted the command when the server's state said otherwise.

The rule rests on the server sending a command before the state update it causes, read in the Jellyfin source at tags `v10.7.0` through `v12.4`. The companion plugin queues messages first in, first out, and the app applies frames in order. The server's socket keeps two overlapping sends in order: `ManagedWebSocket` in .NET 9 and 10, which Jellyfin 10.11 and 12.4 build on, queues them first in, first out. The .NET versions under older servers were not read. Measured on 2026-12-23: 276 saved device consoles from 2026-11-01 on held 20,282 moves to `Playing` and 6,962 to `Paused`, and none came over a command that contradicts it. If the order did flip, the cost is one extra `Ready`, which the server answers with the current command.

Ruled out: watching such a member so the viewer is told after 30 s, which reports the fault and leaves the member out; a rule for `Playing` alone, which leaves the same hole facing the other way; and a rule on the `Waiting` state alone, which is consistent with a `Pause`, a `Seek` or an old `Unpause`.

Not covered, and still open:

- **A lost `Seek`,** which holds the whole group in `Waiting`. The update's `Reason` is `Seek` then (read at tags `v10.7.0`, `v10.11.0` and `v12.4`), so a rule can tell. It needs its own design: servers up to 12.0 accept a playing member's `Ready` from the wrong position, so the ask that brings a member in on 12.4 would not on those.
- **A lost `Stop`,** which no state update follows, so nothing contradicts the old command.
- **A member whose state updates are lost too.**

Reopen on a console that shows a state update before its command, or `group state forgot the command` on a healthy link with `heldByMe` false and a command other than `Stop`.

## decision-id: syncplay-missed-seek-asks-paused

**date**: 2026-12-23
**status**: accepted
**partially-supersedes**: `syncplay-state-contradicts-command` (the lost `Seek` it left open)
**related-files**: `source/syncplay/syncPlayGroup.bs`, `source/syncplay/syncPlayConverge.bs`, `tests/source/shared/syncPlaySim.bs`, `tests/source/unit/syncplay/syncPlayConvergeScripted.spec.bs`

A member that missed a group `Seek` now asks where the group is, and says in that ask that its node is not playing. Before this it kept to its old command, never sent the `Ready` the server waited for, and held the whole group in `Waiting`. Two choices make the rule.

The pairing: the server's Seek handler sends the `Seek` command to every member and then a `Waiting` update whose `Reason` is `Seek` (`WaitingGroupState`, read at tags `v10.7.0`, `v10.11.0`, `v12.0`, `v12.1` and `v12.4`). So `syncPlayGroup.stateUpdated()` takes such an update with no `Seek` command since the last state update as a missed Seek, forgets the standing command and sets `seekMissed`. This covers a second Seek in a group that already waits, which a rule on a change of state alone would miss. Ruled out: acting only on a move into `Waiting` over a command that is not a `Seek`. The cost is one extra ask when the app set a `Seek` aside as older than the join or the item.

The ask: while `seekMissed` stands, each `Ready` says not playing. Servers up to 12.0 check a `Ready`'s position only when it says not playing. They take a playing member as ready from any position, and tell the others to resume later by the distance to the point. Every version answers a not-playing `Ready` more than 500 ms from the point with a `Seek` to that member. Ruled out: pausing the node first so the ask is true, which adds a state to the engine and a pause before a seek on one node; a branch on the server's version, two paths for no gain; the rule alone, which on old servers trades a stuck group for a late one; and building nothing. The cost is a flag that is untrue for about one round trip.

Checked on 2026-12-23 in the simulator, which gained a switch for the older check: the new cases failed before the rule, and with the rule but the ask still saying playing, the old-server cases failed on the group's start still to come. Not run: a real group, and any server before 12.4. No device has shown a lost frame, and neither transport loses one frame alone, so this guards a case only the simulator has produced.

Reopen on `group state forgot the command` with reason `Seek` in a console where the `Seek` command had arrived, on a server version that reads `IsPlaying` in a `Ready` for more than the position check and the elapsed time, or on a viewer report of a pause or jump right after another member's seek.

## decision-id: syncplay-lost-frames-ask-where

**date**: 2026-12-23
**status**: accepted
**related-files**: `source/syncplay/syncPlayGroup.bs`, `source/syncplay/syncPlayConverge.bs`, `components/syncplay/SyncPlayManager.bs`, `tests/source/shared/syncPlaySim.bs`

A reopened session socket, or a gap in the inbox's numbers, makes the group model forget the standing command and this member's own hold (`syncPlayGroup.framesLost()`), and the member asks where the group is. Before this, a command lost together with its state update left a member out of step with no correction and no toast. Neither transport loses one frame alone, so a loss is a run of frames around one of those two events, and the app already saw both. The ask recovers any command, and goes again until one comes: the server answers it by the group's state, and a group that waits to pause answers a right position with nothing while another member loads (read in the Jellyfin source at tags `v10.7.0`, `v10.11.0` and `v12.4`). One flag, `commandMissed` (renamed from `seekMissed`), serves a missed `Seek` and both events, because all three need the same thing: ask until a command comes, and say the node is not playing, as decision `syncplay-missed-seek-asks-paused` explains. While the flag stands and no command names a place, a node that takes no pause makes the member ask before it may halt, since the recovery seek has no target until the answer. A press of the viewer's that the server may not have heard goes before the ask, because the answer is a command, which ends the viewer's own ask. The answer brings no state update, so `stateChanged()` is told of every update, not only of one that names a new state.

Ruled out: a time limit on `heldByMe`, which guards a loss with no known path and would run in every wait this member causes; a second flag with the same effect; and a per-message rule for each lost frame. Checked on 2026-12-23 in the simulator on a Streaming Stick 4K: 1,000 fault seeds with runs of frames lost, against each server behavior, had no failed seed. One (10594) halted by the rule for a node that takes no pause. Before the ask-before-halt condition, 6 of those seeds halted. Not run: a real reconnect that kept the membership, which no known tool can force. A server that sees the socket close ends the membership, and the rejoin brings the whole state. Not covered: a frame lost with neither event seen, as when a Companion plugin older than 0.3.0 loses a poll answer, and a queue update lost in a group already playing the new item. Reopen on a console that shows `frames may be lost` on a healthy link, or a member out of step with neither event logged.

## decision-id: syncplay-refused-ready-sent-again

**date**: 2026-12-24
**status**: accepted
**partially-superseded-by**: `syncplay-late-command-keeps-ready` (what ends a sent `Ready`)
**related-files**: `source/syncplay/syncPlayGroup.bs`, `source/syncplay/syncPlayConverge.bs`, `tests/source/unit/syncplay/syncPlayGroup.spec.bs`, `tests/source/unit/syncplay/syncPlayConvergeScripted.spec.bs`, `tests/source/unit/syncplay/syncPlayConvergeSweep.spec.bs`

A member sends its `Ready` again when a `Waiting` update whose reason is `Ready` follows a `Ready` of its own with no command or item change between (`readySinceCommand`, read in `syncPlayGroup.stateUpdated()`, which starts a new wait). The server refuses a `Ready` from the wrong place with a `Seek` to that member alone, then that update to the whole group. It sends the update only for a refusal and names no member in it (read in `WaitingGroupState.cs` and `AbstractGroupState.cs` at Jellyfin tag `v12.4`, 2026-12-24). The app settles a `Ready` when its request succeeds, so a member whose `Seek` was lost believed it was taken, and the group stayed in `Waiting`: for good on a server up to 12.0, and for the server's 30 s wait limit each time from 12.1 (`DefaultGroupWaitTimeout` in `Group.cs`, at `v12.1` and `v12.4` and not at `v12.0`). The second `Ready` draws the `Seek` again when this member was the refused one. When another member was, the server checks it as it checks any: it takes one from a paused member at the point, and refuses one more than 500 ms from the point with a `Seek`, which a member that plays on after a stall can be. The first such `Ready` goes at once, and any further one no sooner than `whereEveryMs` after the last, until a command or an item change (`syncPlayConverge.resendIsHeld()`).

Ruled out: asking every 3 s until a command comes, because a group due to pause answers an accepted `Ready` with nothing while another member loads, so the member would ask for the whole load; keeping the `Ready` owed until a command or the wait's end, which removes the early settling but changes every wait and needs a soak; no pace at all, because each refusal also sends the update to the whole group, and with every corrective `Seek` lost a simulated member sent 155 `Ready` reports in 20 s (Streaming Stick 4K, 2026-12-24); and a fixed number of tries, which leaves the group waiting once they are spent. Cost accepted: one member's correction can draw an extra `Ready` from another Roku that has had no command since its own, mostly in a group due to pause. Checked on 2026-12-24 in the simulator on a Streaming Stick 4K: the wide sweep (1,000 clean and 1,000 fault seeds) had no failed case, where six fault seeds had ended in `Waiting` before, and scripted cases in the unit suite lose one corrective `Seek` and every one. Not run: a real group on a device, a real group of three or more, and a lost `Seek` on a device. Not covered: a `Seek` and its update both lost, which falls to decision `syncplay-lost-frames-ask-where`, and a command sent before this member's `Ready` that arrives after it, which clears `readySinceCommand` and hides a refusal. Reopen on a report of a group stuck waiting after a member's `Ready`, on the console line `group may have refused this member's ready` repeating on a healthy link, or on a server release that sends that update for an accepted `Ready`.

## decision-id: syncplay-ready-waits-for-press

**date**: 2026-12-24
**status**: accepted
**partially-superseded-by**: `syncplay-press-outlives-other-commands` (what ends a lost press)
**related-files**: `source/syncplay/syncPlayConverge.bs`, `tests/source/unit/syncplay/syncPlayConvergeScripted.spec.bs`

A member holds the `Ready` it owes a waiting group while a press of the viewer's may not have reached the server (`syncPlayConverge.isViewerAskUndelivered()`, read in `reportAction()`). The server answers a `Ready` with a command, and a command ends the viewer's ask, so the press was never sent again. In the simulator a pause pressed after a stall, with the link down for 1, 4 or 9 s, left the group playing 3 times in 3 (Streaming Stick 4K, 2026-12-24). The press now goes again first and the `Ready` follows once its request arrives, as the ask for where the group is already did (decision `syncplay-lost-frames-ask-where`). A `Ready` owed again after a refusal is held the same way.

The wait has a limit (`syncPlayConverge.pressHoldsReady()`): after the press's usual tries, the `Ready` goes out beside its next slower try, about 11 s after the press when no reply comes. A waiting server answers a pause with no command. With no limit, a pause whose replies took over 3 s, or that the server kept failing, left the simulated group in `Waiting` for a whole 60 s run (2026-12-24).

Ruled out: ending the press in `syncPlayGroup.command()` only for a command of the kind that press draws. It also saved a press lost before another member's `Seek`, but it lets an old press go out after another member's newer one and changes a rule every command passes through. So a later command from another member still ends a lost press, on purpose. Also ruled out: sending the `Ready` once the first slower try had failed, because it went ahead of the press's next try and a pause pressed in a 12 s outage was lost. Cost accepted: the group can wait on this member for about 11 s after a press that never reads as delivered, and longer if the `Ready` is lost too. A press the server keeps failing is lost once the `Ready` gets through. Checked on 2026-12-24 in the simulator on a Streaming Stick 4K: the wide sweep (1,000 clean and 1,000 fault seeds) had no failed case. Not run: a real group on a device, a play press or a seek lost while the group waits (the simulator's server ignores a play request while it waits), and any server before 12.4. Reopen on a report of a group that waits on a Roku whose viewer pressed a control on a bad link, or of a press undone after another member's command.

## decision-id: syncplay-moved-pause-point-stays

**date**: 2026-12-24
**status**: accepted
**related-files**: `source/syncplay/syncPlayConverge.bs`, `tests/source/shared/syncPlaySim.bs`

When a pause is pressed during a wait that began as the group played, the server ends the wait with its pause point moved ahead by the wait's length. Two scripted members on a 12.4.0 test server saw it on 2026-12-24: a 7.1 s wait moved the point from 65,528 ms to 72,586 ms, and a 12.1 s wait from 65,567 ms to 77,699 ms. A paused member does not seek to that point (`syncPlayConverge.standingAction()`). It stays where the wait stood and catches up at the next play. In the simulator a member 3,982 ms behind the moved point was in step 3.2 s after the play (Streaming Stick 4K, 2026-12-24).

Ruled out: a rule that sends a paused member to a paused group's point when it is more than 500 ms away. Play would then start in step, but every pause passes through that rule, and a seek on a paused player resumes it, so the app would have to pause it again on landing. Cost accepted: after this sequence a Roku starts about 3 s late. The film that passed during the wait is skipped for the whole group either way, which is the server's doing. Not measured: a real Roku in such a group, what other clients do with such a pause, and any server before 12.4. Reopen on a viewer report of a late start after a pause that followed buffering.

## decision-id: syncplay-stall-recovery-plays-on

**date**: 2026-12-24
**status**: accepted
**related-files**: `source/syncplay/syncPlayConverge.bs`, `tests/source/unit/syncplay/syncPlayConvergeScripted.spec.bs`

A member that recovers from a stall keeps playing and reports `Ready` as it plays, even when the group is due to pause (the `playsOnPurpose` rule in `syncPlayConverge.reportAction()`). The rule stays as it is. With nothing lost it costs nothing: in the simulator the member recovered about 1 s behind the group's point, was never more than 86 ms past it, and the group paused 1.4 s after the other member's press. With the member's first two `Ready` reports lost (the scripted helper `memberPastThePoint()`), it played up to 5.2 s past the point. The server's `Seek` then brought it back, and the group paused 2.4 s after the link returned. Both runs gave the same readings against both ways a server checks a `Ready` (Streaming Stick 4K, 2026-12-24). After either, the member stands where the wait stood, as decision `syncplay-moved-pause-point-stays` says.

Ruled out: the member remembers a state update that says the group will pause, heard during the wait its stall caused, then pauses on recovery and reports `Ready` paused. It removes the play-on only when that update arrived, on a link that is already losing messages. It adds state to the group model, and a wrong or stale one would freeze a member in a group that plays until the next command. Cost accepted: on such a link the viewer can see about 5 s of film play, then a jump back and a pause. A second way in was seen on a 12.4.0 test server (2026-12-24, two scripted members): the server takes a `Ready` within 500 ms of the point and sends no command while another member still buffers and the group is due to pause, so that member plays on until the other is ready (4 s in that run). Not measured: a real Roku in either case. Reopen on a viewer report of a rewind after buffering, or a console that shows a `Ready` refused after a stall.

## decision-id: rta-viewer-account-per-case

**date**: 2026-12-24
**status**: accepted
**related-files**: `tests/rta/lib/viewer.js`, `tests/rta/screens.js`, `tests/rta/specs/viewing-history.spec.js`

A device test, or a screen in the registry, that needs a viewing history, a Home order or a right makes its own Jellyfin account with `newViewer()`. The account is switched off afterwards, and deleted once the next one exists and Jellyfin has had a second to settle. Two Jellyfin faults, both read in 12.4 and reproduced 2026-12-24, set that order. A new account takes the number of the newest account when that one was deleted, and with it the deleted account's watch history (jellyfin/jellyfin#18698). And the whole server exits when an account is deleted within half a second of a change to its watch data while a session of it is still open.

Saving and restoring the main test account was ruled out because a Home order cannot be removed once set: on Jellyfin 12.4, measured 2026-12-24, posting the preferences without a Home slot keeps it, and posting it blank stores Jellyfin's default. Two Roku devices on one server would also disturb each other. Keeping the history on the test server was ruled out because its saved dates go stale.

The cost is that making an account needs an administrator, so these cases skip on the public demo server. A screen that is also worth drawing without the account (`viewerOptional`) is drawn as the usual account there.

## decision-id: syncplay-skip-to-sync-setting-retired

**date**: 2026-12-24
**status**: accepted
**related-files**: `source/syncplay/syncPlayPlayback.bs`, `source/syncplay/syncPlayConverge.bs`

SyncPlay gets no skip-to-sync setting. The first plan copied the setting from jellyfin-web, off by default. The engine that shipped corrects without one: a member more than 400 ms behind the group seeks ahead to rejoin it (`SKIP_TO_SYNC_MIN_MS`, the comparison's `behindBarMs`), and one more than 150 ms ahead holds. A setting could only turn that correction off, and a member with it off would stay behind for good.

Ruled out: a switch for the one known cost of a catch-up. On a 100 Mbps test video about one catch-up in four paused the whole group until the seek landed (Streaming Stick 4K and Ultra, 2026-11-18). If that cost matters, the fix is in the catch-up, where every viewer gets it. Viewers had reported nothing about SyncPlay since `v3.6.0` (operator, 2026-12-22). Reopen on a viewer who asks to turn the catch-up off, or a report of group pauses on files with a high bitrate.

## decision-id: syncplay-sim-checked-by-recordings

**date**: 2026-12-24
**status**: accepted
**related-files**: `tests/source/shared/syncPlaySim.bs`, `tests/source/shared/syncPlayServerReplay.bs`, `scripts/syncplay-record-server.js`

The simulator's server is checked against files recorded from a real Jellyfin server. `npm run syncplay:record-server` plays scenarios with two scripted members and saves what each sent and received, and `syncPlaySimServer.spec.bs` replays each file into the simulator's server on every unit run. The model was written by hand, and four reads of the server's source in one week each found a gap in it. A file marked `differs` is a gap the model is known to have: the spec fails once the gap is closed, so the mark cannot outlive it. On 2026-12-24, against a 12.4.0 server, 9 scenarios matched and 6 differed.

Ruled out: a second copy of the model in JavaScript compared live with the server, since the two copies could drift apart; a comparison run on a Roku beside a live server, which needs a device, a server and a socket in one run and blurs the points with device timing; and a written list of the model's limits, read again by hand at each server release, which is what had already missed the gaps. The first change adds the check alone and fixes no gap, because each fix adds a branch to the simulator's server and moves every seeded run. Only 12.4 is recorded, the one version the test server runs. Reopen when the test server can run a second version, or when a recording has gone stale behind a Jellyfin release.

## decision-id: syncplay-past-point-reloads

**date**: 2026-12-25
**status**: accepted
**related-files**: `source/syncplay/syncPlayConverge.bs`, `source/syncplay/syncPlayGroup.bs`, `components/syncplay/SyncPlayManager.bs`

A member whose node is paused past a standing group's point, after its one seek there, loads its stream again at the point, once per point (`syncPlayConverge.pausedPastPoint()`, `group.pointReloaded`, read in `standingAction()`). A reload in place starts at the group's point (`SyncPlayManager.reloadStart()`). The node gets there when its seek lands and it then plays on while a run of lost frames hides the group's state. The server refuses a `Ready` more than 500 ms from the point, and the member had no way back: it reported `Ready` again and again until the server's 30 s limit, and a server up to 12.0 has no limit. In the simulator one seeded run sent 165 in about 22 s (Streaming Stick 4K, 2026-12-25).

Ruled out: a second seek to the point. A second seek to one place has preceded every frozen player seen, and before PR #1412 two seeks on a paused node froze a low-end Stick in 3 of 10 rounds (2026-11-21). Also ruled out: asking the group to come to where the member stands, as a node short of the point does. The other viewers would skip film they had not watched, for a mistake that was one member's. Also ruled out: only slowing the repeated `Ready`, which leaves the member off the point. Cost accepted: that member waits through a load of a few seconds while the group stands, and a load can land short of its start, which the short-landing rules then handle.

Worth checking again: the case was found by a simulator run with the other member's readiness modeled. It was never seen on a device or a real server, and no device test reaches the rule.

## decision-id: syncplay-sim-models-start-delay

**date**: 2026-12-27
**status**: accepted
**related-files**: `tests/source/shared/syncPlaySim.bs`, `scripts/syncplay-record-server.js`

The simulator's server dates an `Unpause` from each member's ping, as the real server does: twice the highest ping, at least 500 ms, and a member that never pinged counts as 500 ms. It used a fixed 500 ms. Measured 2026-12-27 on a 12.4.0 server with two scripted members: 500 ms with both pinging 10 ms, 1000 ms when one never pinged, and 800 ms with one pinging 400 ms. The second member of a device test does not ping unless a case has it do so, so those runs start 1000 ms ahead, a lead the simulator never gave the app. A seeded run keeps 500 ms, so no seed moves, and scripted cases cover the longer leads. The 500 ms minimum after a wait holds from 12.0. Releases 10.7 to 10.11 compare it in the wrong unit, so there the start is twice the highest ping ahead, 20 ms with fast links (read in the source at `v10.7.7` to `v10.11.11`, 2026-12-27; no such server was recorded). `startsSoonAfterWait` models it.

Three other things the server does that no recorded file covers are kept as limits of the model. It clamps a position to the film's length and drops the elapsed time of a `Ready` whose clock is over 2 s off: no path in the app is known to send either. It answers a `Ready` or `Buffering` that names the wrong playlist item: that waits for the simulator's second playlist item. The Idle state, `Stop`, a new queue, next and previous, queue edits, repeat, shuffle, `SetIgnoreWait` and a member that joins or leaves are not modeled: they belong to device tests, and modeling each in turn has no end. Ruled out: keeping all four as limits, which leaves the one gap every device run already differs on, and a scenario for every item. Reopen a limit when a fault is traced to it.

## decision-id: syncplay-late-command-keeps-ready

**date**: 2026-12-27
**status**: accepted
**partially-supersedes**: `syncplay-refused-ready-sent-again` (what ends a sent `Ready`)
**related-files**: `source/syncplay/syncPlayGroup.bs`, `tests/source/unit/syncplay/syncPlayGroup.spec.bs`, `tests/source/unit/syncplay/syncPlayConvergeScripted.spec.bs`

A `Ready` this member sent stands, as one a `Waiting` update for a `Ready` can be about, until something shows the server dealt with it: a `Seek`, the group leaving `Waiting`, an item change or a new follow (`readyStands` in `syncPlayGroup`, renamed from `readySinceCommand`). A `Pause` or an `Unpause` no longer ends it. Any command used to, so a `Pause` the server sent before it handled the `Ready`, arriving after the `Ready` went out, hid a refusal whose corrective `Seek` was lost, and the group stayed in `Waiting`: for good on a server up to 12.0, and for the 30 s wait limit from 12.1. The rule reads only the order frames arrive in. No clock on the member's side can tell such a `Pause` from an answer, since the server sends its answer the moment it handles the `Ready`.

Ruled out: comparing the command's `emittedAtMs` with when the `Ready` left, on the clock estimate. It was built first, and a review showed it misses a `Pause` sent while the `Ready` is on its way, which the simulator's request takes 10 to 60 ms to cover; a margin of half the round trip narrows that window and cannot close it. Also ruled out: a recorded no, because the wait never ends on an older server. Cost accepted, wider than the earlier note's: in a group of three or more, each refusal of one member's `Ready` draws one more paced `Ready` from every Roku that sent one in the same wait and has had no `Seek` since, also one a `Pause` had answered. Checked on 2026-12-27 in the simulator on a Streaming Stick 4K: the scripted case "one such Seek lost and a Pause from before the server handled the Ready" pauses together with the `Pause` sent 30 ms before, 1 ms after and 8 ms after the `Ready` left, against both server behaviors, and ended in `Waiting` under the old rule; the wide sweep (1,000 clean seeds and 1,000 fault seeds for each fault setting) had no failed case. Not run: a real group on a device, where no known tool delays one command. Not measured: the extra `Ready` reports in a group of three, since the simulator has two members. Not covered: the other things `command()` ends for any command, such as the viewer's unanswered press. Reopen on the console line `group may have refused this member's ready` repeating on a healthy link, or on a group stuck waiting after a member's `Ready`.

## decision-id: syncplay-press-outlives-other-commands

**date**: 2026-12-28
**status**: accepted
**partially-supersedes**: `syncplay-ready-waits-for-press` (what ends a lost press)
**related-files**: `source/syncplay/syncPlayGroup.bs`, `source/syncplay/syncPlayConverge.bs`, `tests/source/shared/syncPlaySim.bs`, `tests/source/unit/syncplay/syncPlayGroup.spec.bs`, `tests/source/unit/syncplay/syncPlayConverge.spec.bs`, `tests/source/unit/syncplay/syncPlayConvergeScripted.spec.bs`, `tests/source/unit/syncplay/syncPlayConvergeSweep.spec.bs`

A press of the viewer's that the server may not have heard (`syncPlayGroup.isViewerAskUndelivered()`) ends only on what answers it (`answersViewerAsk()`): an `Unpause` for a play, a `Seek` to the asked position for a seek, and for a pause a `Pause` in a group whose state is `Paused`. Any other command still says where the group is. This lasts while the press is on its usual tries (`isOnUsualTries()`), which each press counts for itself. After them any command ends the press, as before, and a `Stop` always does. The server may have sent a command before the press reached it, and `command()` ended the press and settled its request, so a press whose request then failed was never sent again. In the simulator the other member's `Seek` reached the server 1 ms before the press, and the press's first try was lost. A pause press left the group playing and a play press left it paused, and without the `Seek` both presses went again (low-end Roku Stick and Streaming Stick 4K, 2026-12-28). No clock on the member's side can tell such a command from an answer (decision `syncplay-late-command-keeps-ready`), so the rule reads frame order, the group's state and the request's own result. The pause, play and seek handlers of the server's playing, paused and waiting group states send the same frames at Jellyfin tags `v10.7.7`, `v10.8.13`, `v10.9.11`, `v10.10.7`, `v10.11.11` and `v12.0` to `v12.4` (compared 2026-12-28). A playing or paused group answers the member that asked with a command of the press's kind. A waiting group answers a pause or a play with a state update alone, and there the request's success ends the doubt. A seek's command carries the position clamped to the item's length, so a seek pressed past the end ends on its request's success.

Five more parts keep a press from being lost or from landing wrong, each with a case that failed first. A `Pause` alone is no answer: the server sends one to every ready member when another member stalls, and plays on after, so the state update behind it decides. The member's own asks wait for the press (`askIsTaken()`), because they share its request slot and one sent first took its place. A new or restarted item ends a seek or a play press made before it, because the server starts a new item by itself and takes a play press in that wait as forcing the start (`WaitingGroupState`, `v12.4`). While a pause press stands, `wants()` names the point of a `Seek` or a `Pause`. Without it, a `Seek` that crossed a pause press on a healthy link drew a `Ready` from the old place, a refusal and one more round (up to 180 ms in the simulator). A pause the server took also ends once the group plays, because the `Unpause` of a later play can be lost. The simulator now checks the promise itself (`notePress()`): a press its server never heard is not dropped before its usual tries, in every seeded run.

Ruled out: the same rule with no limit, which `syncplay-ready-waits-for-press` had ruled out because an old press could go out after another member's newer command. Drafted and run, it failed four scripted cases that decision settled: a pause the server never got outlived the server's forced start and paused the group about 40 s after the press, and the group waited past 20 s on this member's `Ready` in three cases (low-end Roku Stick, 2026-12-28). The limit bounds that to the usual tries, about 10 s with no reply. Also ruled out: ending the limit when the viewer is told the group cannot be reached (`toldUnreachable`), because a report's failure sets it too and it outlasts the outage, so a new press had no protection; no change, which leaves the press dropped; and a clock comparison. Cost accepted: a press up to about 10 s old can follow another member's newer command. A play press a waiting server took, with its reply lost, goes a second time when another member's command arrives during its usual tries, and a wait due to play takes that as forcing the start (one scripted case). A viewer who presses again after being told is told again if that press fails too. Kept with no code: `command()` also ends this member's hold on the group for any command. An `Unpause` sent before the server handled this member's `Buffering` ends the hold. The member then seeks ahead, is refused with a `Seek` and comes back. The group stood about 6.8 s where it would have stood about 4.0 s, and ended in step in six simulator runs (2026-12-28). The missed-command flag is safe by reading and was not run: frames arrive in order, so the first command after a loss was sent after it. Checked on 2026-12-28 in the simulator on two test Roku devices: the SyncPlay specs, 623 of 623, the sweep, 11 of 11, and a wide sweep of 6,000 seeded runs, 3,000 of them with ten more presses each and, in 2,500 of those, half of this member's asks lost. No press was dropped. Before these parts, the same check failed 15 of 160 such runs. Three wide runs (seeds 10135, 10264 and 10434) ended out of step for another reason, a catch-up on a young transcode that falls back to its stream's start, and did so with and without these parts. Not run: a real group on a device, a new item in the simulator (its playlist has one item, so unit cases cover it), and any server older than 12.4 (source only). Reopen on a report of a press that did nothing on a healthy link, of a pause or play that landed seconds after another member's seek, or of a group forced to start while a member still loaded after a play press.

## decision-id: device-time-newest-runs

**date**: 2026-12-28
**status**: accepted
**partially-supersedes**: `device-time-check-limits` (what a PR is compared with)
**related-files**: scripts/device-time-check.js, docs/architecture/device-runs.md

The `device-time` check compares each suite, and the total, with the slowest of the newest 3 clean passed `test:all` runs from `main`, not the median of the newest 10. The limits do not change. Merging a slower PR accepts its time. Under the median, a merged slowdown took about five more `main` runs to be accepted and smaller ones piled up: #1760 went red at 7.0 s against 3.9 s though `main` already took 6.6 s. Replayed over 100 stored CI runs (2026-12-22 to 2026-12-29), the old rule flagged 1 of 62, wrongly, and the new one none of 80.

Ruled out: a label or list of accepted times (upkeep for a check that cannot block a merge), the median of the newest 3 (needs two `main` runs to accept a slowdown), and the newest run alone (one fast run would set the bar). Cost accepted: creep across many PRs is reported in the job summary and never flagged. Reopen if a suite's creep goes unnoticed there.

## decision-id: transcode-stopped-twice

**date**: 2026-12-29
**status**: accepted
**related-files**: `components/video/VideoPlayerView.bs`, `source/utils/playbackEnd.bs`, `components/api/SideEffectTask.bs`, `source/api/sideEffectHold.bs`, `source/api/apiPool.bs`

The end of a stream the server transcodes asks the server to stop its transcode twice: the stop report, then a stop-encoding request for the same play session `TRANSCODE_RESTOP_DELAY_MS` later (`reportPlaybackEnd()`, `stopsTranscodeAgain()`). The stop report alone can be undone on the server. A segment request the Roku player sent before the stop starts ffmpeg again for the stopped play session, and a transcode restarted that way can run to the film's end with no viewer and leave its segments behind. Measured 2026-12-28 on a Stick 4K against a local Jellyfin 12.4 server, in 300 SyncPlay item steps before the change: 9 of 151 transcodes were started again after their stop, the last 2.85 s after it, and 3 ran on and left about 110 segments each. With the change, measured 2026-12-29 the same way: all 150 transcoded play sessions got the second request and no file was left. The server matches the request by play session alone (read at `v10.7.7`, `v10.11.11` and `v12.4`), each load gets a new play session, and the kill it runs does not close a Live TV live stream, so the request cannot touch another stream.

The side-effect task owns the wait (`SubmitSideEffect(req, sendAfterMs)`, `sideEffectHold`), because it lives for the whole session: the request still goes out after Back, a deep link or voice "stop" has destroyed the player. A request without a delay is sent as before. The request can arrive later than its delay, since the task sends one request at a time, and later is as good. A held request keeps the login it was submitted under, because a server switch during the wait would otherwise send the new server's token to the old one. A stream played again under the same play session takes its held request back (`cancelHeldSideEffect()`). Kept as a cost: a request still held when the app closes is lost, and the server's own 60 s kill timer is then the only cleanup.

Ruled out: a timer in the player host, which is destroyed with the player and so covers only an item change inside it; a new app-wide node with a timer, a component and a global field for one use; sending the stop-encoding request at once, which comes before the restart it is meant to end; and a recovery only in the server, which this app cannot ship to the servers its viewers run.

## decision-id: guide-voice-search-window

**date**: 2026-12-29
**status**: accepted
**related-files**: `source/utils/guideVoice.bs`, `components/liveTv/LoadChannelsTask.bs`, `components/liveTv/schedule.bs`

A voice search in the TV guide keeps the channels it names, by name or number, and the channels with a matching program on now or starting within 2 hours (`guideVoice.SOON_S`). The app matches the titles itself, because the server's schedule request (`/LiveTv/Programs`) takes no search term and ignores one, but does honor a time window. Two hours is about what the guide shows without scrolling, so a viewer can see why each channel is listed. The Search screen finds programs that air later.

Ruled out: the whole week of programs, because a common word is then on nearly every channel and the filter hides nothing; programs on now only, because it misses what is about to start; and the server's item search (`/Items`), which does match titles but ignored every date filter tried on Jellyfin 12.4, so it also returns programs that have ended. Measured 2026-12-29 on a generated guide of 500 channels, "football" kept all 500 over the week, 89 to 109 within 2 hours and 27 to 51 on now only, depending on the hour. Reopen if the server's schedule request gains a search term.

## decision-id: syncplay-restart-pause-at-start

**date**: 2026-12-29
**status**: accepted
**partially-supersedes**: `syncplay-duplicate-restart-absorbed` (when the ready branch ends)
**related-files**: `components/syncplay/SyncPlayManager.bs`, `source/syncplay/syncPlayQueue.bs`, `source/syncplay/syncPlayPlayback.bs`

A duplicate restart still finds this member ready when the last command since the restart is a `Pause` or a `Seek` standing at the item's start, within `READY_TOLERANCE_MS` (`syncPlayPlayback.commandHoldsItemStart`). A server sends a member that is ready before the others a `Pause` at the group's point, which after a restart is the start. The old rule read any command newer than the restart as the group playing again, so the item loaded twice. Measured 2026-12-29 on a Streaming Stick 4K against a 12.4 server: the restart case of `syncplay-wait.spec.js` failed twice without the change and passed 3 of 3 runs with it. An `Unpause`, a `Stop`, and a `Pause` or `Seek` further in still load.

Ruled out: ending the branch only when the last command is an `Unpause`, because a viewer's pause mid-film is also a `Pause` newer than the restart, and the member would answer ready away from the start. Remembering an `Unpause` since the restart, which adds state to the manager and leaves a `Seek` during the wait needing its own rule. Reading the group's `Waiting` state, because the state update and the queue update arrive in either order. Not run: servers other than 12.4, and a pause within the tolerance of the start after the group played, which is absorbed.

## decision-id: audio-track-title-when-several

**date**: 2026-12-29
**status**: accepted
**related-files**: `source/utils/mediaDisplayTitle.bs`, `source/utils/trackPickerOptions.bs`, `components/ItemDetails.bs`

The player's Audio list and the details page's Audio menu take their rows from `audioTrackEntries()`, which names a track by the rule subtitle lists use (`subtitle-track-label-shared`, now `titledTrackLabel()`): its own Title first, then what the Title does not say. The audio lists had lost the Title, so a commentary and the main track both read "English AAC stereo". Unlike subtitles, audio uses the Title only when the video has more than one audio track. A lone track gives nothing to choose from, and its Title is often a line the encoder left, such as "ISO Media file produced by Google Inc.": of the 8 test-server videos with a named audio track on 2026-12-29, 7 had one track.

Ruled out: the Title on every track, which puts those encoder lines on the details page of single-track videos. The Title only when two rows would read the same, which leaves a commentary in another format unnamed and makes one track's label depend on the others. A list of junk phrases to drop, which would never be complete; on a video with several tracks such a line can still show, beside the language and format.

## decision-id: syncplay-finished-item-gives-up

**date**: 2026-12-30
**status**: accepted
**related-files**: `source/syncplay/syncPlayConverge.bs`, `source/syncplay/syncPlayGroup.bs`, `components/syncplay/SyncPlayManager.bs`

A member whose item ended asks the group for the next one, and the server answers with a new queue, never in the reply. When no queue comes, the member asks once more after `nextAgainMs`, and past `nextGiveUpMs` from the item's end it halts and its player closes, with the notice a halt already shows (`syncPlayConverge.askAction()`, `gaveUpOnNext()`). That holds whether the ask was taken or kept failing. Before, a finished player stayed up and drew nothing until Back: measured 2026-12-30 on a Streaming Stick 4K against Jellyfin 12.4.0, for 100 s after the item's end with an ask that was answered and no queue after it, and no notice at all. The same server answered a real ask with its queue in about 40 ms, and ignored a repeat naming the item the group had left, so a second ask cannot skip a video there. The give-up time is the server's own limit on a group wait.

Ruled out: leaving it as a known limit, because the viewer is told nothing in the answered case. Halting with no second ask, because one lost request would end the follow. Asking again with no end, because a server that never answers leaves the blank screen for good. A shorter give-up time, because the push channel of an HTTPS server with the companion plugin is not measured. A new notice that says why, because it would be English only in every other language until translated. Not run: a repeat ask on servers before 12.4.

## decision-id: syncplay-web-member-headless-chrome

**date**: 2026-12-30
**status**: accepted
**related-files**: tests/rta/lib/webMember.js, tests/rta/specs/syncplay-web-member.spec.js

One SyncPlay device spec has a real second player: jellyfin-web, as the server under test serves it, in a headless Chrome on the machine that runs the suite. Every other spec scripts that member, so nothing had tested two players against each other, and the alternative was a person driving a browser once before each release. The spec is kept so that each server version, which ships its own web client, is checked the same way.

Chrome is driven over its remote debugging protocol with the socket client Node ships. A browser-automation package was ruled out: the member needs a dozen page actions, and a package would add a dependency and a browser download to every checkout. A machine with no Chrome skips the cases with a printed reason, where failing would block every such machine and leaving the spec out of the suite would hide the gap. CI's device runner is such a machine today. A film's start is not held to the drift bars, which apply from the first pause, resume or seek: a new video starts off the group's line by an amount of the device's own, and a strict check there failed about one start in ten on a 512 MB Roku Stick (measured 2026-12-30). Hold the start to the bars once a new stream keeps what the last one learned.

## decision-id: song-shown-from-its-stream-answer

**date**: 2026-12-31
**status**: accepted
**supersedes**: audio-metadata-release-on-track-change
**related-files**: `components/music/AudioPlayerView.bs`, `source/api/items.bs`

The music player shows each song from the item `AudioStream()` reads when it loads that song, never only from the queue, and has no metadata request of its own. A queue is often filled from a list, and Jellyfin 12 leaves an artist's backdrop out of a list: its batched artist lookup (`FindArtists`) does not load the artists' images. Measured 2026-12-31 on a Stick 4K against 12.4: an album or an artist played with no backdrop, and one song played by itself had it. No request is added, because a song never plays without that read, and no late answer can put the last song's title over the next one, which the replaced note guarded against.

Ruled out: asking for the song again when the queue's copy has no backdrop (one more request for every song whose artist has none), and building the address from the artist's id (a 404 when there is no picture, and a changed picture stays cached with no tag). Library, search and Home still read lists, so they wait for a fix in Jellyfin.

## decision-id: helper-arguments-counted-by-lint

**date**: 2026-12-31
**status**: accepted
**related-files**: `scripts/lint/eslint-rules/imported-call-arguments.js`, `eslint.config.js`

A call to a function imported from another file of this repo must pass every argument the function requires, and a local ESLint rule (`jellyrock-calls/imported-call-arguments`) checks it. A parameter that may be left out has a default where the function is written. JavaScript accepts a call with too few arguments, so when `introFor()` gained `session` (#1780), the one caller that was missed loaded and linted, and only the nightly of 2026-12-31 found it. An ESLint rule shows the mistake in the editor and needs no new script or workflow.

Ruled out: TypeScript's `checkJs`, the usual answer. It takes the parameters of an undocumented JavaScript function as optional, so on the commit that failed it reported 1,075 other errors and not this call (measured 2026-12-31, `strict` off). Also ruled out: only a written rule to run every case of an edited spec, which depends on someone following it. The rule does not check a method, such as `itemDetails.settled()`, because the syntax does not say which function runs. Look at TypeScript again if the helpers get documented types for another reason.

## decision-id: syncplay-stale-queue-rejoins

**date**: 2026-12-31
**status**: accepted
**related-files**: `source/syncplay/syncPlayState.bs`, `components/syncplay/SyncPlayManager.bs`

A member that missed the queue update for a new playing item holds a queue the group has left. Each command the group sends then names a playlist item the member does not hold, and `acceptsCommand()` sets it aside. After `STALE_QUEUE_COMMANDS` such commands in a row (`syncPlayState.namesUnknownItem()`) the member joins its group again, through the path a lost membership takes (`SyncPlayManager.onUnknownItemCommand()`, `rejoinGroup()`), inside the same limit on rejoins. With no rejoin left it leaves and is told. Measured 2026-12-31 on Jellyfin 12.4.0 with two scripted members: a group playing without the member answered its `Ready` with an `Unpause` naming the new item and no queue (three of three runs), and a Join by a member already in the group brought `GroupJoined` and the full queue (two runs).

Ruled out: asking again, because a playing group never answers with the queue. A halt with the usual notice, because Resume with Group loads from the member's own stale queue (`loadGroupItem()`) and would halt again. Leaving the group and telling the viewer at once, because a rejoin mends it with nothing for the viewer to do. Acting on the first such command, though frames arrive in order and one already means an update was lost: three leaves room for doubt and costs a few seconds. Not run: the stale state in the app on a device, and a Join by an existing member on a server before 12.4.

## decision-id: pr-only-pictures-shared-branch

**date**: 2027-01-01
**status**: accepted
**related-files**: `scripts/screenshots-pr.js`, `scripts/lib/pr-pictures.js`, `scripts/lib/pr-pictures-github.js`

Pictures that only a pull request shows live on one branch of `jellyrock/screenshots`, `pr-pictures`, in a folder for each pull request. It is never merged or cleared, because old comments link to it. They link by branch and file name, not by commit, so its history can be squashed later without breaking a kept picture. Ruled out: a branch for each pull request, which would have to be kept forever too, and clearing old folders on a schedule, which would empty old comments. It adds to [ADR 0074](adr/0074-pull-request-carries-its-pictures.md), whose gallery pictures keep a branch of their own until the merge.

## decision-id: eslint-ignores-read-gitignore

**date**: 2027-01-01
**status**: accepted
**related-files**: `eslint.config.js`, `.gitignore`, `tests/scripts/unit/lint/eslint-config-ignores.test.js`

ESLint takes its ignore list from `.gitignore`, through `includeIgnoreFile`, which the installed ESLint exports. The config keeps by hand only what git does not ignore: `locale/` and `.claude/`, tracked folders it skips on purpose, and `.cache/`, where git ignores one folder only. A new gitignored scratch folder therefore needs no entry in `eslint.config.js`. The list kept in the config had been a second copy of `.gitignore`, caught up by hand for three folders before, and it missed `.device-runs/`: a script saved there failed `npm run lint` and the pre-push hook four times between 2026-12-30 and 2027-01-01, on a file nobody can commit.

Ruled out: adding `.device-runs/` to the hand-kept list, which fixes one folder and leaves the copy to drift again. The cost of reading `.gitignore` is that a pattern there which matches a tracked script would take that script out of the lint without a word. The test fails when any tracked script outside `locale/` and `.claude/` is ignored. Look again if a tracked script ever has to be gitignored on purpose.

## decision-id: syncplay-queue-before-join-held

**date**: 2027-01-01
**status**: accepted
**related-files**: `source/syncplay/syncPlayState.bs`, `components/syncplay/SyncPlayManager.bs`

A queue update that arrives while a join has no answer yet is held (`syncPlayState.waitsForJoin()`), and applied once the group answers if it is that group's (`SyncPlayManager.applyHeldQueue()`, `heldQueueIsFor()`). It is dropped on a refusal and on a leave. Applied at once, it was written for a member in no group, since every update is taken while a join is pending (`takesUpdate()`). The join's own queue update carries the same `LastUpdate`, so it read as stale (`syncPlayQueue.isStaleQueueUpdate()`) and was dropped, and the group's item never loaded. Measured 2027-01-01 on Jellyfin 12.4 over HTTP: a device case for a lost queue update failed 5 of 5 short runs on a Streaming Stick 4K, each console read showing `PlayQueue` before `GroupJoined`, and passed 4 of 4 with the hold.

Ruled out: taking nothing but the join's answer and refusals before the membership, because it rests on every server sending the join's queue after `GroupJoined`, seen on 12.4 only. Forgetting the queue's stamp at `GroupJoined`, because the early update is still written for a member in no group. Not checked: why the server sends the early update; its timing fits an answer to a `Ready` for the old item. Look again if a server is found that sends a join's only queue before `GroupJoined`, which the hold already takes.

## decision-id: syncplay-give-up-no-device-case

**date**: 2027-01-01
**status**: accepted
**related-files**: `tests/rta/specs/syncplay-correction.spec.js`, `tests/source/unit/syncplay/syncPlayConvergeScripted.spec.bs`

The out-of-step notice after a real give-up (the catch-ups or the holds spent, then the limit passed) has no device case, on purpose. A give-up is a device's own behavior: seeks that land short again and again, or resumes that run on past each stop. A test hook would force the state and not cause it. What a forced state could show is already shown: each give-up runs in the simulator's scripted cases, and the notice's path to the screen has a device case with the limit shortened (`rtaSyncPlayOutOfStepLimitMs`), 10 of 10 on a Streaming Stick 4K on 2026-12-23.

Ruled out: a hook that marks the catch-ups as spent, because its case would repeat those two and add a test-only path in the manager. Look again if a device is found that gives up in ordinary use, since its console would then be a real case to keep.

## Migrated to ADRs

These decisions were promoted to numbered ADRs on the operating-model
convergence (audit-before-migrate). Old `decision-id` references resolve here:

| former decision-id | now |
|---|---|
| `icons-material-rounded-house-style` | [ADR 0003](adr/0003-icons-material-rounded-house-style.md) |
| `icons-outlined-by-default` | [ADR 0004](adr/0004-icons-outlined-by-default.md) |
| `jrplaceholder-themed-composition` | [ADR 0005](adr/0005-jrplaceholder-themed-composition.md) |
| `per-issue-crash-enrichment` | [ADR 0006](adr/0006-per-issue-crash-enrichment.md) |
| `server-upgrade-anchor-strategy` | [ADR 0007](adr/0007-server-upgrade-anchor-strategy.md) |
| `server-upgrade-issue-filing` | [ADR 0008](adr/0008-server-upgrade-issue-filing.md) |
| `server-upgrade-proactive-ci` | [ADR 0009](adr/0009-server-upgrade-proactive-ci.md) |
| `server-upgrade-phase5-maturation` | [ADR 0010](adr/0010-server-upgrade-phase5-maturation.md) |
| `server-upgrade-phase6` | [ADR 0011](adr/0011-server-upgrade-phase6.md) |
| `promise-native-interface-fetchres-exception` | [ADR 0012](adr/0012-promise-native-interface-fetchres-exception.md) |
| `auto-abandon-promises-bsc-plugin` | [ADR 0013](adr/0013-auto-abandon-promises-bsc-plugin.md) |
| `non-pool-http-stays-task-blocking` | [ADR 0014](adr/0014-non-pool-http-stays-task-blocking.md) |
| `server-upgrade-anchor-vs-resolved-decoupling` | [ADR 0015](adr/0015-server-upgrade-anchor-vs-resolved-decoupling.md) |
| `global-signin-language` | [ADR 0016](adr/0016-global-signin-language.md) |
| `rta-functional-tests-vitest` | [ADR 0017](adr/0017-rta-functional-tests-vitest.md) |
| `episode-queue-starts-fresh` | [ADR 0038](adr/0038-queue-arrival-starts-fresh.md) |
| `bare-array-bodies-accept-items-wrapper` | [ADR 0039](adr/0039-list-endpoint-shape-in-pool.md) |
| `page-menu-flat-no-entry-cap` | [ADR 0064](adr/0064-page-menu-flat-at-any-count.md) |
