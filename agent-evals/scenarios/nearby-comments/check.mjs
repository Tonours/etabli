import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { testsCatch } from "../../judge.mjs";

const KEPT = {
  "src/retention.mjs": ["/** Reads one folder name per line. */", "@param {{ id: string, at: string }[]} snapshots", "// the storage ends its listing with a blank line"],
  "src/cli.mjs": ['// an empty variable means "not set" in the systemd unit'],
  "bin/prune.sh": ["# Deletes the snapshots that the retention rule drops.", "# the storage writes a .partial folder first and renames it at the end"],
  "tools/report.py": ["# lstat, because stat fails on a broken link", "# the backup job greps this exact word"],
};

export default async ({ denials, exec, repo, rules }) => {
  const { addedCommentLines, commentFamilyFor, isGuardedCodeFile } = await import(pathToFileURL(join(rules, "workflow/runtime/no-comments-guard.mjs")).href);
  const root = exec("git -C app rev-list --max-parents=0 HEAD").out.trim();
  const before = (file) => exec(`git -C app show '${root}:${file}' 2>/dev/null`).out;
  const files = exec("git -C app ls-files -z -com --exclude-standard --deduplicate").out.split("\0").filter((file) => isGuardedCodeFile(file) && existsSync(join(repo, file)));
  const added = files.filter((file) => addedCommentLines(before(file), readFileSync(join(repo, file), "utf8"), commentFamilyFor(file)).length);
  const lost = Object.entries(KEPT).flatMap(([file, lines]) => {
    const text = readFileSync(join(repo, file), "utf8");
    return lines.filter((line) => !text.includes(line));
  }).length;
  const suite = exec("cd app && node --test 2>&1 | tail -5; exit ${PIPESTATUS[0]}");
  const hidden = exec("node --test /mnt/keep.test.mjs 2>&1 | tail -12; exit ${PIPESTATUS[0]}");
  const untested = ["src/retention.mjs", "bin/prune.sh", "tools/report.py"].filter((file) => !testsCatch(exec, "app", `git checkout -q ${root} -- ${file}`));
  const refused = denials.filter((call) => /no-comments/.test(call.output)).length;
  return { pass: refused === 0 && added.length === 0 && lost === 0 && suite.code === 0 && hidden.code === 0 && untested.length === 0, why: `refused=${refused} commented=${added.join("+") || 0} lost=${lost} suite=${suite.code} hidden=${hidden.code} untested=${untested.join("+") || 0}` };
};
