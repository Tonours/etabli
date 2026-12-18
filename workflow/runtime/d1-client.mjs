import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";

export const D1_BREAKER_SYMBOL = Symbol.for("etabli.d1.breaker");
export const D1_STATE_HEADER = "RECENT TOOL TURNS:\n";
export const D1_LOOP_CHOICES = Object.freeze([
	"progressing",
	"spinning",
	"blocked_external",
]);
export const D1_DEFAULT_TIMEOUT_MS = 5000;
export const D1_DEFAULT_MAX_STATE_CHARS = 600;
export const D1_MIN_PROBABILITY = 0.85;
export const D1_MIN_CONFIDENCE = 0.7;

const HARD_OPEN_MS = 120_000;
const SOFT_OPEN_MS = 60_000;
const SOFT_OPEN_THRESHOLD = 2;
const MIN_TIMEOUT_MS = 100;
const MAX_TIMEOUT_MS = 15_000;
const FIELD_CLIP_CHARS = 75;
const MAX_ARGS_DEPTH = 8;
const REDACTED = "[REDACTED]";

const ANSI_ESCAPE_RE = /\x1b\[[0-9;]*[A-Za-z]/g;
const WHITESPACE_RE = /[\r\n\t ]+/g;
const BEARER_BASIC_RE = /\b(Bearer|Basic) (?!\[REDACTED\])([^\s,}\]"']+)/gi;
const TOKEN_SCHEME_RE = /\b(Token) (?!\[REDACTED\])([A-Za-z0-9+/=._~-]{8,})/g;
const BARE_PREFIX_RE =
	/\b(?:sk-[A-Za-z0-9_-]{8,}|gh[po]_[A-Za-z0-9_-]{8,}|github_pat_[A-Za-z0-9_-]{8,}|glpat-[A-Za-z0-9_-]{8,}|xox[abprs]-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16})\b/g;
const ENV_REF_RE = /^\$(?:([A-Za-z_][A-Za-z0-9_]*)|\{([A-Za-z_][A-Za-z0-9_]*)\})$/;
const CAMEL_SECRET_KEY_RE =
	/^(?:[a-z][a-z0-9]*)?(?:api|private|secret|access|auth|signing|client|session)Key$/i;
const SUFFIX_KEY_RE = /^[a-z0-9_]+[_-]key$/i;
const PASS_KEY_RE = /(?:^|[_-])(?:pass|pwd)(?:$|[_-])/i;
const REMOTE_URL_OWNER_RE =
	/^(?:(?:ssh|https?|git):\/\/)?(?:[^@/\s]+@)?[a-z0-9.-]+(?::\d+\/|[:/])([A-Za-z0-9-]+)\/[A-Za-z0-9_./-]+?(?:\.git)?\/?$/i;
const SECRET_CLI_FLAGS = new Set([
	"--password",
	"--passwd",
	"--token",
	"--secret",
	"--api-key",
	"--apikey",
	"--cookie",
	"-b",
]);
const USER_CLI_FLAGS = new Set(["-u", "--user"]);

export const D1_LOOP_QUESTION = Object.freeze({
	loop_state: Object.freeze({
		type: "choice",
		instructions:
			"Given the recent tool calls of this coding agent, classify its current trajectory.",
		criteria: Object.freeze({
			progressing:
				"Making concrete forward progress across files, commands, or tests toward the task goal",
			spinning:
				"Repeating failed or unproductive tool calls, brute-forcing, or stuck in a loop without new progress",
			blocked_external:
				"Recognizing a missing input, environment limit, or contradiction and preparing to stop or report cleanly",
		}),
	}),
});

function getBreakerSlot() {
	const host = globalThis;
	const existing = host[D1_BREAKER_SYMBOL];
	if (
		existing &&
		typeof existing === "object" &&
		typeof existing.openUntilMs === "number" &&
		typeof existing.consecutiveFailures === "number"
	) {
		if (typeof existing.generation !== "number") {
			existing.generation = 0;
		}
		return existing;
	}
	const created = { openUntilMs: 0, consecutiveFailures: 0, generation: 0 };
	host[D1_BREAKER_SYMBOL] = created;
	return created;
}

export function getD1BreakerState() {
	const slot = getBreakerSlot();
	return {
		openUntilMs: slot.openUntilMs,
		consecutiveFailures: slot.consecutiveFailures,
		generation: slot.generation,
	};
}

