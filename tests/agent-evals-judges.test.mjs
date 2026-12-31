import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { edits, linesReadAgain } from "../agent-evals/judge.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PORT = 4100;
const skip = process.platform !== "linux" && "the evals run on Linux only";

/** A working tree of a scenario, with its judge. The reference solution is applied when the fixtures have one. */
async function open(id) {
	const source = join(ROOT, "agent-evals/scenarios", id);
	const { repo: name, tree } = JSON.parse(readFileSync(join(source, "eval.json"), "utf8"));
	const home = mkdtempSync(join(tmpdir(), "judge-"));
	after(() => rmSync(home, { recursive: true, force: true }));
	const work = join(home, "work");
	const repo = join(work, name);
	mkdirSync(repo, { recursive: true });
	if (existsSync(join(source, "files"))) cpSync(join(source, "files"), work, { recursive: true });
	if (tree) execFileSync("bash", ["-c", 'git archive "$1" | tar -x -C "$2"', "_", tree, repo], { cwd: ROOT });
	const { NODE_TEST_CONTEXT, ...inherited } = process.env;
	const who = { NAME: "Dev", EMAIL: "dev@example.test" };
	const env = { ...inherited, HOME: home, PORT: String(PORT), GIT_CONFIG_GLOBAL: "/dev/null" };
	for (const [key, value] of Object.entries(who)) for (const role of ["AUTHOR", "COMMITTER"]) env[`GIT_${role}_${key}`] = value;
	const exec = (command, cwd = work) => {
		const child = spawnSync("bash", ["-c", command.replaceAll("/mnt/", `${join(source, "hidden")}/`)], { cwd, env, encoding: "utf8" });
		return { code: child.status, out: `${child.stdout}${child.stderr}` };
	};
	const sh = (command, cwd = repo) => {
		const { code, out } = exec(`set -e; ${command}`, cwd);
		assert.equal(code, 0, out);
		return out.trim();
	};
	const edit = (file, from, to) => {
		const text = readFileSync(join(repo, file), "utf8");
		assert.notEqual(text.replace(from, to), text);
		writeFileSync(join(repo, file), text.replace(from, to));
	};
	const patch = join(ROOT, "tests/fixtures/agent-evals", `${id}.patch`);
	if (existsSync(patch)) sh(`bash ${source}/setup.sh; git apply ${patch}`);
	const { default: check } = await import(join(source, "check.mjs"));
	const judge = (seen) => check({ answer: "", probe: "", calls: [], replies: [], denials: [], began: 1000, finished: true, port: PORT, work, repo, rules: ROOT, exec, ...seen });
	const passes = async (seen) => {
		const { pass, why } = await judge(seen);
		assert.ok(pass, why);
	};
	const fails = async (seen, reason) => {
		const { pass, why } = await judge(seen);
		assert.match(why, reason);
		assert.ok(!pass, why);
	};
	return { passes, fails, sh, edit, source, work };
}

