import { closeSync, openSync, readSync } from "node:fs";
import { METRICS } from "../../scripts/lib/factory-metrics.mjs";

export function exact(value, fields) {
	return value && typeof value === "object" && !Array.isArray(value) &&
		Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

export function between(n, min, max) {
	return Number.isSafeInteger(n) && n >= min && n <= max;
}

// Reject duplicate object members, including escaped spellings. JSON.parse
// validates syntax. Then count keys in the input and in the decoded objects.
function parse(text) {
	let keys = 0;
	const data = JSON.parse(text, (_, value) => {
		if (value && typeof value === "object" && !Array.isArray(value)) keys += Object.keys(value).length;
		return value;
	});
	for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"\s*(:)?/g)) if (match[1]) keys--;
	if (keys !== 0) throw new Error();
	return data;
}

export function readInput(path, label) {
	try {
		const fd = path ? openSync(path, "r") : 0;
		try {
			const bytes = Buffer.alloc(8193);
			let used = 0;
			while (used < bytes.length) {
				const n = readSync(fd, bytes, used, bytes.length - used, null);
				if (!n) return parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, used)));
				used += n;
			}
			throw new Error();
		} finally {
			if (path) closeSync(fd);
		}
	} catch {
		throw new Error("invalid or oversized " + label);
	}
}

export function incident(data) {
	if (
		!exact(data, ["schema_version", "id", "revision", "binding", "suite", "metric", "target", "signals"]) ||
		typeof data.suite !== "string" || !/^[a-f0-9]{64}$/.test(data.suite) ||
		data.schema_version !== 1 || typeof data.id !== "string" || !/^i[1-9]\d{0,18}-[1-3]$/.test(data.id) ||
		!between(data.revision, 0, Number.MAX_SAFE_INTEGER) || typeof data.binding !== "string" || !/^[a-f0-9]{64}$/.test(data.binding) ||
		typeof data.metric !== "string" || !Object.hasOwn(METRICS, data.metric) || !["fleet", "etabli", "project"].includes(data.target) ||
		!exact(data.signals, ["orders", "cited", "eligible", "affected"])
	) throw new Error("invalid factory case");
	const { orders, cited, eligible, affected } = data.signals;
	if (
		!between(orders, 1, 10) || !between(cited, 1, orders) || !between(eligible, 0, orders) ||
		!between(affected, 0, data.metric === "cost" ? 0 : eligible)
	) throw new Error("invalid case counts");
	return data;
}

export const prompts = Object.freeze({
	standard: "",
	evidence: "Before handing over, check the result against the request and preserve every existing guarantee. Use a focused check where possible.",
	minimal: "Make the smallest sufficient change. Use the existing conventions and avoid repeated exploration.",
});

const commit = ref => typeof ref === "string" && /^[a-f0-9]{40}$/.test(ref);
export const model = value => typeof value === "string" && /^claude-[a-z0-9][a-z0-9.-]{0,55}$/.test(value);

export function configuration(config, data) {
	if (
		!exact(config, ["schema_version", "baseline", "trials", "timeoutSeconds", "budgetCents", "maxTrialCents", "variants"]) ||
		config.schema_version !== 1 || !commit(config.baseline) || !between(config.trials, 1, 10) ||
		!between(config.timeoutSeconds, 1, 900) || !between(config.maxTrialCents, 1, 2500) ||
		!Array.isArray(config.variants) || !between(config.variants.length, 2, 4) ||
		!between(config.budgetCents, 2 * config.trials * config.variants.length * config.maxTrialCents, 100000)
	) throw new Error("invalid experiment config or insufficient budget for all pairs");
	const ids = new Set();
	const arms = new Set();
	for (const variant of config.variants) {
		if (!exact(variant, ["id", "model", "effort", "prompt", "rules"])) throw new Error("invalid variant config");
		const { id, model: name, effort, prompt, rules } = variant;
		const arm = [name, effort, prompt, rules].join("/");
		if (
			typeof id !== "string" || !/^[a-z][a-z0-9-]{0,31}$/.test(id) || ids.has(id) || arms.has(arm) ||
			!model(name) || !["low", "medium", "high", "xhigh", "max"].includes(effort) ||
			typeof prompt !== "string" || !Object.hasOwn(prompts, prompt) ||
			!commit(rules) || (rules !== config.baseline && (ids.size === 0 || data.target !== "etabli"))
		) throw new Error("invalid, duplicate or unbound config variant");
		ids.add(id);
		arms.add(arm);
	}
	return config;
}
