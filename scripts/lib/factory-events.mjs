/** Normalize only public messages, tool inputs and results. Model thinking,
 * system prompts, metadata and local filenames stay out of the digest. */
import { claudeCacheWrites } from "./verified-usage.mjs";

const textOf = (content) =>
	typeof content === "string"
		? content
		: Array.isArray(content)
			? content
					.filter((part) => ["text", "input_text", "output_text"].includes(part?.type))
					.map((part) => part.text ?? "")
					.join("\n")
			: "";
const count = (value) => Number.isSafeInteger(value) && value >= 0;
const modelLabel = (label) => typeof label === "string" && /^[a-zA-Z0-9._:/@[\]-]{1,120}$/.test(label);

function usage(harness, data) {
	const pi = harness === "pi";
	const input = pi ? data.input : data.input_tokens;
	const output = pi ? data.output : data.output_tokens;
	const cached = (pi ? data.cacheRead : harness === "codex" ? data.cached_input_tokens : data.cache_read_input_tokens) ?? 0;
	let writes = pi ? data.cacheWrite ?? 0 : 0;
	if (harness === "claude" && (data.cache_creation != null || data.cache_creation_input_tokens !== undefined)) {
		try {
			writes = claudeCacheWrites(data);
		} catch {
			return null;
		}
	}
	if (![input, output, cached, writes].every(count)) return null;
	const fresh = harness === "codex" ? input - cached : input + writes;
	return count(fresh) ? { fresh, cached, output } : null;
}

function argumentsOf(value) {
	if (typeof value !== "string") return value ?? {};
	try {
		return JSON.parse(value);
	} catch {
		return value;
	}
}

function codexResult({ output, status, is_error }) {
	const result = argumentsOf(output);
	const code = result?.metadata?.exit_code;
	// Only the runner's header carries status. Command output can quote other runs.
	const header = textOf(output).slice(0, 1024).split(/^Output:/m, 1)[0];
	const exit = Number.isInteger(code) ? code : Number(header.match(/^(?:Process exited with code|Exit code:) (-?\d+)\s*$/m)?.[1] ?? 0);
	return { text: Number.isInteger(code) ? result.output : output, failed: status === "failed" || is_error || exit !== 0 };
}

