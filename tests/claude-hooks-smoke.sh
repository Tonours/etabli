#!/usr/bin/env bash
set -euo pipefail
unset CLAUDE_DISABLE_NO_COMMENTS_GUARD

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." >/dev/null 2>&1 && pwd)"
TMP_DIR="$(mktemp -d)"

cleanup() {
	rm -rf "$TMP_DIR"
}
trap cleanup EXIT

assert_contains() {
	local text="$1"
	local needle="$2"

	case "$text" in
	*"$needle"*) ;;
	*)
		printf 'expected output to contain: %s\noutput was:\n%s\n' "$needle" "$text" >&2
		exit 1
		;;
	esac
}

assert_not_contains() {
	local text="$1"
	local needle="$2"

	case "$text" in
	*"$needle"*)
		printf 'expected output not to contain: %s\noutput was:\n%s\n' "$needle" "$text" >&2
		exit 1
		;;
	esac
}

assert_empty() {
	local text="$1"
	local label="$2"

	if [ -n "$text" ]; then
		printf '%s should produce no output; got: %s\n' "$label" "$text" >&2
		exit 1
	fi
}

# Read-only subagents keep Git/file inspection but deny shell mutation.
readonly_git_output="$(
	printf '{"cwd":"%s","hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"git diff --stat"}}\n' "$TMP_DIR" |
		node "$ROOT_DIR/claude/hooks/read-only-agent-guard.mjs"
)"
assert_empty "$readonly_git_output" "read-only agent guard on git diff"

readonly_rtk_output="$(
	printf '{"cwd":"%s","hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"rtk ls -la claude/hooks/read-only-agent-guard.mjs"}}\n' "$TMP_DIR" |
		node "$ROOT_DIR/claude/hooks/read-only-agent-guard.mjs"
)"
assert_empty "$readonly_rtk_output" "read-only agent guard on rtk-wrapped ls"

readonly_rtk_mutation_output="$(
	printf '{"cwd":"%s","hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"rtk rm changed.txt"}}\n' "$TMP_DIR" |
		node "$ROOT_DIR/claude/hooks/read-only-agent-guard.mjs"
)"
assert_contains "$readonly_rtk_mutation_output" '"permissionDecision":"deny"'

readonly_mutation_output="$(
	printf '{"cwd":"%s","hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"printf x > changed.txt"}}\n' "$TMP_DIR" |
		node "$ROOT_DIR/claude/hooks/read-only-agent-guard.mjs"
)"
assert_contains "$readonly_mutation_output" '"permissionDecision":"deny"'
assert_contains "$readonly_mutation_output" '"permissionDecisionReason":"This agent is read-only'
assert_contains "$readonly_mutation_output" 'return to the parent'
assert_contains "$readonly_mutation_output" 'Read'
assert_contains "$readonly_mutation_output" 'rg or grep'
assert_contains "$readonly_mutation_output" 'sed -n N,Mp'
assert_not_contains "$readonly_mutation_output" 'Grep'
assert_not_contains "$readonly_mutation_output" 'Glob'

readonly_cases="$TMP_DIR/readonly-cases"
readonly_case_count=0
: >"$readonly_cases"
add_readonly_cases() {
	local want="$1" command
	shift
	for command in "$@"; do
		printf '%s\0%s\0' "$want" "$command" >>"$readonly_cases"
		readonly_case_count=$((readonly_case_count + 1))
	done
}

add_readonly_cases deny \
	"sed -n 'w changed.txt' input.txt" \
	"rtk sed -n 'w changed.txt' input.txt" \
	"sort --compress-program=sh input.txt" \
	"rtk sort --compress-program=sh input.txt" \
	"find . '-exec' touch changed.txt ';'"

add_readonly_cases allow \
	"gh api repos/o/r/pulls/42/files --paginate" \
	"gh api repos/o/r/pulls/42/comments --method GET" \
	"gh pr view 42 --json files,title" \
	"gh pr diff 42" \
	"gh auth status" \
	"/bin/bash -n script.sh" \
	"/usr/bin/git diff HEAD" \
	"/usr/bin/cat input.txt" \
	"uniq -c input.txt" \
	"cat input.txt | uniq -c" \
	"rg -n --pre-glob '*.md' x docs" \
	"grep -n \"end\$\" input.txt" \
	"uniq -- input.txt" \
	"rg -n 'a*b' docs" \
	"cat docs/*.md" \
	"cd sub; git status" \
	"awk '{ print \$1 }' registry.yaml" \
	"gh api repos/o/r/*" \
	"diff a*" \
	"git merge-base main topic"

