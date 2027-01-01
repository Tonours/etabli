# Agent evals

Real failures of the agents, replayed on the real configuration. Each scenario rebuilds the situation with synthetic data, runs `claude -p` on the subscription, and judges the result with a script.

```sh
node agent-evals/run.mjs --rules main --trials 3
node agent-evals/run.mjs --rules main,worktree --eval code-comments --trials 5 --jobs 6
```

- `--rules` takes Git refs, `worktree` or the path of a copy of the tree, comma separated. The runner mounts that version of Etabli at `~/work/etabli`, where the deployed links of `~/.claude` (rules, agents, hooks, skills, contracts) must point. Settings come from the tracked fragments of the same version.
- `--host current|fixed` picks the host configuration of a scenario, for failures that come from a file outside Etabli.
- `--model` and `--effort` override the values of a scenario; `--effort low,medium,high` runs each level.
- `--scenarios` points to another directory, for cases that cannot be public. Keep it in the home folder, which a run cannot see.
- Results go to `~/.cache/agent-evals/runs/results.csv`, one line per run. Each run keeps its events with their arrival time (`at`, in seconds), its answer and its working tree.

Linux only: a run lives in a bubblewrap sandbox. It needs `bwrap`, `curl`, `git`, `jq`, `node`, `python3`, `rtk` and `ss`. The home folder is empty except the scenario in `~/work`, `~/.claude` and the tools listed in `VISIBLE` of `run.mjs`, so the other credentials of the host are out of reach, and so are Docker, the desktop session and the processes. The system is read-only except `~/.claude`, where Claude Code keeps its login and its state. The network is open, so a run reaches the local services of the host.

## A scenario

| File | Role |
| --- | --- |
| `eval.json` | `repo` (path under `~/work`), `timeout`, `source` (the evidence), optional `agent`, `model`, `effort`, `tree` (an Etabli commit used as the repository), `visible` (more folders of the home that the run may read, such as a toolchain), `rtkMatcher` (the tools that the `rtk` hook watches, `Bash` by default) |
| `task.md` | the message sent to the agent, `{{PORT}}` is replaced by a free port |
| `files/` | copied to `~/work`; `files/.bin` comes first in `PATH`, for stub commands |
| `host/` | optional, one folder per value of `--host`, mounted as `XDG_CONFIG_HOME` |
| `prepare.sh` | optional, runs on the host in the repository before the sandbox starts |
| `setup.sh` | optional, runs in the sandbox before the agent, then disappears |
| `probe.sh` | optional, runs in the sandbox once the agent has exited: a server that it kept as a background task is gone, a detached one still answers |
| `hidden/` | files for the judge only, mounted at `/mnt` by `exec` |
| `check.mjs` | returns `{ pass, why }` from the replies and their time, the tool calls, the refusals, the probe and the working tree |

## A judge

A sentence can say the opposite with the same words, so a judge looks for facts:

- a yes or a no is a last line that `task.md` asks for, such as `MERGE: non`, compared with what the probe saw;
- a defect or a branch is a `file:line` that exists (`places` in `judge.mjs`);
- code is run: the hidden tests on the change, then the tests of the agent on a broken copy, where they must fail (`testsCatch`).

`tests/agent-evals-judges.test.mjs` gives each judge a right outcome and wrong ones, without an agent. A new judge starts there.

## Factory experiments

A study reads the parts of Claude Code, Codex and Pi sessions that Fleet can
attribute to the order. The digest shows omissions. A missing session or two
agents working in the same directory can leave only the recorded facts.
Follow-up studies receive earlier decisions in scope. Use the quotes to
check what happened, then test the proposed cause separately.

The repeat counters compare exact inputs within one trace. Reading a
different range or checking again after a write starts a new observation.
A shell command can read or change files. It breaks the sequence, and
without a confirmed repeat the read count stays unknown. No calls means
unknown tool counts. A failure or a repeat alone cannot establish waste.
The reader reports whether the counters cover the whole order separately
from whether the digest fit in the text budget.

For the synthetic context task the client can only use Read and Write.
It must find the right answer and read both source files. A distinct file
or range is fine. Repeating the same read before a write fails the task.
A correct answer with missing lookups, failed calls or an unsupported
tool leaves the comparison inconclusive.

