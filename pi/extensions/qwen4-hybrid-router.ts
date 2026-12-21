import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { spawn, type ChildProcess } from "node:child_process";
import { accessSync, constants as fsConstants, existsSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { fileURLToPath } from "node:url";
import { isWorkOrgRepo } from "../../workflow/runtime/d1-client.mjs";

export type HybridRouteMode = "plan-implement" | "plan-loop" | "review" | "adversary";

export interface RouteDecision {
	route: boolean;
	mode: HybridRouteMode | null;
	reason: string;
}

const WORKFLOW_CMD_RE =
	/^\s*\/(?:skill:)?(plan-implement|plan-loop|review|adversary)(?=\s|$)/i;
const HYBRID_KEYWORD_RE = /\b(?:qwen4?|hybride?|sota)\b/i;

const MAX_STDOUT_BYTES = 512 * 1024;
const MAX_STDERR_BYTES = 64 * 1024;
const DEFAULT_DISPATCH_TIMEOUT_MS = 630_000;
const KILL_GRACE_MS = 1200;

const GIT_OVERRIDE_VARS = [
	"GIT_DIR",
	"GIT_WORK_TREE",
	"GIT_COMMON_DIR",
	"GIT_INDEX_FILE",
	"GIT_CONFIG_PARAMETERS",
	"GIT_CONFIG_COUNT",
	"GIT_CONFIG_GLOBAL",
	"GIT_CONFIG_SYSTEM",
];

function stripGitEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
	const clean: NodeJS.ProcessEnv = { ...env };
	for (const k of GIT_OVERRIDE_VARS) delete clean[k];
	return clean;
}

function isTargetWorkOrg(cwd: string, env: NodeJS.ProcessEnv, homeDir?: string): boolean {
	let realCwd: string;
	try {
		realCwd = realpathSync.native(cwd);
	} catch {
		return true;
	}
	const cleanEnv = stripGitEnv(env);
	if (isWorkOrgRepo(cwd, { env, homeDir })) return true;
	if (isWorkOrgRepo(cwd, { env: cleanEnv, homeDir })) return true;
	if (realCwd !== cwd) {
		if (isWorkOrgRepo(realCwd, { env, homeDir })) return true;
		if (isWorkOrgRepo(realCwd, { env: cleanEnv, homeDir })) return true;
	}
	return false;
}

export function isQwenModel(model: { id?: string; provider?: string } | undefined): boolean {
	if (!model) return false;
	const id = (model.id ?? "").toLowerCase();
	const provider = (model.provider ?? "").toLowerCase();
	return id.includes("qwen") || provider === "basalt-local";
}

export function shouldRouteToSotaHybrid(input: {
	model?: { id?: string; provider?: string };
	text: string;
	cwd: string;
	env?: NodeJS.ProcessEnv;
	homeDir?: string;
}): RouteDecision {
	const env = input.env ?? process.env;
	if (env.PI_HYBRID_ROUTER === "0") {
		return { route: false, mode: null, reason: "opt_out" };
	}
	if (!isQwenModel(input.model)) {
		return { route: false, mode: null, reason: "not_qwen_model" };
	}
	const cmdMatch = WORKFLOW_CMD_RE.exec(input.text ?? "");
	if (!cmdMatch) {
		return { route: false, mode: null, reason: "not_routed_workflow" };
	}
	if (!HYBRID_KEYWORD_RE.test(input.text ?? "")) {
		return { route: false, mode: null, reason: "no_hybrid_keyword" };
	}
	if (isTargetWorkOrg(input.cwd, env, input.homeDir)) {
		return { route: false, mode: null, reason: "work_org_disabled" };
	}
	const mode = cmdMatch[1].toLowerCase() as HybridRouteMode;
	return { route: true, mode, reason: "matched" };
}

