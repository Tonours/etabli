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
		!exact(data, ["schema_version", "id", "revision", "binding", "metric", "target", "signals"]) ||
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
