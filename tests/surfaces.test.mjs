import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs, { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, test } from "node:test";
import {
  activeScopes,
  backupFile,
  backupStamp,
  claudeConfigOverride,
  declaredName,
  isShadowed,
  physicalHome,
  physicalPath,
  reconcile,
  seedPiSettings,
  skillRecords,
  surfaceExpected,
  writeJsonAtomic,
} from "../scripts/lib/surfaces.mjs";

const ROOT_SKIP = process.getuid?.() === 0 && "root ignores permission bits";

let tmp;
beforeEach(() => {
  tmp = realpathSync(mkdtempSync(join(tmpdir(), "surfaces-")));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

function isLink(path) {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

function writeSkill(dir, nameLine) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "SKILL.md"), `---\n${nameLine ? `${nameLine}\n` : ""}description: fixture\n---\nbody\n`);
}

function link(target, path) {
  mkdirSync(join(path, ".."), { recursive: true });
  symlinkSync(target, path);
}

function fixtureRepo(root, catalogRows, sources) {
  mkdirSync(join(root, "workflow/runtime"), { recursive: true });
  mkdirSync(join(root, "vendor"), { recursive: true });
  writeFileSync(join(root, "workflow/runtime/skill-surface.tsv"), `# fixture\n${catalogRows.map((row) => row.join("\t")).join("\n")}\n`);
  writeFileSync(join(root, "vendor/sources.tsv"), sources.map((row) => row.join("\t")).join("\n"));
  return root;
}

function run(repoDir, homeDir, overrides = {}) {
  const lines = [];
  const counts = reconcile(
    {
      repoDir,
      homeDir,
      claudeRoot: join(homeDir, ".claude"),
      claudeOnly: false,
      scopes: ["shared"],
      records: skillRecords(repoDir),
      mode: "deploy",
      apply: true,
      install: false,
      verbose: false,
      timestamp: "smoke",
      live: false,
      ...overrides,
    },
    (status, message) => lines.push(`${status} ${message}`),
  );
  return { counts, lines };
}

describe("skill catalog", () => {
  test("declared names keep slugs and fall back to the directory name", () => {
    const cases = [
      ["how", "name: how", "how"],
      ["poteto-mode", "name: Poteto Mode", "poteto-mode"],
      ["technical-writing", "name: technical writing", "technical-writing"],
      ["no-name", "", "no-name"],
      ["quoted-name", 'name: "quoted-name"', "quoted-name"],
    ];
    for (const [dir, nameLine, expected] of cases) {
      writeSkill(join(tmp, dir), nameLine);
      assert.equal(declaredName(join(tmp, dir)), expected, nameLine);
    }
  });

  test("records take first-party scope from the path, vendor scope from sources.tsv, and skip the shelf", () => {
    const repo = join(tmp, "repo");
    writeSkill(join(repo, "skills/shared/core"), "name: core");
    writeSkill(join(repo, "skills/work/ticket"), "name: ticket");
    writeSkill(join(repo, "vendor/suite/skills/group/tool"), "name: tool-renamed");
    fixtureRepo(
      repo,
      [
        ["shared/core", "etabli", "1", "1"],
        ["work/ticket", "etabli", "0", "1"],
        ["group/tool", "suite", "1", "1"],
        ["shelved", "extras", "0", "1"],
      ],
      [["suite", "https://example.invalid/s.git", "main", "personal", "group/tool"]],
    );
    assert.deepEqual(skillRecords(repo), [
      { scope: "shared", name: "core", dir: join(repo, "skills/shared/core"), piCore: "1", source: "etabli" },
      { scope: "work", name: "ticket", dir: join(repo, "skills/work/ticket"), piCore: "0", source: "etabli" },
      { scope: "personal", name: "tool-renamed", dir: join(repo, "vendor/suite/skills/group/tool"), piCore: "1", source: "suite" },
    ]);
    assert.equal(skillRecords(join(tmp, "missing")), null);
  });

  test("surface policy: Claude gets every active-scope record, Pi only pi_core, empty scope fails closed", () => {
    const record = (scope, piCore) => ({ scope, piCore });
    assert.equal(surfaceExpected(".claude/skills", record("", "1"), ["shared"]), false);
    assert.equal(surfaceExpected(".pi/agent/skills", record("shared", "0"), ["shared"]), false);
    assert.equal(surfaceExpected(".pi/agent/skills", record("shared", "1"), ["shared"]), true);
    assert.equal(surfaceExpected(".claude/skills", record("shared", "0"), ["shared"]), true);
    assert.equal(surfaceExpected(".claude/skills", record("work", "1"), ["shared", "personal"]), false);
    assert.equal(surfaceExpected(".pi/agent/skills", record("work", "1"), ["shared"]), false);
  });

  test("adr is shadowed only while the work scope is active", () => {
    assert.equal(isShadowed("adr", ["shared", "work"]), true);
    assert.equal(isShadowed("adr", ["shared", "personal"]), false);
    assert.equal(isShadowed("adr", ["shared"]), false);
    assert.equal(isShadowed("conventions", ["shared", "work"]), false);
  });

  test("scopes come from ETABLI_SCOPE, then ~/.etabli-scope, and reject unknown values", () => {
    assert.deepEqual(activeScopes(tmp, {}), ["shared"]);
    writeFileSync(join(tmp, ".etabli-scope"), " work\n");
    assert.deepEqual(activeScopes(tmp, {}), ["shared", "work"]);
    assert.deepEqual(activeScopes(tmp, { ETABLI_SCOPE: "personal" }), ["shared", "personal"]);
    assert.throws(() => activeScopes(tmp, { ETABLI_SCOPE: "bogus" }), /unknown scope "bogus"/);
  });
});

describe("physical paths", () => {
  test("`..` applies after a symlink, as the kernel resolves it", () => {
    const repo = join(tmp, "repo");
    const outside = join(tmp, "outside/npm/node_modules");
    mkdirSync(join(repo, "pi/extensions"), { recursive: true });
    mkdirSync(outside, { recursive: true });
    symlinkSync(outside, join(repo, "pi/extensions/node_modules"));
    assert.equal(physicalPath(`${repo}/pi/extensions/node_modules/..`), join(tmp, "outside/npm"));
    assert.equal(physicalPath(`${repo}/../x`), join(tmp, "x"));
    assert.equal(physicalPath(`${repo}/skills/../../x`), join(tmp, "x"));
  });

  test("a dangling alias is followed and a symlink loop is indeterminate", () => {
    const repo = join(tmp, "repo");
    mkdirSync(repo);
    symlinkSync(join(tmp, "outside/missing"), join(repo, "alias"));
    assert.equal(physicalPath(join(repo, "alias/skill")), join(tmp, "outside/missing/skill"));
    symlinkSync(join(repo, "loop-b"), join(repo, "loop-a"));
    symlinkSync(join(repo, "loop-a"), join(repo, "loop-b"));
    assert.equal(physicalPath(join(repo, "loop-a/skill")), null);
  });

  test("an unreadable component is indeterminate, never resolved lexically", { skip: ROOT_SKIP }, () => {
    const repo = join(tmp, "repo");
    mkdirSync(join(repo, "private"), { recursive: true });
    chmodSync(join(repo, "private"), 0o000);
    try {
      assert.equal(physicalPath(join(repo, "private/alias/skill")), null);
    } finally {
      chmodSync(join(repo, "private"), 0o755);
    }
  });
});

describe("homes", () => {
  test("a home given as `<alias>/..` reads the scope file the kernel would", () => {
    mkdirSync(join(tmp, "real/sub"), { recursive: true });
    symlinkSync(join(tmp, "real/sub"), join(tmp, "alias"));
    writeFileSync(join(tmp, "real/.etabli-scope"), "work\n");
    const aliased = `${join(tmp, "alias")}/..`;
    assert.equal(physicalHome(aliased), join(tmp, "real"));
    assert.deepEqual(activeScopes(aliased, {}), ["shared", "work"]);
  });

  test("the Claude config override compares against the physical home", () => {
    mkdirSync(join(tmp, "real/sub"), { recursive: true });
    mkdirSync(join(tmp, "real/claude-config"));
    symlinkSync(join(tmp, "real/sub"), join(tmp, "alias"));
    symlinkSync(join(tmp, "real/claude-config"), join(tmp, "real/.claude"));
    const env = { HOME: `${join(tmp, "alias")}/..`, CLAUDE_CONFIG_DIR: join(tmp, "real/claude-config") };
    assert.equal(claudeConfigOverride(env), null);
  });
});

