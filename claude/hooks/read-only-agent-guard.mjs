#!/usr/bin/env node
import { readFileSync } from "node:fs";

function readInput() {
	try {
		return JSON.parse(readFileSync(0, "utf8") || "{}") || {};
	} catch (error) {
		process.stderr.write(`read-only-agent-guard: unreadable hook input (${error?.message ?? error}); Bash stays blocked for this read-only agent.\n`);
		process.exit(2);
	}
}

function deny(reason) {
	process.stdout.write(
		`${JSON.stringify({
			hookSpecificOutput: {
				hookEventName: "PreToolUse",
				permissionDecision: "deny",
				permissionDecisionReason: reason,
			},
		})}\n`,
	);
}

const input = readInput();
const toolName = input.tool_name || input.toolName || "";
const toolInput = input.tool_input || input.input || {};
const command = String(toolInput.command || toolInput.cmd || "");

if (toolName === "Bash" && command !== "") {
	let isReadOnlyBashCommand;
	try {
		({ isReadOnlyBashCommand } = await import("../../workflow/runtime/read-only-bash.mjs"));
	} catch (error) {
		deny(
			`read-only-agent-guard failed (${error?.message ?? error}); Bash stays blocked for this read-only agent. Repair the Etabli install with scripts/deploy-agent-workflow --apply from the etabli checkout.`,
		);
		process.exit(0);
	}
	if (!isReadOnlyBashCommand(command)) {
		deny(
			"This agent is read-only and the guard could not prove that this command only reads. Use Read, rg or grep, sed -n N,Mp, or a Git read. Pipes, for loops, $(...), 2>/dev/null and one-letter variables set in the command pass; if, while, subshells, here-docs, other variables, other redirections and unlisted programs do not. For mutations and validation runs, return to the parent.",
		);
	}
}
