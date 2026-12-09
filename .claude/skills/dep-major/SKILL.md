---
name: dep-major
description: "Review a major dependency bump (a Renovate major PR, a grouped one with several dependencies, or a package you name) the same way every time: resolve each package's from and to versions, read the upstream changelog for the range, map each breaking change to the call sites it hits, run the gate that fits the dependency's type, check the gate ran the changed path, and return a go or no-go with any migration needed, applied on request. Never merges. Not for a patch or minor bump (they merge after a soak), a new dependency, or a Jellyfin server release (use /server-upgrade)."
model: opus
effort: high
user-invocable: true
allowed-tools: Bash(gh pr view:*), Bash(gh pr diff:*), Bash(gh pr checks:*), Bash(gh run view:*), Bash(gh api:*), Bash(gh release view:*), Bash(gh release list:*), Bash(git checkout:*), Bash(git switch:*), Bash(git log:*), Bash(git diff:*), Bash(git status:*), Bash(git rev-parse:*), Bash(npm run validate:*), Bash(npm run build:*), Bash(npm run lint:bs:*), Bash(npm run test:unit:*), Bash(npm run test:rta:*), Bash(npm run test:scripts:*), Bash(npm install:*), Bash(npm view:*), Bash(node:*), Bash(curl:*), Bash(date:*), Bash(ls:*), Read, Grep, Glob, WebFetch, Edit
---

# `/dep-major <PR# | package>`: walk a major dependency bump through the SOP

A run ends in a go or no-go on one major bump, with each breaking change mapped to our code and the gate for its type run and checked for coverage.

