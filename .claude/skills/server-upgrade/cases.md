# The cases a verdict resolves

[Investigate each candidate](SKILL.md#investigate-each-candidate) reads this before the first verdict. Each case is one the design doc's [What the agent judges](../../../docs/architecture/server-upgrade-automation.md#what-the-agent-judges) lists, with how to settle it.

## A spec break is not always a runtime break

A retype (`int64` to `int32`) or a nullable change is usually harmless given the app's `?? default` pattern and BrightScript's dynamic typing, but sometimes it breaks silently: a value that overflows an `Integer`, or a field the app indexes as an array. Read the site and decide which.

## A fallback covers it

An endpoint removed upstream but covered for the affected tier by a dispatch branch (`if m.getApiVersion() >= N`) or a capability guard (`supportsMediaSegments()`) is not breaking: `skip` it and cite the branch or guard. This also settles the expected `coverage-gap` candidates: an endpoint tagged `[1, ∞)` only because a capability check guards it rather than a version branch (`/audio/{}/lyrics`) is fine on the floor, so `skip` it with the guard cited.

## Spec-regeneration artifacts

A change that looks cosmetic (a schema refactor, a `$ref` reshuffle) with no real contract change: `skip` it, and consider whether it belongs in [`.api-watch/suppressions.yml`](../../../.api-watch/suppressions.yml) so later runs drop it mechanically. Tell the user; don't edit the file yourself.

## Enum changes

A value added to or removed from an enum the app switches on (`BaseItemKind`, stream `Type`, `MediaType`). Read the switch sites: an added value the app falls through on safely is low or `skip`; a removed value the app still sends, or expects to receive, is real.

## Graceful degradation or a real break

When a field disappears: does the feature still work in a reduced form, or does a screen break?

## Is the opportunity worth it

For an `opportunity` (a new endpoint), decide whether it fills a real JellyRock feature gap worth an `enhancement` issue (`file`), is noise for us (`skip`), or is worth tracking but not now (`monitor`).

## Floor coverage

A `symmetry-advisory` flags an endpoint only the newer tier uses (wired at tier N or above) whose operation the floor server also serves, so floor users might be going without it. Settle it as in [A fallback covers it](#a-fallback-covers-it), but look for a lower-tier dispatch sibling: grep the cited site and nearby for an `if m.getApiVersion() >= N` branch that calls a different endpoint for the floor (`/Items/{}` on V2 against `/Users/{}/Items/{}` on V1). If a sibling covers the floor, `skip` it with that rationale; `GET /items` is the expected case, since the V1 branch uses `/Users/{userId}/Items`. If no floor path exists for the operation, floor users lack it: `file` it as a real coverage gap (`enhancement`). If it is cosmetic or not worth it, `monitor`.

## Removal or rename

Resolve it; don't hedge. A `param-removed` or `field-removed` finding is the spec diff's view, and the diff can't tell a real removal from a rename or a move. The report does the same-scope half: each such finding carries `renameCandidates` (in the template too), the additions in the same operation or schema that could be the rename, same signature first. A verdict whose `draftIssueBody` still says "confirm whether renamed or dropped" is unfinished: `renameCandidates` and at most one `gh api` read settle it.

**Empty `renameCandidates: []`:** nothing in the same scope could be the rename, so it is a real removal. But a real removal is not always a behavior change: the diff compares the spec's shape, not whether the `{{from}}` version honored the parameter or field at runtime. A parameter can sit in the spec as a dead no-op (C# `[ParameterObsolete]`, or never wired into the query object or handler), and deleting it changes nothing. So before replicating it client-side, read the `{{from}}` tag's controller or model (`gh api repos/jellyfin/jellyfin/contents/{{path}}?ref=v{{from}}`) and confirm the parameter or field was wired in or read. If it was a no-op in `{{from}}`, the removal is cleanup: `skip`, no client fix. If it worked in `{{from}}` and is gone in `{{to}}`, the behavior changed: replicate it client-side or degrade gracefully. For example, `disableFirstEpisode` on `/Shows/NextUp` looks like a plain removal, but in `v10.11.10` it was already `[ParameterObsolete]` and not wired into `NextUpQuery`, so master only deletes a dead parameter: `skip`.

**Populated `renameCandidates`:** most likely a rename or move. Confirm which candidate it is and that its meaning matches, then map the new name behind version dispatch (upstream keeps the old behavior). For a high-severity `file`, confirm against the upstream source. The spec gives you the hook: `operationId` is the C# controller method's name, and a schema name is its model class.

```bash
# endpoint parameter: find the controller method and its current parameters
gh api "search/code?q={{operationId}}+repo:jellyfin/jellyfin" --jq '.items[].path'
gh api "repos/jellyfin/jellyfin/contents/{{path}}?ref=master" --jq '.content' | base64 -d | grep -ni "{{oldParam}}\|{{candidateParam}}"
# schema field: find the model class
gh api "search/code?q=class+{{SchemaName}}+repo:jellyfin/jellyfin" --jq '.items[].path'
```

GitHub code search needs authentication, is rate-limited and can return several hits: pick by path (`Jellyfin.Api/Controllers/…`, `MediaBrowser.Model/…`), and pin `?ref=master`, the build the diff used. A rename across scopes (a parameter moved to a different endpoint) never shows in `renameCandidates`, and that is when this upstream read pays off.

## A post-floor endpoint the ledger lacks

A `coverage-gap` or `symmetry-advisory` candidate you would expect to be floor-known but that shows `needsInvestigation: true` is a post-floor endpoint the ledger lacks. Investigate it, and if the app already handles it, tell the user the fix is an entry in [`docs/dev/jellyfin-endpoint-availability.yml`](../../../docs/dev/jellyfin-endpoint-availability.yml); `lint:endpoint-availability` checks the entry's guard or sibling claim.

## A site whose method the manifest could not resolve

`api-usage-manifest.json` records some call sites with method `UNKNOWN`, and the join lets `UNKNOWN` match every verb, so one site can raise a finding per verb (a `HEAD` row beside the `GET`). Read the site for the verb it really sends, and `skip` the rows for verbs it never sends.