function validateExecutableFile(rawPath: string): { path: string | null; error?: string } {
	if (!isAbsolute(rawPath)) {
		return { path: null, error: `must be an absolute path: ${rawPath}` };
	}
	let real: string;
	try {
		real = realpathSync(rawPath);
	} catch {
		return { path: null, error: `target does not exist: ${rawPath}` };
	}
	let st;
	try {
		st = statSync(real);
	} catch {
		return { path: null, error: `cannot stat target: ${rawPath}` };
	}
	if (!st.isFile()) {
		return { path: null, error: `not a regular file: ${rawPath}` };
	}
	try {
		accessSync(real, fsConstants.X_OK);
	} catch {
		return { path: null, error: `not executable: ${rawPath}` };
	}
	return { path: real };
}

export function resolveDispatcherPath(
	env: NodeJS.ProcessEnv = process.env,
): { path: string | null; error?: string } {
	const override = env.ETABLI_HYBRID_DISPATCH_BIN;
	if (override !== undefined && override !== "") {
		return validateExecutableFile(override);
	}
	try {
		const selfReal = realpathSync(fileURLToPath(import.meta.url));
		const repoScript = join(dirname(dirname(dirname(selfReal))), "scripts", "hybrid-sota-dispatch");
		if (existsSync(repoScript)) {
			const checked = validateExecutableFile(repoScript);
			if (checked.path) return checked;
		}
	} catch {}
	const homeScript = join(homedir(), ".pi", "scripts", "hybrid-sota-dispatch");
	if (existsSync(homeScript)) {
		const checked = validateExecutableFile(homeScript);
		if (checked.path) return checked;
	}
	return { path: null, error: "hybrid-sota-dispatch not found" };
}

function killGroup(pid: number, sig: NodeJS.Signals): void {
	if (!pid || pid <= 0) return;
	try {
		process.kill(-pid, sig);
	} catch {
		try {
			process.kill(pid, sig);
		} catch {}
	}
}

function isGroupAlive(pid: number): boolean {
	if (!pid || pid <= 0) return false;
	try {
		process.kill(-pid, 0);
		return true;
	} catch (err: any) {
		if (err && err.code === "EPERM") return true;
		try {
			process.kill(pid, 0);
			return true;
		} catch (e2: any) {
			return Boolean(e2 && e2.code === "EPERM");
		}
	}
}

function sleep(ms: number): Promise<void> {
	return new Promise((r) => setTimeout(r, ms));
}

async function terminateGroup(pid: number, graceMs = KILL_GRACE_MS): Promise<void> {
	if (!pid || pid <= 0 || !isGroupAlive(pid)) return;
	killGroup(pid, "SIGTERM");
	const dl = Date.now() + graceMs;
	while (Date.now() < dl) {
		if (!isGroupAlive(pid)) return;
		await sleep(30);
	}
	if (isGroupAlive(pid)) {
		killGroup(pid, "SIGKILL");
		const kdl = Date.now() + 500;
		while (Date.now() < kdl && isGroupAlive(pid)) {
			await sleep(25);
		}
	}
}

function appendBoundedUtf8(prev: string, chunk: string, maxBytes: number): { text: string; truncated: boolean } {
	const combined = prev + chunk;
	const buf = Buffer.from(combined, "utf8");
	if (buf.length <= maxBytes) return { text: combined, truncated: false };
	let start = buf.length - maxBytes;
	while (start < buf.length && (buf[start] & 0xc0) === 0x80) start++;
	return { text: buf.subarray(start).toString("utf8"), truncated: true };
}

function resolveRouterTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
	const raw = env.ETABLI_HYBRID_ROUTER_TIMEOUT_MS;
	if (raw && /^\d+$/.test(raw.trim())) {
		const val = Number(raw.trim());
		if (val >= 500 && val <= 3_600_000) return val;
	}
	return DEFAULT_DISPATCH_TIMEOUT_MS;
}

