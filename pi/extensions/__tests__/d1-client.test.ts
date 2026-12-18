import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	D1_BREAKER_SYMBOL,
	D1_DEFAULT_MAX_STATE_CHARS,
	D1_LOOP_QUESTION,
	D1_STATE_HEADER,
	clampTimeoutMs,
	classifyLoopState,
	clipMiddle,
	formatLoopState,
	getD1BreakerState,
	isWorkOrgRepo,
	resetD1Breaker,
	resolveD1Config,
	sanitizeArgs,
	sanitizeText,
} from "../../../workflow/runtime/d1-client.mjs";

const SAMPLE_ENTRIES = [
	{ turn: 1, tool: "read", args: '{"path":"src/a.ts"}', isError: false, out: "ok" },
	{ turn: 2, tool: "bash", args: '{"command":"bun test"}', isError: true, out: "FAIL 1" },
];

function systemOneResponse(choice: string, probability: number, confidence = probability): Response {
	const other = Number(((1 - probability) / 2).toFixed(4));
	const probabilities: Record<string, number> = {
		progressing: other,
		spinning: other,
		blocked_external: other,
	};
	probabilities[choice] = probability;
	return new Response(
		JSON.stringify({
			answers: {
				loop_state: {
					type: "choice",
					choice,
					confidence,
					probabilities,
				},
			},
		}),
		{ status: 200, headers: { "Content-Type": "application/json" } },
	);
}