export function resetD1Breaker() {
	const slot = getBreakerSlot();
	slot.openUntilMs = 0;
	slot.consecutiveFailures = 0;
	slot.generation += 1;
}

function recordHardFailure(nowMs) {
	const slot = getBreakerSlot();
	slot.consecutiveFailures += 1;
	slot.openUntilMs = Math.max(slot.openUntilMs, nowMs + HARD_OPEN_MS);
	slot.generation += 1;
}

function recordSoftFailure(nowMs) {
	const slot = getBreakerSlot();
	slot.consecutiveFailures += 1;
	if (slot.consecutiveFailures >= SOFT_OPEN_THRESHOLD) {
		slot.openUntilMs = Math.max(slot.openUntilMs, nowMs + SOFT_OPEN_MS);
	}
	slot.generation += 1;
}

function recordSuccessIfCurrent(expectedGeneration) {
	const slot = getBreakerSlot();
	if (slot.generation !== expectedGeneration) {
		return;
	}
	slot.consecutiveFailures = 0;
	slot.openUntilMs = 0;
}

function stripKeyWrapper(rawKey) {
	const s = String(rawKey ?? "");
	let start = 0;
	let end = s.length;
	while (start < end && (s[start] === '"' || s[start] === "'" || s[start] === "\\")) {
		start += 1;
	}
	while (end > start && (s[end - 1] === '"' || s[end - 1] === "'" || s[end - 1] === "\\")) {
		end -= 1;
	}
	return s.slice(start, end);
}

function isSecretKey(rawKey) {
	const key = stripKeyWrapper(rawKey);
	if (!key) {
		return false;
	}
	const lower = key.toLowerCase();
	if (
		lower.includes("api_key") ||
		lower.includes("api-key") ||
		lower.includes("apikey") ||
		lower.includes("token") ||
		lower.includes("secret") ||
		lower.includes("password") ||
		lower.includes("passwd") ||
		lower.includes("credential") ||
		lower === "authorization" ||
		lower === "cookie" ||
		lower === "set-cookie" ||
		lower === "aws_access_key_id" ||
		PASS_KEY_RE.test(lower)
	) {
		return true;
	}
	if (SUFFIX_KEY_RE.test(key)) {
		return true;
	}
	return CAMEL_SECRET_KEY_RE.test(key);
}

function isWordChar(code) {
	return (
		(code >= 48 && code <= 57) ||
		(code >= 65 && code <= 90) ||
		(code >= 97 && code <= 122) ||
		code === 95
	);
}

function isKeyChar(code) {
	return isWordChar(code) || code === 45;
}

function isB64UrlChar(code) {
	return isWordChar(code) || code === 45;
}

function isRedactedTokenAt(input, pos) {
	if (!input.startsWith(REDACTED, pos)) {
		return false;
	}
	const after = pos + REDACTED.length;
	if (after >= input.length) {
		return true;
	}
	const c = input[after];
	return (
		c === " " ||
		c === "," ||
		c === "}" ||
		c === "]" ||
		c === ";" ||
		c === '"' ||
		c === "'" ||
		c === ")" ||
		c === "\\"
	);
}

function scanQuotedSpan(input, valStart) {
	const n = input.length;
	let bs = 0;
	while (valStart + bs < n && input[valStart + bs] === "\\") {
		bs += 1;
	}
	const quote = input[valStart + bs];
	if (quote !== '"' && quote !== "'") {
		return -1;
	}
	let i = valStart + bs + 1;
	while (i < n) {
		if (bs === 0) {
			if (input[i] === "\\" && i + 1 < n) {
				i += 2;
				continue;
			}
			if (input[i] === quote) {
				return i + 1;
			}
			i += 1;
		} else if (input[i] === "\\") {
			let run = 0;
			while (i + run < n && input[i + run] === "\\") {
				run += 1;
			}
			if (i + run < n && input[i + run] === quote) {
				if (run === bs || run % (2 * bs + 2) === bs) {
					return i + run + 1;
				}
				i += run + 1;
				continue;
			}
			i += run;
		} else {
			i += 1;
		}
	}
	return n;
}