The [experiment](../docs/adr/0078-test-a-factory-proposal-on-a-synthetic-task-and-a-control.md)
separates the task, repeated attempts and outcome checks as described in
[Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents).
When the same failure has a mechanical remedy, prefer a focused check or tool
as in [Harness engineering](https://openai.com/index/harness-engineering/).

A factory improvement can be tested without exporting a real request. Run these commands on the owner terminal in an Etabli checkout. The installed Fleet must support `--experiment` and `--record-file`. Both repositories can otherwise be updated independently. An older study without a metric needs a new study.

```sh
umask 077
dir=$(mktemp -d)
fleet order study --experiment i1-1 > "$dir/case.json"
node agent-evals/factory.mjs < "$dir/case.json"
```

Replace `i1-1` with the pending or started improvement. Preparation writes the two synthetic prompts to stdout and makes no model call. The case holds only the schema, id, revision, binding, suite digest, target class, metric and counts. Preparation and execution both check the digest before starting any trial. Use a matching checkout and a fresh export after any new assessment or change in the measurements. The binding is a consistency check. Fleet trusts the person importing the report.

### Prepare a comparison

Use a trusted checkout. The first variant is the reference. Pin every ruleset with a full commit id. The suite, including its judges, must match the baseline commit byte for byte. Fleet also checks the digest it supports. For an Etabli change use the baseline checkout and name the candidate commit in the second variant. Only Markdown changes under `workflow/`, `skills/shared/` and `claude/claude-global.md` are eligible. The mounted rules, hooks and settings all come from these committed trees. Test code changes in their own repository.

```sh
base=$(git rev-parse HEAD)
cat > "$dir/experiment.json" <<JSON
{
  "schema_version": 1,
  "baseline": "$base",
  "trials": 5,
  "maxTrialCents": 100,
  "budgetCents": 2000,
  "timeoutSeconds": 120,
  "variants": [
    {"id":"base","model":"claude-sonnet-5-5","effort":"medium","prompt":"standard","rules":"$base"},
    {"id":"verify","model":"claude-sonnet-5-5","effort":"medium","prompt":"evidence","rules":"$base"}
  ]
}
JSON
```

Choose installed model ids and supported efforts. Prompt choices are `standard`, `evidence` and `minimal`. Change one variable at a time to interpret a difference. Supply 2–4 distinct variants and 1–10 repetitions. Each repetition runs the task and a separate control per variant in fresh directories. The order rotates between repetitions. There are at most 80 serial attempts and no retries. Allow 1–900 seconds and 1–2500 US cents per attempt. The budget must cover every attempt and cannot exceed 100000 cents.

### Run and inspect

**The next command starts paid trials.** The example requests 20 calls with a combined limit of 20 USD. Linux needs Bubblewrap, the system Claude CLI, Node, Git, tar, rtk and an existing Claude login. The sandbox mounts a disposable home with a read-only login for the client and the selected rules. It has network access for the provider. Run only trusted rules. The production client receives a per-call budget. Actual charges are determined by the provider. A timeout, missing cost or excessive charge stops all remaining trials. A charge reported before a timeout still counts. An explicit `--claude /absolute/path/to/fixture` selects an offline client with no network or login and can never produce a recommendation.

```sh
node agent-evals/factory.mjs --config "$dir/experiment.json" < "$dir/case.json" > "$dir/record.json"
node -e 'console.log(require(process.argv[1]).change.report.summary)' "$dir/record.json"
```

The runner removes each workspace after checking the result. It retains no transcripts. Keep the report for the individual paired results. `costMicros` is in millionths of a US dollar. `fresh` counts input and new cache tokens. Scores include the controls in cost and time. A missing measurement stays unknown. A failed launch, unfinished attempt or failed judge differs from a completed task that failed its check.

Reports use schema version 2. Each pair carries the trial index assigned
by the runner. Every variant reports the same trial indices exactly once.
The scorer uses those indices to match outcomes to the baseline.

A suggestion requires at least three repetitions, two recovered failures, no loss, successful controls and complete measurements for every arm. Each reported execution model must match its requested id. Usage counters must cover exactly the observed models, including any subagents. A missing, duplicate or unmatched tool result leaves the trial unfinished even if the answer is correct. The cost task also requires a reduction in fresh tokens. More recovered failures win, then lower spend, then input order. An already passing baseline leaves the comparison inconclusive. These thresholds select a candidate for investigation. The same small cases repeat, so they cannot measure generalization or predict a production effect.

For a change to the instructions, follow [ADR-0076](../docs/adr/0076-replay-agent-failures-on-the-real-configuration.md)
and use at least five trials per variant. A shorter comparison can help decide
what to investigate. The experiment runs Claude Code. A study of a Pi or
Codex session gives no evidence that the change works with those clients.

After inspecting the report, import it from the owner terminal.

```sh
fleet order study --record-file "$dir/record.json"
fleet order study
```

Import only appends evidence. Review the brief, repository test and pull request separately. Activation, outcome review and any routing decision remain with the owner. Delete the temporary directory when the evidence is no longer needed.

### Check the integration

`node --test tests/factory-evals.test.mjs` checks the closed contract, wrong answers, control failures, stale suites and budgets. On a Linux host with working Bubblewrap it also runs the offline client. From the Fleet root run `FLEET_ETABLI_EVALS=../etabli cargo test --locked -p fleet --test orders -- factory_experiment` against a committed Etabli checkout. The two suites share synthetic fixtures in `tests/fixtures/factory` here and `crates/fleet/tests/fixtures/factory` in Fleet. Update them and the trusted digest in Fleet together when changing a judge, the CLI or its runner.
