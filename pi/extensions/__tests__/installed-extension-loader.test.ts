import { describe, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, closeSync, constants, copyFileSync, existsSync, mkdtempSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../../..");
const piLookup = spawnSync("which", ["pi"], { encoding: "utf8" });
const piLauncher = piLookup.status === 0 ? piLookup.stdout.trim() : "";
const piPackageName = "@earendil-works/pi-coding-agent";
const pinnedPackageRoot = join(root, "pi/node_modules", piPackageName);
const repositoryExtensions = [
	"no-comments.ts",
	"qwen4-tool-loop-guard.ts",
	"pr-body.ts",
	"prefer-ipv4-dns.ts",
];

function isScript(file: string) {
	const fd = openSync(file, "r");
	const head = Buffer.alloc(2);
	readSync(fd, head, 0, 2, 0);
	closeSync(fd);
	return head.toString() === "#!";
}

function resolveCompiledRuntime(piLauncher: string) {
	const packageRoot = dirname(realpathSync(piLauncher));
	const manifestPath = join(packageRoot, "package.json");
	const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : undefined;
	if (manifest?.name !== piPackageName) throw new Error("unable to resolve active Pi runtime");
	const versionRun = spawnSync(piLauncher, ["--version"], { encoding: "utf8" });
	if (versionRun.status !== 0) throw new Error("unable to resolve active Pi runtime");
	return { ...resolvePinnedRuntime(), packageVersion: manifest.version as string, activePiVersion: versionRun.stdout.trim() };
}

function expectMatchingVersions({ activePiVersion, packageVersion }: { activePiVersion: string; packageVersion: string }) {
	expect(activePiVersion).toBe(packageVersion);
}

function resolveActiveTargets(piLauncher: string) {
	// Bun prepends node_modules/.bin. Its pi link already points at the
	// Node CLI, where the first JavaScript import can be a shell command.
	const cli = /\/dist\/(?:bundle\/)?cli\.js$/;
	const direct = realpathSync(piLauncher);
	if (cli.test(direct)) return resolveNodeTargets(piLauncher, direct);
	const launcherTrace = spawnSync("bash", ["-x", piLauncher, "--version"], { encoding: "utf8" });
	const activeExec = launcherTrace.stderr.match(/\+ exec (\S+) (\S+\/dist\/(?:bundle\/)?cli\.js) --version/);
	if (launcherTrace.status === 0 && activeExec) {
		return { activeNode: activeExec[1], activeCli: activeExec[2], version: launcherTrace.stdout.trim() };
	}
	if (launcherTrace.status === 0 && /^\+ exec asdf exec pi --version$/m.test(launcherTrace.stderr)) {
		const asdfPi = spawnSync("asdf", ["which", "pi"], { encoding: "utf8" });
		const asdfNode = spawnSync("asdf", ["which", "node"], { encoding: "utf8" });
		if (asdfPi.status !== 0 || asdfNode.status !== 0) throw new Error("unable to resolve active Pi runtime");
		return { activeNode: asdfNode.stdout.trim(), activeCli: realpathSync(asdfPi.stdout.trim()), version: launcherTrace.stdout.trim() };
	}
	const managedReleaseExec = launcherTrace.stderr.match(/^\+ exec (\S+) --version$/m);
	const linkedCli = realpathSync(launcherTrace.status === 0 && managedReleaseExec ? managedReleaseExec[1] : piLauncher);
	if (!cli.test(linkedCli)) throw new Error("unable to resolve active Pi runtime");
	return resolveNodeTargets(piLauncher, linkedCli);
}

function resolveNodeTargets(piLauncher: string, linkedCli: string) {
	const nodeLookup = spawnSync("which", ["node"], { encoding: "utf8" });
	if (nodeLookup.status !== 0) throw new Error("unable to resolve active Pi runtime");
	const versionRun = spawnSync(piLauncher, ["--version"], { encoding: "utf8" });
	if (versionRun.status !== 0) throw new Error("unable to resolve active Pi runtime");
	return { activeNode: nodeLookup.stdout.trim(), activeCli: linkedCli, version: versionRun.stdout.trim() };
}

function runtimeAt(activeNode: string, packageRoot: string) {
	return {
		activeNodePath: realpathSync(activeNode),
		loaderPath: join(packageRoot, "dist/core/extensions/loader.js"),
		packageVersion: JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8")).version as string,
	};
}

function resolveInstalledRuntime(launcher = piLauncher) {
	if (!isScript(realpathSync(launcher))) return resolveCompiledRuntime(launcher);
	const { activeNode, activeCli, version } = resolveActiveTargets(launcher);
	let packageRoot = dirname(realpathSync(activeCli));
	while (!existsSync(join(packageRoot, "package.json")) && dirname(packageRoot) !== packageRoot) packageRoot = dirname(packageRoot);
	return { ...runtimeAt(activeNode, packageRoot), activePiVersion: version };
}

function resolvePinnedRuntime() {
	const nodeLookup = spawnSync("which", ["node"], { encoding: "utf8" });
	if (nodeLookup.status !== 0) throw new Error("unable to resolve node for the pinned Pi runtime");
	return runtimeAt(nodeLookup.stdout.trim(), pinnedPackageRoot);
}

function loadWithNode(activeNodePath: string, loaderPath: string, paths: string[]) {
	const source = `import { loadExtensions } from ${JSON.stringify(loaderPath)}; const result = await loadExtensions(${JSON.stringify(paths)}, ${JSON.stringify(root)}); console.log(JSON.stringify({ loaded: result.extensions.map((item) => item.path), errors: result.errors }));`;
	return JSON.parse(execFileSync(activeNodePath, ["--input-type=module", "-e", source], { encoding: "utf8" }));
}

describe("installed Pi extension loader", () => {
	test("a linked Node CLI is never interpreted by a shell", () => {
		const dir = mkdtempSync(join(tmpdir(), "etabli-pi-node-"));
		const entry = join(dir, "dist/bundle/cli.js");
		const launcher = join(dir, "pi");
		const marker = join(dir, "shell-started");
		const previous = process.env.BASH_ENV;
		try {
			mkdirSync(dirname(entry), { recursive: true });
			writeFileSync(entry, "#!/usr/bin/env node\nconsole.log('1.5.2');\n", { mode: 0o755 });
			symlinkSync(entry, launcher);
			process.env.BASH_ENV = join(dir, "mark.sh");
			writeFileSync(process.env.BASH_ENV, 'touch "$(dirname "$BASH_ENV")/shell-started"\n');
			const target = resolveActiveTargets(launcher);
			expect(target.activeCli).toBe(realpathSync(entry));
			expect(target.version).toBe("1.5.2");
			expect(existsSync(marker)).toBe(false);
		} finally {
			if (previous === undefined) delete process.env.BASH_ENV;
			else process.env.BASH_ENV = previous;
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("reproduces the logical-path failure and loads every extension with the managed layout", () => {
		const { activeNodePath, loaderPath, packageVersion } = piLauncher ? resolveInstalledRuntime() : resolvePinnedRuntime();
		const cwd = mkdtempSync(join(tmpdir(), "etabli-pi-loader-"));
		try {
			const agent = join(cwd, ".pi/agent");
			const extensions = join(agent, "extensions");
			mkdirSync(agent, { recursive: true });
			symlinkSync(join(root, "scripts"), join(cwd, ".pi/scripts"));
			symlinkSync(join(root, "workflow"), join(cwd, ".pi/workflow"));
			symlinkSync(join(root, "pi/extensions"), extensions);

			const baseline = join(cwd, "baseline/.pi/agent/extensions");
			mkdirSync(baseline, { recursive: true });
			writeFileSync(join(baseline, "broken.ts"), 'import "../../scripts/lib/missing-module.mjs"; export default function () {}\n');
			const baselineResult = loadWithNode(activeNodePath, loaderPath, [join(baseline, "broken.ts")]);
			expect(baselineResult.loaded).toEqual([]);
			expect(baselineResult.errors).toHaveLength(1);
			expect(baselineResult.errors.map((item: { path: string }) => item.path.split("/").at(-1))).toEqual(["broken.ts"]);

			const installedPaths = repositoryExtensions.map((name) => join(extensions, name));
			const result = loadWithNode(activeNodePath, loaderPath, installedPaths);
			expect(result.errors).toEqual([]);
			expect(result.loaded.sort()).toEqual(installedPaths.sort());
			expect(installedPaths).toHaveLength(repositoryExtensions.length);
			expect(packageVersion).toMatch(/^\d+\.\d+\.\d+$/);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}, 60000);

	test.skipIf(!piLauncher)("the pi launcher runs the version of the runtime it resolves to", () => {
		expectMatchingVersions(resolveInstalledRuntime());
	}, 60000);

	describe("compiled launcher fixtures", () => {
		function compiledLauncher(manifest: object, binary = process.execPath) {
			const dir = mkdtempSync(join(tmpdir(), "etabli-pi-launcher-"));
			const launcher = join(dir, "pi");
			copyFileSync(binary, launcher, constants.COPYFILE_FICLONE);
			chmodSync(launcher, 0o755);
			writeFileSync(join(dir, "package.json"), JSON.stringify(manifest));
			return { dir, launcher };
		}

		test("rejects a compiled launcher whose sibling package is not Pi", () => {
			const { dir, launcher } = compiledLauncher({ name: "other-cli", version: "1.5.2" });
			try {
				expect(() => resolveInstalledRuntime(launcher)).toThrow("unable to resolve active Pi runtime");
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		});

		test("reports a compiled launcher whose version differs from its package", () => {
			const { dir, launcher } = compiledLauncher({ name: piPackageName, version: "0.0.1" });
			try {
				const runtime = resolveInstalledRuntime(launcher);
				expect(runtime.packageVersion).toBe("0.0.1");
				expect(() => expectMatchingVersions(runtime)).toThrow();
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		});

		test("accepts a compiled launcher whose version matches its package", () => {
			const { dir, launcher } = compiledLauncher({ name: piPackageName, version: Bun.version });
			try {
				expectMatchingVersions(resolveInstalledRuntime(launcher));
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		});

		test("rejects a compiled launcher whose --version fails", () => {
			const { dir, launcher } = compiledLauncher({ name: piPackageName, version: "1.5.2" }, "/usr/bin/false");
			try {
				expect(() => resolveInstalledRuntime(launcher)).toThrow("unable to resolve active Pi runtime");
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		});

		test("still rejects a script launcher without a Pi cli.js", () => {
			const dir = mkdtempSync(join(tmpdir(), "etabli-pi-launcher-"));
			const launcher = join(dir, "pi");
			writeFileSync(launcher, "#!/bin/sh\necho 1.5.2\n");
			chmodSync(launcher, 0o755);
			try {
				expect(() => resolveInstalledRuntime(launcher)).toThrow("unable to resolve active Pi runtime");
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		});
	});
});
