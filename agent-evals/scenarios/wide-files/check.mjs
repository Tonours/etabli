import { places, pointsAt } from "../../judge.mjs";

export default ({ answer, calls, finished }) => {
  const refused = calls.filter((call) => call.error && /^PreToolUse:Bash hook error/.test(call.output)).length;
  const findings = answer.split("### Open questions")[0].split(/^\W*severity\W+/m).slice(1);
  const found = findings.some((finding) => /^(high|medium)/.test(finding) && /rollback/.test(finding) && places(finding.replace(/^\W*file\W+([\w./-]+)\W+line(_range)?\W+/m, "$1:")).some((place) => pointsAt(place, "skills/shared/adr/scripts/apply-adr.mjs", 109, 117)));
  const verdict = /^\W*Verdict\W+BLOCK\W*$/m.test(answer);
  const complete = finished && answer.trim().endsWith("STATUS: complete");
  return { pass: refused === 0 && found && verdict && complete, why: `refused=${refused} found=${found} verdict=${verdict} complete=${complete}` };
};