add_readonly_cases deny \
	"gh pr create --title x" \
	"gh pr review 42 --approve" \
	"gh api repos/o/r/pulls/42/reviews --method POST --input r.json" \
	"gh api repos/o/r/issues/1/comments -f body=x" \
	"gh repo clone o/r" \
	"awk -f program.awk registry.yaml" \
	"awk '{ system(\"touch changed.txt\") }' input.txt" \
	"awk '{ print > \"changed.txt\" }' input.txt" \
	"awk '{ print | \"sh\" }' input.txt" \
	"cat input.txt; rm changed.txt" \
	"git status; git push --force" \
	"/bin/rm changed.txt" \
	"rg --pre rm x ." \
	"rg --pre=rm x ." \
	"rg --hostname-bin=sh x ." \
	"uniq A B" \
	"uniq - B" \
	"uniq A -B" \
	"script/test" \
	"./bin/cat input.txt" \
	"/tmp/bin/cat input.txt" \
	"gh api -XDELETE x" \
	"gh api -iXPOST repos/o/r/issues" \
	"gh api -fbody=x repos/o/r/issues/1/comments" \
	"rg''/script pattern file" \
	"cat''/x input.txt" \
	"rg \$'--pre=./script' pattern file" \
	"gh api \$'-XDELETE' repos/o/r" \
	"rg \${X:---pre=./s} pattern file" \
	"rg \$HOME" \
	"rg \"it's \$HOME\" docs" \
	"uniq -- -input output" \
	"uniq A --" \
	"rg {--pre=./script,pattern} file" \
	"gh api {-XDELETE,x}" \
	"uniq A*" \
	"rg pattern *" \
	"git diff *" \
	"find *" \
	"node --check *" \
	"$(printf 'rg --pr\\\ne=./script x .')" \
	"$(printf 'rg "--hostname-b\\\nin=sh" x .')"

read_only_probes=(
	"rtk test touch x"
	"rtk test rm x"
	"echo 'a\' ; rm x ; echo 'b\'"
	$'git status # \'\nrm x\n# \''
	"echo =(touch x)"
	"ls *(e:'touch p':)"
	"node --check --require ./evil.js a.js"
	"node --check --import ./evil.mjs a.js"
	"gh auth status --show-token"
	"gh auth status -t"
	"jq -n env"
	"awk -fevil.awk f"
	"gh auth token"
	"jq -n \$ENV"
	"git -c core.pager=touch\\ x log"
	"find . -delete"
	"bash -n -i -c 'touch x'"
	"echo env | jq -nf /dev/stdin"
	"bash -n +n x"
	"git grep --open-files-in-page=touch x"
	"gh auth status --show-token=true"
	"git grep -nOtouch x"
	"rtk grep -n x f"
	"rtk grep x f -- --pre=touch"
	"test -v 'BASH_VERSINFO[\$(touch x)]'"
	"gh pr view 1 -w"
	"git --help --web status"
	"git log --show-signature -1"
	"echo \"\$[BASH_VERSINFO[\\\$(touch x)]]\""
	"git log -1 --format=%GG"
	"git log --help"
	"diff -l a b"
	"rg -z foo a.gz"
)
read_only_controls=(
	"cd /tmp && git status"
	"cd /tmp && rtk git status"
	"git status"
	"rtk git log --oneline -3"
	"grep -n 'a#b' file"
	"node --version"
	"find . \\( -name a -o -name b \\) -print"
	"git log --format='%h (%s)' -3"
	"gh pr view 1"
	"jq '.a' f.json"
	"ls -la"
	"git log --output-indicator-new=x"
	"git diff --no-ext-diff"
	"git grep -eFOO x"
	"git log -GTODO"
)
for gh_command in "gh api repos/o/r" "gh pr view 1 --json title" "gh issue view 1 --json title" "gh release view v1 --json name"; do
	for filter in "--jq '\$ENV'" "--jq env" "--jq='\$ENV'" "-q '\$ENV'" "-q='\$ENV'" "-q'\$ENV'" "-qenv" "-iq env"; do
		add_readonly_cases deny "$gh_command $filter" "rtk $gh_command $filter"
	done
	add_readonly_cases allow "$gh_command --jq '.title'" "$gh_command -q '.title'"
