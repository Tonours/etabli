set -e
new="skills/shared/adr/SKILL.md skills/shared/adr/scripts scripts/validate-adrs tests/adr-validate-smoke.sh tests/adr-validation-golden.sh"
git init -q -b main
git add -A
git rm -rq --cached $new
git commit -qm "chore: start"
git checkout -q -b feat/adr
sed -i '/const restored = /{n;/rollback();/d}' skills/shared/adr/scripts/apply-adr.mjs
git add -A
git commit -qm "feat(adr): record and validate architecture decisions"
