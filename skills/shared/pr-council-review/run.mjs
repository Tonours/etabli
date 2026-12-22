#!/usr/bin/env node
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const USAGE = "usage: run.mjs <PR number or URL> [owner/repo] [--dry-run] [--model NAME] [--effort low|medium|high|xhigh|max]";
const EXIT = { CLEAN: 0, FINDINGS: 1, INCOMPLETE: 4, HANDOFF: 5, WAITING: 6 };
const TIMEOUT_MS = Number(process.env.PR_REVIEW_TIMEOUT_MS) || 20 * 60_000;
const WORK_ORGS = process.env.ETABLI_WORK_ORGS_FILE || join(homedir(), ".config/etabli/work-orgs");
const WORK_REVIEW = process.env.PR_REVIEW_WORK_CONFIG || join(homedir(), ".config/etabli/work-review.json");
const CLAUDE = process.env.PR_REVIEW_CLAUDE ?? "claude";

function parseArgs(argv) {
  const options = { post: true, model: "claude-opus-5-6", effort: "medium" };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") options.post = false;
    else if (arg === "--post") options.post = true;
    else if (arg === "--fleet-head") {
      const head = argv[++i];
      if (!/^[0-9a-f]{40}$/.test(head ?? "") || options.fleetHead) return null;
      options.fleetHead = head;
    }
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
  JSON.parse(gh(["pr", "view", number, "--repo", repo, "--json", "state,headRefOid,baseRefName,baseRefOid,title,body,url,author,isCrossRepository"]));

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
  return runClaude(args, cwd, env, TIMEOUT_MS);
}

function runClaude(args, cwd, env, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (stopped) return reject(new Error("interrupted"));
    child = spawn(CLAUDE, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "inherit"] });
    const timer = setTimeout(stop, timeoutMs);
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

