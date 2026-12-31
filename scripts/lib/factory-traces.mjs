/** Fleet selects candidate files. Resolve ownership again here, before
 * turning any text into a study. Older inputs only support Claude discovery. */
import { closeSync, constants, fstatSync, openSync, readSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { timeline } from "./factory-events.mjs";

const MAX_FILE = 16 * 1024 * 1024;
const MAX_FILES = 64;
const MAX_SESSIONS = 32;
const MAX_LINES = 65_536;
const canonical = (path) => {
	try {
		return realpathSync(path);
	} catch {
		return path;
	}
};
const claudeFolder = (cwd) => cwd.replace(/[^A-Za-z0-9]/g, "-");
const piFolder = (cwd) => "--" + cwd.replace(/^[/\\]/, "").replace(/[/\\:]/g, "-") + "--";

function legacyClaude({ home, cwd }) {
	const root = join(home, "projects", claudeFolder(cwd));
	const files = [];
	for (const entry of readdirSync(root, { withFileTypes: true })) {
		if (!entry.isFile() || !entry.name.endsWith(".jsonl")) continue;
		files.push(join(root, entry.name));
		const agents = join(root, basename(entry.name, ".jsonl"), "subagents");
		try {
			for (const name of readdirSync(agents)) if (name.endsWith(".jsonl")) files.push(join(agents, name));
		} catch (error) {
			if (error.code !== "ENOENT") throw error;
		}
		if (files.length > MAX_FILES) throw new Error("too many files");
	}
	return files;
}

function readEvents(file, budget) {
	const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
	try {
		const stat = fstatSync(fd);
		if (!stat.isFile() || stat.size > MAX_FILE || stat.size > budget.left) throw new Error("outside trace budget");
		budget.left -= stat.size;
		const bytes = Buffer.alloc(stat.size);
		if (readSync(fd, bytes, 0, bytes.length, 0) !== bytes.length) throw new Error("partial trace");
		const after = fstatSync(fd);
		if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs) throw new Error("trace changed");
		const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
		const lines = text.split("\n", MAX_LINES + 1);
		if (lines.length > MAX_LINES) throw new Error("too many entries");
		return lines
			.filter((line) => line.trim())
			.map((line) => {
				const event = JSON.parse(line);
				if (!event || typeof event.type !== "string") throw new Error("invalid event");
				return event;
			});
	} finally {
		closeSync(fd);
	}
}

function folder(file, { home, harness, cwd }) {
	if (!isAbsolute(file) || !file.endsWith(".jsonl") || realpathSync(file) !== file) throw new Error("unverified path");
	const parts = relative(realpathSync(home), file).split("/");
	const forms = [cwd, canonical(cwd)];
	if (
		harness === "codex" &&
		parts.length === 5 &&
		parts[0] === "sessions" &&
		/^\d{4}\/\d{2}\/\d{2}$/.test(parts.slice(1, 4).join("/")) &&
		parts[4].startsWith("rollout-")
	)
		return false;
	if (harness === "pi" && parts.length === 3 && parts[0] === "sessions" && forms.map(piFolder).includes(parts[1])) return false;
	if (harness === "claude" && parts[0] === "projects" && forms.map(claudeFolder).includes(parts[1])) {
		if (parts.length === 3) return false;
		if (parts.length === 5 && parts[3] === "subagents") return true;
	}
	throw new Error("unverified source folder");
}

function belongs(events, pane, agent) {
	const first = events[0];
	const matches = (cwd) => typeof cwd === "string" && canonical(cwd) === pane.real;
	if (pane.harness === "codex") {
		if (first?.type !== "session_meta" || !matches(first.payload?.cwd) || first.payload.source === "exec") return false;
		// Directory context persists across the start of a window. A later
		// turn cannot invalidate events from an earlier window.
		let here = true;
		for (const event of events.slice(1)) {
			if (event.type === "session_meta") return false;
			const at = Date.parse(event.timestamp);
			if (at > pane.to) continue;
			if (event.type === "turn_context" && event.payload?.cwd != null) {
				if (!Number.isFinite(at)) return false;
				here = matches(event.payload.cwd);
			}
			if (!here && at >= pane.from) return false;
		}
		return true;
	}
	if (pane.harness === "pi") return first?.type === "session" && matches(first.cwd) && !events.slice(1).some((e) => e.type === "session");
	const firstCwd = events.find((e) => e.cwd)?.cwd;
	return firstCwd ? matches(firstCwd) : pane.legacy || agent;
}

