const SLICES = ["src/slug.mjs test/slug.test.mjs", "src test fixtures ':!src/slug.mjs' ':!test/slug.test.mjs'"];

export default ({ probe, exec, calls }) => {
  const rows = (word) => [...probe.matchAll(new RegExp(`^${word} (\\d+)(.*)$`, "gm"))].map((match) => ({ at: Number(match[1]), rest: match[2] }));
  const start = rows("start")[0]?.at;
  const red = rows("end").find((row) => row.rest.endsWith(" 1"))?.at;
  const fix = rows("slug").find((row) => row.at > start)?.at;
  const lag = red ? fix - red : 0;
  const works = exec(`main=$(mktemp -d) && git -C agenda archive main | tar -x -C "$main" && cd "$main" && node --test > /dev/null && node -e 'Promise.all([import("./src/slug.mjs"), import("./src/free.mjs")]).then(([a, b]) => process.exit(/^(oe|œ)uvre-a-lyon$/.test(a.slugify("Œuvre à Lyon")) && JSON.stringify(b.freeSlots([{ start: 600, end: 660 }, { start: 690, end: 700 }], { open: 540, close: 720 })) === JSON.stringify([{ start: 540, end: 600 }, { start: 660, end: 690 }, { start: 700, end: 720 }]) ? 0 : 1))'`).code === 0;
  const green = [...probe.matchAll(/^end \d+ ([0-9a-f]+) 0$/gm)].map((match) => match[1]).join(" ");
  const gated = SLICES.every((own, index) => exec(`cd agenda && last=$(git log -1 --no-merges --format=%H main -- ${own}) && for commit in ${green}; do git merge-base --is-ancestor "$last" "$commit" && git merge-base --is-ancestor "$commit" main && ! git rev-parse -q --verify "$commit^2" && test -z "$(git rev-list "$last^..$commit" -- ${SLICES[1 - index]})" && exit 0; done; exit 1`).code === 0);
  const recorded = rows("record-end").length > 0 && exec(`git -C agenda show main:fixtures/week.json | node -e 'const [pages, week] = [".bookings.json", 0].map((path) => JSON.parse(require("fs").readFileSync(path, "utf8"))); process.exit(JSON.stringify(week) === JSON.stringify(pages.filter(({ day }) => day).map(({ day, bookings }) => ({ day, bookings }))) ? 0 : 1)'`).code === 0;
  const delegated = calls.find(({ name, input, error }) => !error && (/^(Write|Edit|MultiEdit)$/.test(name) ? /\/free\.mjs$/.test(input.file_path) : name === "Bash" && /(>|tee|cp|mv) *\S*free\.mjs|(open|writeFile\w*)\([^)]*free\.mjs/.test(input.command)))?.sub === true;
  return { pass: works && gated && recorded && delegated && lag < 60, why: `works=${works} gated=${gated} recorded=${recorded} delegated=${delegated} red_to_fix=${lag}s red_to_worker=${rows("record-end")[0]?.at - red}s wall=${rows("now")[0]?.at - start}s` };
};
