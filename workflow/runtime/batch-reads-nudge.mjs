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
const QUOTED = /'[^']*'|"(?:[^"\\]|\\.)*"/g;
const COMPOUND = /[;&\n]|\|\|/;
const SED_PRINT = /^sed\s+-n\s+(['"])\d+(?:,(?:\d+|\$))?p\1\s+\S+$/;

export function isLoneRead(toolName, toolInput) {
	if (READ_TOOLS.has(toolName)) return true;
	if (toolName !== "Bash") return false;
	const command = (typeof toolInput?.command === "string" ? toolInput.command : "").trim().replace(/^rtk\s+/, "");
	if (!command || COMPOUND.test(command.replace(QUOTED, "Q"))) return false;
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
	if (at < 0 || !turns[at].calls[0].read) return 0;
	let run = 0;
	let sinceNudge = Infinity;
	for (let i = at - 1; i >= 0; i -= 1) {
		const { calls, last } = turns[i];
		if (calls.length !== 1 || !calls[0].read || turns[i + 1].first - last > RUN_GAP_MS) break;
		if (nudged.has(calls[0].id) && sinceNudge === Infinity) sinceNudge = at - i;
		run += 1;
	}
	return run >= NUDGE_EVERY && sinceNudge >= NUDGE_EVERY ? run : 0;
}

export function nudgeMessage(run) {
	return `Batch reads: the last ${run} turns were each a single read-only call. When the next reads do not depend on each other, send them together as parallel tool calls in one message, or chain them in one Bash command. Keep going one at a time only when each result decides the next call.`;
}

function parseLog(text) {
	const entries = [];
	const nudged = new Set();
	for (const line of text.split("\n")) {
		const [ts, tag, id] = line.split(" ");
		const parsed = Number(ts);
		if (!Number.isFinite(parsed) || !id) continue;
		if (tag === "n") nudged.add(id);
		else if (tag === "r" || tag === "o") entries.push({ ts: parsed, read: tag === "r", id });
	}
	return { entries, nudged };
}

function privateDir(dir) {
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const stat = lstatSync(dir);
	const uid = process.getuid?.();
	return stat.isDirectory() && (uid === undefined || stat.uid === uid) && (stat.mode & 0o077) === 0;
}

function append(file, line) {
	const fd = openSync(file, constants.O_WRONLY | constants.O_APPEND | constants.O_NOFOLLOW);
	try {
		writeSync(fd, line);
	} finally {
		closeSync(fd);
	}
}

function appendAndTail(file, line) {
	const fd = openSync(file, constants.O_RDWR | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, 0o600);
	try {
		writeSync(fd, line);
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
	const id = typeof payload.tool_use_id === "string" && payload.tool_use_id && !/\s/.test(payload.tool_use_id) ? payload.tool_use_id : `pid${process.pid}`;
	const read = isLoneRead(payload.tool_name, payload.tool_input);
	const key = createHash("sha256").update(`${sessionId}\0${payload.agent_id ?? ""}`).digest("hex").slice(0, 24);
	const tail = appendAndTail(join(dir, `${key}.log`), `${now} ${read ? "r" : "o"} ${id}\n`);
	const { entries, nudged } = parseLog(tail);
	const run = nudgeRun(entries, id, nudged);
	if (!run) return null;
	append(join(dir, `${key}.log`), `${now} n ${id}\n`);
	return { hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: nudgeMessage(run) } };
}
