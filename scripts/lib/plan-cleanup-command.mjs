function columnAfter(column, whitespace) {
  for (const space of whitespace) {
    column += space === "\t" ? 4 - column % 4 : 1;
  }
  return column;
}

function dividersStayInList(lines) {
  const divider = /^ {0,3}([-*_])(?:[ \t]*\1){2,}$/;
  if (!lines.some((line) => divider.test(line))) return true;

  let itemColumn = Infinity;
  for (const [index, line] of lines.entries()) {
    if (!line) continue;
    if (line === "## Metadata") {
      itemColumn = Infinity;
      continue;
    }
    const leading = /^[ \t]*/.exec(line)[0];
    const indent = columnAfter(0, leading);
    if (indent >= itemColumn) continue;
    if (indent > 3 || divider.test(line)) return false;

    const content = line.slice(leading.length);
    const marker = /^-([ \t]+)/.exec(content);
    if (marker) {
      const markerEnd = indent + 1;
      const column = columnAfter(markerEnd, marker[1]);
      // Padding beyond four columns belongs to the item's content.
      itemColumn = column - markerEnd > 4 ? markerEnd + 1 : column;
      continue;
    }
    // Under-indented text can continue an open paragraph in the current item.
    if (itemColumn === Infinity) return false;
    const previous = lines[index - 1] || "";
    const previousIndent = columnAfter(0, /^[ \t]*/.exec(previous)[0]);
    const startsBlock = /^(?:>|(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$))/.test(content);
    if (!previous || divider.test(previous.trimStart()) || previousIndent >= itemColumn + 4 || startsBlock) return false;
  }
  return true;
}

export function implementedArchiveError(archive, planHash) {
  const lines = archive.split(/\r?\n/).map((line) => line.trimEnd());
  if (!/^# Implemented:/m.test(archive)) return "archive must start with an Implemented title";
  if (!/^- Source plan: `PLAN\.md`/m.test(archive)) return "archive must name root PLAN.md as source";
  if (!/^- Status: IMPLEMENTED\s*$/m.test(archive)) return "archive must declare Status: IMPLEMENTED";
  const expected = `- Source plan SHA-256: \`${planHash}\``;
  if (!lines.includes(expected)) return "archive source-plan hash does not match current PLAN.md";

  const tierFields = lines.filter((line) => line.startsWith("- Tier:"));
  const validTier = /^- Tier: (small; review: self|bounded-fix; review: single|standard; review: (single|full)|high-risk; review: full)$/;
  if (tierFields.length !== 1) return `declare exactly one - Tier: field in the archive (found ${tierFields.length})`;
  if (!validTier.test(tierFields[0])) return "choose a supported - Tier: and review pair, e.g. '- Tier: standard; review: single' (see workflow/plan-archive.md)";

  const visible = archive.replace(/<!--[\s\S]*?(?:-->|$)/g, "").trimStart().split(/\r?\n/);
  const [title, ...fields] = visible.map((line) => line.trimEnd());
  const tier = fields.indexOf(tierFields[0]);
  const metadata = fields.slice(0, tier);
  const inMetadata = title.startsWith("# Implemented:") && tier >= 0 && metadata.every((line) =>
    !line || line === "## Metadata" || line.startsWith("- ") ||
    (/^[ \t]/.test(line) && !/^\s*(?:#|`{3,}|~{3,})/.test(line)),
  ) && dividersStayInList(metadata);
  if (!inMetadata) return "put the - Tier: field in the opening metadata list, before the archive body";
  return null;
}
