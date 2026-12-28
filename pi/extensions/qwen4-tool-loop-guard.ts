import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { compact, type CodemodeToolDetails, type ExtensionAPI, type ExtensionContext, type ToolResultEvent } from "@earendil-works/pi-coding-agent";

const RECOVERY = "Inspect the tool return structure, change approach, ask a stronger model with scripts/run-reviewer, or hand control back.";
const CODEMODE_HEADER = /^Script completed\nWall time [\d.]+ seconds?\nOutput:\s*$/;
const NO_COMMENTS_RE = /^no-comments: (\S+) adds\b/;
const TOKEN_LIMIT_RE = /hit the output token limit/i;
const SHELL_HEREDOC_CODE_RE = /(?:cat\s+[^|\n]*>|tee\s+)[^\n]*\.(?:ts|tsx|js|jsx|mjs|cjs|py|go|rs|css|html)\b[^\n]*<<|<<\s*['"]?[A-Za-z_]\w*['"]?[^\n]*>\s*[^\s;&|]+\.(?:ts|tsx|js|jsx|mjs|cjs|py|go|rs|css|html)\b/;
const SHELL_WRITE_OP_RE = /(?:>>?|\btee\b|<<|writeFileSync|Bun\.write|fs\.write)/;
const SHELL_BG_OP_RE = /(?:^|[^&>|])&(?![&>])/;
const SHELL_STDIO_CLOSED_RE = /(?:>\/dev\/null\s+2>&1|&>\/dev\/null|2>&1\s*>\/dev\/null|>\s*\S+\s+2>&1)/;

const MAX_PLAN_SNAPSHOT_CHARS = 1800;

async function readPlanSnapshot(cwd: unknown): Promise<string | undefined> {
  if (typeof cwd !== "string" || !cwd) return undefined;
  let content: string;
  try {
    content = await readFile(join(cwd, "PLAN.md"), "utf8");
  } catch {
    return undefined;
  }
  const kept: string[] = [];
  let inStepsOrChecks = false;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^#\s+/.test(trimmed) && kept.length === 0) {
      kept.push(trimmed);
      continue;
    }
    if (/^##\s+/.test(trimmed)) {
      inStepsOrChecks = /^##\s+(?:Steps|Slices|Checks|Acceptance|Review)/i.test(trimmed);
      if (inStepsOrChecks) kept.push(trimmed);
      continue;
    }
    if (
      /^-\s*(?:Status|Branch|Last revised|Tier|Author families)\s*:/i.test(trimmed) ||
      /^###\s+(?:Slice|Step)\b/i.test(trimmed) ||
      /run-reviewer/.test(trimmed) ||
      (inStepsOrChecks && (/\b(?:pending|done|blocked|in_progress)\b/i.test(trimmed) || /^-\s*\[[ xX]\]/.test(trimmed) || /^\|\s*(?:AC-|Slice|Step)/i.test(trimmed)))
    ) {
      kept.push(trimmed);
    }
  }
  if (kept.length === 0) return undefined;
  const body = kept.join("\n").slice(0, MAX_PLAN_SNAPSHOT_CHARS);
  return [
    "## Authoritative PLAN.md State (preserved verbatim)",
    body,
    "Do not invent slices or commands from memory: re-read the next pending slice in PLAN.md before editing, and run run-reviewer with the exact path above before archiving.",
  ].join("\n");
}

const GUARDED_LOCAL_PROVIDERS = new Set(["basalt-local", "basalt-nano"]);
const GUARDED_LOCAL_IDS = new Set([
  "qwen4-35b-a3b-abliterated",
  "muse-glimmer-1.5",
  "mistral-5-nano",
  "inkling-2-mini",
  "gemma-4-26b-a4b",
]);

