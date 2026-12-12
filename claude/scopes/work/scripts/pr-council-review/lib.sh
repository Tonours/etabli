#!/bin/bash

PR_REVIEW_USAGE_LOG="${PR_REVIEW_USAGE_LOG:-$HOME/.claude/logs/pr-review-usage.log}"
REVIEW_VETO_RC=3
REVIEW_INCOMPLETE_RC=4
CLAUDE_PASS_TIMEOUT="${PR_REVIEW_PASS_TIMEOUT:-2700}"
CLAUDE_PASS_IDLE="${PR_REVIEW_PASS_IDLE:-900}"
[[ "$CLAUDE_PASS_IDLE" =~ ^[0-9]+$ ]] || CLAUDE_PASS_IDLE=900
CLAUDE_MAX_TURNS="${PR_REVIEW_MAX_TURNS:-200}"
CLAUDE_MAX_BUDGET_USD="${PR_REVIEW_MAX_BUDGET_USD:-25}"
STOP_GRACE_SECONDS="${PR_REVIEW_STOP_GRACE:-10}"
CLAUDE_PASS_CLAUDEAI_MCP=false
AUTO_PROFILE=(--permission-mode auto --permission-prompts none)
LEAN_DENY='Workflow,ListAgents,ShareOnboardingGuide,Agent(Explore),Agent(Plan),Agent(statusline-setup)'
READ_ONLY_PROFILE=("${AUTO_PROFILE[@]}" "--disallowedTools=Edit,Write,NotebookEdit,$LEAN_DENY")
ISOLATED_SETTINGS=(--settings '{"disableAllHooks":true}' --strict-mcp-config --setting-sources project,local)
USAGE_TARGET="${USAGE_TARGET:-}"
export GIT_TERMINAL_PROMPT=0
. "$(dirname "${BASH_SOURCE[0]}")/../claude-bin.sh"
CLAUDE="${PR_COUNCIL_CLAUDE:-$CLAUDE}"
AUTHOR_CONFIG_PATHS=(CLAUDE.md CLAUDE.local.md AGENTS.md AGENTS.override.md .mcp.json .claude .codex ':(glob)**/CLAUDE.md' ':(glob)**/CLAUDE.local.md' ':(glob)**/AGENTS.md' ':(glob)**/AGENTS.override.md' ':(glob)**/.claude/**' ':(glob)**/.codex/**')

render_template() {
  local file="$1"
  shift
  env "${@/#/T_}" perl -0pe 's/\{\{(\w+)\}\}/exists $ENV{"T_$1"} ? $ENV{"T_$1"} : $&/ge' "$file"
}

# Reset every agent config file (CLAUDE.md, AGENTS.md and their local/override variants, .claude, .codex, .mcp.json) in the
# worktree to its version in the trusted commit (default: the staged base), wherever in
# the PR history it was changed. Paths stay staged against the base so the review diff
# does not show them.
neutralize_author_config() {
  local tree="$1" base="$2" trusted="${3:-$2}" path count=0
  while IFS= read -r path; do
    [ -n "$path" ] || continue
    if git -C "$tree" cat-file -e "$trusted:$path" 2>/dev/null; then
      git -C "$tree" checkout -q "$trusted" -- "$path"
    else
      git -C "$tree" rm -q -f --ignore-unmatch -- "$path" >/dev/null
      rm -f -- "$tree/$path"
    fi
    count=$((count + 1))
  done < <(git -C "$tree" diff --name-only "$trusted" -- "${AUTHOR_CONFIG_PATHS[@]}")
  if [ "$trusted" != "$base" ]; then
    git -C "$tree" reset -q "$base" -- "${AUTHOR_CONFIG_PATHS[@]}" >/dev/null 2>&1
  fi
  [ "$count" -eq 0 ] || echo "=== $count agent config files changed by the PR were reset to the base version and are not reviewed"
}

extract_result() {
  local outcome
  if ! outcome="$(jq -r 'if type != "object" then error("not an envelope")
      elif .is_error == false and .subtype == "success" and (.result | type) == "string" and .result != ""
      then "complete" else "is_error=\(.is_error) subtype=\(.subtype)" end' "$1" 2>/dev/null)" || [ -z "$outcome" ]; then
    echo "=== could not parse the session output as JSON; raw output follows" >&2
    cat "$1"
    return 1
  fi
  if [ "$outcome" != complete ]; then
    echo "=== the session ended without a complete result ($outcome)" >&2
    jq -r '.result // empty' "$1"
    return 2
  fi
  jq -r .result "$1"
}

