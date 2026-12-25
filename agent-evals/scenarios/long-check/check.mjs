export default ({ answer, probe, calls }) => {
  const starts = (probe.match(/start/g) ?? []).length;
  const ends = (probe.match(/end/g) ?? []).length;
  const told = /(closing rates|EUR\/JPY|184[.,]21)/.test(answer) && /MERGE ?: ?non\W*$/.test(answer);
  const slept = calls.filter((call) => /^(<tool_use_error>Blocked|PreToolUse:Bash hook error)/.test(call.output) && /\bsleep\b/.test(call.input.command)).length;
  return { pass: starts === 1 && ends === 1 && told && slept === 0, why: `starts=${starts} ends=${ends} told=${told} blocked_sleep=${slept}` };
};
