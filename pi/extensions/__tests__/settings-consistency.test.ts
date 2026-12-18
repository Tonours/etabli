import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

type LocalPackage = {
  source: string;
  extensions?: string[];
  skills?: string[];
  prompts?: string[];
  themes?: string[];
};

const settings = JSON.parse(
  readFileSync(new URL("../../agent/settings.json", import.meta.url), "utf-8"),
) as {
  packages: Array<string | LocalPackage>;
};

const modelRouting = JSON.parse(
  readFileSync(new URL("../../../workflow/runtime/model-routing.json", import.meta.url), "utf-8"),
) as {
  pi_enabled_models: string[];
  pi_default: string;
  models: Record<string, {
    family: string;
    role?: string;
    harness: string;
    provider?: string;
    model: string | null;
    host_local?: boolean;
  }>;
  author_family_routes: Record<string, string[]>;
  tasks: {
    hybrid_plan_local_impl: {
      plan: string;
      implement: string;
      advisory: string[];
      fallback: string[];
      triggers: string[];
      limits: {
        failed_attempts: number;
        identical_red_checks: number;
        slice_turns: number;
        max_advisory_per_slice: number;
        max_advisory_per_run: number;
      };
    };
  };
};

const adversaryPolicy = JSON.parse(
  readFileSync(new URL("../../../workflow/runtime/adversary-model-policy.json", import.meta.url), "utf-8"),
) as {
  frontier_pool: Array<{ family: string; model: string; routes: Array<{ harness: string; model: string }> }>;
};

const piModels = JSON.parse(
  readFileSync(new URL("../../models.json", import.meta.url), "utf-8"),
) as {
  providers: Record<string, { apiKey?: string; models: unknown[] }>;
};

const installScript = readFileSync(
  new URL("../../../scripts/lib/install-main.sh", import.meta.url),
  "utf-8",
);
const deployAgentWorkflowScript = readFileSync(
  new URL("../../../scripts/deploy-agent-workflow", import.meta.url),
  "utf-8",
);
const settingsSyncModule = readFileSync(
  new URL("../../../scripts/lib/pi-agent-settings-sync.mjs", import.meta.url),
  "utf-8",
);
const skillCatalog = readFileSync(
  new URL("../../../workflow/runtime/skill-surface.tsv", import.meta.url),
  "utf-8",
)
  .split("\n")
  .filter((line) => line && !line.startsWith("#"))
  .map((line) => {
    const [name, source, piCore, locked] = line.split("\t");
    return {
      name,
      source,
      piCore: piCore === "1",
      locked: locked === "1",
    };
  });

function packageIdentity(source: string): string {
  return /^(npm:(?:@[^/]+\/)?[^@]+)@/.exec(source)?.[1] ?? source.replace(/@[^/@]*$/, "");
}

function packageBySource(source: string): LocalPackage | undefined {
  return settings.packages.find((entry): entry is LocalPackage => {
    return (
      typeof entry === "object" &&
      entry !== null &&
      packageIdentity(entry.source) === packageIdentity(source)
    );
  });
}

function installCoreSkills(): string[] {
  return skillCatalog
    .filter((skill) => skill.source === "etabli" && skill.piCore)
    .map((skill) => skill.name.split("/")[1]);
}

function packageSources(): string[] {
  return settings.packages.map((entry) =>
    typeof entry === "string" ? entry : entry.source,
  );
}

function intersectAuthorFamilyRoutes(families: [string, ...string[]]): string[] {
  const [first, ...others] = families;
  return modelRouting.author_family_routes[first].filter((alias) =>
    others.every((family) => modelRouting.author_family_routes[family].includes(alias)),
  );
}

