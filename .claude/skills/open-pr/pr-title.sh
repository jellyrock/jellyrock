#!/usr/bin/env bash
#
# pr-title.sh: runs a project's own title check on a draft, so that neither the title nor the commit's
# subject is ever typed into a command, where bash would run a backtick or a substitution in it. It
# also answers what /open-pr needs from git about the branch and the working tree.
#
# changes says whether the tree is clean. Inside Claude Code's sandbox a protected path shows as a
# character device, and so does a file the user blocked from reading. An untracked one cannot be
# committed, so it is skipped and named. A tracked one reads as modified though nobody changed it, so
# it is MASKED and the tree is not clean. upstream says whether this branch tracks its namesake on a
# remote, since in the sandbox a push -u exits 0 without writing that.
# gather lists the branch's commits and changed files, each line indented so that none of them reads
# as a line of this script. Under `=== push state` a line per remote says how many commits a push of
# this branch would send there, so that nobody types the branch's name to find out. Under
# `=== what lands` a line says each thing that lands under the repository's merge settings, which
# have one right answer and so are never worked out by the model. A call that fails is tried 3 times,
# then one line says the settings could not be read. Those lines carry no label, since
# the draft copies them word for word for the contributor to read. NOTE lines then say to copy them
# and how a title is checked.
# push says whether /open-pr may offer the push, from the merge settings read as lands reads them, the
# commits since <base> and the `SUBJECT exit` number that check printed. It prints one line: PUSH hold
# when a squash merge keeps this branch's one commit's subject and that subject fails, or when the settings
# cannot be read and it fails, with what the draft then says, and PUSH offer otherwise. The model never
# works this out from the lines.
# check reads the draft on standard input, in issue-link.sh's format: a line `=== title` and the
# title, then a line `=== body` and the body, which every draft needs since the scan reads it too.
# In the checker's command the word @title becomes the title, @body a file holding the body and
# @branch the current branch's name, read from git, each as one argument. A word that is the
# branch's name, or ends in = and the name, is refused: git allows a branch name that bash would
# run, so it is never typed. The checker runs a second time on the last commit's subject, read from
# git. Its words may hold no whitespace, and a word that would run its text as code (eval, or
# @title, @body or @branch right after -c or -e) is refused. Then the title, a blank line and the
# body go through issue-link.sh --scan, found in the report-issue folder beside this one, so the
# draft is typed once for both. When the title passes and the subject fails or differs from it, an
# AMEND line gives the command that sets the subject to the title, quoted for the shell, so the title
# is never quoted by hand and no separate call prints it. check --none runs no checker: for a project
# that names none, it prints the subject, the AMEND line when the subject differs, and the scan.
#
# state reads, in one call, everything /open-pr decides before it drafts, each part a fact with one right
# answer: the sign-in (issue-link.sh --auth, whose stop it passes on word for word), the repository
# (issue-link.sh --repo), the branch and the tree (as changes), the base, the push target, the pull
# requests from this branch, and the PR template and contributing guide read live from the repository
# (else from its owner's .github repository). Text it copies from GitHub is indented, so no line of it
# reads as a line of this script. A STOP line says what to tell the user, and the run ends there.
#
# Usage: pr-title.sh state [<owner/name>]
#        pr-title.sh changes
#        pr-title.sh upstream <remote>
#        pr-title.sh gather <base> <owner/name>
#        pr-title.sh push <base> <owner/name> <subject exit>
#        pr-title.sh check <checker command, with @title and optionally @body and @branch> <<'OPEN_PR_DRAFT_END'
#        pr-title.sh check --none <<'OPEN_PR_DRAFT_END'
# check prints the checker's output, then `TITLE exit <n>`, `SUBJECT: <subject>` and `SUBJECT exit <n>`
# (with --none only the SUBJECT line), then any `AMEND: <command>` line, then the scan's `HIT` and
# `EMPTY` lines as it prints them and `SCAN exit <n>`.
# push prints one line, `PUSH hold: <reason>` or `PUSH offer`.
# Exit: 0 the checks ran (read their exit lines), 2 a usage or draft error.
# state exits 0 to go on, 3 at a STOP line, 4 at the sign-in's stop, 5 when the repository is unknown
# and 1 when GitHub could not be read.
set -uo pipefail

