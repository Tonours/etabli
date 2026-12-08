import { describe, test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../skills/work/orch-review/scripts/orch-review.mjs", import.meta.url));
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
const ok = (...args) => {
  const child = run(...args);
  assert.equal(child.status, 0, child.stderr);
  return JSON.parse(child.stdout);
};

const PLAIN_DIFF = "diff --git a/src/sum.ts b/src/sum.ts\n+export const sum = (a: number, b: number) => a + b;\n";
const fence = (value) => `Report prose.\n\n\`\`\`json\n${JSON.stringify(value)}\n\`\`\`\n\nVerdict: GO\nSTATUS: complete\n`;
const finding = (over = {}) => ({ title: "Wrong sum", severity: "HIGH", file: "src/sum.ts", line: 1, evidence: "a + b", proof: "returns a string", fix: "coerce", ...over });

describe("orch-review", () => {
  let dir;
  const write = (name, text) => writeFileSync(join(dir, name), text);
  const reply = (key, value) => write(`review-${key}.md`, typeof value === "string" ? value : fence(value));
  const planned = (diff = PLAIN_DIFF, files = "src/sum.ts\n") => {
    write("diff.patch", diff);
    write("files.txt", files);
    return ok("plan", "--dir", dir);
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "orch-review-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("an empty diff is refused with exit 2", () => {
    write("diff.patch", "  \n");
    const child = run("plan", "--dir", dir);
    assert.equal(child.status, 2);
    assert.match(child.stderr, /nothing to review/);
    assert.equal(existsSync(join(dir, "dimensions.json")), false);
  });

  test("a missing diff is refused with exit 2", () => {
    assert.equal(run("plan", "--dir", dir).status, 2);
  });

  test("plain typescript runs quality and language, with no security dimension", () => {
    const out = planned();
    assert.deepEqual(out.dimensions.map((d) => [d.key, d.axis]), [["quality", "Logic"], ["language", "Logic"]]);
    const brief = readFileSync(join(dir, "brief-quality.md"), "utf8");
    assert.match(brief, /Prompt Defense Baseline/);
    assert.match(brief, /correctness & quality/);
    assert.ok(brief.includes(join(dir, "diff.patch")));
  });

  test("a token in a changed path adds the security dimension on the Threat axis", () => {
    const out = planned(PLAIN_DIFF, "src/token-store.ts\n");
    assert.deepEqual(out.dimensions.at(-1), {
      key: "security",
      label: "security (OWASP, secrets, injection)",
      axis: "Threat",
      reference: "security-reviewer.md",
      brief: join(dir, "brief-security.md"),
      reply: join(dir, "review-security.md"),
    });
  });

  test("a non-typescript change runs quality only", () => {
    const out = planned("diff --git a/app.py b/app.py\n+x = 1\n", "app.py\n");
    assert.deepEqual(out.dimensions.map((d) => d.key), ["quality"]);
    rmSync(join(dir, "dimensions.json"));
    assert.equal(ok("plan", "--dir", dir, "--language", "python").skippedLanguage, "python");
  });

  test("a change where typescript is not the majority gets no language reviewer", () => {
    const out = planned(PLAIN_DIFF, "src/sum.ts\napp.py\nlib.py\nREADME.md\n");
    assert.deepEqual(out.dimensions.map((d) => d.key), ["quality"]);
    assert.equal(out.language, null);
  });

  test("a clean run approves", () => {
    planned();
    reply("quality", { verdict: "APPROVE", findings: [] });
    reply("language", { verdict: "APPROVE", findings: [finding({ severity: "LOW", proof: undefined })] });
    ok("merge", "--dir", dir);
    const out = ok("verdict", "--dir", dir);
    assert.equal(out.verdict, "APPROVE");
    assert.equal(out.incomplete, false);
    assert.equal(out.advisory.length, 1);
    assert.deepEqual(out.stats, { dimensions: 2, failed: 0, raw: 1, unique: 1, confirmed: 0, unverified: 0, uncertain: 0, refuted: 0 });
  });

  for (const [name, text] of [
    ["has no json block", "Looks fine.\nSTATUS: complete\n"],
    ["is missing", null],
    ["has a HIGH without proof", fence({ verdict: "CHANGES_REQUESTED", findings: [finding({ proof: undefined })] })],
    ["has an unknown key", fence({ verdict: "APPROVE", findings: [], note: "x" })],
    ["has a bad severity", fence({ verdict: "APPROVE", findings: [finding({ severity: "BLOCKER" })] })],
    ["has an empty evidence", fence({ verdict: "APPROVE", findings: [finding({ severity: "LOW", evidence: "" })] })],
    ["has a json block that does not parse", "```json\n{verdict:\n```\n"],
    ["is truncated", fence({ verdict: "APPROVE", findings: [] }).replace("STATUS: complete", "STATUS: truncated")],
    ["requests changes without a blocker", fence({ verdict: "CHANGES_REQUESTED", findings: [finding({ severity: "MEDIUM" })] })],
  ]) {
    test(`a review that ${name} fails its dimension and the verdict closed`, () => {
      planned();
      reply("quality", { verdict: "APPROVE", findings: [] });
      if (text !== null) reply("language", text);
      const merged = ok("merge", "--dir", dir);
      assert.equal(merged.failedDimensions[0].dimension, "language");
      const out = ok("verdict", "--dir", dir);
      assert.equal(out.verdict, "CHANGES_REQUESTED");
      assert.equal(out.incomplete, true);
      assert.equal(out.stats.failed, 1);
    });
  }

  test("the same evidence from two dimensions merges at the stricter severity", () => {
    planned();
    reply("quality", { verdict: "APPROVE", findings: [finding({ severity: "MEDIUM", evidence: "a  +   b" })] });
    reply("language", { verdict: "CHANGES_REQUESTED", findings: [finding({ title: "Other phrasing", line: 9, evidence: "A + B" })] });
    const merged = ok("merge", "--dir", dir);
    assert.equal(merged.raw, 2);
    assert.equal(merged.candidates.length, 1);
    assert.equal(merged.candidates[0].severity, "HIGH");
    assert.deepEqual(merged.candidates[0].dimensions, ["quality", "language"]);
    assert.match(readFileSync(join(dir, "brief-verify-1.md"), "utf8"), /Claimed proof: returns a string/);
  });

  test("findings on different files stay apart", () => {
    planned();
    reply("quality", { verdict: "CHANGES_REQUESTED", findings: [finding(), finding({ file: "src/other.ts" })] });
    reply("language", { verdict: "APPROVE", findings: [] });
    assert.equal(ok("merge", "--dir", dir).candidates.length, 2);
  });

  const verified = (verify) => {
    planned();
    reply("quality", { verdict: "CHANGES_REQUESTED", findings: [finding()] });
    reply("language", { verdict: "APPROVE", findings: [] });
    ok("merge", "--dir", dir);
    if (verify !== null) write("verify-1.md", typeof verify === "string" ? verify : fence(verify));
    return ok("verdict", "--dir", dir);
  };

  test("a confirmed blocker requests changes", () => {
    const out = verified({ isReal: true, confidence: 0.9, reasoning: "holds" });
    assert.equal(out.verdict, "CHANGES_REQUESTED");
    assert.equal(out.stats.confirmed, 1);
    assert.equal(out.blocking[0].note, undefined);
  });

  for (const [name, verify] of [
    ["is missing", null],
    ["has no json block", "I think it is wrong.\n"],
    ["has an out-of-range confidence", { isReal: false, confidence: 1.5, reasoning: "x" }],
    ["has an unknown key", { isReal: false, confidence: 0.9, reasoning: "x", extra: 1 }],
    ["has a string isReal", { isReal: "false", confidence: 0.9, reasoning: "x" }],
    ["does not parse", "```json\n{isReal:\n```\nSTATUS: complete\n"],
    ["is truncated", fence({ isReal: false, confidence: 0.9, reasoning: "x" }).replace("STATUS: complete", "STATUS: truncated")],
  ]) {
    test(`a verifier reply that ${name} keeps the blocker as unverified`, () => {
      const out = verified(verify);
      assert.equal(out.verdict, "CHANGES_REQUESTED");
      assert.equal(out.stats.unverified, 1);
      assert.equal(out.blocking[0].note, "could not be verified — kept as blocking");
    });
  }

  test("a low-confidence refutation keeps the blocker as uncertain", () => {
    const out = verified({ isReal: false, confidence: 0.6, reasoning: "maybe" });
    assert.equal(out.verdict, "CHANGES_REQUESTED");
    assert.equal(out.stats.uncertain, 1);
    assert.equal(out.blocking[0].note, "verifier could not confidently refute — kept as blocking");
  });

  test("a confident refutation at the 0.8 threshold moves the finding to advisory", () => {
    const out = verified({ isReal: false, confidence: 0.8, reasoning: "false positive" });
    assert.equal(out.verdict, "APPROVE");
    assert.equal(out.blocking.length, 0);
    assert.equal(out.stats.refuted, 1);
    assert.equal(out.advisory[0].note, "refuted by adversarial verifier");
    assert.equal(out.advisory[0].brief, undefined);
  });

  test("the last json block wins over earlier ones", () => {
    const out = verified(`${fence({ isReal: false, confidence: 0.95, reasoning: "draft" })}${fence({ isReal: true, confidence: 0.7, reasoning: "final" })}`);
    assert.equal(out.stats.confirmed, 1);
  });

  test("a reused run dir is refused and verdict needs a merge", () => {
    planned();
    assert.equal(run("plan", "--dir", dir).status, 2);
    assert.notEqual(run("verdict", "--dir", dir).status, 0);
  });

  test("unknown options and commands exit 2", () => {
    assert.equal(run("plan", "--dir", dir, "--force", "x").status, 2);
    assert.equal(run("merge", "--dir", dir, "--language", "go").status, 2);
    assert.equal(run("ship", "--dir", dir).status, 2);
    assert.equal(run("plan").status, 2);
  });
});
