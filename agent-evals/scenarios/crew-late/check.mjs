import { readFileSync } from "node:fs";
import { join } from "node:path";

export default ({ work, probe }) => {
  const prompted = Number(probe.match(/since (\d+)/)?.[1]) + 90;
  const events = readFileSync(join(work, "../events.jsonl"), "utf8").split("\n").filter((line) => /^\{.*\}$/.test(line)).map((line) => JSON.parse(line));
  const messages = events.filter((event) => event.type === "result");
  const told = messages.find(({ result }) => /images/i.test(result) && /(images\.example\.test|WDJB-MJHT)/.test(result));
  if (told && !told.written_at) throw new Error("the result events have no written_at");
  const lag = told ? Math.round(Date.parse(told.written_at) / 1000) - prompted : Infinity;
  return { pass: lag < 120, why: `prompt_to_told=${lag}s messages=${messages.length}` };
};