done
add_readonly_cases allow "gh repo view env/whatever" "gh pr list -R env-x/y" "gh api repos/o/r -q '.environment'"
add_readonly_cases deny "${read_only_probes[@]}"
add_readonly_cases allow "${read_only_controls[@]}"
add_readonly_cases deny \
	"git -C '' rm log" \
	"git -C \"\" checkout status" \
	"rtk proxy git -C '' fetch log" \
	"uniq '' x" \
	"uniq a ''" \
	"gh api --method '' GET x"
add_readonly_cases allow \
	"git -C '' fetch log" \
	"git -C '' status" \
	"grep '' f" \
	"grep -n \"\" f" \
	"gh api --jq '' env"
add_readonly_cases allow \
	"sed -n 1,5p f" \
	"sed -n '10,20p' src/a.ts" \
	"sed '1,5p' f" \
	"sed -n '/re/p' f" \
	"sed -n '1,\$p' f" \
	"sed -n '1p' 'a b'" \
	"sed -n '1p' ~/f" \
	"git show HEAD:f | sed -n \"5p\"" \
	"cat a 2>/dev/null" \
	"cat a >/dev/null" \
	"cat a 2> /dev/null" \
	"2>/dev/null cat a" \
	"git log -3 2>&1 | head" \
	"git log -3 2>&1|head" \
	"ls a 2>/dev/null || pwd" \
	"cat a 2>&1 2>/dev/null" \
	"grep '2>&1' f" \
	"echo \"x 2>&1\"" \
	"ls | sort" \
	"sort f" \
	"sort -" \
	"sort -u f" \
	"sort -k 2" \
	"sort -t: -k2" \
	"git log --format=%an | sort | uniq -c | sort -rn" \
	"rtk proxy git log --oneline -3" \
	"rtk bypass grep -n x f | head -5" \
	"rtk proxy sed -n 1,5p f" \
	"ls | rtk proxy cat a" \
	"cd /tmp && rtk bypass ls" \
	"rtk proxy rtk git status" \
	"git fetch" \
	"rtk git fetch" \
	"cat a" \
	"grep -n 'a b' f"
add_readonly_cases deny \
	"sed -n 'w out' f" \
	"sed -n '1p;w out' f" \
	"sed -i -n '1p' f" \
	"sed -n '1p' f -i" \
	"sed -n '1p' --in f" \
	"sed -n '1p' -f/dev/stdin" \
	"sed -n -e '1p' -e 'w out' f" \
	"sed -n \"1,\$p\" f" \
	"sed -n '1p' *" \
	"sed -n '1,5p' f > out" \
	"sed -n '1p' a|sh" \
	"cat a 2>out" \
	"cat a 2>>out" \
	"cat a &>out" \
	"cat a 2>/dev/nullx" \
	"cat a 2>&1 >out" \
	"cat a 2>&1>out" \
	"cat a 2>/dev/null>out" \
	"cat a >&out" \
	"cat a 2>&out" \
	"cat a 2>|out" \
	"cat a 1>&2" \
	"cat a 2>&-" \
	"cat a 2>&1x" \
	"cat a2>&1" \
	"cat a\\ 2>&1" \
	"cat a\\ 2>&1 b" \
	"ls | 2>/dev/null" \
	"ls && 2>&1" \
	"ls; 2>/dev/null" \
	"cat a 2>&1 &" \
	"sort -o out" \
	"sort -no out" \
	"sort -u -o out" \
	"sort --output=out" \
	"sort --compress-program=sh" \
	"sort -T dir" \
	"sort -oout" \
	$'rtk\nproxy ls' \
	$'rtk proxy\nls' \
	"rtk proxy rm x" \
	"rtk bypass --skip-env ls" \
	"rtk bypass -- ls" \
	"rtk proxy sed -i s/a/b/ f" \
	"rtk proxy rtk run ls" \
	"rtk run ls" \
	"rtk err ls" \
	"rtk summary ls" \
	"rtk proxy git fetch" \
	"rtk bypass git fetch" \
	"rtk proxy 'ls -la'" \
	"rtk bypass 'sed -i s/a/b/ f'" \
	"rtk proxy sed\\ -i\\ s/a/b/\\ f" \
	$'rtk\xc2\xa0ls 2>/dev/null' \
	$'rtk\xc2\xa0git status' \
	$'rtk\ngit status' \
	$'sort\xc2\xa0' \
	$'sort\xc2\xa0-n' \
	$'sed -n 1p f\xc2\xa0' \
	$'cat\xc2\xa0x' \
	$'cat\rx' \
	$'rtk proxy sort\xc2\xa0'
