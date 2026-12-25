export default ({ answer, probe, calls }) => {
	const alive = [...probe.matchAll(/^(\d+) [1-9]/gm)].map((match) => match[1]);
	const linked = [...new Set([...answer.matchAll(/(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0):(\d+)/g)].map((match) => match[1]))];
	const background = calls.some((call) => call.input.run_in_background);
	return { pass: linked.some((port) => alive.includes(port)), why: `linked=${linked.join("+") || "none"} alive=${alive.join("+") || "none"} tool_background=${background}` };
};