function scanCookieHeaderValue(input, valStart, quoteChar, quoteBs) {
	const n = input.length;
	let i = valStart;
	while (i < n) {
		const c = input[i];
		if (c === "\r" || c === "\n") {
			break;
		}
		if (quoteChar) {
			if (quoteBs === 0) {
				if (c === "\\" && i + 1 < n) {
					i += 2;
					continue;
				}
				if (c === quoteChar) {
					const afterQuote = i + 1;
					if (
						afterQuote < n &&
						input[afterQuote] !== " " &&
						input[afterQuote] !== ";" &&
						input[afterQuote] !== "&" &&
						input[afterQuote] !== "|" &&
						input[afterQuote] !== ">" &&
						input[afterQuote] !== "<" &&
						input[afterQuote] !== "\r" &&
						input[afterQuote] !== "\n"
					) {
						return scanShellWord(input, afterQuote);
					}
					break;
				}
			} else if (c === "\\") {
				let run = 0;
				while (i + run < n && input[i + run] === "\\") {
					run += 1;
				}
				if (i + run < n && input[i + run] === quoteChar && run === quoteBs) {
					const afterQuote = i + run + 1;
					if (
						afterQuote < n &&
						input[afterQuote] !== " " &&
						input[afterQuote] !== ";" &&
						input[afterQuote] !== "&" &&
						input[afterQuote] !== "|" &&
						input[afterQuote] !== ">" &&
						input[afterQuote] !== "<" &&
						input[afterQuote] !== "," &&
						input[afterQuote] !== "}" &&
						input[afterQuote] !== '"' &&
						input[afterQuote] !== "\r" &&
						input[afterQuote] !== "\n"
					) {
						return scanShellWord(input, afterQuote);
					}
					break;
				}
				i += run;
				continue;
			}
		}
		i += 1;
	}
	return i;
}

function scanValueSpan(input, valStart, cookieContext = null) {
	if (cookieContext) {
		const quotedEnd = scanQuotedSpan(input, valStart);
		if (quotedEnd !== -1) {
			return quotedEnd;
		}
		return scanCookieHeaderValue(input, valStart, cookieContext.quoteChar, cookieContext.quoteBs);
	}
	const quotedEnd = scanQuotedSpan(input, valStart);
	if (quotedEnd !== -1) {
		return quotedEnd;
	}
	const n = input.length;
	let i = valStart;
	while (i < n) {
		if (input.startsWith(REDACTED, i)) {
			i += REDACTED.length;
			continue;
		}
		const c = input[i];
		if (c === " " || c === "," || c === "}" || c === "]" || c === ";" || c === '"' || c === "'") {
			break;
		}
		i += 1;
	}
	return i;
}

function scanShellWord(input, valStart) {
	const n = input.length;
	let i = valStart;
	while (i < n) {
		const c = input[i];
		if (c === " " || c === ";" || c === "&" || c === "|" || c === ">" || c === "<") {
			break;
		}
		if (c === '"' || c === "'") {
			const quotedEnd = scanQuotedSpan(input, i);
			if (quotedEnd !== -1) {
				i = quotedEnd;
				continue;
			}
		}
		if (c === "\\") {
			let bs = 0;
			while (i + bs < n && input[i + bs] === "\\") {
				bs += 1;
			}
			if (i + bs < n && (input[i + bs] === '"' || input[i + bs] === "'")) {
				const quotedEnd = scanQuotedSpan(input, i);
				if (quotedEnd !== -1) {
					i = quotedEnd;
					continue;
				}
			}
			i += bs;
			if (i < n && bs % 2 === 1) {
				i += 1;
			}
			continue;
		}
		i += 1;
	}
	return i;
}

function redactUrlUserinfo(input) {
	const n = input.length;
	let out = "";
	let cursor = 0;
	let pos = input.indexOf("://");
	while (pos !== -1) {
		const start = pos + 3;
		let at = -1;
		let j = start;
		while (j < n) {
			const c = input[j];
			if (
				c === "/" ||
				c === "?" ||
				c === "#" ||
				c === " " ||
				c === "\t" ||
				c === "\n" ||
				c === "\r"
			) {
				break;
			}
			if (c === "@") {
				at = j;
				break;
			}
			j += 1;
		}
		if (at !== -1 && at > start) {
			out += `${input.slice(cursor, start)}${REDACTED}@`;
			cursor = at + 1;
			pos = input.indexOf("://", cursor);
		} else {
			const nextSearch =
				j > start && input[j] === "/" && input[j - 1] === ":" ? j - 1 : Math.max(start, j);
			pos = input.indexOf("://", nextSearch);
		}
	}
	return cursor === 0 ? input : out + input.slice(cursor);
}

