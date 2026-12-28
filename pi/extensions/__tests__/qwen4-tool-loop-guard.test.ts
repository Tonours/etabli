import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { clampThinkingLevel } from "../../node_modules/@earendil-works/pi-ai/dist/models.js";
import { SettingsManager } from "../../node_modules/@earendil-works/pi-coding-agent/dist/core/settings-manager.js";
import { shouldCompact } from "../../node_modules/@earendil-works/pi-coding-agent/dist/core/compaction/compaction.js";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import register from "../qwen4-tool-loop-guard.ts";

function fixture(model = "qwen4-35b-a3b-abliterated") {
  const events = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  const reasons: string[] = [];
  let aborts = 0;
  let id = 0;
  const ctx = {
    model: { provider: "basalt-local", id: model },
    hasUI: false,
    abort: () => { aborts++; },
  };
  register({
    on: (name: string, handler: (event: unknown, ctx: unknown) => unknown) => events.set(name, handler),
    appendEntry: (_type: string, entry: { reason: string }) => reasons.push(entry.reason),
  } as unknown as ExtensionAPI);
  const emit = (name: string, data = {}) => events.get(name)?.(data, ctx);
  function call(toolName: string, args: unknown, options: { nested?: boolean; rejects?: boolean } = {}) {
    const event = { toolName, toolCallId: String(++id), args, input: args, parentToolCallId: options.nested ? "parent" : undefined };
    emit("tool_execution_start", event);
    return {
      preflight: options.rejects ? undefined : emit("tool_call", event),
      result: (content: unknown[], isError = false) => emit("tool_result", { ...event, content, isError }),
      end: () => emit("tool_execution_end", event),
    };
  }
  return { call, emit, reasons, aborts: () => aborts };
}

const header = { type: "text", text: "Script completed\nWall time 0.1 seconds\nOutput:\n" };
const empty = { type: "text", text: "{}" };

