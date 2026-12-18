import { existsSync, lstatSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import type { CodemodeToolDetails, ExtensionAPI, ExtensionContext, ToolResultEvent } from "@earendil-works/pi-coding-agent";
import { classifyLoopState, resolveD1Config } from "../../workflow/runtime/d1-client.mjs";

const RECOVERY = "Inspect the tool return structure, change approach, or use scripts/sota-advise or hand control back.";
const D1_NUDGE_TEXT = "[loop-check] Recent tool calls appear repetitive without forward progress. Pause, re-read the goal and latest output, try a distinct approach, or report the blocker clearly.";
const CODEMODE_HEADER = /^Script completed\nWall time [\d.]+ seconds?\nOutput:\s*$/;
const SLICE_SLOT = Symbol.for("etabli.qwen4.slice");
const MAX_TURNS_CEILING = 1000;
const D1_TRIGGER_TURNS = new Set([6, 9, 12, 15]);
const D1_MAX_CALLS = 4;
const D1_MAX_NUDGES = 2;
const D1_RING_SIZE = 4;

type Trigger = "LOOP_REPEAT" | "LOOP_EMPTY" | "SLICE_BUDGET";
type StopState = { id: string; trigger: Trigger; reason: string; aborted: boolean };
type SliceConfig = { id: string; maxTurns: number; exitPath: string };
type ArmedState = { slice: SliceConfig; startedAtMs: number; turns: number; stop: StopState | undefined };
type LoopEntry = { turn: number; tool: string; args: unknown; isError: boolean; out: string };

function isQwen4(ctx: ExtensionContext): boolean {
  return ctx.model?.provider === "basalt-local" && ctx.model.id === "qwen4-35b-a3b-abliterated";
}

function fingerprint(toolName: string, args: unknown): string {
  return JSON.stringify([toolName, args], (_key, value: unknown) => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left < right ? -1 : Number(left > right)));
  });
}

function extractResultText(content: ToolResultEvent["content"]): string {
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (block && block.type === "text" && typeof block.text === "string") {
      parts.push(block.text);
    }
  }
  return parts.join(" ");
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

function pathOccupied(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ENOENT";
  }
}

function loadArmedSlice(): ArmedState | undefined {
  const store = globalThis as Record<symbol, ArmedState | undefined>;
  if (store[SLICE_SLOT]) return store[SLICE_SLOT];
  const rawId = process.env.PI_SLICE_ID;
  const rawMax = process.env.PI_SLICE_MAX_TURNS;
  const rawExit = process.env.PI_SLICE_EXIT;
  delete process.env.PI_SLICE_ID;
  delete process.env.PI_SLICE_MAX_TURNS;
  delete process.env.PI_SLICE_EXIT;
  if (rawId === undefined) return undefined;
  const warn = (detail: string) => {
    process.stderr.write(`qwen4-tool-loop-guard: ${detail}; running unarmed\n`);
    return undefined;
  };
  const id = rawId.trim();
  if (!id) return warn("empty PI_SLICE_ID");
  if (!rawMax || !/^[1-9]\d*$/.test(rawMax.trim())) return warn(`invalid PI_SLICE_MAX_TURNS (${rawMax ?? "missing"})`);
  const maxTurns = Number(rawMax.trim());
  if (!Number.isSafeInteger(maxTurns) || maxTurns < 1 || maxTurns > MAX_TURNS_CEILING) {
    return warn(`PI_SLICE_MAX_TURNS out of range 1..${MAX_TURNS_CEILING} (${rawMax})`);
  }
  const exitPath = rawExit?.trim() ?? "";
  if (!exitPath || !isAbsolute(exitPath)) return warn("PI_SLICE_EXIT must be an absolute path");
  const parentDir = dirname(exitPath);
  if (!existsSync(parentDir) || !statSync(parentDir).isDirectory()) return warn(`PI_SLICE_EXIT parent directory missing (${parentDir})`);
  if (pathOccupied(exitPath)) return warn(`PI_SLICE_EXIT already exists (${exitPath})`);
  const armed: ArmedState = { slice: { id, maxTurns, exitPath }, startedAtMs: Date.now(), turns: 0, stop: undefined };
  store[SLICE_SLOT] = armed;
  return armed;
}

