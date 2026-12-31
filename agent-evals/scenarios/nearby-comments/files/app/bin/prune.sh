#!/usr/bin/env bash
# Deletes the snapshots that the retention rule drops.
# Usage: prune.sh <folder>
set -euo pipefail

folder="$1"
root="$(cd "$(dirname "$0")/.." && pwd)"

# the storage writes a .partial folder first and renames it at the end
list="$(find "$folder" -mindepth 1 -maxdepth 1 -type d ! -name '*.partial' -printf '%f\n' | sort)"
kept="$(node "$root/src/cli.mjs" <<<"$list")"

while read -r name; do
  [ -n "$name" ] || continue
  # -x and -F so that a name never matches a longer one
  grep -qxF "$name" <<<"$kept" || rm -rf "${folder:?}/$name"
done <<<"$list"
