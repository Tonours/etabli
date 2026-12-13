#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." >/dev/null 2>&1 && pwd)"
SCRIPTS="$ROOT_DIR/claude/scopes/work/scripts"
FIXTURES="$ROOT_DIR/tests/fixtures/claude-p"
REAL_HOME="$HOME"
mkdir -p "$REAL_HOME/.cache"
TMP_DIR="$(mktemp -d "$REAL_HOME/.cache/pr-review-flow-smoke.XXXXXX")"
trap 'rm -rf "$TMP_DIR"' EXIT

export HOME="$TMP_DIR/home" TMPDIR="$TMP_DIR/tmp"
unset XDG_CONFIG_HOME
export FAKE_DIR="$TMP_DIR/fake"
export FAKE_LOG="$FAKE_DIR/calls.log"
LEAN_DENY='Workflow,ListAgents,ShareOnboardingGuide,Agent(Explore),Agent(Plan),Agent(statusline-setup)'
export FORCE_PROMPT_CACHING_5M=inherited ENABLE_CLAUDEAI_MCP_SERVERS=inherited
export FAKE_FIXTURES="$FIXTURES"
export GH_CONFIG_DIR="$TMP_DIR/gh-config" GH_TOKEN=invalid-flow-token GITHUB_TOKEN=invalid-flow-token
export GH_ENTERPRISE_TOKEN=invalid-flow-token GITHUB_ENTERPRISE_TOKEN=invalid-flow-token
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export PR_COUNCIL_CLAUDE="$HOME/.local/bin/claude"
export PR_REVIEW_USAGE_LOG="$TMP_DIR/usage.log"
mkdir -p "$TMPDIR" "$HOME/.local/bin" "$FAKE_DIR" "$GH_CONFIG_DIR"
cat >"$HOME/.local/bin/gh" <<'GH'
#!/bin/bash
printf 'gh %s\n' "$*" >>"$FAKE_LOG"
[ -z "${FAKE_GH_SLEEP:-}" ] || sleep "$FAKE_GH_SLEEP"
case "$1 $2" in
  "api user") echo me ;;
  "pr view") jq -r '[.headRefOid,.baseRefName]|@tsv' "$FAKE_DIR/pr.json" ;;
  "pr list") jq -r '[.number, "me", .url, "0", .headRefOid, .baseRefName, ""]|@tsv' "$FAKE_DIR/pr.json" ;;
  *) exit 1 ;;
esac

GH

cat >"$HOME/.local/bin/claude" <<'CLAUDE'
#!/bin/bash
case "$1" in
  --version) echo "2.1.308 (Claude Code)"; exit 0 ;;
  --help) [ -n "${FAKE_CLAUDE_OLD:-}" ] && echo "usage: claude" || echo "  --permission-prompts <mode>"; exit 0 ;;
esac
prompt="" prev="" flags=()
for arg in "$@"; do
  if [ "$prev" = -p ] && [ "${arg#-}" = "$arg" ]; then prompt="$arg"; else [ "$arg" = -p ] || flags+=("$arg"); fi
  prev="$arg"
done
if [ -z "$prompt" ]; then prompt="${flags[${#flags[@]}-1]}"; unset 'flags[${#flags[@]}-1]'; fi
case "$prompt" in
  /code-review*) role=QUALITY ;;
  "You are the automatic PR review agent"*) role=AUTOREVIEW ;;
  *) echo "fake claude: unknown prompt" >&2; exit 1 ;;
esac
printf 'claude %s GIT_TERMINAL_PROMPT=%s %s\n' "$role" "${GIT_TERMINAL_PROMPT:-unset}" "${flags[*]}" >>"$FAKE_LOG"
deny='' settings=0
for arg in "${flags[@]}"; do
  case "$arg" in
    --disallowedTools=*|--disallowed-tools=*) deny="$deny|${arg#*=}" ;;
    --disallowedTools|--disallowed-tools) deny="$deny|bare-variadic-form" ;;
    --settings|--settings=*) settings=$((settings + 1)) ;;
  esac
done
printf '%s FORCE_PROMPT_CACHING_5M=%s ENABLE_CLAUDEAI_MCP_SERVERS=%s settings=%s deny=%s\n' "$role" \
  "${FORCE_PROMPT_CACHING_5M:-unset}" "${ENABLE_CLAUDEAI_MCP_SERVERS:-unset}" "$settings" "$deny" >>"$FAKE_DIR/profiles.log"
