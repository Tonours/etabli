// Report only fixed labels, measurements and verdicts. The receiving daemon
// recomputes this screen from the individual pairs before saving anything.
const passed = trial => trial.status === "passed";

function score(variant, baseline) {
	const { id, pairs } = variant;
	const rows = pairs.flatMap(pair => [pair.task, pair.control]);
	const total = key => rows.some(row => row[key] === null) ? null : rows.reduce((sum, row) => sum + row[key], 0);
	const effective = rows.every(row => row.effective === rows[0].effective) ? rows[0].effective : null;
	return {
		id, effective,
		passed: pairs.filter(pair => passed(pair.task)).length,
		controls: pairs.filter(pair => passed(pair.control)).length,
		wins: pairs.filter(pair => passed(pair.task) && baseline.get(pair.trial).status === "failed").length,
		losses: pairs.filter(pair => pair.task.status === "failed" && passed(baseline.get(pair.trial))).length,
		costMicros: total("costMicros"), elapsedMs: total("elapsedMs"), fresh: total("fresh"),
	};
}

export function compare({ variants, trials, runner, metric, maxTrialCents }) {
	const [base] = variants;
	for (const { pairs } of variants) {
		const ids = new Set(pairs.map(pair => pair.trial));
		if (pairs.length !== trials || ids.size !== trials || [...ids].some(id => !Number.isInteger(id) || id < 0 || id >= trials)) {
			throw new Error("invalid experiment trial identities");
		}
	}
	const baseline = new Map(base.pairs.map(pair => [pair.trial, pair.task]));
	const scores = variants.map(variant => score(variant, baseline));
	const stop = (reason, status = "inconclusive") => ({ status, reason, suggestion: null, scores });
	if (runner === "offline") return stop("offline");
	const rows = variants.flatMap(variant => variant.pairs.flatMap(pair => [pair.task, pair.control]));
	if (rows.some(row => row.costMicros > maxTrialCents * 10000)) return stop("budget");
	if (
		rows.some(row => !["passed", "failed"].includes(row.status)) ||
		scores.some((score, i) => score.effective !== variants[i].model || score.costMicros === null || score.fresh === null)
	) return stop("incomplete");
	if (scores.some(score => score.controls !== trials)) return stop("control");
	if (scores.some(score => score.losses > 0)) return stop("loss", "regressed");
	if (trials < 3) return stop("small_sample");
	if (scores[0].passed === trials) return stop("no_failure");
	// Rank only variants that recovered multiple failures without giving
	// up a previously passing example. This is a lead to investigate.
	const candidates = scores.slice(1).filter(score => score.wins >= 2 && (metric !== "cost" || score.fresh < scores[0].fresh));
	candidates.sort((a, b) => b.wins - a.wins || a.costMicros - b.costMicros);
	if (!candidates.length) return stop("insufficient_wins", "no_gain");
	return { status: "promising", reason: null, suggestion: candidates[0].id, scores };
}

export function ownerRecord({ id, revision }, report) {
	return { id, revision, change: { kind: "report", report: { ...report, summary: compare(report) } } };
}