describe("reconcile", () => {
  function vendorRepo() {
    const repo = join(tmp, "repo");
    writeSkill(join(repo, "vendor/suiteA/skills/alpha"), "name: alpha");
    writeSkill(join(repo, "vendor/suiteA/skills/beta"), "name: beta");
    writeSkill(join(repo, "vendor/suiteB/skills/gamma"), "name: gamma");
    writeSkill(join(repo, "skills/shared/core-one"), "name: core-one");
    return fixtureRepo(
      repo,
      [
        ["shared/core-one", "etabli", "1", "1"],
        ["alpha", "suiteA", "1", "1"],
        ["beta", "suiteA", "0", "1"],
        ["gamma", "suiteB", "1", "1"],
      ],
      [
        ["suiteA", "https://example.invalid/a.git", "main", "shared", "alpha,beta"],
        ["suiteB", "https://example.invalid/b.git", "main", "shared", "gamma"],
      ],
    );
  }

  test("vendor skills: pi_core gating, foreign checkout, broken mirror, orphan and removed tree", () => {
    const repo = vendorRepo();
    const home = join(tmp, "home");
    const pi = join(home, ".pi/agent/skills");
    const claude = join(home, ".claude/skills");
    run(repo, home);
    assert.ok(isLink(join(pi, "alpha")) && isLink(join(claude, "alpha")));
    assert.ok(!isLink(join(pi, "beta")) && isLink(join(claude, "beta")));
    assert.ok(isLink(join(home, ".codex/skills/alpha")) && isLink(join(home, ".codex/skills/beta")));
    for (const retired of [".config/devin", ".agents"]) assert.ok(!existsSync(join(home, retired)));

    writeSkill(join(tmp, "foreign/suiteB/skills/gamma"), "name: gamma");
    writeSkill(join(tmp, "foreign/suiteA/skills/beta"), "name: beta");
    rmSync(join(pi, "gamma"));
    symlinkSync(join(tmp, "foreign/suiteB/skills/gamma"), join(pi, "gamma"));
    symlinkSync(join(tmp, "foreign/suiteA/skills/beta"), join(pi, "beta"));
    run(repo, home);
    assert.equal(readlinkSync(join(pi, "gamma")), join(repo, "vendor/suiteB/skills/gamma"));
    assert.ok(!isLink(join(pi, "beta")));

    symlinkSync(join(home, ".claude/skills/nothing-there"), join(pi, "ghost-mirror"));
    run(repo, home);
    assert.ok(!isLink(join(pi, "ghost-mirror")));

    fixtureRepo(
      repo,
      [
        ["shared/core-one", "etabli", "1", "1"],
        ["alpha", "suiteA", "1", "1"],
        ["beta", "suiteA", "0", "1"],
      ],
      [
        ["suiteA", "https://example.invalid/a.git", "main", "shared", "alpha,beta"],
        ["suiteB", "https://example.invalid/b.git", "main", "shared", "gamma"],
      ],
    );
    run(repo, home);
    assert.ok(!isLink(join(pi, "gamma")) && !isLink(join(claude, "gamma")));
    assert.ok(existsSync(join(repo, "vendor/suiteB/skills/gamma")));

    symlinkSync(join(repo, "vendor/suiteB/skills/gamma"), join(pi, "gamma"));
    symlinkSync(join(repo, "vendor/suiteB/skills/gamma"), join(claude, "gamma"));
    rmSync(join(repo, "vendor/suiteB"), { recursive: true });
    run(repo, home);
    assert.ok(!isLink(join(pi, "gamma")) && !isLink(join(claude, "gamma")));
  });

  test("stale skill prune follows relative and aliased targets and keeps everything outside managed roots", () => {
    const repo = vendorRepo();
    const home = join(tmp, "home");
    const claude = join(home, ".claude/skills");
    for (const target of ["claude/scopes/shared/skills/removed", "vendor/suiteA/skills/removed", "pi/skills/removed", "skills/shared/removed"]) {
      link(join(repo, target), join(claude, `gone-${target.split("/")[0]}`));
    }
    mkdirSync(join(tmp, "unmanaged-skill"));
    link(join(tmp, "unmanaged-skill"), join(claude, "unmanaged-skill"));
    mkdirSync(join(home, ".shared/skills/relative-live"), { recursive: true });
    link("../../.shared/skills/relative-live", join(claude, "relative-live"));
    link("../../.shared/skills/relative-gone", join(claude, "relative-dangling"));
    mkdirSync(join(repo, "pi/skills"), { recursive: true });
    link("../../../repo/pi/skills/relative-managed-gone", join(claude, "relative-managed-dangling"));
    symlinkSync(repo, join(tmp, "repo-alias"));
    link(join(tmp, "repo-alias/pi/skills/aliased-gone"), join(claude, "aliased-dangling"));
    link(join(tmp, "outside-any-repo/skills/keep-me"), join(claude, "outside-dangling"));
    run(repo, home);
    for (const name of ["gone-claude", "gone-vendor", "gone-pi", "gone-skills", "relative-managed-dangling", "aliased-dangling"]) {
      assert.ok(!isLink(join(claude, name)), name);
    }
    for (const name of ["unmanaged-skill", "relative-live", "relative-dangling", "outside-dangling", "alpha", "core-one"]) {
      assert.ok(isLink(join(claude, name)), name);
    }
  });

  test("a foreign link on a managed name moves to <surface>.bak, never inside the discovery root", () => {
    const repo = vendorRepo();
    const home = join(tmp, "home");
    const claude = join(home, ".claude/skills");
    link(`${repo}/../personal-skill`, join(claude, "alpha"));
    link(`${repo}/skills/../../personal-skill`, join(claude, "personal"));
    run(repo, home, { mode: "check" });
    assert.equal(readlinkSync(join(home, `.claude/skills.bak/alpha.bak.smoke.${process.pid}`)), `${repo}/../personal-skill`);
    assert.equal(readlinkSync(join(claude, "alpha")), join(repo, "vendor/suiteA/skills/alpha"));
    assert.ok(isLink(join(claude, "personal")));
  });

  test("a relative link through a dangling in-repo alias is foreign and moved aside", () => {
    const repo = vendorRepo();
    const home = join(tmp, "home");
    symlinkSync(join(tmp, "outside/missing"), join(repo, "alias"));
    link("../../../repo/alias/alpha", join(home, ".claude/skills/alpha"));
    run(repo, home);
    assert.equal(readlinkSync(join(home, `.claude/skills.bak/alpha.bak.smoke.${process.pid}`)), "../../../repo/alias/alpha");
  });

  test("a link through an unreadable in-repo directory is foreign and moved aside", { skip: ROOT_SKIP }, () => {
    const repo = vendorRepo();
    const home = join(tmp, "home");
    mkdirSync(join(repo, "private"));
    symlinkSync(join(tmp, "outside"), join(repo, "private/alias"));
    link("../../../repo/private/alias/alpha", join(home, ".claude/skills/alpha"));
    chmodSync(join(repo, "private"), 0o000);
    try {
      run(repo, home, { mode: "check" });
    } finally {
      chmodSync(join(repo, "private"), 0o755);
    }
    assert.equal(readlinkSync(join(home, `.claude/skills.bak/alpha.bak.smoke.${process.pid}`)), "../../../repo/private/alias/alpha");
  });

  test("a failed backup leaves the user entry in place and counts as unresolved", { skip: ROOT_SKIP }, () => {
    const repo = vendorRepo();
    for (const [name, block] of [
      ["mkdir", (home) => writeFileSync(join(home, ".claude/skills.bak"), "not a directory\n")],
      ["rename", (home) => {
        mkdirSync(join(home, ".claude/skills.bak"), { recursive: true });
        chmodSync(join(home, ".claude/skills.bak"), 0o555);
      }],
    ]) {
      const home = join(tmp, `blocked-${name}`);
      mkdirSync(join(home, ".claude/skills"), { recursive: true });
      writeFileSync(join(home, ".claude/skills/alpha"), "mine\n");
      block(home);
      const { counts } = run(repo, home, { mode: "check" });
      if (name === "rename") chmodSync(join(home, ".claude/skills.bak"), 0o755);
      assert.ok(counts.unresolved > 0, name);
      assert.ok(!isLink(join(home, ".claude/skills/alpha")), name);
      assert.ok(lstatSync(join(home, ".claude/skills/alpha")).isFile(), name);
    }
  });

  test("a missing catalog skips record linking and record pruning but still prunes stale managed links", () => {
    const repo = join(tmp, "repo");
    mkdirSync(join(repo, "skills/shared/kept"), { recursive: true });
    const home = join(tmp, "home");
    link(join(repo, "pi/skills/ghost"), join(home, ".claude/skills/ghost"));
    link(join(repo, "skills/shared/kept"), join(home, ".claude/skills/orphan-if-catalogued"));
    const { counts, lines } = run(repo, home, { records: null });
    assert.ok(!isLink(join(home, ".claude/skills/ghost")));
    assert.ok(isLink(join(home, ".claude/skills/orphan-if-catalogued")));
    assert.ok(counts.unresolved > 0);
    assert.ok(lines.some((line) => line.includes("skill catalog source missing")));
  });

  test("hooks keep the exact rule; agents keep the *.md direct-child rule", () => {
    const repo = vendorRepo();
    const home = join(tmp, "home");
    const claudeRoot = join(home, ".claude");
    link(join(repo, "claude/hooks/proof-shadow.mjs"), join(claudeRoot, "hooks/proof-shadow.mjs"));
    link(join(repo, "claude/hooks/archive/personal.sh"), join(claudeRoot, "hooks/personal.sh"));
    link(join(repo, "claude/hooks/renamed-hook.mjs"), join(claudeRoot, "hooks/personal-alias.mjs"));
    link(join(repo, "claude/agents/playwright-generator.md"), join(claudeRoot, "agents/playwright-generator.md"));
    link(join(repo, "claude/agents/personal.json"), join(claudeRoot, "agents/personal.json"));
    link(join(repo, "claude/agents/nested/deep.md"), join(claudeRoot, "agents/deep.md"));
    link(join(repo, "claude/scopes/work/scripts/retired-routine"), join(claudeRoot, "scripts/retired-routine"));
    run(repo, home);
    for (const gone of ["hooks/proof-shadow.mjs", "agents/playwright-generator.md", "scripts/retired-routine"]) {
      assert.ok(!isLink(join(claudeRoot, gone)), gone);
    }
    for (const kept of ["hooks/personal.sh", "hooks/personal-alias.mjs", "agents/personal.json", "agents/deep.md"]) {
      assert.ok(isLink(join(claudeRoot, kept)), kept);
    }
  });

  test("a retired script link goes only when its own target is a missing script of this checkout", () => {
    const repo = vendorRepo();
    const home = join(tmp, "home");
    const bin = join(home, ".local/bin");
    symlinkSync(repo, join(tmp, "repo-alias"));
    link(join(repo, "scripts/retired-tool"), join(bin, "retired-tool"));
    link(join(tmp, "repo-alias/scripts/aliased-tool"), join(bin, "aliased-tool"));
    link(join(repo, "scripts/other-name"), join(bin, "personal-alias"));
    link(join(repo, "scripts/relayed-tool"), join(tmp, "relayed-tool"));
    link(join(tmp, "relayed-tool"), join(bin, "relayed-tool"));
    link(join(tmp, "unmounted/offline-tool"), join(repo, "scripts/offline-tool"));
    link(join(repo, "scripts/offline-tool"), join(bin, "offline-tool"));
    run(repo, home);
    for (const gone of ["retired-tool", "aliased-tool"]) assert.ok(!isLink(join(bin, gone)), gone);
    for (const kept of ["personal-alias", "relayed-tool", "offline-tool"]) assert.ok(isLink(join(bin, kept)), kept);
  });

  test("work shadows the shared adr link on Claude only", () => {
    const repo = join(tmp, "repo");
    writeSkill(join(repo, "skills/shared/adr"), "name: adr");
    fixtureRepo(repo, [["shared/adr", "etabli", "1", "1"]], []);
    const home = join(tmp, "home");
    run(repo, home);
    assert.ok(isLink(join(home, ".claude/skills/adr")));
    run(repo, home, { scopes: ["shared", "work"] });
    assert.ok(!isLink(join(home, ".claude/skills/adr")));
    assert.ok(isLink(join(home, ".pi/agent/skills/adr")));
  });

  test("a Claude config dir inside a Codex skill skips every Codex link", () => {
    const repo = vendorRepo();
    const home = join(tmp, "home");
    const override = join(home, ".codex/skills/alpha");
    writeSkill(override, "name: personal");
    const { lines } = run(repo, home, { claudeRoots: [join(home, ".claude"), override] });
    assert.ok(lines.some((line) => line.startsWith("WARN Codex links skipped:") && line.includes(override)));
    assert.ok(!isLink(override) && !existsSync(join(home, ".codex/AGENTS.md")));
  });

  describe("Antigravity", () => {
    const home = () => join(tmp, "home");
    const config = () => join(home(), ".gemini/config");
    const manifest = () => join(config(), "skills.json");
    const tracked = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../antigravity/skills.json"), "utf8");

    function antigravityRepo() {
      const repo = vendorRepo();
      mkdirSync(join(repo, "antigravity"));
      writeFileSync(join(repo, "antigravity/skills.json"), tracked);
      writeFileSync(join(repo, "workflow/agent-rules.md"), "rules\n");
      return repo;
    }

    const antigravityLines = ({ lines }) => lines.filter((line) => line.includes("Antigravity "));

    test("the tracked manifest names the Claude skills directory", () => {
      assert.deepEqual(JSON.parse(tracked), { entries: [{ path: "~/.claude/skills" }] });
    });

    test("apply links the rules and the manifest, then converges", () => {
      const repo = antigravityRepo();
      link(join(repo, "skills/shared/core-one"), join(config(), "skills/core-one"));
      run(repo, home());
      assert.equal(readlinkSync(join(config(), "AGENTS.md")), join(repo, "workflow/agent-rules.md"));
      assert.equal(readlinkSync(manifest()), join(repo, "antigravity/skills.json"));
      assert.ok(existsSync(join(home(), ".claude/skills/core-one/SKILL.md")));
      assert.deepEqual(antigravityLines(run(repo, home())), ["OK Antigravity AGENTS.md", "OK Antigravity skills.json"]);
      assert.deepEqual(readdirSync(config()).sort(), ["AGENTS.md", "skills", "skills.json"]);
      assert.deepEqual(readdirSync(join(config(), "skills")), ["core-one"]);
    });

    test("a host without its config directory, and a Claude-only pass, get nothing", () => {
      const repo = antigravityRepo();
      assert.ok(antigravityLines(run(repo, home()))[0].startsWith("SKIP"));
      assert.ok(!existsSync(join(home(), ".gemini")));
      mkdirSync(config(), { recursive: true });
      run(repo, home(), { claudeOnly: true });
      assert.deepEqual(readdirSync(config()), []);
    });

    test("check reports drift without writing, and --fix repairs it", () => {
      const repo = antigravityRepo();
      mkdirSync(config(), { recursive: true });
      const drift = antigravityLines(run(repo, home(), { mode: "check", apply: false }));
      assert.deepEqual(drift.map((line) => line.split(" ", 3).join(" ")), ["WARN Antigravity AGENTS.md", "WARN Antigravity skills.json"]);
      assert.deepEqual(readdirSync(config()), []);
      run(repo, home(), { mode: "check", apply: true });
      assert.ok(isLink(manifest()) && isLink(join(config(), "AGENTS.md")));
    });

    const withEntry = '{"metadata":{"id":9007199254740993},"entries":[{"path":"~/mine"},{"path":"~/.claude/skills"}]}';
    for (const [label, content, status] of [
      ["naming the Claude skills", withEntry, "OK"],
      ["naming them with a trailing slash", '{"entries":[{"path":"~/.claude/skills/"}]}', "OK"],
      ["naming a relative path", '{"entries":[{"path":".claude/skills"}]}', "WARN"],
      ["without them", '{"entries":[{"path":"~/mine"}]}', "WARN"],
      ["that is malformed", "{", "WARN"],
      ["with an invalid entry first", '{"entries":[null,{"path":"~/.claude/skills"}]}', "WARN"],
      ["with an invalid entry last", '{"entries":[{"path":"~/.claude/skills"},{}]}', "WARN"],
      ["naming them through a missing directory", '{"entries":[{"path":"~/removed/../.claude/skills"}]}', "WARN"],
    ]) {
      for (const install of [false, true]) {
        test(`a personal manifest ${label} is never touched (install: ${install})`, () => {
          const repo = antigravityRepo();
          mkdirSync(config(), { recursive: true });
          writeFileSync(manifest(), content);
          const file = run(repo, home(), { install });
          assert.equal(readFileSync(manifest(), "utf8"), content);
          assert.ok(antigravityLines(file)[1].startsWith(`${status} Antigravity skills.json`));
          rmSync(manifest());
          writeFileSync(join(tmp, "dotfiles.json"), content);
          symlinkSync(join(tmp, "dotfiles.json"), manifest());
          const linked = run(repo, home(), { install });
          assert.equal(readlinkSync(manifest()), join(tmp, "dotfiles.json"));
          assert.equal(linked.counts.unresolved, file.counts.unresolved);
          assert.deepEqual(readdirSync(config()).sort(), ["AGENTS.md", "skills.json"]);
        });
      }
    }

    test("a personal manifest may name the Claude skills by absolute path", () => {
      mkdirSync(config(), { recursive: true });
      writeFileSync(manifest(), JSON.stringify({ entries: [{ path: join(home(), ".claude/skills") }] }));
      assert.equal(antigravityLines(run(antigravityRepo(), home()))[1], "OK Antigravity skills.json");
    });

    test("a personal manifest link into the checkout is kept", () => {
      const repo = antigravityRepo();
      writeFileSync(join(repo, "mine.json"), withEntry);
      link(join(repo, "mine.json"), manifest());
      run(repo, home(), { install: true });
      assert.equal(readlinkSync(manifest()), join(repo, "mine.json"));
    });

    test("a named pipe in place of the manifest is reported without blocking", () => {
      mkdirSync(config(), { recursive: true });
      assert.equal(spawnSync("mkfifo", [manifest()]).status, 0);
      const deploy = join(dirname(fileURLToPath(import.meta.url)), "../scripts/deploy-agent-workflow");
      const child = spawnSync(process.execPath, [deploy, "--dry-run", "--home", home()], { encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL" });
      assert.equal(child.signal, null);
      assert.match(child.stdout, /WARN +Antigravity skills\.json is personal/);
    });

    test("personal rules are never moved, and an indirect link to the shared rules passes", () => {
      const repo = antigravityRepo();
      const rules = join(config(), "AGENTS.md");
      mkdirSync(config(), { recursive: true });
      writeFileSync(rules, "mine\n");
      assert.ok(antigravityLines(run(repo, home(), { install: true }))[0].startsWith("WARN Antigravity AGENTS.md"));
      assert.equal(readFileSync(rules, "utf8"), "mine\n");
      assert.deepEqual(readdirSync(config()).sort(), ["AGENTS.md", "skills.json"]);
      rmSync(rules);
      link(join(repo, "workflow/agent-rules.md"), join(home(), "alias.md"));
      symlinkSync(join(home(), "alias.md"), rules);
      assert.equal(antigravityLines(run(repo, home()))[0], "OK Antigravity AGENTS.md");
      assert.equal(readlinkSync(rules), join(home(), "alias.md"));
    });

    test("a personal manifest may reach the Claude skills through an alias", () => {
      const repo = antigravityRepo();
      mkdirSync(config(), { recursive: true });
      run(repo, home());
      rmSync(manifest());
      link(join(home(), ".claude/skills"), join(home(), "alias"));
      writeFileSync(manifest(), '{"entries":[{"path":"~/alias"}]}');
      assert.equal(antigravityLines(run(repo, home()))[1], "OK Antigravity skills.json");
    });

    test("a broken link spelled like the shared rules is reported", () => {
      const repo = antigravityRepo();
      link(`${join(repo, "workflow/agent-rules.md")}/`, join(config(), "AGENTS.md"));
      assert.ok(antigravityLines(run(repo, home()))[0].startsWith("WARN Antigravity AGENTS.md"));
    });

    test("a missing source creates no link", () => {
      const repo = antigravityRepo();
      rmSync(join(repo, "workflow/agent-rules.md"));
      rmSync(join(repo, "antigravity"), { recursive: true });
      mkdirSync(config(), { recursive: true });
      const lines = antigravityLines(run(repo, home()));
      assert.ok(lines.length === 2 && lines.every((line) => line.startsWith("MISSING Antigravity")));
      assert.deepEqual(readdirSync(config()), []);
    });

    test("a file created during the repair wins over the link", () => {
      const repo = antigravityRepo();
      mkdirSync(config(), { recursive: true });
      const lines = [];
      const options = { repoDir: repo, homeDir: home(), claudeRoot: join(home(), ".claude"), claudeOnly: false, scopes: ["shared"], records: skillRecords(repo), mode: "check", apply: true, timestamp: "smoke", live: false };
      reconcile(options, (status, message) => {
        lines.push(`${status} ${message}`);
        const name = status === "WARN" && message.match(/^Antigravity (AGENTS\.md|skills\.json) missing/)?.[1];
        if (name) writeFileSync(join(config(), name), "mine\n");
      });
      for (const name of ["AGENTS.md", "skills.json"]) {
        assert.equal(readFileSync(join(config(), name), "utf8"), "mine\n");
        assert.ok(lines.some((line) => line.startsWith(`FAIL Antigravity ${name}`)));
      }
    });

    test("a Codex home linked to the Antigravity config keeps its adapter", () => {
      const repo = antigravityRepo();
      mkdirSync(join(repo, "codex"));
      writeFileSync(join(repo, "codex/AGENTS.md"), "codex\n");
      mkdirSync(config(), { recursive: true });
      link(config(), join(home(), ".codex"));
      for (let pass = 0; pass < 2; pass += 1) {
        assert.ok(antigravityLines(run(repo, home()))[0].startsWith("WARN Antigravity AGENTS.md"));
        assert.equal(readFileSync(join(home(), ".codex/AGENTS.md"), "utf8"), "codex\n");
      }
    });

    test("an unreadable parent is reported as such, not as a link", { skip: ROOT_SKIP }, () => {
      mkdirSync(config(), { recursive: true });
      chmodSync(join(home(), ".gemini"), 0o000);
      try {
        assert.ok(antigravityLines(run(antigravityRepo(), home()))[0].startsWith("WARN Antigravity links skipped: cannot resolve"));
      } finally {
        chmodSync(join(home(), ".gemini"), 0o700);
      }
    });

    test("a dangling personal manifest link is reported and kept", () => {
      mkdirSync(config(), { recursive: true });
      symlinkSync(join(tmp, "offline.json"), manifest());
      assert.ok(antigravityLines(run(antigravityRepo(), home()))[1].startsWith("WARN Antigravity skills.json"));
      assert.equal(readlinkSync(manifest()), join(tmp, "offline.json"));
    });

    for (const component of [".gemini", ".gemini/config"]) {
      test(`a link at ${component} is reported and nothing is written through it`, () => {
        const repo = antigravityRepo();
        const other = join(tmp, "other");
        mkdirSync(join(other, "config"), { recursive: true });
        link(component === ".gemini" ? other : join(other, "config"), join(home(), component));
        const [line] = antigravityLines(run(repo, home()));
        assert.ok(line.startsWith("WARN Antigravity links skipped"));
        assert.deepEqual(readdirSync(join(other, "config")), []);
        rmSync(other, { recursive: true });
        assert.ok(antigravityLines(run(repo, home()))[0].startsWith("WARN Antigravity links skipped"));
      });
    }
  });

  test("install mode replaces a foreign link but still backs up a file", () => {
    const repo = vendorRepo();
    const home = join(tmp, "home");
    link(join(tmp, "elsewhere"), join(home, ".claude/skills/alpha"));
    mkdirSync(join(home, ".claude/skills"), { recursive: true });
    writeFileSync(join(home, ".claude/skills/beta"), "mine\n");
    run(repo, home, { install: true });
    assert.equal(readlinkSync(join(home, ".claude/skills/alpha")), join(repo, "vendor/suiteA/skills/alpha"));
    assert.ok(!existsSync(join(home, `.claude/skills.bak/alpha.bak.smoke.${process.pid}`)));
    assert.ok(lstatSync(join(home, `.claude/skills.bak/beta.bak.smoke.${process.pid}`)).isFile());
  });

  test("a host-owned Pi models.json stays a regular file even when the repo ships one", () => {
    const repo = vendorRepo();
    mkdirSync(join(repo, "pi"), { recursive: true });
    writeFileSync(join(repo, "pi/models.json"), "{\"providers\":{}}\n");
    const home = join(tmp, "home");
    mkdirSync(join(home, ".pi/agent"), { recursive: true });
    writeFileSync(join(home, ".pi/agent/models.json"), "{\"host\":true}\n");
    run(repo, home);
    assert.ok(lstatSync(join(home, ".pi/agent/models.json")).isFile());
    assert.equal(readFileSync(join(home, ".pi/agent/models.json"), "utf8"), "{\"host\":true}\n");
    assert.deepEqual(readdirSync(join(home, ".pi/agent")).filter((name) => name.startsWith("models.json.")), []);
  });

  test("an existing Pi models.json link into the repo is left in place", () => {
    const repo = vendorRepo();
    mkdirSync(join(repo, "pi"), { recursive: true });
    writeFileSync(join(repo, "pi/models.json"), "{\"providers\":{}}\n");
    const home = join(tmp, "home");
    link(join(repo, "pi/models.json"), join(home, ".pi/agent/models.json"));
    run(repo, home);
    assert.equal(readlinkSync(join(home, ".pi/agent/models.json")), join(repo, "pi/models.json"));
  });

  test("two concurrent replacements of a stale link end valid, with no crash and no EEXIST", async () => {
    const repo = fixtureRepo(join(tmp, "repo"), [["shared/core-one", "etabli", "1", "1"]], []);
    writeSkill(join(repo, "skills/shared/core-one"), "name: core-one");
    const home = join(tmp, "home");
    const dest = join(home, ".claude/skills/core-one");
    const stale = "../../../repo/skills/shared/core-one";
    link(stale, dest);
    const racer = join(tmp, "racer.mjs");
    writeFileSync(
      racer,
      [
        'import { renameSync, symlinkSync } from "node:fs";',
        `const { reconcile, skillRecords } = await import(${JSON.stringify(join(dirname(fileURLToPath(import.meta.url)), "../scripts/lib/surfaces.mjs"))});`,
        `const [repo, home, dest, stale] = ${JSON.stringify([repo, home, dest, stale])};`,
        "const fails = [];",
        "for (let round = 0; round < 200; round += 1) {",
        "  symlinkSync(stale, `${home}/.claude/skills/.reset.${process.pid}`);",
        "  renameSync(`${home}/.claude/skills/.reset.${process.pid}`, dest);",
        '  reconcile({ repoDir: repo, homeDir: home, claudeRoot: `${home}/.claude`, claudeOnly: true, scopes: ["shared"], records: skillRecords(repo), mode: "deploy", apply: true, install: false, verbose: false, timestamp: "race", live: false }, (status, message) => status === "FAIL" && fails.push(message));',
        "}",
        "const clashes = fails.filter((message) => message.includes(\"EEXIST\"));",
        "if (clashes.length) throw new Error(clashes.join(\"; \"));",
        "",
      ].join("\n"),
    );
    const race = () =>
      new Promise((resolve) => {
        const child = spawn(process.execPath, [racer], { stdio: ["ignore", "ignore", "pipe"] });
        let stderr = "";
        child.stderr.on("data", (chunk) => (stderr += chunk));
        child.on("close", (status) => resolve({ status, stderr }));
      });
    for (const { status, stderr } of await Promise.all([race(), race()])) assert.equal(status, 0, stderr);
    assert.equal(readlinkSync(dest), join(repo, "skills/shared/core-one"));
    assert.deepEqual(readdirSync(join(home, ".claude/skills")), ["core-one"]);
  });

  for (const kind of ["file", "directory"]) {
    test(`a personal ${kind} keeps its backup when another deploy replaces it just before the move`, () => {
      const repo = vendorRepo();
      const home = join(tmp, "home");
      const dest = join(home, ".claude/skills/alpha");
      if (kind === "directory") writeSkill(dest, "name: mine");
      else {
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, "mine\n");
      }
      const content = (path) => readFileSync(kind === "directory" ? join(path, "SKILL.md") : path, "utf8");
      const personal = content(dest);
      const other = [
        `const { reconcile, skillRecords } = await import(${JSON.stringify(join(dirname(fileURLToPath(import.meta.url)), "../scripts/lib/surfaces.mjs"))});`,
        `const [repo, home] = ${JSON.stringify([repo, home])};`,
        'reconcile({ repoDir: repo, homeDir: home, claudeRoot: `${home}/.claude`, claudeOnly: true, scopes: ["shared"], records: skillRecords(repo), mode: "deploy", apply: true, timestamp: "smoke", live: false }, () => {});',
      ].join("\n");
      const rename = fs.renameSync;
      let otherPid;
      fs.renameSync = (from, to) => {
        if (from === dest && otherPid === undefined) {
          const child = spawnSync(process.execPath, ["--input-type=module", "-e", other], { encoding: "utf8" });
          assert.equal(child.status, 0, child.stderr);
          otherPid = child.pid;
        }
        rename(from, to);
      };
      syncBuiltinESMExports();
      let lines;
      try {
        ({ lines } = run(repo, home));
      } finally {
        fs.renameSync = rename;
        syncBuiltinESMExports();
      }
      assert.equal(content(join(home, `.claude/skills.bak/alpha.bak.smoke.${otherPid}`)), personal);
      assert.equal(readlinkSync(dest), join(repo, "vendor/suiteA/skills/alpha"));
      assert.ok(!lines.some((line) => line.startsWith("FAIL")));
    });
  }

  test("dry run reports drift without touching the home", () => {
    const repo = vendorRepo();
    const home = join(tmp, "home");
    const { lines } = run(repo, home, { apply: false });
    assert.ok(lines.some((line) => line.startsWith("WOULD_LINK Claude skill alpha")));
    assert.ok(!existsSync(home));
  });
});

describe("Pi settings seed", () => {
  test("a settings symlink becomes a private local copy with no staged leftover", () => {
    const repo = join(tmp, "repo");
    const home = join(tmp, "home");
    mkdirSync(join(repo, "pi/agent"), { recursive: true });
    writeFileSync(join(repo, "pi/agent/settings.json"), "{\"tracked\":true}\n");
    writeFileSync(join(tmp, "personal.json"), "{\"mine\":true}\n");
    link(join(tmp, "personal.json"), join(home, ".pi/agent/settings.json"));
    assert.equal(seedPiSettings({ homeDir: home, repoDir: repo, apply: true }, () => {}), true);
    const local = join(home, ".pi/agent/settings.json");
    assert.ok(lstatSync(local).isFile());
    assert.equal(readFileSync(local, "utf8"), "{\"mine\":true}\n");
    assert.equal(lstatSync(local).mode & 0o777, 0o600);
    assert.deepEqual(readdirSync(join(home, ".pi/agent")), ["settings.json"]);
  });
});

describe("deploy-agent-workflow", () => {
  const scripts = join(dirname(fileURLToPath(import.meta.url)), "../scripts");

  function deploy(catalogRows, args, home = join(tmp, "home")) {
    const repo = join(tmp, "repo");
    mkdirSync(join(repo, "scripts/lib"), { recursive: true });
    copyFileSync(join(scripts, "deploy-agent-workflow"), join(repo, "scripts/deploy-agent-workflow"));
    copyFileSync(join(scripts, "lib/surfaces.mjs"), join(repo, "scripts/lib/surfaces.mjs"));
    fixtureRepo(repo, catalogRows, [["suiteA", "https://example.invalid/a.git", "main", "shared", "alpha"]]);
    writeSkill(join(repo, "vendor/suiteA/skills/alpha"), "name: alpha");
    writeSkill(join(repo, "skills/shared/core-one"), "name: core-one");
    const result = spawnSync(process.execPath, [join(repo, "scripts/deploy-agent-workflow"), ...args, "--home", home], {
      encoding: "utf8",
      env: { ...process.env, ETABLI_SCOPE: "", ETABLI_SKIP_LIVE_CHECKS: "1" },
    });
    return { result, home };
  }

  test("a degenerate catalog aborts deploy and check before touching the home", () => {
    for (const args of [["--apply"], ["--check", "--fix"]]) {
      const { result, home } = deploy([["alpha", "suiteA", "1", "1"]], args);
      assert.equal(result.status, 1, args.join(" "));
      assert.match(result.stderr, /degenerate/);
      assert.ok(!existsSync(home), args.join(" "));
    }
  });

  test("--home resolves `..` after a symlink physically, as the kernel does", () => {
    mkdirSync(join(tmp, "real/sub"), { recursive: true });
    symlinkSync(join(tmp, "real/sub"), join(tmp, "alias"));
    deploy([["shared/core-one", "etabli", "1", "1"]], ["--check", "--fix"], `${join(tmp, "alias")}/..`);
    assert.ok(isLink(join(tmp, "real/.claude/skills/core-one")));
    assert.ok(!existsSync(join(tmp, ".claude")));
  });

  test("--dry-run refuses to combine with a mutating mode", () => {
    for (const args of [["--check", "--fix", "--dry-run"], ["--dry-run", "--apply"]]) {
      const { result, home } = deploy([["alpha", "suiteA", "1", "1"]], args);
      assert.equal(result.status, 2, args.join(" "));
      assert.ok(!existsSync(home), args.join(" "));
    }
  });

  test("invalid tracked Pi settings abort --apply before bootstrapping or replacing a dangling symlink", () => {
    const repo = join(tmp, "bad-tracked-repo");
    mkdirSync(join(repo, "scripts/lib"), { recursive: true });
    mkdirSync(join(repo, "pi/agent"), { recursive: true });
    mkdirSync(join(repo, "workflow/runtime"), { recursive: true });
    copyFileSync(join(scripts, "deploy-agent-workflow"), join(repo, "scripts/deploy-agent-workflow"));
    copyFileSync(join(scripts, "lib/surfaces.mjs"), join(repo, "scripts/lib/surfaces.mjs"));
    copyFileSync(join(scripts, "lib/pi-agent-settings-sync.mjs"), join(repo, "scripts/lib/pi-agent-settings-sync.mjs"));
    copyFileSync(join(scripts, "../workflow/runtime/model-routing.json"), join(repo, "workflow/runtime/model-routing.json"));
    fixtureRepo(repo, [["shared/core-one", "etabli", "1", "1"]], [["suiteA", "https://example.invalid/a.git", "main", "shared", "alpha"]]);
    writeSkill(join(repo, "vendor/suiteA/skills/alpha"), "name: alpha");
    writeSkill(join(repo, "skills/shared/core-one"), "name: core-one");
    writeFileSync(join(repo, "pi/agent/settings.json"), '{"defaultTools":"codemode"}\n');

    const danglingHome = join(tmp, "dangling-home");
    const danglingSettings = join(danglingHome, ".pi/agent/settings.json");
    mkdirSync(dirname(danglingSettings), { recursive: true });
    symlinkSync(join(tmp, "absent-target.json"), danglingSettings);
    const danglingRun = spawnSync(process.execPath, [join(repo, "scripts/deploy-agent-workflow"), "--apply", "--home", danglingHome], {
      encoding: "utf8",
      env: { ...process.env, ETABLI_SCOPE: "", ETABLI_SKIP_LIVE_CHECKS: "1" },
    });
    assert.equal(danglingRun.status, 1);
    assert.match(danglingRun.stderr, /tracked settings defaultTools/);
    assert.equal(lstatSync(danglingSettings).isSymbolicLink(), true);
    assert.equal(readlinkSync(danglingSettings), join(tmp, "absent-target.json"));

    const missingHome = join(tmp, "missing-home");
    const missingSettings = join(missingHome, ".pi/agent/settings.json");
    const missingRun = spawnSync(process.execPath, [join(repo, "scripts/deploy-agent-workflow"), "--apply", "--home", missingHome], {
      encoding: "utf8",
      env: { ...process.env, ETABLI_SCOPE: "", ETABLI_SKIP_LIVE_CHECKS: "1" },
    });
    assert.equal(missingRun.status, 1);
    assert.match(missingRun.stderr, /tracked settings defaultTools/);
    assert.equal(existsSync(missingSettings), false);

    writeFileSync(join(repo, "pi/agent/settings.json"), '{"packages":[],"enabledModels":["zai/glm-5.4"],"skills":[],"defaultTools":["+codemode"]}\n');
    const badTarget = join(tmp, "bad-symlink-target.json");
    writeFileSync(badTarget, "{bad\n");
    const dryLinkHome = join(tmp, "dry-link-home");
    const dryLinkSettings = join(dryLinkHome, ".pi/agent/settings.json");
    mkdirSync(dirname(dryLinkSettings), { recursive: true });
    symlinkSync(badTarget, dryLinkSettings);
    const dryRun = spawnSync(process.execPath, [join(repo, "scripts/deploy-agent-workflow"), "--dry-run", "--home", dryLinkHome], {
      encoding: "utf8",
      env: { ...process.env, ETABLI_SCOPE: "", ETABLI_SKIP_LIVE_CHECKS: "1" },
    });
    assert.equal(dryRun.status, 1);
    assert.match(dryRun.stderr, /invalid JSON/);
    assert.equal(lstatSync(dryLinkSettings).isSymbolicLink(), true);
  });
});

describe("settings writes", () => {
  const scripts = join(dirname(fileURLToPath(import.meta.url)), "../scripts");

  function failingWrites() {
    const preload = join(tmp, "enospc.mjs");
    writeFileSync(
      preload,
      [
        'import fs from "node:fs";',
        'import { syncBuiltinESMExports } from "node:module";',
        "const real = fs.writeFileSync;",
        "fs.writeFileSync = (target, data, options) => {",
        "  real(target, String(data).slice(0, 8), options);",
        '  throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });',
        "};",
        "syncBuiltinESMExports();",
        "",
      ].join("\n"),
    );
    return { ...process.env, NODE_OPTIONS: `--import ${preload}` };
  }

  function stamped(dir, name, stamp, ageSeconds) {
    const path = join(dir, `${name}${stamp}`);
    writeFileSync(path, stamp);
    const when = Date.now() / 1000 - ageSeconds;
    utimesSync(path, when, when);
    return path;
  }

  test("a write that fails before rename leaves the original byte-identical and no staged file", () => {
    const path = join(tmp, "settings.json");
    writeFileSync(path, "{\"keep\":true}\n");
    chmodSync(path, 0o640);
    const child = spawnSync(
      process.execPath,
      ["--input-type=module", "-e", `import { writeJsonAtomic } from ${JSON.stringify(join(scripts, "lib/surfaces.mjs"))}; writeJsonAtomic(${JSON.stringify(path)}, { replaced: true });`],
      { encoding: "utf8", env: failingWrites() },
    );
    assert.notEqual(child.status, 0);
    assert.equal(readFileSync(path, "utf8"), "{\"keep\":true}\n");
    assert.deepEqual(readdirSync(tmp).sort(), ["enospc.mjs", "settings.json"]);
    writeJsonAtomic(path, { replaced: true });
    assert.equal(readFileSync(path, "utf8"), "{\n  \"replaced\": true\n}\n");
    assert.equal(lstatSync(path).mode & 0o777, 0o640);
  });

  test("the settings writers keep the original when the write fails", () => {
    const home = join(tmp, "home");
    const claudeSettings = join(home, ".claude/settings.json");
    const piSettings = join(home, ".pi/agent/settings.json");
    mkdirSync(dirname(claudeSettings), { recursive: true });
    mkdirSync(dirname(piSettings), { recursive: true });
    const original = "{\"keep\":true}\n";
    writeFileSync(claudeSettings, original);
    writeFileSync(piSettings, original);
    const runs = [
      [join(scripts, "claude-hooks-merge"), ["--home", home]],
      [process.execPath, [join(scripts, "lib/pi-agent-settings-sync.mjs"), piSettings, join(scripts, "../pi/agent/settings.json"), "0", "smoke"]],
      [process.execPath, [join(scripts, "lib/claude-settings-sync.mjs"), claudeSettings, join(scripts, "../claude/settings.skill-overrides.json"), "0", "smoke", "deploy"]],
    ];
    for (const [command, args] of runs) {
      const child = spawnSync(command, args, { encoding: "utf8", env: failingWrites() });
      assert.notEqual(child.status, 0, `${args[0]}: ${child.stdout}${child.stderr}`);
      assert.equal(readFileSync(claudeSettings, "utf8"), original, args[0]);
      assert.equal(readFileSync(piSettings, "utf8"), original, args[0]);
    }
    for (const dir of [dirname(claudeSettings), dirname(piSettings)]) {
      assert.deepEqual(readdirSync(dir).filter((name) => !/^settings\.json(\.bak\.[^.]+(\.\d+)?)?$/.test(name)), [], dir);
    }
  });

  test("a dangling settings symlink is replaced by a private file", () => {
    const path = join(tmp, "settings.json");
    symlinkSync(join(tmp, "gone.json"), path);
    writeJsonAtomic(path, { fresh: true });
    assert.ok(lstatSync(path).isFile());
    assert.equal(lstatSync(path).mode & 0o777, 0o600);
  });

  test("a backup that loses its name to a concurrent writer takes the next suffix", () => {
    const path = join(tmp, "settings.json");
    writeFileSync(path, "{\"live\":true}\n");
    const preload = join(tmp, "eexist.mjs");
    writeFileSync(
      preload,
      [
        'import fs from "node:fs";',
        'import { syncBuiltinESMExports } from "node:module";',
        "const real = fs.copyFileSync;",
        "let raced = false;",
        "fs.copyFileSync = (source, target, mode) => {",
        "  if (!raced) {",
        "    raced = true;",
        '    fs.writeFileSync(target, "concurrent");',
        "  }",
        "  return real(source, target, mode);",
        "};",
        "syncBuiltinESMExports();",
        "",
      ].join("\n"),
    );
    const child = spawnSync(
      process.execPath,
      ["--import", preload, "--input-type=module", "-e", `import { backupFile } from ${JSON.stringify(join(scripts, "lib/surfaces.mjs"))}; console.log(backupFile(${JSON.stringify(path)}, { stamp: "20261023T063547Z" }));`],
      { encoding: "utf8" },
    );
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stdout.trim(), `${path}.bak.20261023T063547Z.1`);
    assert.equal(readFileSync(`${path}.bak.20261023T063547Z`, "utf8"), "concurrent");
    assert.equal(readFileSync(`${path}.bak.20261023T063547Z.1`, "utf8"), "{\"live\":true}\n");
  });

  test("backup stamps are UTC", () => {
    assert.equal(backupStamp(new Date("2026-10-23T06:35:47.123Z")), "20261023T063547Z");
  });

  test("backupFile keeps the newest 5 timestamp-named backups across formats and never rotates named ones", () => {
    const path = join(tmp, "settings.json");
    writeFileSync(path, "{\"live\":true}\n");
    const old = [
      stamped(tmp, "settings.json", ".bak.20250101-000000", 900),
      stamped(tmp, "settings.json", ".bak-20250102-000000", 800),
      stamped(tmp, "settings.json", ".bak.20250103T000000", 700),
      stamped(tmp, "settings.json", ".bak.20250104T000000Z", 600),
    ];
    const recent = [
      stamped(tmp, "settings.json", ".bak.20250105-000000.1", 500),
      stamped(tmp, "settings.json", ".bak-20250106-000000", 400),
      stamped(tmp, "settings.json", ".bak.20250107T000000", 300),
      stamped(tmp, "settings.json", ".bak.20250108T000000Z", 200),
    ];
    const named = [
      stamped(tmp, "settings.json", ".bak-20250101-model-fix", 1000),
      stamped(tmp, "settings.json", ".bak.token-economy-20250101T000000Z", 1000),
      stamped(tmp, "settings.json", ".bak.20250101-prune", 1000),
      stamped(tmp, "settings.json", ".bak.1700000000", 1000),
      stamped(tmp, "models.json", ".bak.20200101-000000", 1000),
    ];
    const backup = backupFile(path, { stamp: "20261023T063547Z" });
    assert.equal(backup, `${path}.bak.20261023T063547Z`);
    assert.equal(readFileSync(backup, "utf8"), "{\"live\":true}\n");
    for (const kept of [backup, ...recent, ...named]) assert.ok(existsSync(kept), kept);
    for (const removed of old) assert.ok(!existsSync(removed), removed);
    assert.equal(backupFile(path, { stamp: "20261023T063547Z" }), `${path}.bak.20261023T063547Z.1`);
  });
});


