#!/usr/bin/env bash
# scripts/ci/rta-nightly-dispatch.sh: start the night's RTA run. A systemd timer
# on the maintainer's server runs the installed copy at 00:40 Eastern
# (scripts/ci/systemd/rta-nightly.{service,timer}); it dispatches
# rta-functional-tests.yml on main with `nightly` set, because GitHub's own
# scheduler starts this repo's runs hours late.
#
# The token comes from a curl config file holding one line,
# `header = "Authorization: Bearer <token>"`: `$CREDENTIALS_DIRECTORY/github`
# under systemd (LoadCredential=), else the path in RTA_DISPATCH_CURL_CONFIG.
# curl reads it from the file, so the token never reaches argv or the log.
#
# Usage: rta-nightly-dispatch.sh           dispatch the nightly run
#        rta-nightly-dispatch.sh --check   print the workflow's state, dispatch nothing
#
# Install and rotate: "Run the nightly trigger" in docs/dev/rta-tests.md.

set -euo pipefail

WORKFLOW_URL=https://api.github.com/repos/jellyrock/jellyrock/actions/workflows/rta-functional-tests.yml
API_VERSION=2026-03-10

usage() {
  echo "Usage: rta-nightly-dispatch.sh [--check]" >&2
  exit 2
}

# One request; prints the response body, or the status and body on stderr and exits 1.
request() {
  local method=$1 url=$2 out rc
  shift 2
  set +e
  out=$(curl --config "$config" --fail-with-body --silent --show-error --max-time 60 --retry 3 \
    --header 'Accept: application/vnd.github+json' \
    --header "X-GitHub-Api-Version: $API_VERSION" \
    --write-out '\n%{http_code}' --request "$method" "$@" "$url")
  rc=$?
  set -e
  local status=${out##*$'\n'} body=${out%$'\n'*}
  if ((rc != 0)); then
    printf 'GitHub refused the %s: HTTP %s (curl exit %s)\n%s\n' "$method" "$status" "$rc" "$body" >&2
    exit 1
  fi
  printf '%s\n' "$body"
}

main() {
  local mode=dispatch
  case $# in
    0) ;;
    1) [[ $1 == --check ]] || usage; mode=check ;;
    *) usage ;;
  esac

  if [[ -n ${CREDENTIALS_DIRECTORY:-} ]]; then
    config=$CREDENTIALS_DIRECTORY/github
  else
    config=${RTA_DISPATCH_CURL_CONFIG:-}
  fi
  if [[ -z $config || ! -r $config ]]; then
    echo "No readable curl config: set \$CREDENTIALS_DIRECTORY/github (systemd LoadCredential=) or RTA_DISPATCH_CURL_CONFIG." >&2
    exit 2
  fi

  if [[ $mode == check ]]; then
    local body
    body=$(request GET "$WORKFLOW_URL")
    if [[ $body =~ \"state\"[[:space:]]*:[[:space:]]*\"([^\"]+)\" ]]; then
      echo "${BASH_REMATCH[1]}"
    else
      echo "The workflow's response carries no state:" >&2
      printf '%s\n' "$body" >&2
      exit 1
    fi
    return
  fi

  request POST "$WORKFLOW_URL/dispatches" \
    --header 'Content-Type: application/json' \
    --data '{"ref":"main","inputs":{"nightly":"true"}}'
}

main "$@"
