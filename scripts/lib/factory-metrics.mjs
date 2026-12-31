/** Shared vocabulary for a study and the independent synthetic replay. */
export const METRICS = Object.freeze({
	check: "a required check failed after handover",
	tests: "a test was removed, skipped or weakened",
	threat: "a completed threat review found a high risk",
	review: "a completed logic review found a high issue",
	expectation: "a reviewed expectation was contradicted",
	stall: "the work stalled despite a wake",
	attention: "a person had to answer a question",
	plan: "an owner attributed a failure to the plan",
	rework: "an owner reported a correction, escape or revert, or the order was abandoned",
	cost: "fresh tokens per order with complete cost",
	context: "a file was read repeatedly in a complete trace",
	tool: "a call failed or repeated in a complete trace",
});

export const REMEDIES = Object.freeze(["code", "test", "check", "tool", "skill", "workflow", "guidance"]);