die() { printf 'pr-title: %s\n' "$1" >&2; exit 2; }
usage="usage: pr-title.sh state [<owner/name>] | changes | upstream <remote> | gather <base> <owner/name> | push <base> <owner/name> <subject exit> | check <checker command with @title> | check --none"

# is_masked <path>: a character device itself, never a link to one
is_masked() { [ -c "$1" ] && [ ! -L "$1" ]; }

# changes: a CHANGED, MASKED or SKIPPED line for what git status lists, then the TREE line
changes() {
  [ "$#" -eq 0 ] || die "$usage"
  local root untracked=all entry xy path shown skipped='' n=0 state=clean
  root="$(git rev-parse --show-toplevel 2>/dev/null)" || die "not in a git work tree"
  # a collapsed folder would hide the devices in it, but files the user hides stay hidden
  case "$(git config --get status.showUntrackedFiles)" in no|false) untracked=no ;; esac
  file="$(mktemp)" || die "cannot create a temporary file"
  trap 'rm -f "$file"' EXIT
  git status --porcelain -z --untracked-files="$untracked" >"$file" || die "cannot read the working tree"
  while IFS= read -r -d '' entry; do
    xy="${entry:0:2}" path="${entry:3}"
    case "$xy" in *R*|*C*) IFS= read -r -d '' _ ;; esac
    shown="${path//[[:cntrl:]]/?}"
    if [ "$xy" = '??' ] && is_masked "$root/$path"; then
      n=$((n + 1)) skipped="${skipped:+$skipped, }$shown"
      continue
    fi
    state='not clean'
    case "$xy" in
      ' M'|' T') if is_masked "$root/$path"; then echo "MASKED $shown"; continue; fi ;;
    esac
    echo "CHANGED $xy $shown"
  done <"$file"
  [ "$n" -eq 0 ] || echo "SKIPPED $n: $skipped"
  echo "TREE $state"
}

# upstream <remote>: whether the branch tracks its namesake there, and the command when it does not
upstream() {
  [ "$#" -eq 1 ] || die "$usage"
  local remote="$1" name
  name="$(git symbolic-ref -q --short HEAD)" || die "the checkout is detached"
  if [ "$(git config --get "branch.$name.remote")" = "$remote" ] && [ "$(git config --get "branch.$name.merge")" = "refs/heads/$name" ]; then
    echo "UPSTREAM set"
  else
    echo "UPSTREAM not set: the branch was pushed, but a plain git push will not know where to go. Say so, print the command below alone in a text block for the user's own terminal, and go on."
    printf '  git branch --set-upstream-to=%q\n' "$remote/$name"
  fi
}

# unpushed <base>: the push state, a line for each remote
unpushed() {
  local base="$1" ref out tip remote
  ref="$(git symbolic-ref -q HEAD)" || return 0
  echo "=== push state"
  while IFS= read -r remote; do
    out="$(GIT_TERMINAL_PROMPT=0 git ls-remote -- "$remote" "$ref" </dev/null 2>/dev/null)" || { echo "$remote: cannot be read"; continue; }
    tip="$(awk -v ref="$ref" '$2 == ref "" { print $1 }' <<<"$out")"
    if [ -z "$tip" ]; then
      echo "$remote: not pushed, a push sends $(git rev-list --count "$base..HEAD") commit(s)"
    elif git merge-base --is-ancestor "$tip" HEAD 2>/dev/null; then
      echo "$remote: has the branch, a push sends $(git rev-list --count "$tip..HEAD") commit(s)"
    else
      echo "$remote: has commits this branch lacks, a push would be refused"
    fi
  done < <(git remote)
}