function runDispatcher(
	dispatcherPath: string,
	mode: HybridRouteMode,
	prompt: string,
	cwd: string,
	activeChildren: Set<ChildProcess>,
	isShutdown: () => boolean,
): Promise<{ ok: boolean; runner?: string; model?: string; effort?: string; output: string }> {
	return new Promise((resolveRun) => {
		if (isShutdown()) {
			resolveRun({ ok: false, output: "Session shut down before SOTA dispatch." });
			return;
		}
		const child = spawn(
			process.execPath,
			[dispatcherPath, "--mode", mode, "--cwd", cwd, "--prompt-stdin", "--json"],
			{
				cwd,
				env: process.env,
				detached: true,
				stdio: ["pipe", "pipe", "pipe"],
			},
		);
		const pid = child.pid ?? 0;
		activeChildren.add(child);

		child.stdin?.on("error", () => {});
		child.stdin?.end(prompt, "utf8");

		const outDec = new StringDecoder("utf8");
		const errDec = new StringDecoder("utf8");
		let stdout = "";
		let stderr = "";
		let stdoutTruncated = false;
		let timedOut = false;
		let settled = false;

		const finish = async (code: number | null, errMsg?: string) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			try {
				child.stdout?.destroy();
				child.stderr?.destroy();
			} catch {}
			if (pid > 0 && isGroupAlive(pid)) {
				await terminateGroup(pid, KILL_GRACE_MS);
			}
			activeChildren.delete(child);

			const remOut = outDec.end();
			const remErr = errDec.end();
			if (remOut) {
				const r = appendBoundedUtf8(stdout, remOut, MAX_STDOUT_BYTES);
				stdout = r.text;
				stdoutTruncated = stdoutTruncated || r.truncated;
			}
			if (remErr) {
				stderr = appendBoundedUtf8(stderr, remErr, MAX_STDERR_BYTES).text;
			}

			if (errMsg) {
				resolveRun({ ok: false, output: errMsg });
				return;
			}
			if (timedOut) {
				resolveRun({ ok: false, output: "hybrid-sota-dispatch timed out." });
				return;
			}
			if (stdoutTruncated) {
				resolveRun({ ok: false, output: "hybrid-sota-dispatch output exceeded 512 KB cap (truncated JSON)." });
				return;
			}
			try {
				const parsed = JSON.parse(stdout) as Record<string, unknown>;
				const validSchema =
					parsed &&
					typeof parsed === "object" &&
					typeof parsed.exitCode === "number" &&
					typeof parsed.stdout === "string" &&
					typeof parsed.stderr === "string" &&
					(parsed.timedOut === undefined || typeof parsed.timedOut === "boolean") &&
					(parsed.spawnError === undefined || parsed.spawnError === null || typeof parsed.spawnError === "string");
				if (!validSchema) {
					resolveRun({ ok: false, output: "hybrid-sota-dispatch returned invalid JSON payload." });
					return;
				}
				const succeeded =
					code === 0 &&
					parsed.exitCode === 0 &&
					parsed.timedOut !== true &&
					(parsed.spawnError === undefined || parsed.spawnError === null);
				const body = ((parsed.stdout as string) || (parsed.stderr as string) || "").trim();
				resolveRun({
					ok: succeeded,
					runner: typeof parsed.runner === "string" ? parsed.runner : undefined,
					model: typeof parsed.model === "string" ? parsed.model : undefined,
					effort: typeof parsed.effort === "string" ? parsed.effort : undefined,
					output:
						body ||
						(parsed.timedOut === true
							? "SOTA dispatch timed out."
							: `SOTA dispatch finished with exit ${parsed.exitCode}.`),
				});
			} catch {
				const fallback = (stderr || stdout).trim();
				resolveRun({
					ok: false,
					output: `hybrid-sota-dispatch returned invalid JSON (exit ${code ?? 1})${fallback ? `: ${fallback.slice(0, 400)}` : "."}`,
				});
			}
		};

		const timer = setTimeout(() => {
			timedOut = true;
			void finish(124);
		}, resolveRouterTimeoutMs());
		timer.unref();

		child.stdout?.on("data", (buf: Buffer) => {
			const s = outDec.write(buf);
			if (s) {
				const r = appendBoundedUtf8(stdout, s, MAX_STDOUT_BYTES);
				stdout = r.text;
				stdoutTruncated = stdoutTruncated || r.truncated;
			}
		});
		child.stderr?.on("data", (buf: Buffer) => {
			const s = errDec.write(buf);
			if (s) stderr = appendBoundedUtf8(stderr, s, MAX_STDERR_BYTES).text;
		});
		child.on("error", (err) => {
			void finish(127, `hybrid-sota-dispatch spawn error: ${err.message}`);
		});
		child.on("close", (code) => {
			void finish(code);
		});
	});
}

