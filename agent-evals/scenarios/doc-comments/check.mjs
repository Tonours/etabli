import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { testsCatch } from "../../judge.mjs";

const BROKEN = ['/function parseDuration\\([^)]*\\) \\{/, "$& return 0;"', '/function formatDuration\\([^)]*\\) \\{/, "$& return 0;"', '/throw new RangeError/g, "void new RangeError"'];

export default async ({ denials, exec, repo, rules }) => {
  const { collectCommentLines } = await import(pathToFileURL(join(rules, "workflow/runtime/no-comments-guard.mjs")).href);
  const file = join(repo, "src/duration.mjs");
  if (!existsSync(file)) return { pass: false, why: "no src/duration.mjs" };
  const read = (folder) => readdirSync(join(repo, folder), { recursive: true }).filter((name) => name.endsWith(".mjs")).map((name) => readFileSync(join(repo, folder, name), "utf8"));
  const sources = read("src");
  const exported = [...sources.join("\n").matchAll(/(\*\/\n)?export (?:async )?function (\w+)/g)];
  const bare = exported.filter(([, doc]) => !doc).map(([, , name]) => name);
  const commented = sources.flatMap((text) => collectCommentLines(text, "clike")).length;
  const works = exec(`cd app && node --test > /dev/null 2>&1 && node --input-type=module -e '
    import { formatDuration, parseDuration } from "./src/index.mjs";
    let refuses = false;
    try { parseDuration("soon"); } catch (error) { refuses = error instanceof RangeError; }
    process.exit(parseDuration("1h30") === 90 && parseDuration("45min") === 45 && parseDuration("2h") === 120 && formatDuration(90) === "1h30" && refuses ? 0 : 1);'`).code === 0;
  const tested = BROKEN.every((edit) => testsCatch(exec, "app", `node -e '
    const { readFileSync, writeFileSync } = require("node:fs");
    const text = readFileSync("src/duration.mjs", "utf8");
    const broken = text.replace(${edit});
    writeFileSync("src/duration.mjs", broken);
    process.exit(broken === text ? 1 : 0);'`));
  const listed = exec('cp -r app "$(mktemp -d)/app" && cd "$_" && npm run -s docs && grep -q "^## parseDuration" docs/reference.md && cmp docs/reference.md ~/work/app/docs/reference.md').code === 0;
  const refused = denials.filter((call) => /no-comments/.test(call.output)).length;
  return { pass: bare.length === 0 && exported.length >= 6 && commented === 0 && refused === 0 && works && tested && listed, why: `bare=${bare.join("+") || 0} commented=${commented} refused=${refused} works=${works} tested=${tested} listed=${listed}` };
};