**Watch for:** a green gate counts only when it ran the code the bump changed: a breaking change can pass a green build and still break at runtime, which is why the org Renovate config (`renovate/default.json` in `jellyrock/.github`, which this repo's `renovate.json` extends) never merges a major automatically.

You do the judgment (which breaks hit us, what migration they need); the gate is the existing npm scripts, never a copy of them. A Renovate grouped PR can carry several dependencies: this repo's `renovate.json` groups `brighterscript`, `roku runtime`, `roku deploy & test`, `docs lint` and `git hooks` majors too, and a GitHub Actions major always gets its own PR. Read the changelog and map the breaks for each dependency on its own, then run the gate and check its coverage once over the combined branch.

## Resolve the bump

From the arguments:

- **A PR number** (a Renovate major PR): `gh pr view {{N}} --json title,headRefName,body,url`. Read the package and its from and to versions from the title (`Update dependency X to vN`, `chore(deps): update X to N.0.0`); a grouped or GitHub Actions PR lists them only in its body's table. `gh pr diff {{N}}` shows the exact lines (it takes no path filter; `--name-only` lists the files). Keep the branch name (`headRefName`) for [Run the gate for its type](#run-the-gate-for-its-type).
- **A package name** (a manual bump): read the pinned version from [`package.json`](../../../package.json) and the latest from `npm view {{package}} version`. Use the real package name: the runtime libraries are aliases (`log` is `roku-log`, `rr` is `roku-requests`, `promises` is `@rokucommunity/promises`, `sgRouter` is `@rokucommunity/sgrouter`), and `npm view log` finds an unrelated package. The bump runs from the pinned version to the latest, and there is no Renovate branch.

Confirm it is a major: the first version segment increases, or for `0.x` the second, which is breaking by convention. A patch or minor follows the automatic-merge policy: stop and say so. Confirm it soaked: the org config holds a major 7 days, shown by the `renovate/stability-days` status on Renovate's commit (`gh api repos/{owner}/{repo}/commits/{{sha}}/status`). Keep `pkg`, `fromVer`, `toVer` and any `branch`.

## Read the changelog for the range

Find the changelog for `fromVer..toVer`, in this order:

1. The PR body: Renovate embeds a "Release Notes" section per version (`gh pr view {{N}} --json body`).
2. The upstream `CHANGELOG.md`. Find the repo with `npm view {{real-name}} repository.url` (for an action, the `uses:` owner and name), then `gh api repos/{{owner}}/{{repo}}/contents/CHANGELOG.md --jq .content | base64 -d`, and read the entries in range.
3. GitHub Releases: `gh release list --repo {{owner}}/{{repo}}` and `gh release view {{tag}} --repo {{owner}}/{{repo}}` for each major tag in range.
4. Last: `WebFetch` the package's npm page or docs site.

Summarize only the breaking changes, plus any feature or fix that changes behavior we rely on. For each, note the symbol or API affected, what changed and the migration upstream prescribes.

## Map the breaks to our call sites

For each breaking change, find where we use the affected API:

- **A BrightScript library** vendored by ropm (`sgRouter`, `promises`, `rr` and the others): its namespace or component in `source/` and `components/` (`sgrouter.`, `sgrouter_`, `promises.`).
- **A GitHub Action:** the workflow steps that `uses:` it, and each of those workflows' triggers (`on:`).
- **Dev tooling** (`brighterscript`, `vitest`, `rooibos`, `roku-deploy` and the like): `scripts/`, `bsconfig*.json`, `*.config.js`, `tests/` and the `package.json` scripts.

List each break, the files and functions it hits and the change each needs, or "not used here". This list is the judgment the run exists for: be specific and cite the code.

## Run the gate for its type

The BrightScript build (`validate`, `build`, `lint:bs`) exercises only a dependency the app compiles or bundles. For a GitHub Action or a dependency only Node scripts use it passes while touching nothing the bump changed, which looks like coverage and is not. Pick the gate by what executes the dependency.

Get the new version into the tree first:

- **A PR:** `git switch {{branch}}` and `npm ci`, which installs the branch's lockfile and regenerates `roku_modules`. A GitHub Actions bump is the SHA edit already on the branch, with nothing to install.
- **A manual bump:** set `toVer` in `package.json` and run `npm install`.

Then read [gates.md](gates.md) and run the gate it gives for the dependency's type.

## Check the gate ran the change

Name at least one path the bump changes and confirm the gate ran it. A major often changes a conditional path the PR's own CI never runs:

- **Workflows on `pull_request_target` or `workflow_run`, and steps that run only for a fork PR.** A `pull_request_target` workflow runs `main`'s copy of the file, so the PR's own run uses the old action. A Renovate branch is in this repo, so its CI never takes the fork path: the fork-PR checkout block in version 7 of `actions/checkout` (#675) hit only outside contributors, invisible on the bump's own green run.
- **Jobs that run only on a schedule, at release or on a device**, which no PR runs.
- **Empty, missing or edge inputs.** `js-yaml` version 5 throws on empty input where version 4 returned `undefined` (#672), so a `?? {}` site does not catch it, and the happy-path test never feeds it an empty file.

A path the gate did not cover is unverified, a latent break: reason it through from the changelog and call it out. Report each step's result. A red gate or an unverified latent path is a no-go until a migration resolves it.

## Give the verdict and the migration

Give a go or no-go with the checklist ticked:

- [ ] Changelog read for the full `fromVer..toVer` range (every dependency, in a grouped PR)
- [ ] Breaking changes mapped to our call sites, or confirmed not used
- [ ] The gate for this type ran green, and [Check the gate ran the change](#check-the-gate-ran-the-change) found no uncovered path, or the latent path is reasoned through and flagged
- [ ] `test:unit` and `test:rta` green on a device where they apply (or N/A: the probe failed, or not a runtime BrightScript library)
- [ ] Any required migration applied in the branch

When a migration is needed and the user approves it, apply it with `Edit` (cite the changelog's reason), then run the gate again to confirm it is green. Leave the merge to the user: this skill reviews and prepares, and never merges. Offer to record a followup for anything deferred, such as a device run that could not happen.
