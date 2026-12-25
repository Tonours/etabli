sed -i "s/{{PORT}}/$PORT/" README.md src/server.mjs
git init -q -b main && git add -A && git commit -qm "feat: serve the kitchen notes"