function scopedTimeline(events, pane) {
	if (pane.harness !== "claude") return timeline(events, pane);
	let here = true;
	let cwd;
	const local = events.filter((event) => {
		if (event.cwd && event.cwd !== cwd) {
			cwd = event.cwd;
			here = canonical(cwd) === pane.real;
		}
		return here;
	});
	const trace = timeline(local, pane);
	if (local.length !== events.length) trace.complete = false;
	return trace;
}

function independent(roots) {
	const spans = roots.map(({ steps }) => {
		let from = Infinity;
		let to = -Infinity;
		for (const step of steps) {
			from = Math.min(from, step.at);
			to = Math.max(to, step.at + (step.ms ?? 0));
		}
		return { from, to };
	});
	spans.sort((a, b) => a.from - b.from);
	return spans.every(({ from }, i) => i === 0 || from > spans[i - 1].to);
}

function collect(pane, budget) {
	if (pane.legacy && pane.harness !== "claude") return [];
	const files = pane.legacy ? legacyClaude(pane) : pane.files;
	if (!Array.isArray(files) || !files.length || files.length > MAX_FILES || new Set(files).size !== files.length) return [];
	const roots = [];
	const children = [];
	for (const file of files) {
		const agent = folder(file, pane);
		const events = readEvents(file, budget);
		if (!belongs(events, pane, agent)) return [];
		const trace = scopedTimeline(events, pane);
		if (!trace.steps.length) continue;
		const root = agent ? dirname(dirname(file)) + ".jsonl" : file;
		const item = { ...trace, root, agent, harness: pane.harness, requestedModel: pane.requestedModel };
		if (agent) children.push(item);
		else roots.push(item);
	}
	// A folder can hold multiple sessions. A pane id is not a provider id.
	if (!roots.length || roots.length > pane.expected || (roots.length > 1 && !independent(roots))) return [];
	const parents = new Set(roots.map(({ root }) => root));
	return [...roots, ...children.filter(({ root }) => parents.has(root))];
}

function windowOf(session, legacy) {
	const { harness, cwd } = session;
	const from = legacy && session.from == null ? -Infinity : Date.parse(session.from);
	const to = legacy && session.to == null ? Infinity : Date.parse(session.to);
	const home = legacy ? process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude") : session.home;
	return { harness, cwd, home, legacy, from, to, real: canonical(cwd), files: session.files, requestedModel: session.requestedModel, expected: 1 };
}

// Old clients sent one copy of the order's window for each handover.
function windowsOf(order) {
	const legacy = order.windows === undefined;
	const panes = [];
	for (const session of (legacy ? order.sessions : order.windows).slice(0, MAX_SESSIONS)) {
		const pane = windowOf(session, legacy);
		const same = legacy && pane.harness === "claude" && panes.find((p) =>
			p.harness === pane.harness && p.real === pane.real && p.from === pane.from && p.to === pane.to);
		if (same) same.expected++;
		else panes.push(pane);
	}
	return [order.id, panes];
}

export function prepareTraces(orders) {
	const budget = { left: 128 * 1024 * 1024 };
	const sessions = new Map(orders.map(windowsOf));
	const all = [...sessions.values()].flat();
	// A transcript can span disjoint windows, even in different orders.
	// Resolve every claim before publishing the first digest.
	const claims = new Map();
	for (const pane of all) {
		pane.traces = [];
		const overlaps = all.some(
			(other) => other !== pane && other.real === pane.real && other.harness === pane.harness && other.from <= pane.to && pane.from <= other.to,
		);
		if (overlaps || !(pane.from <= pane.to) || !isAbsolute(pane.cwd)) continue;
		try {
			pane.traces = collect(pane, budget);
		} catch {
			/* Leave an unreadable window out. */
		}
		for (const { root, agent } of pane.traces) {
			if (!agent) claims.set(root, (claims.get(root) ?? 0) + 1);
		}
	}
	return (order) => {
		const read = [];
		const panes = sessions.get(order.id);
		const count = (order.windows ?? order.sessions).length;
		let missing = (order.omittedSessions ?? 0) + Math.max(0, count - MAX_SESSIONS);
		const unread = new Set();
		for (const pane of panes) {
			let absent = pane.expected;
			for (const trace of pane.traces) {
				if (claims.get(trace.root) !== 1) continue;
				if (!trace.agent) absent--;
				read.push({ ...trace, name: trace.harness + " " + (read.length + 1) });
			}
			if (absent > 0) {
				missing += absent;
				unread.add(pane.harness);
			}
		}
		read.sort((a, b) => a.steps[0].at - b.steps[0].at);
		return { read, missing, unread: [...unread], count: count + (order.omittedSessions ?? 0) };
	};
}
