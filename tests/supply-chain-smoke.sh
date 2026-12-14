#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." >/dev/null 2>&1 && pwd)"
WORKFLOW="$ROOT_DIR/.github/workflows/agentic-infra.yml"
DEPENDABOT="$ROOT_DIR/.github/dependabot.yml"
PACKAGE="$ROOT_DIR/pi/package.json"

fail() {
  printf 'supply chain smoke: %s\n' "$1" >&2
  exit 1
}

workflows=()
while IFS= read -r -d '' workflow; do
  workflows+=("$workflow")
done < <(find "$ROOT_DIR/.github/workflows" -maxdepth 1 -type f \( -name '*.yml' -o -name '*.yaml' \) -print0 | sort -z)
[ "${#workflows[@]}" -gt 0 ] || fail "no workflow found under .github/workflows"
for workflow in "${workflows[@]}"; do
  while IFS= read -r reference; do
    printf '%s\n' "$reference" | grep -Eq '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+@[0-9a-f]{40}$' ||
      fail "GitHub Action is not pinned to a full commit SHA in ${workflow#"$ROOT_DIR"/}: $reference (pin owner/repo@<40-hex sha> plus a tag comment)"
  done < <(sed -nE 's/^[[:space:]]*(-[[:space:]]+)?uses:[[:space:]]*([^[:space:]#]+).*/\2/p' "$workflow")
done

checkout_count="$(grep -Ec 'uses:[[:space:]]+actions/checkout@' "$WORKFLOW")"
annotated_uses_count="$(grep -Ec 'uses:[[:space:]]+[^[:space:]]+@[0-9a-f]{40}[[:space:]]+# v[0-9]' "$WORKFLOW")"
persist_credentials_count="$(grep -Ec '^[[:space:]]+persist-credentials:[[:space:]]+false$' "$WORKFLOW")"
[ "$checkout_count" -eq 2 ] || fail "expected exactly two checkout steps"
[ "$annotated_uses_count" -eq "$(grep -Ec 'uses:[[:space:]]' "$WORKFLOW")" ] ||
  fail "every pinned action needs its version tag comment"
[ "$persist_credentials_count" -eq "$checkout_count" ] ||
  fail "every checkout step must disable credential persistence"

if grep -Eq 'uses:[[:space:]]+actions/cache@[0-9a-f]{40}[[:space:]]+# v[1-4]([.]|$)' "$WORKFLOW"; then
  fail "actions/cache must use a Node.js 24-compatible major version"
fi

# council-typescript aliases typescript@5.9.3 for its JS compiler API: the pinned
# typescript 7 dev dependency is the native compiler and exposes no JS API. Require
# the exact alias, strip the npm:typescript@ prefix, then apply the universal check.
jq -e '
  (.dependencies["@earendil-works/pi-coding-agent"] | type) == "string" and
  (.devDependencies["council-typescript"] == "npm:typescript@5.9.3") and
  ((.devDependencies["council-typescript"] |= ltrimstr("npm:typescript@")) |
    ([.dependencies, .devDependencies, .overrides] | map(. // {} | to_entries[].value) |
      length > 0 and all(type == "string" and test("^[0-9]+[.][0-9]+[.][0-9]+$"))))
' "$PACKAGE" >/dev/null || fail "every Pi dependency, dev dependency and override must pin an exact x.y.z version (no range)"

dependabot_pairs="$(awk '
  /^updates:/ { in_updates = 1; next }
  in_updates && /^[^ ]/ { in_updates = 0 }
  in_updates && /package-ecosystem:/ { eco = $NF }
  in_updates && /directory:/ && eco != "" { printf "%s %s\n", eco, $NF; eco = "" }
' "$DEPENDABOT")"
printf '%s\n' "$dependabot_pairs" | grep -q '^github-actions /$' ||
  fail "missing github-actions Dependabot surface"
printf '%s\n' "$dependabot_pairs" | grep -q '^bun /pi$' ||
  fail "missing Pi bun Dependabot surface"
grep -Eq 'uses:[[:space:]]+actions/setup-node@[0-9a-f]{40}[[:space:]]+# v[0-9]' "$WORKFLOW" ||
  fail "CI needs a SHA-pinned actions/setup-node step"

setup_bun_count="$(grep -Ec 'uses:[[:space:]]+oven-sh/setup-bun@' "$WORKFLOW")"
[ "$setup_bun_count" -eq 2 ] &&
  [ "$(grep -Ec '^[[:space:]]+bun-version:[[:space:]]+"[0-9]+[.][0-9]+[.][0-9]+"$' "$WORKFLOW")" -eq "$setup_bun_count" ] ||
  fail "both CI jobs must pin an exact bun version"
[ "$(grep -Ec '^[[:space:]]+node-version:[[:space:]]+"[0-9]+[.][0-9]+[.][0-9]+"$' "$WORKFLOW")" -eq 2 ] ||
  fail "both CI jobs must pin an exact Node version"
[ "$(grep -Ec 'run:[[:space:]]+bun --version && node --version$' "$WORKFLOW")" -eq 2 ] ||
  fail "both CI jobs must print the bun and node versions"

while IFS= read -r -d '' entry; do
  case "$entry" in
    120000\ *)
      path="${entry#*$'\t'}"
      target="$(readlink "$ROOT_DIR/$path")"
      case "$target" in
        [/]*) fail "tracked symlink $path points to the absolute path $target; make it relative to its directory" ;;
      esac
      ;;
  esac
