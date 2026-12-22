---
status: accepted
date: 2026-12-21
tags: [models, routing, claude]
affected_components: [claude/scopes/shared/agents, workflow/runtime/model-routing.json, workflow/runtime/adversary-model-policy.json, claude/README.md]
---

# Move the Claude agents and shared Claude routes to 5.6

This updates the Claude pins of ADR-0029. Exact model IDs stay pinned, so a CLI update cannot move an agent silently.

## Decision

- `adversary` runs on `claude-opus-5-6`. `reviewer`, `scout` and `worker` run on `claude-sonnet-5-6`. Effort, tools, prompts and turn limits do not change.
- The registry entries `models.opus` and `models.sonnet` and the Anthropic entry of the adversary pool name the same IDs.
- Claude Code 2.1.354 is the minimum on every host that links these agents. Upgrade the host before its checkout moves.

The registry is advisory (ADR-0029). Tasks that name `opus` or `sonnet` in `model-routing.json` now recommend 5.6:

| Task or route | Alias |
| --- | --- |
| `hybrid_plan_local_impl.advisory` | `opus` |
| `hybrid_plan_local_impl.fallback` | `sonnet` |
| `simple_plan_volume_tests_docs_commits.escalation` | `sonnet` |
| `interactive_app_ui_polish.primary` | `sonnet` |
| `cross_family_adversary_glm_author.escalation` | `opus` |
| `same_family_claude_adversary.primary` | `opus` |
| `opusplan`: planning, then execution | `opus`, `sonnet` |
| `author_family_routes`: `zai`, `openai`, `google`, `qwen` | `opus` |

Commands that pass a native alias, such as `opusplan`, or no model at all, such as `scripts/sota-advise`, still resolve through the host's Claude Code settings.

## Outside this decision

- The hybrid parent: `sota_parent_pool` and `scripts/hybrid-sota-dispatch` hold the pin, `workflow/skills/orchestration.md` and the notification text of `pi/extensions/qwen4-hybrid-router.ts` repeat it.
- The PR council default, in `skills/shared/pr-council-review/run.mjs`. It holds its own literal, and its paired comparison is recorded in ADR-0064.
- `modelSettings` in `claude/settings.skill-overrides.json`: `medium` is already the default effort of both 5.6 models.

## Sources

Read on 2026-12-21: [model configuration](https://code.claude.com/docs/en/model-config) for the minimum version and default effort, and the [Opus 5.6 prompting guide](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-6), which advises keeping existing prompts and changing them on observed behavior.
