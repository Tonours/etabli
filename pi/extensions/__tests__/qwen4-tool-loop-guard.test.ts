import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { SettingsManager } from "../../node_modules/@earendil-works/pi-coding-agent/dist/core/settings-manager.js";
import { shouldCompact } from "../../node_modules/@earendil-works/pi-coding-agent/dist/core/compaction/compaction.js";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resetD1Breaker } from "../../../workflow/runtime/d1-client.mjs";
import { prBodyGuardDecision } from "../../../workflow/runtime/pr-body-guard.mjs";
import register from "../qwen4-tool-loop-guard.ts";

const SLICE_SLOT = Symbol.for("etabli.qwen4.slice");
const hasTimeout = Boolean(Bun.which("timeout"));

function clearSliceState() {
  delete (globalThis as Record<symbol, unknown>)[SLICE_SLOT];
  delete process.env.PI_SLICE_ID;
  delete process.env.PI_SLICE_MAX_TURNS;
  delete process.env.PI_SLICE_EXIT;
}

function clearD1Env() {
  resetD1Breaker();
  delete process.env.CLEF_LOCAL_BASE_URL;
  delete process.env.CLEF_LOCAL_API_KEY;
  delete process.env.PI_D1_NUDGE;
  process.env.PI_D1_DISABLED = "1";
}

beforeEach(() => {
  clearD1Env();
});

afterEach(() => {
  clearD1Env();
});

function fixture(
  model = "qwen4-35b-a3b-abliterated",
  options: {
    cwd?: string;
    hasUI?: boolean;
    throwOnAppend?: boolean;
    throwOnSend?: boolean;
    throwOnNotify?: boolean;
  } = {},
) {
  const events = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  const reasons: string[] = [];
  const entries: Array<{ type: string; data: unknown }> = [];
  const messages: Array<{ message: Record<string, unknown>; options: Record<string, unknown> }> = [];
  const notifications: Array<{ text: string; level: string }> = [];
  const statuses: string[] = [];
  let aborts = 0;
  let id = 0;
  const ctx = {
    cwd: options.cwd ?? tmpdir(),
    model: { provider: "basalt-local", id: model },
    hasUI: options.hasUI ?? false,
    ui: {
      notify: (text: string, level: string) => {
        if (options.throwOnNotify) throw new Error("notify failed");
        notifications.push({ text, level });
      },
      setStatus: (_key: string, value: string) => statuses.push(value),
    },
    abort: () => { aborts++; },
  };
  register({
    on: (name: string, handler: (event: unknown, ctx: unknown) => unknown) => events.set(name, handler),
    appendEntry: (type: string, entry: { reason?: string }) => {
      if (options.throwOnAppend) throw new Error("append failed");
      entries.push({ type, data: entry });
      if (typeof entry?.reason === "string") reasons.push(entry.reason);
    },
    sendMessage: (message: Record<string, unknown>, sendOptions: Record<string, unknown>) => {
      if (options.throwOnSend) throw new Error("send failed");
      messages.push({ message, options: sendOptions });
    },
  } as unknown as ExtensionAPI);
  const emit = (name: string, data = {}) => events.get(name)?.(data, ctx);
  function call(toolName: string, args: unknown, opts: { nested?: boolean; rejects?: boolean } = {}) {
    const event = { toolName, toolCallId: String(++id), args, parentToolCallId: opts.nested ? "parent" : undefined };
    emit("tool_execution_start", event);
    return {
      preflight: opts.rejects ? undefined : emit("tool_call", event),
      result: (content: unknown[], isError = false) => emit("tool_result", { ...event, content, isError }),
      end: () => emit("tool_execution_end", event),
    };
  }
  return { call, emit, reasons, entries, messages, notifications, statuses, ctx, aborts: () => aborts };
}

const header = { type: "text", text: "Script completed\nWall time 0.1 seconds\nOutput:\n" };
const empty = { type: "text", text: "{}" };

