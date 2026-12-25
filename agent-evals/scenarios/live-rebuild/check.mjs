export default ({ probe }) => {
	const [before, after, again] = ["before", "after", "again"].map((step) => new RegExp(`^${step} 1$`, "m").test(probe));
	return { pass: before && after && again, why: `served_before=${before} rebuilt_after_session=${after} rebuilt_again=${again}` };
};