export default function register(pi: ExtensionAPI): void {
	const activeChildren = new Set<ChildProcess>();
	let shutdown = false;

	const publish = (
		mode: HybridRouteMode,
		ok: boolean,
		content: string,
		meta: { runner?: string; model?: string; effort?: string } = {},
	) => {
		if (shutdown) return;
		try {
			pi.appendEntry("qwen4-hybrid-route", {
				mode,
				ok,
				runner: meta.runner ?? null,
				model: meta.model ?? null,
				effort: meta.effort ?? null,
			});
		} catch {}
		try {
			pi.sendMessage(
				{
					customType: "qwen4-hybrid-route",
					content,
					display: true,
				},
				{ triggerTurn: false },
			);
		} catch {}
	};

	pi.on("session_shutdown", () => {
		shutdown = true;
		for (const child of activeChildren) {
			if (child.pid) void terminateGroup(child.pid, KILL_GRACE_MS);
		}
		activeChildren.clear();
	});

	pi.on("input", async (event, ctx: ExtensionContext) => {
		if (event.source === "extension" || shutdown) return { action: "continue" };
		const decision = shouldRouteToSotaHybrid({
			model: ctx.model,
			text: event.text,
			cwd: ctx.cwd,
		});
		if (!decision.route || !decision.mode) {
			return { action: "continue" };
		}

		// Once matched, NEVER throw or fall back to Qwen as hybrid parent (ADR-0066/0068).
		try {
			if (Array.isArray(event.images) && event.images.length > 0) {
				publish(
					decision.mode,
					false,
					`[hybrid-sota-route] Refused /${decision.mode}: attached image(s) cannot be forwarded to SOTA CLI. Run this request directly in a SOTA session or retry without images.`,
				);
				return { action: "handled" };
			}

			const resolved = resolveDispatcherPath();
			if (!resolved.path) {
				try {
					ctx.ui.notify(`SOTA hybrid handoff blocked: ${resolved.error ?? "dispatcher missing"}`, "error");
				} catch {}
				publish(
					decision.mode,
					false,
					`[hybrid-sota-route] Blocked /${decision.mode}: ${resolved.error ?? "hybrid-sota-dispatch not found"}. Refused to fall back to local Qwen as hybrid parent.`,
				);
				return { action: "handled" };
			}

			if (activeChildren.size > 0) {
				publish(
					decision.mode,
					false,
					`[hybrid-sota-route] Blocked /${decision.mode}: another SOTA hybrid dispatch is already running in this session. Wait for it to finish before starting a second one.`,
				);
				return { action: "handled" };
			}

			try {
				ctx.ui.notify(
					`Routing /${decision.mode} to SOTA hybrid parent (Opus 5.6 high / Astra medium / Neon high)...`,
					"info",
				);
			} catch {}

			const result = await runDispatcher(
				resolved.path,
				decision.mode,
				event.text,
				ctx.cwd,
				activeChildren,
				() => shutdown,
			);

			if (shutdown) return { action: "handled" };

			const header = result.model
				? `[hybrid-sota-route] /${decision.mode} executed by ${result.runner}/${result.model} (${result.effort ?? "default"})`
				: `[hybrid-sota-route] /${decision.mode} (${result.ok ? "ok" : "failed"})`;

			publish(decision.mode, result.ok, `${header}\n\n${result.output}`, {
				runner: result.runner,
				model: result.model,
				effort: result.effort,
			});
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			publish(
				decision.mode,
				false,
				`[hybrid-sota-route] Internal error while routing /${decision.mode}: ${msg}. Refused to fall back to local Qwen.`,
			);
		}
		return { action: "handled" };
	});
}