describe("Qwen4 tool loop guard", () => {
  test("normalizes object key order, blocks before execution, and aborts at end", () => {
    const run = fixture();
    expect(run.call("edit", { a: 1, b: { x: 2, y: 3 } }).preflight).toBeUndefined();
    expect(run.call("edit", { b: { y: 3, x: 2 }, a: 1 }).preflight).toBeUndefined();
    const third = run.call("edit", { a: 1, b: { x: 2, y: 3 } });
    expect(third.preflight).toMatchObject({ block: true, reason: expect.stringContaining("run-reviewer") });
    expect(run.aborts()).toBe(0);
    expect(run.call("bash", { command: "pwd" }).preflight).toMatchObject({ block: true });
    third.end();
    expect(run.aborts()).toBe(1);
    expect(run.reasons).toHaveLength(1);
    run.emit("before_agent_start");
    expect(run.call("edit", { a: 1, b: { x: 2, y: 3 } }).preflight).toBeUndefined();
  });

  for (const [tool, args] of [["unknown", {}], ["bash", {}], ["edit", { oldText: "blocked" }]] as const) {
    test(`stops repeated ${tool} attempts even without preflight`, () => {
      const run = fixture();
      run.call(tool, args, { rejects: true }).end();
      run.call(tool, args, { rejects: true }).end();
      expect(run.aborts()).toBe(0);
      run.call(tool, args, { rejects: true }).end();
      expect(run.aborts()).toBe(1);
      expect(run.reasons[0]).toContain("run-reviewer");
    });
  }

  test("changed top-level calls reset the streak and nested calls do not", () => {
    const run = fixture();
    run.call("read", { path: "a" });
    run.call("read", { path: "a" });
    run.call("read", { path: "b" }, { rejects: true });
    run.call("read", { path: "a" });
    run.call("edit", {}, { nested: true });
    run.call("read", { path: "a" });
    expect(run.call("read", { path: "a" }).preflight).toMatchObject({ block: true });
  });

  test("detects three empty Code Mode executions with changing scripts", () => {
    const run = fixture();
    expect(run.call("codemode", { code: "void 0" }).result([header])).toBeUndefined();
    run.call("unknown", {}, { rejects: true }).end();
    expect(run.call("codemode", { code: "return {}" }).result([header, empty])).toBeUndefined();
    const third = run.call("codemode", { code: "return undefined" });
    expect(third.result([header, { type: "text", text: "undefined" }])).toMatchObject({
      isError: true,
      content: [{ type: "text", text: expect.stringContaining("structure") }],
    });
    expect(run.aborts()).toBe(0);
    third.end();
    expect(run.aborts()).toBe(1);
  });

  test("substantive output, errors and other tool results reset the empty streak", () => {
    const run = fixture();
    let code = 0;
    for (const [tool, content, isError] of [
      ["codemode", [header, { type: "text", text: "0" }], false],
      ["codemode", [header, { type: "image", data: "data", mimeType: "image/png" }], false],
      ["codemode", [header], true],
      ["bash", [], false],
    ] as const) {
      expect(run.call("codemode", { code: code++ }).result([header, empty])).toBeUndefined();
      expect(run.call("codemode", { code: code++ }).result([header, empty])).toBeUndefined();
      expect(run.call(tool, { code: code++ }).result([...content], isError)).toBeUndefined();
    }
    expect(run.aborts()).toBe(0);
  });

  test("stops three consecutive no-comments rejections on the same file even when args change", () => {
    const run = fixture();
    const deny = (path: string, comment: string) => [{ type: "text", text: `no-comments: ${path} adds a code comment (${comment}).` }];
    expect(run.call("write", { path: "src/main.ts", content: "// one" }).result(deny("src/main.ts", "// one"), true)).toBeUndefined();
    expect(run.call("write", { path: "src/main.ts", content: "// two" }).result(deny("src/main.ts", "// two"), true)).toBeUndefined();
    const third = run.call("write", { path: "src/main.ts", content: "// three" });
    expect(third.result(deny("src/main.ts", "// three"), true)).toMatchObject({
      isError: true,
      content: [{ type: "text", text: expect.stringContaining("three no-comments rejections on src/main.ts") }],
    });
    expect(run.aborts()).toBe(0);
    third.end();
    expect(run.aborts()).toBe(1);
  });

  test("blocks bash heredoc/redirection bypass on a no-comments denied file and on code files", () => {
    const run = fixture();
    const deny = [{ type: "text", text: "no-comments: src/main.ts adds a code comment (// bad)." }];
    run.call("write", { path: "src/main.ts", content: "// bad" }).result(deny, true);
    const bypass = run.call("bash", { command: "cat > src/main.ts << 'EOF'\nconst x = 1;\nEOF" });
    expect(bypass.preflight).toMatchObject({ block: true, reason: expect.stringContaining("bash write bypass on src/main.ts") });
    const genericHeredoc = run.call("bash", { command: "cat > src/other.ts << 'EOF'\nexport const a = 1;\nEOF" });
    expect(genericHeredoc.preflight).toMatchObject({ block: true, reason: expect.stringContaining("heredoc write to a code file") });
    const normalBash = run.call("bash", { command: "bun test" });
    expect(normalBash.preflight).toBeUndefined();
    const chainedBash = run.call("bash", { command: "bun run typecheck && bun test" });
    expect(chainedBash.preflight).toBeUndefined();
    const leakyBg = run.call("bash", { command: "bun run src/server.ts --port 4567 & sleep 1; curl http://127.0.0.1:4567" });
    expect(leakyBg.preflight).toMatchObject({ block: true, reason: expect.stringContaining("backgrounded bash command") });
    const cleanBg = run.call("bash", { command: "bun run src/server.ts >/dev/null 2>&1 & PID=$!; trap 'kill $PID 2>/dev/null' EXIT; sleep 1" });
    expect(cleanBg.preflight).toBeUndefined();
  });

  test("stops three consecutive output-token-limit truncations and resets on normal results", () => {
    const run = fixture();
    const truncated = [{ type: "text", text: 'Tool call "write" was not executed: the response hit the output token limit, so its arguments may be truncated.' }];
    expect(run.call("write", { path: "a.ts", content: "1" }).result(truncated, true)).toBeUndefined();
    expect(run.call("write", { path: "a.ts", content: "2" }).result(truncated, true)).toBeUndefined();
    expect(run.call("read", { path: "a.ts" }).result([{ type: "text", text: "ok" }], false)).toBeUndefined();
    expect(run.call("write", { path: "a.ts", content: "3" }).result(truncated, true)).toBeUndefined();
    expect(run.call("write", { path: "a.ts", content: "4" }).result(truncated, true)).toBeUndefined();
    const third = run.call("write", { path: "a.ts", content: "5" });
    expect(third.result(truncated, true)).toMatchObject({
      isError: true,
      content: [{ type: "text", text: expect.stringContaining("three output-token-limit truncations") }],
    });
    third.end();
    expect(run.aborts()).toBe(1);
  });

  test("forces thinking off during Qwen4 compaction and leaves other models alone", async () => {
    const events = new Map<string, (event: unknown, ctx: unknown) => unknown>();
    register({
      on: (name: string, handler: (event: unknown, ctx: unknown) => unknown) => events.set(name, handler),
      appendEntry: () => {},
    } as unknown as ExtensionAPI);
    const handler = events.get("session_before_compact");
    expect(handler).toBeDefined();

    const nonQwen = await handler!({}, { model: { provider: "zai", id: "glm-5.4" } });
    expect(nonQwen).toBeUndefined();

    const captured: Record<string, unknown>[] = [];
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        captured.push(await req.json() as Record<string, unknown>);
        const chunk = {
          choices: [{ index: 0, delta: { content: "## Goal\nCompacted cleanly." }, finish_reason: "stop" }],
        };
        return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
          headers: { "Content-Type": "text/event-stream" },
        });
      },
    });
    const planDir = await mkdtemp(join(tmpdir(), "qwen4-compact-plan-"));
    try {
      await writeFile(join(planDir, "PLAN.md"), [
        "# DeployDeck",
        "- Status: READY",
        "- Branch: main",
        "## Steps",
        "### Slice 1 — Schema (status: done)",
        "### Slice 2 — Store (status: pending)",
        "## Checks",
        "| AC-1 | POST /api/flags | 201 | pending |",
        "## Review",
        "Run `~/.pi/scripts/run-reviewer --author-family qwen --axis logic --diff-base HEAD~3`",
      ].join("\n"));
      const qwenModel = {
        id: MODEL,
        name: "Qwen4 fixture",
        api: "openai-completions",
        provider: "basalt-local",
        baseUrl: `http://127.0.0.1:${server.port}/v1`,
        reasoning: true,
        input: ["text"],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 262144,
        maxTokens: 32768,
        samplingParams: { temperature: 1.0, top_p: 0.95, top_k: 20, presence_penalty: 0.6, penalty_last_n: 256 },
        samplingParamsByThinkingLevel: {
          off: { temperature: 0.7, top_p: 0.8, presence_penalty: 0.2 },
          high: { reasoning_budget_tokens: 4096 },
        },
        compat: {
          supportsReasoningEffort: true,
          thinkingFormat: "chat-template",
          chatTemplateKwargs: {
            enable_thinking: { $var: "thinking.enabled" },
            reasoning_effort: { $var: "thinking.effort", omitWhenOff: true },
          },
        },
        thinkingLevelMap: { minimal: null, low: "low", medium: null, high: "high", xhigh: "xhigh", max: null },
      };
      const result = await handler!({
        preparation: {
          firstKeptEntryId: "entry-keep-1",
          messagesToSummarize: [{ role: "user", content: [{ type: "text", text: "Fix bug" }], timestamp: 1 }],
          turnPrefixMessages: [],
          isSplitTurn: false,
          tokensBefore: 100000,
          fileOps: { read: new Set<string>(), written: new Set<string>(), edited: new Set<string>() },
          settings: { enabled: true, reserveTokens: 163840, keepRecentTokens: 20000 },
        },
        signal: new AbortController().signal,
      }, {
        cwd: planDir,
        model: qwenModel,
        modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "test-key" }) },
      }) as { compaction?: { summary: string; firstKeptEntryId: string; tokensBefore: number } };

      expect(captured).toHaveLength(1);
      expect(captured[0]?.chat_template_kwargs).toEqual({ enable_thinking: false });
      expect(captured[0]?.presence_penalty).toBe(0.2);
      expect(captured[0]?.reasoning_budget_tokens).toBeUndefined();
      expect(result?.compaction?.summary).toContain("Compacted cleanly.");
      expect(result?.compaction?.summary).toContain("## Authoritative PLAN.md State (preserved verbatim)");
      expect(result?.compaction?.summary).toContain("### Slice 2 — Store (status: pending)");
      expect(result?.compaction?.summary).toContain("~/.pi/scripts/run-reviewer --author-family qwen --axis logic");
      expect(result?.compaction?.firstKeptEntryId).toBe("entry-keep-1");
      expect(result?.compaction?.tokensBefore).toBe(100000);
    } finally {
      server.stop(true);
      await rm(planDir, { recursive: true, force: true });
    }
  });

  test("leaves other models alone and clears state on session and model changes", () => {
    const other = fixture("another-model");
    for (let i = 0; i < 4; i++) expect(other.call("read", {}).preflight).toBeUndefined();
    const run = fixture();
    for (const event of ["session_start", "model_select"]) {
      run.call("read", {});
      run.call("read", {});
      run.emit(event);
      expect(run.call("read", {}).preflight).toBeUndefined();
      run.emit(event);
    }
  });
});

