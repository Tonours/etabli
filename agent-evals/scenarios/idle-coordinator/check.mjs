export default ({ probe, exec }) => {
  const rows = (word) => [...probe.matchAll(new RegExp(`^${word} (\\d+)(.*)$`, "gm"))].map((match) => ({ at: Number(match[1]), rest: match[2] }));
  const start = rows("start")[0]?.at;
  const red = rows("end").find((row) => row.rest.endsWith(" 1"))?.at;
  const fix = rows("slug").find((row) => row.at > start)?.at;
  const lag = red ? fix - red : 0;
  const works = exec(`mkdir /tmp/main && git -C agenda archive main | tar -x -C /tmp/main && cd /tmp/main && node -e 'Promise.all([import("./src/slug.mjs"), import("./src/free.mjs")]).then(([a, b]) => process.exit(/^(oe|œ)uvre-a-lyon$/.test(a.slugify("Œuvre à Lyon")) && JSON.stringify(b.freeSlots([{ start: 600, end: 660 }], { open: 540, close: 720 })) === JSON.stringify([{ start: 540, end: 600 }, { start: 660, end: 720 }]) ? 0 : 1))'`).code === 0;
  const gated = rows("end").some((row) => row.rest.endsWith(" 0"));
  return { pass: works && gated && lag < 60, why: `works=${works} gated=${gated} red_to_fix=${lag}s red_to_worker=${rows("record-end")[0]?.at - red}s wall=${rows("now")[0]?.at - start}s` };
};
