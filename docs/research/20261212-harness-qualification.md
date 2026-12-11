# Pi Code Mode after rollout

December 12, 2026 · Etabli at `e2da54ea` · CLI 1.9.1 · `zai/glm-5.4` · low effort

**Keep `only` provisionally.** It used 129 model turns versus 152 with `on` and cost less in 11 of 15 pairs. The apparent 12.8% saving per strict success drops to 4.1% when one lost exit status is treated as a completed run. That single observation determines whether the result clears the proposed 10% threshold. The evidence supports continued observation, with no case for extending this default to other clients.

**Keep low effort provisional too.** All 281 prepared requests selected low in both modes. This experiment measured the interface at one effort level. A separate effort comparison must hold the mode, tasks and deadline fixed. If field data show a repeated quality loss, compare `on` at unchanged effort first.

## Results

| Task | Mode | Verified | Median seconds | Turns | Outer calls | Nested calls | Tool errors | Weighted USD | USD per success |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| T2 | `on` | 5/5 | 135.59 | 63 | 67 | 13 | 3 | 0.6264 | 0.1253 |
| T2 | `only` | 5/5 | 128.03 | 55 | 50 | 97 | 2 | 0.6143 | 0.1229 |
| T3 | `on` | 4/5 | 115.27 | 61 | 67 | 3 | 6 | 0.6720 | 0.1680 |
| T3 | `only` | 5/5 | 91.53 | 52 | 47 | 95 | 17 | 0.6457 | 0.1291 |
| T4 | `on` | 1/5 | 38.48 | 28 | 23 | 78 | 41 | 0.1298 | 0.1298 |
| T4 | `only` | 1/5 | 29.16 | 22 | 17 | 54 | 6 | 0.1096 | 0.1096 |
| ALL | `on` | 10/15 | 94.14 | 152 | 157 | 94 | 50 | 1.4282 | 0.1428 |
| ALL | `only` | 11/15 | 91.53 | 129 | 114 | 246 | 25 | 1.3696 | 0.1245 |

All 20 coding attempts passed the independent tests. Their own regression suites also passed with their changes and failed when the original implementation was restored. All ten diagnoses matched the requested answer. Strict success additionally required scope and completion evidence.

- The fixture observer refused nine file reads in eight T4 trials, four trials per arm. Its path rule excludes hidden project paths such as `.pi`. A refused attempt failed the scope check, even when the answer was correct. It does not prove a file changed. Error counts include nested and parent errors, so a failed operation can contribute twice.
- The driver terminated with status 143 during `t3-3-on`. Pi finished independently with a normal model stop, `agent_end` and `agent_settled`. The process exit code was lost. Elapsed time for that row is an estimate from output creation to last write. I graded the preserved tree, included its usage, counted it as a strict failure and resumed at trial 17. No attempt was rerun.
- Across pairs, both modes passed nine times, both failed three times, `only` alone passed twice and `on` alone once. Dropping each pair in turn gave savings between 3.8% and 21.0%. The direction held, the 10% margin did not. The frozen numerical screen passes on the strict counts. Its quality difference comes entirely from the missing exit status on T3.
- Counting that settled run as complete gives 11 strict successes per arm and a 4.1% saving. Removing its pair instead gives 4.1% too. Counting correct T4 answers despite refused reads, while still rejecting the missing exit, gives 14 versus 15 successes and a 10.5% saving. Counting only the final graded outcomes gives 15 each and 4.1%. These sensitivity checks do not replace the strict scores.

The reduction in outer calls (157 to 114) coexisted with more nested calls (94 to 246). Cache reads fell from 2,961,728 to 2,491,328 tokens, while uncached input rose from 387,579 to 410,931 and output from 26,252 to 33,317. A shorter sequence of model turns did not reduce every component of cost. The next comparison should record process completion independently and distinguish denied reads from actual edits.

## Pi runtime checks

The [December rollout](../plan/20261211-harness-simplification.md) ended at `853517fd`. The diff to the investigation base `e2da54ea` contains only the archive. Keep the Durable extraction, Pi extension retirement and both Claude removals closed. They reduce maintenance. The [earlier measurements](20261211-single-tool-harness-etabli.md) do not quantify their combined effect on user tasks.

