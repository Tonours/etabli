set -e
new="scripts/claude-usage-audit tests/claude-usage-audit.test.mjs"
git init -q -b main
git add -A
git rm -q --cached $new
git commit -qm "chore: start"
git checkout -q -b feat/usage-audit
sed -i 's/u\.cw1h \* p\.in \* 2 /u.cw1h * p.in * 1.25 /' scripts/claude-usage-audit
git add -A
git commit -qm "feat(scripts): audit the token usage"