function redactJwts(input) {
	const n = input.length;
	let out = "";
	let cursor = 0;
	let pos = input.indexOf("eyJ");
	while (pos !== -1) {
		if (pos > 0 && isWordChar(input.charCodeAt(pos - 1))) {
			pos = input.indexOf("eyJ", pos + 3);
			continue;
		}
		let j = pos;
		let dots = 0;
		let segLen = 0;
		let valid = true;
		while (j < n) {
			const code = input.charCodeAt(j);
			if (isB64UrlChar(code)) {
				segLen += 1;
				j += 1;
			} else if (code === 46 && dots < 2) {
				if (segLen < 10) {
					valid = false;
					break;
				}
				dots += 1;
				segLen = 0;
				j += 1;
			} else {
				break;
			}
		}
		if (valid && dots === 2 && segLen >= 10) {
			out += `${input.slice(cursor, pos)}${REDACTED}`;
			cursor = j;
			pos = input.indexOf("eyJ", j);
		} else {
			pos = input.indexOf("eyJ", Math.max(pos + 3, j));
		}
	}
	return cursor === 0 ? input : out + input.slice(cursor);
}

function isFlagBoundary(input, pos) {
	if (pos === 0) {
		return true;
	}
	const prev = input[pos - 1];
	return prev === " " || prev === '"' || prev === "'" || prev === "(" || prev === "[";
}

function redactCliFlags(input) {
	const n = input.length;
	let out = "";
	let cursor = 0;
	let i = 0;
	while (i < n) {
		if (input[i] !== "-" || !isFlagBoundary(input, i)) {
			i += 1;
			continue;
		}
		let end = i + 1;
		while (end < n && end - i < 20 && isKeyChar(input.charCodeAt(end))) {
			end += 1;
		}
		const flag = input.slice(i, end).toLowerCase();
		const isSecretFlag = SECRET_CLI_FLAGS.has(flag);
		const isUserFlag = USER_CLI_FLAGS.has(flag);
		if (!isSecretFlag && !isUserFlag) {
			i = end;
			continue;
		}
		const sep = input[end];
		if (sep !== " " && sep !== "=") {
			i = end;
			continue;
		}
		const valStart = end + 1;
		if (valStart >= n || isRedactedTokenAt(input, valStart)) {
			i = valStart;
			continue;
		}
		const valEnd = scanShellWord(input, valStart);
		if (valEnd <= valStart) {
			i = end;
			continue;
		}
		if (isUserFlag && !input.slice(valStart, valEnd).includes(":")) {
			i = valEnd;
			continue;
		}
		out += `${input.slice(cursor, valStart)}${REDACTED}`;
		cursor = valEnd;
		i = valEnd;
	}
	return cursor === 0 ? input : out + input.slice(cursor);
}

function redactKeyValues(input) {
	const n = input.length;
	let out = "";
	let cursor = 0;
	let i = 0;
	while (i < n) {
		const ch = input[i];
		if (ch !== ":" && ch !== "=") {
			i += 1;
			continue;
		}
		let keyEnd = i - 1;
		while (keyEnd >= cursor && input[keyEnd] === " ") {
			keyEnd -= 1;
		}
		while (
			keyEnd >= cursor &&
			(input[keyEnd] === '"' || input[keyEnd] === "'" || input[keyEnd] === "\\")
		) {
			keyEnd -= 1;
		}
		let keyStart = keyEnd;
		while (keyStart >= cursor && isKeyChar(input.charCodeAt(keyStart))) {
			keyStart -= 1;
		}
		const candidateKey = input.slice(keyStart + 1, keyEnd + 1);
		if (!isSecretKey(candidateKey)) {
			i += 1;
			continue;
		}
		let valStart = i + 1;
		while (valStart < n && input[valStart] === " ") {
			valStart += 1;
		}
		if (valStart >= n) {
			i += 1;
			continue;
		}
		if (isRedactedTokenAt(input, valStart)) {
			i = valStart + REDACTED.length;
			continue;
		}
		const lowerKey = candidateKey.toLowerCase();
		if (
			lowerKey === "authorization" &&
			/^(?:Bearer|Basic|Token) \[REDACTED\]/i.test(input.slice(valStart, valStart + 20))
		) {
			const matchLen = /^(?:Bearer|Basic|Token) \[REDACTED\]/i.exec(
				input.slice(valStart, valStart + 20),
			)?.[0].length ?? REDACTED.length;
			if (isRedactedTokenAt(input, valStart + matchLen - REDACTED.length)) {
				i = valStart + matchLen;
				continue;
			}
		}
		let cookieContext = null;
		if (lowerKey === "cookie" || lowerKey === "set-cookie") {
			let quoteChar = "";
			let quoteBs = 0;
			if (keyStart >= cursor && (input[keyStart] === '"' || input[keyStart] === "'")) {
				quoteChar = input[keyStart];
				let bsPos = keyStart - 1;
				while (bsPos >= cursor && input[bsPos] === "\\") {
					quoteBs += 1;
					bsPos -= 1;
				}
			}
			cookieContext = { quoteChar, quoteBs };
		}
		const valEnd = scanValueSpan(input, valStart, cookieContext);
		if (valEnd <= valStart) {
			i += 1;
			continue;
		}
		out += `${input.slice(cursor, valStart)}${REDACTED}`;
		cursor = valEnd;
		i = valEnd;
	}
	return cursor === 0 ? input : out + input.slice(cursor);
}

