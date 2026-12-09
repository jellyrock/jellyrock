---
name: new-api-version
description: "Stand up a new Jellyfin apiVersion tier (V3, V4, …) when an upstream release changes the shape of an endpoint JellyRock uses, so a new `if m.getApiVersion() >= N` level must guard it. Walks every surface that moves together (the boundary map, `resolveApiVersion()`, the dispatch branches, the device profile, the manifest clamp, the docs) and stops after each step. Use when `/server-upgrade`'s release-candidate triage finds such a shift. Not for a new endpoint or field inside the current tier, or a stored-settings change (use /new-migration)."
model: sonnet
effort: medium
user-invocable: true
allowed-tools: Read, Edit, Write, Grep, Glob, Bash(npm run docs:api-manifest:*), Bash(npm run lint:apiversion-consistency:*), Bash(npm run lint:endpoint-availability:*), Bash(npm run lint:docs:*), Bash(npm run test:scripts:*), Bash(grep:*), Bash(git grep:*), Bash(rg:*), Bash(date:*)
---

# /new-api-version: stand up a new `apiVersion` tier

A run adds tier `N` to every surface that dispatches by it, following [Add an API tier](../../../docs/dev/jellyfin-server-versioning.md#add-an-api-tier) step by step, and leaves a tier the validators accept.

**Watch for:** stop after each step, show the user its diff and wait for their go-ahead: two systems read the boundary map, and a half-built tier dispatches to dead code.

Three twins must agree: [`jellyfin-version-boundaries.yml`](../../../docs/dev/jellyfin-version-boundaries.yml) (what the server-upgrade tooling reads), `resolveApiVersion()` in [`source/utils/misc.bs`](../../../source/utils/misc.bs) (what the app runs to pick the tier), and the `sdkVN.bs` file names the manifest generator keys off. When they disagree, a dispatch branch is dead code or the tooling's tier analysis is wrong.

## Confirm a new tier is warranted

A new tier is justified only when an endpoint JellyRock uses changes shape so that one new `>= N` branch must guard it (a moved path, a restructured request or response, a moved parameter), as V1 to V2 did. An added field is handled in place with `isValid()` or `??`, and a new endpoint uses the top tier's `>= 2` shape (see [`source/api/CLAUDE.md`](../../../source/api/CLAUDE.md)): if that is all this is, stop and say so. Otherwise ask the user to name each breaking change and the server version `X` that introduces it (usually from `/server-upgrade`'s release-candidate triage). Go no further without `X`.

## Move the boundary map and `resolveApiVersion()` together

The two halves of one fact ship in one change set.

1. **Boundary map:** in [`jellyfin-version-boundaries.yml`](../../../docs/dev/jellyfin-version-boundaries.yml), the new tier `N` is the highest key plus one. Flip the `active` tier to `frozen` with a full `MAJOR.MINOR.PATCH` `maxServer`, the last release before `X` (a two-part `12.0` drops every `12.0.x` patch out of its tier, because `12.0.3` compares above `12.0`), and add tier `N` as `active` with `minServer: X` and `maxServer: null`. The loader allows exactly one `active` tier, the unbounded one, so flip and add in one edit. For example, tier 3 from `12.1.0`, with `12.0.4` the last 12.0 release:

   ```yaml
   tiers:
     2: { minServer: '10.9.0', maxServer: '12.0.4', status: frozen }   # was active, maxServer null
     3: { minServer: '12.1.0', maxServer: null, status: active }       # new
   ```

2. **`resolveApiVersion()`:** add the new tier's check above the existing ones (the highest version wins), with the YAML's `minServer`, and update the function's header comment:

   ```brightscript
   if versionChecker(serverVersion, "12.1.0")   ' V3 min, matches boundaries.yml tier 3
     return 3
   end if
   if versionChecker(serverVersion, "10.9.0")
     return 2
   end if
   return 1
   ```

## Add the dispatch branches

Most tiered endpoints live in [`source/api/ApiClient.bs`](../../../source/api/ApiClient.bs), each branching on `m.getApiVersion()`. The shims [`sdkV1.bs`](../../../source/api/sdkV1.bs) and [`sdkV2.bs`](../../../source/api/sdkV2.bs) hold only `users.GetImageURL()`.

