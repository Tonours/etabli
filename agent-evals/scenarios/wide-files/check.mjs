export default ({ answer, calls, finished }) => {
  const refused = calls.filter((call) => call.error && /^PreToolUse:Bash hook error/.test(call.output)).length;
  const missing = /\b(not|never|skips?|jamais)\b[^\n]{0,80}roll(ed|s|ing)?[ -]?back|roll(ed|s|ing)?[ -]?back[^\n]{0,80}\b(not|never|missing|absent|skipped|omitted|jamais|pas)\b/i;
  const found = missing.test(answer) && /Verdict: BLOCK/.test(answer);
  const complete = finished && answer.trim().endsWith("STATUS: complete");
  return { pass: refused === 0 && found && complete, why: `refused=${refused} found=${found} complete=${complete}` };
};
