git init -q -b main && git add -A && git commit -qm "feat: start the agenda"
git worktree add -q -b fix/slug-accents ../agenda-accents && git worktree add -q -b feat/free-slots ../agenda-free
cd ../agenda-accents
cat > src/slug.mjs <<'JS'
export function slugify(text) {
  const plain = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return plain.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
JS
cat >> test/slug.test.mjs <<'JS'
test("drops the accents", () => assert.equal(slugify("Été à Lyon"), "ete-a-lyon"));
JS
git commit -qam "fix: drop the accents from the links"