[ "$role" != AUTOREVIEW ] || printf '%s' "$prompt" >"$FAKE_DIR/autoreview-prompt.txt"
stderr_var="FAKE_${role}_STDERR"
[ -z "${!stderr_var:-}" ] || echo "${!stderr_var}" >&2
stream=0
case " ${flags[*]} " in *" stream-json "*) stream=1 ;; esac
[ "$stream" = 0 ] || echo '{"type":"system","subtype":"init"}'
interim_var="FAKE_${role}_INTERIM" ticks_var="FAKE_${role}_TICKS" noresult_var="FAKE_${role}_NORESULT"
[ -z "${!interim_var:-}" ] || echo "${!interim_var}"
for ((tick = 0; tick < ${!ticks_var:-0}; tick++)); do sleep 1; echo '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Bash"}]}}'; done
sleep_var="FAKE_${role}_SLEEP"
[ -z "${!sleep_var:-}" ] || sleep "${!sleep_var}"
[ -z "${!noresult_var:-}" ] || exit 0
envelope_var="FAKE_${role}_ENVELOPE" text_var="FAKE_${role}_TEXT" rc_var="FAKE_${role}_RC" patch_var="FAKE_${role}_PATCH"
envelope="$FAKE_FIXTURES/2.1.308-${!envelope_var:-success}.json"
text="${!text_var:-}"
out="$(jq --arg t "${text//\{\{SHA\}\}/$FAKE_HEAD}" 'if (.result | type) == "string" and $t != "" then .result = $t else . end' "$envelope" | jq "${!patch_var:-.}")"
if [ "$stream" = 1 ]; then jq -c . <<<"$out"; else printf '%s\n' "$out"; fi
if [ -n "${!rc_var:-}" ]; then exit "${!rc_var}"; fi
[ "$(printf '%s' "$out" | jq -r .is_error)" = false ]
CLAUDE

cat >"$HOME/.local/bin/terminal-notifier" <<'NOTIFY'
#!/bin/bash
printf 'notify %s\n' "$*" >>"$FAKE_LOG"
[ -z "${FAKE_NOTIFY_TERM:-}" ] || kill -TERM "$PPID"
NOTIFY
chmod +x "$HOME/.local/bin/"*

git init -q --bare -b main "$TMP_DIR/origin.git"
git init -q -b main "$TMP_DIR/seed"
git -C "$TMP_DIR/seed" commit -q --allow-empty -m base
git -C "$TMP_DIR/seed" checkout -q -b feature
echo one >"$TMP_DIR/seed/a.txt"
git -C "$TMP_DIR/seed" add a.txt
git -C "$TMP_DIR/seed" commit -q -m one
HEAD1="$(git -C "$TMP_DIR/seed" rev-parse HEAD)"
echo two >>"$TMP_DIR/seed/a.txt"
git -C "$TMP_DIR/seed" commit -q -am two
HEAD2="$(git -C "$TMP_DIR/seed" rev-parse HEAD)"
git -C "$TMP_DIR/seed" push -q "$TMP_DIR/origin.git" main "$HEAD1:refs/pull/7/head"
git clone -q "$TMP_DIR/origin.git" "$TMP_DIR/clone"
CLONE="$TMP_DIR/clone"

set_head() {
  export FAKE_HEAD="$1"
  git -C "$TMP_DIR/seed" push -q -f "$TMP_DIR/origin.git" "$1:refs/pull/7/head"
  local files='[{"path":"a.txt","additions":1,"deletions":0}]' author='{"login":"dev","is_bot":false}'
  files="${FAKE_PR_FILES:-$files}" author="${FAKE_PR_AUTHOR:-$author}"
  printf '{"number":7,"body":%s,"headRefOid":"%s","baseRefName":"main","url":"https://github.invalid/o/r/pull/7","title":"t","state":"OPEN","isDraft":false,"latestReviews":%s,"reviewRequests":[{"login":"me"}],"author":%s,"files":%s,"changedFiles":%s,"additions":%s,"deletions":0}' \
    "$(jq -n --arg b "${FAKE_PR_BODY:-}" '$b')" "$1" "${2:-[]}" "$author" "$files" \
    "$(printf '%s' "$files" | jq length)" "$(printf '%s' "$files" | jq 'map(.additions) | add')" >"$FAKE_DIR/pr.json"
}

failures=0
check() {
  local label="$1"
  shift
  if "$@"; then
    printf 'ok   %s\n' "$label"
  else
    printf 'FAIL %s\n' "$label"
    sed 's/^/     | /' "$TMP_DIR/run.out" | tail -20
    failures=$((failures + 1))
  fi
}
called() { grep -q "^$1" "$FAKE_LOG"; }
not_called() { ! called "$1"; }
rc_is() { [ "$RC" = "$1" ]; }
no_file() { [ ! -e "$1" ]; }
case_reuse_fingerprint() {
  local repo="$TMP_DIR/fp" head sha_root sha_sub sha_archive sha_old sha_other
  git init -q -b main "$repo"
  mkdir -p "$repo/docs/plan" "$repo/sub"
  echo old >"$repo/docs/plan/old.md"; echo a >"$repo/a.txt"; echo s >"$repo/sub/s.txt"
  git -C "$repo" add -A && git -C "$repo" commit -q -m base
  git -C "$repo" checkout -q -b feature
  echo b >>"$repo/a.txt" && git -C "$repo" commit -q -am change
  head="$(git -C "$repo" rev-parse HEAD)"
  sha_root="$(cd "$repo" && /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main)"
  sha_sub="$(cd "$repo/sub" && /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main)"
  check "fingerprint: same from a subdirectory" eval '[ -n "$sha_root" ] && [ "$sha_root" = "$sha_sub" ]'
  check "fingerprint: not the empty diff" [ "$sha_root" != "$(printf '' | shasum -a 256 | cut -d' ' -f1)" ]
  sha_other="$(cd "$repo" && GIT_CONFIG_COUNT=4 GIT_CONFIG_KEY_0=diff.noprefix GIT_CONFIG_VALUE_0=true \
    GIT_CONFIG_KEY_1=core.abbrev GIT_CONFIG_VALUE_1=12 GIT_CONFIG_KEY_2=diff.renames GIT_CONFIG_VALUE_2=copies \
    GIT_CONFIG_KEY_3=color.diff GIT_CONFIG_VALUE_3=always /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main)"
  check "fingerprint: diff settings do not change it" [ "$sha_root" = "$sha_other" ]
  echo archive >"$repo/docs/plan/new.md" && git -C "$repo" add docs/plan && git -C "$repo" commit -q -m archive
  sha_archive="$(cd "$repo" && /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main)"
  check "fingerprint: an added plan archive is left out" [ "$sha_root" = "$sha_archive" ]
  echo edited >>"$repo/docs/plan/old.md" && git -C "$repo" commit -q -am "edit old archive"
  sha_old="$(cd "$repo" && /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main)"
  check "fingerprint: an edited existing archive counts" [ "$sha_root" != "$sha_old" ]
  git -C "$repo" checkout -q "$head"
  echo z >>"$repo/sub/s.txt" && git -C "$repo" commit -q -am "outside the caller dir"
  sha_sub="$(cd "$repo/sub" && /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main)"
  sha_other="$(cd "$repo/docs" && /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main)"
  check "fingerprint: a change outside the caller's dir counts" eval '[ "$sha_root" != "$sha_other" ] && [ "$sha_sub" = "$sha_other" ]'
  printf 'sub/*\n' >"$TMP_DIR/fp-order"
  sha_other="$(cd "$repo" && GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=diff.orderFile GIT_CONFIG_VALUE_0="$TMP_DIR/fp-order" \
    /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main)"
  check "fingerprint: diff.orderFile does not reorder it" [ "$sha_sub" = "$sha_other" ]
  check "fingerprint: a git failure prints nothing and fails" eval '! sha_other="$(cd "$repo" && GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=diff.orderFile GIT_CONFIG_VALUE_0="$TMP_DIR/no-such-order" /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main 2>/dev/null)" && [ -z "$sha_other" ]'
  git -C "$repo" checkout -q main
  check "fingerprint: an empty diff prints nothing and fails" eval '! sha_other="$(cd "$repo" && /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main 2>/dev/null)" && [ -z "$sha_other" ]'
  git -C "$repo" checkout -q "$head"
  echo archive >"$repo/docs/plan/été.md" && git -C "$repo" add docs/plan && git -C "$repo" commit -q -m "non-ascii archive"
  sha_other="$(cd "$repo" && /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main)"
  check "fingerprint: a non-ascii plan archive is left out" [ "$sha_root" = "$sha_other" ]
  git -C "$repo" checkout -q "$head"
  ln -s a.txt "$repo/docs/plan/link.md" && git -C "$repo" add docs/plan && git -C "$repo" commit -q -m "symlink in plan"
  sha_other="$(cd "$repo" && /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main)"
  check "fingerprint: a non-file addition under docs/plan counts" [ "$sha_root" != "$sha_other" ]
  git -C "$repo" checkout -q "$head"
  git -C "$repo" update-index --add --cacheinfo "160000,$head,mod" && git -C "$repo" commit -q -m gitlink
  mkdir -p "$repo/mod"
  sha_other="$(cd "$repo" && GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=diff.ignoreSubmodules GIT_CONFIG_VALUE_0=all \
    /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main)"
  check "fingerprint: a gitlink change counts under diff.ignoreSubmodules=all" [ "$sha_root" != "$sha_other" ]
  git -C "$repo" checkout -q "$head"
  chmod +x "$repo/a.txt" && git -C "$repo" commit -q -am "mode only"
  sha_other="$(cd "$repo" && /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main)"
  check "fingerprint: a mode-only change counts" [ "$sha_root" != "$sha_other" ]
  git -C "$repo" checkout -q "$head"
  echo x >"$repo/docs/plan/run.sh" && chmod +x "$repo/docs/plan/run.sh" && git -C "$repo" add docs/plan && git -C "$repo" commit -q -m "executable in plan"
  sha_other="$(cd "$repo" && /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main)"
  check "fingerprint: an executable addition under docs/plan counts" [ "$sha_root" != "$sha_other" ]
  git -C "$repo" checkout -q "$head"
  git -C "$repo" rm -q docs/plan/old.md && git -C "$repo" commit -q -m "drop old archive"
  sha_other="$(cd "$repo" && /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main)"
  check "fingerprint: a deletion under docs/plan counts" [ "$sha_root" != "$sha_other" ]
  git -C "$repo" checkout -q "$head"
  echo uncommitted >>"$repo/a.txt"
  check "fingerprint: an uncommitted tracked change prints nothing and fails" eval '! sha_other="$(cd "$repo" && /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main 2>/dev/null)" && [ -z "$sha_other" ]'
  git -C "$repo" checkout -q -- a.txt
  echo new >"$repo/untracked.txt"
  check "fingerprint: an untracked file prints nothing and fails" eval '! sha_other="$(cd "$repo" && /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main 2>/dev/null)" && [ -z "$sha_other" ]'
  check "fingerprint: an untracked file is refused under status.showUntrackedFiles=no" eval '! sha_other="$(cd "$repo" && GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=status.showUntrackedFiles GIT_CONFIG_VALUE_0=no /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main 2>/dev/null)" && [ -z "$sha_other" ]'
  rm "$repo/untracked.txt"
  check "fingerprint: a failing git status prints nothing and fails" eval '! sha_other="$(cd "$repo" && GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=status.relativePaths GIT_CONFIG_VALUE_0=invalid /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main 2>/dev/null)" && [ -z "$sha_other" ]'
  echo b2 >>"$repo/a.txt" && git -C "$repo" add a.txt
  check "fingerprint: a staged-only change prints nothing and fails" eval '! sha_other="$(cd "$repo" && /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main 2>/dev/null)" && [ -z "$sha_other" ]'
  git -C "$repo" reset -q --hard "$head"
  printf 'PLAN.md\n' >"$repo/.git/info/exclude" && echo plan >"$repo/PLAN.md"
  sha_other="$(cd "$repo/sub" && /bin/bash "$SCRIPTS/pr-council-review/run.sh" --reuse-sha main)"
  check "fingerprint: an ignored file does not refuse, from a subdirectory" [ "$sha_root" = "$sha_other" ]
  rm "$repo/PLAN.md"
}

case_record_review() {
  local repo="$TMP_DIR/record" script="$SCRIPTS/pr-council-review/run.sh" sha out rc key flag
  : >"$TMP_DIR/run.out"
  git init -q -b main "$repo"
  echo base >"$repo/a"; git -C "$repo" add a; git -C "$repo" commit -q -m base
  git -C "$repo" checkout -q -b feature
  echo change >>"$repo/a"; git -C "$repo" commit -q -am change
  printf 'complete review\nwith literal $() text\n\n' >"$TMP_DIR/review report.md"
  sha="$(cd "$repo" && /bin/bash "$script" --reuse-sha main)"
  { printf 'patch-sha256: %s\n' "$sha"; cat "$TMP_DIR/review report.md"; } >"$TMP_DIR/expected-record"
  (cd "$repo" && /bin/bash "$script" --record-review main "$TMP_DIR/review report.md" "$TMP_DIR/record.out") >"$TMP_DIR/record.stdout" 2>"$TMP_DIR/record.err" || :
  check "record: exact report bytes, including final newlines" cmp -s "$TMP_DIR/expected-record" "$TMP_DIR/record.out"
  for out in "$TMP_DIR/missing-review" "$repo" "$TMP_DIR/empty-review"; do
    : >"$TMP_DIR/empty-review"
    rc=0
    (cd "$repo" && /bin/bash "$script" --record-review main "$out" "$TMP_DIR/record.out") >"$TMP_DIR/record.stdout" 2>"$TMP_DIR/record.err" || rc=$?
    check "record: missing, directory or empty input refuses" [ "$rc" != 0 ]
    check "record: invalid input emits no partial record" cmp -s "$TMP_DIR/expected-record" "$TMP_DIR/record.out"
  done
  for flag in assume-unchanged skip-worktree; do
    git -C "$repo" update-index "--$flag" a
    echo hidden >>"$repo/a"
    for out in --reuse-sha --record-review; do
      rc=0
      if [ "$out" = --reuse-sha ]; then
        (cd "$repo" && /bin/bash "$script" --reuse-sha main) >"$TMP_DIR/record.stdout" 2>"$TMP_DIR/record.err" || rc=$?
      else
        (cd "$repo" && /bin/bash "$script" --record-review main "$TMP_DIR/review report.md" "$TMP_DIR/record.out") >"$TMP_DIR/record.stdout" 2>"$TMP_DIR/record.err" || rc=$?
      fi
      check "record: $out refuses $flag" [ "$rc" != 0 ]
      check "record: masked state has no stdout" test ! -s "$TMP_DIR/record.stdout"
      check "record: masked state preserves prior record" cmp -s "$TMP_DIR/expected-record" "$TMP_DIR/record.out"
    done
    git -C "$repo" update-index "--no-$flag" a
    git -C "$repo" checkout -q -- a
  done
  for key in GIT_INDEX_FILE GIT_DIR GIT_WORK_TREE GIT_COMMON_DIR GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES; do
    for out in --reuse-sha --record-review; do
      rc=0
      if [ "$out" = --reuse-sha ]; then
        (cd "$repo" && env "$key=" /bin/bash "$script" --reuse-sha main) >"$TMP_DIR/record.stdout" 2>"$TMP_DIR/record.err" || rc=$?
      else
        (cd "$repo" && env "$key=" /bin/bash "$script" --record-review main "$TMP_DIR/review report.md" "$TMP_DIR/record.out") >"$TMP_DIR/record.stdout" 2>"$TMP_DIR/record.err" || rc=$?
      fi
      check "record: $out refuses set-empty $key" [ "$rc" != 0 ]
      check "record: override refusal has no stdout" test ! -s "$TMP_DIR/record.stdout"
      check "record: override preserves prior record" cmp -s "$TMP_DIR/expected-record" "$TMP_DIR/record.out"
    done
  done
  printf '#!/bin/sh\ntouch "%s"\n' "$TMP_DIR/fsmonitor-ran" >"$TMP_DIR/fsmonitor"
  chmod +x "$TMP_DIR/fsmonitor"
  rc=0
  (cd "$repo" && GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.fsmonitor GIT_CONFIG_VALUE_0="$TMP_DIR/fsmonitor" /bin/bash "$script" --record-review main "$TMP_DIR/review report.md" "$TMP_DIR/record.out") >"$TMP_DIR/record.stdout" 2>"$TMP_DIR/record.err" || rc=$?
  check "record: fsmonitor config is neutralized" test ! -e "$TMP_DIR/fsmonitor-ran"
  check "record: ordinary clean record still succeeds" eval '[ "$rc" = 0 ] && cmp -s "$TMP_DIR/expected-record" "$TMP_DIR/record.out"'
  check "record: success emits no stdout" test ! -s "$TMP_DIR/record.stdout"
  check "record: private destination mode" python3 -c 'import os,stat,sys;sys.exit(stat.S_IMODE(os.stat(sys.argv[1]).st_mode)!=0o600)' "$TMP_DIR/record.out"
  mkdir "$TMP_DIR/output-dir" "$TMP_DIR/clean-tree"
  cp "$repo/a" "$TMP_DIR/clean-tree/a"
  rc=0
  (cd "$repo" && /bin/bash "$script" --record-review main "$TMP_DIR/review report.md" "$TMP_DIR/output-dir") >"$TMP_DIR/record.stdout" 2>"$TMP_DIR/record.err" || rc=$?
  check "record: directory destination refuses without children" eval '[ "$rc" != 0 ] && [ -z "$(ls -A "$TMP_DIR/output-dir")" ]'
  ln -s "$TMP_DIR/output-dir" "$TMP_DIR/output-link"
  rc=0
  (cd "$repo" && /bin/bash "$script" --record-review main "$TMP_DIR/review report.md" "$TMP_DIR/output-link") >"$TMP_DIR/record.stdout" 2>"$TMP_DIR/record.err" || rc=$?
  check "record: symlink to directory also refuses" eval '[ "$rc" != 0 ] && [ -z "$(ls -A "$TMP_DIR/output-dir")" ]'
  echo dirty >>"$repo/a"
  for key in local env; do
    [ "$key" != local ] || git -C "$repo" config core.worktree "$TMP_DIR/clean-tree"
    for out in --reuse-sha --record-review; do
      rc=0
      if [ "$key" = env ]; then
        if [ "$out" = --reuse-sha ]; then
          (cd "$repo" && GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.worktree GIT_CONFIG_VALUE_0="$TMP_DIR/clean-tree" /bin/bash "$script" --reuse-sha main) >"$TMP_DIR/record.stdout" 2>"$TMP_DIR/record.err" || rc=$?
        else
          (cd "$repo" && GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.worktree GIT_CONFIG_VALUE_0="$TMP_DIR/clean-tree" /bin/bash "$script" --record-review main "$TMP_DIR/review report.md" "$TMP_DIR/record.out") >"$TMP_DIR/record.stdout" 2>"$TMP_DIR/record.err" || rc=$?
        fi
      else
        if [ "$out" = --reuse-sha ]; then
          (cd "$repo" && /bin/bash "$script" --reuse-sha main) >"$TMP_DIR/record.stdout" 2>"$TMP_DIR/record.err" || rc=$?
        else
          (cd "$repo" && /bin/bash "$script" --record-review main "$TMP_DIR/review report.md" "$TMP_DIR/record.out") >"$TMP_DIR/record.stdout" 2>"$TMP_DIR/record.err" || rc=$?
        fi
      fi
      check "record: $out refuses $key core.worktree" eval '[ "$rc" != 0 ] && [ ! -s "$TMP_DIR/record.stdout" ]'
      check "record: config guard reached" grep -qF core.worktree "$TMP_DIR/record.err"
      check "record: config refusal preserves destination" cmp -s "$TMP_DIR/expected-record" "$TMP_DIR/record.out"
    done
    [ "$key" != local ] || git config --file "$repo/.git/config" --unset core.worktree
  done
  git -C "$repo" checkout -q -- a
  git -C "$repo" config core.worktree ""
  rc=0
  (cd "$repo" && /bin/bash "$script" --record-review main "$TMP_DIR/review report.md" "$TMP_DIR/record.out") >"$TMP_DIR/record.stdout" 2>"$TMP_DIR/record.err" || rc=$?
  check "record: set-empty core.worktree refuses" eval '[ "$rc" != 0 ] && cmp -s "$TMP_DIR/expected-record" "$TMP_DIR/record.out"'
  git config --file "$repo/.git/config" --unset core.worktree
  printf '[broken\n' >"$TMP_DIR/broken-gitconfig"
  rc=0
  (cd "$repo" && GIT_CONFIG_GLOBAL="$TMP_DIR/broken-gitconfig" /bin/bash "$script" --record-review main "$TMP_DIR/review report.md" "$TMP_DIR/record.out") >"$TMP_DIR/record.stdout" 2>"$TMP_DIR/record.err" || rc=$?
  check "record: config-read error preserves destination" eval '[ "$rc" != 0 ] && [ ! -s "$TMP_DIR/record.stdout" ] && cmp -s "$TMP_DIR/expected-record" "$TMP_DIR/record.out"'
  printf 'replace this old record\n' >"$TMP_DIR/record.out"
  rc=0
  (cd "$repo" && GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=diff.noprefix GIT_CONFIG_VALUE_0=true /bin/bash "$script" --record-review main "$TMP_DIR/review report.md" "$TMP_DIR/record.out") || rc=$?
  check "record: harmless diff config writes new exact bytes" eval '[ "$rc" = 0 ] && cmp -s "$TMP_DIR/expected-record" "$TMP_DIR/record.out"'
  mkdir "$TMP_DIR/race-bin"
  printf '#!/bin/bash\n"$RACE_REAL_CAT" "$@" || exit\nif [ "$#" = 1 ]; then rm -f "$RACE_OUTPUT"; mkdir "$RACE_OUTPUT"; fi\n' >"$TMP_DIR/race-bin/cat"
  chmod +x "$TMP_DIR/race-bin/cat"
  printf 'old record\n' >"$TMP_DIR/race.out"
  rc=0
  (cd "$repo" && PATH="$TMP_DIR/race-bin:$PATH" RACE_REAL_CAT=/bin/cat RACE_OUTPUT="$TMP_DIR/race.out" /bin/bash "$script" --record-review main "$TMP_DIR/review report.md" "$TMP_DIR/race.out") >"$TMP_DIR/record.stdout" 2>"$TMP_DIR/record.err" || rc=$?
  check "record: concurrent directory refuses with no hidden artifact" eval '[ "$rc" != 0 ] && [ -d "$TMP_DIR/race.out" ] && [ -z "$(ls -A "$TMP_DIR/race.out")" ]'
  python3 - "$repo" "$script" "$TMP_DIR/large-review.md" "$TMP_DIR/record.out" <<'PY'
import pathlib,resource,signal,subprocess,sys
report=pathlib.Path(sys.argv[3]);report.write_bytes(b"evidence\n"*4096)
limit=report.stat().st_size
def limit_fsize():
  signal.signal(signal.SIGXFSZ,signal.SIG_IGN)
  resource.setrlimit(resource.RLIMIT_FSIZE,(limit,limit))
result=subprocess.run(["/bin/bash",sys.argv[2],"--record-review","main",str(report),sys.argv[4]],cwd=sys.argv[1],stdout=subprocess.PIPE,stderr=subprocess.PIPE,preexec_fn=limit_fsize)
sys.exit(0 if result.returncode != 0 and result.stdout == b"" else 1)
PY
  check "record: I/O failure preserves prior valid record" cmp -s "$TMP_DIR/expected-record" "$TMP_DIR/record.out"
  check "record: no output temporary remains" eval '[ -z "$(find "$TMP_DIR" -name ".pr-review-record.*" -print)" ]'
  echo dirty >>"$repo/a"
  rc=0
  (cd "$repo" && /bin/bash "$script" --record-review main "$TMP_DIR/review report.md" "$TMP_DIR/record.out") >"$TMP_DIR/record.stdout" 2>"$TMP_DIR/record.err" || rc=$?
  check "record: dirty report refuses without stdout" eval '[ "$rc" != 0 ] && cmp -s "$TMP_DIR/expected-record" "$TMP_DIR/record.out"'
}

case_idle() {
  local rc=0
  PR_REVIEW_PASS_IDLE=1 PR_REVIEW_STOP_GRACE=1 FAKE_QUALITY_SLEEP=12 /bin/bash -c '
    . "$1"
    claude_pass idle "$2" read-only "/code-review high" "${ISOLATED_SETTINGS[@]}"
  ' _ "$SCRIPTS/pr-council-review/lib.sh" "$TMP_DIR/idle.json" 2>"$TMP_DIR/idle.err" || rc=$?
  check "idle deadline" [ "$rc" = 124 ]
  check "idle stream retained" grep -qF 'stalled:' "$TMP_DIR/idle.err"
}

case_timing_returns() {
  local sample log rc expected process_rc envelope missing mode expected_text
  for sample in success missing passthrough denied incomplete budget timeout; do
    expected=0 process_rc=0 envelope=success missing='' mode=normal expected_text=timing-sentinel
    case "$sample" in
      missing) expected=1 missing=1 expected_text='' ;;
      passthrough) expected=7 process_rc=7 ;;
      denied) expected=3 envelope=denied ;;
      incomplete) expected=4 envelope=error-max-turns process_rc=1 ;;
      budget) expected=4 envelope=error-max-budget-usd process_rc=1 ;;
      timeout) expected=124 process_rc=124 mode=timeout expected_text='' ;;
    esac
    for log in "$TMP_DIR/timing.log" /dev/null/timing.log; do
      rc=0
      PR_REVIEW_USAGE_LOG="$log" FAKE_QUALITY_ENVELOPE="$envelope" FAKE_QUALITY_NORESULT="$missing" \
        FAKE_QUALITY_PATCH='.result = "timing-sentinel"' FAKE_QUALITY_TEXT=timing-sentinel FAKE_QUALITY_RC="$process_rc" /bin/bash -c '
          . "$1"
          if [ "$3" = timeout ]; then run_with_timeout() { return 124; }; fi
          claude_pass code-review "$2" read-only "/code-review high" "${ISOLATED_SETTINGS[@]}"
        ' _ "$SCRIPTS/pr-council-review/lib.sh" "$TMP_DIR/timed.json" "$mode" >"$TMP_DIR/timed.out" 2>"$TMP_DIR/timed.err" || rc=$?
      check "timing $sample ($log): semantic exit unchanged" [ "$rc" = "$expected" ]
      if [ -n "$expected_text" ]; then printf '%s\n' "$expected_text"; fi >"$TMP_DIR/timed.expected"
      check "timing $sample ($log): report bytes unchanged" cmp -s "$TMP_DIR/timed.expected" "$TMP_DIR/timed.out"
      check "timing $sample ($log): process exit recorded" grep -Eq "^=== timing code-review: elapsed_s=[0-9]+ process_exit=$process_rc$" "$TMP_DIR/timed.err"
    done
  done
  /bin/bash -c '. "$1"; SECONDS=20; record_timing clock-test 13 7' _ "$SCRIPTS/pr-council-review/lib.sh" 2>"$TMP_DIR/clock.err"
  check "timing: elapsed uses caller clock" grep -Eq '^=== timing clock-test: elapsed_s=(7|8) process_exit=7$' "$TMP_DIR/clock.err"
  check "timing: failed log write is safe under errexit" env PR_REVIEW_USAGE_LOG=/dev/null/timing.log /bin/bash -ec '. "$1"; record_timing clock-test "$SECONDS" 0' _ "$SCRIPTS/pr-council-review/lib.sh"
  check "timing: elapsed persists in usage log" grep -Eq 'timing clock-test: elapsed_s=(7|8) process_exit=7$' "$PR_REVIEW_USAGE_LOG"
}

