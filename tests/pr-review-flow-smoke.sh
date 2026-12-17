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
export PR_REVIEW_CLAUDE="$HOME/.local/bin/claude"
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
case_idle() {
  local rc=0
  PR_REVIEW_PASS_IDLE=1 PR_REVIEW_STOP_GRACE=1 FAKE_QUALITY_SLEEP=12 /bin/bash -c '
    . "$1"
    claude_pass idle "$2" read-only "/code-review high"
  ' _ "$SCRIPTS/pr-autoreview/lib.sh" "$TMP_DIR/idle.json" 2>"$TMP_DIR/idle.err" || rc=$?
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
          claude_pass code-review "$2" read-only "/code-review high"
        ' _ "$SCRIPTS/pr-autoreview/lib.sh" "$TMP_DIR/timed.json" "$mode" >"$TMP_DIR/timed.out" 2>"$TMP_DIR/timed.err" || rc=$?
      check "timing $sample ($log): semantic exit unchanged" [ "$rc" = "$expected" ]
      if [ -n "$expected_text" ]; then printf '%s\n' "$expected_text"; fi >"$TMP_DIR/timed.expected"
      check "timing $sample ($log): report bytes unchanged" cmp -s "$TMP_DIR/timed.expected" "$TMP_DIR/timed.out"
      check "timing $sample ($log): process exit recorded" grep -Eq "^=== timing code-review: elapsed_s=[0-9]+ process_exit=$process_rc$" "$TMP_DIR/timed.err"
    done
  done
  /bin/bash -c '. "$1"; SECONDS=20; record_timing clock-test 13 7' _ "$SCRIPTS/pr-autoreview/lib.sh" 2>"$TMP_DIR/clock.err"
  check "timing: elapsed uses caller clock" grep -Eq '^=== timing clock-test: elapsed_s=(7|8) process_exit=7$' "$TMP_DIR/clock.err"
  check "timing: failed log write is safe under errexit" env PR_REVIEW_USAGE_LOG=/dev/null/timing.log /bin/bash -ec '. "$1"; record_timing clock-test "$SECONDS" 0' _ "$SCRIPTS/pr-autoreview/lib.sh"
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

case_usage_accounting() {
  local native="$FIXTURES/2.1.308-success.json" variant="$TMP_DIR/usage-variant.json" out
  out="$(. "$SCRIPTS/pr-autoreview/lib.sh"; usage_line "$native" fixture 2.1.308)"
  check "usage scope: native cumulative includes possible restored spend" grep -qF 'scope=native-session-cumulative restored=possible' <<<"$out"
  check "usage scope: model totals are reported, not independently attributed" grep -qF 'modelUsage=reported-including-subagents' <<<"$out"
  check "usage scope: zero cost and error state retained" grep -qF 'cost=0 denials=0 is_error=false' <<<"$out"
  check "usage scope: pricing provenance" grep -qF 'basis=list' <<<"$out"
  jq '.modelUsage["claude-sonnet-5-5"] = {inputTokens:17,cacheCreationInputTokens:3,cacheReadInputTokens:5,outputTokens:11,thinkingTokens:7,costBasis:"managed"} | .total_cost_usd=2 | .result="PRIVATE_RESULT" | .session_id="PRIVATE_SESSION"' "$native" >"$variant"
  out="$(. "$SCRIPTS/pr-autoreview/lib.sh"; usage_line "$variant" synthetic 2.1.308)"
  check "usage scope: all model entries, thinking not added twice" grep -qF 'claude-sonnet-5-5 in=17 cache_write=3 cache_read=5 out=11 basis=managed' <<<"$out"
  check "usage scope: original model retained" grep -qF 'claude-haiku-5-5 in=2' <<<"$out"
  check "usage scope: no session ID or result text" eval '! grep -qE "PRIVATE_RESULT|PRIVATE_SESSION" <<<"$out"'
  jq '.total_cost_usd=12 | .modelUsage["claude-haiku-5-5"].inputTokens=12000' "$native" >"$variant"
  out="$(. "$SCRIPTS/pr-autoreview/lib.sh"; usage_line "$variant" synthetic-resumed 2.1.308)"
  check "usage scope: synthetic restored cumulative balance not relabeled a new-call delta" eval 'grep -qF "cost=12" <<<"$out" && grep -qF "scope=native-session-cumulative restored=possible" <<<"$out" && grep -qF "in=12000" <<<"$out"'
  jq 'del(.total_cost_usd,.modelUsage,.is_error)' "$native" >"$variant"
  out="$(. "$SCRIPTS/pr-autoreview/lib.sh"; usage_line "$variant" synthetic 2.1.308)"
  check "usage scope: absent accounting stays unknown" grep -qF 'cost=? denials=0 is_error=? scope=native-session-cumulative restored=possible modelUsage=unknown' <<<"$out"
  jq '.is_error=true | .subtype="error_during_execution" | .total_cost_usd=0 | .modelUsage["claude-haiku-5-5"].inputTokens=null | .modelUsage["claude-haiku-5-5"].costBasis="unexpected"' "$native" >"$variant"
  out="$(. "$SCRIPTS/pr-autoreview/lib.sh"; usage_line "$variant" synthetic 2.1.308)"
  check "usage scope: zero after error not marked successful" grep -qF 'subtype=error_during_execution cost=0 denials=0 is_error=true' <<<"$out"
  check "usage scope: missing model counter and pricing stay unknown" grep -qF 'in=? cache_write=5908 cache_read=10644 out=4 basis=unknown' <<<"$out"
  jq '.total_cost_usd="PRIVATE_COST" | .modelUsage["claude-haiku-5-5"].inputTokens="PRIVATE_COUNTER" | .modelUsage["claude-haiku-5-5"].outputTokens=-3 | .modelUsage["claude-haiku-5-5"].costBasis="PRIVATE_BASIS" | .result="PRIVATE_RESULT" | .session_id="PRIVATE_SESSION" | .is_error="true"' "$native" >"$variant"
  out="$(. "$SCRIPTS/pr-autoreview/lib.sh"; usage_line "$variant" synthetic 2.1.308)"
  check "usage scope: invalid numeric fields are not echoed" eval 'grep -qF "cost=?" <<<"$out" && grep -qF "in=? cache_write=5908 cache_read=10644 out=?" <<<"$out" && ! grep -q PRIVATE <<<"$out"'
  check "usage scope: string is_error does not become a successful boolean" grep -qF 'is_error=?' <<<"$out"
}

case_idle
case_timing_returns
case_usage_accounting
case_autoreview_fails_loudly
case_autoreview_reads_the_last_reviewed_head

check_pass_profiles() {
  local log="$FAKE_DIR/profiles.log" role line want_mcp want_deny want_settings wrong=''
  [ $# -eq 0 ] || [ -s "$log" ] || return 0
  check "profiles: claude passes were logged" [ -s "$log" ]
  while read -r role line; do
    case "$role" in
      AUTOREVIEW) want_mcp=true want_deny="|Edit,Write,NotebookEdit,$LEAN_DENY" want_settings=0 ;;
      QUALITY) want_mcp=false want_deny="|Edit,Write,NotebookEdit,$LEAN_DENY" want_settings=0 ;;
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