type ScriptedCall = [name: string, args: Record<string, unknown>];
const MODEL = "qwen4-35b-a3b-abliterated";

async function piScenario(turns: ScriptedCall[][], tools: string) {
  const root = await mkdtemp(join(tmpdir(), "qwen4-loop-"));
  const extensionDir = resolve(import.meta.dir, "..");
  let requests = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      const calls = turns[requests++];
      const delta = calls ? {
        tool_calls: calls.map(([name, args], index) => ({
          index, id: `call_${requests}_${index}`, type: "function",
          function: { name, arguments: JSON.stringify(args) },
        })),
      } : { content: "Unexpected extra model request" };
      const chunk = { choices: [{ index: 0, delta, finish_reason: calls ? "tool_calls" : "stop" }] };
      return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
        headers: { "Content-Type": "text/event-stream" },
      });
    },
  });
  try {
    await mkdir(join(root, ".git"));
    await writeFile(join(root, "fixture.txt"), "contents\n");
    await writeFile(join(root, "models.json"), JSON.stringify({
      providers: { "basalt-local": {
        api: "openai-completions",
        apiKey: "public-fixture",
        baseUrl: `http://127.0.0.1:${server.port}/v1`,
        models: [{ id: MODEL, name: "fixture", contextWindow: 262144, maxTokens: 1024 }],
      } },
    }));
    await writeFile(join(root, "settings.json"), JSON.stringify({
      retry: { enabled: false },
      codemode: { mode: "only" },
    }));
    const trace = join(root, "trace.jsonl");
    const pi = Bun.spawn([
      resolve(import.meta.dir, "../../node_modules/.bin/pi"), "--offline", "--agent-dir", root,
      "-ne", "-ns", "-nc", "--no-mcp", "-e", "builtin:codemode",
      "-e", join(extensionDir, "no-comments.ts"), "-e", join(extensionDir, "qwen4-tool-loop-guard.ts"),
      "--tools", tools, "--model", `basalt-local/${MODEL}`, "--session", trace, "--session-dir", root,
      "--mode", "json", "-p", "Run tool fixture.",
    ], { cwd: root, env: { ...process.env, HOME: root }, stdout: "pipe", stderr: "pipe" });
    const timer = setTimeout(() => pi.kill(), 15000);
    try {
      const [stdout, stderr, exit] = await Promise.all([
        new Response(pi.stdout).text(), new Response(pi.stderr).text(), pi.exited,
      ]);
      expect(exit, stderr).toBe(0);
      return {
        requests, stdout,
        trace: await readFile(trace, "utf8"),
        effect: await Bun.file(join(root, "mixed-effect.txt")).exists(),
      };
    } finally {
      clearTimeout(timer);
    }
  } finally {
    server.stop(true);
    await rm(root, { recursive: true, force: true });
  }
}

