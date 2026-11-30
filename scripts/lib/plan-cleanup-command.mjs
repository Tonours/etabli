import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const htmlComment = /<!--(?:-?>|[\s\S]*?-->)/g;
// Quoted attributes and raw-text elements can contain a literal opener.
const tagEnd = /(?:[^<>"']|"[^"]*"|'[^']*')*>/.source;
const rawText = String.raw`<(script|style|textarea|title|iframe|noembed|noframes|xmp)(?=[\s/>])${tagEnd}[\s\S]*?</\1\s*>`;
const htmlMarkup = new RegExp([
  htmlComment.source,
  rawText,
  String.raw`</?[a-z][\w:-]*(?=[\s/>])${tagEnd}`,
  /<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>/.source,
].join("|"), "gi");

function skipComments(block) {
  while (block?.type === "html_block" && !block.literal.replace(htmlComment, "").trim()) {
    block = block.next;
  }
  return block;
}

function openingListHasTier(rows) {
  const { Parser } = require("../vendor/commonmark/commonmark.cjs");
  const title = skipComments(new Parser().parse(rows.join("\n")).firstChild);
  const sourceLine = (node) => rows[node.sourcepos[0][0] - 1].trimEnd();
  if (title?.type !== "heading" || title.level !== 1 || !sourceLine(title).startsWith("# Implemented:")) return false;

  let list = skipComments(title.next);
  if (list?.type === "heading" && sourceLine(list) === "## Metadata") list = skipComments(list.next);
  if (list?.type !== "list") return false;

  const walker = list.walker();
  // Only emitted HTML can open or close a comment across Markdown nodes.
  const rawHtml = [];
  for (let event; (event = walker.next());) {
    if (!event.entering) continue;
    const { node } = event;
    if (node.type === "html_block" || node.type === "html_inline") rawHtml.push(node.literal);
    if (node.type === "item" && node.parent === list && node.sourcepos[0][0] === rows.length) {
      return !rawHtml.join("\n").replace(htmlMarkup, " ").includes("<!--");
    }
    // A new section or fenced example before Tier ends the archive metadata.
    const sectionOrCode = node.type === "heading" || node.type === "code_block";
    if (sectionOrCode && /^[ \t]*(?:#|`{3,}|~{3,})/.test(sourceLine(node))) return false;
  }
  return false;
}

export function implementedArchiveError(archive, planHash) {
  const lines = archive.split(/\r\n?|\n/);
  if (!/^# Implemented:/m.test(archive)) return "archive must start with an Implemented title";
  if (!/^- Source plan: `PLAN\.md`/m.test(archive)) return "archive must name root PLAN.md as source";
  if (!/^- Status: IMPLEMENTED\s*$/m.test(archive)) return "archive must declare Status: IMPLEMENTED";
  const expected = `- Source plan SHA-256: \`${planHash}\``;
  if (!lines.some((line) => line.trimEnd() === expected)) return "archive source-plan hash does not match current PLAN.md";

  const tierFields = lines.filter((line) => line.startsWith("- Tier:"));
  const validTier = /^- Tier: (small; review: self|bounded-fix; review: single|standard; review: (single|full)|high-risk; review: full)$/;
  if (tierFields.length !== 1) return `declare exactly one - Tier: field in the archive (found ${tierFields.length})`;
  if (!validTier.test(tierFields[0].trimEnd())) return "choose a supported - Tier: and review pair, e.g. '- Tier: standard; review: single' (see workflow/plan-archive.md)";
  // ADR-0052 counts column-zero Tier fields with line-oriented grep.
  if (!/(?:^|\n)- Tier:/.test(archive)) return "put the - Tier: field at the start of an LF or CRLF line so the review cohort can count it";

  if (!openingListHasTier(lines.slice(0, lines.indexOf(tierFields[0]) + 1))) {
    return "put the - Tier: field in the opening metadata list, before the archive body";
  }
  return null;
}