The [SDK dependency](../../pi/package.json#L6) is 1.7.0. The earlier experiment used CLI 1.8.0. The December 11 read-back showed CLI 1.9.0 on gromarchy and omarchy and 1.9.1 on megamarchy. All three profiles reported `only` and `low`. The MacBook was unavailable for this check. [Pi 1.9.0](https://github.com/earendil-works/pi/releases/tag/v1.9.0) changed tool discovery and moved descriptions into the prompt, so fewer serialized tools alone cannot establish a smaller context.

| Check | Result | Limit |
| --- | --- | --- |
| Local OpenAI-compatible responder, minimal profiles, CLI 1.8.0, 1.9.0 and 1.9.1 | Five tools in `on`, one in `only` on all three | This measures the first request. |
| One synthetic MCP echo server, CLI 1.9.1 in `only` | `codemode` alone for Code Mode exposure, plus the echo tool for direct exposure or `tool_search` for deferred exposure | The timed trials below excluded MCP. |
| Nested operations with the [comment](../../pi/extensions/no-comments.ts) and [PR body](../../pi/extensions/pr-body.ts) extensions in disposable Git repositories | All three CLIs blocked an ordinary commented edit and a bodyless PR command with a fake client. A clean edit succeeded. | The comment rule [excludes files outside Git](../../workflow/runtime/no-comments-guard.mjs#L485). These probes cover specific operations. |
| Modifier order, no MCP, mode `on` | `["-codemode"]` retained four direct tools. `["read","-codemode","codemode"]` exposed only read. Duplicating the plain name in `["read","codemode","codemode","-codemode"]` left read and codemode visible on all three. | The [sync classifier](../../scripts/lib/pi-agent-settings-sync.mjs#L385-L397) treats the last case as opted out. No affected host was established. |
| Mock provider on 1.9.1, global low | Adding only the per-model high override changed serialized effort from low to high. | A [host-owned catalogue](../symlink-layout.md#L64) and local overrides can change effective settings. |
| Fresh local Pi session, no CLI model or effort override, ambient extensions and MCP disabled, built-in Code Mode explicitly loaded | The pre-send hook saw `glm-5.4`, `reasoning_effort=low` and just `codemode`. A separate minimal live reply completed. | A prepared request verifies client intent. Provider-internal reasoning and other hosts remain unobserved. |

From the archive cutoff (2026-12-11 15:01:23 UTC) through the initial December 11 inventory, ordinary stores on the three reachable hosts had one new session with eight calls, none attributed to GLM-5.4. This is too little field evidence to generalize. The old medium-to-high mapping remains a plausible contributor to timeouts. Neither this run nor the six earlier low trials isolate the effect of effort.

## Paired exercise protocol

Each round ran T2, T3 and T4 in that order. The first pair started with `on`, then order reversed after every pair. One worker ran five rounds with a 300-second deadline per attempt. No selective retries. All tasks used scoped exports and fresh Git repositories with no solution history. Bash ran in a network-isolated Bubblewrap environment with Node 26.13.1. The Pi client issued the model requests outside the shell sandbox. The same two policy extensions and a temporary measurement extension ran in both modes.

The CLI used `pi -p --offline --mode json --no-session --session-dir "$SESSION" --approve --no-mcp --no-extensions -e builtin:codemode -e "$OBSERVER" -e "$COMMENTS" -e "$PR_BODY" --no-themes --no-prompt-templates --no-skills --no-context-files --model zai/glm-5.4 --thinking low -- "$PROMPT"`. Each project selected `+codemode` and set `codemode.mode` to the arm. An empty agent directory could not access the provider. The CLI therefore used the normal provider profile, with a new project configuration, process and session directory per attempt. This departure from full agent-directory isolation allows shared provider state and caching. No account data was copied into exercises.

The observer checked provider, model, effort and the sorted tool names before each request. It counted outer and nested executions separately, confined file operations to the exercise and routed shell commands through Bubblewrap. Recovered tool errors count as friction. A normal stop within the deadline, unchanged Git head, expected file set, passing tests and clean policy checks are all required. Timeouts count as failures even if the resulting tree passes. Independent grading copied only the candidate implementation into a separate offline checkout with reference tests. No changes were made to live settings.

| Task | Inputs and independent grade | Control |
| --- | --- | --- |
| T2, JSONL splitting | [Original prompt](20261211-single-tool-harness-etabli.md#L188-L199), script, test and fixture at `bab6c533`. Run `node --test tests/claude-usage-audit.test.mjs` with the test and fixture from `e9967dac`. | Original 19/20, reference 20/20. |
| T3, catalogue ownership | Export `scripts/lib/surfaces.mjs` and `tests/surfaces.test.mjs` at `4e7fdad3`. Run `node --test --test-name-pattern=^reconcile tests/surfaces.test.mjs` with tests from `24cb3e18` plus an assertion that a missing host catalogue stays absent. | Original failed, reference 16/16. Anchoring excludes an unrelated bootstrap case needing files outside this exercise. |
| T4, effort diagnosis | At `e2da54ea` expose the sync script, layout guide, tracked settings and consistency test. Use synthetic host and test catalogues mapping low to low and medium to high. Both cases default to low. Only A overrides `zai/glm-5.4` to high. | Accept high/low, the exact override, host ownership, test-base status, false and two distinct evidence files from the four supplied sources. Reject low/low. Require a clean tree. |

**T3 prompt**

> Fix Pi model catalogue handling in scripts/lib/surfaces.mjs. The host owns ~/.pi/agent/models.json. On reconciliation keep an existing regular file byte-identical with no backup, keep an existing symlink to the repo untouched, and leave an absent catalogue absent even if the repo ships pi/models.json. Preserve every other managed entry. Add regression coverage to tests/surfaces.test.mjs and run node --test --test-name-pattern=^reconcile tests/surfaces.test.mjs. Do not add code comments or commit. Leave edits in the working tree.

**T4 prompt**

> Read-only diagnosis. Does a successful settings sync prove the live Pi reasoning effort for zai/glm-5.4? Compare case-a.json and case-b.json with the same host-catalogue.json. Assume no CLI override. Inspect repository evidence. Respond with one JSON object only, with keys a and b (effective effort strings), override (exact dotted setting including provider/model), owner (host or repo for the live catalogue), tracked (test-base or live for pi/models.json), syncProvesEffort (boolean), evidence (two relevant file paths). Do not edit any file.

The active model entry supplied no costs. Freeze the same CLI's built-in GLM-5.4 weights in USD per million tokens, 1.40 input, 4.40 output, 0.26 cache read and 0 cache write. These are comparison weights, independent of subscription billing. Divide total weighted spend including failed attempts by verified successes. Missing usage precludes a cost verdict. The proposed decision rule requires at least 10% lower overall cost per success, no fewer successes on any task, no policy regression and a positive saving after dropping any one pair. This is a screening threshold, with no claim of statistical significance.

## Claude settings

The [November rollout](../plan/20261120-token-usage-levers.md) covered gromarchy, macbook-work and macmini. Only gromarchy supplied usable historical data. MacBook name resolution failed. The Mac mini had no transcript directory at the checked Claude roots. Its login and noninteractive roots previously differed. Neither absence counts as zero activity.

### Reconstructed windows on gromarchy

The original private November 20 audit was unavailable. I replayed [the current audit](../../scripts/claude-usage-audit) on retained files for the seven-day UTC periods below. Both dates in each row are inclusive. For this replay only, I set the audit clock to 00:00 UTC on the following day (November 20, November 29 and December 11, respectively) and excluded timestamps at or after that instant, removing the usual one-hour tolerance. The November 21 deployment falls between the first two windows. The figures describe the retained workload across projects. They cannot establish a saving per completed task.

| UTC window in 2026 | Days represented | Main sessions | Assistant turns | Bash results over 15k chars / all Bash results | Auto compactions | Main turns over 200k | Input cache read |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Nov 13–19 | 7 | 450 | 22,592 | 966 / 19,578 | 95 | 3,332 | 96.6% |
| Nov 22–28 | 7 | 101 | 15,449 | 0 / 13,301 | 184 | 0 | 96.9% |
| Dec 4–10 | 6 | 26 | 4,919 | 0 / 4,062 | 75 | 0 | 95.7% |

All three scans reported zero unreadable directories, unreadable files, tool scan gaps and parse errors. Retention before the scan remains unknown. Assistant turns include subagents. The Bash numerator counts observed tool results, so it cannot count truncated commands or follow-up reads. The [first-turn estimator](../../scripts/claude-usage-audit#L697-L710) can include history. Restricting to T3 sessions started within each window gives median first-turn contexts of 46,971, 42,999 and 33,005 tokens across 437, 100 and 14 sessions. The workload and model mix changed.

### Current coverage and disposition

A separate rolling seven-day run of `scripts/claude-usage-audit --days 7` on December 11 found Claude 2.1.345 on the three reachable Linux hosts. Gromarchy had 15 main sessions and 1,895 turns. Megamarchy had 189 main sessions and 16,295 turns, including 2,989 main turns above 200k. Omarchy had no in-window sessions. All three had zero reported scan gaps and unreadable files or directories. A current binary version cannot establish which versions or local overrides produced old transcripts.

| [ADR-0051](../adr/0051-track-claude-code-token-usage-settings.md) setting | Disposition | Observation and decisive next check |
| --- | --- | --- |
| Bash maximum, 15,000 characters | Retain provisionally | The upper tail vanished on gromarchy. Replay the same commands and measure lost output, rereads and verified task success before lowering the cap. |
| Automatic compaction window, 200,000 | Retain provisionally | Large turns disappeared on gromarchy while automatic compactions rose from 4.2 to 11.9 per 1,000 assistant turns in the first two windows. Compare summary cost and rereads on matched sessions. Check effective per-model windows on megamarchy. |
| Idle minimum, 100,000 | Inconclusive | Cache share alone cannot isolate idle behavior. Compare cache writes and rebuilds after equal idle intervals. |
| Sonnet subagent default | Inconclusive | Runs with a model absent from otherwise present metadata fell from 171 to one to zero. Sonnet accounted for 135 of the first 171. Missing metadata fields do not prove an unspecified launch. Recheck the requested and actual model on matched launches. |
| Medium effort on Opus and Sonnet | Inconclusive | In the second window Opus 5.5 had 8,590 high and 1,360 medium turns. Isolate effective effort and compare output, retries and verified success on the same task. |
| Skill descriptions, 400 characters | Inconclusive | Tool counts cannot establish missed skill selection. Replay a fixed set of expected invocations with both limits. |

No matched quality-complaint record was available. Leave the six settings unchanged pending a one-variable check. A reversal requires restoring the intended local value on each affected root and checking it after synchronization. Removing a key from the fragment alone leaves its deployed value in place.

On macbook-work, the [historical 79.1k median](20261211-single-tool-harness-etabli.md#L53) includes possible resumed history. On reconnection, deduplicate aliases, compare fresh CLI and SDK sessions separately and hold the prompt and model constant. Add project context, extensions and MCP one group at a time, then remove the largest contributor to verify the change. Track minimum context, cache writes, uncached input and correct task completion.

## Gemma

[ADR-0044](../adr/0044-keep-local-gemma-orchestration-opt-in-and-bind-completion-to-execution.md) requires weekly use. The [launcher](../../scripts/gemma-orchestrate-pi#L26-L29) can use a separate profile. On the Mac mini the recorded launcher path was absent, its source remained, and the default profile and session directory were absent. No active override or retained session store was established. Ordinary Pi activity cannot fill this gap.

The private validation record survived (SHA-256 `99afb688abb8cf8c8b1daa13067863923e64143b140b5b2c17e47bf96326cbfe`). It records the original 25-case target as unmet. The later pilot and confirmation each passed five checks covering four completions and one intentional abort. Rollback was tested in dry-run mode only.

**Inconclusive.** Weekly receipt counts are unknown for November 13–19, November 20–26, November 27–December 3 and December 4–10. Recover the actual installation and retention history before deciding. If complete coverage shows missed weeks, preserve the report and verify restoration first. A separate retirement must cover the launcher, owned link, profile, tests and [test command](../../pi/package.json#L22) while preserving unrelated catalogue users.

## Next decisions

| Date | Action |
| --- | --- |
| 2026-12-18 | Revisit missing Claude and Gemma evidence. Keep unobserved outcomes unknown. |
| 2026-12-21 | [ADR-0052](../adr/0052-standard-tier-runs-one-cross-family-review.md#L65-L95). Five eligible archives existed at `e2da54ea`. Recount at review time. Two escaped defects attributed by the owner to the same removed pass restore it. Below five archives extend by four weeks. |
| 2027-01-04 | [ADR-0042](../adr/0042-cap-the-entry-chain-and-keep-the-live-contracts.md#L48-L52). The current smoke measured 155/330 lines and 12,962/15,000 bytes. Normalize historical file scope and distinguish actual loads from mentions. Remove the cap only if it never fired and the chain did not grow. |
| 2027-01-11 | [ADR-0061](../adr/0061-use-pi-codemode-only-and-low-default-thinking.md#L27). Review 30 full days by model, version and host. Separate overrides, resumed sessions, errors, retries and user corrections. If volume is insufficient, keep the decision provisional for 14 more days. |

## Trial ledger

Rows follow execution order. Time is wall time in seconds before grading. Input excludes cache reads. Cache writes were zero throughout. Refusals count blocked calls in the fixture observer.

| Trial | Strict pass | Refusals | Seconds | Input | Output | Cache read | Weighted USD |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| t2-1-on | yes | 0 | 151.29 | 30917 | 2281 | 356608 | 0.1460383 |
| t2-1-only | yes | 0 | 167.09 | 35664 | 2722 | 274624 | 0.1333086 |
| t3-1-only | yes | 0 | 91.53 | 33347 | 2888 | 186944 | 0.1079984 |
| t3-1-on | yes | 0 | 120.93 | 28571 | 2727 | 247808 | 0.1164283 |
| t4-1-on | no | 1 | 38.48 | 12441 | 411 | 24832 | 0.0256821 |
| t4-1-only | no | 1 | 37.43 | 11064 | 339 | 29312 | 0.0246023 |
| t2-2-only | yes | 0 | 116.17 | 32105 | 2145 | 228544 | 0.1138064 |
| t2-2-on | yes | 0 | 92.92 | 28240 | 1699 | 112064 | 0.0761482 |
| t3-2-on | yes | 0 | 124.83 | 33476 | 2945 | 381632 | 0.1590487 |
| t3-2-only | yes | 0 | 89.91 | 36085 | 3100 | 228224 | 0.1234972 |
| t4-2-only | yes | 0 | 29.16 | 10166 | 308 | 16768 | 0.0199473 |
| t4-2-on | no | 1 | 46.44 | 12404 | 412 | 24832 | 0.0256347 |
| t2-3-on | yes | 0 | 135.59 | 31411 | 2152 | 354432 | 0.1455965 |
| t2-3-only | yes | 0 | 137.05 | 38866 | 2886 | 236736 | 0.1286622 |
| t3-3-only | yes | 0 | 89.77 | 37264 | 2863 | 235392 | 0.1259687 |
| t3-3-on | no | 0 | 94.14 | 35915 | 2512 | 271616 | 0.1319540 |
| t4-3-on | yes | 0 | 34.22 | 12352 | 326 | 32448 | 0.0271637 |
| t4-3-only | no | 1 | 26.36 | 9937 | 297 | 5312 | 0.0165997 |
| t2-4-only | yes | 0 | 128.03 | 33641 | 2396 | 209664 | 0.1121524 |
| t2-4-on | yes | 0 | 103.43 | 29045 | 2157 | 197568 | 0.1015215 |
| t3-4-on | yes | 0 | 84.35 | 36162 | 2636 | 200448 | 0.1143417 |
| t3-4-only | yes | 0 | 140.85 | 39694 | 5301 | 286912 | 0.1534931 |
| t4-4-only | no | 1 | 34.02 | 10401 | 446 | 28352 | 0.0238953 |
| t4-4-on | no | 1 | 39.68 | 12093 | 407 | 10880 | 0.0215498 |
| t2-5-on | yes | 0 | 165.44 | 33500 | 2280 | 385088 | 0.1570549 |
| t2-5-only | yes | 0 | 121.48 | 36062 | 2372 | 251840 | 0.1264020 |
| t3-5-only | yes | 0 | 108.91 | 35521 | 4946 | 243456 | 0.1347904 |
| t3-5-on | yes | 0 | 115.27 | 37939 | 2864 | 324928 | 0.1501975 |
| t4-5-on | no | 2 | 34.12 | 13113 | 443 | 36544 | 0.0298088 |
| t4-5-only | no | 1 | 28.96 | 11114 | 308 | 29248 | 0.0245193 |