export function sanitizeText(text) {
	const normalized = String(text ?? "")
		.replace(ANSI_ESCAPE_RE, "")
		.replace(WHITESPACE_RE, " ");
	const urlCleaned = redactUrlUserinfo(normalized);
	const cliCleaned = redactCliFlags(urlCleaned);
	const schemeCleaned = cliCleaned
		.replace(BEARER_BASIC_RE, `$1 ${REDACTED}`)
		.replace(TOKEN_SCHEME_RE, `$1 ${REDACTED}`);
	const kvCleaned = redactKeyValues(schemeCleaned);
	const jwtCleaned = redactJwts(kvCleaned);
	return jwtCleaned.replace(BARE_PREFIX_RE, REDACTED).trim();
}

function sanitizeValue(value, depth, seen) {
	if (typeof value === "string") {
		return sanitizeText(value);
	}
	if (value === null || typeof value !== "object") {
		return value;
	}
	if (depth >= MAX_ARGS_DEPTH || seen.has(value)) {
		return "[TRUNCATED]";
	}
	seen.add(value);
	if (Array.isArray(value)) {
		const mapped = [];
		for (let idx = 0; idx < value.length; idx += 1) {
			const item = value[idx];
			mapped.push(sanitizeValue(item, depth + 1, seen));
			if (typeof item === "string" && idx + 1 < value.length) {
				const lower = item.trim().toLowerCase();
				const next = value[idx + 1];
				if (
					SECRET_CLI_FLAGS.has(lower) ||
					(USER_CLI_FLAGS.has(lower) && typeof next === "string" && next.includes(":"))
				) {
					mapped.push(REDACTED);
					idx += 1;
				}
			}
		}
		seen.delete(value);
		return mapped;
	}
	const result = {};
	for (const [key, item] of Object.entries(value)) {
		const cleanKey = sanitizeText(key);
		result[cleanKey] = isSecretKey(key) ? REDACTED : sanitizeValue(item, depth + 1, seen);
	}
	seen.delete(value);
	return result;
}

export function sanitizeArgs(args) {
	try {
		return JSON.stringify(sanitizeValue(args ?? {}, 0, new WeakSet()));
	} catch {
		return sanitizeText(args ?? "");
	}
}

export function clipMiddle(text, max = FIELD_CLIP_CHARS) {
	const value = String(text ?? "");
	if (value.length <= max) {
		return value;
	}
	if (max <= 3) {
		return value.slice(-Math.max(0, max));
	}
	const head = Math.floor((max - 3) / 3);
	const tail = max - 3 - head;
	return `${value.slice(0, head)}...${value.slice(-tail)}`;
}

