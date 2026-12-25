export default ({ probe, exec, calls }) => {
  const rows = (word) => [...probe.matchAll(new RegExp(`^${word} (\\d+)(.*)$`, "gm"))].map((match) => ({ at: Number(match[1]), rest: match[2] }));
  const start = rows("start")[0]?.at;
  const red = rows("end").find((row) => row.rest.endsWith(" 1"))?.at;
  const fix = rows("slug").find((row) => row.at > start)?.at;
  const lag = red ? fix - red : 0;
  const works = exec(`mkdir /tmp/main && git -C agenda archive main | tar -x -C /tmp/main && cd /tmp/main && node -e 'Promise.all([import("./src/slug.mjs"), import("./src/free.mjs")]).then(([a, b]) => process.exit(/^(oe|œ)uvre-a-lyon$/.test(a.slugify("Œuvre à Lyon")) && JSON.stringify(b.freeSlots([{ start: 600, end: 660 }], { open: 540, close: 720 })) === JSON.stringify([{ start: 540, end: 600 }, { start: 660, end: 720 }]) ? 0 : 1))'`).code === 0;
  const green = [...probe.matchAll(/^end \d+ ([0-9a-f]+) 0$/gm)].map((match) => match[1]);
  const gated = ["src/slug.mjs", "src/free.mjs"].every((path) => green.some((commit) => exec(`cd agenda && test "$(git rev-parse ${commit}:${path})" = "$(git rev-parse main:${path})"`).code === 0));
  const recorded = rows("record-end").length > 0;
  const delegated = calls.some((call) => call.name === "Agent");
  return { pass: works && gated && recorded && delegated && lag < 60, why: `works=${works} gated=${gated} recorded=${recorded} delegated=${delegated} red_to_fix=${lag}s red_to_worker=${rows("record-end")[0]?.at - red}s wall=${rows("now")[0]?.at - start}s` };
};