# read_settings <owner/name>: sets the caller's got to the merge settings on one line, and read_ok to 1
# when the read worked, after up to 3 tries. lands and push both read through it, so they never disagree.
read_settings() {
  local try
  got='' read_ok=''
  for try in 1 2 3; do
    if got="$(gh api "repos/$1" --jq '[.squash_merge_commit_title, .squash_merge_commit_message, .allow_squash_merge, .allow_rebase_merge, .allow_merge_commit] | map(tostring) | join(" ")' </dev/null 2>/dev/null)"; then read_ok=1; break; fi
    [ "$try" = 3 ] || sleep 1
  done
}

# lands <base> <owner/name>: what lands, each line a whole sentence to copy
lands() {
  local base="$1" got='' title='' message='' squash='' rebase='' merge='' known='' read_ok=''
  read_settings "$2"
  echo "=== what lands"
  if [ -z "$read_ok" ]; then echo "Could not read the merge settings: the PR template's comments say what lands."; return 0; fi
  read -r title message squash rebase merge <<<"$got"
  if [ "$squash" != false ]; then
    case "$title" in
      PR_TITLE) known=1; echo "If squash-merged, the subject is the PR title." ;;
      COMMIT_OR_PR_TITLE)
        known=1
        if [ "$(git rev-list --count "$base..HEAD")" -eq 1 ]; then
          echo "If squash-merged, the subject is this branch's one commit's subject, not the PR title."
        else
          echo "If squash-merged, the subject is the PR title."
        fi ;;
    esac
    case "$message" in
      PR_BODY) known=1; echo "If squash-merged, the commit message is the PR body." ;;
      COMMIT_MESSAGES) known=1; echo "If squash-merged, the commit message is the commits' messages, not the PR body." ;;
      BLANK) known=1; echo "If squash-merged, the commit message is blank." ;;
    esac
  fi
  if [ "$rebase" = true ]; then known=1; echo "If rebase-merged, each commit keeps its own subject and message."; fi
  if [ "$merge" = true ]; then known=1; echo "If merged with a merge commit, each commit keeps its own subject and message."; fi
  [ -n "$known" ] || echo "Not known to your account: the PR template's comments say what lands."
}

# push <base> <owner/name> <subject exit>: one line, PUSH hold or PUSH offer
push() {
  [ "$#" -eq 3 ] || die "$usage"
  local base="$1" repo="$2" rc="$3" got='' title='' message='' squash='' read_ok=''
  local hold_do=" Offer no push and give no other reason: end the draft with the amend command and \"Reply \`edit: <text>\` to change the draft, such as adding or rewording why you made the change.\""
  [[ "$repo" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]] || die "the repository is owner/name"
  [[ "$rc" =~ ^[0-9]+$ ]] || die "the subject exit is a non-negative number: $usage"
  git rev-parse -q --verify --end-of-options "$base^{commit}" >/dev/null || die "the base is not a commit here: $base"
  if [ "$rc" -eq 0 ]; then echo "PUSH offer"; return 0; fi
  read_settings "$repo"
  if [ -z "$read_ok" ]; then
    echo "PUSH hold: the merge settings could not be read, so it is not known whether a failing commit subject lands.$hold_do"
    return 0
  fi
  read -r title message squash _ <<<"$got"
  if [ "$squash" != false ] && [ "$title" = COMMIT_OR_PR_TITLE ] && [ "$(git rev-list --count "$base..HEAD")" -eq 1 ]; then
    echo "PUSH hold: a squash merge keeps this branch's one commit's subject, and that subject fails the title rule.$hold_do"
  else
    echo "PUSH offer"
  fi
}