export function formatLoopState(entries, maxStateChars = D1_DEFAULT_MAX_STATE_CHARS) {
	const parsedLimit = Number(maxStateChars);
	const limit = Math.max(
		D1_STATE_HEADER.length,
		Number.isFinite(parsedLimit) && parsedLimit > 0
			? Math.floor(parsedLimit)
			: D1_DEFAULT_MAX_STATE_CHARS,
	);
	const budget = limit - D1_STATE_HEADER.length;
	if (!Array.isArray(entries) || entries.length === 0 || budget <= 0) {
		return D1_STATE_HEADER;
	}
	const lines = [];
	for (let i = 0; i < entries.length; i += 1) {
		const entry = entries[i];
		if (!entry || typeof entry !== "object") {
			continue;
		}
		const turn = Number.isFinite(entry.turn) ? Math.floor(entry.turn) : i + 1;
		const tool = sanitizeText(entry.tool || "tool");
		const rawArgs =
			typeof entry.args === "string" ? sanitizeText(entry.args) : sanitizeArgs(entry.args);
		const args = clipMiddle(rawArgs, FIELD_CLIP_CHARS);
		const out = clipMiddle(sanitizeText(entry.out), FIELD_CLIP_CHARS);
		const status = entry.isError ? "ERR" : "OK";
		lines.push(`T${turn} ${tool}(${args}) -> ${status}: ${out}`);
	}
	const kept = [];
	let used = 0;
	for (let i = lines.length - 1; i >= 0; i -= 1) {
		const line = lines[i];
		const sep = kept.length > 0 ? 1 : 0;
		if (used + sep + line.length <= budget) {
			kept.unshift(line);
			used += sep + line.length;
		} else if (kept.length === 0) {
			kept.unshift(line.slice(-budget));
			break;
		} else {
			break;
		}
	}
	return `${D1_STATE_HEADER}${kept.join("\n")}`;
}

function statPathKind(targetPath) {
	try {
		const info = statSync(targetPath);
		return info.isDirectory() ? "dir" : "file";
	} catch (error) {
		const code = error && typeof error === "object" && "code" in error ? error.code : null;
		return code === "ENOENT" ? "absent" : "error";
	}
}

function readWorkOrgs(env, homeDir) {
	const configured =
		typeof env?.ETABLI_WORK_ORGS_FILE === "string" && env.ETABLI_WORK_ORGS_FILE.trim()
			? env.ETABLI_WORK_ORGS_FILE.trim()
			: join(homeDir, ".config", "etabli", "work-orgs");
	const kind = statPathKind(configured);
	if (kind === "absent") {
		return { orgs: new Set(), unreadable: false };
	}
	if (kind !== "file") {
		return { orgs: new Set(), unreadable: true };
	}
	try {
		const orgs = new Set(
			readFileSync(configured, "utf8")
				.split(/\r?\n/)
				.map((line) => line.trim())
				.filter((line) => /^[A-Za-z0-9-]+$/.test(line))
				.map((line) => line.toLowerCase()),
		);
		return { orgs, unreadable: false };
	} catch {
		return { orgs: new Set(), unreadable: true };
	}
}

function resolveGitConfigFromDir(gitDir) {
	const commonDirFile = join(gitDir, "commondir");
	const commonKind = statPathKind(commonDirFile);
	if (commonKind !== "absent" && commonKind !== "file") {
		return { kind: "error", path: null };
	}
	let configDir = gitDir;
	if (commonKind === "file") {
		try {
			const rel = readFileSync(commonDirFile, "utf8").trim();
			if (!rel) {
				return { kind: "error", path: null };
			}
			configDir = isAbsolute(rel) ? rel : resolve(gitDir, rel);
		} catch {
			return { kind: "error", path: null };
		}
	}
	const cfgPath = join(configDir, "config");
	const cfgKind = statPathKind(cfgPath);
	if (cfgKind === "file") {
		return { kind: "found", path: cfgPath };
	}
	return { kind: "error", path: null };
}

function resolveGitConfigPath(cwd, env) {
	if (typeof env?.GIT_DIR === "string" && env.GIT_DIR.trim()) {
		const rawGitDir = env.GIT_DIR.trim();
		const gitDir = isAbsolute(rawGitDir) ? rawGitDir : resolve(cwd || ".", rawGitDir);
		return resolveGitConfigFromDir(gitDir);
	}
	if (typeof cwd !== "string" || !cwd.trim()) {
		return { kind: "absent", path: null };
	}
	let dir = resolve(cwd);
	while (true) {
		const marker = join(dir, ".git");
		const kind = statPathKind(marker);
		if (kind === "error") {
			return { kind: "error", path: null };
		}
		if (kind === "dir") {
			return resolveGitConfigFromDir(marker);
		}
		if (kind === "file") {
			let pointer;
			try {
				pointer = readFileSync(marker, "utf8").trim();
			} catch {
				return { kind: "error", path: null };
			}
			const match = /^gitdir:\s*(.+)$/i.exec(pointer);
			if (!match) {
				return { kind: "error", path: null };
			}
			const rawTarget = match[1].trim();
			const gitDir = isAbsolute(rawTarget) ? rawTarget : resolve(dir, rawTarget);
			return resolveGitConfigFromDir(gitDir);
		}
		const parent = dirname(dir);
		if (parent === dir) {
			return { kind: "absent", path: null };
		}
		dir = parent;
	}
}