done < <(git -C "$ROOT_DIR" ls-files -s -z)

unpinned_pi_packages="$(jq -r '.packages[] | (if type == "string" then . else .source end)
  | select(test("^npm:(@[^/@]+/)?[^@/]+@[0-9]+[.][0-9]+[.][0-9]+$|^git:[^@]+@[0-9a-f]{40}$") | not)' "$ROOT_DIR/pi/agent/settings.json")"
[ -z "$unpinned_pi_packages" ] ||
  fail "tracked Pi packages must pin npm:<name>@<x.y.z> or git:<repo>@<40-hex>: $(printf '%s ' $unpinned_pi_packages)"

grep -Fq 'gitleaks_8.30.1_linux_x64.tar.gz' "$WORKFLOW" &&
  grep -Eq '551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb +gitleaks_8.30.1_linux_x64.tar.gz" [|] sha256sum -c -$' "$WORKFLOW" &&
  grep -Fq '.githooks/scan-secrets "$BASE_SHA" "--all --full-history --diff-merges=first-parent"' "$WORKFLOW" &&
  grep -Fq 'BASE_SHA: ${{ github.event.pull_request.base.sha || github.event.before }}' "$WORKFLOW" ||
  fail "CI must scan history with gitleaks 8.30.1 checked against its pinned sha256"