describe("Claude managed env", () => {
  const sync = fileURLToPath(new URL("../scripts/lib/claude-settings-sync.mjs", import.meta.url));
  const secret = "SYNTHETIC_PRIVATE_VALUE_NEVER_LOG";
  function fixture(env, local = { skillOverrides: {} }) {
    const bin = join(tmp, "bin");
    mkdirSync(bin, { recursive: true });
    const sleepBin = ["/bin/sleep", "/usr/bin/sleep"].find((p) => existsSync(p));
    if (sleepBin && !existsSync(join(bin, "sleep"))) symlinkSync(sleepBin, join(bin, "sleep"));
    const claude = join(bin, "claude");
    writeFileSync(claude, "#!/bin/sh\nprintf '%s\\n' '2.1.251 (Claude Code)'\n");
    chmodSync(claude, 0o755);
    const tracked = join(tmp, "tracked.json");
    const settings = join(tmp, "settings.json");
    writeFileSync(tracked, JSON.stringify({ skillOverrides: {}, env }));
    writeFileSync(settings, JSON.stringify(local));
    const run = (stamp = "first", dry = "0", mode = "deploy") =>
      spawnSync(process.execPath, [sync, settings, tracked, dry, stamp, mode, tmp], { encoding: "utf8", env: { ...process.env, PATH: bin } });
    return { tracked, settings, run, claude };
  }
  test("managed optional suggestions and recaps preserve all unrelated settings", () => {
    const original = { skillOverrides: {}, promptSuggestionEnabled: true, awaySummaryEnabled: true, model: "opus", effortLevel: "high", idleCompaction: true, autoCompactEnabled: true, permissions: { defaultMode: "default" }, env: { TOKEN: secret, CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION: "true", CLAUDE_CODE_ENABLE_AWAY_SUMMARY: "1", CLAUDE_CODE_SUBAGENT_MODEL: "opus" } };
    const f = fixture(undefined, original);
    chmodSync(f.settings, 0o600);
    writeFileSync(f.tracked, JSON.stringify({ skillOverrides: {}, promptSuggestionEnabled: false, awaySummaryEnabled: false }));
    const dry = f.run("dry", "1");
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /^WOULD_SYNC +Claude tracked settings/);
    assert.match(dry.stdout, /2 settings keys/);
    assert.deepEqual(JSON.parse(readFileSync(f.settings)), original);
    assert.equal(existsSync(`${f.settings}.bak.dry`), false);
    const applied = f.run();
    assert.equal(applied.status, 0, applied.stderr);
    assert.doesNotMatch(applied.stdout + applied.stderr, new RegExp(secret));
    assert.deepEqual(JSON.parse(readFileSync(f.settings)), { ...original, promptSuggestionEnabled: false, awaySummaryEnabled: false });
    assert.deepEqual(JSON.parse(readFileSync(`${f.settings}.bak.first`)), original);
    assert.equal(lstatSync(f.settings).mode & 0o777, 0o600);
    assert.equal(f.run("unchanged").status, 0);
    assert.equal(existsSync(`${f.settings}.bak.unchanged`), false);
    writeFileSync(f.tracked, JSON.stringify({ skillOverrides: {}, promptSuggestionEnabled: true, awaySummaryEnabled: true }));
    assert.equal(f.run("enable").status, 0);
    assert.deepEqual(JSON.parse(readFileSync(f.settings)), original);
  });
  test("optional background switches reject non-booleans before touching settings", () => {
    for (const key of ["promptSuggestionEnabled", "awaySummaryEnabled", "autoCompactEnabled"]) {
      for (const value of [null, "false", 0, [], {}, { x: 1 }]) {
        const f = fixture(undefined, { skillOverrides: {}, env: { TOKEN: secret } });
        writeFileSync(f.tracked, JSON.stringify({ skillOverrides: {}, [key]: value }));
        const bytes = readFileSync(f.settings, "utf8");
        const child = f.run();
        assert.equal(child.status, 1);
        assert.match(child.stderr, /must be a boolean/);
        assert.doesNotMatch(child.stdout + child.stderr, new RegExp(secret));
        assert.equal(readFileSync(f.settings, "utf8"), bytes);
        assert.equal(existsSync(`${f.settings}.bak.first`), false);
      }
    }
  });
  test("shared fragment installs privately with the tracked token-usage keys", () => {
    const f = fixture(undefined);
    writeFileSync(f.claude, "#!/bin/sh\nprintf '%s\\n' '2.1.329 (Claude Code)'\n");
    copyFileSync(fileURLToPath(new URL("../claude/settings.skill-overrides.json", import.meta.url)), f.tracked);
    rmSync(f.settings);
    const child = f.run("install", "0", "install");
    assert.equal(child.status, 0, child.stderr);
    const settings = JSON.parse(readFileSync(f.settings));
    assert.equal(settings.autoCompactEnabled, true);
    assert.equal(settings.autoCompactWindow, 400000);
    assert.equal(settings.promptSuggestionEnabled, false);
    assert.equal(settings.awaySummaryEnabled, false);
    assert.deepEqual(settings.env, { CLAUDE_CODE_SUBAGENT_MODEL: "sonnet" });
    assert.deepEqual(settings.modelSettings, { "claude-opus-5-5": { effortLevel: "medium" }, "claude-sonnet-5-5": { effortLevel: "medium" } });
    assert.equal(settings.bashOutputMaxChars, 15000);
    assert.equal(settings.skillListingMaxDescChars, 400);
    assert.equal(settings.permissions, undefined);
    for (const key of ["model", "effortLevel", "idleCompaction"]) assert.equal(settings[key], undefined);
    assert.equal(lstatSync(f.settings).mode & 0o777, 0o600);
  });
  test("background fragments cannot admit adjacent privileged settings or env keys", () => {
    for (const extra of [
      { model: "haiku", env: { CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION: "0" } },
      { env: { CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION: "0" } },
      ...["allow", "ask", "additionalDirectories", "deny"].map((key) => ({ permissions: { [key]: ["Bash"] } })),
      { permissions: { deny: ["SendFeedback"] } },
    ]) {
      const original = { skillOverrides: {}, env: { TOKEN: secret } };
      const f = fixture(undefined, original);
      writeFileSync(f.tracked, JSON.stringify({ skillOverrides: {}, promptSuggestionEnabled: false, ...extra }));
      const child = f.run();
      assert.equal(child.status, 1);
      assert.match(child.stderr, /not allowed/);
      assert.doesNotMatch(child.stdout + child.stderr, new RegExp(secret));
      assert.deepEqual(JSON.parse(readFileSync(f.settings)), original);
      assert.equal(existsSync(`${f.settings}.bak.first`), false);
      writeFileSync(f.tracked, JSON.stringify({ skillOverrides: {}, promptSuggestionEnabled: false }));
      assert.equal(f.run("control").status, 0);
      assert.equal(JSON.parse(readFileSync(f.settings)).promptSuggestionEnabled, false);
    }
  });
  test("merges managed default, preserves secrets, backs up and detects env-only drift", () => {
    const original = { skillOverrides: {}, env: { TOKEN: secret, CLAUDE_CODE_SUBAGENT_MODEL: "opus", CLAUDE_CODE_SUBAGENT_MODEL_FORCE: "0" } };
    const f = fixture({ CLAUDE_CODE_SUBAGENT_MODEL: "sonnet" }, original);
    const first = f.run();
    assert.equal(first.status, 0, first.stderr);
    assert.doesNotMatch(first.stdout + first.stderr, new RegExp(secret));
    assert.match(first.stdout, /SET +env.CLAUDE_CODE_SUBAGENT_MODEL -> sonnet/);
    assert.deepEqual(JSON.parse(readFileSync(f.settings)), { ...original, env: { ...original.env, CLAUDE_CODE_SUBAGENT_MODEL: "sonnet" } });
    assert.deepEqual(JSON.parse(readFileSync(`${f.settings}.bak.first`)), original);
    const bytes = readFileSync(f.settings, "utf8");
    const second = f.run("second");
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /^OK +Claude tracked settings/);
    assert.equal(readFileSync(f.settings, "utf8"), bytes);
    assert.equal(existsSync(`${f.settings}.bak.second`), false);
  });
  test("dry-run counts env-only changes without writing or exposing local values", () => {
    const f = fixture({ CLAUDE_CODE_SUBAGENT_MODEL: "sonnet" }, { skillOverrides: {}, env: { TOKEN: secret } });
    const bytes = readFileSync(f.settings, "utf8");
    const child = f.run("dry", "1");
    assert.equal(child.status, 0, child.stderr);
    assert.match(child.stdout, /0 skills, 1 settings keys/);
    assert.doesNotMatch(child.stdout + child.stderr, new RegExp(secret));
    assert.equal(readFileSync(f.settings, "utf8"), bytes);
    assert.equal(existsSync(`${f.settings}.bak.dry`), false);
  });
  test("creates missing settings and initializes absent env in install mode", () => {
    const f = fixture({ CLAUDE_CODE_SUBAGENT_MODEL: "sonnet" });
    rmSync(f.settings);
    const created = f.run("create", "0", "install");
    assert.equal(created.status, 0, created.stderr);
    assert.deepEqual(JSON.parse(readFileSync(f.settings)), { skillOverrides: {}, env: { CLAUDE_CODE_SUBAGENT_MODEL: "sonnet" } });
    assert.equal(lstatSync(f.settings).mode & 0o777, 0o600);
    assert.equal(existsSync(`${f.settings}.bak.create`), false);
    writeFileSync(f.settings, JSON.stringify({ skillOverrides: {}, theme: "dark" }));
    assert.equal(f.run("absent").status, 0);
    assert.equal(JSON.parse(readFileSync(f.settings)).theme, "dark");
  });
  test("rejects invalid tracked env before backup or write", () => {
    for (const env of [null, [], "bad", { OTHER: secret }, { ["__proto__"]: secret }, { CLAUDE_CODE_SUBAGENT_MODEL: "" }, { CLAUDE_CODE_SUBAGENT_MODEL: null }, { CLAUDE_CODE_SUBAGENT_MODEL: 1 }, { CLAUDE_CODE_SUBAGENT_MODEL_FORCE: "1" }, { CLAUDE_CODE_SUBAGENT_MODEL: "sonnet", CLAUDE_CODE_SUBAGENT_MODEL_FORCE: "1" }, { CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS: "99999" }, { CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS: "100k" }, { CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS: " 100000" }, { CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS: 100000 }, { CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS: "0100000" }, { CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS: "1000000000000000000000000000000000000" }]) {
      const f = fixture(env, { skillOverrides: {}, env: { TOKEN: secret } });
      const bytes = readFileSync(f.settings, "utf8");
      const child = f.run();
      assert.equal(child.status, 1);
      assert.match(child.stderr, /^claude-settings-sync: /);
      assert.match(child.stderr, /env/);
      assert.doesNotMatch(child.stdout + child.stderr, new RegExp(secret));
      assert.equal(readFileSync(f.settings, "utf8"), bytes);
      assert.equal(existsSync(`${f.settings}.bak.first`), false);
    }
  });
  test("rejects invalid local env without printing its values", () => {
    for (const env of [null, [], secret, 1]) {
      const f = fixture({ CLAUDE_CODE_SUBAGENT_MODEL: "sonnet" }, { skillOverrides: {}, env });
      const bytes = readFileSync(f.settings, "utf8");
      const child = f.run();
      assert.equal(child.status, 1);
      assert.match(child.stderr, /^claude-settings-sync: /);
      assert.match(child.stderr, /local.*env/);
      assert.doesNotMatch(child.stdout + child.stderr, new RegExp(secret));
      assert.equal(readFileSync(f.settings, "utf8"), bytes);
      assert.equal(existsSync(`${f.settings}.bak.first`), false);
    }
  });
  test("does not expose malformed local or tracked JSON parser snippets", () => {
    for (const target of ["settings", "tracked"]) {
      const f = fixture({ CLAUDE_CODE_SUBAGENT_MODEL: "sonnet" });
      const malformed = `{"env":{"TOKEN":${secret}}}`;
      writeFileSync(f[target], malformed);
      const original = readFileSync(f.settings, "utf8");
      const child = f.run();
      assert.equal(child.status, 1);
      assert.match(child.stderr, /^claude-settings-sync: /);
      assert.match(child.stderr, /invalid JSON/);
      assert.doesNotMatch(child.stdout + child.stderr, new RegExp(secret));
      assert.equal(readFileSync(f.settings, "utf8"), original);
      assert.equal(existsSync(`${f.settings}.bak.first`), false);
    }
  });
  test("skips only the managed env on an old, absent or unrecognized runtime", () => {
    for (const version of ["2.1.250 (Claude Code)", "2.0.999", "1.9.999", "2.1.251-beta", "unrecognized", null]) {
      const original = { skillOverrides: {}, env: { TOKEN: secret, CLAUDE_CODE_SUBAGENT_MODEL: "opus" } };
      const f = fixture({ CLAUDE_CODE_SUBAGENT_MODEL: "sonnet" }, original);
      if (version === null) rmSync(f.claude);
      else writeFileSync(f.claude, `#!/bin/sh\nprintf '%s\\n' '${version}'\n`);
      const child = f.run();
      assert.equal(child.status, 0, child.stderr);
      assert.match(child.stderr, /WARN.*2.1.251/);
      assert.doesNotMatch(child.stdout + child.stderr, new RegExp(secret));
      assert.deepEqual(JSON.parse(readFileSync(f.settings)), original);
      assert.equal(existsSync(`${f.settings}.bak.first`), false);
      writeFileSync(f.tracked, JSON.stringify({ skillOverrides: {}, autoMemoryEnabled: false, env: { CLAUDE_CODE_SUBAGENT_MODEL: "sonnet" } }));
      assert.equal(f.run("other").status, 0);
      assert.equal(JSON.parse(readFileSync(f.settings)).autoMemoryEnabled, false);
      assert.deepEqual(JSON.parse(readFileSync(f.settings)).env, original.env);
    }
  });
  test("accepts newer releases and rejects a failed version probe", () => {
    for (const version of ["2.1.251", "2.1.319", "2.2.0", "3.0.0"]) {
      const f = fixture({ CLAUDE_CODE_SUBAGENT_MODEL: "sonnet" });
      writeFileSync(f.claude, `#!/bin/sh\nprintf '%s\\n' '${version}'\n`);
      const child = f.run();
      assert.equal(child.status, 0, child.stderr);
      assert.equal(JSON.parse(readFileSync(f.settings)).env.CLAUDE_CODE_SUBAGENT_MODEL, "sonnet");
    }
    const f = fixture({ CLAUDE_CODE_SUBAGENT_MODEL: "sonnet" });
    writeFileSync(f.claude, "#!/bin/sh\nprintf '2.1.319\\n'\nexit 1\n");
    const child = f.run();
    assert.equal(child.status, 0, child.stderr);
    assert.match(child.stderr, /WARN.*2.1.251/);
    assert.equal(JSON.parse(readFileSync(f.settings)).env, undefined);
  });
  test("bounds version output and stalled probes without exposing output", () => {
    for (const script of ["printf '2.1.300 %5000s' x", "exec sleep 10"]) {
      const original = { skillOverrides: {}, env: { TOKEN: secret, CLAUDE_CODE_SUBAGENT_MODEL: "opus" } };
      const f = fixture({ CLAUDE_CODE_SUBAGENT_MODEL: "sonnet" }, original);
      writeFileSync(f.claude, `#!/bin/sh\n${script}\n`);
      const start = Date.now();
      const child = f.run();
      assert.equal(child.status, 0, child.stderr);
      assert.match(child.stderr, /WARN.*2.1.251/);
      assert.ok(Date.now() - start < 6500, "version probe exceeded its deadline");
      assert.equal((child.stdout + child.stderr).includes("2.1.300 "), false);
      assert.deepEqual(JSON.parse(readFileSync(f.settings)), original);
    }
  });
  test("shared fragment activates the tracked token-usage keys over local values", () => {
    const original = { skillOverrides: {}, autoCompactEnabled: false, env: { TOKEN: secret, CLAUDE_CODE_SUBAGENT_MODEL: "opus" }, modelSettings: { "claude-opus-5-5": { effortLevel: "high", maxEffortLevel: "high" } }, autoCompactWindow: 300000 };
    const f = fixture(undefined, original);
    writeFileSync(f.claude, "#!/bin/sh\nprintf '%s\\n' '2.1.329 (Claude Code)'\n");
    copyFileSync(fileURLToPath(new URL("../claude/settings.skill-overrides.json", import.meta.url)), f.tracked);
    const result = f.run();
    assert.equal(result.status, 0, result.stderr);
    const settings = JSON.parse(readFileSync(f.settings));
    assert.equal(settings.autoCompactEnabled, true);
    assert.deepEqual(settings.env, { TOKEN: secret, CLAUDE_CODE_SUBAGENT_MODEL: "sonnet" });
    assert.deepEqual(settings.modelSettings, { "claude-opus-5-5": { effortLevel: "medium", maxEffortLevel: "high" }, "claude-sonnet-5-5": { effortLevel: "medium" } });
    assert.equal(settings.autoCompactWindow, 400000);
    assert.equal(settings.bashOutputMaxChars, 15000);
    assert.equal(settings.skillListingMaxDescChars, 400);
    assert.doesNotMatch(result.stdout + result.stderr, new RegExp(secret));
  });
  test("fragments without env preserve existing local env", () => {
    const original = { skillOverrides: {}, env: { TOKEN: secret } };
    const f = fixture(undefined, original);
    writeFileSync(f.claude, "#!/bin/sh\nexit 1\n");
    const child = f.run();
    assert.equal(child.status, 0);
    assert.equal(child.stderr, "");
    assert.deepEqual(JSON.parse(readFileSync(f.settings)), original);
    assert.equal(existsSync(`${f.settings}.bak.first`), false);
  });
  function trackedFixture(tracked, local = { skillOverrides: {} }, version = "2.1.329") {
    const f = fixture(undefined, local);
    if (version === null) rmSync(f.claude);
    else writeFileSync(f.claude, `#!/bin/sh\nprintf '%s\\n' '${version} (Claude Code)'\n`);
    writeFileSync(f.tracked, JSON.stringify({ skillOverrides: {}, ...tracked }));
    return f;
  }
  const fullTracked = {
    env: { CLAUDE_CODE_SUBAGENT_MODEL: "sonnet", CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS: "100000" },
    modelSettings: { "claude-opus-5-5": { effortLevel: "medium" } },
    autoCompactWindow: 200000,
    bashOutputMaxChars: 15000,
    skillListingMaxDescChars: 400,
  };
  test("rejects out-of-bounds or mistyped tracked numbers before backup or write", () => {
    const bad = [
      { autoCompactWindow: 99999 }, { autoCompactWindow: 200000.5 }, { autoCompactWindow: "200000" }, { autoCompactWindow: null },
      { bashOutputMaxChars: 3999 }, { bashOutputMaxChars: 128001 }, { bashOutputMaxChars: 15000.5 }, { bashOutputMaxChars: "15000" },
      { skillListingMaxDescChars: 0 }, { skillListingMaxDescChars: -1 }, { skillListingMaxDescChars: 400.5 }, { skillListingMaxDescChars: "400" },
    ];
    for (const extra of bad) {
      const f = trackedFixture(extra, { skillOverrides: {}, env: { TOKEN: secret } });
      const bytes = readFileSync(f.settings, "utf8");
      const child = f.run();
      assert.equal(child.status, 1, JSON.stringify(extra));
      assert.match(child.stderr, /^claude-settings-sync: .*must be an integer/);
      assert.doesNotMatch(child.stdout + child.stderr, new RegExp(secret));
      assert.equal(readFileSync(f.settings, "utf8"), bytes);
      assert.equal(existsSync(`${f.settings}.bak.first`), false);
    }
    for (const extra of [{ autoCompactWindow: 100000 }, { bashOutputMaxChars: 4000 }, { bashOutputMaxChars: 128000 }, { skillListingMaxDescChars: 1 }]) {
      const f = trackedFixture(extra);
      assert.equal(f.run().status, 0, JSON.stringify(extra));
      const [key, value] = Object.entries(extra)[0];
      assert.equal(JSON.parse(readFileSync(f.settings))[key], value);
    }
    for (const raw of [
      '{"skillOverrides":{},"skillListingMaxDescChars":0.9999999999999999999999}',
      '{"skillOverrides":{},"bashOutputMaxChars":3999.9999999999999999999}',
      '{"skillOverrides":{},"autoCompactWindow":99999.999999999999999999}',
    ]) {
      const f = trackedFixture({}, { skillOverrides: {}, env: { TOKEN: secret } });
      writeFileSync(f.tracked, raw);
      const bytes = readFileSync(f.settings, "utf8");
      const child = f.run("rawbad");
      assert.equal(child.status, 1, raw);
      assert.match(child.stderr, /^claude-settings-sync: tracked fragment .*round-trip/);
      assert.doesNotMatch(child.stdout + child.stderr, new RegExp(secret));
      assert.equal(readFileSync(f.settings, "utf8"), bytes);
      assert.equal(existsSync(`${f.settings}.bak.rawbad`), false);
    }
  });
  test("rejects invalid tracked modelSettings before backup or write", () => {
    const bad = [
      null, [], "bad",
      { opus: { effortLevel: "medium" } }, { "Claude-opus-5-5": { effortLevel: "medium" } }, { "claude-opus-5.5": { effortLevel: "medium" } },
      { "claude-opus-5-5": null }, { "claude-opus-5-5": [] }, { "claude-opus-5-5": "medium" },
      { "claude-opus-5-5": {} }, { "claude-opus-5-5": { effortLevel: "max" } }, { "claude-opus-5-5": { effortLevel: 1 } },
      { "claude-opus-5-5": { effortLevel: "medium", maxEffortLevel: "high" } },
      { "claude-opus-5-5": { effortLevel: "medium", autoCompactWindow: 200000 } },
    ];
    for (const modelSettings of bad) {
      const f = trackedFixture({ modelSettings }, { skillOverrides: {}, env: { TOKEN: secret } });
      const bytes = readFileSync(f.settings, "utf8");
      const child = f.run();
      assert.equal(child.status, 1, JSON.stringify(modelSettings));
      assert.match(child.stderr, /^claude-settings-sync: modelSettings/);
      assert.doesNotMatch(child.stdout + child.stderr, new RegExp(secret));
      assert.equal(readFileSync(f.settings, "utf8"), bytes);
      assert.equal(existsSync(`${f.settings}.bak.first`), false);
    }
  });
  test("permissions.defaultMode merges while preserving local permissions keys and settles", () => {
    const original = { skillOverrides: {}, env: { TOKEN: secret }, permissions: { allow: ["Bash(ls:*)"], deny: ["mcp__x", "Bash(rm:*)"] } };
    const f = trackedFixture({ permissions: { defaultMode: "default" } }, original);
    const dry = f.run("dry", "1");
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /^WOULD_SYNC +Claude tracked settings.*0 skills, 1 settings keys/);
    assert.deepEqual(JSON.parse(readFileSync(f.settings)), original);
    assert.equal(existsSync(`${f.settings}.bak.dry`), false);
    const first = f.run();
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /SET +permissions\.defaultMode -> default\n/);
    assert.match(first.stdout, /0 skills, 1 settings keys/);
    assert.doesNotMatch(first.stdout + first.stderr, new RegExp(secret));
    assert.deepEqual(JSON.parse(readFileSync(f.settings)), { ...original, permissions: { ...original.permissions, defaultMode: "default" } });
    assert.deepEqual(JSON.parse(readFileSync(`${f.settings}.bak.first`)), original);
    const bytes = readFileSync(f.settings, "utf8");
    const second = f.run("second");
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /^OK +Claude tracked settings/);
    assert.equal(readFileSync(f.settings, "utf8"), bytes);
    assert.equal(existsSync(`${f.settings}.bak.second`), false);
    const checkOk = f.run("checkok", "0", "check");
    assert.equal(checkOk.status, 0, checkOk.stdout + checkOk.stderr);
    writeFileSync(f.tracked, JSON.stringify({ skillOverrides: {}, permissions: { defaultMode: "plan" } }));
    const drift = f.run("checkdrift", "0", "check");
    assert.equal(drift.status, 1);
    assert.match(drift.stdout, /^DRIFT/);
    assert.equal(readFileSync(f.settings, "utf8"), bytes);
    assert.equal(existsSync(`${f.settings}.bak.checkdrift`), false);
  });
  test("preserves local permissions.deny verbatim across real writes of other tracked keys", () => {
    const original = { skillOverrides: {}, promptSuggestionEnabled: true, env: { TOKEN: secret }, permissions: { allow: ["Bash(ls:*)"], deny: ["mcp__x", "Bash(rm:*)"] } };
    const f = trackedFixture({ promptSuggestionEnabled: false }, original);
    const first = f.run();
    assert.equal(first.status, 0, first.stderr);
    assert.doesNotMatch(first.stdout + first.stderr, new RegExp(secret));
    assert.deepEqual(JSON.parse(readFileSync(f.settings)), { ...original, promptSuggestionEnabled: false });
    assert.deepEqual(JSON.parse(readFileSync(`${f.settings}.bak.first`)), original);
  });
  test("refuses tracked permissions.deny before backup or write", () => {
    for (const deny of [["SendFeedback"], ["Artifact"], ["Bash"], [], null, "Artifact"]) {
      const f = trackedFixture({ permissions: { deny } }, { skillOverrides: {}, env: { TOKEN: secret } });
      const bytes = readFileSync(f.settings, "utf8");
      const child = f.run();
      assert.equal(child.status, 1, JSON.stringify(deny));
      assert.match(child.stderr, /^claude-settings-sync: permissions\[deny\] is not allowed/);
      assert.doesNotMatch(child.stdout + child.stderr, new RegExp(secret));
      assert.equal(readFileSync(f.settings, "utf8"), bytes);
      assert.equal(existsSync(`${f.settings}.bak.first`), false);
    }
  });
  test("refuses malformed local permissions before backup or write", () => {
    for (const permissions of ["deny", ["Artifact"], null]) {
      const f = trackedFixture({ permissions: { defaultMode: "default" } }, { skillOverrides: {}, env: { TOKEN: secret }, permissions });
      const bytes = readFileSync(f.settings, "utf8");
      const child = f.run();
      assert.equal(child.status, 1, JSON.stringify(permissions));
      assert.match(child.stderr, /^claude-settings-sync: local settings permissions/);
      assert.doesNotMatch(child.stdout + child.stderr, new RegExp(secret));
      assert.equal(readFileSync(f.settings, "utf8"), bytes);
      assert.equal(existsSync(`${f.settings}.bak.first`), false);
    }
  });
  test("permissions.defaultMode merges with no claude on PATH while the gated keys skip", () => {
    const f = trackedFixture({ ...fullTracked, permissions: { defaultMode: "default" } }, { skillOverrides: {} }, null);
    const child = f.run();
    assert.equal(child.status, 0, child.stderr);
    assert.match(child.stderr, /WARN +env\.CLAUDE_CODE_SUBAGENT_MODEL skipped/);
    const settings = JSON.parse(readFileSync(f.settings));
    assert.deepEqual(settings.permissions, { defaultMode: "default" });
    assert.equal(settings.env, undefined);
  });
  test("per-key gates skip only the keys above the probed version", () => {
    const mixed = trackedFixture(fullTracked, { skillOverrides: {} }, "2.1.270");
    const mixedRun = mixed.run();
    assert.equal(mixedRun.status, 0, mixedRun.stderr);
    assert.match(mixedRun.stderr, /WARN +env\.CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS skipped: requires Claude Code >=2\.1\.299/);
    assert.match(mixedRun.stderr, /WARN +autoCompactWindow skipped: requires Claude Code >=2\.1\.288/);
    const mixedSettings = JSON.parse(readFileSync(mixed.settings));
    assert.equal(mixedSettings.env.CLAUDE_CODE_SUBAGENT_MODEL, "sonnet");
    assert.equal(mixedSettings.env.CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS, undefined);
    assert.equal(mixedSettings.modelSettings["claude-opus-5-5"].effortLevel, "medium");
    assert.equal(mixedSettings.autoCompactWindow, undefined);
    assert.equal(mixedSettings.bashOutputMaxChars, 15000);
    assert.equal(mixedSettings.skillListingMaxDescChars, 400);
    const boundaries = [
      ["2.1.250", (s) => s.env === undefined && s.modelSettings === undefined && s.skillListingMaxDescChars === 400],
      ["2.1.251", (s) => s.env.CLAUDE_CODE_SUBAGENT_MODEL === "sonnet" && s.modelSettings !== undefined && s.bashOutputMaxChars === undefined],
      ["2.1.260", (s) => s.bashOutputMaxChars === undefined],
      ["2.1.261", (s) => s.bashOutputMaxChars === 15000 && s.autoCompactWindow === undefined],
      ["2.1.287", (s) => s.autoCompactWindow === undefined],
      ["2.1.288", (s) => s.autoCompactWindow === 200000 && s.env.CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS === undefined],
      ["2.1.298", (s) => s.env.CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS === undefined],
      ["2.1.299", (s) => s.env.CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS === "100000"],
    ];
    for (const [version, holds] of boundaries) {
      const f = trackedFixture(fullTracked, { skillOverrides: {} }, version);
      const child = f.run();
      assert.equal(child.status, 0, `${version}: ${child.stderr}`);
      assert.ok(holds(JSON.parse(readFileSync(f.settings))), version);
    }
    for (const version of [null, "bogus"]) {
      const f = trackedFixture(fullTracked, { skillOverrides: {} }, version);
      const child = f.run();
      assert.equal(child.status, 0, child.stderr);
      for (const minimum of ["2.1.251", "2.1.261", "2.1.288", "2.1.299"]) assert.match(child.stderr, new RegExp(`WARN.*>=${minimum.replaceAll(".", "\\.")}`));
      const settings = JSON.parse(readFileSync(f.settings));
      assert.equal(settings.env, undefined);
      assert.equal(settings.modelSettings, undefined);
      assert.equal(settings.autoCompactWindow, undefined);
      assert.equal(settings.bashOutputMaxChars, undefined);
      assert.equal(settings.skillListingMaxDescChars, 400);
    }
  });
  test("modelSettings merge keeps other fields and models, warns on a local window override", () => {
    const original = {
      skillOverrides: {},
      modelSettings: {
        "claude-opus-5-5": { effortLevel: "high", maxEffortLevel: "high", autoCompactWindow: 777777 },
        "claude-haiku-5-5": { effortLevel: "low" },
        "odd-entry": "kept-as-is",
      },
    };
    const f = trackedFixture({ modelSettings: { "claude-opus-5-5": { effortLevel: "medium" } }, autoCompactWindow: 200000 }, original);
    const child = f.run();
    assert.equal(child.status, 0, child.stderr);
    assert.match(child.stderr, /WARN +local modelSettings\.claude-opus-5-5\.autoCompactWindow overrides the tracked autoCompactWindow/);
    assert.doesNotMatch(child.stdout + child.stderr, /777777/);
    assert.deepEqual(JSON.parse(readFileSync(f.settings)).modelSettings, {
      "claude-opus-5-5": { effortLevel: "medium", maxEffortLevel: "high", autoCompactWindow: 777777 },
      "claude-haiku-5-5": { effortLevel: "low" },
      "odd-entry": "kept-as-is",
    });
    const same = trackedFixture({ autoCompactWindow: 200000 }, { skillOverrides: {}, modelSettings: { "claude-opus-5-5": { autoCompactWindow: 200000 } } });
    const sameRun = same.run();
    assert.equal(sameRun.status, 0, sameRun.stderr);
    assert.doesNotMatch(sameRun.stderr, /overrides the tracked/);
    const gated = trackedFixture(
      { autoCompactWindow: 200000 },
      { skillOverrides: {}, modelSettings: { "claude-opus-5-5": { autoCompactWindow: 777777 } } },
      "2.1.287",
    );
    const gatedRun = gated.run();
    assert.equal(gatedRun.status, 0, gatedRun.stderr);
    assert.match(gatedRun.stderr, /WARN +autoCompactWindow skipped: requires Claude Code >=2\.1\.288/);
    assert.doesNotMatch(gatedRun.stderr, /overrides the tracked/);
  });
  test("refuses malformed local modelSettings without printing local values", () => {
    const badLocals = [
      { skillOverrides: {}, modelSettings: null },
      { skillOverrides: {}, modelSettings: [] },
      { skillOverrides: {}, modelSettings: secret },
      { skillOverrides: {}, modelSettings: { "claude-opus-5-5": null } },
      { skillOverrides: {}, modelSettings: { "claude-opus-5-5": [secret] } },
      { skillOverrides: {}, modelSettings: { "claude-opus-5-5": secret } },
    ];
    for (const local of badLocals) {
      const f = trackedFixture({ modelSettings: { "claude-opus-5-5": { effortLevel: "medium" } } }, local);
      const bytes = readFileSync(f.settings, "utf8");
      const child = f.run();
      assert.equal(child.status, 1, JSON.stringify(local));
      assert.match(child.stderr, /^claude-settings-sync: local settings modelSettings/);
      assert.doesNotMatch(child.stdout + child.stderr, new RegExp(secret));
      assert.equal(readFileSync(f.settings, "utf8"), bytes);
      assert.equal(existsSync(`${f.settings}.bak.first`), false);
    }
  });
  test("check mode reports drift without writing and passes once synced", () => {
    const mutations = [
      (s) => { s.modelSettings["claude-opus-5-5"].effortLevel = "high"; },
      (s) => { s.autoCompactWindow = 300000; },
      (s) => { s.bashOutputMaxChars = 20000; },
      (s) => { s.skillListingMaxDescChars = 401; },
      (s) => { s.env.CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS = "200000"; },
      (s) => { delete s.modelSettings["claude-opus-5-5"]; },
    ];
    for (const mutate of mutations) {
      const f = trackedFixture(fullTracked, { skillOverrides: {} });
      assert.equal(f.run().status, 0);
      assert.equal(f.run("checkstamp", "1", "check").status, 0);
      const synced = JSON.parse(readFileSync(f.settings, "utf8"));
      mutate(synced);
      writeFileSync(f.settings, JSON.stringify(synced));
      const bytes = readFileSync(f.settings, "utf8");
      const drift = f.run("checkstamp", "1", "check");
      assert.equal(drift.status, 1, drift.stdout);
      assert.match(drift.stdout, /^DRIFT +Claude tracked settings differ.*--apply/);
      assert.equal(readFileSync(f.settings, "utf8"), bytes);
      assert.equal(existsSync(`${f.settings}.bak.checkstamp`), false);
      assert.equal(f.run("resync").status, 0);
      assert.equal(f.run("checkstamp", "1", "check").status, 0);
    }
    const missing = trackedFixture(fullTracked);
    rmSync(missing.settings);
    const missingRun = missing.run("checkstamp", "1", "check");
    assert.equal(missingRun.status, 1);
    assert.match(missingRun.stdout, /^DRIFT /);
    assert.equal(existsSync(missing.settings), false);
  });
  test("a gated-out modelSettings does not block ungated keys over malformed local modelSettings", () => {
    const f = trackedFixture(
      { modelSettings: { "claude-opus-5-5": { effortLevel: "medium" } }, skillListingMaxDescChars: 400 },
      { skillOverrides: {}, modelSettings: null },
      "2.1.250",
    );
    const child = f.run();
    assert.equal(child.status, 0, child.stderr);
    assert.match(child.stderr, /WARN +modelSettings skipped: requires Claude Code >=2\.1\.251/);
    const settings = JSON.parse(readFileSync(f.settings));
    assert.equal(settings.skillListingMaxDescChars, 400);
    assert.equal(settings.modelSettings, null);
  });
  test("refuses tracked numbers past the safe integer range before backup or write", () => {
    const f = trackedFixture({});
    writeFileSync(f.tracked, '{"skillOverrides":{},"autoCompactWindow":9007199254740993}');
    const bytes = readFileSync(f.settings, "utf8");
    const child = f.run();
    assert.equal(child.status, 1);
    assert.match(child.stderr, /^claude-settings-sync: tracked fragment .*round-trip/);
    assert.equal(readFileSync(f.settings, "utf8"), bytes);
    assert.equal(existsSync(`${f.settings}.bak.first`), false);
  });
  test("refuses to rewrite local numbers that cannot round-trip, before backup or write", () => {
    for (const raw of [
      '{"skillOverrides":{},"modelSettings":{"claude-haiku-5-5":{"autoCompactWindow":1e400}}}',
      '{"skillOverrides":{},"other":9007199254740993}',
      '{"skillOverrides":{},"other":[{"nested":1e-400}]}',
      '{"skillOverrides":{},"other":1.0000000000000001}',
      '{"skillOverrides":{},"other":-9007199254740993}',
    ]) {
      const f = trackedFixture({ skillListingMaxDescChars: 400 });
      writeFileSync(f.settings, raw);
      const child = f.run();
      assert.equal(child.status, 1, raw);
      assert.match(child.stderr, /^claude-settings-sync: .*round-trip/);
      assert.doesNotMatch(child.stdout + child.stderr, /9007199254740993|1e400/);
      assert.equal(readFileSync(f.settings, "utf8"), raw);
      assert.equal(existsSync(`${f.settings}.bak.first`), false);
    }
    const control = trackedFixture({ skillListingMaxDescChars: 400 }, { skillOverrides: {}, ratio: 1.5, big: 9007199254740991 });
    assert.equal(control.run().status, 0);
    const written = JSON.parse(readFileSync(control.settings));
    assert.equal(written.ratio, 1.5);
    assert.equal(written.big, 9007199254740991);
    const exact = trackedFixture({ skillListingMaxDescChars: 400 });
    writeFileSync(exact.settings, '{"skillOverrides":{},"a":1e21,"b":0.1,"c":"1e400 is just text","d":-0,"e":2.500}');
    const exactRun = exact.run();
    assert.equal(exactRun.status, 0, exactRun.stderr);
    const exactWritten = JSON.parse(readFileSync(exact.settings));
    assert.equal(exactWritten.a, 1e21);
    assert.equal(exactWritten.b, 0.1);
    assert.equal(exactWritten.c, "1e400 is just text");
    assert.equal(exactWritten.e, 2.5);
  });
});

