#!/usr/bin/env bash
# ADR-0042. Lines catch sprawl; bytes also catch dense unwrapped text.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." >/dev/null 2>&1 && pwd)"
LINE_CAP=330
BYTE_CAP=15000
files=(AGENTS.md workflow/spec.md workflow/agent-rules.md)

check_budget() {
  local root="$1" counts lines bytes
  counts="$(cd "$root" && wc -lc "${files[@]}" | awk 'END { print $1, $2 }')" || return 1
  read -r lines bytes <<<"$counts"
  if ((lines > LINE_CAP || bytes > BYTE_CAP)); then
    printf 'entry-chain budget: %s/%s lines, %s/%s bytes\n' "$lines" "$LINE_CAP" "$bytes" "$BYTE_CAP" >&2
    printf 'Remediation: shorten the entry chain or move conditional detail to its owner. Explain any cap change in the same diff.\n' >&2
    return 1
  fi
  printf 'PASS: entry-chain budget (%s/%s lines, %s/%s bytes)\n' "$lines" "$LINE_CAP" "$bytes" "$BYTE_CAP"
}

check_budget "$ROOT_DIR"

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT
mkdir -p "$tmp_dir/workflow"
for file in "${files[@]}"; do : >"$tmp_dir/$file"; done

expect_over_budget() {
  if check_budget "$tmp_dir" >"$tmp_dir/out" 2>&1 || ! grep -Fq 'Remediation:' "$tmp_dir/out"; then
    printf 'FAIL: the %s fixture must exceed its cap and name the remediation\n' "$1" >&2
    exit 1
  fi
}

awk -v cap="$LINE_CAP" 'BEGIN { for (i = 0; i <= cap; i++) print "" }' >"$tmp_dir/AGENTS.md"
expect_over_budget line
awk -v cap="$BYTE_CAP" 'BEGIN { printf "%*s\n", cap, "" }' >"$tmp_dir/AGENTS.md"
expect_over_budget byte