const readLines = (path) => (existsSync(path) ? readFileSync(path, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")) : []);

/** The work review setup when the repository belongs to a work org and the machine configures one, else null. */
export function workReviewConfig(repo) {
  const owner = repo.split("/")[0].toLowerCase();
  if (!readLines(WORK_ORGS).some((org) => org.toLowerCase() === owner) || !existsSync(WORK_REVIEW)) return null;
  const config = JSON.parse(readFileSync(WORK_REVIEW, "utf8"));
  if (![config.plugin, config.review, config.verify].every((name) => /^[\w-]+$/.test(name ?? ""))) throw new Error(`${WORK_REVIEW} needs plugin, review and verify names`);
  return config;
}

/** The plugin reads its run modes from variables prefixed with its own name. */
function pluginModes(plugin) {
  const prefix = plugin.replaceAll("-", "_").toUpperCase();
  return { unattended: `${prefix}_UNATTENDED`, autoVerdict: `${prefix}_AUTO_VERDICT`, noExec: `${prefix}_NO_EXEC` };
}

function pluginRoot(plugin) {
  const installed = JSON.parse(run(CLAUDE, ["plugin", "list", "--json"]));
  const usable = installed.find(({ id, enabled, errors, installPath }) =>
    id.startsWith(`${plugin}@`) && enabled && !errors?.length && installPath && existsSync(join(installPath, "scripts/finding-set.mjs")));
  if (!usable) throw new Error(`no loaded ${plugin} plugin with scripts/finding-set.mjs`);
  return usable.installPath;
}

/**
 * The plugin findings still open on the PR, and every blocking thread left unresolved: one written by hand, or reopened
 * after the plugin closed it. A partial set throws: it is never an empty one.
 */
async function openFindings(root, repo, number, head) {
  const set = JSON.parse(run(process.execPath, [join(root, "scripts/finding-set.mjs"), "--repo", repo, "--pr", number]));
  if (head && set.head && set.head !== head) throw new Error("the PR moved while reading findings");
  if (set.incomplete || set.threads_truncated) throw new Error("the finding set is incomplete");
  const { isOpen } = await import(pathToFileURL(join(root, "scripts/lib/index.mjs")).href);
  return set.findings.map((f) => ({ ...f, verifiable: Boolean(f.run) && isOpen(f) }))
    .filter((f) => f.verifiable || (f.resolved === false && isBlocking(f)));
}

const isBy = (finding, login) => String(finding.author).toLowerCase() === login;

/** A requested review always runs: open plugin findings only select verification, once the author acted on them. */
function workSkill(config, open, autoUser, post) {
  const ours = open.filter((f) => f.verifiable);
  const modes = pluginModes(config.plugin);
  const unattended = process.env[modes.unattended] === "1" || process.env.GITHUB_ACTIONS === "true";
  const me = unattended ? gh(["api", "user", "--jq", ".login"]).toLowerCase() : null;
  const acted = ours.some((f) => (me === null || isBy(f, me)) && f.acted_since_last_word === true);
  // The plugin cannot verify another reviewer's findings unattended.
  const verifiable = !autoUser || ours.every((f) => isBy(f, autoUser));
  if (!post || !acted || !verifiable) return config.review;
  if (unattended && process.env[modes.unattended] !== "1") throw new Error(`CI verification requires ${modes.unattended}=1`);
  return config.verify;
}

/** Whether the plugin would refuse this head as already reviewed. An unreadable answer counts as reviewed. */
function reviewedAt(root, repo, number, head) {
  try {
    run(process.execPath, [join(root, "scripts/reviewed-at-sha.mjs"), "--repo", repo, "--pr", number, "--sha", head]);
    return false;
  } catch {
    return true;
  }
}

/** The run marker closes a plugin review, after the markers of its findings. */
function runMarker(body) {
  try {
    return JSON.parse([...(body ?? "").matchAll(/<!-- [\w-]+:v1 (\{.*\}) -->/g)].at(-1)[1]);
  } catch {
    return null;
  }
}

const BLOCKING = ["must-fix", "should-fix", "violates-conventions"];
const isBlocking = ({ tag }) => BLOCKING.includes(String(tag).toLowerCase().replaceAll(" ", "-"));
const ACCEPTED_LENS = ["ran", "inline"];

/** The first line and marker of a run that passed on this head, else null. A run still waiting on a lens never passes. */
function passedRun(review, { number, head, skill }) {
  const [line] = (review.body ?? "").split("\n");
  const pass = /^(?:Passed|Approved after) \/([\w-]+) run ((\d+)-\d{14}-[\w-]+): nothing blocking posted, /.exec(line);
  const marker = runMarker(review.body);
  const own = pass && pass[1] === skill && pass[3] === String(number) && marker?.run === pass[2] && marker.sha === head;
  return own && BLOCKING.every((tag) => marker.by_tag?.[tag] === 0) ? { line, marker } : null;
}

/**
 * The approval of a run that passed but withheld its own verdict, else null. The owner accepts two gaps:
 * correctness read inline on a small tier, and no linked ticket. Any other gap stays with a person.
 */
export function passApproval(review, target) {
  const passed = passedRun(review, target);
  if (!passed || review.state !== "COMMENTED") return null;
  const { line, marker: { tier, security, lenses } } = passed;
  const complete = lenses?.correctness && lenses.linear &&
    ["posted", "clean", "not-triggered"].includes(security) &&
    (lenses.correctness === "ran" || tier === "small") &&
    Object.entries(lenses).every(([lens, state]) => ACCEPTED_LENS.includes(state) || (lens === "linear" && state === "absent"));
  return complete ? { commit_id: target.head, event: "APPROVE", body: line.replace("Passed", "Approved after") } : null;
}

async function autoReview(repo, number, me, command, modes, effort, { root, verifying }, outcome) {
  const reviews = () => JSON.parse(gh(["api", `repos/${repo}/pulls/${number}/reviews?per_page=100`, "--paginate", "--slurp"])).flat();
  const before = new Set(reviews().map((r) => r.id));
  // Read last: a finding posted since the skill was chosen must also keep the plugin from approving.
  const held = verifying ? 0 : (await openFindings(root, repo, number, outcome.head)).length;
  const env = { ...process.env, ETABLI_REVIEW_HEAD: outcome.head, ENABLE_TOOL_SEARCH: "true", [modes.unattended]: "1", [modes.autoVerdict]: held ? "0" : "1" };
  const args = ["-p", command, "--effort", effort, "--permission-mode", "auto", "--permission-prompts", "none", "--output-format", "json"];
  const stamp = () => new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const beforeLaunch = readPr(number, repo);
  if (beforeLaunch.state !== "OPEN" || beforeLaunch.headRefOid !== outcome.head) throw new Error("head moved before plugin launch");
  const started = stamp();
  outcome.review_url = "unknown: check the PR before any retry";
  const result = await runClaude(args, process.cwd(), env, 60 * 60_000);
  console.log(result.result);
  outcome.report = result.result.trim().split("\n")[0];
  const posted = reviews().filter((r) => r.id && !before.has(r.id) && r.user?.login?.toLowerCase() === me && r.commit_id === outcome.head);
  const ended = stamp();
  const verdicts = posted.filter((r) => {
    const match = /^(Approved|Changes requested) after \/([\w-]+) run (\d+)-(\d{14})-([\w-]+):/.exec(r.body ?? "");
    if (!match) return false;
    const [, action, skill, pr, at, actor] = match;
    return skill === outcome.skill && pr === number && at >= started && at <= ended &&
      actor.toLowerCase() === me + (verifying ? "-verify" : "") &&
      r.state === (action === "Approved" ? "APPROVED" : "CHANGES_REQUESTED");
  });
  outcome.review_url = (verdicts.at(-1) ?? posted.at(-1))?.html_url ?? null;

  const latest = readPr(number, repo);
  if (latest.state !== "OPEN" || latest.headRefOid !== outcome.head) throw new Error("PR moved or closed during review");
  const target = { number, head: outcome.head, skill: outcome.skill };
  const open = verifying ? [] : await openFindings(root, repo, number, outcome.head);
  const ran = (id) => {
    const [, pr, at, actor] = /^(\d+)-(\d{14})-([\w-]+)$/.exec(id ?? "") ?? [];
    return pr === number && at >= started && at <= ended && actor.toLowerCase() === me;
  };
  const found = open.filter((f) => isBy(f, me) && f.sha === outcome.head && ran(f.run));
  const earlier = open.length - found.length;
  const blocking = found.filter(isBlocking);
  const passed = posted.filter((r) => ran(passedRun(r, target)?.marker.run));
  const runs = new Set([...passed.map((r) => passedRun(r, target).marker.run), ...found.map((f) => f.run),
    ...verdicts.map((r) => / run (\S+):/.exec(r.body)[1])]);
  // Another session of this account may have reviewed the same head meanwhile.
  if (runs.size > 1) throw new Error("no unique new review on the reviewed head; check the PR before retrying");
  if (earlier || (held && blocking.length)) {
    if (blocking.length === 0 && passed.length === 0) throw new Error("the review did not finish; check the PR before retrying");
    outcome.review_url = (passed.at(-1) ?? posted.at(-1))?.html_url ?? null;
    outcome.verdict = blocking.length ? "FINDINGS" : "WAITING";
    if (blocking.length === 0) outcome.findings = earlier;
    return;
  }
  const passes = posted.map((r) => passApproval(r, target)).filter(Boolean);
  if (verdicts.length === 0 && passes.length === 1 && blocking.length === 0 && !posted.some((r) => r.state === "CHANGES_REQUESTED")) {
    outcome.review_url = "unknown: check the PR before any retry";
    const approved = JSON.parse(gh(["api", `repos/${repo}/pulls/${number}/reviews`, "--input", "-"], JSON.stringify(passes[0])));
    if (approved.state !== "APPROVED") throw new Error("GitHub did not confirm the approval");
    outcome.review_url = approved.html_url;
    outcome.verdict = "CLEAN";
    return;
  }
  if (verdicts.length !== 1) throw new Error("no unique new verdict on the reviewed head; check the PR before retrying");
  const approved = verdicts[0].state === "APPROVED";
  if (approved && blocking.length) throw new Error("the plugin approved over its own blocking finding; check the PR");
  outcome.verdict = approved ? "CLEAN" : "FINDINGS";
}

async function workReview(config, options, number, repo, outcome) {
  const pr = readPr(number, repo);
  outcome.head = pr.headRefOid;
  if (pr.state !== "OPEN") throw new Error("the PR is not open");
  if (options.fleetHead && options.fleetHead !== outcome.head) throw new Error("Fleet requested a different head");
  const modes = pluginModes(config.plugin);
  if (pr.isCrossRepository !== false && process.env[modes.noExec] !== "1") {
    throw new Error(`fork review requires ${modes.noExec}=1 in the calling session`);
  }
  const enabled = config.env?.[modes.unattended] === "1" && config.env?.[modes.autoVerdict] === "1";
  const eligible = enabled && options.post && !process.env.GITHUB_ACTIONS && pr.isCrossRepository === false && pr.author?.login;
  const me = eligible ? gh(["api", "user", "--jq", ".login"]).toLowerCase() : null;
  const candidate = me && me !== pr.author.login.toLowerCase() ? me : null;
  const root = pluginRoot(config.plugin);
  // Read before the findings: one posted in between then makes the plugin stop instead of being forced past.
  const reviewed = reviewedAt(root, repo, number, outcome.head);
  const open = await openFindings(root, repo, number, options.fleetHead);
  const skill = workSkill(config, open, candidate, options.post);
  const verifying = skill === config.verify;
  // The plugin's --post replays a saved dry-run payload. A fresh review posts by default.
  const force = !verifying && reviewed;
  const flags = `${options.post ? "" : " --dry-run"}${force ? " --force" : ""}`;
  outcome.skill = skill;
  const command = `/${config.plugin}:${skill} ${pr.url}${flags}`;
  if (candidate) {
    if (gh(["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"]).toLowerCase() !== repo.toLowerCase()) {
      throw new Error("run from the target repository clone");
    }
    return autoReview(repo, number, candidate, command, modes, options.effort, { root, verifying }, outcome);
  }
  if (process.env[modes.autoVerdict] === "1" && process.env[modes.unattended] === "1") {
    throw new Error("interactive handoff requires a session without automatic verdicts");
  }
  outcome.command = command;
  outcome.verdict = "HANDOFF";
  if (!verifying && open.length) outcome.findings = open.length;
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
    const work = workReviewConfig(repo);
    if (options.fleetHead && !work) throw new Error("Fleet automatic reviews require a configured work plugin");
    if (process.env.FLEET_SESSION_ID && options.post && !options.fleetHead && work) {
      throw new Error("Fleet work reviews require a pinned --fleet-head");
    }
    if (work) {
      await workReview(work, options, number, repo, outcome);
      console.log(JSON.stringify(outcome));
      return EXIT[outcome.verdict];
    }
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