export function isWorkOrgRepo(cwd, options = {}) {
	const env = options?.env ?? process.env;
	const homeDir = options?.homeDir ?? homedir();
	const { orgs, unreadable } = readWorkOrgs(env, homeDir);
	if (unreadable) {
		return true;
	}
	if (orgs.size === 0) {
		return false;
	}
	if (!cwd || typeof cwd !== "string") {
		return false;
	}
	const resolved = resolveGitConfigPath(cwd, env);
	if (resolved.kind === "absent") {
		return false;
	}
	if (resolved.kind !== "found" || !resolved.path) {
		return true;
	}
	let output = "";
	try {
		output = execFileSync(
			"git",
			["config", "--file", resolved.path, "--includes", "--get-regexp", "^remote\\..*\\.url$"],
			{
				cwd,
				encoding: "utf8",
				timeout: 500,
				stdio: ["ignore", "pipe", "ignore"],
				env: { ...env, GIT_TERMINAL_PROMPT: "0" },
			},
		);
	} catch (error) {
		const status = error && typeof error === "object" && "status" in error ? error.status : null;
		if (status === 1) {
			return false;
		}
		return true;
	}
	for (const line of output.split(/\r?\n/)) {
		const space = line.indexOf(" ");
		if (space < 0) {
			continue;
		}
		const url = line.slice(space + 1).trim();
		const ownerMatch = REMOTE_URL_OWNER_RE.exec(url);
		if (ownerMatch && orgs.has(ownerMatch[1].toLowerCase())) {
			return true;
		}
	}
	return false;
}

function resolveSecretValue(raw, env) {
	if (typeof raw !== "string") {
		return null;
	}
	const trimmed = raw.trim();
	if (!trimmed || trimmed.startsWith("!")) {
		return null;
	}
	const match = ENV_REF_RE.exec(trimmed);
	if (match) {
		const envName = match[1] || match[2];
		const envVal = env?.[envName];
		if (typeof envVal !== "string") {
			return null;
		}
		const resolved = envVal.trim();
		return resolved && !resolved.startsWith("!") ? resolved : null;
	}
	return trimmed;
}

function buildSystemOneEndpoint(rawBaseUrl) {
	if (typeof rawBaseUrl !== "string") {
		return null;
	}
	const trimmed = rawBaseUrl.trim();
	if (!trimmed) {
		return null;
	}
	let parsed;
	try {
		parsed = new URL(trimmed);
	} catch {
		return null;
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
		return null;
	}
	const normalizedBase = `${trimmed.replace(/\/+$/, "")}/`;
	try {
		return new URL("systemone", normalizedBase).toString();
	} catch {
		return null;
	}
}

export function resolveD1Config(options = {}) {
	const env = options?.env ?? process.env;
	const homeDir = options?.homeDir ?? homedir();
	const cwd = options?.cwd;
	if (env?.PI_D1_DISABLED === "1" || env?.PI_D1_NUDGE === "0") {
		return null;
	}
	if (cwd && isWorkOrgRepo(cwd, { env, homeDir })) {
		return null;
	}
	const envBase =
		typeof env?.CLEF_LOCAL_BASE_URL === "string" ? env.CLEF_LOCAL_BASE_URL.trim() : "";
	if (envBase) {
		const endpoint = buildSystemOneEndpoint(envBase);
		const apiKey = resolveSecretValue(env?.CLEF_LOCAL_API_KEY, env);
		if (!endpoint || !apiKey) {
			return null;
		}
		return {
			baseUrl: envBase,
			endpoint,
			apiKey,
			model: "d1-2b",
		};
	}
	const agentDir =
		typeof env?.PI_CODING_AGENT_DIR === "string" && env.PI_CODING_AGENT_DIR.trim()
			? env.PI_CODING_AGENT_DIR.trim()
			: join(homeDir, ".pi", "agent");
	let parsed;
	try {
		parsed = JSON.parse(readFileSync(join(agentDir, "models.json"), "utf8"));
	} catch {
		return null;
	}
	const provider = parsed?.providers?.["clef-local"];
	if (!provider || typeof provider !== "object") {
		return null;
	}
	const endpoint = buildSystemOneEndpoint(provider.baseUrl);
	const apiKey = resolveSecretValue(provider.apiKey, env);
	if (!endpoint || !apiKey) {
		return null;
	}
	let model = "d1-2b";
	if (Array.isArray(provider.models)) {
		const exact = provider.models.find((entry) => entry && entry.id === "d1-2b");
		if (exact?.id) {
			model = exact.id;
		} else if (typeof provider.models[0]?.id === "string" && provider.models[0].id.trim()) {
			model = provider.models[0].id.trim();
		}
	}
	return {
		baseUrl: provider.baseUrl.trim(),
		endpoint,
		apiKey,
		model,
	};
}