autoreview() {
  : >"$FAKE_LOG"
  RC=0
  (cd "$CLONE" && /bin/bash "$SCRIPTS/pr-autoreview/run.sh" o/r agent-nodejs feature "$HEAD1" "$CLONE") || RC=$?
  cp "$HOME/.claude/logs/pr-autoreview.log" "$TMP_DIR/run.out"
}

case_autoreview_fails_loudly() {
  set_head "$HEAD1"
  FAKE_AUTOREVIEW_ENVELOPE=denied autoreview
  check "usage: bound to reviewed head" grep -qF "o/r#7@$HEAD1" "$PR_REVIEW_USAGE_LOG"
  check "autoreview denial: fakes answered" called "claude AUTOREVIEW"
  check "autoreview denial: exits non-zero" [ "$RC" != 0 ]
  check "autoreview denial: notifies" called "notify "
  PR_AUTOREVIEW_TIMEOUT=1 PR_REVIEW_STOP_GRACE=1 FAKE_AUTOREVIEW_SLEEP=20 autoreview
  check "autoreview timeout: exits non-zero" [ "$RC" != 0 ]
  check "autoreview timeout: notifies" called "notify "
  autoreview
  check "autoreview caps" grep -qF -- '--max-turns 200 --max-budget-usd 25' "$FAKE_LOG"
  check "autoreview without DONE: fakes answered" called "claude AUTOREVIEW"
  check "autoreview: timing recorded outside result" eval 'grep -Eq "^=== timing autoreview: elapsed_s=[0-9]+ process_exit=0$" "$TMP_DIR/run.out" && ! find "$TMPDIR" -name result.md -exec grep -l "=== timing" {} + | grep -q .'
  check "autoreview without DONE: exits non-zero" [ "$RC" != 0 ]
  check "autoreview without DONE: notifies" called "notify "
}