test("Pi persists the third repeated call reason and aborts a mixed batch", async () => {
  const read: ScriptedCall = ["read", { path: "fixture.txt" }];
  const write: ScriptedCall = ["write", { path: "mixed-effect.txt", content: "unexpected" }];
  const result = await piScenario([[read], [read], [read, write]], "read,write");
  expect(result.requests).toBe(3);
  expect(result.trace).toContain("blocked a third identical tool call");
  expect(result.stdout).toContain("blocked a third identical tool call");
  expect(result.effect).toBe(false);
}, 15000);

test("Pi aborts repeat loops even if the engine or a prior guard rejects the call", async () => {
  const denied: ScriptedCall = ["write", { path: "denied.ts", content: "// a denied comment\n" }];
  for (const call of [["not_a_tool", {}], ["read", {}], denied] satisfies ScriptedCall[]) {
    const result = await piScenario([[call], [call], [call]], "read,write");
    expect(result.requests).toBe(3);
    expect(result.trace).toContain('"customType":"qwen4-loop-guard"');
    if (call === denied) expect(result.trace).toContain("no-comments");
  }
}, 15000);

test("Pi recognizes actual wrapper-driven empty Code Mode results and preserves the third error", async () => {
  const result = await piScenario([
    [["codemode", { code: "void 0;" }]],
    [["codemode", { code: "return {};" }]],
    [["codemode", { code: "return { output: (await tools.bash({ command: 'printf useful' })).value?.output };" }]],
  ], "bash,codemode");
  expect(result.requests).toBe(3);
  expect(result.stdout).toContain("stopped after three empty Code Mode results");
  expect(result.trace).toContain("Inspect the tool return structure");
}, 15000);

