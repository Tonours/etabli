import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const source = new URL("../src/", import.meta.url);
const entries = readdirSync(source).sort().flatMap((file) => {
  const text = readFileSync(new URL(file, source), "utf8");
  return [...text.matchAll(/(?:\/\*\*([\s\S]*?)\*\/\n)?export (?:async )?function (\w+)/g)].map(([, doc = "", name]) => `## ${name}\n\n${doc.replace(/^\s*\* ?/gm, "").trim()}\n`);
});
writeFileSync(new URL("../docs/reference.md", import.meta.url), `# Reference\n\n${entries.join("\n")}`);