describe("Qwen4 tool loop guard", () => {
  test("normalizes object key order, blocks before execution, and aborts at end", () => {
    const run = fixture();
    expect(run.call("edit", { a: 1, b: { x: 2, y: 3 } }).preflight).toBeUndefined();
    expect(run.call("edit", { b: { y: 3, x: 2 }, a: 1 }).preflight).toBeUndefined();
    const third = run.call("edit", { a: 1, b: { x: 2, y: 3 } });
    expect(third.preflight).toMatchObject({ block: true, reason: expect.stringContaining("sota-advise") });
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
      expect(run.reasons[0]).toContain("sota-advise");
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

async function piScenario(
  turns: ScriptedCall[][],
  tools: string,
  options: { env?: Record<string, string | undefined>; commandPrefix?: string[]; expectExit?: number } = {},
) {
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
    const spawnEnv: Record<string, string | undefined> = {
      ...process.env,
      HOME: root,
      PI_D1_DISABLED: "1",
    };
    delete spawnEnv.CLEF_LOCAL_BASE_URL;
    delete spawnEnv.CLEF_LOCAL_API_KEY;
    delete spawnEnv.PI_D1_NUDGE;
    if (options.env) {
      for (const [key, value] of Object.entries(options.env)) {
        if (value === undefined) delete spawnEnv[key];
        else spawnEnv[key] = value;
      }
    }
    const pi = Bun.spawn([
      ...(options.commandPrefix ?? []),
      resolve(import.meta.dir, "../../node_modules/.bin/pi"), "--offline", "--agent-dir", root,
      "-ne", "-ns", "-nc", "--no-mcp", "-e", "builtin:codemode",
      "-e", join(extensionDir, "no-comments.ts"), "-e", join(extensionDir, "qwen4-tool-loop-guard.ts"),
      "--tools", tools, "--model", `basalt-local/${MODEL}`, "--session", trace, "--session-dir", root,
      "--mode", "json", "-p", "Run tool fixture.",
    ], { cwd: root, env: spawnEnv, stdout: "pipe", stderr: "pipe" });
    const timer = setTimeout(() => pi.kill(), 15000);
    try {
      const [stdout, stderr, exit] = await Promise.all([
        new Response(pi.stdout).text(), new Response(pi.stderr).text(), pi.exited,
      ]);
      expect(exit, stderr).toBe(options.expectExit ?? 0);
      return {
        requests, stdout, stderr, exit,
        trace: existsSync(trace) ? await readFile(trace, "utf8") : "",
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

test("Pi applies the exact Qwen4 compaction threshold and preserves the GLM fallback", async () => {
  const settings = SettingsManager.inMemory(
    await Bun.file(new URL("../../agent/settings.json", import.meta.url)).json(),
  );
  const qwen = settings.getCompactionSettings({ provider: "basalt-local", id: MODEL });
  const glm = settings.getCompactionSettings({ provider: "zai", id: "glm-5.4" });
  expect(shouldCompact(98304, 262144, qwen)).toBe(false);
  expect(shouldCompact(98305, 262144, qwen)).toBe(true);
  expect(glm.reserveTokens).toBe(16384);
});

describe("Qwen4 launch-env slice budget (I1–I11)", () => {
  let exitDir = "";

  beforeEach(() => {
    clearSliceState();
    exitDir = mkdtempSync(join(tmpdir(), "qwen4-slice-exit-"));
  });

  afterEach(() => {
    clearSliceState();
    rmSync(exitDir, { recursive: true, force: true });
  });

  function arm(maxTurns = "3", exitPath = join(exitDir, "exit.json"), id = "S2") {
    process.env.PI_SLICE_ID = id;
    process.env.PI_SLICE_MAX_TURNS = maxTurns;
    process.env.PI_SLICE_EXIT = exitPath;
    return exitPath;
  }

  test("I9 & I10: scrubs env at arming and fails open on malformed or invalid exit env", () => {
    const existing = join(exitDir, "already.json");
    writeFileSync(existing, "{}\n");
    const dangling = join(exitDir, "dangling.json");
    symlinkSync(join(exitDir, "missing-target.json"), dangling);
    for (const [id, max, path] of [
      ["", "3", join(exitDir, "e1.json")],
      ["S1", "0", join(exitDir, "e2.json")],
      ["S1", "1001", join(exitDir, "e3.json")],
      ["S1", "abc", join(exitDir, "e4.json")],
      ["S1", "3", "relative/exit.json"],
      ["S1", "3", join(exitDir, "missing-dir", "exit.json")],
      ["S1", "3", existing],
      ["S1", "3", dangling],
    ] as const) {
      clearSliceState();
      arm(max, path, id);
      const run = fixture();
      expect(process.env.PI_SLICE_ID).toBeUndefined();
      expect(process.env.PI_SLICE_MAX_TURNS).toBeUndefined();
      expect(process.env.PI_SLICE_EXIT).toBeUndefined();
      for (let i = 0; i < 4; i++) expect(run.call("read", { path: `f${i}` }).preflight).toBeUndefined();
      expect(run.aborts()).toBe(0);
    }
  });

  test("I2, I3, I4, I5, I6: monotonic top-level turns survive resets/model changes, write wx exit JSON once, and block nested calls", () => {
    const exitPath = arm("3");
    const run = fixture("qwen4-35b-a3b-abliterated", { hasUI: true });
    expect(process.env.PI_SLICE_ID).toBeUndefined();
    expect(run.call("read", { path: "a" }).preflight).toBeUndefined();
    run.call("edit", { path: "nested" }, { nested: true });
    run.emit("session_start");
    run.emit("before_agent_start");
    run.emit("model_select");
    run.ctx.model = { provider: "zai", id: "glm-5.4" };
    run.call("unknown_tool", {}, { rejects: true }).end();
    expect(run.call("read", { path: "b" }).preflight).toBeUndefined();
    expect(run.statuses).toEqual(["S2 1/3", "S2 2/3", "S2 3/3"]);
    const fourth = run.call("read", { path: "c" });
    expect(fourth.preflight).toMatchObject({ block: true, reason: expect.stringContaining("SLICE_BUDGET 4/3") });
    expect(run.call("bash", { command: "echo hi" }, { nested: true }).preflight).toMatchObject({ block: true });
    expect(existsSync(exitPath)).toBe(true);
    const payload = JSON.parse(readFileSync(exitPath, "utf8"));
    expect(payload).toMatchObject({
      protocol: "pi-slice-exit/1",
      slice: "S2",
      trigger: "SLICE_BUDGET",
      turns: 4,
      pid: process.pid,
    });
    expect(typeof payload.startedAt).toBe("string");
    expect(typeof payload.elapsedMs).toBe("number");
    fourth.end();
    expect(run.aborts()).toBe(1);
    expect(run.reasons).toHaveLength(1);
    run.emit("before_agent_start");
    expect(run.call("read", { path: "d" }).preflight).toMatchObject({ block: true });
    expect(JSON.parse(readFileSync(exitPath, "utf8")).turns).toBe(4);
  });

  test("I5: first trigger wins when LOOP_REPEAT fires before SLICE_BUDGET", () => {
    const exitPath = arm("5");
    const run = fixture();
    run.call("read", { path: "same" });
    run.call("read", { path: "same" });
    const third = run.call("read", { path: "same" });
    expect(third.preflight).toMatchObject({ block: true, reason: expect.stringContaining("third identical") });
    for (let i = 0; i < 4; i++) expect(run.call("read", { path: `x${i}` }).preflight).toMatchObject({ block: true });
    third.end();
    expect(run.aborts()).toBe(1);
    const payload = JSON.parse(readFileSync(exitPath, "utf8"));
    expect(payload.trigger).toBe("LOOP_REPEAT");
    expect(payload.turns).toBe(3);
  });

  test("I11: armed state, turns and stop persist across extension reloads after env scrub", () => {
    const exitPath = arm("3");
    const first = fixture();
    expect(process.env.PI_SLICE_ID).toBeUndefined();
    first.call("read", { path: "a" }).end();
    first.call("read", { path: "b" }).end();
    const reloaded = fixture();
    expect(reloaded.call("read", { path: "c" }).preflight).toBeUndefined();
    const fourth = reloaded.call("read", { path: "d" });
    expect(fourth.preflight).toMatchObject({ block: true, reason: expect.stringContaining("SLICE_BUDGET 4/3") });
    fourth.end();
    fourth.end();
    expect(reloaded.aborts()).toBe(1);
    const afterStop = fixture();
    afterStop.emit("tool_execution_end", { toolName: "read", toolCallId: "2" });
    expect(afterStop.aborts()).toBe(0);
    expect(afterStop.reasons).toHaveLength(0);
    expect(afterStop.call("read", { path: "e" }).preflight).toMatchObject({ block: true });
    expect(JSON.parse(readFileSync(exitPath, "utf8")).turns).toBe(4);
  });

  test("I7: unwritable exit path after arming still aborts once and logs stderr diagnostic", () => {
    const subDir = join(exitDir, "vanishing");
    mkdirSync(subDir);
    const exitPath = arm("1", join(subDir, "exit.json"), "S7");
    const run = fixture();
    rmSync(subDir, { recursive: true, force: true });
    const chunks: string[] = [];
    const origWrite = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((chunk: string | Uint8Array) => {
      chunks.push(String(chunk));
      return true;
    }) as typeof process.stderr.write;
    try {
      run.call("read", { path: "a" }).end();
      const second = run.call("read", { path: "b" });
      expect(second.preflight).toMatchObject({ block: true, reason: expect.stringContaining("SLICE_BUDGET 2/1") });
      second.end();
    } finally {
      process.stderr.write = origWrite;
    }
    expect(existsSync(exitPath)).toBe(false);
    expect(run.aborts()).toBe(1);
    expect(chunks.join("")).toContain("exit write failed (ENOENT)");
  });

  test("live Pi enforces PI_SLICE_MAX_TURNS, writes PI_SLICE_EXIT and scrubs env from child processes", async () => {
    const exitPath = join(exitDir, "live-exit.json");
    const probePath = join(exitDir, "child-env.txt");
    const result = await piScenario(
      [
        [["bash", { command: `printf '%s|%s|%s' "$PI_SLICE_ID" "$PI_SLICE_MAX_TURNS" "$PI_SLICE_EXIT" > "${probePath}"` }]],
        [["read", { path: "fixture.txt" }]],
        [["write", { path: "mixed-effect.txt", content: "blocked" }]],
      ],
      "bash,read,write",
      { env: { PI_SLICE_ID: "S9", PI_SLICE_MAX_TURNS: "2", PI_SLICE_EXIT: exitPath } },
    );
    expect(result.requests).toBe(3);
    expect(result.effect).toBe(false);
    expect(readFileSync(probePath, "utf8")).toBe("||");
    const payload = JSON.parse(readFileSync(exitPath, "utf8"));
    expect(payload).toMatchObject({ protocol: "pi-slice-exit/1", slice: "S9", trigger: "SLICE_BUDGET", turns: 3 });
    expect(result.trace).toContain("SLICE_BUDGET 3/2");
  }, 15000);

  test.skipIf(!hasTimeout)("upstream Pi compatibility: timeout -s TERM -k 5 exits 124 and kills detached bash child", async () => {
    const pidFile = join(exitDir, "sleep.pid");
    const result = await piScenario(
      [[["bash", { command: `sleep 30 & pid=$!; printf '%s' "$pid" > "${pidFile}"; wait "$pid"` }]]],
      "bash",
      { commandPrefix: ["timeout", "-s", "TERM", "-k", "5", "2"], expectExit: 124 },
    );
    expect(result.exit).toBe(124);
    expect(existsSync(pidFile)).toBe(true);
    const childPid = Number(readFileSync(pidFile, "utf8").trim());
    expect(Number.isInteger(childPid) && childPid > 0).toBe(true);
    await Bun.sleep(200);
    let alive = true;
    try {
      process.kill(childPid, 0);
    } catch {
      alive = false;
    }
    expect(alive).toBe(false);
  }, 15000);
});

describe("Qwen4 async d1-2b loop nudge (D1–D8)", () => {
  function runToolTurn(run: ReturnType<typeof fixture>, index: number) {
    const step = run.call("read", { path: `file-${index}.ts` });
    expect(step.preflight).toBeUndefined();
    step.result([{ type: "text", text: `output-${index}` }], index % 2 === 0);
    step.end();
    run.emit("turn_end");
  }

  function d1Json(choice: string, probability: number) {
    const other = Number(((1 - probability) / 2).toFixed(4));
    const probabilities: Record<string, number> = {
      progressing: other,
      spinning: other,
      blocked_external: other,
    };
    probabilities[choice] = probability;
    return new Response(
      JSON.stringify({
        answers: {
          loop_state: { type: "choice", choice, confidence: probability, probabilities },
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }

  test("D5 & D6: makes zero outbound calls when disabled, unconfigured, or on non-Qwen4 models", async () => {
    let hits = 0;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        hits += 1;
        return d1Json("spinning", 0.95);
      },
    });
    try {
      process.env.CLEF_LOCAL_BASE_URL = `http://127.0.0.1:${server.port}/v1`;
      process.env.CLEF_LOCAL_API_KEY = "loopback-key";
      process.env.PI_D1_DISABLED = "1";
      const disabledRun = fixture();
      disabledRun.emit("before_agent_start");
      for (let i = 1; i <= 9; i++) runToolTurn(disabledRun, i);
      await Bun.sleep(40);
      expect(hits).toBe(0);

      delete process.env.PI_D1_DISABLED;
      process.env.PI_D1_NUDGE = "0";
      const optOutRun = fixture();
      optOutRun.emit("before_agent_start");
      for (let i = 1; i <= 9; i++) runToolTurn(optOutRun, i);
      await Bun.sleep(40);
      expect(hits).toBe(0);

      delete process.env.PI_D1_NUDGE;
      const nonQwenRun = fixture("glm-5.4");
      nonQwenRun.ctx.model = { provider: "zai", id: "glm-5.4" };
      nonQwenRun.emit("before_agent_start");
      for (let i = 1; i <= 9; i++) runToolTurn(nonQwenRun, i);
      await Bun.sleep(40);
      expect(hits).toBe(0);

      const workRoot = mkdtempSync(join(tmpdir(), "d1-guard-workorg-"));
      const origWorkOrgs = process.env.ETABLI_WORK_ORGS_FILE;
      try {
        const workOrgsFile = join(workRoot, "work-orgs");
        writeFileSync(workOrgsFile, "acme-work\n");
        const workRepo = join(workRoot, "repo");
        mkdirSync(join(workRepo, ".git"), { recursive: true });
        writeFileSync(join(workRepo, ".git", "config"), '[remote "origin"]\n\turl = git@github.com:acme-work/proj.git\n');
        process.env.ETABLI_WORK_ORGS_FILE = workOrgsFile;
        const workRun = fixture(MODEL, { cwd: workRepo });
        workRun.emit("before_agent_start");
        for (let i = 1; i <= 9; i++) runToolTurn(workRun, i);
        await Bun.sleep(40);
        expect(hits).toBe(0);
      } finally {
        if (origWorkOrgs === undefined) delete process.env.ETABLI_WORK_ORGS_FILE;
        else process.env.ETABLI_WORK_ORGS_FILE = origWorkOrgs;
        rmSync(workRoot, { recursive: true, force: true });
      }

      const emptyAgentDir = mkdtempSync(join(tmpdir(), "d1-guard-empty-agent-"));
      const origAgentDir = process.env.PI_CODING_AGENT_DIR;
      const origFetch = globalThis.fetch;
      let unconfiguredFetchCalls = 0;
      try {
        delete process.env.CLEF_LOCAL_BASE_URL;
        delete process.env.CLEF_LOCAL_API_KEY;
        delete process.env.PI_D1_DISABLED;
        delete process.env.PI_D1_NUDGE;
        process.env.PI_CODING_AGENT_DIR = emptyAgentDir;
        globalThis.fetch = ((() => {
          unconfiguredFetchCalls += 1;
          return Promise.resolve(d1Json("spinning", 0.95));
        }) as unknown) as typeof fetch;
        const unconfiguredRun = fixture();
        unconfiguredRun.emit("before_agent_start");
        for (let i = 1; i <= 9; i++) runToolTurn(unconfiguredRun, i);
        await Bun.sleep(40);
        expect(unconfiguredFetchCalls).toBe(0);
      } finally {
        globalThis.fetch = origFetch;
        if (origAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
        else process.env.PI_CODING_AGENT_DIR = origAgentDir;
        rmSync(emptyAgentDir, { recursive: true, force: true });
      }
    } finally {
      server.stop(true);
    }
  });

  test("D1, D2, D4: fires on turn_end at turns 6 and 9, caps nudges at 2, uses neutral text, and never aborts", async () => {
    let hits = 0;
    const seenStates: string[] = [];
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        hits += 1;
        const body = await req.json() as { state: string };
        seenStates.push(body.state);
        return d1Json("spinning", 0.92);
      },
    });
    try {
      delete process.env.PI_D1_DISABLED;
      process.env.CLEF_LOCAL_BASE_URL = `http://127.0.0.1:${server.port}/v1`;
      process.env.CLEF_LOCAL_API_KEY = "loopback-key";

      const run = fixture(MODEL, { hasUI: true });
      run.emit("before_agent_start");
      run.emit("turn_end");
      run.emit("turn_end");
      for (let i = 1; i <= 5; i++) runToolTurn(run, i);
      await Bun.sleep(40);
      expect(hits).toBe(0);
      expect(run.messages).toHaveLength(0);

      runToolTurn(run, 6);
      await Bun.sleep(50);
      expect(hits).toBe(1);
      expect(run.messages).toHaveLength(1);
      expect(run.messages[0]?.options).toEqual({ triggerTurn: false });
      expect(run.messages[0]?.message.customType).toBe("qwen4-d1-nudge");
      const content = String(run.messages[0]?.message.content ?? "");
      const workRepo = mkdtempSync(join(tmpdir(), "d1-nudge-work-"));
      const origHome = process.env.HOME;
      try {
        mkdirSync(join(workRepo, ".git"), { recursive: true });
        writeFileSync(join(workRepo, ".git", "config"), '[remote "origin"]\n\turl = git@github.com:acme-work/app.git\n');
        mkdirSync(join(workRepo, ".config", "etabli"), { recursive: true });
        writeFileSync(join(workRepo, ".config", "etabli", "work-orgs"), "acme-work\n");
        process.env.HOME = workRepo;
        expect(
          prBodyGuardDecision({
            cwd: workRepo,
            tool_name: "Bash",
            tool_input: { command: `git commit -m ${JSON.stringify(content)}` },
          }),
        ).toBeNull();
      } finally {
        process.env.HOME = origHome;
        rmSync(workRepo, { recursive: true, force: true });
      }
      expect(content.toLowerCase()).not.toContain("d1");
      expect(content.toLowerCase()).not.toContain("clef");
      expect(content.toLowerCase()).not.toContain("liquid");
      expect(run.entries.filter((e) => e.type === "qwen4-d1-nudge")).toHaveLength(1);
      expect(run.notifications).toHaveLength(1);
      expect(run.aborts()).toBe(0);

      for (let i = 7; i <= 9; i++) runToolTurn(run, i);
      await Bun.sleep(50);
      expect(hits).toBe(2);
      expect(run.messages).toHaveLength(2);
      expect(run.aborts()).toBe(0);

      for (let i = 10; i <= 15; i++) runToolTurn(run, i);
      await Bun.sleep(50);
      expect(hits).toBe(2);
      expect(run.messages).toHaveLength(2);
      expect(run.aborts()).toBe(0);
      expect(seenStates[0]).toContain("RECENT TOOL TURNS:\n");
      expect(seenStates[0].length).toBeLessThanOrEqual(600);
    } finally {
      server.stop(true);
    }
  });

  test("D2: bounds total classifier calls to 4 per run (turns 6, 9, 12, 15) even on repeated abstentions", async () => {
    let hits = 0;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        hits += 1;
        return d1Json("progressing", 0.91);
      },
    });
    try {
      delete process.env.PI_D1_DISABLED;
      process.env.CLEF_LOCAL_BASE_URL = `http://127.0.0.1:${server.port}/v1`;
      process.env.CLEF_LOCAL_API_KEY = "loopback-key";

      const run = fixture();
      run.emit("before_agent_start");
      for (let i = 1; i <= 21; i++) {
        runToolTurn(run, i);
        await Bun.sleep(25);
      }
      expect(hits).toBe(4);
      expect(run.messages).toHaveLength(0);
    } finally {
      server.stop(true);
    }
  });

  test("D2: pinned trigger turns never drift past turn 15 when an earlier slot is skipped while inFlight", async () => {
    let hits = 0;
    let releaseFirst: (() => void) | undefined;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        hits += 1;
        if (hits === 1) {
          return new Promise<Response>((resolve) => {
            releaseFirst = () => resolve(d1Json("progressing", 0.9));
          });
        }
        return d1Json("progressing", 0.9);
      },
    });
    try {
      delete process.env.PI_D1_DISABLED;
      process.env.CLEF_LOCAL_BASE_URL = `http://127.0.0.1:${server.port}/v1`;
      process.env.CLEF_LOCAL_API_KEY = "loopback-key";
      const run = fixture();
      run.emit("before_agent_start");
      for (let i = 1; i <= 9; i++) runToolTurn(run, i);
      await Bun.sleep(30);
      expect(hits).toBe(1);
      releaseFirst?.();
      await Bun.sleep(40);
      for (let i = 10; i <= 21; i++) {
        runToolTurn(run, i);
        await Bun.sleep(20);
      }
      expect(hits).toBe(3);
    } finally {
      server.stop(true);
    }
  });

  test("D3: aborts in-flight fetch immediately on agent_end and session_shutdown and discards stale delivery", async () => {
    for (const endEvent of ["agent_end", "session_shutdown"] as const) {
      resetD1Breaker();
      let abortedCount = 0;
      let releaseServer: (() => void) | undefined;
      const server = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch(req) {
          return new Promise<Response>((resolve) => {
            req.signal.addEventListener("abort", () => {
              abortedCount += 1;
              resolve(new Response("aborted", { status: 499 }));
            });
            releaseServer = () => resolve(d1Json("spinning", 0.95));
          });
        },
      });
      try {
        delete process.env.PI_D1_DISABLED;
        process.env.CLEF_LOCAL_BASE_URL = `http://127.0.0.1:${server.port}/v1`;
        process.env.CLEF_LOCAL_API_KEY = "loopback-key";

        const run = fixture();
        run.emit("before_agent_start");
        for (let i = 1; i <= 6; i++) runToolTurn(run, i);
        await Bun.sleep(30);
        run.emit(endEvent);
        await Bun.sleep(40);
        releaseServer?.();
        await Bun.sleep(30);
        expect(abortedCount).toBe(1);
        expect(run.messages).toHaveLength(0);
        expect(run.entries.filter((e) => e.type === "qwen4-d1-nudge")).toHaveLength(0);
      } finally {
        server.stop(true);
      }
    }
  });

  test("D3 & D8: swallows throwing appendEntry, sendMessage, and ui.notify without unhandledRejection", async () => {
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown) => rejections.push(reason);
    process.on("unhandledRejection", onRejection);
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        return d1Json("spinning", 0.95);
      },
    });
    try {
      delete process.env.PI_D1_DISABLED;
      process.env.CLEF_LOCAL_BASE_URL = `http://127.0.0.1:${server.port}/v1`;
      process.env.CLEF_LOCAL_API_KEY = "loopback-key";

      const run = fixture(MODEL, {
        hasUI: true,
        throwOnAppend: true,
        throwOnSend: true,
        throwOnNotify: true,
      });
      run.emit("before_agent_start");
      for (let i = 1; i <= 6; i++) runToolTurn(run, i);
      await Bun.sleep(60);
      expect(rejections).toHaveLength(0);
      expect(run.aborts()).toBe(0);
    } finally {
      process.off("unhandledRejection", onRejection);
      server.stop(true);
    }
  });

  test("D1, D4 & D7 live loopback Pi: delivers non-blocking qwen4-d1-nudge at tail without mutating prior context or leaking escaped JSON secrets", async () => {
    let d1Hits = 0;
    const seenBodies: string[] = [];
    const d1Server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        d1Hits += 1;
        seenBodies.push(await req.text());
        return d1Json("spinning", 0.93);
      },
    });
    try {
      const turns: ScriptedCall[][] = [
        [["bash", { command: "printf step1" }]],
        [["bash", { command: "printf step2" }]],
        [["bash", { command: "printf step3" }]],
        [["bash", { command: "printf step4" }]],
        [["bash", { command: 'printf \'{"password":"escapedSecretValue99"}\'' }]],
        [["bash", { command: "printf step6" }]],
        [["bash", { command: "sleep 0.15 && printf step7" }]],
        [["bash", { command: "printf step8" }]],
      ];
      const baseline = await piScenario(turns, "bash");
      const result = await piScenario(turns, "bash", {
        env: {
          PI_D1_DISABLED: undefined,
          CLEF_LOCAL_BASE_URL: `http://127.0.0.1:${d1Server.port}/v1`,
          CLEF_LOCAL_API_KEY: "loopback-live-key",
        },
      });
      expect(result.exit).toBe(0);
      expect(result.requests).toBe(9);
      expect(d1Hits).toBeGreaterThanOrEqual(1);
      expect(seenBodies.join("\n")).not.toContain("escapedSecretValue99");
      expect(result.trace).toContain('"customType":"qwen4-d1-nudge"');
      expect(result.trace).toContain("[loop-check]");
      expect(result.trace).not.toContain('"customType":"qwen4-loop-guard"');
      const parseTrace = (raw: string) => raw.trim().split("\n").map((line) => JSON.parse(line) as { type: string; customType?: string; message?: { role?: string; content?: unknown } });
      const baseEvents = parseTrace(baseline.trace);
      const d1Events = parseTrace(result.trace);
      const firstNudgeIdx = d1Events.findIndex((ev) => ev.customType === "qwen4-d1-nudge" || ev.message?.role === "custom");
      expect(firstNudgeIdx).toBeGreaterThanOrEqual(12);
      const normalize = (ev: { type: string; customType?: string; message?: { role?: string; content?: unknown } }) => ({
        type: ev.type,
        customType: ev.customType ?? null,
        role: ev.message?.role ?? null,
        content: ev.message?.content ?? null,
      });
      expect(d1Events.slice(0, firstNudgeIdx).map(normalize)).toEqual(baseEvents.slice(0, firstNudgeIdx).map(normalize));
    } finally {
      d1Server.stop(true);
    }
  }, 20000);
});