function isQwen4(ctx: ExtensionContext): boolean {
  const provider = ctx.model?.provider;
  const id = ctx.model?.id;
  return typeof provider === "string" && typeof id === "string" && GUARDED_LOCAL_PROVIDERS.has(provider) && GUARDED_LOCAL_IDS.has(id);
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function bashTargetsDeniedFile(command: string, denied: Set<string>): string | undefined {
  if (!SHELL_WRITE_OP_RE.test(command)) return undefined;
  for (const path of denied) {
    if (command.includes(path) || command.includes(baseName(path))) return path;
  }
  return undefined;
}

function fingerprint(toolName: string, args: unknown): string {
  return JSON.stringify([toolName, args], (_key, value: unknown) => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left < right ? -1 : Number(left > right)));
  });
}

function resultText(event: ToolResultEvent): string {
  return event.content
    .filter((block): block is { type: "text"; text: string } => block.type === "text")
    .map((block) => block.text)
    .join("\n")
    .trim();
}

function isEmptyCodeMode(event: ToolResultEvent, quietBashCalls: number): boolean {
  if (event.toolName !== "codemode" || event.isError) return false;
  const calls = (event.details as CodemodeToolDetails | undefined)?.calls ?? [];
  if (calls.some(({ name, status }) => status === "ok" && (name === "edit" || name === "write"))) return false;
  const [first, ...rest] = event.content;
  const payload = first?.type === "text" && CODEMODE_HEADER.test(first.text) ? rest : event.content;
  const onlyQuietBash = quietBashCalls > 0 && quietBashCalls === calls.length;
  if (onlyQuietBash && payload.every((block) => block.type === "text" && block.text.trim() === "")) return false;
  return payload.every((block) => block.type === "text" && /^(?:\{\s*\}|undefined)?$/.test(block.text.trim()));
}