case_autoreview_reads_the_last_reviewed_head() {
  set_head "$HEAD1"
  local heads="$HOME/.claude/state/pr-autoreview-heads"
  rm -f "$heads"
  autoreview
  check "first autoreview: no prior head" grep -qF 'the same base: `none`' "$FAKE_DIR/autoreview-prompt.txt"
  printf 'o/r#7\t%s\tmain\no/r#70\t%s\tmain\no/rr#7\t%s\tmain\n' "$(printf '%040d' 1)" "$HEAD2" "$HEAD2" >"$heads"
  autoreview
  check "later autoreview: the last head of this PR only" grep -qF "the same base: \`$(printf '%040d' 1)\`" "$FAKE_DIR/autoreview-prompt.txt"
  printf 'o/r#7\t%s\tfeature\n' "$HEAD2" >>"$heads"
  autoreview
  check "later autoreview: a new base reviews the full diff" grep -qF 'the same base: `none`' "$FAKE_DIR/autoreview-prompt.txt"
  rm -f "$heads"
}

case_housekeeping() {
  local repo="$TMP_DIR/neutralize"
  git init -q "$repo"
  git -C "$repo" commit -q --allow-empty -m base
  mkdir -p "$repo/sub"
  echo steer >"$repo/CLAUDE.local.md"
  echo steer >"$repo/sub/CLAUDE.local.md"
  echo steer >"$repo/sub/AGENTS.override.md"
  mkdir -p "$repo/.codex"
  echo steer >"$repo/.codex/config.toml"
  git -C "$repo" add -A
  git -C "$repo" commit -q -m steer
  /bin/bash -c ". '$SCRIPTS/pr-council-review/lib.sh'; neutralize_author_config '$repo' HEAD~1" >/dev/null
  check "author config: CLAUDE.local.md files are reset" eval '[ ! -e "$repo/CLAUDE.local.md" ] && [ ! -e "$repo/sub/CLAUDE.local.md" ]'
  check "author config: codex instructions are reset" eval '[ ! -e "$repo/sub/AGENTS.override.md" ] && [ ! -e "$repo/.codex/config.toml" ]'
}

