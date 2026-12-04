import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const SAME_TURN_MS = 1000;
export const NUDGE_EVERY = 3;
export const RUN_GAP_MS = 180000;
const KEEP = 48;
const MAX_LOG_BYTES = 4096;

const READ_TOOLS = new Set(["Read", "Grep", "Glob"]);
const READ_COMMANDS = new Set(["cat", "head", "tail", "ls", "grep", "rg", "wc", "nl", "jq", "tree", "stat", "file", "fd", "bat", "find", "sed", "git"]);
const READ_GIT = new Set(["show", "diff", "log", "status", "grep", "ls-files", "blame", "rev-parse", "cat-file", "ls-tree", "branch", "tag", "describe"]);
const SHELL_COMPOUND = /[;&<>`\n]|\$\(|\|\|/;

function isReadSegment(segment) {
	const words = segment.trim().replace(/^rtk\s+/, "").split(/\s+/);
	const [command, ...rest] = words;
	if (!READ_COMMANDS.has(command)) return false;
	if (command === "sed") return !rest.some((word) => /^-[a-zA-Z]*i/.test(word) || word.startsWith("--in-place"));
	if (command === "find") return !rest.some((word) => /^-(?:exec|execdir|ok|delete|fprint\w*)$/.test(word));
	if (command !== "git") return true;
	const args = [...rest];
	while (args[0] === "-C" || args[0] === "--no-pager") args.splice(0, args[0] === "-C" ? 2 : 1);
	return READ_GIT.has(args[0]);
}

export function isLoneRead(toolName, toolInput) {
	if (READ_TOOLS.has(toolName)) return true;
	if (toolName !== "Bash") return false;
	const command = typeof toolInput?.command === "string" ? toolInput.command : "";
	if (!command.trim() || SHELL_COMPOUND.test(command)) return false;
	return command.split("|").every(isReadSegment);
}

export function clusterTurns(entries) {
	const turns = [];
	for (const entry of [...entries].sort((a, b) => a.ts - b.ts)) {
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

export function nudgeRun(entries, now) {
	const turns = clusterTurns(entries);
	const current = turns[turns.length - 1];
	if (!current || current.first !== now || !current.calls.some((call) => call.ts === now && call.read)) return 0;
	let run = 0;
	for (let i = turns.length - 2; i >= 0; i -= 1) {
		const { calls, last } = turns[i];
		if (calls.length !== 1 || !calls[0].read || turns[i + 1].first - last > RUN_GAP_MS) break;
		run += 1;
	}
	return run >= NUDGE_EVERY && run % NUDGE_EVERY === 0 ? run : 0;
}

export function nudgeMessage(run) {
	return `Batch reads: the last ${run} turns were each a single read-only call. When the next reads do not depend on each other, send them together as parallel tool calls in one message, or chain them in one Bash command. Keep going one at a time only when each result decides the next call.`;
}

function parseLog(text) {
	const entries = [];
	for (const line of text.split("\n")) {
		const [ts, tag] = line.split(" ");
		const parsed = Number(ts);
		if (Number.isFinite(parsed) && (tag === "r" || tag === "o")) entries.push({ ts: parsed, read: tag === "r" });
	}
	return entries;
}

export function batchReadsNudge(payload, { now = Date.now(), dir = join(tmpdir(), `etabli-batch-reads-${process.getuid?.() ?? "u"}`) } = {}) {
	const sessionId = payload?.session_id;
	if (typeof sessionId !== "string" || !sessionId || typeof payload?.tool_name !== "string") return null;
	const read = isLoneRead(payload.tool_name, payload.tool_input);
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const key = createHash("sha256").update(`${sessionId}\0${payload.agent_id ?? ""}`).digest("hex").slice(0, 24);
	const file = join(dir, `${key}.log`);
	appendFileSync(file, `${now} ${read ? "r" : "o"}\n`);
	let text = readFileSync(file, "utf8");
	let entries = parseLog(text);
	if (text.length > MAX_LOG_BYTES) {
		entries = entries.slice(-KEEP);
		const next = `${file}.${process.pid}`;
		writeFileSync(next, entries.map((entry) => `${entry.ts} ${entry.read ? "r" : "o"}\n`).join(""));
		renameSync(next, file);
	}
	const run = nudgeRun(entries, now);
	if (!run) return null;
	return { hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: nudgeMessage(run) } };
}