describe("pi-agent-settings-sync", () => {
  const repoDir = fileURLToPath(new URL("..", import.meta.url));
  const syncScript = join(repoDir, "scripts/lib/pi-agent-settings-sync.mjs");
  const trackedDefault = join(repoDir, "pi/agent/settings.json");

  function runSync(localPath, trackedPath = trackedDefault, dryRun = "0", stamp = "smoke", mode = undefined) {
    const args = [syncScript, localPath, trackedPath, dryRun, stamp];
    if (mode !== undefined) args.push(mode);
    return spawnSync(process.execPath, args, { encoding: "utf8" });
  }

  function writeJson(name, value) {
    const file = join(tmp, name);
    writeFileSync(file, typeof value === "string" ? value : `${JSON.stringify(value, null, 2)}\n`);
    return file;
  }

  test("converges only the managed Qwen4 compaction reserve", () => {
    const model = "basalt-local/qwen4-35b-a3b-abliterated";
    const { reserveTokens } = JSON.parse(readFileSync(trackedDefault)).compaction.modelOverrides[model];
    const compaction = {
      enabled: false,
      reserveTokens: 14000,
      modelOverrides: {
        [model]: { reserveTokens: 12000, keepRecentTokens: 8000 },
        "zai/glm-5.4": { reserveTokens: 60000 },
      },
    };
    const local = writeJson("compaction.json", { ...JSON.parse(readFileSync(trackedDefault)), compaction });
    const check = runSync(local, trackedDefault, "0", "smoke", "check");
    assert.equal(check.status, 1);
    assert.match(check.stdout, /compaction.*reserveTokens/);
    const dryRun = runSync(local, trackedDefault, "1");
    assert.equal(dryRun.status, 0, dryRun.stderr);
    assert.match(dryRun.stdout, /compaction.*reserveTokens/);
    assert.deepEqual(JSON.parse(readFileSync(local)).compaction, compaction);
    const apply = runSync(local);
    assert.equal(apply.status, 0, apply.stderr);
    compaction.modelOverrides[model].reserveTokens = reserveTokens;
    assert.deepEqual(JSON.parse(readFileSync(local)).compaction, compaction);
    assert.equal(runSync(local, trackedDefault, "0", "smoke", "check").status, 0);
    const empty = join(tmp, "compaction-bootstrap.json");
    assert.equal(runSync(empty, trackedDefault, "0", "smoke", "managed").status, 0);
    assert.equal(JSON.parse(readFileSync(empty)).compaction.modelOverrides[model].reserveTokens, reserveTokens);
  });

  test("refuses malformed managed compaction settings before writing", () => {
    const model = "basalt-local/qwen4-35b-a3b-abliterated";
    const local = writeJson("bad-compaction.json", { compaction: { modelOverrides: { [model]: [] } } });
    const before = readFileSync(local, "utf8");
    const result = runSync(local);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /compaction.*must be an object/);
    assert.equal(readFileSync(local, "utf8"), before);
    assert.equal(readdirSync(tmp).some((name) => name.startsWith("bad-compaction.json.bak.")), false);
  });

  test("merges tracked +codemode defaultTools while preserving local overrides, opt-outs and empty allowlists", () => {
    const unset = writeJson("unset.json", { packages: [] });
    const first = runSync(unset);
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /^SYNC /m);
    assert.deepEqual(JSON.parse(readFileSync(unset, "utf8")).defaultTools, ["+codemode"]);
    const second = runSync(unset);
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /^OK /);
    assert.equal(readdirSync(tmp).filter((n) => n.startsWith("unset.json.bak.")).length, 1);

    const delta = writeJson("delta.json", { packages: [], defaultTools: ["+grep", "-bash"] });
    assert.equal(runSync(delta).status, 0);
    assert.deepEqual(JSON.parse(readFileSync(delta, "utf8")).defaultTools, ["+grep", "-bash", "+codemode"]);

    const allowlist = writeJson("allowlist.json", { packages: [], defaultTools: ["read", "bash"] });
    assert.equal(runSync(allowlist).status, 0);
    assert.deepEqual(JSON.parse(readFileSync(allowlist, "utf8")).defaultTools, ["read", "bash", "+codemode"]);

    const hasPlain = writeJson("has-plain.json", { packages: [], defaultTools: ["read", "codemode"] });
    assert.equal(runSync(hasPlain).status, 0);
    assert.deepEqual(JSON.parse(readFileSync(hasPlain, "utf8")).defaultTools, ["read", "codemode"]);

    const optOut = writeJson("opt-out.json", { packages: [], defaultTools: ["-codemode"] });
    assert.equal(runSync(optOut).status, 0);
    assert.deepEqual(JSON.parse(readFileSync(optOut, "utf8")).defaultTools, ["-codemode"]);

    const mixedOptOut = writeJson("mixed-opt-out.json", { packages: [], defaultTools: ["read", "bash", "-codemode"] });
    assert.equal(runSync(mixedOptOut).status, 0);
    assert.deepEqual(JSON.parse(readFileSync(mixedOptOut, "utf8")).defaultTools, ["read", "bash", "-codemode"]);

    const empty = writeJson("empty.json", { packages: [], defaultTools: [] });
    assert.equal(runSync(empty).status, 0);
    assert.deepEqual(JSON.parse(readFileSync(empty, "utf8")).defaultTools, []);
  });

  test("retires pi-mcp-adapter and strips -builtin:mcp only during adapter migration", () => {
    const adapter = writeJson("adapter.json", {
      packages: [
        { source: "npm:pi-mcp-adapter@5.2.0", skills: ["mcp-scripting"] },
        "npm:pi-mcp-adapter",
        "npm:local-only-pkg",
      ],
      extensions: ["-builtin:mcp"],
    });
    assert.equal(runSync(adapter).status, 0);
    const synced = JSON.parse(readFileSync(adapter, "utf8"));
    const sources = synced.packages.map((entry) => (typeof entry === "string" ? entry : entry.source));
    assert.equal(sources.some((s) => s.includes("pi-mcp-adapter")), false);
    assert.equal(sources.includes("npm:local-only-pkg"), true);
    assert.equal(Object.hasOwn(synced, "extensions"), false);

    const mixedExt = writeJson("mixed-ext.json", {
      packages: ["npm:pi-mcp-adapter@5.2.0"],
      extensions: ["./custom.ts", "-builtin:mcp", "+builtin:mcp", "-builtin:llama.cpp"],
    });
    assert.equal(runSync(mixedExt).status, 0);
    assert.deepEqual(JSON.parse(readFileSync(mixedExt, "utf8")).extensions, [
      "./custom.ts",
      "+builtin:mcp",
      "-builtin:llama.cpp",
    ]);

    const deliberateOptOut = writeJson("deliberate-mcp-opt-out.json", {
      packages: [],
      extensions: ["-builtin:mcp"],
    });
    assert.equal(runSync(deliberateOptOut).status, 0);
    assert.deepEqual(JSON.parse(readFileSync(deliberateOptOut, "utf8")).extensions, ["-builtin:mcp"]);
    assert.equal(runSync(deliberateOptOut, trackedDefault, "1", "smoke", "check").status, 0);

    const keepPlus = writeJson("keep-plus.json", { packages: [], extensions: ["+builtin:mcp"] });
    assert.equal(runSync(keepPlus).status, 0);
    assert.deepEqual(JSON.parse(readFileSync(keepPlus, "utf8")).extensions, ["+builtin:mcp"]);

    const keepEmpty = writeJson("keep-empty.json", { packages: [], extensions: [] });
    assert.equal(runSync(keepEmpty).status, 0);
    assert.deepEqual(JSON.parse(readFileSync(keepEmpty, "utf8")).extensions, []);
  });

  test("fails closed without writing on malformed local or tracked inputs", () => {
    const trackedBase = JSON.parse(readFileSync(trackedDefault, "utf8"));
    const badLocals = [
      "[]",
      JSON.stringify({ packages: "npm:mitsupi@1.6.0" }),
      JSON.stringify({ packages: [{ source: 42 }] }),
      JSON.stringify({ packages: [""] }),
      JSON.stringify({ packages: [{}] }),
      JSON.stringify({ packages: [null] }),
      JSON.stringify({ enabledModels: "zai/glm-5.4" }),
      JSON.stringify({ enabledModels: [""] }),
      JSON.stringify({ skills: "!deslop" }),
      JSON.stringify({ defaultTools: "codemode" }),
      JSON.stringify({ defaultTools: [1] }),
      JSON.stringify({ defaultTools: [""] }),
      JSON.stringify({ defaultTools: ["  "] }),
      JSON.stringify({ extensions: "-builtin:mcp" }),
      JSON.stringify({ extensions: [null] }),
      JSON.stringify({ codemode: null }),
      JSON.stringify({ codemode: [] }),
      JSON.stringify({ codemode: "only" }),
      JSON.stringify({ codemode: { mode: 1 } }),
      JSON.stringify({ codemode: { mode: null } }),
      JSON.stringify({ defaultThinkingLevel: 1 }),
      JSON.stringify({ defaultThinkingLevel: null }),
      JSON.stringify({ defaultThinkingLevel: [] }),
    ];
    for (const [index, raw] of badLocals.entries()) {
      const file = writeJson(`bad-local-${index}.json`, raw);
      const child = runSync(file);
      assert.equal(child.status, 1, raw);
      assert.match(child.stderr, /^pi-agent-settings-sync: /);
      assert.equal(readFileSync(file, "utf8"), raw);
      assert.equal(readdirSync(tmp).filter((n) => n.startsWith(`bad-local-${index}.json.bak.`)).length, 0);
    }

    const badTrackedPayloads = [
      "[]",
      JSON.stringify({ ...trackedBase, packages: "npm:mitsupi@1.6.0" }),
      JSON.stringify({ ...trackedBase, packages: [{ source: 42 }] }),
      JSON.stringify({ ...trackedBase, packages: ["npm:pi-mcp-adapter@5.2.0"] }),
      JSON.stringify({ ...trackedBase, packages: [{ source: "npm:pi-mcp-adapter@5.2.0" }] }),
      JSON.stringify({ ...trackedBase, enabledModels: ["openai-codex/gpt-5.6-sol"] }),
      JSON.stringify({ ...trackedBase, defaultProvider: "openai-codex", defaultModel: "gpt-5.6-sol" }),
      JSON.stringify({ ...trackedBase, packages: [""] }),
      JSON.stringify({ ...trackedBase, packages: [{}] }),
      JSON.stringify({ ...trackedBase, packages: [null] }),
      JSON.stringify({ ...trackedBase, enabledModels: "zai/glm-5.4" }),
      JSON.stringify({ ...trackedBase, enabledModels: [1] }),
      JSON.stringify({ ...trackedBase, skills: "!deslop" }),
      JSON.stringify({ ...trackedBase, defaultTools: "codemode" }),
      JSON.stringify({ ...trackedBase, defaultTools: ["codemode"] }),
      JSON.stringify({ ...trackedBase, defaultTools: ["-codemode"] }),
      JSON.stringify({ ...trackedBase, defaultTools: [1] }),
      JSON.stringify({ ...trackedBase, extensions: "-builtin:mcp" }),
      JSON.stringify({ ...trackedBase, extensions: [42] }),
      JSON.stringify({ ...trackedBase, codemode: null }),
      JSON.stringify({ ...trackedBase, codemode: [] }),
      JSON.stringify({ ...trackedBase, codemode: "only" }),
      JSON.stringify({ ...trackedBase, codemode: {} }),
      JSON.stringify({ ...trackedBase, codemode: { mode: "off" } }),
      JSON.stringify({ ...trackedBase, codemode: { mode: 1 } }),
      JSON.stringify({ ...trackedBase, defaultThinkingLevel: "turbo" }),
      JSON.stringify({ ...trackedBase, defaultThinkingLevel: 1 }),
      JSON.stringify({ ...trackedBase, defaultThinkingLevel: null }),
    ];
    for (const [index, raw] of badTrackedPayloads.entries()) {
      const local = writeJson(`good-local-${index}.json`, { packages: [] });
      const before = readFileSync(local, "utf8");
      const tracked = writeJson(`bad-tracked-${index}.json`, raw);
      const child = runSync(local, tracked);
      assert.equal(child.status, 1, raw);
      assert.match(child.stderr, /^pi-agent-settings-sync: /);
      assert.equal(readFileSync(local, "utf8"), before);
      assert.equal(readdirSync(tmp).filter((n) => n.startsWith(`good-local-${index}.json.bak.`)).length, 0);
    }

    const freshBad = join(tmp, "fresh-bad-pkg/settings.json");
    const badPkgTracked = writeJson("bad-pkg-tracked.json", { ...trackedBase, packages: [{ source: 42 }] });
    const freshBadRun = runSync(freshBad, badPkgTracked, "0", "smoke", "managed");
    assert.equal(freshBadRun.status, 1);
    assert.match(freshBadRun.stderr, /tracked settings packages/);
    assert.equal(existsSync(freshBad), false);

    const local = writeJson("bad-mode.json", { packages: [] });
    const badMode = runSync(local, trackedDefault, "1", "smoke", "invalid-mode");
    assert.equal(badMode.status, 2);
    assert.match(badMode.stderr, /^usage: pi-agent-settings-sync\.mjs/);
  });

  test("check mode reports drift, missing files, or symlinks without writing or mutating symlinks", () => {
    const missing = join(tmp, "missing.json");
    const missingCheck = runSync(missing, trackedDefault, "1", "smoke", "check");
    assert.equal(missingCheck.status, 1);
    assert.match(missingCheck.stdout, /^DRIFT .*missing.*--apply/);
    assert.equal(existsSync(missing), false);

    const driftedFile = writeJson("drifted.json", {
      packages: ["npm:pi-mcp-adapter@5.2.0"],
      extensions: ["-builtin:mcp"],
    });
    const driftedBefore = readFileSync(driftedFile, "utf8");
    const driftedFileCheck = runSync(driftedFile, trackedDefault, "1", "smoke", "check");
    assert.equal(driftedFileCheck.status, 1);
    assert.match(driftedFileCheck.stdout, /^DRIFT .*remove extension -builtin:mcp.*--apply/);
    assert.equal(readFileSync(driftedFile, "utf8"), driftedBefore);

    const target = writeJson("target.json", { packages: [], extensions: ["-builtin:mcp"] });
    const before = readFileSync(target, "utf8");
    const link = join(tmp, "linked.json");
    symlinkSync(target, link);
    const driftedLinkCheck = runSync(link, trackedDefault, "1", "smoke", "check");
    assert.equal(driftedLinkCheck.status, 1);
    assert.match(driftedLinkCheck.stdout, /^DRIFT .*is a symlink.*--apply/);
    assert.equal(lstatSync(link).isSymbolicLink(), true);
    assert.equal(readFileSync(target, "utf8"), before);
    assert.equal(readdirSync(tmp).filter((n) => n.includes(".bak.")).length, 0);

    const converged = writeJson("converged-target.json", { packages: [] });
    assert.equal(runSync(converged).status, 0);
    const convergedBefore = readFileSync(converged, "utf8");
    const convergedFileCheck = runSync(converged, trackedDefault, "1", "smoke", "check");
    assert.equal(convergedFileCheck.status, 0, convergedFileCheck.stderr);
    assert.equal(convergedFileCheck.stdout, "");
    const convergedLink = join(tmp, "converged-link.json");
    symlinkSync(converged, convergedLink);
    const linkCheck = runSync(convergedLink, trackedDefault, "1", "smoke", "check");
    assert.equal(linkCheck.status, 1);
    assert.match(linkCheck.stdout, /^DRIFT .*is a symlink.*--apply/);
    assert.equal(lstatSync(convergedLink).isSymbolicLink(), true);
    assert.equal(readFileSync(converged, "utf8"), convergedBefore);

    const dangling = join(tmp, "dangling-link.json");
    symlinkSync(join(tmp, "absent.json"), dangling);
    const danglingCheck = runSync(dangling, trackedDefault, "1", "smoke", "check");
    assert.equal(danglingCheck.status, 1);
    assert.match(danglingCheck.stdout, /^DRIFT .*is a symlink.*--apply/);
    assert.equal(lstatSync(dangling).isSymbolicLink(), true);
    assert.equal(existsSync(join(tmp, "absent.json")), false);

    const fifo = join(tmp, "settings.fifo");
    const mkfifo = spawnSync("mkfifo", [fifo], { encoding: "utf8" });
    if (mkfifo.status === 0) {
      for (const mode of ["check", "deploy"]) {
        const res = spawnSync(process.execPath, [syncScript, fifo, trackedDefault, "1", "smoke", mode], {
          encoding: "utf8",
          timeout: 5000,
        });
        assert.equal(res.signal, null, `FIFO hung in ${mode} mode`);
        assert.equal(res.status, 1, `FIFO should fail closed in ${mode} mode`);
        assert.match(res.stderr, /not a regular file/);
      }
    }
  });

  test("managed bootstrap reconciles tracked settings on fresh homes and dangling symlinks so check passes", () => {
    const trackedWithMissingDefault = writeJson("tracked-missing-default.json", {
      defaultProvider: "zai",
      defaultModel: "glm-5.4",
      enabledModels: ["zai/glm-5.3-flash"],
      packages: [],
      skills: ["!deslop"],
      defaultTools: ["+codemode"],
    });

    const fresh = join(tmp, "fresh-home/settings.json");
    const freshDry = runSync(fresh, trackedWithMissingDefault, "1", "smoke", "managed");
    assert.equal(freshDry.status, 0, freshDry.stderr);
    assert.match(freshDry.stdout, /WOULD_COPY\s+Pi agent settings bootstrap/);
    assert.match(freshDry.stdout, /WOULD_SYNC\s+Pi agent settings resources \(keep zai\/glm-5\.4\)/);
    assert.equal(existsSync(fresh), false);

    const freshApply = runSync(fresh, trackedWithMissingDefault, "0", "smoke", "managed");
    assert.equal(freshApply.status, 0, freshApply.stderr);
    assert.match(freshApply.stdout, /COPY\s+Pi agent settings bootstrap/);
    assert.match(freshApply.stdout, /SYNC\s+Pi agent settings resources \(keep zai\/glm-5\.4\)/);
    assert.deepEqual(JSON.parse(readFileSync(fresh, "utf8")).enabledModels, ["zai/glm-5.3-flash", "zai/glm-5.4"]);
    const freshCheck = runSync(fresh, trackedWithMissingDefault, "1", "smoke", "check");
    assert.equal(freshCheck.status, 0, freshCheck.stdout + freshCheck.stderr);

    const dangling = join(tmp, "dangling-reconcile.json");
    symlinkSync(join(tmp, "does-not-exist.json"), dangling);
    const danglingDry = runSync(dangling, trackedWithMissingDefault, "1", "smoke", "managed");
    assert.equal(danglingDry.status, 0, danglingDry.stderr);
    assert.match(danglingDry.stdout, /WOULD_MIGRATE\s+Pi agent settings symlink to local file/);
    assert.match(danglingDry.stdout, /WOULD_SYNC\s+Pi agent settings resources \(keep zai\/glm-5\.4\)/);
    assert.equal(lstatSync(dangling).isSymbolicLink(), true);

    const danglingApply = runSync(dangling, trackedWithMissingDefault, "0", "smoke", "managed");
    assert.equal(danglingApply.status, 0, danglingApply.stderr);
    assert.match(danglingApply.stdout, /COPY\s+Pi agent settings bootstrap after dangling symlink/);
    assert.match(danglingApply.stdout, /SYNC\s+Pi agent settings resources \(keep zai\/glm-5\.4\)/);
    assert.equal(lstatSync(dangling).isFile(), true);
    assert.equal(lstatSync(dangling).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(readFileSync(dangling, "utf8")).enabledModels, ["zai/glm-5.3-flash", "zai/glm-5.4"]);
    const danglingCheck = runSync(dangling, trackedWithMissingDefault, "1", "smoke", "check");
    assert.equal(danglingCheck.status, 0, danglingCheck.stdout + danglingCheck.stderr);
  });

  test("converges codemode.mode and defaultThinkingLevel across deploy, check, dry-run, and managed modes", () => {
    const fresh = join(tmp, "codemode-fresh/settings.json");
    const freshApply = runSync(fresh, trackedDefault, "0", "smoke", "managed");
    assert.equal(freshApply.status, 0, freshApply.stderr);
    const freshParsed = JSON.parse(readFileSync(fresh, "utf8"));
    assert.deepEqual(freshParsed.codemode, { mode: "on" });
    assert.equal(freshParsed.defaultThinkingLevel, "low");
    assert.equal(runSync(fresh, trackedDefault, "1", "smoke", "check").status, 0);

    const existing = writeJson("codemode-existing.json", {
      packages: [],
      defaultProvider: "custom",
      defaultModel: "personal-1",
      defaultThinkingLevel: "xhigh",
      codemode: { mode: "only", inlineBudget: 4096 },
    });
    const beforeExisting = readFileSync(existing, "utf8");
    const dry = runSync(existing, trackedDefault, "1", "dry");
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /WOULD_SYNC.*set codemode\.mode=on.*set defaultThinkingLevel=low/);
    assert.equal(readFileSync(existing, "utf8"), beforeExisting);
    assert.equal(readdirSync(tmp).filter((n) => n.startsWith("codemode-existing.json.bak.")).length, 0);

    const drift = runSync(existing, trackedDefault, "1", "chk", "check");
    assert.equal(drift.status, 1);
    assert.match(drift.stdout, /^DRIFT.*set codemode\.mode=on.*set defaultThinkingLevel=low/);
    assert.equal(readFileSync(existing, "utf8"), beforeExisting);
    assert.equal(readdirSync(tmp).filter((n) => n.startsWith("codemode-existing.json.bak.")).length, 0);

    const applied = runSync(existing, trackedDefault, "0", "apply1");
    assert.equal(applied.status, 0, applied.stderr);
    const parsedExisting = JSON.parse(readFileSync(existing, "utf8"));
    assert.deepEqual(parsedExisting.codemode, { mode: "on", inlineBudget: 4096 });
    assert.equal(parsedExisting.defaultThinkingLevel, "low");
    assert.equal(parsedExisting.defaultProvider, "custom");
    assert.equal(parsedExisting.defaultModel, "personal-1");
    assert.equal(readdirSync(tmp).filter((n) => n.startsWith("codemode-existing.json.bak.")).length, 1);

    const second = runSync(existing, trackedDefault, "0", "apply2");
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /^OK /);
    assert.equal(readdirSync(tmp).filter((n) => n.startsWith("codemode-existing.json.bak.")).length, 1);
    assert.equal(runSync(existing, trackedDefault, "1", "chk2", "check").status, 0);

    const unknownStrings = writeJson("codemode-unknown-str.json", {
      packages: [],
      defaultThinkingLevel: "legacy-level",
      codemode: { mode: "legacy-mode", inlineBudget: 2048 },
    });
    assert.equal(runSync(unknownStrings).status, 0);
    const parsedUnknown = JSON.parse(readFileSync(unknownStrings, "utf8"));
    assert.deepEqual(parsedUnknown.codemode, { mode: "on", inlineBudget: 2048 });
    assert.equal(parsedUnknown.defaultThinkingLevel, "low");

    const optOut = writeJson("codemode-optout.json", { packages: [], defaultTools: ["-codemode"], codemode: { mode: "on" } });
    assert.equal(runSync(optOut).status, 0);
    const parsedOptOut = JSON.parse(readFileSync(optOut, "utf8"));
    assert.deepEqual(parsedOptOut.defaultTools, ["-codemode"]);
    assert.deepEqual(parsedOptOut.codemode, { mode: "on" });
    assert.equal(parsedOptOut.defaultThinkingLevel, "low");
    assert.equal(runSync(optOut, trackedDefault, "1", "optchk", "check").status, 0);

    const postDeployOptOut = writeJson("codemode-post-optout.json", {
      packages: [],
      defaultTools: ["-codemode"],
      codemode: { mode: "only", inlineBudget: 4096 },
    });
    assert.equal(runSync(postDeployOptOut).status, 0);
    const parsedPostOptOut = JSON.parse(readFileSync(postDeployOptOut, "utf8"));
    assert.deepEqual(parsedPostOptOut.codemode, { inlineBudget: 4096 });
    assert.equal(runSync(postDeployOptOut, trackedDefault, "1", "postchk", "check").status, 0);

    const postDeployOptOutClean = writeJson("codemode-post-optout-clean.json", {
      packages: [],
      defaultTools: ["-codemode"],
      codemode: { mode: "only" },
    });
    assert.equal(runSync(postDeployOptOutClean).status, 0);
    const parsedPostOptOutClean = JSON.parse(readFileSync(postDeployOptOutClean, "utf8"));
    assert.equal(Object.hasOwn(parsedPostOptOutClean, "codemode"), false);
    assert.equal(runSync(postDeployOptOutClean, trackedDefault, "1", "postcleanchk", "check").status, 0);

    const reEnabled = writeJson("codemode-reenabled.json", {
      packages: [],
      defaultTools: ["-codemode", "+codemode"],
      codemode: { mode: "only" },
    });
    assert.equal(runSync(reEnabled).status, 0);
    assert.deepEqual(JSON.parse(readFileSync(reEnabled, "utf8")).codemode, { mode: "on" });

    const laterOptOut = writeJson("codemode-later-optout.json", {
      packages: [],
      defaultTools: ["+codemode", "-codemode"],
      codemode: { mode: "only" },
    });
    assert.equal(runSync(laterOptOut).status, 0);
    assert.equal(Object.hasOwn(JSON.parse(readFileSync(laterOptOut, "utf8")), "codemode"), false);

    const mixedPlainOptOut = writeJson("codemode-mixed-plain-optout.json", {
      packages: [],
      defaultTools: ["read", "-codemode", "codemode"],
      codemode: { mode: "only" },
    });
    assert.equal(runSync(mixedPlainOptOut).status, 0);
    assert.equal(Object.hasOwn(JSON.parse(readFileSync(mixedPlainOptOut, "utf8")), "codemode"), false);
    assert.equal(runSync(mixedPlainOptOut, trackedDefault, "1", "mixchk", "check").status, 0);

    const emptyTools = writeJson("codemode-empty.json", { packages: [], defaultTools: [] });
    assert.equal(runSync(emptyTools).status, 0);
    const parsedEmpty = JSON.parse(readFileSync(emptyTools, "utf8"));
    assert.deepEqual(parsedEmpty.defaultTools, []);
    assert.equal(parsedEmpty.codemode, undefined);
    assert.equal(parsedEmpty.defaultThinkingLevel, "low");
    assert.equal(runSync(emptyTools, trackedDefault, "1", "empchk", "check").status, 0);

    const trackedAlt = writeJson("tracked-alt.json", {
      ...JSON.parse(readFileSync(trackedDefault, "utf8")),
      codemode: { mode: "on" },
      defaultThinkingLevel: "high",
    });
    const altLocal = writeJson("alt-local.json", { packages: [], codemode: { mode: "only" }, defaultThinkingLevel: "low" });
    assert.equal(runSync(altLocal, trackedAlt).status, 0);
    const parsedAlt = JSON.parse(readFileSync(altLocal, "utf8"));
    assert.deepEqual(parsedAlt.codemode, { mode: "on" });
    assert.equal(parsedAlt.defaultThinkingLevel, "high");

    const trackedUnset = writeJson("tracked-unset.json", {
      packages: [],
      enabledModels: ["zai/glm-5.4"],
      defaultProvider: "zai",
      defaultModel: "glm-5.4",
      skills: ["!deslop"],
      defaultTools: ["+codemode"],
    });
    const keepLocal = writeJson("keep-local.json", { packages: [], codemode: { mode: "on" }, defaultThinkingLevel: "high" });
    assert.equal(runSync(keepLocal, trackedUnset).status, 0);
    const parsedKeep = JSON.parse(readFileSync(keepLocal, "utf8"));
    assert.deepEqual(parsedKeep.codemode, { mode: "on" });
    assert.equal(parsedKeep.defaultThinkingLevel, "high");

    const linkTarget = writeJson("codemode-link-target.json", {
      packages: [],
      defaultProvider: "custom",
      defaultModel: "personal-2",
      defaultThinkingLevel: "high",
      codemode: { mode: "only", inlineBudget: 1024 },
    });
    const linkPath = join(tmp, "codemode-managed-link.json");
    symlinkSync(linkTarget, linkPath);
    const linkDry = runSync(linkPath, trackedDefault, "1", "migdry", "managed");
    assert.equal(linkDry.status, 0, linkDry.stderr);
    assert.match(linkDry.stdout, /WOULD_MIGRATE\s+Pi agent settings symlink to local file/);
    assert.equal(lstatSync(linkPath).isSymbolicLink(), true);

    const migrated = runSync(linkPath, trackedDefault, "0", "mig", "managed");
    assert.equal(migrated.status, 0, migrated.stderr);
    assert.equal(lstatSync(linkPath).isFile(), true);
    assert.equal(lstatSync(linkPath).mode & 0o777, 0o600);
    const parsedMigrated = JSON.parse(readFileSync(linkPath, "utf8"));
    assert.deepEqual(parsedMigrated.codemode, { mode: "on", inlineBudget: 1024 });
    assert.equal(parsedMigrated.defaultThinkingLevel, "low");
    assert.equal(parsedMigrated.defaultProvider, "custom");
    assert.equal(parsedMigrated.defaultModel, "personal-2");
    assert.equal(runSync(linkPath, trackedDefault, "1", "migchk", "check").status, 0);

    const badLinkTarget = writeJson("codemode-bad-link-target.json", { packages: [], codemode: "only" });
    const badLinkPath = join(tmp, "codemode-bad-managed-link.json");
    symlinkSync(badLinkTarget, badLinkPath);
    const badLinkRun = runSync(badLinkPath, trackedDefault, "0", "badmig", "managed");
    assert.equal(badLinkRun.status, 1);
    assert.match(badLinkRun.stderr, /local settings codemode must be an object/);
    assert.equal(lstatSync(badLinkPath).isSymbolicLink(), true);
  });
});
