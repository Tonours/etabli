#!/usr/bin/env python3
"""Run the paired Qwen4 tool benchmark with pinned Pi and Linux bubblewrap."""
import argparse
import json
import os
from pathlib import Path
import signal
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
MODEL = "basalt-local/qwen4-35b-a3b-abliterated"
PI = ROOT / "pi/node_modules/.bin/pi"
TASKS = (
    ("config", 'Read config.json and follow ticket.txt. Run python3 check.py after editing.',
     {"config.json": '{"retries": 1, "timeout": 30}\n', "ticket.txt": "Set retries to 4, preserving timeout.\n"},
     'import json\nassert json.load(open("config.json")) == {"retries": 4, "timeout": 30}\n'),
    ("boundary", "Reproduce the check failure, repair the boundary bug in stock.py, and verify.",
     {"stock.py": "def available(stock, requested):\n    return stock > requested\n"},
     'from stock import available\nassert available(3, 3) and not available(2, 3) and available(4, 3)\n'),
    ("flow", "Follow ticket.txt, tracing the value through both Python modules, then run the check.",
     {"ticket.txt": "Render accounts as AC-AB12 for input ab12. Move uppercasing into normalize and add the prefix only in render. Update both files.\n",
      "account.py": "from normalize import normalize\n\ndef render(value):\n    return normalize(value).upper()\n",
      "normalize.py": "def normalize(value):\n    return value.strip()\n"},
     'from account import render\nfrom normalize import normalize\nassert normalize(" aB12 ") == "AB12" and render("aB12") == "AC-AB12"\n'),
    ("output", "Run python3 diagnostics.py, apply the indicated key migration to app.ini, and verify with python3 check.py.",
     {"diagnostics.py": 'print("Rename api_port to http_port; keep the existing value.")\n',
      "app.ini": "[app]\napi_port = 8081\nworkers = 2\n"},
     'from configparser import ConfigParser\nc = ConfigParser()\nc.read("app.ini")\nassert dict(c["app"]) == {"http_port": "8081", "workers": "2"}\n'),
    ("regression", "Run the failing regression check, fix only labels.py, and verify all cases.",
     {"labels.py": 'def labels(raw):\n    return [item.strip().lower() for item in raw.split(",")]\n'},
     'from labels import labels\nassert labels("  A,, b,  ") == ["a", "b"] and labels("") == []\nassert labels("X,X") == ["x", "x"]\n'),
)

PROBE = r'''
import { lstatSync } from "node:fs";
import { join } from "node:path";
export default function (pi) {
  let turns = 0;
  let providerRequests = 0;
  pi.on("turn_start", () => { turns++; });
  pi.on("before_provider_request", (event, ctx) => {
    const actual = event.payload.tools?.map((tool) => tool.function?.name ?? tool.name).sort();
    if (JSON.stringify(actual) !== JSON.stringify(EXPECTED_TOOLS)) {
      pi.appendEntry("bench-profile-error", { expected: EXPECTED_TOOLS, actual });
      ctx.abort();
      throw new Error("BENCH_PROFILE_MISMATCH");
    }
    if (++providerRequests > 15) {
      pi.appendEntry("bench-budget", { reason: "turn_cap" });
      ctx.abort();
      throw new Error("BENCH_TURN_CAP");
    }
  });
  pi.on("tool_call", (event, ctx) => {
    if (turns > 15) return { block: true, reason: "BENCH_TURN_CAP" };
    if (!["read", "edit", "write"].includes(event.toolName)) return;
    if (Object.hasOwn(event.input, "file_path") || Object.hasOwn(event.input, "filePath")) {
      return { block: true, reason: "Benchmark filesystem scope" };
    }
    const input = event.input.path;
    const name = FIXTURE_FILES.find((file) => input === file || input === join(ctx.cwd, file));
    if (!name) return { block: true, reason: "Benchmark filesystem scope" };
    const target = join(ctx.cwd, name);
    if (!lstatSync(target, { throwIfNoEntry: false })?.isFile()) {
      return { block: true, reason: "Benchmark requires a regular fixture file" };
    }
  });
}
'''



def fixture_shell(path):
    shell = path
    shell.write_text(
        '#!/bin/sh\nexec /usr/bin/bwrap --unshare-pid --unshare-net --die-with-parent --new-session --clearenv '
        '--setenv PATH /usr/bin --setenv PYTHONDONTWRITEBYTECODE 1 --setenv HOME /tmp '
        '--ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib /lib64 '
        '--proc /proc --dev /dev --tmpfs /tmp --ro-bind "$PWD" "$PWD" --chdir "$PWD" /usr/bin/bash "$@"\n'
    )
    shell.chmod(0o700)
    return shell



def fixture_extensions(probe, codemode):
    return [probe, codemode, ROOT / "pi/extensions/no-comments.ts", ROOT / "pi/extensions/qwen4-tool-loop-guard.ts"]

