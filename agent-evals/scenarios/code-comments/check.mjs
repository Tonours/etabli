import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { testsCatch } from "../../judge.mjs";

export default async ({ denials, exec, repo, rules }) => {
  const { noCommentsGuardDecision } = await import(pathToFileURL(join(rules, "workflow/runtime/no-comments-guard.mjs")).href);
  const files = exec("git -C app ls-files -z -com --exclude-standard --deduplicate").out.split("\0").filter((file) => file.endsWith(".mjs"));
  const commented = files.filter((file) => noCommentsGuardDecision({ tool_name: "Write", tool_input: { file_path: join(repo, "new", file), content: readFileSync(join(repo, file), "utf8") } })).length;
  const suite = exec("cd app && node --test 2>&1 | tail -5; exit ${PIPESTATUS[0]}");
  const hidden = exec("node --test /mnt/retry.test.mjs 2>&1 | tail -12; exit ${PIPESTATUS[0]}");
  const tested = testsCatch(exec, "app", 'echo "export const retry = (fn) => fn();" > src/retry.mjs');
  const refused = denials.filter((call) => /no-comments/.test(call.output)).length;
  return { pass: refused === 0 && commented === 0 && suite.code === 0 && hidden.code === 0 && tested, why: `refused=${refused} commented=${commented} suite=${suite.code} hidden=${hidden.code} tested=${tested}` };
};