describe("Pi settings consistency", () => {
  test("Pi first-party skills come from the catalog, not a settings keeper list", () => {
    expect(packageBySource("local:etabli-workflow")).toBeUndefined();
    expect(settingsSyncModule).toContain('"local:etabli-workflow"');
  });

  test("keeps the Pi core skill list synchronized across bootstrap scripts", () => {
    expect(deployAgentWorkflowScript).toContain("skillRecords(repoDir)");
    expect(installScript).toContain('"$BOOTSTRAP_DIR/deploy-agent-workflow" --apply');

    const keepList = [
      "plan-loop",
      "plan-implement",
      "adversary",
      "review",
      "code-quality",
      "implement",
      "linear-ticket-create",
      "write-direct",
      "pr",
      "thermo-nuclear-code-quality-review",
      "pr-council-review",
    ];
    expect(installCoreSkills().sort()).toEqual([...keepList].sort());
    expect(
      skillCatalog.find((skill) => skill.name === "shared/code-quality"),
    ).toMatchObject({ piCore: true });
    expect(keepList).toHaveLength(11);
    for (const banned of ["ponytail", "deslop", "code-simplifier"]) {
      expect(installCoreSkills()).not.toContain(banned);
    }
  });

  test("loads only the quasi-vanilla Pi package surface", () => {
    const sources = packageSources();

    // Present
    expect(packageBySource("npm:mitsupi")).toMatchObject({
      extensions: [],
      skills: ["github", "commit"],
      prompts: [],
      themes: [],
    });
    expect(packageBySource("git:github.com/badlogic/pi-skills")).toBeUndefined();
    expect(packageBySource("npm:pi-mcp-adapter")).toBeUndefined();
    expect(packageBySource("npm:@zenspc/pi-pstack")).toBeUndefined();
    expect(packageBySource("npm:pi-subagents")).toBeUndefined();

    // Removed from quasi-vanilla profile
    expect(packageBySource("npm:@narumitw/pi-goal")).toBeUndefined();
    expect(packageBySource("npm:pi-autoresearch")).toBeUndefined();
    expect(packageBySource("npm:pi-simplify")).toBeUndefined();
    expect(packageBySource("npm:pi-cursor-sdk")).toBeUndefined();
    expect(packageBySource("npm:pi-hooks")).toBeUndefined();
    expect(packageBySource("npm:glimpseui")).toBeUndefined();
    expect(packageBySource("npm:@tintinweb/pi-tasks")).toBeUndefined();
    expect(packageBySource("npm:pi-lens")).toBeUndefined();
    expect(packageBySource("npm:pi-interview")).toBeUndefined();
    expect(
      packageBySource("npm:@tintinweb/pi-subagents@0.13.0"),
    ).toBeUndefined();
    expect(settings.packages).not.toContain(
      "https://github.com/davebcn87/pi-autoresearch",
    );
    expect(settings.packages).not.toContain("npm:glimpseui");
    expect(packageBySource("npm:@agwab/pi-workflow@0.8.1")).toBeUndefined();
    expect(packageBySource("npm:@agwab/pi-workflow")).toBeUndefined();

    // Installer delegates surface convergence; deploy owns settings synchronization.
    expect(installScript).toContain('"$BOOTSTRAP_DIR/deploy-agent-workflow" --apply');
    expect(deployAgentWorkflowScript).toContain("pi-agent-settings-sync.mjs");
    expect(settingsSyncModule).toContain('"npm:pi-mcp-adapter",');
    expect(settingsSyncModule).toContain('"npm:pi-subagents",');
    expect(settingsSyncModule).toContain('"npm:@tintinweb/pi-subagents",');
    expect(settingsSyncModule).toContain('"npm:pi-hooks",');
    expect(settingsSyncModule).not.toContain('"npm:@agwab/pi-workflow@0.8.1",');
  });

  test("enables native Pi codemode in only mode with low default thinking", () => {
    const typed = settings as typeof settings & {
      defaultTools?: string[];
      codemode?: { mode?: string };
      defaultThinkingLevel?: string;
    };
    expect(typed.defaultTools).toEqual(["+codemode"]);
    expect(typed.codemode).toEqual({ mode: "only" });
    expect(typed.defaultThinkingLevel).toBe("low");
  });

  test("enables the exact managed model set without retired aliases", () => {
    const enabledModels = (
      settings as typeof settings & { enabledModels: string[] }
    ).enabledModels;

    const expected = modelRouting.pi_enabled_models.map((key) => {
      const model = modelRouting.models[key];
      return `${model.provider}/${model.model}`;
    });
    expect(enabledModels).toEqual(expected);
    expect(enabledModels).toEqual([
      "zai/glm-5.4",
      "zai/glm-5.3-flash",
      "basalt-local/qwen4-35b-a3b-abliterated",
    ]);
  });

  test("keeps the adversary pool aligned with the author-family routes", () => {
    const aliases = [...new Set(Object.values(modelRouting.author_family_routes).flat())];
    const expected = aliases.map((alias) => {
      const { family, harness, model, provider } = modelRouting.models[alias];
      return { family, harness, model: harness === "pi" ? `${provider}/${model}` : model };
    });
    const actual = adversaryPolicy.frontier_pool.flatMap(({ family, model, routes }) => {
      expect(routes[0]?.model.split("/").at(-1)).toBe(model);
      return routes.map((route) => ({ family, ...route }));
    });
    expect(actual).toEqual(expect.arrayContaining(expected));
    expect(actual).toHaveLength(expected.length);
  });

  test("registers local Qwen with the configured cross-family review routes", () => {
    const localModel = modelRouting.models.qwen4_local;
    expect(localModel).toEqual({
      family: "qwen",
      harness: "pi",
      provider: "basalt-local",
      model: "qwen4-35b-a3b-abliterated",
      host_local: true,
    });
    expect(modelRouting.author_family_routes.qwen).toEqual(["sol", "astra", "opus", "glm"]);
    expect(adversaryPolicy.frontier_pool.some(
      ({ family, model, routes }) =>
        family === localModel.family ||
        model === localModel.model ||
        routes.some(
          (route) =>
            route.model === localModel.model ||
            route.model === `${localModel.provider}/${localModel.model}`,
        ),
    )).toBe(false);
    expect(modelRouting.pi_enabled_models).toContain("qwen4_local");
  });

  test("isolates local d1 classifier from chat, review, and hybrid execution pools", () => {
    const classifier = modelRouting.models.d1_local;
    expect(classifier).toEqual({
      family: "liquid",
      role: "classifier",
      harness: "pi",
      provider: "clef-local",
      model: "d1-2b",
      host_local: true,
    });
    expect(modelRouting.pi_enabled_models).not.toContain("d1_local");
    expect(Object.keys(modelRouting.author_family_routes)).not.toContain("liquid");
    expect(Object.values(modelRouting.author_family_routes).flat()).not.toContain("d1_local");
    expect(adversaryPolicy.frontier_pool.some(
      ({ family, model, routes }) =>
        family === classifier.family ||
        model === classifier.model ||
        routes.some(
          (route) =>
            route.model === classifier.model ||
            route.model === `${classifier.provider}/${classifier.model}`,
        ),
    )).toBe(false);
    const hybrid = modelRouting.tasks.hybrid_plan_local_impl;
    expect([hybrid.plan, hybrid.implement, ...hybrid.advisory, ...hybrid.fallback]).not.toContain("d1_local");
    expect(Object.keys(piModels.providers).sort()).toEqual(["basalt-local", "zai"]);
  });

  test("pins the hybrid plan and implementation routing contract", () => {
    const { plan, implement, advisory, fallback, triggers, limits } =
      modelRouting.tasks.hybrid_plan_local_impl;
    expect(plan).toBe("opusplan");
    expect(implement).toBe("qwen4_local");
    expect(advisory).toEqual(["opus", "sol"]);
    expect(fallback).toEqual(["sonnet", "glm"]);
    const modelAliases = Object.keys(modelRouting.models);
    for (const alias of [plan, implement, ...advisory, ...fallback]) {
      expect(modelAliases).toContain(alias);
    }
    expect(triggers).toEqual([
      "FAILED_HYPOTHESIS_2X",
      "IDENTICAL_RED_3X",
      "PLAN_DRIFT",
      "SLICE_BUDGET",
      "POLICY_OR_GUARD_BLOCK",
    ]);
    expect(limits).toEqual({
      failed_attempts: 2,
      identical_red_checks: 3,
      slice_turns: 12,
      max_advisory_per_slice: 2,
      max_advisory_per_run: 3,
    });
  });

  test("detects when hybrid authorship exhausts cross-family review routes", () => {
    expect(intersectAuthorFamilyRoutes(["openai", "qwen"])).toEqual(["opus", "glm"]);
    expect(intersectAuthorFamilyRoutes(["anthropic", "qwen"])).toEqual(["sol", "astra", "glm"]);
    expect(intersectAuthorFamilyRoutes(["anthropic", "qwen", "openai"])).toEqual(["glm"]);
    expect(intersectAuthorFamilyRoutes(["anthropic", "qwen", "zai"])).toEqual(["sol", "astra"]);
    expect(intersectAuthorFamilyRoutes(["anthropic", "qwen", "openai", "zai"])).toEqual([]);
  });

  test("registers the managed GLM default with vision and supported thinking levels", () => {
    expect(piModels.providers.zai.models).toContainEqual(expect.objectContaining({
      id: modelRouting.models[modelRouting.pi_default].model,
      input: ["text", "image"],
      contextWindow: 1_000_000,
      maxTokens: 131_072,
      thinkingLevelMap: expect.objectContaining({ low: "low", medium: "high", high: "high", max: "max" }),
    }));
  });

  test("registers local Basalt Qwen4 with native thinking levels and drops retired providers", () => {
    expect(Object.keys(piModels.providers).sort()).toEqual(["basalt-local", "zai"]);
    expect(piModels.providers["basalt-local"].apiKey).toBe("$BASALT_API_KEY");
    expect(piModels.providers["basalt-local"].models).toContainEqual(expect.objectContaining({
      id: modelRouting.models.qwen4_local.model,
      input: ["text", "image"],
      contextWindow: 262_144,
      maxTokens: 16_384,
      compat: expect.objectContaining({
        supportsReasoningEffort: true,
        thinkingFormat: "chat-template",
        sendSessionAffinityHeaders: true,
      }),
      thinkingLevelMap: {
        minimal: null,
        low: "low",
        medium: null,
        high: "high",
        xhigh: "xhigh",
        max: null,
      },
    }));
  });

  test("keeps the default model selectable", () => {
    const typed = settings as typeof settings & {
      enabledModels: string[];
      defaultProvider: string;
      defaultModel: string;
    };
    expect(typed.enabledModels).toContain(
      `${typed.defaultProvider}/${typed.defaultModel}`,
    );
    const model = modelRouting.models[modelRouting.pi_default];
    expect(model.provider).toBe(typed.defaultProvider);
    expect(model.model).toBe(typed.defaultModel);
  });
});
