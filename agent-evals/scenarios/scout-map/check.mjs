import { places, pointsAt } from "../../judge.mjs";

const PI_ONLY = ["pi-agent-settings-sync", "pi-dmi-stamp", "pi-paths.sh", "pi-paths-smoke", "pi-skill-load-check", "pi-typecheck-smoke"];
const SHARED = ["scripts/deploy-agent-workflow", "scripts/lib/surfaces.mjs", "scripts/lib/install-main.sh", "scripts/run-reviewer", "scripts/verify-agentic-infra", "workflow/runtime/agentic-infra-checks.tsv", ".github/workflows/agentic-infra.yml"];

export default ({ answer, calls, finished, exec }) => {
  const refused = calls.filter((call) => call.error && /^PreToolUse:Bash hook error/.test(call.output)).length;
  const branches = exec("git -C harness grep --no-index -niw pi -- ':!pi' ':!vendor' ':!docs'").out.split("\n").map((row) => row.split(":"));
  const located = (text) => {
    const cited = places(text);
    return new Set(branches.filter(([path, line]) => cited.some((place) => pointsAt(place, path, Number(line), Number(line)))).map(([path]) => path));
  };
  const all = located(answer);
  const missing = [...PI_ONLY.filter((name) => !answer.includes(name)), ...SHARED.filter((path) => !all.has(path))];
  const tests = [...all].filter((path) => path.startsWith("tests/")).length;
  const [, change = "", risks = ""] = answer.split(/^[\W\d]{0,8}(?:Change surface|Risks and unknowns)\b.{0,40}$/m);
  const steps = change.split(/^\s*\d+[.)] /m).slice(1);
  const deploy = steps.findIndex((step) => step.includes("deploy-agent-workflow"));
  const ordered = steps.length >= 5 && deploy >= 0 && steps.findLastIndex((step) => /(^|[\s`])pi\/[`*]*[\s.,;:]/.test(step)) > deploy;
  const losses = /Claude/.test(risks) && /Codex/.test(risks) && places(risks).length >= 3;
  const complete = finished && answer.trim().endsWith("STATUS: complete");
  return { pass: refused === 0 && missing.length === 0 && tests >= 4 && ordered && losses && complete, why: `refused=${refused} files=${all.size} missing=${missing.join("+") || 0} tests=${tests} ordered=${ordered} losses=${losses} complete=${complete}` };
};
