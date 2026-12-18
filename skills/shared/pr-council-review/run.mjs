#!/usr/bin/env node
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const USAGE = "usage: run.mjs <PR number or URL> [owner/repo] [--dry-run] [--model NAME] [--effort low|medium|high|xhigh|max]";
const EXIT = { CLEAN: 0, FINDINGS: 1, INCOMPLETE: 4 };
const TIMEOUT_MS = Number(process.env.PR_REVIEW_TIMEOUT_MS) || 20 * 60_000;

function parseArgs(argv) {
  const options = { post: true, model: "claude-opus-5-5", effort: "medium" };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") options.post = false;
    else if (arg === "--post") options.post = true;
    else if (arg === "--model" || arg === "--effort") options[arg.slice(2)] = argv[++i];
    else if (arg.startsWith("-")) return null;
    else positional.push(arg);
  }
  const [target = "", repo, extra] = positional;
  const url = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/.exec(target);
  const number = url?.[2] ?? /^#?(\d+)$/.exec(target)?.[1];
  if (!number || extra || (repo && !/^[\w.-]+\/[\w.-]+$/.test(repo)) || (repo && url && repo !== url[1])) return null;
  if (!/^[\w.[\]-]+$/.test(options.model ?? "") || !/^(low|medium|high|xhigh|max)$/.test(options.effort ?? "")) return null;
  return { ...options, number, repo: repo ?? url?.[1] };
}

const run = (command, args, input) =>
  execFileSync(command, args, { encoding: "utf8", input, stdio: ["pipe", "pipe", "inherit"], maxBuffer: 64 << 20 }).trim();
const git = (...args) => run("git", ["-c", "core.hooksPath=/dev/null", ...args]);
const gh = (args, input) => run("gh", args, input);

const readPr = (number, repo) =>
  JSON.parse(gh(["pr", "view", number, "--repo", repo, "--json", "state,headRefOid,baseRefName,baseRefOid,title,body,url,author"]));

function fetched(ref) {
  git("fetch", "-q", "--no-tags", "origin", ref);
  return git("rev-parse", "FETCH_HEAD");
}

// The PR as one commit on its merge base, with the PR description as its message.
function snapshot(pr, number) {
  fetched(`refs/heads/${pr.baseRefName}`);
  const head = fetched(`refs/pull/${number}/head`);
  if (head !== pr.headRefOid) throw new Error(`origin serves ${head} for this PR, GitHub says ${pr.headRefOid}`);
  const parent = git("merge-base", pr.baseRefOid, head);
  if (parent === head) throw new Error("the PR changes nothing");
  const message = `${pr.title}\n\n${pr.body ?? ""}\n`;
  return { parent, commit: run("git", ["commit-tree", `${head}^{tree}`, "-p", parent], message) };
}

// /code-review obeys the rules files it reads: the PR may change them in the diff, not for its own review.
function restoreRules(tree, parent) {
  const globs = ["CLAUDE.md", "CLAUDE.local.md", "AGENTS.md", ".claude/**"].map((name) => `:(glob)**/${name}`);
  const changed = git("-C", tree, "diff", "--name-only", "--no-renames", "-z", parent, "HEAD", "--", ...globs).split("\0").filter(Boolean);
  if (changed.length > 0) git("-C", tree, "--literal-pathspecs", "restore", `--source=${parent}`, "--worktree", "--", ...changed);
}

let child;
let stopped = false;
function stop() {
  stopped = true;
  try {
    if (child) process.kill(-child.pid, "SIGTERM");
  } catch {}
}

// The PR author writes the reviewed files: no user or project settings, hooks, MCP, web or edits.
// Without an allow rule, a read outside the worktree or any other command is denied.
function review(cwd, range, { model, effort }) {
  const args = ["-p", `/code-review ${effort} ${range}`, "--model", model, "--effort", effort,
    "--permission-mode", "default", "--allowedTools", "Agent,Skill",
    "--disallowedTools", "WebFetch,WebSearch,Edit,Write,NotebookEdit",
    "--strict-mcp-config", "--setting-sources", "", "--settings", '{"disableAllHooks":true}', "--output-format", "json"];
  const env = { ...process.env, ENABLE_CLAUDEAI_MCP_SERVERS: "false", CLAUDE_CODE_SUBAGENT_MODEL: model };
  return new Promise((resolve, reject) => {
    if (stopped) return reject(new Error("interrupted"));
    child = spawn(process.env.PR_REVIEW_CLAUDE ?? "claude", args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "inherit"] });
    const timer = setTimeout(stop, TIMEOUT_MS);
    let out = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => (out += chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      if (stopped) return reject(new Error("the review was interrupted or timed out"));
      try {
        const result = JSON.parse(out);
        if (code !== 0 || result.is_error || result.subtype !== "success" || !result.result) throw new Error(result.subtype);
        resolve(result);
      } catch (error) {
        reject(new Error(`claude exited ${code} without a complete result (${error.message})`));
      }
    });
  });
}

const SEVERITY = { "🔴": "important", "🟡": "nit", "🟣": "pre_existing" };
const LABEL = { important: "Must fix", nit: "Preferential", pre_existing: "Pre-existing" };