export function timeline(events, { harness, from, to }) {
	const steps = [];
	const calls = new Map();
	const spent = new Map();
	const models = new Set();
	let complete = true;
	const message = (role, content, at) => {
		const text = textOf(content);
		if (text.trim() && (role === "user" || role === "assistant")) {
			steps.push({ at, kind: role === "user" ? "told" : "said", text });
		}
	};
	const start = (id, name, args, at) => {
		if (!id || !name || calls.has(id)) {
			complete = false;
			return;
		}
		const input = argumentsOf(args);
		const path = /^(read|read_file)$/i.test(name) ? (input?.file_path ?? input?.path) : undefined;
		// Read arguments are named. Preserve explicit ranges even if the
		// provider serialized the same fields in a different order.
		const file = typeof path === "string" ? path : undefined;
		const fields = file ? Object.fromEntries(Object.keys(input).sort().map(key => [key, input[key]])) : input;
		const call = { at, kind: "call", name, input: JSON.stringify(fields), file };
		calls.set(id, call);
		steps.push(call);
	};
	const finish = (id, output, error, at) => {
		const call = calls.get(id);
		if (!call || call.output !== undefined || at < call.at) {
			complete = false;
			return;
		}
		Object.assign(call, { ms: at - call.at, error: Boolean(error), output: textOf(output) });
	};

	for (const event of events) {
		const { type, timestamp, payload, message: msg } = event;
		const at = Date.parse(timestamp);
		if (!Number.isFinite(at)) {
			if (["user", "assistant", "response_item", "message"].includes(type)) complete = false;
			continue;
		}
		if (at < from || at > to) continue;
		if (harness === "codex") {
			if (type === "turn_context" && modelLabel(payload?.model)) models.add(payload.model);
			if (type === "event_msg" && payload?.type === "token_count" && payload.info?.last_token_usage) {
				spent.set(JSON.stringify(payload.info.total_token_usage ?? timestamp), usage(harness, payload.info.last_token_usage));
			}
			if (type !== "response_item") continue;
			switch (payload?.type) {
				case "message":
					if (payload.phase !== "analysis" && payload.channel !== "analysis") message(payload.role, payload.content, at);
					break;
				case "function_call":
				case "custom_tool_call":
					start(payload.call_id, payload.name, payload.arguments ?? payload.input, at);
					break;
				case "function_call_output":
				case "custom_tool_call_output": {
					const { text, failed } = codexResult(payload);
					finish(payload.call_id, text, failed, at);
					break;
				}
			}
			continue;
		}
		if (harness === "pi" ? type !== "message" : !["user", "assistant"].includes(type)) continue;
		const role = harness === "pi" ? msg?.role : type;
		if (role === "toolResult") {
			finish(msg.toolCallId, msg.content, msg.isError, at);
			continue;
		}
		if (!["user", "assistant"].includes(role) || event.isMeta) continue;
		if (role === "assistant" && modelLabel(msg?.model)) models.add(msg.model);
		if (msg?.usage) spent.set(event.requestId ?? event.id ?? timestamp, usage(harness, msg.usage));
		if (typeof msg?.content === "string") message(role, msg.content, at);
		else
			for (const block of msg?.content ?? []) {
				switch (block.type) {
					case "tool_use":
					case "toolCall":
						start(block.id, block.name, block.input ?? block.arguments, at);
						break;
					case "tool_result":
						finish(block.tool_use_id, block.content, block.is_error, at);
						break;
					case "text":
						message(role, block.text, at);
						break;
				}
			}
	}
	for (const call of calls.values()) if (call.output === undefined) complete = false;
	return { steps, complete, models: [...models], usage: [...spent.values()] };
}

function repetitions(read) {
	const calls = [];
	for (const [trace, { steps }] of read.entries()) {
		for (const step of steps) if (step.kind === "call") calls.push({ trace, step });
	}
	calls.sort((a, b) => a.step.at - b.step.at);
	const seen = new Set();
	let repeatedReads = 0;
	let repeatedCalls = 0;
	let sawRead = false;
	const previous = new Map();
	let changingUntil = -Infinity;
	for (const { trace, step: { at = 0, ms = 0, name, input, file } } of calls) {
		const key = JSON.stringify([trace, name, input]);
		// Reads are local to a trace, but any participant can change the checkout.
		if (!file && !/^(?:glob|grep|search|list_dir)$/i.test(name)) {
			if (previous.get(trace) === key) repeatedCalls++;
			previous.set(trace, key);
			seen.clear();
			changingUntil = Math.max(changingUntil, at + ms);
			continue;
		}
		previous.delete(trace);
		if (at < changingUntil) continue;
		sawRead ||= Boolean(file);
		if (seen.has(key)) {
			repeatedCalls++;
			if (file) repeatedReads++;
		}
		seen.add(key);
	}
	return { repeatedReads: sawRead ? repeatedReads : null, repeatedCalls };
}

export function counts(read, calls) {
	const labels = (values) => [...new Set(values.filter(modelLabel))].sort().slice(0, 12);
	const { repeatedReads, repeatedCalls } = repetitions(read);
	return {
		traces: read.length,
		repeatedReads,
		repeatedCalls: calls.length ? repeatedCalls : null,
		failedCalls: calls.length ? calls.filter(({ error }) => error).length : null,
		harnesses: labels(read.map((row) => row.harness)),
		requestedModels: labels(read.map((row) => row.requestedModel)),
		effectiveModels: labels(read.flatMap((row) => row.models)),
	};
}