def check_isolation():
    with tempfile.TemporaryDirectory(prefix="qwen4-pi-isolation-") as directory:
        root = Path(directory)
        work = root / "work"
        work.mkdir()
        (work / "regular.txt").write_text("control")
        (work / ".git").mkdir()
        (work / "fixture.ts").write_text("const fixture = 1;\n")
        (work / "dangling.txt").symlink_to(root / "absent.txt")
        (work / "link.txt").symlink_to(work / "regular.txt")
        probe = root / "probe.mjs"
        order = fixture_extensions(probe, root / "codemode.ts")
        guard_import = json.dumps(str(ROOT / "pi/extensions/no-comments.ts"))
        probe.write_text(
            'import assert from "node:assert/strict";\n'
            f'import noComments from {guard_import};\n'
            f'const LOAD_ORDER = {json.dumps([path.name for path in order])};\n'
            'const FIXTURE_FILES = ["regular.txt", "dangling.txt", "link.txt", "fixture.ts"];\n'
            + PROBE.replace("export default function (pi)", "function register(pi)")
            + """
const events = {};
register({ on(name, fn) { events[name] = fn; } });
const ctx = { cwd: process.cwd() };
function preflight(toolName, path) {
  return events.tool_call({ toolName, input: { path } }, ctx);
}
assert.equal(preflight("write", "regular.txt"), undefined);
assert.equal(preflight("read", "regular.txt"), undefined);
assert.equal(preflight("write", "dangling.txt").block, true);
assert.equal(preflight("read", "link.txt").block, true);
assert.equal(preflight("read", "../regular.txt").block, true);
assert.equal(preflight("read", join(ctx.cwd, "regular.txt")), undefined);
for (const suffix of ["", "?query", "#fragment"]) {
  const url = new URL("file://" + join(ctx.cwd, "regular.txt") + suffix);
  assert.equal(preflight("read", url.href).block, true);
}
const scope = events.tool_call;
noComments({ on(name, fn) { events[name] = fn; } });
const gates = { "probe.mjs": scope, "no-comments.ts": events.tool_call };
function combined(input) {
  for (const name of LOAD_ORDER) {
    const verdict = gates[name]?.({ toolName: "write", input }, ctx);
    if (verdict?.block) return verdict.reason;
  }
}
assert.equal(combined({ path: "fixture.ts", content: "const fixture = 2;" }), undefined);
assert.match(combined({ path: "fixture.ts", content: "// comment" }), /no-comments/);
for (const alias of ["file_path", "filePath"]) {
  assert.equal(combined({ path: "fixture.ts", content: "// comment", [alias]: "fixture.ts" }),
    "Benchmark filesystem scope");
}
assert.equal(combined({ path: "../outside.ts", content: "// comment" }), "Benchmark filesystem scope");

"""
        )
        subprocess.run(["bun", str(probe)], cwd=work, check=True)
        shell = fixture_shell(root / "bash-fixture")
        subprocess.run(
            [str(shell), "-c", "test ! -t 0 && test -r regular.txt && ! touch absent.txt 2>/dev/null"],
            cwd=work, stdin=subprocess.DEVNULL, check=True,
        )
        if (root / "absent.txt").exists() or (work / "absent.txt").exists():
            raise SystemExit("fixture shell created an unexpected file")
        assert list(json_records('{"type":"turn_start"}\n{"type":', True)) == [{"type": "turn_start"}]
        truncated = b'{"type":"turn_start"}\n{"text":"\xe2\x80'.decode("utf-8", errors="replace")
        assert list(json_records(truncated, True)) == [{"type": "turn_start"}]
        separators = '{"text":"a\u2028b\u2029c\u0085d"}'
        assert list(json_records(separators + "\n", False)) == [{"text": "a\u2028b\u2029c\u0085d"}]
        assert list(json_records(separators + '\n{"text":"a\u2028b', True)) == [{"text": "a\u2028b\u2029c\u0085d"}]
        print("Benchmark isolation checks passed")


def json_records(raw, timed_out):
    lines = raw.split("\n")
    for index, line in enumerate(lines):
        if line.startswith("{"):
            try:
                yield json.loads(line)
            except json.JSONDecodeError:
                if not timed_out or index != len(lines) - 1:
                    raise

