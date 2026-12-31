import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const contract = read("../workflow/skills/plan-loop.md");
const section = contract.split("\n## Client-side state\n")[1]?.split("\n## ")[0] ?? "";
const plan = (name) => read(`fixtures/client-state-plans/${name}.md`);
const withoutTable = (text) => text.replace(/### Client-side state\n[\s\S]*?(?=\n## )/, "");

// The cases and classes come from the contract, so a case it drops or adds
// fails here until the fixtures follow.
const cases = [...section.matchAll(/^ {2}- (.+)[;.]$/gm)].map(([, text]) => {
  const [title, parts] = text.includes(": ") ? text.split(": ") : [text, text];
  return { title, parts: parts.split(", ").length };
});
const classes = section.match(/by class \(([^)]+)\)/)?.[1].split(", ") ?? [];

// Whether a plan adds client-side state is the planner's judgement, not
// something to read from prose: each test states it.
const gaps = (text, { addsClientState }) => {
  if (!addsClientState) return [];
  const own = text.split("### Client-side state\n")[1]?.split("\n## ")[0];
  if (!own) return ["no table"];
  const [header, , ...rows] = own
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
  const found = rows.length ? [] : ["no state"];
  let canFail = false;
  for (const { title, parts } of cases) {
    const column = header.indexOf(title);
    for (const row of rows) {
      const answers = (row[column] ?? "").split("<br>");
      if (answers.length < parts || !answers.every((answer) => /test `[^`]+`|^n\/a: \S/.test(answer)))
        found.push(`${row[0]}: ${title}`);
      if (/\bfails\b/.test(title) && !answers.every((answer) => /^n\/a: \S/.test(answer))) canFail = true;
    }
  }
  if (canFail || !/^Failures: n\/a, \S/m.test(own)) {
    if (!/^Failures, from `[^`]+:\d+`/m.test(own)) found.push("no error mapping");
    for (const name of classes) if (!own.includes(`\n- ${name}: `)) found.push(`class ${name}`);
  }
  if (!own.includes("\nAfter a finding: § Client-side state\n")) found.push("no reminder");
  return found;
};

test("the contract lists the cases and the failure classes", () => {
  assert.deepEqual(cases.map(({ parts }) => parts), [4, 1, 1, 3, 1, 1, 2]);
  assert.deepEqual(classes, ["temporary", "refusal", "invalid", "unknown"]);
});

for (const name of ["collapsible-section", "shared-permission"]) {
  test(`${name}: not READY without the table, READY with it`, () => {
    assert.deepEqual(gaps(withoutTable(plan(name)), { addsClientState: true }), ["no table"]);
    assert.deepEqual(gaps(plan(name), { addsClientState: true }), []);
  });
}

test("a missing case, test or failure class is a gap", () => {
  const permission = plan("shared-permission");
  const check = (from, to) => {
    assert.ok(permission.includes(from));
    return gaps(permission.replace(from, to), { addsClientState: true });
  };
  assert.deepEqual(check("<br>empty id: refused, no request, test `refuses an empty id`", ""), [
    "cached answer: the subject changes",
  ]);
  assert.deepEqual(check("dropped, test `ignores a late answer`", "dropped"), [
    "cached answer: an older request answers after a newer one",
  ]);
  assert.deepEqual(check("After a finding: § Client-side state", ""), ["no reminder"]);
  assert.deepEqual(check("\n- refusal: ", "\n- 403: "), ["class refusal"]);
});

test("failures are n/a only when no state can fail", () => {
  const ignored = plan("shared-permission").replace(/^Failures, from [\s\S]*?(?=\n\n## )/m, "Failures: n/a, ignored");
  const allGaps = ["no error mapping", ...classes.map((name) => `class ${name}`)];
  const request = /pending: "Edit" disabled.*?test `does not cache a failure`/;
  const batch = /the failed rows are asked again.*?test `keeps the rows that answered`/;
  const noRequest = "n/a: no request<br>n/a: no request<br>n/a: no request";
  const check = (text) => gaps(text, { addsClientState: true });
  assert.match(ignored, /^Failures: n\/a, ignored$/m);
  assert.match(ignored, request);
  assert.match(ignored, batch);
  assert.deepEqual(check(ignored), allGaps);
  assert.deepEqual(check(ignored.replace(request, noRequest)), allGaps);
  assert.deepEqual(check(ignored.replace(batch, "n/a: no batch")), allGaps);
  assert.deepEqual(check(ignored.replace(request, noRequest).replace(batch, "n/a: no batch")), []);
});

test("a plan with no client state owes nothing", () => {
  const text = plan("no-client-state");
  assert.equal(withoutTable(text), text);
  assert.deepEqual(gaps(text, { addsClientState: false }), []);
});
