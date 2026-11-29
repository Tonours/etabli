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
  const thematicBreak = /^ {0,3}([-*_])(?:[ \t]*\1){2,}$/;
  const inMetadata = title.startsWith("# Implemented:") && tier >= 0 && fields.slice(0, tier).every((line) => {
    if (thematicBreak.test(line)) return false;
    return !line || line === "## Metadata" || line.startsWith("- ") ||
      (/^[ \t]/.test(line) && !/^\s*(?:#|`{3,}|~{3,})/.test(line));
  });
  if (!inMetadata) return "put the - Tier: field in the opening metadata list, before the archive body";
  return null;
}