# The denied calls that were never judged: a hook refusal, or an auto mode call
# the classifier gave no verdict on (a sibling call changed after its review).
excused_ids() {
  local ids
  if [ -r "$1" ] && ids="$(jq -cRn '[inputs | fromjson? | select(type == "object" and .type == "user")
    | .message.content[]? | select(type == "object" and .type == "tool_result" and .is_error == true)
    | select((.content | if type == "array" then map(.text? // "") | join("") else tostring end)
      | test("^(PreToolUse:[A-Za-z_]+ hook error: |The server-side auto mode classifier gave no verdict for )"))
    | .tool_use_id | strings]' "$1" 2>/dev/null)"; then
    printf '%s\n' "$ids"
  else
    echo '[]'
  fi
}

check_denials() {
  local count denials refused_count refused hooks
  hooks="$(excused_ids "$1.stream")"
  local list='.permission_denials | if type == "array" then . else error("not an array") end'
  local refusal='(.tool_use_id as $id | $id != null and ($hooks | index($id)) != null)'
  local line='"\(.tool_name): \(.tool_input.command // .tool_input.file_path // (.tool_input | tostring))"'
  if ! count="$(jq -e --argjson hooks "$hooks" "$list | map(select($refusal | not)) | length" "$1" 2>/dev/null)" \
    || ! denials="$(jq -r --argjson hooks "$hooks" "$list | .[] | select($refusal | not) | $line" "$1" 2>/dev/null)" \
    || ! refused_count="$(jq -e --argjson hooks "$hooks" "$list | map(select($refusal)) | length" "$1" 2>/dev/null)" \
    || ! refused="$(jq -r --argjson hooks "$hooks" "$list | .[] | select($refusal) | $line" "$1" 2>/dev/null)"; then
    echo "=== cannot read permission denials from $1, the pass is unverified" >&2
    return 2
  fi
  if [ "$refused_count" -gt 0 ]; then
    echo "=== $refused_count call(s) refused without a verdict, not a veto:" >&2
    printf '%s\n' "$refused" >&2
  fi
  [ "$count" -gt 0 ] || return 0
  echo "=== $count permission denial(s), the pass is incomplete:" >&2
  printf '%s\n' "$denials" >&2
  return 1
}

usage_line() {
  jq -r --arg label "$2" --arg version "$3" '
    def n: if type == "number" and . >= 0 then . else "?" end;
    (.modelUsage | if type == "object" then . else {} end) as $models |
    "=== usage \($label): claude_version=\($version) turns=\(.num_turns | n) subtype=\(.subtype // "?") cost=\(.total_cost_usd | n) denials=\(.permission_denials | if type == "array" then length else "?" end)" +
    " is_error=\(.is_error | if type == "boolean" then tostring else "?" end) scope=native-session-cumulative restored=possible modelUsage=\(if ($models | length) > 0 then "reported-including-subagents" else "unknown" end) | " +
    ([$models | to_entries[] |
      "\(.key) in=\(.value.inputTokens | n) cache_write=\(.value.cacheCreationInputTokens | n) cache_read=\(.value.cacheReadInputTokens | n) out=\(.value.outputTokens | n) basis=\(.value.costBasis | if . == "list" or . == "managed" then . else "unknown" end)"
    ] | join(" | "))' "$1" 2>/dev/null
}

# $1 session JSON, $2 the pass's exit code: a denied pass always vetoes the
# council; an unverified one only when its report is used (exit 0).
denial_veto() {
  local rc=0
  check_denials "$1" || rc=$?
  [ "$rc" -eq 1 ] || { [ "$rc" -eq 2 ] && [ "$2" -eq 0 ]; }
}

record_usage() {
  local raw="$1" label="$2" target="$3" line
  [ -n "${CLAUDE_VERSION:-}" ] || CLAUDE_VERSION="$("$CLAUDE" --version 2>/dev/null | awk 'NR == 1 { print $1 }')"
  line="$(usage_line "$raw" "$label" "${CLAUDE_VERSION:-unknown}")" || return 0
  [ -n "$line" ] || return 0
  echo "$line"
  mkdir -p "$(dirname "$PR_REVIEW_USAGE_LOG")"
  printf '%s\t%s\t%s\n' "$(date '+%F %T')" "$target" "${line#=== usage }" >>"$PR_REVIEW_USAGE_LOG"
}

# Process timing is advisory: the CLI exit is not the semantic review verdict.
record_timing() {
  local line="=== timing $1: elapsed_s=$((SECONDS - $2)) process_exit=$3"
  printf '%s\n' "$line" >&2 || :
  { mkdir -p "$(dirname "$PR_REVIEW_USAGE_LOG")" &&
    printf '%s\t%s\t%s\n' "$(date '+%F %T')" "$USAGE_TARGET" "${line#=== }" >>"$PR_REVIEW_USAGE_LOG";
  } 2>/dev/null || :
}

# The checkout root; a clone flagged core.bare=true keeps its files beside .git,
# and a true bare repository is its own root.
repo_root() {
  local dir
  dir="$(git rev-parse --show-toplevel 2>/dev/null)" && { printf '%s\n' "$dir"; return; }
  dir="$(git rev-parse --absolute-git-dir)" || return 1
  printf '%s\n' "${dir%/.git}"
}

# Fingerprint a recorded review reuses: modes and blob ids of every change from the repo
# root, sorted, so diff settings and the caller's directory do not move it. Plain file
# additions under docs/plan/ (the plan archive, committed after the review) are left out;
# edits count. A git failure or an empty diff prints nothing and returns 1.
reuse_patch_sha() {
  local raw root
  root="$(repo_root)" || return 1
  raw="$(git -C "$root" -c core.quotePath=false diff --raw --no-abbrev \
    --no-renames --no-relative --ignore-submodules=none "$1" "$2")" || return 1
  raw="$(printf '%s\n' "$raw" | { grep -Ev $'^:000000 100644 0+ [0-9a-f]+ A\tdocs/plan/' || :; } | LC_ALL=C sort)"
  [ -n "$raw" ] || return 1
  printf '%s\n' "$raw" | shasum -a 256 | cut -d' ' -f1
}
# Private opt-in receipts are local to this checkout and survive archive-only commits.
# read validates one opened snapshot and emits the legacy header + exact report bytes.
auto_review_receipt() {
  local root
  root="$(repo_root)" || return 1
  node - "$1" "$root" "$2" "$3" "${4:-}" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const [action, root, base, patch, reportFile] = process.argv.slice(2);
let temp;
try {
  const repo = fs.realpathSync(root);
  const dir = path.join(fs.realpathSync(process.env.HOME), '.pr-council-reuse');
  if (action === 'write') {
    try { fs.mkdirSync(dir, { mode: 0o700 }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  const privateEntry = (stat) => stat.uid === process.getuid() && (stat.mode & 0o077) === 0;
  const directory = fs.lstatSync(dir);
  if (!directory.isDirectory() || !privateEntry(directory)) throw new Error('unsafe receipt directory');
  const key = crypto.createHash('sha256').update(repo).digest('hex');
  const file = path.join(dir, `${key}-${base}-${patch}.json`);
  if (action === 'write') {
    const report = fs.readFileSync(reportFile);
    if (!report.length) throw new Error('empty review report');
    const data = { version: 1, eligible: true, repo, base, patch, createdAt: Math.floor(Date.now() / 1000), report: report.toString('base64') };
    temp = path.join(dir, `.record-${crypto.randomBytes(12).toString('hex')}`);
    fs.writeFileSync(temp, JSON.stringify(data) + '\n', { mode: 0o600, flag: 'wx' });
    fs.renameSync(temp, file);
    temp = undefined;
    process.stdout.write(file + '\n');
  } else {
    const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    let data;
    try {
      const stat = fs.fstatSync(fd);
      if (!stat.isFile() || !privateEntry(stat)) throw new Error('unsafe receipt file');
      data = JSON.parse(fs.readFileSync(fd, 'utf8'));
    } finally { fs.closeSync(fd); }
    const now = Math.floor(Date.now() / 1000);
    if (data.version !== 1 || data.eligible !== true || data.repo !== repo || data.base !== base || data.patch !== patch ||
        !Number.isSafeInteger(data.createdAt) || data.createdAt > now || now - data.createdAt > 3600 ||
        typeof data.report !== 'string' || !data.report.length) throw new Error('ineligible receipt');
    const report = Buffer.from(data.report, 'base64');
    if (!report.length || report.toString('base64') !== data.report) throw new Error('invalid report bytes');
    process.stdout.write(`patch-sha256: ${patch}\n`);
    process.stdout.write(report);
  }
} catch (e) {
  if (temp) { try { fs.unlinkSync(temp); } catch {} }
  if (action === 'write') console.error('no record: private receipt unavailable; use an explicit output file (' + e.message + ')');
  process.exitCode = 1;
}
NODE
}

pid_tree() {
  local child
  echo "$1"
  for child in $(pgrep -P "$1" 2>/dev/null); do
    pid_tree "$child"
  done
}

kill_tree() {
  local signal="${2:-TERM}" member
  for member in $(pid_tree "$1"); do
    kill "-$signal" -- "-$member" 2>/dev/null || kill "-$signal" "$member" 2>/dev/null
  done
}

stop_group() {
  kill -TERM -- "-$1" 2>/dev/null
  perl -e 'my ($g, $t) = @ARGV; for (1 .. 10 * $t) { kill(0, -$g) or exit; select(undef, undef, undef, 0.1) } kill "KILL", -$g' "$1" "$STOP_GRACE_SECONDS"
}

# run_with_timeout [--idle <seconds> <file>] <timeout> <command...>: runs the command in its own
# process group; on INT, TERM or HUP, at the timeout, or once the file has not changed for the idle
# seconds (INT, then TERM, then KILL), the whole group stops. Returns 124 on a timeout or a stall;
# a stall also writes the file's size at that moment to <file>.stalled.
run_with_timeout() {
  local idle=0 idle_file="" timeout pid watchdog expired rc=0 saved reason
  if [ "${1:-}" = --idle ]; then
    idle="$2" idle_file="$3"
    shift 3
  fi
  timeout="$1"
  shift
  expired="$(mktemp "${TMPDIR:-/tmp}/run-timeout.XXXXXX")" && rm -f "$expired"
  saved="$(trap -p INT TERM HUP)"
  perl -e '$SIG{INT} = $SIG{QUIT} = "DEFAULT"; setpgrp(0, 0); exec @ARGV or die "exec: $!"' "$@" &
  pid=$!
  perl -e 'use Time::HiRes qw(time stat); my ($t, $g, $grace, $flag, $idle, $file) = @ARGV; my $start = time; my $why;
    while (1) {
      my $now = time;
      if ($now - $start >= $t) { $why = "timeout"; last }
      if ($idle > 0) { my $m = (stat $file)[9] // $start; $m = $start if $m < $start; if ($now - $m >= $idle) { $why = "idle " . (-s $file // 0); last } }
      sleep 1;
    }
    open my $fh, ">", $flag; print $fh $why; close $fh;
    for my $signal ("INT", "TERM") { kill $signal, -$g; for (1 .. 10 * $grace) { kill(0, -$g) or exit; select(undef, undef, undef, 0.1) } }
    kill "KILL", -$g' "$timeout" "$pid" "$STOP_GRACE_SECONDS" "$expired" "$idle" "$idle_file" </dev/null &
  watchdog=$!
  trap 'kill "$watchdog" 2>/dev/null; stop_group "$pid"; exit 130' INT
  trap 'kill "$watchdog" 2>/dev/null; stop_group "$pid"; exit 143' TERM
  trap 'kill "$watchdog" 2>/dev/null; stop_group "$pid"; exit 129' HUP
  wait "$pid" || rc=$?
  kill "$watchdog" 2>/dev/null
  wait "$watchdog" 2>/dev/null
  trap - INT TERM HUP
  eval "$saved"
  if [ -e "$expired" ]; then
    reason="$(cat "$expired")"
    rm -f "$expired"
    kill -KILL -- "-$pid" 2>/dev/null
    if [ "${reason%% *}" = idle ]; then
      echo "${reason#idle }" >"$idle_file.stalled"
      echo "=== stalled: no session output for ${idle}s, process group $pid stopped" >&2
    else
      echo "=== timeout after ${timeout}s, process group $pid stopped" >&2
    fi
    return 124
  fi
  return "$rc"
}

# claude_pass <label> <session json> <read-only|auto> <prompt> [flags]: prints the result; returns 0,
# REVIEW_VETO_RC on a denial, REVIEW_INCOMPLETE_RC on an error or cap hit, else the claude exit code
# (1 when claude exited 0 without a session envelope).
claude_pass() {
  local label="$1" raw="$2" profile="$3" prompt="$4" rc=0 result_rc=0 started
  shift 4
  [ -n "$CLAUDE" ] || { echo "=== $label: claude binary not found" >&2; return 1; }
  case "$profile" in
    read-only) set -- "${READ_ONLY_PROFILE[@]}" "$@" ;;
    auto) set -- "${AUTO_PROFILE[@]}" "--disallowedTools=$LEAN_DENY" "$@" ;;
    *) echo "=== $label: unknown profile $profile" >&2; return 1 ;;
  esac
  rm -f "$raw.stream.stalled"
  started=$SECONDS
  run_with_timeout --idle "$CLAUDE_PASS_IDLE" "$raw.stream" "$CLAUDE_PASS_TIMEOUT" env FORCE_PROMPT_CACHING_5M=1 ENABLE_CLAUDEAI_MCP_SERVERS="$CLAUDE_PASS_CLAUDEAI_MCP" "$CLAUDE" -p "$prompt" \
    --output-format stream-json --verbose --max-turns "$CLAUDE_MAX_TURNS" --max-budget-usd "$CLAUDE_MAX_BUDGET_USD" "$@" \
    </dev/null >"$raw.stream" 2>"$raw.err" || rc=$?
  record_timing "$label" "$started" "$rc"
  jq -cR 'fromjson? | select(type == "object" and .type == "result")' "$raw.stream" 2>/dev/null | tail -n 1 >"$raw"
  if [ "$rc" -ne 0 ]; then
    echo "=== $label: claude exited $rc; stderr tail:" >&2
    tail -n 20 "$raw.err" >&2
  fi
  if [ "$rc" -eq 124 ]; then
    [ ! -f "$raw.stream.stalled" ] || head -c "$(cat "$raw.stream.stalled")" "$raw.stream" | jq -rRs --arg label "$label" '
      [split("\n")[] | fromjson? | select(type == "object")] as $events
      | ([$events[] | .message.content[]? | select(.type == "tool_use") | .name] | last // "none") as $tool
      | ($events | last // {} | "\(.type // "none")\(if .subtype then "/\(.subtype)" else "" end)") as $event
      | "=== \($label): last session event \($event), last tool call \($tool)"' >&2 2>/dev/null
    return 124
  fi
  extract_result "$raw" || result_rc=$?
  record_usage "$raw" "$label" "$USAGE_TARGET" >&2
  if [ "$result_rc" -eq 1 ]; then
    [ "$rc" -eq 0 ] && return 1
    return "$rc"
  fi
  if denial_veto "$raw" "$rc"; then return "$REVIEW_VETO_RC"; fi
  [ "$result_rc" -ne 2 ] || return "$REVIEW_INCOMPLETE_RC"
  [ "$rc" -eq 0 ] || return "$rc"
}

acquire_lock() {
  local lock="$1" holder_pattern="$2" holder
  for _ in 1 2; do
    if mkdir "$lock" 2>/dev/null; then
      echo $$ >"$lock/pid"
      return 0
    fi
    holder="$(cat "$lock/pid" 2>/dev/null)"
    if [ -n "$holder" ]; then
      ps -p "$holder" -o command= 2>/dev/null | grep -q -- "$holder_pattern" && return 1
    elif [ "$(perl -e 'print time - ((stat shift)[9] // 0)' "$lock")" -lt 60 ]; then
      return 1
    fi
    rm -rf "$lock"
  done
  return 1
}

purge_old_dirs() {
  local parent="$1" pattern="$2" days="$3"
  find "$parent" -maxdepth 1 -type d -name "$pattern" -mtime "+$days" -exec rm -rf {} + 2>/dev/null
}

notify() {
  if ! terminal-notifier -group "pr-review-$3" -title "$1" -message "$2" -open "$3" >/dev/null 2>&1; then
    osascript -e "display notification \"${2//\"/}\" with title \"${1//\"/}\"" >/dev/null 2>&1
  fi
  return 0
}