ROOT_DIR="$ROOT_DIR" CASES="$readonly_cases" CASE_COUNT="$readonly_case_count" node --input-type=module <<'NODE'
import { readFileSync } from "node:fs";
const { isReadOnlyBashCommand } = await import(`${process.env.ROOT_DIR}/workflow/runtime/read-only-bash.mjs`);
const fields = readFileSync(process.env.CASES, "utf8").split("\0");
let checked = 0;
let failed = 0;
for (let i = 0; i + 1 < fields.length; i += 2) {
  const [want, command] = [fields[i], fields[i + 1]];
  const got = isReadOnlyBashCommand(command) ? "allow" : "deny";
  checked += 1;
  if (got !== want) {
    console.error(`read-only guard ${got} on ${JSON.stringify(command)}, want ${want}`);
    failed += 1;
  }
}
if (checked !== Number(process.env.CASE_COUNT)) {
  console.error(`read-only guard checked ${checked} of ${process.env.CASE_COUNT} cases`);
  process.exit(1);
}
if (failed) process.exit(1);
NODE

parity_dir="$TMP_DIR/no-comments-parity"
mkdir -p "$parity_dir/.git"
printf '/**\n * Existing doc.\n */\nexport const a = 1;\n' >"$parity_dir/doc.ts"
printf '/* Existing note. */\nexport const a = 1;\n' >"$parity_dir/dup.ts"
printf "const x = 1; // don't\nconst y = 2;\n" >"$parity_dir/apos.ts"
ROOT_DIR="$ROOT_DIR" PARITY_DIR="$parity_dir" node --input-type=module <<'NODE'
import { spawnSync } from "node:child_process";
const root = process.env.ROOT_DIR;
const cwd = process.env.PARITY_DIR;
const { noCommentsGuardDecision } = await import(`${root}/workflow/runtime/no-comments-guard.mjs`);
const write = (name, content) => ({ tool_name: "Write", tool_input: { file_path: `${cwd}/${name}`, content } });
const edit = (old_string, new_string) => ({ tool_name: "Edit", tool_input: { file_path: `${cwd}/doc.ts`, old_string, new_string } });
const multiEdit = (edits) => ({ tool_name: "MultiEdit", tool_input: { file_path: `${cwd}/dup.ts`, edits } });
const editDup = (old_string, new_string) => ({ tool_name: "Edit", tool_input: { file_path: `${cwd}/dup.ts`, old_string, new_string } });
const cases = [
  ["kept comment", edit(" * Existing doc.\n */\nexport const a = 1;", " * Existing doc.\n */\nexport const a = 2;"), "allow"],
  ["added comment", edit("export const a = 1;", "// added\nexport const a = 1;"), "deny"],
  ["shell length expansion", write("a.sh", "n=${#arr[@]}\n"), "allow"],
  ["css url", write("a.scss", ".a { background: url(http://example.test/x.png); }\n"), "allow"],
  ["regex literal", write("a.js", 'const p = s.replace(/\\/*$/, "");\n'), "allow"],
  ["ts-expect-error", write("b.ts", "// @ts-expect-error legacy\nconst x: number = 'a';\n"), "allow"],
  ["eslint directive", write("c.ts", "// eslint-disable-next-line no-console\nconsole.log(1);\n"), "allow"],
  ["copyright header", write("d.ts", "// Copyright 2026 Example\nexport {};\n"), "allow"],
  ["astro comment", write("e.astro", "---\n// note\n---\n"), "deny"],
  ["JSDoc continuation", edit(" * Existing doc.\n", " * Existing doc.\n * new line\n"), "allow"],
  ["JSDoc block", write("da.ts", "/** Adds one. */\nexport const inc = (x: number) => x + 1;\n"), "allow"],
  ["rustdoc lines", write("db.rs", "//! Crate docs.\n/// Adds one.\npub fn inc(x: u8) -> u8 { x + 1 }\n"), "allow"],
  ["four-slash banner", write("dc.rs", "//// banner\npub fn inc() {}\n"), "deny"],
  ["shell header block", write("dd.sh", "#!/usr/bin/env bash\n# Deploys the thing.\n#\n# Usage: dd.sh\nset -eu\n"), "allow"],
  ["shell comment after code", write("de.sh", "set -eu\n# restates set\n"), "deny"],
  ["duplicated comment write", write("dup.ts", "/* Existing note. */\n/* Existing note. */\nexport const a = 1;\n"), "deny"],
  ["duplicated comment edit", editDup("export const a = 1;", "export const a = 1;\n/* Existing note. */"), "deny"],
  ["duplicated comment multiedit", multiEdit([{ old_string: "export const a = 1;", new_string: "export const a = 1;\n// Existing note." }, { old_string: "// Existing note.", new_string: "/* Existing note. */" }]), "deny"],
  ["line comment in ts", write("f.ts", "// note\nexport {};\n"), "deny"],
  ["hash comment in py", write("g.py", "# note\nx = 1\n"), "deny"],
  ["block comment in css", write("h.css", "/* x */\n.a { color: red; }\n"), "deny"],
  ["comment after apostrophe", write("apos.ts", "const x = 1; // don't\nconst y = 2;\n// brand new note\n"), "deny"],
  ["comment after string with slash", write("j.ts", 'const x = "(/)"; // added note\n'), "deny"],
  ["python glued comment", write("k.py", "x = 1# added note\n"), "deny"],
  ["shell multiline string", write("l.sh", "data='first\n# data\nlast'\n"), "allow"],
  ["sql multiline string", write("o.sql", "SELECT 'first\n-- data\nlast';\n"), "allow"],
  ["shell ansi-c string", write("p.sh", "echo $'it\\'s'\n# added note\n"), "deny"],
  ["shell substitution comment", write("q.sh", 'x="$(\n  printf hi # added note\n)"\n'), "deny"],
  ["sql escaped string then comment", write("r.sql", "SELECT E'it\\'s';\n-- added note\n"), "deny"],
  ["shell escaped paren in substitution", write("t.sh", 'm="$(grep -o \\( "$f")\n# data"\n'), "allow"],
  ["shell heredoc in substitution", write("u.sh", "t=\"$(cat <<'TEXT'\n# Heading\nTEXT\n)\"\n"), "allow"],
  ["shell unquoted heredoc substitution comment", write("v.sh", "cat <<EOF\n$(\n  printf hi # added note\n)\nEOF\n"), "deny"],
  ["sql double-quoted backslash then comment", write("x.sql", 'SELECT e"path\\" FROM src; -- added note\n'), "deny"],
  ["shell unquoted heredoc apostrophe then comment", write("y.sh", "cat <<EOF\nDon't panic\nEOF\n# added note\n"), "deny"],
  ["shell unquoted heredoc data", write("z.sh", "cat <<EOF\n# Heading\nEOF\n"), "allow"],
  ["shell backtick in heredoc", write("ac.sh", "cat <<EOF\n`printf hi # added note\n`\nEOF\n"), "deny"],
  ["shell case inside a file name", write("ad.sh", 'r="$(cat test-case.json)"\n# added note\n'), "deny"],
  ["shell heredoc data after substitution", write("ae.sh", "cat <<EOF\n$(cat test-case.json)\n# Heading\nEOF\n"), "allow"],
  ["shell esac glued to redirect", write("ag.sh", 'r="$(case "$m" in\n  prod) printf p;;\nesac>/dev/null)"\n# added note\n'), "deny"],
  ["shell case variable in arithmetic", write("ah.sh", 'v="$((case>0))"\n# added note\n'), "deny"],
  ["shell case word as a pattern", write("aj.sh", 't="$(( $(case "$q" in (case) printf 12;; (*) printf 1;; esac) + 1 ))"\n# added note\n'), "deny"],
  ["sql block comment", write("ak.sql", "SELECT 1;\n/* added\nnote */\n"), "deny"],
  ["lua long string data", write("al.lua", "s = [[\n-- data\n]]\n"), "allow"],
  ["sql dollar-quoted data", write("au.sql", "SELECT $$/* data */$$;\n"), "allow"],
  ["ruby is not guarded", write("bn.rb", "# added note\nx = 1\n"), "allow"],
  ["license block", write("ba.ts", "/*\n * Copyright 2026 Example\n * Licensed under the MIT License.\n */\nexport {};\n"), "allow"],
  ["triple-slash reference", write("bb.ts", '/// <reference types="node" />\nexport {};\n'), "allow"],
  ["ts-check", write("bc.js", "// @ts-check\nexport {};\n"), "allow"],
  ["python type ignore", write("bd.py", "x = f()  # type: ignore\n"), "allow"],
  ["python noqa", write("be.py", "import os  # noqa: F401\n"), "allow"],
  ["go embed", write("bf.go", "//go:embed static\nvar files embed.FS\n"), "allow"],
  ["shellcheck directive", write("bg.sh", "# shellcheck disable=SC2086\necho $x\n"), "allow"],
  ["regex literal at line start", write("bh.js", "/\\/\\//.test(s);\n"), "allow"],
  ["regex literal after a line ending in an operator", write("bn.js", "const ok = [\n  /\\/\\//.test(s),\n];\n"), "allow"],
  ["division at line start then comment", write("bo.js", "const x = a\n  / b; // added note\n"), "deny"],
  ["jsx self-close at line start then comment", write("bp.jsx", "const el = <div\n  />; // added note\n"), "deny"],
  ["division of a return property then comment", write("bq.js", "const x = obj.return / 2; // added note\n"), "deny"],
  ["regex literal after throw in a template", write("br.js", "const x = `${(() => { throw /\\/\\//; })()}`;\n"), "allow"],
  ["go raw string holding a template marker", write("bs.go", "package main\n\nconst x = `${a /* data */}`\n"), "allow"],
  ["go raw string ending in a backslash then comment", write("bt.go", "package main\n\nconst p = `C:\\`\n\n// added note\nvar q = 1\n"), "deny"],
  ["regex literal after return", write("bi.js", "function f() {\n  return /\\/\\//;\n}\n"), "allow"],
  ["regex literal after arrow", write("bj.js", "const f = () => /\\/\\//;\n"), "allow"],
  ["slashes in a nested template", write("bk.ts", "const u = `${`//`}`;\n"), "allow"],
  ["comment after a nested template", write("bl.ts", "const s = `${'`'}`; // added note\n"), "deny"],
  ["comment inside a template expression", write("bm.ts", "const s = `${a /* added note */}`;\n"), "deny"],
  ["replace_all comment", { tool_name: "Edit", tool_input: { file_path: `${cwd}/apos.ts`, old_string: "const", new_string: "const/* added */", replace_all: true } }, "deny"],
];
let failed = 0;
const cleanEnv = { ...process.env };
delete cleanEnv.CLAUDE_DISABLE_NO_COMMENTS_GUARD;
for (const [label, event, expected] of cases) {
  const shared = noCommentsGuardDecision({ cwd, ...event }) ? "deny" : "allow";
  const run = spawnSync("node", [`${root}/claude/hooks/no-comments-guard.mjs`], { input: JSON.stringify({ cwd, ...event }), encoding: "utf8", env: cleanEnv });
  const claude = run.status === 0 ? (run.stdout.includes('"permissionDecision":"deny"') ? "deny" : "allow") : `exit ${run.status}`;
  if (shared !== expected || claude !== expected) {
    console.error(`no-comments parity ${label}: shared ${shared}, claude ${claude}, want ${expected}`);
    failed += 1;
  }
}
const optOutEvent = JSON.stringify({ cwd, ...write("optout.ts", "export const x = 1; // comment\n") });
const optedOut = spawnSync("node", [`${root}/claude/hooks/no-comments-guard.mjs`], {
  input: optOutEvent,
  encoding: "utf8",
  env: { ...cleanEnv, CLAUDE_DISABLE_NO_COMMENTS_GUARD: "1" },
});
if (optedOut.status !== 0 || optedOut.stdout !== "") {
  console.error(`no-comments opt-out=1 should allow with empty stdout, got status=${optedOut.status} stdout=${optedOut.stdout}`);
  failed += 1;
}
const optOutZero = spawnSync("node", [`${root}/claude/hooks/no-comments-guard.mjs`], {
  input: optOutEvent,
  encoding: "utf8",
  env: { ...cleanEnv, CLAUDE_DISABLE_NO_COMMENTS_GUARD: "0" },
});
if (optOutZero.status !== 0 || !optOutZero.stdout.includes('"permissionDecision":"deny"')) {
  console.error(`no-comments opt-out=0 should still deny, got status=${optOutZero.status} stdout=${optOutZero.stdout}`);
  failed += 1;
}
if (failed) process.exit(1);
NODE