case_usage_accounting() {
  local native="$FIXTURES/2.1.308-success.json" variant="$TMP_DIR/usage-variant.json" out
  out="$(. "$SCRIPTS/pr-council-review/lib.sh"; usage_line "$native" fixture 2.1.308)"
  check "usage scope: native cumulative includes possible restored spend" grep -qF 'scope=native-session-cumulative restored=possible' <<<"$out"
  check "usage scope: model totals are reported, not independently attributed" grep -qF 'modelUsage=reported-including-subagents' <<<"$out"
  check "usage scope: zero cost and error state retained" grep -qF 'cost=0 denials=0 is_error=false' <<<"$out"
  check "usage scope: pricing provenance" grep -qF 'basis=list' <<<"$out"
  jq '.modelUsage["claude-sonnet-5-5"] = {inputTokens:17,cacheCreationInputTokens:3,cacheReadInputTokens:5,outputTokens:11,thinkingTokens:7,costBasis:"managed"} | .total_cost_usd=2 | .result="PRIVATE_RESULT" | .session_id="PRIVATE_SESSION"' "$native" >"$variant"
  out="$(. "$SCRIPTS/pr-council-review/lib.sh"; usage_line "$variant" synthetic 2.1.308)"
  check "usage scope: all model entries, thinking not added twice" grep -qF 'claude-sonnet-5-5 in=17 cache_write=3 cache_read=5 out=11 basis=managed' <<<"$out"
  check "usage scope: original model retained" grep -qF 'claude-haiku-5-5 in=2' <<<"$out"
  check "usage scope: no session ID or result text" eval '! grep -qE "PRIVATE_RESULT|PRIVATE_SESSION" <<<"$out"'
  jq '.total_cost_usd=12 | .modelUsage["claude-haiku-5-5"].inputTokens=12000' "$native" >"$variant"
  out="$(. "$SCRIPTS/pr-council-review/lib.sh"; usage_line "$variant" synthetic-resumed 2.1.308)"
  check "usage scope: synthetic restored cumulative balance not relabeled a new-call delta" eval 'grep -qF "cost=12" <<<"$out" && grep -qF "scope=native-session-cumulative restored=possible" <<<"$out" && grep -qF "in=12000" <<<"$out"'
  jq 'del(.total_cost_usd,.modelUsage,.is_error)' "$native" >"$variant"
  out="$(. "$SCRIPTS/pr-council-review/lib.sh"; usage_line "$variant" synthetic 2.1.308)"
  check "usage scope: absent accounting stays unknown" grep -qF 'cost=? denials=0 is_error=? scope=native-session-cumulative restored=possible modelUsage=unknown' <<<"$out"
  jq '.is_error=true | .subtype="error_during_execution" | .total_cost_usd=0 | .modelUsage["claude-haiku-5-5"].inputTokens=null | .modelUsage["claude-haiku-5-5"].costBasis="unexpected"' "$native" >"$variant"
  out="$(. "$SCRIPTS/pr-council-review/lib.sh"; usage_line "$variant" synthetic 2.1.308)"
  check "usage scope: zero after error not marked successful" grep -qF 'subtype=error_during_execution cost=0 denials=0 is_error=true' <<<"$out"
  check "usage scope: missing model counter and pricing stay unknown" grep -qF 'in=? cache_write=5908 cache_read=10644 out=4 basis=unknown' <<<"$out"
  jq '.total_cost_usd="PRIVATE_COST" | .modelUsage["claude-haiku-5-5"].inputTokens="PRIVATE_COUNTER" | .modelUsage["claude-haiku-5-5"].outputTokens=-3 | .modelUsage["claude-haiku-5-5"].costBasis="PRIVATE_BASIS" | .result="PRIVATE_RESULT" | .session_id="PRIVATE_SESSION" | .is_error="true"' "$native" >"$variant"
  out="$(. "$SCRIPTS/pr-council-review/lib.sh"; usage_line "$variant" synthetic 2.1.308)"
  check "usage scope: invalid numeric fields are not echoed" eval 'grep -qF "cost=?" <<<"$out" && grep -qF "in=? cache_write=5908 cache_read=10644 out=?" <<<"$out" && ! grep -q PRIVATE <<<"$out"'
  check "usage scope: string is_error does not become a successful boolean" grep -qF 'is_error=?' <<<"$out"
}