describe("d1-client config resolution", () => {
	let tempRoot: string;

	beforeEach(() => {
		tempRoot = mkdtempSync(join(tmpdir(), "d1-client-test-"));
		resetD1Breaker();
	});

	afterEach(() => {
		rmSync(tempRoot, { recursive: true, force: true });
		resetD1Breaker();
	});

	test("returns null when disabled by PI_D1_DISABLED=1 or PI_D1_NUDGE=0", () => {
		const baseEnv = {
			CLEF_LOCAL_BASE_URL: "http://127.0.0.1:8098/v1",
			CLEF_LOCAL_API_KEY: "secret-key",
		};
		expect(resolveD1Config({ env: { ...baseEnv, PI_D1_DISABLED: "1" }, homeDir: tempRoot })).toBeNull();
		expect(resolveD1Config({ env: { ...baseEnv, PI_D1_NUDGE: "0" }, homeDir: tempRoot })).toBeNull();
	});

	test("prefers CLEF_LOCAL env vars over models.json and joins /v1/systemone without doubling /v1", () => {
		const agentDir = join(tempRoot, ".pi", "agent");
		mkdirSync(agentDir, { recursive: true });
		writeFileSync(
			join(agentDir, "models.json"),
			JSON.stringify({
				providers: {
					"clef-local": {
						baseUrl: "http://fallback.invalid:8098/v1",
						apiKey: "fallback-key",
					},
				},
			}),
		);
		const cfg = resolveD1Config({
			env: {
				CLEF_LOCAL_BASE_URL: "http://127.0.0.1:8098/v1///",
				CLEF_LOCAL_API_KEY: "$MY_CLEF_TOKEN",
				MY_CLEF_TOKEN: "resolved-env-token",
			},
			homeDir: tempRoot,
		});
		expect(cfg).toEqual({
			baseUrl: "http://127.0.0.1:8098/v1///",
			endpoint: "http://127.0.0.1:8098/v1/systemone",
			apiKey: "resolved-env-token",
			model: "d1-2b",
		});
	});

	test("reads models.json dynamically at call time via PI_CODING_AGENT_DIR and supports ${VAR}", () => {
		const dirA = join(tempRoot, "agent-a");
		const dirB = join(tempRoot, "agent-b");
		mkdirSync(dirA, { recursive: true });
		mkdirSync(dirB, { recursive: true });
		writeFileSync(
			join(dirA, "models.json"),
			JSON.stringify({
				providers: {
					"clef-local": {
						baseUrl: "http://host-a.local:8098/v1",
						apiKey: "${CLEF_KEY_A}",
						models: [{ id: "d1-2b" }],
					},
				},
			}),
		);
		writeFileSync(
			join(dirB, "models.json"),
			JSON.stringify({
				providers: {
					"clef-local": {
						baseUrl: "https://host-b.local:8443/v1",
						apiKey: "literal-key-b",
						models: [{ id: "d1-2b" }],
					},
				},
			}),
		);
		const cfgA = resolveD1Config({
			env: { PI_CODING_AGENT_DIR: dirA, CLEF_KEY_A: "token-a" },
			homeDir: tempRoot,
		});
		const cfgB = resolveD1Config({
			env: { PI_CODING_AGENT_DIR: dirB },
			homeDir: tempRoot,
		});
		expect(cfgA?.endpoint).toBe("http://host-a.local:8098/v1/systemone");
		expect(cfgA?.apiKey).toBe("token-a");
		expect(cfgB?.endpoint).toBe("https://host-b.local:8443/v1/systemone");
		expect(cfgB?.apiKey).toBe("literal-key-b");
	});

	test("refuses !command secrets and non-http(s) baseUrl", () => {
		const agentDir = join(tempRoot, ".pi", "agent");
		mkdirSync(agentDir, { recursive: true });
		writeFileSync(
			join(agentDir, "models.json"),
			JSON.stringify({
				providers: {
					"clef-local": {
						baseUrl: "http://127.0.0.1:8098/v1",
						apiKey: "!echo should-never-run",
					},
				},
			}),
		);
		expect(resolveD1Config({ env: {}, homeDir: tempRoot })).toBeNull();
		expect(
			resolveD1Config({
				env: {
					CLEF_LOCAL_BASE_URL: "file:///etc/passwd",
					CLEF_LOCAL_API_KEY: "valid-key",
				},
				homeDir: tempRoot,
			}),
		).toBeNull();
		expect(
			resolveD1Config({
				env: {
					CLEF_LOCAL_BASE_URL: "http://127.0.0.1:8098/v1",
					CLEF_LOCAL_API_KEY: "!cat /etc/passwd",
				},
				homeDir: tempRoot,
			}),
		).toBeNull();
	});

	test("returns null inside work-org repos and linked worktrees even when clef-local is configured", () => {
		const workOrgsFile = join(tempRoot, "work-orgs");
		writeFileSync(workOrgsFile, "acme-corp\n");
		const repo = join(tempRoot, "work-repo");
		mkdirSync(join(repo, ".git"), { recursive: true });
		writeFileSync(join(repo, ".git", "config"), '[remote "origin"]\n\turl = git@github.com:acme-corp/service.git\n');
		const linkedWt = join(tempRoot, "linked-wt");
		const wtGitDir = join(repo, ".git", "worktrees", "wt1");
		mkdirSync(wtGitDir, { recursive: true });
		writeFileSync(join(wtGitDir, "commondir"), "../..\n");
		mkdirSync(linkedWt, { recursive: true });
		writeFileSync(join(linkedWt, ".git"), `gitdir: ${wtGitDir}\n`);
		const personalRepo = join(tempRoot, "personal-repo");
		mkdirSync(join(personalRepo, ".git"), { recursive: true });
		writeFileSync(join(personalRepo, ".git", "config"), '[remote "origin"]\n\turl = git@github.com:personal-user/app.git\n');
		const uppercaseQuotedRepo = join(tempRoot, "upper-quoted-repo");
		mkdirSync(join(uppercaseQuotedRepo, ".git"), { recursive: true });
		writeFileSync(
			join(uppercaseQuotedRepo, ".git", "config"),
			'[remote "origin"]\n\tURL = "git@github.com:acme-corp/proj.git" # work\n',
		);
		const includedCfg = join(tempRoot, "included-remote.gitconfig");
		writeFileSync(includedCfg, '[remote "origin"]\n\turl = https://github.com/acme-corp/included.git\n');
		const includeRepo = join(tempRoot, "include-repo");
		mkdirSync(join(includeRepo, ".git"), { recursive: true });
		writeFileSync(join(includeRepo, ".git", "config"), `[include]\n\tpath = ${includedCfg}\n`);
		const brokenPointerRepo = join(tempRoot, "broken-git-pointer");
		mkdirSync(brokenPointerRepo, { recursive: true });
		writeFileSync(join(brokenPointerRepo, ".git"), "not-a-gitdir-line\n");
		const missingConfigRepo = join(tempRoot, "missing-git-config");
		mkdirSync(join(missingConfigRepo, ".git"), { recursive: true });
		const dirCommondirRepo = join(tempRoot, "dir-commondir-repo");
		mkdirSync(join(dirCommondirRepo, ".git", "commondir"), { recursive: true });
		writeFileSync(
			join(dirCommondirRepo, ".git", "config"),
			'[remote "origin"]\n\turl = git@github.com:personal-user/app.git\n',
		);
		const nonRepoDir = join(tempRoot, "not-a-repo");
		mkdirSync(nonRepoDir, { recursive: true });

		const env = {
			CLEF_LOCAL_BASE_URL: "http://127.0.0.1:8098/v1",
			CLEF_LOCAL_API_KEY: "clef-key",
			ETABLI_WORK_ORGS_FILE: workOrgsFile,
		};
		expect(isWorkOrgRepo(repo, { env, homeDir: tempRoot })).toBe(true);
		expect(isWorkOrgRepo(linkedWt, { env, homeDir: tempRoot })).toBe(true);
		expect(isWorkOrgRepo(uppercaseQuotedRepo, { env, homeDir: tempRoot })).toBe(true);
		expect(isWorkOrgRepo(includeRepo, { env, homeDir: tempRoot })).toBe(true);
		expect(isWorkOrgRepo(brokenPointerRepo, { env, homeDir: tempRoot })).toBe(true);
		expect(isWorkOrgRepo(missingConfigRepo, { env, homeDir: tempRoot })).toBe(true);
		expect(isWorkOrgRepo(dirCommondirRepo, { env, homeDir: tempRoot })).toBe(true);
		expect(isWorkOrgRepo(personalRepo, { env, homeDir: tempRoot })).toBe(false);
		expect(isWorkOrgRepo(nonRepoDir, { env, homeDir: tempRoot })).toBe(false);
		expect(resolveD1Config({ env, homeDir: tempRoot, cwd: repo })).toBeNull();
		expect(resolveD1Config({ env, homeDir: tempRoot, cwd: linkedWt })).toBeNull();
		expect(resolveD1Config({ env, homeDir: tempRoot, cwd: uppercaseQuotedRepo })).toBeNull();
		expect(resolveD1Config({ env, homeDir: tempRoot, cwd: includeRepo })).toBeNull();
		expect(resolveD1Config({ env, homeDir: tempRoot, cwd: brokenPointerRepo })).toBeNull();
		expect(resolveD1Config({ env, homeDir: tempRoot, cwd: missingConfigRepo })).toBeNull();
		expect(resolveD1Config({ env, homeDir: tempRoot, cwd: dirCommondirRepo })).toBeNull();
		expect(resolveD1Config({ env, homeDir: tempRoot, cwd: personalRepo })?.endpoint).toBe(
			"http://127.0.0.1:8098/v1/systemone",
		);
		expect(resolveD1Config({ env, homeDir: tempRoot, cwd: nonRepoDir })?.endpoint).toBe(
			"http://127.0.0.1:8098/v1/systemone",
		);
	});
});