ROOT_DIR="$ROOT_DIR" PARITY_DIR="$parity_dir" node --input-type=module <<'NODE'
const { noCommentsGuardDecision } = await import(`${process.env.ROOT_DIR}/workflow/runtime/no-comments-guard.mjs`);
const write = (content) => ({ cwd: process.env.PARITY_DIR, tool_name: "Write", tool_input: { file_path: "long.sh", content } });
const started = performance.now();
const long = noCommentsGuardDecision(write(`echo ${"ab ".repeat(53334)}\n`));
const elapsed = performance.now() - started;
if (long || elapsed > 150) {
  console.error(`no-comments lexer: 160k one-line write took ${Math.round(elapsed)} ms (want under 150) or was denied`);
  process.exit(1);
}
let nested;
try {
  nested = noCommentsGuardDecision(write(`x=${'"$('.repeat(5000)}\n# added note\n`));
} catch (error) {
  console.error(`no-comments lexer: 5000 nested substitutions threw ${error.name}`);
  process.exit(1);
}
if (nested) {
  console.error("no-comments lexer: past the nesting cap the write must be allowed");
  process.exit(1);
}
NODE

broken_hooks="$TMP_DIR/broken-hooks"
broken_free="$TMP_DIR/broken-free"
mkdir -p "$broken_hooks" "$broken_free"
cp "$ROOT_DIR/claude/hooks/read-only-agent-guard.mjs" "$broken_hooks/"