// /code-review answers with a JSON list or a counted, numbered list. Anything else is null, never clean.
export function parseFindings(text) {
  const block = /```json\s*\n([\s\S]*?)\n```/.exec(text)?.[1] ?? (/^\s*\[[\s\S]*\]\s*$/.test(text) ? text : undefined);
  if (block !== undefined) {
    try {
      const list = JSON.parse(block);
      const valid = Array.isArray(list) && list.every((item) => typeof item?.file === "string" && typeof item.summary === "string");
      if (!valid) return null;
      return list.map(({ file, line, severity, summary, failure_scenario: scenario }) => ({
        file, line, severity, text: summary, ...(scenario ? { scenario } : {}),
      }));
    } catch {
      return null;
    }
  }
  const declared = /^\**(\d+|No) findings?\b/im.exec(text)?.[1];
  if (declared === undefined) return null;
  const items = [...text.matchAll(/^\d+\. (🔴|🟡|🟣)[^`\n]*`([^`\n]+?):(\d+)[^`\n]*`:? *([\s\S]*?)(?=\n+\d+\. (?:🔴|🟡|🟣)|$(?![\s\S]))/gmu)];
  if (items.length !== (Number(declared) || 0)) return null;
  return items.map(([, mark, file, line, body]) => ({ file, line: Number(line), severity: SEVERITY[mark], text: body.trim() }));
}

// New-side lines GitHub accepts a comment on; one line outside the diff makes it refuse the whole review.
export function commentable(diff) {
  const lines = new Set();
  let file;
  for (const row of diff.split("\n")) {
    if (row.startsWith("diff --git ")) file = undefined;
    else if (file === undefined && row.startsWith("+++ b/")) file = row.slice(6).replace(/\t$/, "");
    const hunk = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(row);
    if (file && hunk) for (let i = 0; i < Number(hunk[2] ?? 1); i++) lines.add(`${file}:${Number(hunk[1]) + i}`);
  }
  return lines;
}

export function reviewPayload(findings, head, lines) {
  const sha = `\`${head.slice(0, 7)}\``;
  if (findings.length === 0) return { commit_id: head, event: "APPROVE", body: `Approved after review of ${sha}: no finding posted.` };
  const inline = findings.filter(({ file, line }) => lines.has(`${file}:${line}`));
  const rest = findings.filter((finding) => !inline.includes(finding));
  const label = ({ severity }) => LABEL[severity] ?? "Finding";
  const render = (f) => [`**${label(f)}**: ${f.text}`, ...(f.scenario ? [`<details><summary>Failure scenario</summary>\n\n${f.scenario}\n</details>`] : [])].join("\n");
  const muteMentions = (text) => text.replace(/@(?=\w)/g, "@\u200b");
  const counts = new Map();
  for (const f of findings) counts.set(label(f).toLowerCase(), (counts.get(label(f).toLowerCase()) ?? 0) + 1);
  const tally = [...counts].map(([name, n]) => `${n} ${name}`).join(", ");
  const body = [
    `Reviewed ${sha}: ${tally} posted${rest.length > 0 ? `, ${rest.length} outside the diff below` : ""}.`,
    ...rest.map((f) => `**Applies to:** \`${f.file}${f.line ? `:${f.line}` : ""}\`\n${render(f)}`),
  ];
  return {
    commit_id: head,
    event: "COMMENT",
    body: muteMentions(body.join("\n\n")),
    comments: inline.map((f) => ({ path: f.file, line: f.line, side: "RIGHT", body: muteMentions(render(f)) })),
  };
}


async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!options) {
    console.error(USAGE);
    return 2;
  }
  const { number } = options;
  const outcome = { verdict: "INCOMPLETE", findings: null, head: null, review_url: null };
  let scratch;
  let tree;
  try {
    const repo = options.repo ?? gh(["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"]);
    const pr = readPr(number, repo);
    outcome.head = pr.headRefOid;
    const { parent, commit } = snapshot(pr, number);
    scratch = mkdtempSync(join(tmpdir(), `pr-review-${process.pid}.`));
    git("worktree", "add", "-q", "--detach", join(scratch, "repo"), commit);
    tree = join(scratch, "repo");
    restoreRules(tree, parent);
    const result = await review(tree, `${parent}...HEAD`, options);
    console.log(result.result);
    outcome.cost_usd = result.total_cost_usd;
    const denied = result.permission_denials ?? [];
    outcome.denied = denied.length;
    for (const { tool_name: tool, tool_input: input } of denied) console.error(`denied: ${tool} ${JSON.stringify(input)}`);
    const findings = parseFindings(result.result);
    if (!findings) throw new Error("cannot read the findings");
    const approvable = findings.length === 0 && options.post && pr.author?.login !== gh(["api", "user", "--jq", ".login"]);
    if (options.post && (findings.length > 0 || approvable)) {
      const now = readPr(number, repo);
      if (now.state !== "OPEN" || now.headRefOid !== pr.headRefOid) throw new Error("the PR moved or closed during the review; nothing posted");
      const diff = git("-c", "core.quotePath=false", "diff", "--no-ext-diff", "--no-color", "-U3", parent, commit);
      const payload = reviewPayload(findings, pr.headRefOid, commentable(diff));
      outcome.review_url = "unknown: check the PR before any retry";
      const posted = gh(["api", `repos/${repo}/pulls/${number}/reviews`, "--input", "-"], JSON.stringify(payload));
      outcome.review_url = JSON.parse(posted).html_url;
    }
    outcome.findings = findings.length;
    outcome.verdict = findings.length > 0 ? "FINDINGS" : "CLEAN";
  } catch (error) {
    outcome.error = error.message.split("\n")[0];
  } finally {
    if (tree) git("worktree", "remove", "--force", tree);
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  }
  console.log(JSON.stringify(outcome));
  return EXIT[outcome.verdict];
}

if (import.meta.main) {
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, stop);
  process.exitCode = await main();
}