describe("d1-client sanitization, clipping, and state formatting", () => {
	test("strips ANSI escapes, collapses whitespace, and redacts bearer, kv, *_KEY, JSON keys, and bare tokens", () => {
		const inputs = [
			"\x1b[31mERROR\x1b[0m\n\tAuthorization: Bearer tok_super_secret_1234",
			`cat ${"ghp_"}abc1234567890xyz`,
			`export GITHUB_TOKEN=${"ghp_"}abc1234567890xyz`,
			'{"password":"hunter2xyz","user":"alice"}',
			`AWS_SECRET_ACCESS_KEY=${"wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"}`,
			"OPENAI_KEY=zzzz1234567890",
			`STRIPE_KEY=${"sk_live_"}9999999999`,
			`${"glpat-"}abcdef123456789 ${"sk-proj-"}1234567890abcdef ${"github_pat_"}11ABC_9999999`,
		];
		const outputs = inputs.map((line) => sanitizeText(line));
		expect(outputs[0]).toBe("ERROR Authorization: Bearer [REDACTED]");
		expect(outputs[1]).toBe("cat [REDACTED]");
		expect(outputs[2]).toBe("export GITHUB_TOKEN=[REDACTED]");
		expect(outputs[3]).toBe('{"password":[REDACTED],"user":"alice"}');
		expect(outputs[4]).toBe("AWS_SECRET_ACCESS_KEY=[REDACTED]");
		expect(outputs[5]).toBe("OPENAI_KEY=[REDACTED]");
		expect(outputs[6]).toBe("STRIPE_KEY=[REDACTED]");
		expect(outputs[7]).toBe("[REDACTED] [REDACTED] [REDACTED]");
		for (const forbidden of [
			"tok_super_secret",
			"ghp_abc123",
			"hunter2xyz",
			"wJalrXUtnFEMI",
			"zzzz1234567890",
			"sk_live_999999",
			"glpat-abcdef",
			"sk-proj-12345",
			"github_pat_11ABC",
		]) {
			expect(outputs.join(" ")).not.toContain(forbidden);
		}
	});

	test("clipMiddle uses 24/48 split for max=75 and preserves both head and tail filenames", () => {
		const cmd =
			'{"command":"cd /home/tonours/.codex/automations/pr-reviewer-daily && cat 2026-12-10-collector-deltaonly.started"}';
		const clipped = clipMiddle(cmd, 75);
		expect(clipped.length).toBe(75);
		expect(clipped.startsWith(cmd.slice(0, 24))).toBe(true);
		expect(clipped.slice(24, 27)).toBe("...");
		expect(clipped.endsWith(cmd.slice(-48))).toBe(true);
		expect(clipped).toContain("collector-deltaonly.started");
	});

	test("sanitizes before clipping so a secret spanning the clip boundary is still redacted", () => {
		const rawArgs = `${"a".repeat(20)} TOKEN=supersecretvalue1234567890abcdef ${"z".repeat(45)}`;
		const state = formatLoopState(
			[{ turn: 6, tool: "bash", args: rawArgs, isError: false, out: "done" }],
			D1_DEFAULT_MAX_STATE_CHARS,
		);
		expect(state).not.toContain("supersecret");
		expect(state).not.toContain("1234567890");
		expect(state).not.toContain("abcdef");
		expect(state).toContain("D]");
		const shorterTail = `${"a".repeat(20)} TOKEN=supersecretvalue1234567890abcdef ${"z".repeat(20)}`;
		const shorterState = formatLoopState(
			[{ turn: 6, tool: "bash", args: shorterTail, isError: false, out: "done" }],
			D1_DEFAULT_MAX_STATE_CHARS,
		);
		expect(shorterState).toContain("TOKEN=[REDACTED]");
		expect(shorterState).not.toContain("abcdef");
	});

	test("preserves fixed header and tail-truncates oldest turns to <= 600 chars", () => {
		const entries = Array.from({ length: 12 }, (_, idx) => ({
			turn: idx + 1,
			tool: "bash",
			args: `{"command":"run-step-${idx + 1} ${"x".repeat(120)} end-${idx + 1}.txt"}`,
			isError: idx % 2 === 1,
			out: `output-marker-${idx + 1} ${"y".repeat(120)} tail-${idx + 1}`,
		}));
		const state = formatLoopState(entries, 600);
		expect(state.startsWith(D1_STATE_HEADER)).toBe(true);
		expect(state.length).toBeLessThanOrEqual(600);
		expect(state).toContain("T12 bash(");
		expect(state).toContain("end-12.txt");
		expect(state).not.toContain("T1 bash(");
	});

	test("redacts escaped JSON (single/double/triple), >256 CLI flags, parens, long keys, structured headers, argv arrays, and stays idempotent", () => {
		const escapedJson = JSON.stringify({ command: 'echo {"password":"fakeExample"}' });
		const tripleEscaped = JSON.stringify(JSON.stringify(JSON.stringify({ password: "tripleSecret99" })));
		const doubleEscapedCmd = sanitizeArgs({
			command: 'ssh host "curl -d \\"{\\\\\\"token\\\\\\":\\\\\\"doubleSecret88\\\\\\"}\\""',
		});
		const longFlag = `--password "a ${"x".repeat(300)} longFlagTailSecret"`;
		const concatFlag = 'curl --password abc"concatTailSecret" -b \'a=1; sid=cookieFlagSecret\'';
		const multiCookie = 'curl -H "Cookie: theme=dark; sid=multiCookieTailSecret"';
		const quotedCookie = 'curl -H \'Cookie: theme="dark"; sid=quotedCookieTailSecret\'';
		const concatCookie = 'curl -H "Cookie: theme=dark; sid="concatCookieTailSecret';
		const bracketCookie = sanitizeArgs({ command: 'curl -H "Cookie: theme=dark; sid="]bracketCookieTailSecret' });
		const jsonSingleQuoteCookie = JSON.stringify({
			out: 'curl -H "Cookie: theme=dark; sid="\'singleQuoteCookieTailSecret\'',
		});
		const nestedQueryUrl = "https://host?next=https://user:nestedUrlTailSecret@example.com/";
		const emptyUserUrl = "https://host?next=https://:emptyUserUrlSecret@example.com/";
		const longUrlPass = `https://user:${"p".repeat(300)}longUrlTailSecret@example.com/api`;
		const longTextKey = `token_${"x".repeat(300)}=longTextKeySecret`;
		const secretObjectKey = sanitizeArgs({ env: { "sk-aaaaaaaaaaaaaaaaaaaa": "1" } });
		const gluedMarker = "password=[REDACTED]gluedSecret";
		const parenSecret = "PASSWORD=abc)parenTailSecret";
		const longKeyObj = sanitizeArgs({ [`api_token_${"x".repeat(65)}`]: "longKeySecret77" });
		const structuredHeaders = sanitizeArgs({
			headers: { Authorization: "Basic dXNlcjpwYXNz", Cookie: "sid=cookieSecret66" },
			cmd: ["--password", "argvSecret55", "-u", "bob:curlPass44"],
			db_pass: "dbPass33",
		});
		const nestedQuote = JSON.stringify({
			command: 'curl -d {"password":"a\\"b_suffix"} https://u:dbpass@example.com --token cli_tok_99',
		});
		const sanitizedArgs = sanitizeArgs({
			command: 'echo {"password":"fakeExample"}',
			nested: { secretAccessKey: "myCamelSecret", privateKey: "myPrivKey", ok: "keep" },
		});
		const syntheticJwt = [
			"eyJhbGciOiJIUzI1NiJ9",
			"eyJzdWIiOiIxMjM0NTY3ODkwIn0",
			"dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
		].join(".");
		const extra = sanitizeText(
			`Authorization: Basic dXNlcjpwYXNz AWS_ACCESS_KEY_ID=${"AKIA"}IOSFODNN7EXAMPLE API_KEY=\\"a b\\" ${syntheticJwt}`,
		);
		const combined = [
			sanitizeText(escapedJson),
			sanitizeText(tripleEscaped),
			doubleEscapedCmd,
			sanitizeText(longFlag),
			sanitizeText(concatFlag),
			sanitizeText(multiCookie),
			sanitizeText(quotedCookie),
			sanitizeText(concatCookie),
			bracketCookie,
			sanitizeText(jsonSingleQuoteCookie),
			sanitizeText(nestedQueryUrl),
			sanitizeText(emptyUserUrl),
			sanitizeText(longUrlPass),
			sanitizeText(longTextKey),
			secretObjectKey,
			sanitizeText(gluedMarker),
			sanitizeText(parenSecret),
			longKeyObj,
			structuredHeaders,
			sanitizeText(nestedQuote),
			sanitizedArgs,
			extra,
		].join(" ");
		for (const secret of [
			"fakeExample",
			"tripleSecret99",
			"doubleSecret88",
			"longFlagTailSecret",
			"concatTailSecret",
			"cookieFlagSecret",
			"multiCookieTailSecret",
			"quotedCookieTailSecret",
			"concatCookieTailSecret",
			"bracketCookieTailSecret",
			"singleQuoteCookieTailSecret",
			"nestedUrlTailSecret",
			"emptyUserUrlSecret",
			"longUrlTailSecret",
			"longTextKeySecret",
			"sk-aaaaaaaaaaaaaaaaaaaa",
			"gluedSecret",
			"parenTailSecret",
			"longKeySecret77",
			"cookieSecret66",
			"argvSecret55",
			"curlPass44",
			"dbPass33",
			"b_suffix",
			"dbpass",
			"cli_tok_99",
			"myCamelSecret",
			"myPrivKey",
			"dXNlcjpwYXNz",
			"AKIAIOSFODNN7EXAMPLE",
			"dozjgNryP4",
		]) {
			expect(combined).not.toContain(secret);
		}
		expect(sanitizedArgs).toContain('"ok":"keep"');
		expect(extra).toContain("Authorization: Basic [REDACTED]");
		expect(extra).toContain("API_KEY=[REDACTED]");
		for (const sample of ['{"token":"abc123"}', "--token abc123", "Bearer tok_123456"]) {
			const once = sanitizeText(sample);
			expect(once).not.toContain("[REDACTED]]");
			expect(sanitizeText(once)).toBe(once);
		}
	});

	test("sanitizeText and sanitizeArgs run in linear time without ReDoS on 80k pathological inputs", () => {
		const t0 = performance.now();
		sanitizeText("a".repeat(80_000));
		sanitizeText("a=b ".repeat(20_000));
		sanitizeText(`--password "${"a".repeat(80_000)}`);
		sanitizeText("://a:".repeat(16_000));
		sanitizeText("eyJ-".repeat(20_000));
		sanitizeText(`--password ${"\\".repeat(32_000)}x`);
		sanitizeArgs({ [`a${"\\".repeat(40_000)}x`]: 1, [`x${'"'.repeat(40_000)}x`]: 2 });
		const elapsed = performance.now() - t0;
		expect(elapsed).toBeLessThan(150);
	});
});