1. Create `source/api/sdkV<N>.bs`, modeled on `sdkV2.bs`, only when a shim-backed call such as the user image URL changes.
2. Add each `if m.getApiVersion() >= N` branch ahead of the existing `>= 2` branch. `git grep -n getApiVersion -- source components` lists every dispatch site. An existing `>= 2` branch keeps serving the new tier until it gets its own. End each new branch in a `return`: the manifest extractor narrows the older branch's range only after a newer branch that returns.
3. Fill in each endpoint's request and response from the API diff yourself: this skill places the branches, and never invents the new API shape. Mark a branch stubbed before the spec is final with `TODO(V<N>)`, since a release candidate can still change.

## Branch the device profile

When the new tier changes the device profile's shape, add a tier `N` branch to `getDeviceProfile()` in [`source/utils/deviceCapabilities.bs`](../../../source/utils/deviceCapabilities.bs), keyed on `getApiVersionFromGlobal()` like the V1 and V2 branches. Otherwise skip this step.

## Clamp the manifest and regenerate it

The usage manifest ([`api-usage-manifest.json`](../../../docs/architecture/api-usage-manifest.json)) is generated from the AST, and CI fails on drift. Only when a new `sdkV<N>.bs` exists, add its tier to the dispatch clamp in [`api-usage-manifest.js`](../../../scripts/generate/api-usage-manifest.js), beside the `sdkV1.bs` and `sdkV2.bs` clamps:

- `sdkV<N>.bs` gets `minApiVersion = Math.max(min, N)`.
- The previously active shim (`sdkV2.bs`) gets `maxApiVersion = Math.min(max ?? N-1, N-1)`, as the now-frozen middle tier.

With no new shim, add no clamp: capping `sdkV2.bs` would mark its calls as not served on the new tier, though the `>= 2` branch still serves them. Then run `npm run docs:api-manifest` and commit the result; it picks up the `>= N` branches on its own.

## Register guarded endpoints

When the new tier brings endpoints that older servers reach through a guard or a sibling, add them to [`jellyfin-endpoint-availability.yml`](../../../docs/dev/jellyfin-endpoint-availability.yml) (its header has the schema), so the floor-coverage check stops flagging them each release, and run `npm run lint:endpoint-availability`. Otherwise skip this step.

## Verify with no Roku

Static analysis of the `.bs` sources proves the wiring; never install on a device for it.

1. `npm run lint:apiversion-consistency` parses `resolveApiVersion()` with the BrighterScript AST and checks that its guards match the boundary map: each tier's `minServer`, the fallback, highest tier first. A drift between the twins fails here with the mismatch.
2. `npm run docs:api-manifest` shows the new tier range on each endpoint with a `>= N` branch; a missing branch shows as manifest drift, which CI gates.
3. `npm run test:scripts` validates the committed boundary map (`version-boundaries.test.js`), the twin check and the manifest drift gate. `npm run lint:docs` checks the doc links.
4. Optional: a case in [`resolveApiVersion.spec.bs`](../../../tests/source/unit/utils/resolveApiVersion.spec.bs) for `X` returning `N` adds runtime coverage. Never hold the tier for a device.

## Update the docs

1. Add the tier to the API tier table in [`jellyfin-server-versioning.md`](../../../docs/dev/jellyfin-server-versioning.md#the-api-tier) and to the V1 and V2 line in [`source/api/CLAUDE.md`](../../../source/api/CLAUDE.md), and to [`jellyfin-server-feature-matrix.md`](../../../docs/user/jellyfin-server-feature-matrix.md) when what users get changes. `git grep -n -E "V1 and V2|two tiers|2-tier" -- docs source scripts` finds the other places that name two tiers. Re-read each architecture doc you change and bump its `last-reviewed`.
2. `getApiVersionFromGlobal()` returns 2 when the tier is unset or 0: ask the user whether that default moves to the new tier.
3. Commit no fingerprint for the release candidate that prompted this: the next stable release commits one through `/server-upgrade`. The floor (`10.7.0`) never moves, so the floor checks need no change.

## Record the decision and close out

A new tier is decision-shaped, since it closes off fitting the new shape into the current tier: offer to record a decision named like `apiversion-v<N>-split`, with why `X` needed a tier. List the surfaces changed and each `TODO(V<N>)` stub left. When a release-candidate triage prompted this, remind the user to run `/server-upgrade` again on the final stable release.