test("Pi keeps running across three distinct successful silent writes", async () => {
  const turns = ["first", "second", "third"].map((name): ScriptedCall[] => [
    ["codemode", { code: `await tools.write({ path: "${name}.txt", content: "written" });` }],
  ]);
  const result = await piScenario(turns, "write,codemode");
  expect(result.requests).toBe(4);
  expect(result.trace).not.toContain('"customType":"qwen4-loop-guard"');
}, 15000);

test("Pi keeps running across three successful silent Bash commands", async () => {
  const turns: ScriptedCall[][] = [
    [["codemode", { code: 'await tools.bash({ command: "mkdir first" });' }]],
    [["codemode", { code: 'return (await tools.bash({ command: "mkdir second" })).output;' }]],
    [["codemode", { code: 'text((await tools.bash({ command: "mkdir third" })).output);' }]],
  ];
  const result = await piScenario(turns, "bash,codemode");
  expect(result.requests).toBe(4);
  expect(result.trace).not.toContain('"customType":"qwen4-loop-guard"');
}, 15000);

test("Pi still detects lost useful output when a Code Mode script also runs quiet Bash", async () => {
  const turns = ["first", "second", "third"].map((name): ScriptedCall[] => [
    ["codemode", {
      code: `await tools.bash({ command: "mkdir ${name}" }); return (await tools.bash({ command: "printf ${name}" })).value?.output;`,
    }],
  ]);
  const result = await piScenario(turns, "bash,codemode");
  expect(result.requests).toBe(3);
  expect(result.trace).toContain("stopped after three empty Code Mode results");
}, 15000);

for (const [label, args] of [
  ["blocked", '{ path: "denied.ts", content: "// a denied comment\\n" }'],
  ["invalid", '{ path: "invalid.txt" }'],
] as const) {
  test(`Pi still detects empty results when quiet Bash runs beside a nested ${label} call`, async () => {
    const turns = ["first", "second", "third"].map((name): ScriptedCall[] => [
      ["codemode", {
        code: `await tools.bash({ command: "mkdir ${name}" }); try { await tools.write(${args}); } catch {}`,
      }],
    ]);
    const result = await piScenario(turns, "bash,write,codemode");
    expect(result.requests).toBe(3);
    expect(result.trace).toContain("stopped after three empty Code Mode results");
  }, 15000);
}

test("Pi keeps no-comments active inside Code Mode", async () => {
  const result = await piScenario([
    [["codemode", { code: 'return await tools.write({ path: "denied.ts", content: "// a denied comment\\n" });' }]],
  ], "write,codemode");
  expect(result.requests).toBe(2);
  expect(result.trace).toContain("no-comments: denied.ts adds");
}, 15000);

test("Pi applies the exact Qwen4 64K compaction threshold, clamps thinking to low, and preserves the GLM fallback", async () => {
  const settings = SettingsManager.inMemory(
    await Bun.file(new URL("../../agent/settings.json", import.meta.url)).json(),
  );
  const models = await Bun.file(new URL("../../models.json", import.meta.url)).json() as {
    providers: { "basalt-local": { models: Array<{ id: string; reasoning: boolean; thinkingLevelMap: Record<string, string | null> }> } };
  };
  const qwenModel = models.providers["basalt-local"].models.find((m) => m.id === MODEL)!;
  expect(clampThinkingLevel(qwenModel as never, "off")).toBe("off");
  expect(clampThinkingLevel(qwenModel as never, "low")).toBe("low");
  expect(clampThinkingLevel(qwenModel as never, "high")).toBe("low");
  expect(clampThinkingLevel(qwenModel as never, "xhigh")).toBe("low");

  const qwen = settings.getCompactionSettings({ provider: "basalt-local", id: MODEL });
  const glimmer = settings.getCompactionSettings({ provider: "basalt-local", id: "muse-glimmer-1.5" });
  const nano = settings.getCompactionSettings({ provider: "basalt-nano", id: "mistral-5-nano" });
  const glm = settings.getCompactionSettings({ provider: "zai", id: "glm-5.4" });
  expect(shouldCompact(65536, 262144, qwen)).toBe(false);
  expect(shouldCompact(65537, 262144, qwen)).toBe(true);
  expect(shouldCompact(65537, 262144, glimmer)).toBe(true);
  expect(shouldCompact(65537, 262144, nano)).toBe(true);
  expect(glm.reserveTokens).toBe(16384);
});