export default function qwen4ToolLoopGuard(pi: ExtensionAPI): void {
  const quietBashCalls = new Map<string, number>();
  const deniedCommentFiles = new Set<string>();
  let previous: string | undefined;
  let repeated = 0;
  let emptyResults = 0;
  let deniedCommentPath: string | undefined;
  let deniedComments = 0;
  let truncatedCalls = 0;
  let stop: { id: string; reason: string } | undefined;

  function reset() {
    quietBashCalls.clear();
    deniedCommentFiles.clear();
    previous = undefined;
    repeated = 0;
    emptyResults = 0;
    deniedCommentPath = undefined;
    deniedComments = 0;
    truncatedCalls = 0;
    stop = undefined;
  }

  pi.on("session_start", reset);
  pi.on("before_agent_start", reset);
  pi.on("model_select", reset);

  pi.on("session_before_compact", async (event, ctx) => {
    if (!isQwen4(ctx) || !ctx.model) return;
    const auth = await ctx.modelRegistry.getApiKeyAndHeaders(ctx.model);
    if (!auth.ok) return;
    const model = auth.baseUrl ? { ...ctx.model, baseUrl: auth.baseUrl } : ctx.model;
    const headers = auth.headers
      ? Object.fromEntries(
          Object.entries(auth.headers).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
        )
      : undefined;
    const compaction = await compact(
      event.preparation,
      model,
      auth.apiKey,
      headers,
      event.customInstructions,
      event.signal,
      "off",
      undefined,
      auth.env,
    );
    const planSnapshot = await readPlanSnapshot((ctx as { cwd?: unknown }).cwd);
    if (planSnapshot && !compaction.summary.includes("## Authoritative PLAN.md State")) {
      return { compaction: { ...compaction, summary: `${compaction.summary.trimEnd()}\n\n${planSnapshot}` } };
    }
    return { compaction };
  });

  pi.on("tool_execution_start", (event, ctx) => {
    if (!isQwen4(ctx) || event.parentToolCallId || stop) return;
    const current = fingerprint(event.toolName, event.args);
    repeated = current === previous ? repeated + 1 : 1;
    previous = current;
    if (repeated === 3) {
      stop = { id: event.toolCallId, reason: `Qwen4 loop guard blocked a third identical tool call. ${RECOVERY}` };
    }
  });

  pi.on("tool_call", (event, ctx) => {
    if (!isQwen4(ctx) || event.parentToolCallId) return;
    if (stop) return { block: true, reason: stop.reason };
    if (event.toolName === "bash") {
      const command = typeof (event.input as { command?: unknown } | undefined)?.command === "string"
        ? (event.input as { command: string }).command
        : "";
      const deniedPath = bashTargetsDeniedFile(command, deniedCommentFiles);
      if (deniedPath) {
        return {
          block: true,
          reason: `Qwen4 loop guard blocked bash write bypass on ${deniedPath} after a no-comments rejection. Use edit/write without inline comments instead of shell redirection/heredocs.`,
        };
      }
      if (SHELL_HEREDOC_CODE_RE.test(command)) {
        return {
          block: true,
          reason: "Qwen4 loop guard blocked shell heredoc write to a code file. Use targeted edit/write tools without inline comments instead.",
        };
      }
      if (SHELL_BG_OP_RE.test(command) && !SHELL_STDIO_CLOSED_RE.test(command)) {
        return {
          block: true,
          reason: "Qwen4 loop guard blocked backgrounded bash command (`&`) without redirected stdio (`>/dev/null 2>&1`), which hangs the bash tool until timeout. Redirect stdio and kill the PID in a trap, or spawn/stop the server inside a test script.",
        };
      }
    }
  });

  pi.on("tool_result", (event, ctx) => {
    if (!isQwen4(ctx) || stop) return;
    if (event.parentToolCallId) {
      const result = event.structuredContent;
      const quietBash = event.toolName === "bash" && !event.isError && result && typeof result === "object" &&
        "exit_code" in result && result.exit_code === 0 && "output" in result && result.output === "";
      if (quietBash) quietBashCalls.set(event.parentToolCallId, (quietBashCalls.get(event.parentToolCallId) ?? 0) + 1);
      return;
    }
    const text = event.isError ? resultText(event) : "";
    const commentMatch = event.isError ? NO_COMMENTS_RE.exec(text) : null;
    if (commentMatch) {
      const path = commentMatch[1];
      deniedCommentFiles.add(path);
      deniedComments = path === deniedCommentPath ? deniedComments + 1 : 1;
      deniedCommentPath = path;
      if (deniedComments === 3) {
        const reason = `Qwen4 loop guard stopped after three no-comments rejections on ${path}. Delete comments instead of converting them to /// doc comments, or use targeted edit calls. ${RECOVERY}`;
        stop = { id: event.toolCallId, reason };
        return { isError: true, content: [{ type: "text", text: reason }] };
      }
    } else {
      if (!event.isError && (event.toolName === "write" || event.toolName === "edit")) {
        const filePath = (event.input as { path?: unknown } | undefined)?.path;
        if (typeof filePath === "string") {
          for (const entry of deniedCommentFiles) {
            if (entry === filePath || baseName(entry) === baseName(filePath)) deniedCommentFiles.delete(entry);
          }
        }
      }
      deniedCommentPath = undefined;
      deniedComments = 0;
    }
    if (event.isError && TOKEN_LIMIT_RE.test(text)) {
      truncatedCalls += 1;
      if (truncatedCalls === 3) {
        const reason = `Qwen4 loop guard stopped after three output-token-limit truncations. Use targeted edit calls instead of rewriting whole files with write. ${RECOVERY}`;
        stop = { id: event.toolCallId, reason };
        return { isError: true, content: [{ type: "text", text: reason }] };
      }
    } else {
      truncatedCalls = 0;
    }
    emptyResults = isEmptyCodeMode(event, quietBashCalls.get(event.toolCallId) ?? 0) ? emptyResults + 1 : 0;
    if (emptyResults === 3) {
      const reason = `Qwen4 loop guard stopped after three empty Code Mode results. ${RECOVERY}`;
      stop = { id: event.toolCallId, reason };
      return { isError: true, content: [{ type: "text", text: reason }] };
    }
  });

  pi.on("tool_execution_end", (event, ctx) => {
    if (!event.parentToolCallId) quietBashCalls.delete(event.toolCallId);
    if (!stop || event.parentToolCallId || event.toolCallId !== stop.id) return;
    pi.appendEntry("qwen4-loop-guard", { reason: stop.reason });
    if (ctx.hasUI) ctx.ui.notify(stop.reason, "warning");
    ctx.abort();
  });
}