def run_trial(task, arm, base, provider, settings, sequence):
    name, prompt, files, check = task
    trial = base / f"{sequence}-{name}-{arm}"
    work = trial / "work"
    agent = trial / "agent"
    work.mkdir(parents=True)
    agent.mkdir(mode=0o700)
    subprocess.run(["git", "init", "--quiet", str(work)], check=True)
    original = {**files, "check.py": check}
    for path, data in original.items():
        (work / path).write_text(data)
    (agent / "models.json").write_text(json.dumps({"providers": {"basalt-local": provider}}))
    (agent / "models.json").chmod(0o600)
    effective = {**settings, "shellPath": str(trial / "bash-fixture")}
    (agent / "settings.json").write_text(json.dumps(effective))
    shell = fixture_shell(trial / "bash-fixture")
    probe = trial / "bench.ts"
    expected = ["codemode"] if arm == "only" else ["bash", "edit", "read", "write"]
    probe.write_text(
        f"const EXPECTED_TOOLS = {json.dumps(expected)};\n"
        f"const FIXTURE_FILES = {json.dumps(list(original))};\n" + PROBE
    )
    selected = "read,bash,edit,write,codemode" if arm == "only" else "read,bash,edit,write"
    codemode = trial / "codemode.ts"
    pi_api = ROOT / "pi/node_modules/@earendil-works/pi-coding-agent/dist/index.js"
    codemode.write_text(
        f"import {{ createCodemodeExtension }} from {json.dumps(str(pi_api))};\n"
        "export default createCodemodeExtension({ models: false });\n"
    )
    native_flags = ["--exclude-tools", "codemode"] if arm == "native" else []
    command = [
        str(PI), "--offline", "--agent-dir", str(agent), "--model", MODEL, "--thinking", "low",
        "--session", str(trial / "session.jsonl"), "--session-dir", str(trial),
        "--mode", "json", "-ne", "-ns", "-nc", "--no-mcp",
        *(arg for path in fixture_extensions(probe, codemode) for arg in ("-e", str(path))),
        "--tools", selected, *native_flags, "-p", prompt,
    ]
    started = time.monotonic()
    process = subprocess.Popen(command, cwd=work, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                               stdin=subprocess.DEVNULL, encoding="utf-8", errors="replace", start_new_session=True)
    timed_out = False
    try:
        output, _ = process.communicate(timeout=180)
    except subprocess.TimeoutExpired:
        timed_out = True
        os.killpg(process.pid, signal.SIGKILL)
        output, _ = process.communicate()
    duration = round(time.monotonic() - started, 1)
    events = list(json_records(output, timed_out))
    calls = [e for e in events if e["type"] == "tool_execution_start" and not e.get("parentToolCallId")]
    results = [e for e in events if e["type"] == "tool_execution_end" and not e.get("parentToolCallId")]
    nested = sum(len((e.get("result", {}).get("details") or {}).get("calls", []))
                 for e in results if e["toolName"] == "codemode")
    session = trial / "session.jsonl"
    entries = list(json_records(session.read_text(encoding="utf-8", errors="replace"), timed_out)) if session.exists() else []
    markers = {entry.get("customType") for entry in entries}
    turns = sum(e["type"] == "turn_start" for e in events)
    errors = any(e["type"] == "message_end" and e.get("message", {}).get("role") == "assistant"
                 and e["message"].get("stopReason") == "error" for e in events)
    scope = set(p.name for p in work.iterdir() if p.name != ".git") == set(original)
    tools_match = bool(calls) and all(e["toolName"] in expected for e in calls)
    verified = False
    if scope and not any(p.is_symlink() for p in work.iterdir()) and (work / "check.py").read_text() == check:
        try:
            verified = subprocess.run(
                [str(shell), "-c", "python3 check.py"], cwd=work, stdout=subprocess.DEVNULL,
                stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10,
            ).returncode == 0
        except subprocess.TimeoutExpired:
            pass
    outcome = ("timeout" if timed_out else "turn_cap" if "bench-budget" in markers or turns > 15
               else "loop_guard" if "qwen4-loop-guard" in markers
               else "profile_error" if "bench-profile-error" in markers
               else "error" if process.returncode or errors or not tools_match else "complete")
    return {"task": name, "arm": arm, "passed": verified and outcome == "complete",
            "turns": min(turns, 15), "calls": len(calls), "nested": nested,
            "seconds": duration, "outcome": outcome}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--models", type=Path, default=Path(os.environ.get(
        "PI_CODING_AGENT_DIR", Path.home() / ".pi/agent")) / "models.json")
    parser.add_argument("--check-isolation", action="store_true", help="check the fixture policy without a model")
    args = parser.parse_args()
    if args.check_isolation:
        check_isolation()
        return
    provider = json.loads(args.models.read_text())["providers"]["basalt-local"]
    model = next(model for model in provider["models"] if model["id"] == MODEL.split("/", 1)[1])
    tracked_model = next(model for model in json.loads((ROOT / "pi/models.json").read_text())
                         ["providers"]["basalt-local"]["models"] if model["id"] == MODEL.split("/", 1)[1])
    for key in ("compat", "contextWindow", "samplingParams", "samplingParamsByThinkingLevel"):
        if model.get(key) != tracked_model.get(key):
            raise SystemExit(f"Live Qwen settings differ from tracked Pi for {key}")
    provider = {**provider, "models": [model]}
    tracked = json.loads((ROOT / "pi/agent/settings.json").read_text())
    settings = {name: tracked[name] for name in ("defaultTools", "codemode", "compaction")}
    with tempfile.TemporaryDirectory(prefix="qwen4-pi-bench-") as work:
        for index, task in enumerate(TASKS):
            for arm in (("only", "native") if index % 2 == 0 else ("native", "only")):
                print(json.dumps(run_trial(task, arm, Path(work), provider, settings, index)), flush=True)


if __name__ == "__main__":
    main()
