import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { clampThinkingLevel, type Model } from "@earendil-works/pi-ai";
import { resolveSamplingParams } from "../../../node_modules/@earendil-works/pi-ai/dist/api/simple-options.js";

const gemmaFixture = {
  id: "gemma-4-e4b",
  name: "Mac mini Gemma 4 E4B",
  api: "openai-completions",
  provider: "macmini-gemma",
  baseUrl: "http://127.0.0.1:8083/v1",
  reasoning: true,
  input: ["text"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 131056,
  maxTokens: 4096,
  samplingParams: {
    temperature: 0.2,
    top_p: 0.95,
    top_k: 64,
    min_p: 0,
    thinking_budget_tokens: 0,
    chat_template_kwargs: { enable_thinking: false },
  },
  samplingParamsByThinkingLevel: {
    off: { thinking_budget_tokens: 0, chat_template_kwargs: { enable_thinking: false } },
    minimal: { thinking_budget_tokens: 128, chat_template_kwargs: { enable_thinking: true } },
    low: { thinking_budget_tokens: 512, chat_template_kwargs: { enable_thinking: true } },
    medium: { thinking_budget_tokens: 1024, chat_template_kwargs: { enable_thinking: true } },
    high: { thinking_budget_tokens: 2048, chat_template_kwargs: { enable_thinking: true } },
  },
} as unknown as Model<"openai-completions">;

test("installed resolver distinguishes supported levels and clamps unsupported high levels", () => {
  for (const [level, expected] of [["off", 0], ["minimal", 128], ["low", 512], ["medium", 1024], ["high", 2048], ["xhigh", 2048], ["max", 2048]] as const) {
    const params = resolveSamplingParams(gemmaFixture, level);
    expect(params?.thinking_budget_tokens).toBe(expected);
    expect(params?.chat_template_kwargs).toEqual({ enable_thinking: expected > 0 });
    expect(gemmaFixture.maxTokens).toBeGreaterThan(expected);
  }
  expect(clampThinkingLevel(gemmaFixture, "xhigh")).toBe("high");
  expect(clampThinkingLevel(gemmaFixture, "max")).toBe("high");
});

test("basalt-local Qwen4 exposes off/low/high/xhigh and clamps hidden tiers", () => {
  const data = JSON.parse(readFileSync(new URL("../../../models.json", import.meta.url), "utf8")) as {
    providers: Record<string, { models: Model<"openai-completions">[] }>;
  };
  const model = data.providers["basalt-local"]!.models[0]!;
  expect(clampThinkingLevel(model, "off")).toBe("off");
  expect(clampThinkingLevel(model, "low")).toBe("low");
  expect(clampThinkingLevel(model, "high")).toBe("high");
  expect(clampThinkingLevel(model, "xhigh")).toBe("xhigh");
  expect(clampThinkingLevel(model, "max")).toBe("xhigh");
  expect(resolveSamplingParams(model, "off")?.temperature).toBe(0.7);
  expect(resolveSamplingParams(model, "off")?.presence_penalty).toBe(1.0);
  expect(resolveSamplingParams(model, "low")?.temperature).toBe(1.0);
  expect(resolveSamplingParams(model, "low")?.presence_penalty).toBe(1.5);
  expect(resolveSamplingParams(model, "low")?.penalty_last_n).toBe(256);
  expect(resolveSamplingParams(model, "low")?.reasoning_budget_tokens).toBe(2048);
  expect(resolveSamplingParams(model, "high")?.reasoning_budget_tokens).toBe(4096);
  expect(resolveSamplingParams(model, "xhigh")?.reasoning_budget_tokens).toBe(12288);
});