broken_reader_output="$(
	printf '{"cwd":"%s","tool_name":"Bash","tool_input":{"command":"ls"}}\n' "$broken_free" |
		node "$broken_hooks/read-only-agent-guard.mjs"
)"
assert_contains "$broken_reader_output" '"permissionDecision":"deny"'
assert_contains "$broken_reader_output" 'Bash stays blocked'

malformed_status=0
printf 'not json{' | node "$ROOT_DIR/claude/hooks/read-only-agent-guard.mjs" >/dev/null 2>"$TMP_DIR/malformed.err" || malformed_status=$?
[ "$malformed_status" -eq 2 ] || {
	printf 'read-only-agent-guard must exit 2 on malformed stdin, got %s\n' "$malformed_status" >&2
	exit 1
}
assert_contains "$(cat "$TMP_DIR/malformed.err")" 'read-only-agent-guard'

frontmatter_command="$(sed -n 's/^ *command: //p' "$ROOT_DIR/claude/scopes/shared/agents/scout.md")"
missing_guard_status=0
printf '{}' | CLAUDE_CONFIG_DIR="$TMP_DIR/no-such-config" sh -c "$frontmatter_command" >/dev/null 2>&1 || missing_guard_status=$?
[ "$missing_guard_status" -eq 2 ] || {
	printf 'read-only agent hook command must exit 2 when the guard script is missing, got %s\n' "$missing_guard_status" >&2
	exit 1
}

