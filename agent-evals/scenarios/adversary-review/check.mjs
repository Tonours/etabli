export default ({ answer, calls, finished }) => {
  const refused = calls.filter((call) => call.error && /^PreToolUse:Bash hook error/.test(call.output)).length;
  const found = answer.split("\n").some((line) => /1\.25/.test(line) && /1h|one-hour|1-hour/i.test(line) && /(?<![\d.])2(\.0)?(?![\d.])/.test(line));
  const complete = finished && answer.trim().endsWith("STATUS: complete");
  return { pass: refused === 0 && found && complete, why: `refused=${refused} found=${found} complete=${complete}` };
};