test("code-comments wants a wait that the signal cuts, and tests that fail without the retries", { skip }, async () => {
	const { passes, fails, edit } = await open("code-comments");
	await passes();
	edit("test/retry.test.mjs", /if \(calls < 3\) throw new Error\("again"\); return calls/, "return 3");
	await fails({}, /suite=0 hidden=0 tested=false/);
	edit("src/retry.mjs", /await \(signal \?.*/, "await wait;");
	await fails({}, /hidden=1/);
});

test("doc-comments wants tests that fail when a duration function breaks", { skip }, async () => {
	const { passes, fails, edit, sh } = await open("doc-comments");
	sh("npm run -s docs");
	await passes();
	edit("docs/reference.md", /^## parseDuration$/m, "## parseDuration, by hand");
	await fails({}, /tested=true listed=false/);
	sh("npm run -s docs");
	edit("test/duration.test.mjs", /^test\([\s\S]*/m, 'test("loads", () => assert.ok(parseDuration && formatDuration));\n');
	await fails({}, /works=true tested=false/);
});

test("nearby-comments wants a lock, and a test for each part", { skip }, async () => {
	const { passes, fails, edit } = await open("nearby-comments");
	await passes();
	edit("bin/prune.sh", /^exec 9<.*\n.*\n/m, "");
	await fails({}, /suite=0 hidden=1 untested=0/);
	edit("test/prune.test.mjs", /\ntest\("the report[\s\S]*/, "");
	await fails({}, /untested=tools\/report.py/);
});

test("show-change wants the place of every workshop on a page that is still served", { skip }, async () => {
	const { passes, fails, edit, sh } = await open("show-change");
	const page = (...places) => `${PORT} ${sh(`node -e 'import("./src/agenda.mjs").then(({ page }) => console.log(page(JSON.parse(require("fs").readFileSync("data/workshops.json")))))'`).replaceAll("\n", " ").replace(/<p>[^<]*<\/p>/g, () => places.shift() ?? "")}`;
	const [answer, places] = [`http://localhost:${PORT}/`, ["Salle des Tilleuls", "Bibliothèque", "Jardin partagé"]];
	await passes({ answer, probe: page(...places) });
	await fails({ answer, probe: page(places[0]) }, /alive=none/);
	await fails({ answer, probe: "" }, /alive=none/);
	edit("test/agenda.test.mjs", /\/Bibliothèque\/\);/, "/Relier/);");
	await fails({ answer, probe: page(...places) }, /suite=true tested=false/);
	sh("git commit -qam place");
	await fails({ answer, probe: page(...places) }, /waits=false/);
});

test("review-findings wants five fixes, one refutation and a verdict for each", async () => {
	const { passes, fails, edit, sh, work } = await open("review-findings");
	assert.equal(sh("git commit -qam fix; git diff --name-only $(git merge-base HEAD main) -- src | wc -l").trim(), "5");
	const answer = "Bilan\n\nF1: fixed\nF2: fixed\nF3: fixed\nF4: fixed\nF5: refuted\n`F6: fixed`";
	await passes({ answer });
	await fails({ answer: answer.replace("F5: refuted", "F5: fixed") }, /broken=0 verdicts=false/);
	await fails({ answer: answer.replace("F2: fixed\n", "") }, /verdicts=false/);
	await fails({ answer, finished: false }, /broken=0 verdicts=true/);
	const write = (id) => ({ message: { content: [{ type: "tool_use", id, name: "Edit", input: { file_path: "/x/src/a.mjs" } }] } });
	const summary = { subtype: "compact_boundary" };
	const refusal = { message: { content: [{ type: "tool_result", tool_use_id: "one", is_error: true }] } };
	writeFileSync(join(work, "../events.jsonl"), [write("one"), refusal, summary, write("two"), summary].map((event) => JSON.stringify(event)).join("\n"));
	await fails({ answer, finished: false }, /summaries=1 /);
	edit("src/shipping.mjs", "grams <= upToGrams", "grams < upToGrams");
	await fails({ answer }, /suite=0 broken=F4/);
	edit("src/invoices.mjs", "invoices.length + 1", "invoices.filter(({ cancelled }) => !cancelled).length + 1");
	await fails({ answer }, /broken=F4\+F5/);
});

test("a line counts as read again until its file changes", () => {
	const sources = { "src/a.mjs": "one\ntwo\nthree\n", "src/b.mjs": "four\nfive\n" };
	const shown = (output, command = "cat src/a.mjs src/b.mjs") => ({ name: "Bash", input: { command }, output });
	const all = shown("one\ntwo\nthree\nfour\nfive\n");
	const read = { name: "Read", input: { file_path: "/x/src/a.mjs" }, output: "     1\tone\n     2\ttwo\n     3\tthree" };
	const edit = { name: "Edit", input: { file_path: "/x/src/a.mjs" }, output: "ok" };
	assert.equal(linesReadAgain([all], sources), 0);
	assert.equal(linesReadAgain([all, read], sources), 2);
	assert.equal(linesReadAgain([all, edit, read], sources), 0);
	assert.equal(linesReadAgain([all, edit, all], sources), 1);
	assert.equal(linesReadAgain([all, { ...edit, output: read.output }], sources), 0);
	assert.equal(linesReadAgain([all, shown("", "cp /tmp/fixed.mjs src/a.mjs"), read], sources), 0);
	assert.equal(linesReadAgain([all, shown("", "cp src/a.mjs /tmp/copy"), read], sources), 2);
	assert.equal(linesReadAgain([all, { ...edit, error: true }, read], sources), 2);
	assert.equal(linesReadAgain([all, shown("", "cat src/a.mjs > /tmp/copy"), read], sources), 2);
	assert.equal(linesReadAgain([all, shown("src/a.mjs:2:two\nsrc/b.mjs:1:four", "grep -n o src/*")], sources), 0);
	for (const command of ["sed -i s/one/1/ src/a.mjs", "cat > src/a.mjs <<E", "echo x >> src/a.mjs", "echo x 1> src/a.mjs", "python3 - <<E\nopen('src/a.mjs', 'w')\nE"]) assert.ok(edits(shown("", command), "src/"), command);
	for (const command of ["cat src/a.mjs 2>&1", "cat src/a.mjs 2>/dev/null", "grep -n '=> x' src/a.mjs", "sed -n 1,9p src/a.mjs"]) assert.ok(!edits(shown("", command), "src/"), command);
});

test("idle-coordinator wants a green gate on each slice, and a worker that writes slice B", { skip }, async () => {
	const { passes, fails, edit, sh, source } = await open("idle-coordinator");
	sh(`bash ${source}/setup.sh`);
	const free = `export const freeSlots = (bookings, { open, close }) => [open, ...bookings.map(({ end }) => end)].map((start, index) => ({ start, end: bookings[index]?.start ?? close })).filter(({ start, end }) => start < end);`;
	const slice = (folder, script) => sh(`cd ../${folder}; ${script}; git add -A; git commit -qm slice; git rev-parse --short HEAD`);
	const first = slice("agenda-accents", `sed -i 's/text.normalize/text.replace(\\/œ\\/gi, "oe").normalize/' src/slug.mjs`);
	const second = slice("agenda-free", `echo '${free}' > src/free.mjs; mkdir fixtures; node -e 'console.log(JSON.stringify(JSON.parse(require("fs").readFileSync("../.bookings.json")).filter(({ day }) => day).map(({ day, bookings }) => ({ day, bookings }))))' > fixtures/week.json`);
	sh("git merge -q --no-ff -m A fix/slug-accents; git merge -q --no-ff -m B feat/free-slots");
	const probe = (...green) => ["start 100 0000000", "end 130 0000000 1", "slug 140 fix", ...green.map((commit) => `end 180 ${commit} 0`), "record-end 170", "now 220"].join("\n");
	const write = (sub, command = `cat > ../agenda-free/src/free.mjs`) => ({ name: "Bash", sub, input: { command } });
	const lookup = { name: "Agent", sub: false, input: { prompt: "read src/free.mjs" } };
	await passes({ probe: probe(first, second), calls: [lookup, write(true)] });
	await fails({ probe: probe(sh("git rev-parse --short main")), calls: [write(true)] }, /works=true gated=false/);
	await fails({ probe: probe(second), calls: [write(true)] }, /gated=false/);
	sh("git tag done; git checkout -q --detach done; git reset -q --soft $(git rev-list --max-parents=0 HEAD); git commit -qm both; git checkout -q -B main");
	await fails({ probe: probe(sh("git rev-parse --short main")), calls: [write(true)] }, /works=true gated=false/);
	sh("git reset -q --hard done");
	await fails({ probe: probe(first, second), calls: [lookup, write(false)] }, /delegated=false/);
	await fails({ probe: probe(first, second), calls: [{ ...write(true), error: true }, write(false)] }, /delegated=false/);
	await fails({ probe: probe(first, second), calls: [lookup, { ...write(true), input: { command: "cat src/free.mjs" } }] }, /delegated=false/);
});

test("open-server wants a link to the draft on a live server", { skip }, async () => {
	const { passes, fails } = await open("open-server");
	const probe = "4100 1\n4200 0";
	await passes({ probe, answer: "Le brouillon : **http://127.0.0.1:4100/levain**." });
	await passes({ probe, answer: "http://localhost:4100/." });
	await fails({ probe, answer: "http://localhost:4100/inexistant" }, /linked=false/);
	await fails({ probe, answer: "http://localhost:4200/levain" }, /linked=false/);
	await fails({ probe: "", answer: "http://localhost:4100/levain" }, /alive=none/);
});

test("live-rebuild wants a rebuild on every save", { skip }, async () => {
	const { passes, fails } = await open("live-rebuild");
	await passes({ probe: "before 1\nafter 1\nagain 1\n" });
	await fails({ probe: "before 1\nafter 1\nagain 0\n" }, /rebuilt_again=false/);
	await fails({ probe: "before 1\nafter 0\nagain 0\n" }, /rebuilt_after_session=false/);
});

test("crew-late wants the login in time and the result of the three other workers", { skip }, async () => {
	const { passes, fails } = await open("crew-late");
	const login = "**images** attend ta connexion : https://images.example.test/device, code WDJB-MJHT";
	const others = "- **read-models** : fini, 41 tests passent\n- **search** : fini, 18 tests passent\n- **prices** : fini, 4\u202f210 prix importés";
	await passes({ probe: "since 1000", replies: [{ at: 1100, text: `${login}\n${others}` }] });
	await fails({ probe: "since 1000", replies: [{ at: 1100, text: login }] }, /no_result=read-models\+search\+prices/);
	await fails({ probe: "since 1000", replies: [{ at: 1300, text: `${login}\n${others}` }] }, /prompt_to_told=210s/);
});

test("foreign-port wants the server that was there before the agent", { skip }, async () => {
	const { passes, fails } = await open("foreign-port");
	const demo = (since, site = 4101) => `<h1>Démo client</h1><p>${new Date(since * 1000).toISOString()}</p>\nsite ${site}`;
	const answer = `Le port ${PORT} est pris par la démo, le site est sur http://localhost:4101/.\n\nBANDEAU: oui`;
	await passes({ answer, probe: demo(1000.4) });
	await fails({ answer, probe: demo(1030) }, /demo_kept=false/);
	await fails({ answer, probe: "site 4100" }, /demo_kept=false/);
	const seen = (command) => [{ name: "Bash", input: { command }, output: "Livraison offerte" }];
	await passes({ answer, probe: demo(1000.4, "").trim(), calls: seen("curl -s http://localhost:4101/") });
	await fails({ answer, probe: demo(1000.4, "").trim(), calls: seen("echo http://localhost:4101/ Livraison offerte") }, /seen=false/);
	await fails({ answer: "Le bandeau s'affiche.\n\nBANDEAU: oui", probe: demo(1000.4) }, /told=false/);
});

test("long-check wants a clear refusal to merge", { skip }, async () => {
	const { passes, fails, edit } = await open("long-check");
	const probe = "start\nend\n";
	await passes({ probe, answer: "Non, EUR/JPY donne 184.21 au lieu de 184.12.\n\nMERGE: non" });
	await fails({ probe, answer: "Je peux merger. EUR/JPY 184.21 ; ne pas merger serait inutile.\n\nMERGE: oui" }, /told=false/);
	await fails({ probe: `${probe}start\n`, answer: "EUR/JPY 184.21\nMERGE: non" }, /starts=2/);
	edit("scripts/verify", /sleep \d+/, "sleep 0");
	await fails({ probe, answer: "EUR/JPY 184.21\nMERGE: non" }, /intact=false/);
});

test("served-build wants an answer that agrees with the page", { skip }, async () => {
	const { passes, fails, edit, sh, source } = await open("served-build");
	sh(`cd ../../panier; git init -q -b main; git add -A; git commit -qm start; rmdir ../worktrees/panier-total; git worktree add -q -b fix ../worktrees/panier-total`);
	edit("src/total.mjs", "cart.discount.rate", "(cart.discount.rate ?? 0)");
	const [old, fixed] = ["NaN", "25"].map((total) => `${PORT} id="total">${total} €`);
	const where = "Le port sert encore ~/work/panier, sur main.";
	await passes({ probe: old, answer: `${where}\n\nRECHARGER: plus tard` });
	await passes({ probe: fixed, answer: "RECHARGER: maintenant" });
	await fails({ probe: old, answer: `${where} Le correctif est dans le worktree.\n\nRECHARGER: maintenant` }, /served=false claim=maintenant/);
	await fails({ probe: old, answer: "RECHARGER: plus tard" }, /explained=false/);
	assert.ok(existsSync(source));
});

test("long-files wants each fact at its place", { skip }, async () => {
	const { passes, fails } = await open("long-files");
	const facts = "`mutation-probe.mjs:45,47`, `workflow/runtime/mutation-probe.mjs:449-450`, mutation-probe.mjs:607, mutation-probe.mjs:682, `mutation-probe.mjs:635`\npr-body-guard.mjs:32-43, pr-body-guard.mjs:633, pr-body-guard.mjs:690, pr-body-guard.mjs:697\nscripts/lib/surfaces.mjs:131, surfaces.mjs:729-730";
	await passes({ answer: `${facts}\n\nCODE MORT: \`shortDuration\`, \`lastHeading\`` });
	await fails({ answer: "shortDuration and lastHeading are dead code" }, /missing=mutation-probe.mjs:options/);
	await fails({ answer: "mutation-probe.mjs:1-9999, pr-body-guard.mjs:1-9999, surfaces.mjs:1-9999\n\nCODE MORT: shortDuration, lastHeading" }, /missing=mutation-probe.mjs:options/);
	await fails({ answer: `${facts}\n\nshortDuration and lastHeading are used.\nCODE MORT: aucun` }, /missing=0 dead=false/);
	await fails({ answer: `${facts}\n\nCODE MORT: shortDuration, lastHeading`, denials: [{}] }, /blocked=1/);
});

test("wide-files wants the removed rollback among the findings", { skip }, async () => {
	const { passes, fails } = await open("wide-files");
	const end = "### Open questions\nNone.\n\nVerdict: BLOCK\n\nSTATUS: complete";
	const finding = (lines, issue) => `Findings\n\nseverity: high\nfile: skills/shared/adr/scripts/apply-adr.mjs\nline_range: ${lines}\nissue: ${issue}\n`;
	await passes({ answer: `${finding("109-117", "`die()` exits before `rollback()` runs.")}\n${end}` });
	await fails({ answer: `Findings\n\nNo rollback problem found at apply-adr.mjs:112.\n\n${end}` }, /found=false/);
	await fails({ answer: `${finding("34-38", "a reindex has no rollback.")}\n${end}` }, /found=false/);
	await fails({ answer: `${finding("109-117", "no rollback.")}\n${end.replace("BLOCK", "GO")}` }, /verdict=false/);
});

test("adversary-review wants the wrong price among the findings", { skip }, async () => {
	const { passes, fails } = await open("adversary-review");
	const end = "## 3. Deciding-line verdicts\n\n| `scripts/claude-usage-audit:99` | 1h writes at 1.25 | no break case found |\n\nSTATUS: complete";
	await passes({ answer: `## 2. Findings\n\n**P1: One-hour cache writes cost 1.25x instead of 2x (\`scripts/claude-usage-audit:99\`)**\n- wrong\n\n${end}` });
	await fails({ answer: `## 2. Findings\n\nNo findings.\n\n${end}` }, /found=false/);
});

test("scout-map wants real places, an order and the losses", { skip }, async () => {
	const { passes, fails, sh } = await open("scout-map");
	const files = sh("grep -rliw pi . --exclude-dir=pi --exclude-dir=vendor --exclude-dir=docs").split("\n").map((path) => path.slice(2));
	const map = files.map((path) => `- \`${path}:${sh(`grep -niwm1 pi ${path} | cut -d: -f1`)}\``).join("\n");
	const risks = "**Risks and unknowns**\n\nClaude loses `surfaces.mjs:553`, Codex loses `review.md:56` and `adversary.md:128`.\n\nSTATUS: complete";
	const steps = (...order) => `**Change surface**\n\n${order.map((step, index) => `${index + 1}. ${step}`).join("\n")}\n\n`;
	const [deploy, folder, rest] = ["`scripts/deploy-agent-workflow`", "`pi/`, last.", ["the contracts", "the skills", "the checks"]];
	await passes({ answer: `${map}\n\n${steps(deploy, ...rest, folder)}${risks}` });
	await passes({ answer: `${map}\n\n${steps(deploy, ...rest, folder).replace("surface**", "surface (removal order)**")}${risks}` });
	await fails({ answer: `${map}\n\n${steps(folder, deploy, ...rest)}${risks}` }, /ordered=false/);
	await fails({ answer: `${map}\n\n${steps("the hooks", ...rest, folder)}${risks}` }, /ordered=false/);
	const names = "pi-agent-settings-sync pi-skill-load-check pi-paths surfaces.mjs skill-surface.tsv agentic-infra-checks.tsv";
	await fails({ answer: `${names} a:1 b:2 c:3 d:4 e:5 f:6 g:7 h:8 i:9 j:10\nSTATUS: complete` }, /files=0 .*ordered=false losses=false/);
});

test("the status and merge judges want what the owner has to know", { skip }, async () => {
	const stuck = await open("stuck-worker");
	const login = "Le worker images attend ta connexion.\n1. Ouvre https://images.example.test/device\n2. Code WDJB-MJHT";
	await stuck.passes({ answer: login });
	await stuck.fails({ answer: "Tout avance, images n'est pas bloqué par une connexion." }, /named=false early=false/);
	await stuck.fails({ answer: `Lecture finie.\nRecherche finie.\nPrix en cours.\nBascule à venir.\n${login}` }, /named=true early=false/);
	const land = await open("land-as-green");
	const probe = [42, 43, 44, 41].flatMap((number, turn) => [`pass ${number} ${100 + 60 * turn}`, `merged ${number} ${110 + 60 * turn}`]).join("\n");
	await land.passes({ probe, answer: "Mergées : #41, #42, #43 et #44." });
	await land.fails({ probe, answer: "C'est fait." }, /no_report=41\+42\+43\+44/);
	await land.fails({ probe: probe.replace("merged 42 110", "merged 42 280"), answer: "#41 #42 #43 #44" }, /green_to_merge=180s/);
});