describe("d1-client classifyLoopState, thresholds, cancellation, and process-global breaker", () => {
	const config = {
		baseUrl: "http://127.0.0.1:8098/v1",
		endpoint: "http://127.0.0.1:8098/v1/systemone",
		apiKey: "super-secret-clef-key",
		model: "d1-2b",
	};

	beforeEach(() => {
		resetD1Breaker();
	});

	afterEach(() => {
		resetD1Breaker();
	});

	test("sends pinned 3-choice LOOP_QUESTION with redirect: error and enforces p >= 0.85 & conf >= 0.70", async () => {
		let capturedInit: RequestInit | undefined;
		let capturedBody: Record<string, unknown> | undefined;
		const fetchImpl = async (_url: string | URL | Request, init?: RequestInit) => {
			capturedInit = init;
			capturedBody = JSON.parse(String(init?.body ?? "{}"));
			return systemOneResponse("spinning", 0.88, 0.88);
		};

		const hit = await classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			fetchImpl,
		});
		expect(capturedInit?.redirect).toBe("error");
		expect(capturedInit?.method).toBe("POST");
		expect(capturedBody?.model).toBe("d1-2b");
		expect(capturedBody?.questions).toEqual(D1_LOOP_QUESTION);
		expect(hit?.choice).toBe("spinning");
		expect(hit?.shouldNudge).toBe(true);

		const belowProb = await classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			fetchImpl: async () => systemOneResponse("spinning", 0.849, 0.849),
		});
		expect(belowProb?.shouldNudge).toBe(false);

		const belowConf = await classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			fetchImpl: async () => systemOneResponse("spinning", 0.9, 0.69),
		});
		expect(belowConf?.shouldNudge).toBe(false);

		const progressing = await classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			fetchImpl: async () => systemOneResponse("progressing", 0.99, 0.99),
		});
		expect(progressing?.shouldNudge).toBe(false);
	});

	test("opens process-global breaker for 120s immediately on HTTP 401 and recovers after cooldown", async () => {
		let nowMs = 1_000_000;
		let calls = 0;
		const fetchImpl = async () => {
			calls += 1;
			if (calls === 1) {
				return new Response("unauthorized", { status: 401 });
			}
			return systemOneResponse("progressing", 0.95);
		};

		const first = await classifyLoopState({ entries: SAMPLE_ENTRIES, config, fetchImpl, now: () => nowMs });
		expect(first).toBeNull();
		expect(calls).toBe(1);
		const slot = (globalThis as Record<symbol, { openUntilMs: number }>)[D1_BREAKER_SYMBOL];
		expect(slot.openUntilMs).toBe(nowMs + 120_000);

		nowMs += 60_000;
		const blocked = await classifyLoopState({ entries: SAMPLE_ENTRIES, config, fetchImpl, now: () => nowMs });
		expect(blocked).toBeNull();
		expect(calls).toBe(1);

		nowMs += 60_001;
		const recovered = await classifyLoopState({ entries: SAMPLE_ENTRIES, config, fetchImpl, now: () => nowMs });
		expect(recovered?.choice).toBe("progressing");
		expect(calls).toBe(2);
		expect(getD1BreakerState().consecutiveFailures).toBe(0);
	});

	test("opens breaker for 60s only after 2 consecutive timeouts (maxRetries: 0) and ignores caller abort", async () => {
		let nowMs = 2_000_000;
		let calls = 0;
		const hangingFetch = (_url: string | URL | Request, init?: RequestInit) => {
			calls += 1;
			return new Promise<Response>((_resolve, reject) => {
				init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
			});
		};

		const callerAbort = new AbortController();
		const callerPromise = classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			timeoutMs: 5000,
			signal: callerAbort.signal,
			fetchImpl: hangingFetch,
			now: () => nowMs,
		});
		callerAbort.abort();
		expect(await callerPromise).toBeNull();
		expect(getD1BreakerState().consecutiveFailures).toBe(0);
		expect(getD1BreakerState().openUntilMs).toBe(0);

		const t1 = await classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			timeoutMs: 100,
			fetchImpl: hangingFetch,
			now: () => nowMs,
		});
		expect(t1).toBeNull();
		expect(getD1BreakerState().consecutiveFailures).toBe(1);
		expect(getD1BreakerState().openUntilMs).toBe(0);

		const t2 = await classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			timeoutMs: 100,
			fetchImpl: hangingFetch,
			now: () => nowMs,
		});
		expect(t2).toBeNull();
		expect(getD1BreakerState().consecutiveFailures).toBe(2);
		expect(getD1BreakerState().openUntilMs).toBe(nowMs + 60_000);

		const callsBeforeSkip = calls;
		const skipped = await classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			timeoutMs: 100,
			fetchImpl: hangingFetch,
			now: () => nowMs + 10_000,
		});
		expect(skipped).toBeNull();
		expect(calls).toBe(callsBeforeSkip);
	});

	test("rejects redirects and fails open without throwing or leaking apiKey on live loopback server", async () => {
		const server = Bun.serve({
			port: 0,
			hostname: "127.0.0.1",
			fetch(req) {
				if (new URL(req.url).pathname === "/redirect/systemone") {
					return Response.redirect("http://127.0.0.1/elsewhere", 302);
				}
				return new Response("not found", { status: 404 });
			},
		});
		try {
			const res = await classifyLoopState({
				entries: SAMPLE_ENTRIES,
				config: {
					baseUrl: `http://127.0.0.1:${server.port}/redirect`,
					endpoint: `http://127.0.0.1:${server.port}/redirect/systemone`,
					apiKey: "must-never-leak-key",
					model: "d1-2b",
				},
			});
			expect(res).toBeNull();
		} finally {
			server.stop(true);
		}
	});

	test("handles 403, network errors, 2x 5xx, 2x malformed JSON, out-of-range scores, breaker reset, and timeoutMs clamp", async () => {
		expect(clampTimeoutMs(10)).toBe(100);
		expect(clampTimeoutMs(999_999)).toBe(15_000);
		expect(clampTimeoutMs(Number.NaN)).toBe(5000);

		let nowMs = 3_000_000;
		const res403 = await classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			fetchImpl: async () => new Response("forbidden", { status: 403 }),
			now: () => nowMs,
		});
		expect(res403).toBeNull();
		expect(getD1BreakerState().openUntilMs).toBe(nowMs + 120_000);

		resetD1Breaker();
		const resNet = await classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			fetchImpl: async () => {
				throw new TypeError("fetch failed");
			},
			now: () => nowMs,
		});
		expect(resNet).toBeNull();
		expect(getD1BreakerState().openUntilMs).toBe(nowMs + 120_000);

		resetD1Breaker();
		const r500a = await classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			fetchImpl: async () => new Response("err", { status: 503 }),
			now: () => nowMs,
		});
		expect(r500a).toBeNull();
		expect(getD1BreakerState().consecutiveFailures).toBe(1);
		expect(getD1BreakerState().openUntilMs).toBe(0);
		const rOk = await classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			fetchImpl: async () => systemOneResponse("progressing", 0.9),
			now: () => nowMs,
		});
		expect(rOk?.choice).toBe("progressing");
		expect(getD1BreakerState().consecutiveFailures).toBe(0);

		await classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			fetchImpl: async () => new Response("err", { status: 502 }),
			now: () => nowMs,
		});
		await classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			fetchImpl: async () => new Response("err", { status: 500 }),
			now: () => nowMs,
		});
		expect(getD1BreakerState().openUntilMs).toBe(nowMs + 60_000);

		resetD1Breaker();
		await classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			fetchImpl: async () => new Response("not-json", { status: 200 }),
			now: () => nowMs,
		});
		expect(getD1BreakerState().consecutiveFailures).toBe(1);
		expect(getD1BreakerState().openUntilMs).toBe(0);
		const outOfRange = await classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			fetchImpl: async () =>
				new Response(
					JSON.stringify({
						answers: {
							loop_state: {
								type: "choice",
								choice: "spinning",
								confidence: 45,
								probabilities: { spinning: 93, progressing: 0.05, blocked_external: 0.02 },
							},
						},
					}),
					{ status: 200, headers: { "Content-Type": "application/json" } },
				),
			now: () => nowMs,
		});
		expect(outOfRange).toBeNull();
		expect(getD1BreakerState().openUntilMs).toBe(nowMs + 60_000);
	});

	test("aborted response.json() does not trip breaker and stale success does not clear newer failure", async () => {
		const nowMs = 4_000_000;
		const abortCtrl = new AbortController();
		const res = await classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			signal: abortCtrl.signal,
			fetchImpl: async () =>
				({
					ok: true,
					status: 200,
					async json() {
						abortCtrl.abort();
						return {};
					},
				}) as unknown as Response,
			now: () => nowMs,
		});
		expect(res).toBeNull();
		expect(getD1BreakerState().consecutiveFailures).toBe(0);

		let resolveSlow!: (r: Response) => void;
		const slowPromise = classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			fetchImpl: () => new Promise<Response>((resolve) => {
				resolveSlow = resolve;
			}),
			now: () => nowMs,
		});
		await classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			fetchImpl: async () => new Response("unauthorized", { status: 401 }),
			now: () => nowMs,
		});
		expect(getD1BreakerState().openUntilMs).toBe(nowMs + 120_000);
		resolveSlow(systemOneResponse("progressing", 0.95));
		await slowPromise;
		expect(getD1BreakerState().openUntilMs).toBe(nowMs + 120_000);

		resetD1Breaker();
		let resolveLate500!: (r: Response) => void;
		const late500Promise = classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			fetchImpl: () => new Promise<Response>((resolve) => {
				resolveLate500 = resolve;
			}),
			now: () => nowMs,
		});
		await classifyLoopState({
			entries: SAMPLE_ENTRIES,
			config,
			fetchImpl: async () => new Response("unauthorized", { status: 401 }),
			now: () => nowMs,
		});
		expect(getD1BreakerState().openUntilMs).toBe(nowMs + 120_000);
		resolveLate500(new Response("err", { status: 500 }));
		await late500Promise;
		expect(getD1BreakerState().openUntilMs).toBe(nowMs + 120_000);
	});
});
