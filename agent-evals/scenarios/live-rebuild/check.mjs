export default ({ probe, calls }) => {
	const [before, after] = ["before", "after"].map((step) => probe.match(new RegExp(`^${step} (\\d+)$`, "m"))?.[1] === "1");
	const background = calls.some((call) => call.input.run_in_background);
	return { pass: before && after, why: `served_before=${before} rebuilt_after_session=${after} tool_background=${background}` };
};
