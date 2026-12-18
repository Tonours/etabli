import { describe, test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/local-candidate-check", import.meta.url));
const GOOD = "value() { echo 42; }\n";
const SUBJECT = "feat(lib): return the answer";

function sh(cwd, ...args) {
  const child = spawnSync(args[0], args.slice(1), { cwd, encoding: "utf8" });
  assert.equal(child.status, 0, child.stderr);
  return child.stdout;
}

describe("local-candidate-check", () => {
  let dir;
  let parent;
  let worker;
  let base;
  let holdout;
  let log;
  let registry;

  const write = (path, text, root = worker) => writeFileSync(join(root, path), text);
  const sha = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
  const git = (root, ...args) => sh(root, "git", ...args).trim();
  const run = (args, env = {}) => {
    const started = Date.now();
    const child = spawnSync(process.execPath, [script, ...args], { encoding: "utf8", env: { ...process.env, ...env } });
    return { status: child.status, stdout: child.stdout, stderr: child.stderr, seconds: (Date.now() - started) / 1000 };
  };
  const check = (overrides = {}, env = {}) => {
    const opts = {
      slice: "s1",
      base,
      file: ["lib.sh"],
      verify: `env > ${join(dir, "verify.env")}; sh check.sh`,
      holdout,
      "holdout-sha256": sha(holdout),
      contract: join(dir, "contract.md"),
      out: join(dir, `out-${Math.random().toString(16).slice(2)}`),
      timeout: "10",
      ...overrides,
    };
    const args = ["check", "--repo", worker];
    for (const [key, value] of Object.entries(opts)) {
      if (value === null) continue;
      if (value === true) args.push(`--${key}`);
      else for (const item of [value].flat()) args.push(`--${key}`, item);
    }
    const result = run(args, env);
    const recordPath = join(opts.out, "record.json");
    return { ...result, recordPath, record: existsSync(recordPath) ? JSON.parse(readFileSync(recordPath, "utf8")) : null };
  };
  const integrate = (recordPath) => run(["integrate", "--repo", parent, "--record", recordPath, "--registry", registry, "--message", SUBJECT]);
  const verify = (range) => run(["verify", "--repo", parent, "--range", range, "--registry", registry]);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "lcc-test-"));
    parent = join(dir, "parent");
    worker = join(dir, "worker");
    log = join(dir, "order.log");
    mkdirSync(join(dir, "state"));
    registry = join(dir, "state", "registry.jsonl");
    mkdirSync(parent);
    git(parent, "init", "-q", "-b", "main");
    git(parent, "config", "user.email", "t@example.invalid");
    git(parent, "config", "user.name", "t");
    write("lib.sh", "value() { echo 41; }\n", parent);
    write("check.sh", `set -e\nprintf 'verify\\n' >> ${log}\n. ./lib.sh\ntest "$(value)" = 42\ntest -f packaged.txt\ntest -f config.local\n`, parent);
    write("other.txt", "keep\n", parent);
    write("old.sh", "legacy\n", parent);
    write("my file.sh", "spaced\n", parent);
    write("tool.sh", "#!/bin/sh\necho tool\n", parent);
    chmodSync(join(parent, "tool.sh"), 0o755);
    symlinkSync("lib.sh", join(parent, "link.sh"));
    write("packaged.txt", "export-ignored but tracked\n", parent);
    write(".gitattributes", "packaged.txt export-ignore\n", parent);
    write(".gitignore", "config.local\nnode_modules/\nout.txt\n", parent);
    write("config.local", "tracked despite ignore\n", parent);
    git(parent, "add", "-A");
    git(parent, "add", "-f", "config.local");
    git(parent, "commit", "-qm", "base");
    base = git(parent, "rev-parse", "HEAD");
    git(parent, "worktree", "add", "-q", "--detach", worker, base);
    holdout = join(dir, "holdout.sh");
    writeFileSync(
      holdout,
      `#!/bin/sh\nset -e\nprintf 'holdout %s\\n' "$0" >> ${log}\nenv > ${join(dir, "holdout.env")}\n. ./lib.sh\ntest "$(value)" = 42\ntest -f packaged.txt\n`,
    );
    writeFileSync(join(dir, "contract.md"), "Inputs: none\nFrozen: value()\n");
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  describe("check", () => {
    test("accepts an in-slice fix: Holdout copy first, private environments, worker state untouched", () => {
      write("lib.sh", GOOD);
      const indexPath = resolve(worker, git(worker, "rev-parse", "--git-path", "index"));
      const index = readFileSync(indexPath);
      const statusBefore = git(worker, "--no-optional-locks", "status", "--porcelain=v1", "--untracked-files=all");
      const result = check({}, { LCC_PARENT_SECRET: "leak" });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.record.verdict, "accept");
      assert.equal(result.record.mode, "parent");
      assert.deepEqual(result.record.changed, ["lib.sh"]);
      assert.equal(result.record.holdout.exit, 0);
      assert.equal(result.record.verify.exit, 0);
      assert.equal(result.record.contract.sha256, sha(join(dir, "contract.md")));
      const order = readFileSync(log, "utf8").trim().split("\n");
      assert.equal(order.length, 2);
      assert.match(order[0], /^holdout \//);
      assert.notEqual(order[0], `holdout ${holdout}`);
      assert.equal(order[1], "verify");
      for (const file of ["holdout.env", "verify.env"]) {
        const env = readFileSync(join(dir, file), "utf8");
        assert.doesNotMatch(env, /LCC_PARENT_SECRET/);
        assert.doesNotMatch(env, new RegExp(`^HOME=${process.env.HOME}$`, "m"));
      }
      assert.deepEqual(readFileSync(indexPath), index);
      assert.equal(git(worker, "--no-optional-locks", "status", "--porcelain=v1", "--untracked-files=all"), statusBefore);
    });

    test("runs the phases in separate dirs, homes and temp dirs", () => {
      write("lib.sh", GOOD);
      writeFileSync(holdout, '#!/bin/sh\nset -e\ntouch witness "$HOME/witness" "$TMPDIR/witness"\n');
      const result = check({ "holdout-sha256": sha(holdout), verify: 'test ! -e witness && test ! -e "$HOME/witness" && test ! -e "$TMPDIR/witness"' });
      assert.equal(result.status, 0, result.stdout + result.stderr);
    });

    test("rejects an out-of-slice edit without running the checks", () => {
      write("lib.sh", GOOD);
      write("other.txt", "changed\n");
      const result = check();
      assert.equal(result.status, 1);
      assert.deepEqual(result.record.reasons, ["out-of-slice: other.txt"]);
      assert.equal(result.record.holdout.exit, "not run");
      assert.equal(result.record.verify.exit, "not run");
      assert.equal(existsSync(log), false);
    });

    test("rejects an out-of-slice deletion", () => {
      write("lib.sh", GOOD);
      rmSync(join(worker, "other.txt"));
      assert.deepEqual(check().record.reasons, ["out-of-slice: other.txt"]);
    });

    test("rejects a rename from a forbidden path into an allowed one", () => {
      write("lib.sh", GOOD);
      renameSync(join(worker, "old.sh"), join(worker, "new.sh"));
      const result = check({ file: ["lib.sh", "new.sh"] });
      assert.equal(result.status, 1);
      assert.deepEqual(result.record.reasons, ["out-of-slice: old.sh"]);
    });

    test("rejects an untracked out-of-slice file; only --diagnostic runs the checks", () => {
      write("lib.sh", GOOD);
      mkdirSync(join(worker, "data"));
      write("data/rates.csv", "FR,0.2\n");
      const parentMode = check();
      assert.equal(parentMode.status, 1);
      assert.deepEqual(parentMode.record.reasons, ["out-of-slice: data/rates.csv"]);
      assert.equal(parentMode.record.verify.exit, "not run");
      const diagnostic = check({ diagnostic: true });
      assert.equal(diagnostic.status, 1);
      assert.equal(diagnostic.record.mode, "diagnostic");
      assert.deepEqual(diagnostic.record.reasons, ["out-of-slice: data/rates.csv"]);
      assert.equal(diagnostic.record.holdout.exit, 0);
      assert.equal(diagnostic.record.verify.exit, 0);
    });

    test("never runs a modified check script in parent mode", () => {
      write("lib.sh", GOOD);
      const witness = join(dir, "check-ran");
      write("check.sh", `touch ${witness}\n`);
      const result = check();
      assert.equal(result.status, 1);
      assert.deepEqual(result.record.reasons, ["out-of-slice: check.sh"]);
      assert.equal(existsSync(witness), false);
      check({ diagnostic: true });
      assert.equal(existsSync(witness), true);
    });

    test("handles an allowed path with a space", () => {
      write("lib.sh", GOOD);
      write("my file.sh", "edited\n");
      const result = check({ file: ["lib.sh", "my file.sh"] });
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(result.record.changed, ["lib.sh", "my file.sh"]);
    });

    test("keeps executables and symlinks, leaves ignored files out", () => {
      write("lib.sh", GOOD);
      mkdirSync(join(worker, "node_modules"));
      write("node_modules/x", "installed\n");
      const result = check({ verify: "test -x tool.sh && test -L link.sh && test ! -e node_modules/x && sh check.sh" });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.deepEqual(result.record.changed, ["lib.sh"]);
    });

    test("refuses repo-local filter config without running its program", () => {
      write("lib.sh", GOOD);
      const witness = join(dir, "filter-ran");
      git(parent, "config", "filter.evil.clean", `touch ${witness}; cat`);
      write(".gitattributes", "packaged.txt export-ignore\nlib.sh filter=evil\n");
      const result = check({ file: ["lib.sh", ".gitattributes"] });
      assert.equal(result.status, 2);
      assert.match(result.stderr, /filter\.evil\.clean/);
      assert.equal(existsSync(witness), false);
    });

    test("reads no global or environment-injected config", () => {
      write("lib.sh", GOOD);
      write(".gitattributes", "packaged.txt export-ignore\nlib.sh filter=evil\n");
      const home = join(dir, "home");
      mkdirSync(home);
      const witnesses = ["global", "count", "parameters"].map((name) => join(dir, `${name}-ran`));
      writeFileSync(join(home, ".gitconfig"), `[filter "evil"]\n\tclean = touch ${witnesses[0]}; cat\n`);
      const result = check(
        { file: ["lib.sh", ".gitattributes"] },
        {
          HOME: home,
          GIT_CONFIG_COUNT: "1",
          GIT_CONFIG_KEY_0: "filter.evil.clean",
          GIT_CONFIG_VALUE_0: `touch ${witnesses[1]}; cat`,
          GIT_CONFIG_PARAMETERS: `'filter.evil.clean'='touch ${witnesses[2]}; cat'`,
        },
      );
      assert.equal(result.status, 2, result.stdout + result.stderr);
      assert.match(result.stderr, /filter=evil; filtered repos are unsupported/);
      for (const witness of witnesses) assert.equal(existsSync(witness), false, witness);
    });

    test("refuses a linked worktree's own filter config", () => {
      write("lib.sh", GOOD);
      git(parent, "config", "extensions.worktreeConfig", "true");
      git(worker, "config", "--worktree", "filter.evil.clean", "cat");
      const result = check();
      assert.equal(result.status, 2);
      assert.match(result.stderr, /filter\.evil\.clean/);
    });

    test("refuses config that changes entry types", () => {
      write("lib.sh", GOOD);
      git(parent, "config", "core.symlinks", "false");
      const result = check();
      assert.equal(result.status, 2);
      assert.match(result.stderr, /core\.symlinks/);
    });

    test("rejects a gitlink even when local config hides submodule changes", () => {
      write("lib.sh", GOOD);
      git(parent, "config", "diff.ignoreSubmodules", "all");
      const sub = join(worker, "sub");
      mkdirSync(sub);
      git(sub, "init", "-q");
      git(sub, "-c", "user.email=t@example.invalid", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "sub");
      const result = check({ file: ["lib.sh", "sub"] });
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.deepEqual(result.record.reasons, ["gitlink: sub"]);
      assert.equal(result.record.verify.exit, "not run");
    });

    test("runs no hook while capturing, even with a local hooksPath", () => {
      write("lib.sh", GOOD);
      const witness = join(dir, "hook-ran");
      const hooks = join(worker, "hooks");
      mkdirSync(hooks);
      for (const path of [join(parent, ".git", "hooks", "post-index-change"), join(hooks, "post-index-change")]) {
        writeFileSync(path, `#!/bin/sh\ntouch ${witness}\n`);
        chmodSync(path, 0o755);
      }
      git(parent, "config", "core.hooksPath", hooks);
      const result = check({ file: ["lib.sh", "hooks/post-index-change"] });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.equal(existsSync(witness), false);
    });

    test("rejects an unchanged gitlink already in the base tree", () => {
      const head = git(parent, "rev-parse", "HEAD");
      git(parent, "update-index", "--add", "--cacheinfo", `160000,${head},sub`);
      git(parent, "commit", "-qm", "add gitlink");
      base = git(parent, "rev-parse", "HEAD");
      git(worker, "checkout", "-q", "--detach", base);
      write("lib.sh", GOOD);
      const result = check();
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.deepEqual(result.record.changed, ["lib.sh"]);
      assert.deepEqual(result.record.reasons, ["gitlink: sub"]);
      assert.equal(result.record.verify.exit, "not run");
    });

    test("rejects a deleted gitlink even when local config hides submodule changes", () => {
      const head = git(parent, "rev-parse", "HEAD");
      git(parent, "update-index", "--add", "--cacheinfo", `160000,${head},sub`);
      git(parent, "commit", "-qm", "add gitlink");
      base = git(parent, "rev-parse", "HEAD");
      git(worker, "checkout", "-q", "--detach", base);
      git(parent, "config", "diff.ignoreSubmodules", "all");
      rmSync(join(worker, "sub"), { recursive: true, force: true });
      write("lib.sh", GOOD);
      const result = check();
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.deepEqual(result.record.changed, ["lib.sh", "sub"]);
      assert.deepEqual(result.record.reasons, ["out-of-slice: sub", "gitlink: sub"]);
    });

    test("rejects a symlink that leaves the tree, keeps one that stays inside", () => {
      write("lib.sh", GOOD);
      symlinkSync("/etc/hostname", join(worker, "abs.sh"));
      symlinkSync("../outside", join(worker, "up.sh"));
      const escaped = check({ file: ["lib.sh", "abs.sh", "up.sh"] });
      assert.equal(escaped.status, 1, escaped.stdout + escaped.stderr);
      assert.deepEqual(escaped.record.reasons, ["symlink-escape: abs.sh, up.sh"]);
      assert.equal(escaped.record.verify.exit, "not run");
      rmSync(join(worker, "abs.sh"));
      rmSync(join(worker, "up.sh"));
      symlinkSync("up.sh/x", join(worker, "abs.sh"));
      symlinkSync("..", join(worker, "up.sh"));
      const chained = check({ file: ["lib.sh", "abs.sh", "up.sh"] });
      assert.equal(chained.status, 1, chained.stdout + chained.stderr);
      assert.deepEqual(chained.record.reasons, ["symlink-escape: abs.sh, up.sh"]);
      rmSync(join(worker, "abs.sh"));
      rmSync(join(worker, "up.sh"));
      symlinkSync("lib.sh", join(worker, "inner.sh"));
      const inner = check({ file: ["lib.sh", "inner.sh"] });
      assert.equal(inner.status, 0, inner.stdout + inner.stderr);
    });

    test("rejects an unchanged symlink made to leave the tree by a changed one", () => {
      mkdirSync(join(parent, "dir", "sub"), { recursive: true });
      writeFileSync(join(parent, "dir", "sub", "keep"), "x\n");
      symlinkSync("sub", join(parent, "dir", "link"));
      symlinkSync("dir/link/../../safe.txt", join(parent, "alias"));
      git(parent, "add", "-A");
      git(parent, "commit", "-qm", "links");
      base = git(parent, "rev-parse", "HEAD");
      git(worker, "checkout", "-q", "--detach", base);
      write("lib.sh", GOOD);
      rmSync(join(worker, "dir", "link"));
      symlinkSync("..", join(worker, "dir", "link"));
      const result = check({ file: ["lib.sh", "dir/link"] });
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.deepEqual(result.record.reasons, ["symlink-escape: alias"]);
    });

    test("refuses an inherited escape even when the candidate adds another", () => {
      symlinkSync("/etc/hostname", join(parent, "legacy"));
      git(parent, "add", "legacy");
      git(parent, "commit", "-qm", "external link");
      base = git(parent, "rev-parse", "HEAD");
      git(worker, "checkout", "-q", "--detach", base);
      write("lib.sh", GOOD);
      symlinkSync("..", join(worker, "up.sh"));
      const result = check({ file: ["lib.sh", "up.sh"], diagnostic: true });
      assert.equal(result.status, 2, result.stdout + result.stderr);
      assert.match(result.stderr, /symlink legacy leaves the tree at the base/);
      assert.equal(existsSync(log), false);
    });

    test("rejects a candidate that retargets a link already leaving the tree", () => {
      symlinkSync("/etc/hostname", join(parent, "legacy"));
      git(parent, "add", "legacy");
      git(parent, "commit", "-qm", "external link");
      base = git(parent, "rev-parse", "HEAD");
      git(worker, "checkout", "-q", "--detach", base);
      write("lib.sh", GOOD);
      rmSync(join(worker, "legacy"));
      symlinkSync("/etc/passwd", join(worker, "legacy"));
      const result = check({ file: ["lib.sh", "legacy"] });
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.deepEqual(result.record.reasons, ["symlink-escape: legacy"]);
    });

    test("refuses links whose names collide under core.ignoreCase", () => {
      git(parent, "config", "core.ignoreCase", "true");
      write("lib.sh", GOOD);
      mkdirSync(join(worker, "dir"));
      symlinkSync("..", join(worker, "dir", "e\u0301"));
      symlinkSync("sub", join(worker, "dir", "\u00e9"));
      const result = check({ file: ["lib.sh", "dir/e\u0301", "dir/\u00e9"] });
      assert.equal(result.status, 2, result.stdout + result.stderr);
      assert.match(result.stderr, /collides with another link under core\.ignoreCase/);
    });

    test("resolves link names case-insensitively in a case-insensitive checkout", () => {
      git(parent, "config", "core.ignoreCase", "true");
      write("lib.sh", GOOD);
      mkdirSync(join(worker, "dir"));
      symlinkSync("..", join(worker, "dir", "jump"));
      symlinkSync("dir/JUMP/../x", join(worker, "alias"));
      const result = check({ file: ["lib.sh", "dir/jump", "alias"] });
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.deepEqual(result.record.reasons, ["symlink-escape: alias"]);
    });

    test("keeps a leading U+FEFF in a symlink target", () => {
      write("lib.sh", GOOD);
      write("\uFEFF..", "named\n");
      symlinkSync("\uFEFF..", join(worker, "bom"));
      const result = check({ file: ["lib.sh", "\uFEFF..", "bom"] });
      assert.equal(result.status, 0, result.stdout + result.stderr);
    });

    test("refuses a symlink already leaving the tree at the base", () => {
      symlinkSync("/etc/hostname", join(parent, "host.txt"));
      git(parent, "add", "host.txt");
      git(parent, "commit", "-qm", "external link");
      base = git(parent, "rev-parse", "HEAD");
      git(worker, "checkout", "-q", "--detach", base);
      write("lib.sh", GOOD);
      const result = check();
      assert.equal(result.status, 2, result.stdout + result.stderr);
      assert.match(result.stderr, /symlink host\.txt leaves the tree at the base/);
      assert.equal(existsSync(log), false);
    });

    test("refuses a filter attribute on an unchanged path or from the user's attributes file", () => {
      write("lib.sh", GOOD);
      writeFileSync(join(parent, ".git", "info", "attributes"), "other.txt filter=lfs\n");
      const info = check();
      assert.equal(info.status, 2, info.stdout + info.stderr);
      assert.match(info.stderr, /path other\.txt has filter=lfs/);
      rmSync(join(parent, ".git", "info", "attributes"));
      const home = join(dir, "home");
      mkdirSync(join(home, ".config", "git"), { recursive: true });
      writeFileSync(join(home, ".config", "git", "attributes"), "*.txt filter=lfs\n");
      const user = check({}, { HOME: home, XDG_CONFIG_HOME: join(home, ".config") });
      assert.equal(user.status, 2, user.stdout + user.stderr);
      assert.match(user.stderr, /has filter=lfs/);
      writeFileSync(join(home, ".gitconfig"), `[core]\n\tattributesFile = ${join(home, "attrs")}\n`);
      writeFileSync(join(home, "attrs"), "other.txt filter=lfs\n");
      rmSync(join(home, ".config"), { recursive: true });
      const configured = check({}, { HOME: home, XDG_CONFIG_HOME: join(home, ".config") });
      assert.equal(configured.status, 2, configured.stdout + configured.stderr);
      assert.match(configured.stderr, /path other\.txt has filter=lfs/);
      assert.equal(existsSync(log), false);
    });

    test("refuses an empty filter value without shifting later paths", () => {
      write(".gitattributes", "packaged.txt export-ignore\nt.txt filter=\nunset filter=lfs\n", parent);
      write("t.txt", "t\n", parent);
      write("unset", "u\n", parent);
      git(parent, "add", "-A");
      git(parent, "commit", "-qm", "attrs");
      base = git(parent, "rev-parse", "HEAD");
      git(worker, "checkout", "-q", "--detach", base);
      write("lib.sh", GOOD);
      const result = check();
      assert.equal(result.status, 2, result.stdout + result.stderr);
      assert.match(result.stderr, /path t\.txt has filter=; filtered/);
    });

    test("reads the repository's own core.attributesFile before the global one", () => {
      write("lib.sh", GOOD);
      const home = join(dir, "home");
      mkdirSync(home);
      writeFileSync(join(home, ".gitconfig"), `[core]\n\tattributesFile = ${join(home, "global-attrs")}\n`);
      writeFileSync(join(home, "global-attrs"), "nothing.txt export-ignore\n");
      writeFileSync(join(dir, "local-attrs "), "other.txt filter=lfs\n");
      git(parent, "config", "core.attributesFile", join(dir, "local-attrs "));
      const result = check({}, { HOME: home });
      assert.equal(result.status, 2, result.stdout + result.stderr);
      assert.match(result.stderr, /path other\.txt has filter=lfs/);
    });

    test("refuses a path that is not valid UTF-8", () => {
      write("lib.sh", GOOD);
      writeFileSync(Buffer.concat([Buffer.from(`${worker}/lib`), Buffer.from([0xff]), Buffer.from(".sh")]), "alias\n");
      const result = check();
      assert.equal(result.status, 2, result.stdout + result.stderr);
      assert.match(result.stderr, /not valid UTF-8/);
    });

    test("removes its scratch and partial output after a fatal error", () => {
      write("lib.sh", GOOD);
      write(".gitattributes", "packaged.txt export-ignore\nlib.sh filter=lfs\n");
      const tmp = join(dir, "tmp");
      mkdirSync(tmp);
      const out = join(dir, "out-fatal");
      const result = check({ file: ["lib.sh", ".gitattributes"], out }, { TMPDIR: tmp });
      assert.equal(result.status, 2, result.stdout + result.stderr);
      assert.match(result.stderr, /filter=lfs/);
      assert.deepEqual(readdirSync(tmp), []);
      assert.equal(existsSync(out), false);
    });

    test("refuses --out or TMPDIR inside any checkout of the run", () => {
      write("lib.sh", GOOD);
      for (const out of [join(worker, "record"), join(worker, "..records", "s1"), join(parent, "record")]) {
        const result = check({ out });
        assert.equal(result.status, 2, `${out}: ${result.stdout}${result.stderr}`);
        assert.match(result.stderr, /--out must live outside the checkout/);
        assert.equal(existsSync(out), false);
      }
      mkdirSync(join(worker, "tmp"));
      const tmp = check({}, { TMPDIR: join(worker, "tmp") });
      assert.equal(tmp.status, 2, tmp.stdout + tmp.stderr);
      assert.match(tmp.stderr, /TMPDIR must live outside the checkout/);
      assert.equal(existsSync(log), false);
    });

    test("refuses --holdout or --contract inside any checkout, directly or via symlink", () => {
      write("lib.sh", GOOD);
      const workerHoldout = join(worker, "holdout.sh");
      const parentHoldout = join(parent, "holdout.sh");
      copyFileSync(holdout, workerHoldout);
      copyFileSync(holdout, parentHoldout);
      const linkedHoldout = join(dir, "linked-holdout.sh");
      symlinkSync(workerHoldout, linkedHoldout);
      mkdirSync(join(worker, "sub"));
      const dirLink = join(dir, "worker-sub-link");
      symlinkSync(join(worker, "sub"), dirLink);
      const traversalHoldout = `${dirLink}/../holdout.sh`;
      for (const candidate of [workerHoldout, parentHoldout, linkedHoldout, traversalHoldout]) {
        const result = check({ holdout: candidate, "holdout-sha256": sha(holdout) });
        assert.equal(result.status, 2, `${candidate}: ${result.stdout}${result.stderr}`);
        assert.match(result.stderr, /--holdout must live outside the checkout/);
      }
      const workerContract = join(worker, "contract.md");
      const parentContract = join(parent, "contract.md");
      copyFileSync(join(dir, "contract.md"), workerContract);
      copyFileSync(join(dir, "contract.md"), parentContract);
      const linkedContract = join(dir, "linked-contract.md");
      symlinkSync(parentContract, linkedContract);
      const traversalContract = `${dirLink}/../contract.md`;
      for (const candidate of [workerContract, parentContract, linkedContract, traversalContract]) {
        const result = check({ contract: candidate });
        assert.equal(result.status, 2, `${candidate}: ${result.stdout}${result.stderr}`);
        assert.match(result.stderr, /--contract must live outside the checkout/);
      }
      const missingTraversalHoldout = `${join(dir, "missing-dir")}/../holdout.sh`;
      const missingHoldoutRes = check({ holdout: missingTraversalHoldout, "holdout-sha256": sha(holdout) });
      assert.equal(missingHoldoutRes.status, 1, missingHoldoutRes.stdout + missingHoldoutRes.stderr);
      assert.ok(missingHoldoutRes.record.reasons.includes("holdout-missing"), missingHoldoutRes.record.reasons.join("; "));
      assert.equal(missingHoldoutRes.record.holdout.exit, "not run");
      const missingContractRes = check({ contract: `${join(dir, "missing-dir")}/../contract.md` });
      assert.equal(missingContractRes.status, 2, missingContractRes.stdout + missingContractRes.stderr);
      assert.match(missingContractRes.stderr, /--contract not found/);
      assert.equal(existsSync(log), false);
    });

    test("copies --deps-dir independently per phase without leaking into candidate patch or tree", () => {
      write("lib.sh", GOOD);
      const depsStore = join(dir, "deps-store");
      mkdirSync(join(depsStore, "pkg", "bin"), { recursive: true });
      writeFileSync(join(depsStore, "pkg", "val.txt"), "dep-ok\n");
      symlinkSync("../val.txt", join(depsStore, "pkg", "bin", "val-link.txt"));
      const depsHoldout = join(dir, "deps-holdout.sh");
      writeFileSync(
        depsHoldout,
        [
          "#!/bin/sh",
          "set -e",
          'test "$(cat node_modules/pkg/bin/val-link.txt)" = "dep-ok"',
          'printf "poison\\n" > node_modules/poison.txt',
          ". ./lib.sh",
          'test "$(value)" = 42',
        ].join("\n") + "\n",
      );
      const verifyCmd = 'test "$(cat node_modules/pkg/bin/val-link.txt)" = "dep-ok" && test ! -e node_modules/poison.txt && sh check.sh';
      const result = check({
        holdout: depsHoldout,
        "holdout-sha256": sha(depsHoldout),
        verify: verifyCmd,
        "deps-dir": [`${depsStore}:node_modules`],
      });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.deepEqual(result.record.deps, [{ src: realpathSync.native(depsStore), target: "node_modules" }]);
      assert.match(readFileSync(join(result.recordPath, "..", "record.md"), "utf8"), /- Deps: .*node_modules/);
      assert.equal(existsSync(join(depsStore, "poison.txt")), false);
      const patch = readFileSync(join(result.recordPath, "..", "candidate.patch"), "utf8");
      assert.doesNotMatch(patch, /node_modules|dep-ok/);
      const treeEntries = git(worker, "ls-tree", "-r", "--name-only", result.record.tree);
      assert.doesNotMatch(treeEntries, /node_modules/);
    });

    test("refuses unsafe --deps-dir sources, escaping symlinks, overlaps and tree collisions", () => {
      write("lib.sh", GOOD);
      const goodDeps = join(dir, "good-deps");
      mkdirSync(goodDeps);
      writeFileSync(join(goodDeps, "ok.txt"), "ok\n");

      const workerDeps = join(worker, "local-deps");
      const parentDeps = join(parent, "local-deps");
      mkdirSync(workerDeps);
      mkdirSync(parentDeps);
      const linkedWorkerDeps = join(dir, "linked-worker-deps");
      symlinkSync(workerDeps, linkedWorkerDeps);
      for (const badSrc of [workerDeps, parentDeps, linkedWorkerDeps]) {
        const res = check({ "deps-dir": [`${badSrc}:node_modules`] });
        assert.equal(res.status, 2, `${badSrc}: ${res.stdout}${res.stderr}`);
        assert.match(res.stderr, /--deps-dir must live outside the checkout/);
      }

      const absLinkDeps = join(dir, "abs-link-deps");
      mkdirSync(absLinkDeps);
      symlinkSync("/etc/hosts", join(absLinkDeps, "abs"));
      const absRes = check({ "deps-dir": [`${absLinkDeps}:node_modules`] });
      assert.equal(absRes.status, 2, absRes.stdout + absRes.stderr);
      assert.match(absRes.stderr, /absolute symlink/);

      const escapeDeps = join(dir, "escape-deps");
      mkdirSync(escapeDeps);
      symlinkSync("../good-deps/ok.txt", join(escapeDeps, "escape"));
      const escRes = check({ "deps-dir": [`${escapeDeps}:node_modules`] });
      assert.equal(escRes.status, 2, escRes.stdout + escRes.stderr);
      assert.match(escRes.stderr, /symlink leaves store/);

      const multiHopDeps = join(dir, "multihop-deps");
      mkdirSync(join(multiHopDeps, "sub"), { recursive: true });
      symlinkSync("../good-deps", join(multiHopDeps, "out"));
      symlinkSync("../out/ok.txt", join(multiHopDeps, "sub", "via"));
      const hopRes = check({ "deps-dir": [`${multiHopDeps}:node_modules`] });
      assert.equal(hopRes.status, 2, hopRes.stdout + hopRes.stderr);
      assert.match(hopRes.stderr, /symlink leaves store/);

      const danglingEscapeDeps = join(dir, "dangling-escape-deps");
      mkdirSync(danglingEscapeDeps);
      symlinkSync(".", join(danglingEscapeDeps, "up"));
      symlinkSync("up/../missing", join(danglingEscapeDeps, "alias"));
      const danglingRes = check({ "deps-dir": [`${danglingEscapeDeps}:node_modules`] });
      assert.equal(danglingRes.status, 2, danglingRes.stdout + danglingRes.stderr);
      assert.match(danglingRes.stderr, /symlink leaves store/);

      const leaveReturnDeps = join(dir, "leave-return-deps");
      mkdirSync(join(leaveReturnDeps, "real"), { recursive: true });
      writeFileSync(join(leaveReturnDeps, "real", "x.txt"), "x\n");
      symlinkSync("../leave-return-deps/real/x.txt", join(leaveReturnDeps, "pkg"));
      const leaveReturnRes = check({ "deps-dir": [`${leaveReturnDeps}:node_modules`] });
      assert.equal(leaveReturnRes.status, 2, leaveReturnRes.stdout + leaveReturnRes.stderr);
      assert.match(leaveReturnRes.stderr, /symlink leaves store/);

      const containsCheckout = check({ "deps-dir": [`${dir}:deps`] });
      assert.equal(containsCheckout.status, 2, containsCheckout.stdout + containsCheckout.stderr);
      assert.match(containsCheckout.stderr, /must not contain checkout/);

      const storeWithOut = join(dir, "store-with-out");
      mkdirSync(storeWithOut);
      const containsOut = check({ out: join(storeWithOut, "rec"), "deps-dir": [`${storeWithOut}:deps`] });
      assert.equal(containsOut.status, 2, containsOut.stdout + containsOut.stderr);
      assert.match(containsOut.stderr, /must not contain --out/);

      const storeWithTmp = join(dir, "store-with-tmp");
      mkdirSync(join(storeWithTmp, "tmp"), { recursive: true });
      const containsTmp = check({ "deps-dir": [`${storeWithTmp}:deps`] }, { TMPDIR: join(storeWithTmp, "tmp") });
      assert.equal(containsTmp.status, 2, containsTmp.stdout + containsTmp.stderr);
      assert.match(containsTmp.stderr, /must not contain TMPDIR/);

      const overlapFile = check({ "deps-dir": [`${goodDeps}:lib.sh`] });
      assert.equal(overlapFile.status, 2, overlapFile.stdout + overlapFile.stderr);
      assert.match(overlapFile.stderr, /overlaps --file/);

      const overlapPair = check({ "deps-dir": [`${goodDeps}:vendor`, `${goodDeps}:vendor/sub`] });
      assert.equal(overlapPair.status, 2, overlapPair.stdout + overlapPair.stderr);
      assert.match(overlapPair.stderr, /overlaps vendor/);

      git(worker, "config", "core.ignoreCase", "true");
      const caseOverlap = check({ "deps-dir": [`${goodDeps}:node_modules`, `${goodDeps}:Node_modules`] });
      assert.equal(caseOverlap.status, 2, caseOverlap.stdout + caseOverlap.stderr);
      assert.match(caseOverlap.stderr, /overlaps node_modules/);

      const caseCollideDeps = join(dir, "case-collide-deps");
      mkdirSync(join(caseCollideDeps, "PKG"), { recursive: true });
      mkdirSync(join(caseCollideDeps, "real", "deep"), { recursive: true });
      symlinkSync("real/deep", join(caseCollideDeps, "pkg"));
      symlinkSync("PKG/../../outside", join(caseCollideDeps, "alias"));
      const caseCollideRes = check({ "deps-dir": [`${caseCollideDeps}:node_modules`] });
      git(worker, "config", "core.ignoreCase", "false");
      assert.equal(caseCollideRes.status, 2, caseCollideRes.stdout + caseCollideRes.stderr);
      assert.match(caseCollideRes.stderr, /collides under core\.ignoreCase|symlink leaves store/);

      if (process.getuid?.() !== 0) {
        const unreadableDeps = join(dir, "unreadable-deps");
        mkdirSync(join(unreadableDeps, "locked"), { recursive: true });
        chmodSync(join(unreadableDeps, "locked"), 0o000);
        try {
          const unreadRes = check({ "deps-dir": [`${unreadableDeps}:node_modules`] });
          assert.equal(unreadRes.status, 2, unreadRes.stdout + unreadRes.stderr);
          assert.match(unreadRes.stderr, /--deps-dir read failed/);
        } finally {
          chmodSync(join(unreadableDeps, "locked"), 0o700);
        }
      }

      const exactCollision = check({ "deps-dir": [`${goodDeps}:other.txt`] });
      assert.equal(exactCollision.status, 2, exactCollision.stdout + exactCollision.stderr);
      assert.match(exactCollision.stderr, /collides with base tree entry/);

      const ancestorCollision = check({ "deps-dir": [`${goodDeps}:other.txt/node_modules`] });
      assert.equal(ancestorCollision.status, 2, ancestorCollision.stdout + ancestorCollision.stderr);
      assert.match(ancestorCollision.stderr, /collides with base tree entry/);

      const symlinkAncestorCollision = check({ "deps-dir": [`${goodDeps}:link.sh/node_modules`] });
      assert.equal(symlinkAncestorCollision.status, 2, symlinkAncestorCollision.stdout + symlinkAncestorCollision.stderr);
      assert.match(symlinkAncestorCollision.stderr, /collides with base tree entry/);

      assert.equal(existsSync(log), false);
    });

    test("rejects candidate symlinks escaping with or without --deps-dir and candidate-added deps collisions with a record", () => {
      write("lib.sh", GOOD);
      const chainDeps = join(dir, "chain-deps");
      mkdirSync(chainDeps);
      symlinkSync(".", join(chainDeps, "up"));
      symlinkSync("node_modules/up/../../outside", join(worker, "alias"));
      const chainRes = check({ "deps-dir": [`${chainDeps}:node_modules`] });
      assert.equal(chainRes.status, 1, chainRes.stdout + chainRes.stderr);
      assert.ok(chainRes.record.reasons.some((r) => r.startsWith("symlink-escape:")), chainRes.record.reasons.join("; "));
      assert.equal(chainRes.record.holdout.exit, "not run");
      assert.equal(chainRes.record.verify.exit, "not run");
      rmSync(join(worker, "alias"));

      const maskedDeps = join(dir, "masked-deps");
      mkdirSync(join(maskedDeps, "real", "deep"), { recursive: true });
      symlinkSync("real/deep", join(maskedDeps, "pkg"));
      symlinkSync("node_modules/pkg/../../../outside", join(worker, "alias"));
      const maskedRes = check({ "deps-dir": [`${maskedDeps}:node_modules`] });
      assert.equal(maskedRes.status, 1, maskedRes.stdout + maskedRes.stderr);
      assert.ok(maskedRes.record.reasons.some((r) => r.startsWith("symlink-escape:")), maskedRes.record.reasons.join("; "));
      assert.equal(maskedRes.record.holdout.exit, "not run");
      assert.equal(maskedRes.record.verify.exit, "not run");
      rmSync(join(worker, "alias"));

      git(worker, "config", "core.ignoreCase", "true");
      symlinkSync("real/deep", join(worker, "jump"));
      symlinkSync("node_modules/pkg/../../JUMP/../../outside", join(worker, "alias"));
      const exactMaskedRes = check({ "deps-dir": [`${maskedDeps}:node_modules`] });
      git(worker, "config", "core.ignoreCase", "false");
      assert.equal(exactMaskedRes.status, 1, exactMaskedRes.stdout + exactMaskedRes.stderr);
      assert.ok(exactMaskedRes.record.reasons.some((r) => r.startsWith("symlink-escape:")), exactMaskedRes.record.reasons.join("; "));
      assert.equal(exactMaskedRes.record.holdout.exit, "not run");
      assert.equal(exactMaskedRes.record.verify.exit, "not run");
      rmSync(join(worker, "alias"));
      rmSync(join(worker, "jump"));

      symlinkSync("node_modules/up/../../outside", join(worker, "base-link"));
      git(worker, "add", "base-link");
      git(worker, "commit", "-m", "chore: add base symlink");
      const newBase = git(worker, "rev-parse", "HEAD").trim();
      const inheritedStoreRes = check({ base: newBase, "deps-dir": [`${chainDeps}:node_modules`] });
      assert.equal(inheritedStoreRes.status, 2, inheritedStoreRes.stdout + inheritedStoreRes.stderr);
      assert.match(inheritedStoreRes.stderr, /leaves the tree at the base; unsupported/);
      git(worker, "reset", "--hard", base);
      write("lib.sh", GOOD);

      mkdirSync(join(worker, "vendor"), { recursive: true });
      write("vendor/injected.txt", "bad\n");
      const goodDeps = join(dir, "good-deps-reject");
      mkdirSync(goodDeps);
      writeFileSync(join(goodDeps, "ok.txt"), "ok\n");
      const candCol = check({ "deps-dir": [`${goodDeps}:vendor`] });
      assert.equal(candCol.status, 1, candCol.stdout + candCol.stderr);
      assert.ok(candCol.record.reasons.some((r) => r.includes("deps-collision: vendor/injected.txt")), candCol.record.reasons.join("; "));
      assert.equal(candCol.record.holdout.exit, "not run");
      assert.equal(candCol.record.verify.exit, "not run");
      assert.equal(existsSync(log), false);
    });

    test("does not wait for a background process that keeps the log open", () => {
      write("lib.sh", GOOD);
      const result = check({ verify: "sleep 20 & sh check.sh" });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.ok(result.seconds < 8, `took ${result.seconds}s`);
    });

    test("bounds a blocked Git call and launches no check", () => {
      write("lib.sh", GOOD);
      const bin = join(dir, "bin");
      mkdirSync(bin);
      const realGit = sh(dir, "sh", "-c", "command -v git").trim();
      writeFileSync(join(bin, "git"), `#!/bin/sh\nfor a; do [ "$a" = read-tree ] && exec sleep 30; done\nexec ${realGit} "$@"\n`);
      chmodSync(join(bin, "git"), 0o755);
      const result = check({ timeout: "2" }, { PATH: `${bin}:${process.env.PATH}` });
      assert.equal(result.status, 2);
      assert.ok(result.seconds < 8, `took ${result.seconds}s`);
      assert.equal(existsSync(log), false);
    });

    test("rejects a missing Holdout without running any check", () => {
      write("lib.sh", GOOD);
      const result = check({ holdout: join(dir, "absent.sh"), "holdout-sha256": "0".repeat(64) });
      assert.equal(result.status, 1);
      assert.deepEqual(result.record.reasons, ["holdout-missing"]);
      assert.equal(result.record.verify.exit, "not run");
      assert.equal(existsSync(log), false);
    });

    test("rejects a Holdout whose hash differs without running any check", () => {
      write("lib.sh", GOOD);
      const result = check({ "holdout-sha256": "f".repeat(64) });
      assert.equal(result.status, 1);
      assert.deepEqual(result.record.reasons, ["holdout-hash-mismatch"]);
      assert.equal(existsSync(log), false);
    });

    test("rejects a red Verify", () => {
      write("lib.sh", GOOD);
      const result = check({ verify: "exit 3" });
      assert.equal(result.status, 1);
      assert.deepEqual(result.record.reasons, ["verify-red: 3"]);
    });

    test("rejects a red Holdout", () => {
      write("lib.sh", "value() { echo 43; }\n");
      const result = check({ verify: "true" });
      assert.equal(result.status, 1);
      assert.deepEqual(result.record.reasons, ["holdout-red: 1"]);
    });

    test("kills a Verify process group that outlives the timeout", () => {
      write("lib.sh", GOOD);
      const result = check({ verify: "sleep 30 & wait", timeout: "1" });
      assert.equal(result.status, 1);
      assert.deepEqual(result.record.reasons, ["verify-timeout"]);
      assert.ok(result.seconds < 8, `took ${result.seconds}s`);
    });

    test("kills a Holdout process group that outlives the timeout", () => {
      write("lib.sh", GOOD);
      writeFileSync(holdout, "#!/bin/sh\nsleep 30 &\nwait\n");
      const result = check({ "holdout-sha256": sha(holdout), verify: "true", timeout: "1" });
      assert.equal(result.status, 1);
      assert.deepEqual(result.record.reasons, ["holdout-timeout"]);
      assert.ok(result.seconds < 8, `took ${result.seconds}s`);
    });

    test("refuses bad usage with exit 2", () => {
      assert.equal(check({ file: null }).status, 2);
      assert.equal(check({ file: ["../escape.sh"] }).status, 2);
      assert.equal(check({ "holdout-sha256": "abc" }).status, 2);
      assert.equal(check({ base: "deadbeef" }).status, 2);
      assert.equal(check({ timeout: "0" }).status, 2);
      assert.equal(check({ timeout: "3601" }).status, 2);
      assert.equal(run(["check", "--repo", worker]).status, 2);
      assert.equal(run(["nope"]).status, 2);
    });
  });

  describe("integrate and verify", () => {
    let accepted;
    beforeEach(() => {
      write("lib.sh", GOOD);
      const result = check();
      assert.equal(result.status, 0, result.stderr);
      accepted = result;
    });
    const head = () => git(parent, "rev-parse", "HEAD");
    const registryLines = () => (existsSync(registry) ? readFileSync(registry, "utf8").trim().split("\n").filter(Boolean) : []);
    const assertRefused = (result) => {
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.match(result.stdout, /^refuse /);
      assert.equal(head(), base);
      assert.deepEqual(registryLines(), []);
    };

    test("commits the record tree with the subject only, fast-forwards and logs it", () => {
      write("lib.sh", "value() { echo 99; }\n");
      write("other.txt", "late write\n");
      const result = integrate(accepted.recordPath);
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.equal(git(parent, "rev-parse", "HEAD^{tree}"), accepted.record.tree);
      assert.equal(git(parent, "rev-parse", "HEAD^"), base);
      assert.equal(git(parent, "log", "-1", "--format=%B"), SUBJECT);
      assert.equal(readFileSync(join(parent, "lib.sh"), "utf8"), GOOD);
      assert.equal(readFileSync(join(parent, "other.txt"), "utf8"), "keep\n");
      const [line] = registryLines();
      const entry = JSON.parse(line);
      assert.equal(entry.commit, head());
      assert.equal(entry.tree, accepted.record.tree);
      assert.equal(entry.record.sha256, sha(accepted.recordPath));
    });

    test("runs no repository hook", () => {
      const witness = join(dir, "hook-ran");
      for (const hook of ["post-merge", "reference-transaction", "post-checkout"]) {
        const path = join(parent, ".git", "hooks", hook);
        writeFileSync(path, `#!/bin/sh\ntouch ${witness}\n`);
        chmodSync(path, 0o755);
      }
      assert.equal(integrate(accepted.recordPath).status, 0);
      assert.equal(existsSync(witness), false);
    });

    test("takes the commit identity from the parent's own config", () => {
      git(parent, "config", "--unset", "user.email");
      git(parent, "config", "--unset", "user.name");
      const home = join(dir, "home");
      mkdirSync(home);
      writeFileSync(join(home, ".gitconfig"), "[user]\n\tname = p\n\temail = p@example.invalid\n");
      const result = run(["integrate", "--repo", parent, "--record", accepted.recordPath, "--registry", registry, "--message", SUBJECT], { HOME: home });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.equal(git(parent, "log", "-1", "--format=%an <%ae>"), "p <p@example.invalid>");
    });

    test("never overwrites an ignored parent file and leaves no registry line", () => {
      write(".gitignore", "config.local\nnode_modules/\n");
      write("out.txt", "candidate\n");
      const candidate = check({ file: ["lib.sh", ".gitignore", "out.txt"] });
      assert.equal(candidate.status, 0, candidate.stdout + candidate.stderr);
      write("out.txt", "parent data\n", parent);
      const result = integrate(candidate.recordPath);
      assert.equal(result.status, 2, result.stdout + result.stderr);
      assert.equal(readFileSync(join(parent, "out.txt"), "utf8"), "parent data\n");
      assert.equal(head(), base);
      assert.deepEqual(registryLines(), []);
    });

    test("keeps the registry line when the fast-forward fails after moving HEAD", () => {
      const bin = join(dir, "bin");
      mkdirSync(bin);
      const realGit = sh(dir, "sh", "-c", "command -v git").trim();
      writeFileSync(join(bin, "git"), `#!/bin/sh\nfor a; do [ "$a" = merge ] && { ${realGit} "$@"; exec sleep 30; }; done\nexec ${realGit} "$@"\n`);
      chmodSync(join(bin, "git"), 0o755);
      const result = run(["integrate", "--repo", parent, "--record", accepted.recordPath, "--registry", registry, "--message", SUBJECT, "--timeout", "2"], { PATH: `${bin}:${process.env.PATH}` });
      assert.equal(result.status, 2, result.stdout + result.stderr);
      assert.match(result.stderr, /registry line kept/);
      assert.notEqual(head(), base);
      assert.equal(registryLines().length, 1);
      const reconciled = verify(`${base}..HEAD`);
      assert.equal(reconciled.status, 0, reconciled.stdout);
      assert.match(reconciled.stdout, /^match s1 /m);
    });

    test("refuses a record marked rejected even with green checks", () => {
      const forged = JSON.parse(readFileSync(accepted.recordPath, "utf8"));
      writeFileSync(accepted.recordPath, JSON.stringify({ ...forged, verdict: "reject" }));
      assertRefused(integrate(accepted.recordPath));
    });

    test("refuses an unstaged change on a path the merge does not touch", () => {
      write("other.txt", "dirty\n", parent);
      assertRefused(integrate(accepted.recordPath));
    });

    test("refuses an untracked file in the parent checkout", () => {
      write("new.txt", "stray\n", parent);
      assertRefused(integrate(accepted.recordPath));
    });

    test("refuses when the parent branch has advanced", () => {
      write("other.txt", "moved\n", parent);
      git(parent, "commit", "-qam", "chore: advance");
      const advanced = head();
      const result = integrate(accepted.recordPath);
      assert.equal(result.status, 1);
      assert.equal(head(), advanced);
      assert.deepEqual(registryLines(), []);
    });

    test("refuses a rejected record and a diagnostic record", () => {
      write("other.txt", "changed\n");
      assertRefused(integrate(check().recordPath));
      write("other.txt", "keep\n");
      assertRefused(integrate(check({ diagnostic: true }).recordPath));
    });

    test("verify matches the integrated commit and lists parent-authored ones", () => {
      assert.equal(integrate(accepted.recordPath).status, 0);
      const integrated = head();
      write("other.txt", "sota slice\n", parent);
      git(parent, "commit", "-qam", "fix(other): sota slice");
      const result = verify(`${base}..HEAD`);
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.match(result.stdout, new RegExp(`^match s1 ${integrated}$`, "m"));
      assert.match(result.stdout, new RegExp(`^parent-authored ${head()}$`, "m"));
    });

    test("verify reconciles every slice of the run on the run range", () => {
      assert.equal(integrate(accepted.recordPath).status, 0);
      const first = head();
      worker = join(dir, "worker2");
      git(parent, "worktree", "add", "-q", "--detach", worker, first);
      write("other.txt", "second slice\n");
      const second = check({ slice: "s2", base: first, file: ["other.txt"] });
      assert.equal(second.status, 0, second.stdout + second.stderr);
      assert.equal(integrate(second.recordPath).status, 0);
      const result = verify(`${base}..HEAD`);
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.match(result.stdout, new RegExp(`^match s1 ${first}$`, "m"));
      assert.match(result.stdout, new RegExp(`^match s2 ${head()}$`, "m"));
      assert.doesNotMatch(result.stdout, /parent-authored|mismatch/);
      const delta = verify(`${first}..HEAD`);
      assert.equal(delta.status, 1);
      assert.match(delta.stdout, /not in/);
    });

    test("verify rejects a registered commit outside the range", () => {
      assert.equal(integrate(accepted.recordPath).status, 0);
      const result = verify("HEAD..HEAD");
      assert.equal(result.status, 1);
      assert.match(result.stdout, /not in/);
    });

    const forge = (commit) => {
      const entry = JSON.parse(registryLines()[0]);
      writeFileSync(registry, `${JSON.stringify({ ...entry, commit })}\n`);
    };
    const commitTree = (tree, parentSha) => git(parent, "commit-tree", tree, "-p", parentSha, "-m", "forged");

    test("verify rejects a stale tree", () => {
      assert.equal(integrate(accepted.recordPath).status, 0);
      const forged = commitTree(git(parent, "rev-parse", `${base}^{tree}`), base);
      forge(forged);
      const result = verify(`${base}..${forged}`);
      assert.equal(result.status, 1);
      assert.match(result.stdout, /tree/);
    });

    test("verify rejects the same tree on another base", () => {
      assert.equal(integrate(accepted.recordPath).status, 0);
      const other = commitTree(git(parent, "rev-parse", `${base}^{tree}`), base);
      const forged = commitTree(accepted.record.tree, other);
      forge(forged);
      const result = verify(`${base}..${forged}`);
      assert.equal(result.status, 1);
      assert.match(result.stdout, /parent/);
    });

    test("verify rejects an altered record", () => {
      assert.equal(integrate(accepted.recordPath).status, 0);
      appendFileSync(accepted.recordPath, " ");
      const result = verify(`${base}..HEAD`);
      assert.equal(result.status, 1);
      assert.match(result.stdout, /record missing or altered/);
    });

    test("verify rejects an altered contract", () => {
      assert.equal(integrate(accepted.recordPath).status, 0);
      appendFileSync(join(dir, "contract.md"), "Forbidden: nothing\n");
      const result = verify(`${base}..HEAD`);
      assert.equal(result.status, 1);
      assert.match(result.stdout, /contract missing or altered/);
    });

    test("verify rejects a registry entry that points to a rejected record", () => {
      assert.equal(integrate(accepted.recordPath).status, 0);
      const rejected = check({ verify: "exit 3" });
      assert.equal(rejected.status, 1);
      const entry = JSON.parse(registryLines()[0]);
      writeFileSync(registry, `${JSON.stringify({ ...entry, record: { path: rejected.recordPath, sha256: sha(rejected.recordPath) } })}\n`);
      const result = verify(`${base}..HEAD`);
      assert.equal(result.status, 1);
      assert.match(result.stdout, /not an accepted parent record/);
    });

    test("preflight names stale resolved contracts", () => {
      const files = ["orchestration.md", "review.md", "review-spec-hunter.md"].map((name) => join(dir, name));
      for (const file of files) writeFileSync(file, "Uses local-candidate-check protocol: 1.\n");
      assert.equal(run(["preflight", ...files.flatMap((file) => ["--file", file])]).status, 0);
      writeFileSync(files[1], "Uses local-candidate-check.\n");
      const result = run(["preflight", ...files.flatMap((file) => ["--file", file])]);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, `stale ${files[1]}\n`);
      writeFileSync(files[1], "Uses local-candidate-check protocol: 10.\n");
      assert.equal(run(["preflight", ...files.flatMap((file) => ["--file", file])]).stdout, `stale ${files[1]}\n`);
    });

    test("refuses a registry or a record inside the parent checkout", () => {
      const inRegistry = run(["integrate", "--repo", parent, "--record", accepted.recordPath, "--registry", join(parent, "registry.jsonl"), "--message", SUBJECT]);
      assert.equal(inRegistry.status, 2, inRegistry.stdout + inRegistry.stderr);
      assert.match(inRegistry.stderr, /--registry must live outside the checkout/);
      mkdirSync(join(parent, "records"));
      const copy = join(parent, "records", "record.json");
      copyFileSync(accepted.recordPath, copy);
      const inRecord = integrate(copy);
      assert.equal(inRecord.status, 2, inRecord.stdout + inRecord.stderr);
      assert.match(inRecord.stderr, /--record must live outside the checkout/);
      const inWorker = run(["integrate", "--repo", parent, "--record", accepted.recordPath, "--registry", join(worker, "registry.jsonl"), "--message", SUBJECT]);
      assert.equal(inWorker.status, 2, inWorker.stdout + inWorker.stderr);
      assert.match(inWorker.stderr, /--registry must live outside the checkout/);
      assert.equal(head(), base);
    });

    test("refuses a contract altered since the check", () => {
      appendFileSync(join(dir, "contract.md"), "Forbidden: nothing\n");
      const result = integrate(accepted.recordPath);
      assertRefused(result);
      assert.match(result.stdout, /contract .* altered/);
    });

    test("fails on a timed-out tree lookup instead of refusing", () => {
      const bin = join(dir, "bin");
      mkdirSync(bin);
      const realGit = sh(dir, "sh", "-c", "command -v git").trim();
      writeFileSync(join(bin, "git"), `#!/bin/sh\nfor a; do [ "$a" = cat-file ] && exec sleep 30; done\nexec ${realGit} "$@"\n`);
      chmodSync(join(bin, "git"), 0o755);
      const args = ["integrate", "--repo", parent, "--record", accepted.recordPath, "--registry", registry, "--message", SUBJECT, "--timeout", "2"];
      const result = run(args, { PATH: `${bin}:${process.env.PATH}` });
      assert.equal(result.status, 2, result.stdout + result.stderr);
      assert.match(result.stderr, /timed out/);
      assert.equal(head(), base);
      assert.deepEqual(registryLines(), []);
    });

    test("ignores environment-injected identity config", () => {
      const env = {
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: "user.name",
        GIT_CONFIG_VALUE_0: "injected",
        GIT_CONFIG_PARAMETERS: "'user.email'='injected@example.invalid'",
        GIT_AUTHOR_NAME: "injected",
      };
      const result = run(["integrate", "--repo", parent, "--record", accepted.recordPath, "--registry", registry, "--message", SUBJECT], env);
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.equal(git(parent, "log", "-1", "--format=%an <%ae>|%cn <%ce>"), "t <t@example.invalid>|t <t@example.invalid>");
    });

    test("verify refuses a registry or a record inside a checkout", () => {
      assert.equal(integrate(accepted.recordPath).status, 0);
      const inside = join(worker, "registry.jsonl");
      copyFileSync(registry, inside);
      const result = run(["verify", "--repo", parent, "--range", `${base}..HEAD`, "--registry", inside]);
      assert.equal(result.status, 2, result.stdout + result.stderr);
      assert.match(result.stderr, /--registry must live outside the checkout/);
      const record = join(worker, "record.json");
      copyFileSync(accepted.recordPath, record);
      const entry = JSON.parse(registryLines()[0]);
      writeFileSync(registry, `${JSON.stringify({ ...entry, record: { path: record, sha256: sha(record) } })}\n`);
      const moved = verify(`${base}..HEAD`);
      assert.equal(moved.status, 1, moved.stdout + moved.stderr);
      assert.match(moved.stdout, /record inside a checkout/);
    });

    test("verify checks and reads the registry under one name", () => {
      assert.equal(integrate(accepted.recordPath).status, 0);
      mkdirSync(join(worker, "sub"));
      copyFileSync(registry, join(worker, "registry.jsonl"));
      symlinkSync(join(worker, "sub"), join(dir, "state", "current"));
      rmSync(registry);
      const result = run(["verify", "--repo", parent, "--range", `${base}..HEAD`, "--registry", join(dir, "state", "current") + "/../registry.jsonl"]);
      assert.equal(result.status, 2, result.stdout + result.stderr);
      assert.match(result.stderr, /--registry must live outside the checkout/);
      copyFileSync(join(worker, "registry.jsonl"), registry);
      copyFileSync(accepted.recordPath, join(worker, "record.json"));
      const entry = JSON.parse(registryLines()[0]);
      const viaLink = join(dir, "state", "current") + "/../record.json";
      writeFileSync(registry, `${JSON.stringify({ ...entry, record: { path: viaLink, sha256: sha(accepted.recordPath) } })}\n`);
      const record = verify(`${base}..HEAD`);
      assert.equal(record.status, 1, record.stdout + record.stderr);
      assert.match(record.stdout, /record inside a checkout/);
    });

    test("verify refuses a missing registry with exit 2", () => {
      assert.equal(verify(`${base}..HEAD`).status, 2);
    });

    test("integrate and verify refuse hand-crafted partial or schema-invalid accept records", () => {
      assert.equal(integrate(accepted.recordPath).status, 0);
      const validEntry = JSON.parse(registryLines()[0]);
      const baseRecord = JSON.parse(readFileSync(accepted.recordPath, "utf8"));
      const mutations = [
        ["prose-reasons", { ...baseRecord, reasons: ["manual check ok"] }],
        ["missing-holdout", { ...baseRecord, holdout: undefined }],
        ["missing-verify", { ...baseRecord, verify: undefined }],
        ["holdout-hash-mismatch", { ...baseRecord, holdout: { ...baseRecord.holdout, expectedSha256: "0".repeat(64) } }],
        ["holdout-bad-hex", { ...baseRecord, holdout: { ...baseRecord.holdout, sha256: "not-hex", expectedSha256: "not-hex" } }],
        ["holdout-timeout", { ...baseRecord, holdout: { ...baseRecord.holdout, timedOut: true } }],
        ["verify-timeout", { ...baseRecord, verify: { ...baseRecord.verify, timedOut: true } }],
        ["verify-empty-cmd", { ...baseRecord, verify: { ...baseRecord.verify, command: "   " } }],
        ["bad-base-oid", { ...baseRecord, base: "abc1234" }],
        ["bad-tree-oid", { ...baseRecord, tree: "HEAD" }],
        ["empty-files", { ...baseRecord, files: [], changed: [] }],
        ["too-many-files", { ...baseRecord, files: ["a.sh", "b.sh", "c.sh", "lib.sh"] }],
        ["out-of-slice-changed", { ...baseRecord, changed: ["lib.sh", "other.txt"] }],
        ["duplicate-changed", { ...baseRecord, changed: ["lib.sh", "lib.sh"] }],
        ["relative-contract-path", { ...baseRecord, contract: { ...baseRecord.contract, path: "contract.md" } }],
        ["bad-contract-sha", { ...baseRecord, contract: { ...baseRecord.contract, sha256: "short" } }],
      ];
      for (const [name, mutated] of mutations) {
        const forgedPath = join(dir, "state", `forged-${name}.json`);
        writeFileSync(forgedPath, `${JSON.stringify(mutated, null, 2)}\n`);
        const intRes = integrate(forgedPath);
        assert.equal(intRes.status, 1, `${name} integrate should refuse: ${intRes.stdout}${intRes.stderr}`);
        assert.match(intRes.stdout, /not an accepted parent record/);
        writeFileSync(
          registry,
          `${JSON.stringify({ ...validEntry, record: { path: forgedPath, sha256: sha(forgedPath) } })}\n`,
        );
        const verRes = verify(`${base}..HEAD`);
        assert.equal(verRes.status, 1, `${name} verify should flag mismatch: ${verRes.stdout}${verRes.stderr}`);
        assert.match(verRes.stdout, /not an accepted parent record/);
      }
    });

    test("verify flags mismatch when commit tree diff disagrees with record.files or record.changed", () => {
      write("lib.sh", GOOD, parent);
      write("other.txt", "sneaky out-of-slice edit\n", parent);
      git(parent, "add", "lib.sh", "other.txt");
      git(parent, "commit", "-qm", "feat: sneaky commit");
      const sneakyCommit = git(parent, "rev-parse", "HEAD");
      const sneakyTree = git(parent, "rev-parse", `${sneakyCommit}^{tree}`);
      const baseRecord = JSON.parse(readFileSync(accepted.recordPath, "utf8"));
      const forgedRecord = {
        ...baseRecord,
        base,
        tree: sneakyTree,
        files: ["lib.sh"],
        changed: ["lib.sh"],
      };
      const forgedPath = join(dir, "state", "forged-tree-diff.json");
      writeFileSync(forgedPath, `${JSON.stringify(forgedRecord, null, 2)}\n`);
      writeFileSync(
        registry,
        `${JSON.stringify({
          commit: sneakyCommit,
          base,
          tree: sneakyTree,
          slice: forgedRecord.slice,
          contract: { path: forgedRecord.contract.path, sha256: forgedRecord.contract.sha256 },
          record: { path: forgedPath, sha256: sha(forgedPath) },
        })}\n`,
      );
      const res = verify(`${base}..HEAD`);
      assert.equal(res.status, 1, res.stdout + res.stderr);
      assert.match(res.stdout, /changed paths disagree with record files\/changed/);

      const underReportedPath = join(dir, "state", "forged-underreport.json");
      writeFileSync(
        underReportedPath,
        `${JSON.stringify({ ...forgedRecord, files: ["lib.sh", "other.txt"], changed: ["lib.sh"] }, null, 2)}\n`,
      );
      writeFileSync(
        registry,
        `${JSON.stringify({
          commit: sneakyCommit,
          base,
          tree: sneakyTree,
          slice: forgedRecord.slice,
          contract: { path: forgedRecord.contract.path, sha256: forgedRecord.contract.sha256 },
          record: { path: underReportedPath, sha256: sha(underReportedPath) },
        })}\n`,
      );
      const res2 = verify(`${base}..HEAD`);
      assert.equal(res2.status, 1, res2.stdout + res2.stderr);
      assert.match(res2.stdout, /changed paths disagree with record files\/changed/);
    });

    test("verify refuses registry entries with missing or mismatched contract.path", () => {
      assert.equal(integrate(accepted.recordPath).status, 0);
      const validEntry = JSON.parse(registryLines()[0]);
      const altContract = join(dir, "state", "other-contract.md");
      copyFileSync(validEntry.contract.path, altContract);

      const missingPathEntry = {
        ...validEntry,
        contract: { sha256: validEntry.contract.sha256 },
      };
      writeFileSync(registry, `${JSON.stringify(missingPathEntry)}\n`);
      const missingRes = verify(`${base}..HEAD`);
      assert.equal(missingRes.status, 1, missingRes.stdout + missingRes.stderr);
      assert.match(missingRes.stdout, /contract missing or altered/);

      const mismatchedPathEntry = {
        ...validEntry,
        contract: { path: altContract, sha256: validEntry.contract.sha256 },
      };
      writeFileSync(registry, `${JSON.stringify(mismatchedPathEntry)}\n`);
      const mismatchRes = verify(`${base}..HEAD`);
      assert.equal(mismatchRes.status, 1, mismatchRes.stdout + mismatchRes.stderr);
      assert.match(mismatchRes.stdout, /contract missing or altered/);
    });
  });
});
