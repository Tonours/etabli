# Qwen4 Pi tool profiles

Keep Code Mode in `only` for `basalt-local/qwen4-35b-a3b-abliterated`. Both
profiles passed five of five paired tasks. Median model turns were 4 in
Code Mode and 5 with native tools.
Neither profile triggered the loop guard or reached the turn or time cap. The
predeclared threshold for switching to native tools was unmet.

## Method

The [runner](qwen4-pi-tools-benchmark.py) uses the pinned Pi 1.8.0 CLI, the
Basalt v0.8.0 Qwen4 endpoint, and the same tracked sampling in both arms
(temperature 1.0, presence penalty 1.5, penalty last-n 256, thinking low).
Each arm starts in a fresh temporary Git fixture with `no-comments`, the
Qwen4 loop guard and the Qwen4 compaction reserve active. The native arm
exposes `read,bash,edit,write`; the Code Mode arm can call those same tools
through scripts. The runner checks the actual provider-facing tool list.
The two arms alternate order across tasks. Bash and grading run with bubblewrap in a read-only fixture with no network
or terminal input. File tools accept exact fixture paths to existing regular
files. Code Mode's optional auxiliary model calls are disabled in the benchmark. A deterministic Python checker scores
each workspace independently of the model's answer.

Run from the checkout with Python 3, Git, bubblewrap, the pinned Pi
dependencies installed via `cd pi && bun install --frozen-lockfile`, and a
working local Basalt model configuration:

```sh
python3 docs/research/qwen4-pi-tools-benchmark.py --check-isolation
python3 docs/research/qwen4-pi-tools-benchmark.py
```

The runner reads the Basalt model from the active local Pi model settings.
Output is aggregate JSON per trial. Each arm has a 15-turn and 180-second cap.
Native wins with at least two more completed tasks, or when both arms pass at
least four with tied success counts and native reduces median model turns on
jointly passing tasks by at least 25% without additional guard or budget stops.

## Results

All rows passed the checker and terminated normally. Each cell reports model
turns / top-level calls / nested calls / wall seconds.

| Task | Code Mode only | Native |
| --- | ---: | ---: |
| Configuration change | 3 / 2 / 4 / 4.1 | 5 / 5 / 0 / 3.7 |
| Stock boundary fix | 4 / 3 / 4 / 4.3 | 5 / 5 / 0 / 4.8 |
| Multi-file account value flow | 6 / 5 / 8 / 6.5 | 6 / 8 / 0 / 5.4 |
| Diagnostic-driven edit | 4 / 3 / 5 / 4.8 | 5 / 6 / 0 / 3.8 |
| Label regression | 4 / 3 / 6 / 4.5 | 5 / 5 / 0 / 4.4 |
| Median | 4 / 3 / 5 / 4.5 | 5 / 5 / 0 / 4.4 |

The table includes only the final paired run with read-only shell fixtures
and the final loop guard. Earlier setup runs omitted the native tool allowlist
behind Code Mode or ran outside the `no-comments` Git scope. The retained trials
finished in 3–6 model turns, below the intended task size on some runs. This
sample measures short, deterministic edits and does not establish behavior
over long real sessions. A separate pinned-runtime test reproduces the
`.value?.output` wrapper failure and verifies that the guard stops on the
third empty result. GLM keeps its ADR-0061 policy.
