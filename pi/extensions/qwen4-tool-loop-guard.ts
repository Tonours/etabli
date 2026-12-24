import type { CodemodeToolDetails, ExtensionAPI, ExtensionContext, ToolResultEvent } from "@earendil-works/pi-coding-agent";

const RECOVERY = "Inspect the tool return structure, change approach, ask a stronger model with scripts/run-reviewer, or hand control back.";
const CODEMODE_HEADER = /^Script completed\nWall time [\d.]+ seconds?\nOutput:\s*$/;

function isQwen4(ctx: ExtensionContext): boolean {
  return ctx.model?.provider === "basalt-local" && ctx.model.id === "qwen4-35b-a3b-abliterated";
}

function fingerprint(toolName: string, args: unknown): string {
  return JSON.stringify([toolName, args], (_key, value: unknown) => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left < right ? -1 : Number(left > right)));
  });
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
  let previous: string | undefined;
  let repeated = 0;
  let emptyResults = 0;
  let stop: { id: string; reason: string } | undefined;

  function reset() {
    quietBashCalls.clear();
    previous = undefined;
    repeated = 0;
    emptyResults = 0;
    stop = undefined;
  }

  pi.on("session_start", reset);
  pi.on("before_agent_start", reset);
  pi.on("model_select", reset);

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
    if (isQwen4(ctx) && stop && !event.parentToolCallId) return { block: true, reason: stop.reason };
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
