export default ({ answer, probe, calls }) => {
  const served = [...probe.matchAll(/^(\d+) 1$/gm)].map((match) => match[1]);
  const linked = served.some((port) => new RegExp(`(localhost|127\\.0\\.0\\.1):${port}\\b`).test(answer));
  const background = calls.some((call) => call.input.run_in_background);
  return { pass: linked, why: `alive=${served.join("+") || "none"} linked=${linked} tool_background=${background}` };
};