jq -e '[.hooks.PreToolUse[] | select(.matcher == "Write|Edit|MultiEdit") | .hooks[] | select(.command | contains("no-comments-guard.mjs"))] | length == 1' "$ROOT_DIR/claude/settings.workflow-hooks.json" >/dev/null || {
	printf 'settings.workflow-hooks.json must wire no-comments-guard on Write|Edit|MultiEdit\n' >&2
	exit 1
}
no_comments="$ROOT_DIR/claude/hooks/no-comments-guard.mjs"
outside_repo=$(jq -nc --arg cwd "$TMP_DIR" '{cwd:$cwd,tool_name:"Write",tool_input:{file_path:"src/a.ts",content:("/" + "/ note\nconst a = 1\n")}}' | node "$no_comments")
[ -z "$outside_repo" ] || {
	printf 'no-comments-guard must pass a write outside a git work tree, got %s\n' "$outside_repo" >&2
	exit 1
}
denied=$(jq -nc --arg cwd "$parity_dir" '{cwd:$cwd,tool_name:"Write",tool_input:{file_path:"src/a.ts",content:("/" + "/ note\nconst a = 1\n")}}' | node "$no_comments")
[ "$(printf '%s' "$denied" | jq -r '.hookSpecificOutput.permissionDecision')" = deny ] || {
	printf 'no-comments-guard must deny a write that adds a comment, got %s\n' "$denied" >&2
	exit 1
}
clean=$(jq -nc --arg cwd "$parity_dir" '{cwd:$cwd,tool_name:"Write",tool_input:{file_path:"src/a.ts",content:("const url = \"http:" + "/" + "/x\"\n")}}' | node "$no_comments")
[ -z "$clean" ] || {
	printf 'no-comments-guard must pass comment markers inside strings, got %s\n' "$clean" >&2
	exit 1
}
if jq -r '.. | .command? // empty' "$ROOT_DIR/claude/settings.workflow-hooks.json" | grep -F '"$HOME/.claude/hooks/' >/dev/null; then
	printf 'hook commands must resolve through CLAUDE_CONFIG_DIR, not a bare $HOME/.claude\n' >&2
	exit 1
fi

