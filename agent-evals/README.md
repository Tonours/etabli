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