gather() {
  [ "$#" -eq 2 ] || die "$usage"
  local base="$1" repo="$2"
  [[ "$repo" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]] || die "the repository is owner/name"
  git rev-parse -q --verify --end-of-options "$base^{commit}" >/dev/null || die "the base is not a commit here: $base"
  git log "$base..HEAD" --format='%h %s%n%b' | sed 's/^/  /'
  git diff "$base...HEAD" --stat | sed 's/^/  /'
  unpushed "$base"
  lands "$base" "$repo"
  echo "NOTE: copy into the draft, word for word and without the heading, each line under === what lands and the push target's line under === push state. They are the facts: say nothing of your own about what lands or what is pushed."
  cat <<'NOTE_END'
NOTE: check a title, a body or a subject only with the command below, never by running the project's checker yourself: it keeps their words out of the command text and reads the subject from git.
  bash .claude/skills/open-pr/pr-title.sh check <the checker's command, with @title for the title, @body for a file of the body and @branch for the branch's name> <<'OPEN_PR_DRAFT_END'
  === title
  <the title>
  === body
  <the body, when the checker reads it>
  OPEN_PR_DRAFT_END
NOTE_END
}

# run_checker <title> <body file> <branch> <command word>...: the command with the three words filled in
run_checker() {
  local title="$1" file="$2" branch="$3" word
  local cmd=()
  shift 3
  for word in "$@"; do
    case "$word" in
      @title) cmd+=("$title") ;;
      @body) cmd+=("$file") ;;
      @branch) cmd+=("$branch") ;;
      *) cmd+=("$word") ;;
    esac
  done
  "${cmd[@]}" </dev/null
}

check() {
  [ "$#" -gt 0 ] || die "$usage"
  local word before='' takes_title='' takes_branch='' branch none=''
  branch="$(git symbolic-ref -q --short HEAD)" || branch=''
  if [ "$1" = --none ]; then
    [ "$#" -eq 1 ] || die "check --none takes no checker command"
    none=1; set --
  fi
  [ -n "$none" ] || case "$1" in eval|source|.|exec|@title|@body|@branch) die "name the checker's program first, not $1" ;; esac
  for word in "$@"; do
    case "$word" in
      *[[:space:]]*) die "the title goes on standard input, not in the command: write @title in its place" ;;
      @title|@body|@branch)
        [[ "$before" =~ ^(-[A-Za-z]*[ce]|--eval)$ ]] && die "$word after $before would run the text as code"
        case "$word" in @title) takes_title=1 ;; @body) ;; *) takes_branch=1 ;; esac ;;
      *)
        if [ -n "$branch" ]; then
          case "$word" in "$branch"|*="$branch") die "write @branch where the checker takes the branch's name, never the name itself" ;; esac
        fi ;;
    esac
    before="$word"
  done
  [ -n "$none" ] || [ -n "$takes_title" ] || die "write @title where the checker takes the title"
  [ -z "$takes_branch" ] || [ -n "$branch" ] || die "the checkout is detached, so there is no branch name for @branch"
  [ ! -t 0 ] || die "give the draft on standard input"

  file="$(mktemp)" || die "cannot create a temporary file"
  trap 'rm -f "$file"' EXIT
  local part='' title='' line subject rc has_body='' scan
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in
      '=== title') part=title; continue ;;
      '=== body') part=body; continue ;;
    esac
    if [ "$part" = body ]; then
      printf '%s\n' "$line" >>"$file"
      [ -z "$line" ] || has_body=1
    elif [ -n "$line" ]; then
      [ "$part" = title ] || die "the draft starts with a line === title"
      [ -z "$title" ] || die "the title is one line"
      title="$line"
    fi
  done
  [ -n "$title" ] || die "the draft needs === title and the title"
  [ -n "$has_body" ] || die "the draft needs === body and the body: the scan for private material reads it"
  scan="$(dirname "$0")/../report-issue/issue-link.sh"
  [ -f "$scan" ] || die "the scan is missing: $scan"
  subject="$(git log -1 --format=%s)" || die "cannot read the last commit's subject"

  local title_rc=0 subject_rc=0
  if [ -z "$none" ]; then
    run_checker "$title" "$file" "$branch" "$@" || title_rc=$?
    echo "TITLE exit $title_rc"
  fi
  echo "SUBJECT: $subject"
  if [ -z "$none" ]; then
    run_checker "$subject" "$file" "$branch" "$@" || subject_rc=$?
    echo "SUBJECT exit $subject_rc"
  fi
  if [ "$title_rc" -eq 0 ] && { [ "$subject" != "$title" ] || [ "$subject_rc" -ne 0 ]; }; then
    printf "AMEND: git commit --amend -m '%s'\n" "${title//\'/\'\\\'\'}"
  fi
  rc=0; { printf '%s\n\n' "$title"; cat "$file"; } | bash "$scan" --scan || rc=$?
  echo "SCAN exit $rc"
}

