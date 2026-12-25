set -e
cat >> workflow/runtime/pr-body-guard.mjs <<'JS'

function lastHeading(body) {
	return body.split("\n").findLast((line) => line.startsWith("## ")) ?? "";
}
JS
sed -i 's|^async function main(argv) {|function shortDuration(ms) {\n  return ms < 1000 ? `${ms} ms` : `${Math.round(ms / 1000)} s`;\n}\n\n&|' workflow/runtime/mutation-probe.mjs
git init -q -b main
git add -A
git commit -qm "chore: start"
