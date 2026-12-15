#!/usr/bin/env bash
# Fetch this run's device run record and the records of `main` push runs, for
# device-time-check.js. A baseline run counts only when the runs API lists it as a
# successful `push` to `main` of this workflow: an artifact's `head_branch` alone
# could be a fork's branch named `main`.
#
# Usage: device-time-baseline.sh <out-dir>   (reads GH_REPO and RUN_ID)
set -euo pipefail

out="${1:-}"
if [[ -z "$out" || -z "${GH_REPO:-}" || -z "${RUN_ID:-}" ]]; then
  echo "usage: GH_REPO=<owner/name> RUN_ID=<id> device-time-baseline.sh <out-dir>" >&2
  exit 2
fi

if ! gh run download "$RUN_ID" -n roku-run-record-all -D "$out/candidate"; then
  echo "device-time-baseline: this run left no run record; nothing to compare"
  exit 0
fi

trusted=$(mktemp)
trap 'rm -f "$trusted"' EXIT
gh api "repos/$GH_REPO/actions/workflows/device-unit-tests.yml/runs?branch=main&event=push&status=success&per_page=100" \
  --jq '.workflow_runs[].id' >"$trusted"

count=0
while read -r id; do
  [[ -n "$id" ]] || continue
  grep -qx "$id" "$trusted" || continue
  if gh run download "$id" -n roku-run-record-all -D "$out/baseline/$id"; then
    count=$((count + 1))
  else
    echo "device-time-baseline: could not download run $id; skipped" >&2
  fi
done < <(gh api "repos/$GH_REPO/actions/artifacts?name=roku-run-record-all&per_page=100" \
  --jq '.artifacts[] | select(.expired | not) | .workflow_run.id')

echo "device-time-baseline: $count baseline records"