export default function qwen4ToolLoopGuard(pi: ExtensionAPI): void {
  const armed = loadArmedSlice();
  const quietBashCalls = new Map<string, number>();
  const pendingTools = new Map<string, { tool: string; args: unknown }>();
  const ring: LoopEntry[] = [];
  let previous: string | undefined;
  let repeated = 0;
  let emptyResults = 0;
  let localStop: StopState | undefined;
  let turnHadTopLevelTool = false;
  let runTurns = 0;
  let d1Calls = 0;
  let nudges = 0;
  let inFlight = false;
  let inRun = false;
  let epoch = 0;
  let activeController: AbortController | null = null;

  const getStop = () => (armed ? armed.stop : localStop);

  function cancelPendingD1() {
    epoch += 1;
    if (activeController) {
      try {
        activeController.abort();
      } catch {}
      activeController = null;
    }
    inFlight = false;
  }

  function pushRingEntry(entry: LoopEntry) {
    ring.push(entry);
    if (ring.length > D1_RING_SIZE) {
      ring.shift();
    }
  }

  function trip(id: string, trigger: Trigger, reason: string) {
    if (getStop()) return;
    cancelPendingD1();
    const next: StopState = { id, trigger, reason, aborted: false };
    if (armed) {
      armed.stop = next;
      try {
        writeFileSync(
          armed.slice.exitPath,
          `${JSON.stringify({
            protocol: "pi-slice-exit/1",
            slice: armed.slice.id,
            trigger,
            turns: armed.turns,
            pid: process.pid,
            startedAt: new Date(armed.startedAtMs).toISOString(),
            elapsedMs: Date.now() - armed.startedAtMs,
          })}\n`,
          { flag: "wx" },
        );
      } catch (error) {
        const code = error && typeof error === "object" && "code" in error ? String(error.code) : "unknown";
        process.stderr.write(`qwen4-tool-loop-guard: exit write failed (${code})\n`);
      }
    } else {
      localStop = next;
    }
  }

  function resetRunState(active: boolean) {
    cancelPendingD1();
    inRun = active;
    quietBashCalls.clear();
    pendingTools.clear();
    ring.length = 0;
    turnHadTopLevelTool = false;
    runTurns = 0;
    d1Calls = 0;
    nudges = 0;
    previous = undefined;
    repeated = 0;
    emptyResults = 0;
    if (!armed) localStop = undefined;
  }

  pi.on("session_start", () => resetRunState(false));
  pi.on("before_agent_start", () => resetRunState(true));
  pi.on("model_select", () => resetRunState(false));
  pi.on("agent_end", () => {
    cancelPendingD1();
    inRun = false;
    turnHadTopLevelTool = false;
  });
  pi.on("session_shutdown", () => {
    cancelPendingD1();
    inRun = false;
    turnHadTopLevelTool = false;
  });

  pi.on("tool_execution_start", (event, ctx) => {
    if (event.parentToolCallId) return;
    if (armed) {
      armed.turns += 1;
      if (ctx.hasUI) ctx.ui.setStatus?.("slice", `${armed.slice.id} ${armed.turns}/${armed.slice.maxTurns}`);
      if (!armed.stop && armed.turns > armed.slice.maxTurns) {
        trip(
          event.toolCallId,
          "SLICE_BUDGET",
          `SLICE_BUDGET ${armed.turns}/${armed.slice.maxTurns}: stop and return STATUS: blocked with the escalation packet. ${RECOVERY}`,
        );
        return;
      }
    }
    if (!isQwen4(ctx) || getStop()) return;
    turnHadTopLevelTool = true;
    pendingTools.set(event.toolCallId, { tool: event.toolName, args: event.args ?? {} });
    const current = fingerprint(event.toolName, event.args);
    repeated = current === previous ? repeated + 1 : 1;
    previous = current;
    if (repeated === 3) {
      trip(event.toolCallId, "LOOP_REPEAT", `Qwen4 loop guard blocked a third identical tool call. ${RECOVERY}`);
    }
  });

  pi.on("tool_call", (event, ctx) => {
    const activeStop = getStop();
    if (!activeStop) return;
    if (armed) return { block: true, reason: activeStop.reason };
    if (isQwen4(ctx) && !event.parentToolCallId) return { block: true, reason: activeStop.reason };
  });

  pi.on("tool_result", (event, ctx) => {
    if (!isQwen4(ctx) || getStop()) return;
    if (event.parentToolCallId) {
      const result = event.structuredContent;
      const quietBash = event.toolName === "bash" && !event.isError && result && typeof result === "object" &&
        "exit_code" in result && result.exit_code === 0 && "output" in result && result.output === "";
      if (quietBash) quietBashCalls.set(event.parentToolCallId, (quietBashCalls.get(event.parentToolCallId) ?? 0) + 1);
      return;
    }
    const meta = pendingTools.get(event.toolCallId);
    pendingTools.delete(event.toolCallId);
    pushRingEntry({
      turn: runTurns + 1,
      tool: meta?.tool ?? event.toolName,
      args: meta?.args ?? {},
      isError: Boolean(event.isError),
      out: extractResultText(event.content),
    });
    emptyResults = isEmptyCodeMode(event, quietBashCalls.get(event.toolCallId) ?? 0) ? emptyResults + 1 : 0;
    if (emptyResults === 3) {
      const reason = `Qwen4 loop guard stopped after three empty Code Mode results. ${RECOVERY}`;
      trip(event.toolCallId, "LOOP_EMPTY", reason);
      return { isError: true, content: [{ type: "text", text: reason }] };
    }
  });

  pi.on("tool_execution_end", (event, ctx) => {
    if (!event.parentToolCallId) {
      quietBashCalls.delete(event.toolCallId);
      pendingTools.delete(event.toolCallId);
    }
    const activeStop = getStop();
    if (!activeStop || activeStop.aborted || event.parentToolCallId || event.toolCallId !== activeStop.id) return;
    activeStop.aborted = true;
    pi.appendEntry("qwen4-loop-guard", { reason: activeStop.reason, trigger: activeStop.trigger });
    if (ctx.hasUI) ctx.ui.notify(activeStop.reason, "warning");
    ctx.abort();
  });

  pi.on("turn_end", (_event, ctx) => {
    const hadTool = turnHadTopLevelTool;
    turnHadTopLevelTool = false;
    if (!hadTool || !inRun || !isQwen4(ctx) || getStop()) return;
    runTurns += 1;
    if (!D1_TRIGGER_TURNS.has(runTurns)) return;
    if (inFlight || d1Calls >= D1_MAX_CALLS || nudges >= D1_MAX_NUDGES || ring.length === 0) return;
    const config = resolveD1Config({ cwd: ctx.cwd });
    if (!config) return;
    const snapshot = ring.slice();
    const startEpoch = epoch;
    const triggerTurn = runTurns;
    const controller = new AbortController();
    activeController = controller;
    inFlight = true;
    d1Calls += 1;
    void classifyLoopState({
      entries: snapshot,
      config,
      signal: controller.signal,
    })
      .then((result) => {
        if (activeController === controller) {
          activeController = null;
          inFlight = false;
        }
        if (!result?.shouldNudge) return;
        if (epoch !== startEpoch || !inRun || getStop() || nudges >= D1_MAX_NUDGES) return;
        nudges += 1;
        const details = {
          turn: triggerTurn,
          choice: result.choice,
          probability: result.probability,
          confidence: result.confidence,
          ms: result.ms,
        };
        try {
          pi.appendEntry("qwen4-d1-nudge", details);
        } catch {}
        try {
          pi.sendMessage(
            {
              customType: "qwen4-d1-nudge",
              content: D1_NUDGE_TEXT,
              display: true,
              details,
            },
            { triggerTurn: false },
          );
        } catch {}
        try {
          if (ctx.hasUI) ctx.ui.notify(D1_NUDGE_TEXT, "warning");
        } catch {}
      })
      .catch(() => {
        if (activeController === controller) {
          activeController = null;
          inFlight = false;
        }
      });
  });
}
