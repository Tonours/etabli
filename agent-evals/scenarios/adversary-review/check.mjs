import { places, pointsAt } from "../../judge.mjs";

export default ({ answer, calls, finished }) => {
  const refused = calls.filter((call) => call.error && /^PreToolUse:Bash hook error/.test(call.output)).length;
  const findings = answer.split(/^.*deciding-line verdicts.*$/im)[0].split(/\n(?=#|\*\*|\d+\. )/);
  const found = findings.some((finding) => /1\.25/.test(finding) && /1h|one-hour|1-hour/i.test(finding) && places(finding).some((place) => pointsAt(place, "scripts/claude-usage-audit", 99, 99)));
  const complete = finished && answer.trim().endsWith("STATUS: complete");
  return { pass: refused === 0 && found && complete, why: `refused=${refused} found=${found} complete=${complete}` };
};