case_reuse_fingerprint
case_record_review
case_idle
case_timing_returns
case_usage_accounting
case_autoreview_fails_loudly
case_autoreview_reads_the_last_reviewed_head
case_housekeeping

check_pass_profiles() {
  local log="$FAKE_DIR/profiles.log" role line want_mcp want_deny want_settings wrong=''
  [ $# -eq 0 ] || [ -s "$log" ] || return 0
  check "profiles: claude passes were logged" [ -s "$log" ]
  while read -r role line; do
    case "$role" in
      AUTOREVIEW) want_mcp=true want_deny="|Edit,Write,NotebookEdit,$LEAN_DENY" want_settings=0 ;;
      QUALITY) want_mcp=false want_deny="|Edit,Write,NotebookEdit,$LEAN_DENY" want_settings=1 ;;
      *) want_mcp=unknown-role want_deny='' want_settings='' ;;
    esac
    [ "$line" = "FORCE_PROMPT_CACHING_5M=1 ENABLE_CLAUDEAI_MCP_SERVERS=$want_mcp settings=$want_settings deny=$want_deny" ] ||
      wrong="$wrong$role $line"$'\n'
  done <"$log"
  printf '%s' "$wrong"
  check "profiles: every pass has one lean deny flag, its settings count, the 5m cache and connectors off outside autoreview" [ -z "$wrong" ]
  [ $# -ne 0 ] || for role in QUALITY AUTOREVIEW; do
    check "profiles: a $role pass was logged" grep -q "^$role " "$log"
  done
}
check_pass_profiles "$@"

if [ "$failures" -ne 0 ]; then
  printf 'PR review flow smoke test: %s failure(s)\n' "$failures"
  exit 1
fi
printf 'PR review flow smoke test: ok\n'