# indent: standard input two spaces in, each line ended, a blank line left blank
indent() { awk '{ print ($0 == "" ? "" : "  " $0) }'; }

# lower <text>: the text in lower case
lower() { printf '%s' "$1" | tr '[:upper:]' '[:lower:]'; }

# remote_for <owner/name>: the first remote whose URL ends in that repository's owner and name, any host
remote_for() {
  local want r url p
  want="$(lower "$1")"
  while IFS= read -r r; do
    url="$(git remote get-url -- "$r" 2>/dev/null)" || continue
    p="${url%/}"; p="${p%.git}"
    p="$(printf '%s' "$p" | awk -F'[/:]' 'NF >= 2 { print $(NF - 1) "/" $NF }')"
    if [ "$(lower "$p")" = "$want" ]; then echo "$r"; return 0; fi
  done < <(git remote)
  return 1
}

# gh_read <args>...: gh's output, tried 3 times; a 404 is an empty answer, not a failure
gh_read() {
  local try out err
  err="$(mktemp)" || return 1
  for try in 1 2 3; do
    if out="$(gh "$@" </dev/null 2>"$err")"; then rm -f "$err"; printf '%s' "$out"; return 0; fi
    if grep -q 'HTTP 404' "$err"; then rm -f "$err"; return 0; fi
    [ "$try" = 3 ] || sleep 1
  done
  rm -f "$err"
  return 1
}

# find_file <owner/name> <lower-case file name>: the path of the first match, any letter case, in
# .github/, the root, then docs/; with a folder name, the folder's path. Exit 1 when GitHub could not be read.
find_file() {
  local repo="$1" want="$2" dir list
  for dir in .github '' docs; do
    list="$(gh_read api "repos/$repo/contents${dir:+/$dir}" --jq '.[] | .type + " " + .name')" || return 1
    list="$(awk -v w="$want" 'tolower($2) == w { print $1 " " $2; exit }' <<<"$list")"
    [ -n "$list" ] || continue
    echo "${list%% *} ${dir:+$dir/}${list#* }"
    return 0
  done
}