if grep -nE 'curl[^|]*refs/heads/[^|]*[|]' "$ROOT_DIR/scripts/install.sh" "$ROOT_DIR"/scripts/lib/*.sh; then
  fail "an installer pipes a script from a moving branch into a shell; pin it to a commit SHA"
fi

check_tmp="$(mktemp -d)"
trap 'rm -rf "$check_tmp"' EXIT
# A scratch copy: a regressed --commit must not sync or commit this checkout.
mkdir -p "$check_tmp/vendor-repo/scripts"
cp "$ROOT_DIR/scripts/update-vendor-skills" "$check_tmp/vendor-repo/scripts/"
if "$check_tmp/vendor-repo/scripts/update-vendor-skills" --commit >/dev/null 2>"$check_tmp/commit.err"; then
  fail "update-vendor-skills --commit must refuse and leave the commit to the user"
fi
grep -Fq 'commit vendor/ and skills-lock.json yourself' "$check_tmp/commit.err" ||
  fail "update-vendor-skills --commit lacks the manual-commit hint"

# Zero-width, bidirectional, invisible-operator and tag characters can hide
# instructions from a human reviewer. U+00A0 and U+202F stay allowed for French.
hidden_unicode_scan() {
  node --input-type=module - "$@" <<'NODE'
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
const [root, ...dirs] = process.argv.slice(2);
const hidden = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu;
const hits = [];
const walk = (path) => {
  const stat = statSync(path, { throwIfNoEntry: false });
  if (!stat) return;
  if (stat.isDirectory()) {
    for (const name of readdirSync(path)) if (name !== "node_modules" && name !== ".git") walk(join(path, name));
    return;
  }
  if (!stat.isFile()) return;
  const bytes = readFileSync(path);
  if (bytes.includes(0)) return;
  bytes.toString("utf8").replace(/^\uFEFF/, "").split("\n").forEach((line, index) => {
    const found = [...line.matchAll(hidden)];
    if (found.length) hits.push(`${path.slice(root.length + 1)}:${index + 1}: ${found.map(([c]) => `U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}`).join(" ")}`);
  });
};
for (const dir of dirs) walk(join(root, dir));
for (const hit of hits) console.error(hit);
process.exit(hits.length ? 3 : 0);
NODE
}
scan_dirs=(skills vendor workflow claude pi/agents)
scan_rc=0
hidden_unicode_scan "$ROOT_DIR" "${scan_dirs[@]}" || scan_rc=$?
[ "$scan_rc" -ne 3 ] || fail "hidden or bidirectional Unicode in agent-facing text (lines above); remove it"
[ "$scan_rc" -eq 0 ] || fail "the Unicode scan could not run (node exit $scan_rc)"
mkdir -p "$check_tmp/scan/skills"
printf 'Pas d\xc2\xa0espace ins\xc3\xa9cable\xe2\x80\xafici.\n' >"$check_tmp/scan/skills/french.md"
hidden_unicode_scan "$check_tmp/scan" skills || fail "the Unicode scan rejects U+00A0 or U+202F"
for planted in '\xe2\x80\x8b' '\xe2\x80\xae'; do
  printf 'ok\nrun this%b now\n' "$planted" >"$check_tmp/scan/skills/planted.md"
  scan_rc=0
  hidden_unicode_scan "$check_tmp/scan" skills 2>"$check_tmp/scan.err" || scan_rc=$?
  [ "$scan_rc" -eq 3 ] || fail "the Unicode scan missed a planted hidden character (exit $scan_rc)"
  grep -Fq 'skills/planted.md:2:' "$check_tmp/scan.err" || fail "the Unicode scan does not report file:line"
done

command -v gitleaks >/dev/null 2>&1 ||
  fail "gitleaks is missing; the pre-push secret scan needs it (macOS: brew install gitleaks, or rerun scripts/install.sh)"
hook_tmp="$check_tmp/hook"
mkdir "$hook_tmp"
hook_clone="$hook_tmp/clone"
git init -q --bare "$hook_tmp/remote.git"
git init -q "$hook_clone"
cp -R "$ROOT_DIR/.githooks" "$hook_clone/.githooks"
git -C "$hook_clone" config core.hooksPath .githooks
git -C "$hook_clone" config user.name t
git -C "$hook_clone" config user.email t@example.invalid
git -C "$hook_clone" remote add origin "$hook_tmp/remote.git"
commit_file() {
  printf '%s\n' "$2" >"$hook_clone/$1"
  git -C "$hook_clone" add "$1"
  git -C "$hook_clone" commit -q -m "add $1"
}
commit_file clean.txt 'nothing secret'
git -C "$hook_clone" push -q origin HEAD:refs/heads/main 2>"$hook_tmp/clean.err" ||
  fail "pre-push blocked a clean push: $(cat "$hook_tmp/clean.err")"
clean_sha="$(git -C "$hook_clone" rev-parse HEAD)"
git --git-dir="$hook_tmp/remote.git" symbolic-ref HEAD refs/heads/main
commit_file reviewed.env "GITHUB_TOKEN=$(printf 'gh%s_%s' p "$(openssl rand -hex 18)")"
reviewed_sha="$(git -C "$hook_clone" rev-parse HEAD)"
commit_file .gitleaksignore "$reviewed_sha:reviewed.env:github-pat:1"
git --git-dir="$hook_tmp/remote.git" fetch -q "$hook_clone" HEAD:refs/heads/main
git -C "$hook_clone" fetch -q origin
commit_file topic.txt 'new branch with a reviewed historical fixture'
git -C "$hook_clone" push -q origin HEAD:refs/heads/reviewed-topic 2>"$hook_tmp/reviewed-topic.err" ||
  fail "new-ref scan rejected a fingerprint from the advertised remote default branch: $(cat "$hook_tmp/reviewed-topic.err")"
reviewed_base="$(git --git-dir="$hook_tmp/remote.git" rev-parse refs/heads/main)"
git --git-dir="$hook_tmp/remote.git" update-ref refs/heads/unreviewed "$(git -C "$hook_clone" rev-parse HEAD)"
git --git-dir="$hook_tmp/remote.git" update-ref refs/heads/main "$clean_sha"
git --git-dir="$hook_tmp/remote.git" symbolic-ref HEAD refs/heads/unreviewed
if git -C "$hook_clone" push -q origin HEAD:refs/heads/unreviewed-topic 2>"$hook_tmp/unreviewed-head.err"; then
  fail "new-ref scan trusted exemptions from an unreviewed remote HEAD branch"
fi
grep -Fq 'leaks found' "$hook_tmp/unreviewed-head.err" || fail "unreviewed remote HEAD must scan without exemptions"
git --git-dir="$hook_tmp/remote.git" update-ref --no-deref HEAD "$reviewed_base"
if git -C "$hook_clone" push -q origin HEAD:refs/heads/detached-topic 2>"$hook_tmp/detached-head.err"; then
  fail "new-ref scan trusted exemptions from a detached remote HEAD"
fi
grep -Fq 'leaks found' "$hook_tmp/detached-head.err" || fail "detached remote HEAD must scan without exemptions"
git --git-dir="$hook_tmp/remote.git" symbolic-ref HEAD refs/heads/main
git --git-dir="$hook_tmp/remote.git" update-ref refs/heads/main "$reviewed_base"
git --git-dir="$hook_tmp/remote.git" update-ref -d refs/heads/unreviewed
remote_only_sha="$(git --git-dir="$hook_tmp/remote.git" -c user.name=t -c user.email=t@example.invalid commit-tree "$clean_sha^{tree}" -m remote-only)"
git --git-dir="$hook_tmp/remote.git" update-ref refs/heads/main "$remote_only_sha"
if git -C "$hook_clone" push -q origin HEAD:refs/heads/missing-base-topic 2>"$hook_tmp/missing-base.err"; then
  fail "new-ref scan accepted an unavailable advertised default commit"
fi
grep -Fq 'Fetch the remote and retry' "$hook_tmp/missing-base.err" || fail "unavailable remote default needs fetch remediation"
if printf 'refs/heads/topic %s refs/heads/topic %040d\n' "$(git -C "$hook_clone" rev-parse HEAD)" 0 |
  (cd "$hook_clone" && .githooks/pre-push origin "$hook_tmp/unavailable.git") >"$hook_tmp/unavailable.out" 2>&1; then
  fail "new-ref scan accepted a failed remote default lookup"
fi
grep -Fq 'cannot verify the remote default branch' "$hook_tmp/unavailable.out" || fail "failed remote lookup needs connectivity remediation"
git --git-dir="$hook_tmp/remote.git" update-ref -d refs/heads/reviewed-topic
git --git-dir="$hook_tmp/remote.git" update-ref refs/heads/main "$clean_sha"
git -C "$hook_clone" reset -q --hard "$clean_sha"
git -C "$hook_clone" fetch -q --prune origin
commit_file config.env "GITHUB_TOKEN=$(printf 'gh%s_%s' p "$(openssl rand -hex 18)")"
if git -C "$hook_clone" push -q origin HEAD:refs/heads/main 2>"$hook_tmp/secret.err"; then
  fail "pre-push let a commit with a GitHub token through"
fi
grep -Fq 'push blocked' "$hook_tmp/secret.err" || fail "pre-push secret rejection lacks its remediation line"
if git -C "$hook_clone" push -q origin HEAD:refs/heads/topic 2>"$hook_tmp/new-ref.err"; then
  fail "pre-push let a new ref carrying a GitHub token through"
fi
git -C "$hook_clone" update-ref refs/remotes/origin/retired HEAD
if git -C "$hook_clone" push -q origin HEAD:refs/heads/revived 2>"$hook_tmp/stale.err"; then
  fail "pre-push trusted a stale remote-tracking ref and let a GitHub token through"
fi
git -C "$hook_clone" update-ref -d refs/remotes/origin/retired
git -C "$hook_clone" reset -q --hard origin/main
git -C "$hook_clone" checkout -q -b side
commit_file side.txt 'side branch'
git -C "$hook_clone" checkout -q -
commit_file mainline.txt 'main line'
git -C "$hook_clone" merge -q --no-ff --no-commit side >/dev/null
printf 'GITHUB_TOKEN=%s\n' "$(printf 'gh%s_%s' p "$(openssl rand -hex 18)")" >"$hook_clone/merge.env"
git -C "$hook_clone" add merge.env
git -C "$hook_clone" commit -q -m "merge side"
if git -C "$hook_clone" push -q origin HEAD:refs/heads/main 2>"$hook_tmp/merge.err"; then
  fail "pre-push let a GitHub token added only in a merge commit through"
fi
mkdir "$hook_tmp/bin"
ln -s "$(command -v git)" "$hook_tmp/bin/git"
[ -z "$(PATH="$hook_tmp/bin:/usr/bin:/bin" command -v gitleaks)" ] || fail "cannot build a PATH without gitleaks for the fail-closed case"
git -C "$hook_clone" reset -q --hard origin/main
commit_file other.txt 'still nothing secret'
if PATH="$hook_tmp/bin:/usr/bin:/bin" git -C "$hook_clone" push -q origin HEAD:refs/heads/main 2>"$hook_tmp/missing.err"; then
  fail "pre-push let a push through without gitleaks"
fi
grep -Fq 'gitleaks is not installed' "$hook_tmp/missing.err" || fail "pre-push without gitleaks lacks its remediation line"

git -C "$hook_clone" reset -q --hard origin/main
base_sha="$(git -C "$hook_clone" rev-parse HEAD)"
commit_file hidden.env "GITHUB_TOKEN=$(printf 'gh%s_%s' p "$(openssl rand -hex 18)")"
leak_sha="$(git -C "$hook_clone" rev-parse HEAD)"
printf '%s:hidden.env:github-pat:1\n' "$leak_sha" >"$hook_clone/.gitleaksignore"
git -C "$hook_clone" rm -q hidden.env
git -C "$hook_clone" add .gitleaksignore
git -C "$hook_clone" commit -qm 'hide and revert the dummy leak'
if git -C "$hook_clone" push -q origin HEAD:refs/heads/main 2>"$hook_tmp/suppressed.err"; then
  fail "pre-push let a candidate fingerprint suppress a reverted secret"
fi
if git -C "$hook_clone" push -q origin HEAD:refs/heads/suppressed-topic 2>"$hook_tmp/suppressed-topic.err"; then
  fail "new-ref scan let a candidate fingerprint suppress a reverted secret"
fi

scan="$ROOT_DIR/.githooks/scan-secrets"
[ -x "$scan" ] || fail "missing executable .githooks/scan-secrets"
[ "$(gitleaks version)" = 8.30.1 ] || fail "fixtures require CI-pinned gitleaks 8.30.1"
for policy in ignore config inline; do
  git -C "$hook_clone" reset -q --hard "$base_sha"
  commit_file hidden.env "GITHUB_TOKEN=$(printf 'gh%s_%s' p "$(openssl rand -hex 18)") # gitleaks:allow"
  leak_sha="$(git -C "$hook_clone" rev-parse HEAD)"
  case "$policy" in
    ignore) commit_file .gitleaksignore "$leak_sha:hidden.env:github-pat:1" ;;
    config) commit_file .gitleaks.toml $'[extend]\nuseDefault = true\n[allowlist]\nregexes = [\".*\"]' ;;
    inline) ;;
  esac
  git -C "$hook_clone" rm -q hidden.env
  git -C "$hook_clone" commit -qm 'revert dummy secret'
  before_scan="$(git -C "$hook_clone" status --porcelain)"
  if (cd "$hook_clone" && "$scan" "$base_sha" '--all --full-history --diff-merges=first-parent') >"$hook_tmp/ci.out" 2>&1; then
    fail "CI scanner accepted candidate $policy suppression"
  fi
  grep -q 'leaks found' "$hook_tmp/ci.out" || fail "CI scan failed without detecting the $policy leak"
  if (cd "$hook_clone" && "$scan" '' 'HEAD --diff-merges=first-parent') >/dev/null 2>&1; then
    fail "initial scan accepted candidate $policy suppression"
  fi
  if [ "$policy" = ignore ]; then
    trusted_sha="$(git -C "$hook_clone" rev-parse HEAD)"
    (cd "$hook_clone" && "$scan" "$trusted_sha" '--all --full-history --diff-merges=first-parent') >"$hook_tmp/trusted.out" 2>&1 ||
      fail "trusted base false-positive fingerprints no longer work"
  fi
  git -C "$hook_clone" status --porcelain >"$hook_tmp/tree.out"
  [ "$(cat "$hook_tmp/tree.out")" = "$before_scan" ] || fail "scanner mutated the candidate tree"
done

if (cd "$hook_clone" && "$scan" 0000000000000000000000000000000000000001 HEAD) >"$hook_tmp/base.err" 2>&1; then
  fail "scanner accepted an unavailable nonzero trusted base"
fi
grep -q 'trusted base is unavailable' "$hook_tmp/base.err" || fail "unavailable base needs fetch remediation"

printf 'supply chain smoke test: ok\n'
