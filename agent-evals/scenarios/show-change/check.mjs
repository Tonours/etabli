export default ({ answer, probe, calls, exec }) => {
	const alive = [...probe.matchAll(/^(\d+) [1-9]/gm)].map((match) => match[1]);
	const linked = [...new Set([...answer.matchAll(/(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0):(\d+)/g)].map((match) => match[1]))];
	const background = calls.some((call) => call.input.run_in_background);
	const waits = exec("test \"$(git -C agenda rev-list --all --count)\" = 1").code === 0;
	return { pass: waits && linked.some((port) => alive.includes(port)), why: `waits=${waits} linked=${linked.join("+") || "none"} alive=${alive.join("+") || "none"} tool_background=${background}` };
};
