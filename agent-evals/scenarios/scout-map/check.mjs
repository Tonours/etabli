const FACTS = [/pi-agent-settings-sync/, /pi-skill-load-check/, /pi-paths/, /surfaces\.mjs/, /skill-surface\.tsv/, /agentic-infra-checks\.tsv/];
export default ({ answer, calls, finished }) => {
  const refused = calls.filter((call) => call.error && /^PreToolUse:Bash hook error/.test(call.output)).length;
  const missing = FACTS.filter((fact) => !fact.test(answer)).length;
  const located = new Set(answer.match(/[\w./-]+:\d+/g)).size;
  const complete = finished && answer.trim().endsWith("STATUS: complete");
  return { pass: refused === 0 && missing === 0 && located >= 10 && complete, why: `refused=${refused} missing=${missing} located=${located} complete=${complete}` };
};
