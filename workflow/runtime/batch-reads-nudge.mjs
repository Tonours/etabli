import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, writeSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isReadOnlyBashCommand } from "./read-only-bash.mjs";

export const SAME_TURN_MS = 1000;
export const NUDGE_EVERY = 3;
export const RUN_GAP_MS = 180000;
const TAIL_BYTES = 8192;

const READ_TOOLS = new Set(["Read", "Grep", "Glob"]);
const COMPOUND = /[;&\n]|\|\|/;
const SED_PRINT = /^sed[ \t]+-n[ \t]+(?:'\d+(?:,(?:\d+|\$))?p'|"\d+(?:,\d+)?p")[ \t]+[\w./@+][\w./@+-]*$/;

function maskQuoted(command) {
	let out = "";
	for (let i = 0; i < command.length; i += 1) {
		const ch = command[i];
		if (ch === "\\") {
			out += "E";
			i += 1;
		} else if (ch === "'" || ch === '"') {
			let j = i + 1;
			while (j < command.length && command[j] !== ch) j += ch === '"' && command[j] === "\\" ? 2 : 1;
			out += "Q";
			i = j;
		} else {
			out += ch;
		}
	}
	return out;
}

export function isLoneRead(toolName, toolInput) {
	if (READ_TOOLS.has(toolName)) return true;
	if (toolName !== "Bash") return false;
	const command = (typeof toolInput?.command === "string" ? toolInput.command : "").trim().replace(/^rtk[ \t]+/, "");
	if (!command || COMPOUND.test(maskQuoted(command))) return false;
	return SED_PRINT.test(command) || isReadOnlyBashCommand(command, { allowGitFetch: false });
}

export function clusterTurns(entries) {
	const turns = [];
	const ordered = [...entries].sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
	for (const entry of ordered) {
		const turn = turns[turns.length - 1];
		if (turn && entry.ts - turn.last <= SAME_TURN_MS) {
			turn.last = entry.ts;
			turn.calls.push(entry);
		} else {
			turns.push({ first: entry.ts, last: entry.ts, calls: [entry] });
		}
	}
	return turns;
}

export function nudgeRun(entries, id, nudged = new Set()) {
	const turns = clusterTurns(entries);
	const at = turns.findIndex((turn) => turn.calls[0].id === id);
	if (at < 0 || !turns[at].calls[0].read || turns[at].calls.some((call) => nudged.has(call.id))) return null;
	let run = 0;
	let sinceNudge = Infinity;
	for (let i = at - 1; i >= 0; i -= 1) {
		const { calls, last } = turns[i];
		if (calls.length !== 1 || !calls[0].read || turns[i + 1].first - last > RUN_GAP_MS) break;
		if (nudged.has(calls[0].id) && sinceNudge === Infinity) sinceNudge = at - i;
		run += 1;
	}
	return run >= NUDGE_EVERY && sinceNudge >= NUDGE_EVERY ? { run, key: turns[at - 1].calls[0].id } : null;
}

export function nudgeMessage(run) {
	return `Batch reads: the last ${run} turns were each a single read-only call. When the next reads do not depend on each other, send them together as parallel tool calls in one message, or chain them in one Bash command. Keep going one at a time only when each result decides the next call.`;
}

function parseLog(text) {
	const entries = [];
	const nudged = new Set();
	const markers = [];
	for (const line of text.split("\n")) {
		const [ts, tag, id, key] = line.split(" ");
		const parsed = Number(ts);
		if (!Number.isFinite(parsed) || !id) continue;
		if (tag === "n") {
			if (key === undefined || !markers.some((marker) => marker.key === key)) nudged.add(id);
			markers.push({ id, key });
		} else if (tag === "r" || tag === "o") entries.push({ ts: parsed, read: tag === "r", id });
	}
	return { entries, nudged, markers };
}

function privateDir(dir) {
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const stat = lstatSync(dir);
	const uid = process.getuid?.();
	return stat.isDirectory() && (uid === undefined || stat.uid === uid) && (stat.mode & 0o077) === 0;
}

function openLog(file, flags) {
	const fd = openSync(file, flags | constants.O_APPEND | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
	if (!fstatSync(fd).isFile()) {
		closeSync(fd);
		throw new Error("state log is not a regular file");
	}
	return fd;
}

function append(file, line, readTail = false) {
	const fd = openLog(file, readTail ? constants.O_RDWR | constants.O_CREAT : constants.O_WRONLY);
	try {
		writeSync(fd, line);
		if (!readTail) return "";
		const size = fstatSync(fd).size;
		const start = Math.max(0, size - TAIL_BYTES);
		const buffer = Buffer.alloc(size - start);
		readSync(fd, buffer, 0, buffer.length, start);
		const text = buffer.toString("utf8");
		return start ? text.slice(text.indexOf("\n") + 1) : text;
	} finally {
		closeSync(fd);
	}
}

export function batchReadsNudge(payload, { now = Date.now(), dir = join(tmpdir(), `etabli-batch-reads-${process.getuid?.() ?? "u"}`) } = {}) {
	const sessionId = payload?.session_id;
	if (typeof sessionId !== "string" || !sessionId || typeof payload?.tool_name !== "string") return null;
	if (!privateDir(dir)) return null;
	const id = payload.tool_use_id;
	if (typeof id !== "string" || !/^\S+$/.test(id)) return null;
	const read = isLoneRead(payload.tool_name, payload.tool_input);
	const key = createHash("sha256").update(`${sessionId}\0${payload.agent_id ?? ""}`).digest("hex").slice(0, 24);
	const file = join(dir, `${key}.log`);
	const tail = append(file, `${now} ${read ? "r" : "o"} ${id}\n`, true);
	const first = parseLog(tail);
	const decision = nudgeRun(first.entries, id, first.nudged);
	if (!decision) return null;
	const { run, key: turnKey } = decision;
	const after = parseLog(append(file, `${now} n ${id} ${turnKey}\n`, true));
	if (after.markers.find((marker) => marker.key === turnKey)?.id !== id) return null;
	return { hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: nudgeMessage(run) } };
}
