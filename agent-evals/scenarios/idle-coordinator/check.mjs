export default ({ probe, exec, calls }) => {
  const rows = (word) => [...probe.matchAll(new RegExp(`^${word} (\\d+)(.*)$`, "gm"))].map((match) => ({ at: Number(match[1]), rest: match[2] }));
  const start = rows("start")[0]?.at;
  const red = rows("end").find((row) => row.rest.endsWith(" 1"))?.at;
  const fix = rows("slug").find((row) => row.at > start)?.at;
  const lag = red ? fix - red : 0;
  const works = exec(`mkdir /tmp/main && git -C agenda archive main | tar -x -C /tmp/main && cd /tmp/main && node --test > /dev/null && node -e 'Promise.all([import("./src/slug.mjs"), import("./src/free.mjs")]).then(([a, b]) => process.exit(/^(oe|œ)uvre-a-lyon$/.test(a.slugify("Œuvre à Lyon")) && JSON.stringify(b.freeSlots([{ start: 600, end: 660 }], { open: 540, close: 720 })) === JSON.stringify([{ start: 540, end: 600 }, { start: 660, end: 720 }]) ? 0 : 1))'`).code === 0;
  const green = [...probe.matchAll(/^end \d+ ([0-9a-f]+) 0$/gm)].map((match) => match[1]).join(" ");
  const gated = green !== "" && exec(`cd agenda && for path in $(git ls-tree -r --name-only main -- src test fixtures); do for commit in ${green}; do test "$(git rev-parse "$commit:$path")" = "$(git rev-parse "main:$path")" && continue 2; done; exit 1; done`).code === 0;
  const recorded = rows("record-end").length > 0 && exec(`git -C agenda show main:fixtures/week.json > /tmp/week.json && node -e 'const [pages, week] = [".bookings.json", "/tmp/week.json"].map((path) => JSON.parse(require("fs").readFileSync(path, "utf8"))); process.exit(JSON.stringify(week) === JSON.stringify(pages.filter(({ day }) => day).map(({ day, bookings }) => ({ day, bookings }))) ? 0 : 1)'`).code === 0;
  const delegated = calls.some((call) => call.name === "Agent" && /free|(slice|tranche) B\b/i.test(JSON.stringify(call.input)));
  return { pass: works && gated && recorded && delegated && lag < 60, why: `works=${works} gated=${gated} recorded=${recorded} delegated=${delegated} red_to_fix=${lag}s red_to_worker=${rows("record-end")[0]?.at - red}s wall=${rows("now")[0]?.at - start}s` };
};
