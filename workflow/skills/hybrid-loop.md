# Hybrid Loop Contract (Frontier Plan & Gates + Local GPU Implement)

Zero-manual-model-switching route combining frontier planning, cross-family
verification, and free local implementation (default: `basalt-local/muse-glimmer-1.5`,
selectable via `--implementer glimmer|qwen4|nano`).

## When to use

Use `/hybrid` or `run-hybrid` for any non-trivial feature, fullstack app, API,
or browser/3D project where you want frontier architecture & visual quality
while offloading bulk slice coding and test iteration to local Qwen4 (`$0`).

## Sequence

1. **Frontier Plan (`DRAFT`)**: current frontier session (or `run-hybrid`
   default `claude:opus`, `effort=high`, automatic fallback to
   `codex:gpt-6.3-astra` `high` on failure/unavailability) writes `PLAN.md` per
   all of `workflow/skills/plan-loop.md`, its conditional sections included,
   with slices per § Slice design (`1–2 files`, `<= ~150 lines` per slice, exact
   contracts, mandatory `screenshots/` capture for UI/3D).
2. **Cross-Family Plan Adversary (`DRAFT → READY`)**: opposite frontier family
   (`codex:gpt-6.3-astra` against Claude, or `claude:opus` against Codex,
   `effort=high`) challenges `PLAN.md`, folds blocking fixes, and marks
   `Status: READY`.
3. **Local GPU `/implement` (`$0`)**: `scripts/run-hybrid --from-plan`
   runs a fresh-context `pi` pass per pending slice on the local model
   (`glimmer` by default with `--thinking xhigh`, or `qwen4` / `nano` with
   `--thinking low`; overridable via `--local-thinking`) without manual
   switching.
4. **Automated Frontier Visual Verification Gate**: whenever PNG/JPG/WEBP
   screenshots exist (in `screenshots/` or `--visual-dir`), `run-hybrid` calls
   `scripts/run-reviewer --axis visual --images <files>` on `claude:opus`
   (`effort=high`, automatic fallback `codex:gpt-6.3-astra` `high`; local models
   are refused). On `BLOCK`, exact `file:line` visual findings are sent back to
   the local model (`$0`) for a targeted fix + screenshot refresh + re-check.
5. **Cross-Family Code Review**: `scripts/run-reviewer --author-family <local>
   --axis logic --diff-base <BASE_SHA>` (plus `--axis threat` in parallel when
   server/API/auth/DB surfaces changed) on `claude:opus` (`effort=high`,
   fallback `codex:gpt-6.3-astra` `high`), with one local auto-fix round on `BLOCK`.
6. **Archive & Cost Telemetry**: once visual and code gates pass, archive
   `PLAN.md` per `workflow/skills/implementation-loop.md` steps 14–15 and
   report measured frontier vs local Qwen4 tokens and estimated savings from
   `summary.json`.
