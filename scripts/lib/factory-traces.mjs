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
		return !events.slice(1).some((e) => e.type === "session_meta" || (e.type === "turn_context" && e.payload?.cwd && !matches(e.payload.cwd)));
	}
	if (pane.harness === "pi") return first?.type === "session" && matches(first.cwd) && !events.slice(1).some((e) => e.type === "session");
	const directories = new Set(events.map((e) => e.cwd).filter(Boolean));
	if (directories.size === 0) return pane.legacy || agent;
	return [...directories].every(matches);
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
		const trace = timeline(events, pane);
		if (!trace.steps.length) continue;
		const root = agent ? basename(dirname(dirname(file))) : basename(file, ".jsonl");
		const item = { ...trace, root, agent, harness: pane.harness, requestedModel: pane.requestedModel };
		if (agent) children.push(item);
		else roots.push(item);
	}
	// A folder can hold multiple sessions. A pane id is not a provider id.
	if (roots.length !== 1) return [];
	return [...roots, ...children.filter(({ root }) => root === roots[0].root)];
}

function windowOf(session, legacy) {
	const { harness, cwd } = session;
	const from = legacy && session.from == null ? -Infinity : Date.parse(session.from);
	const to = legacy && session.to == null ? Infinity : Date.parse(session.to);
	const home = legacy ? process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude") : session.home;
	return { harness, cwd, home, legacy, from, to, real: canonical(cwd), files: session.files, requestedModel: session.requestedModel };
}

export function prepareTraces(orders) {
	const budget = { left: 128 * 1024 * 1024 };
	const sessions = new Map(
		orders.map((order) => {
			const legacy = order.windows === undefined;
			const list = legacy ? order.sessions : order.windows;
			const panes = list.slice(0, MAX_SESSIONS).map((pane) => windowOf(pane, legacy));
			return [order.id, panes];
		}),
	);
	const all = [...sessions.values()].flat();
	return (order) => {
		const read = [];
		const panes = sessions.get(order.id);
		const count = (order.windows ?? order.sessions).length;
		let missing = (order.omittedSessions ?? 0) + count - panes.length;
		const unread = new Set();
		for (const pane of panes) {
			let found = [];
			const overlaps = all.some(
				(other) => other !== pane && other.real === pane.real && other.harness === pane.harness && other.from <= pane.to && pane.from <= other.to,
			);
			if (!overlaps && pane.from <= pane.to && isAbsolute(pane.cwd)) {
				try {
					found = collect(pane, budget);
				} catch {
					/* Leave an unreadable window out. */
				}
			}
			if (!found.length) {
				missing++;
				unread.add(pane.harness);
			}
			for (const trace of found) read.push({ ...trace, name: trace.harness + " " + (read.length + 1) });
		}
		read.sort((a, b) => a.steps[0].at - b.steps[0].at);
		return { read, missing, unread: [...unread], count: count + (order.omittedSessions ?? 0) };
	};
}
