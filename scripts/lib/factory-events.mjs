/** Normalize only public messages, tool inputs and results. Model thinking,
 * system prompts, metadata and local filenames stay out of the digest. */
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
const modelLabel = (label) => typeof label === "string" && /^[a-zA-Z0-9._:/-]{1,120}$/.test(label);

function usage(harness, data) {
	const pi = harness === "pi";
	const input = pi ? data.input : data.input_tokens;
	const output = pi ? data.output : data.output_tokens;
	const cached = (pi ? data.cacheRead : harness === "codex" ? data.cached_input_tokens : data.cache_read_input_tokens) ?? 0;
	const writes = (pi ? data.cacheWrite : data.cache_creation_input_tokens) ?? 0;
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
		const call = { at, kind: "call", name, input: JSON.stringify(input), file: typeof path === "string" ? path : undefined };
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
					const failed = payload.status === "failed" || payload.is_error || /^Process exited with code [1-9]\d*/m.test(textOf(payload.output));
					finish(payload.call_id, payload.output, failed, at);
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

function repeated(keys) {
	return keys.length - new Set(keys).size;
}

export function counts(read, calls, complete) {
	const labels = (values) => [...new Set(values.filter(modelLabel))].sort().slice(0, 12);
	return {
		traces: read.length,
		complete,
		repeatedReads: repeated(calls.map(({ file }) => file).filter(Boolean)),
		repeatedCalls: repeated(calls.map(({ name, input }) => JSON.stringify([name, input]))),
		failedCalls: calls.filter(({ error }) => error).length,
		harnesses: labels(read.map((row) => row.harness)),
		requestedModels: labels(read.map((row) => row.requestedModel)),
		effectiveModels: labels(read.flatMap((row) => row.models)),
	};
}