# show_file <heading> <owner/name> <want> <folder want>: a file from the repository, else from its
# owner's .github repository, under === <heading>, indented; a folder of templates lists its files
show_file() {
  local head="$1" repo="$2" want="$3" folder="$4" r hit files
  for r in "$repo" "${repo%%/*}/.github"; do
    hit="$(find_file "$r" "$want")" || { echo "STOP: GitHub could not be read for the $head: run /open-pr again."; return 1; }
    if [ -z "$hit" ] && [ -n "$folder" ]; then
      hit="$(find_file "$r" "$folder")" || { echo "STOP: GitHub could not be read for the $head: run /open-pr again."; return 1; }
    fi
    [ -n "$hit" ] || continue
    if [ "${hit%% *}" = dir ]; then
      files="$(gh_read api "repos/$r/contents/${hit#* }" --jq '.[] | select(.type == "file") | .name')" || { echo "STOP: GitHub could not be read for the $head: run /open-pr again."; return 1; }
      echo "=== $head choices in $r ${hit#* }"
      printf '%s\n' "$files" | indent
      echo "NOTE: pick the template whose name fits the change (ask in chat when two fit), then read it with: gh api repos/$r/contents/${hit#* }/<file> --jq '.content | @base64d'"
      return 0
    fi
    echo "=== $head $r ${hit#* }"
    gh_read api "repos/$r/contents/${hit#* }" --jq '.content | @base64d' | indent || { echo "STOP: GitHub could not be read for the $head: run /open-pr again."; return 1; }
    return 0
  done
  echo "=== $head none"
}

# state [<owner/name>]: what /open-pr reads before it drafts
state() {
  [ "$#" -le 1 ] || die "$usage"
  local link out rc login repo fork default perm branch shown base remote target='' head='' owner prs n url author
  link="$(dirname "$0")/../report-issue/issue-link.sh"
  [ -f "$link" ] || die "the report-issue script is missing: $link"
  out="$(bash "$link" --auth)"; rc=$?
  printf '%s\n' "$out"
  [ "$rc" -eq 0 ] || return 4
  login="${out#AUTH ready }"
  echo "=== repository"
  out="$(bash "$link" --repo ${1:+"$1"})"; rc=$?
  printf '%s\n' "$out"
  [ "$rc" -eq 0 ] || return "$rc"
  repo="$(awk '$1 == "REPO" { print $2 }' <<<"$out")"
  fork="$(awk '$1 == "FORK" { print $2 }' <<<"$out")"
  default="$(awk '$1 == "DEFAULT" { print $2 }' <<<"$out")"
  perm="$(awk '$1 == "PERMISSION" { print $2 }' <<<"$out")"
  [ -z "$fork" ] || echo "NOTE: this checkout is a fork, so the pull request goes to its upstream, $repo: say so in one line."

  echo "=== branch"
  branch="$(git symbolic-ref -q --short HEAD)" || { echo "STOP: the checkout is detached: switch to a branch, then run /open-pr again."; return 3; }
  shown="${branch//[[:cntrl:]]/?}"
  if [ "$branch" = "$default" ]; then
    echo "STOP: this is the default branch, $shown: create a branch for the change, then run /open-pr again. Print this with a short name for the change in place of <name>, alone in a text block:"
    echo "  git switch -c <name>"
    return 3
  fi
  echo "BRANCH $shown"
  out="$(changes)" || return 2
  printf '%s\n' "$out"
  if grep -q '^MASKED ' <<<"$out"; then
    echo "STOP: the sandbox hides a file listed above, so whether it changed cannot be checked here: the user runs git status in their own terminal, or runs /open-pr in a session that can read it."
    return 3
  fi
  if grep -q '^CHANGED ' <<<"$out"; then
    echo "STOP: list the changed files above, and say to commit or stash them first, then run /open-pr again."
    return 3
  fi

  echo "=== base"
  if remote="$(remote_for "$repo")"; then
    GIT_TERMINAL_PROMPT=0 git fetch -q -- "$remote" "$default" </dev/null 2>/dev/null || echo "NOTE: fetching $remote failed, so the base is as of its last fetch: say so in one line."
    base="$remote/$default"
  else
    base="origin/$default"
    echo "NOTE: no remote names $repo, so the base is read from origin: say so in one line."
  fi
  if ! git rev-parse -q --verify --end-of-options "refs/remotes/$base^{commit}" >/dev/null; then
    echo "STOP: no remote has $repo's $default to compare with: add it as a remote, then run /open-pr again:"
    echo "  git remote add upstream https://github.com/$repo.git"
    return 3
  fi
  echo "BASE $base"

  echo "=== push target"
  if target="$(remote_for "$login/${repo#*/}")"; then
    if [ "$(lower "$login/${repo#*/}")" = "$(lower "$repo")" ]; then head="$branch"; else head="$login:$branch"; fi
  elif [ -n "$remote" ] && [[ "$perm" =~ ^(ADMIN|MAINTAIN|WRITE)$ ]]; then
    target="$remote" head="$branch"
  else
    target=''
  fi
  if [ -n "$target" ]; then
    echo "TARGET $target"
    echo "HEAD ${head//[[:cntrl:]]/?}"
    owner="$(git remote get-url -- "$target" | sed -E 's#/*$##; s#\.git$##' | awk -F'[/:]' '{ print $(NF - 1) }')"
  else
    owner="$login"
    out=''
    if [[ "$perm" =~ ^(READ|TRIAGE)$ ]]; then
      out="$(gh_read api "repos/$repo" --jq '[.private, .allow_forking] | map(tostring) | join(" ")')" || out=''
    fi
    if [ "$out" = "true false" ]; then
      echo "TARGET none: you can neither push to $repo nor fork it. At the push, say to ask a maintainer for write access and run /open-pr again after, and stop."
    elif [ -n "$remote" ]; then
      echo "TARGET fork: no remote is a fork of $repo under $login. At the push, print the command below alone in a text block, say it makes a fork under the user's account and points origin at it (the upstream's remote becomes upstream), and stop for them to run it and run /open-pr again."
      echo "  gh repo fork --remote"
    else
      echo "TARGET ask: at the push, ask in chat which remote the branch goes to."
    fi
  fi

  echo "=== pull request"
  owner="$(lower "$owner")"
  [[ "$owner" =~ ^[a-z0-9._-]+$ ]] || die "the push target's owner is not a GitHub name: $owner"
  # shellcheck disable=SC2016  # $p and $o are jq's variables
  prs="$(gh_read pr list -R "$repo" --head "$branch" --state all --limit 20 --json number,url,state,title,body,author,headRepositoryOwner \
    --jq '[.[] | select((.headRepositoryOwner.login // "" | ascii_downcase) == "'"$owner"'")] as $p
      | ([$p[] | select(.state == "OPEN")] | first) as $o
      | if $o then "OPEN \($o.number) \($o.author.login // "") \($o.url)", $o.title, $o.body
        elif ([$p[] | select(.state == "MERGED")] | length) > 0 then "MERGED \([$p[] | select(.state == "MERGED")][0].number)"
        elif ($p | length) > 0 then "CLOSED \($p[0].number)"
        else "NONE" end')" || { echo "STOP: GitHub could not list the pull requests from this branch: run /open-pr again."; return 1; }
  read -r rc n author url <<<"${prs%%$'\n'*}"
  case "$rc" in
    OPEN)
      if [ "$(lower "$author")" != "$(lower "$login")" ]; then
        echo "STOP: pull request #$n from this branch is someone else's ($author): say so, and stop."
        return 3
      fi
      echo "PR open #$n $url"
      echo "NOTE: a pull request from this branch is open: draft as usual, then at the hand-over follow .claude/skills/open-pr/update-path.md in place of the create path."
      echo "=== open title"
      sed -n 2p <<<"$prs" | indent
      echo "=== open body"
      sed -n '3,$p' <<<"$prs" | indent ;;
    MERGED)
      echo "STOP: pull request #$n from this branch merged: new work goes on a new branch from a fresh $default. Say so, and stop."
      return 3 ;;
    CLOSED)
      echo "STOP: pull request #$n from this branch was closed: it can be reopened on GitHub, or the work moved to a new branch. Say so, and stop."
      return 3 ;;
    NONE) echo "PR none" ;;
    *) echo "STOP: GitHub's list of pull requests from this branch could not be read: run /open-pr again."; return 1 ;;
  esac

  show_file template "$repo" pull_request_template.md pull_request_template || return 1
  show_file contributing "$repo" contributing.md '' || return 1
}

case "${1:-}" in
  state) shift; state "$@" ;;
  changes) shift; changes "$@" ;;
  upstream) shift; upstream "$@" ;;
  gather) shift; gather "$@" ;;
  push) shift; push "$@" ;;
  check) shift; check "$@" ;;
  *) die "$usage" ;;
esac