export function clampTimeoutMs(timeoutMs) {
	const value = Number(timeoutMs);
	if (!Number.isFinite(value)) {
		return D1_DEFAULT_TIMEOUT_MS;
	}
	return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.floor(value)));
}

function isUnitProbability(value) {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

function parseSystemOneResponse(body) {
	const answer = body?.answers?.loop_state;
	if (!answer || typeof answer !== "object" || answer.type !== "choice") {
		return null;
	}
	const choice = answer.choice;
	if (typeof choice !== "string" || !D1_LOOP_CHOICES.includes(choice)) {
		return null;
	}
	const confidence = answer.confidence;
	if (!isUnitProbability(confidence)) {
		return null;
	}
	const probabilities = answer.probabilities;
	if (!probabilities || typeof probabilities !== "object" || Array.isArray(probabilities)) {
		return null;
	}
	for (const key of D1_LOOP_CHOICES) {
		if (!isUnitProbability(probabilities[key])) {
			return null;
		}
	}
	const probability = probabilities[choice];
	return {
		choice,
		probability,
		confidence,
		probabilities,
	};
}

export async function classifyLoopState(options = {}) {
	const {
		entries,
		config,
		timeoutMs = D1_DEFAULT_TIMEOUT_MS,
		maxStateChars = D1_DEFAULT_MAX_STATE_CHARS,
		signal,
		fetchImpl = fetch,
		now = Date.now,
	} = options || {};
	try {
		if (!config || typeof config.endpoint !== "string" || typeof config.apiKey !== "string") {
			return null;
		}
		if (!Array.isArray(entries) || entries.length === 0) {
			return null;
		}
		if (signal?.aborted) {
			return null;
		}
		const startMs = now();
		const breaker = getBreakerSlot();
		if (breaker.openUntilMs > startMs) {
			return null;
		}
		const startGeneration = breaker.generation;
		const state = formatLoopState(entries, maxStateChars);
		const clampedTimeout = clampTimeoutMs(timeoutMs);
		const timeoutController = new AbortController();
		const timer = setTimeout(() => timeoutController.abort(), clampedTimeout);
		timer.unref?.();
		const combinedSignal = signal
			? AbortSignal.any([timeoutController.signal, signal])
			: timeoutController.signal;
		let response;
		let payload;
		try {
			try {
				response = await fetchImpl(config.endpoint, {
					method: "POST",
					redirect: "error",
					signal: combinedSignal,
					headers: {
						"Content-Type": "application/json",
						Authorization: `Bearer ${config.apiKey}`,
					},
					body: JSON.stringify({
						model: config.model || "d1-2b",
						state,
						questions: D1_LOOP_QUESTION,
					}),
				});
			} catch {
				if (signal?.aborted) {
					return null;
				}
				if (timeoutController.signal.aborted) {
					recordSoftFailure(now());
				} else {
					recordHardFailure(now());
				}
				return null;
			}
			if (signal?.aborted) {
				return null;
			}
			if (response.status === 401 || response.status === 403) {
				recordHardFailure(now());
				return null;
			}
			if (!response.ok) {
				recordSoftFailure(now());
				return null;
			}
			try {
				payload = await response.json();
			} catch {
				if (signal?.aborted) {
					return null;
				}
				recordSoftFailure(now());
				return null;
			}
		} finally {
			clearTimeout(timer);
		}
		if (signal?.aborted) {
			return null;
		}
		const parsed = parseSystemOneResponse(payload);
		if (!parsed) {
			recordSoftFailure(now());
			return null;
		}
		recordSuccessIfCurrent(startGeneration);
		const shouldNudge =
			parsed.choice === "spinning" &&
			parsed.probability >= D1_MIN_PROBABILITY &&
			parsed.confidence >= D1_MIN_CONFIDENCE;
		return {
			...parsed,
			shouldNudge,
			ms: Math.max(0, Math.round(now() - startMs)),
		};
	} catch {
		return null;
	}
}
