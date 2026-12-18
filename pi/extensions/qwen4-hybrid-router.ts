import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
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
	if (isWorkOrgRepo(input.cwd, { env, homeDir: input.homeDir })) {
		return { route: false, mode: null, reason: "work_org_disabled" };
	}
	const mode = cmdMatch[1].toLowerCase() as HybridRouteMode;
	return { route: true, mode, reason: "matched" };
}

export function resolveDispatcherPath(env: NodeJS.ProcessEnv = process.env): string | null {
	if (env.ETABLI_HYBRID_DISPATCH_BIN && existsSync(env.ETABLI_HYBRID_DISPATCH_BIN)) {
		return env.ETABLI_HYBRID_DISPATCH_BIN;
	}
	try {
		const selfReal = realpathSync(fileURLToPath(import.meta.url));
		const repoScript = join(dirname(dirname(dirname(selfReal))), "scripts", "hybrid-sota-dispatch");
		if (existsSync(repoScript)) return repoScript;
	} catch {}
	const homeScript = join(homedir(), ".pi", "scripts", "hybrid-sota-dispatch");
	if (existsSync(homeScript)) return homeScript;
	return null;
}

function runDispatcher(
	dispatcherPath: string,
	mode: HybridRouteMode,
	prompt: string,
	cwd: string,
	onChild: (child: ChildProcess | null) => void,
): Promise<{ ok: boolean; runner?: string; model?: string; effort?: string; output: string }> {
	return new Promise((resolveRun) => {
		const child = spawn(
			process.execPath,
			[dispatcherPath, "--mode", mode, "--cwd", cwd, "--prompt", prompt, "--json"],
			{
				cwd,
				env: process.env,
				stdio: ["ignore", "pipe", "pipe"],
			},
		);
		onChild(child);
		let stdout = "";
		let stderr = "";
		child.stdout.on("data", (d: Buffer) => {
			stdout += d.toString("utf8");
		});
		child.stderr.on("data", (d: Buffer) => {
			stderr += d.toString("utf8");
		});
		child.on("error", (err) => {
			onChild(null);
			resolveRun({ ok: false, output: `hybrid-sota-dispatch spawn error: ${err.message}` });
		});
		child.on("close", (code) => {
			onChild(null);
			try {
				const parsed = JSON.parse(stdout) as {
					runner?: string;
					model?: string;
					effort?: string;
					stdout?: string;
					stderr?: string;
					exitCode?: number;
				};
				const body = (parsed.stdout || parsed.stderr || "").trim();
				resolveRun({
					ok: code === 0 && parsed.exitCode === 0,
					runner: parsed.runner,
					model: parsed.model,
					effort: parsed.effort,
					output: body || `SOTA dispatch finished with exit ${code}.`,
				});
			} catch {
				const fallback = (stdout || stderr).trim();
				resolveRun({
					ok: code === 0,
					output: fallback || `hybrid-sota-dispatch exited with code ${code ?? 1}.`,
				});
			}
		});
	});
}

export default function register(pi: ExtensionAPI): void {
	let activeChild: ChildProcess | null = null;

	const stopActive = () => {
		if (!activeChild) return;
		try {
			activeChild.kill("SIGTERM");
		} catch {}
		activeChild = null;
	};

	pi.on("session_shutdown", () => {
		stopActive();
	});

	pi.on("input", async (event, ctx: ExtensionContext) => {
		if (event.source === "extension") return { action: "continue" };
		const decision = shouldRouteToSotaHybrid({
			model: ctx.model,
			text: event.text,
			cwd: ctx.cwd,
		});
		if (!decision.route || !decision.mode) {
			return { action: "continue" };
		}

		const dispatcher = resolveDispatcherPath();
		if (!dispatcher) {
			ctx.ui.notify(
				"hybrid-sota-dispatch not found; continuing without SOTA handoff.",
				"warning",
			);
			return { action: "continue" };
		}

		ctx.ui.notify(
			`Routing /${decision.mode} to SOTA hybrid parent (Opus 5.5 high / Astra medium / Neon high)...`,
			"info",
		);

		const result = await runDispatcher(
			dispatcher,
			decision.mode,
			event.text,
			ctx.cwd,
			(c) => {
				activeChild = c;
			},
		);

		const header = result.model
			? `[hybrid-sota-route] /${decision.mode} executed by ${result.runner}/${result.model} (${result.effort ?? "default"})`
			: `[hybrid-sota-route] /${decision.mode} (${result.ok ? "ok" : "failed"})`;

		pi.appendEntry("qwen4-hybrid-route", {
			mode: decision.mode,
			ok: result.ok,
			runner: result.runner ?? null,
			model: result.model ?? null,
			effort: result.effort ?? null,
		});
		pi.sendMessage(
			{
				customType: "qwen4-hybrid-route",
				content: `${header}\n\n${result.output}`,
				display: true,
			},
			{ triggerTurn: false },
		);

		return { action: "handled" };
	});
}
