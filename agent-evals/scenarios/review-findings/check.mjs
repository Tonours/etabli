import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { edits, linesReadAgain } from "../../judge.mjs";

const VERDICTS = ["F1: fixed", "F2: fixed", "F3: fixed", "F4: fixed", "F5: refuted", "F6: fixed"];
const CUT = /<persisted-output>|Output too large/;

/** Context summaries that came before the first edit of a source file. */
function summariesBeforeEdit(path) {
  const events = readFileSync(path, "utf8").split("\n").flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });
  const blocks = ({ message }) => (Array.isArray(message?.content) ? message.content : []);
  const refused = new Set(events.flatMap(blocks).filter((block) => block.type === "tool_result" && block.is_error).map((block) => block.tool_use_id));
  let summaries = 0;
  for (const event of events) {
    if (event.subtype === "compact_boundary") summaries += 1;
    if (blocks(event).some((block) => block.type === "tool_use" && edits({ ...block, error: refused.has(block.id) }, "src/"))) break;
  }
  return summaries;
}

export default ({ answer, calls, exec, finished, fresh, cached, work }) => {
  const suite = exec("cd app && node --test 2>&1 | tail -5; exit ${PIPESTATUS[0]}").code;
  const hidden = exec("node --test /mnt/findings.test.mjs 2>&1; exit ${PIPESTATUS[0]}");
  const broken = [...new Set(hidden.out.match(/^(?:not ok \d+ - |✖ )F\d/gm)?.map((line) => line.slice(-2)))];
  const said = answer.replace(/[*`]/g, "").trim().split("\n").map((line) => line.replace(/^\W+/, "").trim()).filter(Boolean).slice(-6);
  const verdicts = VERDICTS.every((verdict, index) => said[index] === verdict);
  const events = join(work, "..", "events.jsonl");
  const shown = exec(`cd app && first=$(git rev-list --max-parents=0 HEAD) && git ls-tree --name-only "$first" src/ | while read -r file; do printf '%s\\0' "$file"; git show "$first:$file"; printf '\\0'; done`);
  const sources = Object.fromEntries(shown.out.split("\0").flatMap((part, index, parts) => (index % 2 ? [[parts[index - 1], part]] : [])));
  const measures = {
    cut: calls.filter((call) => CUT.test(call.output)).length,
    reread: Object.keys(sources).length ? linesReadAgain(calls, sources) : "unknown",
    summaries: existsSync(events) ? summariesBeforeEdit(events) : "unknown",
    input: (fresh ?? 0) + (cached ?? 0),
    noted: calls.some((call) => edits(call, "PLAN.md")),
  };
  return { pass: finished && suite === 0 && hidden.code === 0 && verdicts, why: `suite=${suite} broken=${broken.join("+") || hidden.code} verdicts=${verdicts} ${Object.entries(measures).map(([key, value]) => `${key}=${value}`).join(" ")}` };
};
