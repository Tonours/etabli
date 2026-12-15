---
name: pr-council-review
description: Runs the cross-family council on a GitHub PR. Use on request, dry-run unless --post.
argument-hint: "<PR number or URL> [owner/repo] [--post] [--since FILE] [--reuse-review FILE|--no-reuse]"
allowed-tools: [Bash, Read, Glob, Grep]
---

# Run a PR council

From the repository with the open PR on origin run `~/.claude/scripts/pr-council-review/run.sh <PR> [owner/repo] [flags]` once. Default is a dry run. Use `--post` only when asked to publish. Never approve. Check that sharing this code with both configured providers is allowed.

Git supplies changed lines, base conventions and a lexical sample of callers and tests. For JavaScript and TypeScript it may add bounded syntax hints: changed function contracts, possible direct and two-hop callers (including named-import aliases and executable extensionless Node scripts), and a concrete `0`/`false`/empty-string check only when a `??`/`||` operator changed. These are possible relations, not proof of execution. Pi (GLM 5.4 with `--thinking off`, which can still incur reasoning tokens) traces behavior without the PR rationale. Claude (Sonnet 5.5) checks intent, linked changes, design and tests. Both run without tools. Only candidates trigger a fresh Sonnet check on nearby hunks and sampled declarations, without source labels or prior verdicts. Sampling can miss indirect calls. For supplemental context the runner checks up to five same-owner references in the body and the first 500 timeline events. It reads open collaborator PRs in this repo or a public sibling up to 16,000 bytes each. Ordinary issues add no context. Report sampling limits (`sample`, `linkLimits`) separately from failures (`gaps`). Deterministic limits allow a verdict on the target patch. Failed lookups block publication. See `workflow/skills/council-reuse.md` for evidence and delta rules. Use `--no-reuse` for fresh comparisons and to bypass syntax-cache reads and writes.

The parser is the pinned `council-typescript` alias in `pi/package.json`. In this repository install or refresh it with `bun install --cwd pi --frozen-lockfile --ignore-scripts`; never install or execute dependencies of the reviewed repository. If the parser is missing or parsing fails the lexical evidence remains and `sample.limits` discloses the gap. Syntax analysis reads at most 64 files (48 of them changed), 128 KiB per blob and 2 MiB across both revisions. Pure syntax facts are cached per blob in the owner-only `~/.pr-council-syntax` directory (at most 4 MiB per checkout, no source lines, patches, prompts or verdicts); path and caller links are rebuilt for every comparison. Delete that directory to reset the cache.

## Read the result

Read the terminal JSON and exit status together. Keep the directory printed on stderr private. Report the PR, head, coverage gaps, decisions, post id and report location. The OS temporary directory holds raw responses until cleaned. Remove the private directory after use unless keeping it for a follow-up. Treat missing output or a status mismatch as incomplete.

- `INCOMPLETE` (4) covers failed calls, timeouts, changed targets and write errors. `partial` rows are private unverified observations for local inspection only: do not treat them as confirmed, do not retry the readers automatically, and never POST them. A publication marked `attempted` may already exist. Check GitHub manually after any ambiguous write. Never retry a write automatically.
- `UNCERTAIN` (4) blocks publication even alongside confirmed findings.
- `FINDINGS` (1) retains confirmed issues. Only `--post` can submit one COMMENT review pinned to that head. Read `withheld` on dry runs. Unsupported comment text (mentions, links or provider names) and lines outside the remote patch require manual handling. The final head check and the write cannot be atomic.
- Only `GO` (0) satisfies delivery. Invalid arguments exit 2.

## Replay

Run `run.sh --replay BASE HEAD --intent-file FILE` with full commit IDs and a merge base. This reads Git objects locally and calls the models. Publication is disabled. Limits are 80 paths, 256 KiB of annotated patch, 512 KiB per prompt and 300 seconds per call.

For paired comparisons freeze the inputs, controls and known issues before running. Compare each reader, their union and the verified decisions in `report.json` by trigger and consequence. Check novel issues against the snapshot and count unknowns and incomplete runs separately. Use `usage.jsonl` for native input, cache writes, cache reads, output and elapsed time per attempt. Missing counters are unknown. Keep samples, reports and raw responses out of the repository.
