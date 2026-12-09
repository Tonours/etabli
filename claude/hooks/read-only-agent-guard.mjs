#!/usr/bin/env node
import { readFileSync } from "node:fs";

const RTK_PASSTHROUGH = /^rtk[ \t]+(?:proxy|bypass)[ \t]+(?=[^\s-])/;
const RTK_FILTER = /^rtk[ \t]+(?=(?:git|gh|ls|wc)(?:\s|$))/;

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
	let readOnly = false;
	try {
		const passthrough = RTK_PASSTHROUGH.test(command);
		readOnly = isReadOnlyBashCommand(command.replace(passthrough ? RTK_PASSTHROUGH : RTK_FILTER, ""), { allowGitFetch: !passthrough });
	} catch {
		readOnly = false;
	}
	if (!readOnly) {
		deny(
			"This agent is read-only. Use Read, rg or grep, sed -n N,Mp, or another proven read-only Bash/Git command; return to the parent for mutations and validation runs.",
		);
	}
}