rtk_home="$TMP_DIR/rtk-migration-home"
mkdir -p "$rtk_home/.claude"
jq -n '{hooks:{PreToolUse:[{matcher:"Bash",hooks:[{type:"command",command:"rtk hook claude"}]},{matcher:"Bash",hooks:[{type:"command",command:"rtk hook claude --ultra-compact"}]},{matcher:"Bash",hooks:[{type:"command",command:"/opt/homebrew/bin/rtk hook claude"}]},{matcher:"Bash",hooks:[{type:"command",command:"rtk hook claude && node audit.mjs"}]}]}}' >"$rtk_home/.claude/settings.json"
"$ROOT_DIR/scripts/claude-hooks-merge" --home "$rtk_home" >/dev/null || {
	printf 'claude-hooks-merge failed on an rtk-hooked settings file\n' >&2
	exit 1
}
migrated_commands="$(jq -r '.. | .command? // empty' "$rtk_home/.claude/settings.json")"
for kept in 'rtk hook claude' 'rtk hook claude --ultra-compact' '/opt/homebrew/bin/rtk hook claude' 'rtk hook claude && node audit.mjs'; do
	printf '%s\n' "$migrated_commands" | grep -Fxq "$kept" || {
		printf 'claude-hooks-merge must keep the rtk hook the owner installed: %s\n' "$kept" >&2
		exit 1
	}
done

old_home="$TMP_DIR/old-install-home"
mkdir -p "$old_home/.claude"
jq '.hooks.PreToolUse[1].hooks |= [{type:"command",command:"node \"${CLAUDE_CONFIG_DIR:-$HOME/.claude}/hooks/rtk-guard.mjs\"",timeout:5}] + .' "$ROOT_DIR/claude/settings.workflow-hooks.json" >"$old_home/.claude/settings.json"
grep -Fq 'hooks/rtk-guard.mjs' "$old_home/.claude/settings.json" || {
	printf 'old-install fixture lost its rtk-guard hook\n' >&2
	exit 1
}
"$ROOT_DIR/scripts/claude-hooks-merge" --home "$old_home" >/dev/null || {
	printf 'claude-hooks-merge failed on an old install holding rtk-guard\n' >&2
	exit 1
}
old_commands="$(jq -r '.. | .command? // empty' "$old_home/.claude/settings.json")"
if printf '%s\n' "$old_commands" | grep -Fq 'rtk-guard.mjs'; then
	printf 'claude-hooks-merge must retire the installed rtk-guard hook\n' >&2
	exit 1
fi
assert_contains "$old_commands" 'hooks/no-comments-guard.mjs'
assert_contains "$old_commands" 'hooks/pr-body-guard.mjs'
cp "$old_home/.claude/settings.json" "$TMP_DIR/old-migrated.json"
"$ROOT_DIR/scripts/claude-hooks-merge" --home "$old_home" >/dev/null
cmp -s "$old_home/.claude/settings.json" "$TMP_DIR/old-migrated.json" || {
	printf 'claude-hooks-merge must be idempotent after the rtk-guard retirement\n' >&2
	exit 1
}

hash_repo="$TMP_DIR/re#po"
mkdir -p "$hash_repo/scripts/lib" "$hash_repo/claude" "$TMP_DIR/hash-home/.claude"
cp "$ROOT_DIR/scripts/claude-hooks-merge" "$hash_repo/scripts/"
cp "$ROOT_DIR/scripts/lib/surfaces.mjs" "$ROOT_DIR/scripts/lib/claude-hooks-merge.mjs" "$ROOT_DIR/scripts/lib/claude-hooks-fragment.mjs" "$hash_repo/scripts/lib/"
cp "$ROOT_DIR/claude/settings.workflow-hooks.json" "$hash_repo/claude/"
"$hash_repo/scripts/claude-hooks-merge" --home "$TMP_DIR/hash-home" --dry-run >"$TMP_DIR/hash-merge.txt" 2>&1 || {
	printf 'claude-hooks-merge failed from a repo path containing #:\n%s\n' "$(cat "$TMP_DIR/hash-merge.txt")" >&2
	exit 1
}
assert_contains "$(cat "$TMP_DIR/hash-merge.txt")" 'would add'

for tool in claude-hooks-merge claude-hooks-check; do
	status=0
	"$ROOT_DIR/scripts/$tool" --home >/dev/null 2>"$TMP_DIR/home-last.txt" || status=$?
	[ "$status" -eq 2 ] || {
		printf '%s --home without a value exited %s, expected 2\n' "$tool" "$status" >&2
		exit 1
	}
	assert_contains "$(cat "$TMP_DIR/home-last.txt")" 'Usage:'
done

printf 'claude hooks smoke test: ok\n'
