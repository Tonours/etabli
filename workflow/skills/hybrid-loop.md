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
   default `claude:opus`) writes `PLAN.md` per `workflow/skills/plan-loop.md`
   § Slice design (`1–2 files`, `<= ~150 lines` per slice, exact contracts,
   mandatory `screenshots/` capture for UI/3D).
2. **Cross-Family Plan Adversary (`DRAFT → READY`)**: opposite frontier family
   (`codex:gpt-6.2-sol` against Claude, or `claude:opus` against Codex/Gemini)
   challenges `PLAN.md`, folds blocking fixes, and marks `Status: READY`.
3. **Local Qwen4 `/implement` (`$0`)**: `scripts/run-hybrid --from-plan`
   invokes `pi --model basalt-local/qwen4-35b-a3b-abliterated --thinking low`
   slice-by-slice without manual model switching.
4. **Automated Frontier Visual Verification Gate**: whenever PNG/JPG/WEBP
   screenshots exist (in `screenshots/` or `--visual-dir`), `run-hybrid` calls
   `scripts/run-reviewer --axis visual --images <files>` on a frontier vision
   model (`claude:opus` or `codex:gpt-6.2-sol`, never local Qwen). On `BLOCK`,
   exact `file:line` visual findings are sent back to local Qwen4 (`$0`) for a
   targeted fix + screenshot refresh + re-check.
5. **Cross-Family Code Review**: `scripts/run-reviewer --author-family qwen
   --axis logic --diff-base <BASE_SHA>` (plus `--axis threat` when server/API/
   auth/DB surfaces changed), with one local Qwen4 auto-fix round on `BLOCK`.
6. **Archive & Cost Telemetry**: once visual and code gates pass, archive
   `PLAN.md` per `workflow/skills/implementation-loop.md` steps 14–15 and
   report measured frontier vs local Qwen4 tokens and estimated savings from
   `summary.json`.
