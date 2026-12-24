#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." >/dev/null 2>&1 && pwd)"
. "$ROOT_DIR/tests/lib/hash.sh"
DEPLOY_SCRIPT="$ROOT_DIR/scripts/deploy-agent-workflow"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

HOME_DIR="$TMP_DIR/home"
DRY_HOME_DIR="$TMP_DIR/dry-home"
WORK_HOME_DIR="$TMP_DIR/work-home"
mkdir -p "$HOME_DIR/.pi/agent" "$HOME_DIR/.claude/agents" "$HOME_DIR/.claude/skills" \
  "$HOME_DIR/.claude/commands" \
  "$TMP_DIR/personal-agents" "$TMP_DIR/external-skill"
printf 'personal agent\n' >"$TMP_DIR/personal-agents/personal.md"
printf 'personal command\n' >"$HOME_DIR/.claude/commands/recap.md"
printf 'external command\n' >"$TMP_DIR/external-command.md"
ln -s "$ROOT_DIR/claude/agents/playwright-generator.md" "$HOME_DIR/.claude/agents/playwright-generator.md"
ln -s "$TMP_DIR/personal-agents/personal.md" "$HOME_DIR/.claude/agents/personal.md"
ln -s "$TMP_DIR/external-command.md" "$HOME_DIR/.claude/commands/commit.md"
ln -s "$ROOT_DIR/claude/commands/plan.md" "$HOME_DIR/.claude/commands/plan.md"
ln -s "$ROOT_DIR/claude/scopes/shared/commands/front-quality.md" "$HOME_DIR/.claude/commands/front-quality.md"
ln -s "$ROOT_DIR/claude/scopes/shared/commands/plan-loop.md" "$HOME_DIR/.claude/commands/plan-loop.md"
ln -s "$ROOT_DIR/pi/skills/retired-skill" "$HOME_DIR/.claude/skills/retired-skill"
ln -s "$ROOT_DIR/claude/scopes/shared/skills/adr" "$HOME_DIR/.claude/skills/adr"
ln -s "$TMP_DIR/external-skill" "$HOME_DIR/.claude/skills/pr"
mkdir -p "$HOME_DIR/.pi/agent/skills" "$HOME_DIR/.pi/agent/agents"
ln -s "$ROOT_DIR/pi/skills/verify" "$HOME_DIR/.pi/agent/skills/verify"
ln -s "$ROOT_DIR/pi/agents/Explore.md" "$HOME_DIR/.pi/agent/agents/Explore.md"
# Codex home: the live layout (adapter as a relative link to a real file in
# skills/), a personal folder on a catalog name, a hidden folder, foreign links.
mkdir -p "$HOME_DIR/.codex/skills/personal-codex" "$HOME_DIR/.codex/skills/linear-ticket-create" "$HOME_DIR/.codex/skills/.system"
printf 'personal codex rules\n' >"$HOME_DIR/.codex/skills/AGENTS.md"
ln -s skills/AGENTS.md "$HOME_DIR/.codex/AGENTS.md"
mkdir -p "$HOME_DIR/.codex/skills/adr" && printf 'personal adr fork\n' >"$HOME_DIR/.codex/skills/adr/SKILL.md"
ln -s "$TMP_DIR/external-skill" "$HOME_DIR/.codex/skills/foreign-link"
ln -s "$TMP_DIR/elsewhere/.claude/skills/personal-only" "$HOME_DIR/.codex/skills/personal-only"
mkdir -p "$TMP_DIR/personal/skills/work/employer-docs-writing"
ln -s "$TMP_DIR/personal/skills/work/employer-docs-writing" "$HOME_DIR/.codex/skills/employer-docs-writing"

printf '%s\n' '{
  "defaultProvider": "kimi-for-coding",
  "defaultModel": "kimi-k2.6",
  "defaultThinkingLevel": "high",
  "enabledModels": [
    "custom/provider-model",
    "cursor/custom-personal-model",
    "cursor/claude-fable-5-1@300k",
    "zai/glm-5.3",
    "cursor/claude-sonnet-5@300k",
    "github-copilot/claude-sonnet-5",
    "opencode-go/grok-4.7",
    "xai/grok-4.7",
    "openai-codex/gpt-6-astra",
    "openai-codex/gpt-5.6",
    "openai-codex/gpt-5.6-luna",
    "openai-codex/gpt-5.6-terra",
    "openai-codex/gpt-5.6-sol"
  ],
  "packages": [
    "npm:@agwab/pi-workflow",
    {
      "source": "npm:@agwab/pi-workflow@0.7.0"
    },
    {
      "source": "npm:@agwab/pi-workflow-helper"
    },
    {
      "source": "npm:pi-subagents"
    },
    {
      "source": "npm:@zenspc/pi-pstack"
    },
    {
      "source": "local:etabli-workflow",
      "skills": ["plan-loop"]
    }
  ]
}' >"$HOME_DIR/.pi/agent/settings.json"

# The dry-run probe touches only DRY_HOME_DIR, so it overlaps the shared-home
# setup instead of blocking it.
"$DEPLOY_SCRIPT" --dry-run --home "$DRY_HOME_DIR" >/dev/null &
DRY_RUN_PID=$!

seed_stale_hooks() {
  mkdir -p "$1/.claude/hooks"
  ln -s "$ROOT_DIR/claude/hooks/outcome-metric-emit.mjs" "$1/.claude/hooks/outcome-metric-emit.mjs"
  ln -s "$ROOT_DIR/claude/hooks/proof-shadow.mjs" "$1/.claude/hooks/proof-shadow.mjs"
  ln -s "$ROOT_DIR/claude/hooks/../../private/offline-hook.mjs" "$1/.claude/hooks/offline-hook.mjs"
  ln -s "$ROOT_DIR/claude/hooks/renamed-hook.mjs" "$1/.claude/hooks/personal-alias.mjs"
  printf 'personal hook\n' >"$1/.claude/hooks/personal-hook.mjs"
}
seed_stale_hooks "$HOME_DIR"

# Scope validation fails before any home inspection, so the bogus-scope probe
# can run concurrently with the shared-home apply below.
(
  if ETABLI_SCOPE=bogus "$ROOT_DIR/scripts/deploy-agent-workflow" --dry-run --home "$DRY_HOME_DIR" >/dev/null 2>&1; then
    printf 'deploy accepted an invalid ETABLI_SCOPE instead of failing\n' >&2
    exit 1
  fi
) &
BOGUS_SCOPE_PID=$!

"$DEPLOY_SCRIPT" --apply --home "$HOME_DIR" >/dev/null

assert_link() {
  local path="$1"
  local expected="$2"

  if [ ! -L "$path" ]; then
    printf 'expected symlink: %s\n' "$path" >&2
    exit 1
  fi

  if [ "$(readlink "$path")" != "$expected" ]; then
    printf 'unexpected target for %s: %s\n' "$path" "$(readlink "$path")" >&2
    printf 'expected: %s\n' "$expected" >&2
    exit 1
  fi
}

assert_file() {
  [ -f "$1" ] || {
    printf 'expected file: %s\n' "$1" >&2
    exit 1
  }
}

assert_absent() {
  if [ -e "$1" ] || [ -L "$1" ]; then
    printf 'expected path to be absent: %s\n' "$1" >&2
    exit 1
  fi
}

assert_link "$HOME_DIR/.claude/CLAUDE.md" "$ROOT_DIR/claude/claude-global.md"
assert_link "$HOME_DIR/.claude/workflow" "$ROOT_DIR/workflow"
assert_link "$HOME_DIR/.claude/PLAN_TEMPLATE.md" "$ROOT_DIR/PLAN_TEMPLATE.md"
assert_link "$HOME_DIR/.claude/PLAN_TEMPLATE_FULL.md" "$ROOT_DIR/PLAN_TEMPLATE_FULL.md"
assert_absent "$HOME_DIR/.claude/commands/plan-loop.md"
assert_absent "$HOME_DIR/.claude/commands/plan.md"
assert_absent "$HOME_DIR/.claude/commands/front-quality.md"
assert_link "$HOME_DIR/.claude/skills/plan-loop" "$ROOT_DIR/skills/shared/plan-loop"
assert_link "$HOME_DIR/.claude/skills/adr" "$ROOT_DIR/skills/shared/adr"
assert_absent "$HOME_DIR/.pi/agent/skills/adr"
assert_absent "$HOME_DIR/.claude/skills/linear-ticket-create"
assert_absent "$HOME_DIR/.pi/agent/skills/linear-ticket-create"
# A foreign link on a managed name moves outside the discovery root.
assert_link "$HOME_DIR/.claude/skills/pr" "$ROOT_DIR/skills/shared/pr"
if find "$HOME_DIR/.claude/skills" -maxdepth 1 -name '*.bak.*' | grep -q .; then
  printf 'deploy left a skill backup inside the discovery root\n' >&2
  exit 1
fi
collision_backups=( "$HOME_DIR/.claude/skills.bak"/pr.bak.* )
[ "$(readlink "${collision_backups[0]}")" = "$TMP_DIR/external-skill" ] || {
  printf 'deploy did not keep the foreign skill link in skills.bak\n' >&2
  exit 1
}
assert_link "$HOME_DIR/.codex/AGENTS.md" "$ROOT_DIR/codex/AGENTS.md"
codex_backups=( "$HOME_DIR/.codex"/AGENTS.md.bak.* )
[ -L "${codex_backups[0]}" ] && grep -Fxq 'personal codex rules' "${codex_backups[0]}" || {
  printf 'deploy replaced the foreign Codex AGENTS.md without a working backup\n' >&2
  exit 1
}
adr_backups=( "$HOME_DIR/.codex/skills.bak"/adr.bak.* )
grep -Fxq 'personal adr fork' "${adr_backups[0]}/SKILL.md" || {
  printf 'deploy did not move the personal Codex adr folder to skills.bak\n' >&2
  exit 1
}
[ -d "$HOME_DIR/.codex/skills/.system" ] && [ -d "$HOME_DIR/.codex/skills/linear-ticket-create" ] || {
  printf 'deploy touched a hidden or out-of-scope Codex folder\n' >&2
  exit 1
}
assert_link "$HOME_DIR/.codex/skills/personal-only" "$TMP_DIR/elsewhere/.claude/skills/personal-only"
# A foreign link whose path only ends like an out-of-scope catalog skill stays.
assert_link "$HOME_DIR/.codex/skills/employer-docs-writing" "$TMP_DIR/personal/skills/work/employer-docs-writing"
assert_link "$HOME_DIR/.codex/workflow" "$ROOT_DIR/workflow"
assert_link "$HOME_DIR/.codex/PLAN_TEMPLATE.md" "$ROOT_DIR/PLAN_TEMPLATE.md"
assert_link "$HOME_DIR/.codex/skills/plan-loop" "$ROOT_DIR/skills/shared/plan-loop"
assert_link "$HOME_DIR/.codex/skills/adr" "$ROOT_DIR/skills/shared/adr"
[ -d "$HOME_DIR/.codex/skills/personal-codex" ] || { printf 'deploy moved a personal Codex skill folder\n' >&2; exit 1; }
assert_link "$HOME_DIR/.codex/skills/foreign-link" "$TMP_DIR/external-skill"
# Codex skills stay out of every root Pi reads.
assert_absent "$HOME_DIR/.agents"
# A Codex skills root that resolves inside a Pi root (Pi may scan nested
# folders) or onto one is refused, not written through.
SHARED_HOME_DIR="$TMP_DIR/shared-codex-home"
mkdir -p "$SHARED_HOME_DIR/.pi/agent/skills/codex" "$SHARED_HOME_DIR/.codex"
ln -s ../.pi/agent/skills/codex "$SHARED_HOME_DIR/.codex/skills"
if ETABLI_SKIP_LIVE_CHECKS=1 "$DEPLOY_SCRIPT" --apply --home "$SHARED_HOME_DIR" >"$TMP_DIR/shared-codex.out" 2>&1; then
  printf 'deploy accepted a Codex skills root inside a Pi root\n' >&2
  exit 1
fi
grep -Fq 'Codex links skipped' "$TMP_DIR/shared-codex.out" || { cat "$TMP_DIR/shared-codex.out" >&2; exit 1; }
assert_absent "$SHARED_HOME_DIR/.pi/agent/skills/codex/adr"
assert_link "$SHARED_HOME_DIR/.pi/agent/skills/plan-loop" "$ROOT_DIR/skills/shared/plan-loop"
AGENTS_HOME_DIR="$TMP_DIR/agents-codex-home"
mkdir -p "$AGENTS_HOME_DIR/.codex/skills" "$AGENTS_HOME_DIR/.agents"
ln -s ../.codex/skills "$AGENTS_HOME_DIR/.agents/skills"
if ETABLI_SKIP_LIVE_CHECKS=1 "$DEPLOY_SCRIPT" --apply --home "$AGENTS_HOME_DIR" >"$TMP_DIR/agents-codex.out" 2>&1; then
  printf 'deploy wrote Codex skills into a root Pi reads through ~/.agents/skills\n' >&2
  exit 1
fi
assert_absent "$AGENTS_HOME_DIR/.codex/skills/adr"
PI_CODEX_HOME_DIR="$TMP_DIR/pi-codex-home"
mkdir -p "$PI_CODEX_HOME_DIR/.pi/agent"
ln -s .pi/agent "$PI_CODEX_HOME_DIR/.codex"
if ETABLI_SKIP_LIVE_CHECKS=1 "$DEPLOY_SCRIPT" --apply --home "$PI_CODEX_HOME_DIR" >"$TMP_DIR/pi-codex.out" 2>&1; then
  printf 'deploy wrote the Codex adapter through a ~/.codex link into ~/.pi/agent\n' >&2
  exit 1
fi
assert_link "$PI_CODEX_HOME_DIR/.pi/agent/AGENTS.md" "$ROOT_DIR/workflow/agent-rules.md"
# A Pi root nested under a Codex destination is refused too.
NESTED_HOME_DIR="$TMP_DIR/nested-pi-home"
mkdir -p "$NESTED_HOME_DIR/.codex/skills/adr" "$NESTED_HOME_DIR/.agents"
printf 'personal adr\n' >"$NESTED_HOME_DIR/.codex/skills/adr/SKILL.md"
ln -s ../.codex/skills/adr "$NESTED_HOME_DIR/.agents/skills"
if ETABLI_SKIP_LIVE_CHECKS=1 "$DEPLOY_SCRIPT" --apply --home "$NESTED_HOME_DIR" >"$TMP_DIR/nested-pi.out" 2>&1; then
  printf 'deploy accepted a Pi root nested under ~/.codex/skills\n' >&2
  exit 1
fi
grep -Fxq 'personal adr' "$NESTED_HOME_DIR/.agents/skills/SKILL.md" || { printf 'deploy moved a folder Pi reads\n' >&2; exit 1; }
ENTRY_HOME_DIR="$TMP_DIR/entry-pi-home"
mkdir -p "$ENTRY_HOME_DIR/.codex/skills/adr" "$ENTRY_HOME_DIR/.agents/skills"
printf 'personal adr\n' >"$ENTRY_HOME_DIR/.codex/skills/adr/SKILL.md"
ln -s ../../.codex/skills/adr "$ENTRY_HOME_DIR/.agents/skills/personal"
if ETABLI_SKIP_LIVE_CHECKS=1 "$DEPLOY_SCRIPT" --apply --home "$ENTRY_HOME_DIR" >"$TMP_DIR/entry-pi.out" 2>&1; then
  printf 'deploy accepted a Pi skill entry inside ~/.codex/skills\n' >&2
  exit 1
fi
grep -Fxq 'personal adr' "$ENTRY_HOME_DIR/.agents/skills/personal/SKILL.md" || { printf 'deploy moved a skill Pi reads\n' >&2; exit 1; }
grep -Fq 'Codex links skipped:' "$TMP_DIR/entry-pi.out" || { cat "$TMP_DIR/entry-pi.out" >&2; exit 1; }
LOOP_HOME_DIR="$TMP_DIR/loop-codex-home"
mkdir -p "$LOOP_HOME_DIR"
ln -s .codex "$LOOP_HOME_DIR/.codex"
if ETABLI_SKIP_LIVE_CHECKS=1 "$DEPLOY_SCRIPT" --apply --home "$LOOP_HOME_DIR" >"$TMP_DIR/loop-codex.out" 2>&1; then
  printf 'deploy accepted an unresolvable ~/.codex\n' >&2
  exit 1
fi
grep -Fq 'Codex links skipped: cannot resolve' "$TMP_DIR/loop-codex.out" || { cat "$TMP_DIR/loop-codex.out" >&2; exit 1; }
assert_file "$HOME_DIR/.claude/commands/recap.md"
grep -Fxq 'personal command' "$HOME_DIR/.claude/commands/recap.md"
assert_link "$HOME_DIR/.claude/commands/commit.md" "$TMP_DIR/external-command.md"
assert_link "$HOME_DIR/.claude/hooks/read-only-agent-guard.mjs" "$ROOT_DIR/claude/hooks/read-only-agent-guard.mjs"
assert_absent "$HOME_DIR/.claude/hooks/outcome-metric-emit.mjs"
assert_absent "$HOME_DIR/.claude/hooks/proof-shadow.mjs"
assert_link "$HOME_DIR/.claude/hooks/offline-hook.mjs" "$ROOT_DIR/claude/hooks/../../private/offline-hook.mjs"
assert_link "$HOME_DIR/.claude/hooks/personal-alias.mjs" "$ROOT_DIR/claude/hooks/renamed-hook.mjs"
grep -Fxq 'personal hook' "$HOME_DIR/.claude/hooks/personal-hook.mjs"
HOOK_DRY_HOME_DIR="$TMP_DIR/hook-dry-home"
seed_stale_hooks "$HOOK_DRY_HOME_DIR"
"$DEPLOY_SCRIPT" --dry-run --home "$HOOK_DRY_HOME_DIR" >"$TMP_DIR/hook-dry.txt"
grep -Fq 'stale Claude hook proof-shadow.mjs' "$TMP_DIR/hook-dry.txt"
assert_link "$HOOK_DRY_HOME_DIR/.claude/hooks/proof-shadow.mjs" "$ROOT_DIR/claude/hooks/proof-shadow.mjs"
RELOCATED_HOME_DIR="$TMP_DIR/relocated-home"
RELOCATED_CLAUDE_DIR="$RELOCATED_HOME_DIR/relocated-claude"
mkdir -p "$RELOCATED_CLAUDE_DIR/hooks"
ln -s "$ROOT_DIR/claude/hooks/proof-shadow.mjs" "$RELOCATED_CLAUDE_DIR/hooks/proof-shadow.mjs"
mkdir -p "$RELOCATED_CLAUDE_DIR/commands"
ln -s "$ROOT_DIR/claude/commands/plan-loop.md" "$RELOCATED_CLAUDE_DIR/commands/plan-loop.md"
ln -s "$TMP_DIR/unmounted-volume/personal-claude.md" "$RELOCATED_CLAUDE_DIR/CLAUDE.md"
ln -s "$ROOT_DIR/../personal/review-rubric.md" "$RELOCATED_CLAUDE_DIR/review-rubric.md"
node -e '
const f = require(process.argv[1]);
require("fs").writeFileSync(process.argv[2], JSON.stringify({ hooks: f.hooks }));
' "$ROOT_DIR/claude/settings.workflow-hooks.json" "$RELOCATED_CLAUDE_DIR/settings.json"
RELOCATED_NODE_DIR="$(dirname "$(node -e 'process.stdout.write(process.execPath)')")"
HOME="$RELOCATED_HOME_DIR" CLAUDE_CONFIG_DIR="$RELOCATED_CLAUDE_DIR" PATH="$RELOCATED_NODE_DIR:$PATH" \
  ETABLI_SKIP_LIVE_CHECKS=1 "$DEPLOY_SCRIPT" --apply --home "$RELOCATED_HOME_DIR" >/dev/null
assert_absent "$RELOCATED_CLAUDE_DIR/hooks/proof-shadow.mjs"
assert_absent "$RELOCATED_CLAUDE_DIR/commands/plan-loop.md"
if ls "$RELOCATED_CLAUDE_DIR/commands"/plan-loop.md.bak.* >/dev/null 2>&1; then
  printf 'deploy backed up a dangling managed link\n' >&2
  exit 1
fi
assert_link "$RELOCATED_CLAUDE_DIR/CLAUDE.md" "$ROOT_DIR/claude/claude-global.md"
assert_link "$RELOCATED_CLAUDE_DIR/skills/adr" "$ROOT_DIR/skills/shared/adr"
CLAUDE_CONFIG_DIR="$RELOCATED_CLAUDE_DIR" "$ROOT_DIR/scripts/claude-hooks-check" >/dev/null
backups=( "$RELOCATED_CLAUDE_DIR"/CLAUDE.md.bak.* )
[ -L "${backups[0]}" ] || {
  printf 'deploy dropped a dangling unmanaged link without a backup\n' >&2
  exit 1
}
rubric_backups=( "$RELOCATED_CLAUDE_DIR"/review-rubric.md.bak.* )
[ -L "${rubric_backups[0]}" ] || {
  printf 'deploy dropped a dotdot dangling link without a backup\n' >&2
  exit 1
}
ISOLATED_HOME_DIR="$TMP_DIR/isolated-home"
OUTSIDE_CLAUDE_DIR="$TMP_DIR/outside-claude"
mkdir -p "$ISOLATED_HOME_DIR" "$OUTSIDE_CLAUDE_DIR"
ln -s "$OUTSIDE_CLAUDE_DIR" "$ISOLATED_HOME_DIR/claude-alias"
for outside_config in "$OUTSIDE_CLAUDE_DIR" "$ISOLATED_HOME_DIR/../outside-claude" "$ISOLATED_HOME_DIR/claude-alias"; do
  HOME="$ISOLATED_HOME_DIR" CLAUDE_CONFIG_DIR="$outside_config" PATH="$RELOCATED_NODE_DIR:$PATH" \
    ETABLI_SKIP_LIVE_CHECKS=1 "$DEPLOY_SCRIPT" --apply --home "$ISOLATED_HOME_DIR" >/dev/null
done
if [ -n "$(ls -A "$OUTSIDE_CLAUDE_DIR")" ]; then
  printf 'deploy under a disposable HOME wrote into an outside CLAUDE_CONFIG_DIR\n' >&2
  exit 1
fi
assert_link "$ISOLATED_HOME_DIR/.claude/CLAUDE.md" "$ROOT_DIR/claude/claude-global.md"
assert_link "$HOME_DIR/.claude/hooks/read-only-agent-guard.mjs" "$ROOT_DIR/claude/hooks/read-only-agent-guard.mjs"
assert_link "$HOME_DIR/.claude/settings.workflow-hooks.json" "$ROOT_DIR/claude/settings.workflow-hooks.json"
assert_link "$HOME_DIR/.claude/statusline-command.sh" "$ROOT_DIR/claude/statusline-command.sh"
assert_link "$HOME_DIR/.claude/skills/adr" "$ROOT_DIR/skills/shared/adr"
assert_absent "$HOME_DIR/.claude/skills/frontend-css-ui-ux"
assert_absent "$HOME_DIR/.claude/skills/css-layout-primitives"
assert_absent "$HOME_DIR/.claude/skills/css-only-components"
assert_absent "$HOME_DIR/.claude/skills/css-debugging"
assert_absent "$HOME_DIR/.claude/skills/retired-skill"
assert_absent "$HOME_DIR/.claude/skills/vercel-react-best-practices"
assert_absent "$HOME_DIR/.claude/skills/vercel-composition-patterns"
assert_link "$HOME_DIR/.claude/agents/scout.md" "$ROOT_DIR/claude/scopes/shared/agents/scout.md"
assert_link "$HOME_DIR/.claude/agents/worker.md" "$ROOT_DIR/claude/scopes/shared/agents/worker.md"
assert_link "$HOME_DIR/.claude/agents/reviewer.md" "$ROOT_DIR/claude/scopes/shared/agents/reviewer.md"
assert_absent "$HOME_DIR/.claude/agents/playwright-generator.md"
assert_link "$HOME_DIR/.claude/agents/personal.md" "$TMP_DIR/personal-agents/personal.md"
assert_absent "$HOME_DIR/.claude/scripts/claude-bin.sh"
assert_absent "$HOME_DIR/.claude/skills/ember-employer-suite"
assert_absent "$HOME_DIR/.claude/skills/adonisjs-suite"

for retired_surface in .config/devin .agents; do
  assert_absent "$ISOLATED_HOME_DIR/$retired_surface"
done

if [ -e "$HOME_DIR/.claude/skills/employer-backend-suite" ]; then
  printf 'work-scope skill deployed without a declared scope: %s\n' \
    "$HOME_DIR/.claude/skills/employer-backend-suite" >&2
  exit 1
fi

# The work-scope deploy only touches WORK_HOME_DIR, so it runs concurrently
# with the shared-home assertions; its failures propagate through wait.
(
  mkdir -p \
    "$WORK_HOME_DIR/.pi/agent/skills" \
    "$WORK_HOME_DIR/.claude/skills" \
    "$WORK_HOME_DIR/.claude/scripts" \
    "$WORK_HOME_DIR/.codex/skills" \
    "$WORK_HOME_DIR/.local/bin" \
    "$WORK_HOME_DIR/external-skill"
  for retired_skill in mattpocock/skills/engineering/codebase-design mattpocock/skills/engineering/research cloudflare/skills/security-audit; do
    for surface in .claude .codex; do
      ln -s "$ROOT_DIR/vendor/$retired_skill" "$WORK_HOME_DIR/$surface/skills/${retired_skill##*/}"
    done
  done
  for retired_script in security-audit-glm gemma-orchestrate-pi deploy-workflow; do
    ln -s "$ROOT_DIR/scripts/$retired_script" "$WORK_HOME_DIR/.local/bin/$retired_script"
  done
  ln -s "$TMP_DIR/personal-missing-tool" "$WORK_HOME_DIR/.local/bin/personal-missing-tool"
  ln -s "$ROOT_DIR/claude/scopes/work/scripts/retired-routine" "$WORK_HOME_DIR/.claude/scripts/retired-routine"
  ln -s "$TMP_DIR/personal-missing-script" "$WORK_HOME_DIR/.claude/scripts/personal-missing-script"
  ln -s "$ROOT_DIR/vendor/adonisjs-skills/skills/adonisjs-suite" "$WORK_HOME_DIR/.pi/agent/skills/adonisjs-suite"
  ln -s "$ROOT_DIR/vendor/adonisjs-skills/skills/adonisjs-suite" "$WORK_HOME_DIR/.claude/skills/adonisjs-suite"

  ETABLI_SCOPE=work "$DEPLOY_SCRIPT" --apply --home "$WORK_HOME_DIR" >/dev/null
  assert_link "$WORK_HOME_DIR/.claude/scripts/claude-bin.sh" "$ROOT_DIR/claude/scopes/work/scripts/claude-bin.sh"
  assert_absent "$WORK_HOME_DIR/.claude/scripts/retired-routine"
  for surface in .claude .codex; do
    for retired_skill in codebase-design research security-audit; do
      assert_absent "$WORK_HOME_DIR/$surface/skills/$retired_skill"
    done
    assert_link "$WORK_HOME_DIR/$surface/skills/grilling" "$ROOT_DIR/vendor/mattpocock/skills/productivity/grilling"
  done
  for retired_script in security-audit-glm gemma-orchestrate-pi deploy-workflow; do
    assert_absent "$WORK_HOME_DIR/.local/bin/$retired_script"
  done
  assert_link "$WORK_HOME_DIR/.local/bin/personal-missing-tool" "$TMP_DIR/personal-missing-tool"
  assert_link "$WORK_HOME_DIR/.claude/scripts/personal-missing-script" "$TMP_DIR/personal-missing-script"
  assert_link "$WORK_HOME_DIR/.claude/scripts/pr-autoreview" "$ROOT_DIR/claude/scopes/work/scripts/pr-autoreview"
  assert_link "$WORK_HOME_DIR/.claude/skills/employer-backend-suite" "$ROOT_DIR/skills/work/employer-backend-suite"
  assert_absent "$WORK_HOME_DIR/.pi/agent/skills/employer-backend-suite"
  assert_link "$WORK_HOME_DIR/.claude/skills/linear-ticket-create" "$ROOT_DIR/skills/work/linear-ticket-create"
  assert_link "$WORK_HOME_DIR/.pi/agent/skills/linear-ticket-create" "$ROOT_DIR/skills/work/linear-ticket-create"
  assert_link "$WORK_HOME_DIR/.claude/skills/pr-council-review" "$ROOT_DIR/skills/shared/pr-council-review"
  assert_link "$WORK_HOME_DIR/.pi/agent/skills/pr-council-review" "$ROOT_DIR/skills/shared/pr-council-review"
  assert_absent "$WORK_HOME_DIR/.claude/skills/adr"
  assert_absent "$WORK_HOME_DIR/.pi/agent/skills/adonisjs-suite"
  assert_absent "$WORK_HOME_DIR/.claude/skills/adonisjs-suite"
  assert_absent "$WORK_HOME_DIR/.grok"
  assert_link "$WORK_HOME_DIR/.codex/skills/linear-ticket-create" "$ROOT_DIR/skills/work/linear-ticket-create"
  assert_absent "$WORK_HOME_DIR/.codex/skills/adr"
  for retired_surface in .config/devin .agents; do
    assert_absent "$WORK_HOME_DIR/$retired_surface"
  done
) &
WORK_SCOPE_PID=$!

assert_link "$HOME_DIR/.pi/agent/AGENTS.md" "$ROOT_DIR/workflow/agent-rules.md"
assert_link "$HOME_DIR/.pi/agent/workflow" "$ROOT_DIR/workflow"
assert_link "$HOME_DIR/.pi/agent/PLAN_TEMPLATE.md" "$ROOT_DIR/PLAN_TEMPLATE.md"
assert_link "$HOME_DIR/.pi/agent/PLAN_TEMPLATE_FULL.md" "$ROOT_DIR/PLAN_TEMPLATE_FULL.md"
assert_link "$HOME_DIR/.pi/scripts" "$ROOT_DIR/scripts"
assert_link "$HOME_DIR/.pi/workflow" "$ROOT_DIR/workflow"
assert_link "$HOME_DIR/.pi/agent/extensions" "$ROOT_DIR/pi/extensions"
assert_absent "$HOME_DIR/.pi/agent/subagents.json"
assert_absent "$HOME_DIR/.pi/agent/agents/Explore.md"
assert_link "$HOME_DIR/.pi/agent/skills/plan-loop" "$ROOT_DIR/skills/shared/plan-loop"
assert_link "$HOME_DIR/.pi/agent/skills/pr" "$ROOT_DIR/skills/shared/pr"
assert_absent "$HOME_DIR/.pi/agent/skills/verify"
assert_absent "$HOME_DIR/.pi/agent/skills/vercel-react-best-practices"
assert_link "$HOME_DIR/.pi/settings.json" "$ROOT_DIR/pi/settings.json"
assert_file "$HOME_DIR/.pi/agent/settings.json"

DANGLING_HOME_DIR="$TMP_DIR/dangling-home"
mkdir -p "$DANGLING_HOME_DIR/.pi/agent"
ln -s "$TMP_DIR/missing-pi-settings.json" "$DANGLING_HOME_DIR/.pi/agent/settings.json"
"$DEPLOY_SCRIPT" --apply --home "$DANGLING_HOME_DIR" >/dev/null
assert_file "$DANGLING_HOME_DIR/.pi/agent/settings.json"
if [ -L "$DANGLING_HOME_DIR/.pi/agent/settings.json" ]; then
  printf 'deploy did not replace dangling Pi settings symlink with a local file\n' >&2
  exit 1
fi

INSTALL_HOME_DIR="$TMP_DIR/install-home"
mkdir -p "$INSTALL_HOME_DIR/.pi/agent"
printf 'unmanaged target\n' >"$TMP_DIR/wrong-agent-source"
ln -s "$TMP_DIR/wrong-agent-source" "$INSTALL_HOME_DIR/.pi/agent/AGENTS.md"
printf '%s\n' '{"defaultProvider":"custom","defaultModel":"personal-model","enabledModels":[],"packages":[]}' \
  >"$INSTALL_HOME_DIR/.pi/agent/settings.json"
ETABLI_DEPLOY_CALLER=install "$DEPLOY_SCRIPT" --apply --home "$INSTALL_HOME_DIR" >/dev/null
assert_link "$INSTALL_HOME_DIR/.pi/agent/AGENTS.md" "$ROOT_DIR/workflow/agent-rules.md"
if find "$INSTALL_HOME_DIR/.pi/agent" -maxdepth 1 -name 'AGENTS.md.bak.*' | grep -q .; then
  printf 'installer convergence backed up a managed symlink instead of replacing it\n' >&2
  exit 1
fi
node - "$INSTALL_HOME_DIR/.pi/agent/settings.json" <<'NODE'
const fs = require("node:fs");
const settings = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
if (!settings.enabledModels.includes("custom/personal-model")) {
  throw new Error("installer convergence did not preserve the custom default model");
}
NODE

grep -Fq 'for (const suffix of [".mjs", ".sh"])' "$ROOT_DIR/scripts/lib/surfaces.mjs" || {
  printf 'deploy must reconcile both JavaScript and shell Claude hooks\n' >&2
  exit 1
}

node - "$HOME_DIR/.pi/agent/settings.json" <<'NODE'
const fs = require("node:fs");
const settings = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const packages = Array.isArray(settings.packages) ? settings.packages : [];

function sourceOf(entry) {
  if (typeof entry === "string") return entry;
  if (entry && typeof entry === "object") return entry.source;
  return null;
}

function hasObjectSource(source) {
  return packages.some((entry) => entry && typeof entry === "object" && entry.source === source);
}

function packageBySource(source) {
  return packages.find((entry) => entry && typeof entry === "object" && entry.source === source);
}

if (packages.some((entry) => /^npm:(pi-subagents|@tintinweb\/pi-subagents)(@|$)/.test(sourceOf(entry) ?? ""))) {
  throw new Error("retired pi-subagents package was kept");
}

if (hasObjectSource("local:etabli-workflow")) {
  throw new Error("retired local:etabli-workflow keeper list was kept");
}

if (hasObjectSource("npm:@zenspc/pi-pstack")) {
  throw new Error("npm:@zenspc/pi-pstack must stay removed");
}

if (!Array.isArray(settings.skills) || !settings.skills.every((pattern) => pattern.startsWith("!"))) {
  throw new Error("top-level skills deny-list missing or not deny-only");
}

if (packages.some((entry) => /^npm:(@tintinweb\/pi-tasks|pi-lens)(@|$)/.test(sourceOf(entry) ?? ""))) {
  throw new Error("retired pi-tasks or pi-lens package was kept");
}

if (packages.some((entry) => {
  const source = sourceOf(entry);
  return typeof source === "string" &&
    (source === "npm:@agwab/pi-workflow" || source.startsWith("npm:@agwab/pi-workflow@"));
})) {
  throw new Error("removed pi-workflow package source was kept");
}

if (!hasObjectSource("npm:@agwab/pi-workflow-helper")) {
  throw new Error("unrelated package with a similar prefix was removed");
}

if (settings.defaultProvider !== "kimi-for-coding" ||
    settings.defaultModel !== "kimi-k2.6") {
  throw new Error("local Pi defaults were overwritten");
}
if (settings.defaultThinkingLevel !== "low") {
  throw new Error(`tracked defaultThinkingLevel did not converge to low: ${JSON.stringify(settings.defaultThinkingLevel)}`);
}
if (settings.codemode?.mode !== "on") {
  throw new Error(`tracked codemode.mode did not converge to on: ${JSON.stringify(settings.codemode)}`);
}

const enabledModels = Array.isArray(settings.enabledModels) ? settings.enabledModels : [];
for (const model of [
  "custom/provider-model",
  "cursor/custom-personal-model",
  "zai/glm-5.4",
  "zai/glm-5.3-flash",
]) {
  if (!enabledModels.includes(model)) throw new Error(`missing preserved or managed model: ${model}`);
}
for (const model of ["zai/glm-5.3", "openai-codex/gpt-5.6-luna", "openai-codex/gpt-5.6-sol", "cursor/claude-fable-5-1@300k", "cursor/claude-sonnet-5@300k", "github-copilot/claude-sonnet-5", "opencode-go/grok-4.7", "xai/grok-4.7", "openai-codex/gpt-6-astra"]) {
  if (enabledModels.includes(model)) throw new Error(`retired model kept after deploy: ${model}`);
}
// Bare gpt-5.6 alias remains retired.
if (enabledModels.includes("openai-codex/gpt-5.6")) {
  throw new Error("legacy bare openai-codex/gpt-5.6 alias was kept");
}
NODE

settings_before="$(hash256 "$HOME_DIR/.pi/agent/settings.json" | awk '{print $1}')"
"$DEPLOY_SCRIPT" --apply --home "$HOME_DIR" >/dev/null
settings_after="$(hash256 "$HOME_DIR/.pi/agent/settings.json" | awk '{print $1}')"
if [ "$settings_before" != "$settings_after" ]; then
  printf 'second deploy changed Pi settings; sync is not idempotent\n' >&2
  exit 1
fi

SECOND_DRY_RUN_OUTPUT="$TMP_DIR/second-dry-run.out"
"$DEPLOY_SCRIPT" --dry-run --home "$HOME_DIR" >"$SECOND_DRY_RUN_OUTPUT"
if grep -q '^WOULD_' "$SECOND_DRY_RUN_OUTPUT"; then
  printf 'second deploy dry run still reports drift\n' >&2
  cat "$SECOND_DRY_RUN_OUTPUT" >&2
  exit 1
fi

# Check mode reports Codex drift and exits 1.
rm "$HOME_DIR/.codex/AGENTS.md" "$HOME_DIR/.codex/skills/plan-loop"
if ETABLI_SKIP_LIVE_CHECKS=1 "$DEPLOY_SCRIPT" --check --home "$HOME_DIR" >"$TMP_DIR/codex-drift.out" 2>&1; then
  printf 'check mode passed with Codex drift\n' >&2
  exit 1
fi
grep -Fq 'Codex AGENTS.md missing' "$TMP_DIR/codex-drift.out" && grep -Fq 'Codex skill plan-loop missing' "$TMP_DIR/codex-drift.out" || {
  printf 'check mode did not name the Codex drift:\n' >&2
  cat "$TMP_DIR/codex-drift.out" >&2
  exit 1
}
ETABLI_SKIP_LIVE_CHECKS=1 "$DEPLOY_SCRIPT" --apply --home "$HOME_DIR" >/dev/null

ln -s "$ROOT_DIR/pi/agents/Explore.md" "$HOME_DIR/.pi/agent/agents/Explore.md"
if ETABLI_SKIP_LIVE_CHECKS=1 "$DEPLOY_SCRIPT" --check --home "$HOME_DIR" >"$TMP_DIR/explore-drift.out" 2>&1; then
  printf 'check mode passed with retired Explore.md symlink\n' >&2
  exit 1
fi
grep -Fq 'retired Pi agent Explore.md' "$TMP_DIR/explore-drift.out" || {
  printf 'check mode did not report retired Pi agent Explore.md:\n' >&2
  cat "$TMP_DIR/explore-drift.out" >&2
  exit 1
}
assert_link "$HOME_DIR/.pi/agent/agents/Explore.md" "$ROOT_DIR/pi/agents/Explore.md"
ETABLI_SKIP_LIVE_CHECKS=1 "$DEPLOY_SCRIPT" --apply --home "$HOME_DIR" >/dev/null
assert_absent "$HOME_DIR/.pi/agent/agents/Explore.md"

EXPLORE_PERSONAL_HOME="$TMP_DIR/explore-personal-home"
mkdir -p "$EXPLORE_PERSONAL_HOME/.pi/agent/agents"
printf 'personal explore agent\n' >"$EXPLORE_PERSONAL_HOME/.pi/agent/agents/Explore.md"
ETABLI_SKIP_LIVE_CHECKS=1 "$DEPLOY_SCRIPT" --apply --home "$EXPLORE_PERSONAL_HOME" >/dev/null
assert_file "$EXPLORE_PERSONAL_HOME/.pi/agent/agents/Explore.md"
if [ -L "$EXPLORE_PERSONAL_HOME/.pi/agent/agents/Explore.md" ]; then
  printf 'deploy replaced personal Explore.md with a symlink\n' >&2
  exit 1
fi
[ "$(cat "$EXPLORE_PERSONAL_HOME/.pi/agent/agents/Explore.md")" = "personal explore agent" ] || {
  printf 'deploy mutated personal non-managed Explore.md\n' >&2
  exit 1
}
ETABLI_SKIP_LIVE_CHECKS=1 "$DEPLOY_SCRIPT" --check --home "$EXPLORE_PERSONAL_HOME" >/dev/null

EXPLORE_FOREIGN_HOME="$TMP_DIR/explore-foreign-home"
mkdir -p "$EXPLORE_FOREIGN_HOME/.pi/agent/agents"
ln -s "$TMP_DIR/personal-agents/personal.md" "$EXPLORE_FOREIGN_HOME/.pi/agent/agents/Explore.md"
ETABLI_SKIP_LIVE_CHECKS=1 "$DEPLOY_SCRIPT" --apply --home "$EXPLORE_FOREIGN_HOME" >/dev/null
assert_link "$EXPLORE_FOREIGN_HOME/.pi/agent/agents/Explore.md" "$TMP_DIR/personal-agents/personal.md"
ETABLI_SKIP_LIVE_CHECKS=1 "$DEPLOY_SCRIPT" --check --home "$EXPLORE_FOREIGN_HOME" >/dev/null

wait "$DRY_RUN_PID"
if [ -e "$DRY_HOME_DIR" ]; then
  printf 'dry-run created target home: %s\n' "$DRY_HOME_DIR" >&2
  exit 1
fi

wait "$BOGUS_SCOPE_PID"
wait "$WORK_SCOPE_PID"

# The sync resets an exact retired managed default, keeps custom models and honors dry-run.
local_settings="$TMP_DIR/retired-default.json"
printf '%s\n' '{"defaultProvider":"zai","defaultModel":"glm-5.3","enabledModels":["zai/glm-5.3","custom/provider-model"],"packages":[]}' >"$local_settings"
before="$(hash256 "$local_settings" | awk '{print $1}')"
node "$ROOT_DIR/scripts/lib/pi-agent-settings-sync.mjs" "$local_settings" "$ROOT_DIR/pi/agent/settings.json" 1 smoke >/dev/null
[ "$before" = "$(hash256 "$local_settings" | awk '{print $1}')" ] || { printf 'dry-run changed retired default\n' >&2; exit 1; }
node "$ROOT_DIR/scripts/lib/pi-agent-settings-sync.mjs" "$local_settings" "$ROOT_DIR/pi/agent/settings.json" 0 smoke >/dev/null
jq -e '.defaultProvider == "zai" and .defaultModel == "glm-5.4" and (.enabledModels | index("custom/provider-model")) != null and (.enabledModels | index("zai/glm-5.3-flash")) != null and (.enabledModels | index("zai/glm-5.3")) == null' "$local_settings" >/dev/null

local_settings="$TMP_DIR/custom-default.json"
printf '%s\n' '{"packages":["npm:pi-cursor-sdk",{"source":"npm:pi-autoresearch@1.9.0"},"npm:@narumitw/pi-goal@0.54.11",{"source":"npm:pi-simplify"},"npm:pi-subagents@0.77.0",{"source":"npm:pi-mcp-adapter@5.2.0","skills":["mcp-scripting"]},"npm:pi-mcp-adapter","npm:mitsupi",{"source":"npm:pi-lens","skills":["lens"]},{"source":"npm:pi-lens@4.0.0"},{"source":"git:github.com/badlogic/pi-skills@feature/topic","skills":["danger"]},"https://github.com/badlogic/pi-skills.git@main","npm:@zhushanwen/pi-ask-user"],"extensions":["-builtin:mcp","./custom-ext.ts"]}' >"$local_settings"
node "$ROOT_DIR/scripts/lib/pi-agent-settings-sync.mjs" "$local_settings" "$ROOT_DIR/pi/agent/settings.json" 0 smoke >/dev/null
node - "$local_settings" "$ROOT_DIR/pi/agent/settings.json" <<'NODE'
const fs = require("node:fs");
const [local, tracked] = process.argv.slice(2).map((path) => JSON.parse(fs.readFileSync(path, "utf8")));
const sources = local.packages.map((entry) => (typeof entry === "string" ? entry : entry.source));
const identity = (source) => /^(npm:(?:@[^/]+\/)?[^@]+)@/.exec(source)?.[1] ?? source.replace(/@[^/@]*$/, "");
const identities = sources.map(identity);
if (new Set(identities).size !== identities.length) throw new Error(`pinned sync duplicated a package: ${sources.join(", ")}`);
for (const entry of tracked.packages) {
  if (!sources.includes(entry.source)) throw new Error(`pinned sync did not install the tracked ${entry.source}`);
}
for (const source of sources) {
  if (/^npm:(pi-cursor-sdk|pi-autoresearch|@narumitw\/pi-goal|pi-simplify|pi-subagents|pi-mcp-adapter)(@|$)/.test(source) || source.includes("github.com/badlogic/pi-skills")) {
    throw new Error(`retired Pi package survived sync: ${source}`);
  }
}
if (!sources.includes("npm:@zhushanwen/pi-ask-user")) throw new Error("pinned sync dropped a local-only package");
if (sources.length !== tracked.packages.length + 1) throw new Error(`pinned sync kept ${sources.length} entries for ${tracked.packages.length} tracked plus 1 local`);
if (JSON.stringify(local.extensions) !== JSON.stringify(["./custom-ext.ts"])) throw new Error(`stale -builtin:mcp cleanup failed: ${JSON.stringify(local.extensions)}`);
if (JSON.stringify(local.defaultTools) !== JSON.stringify(["+codemode"])) throw new Error(`defaultTools not synced: ${JSON.stringify(local.defaultTools)}`);
NODE

# An unrelated local default is kept.
printf '%s\n' '{"defaultProvider":"local-mlx","defaultModel":"personal-model","enabledModels":["custom/provider-model"],"packages":[]}' >"$local_settings"
node "$ROOT_DIR/scripts/lib/pi-agent-settings-sync.mjs" "$local_settings" "$ROOT_DIR/pi/agent/settings.json" 0 smoke >/dev/null
jq -e '.defaultProvider == "local-mlx" and .defaultModel == "personal-model" and (.enabledModels | index("local-mlx/personal-model")) != null' "$local_settings" >/dev/null

# Deploy and installer runs keep personal local-mlx models and drop retired ones.
retired_model="$(jq -r '.retired_pi_models[0]' "$ROOT_DIR/workflow/runtime/model-routing.json")"
for caller in deploy install; do
  mlx_home="$TMP_DIR/mlx-$caller-home"
  mkdir -p "$mlx_home/.pi/agent"
  jq -n --arg retired "$retired_model" '{packages: [], enabledModels: ([range(1; 6) | "local-mlx/model-\(.)"] + [$retired])}' >"$mlx_home/.pi/agent/settings.json"
  ETABLI_SKIP_LIVE_CHECKS=1 ETABLI_DEPLOY_CALLER="$caller" "$DEPLOY_SCRIPT" --apply --home "$mlx_home" >"$TMP_DIR/mlx-$caller.out" 2>&1 || {
    cat "$TMP_DIR/mlx-$caller.out" >&2
    exit 1
  }
  jq -e --arg retired "$retired_model" '([.enabledModels[] | select(startswith("local-mlx/"))] | length) == 5 and (.enabledModels | index($retired)) == null' "$mlx_home/.pi/agent/settings.json" >/dev/null || {
    printf '%s run lost a local-mlx model or kept %s:\n' "$caller" "$retired_model" >&2
    jq -c .enabledModels "$mlx_home/.pi/agent/settings.json" >&2
    exit 1
  }
done

# Model ids the installer and deploy pruned before the registry owned the list stay pruned.
legacy_settings="$TMP_DIR/legacy-models.json"
legacy_ids='["openai-codex/gpt-5.6","kimi-coding/k3","zai/glm-5.2","zai/glm-5.2-highspeed","openai-codex/gpt-5.6-sol","openai-codex/gpt-5.6-luna","xai/grok-4.5","opencode-go/qwen3.7-max","opencode-go/kimi-k2.6","kimi-coding/kimi-for-coding","kimi-coding/kimi-for-coding-highspeed","github-copilot/claude-opus-4.7","opencode-go/minimax-m2.7","opencode-go/qwen3.6-plus"]'
jq -n --argjson ids "$legacy_ids" '{packages: [], enabledModels: ($ids + ["custom/provider-model"])}' >"$legacy_settings"
node "$ROOT_DIR/scripts/lib/pi-agent-settings-sync.mjs" "$legacy_settings" "$ROOT_DIR/pi/agent/settings.json" 0 smoke >/dev/null
jq -e --argjson ids "$legacy_ids" '([.enabledModels[] | select(. as $m | $ids | index($m))] | length) == 0 and (.enabledModels | index("custom/provider-model")) != null' "$legacy_settings" >/dev/null || {
  printf 'legacy model ids survived the sync:\n' >&2
  jq -c .enabledModels "$legacy_settings" >&2
  exit 1
}

# A failing Pi settings sync still runs the Claude sync and fails the deploy.
BAD_PI_HOME_DIR="$TMP_DIR/bad-pi-home"
mkdir -p "$BAD_PI_HOME_DIR/.pi/agent" "$BAD_PI_HOME_DIR/.claude"
printf '{bad' >"$BAD_PI_HOME_DIR/.pi/agent/settings.json"
if "$DEPLOY_SCRIPT" --dry-run --home "$BAD_PI_HOME_DIR" >"$TMP_DIR/bad-pi.out" 2>&1; then
  printf 'deploy with invalid Pi settings exited 0\n' >&2
  exit 1
fi
grep -q 'pi-agent-settings-sync: cannot read local settings' "$TMP_DIR/bad-pi.out" || { cat "$TMP_DIR/bad-pi.out" >&2; exit 1; }
grep -q 'Claude tracked settings' "$TMP_DIR/bad-pi.out" || { printf 'invalid Pi settings hid the Claude sync:\n' >&2; cat "$TMP_DIR/bad-pi.out" >&2; exit 1; }

# A pi earlier on the live PATH than the managed one is reported as shadowing it.
mkdir -p "$HOME_DIR/.local/bin" "$TMP_DIR/shadow-bin" "$TMP_DIR/dir-bin/pi" "$TMP_DIR/locked-bin" "$TMP_DIR/cwd-pi"
for pi_stub in "$HOME_DIR/.local/bin/pi" "$TMP_DIR/shadow-bin/pi" "$TMP_DIR/cwd-pi/pi"; do
  printf '#!/bin/sh\n' >"$pi_stub"
  chmod +x "$pi_stub"
done
chmod 000 "$TMP_DIR/locked-bin"
NODE_BIN="$(node -p process.execPath)"
pi_check() {
  local pi_home="$1" pi_path="$2"
  shift 2
  (cd "$TMP_DIR/cwd-pi" && env -u CLAUDE_CONFIG_DIR HOME="$pi_home" ETABLI_SKIP_LIVE_CHECKS=1 PATH="$pi_path" "$NODE_BIN" "$DEPLOY_SCRIPT" --check --home "$HOME_DIR" "$@")
}
# The rtk hook check reads the same live home: seed a valid hook so an rtk on
# the caller's PATH cannot fail the pi cases below.
seed_rtk_hook() {
  jq '.hooks = {PreToolUse: [{matcher: "Bash", hooks: [{type: "command", command: "rtk hook claude"}]}]}' \
    "$1" >"$TMP_DIR/settings-seed.json" && mv "$TMP_DIR/settings-seed.json" "$1"
}
seed_rtk_hook "$HOME_DIR/.claude/settings.json"
pi_first_rc=0
pi_check "$HOME_DIR" "$TMP_DIR/locked-bin:$TMP_DIR/dir-bin:$HOME_DIR/.local/bin:$TMP_DIR/shadow-bin:$PATH" >"$TMP_DIR/pi-first.out" 2>&1 || pi_first_rc=$?
chmod 700 "$TMP_DIR/locked-bin"
if [ "$pi_first_rc" -ne 0 ]; then
  printf 'check failed with the managed pi first on PATH:\n' >&2
  cat "$TMP_DIR/pi-first.out" >&2
  exit 1
fi
if ! pi_check "$TMP_DIR" "$TMP_DIR/shadow-bin:$HOME_DIR/.local/bin:$PATH" >"$TMP_DIR/pi-other-home.out" 2>&1; then
  printf 'check compared another home with the caller PATH:\n' >&2
  cat "$TMP_DIR/pi-other-home.out" >&2
  exit 1
fi
if pi_check "$HOME_DIR" "$TMP_DIR/shadow-bin:$HOME_DIR/.local/bin:$PATH" --fix >"$TMP_DIR/pi-shadow.out" 2>&1; then
  printf 'check passed with a shadowing pi on PATH\n' >&2
  exit 1
fi
grep -Fq "SHADOWED       pi $TMP_DIR/shadow-bin/pi runs before $(cd "$HOME_DIR" && pwd -P)/.local/bin/pi;" "$TMP_DIR/pi-shadow.out" &&
  grep -Fq 'remove it or put $HOME/.local/bin first on PATH' "$TMP_DIR/pi-shadow.out" || {
  cat "$TMP_DIR/pi-shadow.out" >&2
  exit 1
}
if pi_check "$HOME_DIR" ":$HOME_DIR/.local/bin:$PATH" >"$TMP_DIR/pi-empty-entry.out" 2>&1; then
  printf 'check missed a pi in the current directory through an empty PATH entry\n' >&2
  exit 1
fi
grep -Fq "cwd-pi/pi runs before" "$TMP_DIR/pi-empty-entry.out" || {
  cat "$TMP_DIR/pi-empty-entry.out" >&2
  exit 1
}

mkdir -p "$TMP_DIR/mise-bin" "$TMP_DIR/mise-shims" "$TMP_DIR/mise-install"
printf '#!/bin/sh\n[ "$1 $2" = "which pi" ] && cat "%s"\n' "$TMP_DIR/mise-which" >"$TMP_DIR/mise-bin/mise"
printf '#!/bin/sh\n' >"$TMP_DIR/mise-install/pi"
chmod +x "$TMP_DIR/mise-bin/mise" "$TMP_DIR/mise-install/pi"
ln -s "$TMP_DIR/mise-bin/mise" "$TMP_DIR/mise-shims/pi"
mv "$HOME_DIR/.local/bin/pi" "$TMP_DIR/managed-pi-stub"
ln -s "$TMP_DIR/mise-shims/pi" "$HOME_DIR/.local/bin/pi"
printf '%s\n' "$TMP_DIR/mise-install/pi" >"$TMP_DIR/mise-which"
if ! pi_check "$HOME_DIR" "$TMP_DIR/mise-install:$HOME_DIR/.local/bin:$PATH" >"$TMP_DIR/pi-mise.out" 2>&1; then
  printf 'check reported the pi a mise shim resolves to as shadowing it:\n' >&2
  cat "$TMP_DIR/pi-mise.out" >&2
  exit 1
fi
printf '%s\n' "$TMP_DIR/shadow-bin/pi" >"$TMP_DIR/mise-which"
if pi_check "$HOME_DIR" "$TMP_DIR/mise-install:$HOME_DIR/.local/bin:$PATH" >"$TMP_DIR/pi-mise-other.out" 2>&1; then
  printf 'check passed with a pi other than the one the mise shim resolves to\n' >&2
  exit 1
fi
grep -Fq "SHADOWED       pi $TMP_DIR/mise-install/pi runs before" "$TMP_DIR/pi-mise-other.out" || {
  cat "$TMP_DIR/pi-mise-other.out" >&2
  exit 1
}
rm "$HOME_DIR/.local/bin/pi"
mv "$TMP_DIR/managed-pi-stub" "$HOME_DIR/.local/bin/pi"

# Check mode on a live home also runs the skill-load checks: healthy links with
# invalid skill governance must fail, aggregated into the Summary line.
LIVE_HOME="$TMP_DIR/live-home"
mkdir -p "$LIVE_HOME/.claude/skills/herdr" "$LIVE_HOME/.pi/agent/npm/node_modules" "$TMP_DIR/live-bin" "$TMP_DIR/live-pi-bin"
printf -- '---\nname: herdr\ndescription: stub herdr\n---\nstub\n' >"$LIVE_HOME/.claude/skills/herdr/SKILL.md"
ln -s "$NODE_BIN" "$TMP_DIR/live-bin/node"
printf '#!/bin/sh\nexit 1\n' >"$TMP_DIR/live-pi-bin/pi"
chmod +x "$TMP_DIR/live-pi-bin/pi"
SYSTEM_BIN="$TMP_DIR/system-bin"
"$NODE_BIN" -e '
const { mkdirSync, readdirSync, symlinkSync } = require("node:fs");
const { join } = require("node:path");
const [dir, ...sources] = process.argv.slice(1);
mkdirSync(dir);
for (const source of sources) {
  for (const name of readdirSync(source)) {
    if (name === "pi") continue;
    try {
      symlinkSync(join(source, name), join(dir, name));
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
  }
}' "$SYSTEM_BIN" /usr/bin /bin
env -u CLAUDE_CONFIG_DIR HOME="$LIVE_HOME" ETABLI_SKIP_LIVE_CHECKS=1 "$NODE_BIN" "$DEPLOY_SCRIPT" --apply --home "$LIVE_HOME" >/dev/null
# Keep the live counts independent of an rtk installed on the live PATH dirs.
seed_rtk_hook "$LIVE_HOME/.claude/settings.json"
live_check() {
  local path="$1"
  shift
  # Stray fixture-home overrides must not redirect the live checks away from HOME.
  env -u CLAUDE_CONFIG_DIR CLAUDE_SKILL_LOAD_HOME="$TMP_DIR/stray-home" PI_SKILL_LOAD_HOME="$TMP_DIR/stray-home" \
    CLAUDE_SKILL_LOAD_REPO="$TMP_DIR/stray-repo" PI_SKILL_LOAD_NO_REPO=1 \
    HOME="$LIVE_HOME" PATH="$path" \
    "$NODE_BIN" "$DEPLOY_SCRIPT" --check --home "$LIVE_HOME" "$@"
}
# A fixture home cannot own the repo's pi/extensions/node_modules link, so that
# one issue stays reported; the healthy neighbor has no unresolved entry.
SETTINGS_BEFORE="$(cat "$LIVE_HOME/.claude/settings.json")"
BACKUPS_BEFORE="$({ ls "$LIVE_HOME/.claude/"settings.json.bak.* 2>/dev/null || true; } | wc -l)"
live_check "$TMP_DIR/live-bin:$SYSTEM_BIN" >"$TMP_DIR/live-ok.out" 2>&1 || :
grep -q '^Summary: .* 0 unresolved' "$TMP_DIR/live-ok.out" && ! grep -q '^FAIL' "$TMP_DIR/live-ok.out" || {
  printf 'live check failed on a healthy home:\n' >&2
  cat "$TMP_DIR/live-ok.out" >&2
  exit 1
}
grep -q '^SYNC .*Claude tracked settings' "$TMP_DIR/live-ok.out" && { printf 'check mode writes nothing: the settings sync ran:\n' >&2; cat "$TMP_DIR/live-ok.out" >&2; exit 1; }
[ "$(cat "$LIVE_HOME/.claude/settings.json")" = "$SETTINGS_BEFORE" ] && [ "$({ ls "$LIVE_HOME/.claude/"settings.json.bak.* 2>/dev/null || true; } | wc -l)" = "$BACKUPS_BEFORE" ] || {
  printf 'check mode writes nothing: settings or backups changed\n' >&2
  exit 1
}
# Tracked-settings drift on a live home fails the check, names --apply and
# leaves the file untouched.
jq '.skillListingMaxDescChars = 999' "$LIVE_HOME/.claude/settings.json" >"$TMP_DIR/drifted.json" && mv "$TMP_DIR/drifted.json" "$LIVE_HOME/.claude/settings.json"
DRIFTED="$(cat "$LIVE_HOME/.claude/settings.json")"
live_check "$TMP_DIR/live-bin:$SYSTEM_BIN" >"$TMP_DIR/live-drift.out" 2>&1 &&
  { printf 'live check passed with tracked-settings drift\n' >&2; exit 1; }
grep -q '^DRIFT .*--apply' "$TMP_DIR/live-drift.out" &&
  grep -q '^Summary: .* 1 unresolved' "$TMP_DIR/live-drift.out" || {
  printf 'live check must report tracked-settings drift as unresolved, naming --apply:\n' >&2
  cat "$TMP_DIR/live-drift.out" >&2
  exit 1
}
[ "$(cat "$LIVE_HOME/.claude/settings.json")" = "$DRIFTED" ] && [ "$({ ls "$LIVE_HOME/.claude/"settings.json.bak.* 2>/dev/null || true; } | wc -l)" = "$BACKUPS_BEFORE" ] || {
  printf 'the drift check must not write settings or backups\n' >&2
  exit 1
}
jq '.skillListingMaxDescChars = 400' "$LIVE_HOME/.claude/settings.json" >"$TMP_DIR/drifted.json" && mv "$TMP_DIR/drifted.json" "$LIVE_HOME/.claude/settings.json"

# Pi tracked-settings drift on a live home fails --check, names --apply, and
# leaves settings, backups and symlinked targets untouched.
PI_SETTINGS_OK="$(cat "$LIVE_HOME/.pi/agent/settings.json")"
PI_BACKUPS_BEFORE="$({ ls "$LIVE_HOME/.pi/agent/"settings.json.bak.* 2>/dev/null || true; } | wc -l)"
jq 'del(.defaultTools) | .packages += [{"source":"npm:pi-mcp-adapter@5.2.0","skills":["mcp-scripting"]}] | .extensions = ["-builtin:mcp"]' "$LIVE_HOME/.pi/agent/settings.json" >"$TMP_DIR/pi-drifted.json" && mv "$TMP_DIR/pi-drifted.json" "$LIVE_HOME/.pi/agent/settings.json"
PI_DRIFTED="$(cat "$LIVE_HOME/.pi/agent/settings.json")"
live_check "$TMP_DIR/live-bin:$SYSTEM_BIN" >"$TMP_DIR/live-pi-drift.out" 2>&1 &&
  { printf 'live check passed with Pi settings drift\n' >&2; exit 1; }
grep -q '^DRIFT .*Pi agent settings.*--apply' "$TMP_DIR/live-pi-drift.out" &&
  grep -q '^Summary: .* 1 unresolved' "$TMP_DIR/live-pi-drift.out" || {
  printf 'live check must report Pi settings drift as unresolved, naming --apply:\n' >&2
  cat "$TMP_DIR/live-pi-drift.out" >&2
  exit 1
}
[ "$(cat "$LIVE_HOME/.pi/agent/settings.json")" = "$PI_DRIFTED" ] && [ "$({ ls "$LIVE_HOME/.pi/agent/"settings.json.bak.* 2>/dev/null || true; } | wc -l)" = "$PI_BACKUPS_BEFORE" ] || {
  printf 'the Pi drift check must not write settings or backups\n' >&2
  exit 1
}
PI_LINK_TARGET="$TMP_DIR/pi-link-target.json"
printf '%s\n' "$PI_DRIFTED" >"$PI_LINK_TARGET"
rm "$LIVE_HOME/.pi/agent/settings.json"
ln -s "$PI_LINK_TARGET" "$LIVE_HOME/.pi/agent/settings.json"
live_check "$TMP_DIR/live-bin:$SYSTEM_BIN" >"$TMP_DIR/live-pi-link-drift.out" 2>&1 &&
  { printf 'live check passed with symlinked Pi settings\n' >&2; exit 1; }
grep -q '^DRIFT .*is a symlink.*--apply' "$TMP_DIR/live-pi-link-drift.out" &&
  [ -L "$LIVE_HOME/.pi/agent/settings.json" ] && [ "$(cat "$PI_LINK_TARGET")" = "$PI_DRIFTED" ] || {
  printf 'live check must flag a symlinked Pi settings file without detaching or rewriting its target\n' >&2
  cat "$TMP_DIR/live-pi-link-drift.out" >&2
  exit 1
}
env -u CLAUDE_CONFIG_DIR HOME="$LIVE_HOME" ETABLI_SKIP_LIVE_CHECKS=1 "$NODE_BIN" "$DEPLOY_SCRIPT" --apply --home "$LIVE_HOME" >/dev/null
[ ! -L "$LIVE_HOME/.pi/agent/settings.json" ] && [ -f "$LIVE_HOME/.pi/agent/settings.json" ] &&
  [ "$(cat "$PI_LINK_TARGET")" = "$PI_DRIFTED" ] &&
  jq -e '.defaultTools == ["+codemode"] and (.extensions | not)' "$LIVE_HOME/.pi/agent/settings.json" >/dev/null || {
  printf 'deploy --apply must detach symlinked Pi settings before syncing without mutating the original target\n' >&2
  exit 1
}
PI_BAD_LINK_TARGET="$TMP_DIR/pi-bad-link-target.json"
printf '%s\n' '{"defaultTools":"codemode"}' >"$PI_BAD_LINK_TARGET"
rm "$LIVE_HOME/.pi/agent/settings.json"
ln -s "$PI_BAD_LINK_TARGET" "$LIVE_HOME/.pi/agent/settings.json"
if env -u CLAUDE_CONFIG_DIR HOME="$LIVE_HOME" ETABLI_SKIP_LIVE_CHECKS=1 "$NODE_BIN" "$DEPLOY_SCRIPT" --apply --home "$LIVE_HOME" >"$TMP_DIR/live-pi-bad-link.out" 2>&1; then
  printf 'deploy --apply succeeded with malformed symlinked Pi settings\n' >&2
  exit 1
fi
[ -L "$LIVE_HOME/.pi/agent/settings.json" ] && [ "$(readlink "$LIVE_HOME/.pi/agent/settings.json")" = "$PI_BAD_LINK_TARGET" ] &&
  [ "$(cat "$PI_BAD_LINK_TARGET")" = '{"defaultTools":"codemode"}' ] || {
  printf 'deploy --apply must leave a malformed Pi settings symlink intact:\n' >&2
  cat "$TMP_DIR/live-pi-bad-link.out" >&2
  exit 1
}
rm "$LIVE_HOME/.pi/agent/settings.json"
mkfifo "$LIVE_HOME/.pi/agent/settings.json"
mkdir -p "$TMP_DIR/fifo-pi-bin"
printf '#!/bin/sh\ntouch "%s/pi-invoked"\ncat "%s/.pi/agent/settings.json" >/dev/null\n' "$TMP_DIR" "$LIVE_HOME" >"$TMP_DIR/fifo-pi-bin/pi"
chmod +x "$TMP_DIR/fifo-pi-bin/pi"
if live_check "$TMP_DIR/fifo-pi-bin:$TMP_DIR/live-bin:$SYSTEM_BIN" >"$TMP_DIR/live-pi-fifo.out" 2>&1; then
  printf 'live check passed with a FIFO at Pi settings\n' >&2
  exit 1
fi
if [ -e "$TMP_DIR/pi-invoked" ] ||
  ! grep -Fq 'not a regular file' "$TMP_DIR/live-pi-fifo.out" ||
  ! grep -Fq 'SKIP           Pi skill load check (Pi agent settings check failed)' "$TMP_DIR/live-pi-fifo.out"; then
  printf 'live check must reject a Pi settings FIFO before launching pi:\n' >&2
  cat "$TMP_DIR/live-pi-fifo.out" >&2
  exit 1
fi
rm "$LIVE_HOME/.pi/agent/settings.json"
printf '%s\n' "$PI_SETTINGS_OK" >"$LIVE_HOME/.pi/agent/settings.json"
grep -q 'SKIP .*Pi skill load check' "$TMP_DIR/live-ok.out" || { printf 'live check must say it skipped the Pi leg without pi:\n' >&2; cat "$TMP_DIR/live-ok.out" >&2; exit 1; }
mkdir -p "$LIVE_HOME/.claude/skills/ungoverned-personal"
printf -- '---\nname: ungoverned-personal\ndescription: stub\n---\nstub\n' >"$LIVE_HOME/.claude/skills/ungoverned-personal/SKILL.md"
mkdir -p "$LIVE_HOME/.agents/skills/stale.bak.1"
live_check "$TMP_DIR/live-pi-bin:$TMP_DIR/live-bin:$SYSTEM_BIN" >"$TMP_DIR/live-bad.out" 2>&1 &&
  { printf 'live check passed with healthy links but invalid skill governance\n' >&2; exit 1; }
grep -Fq 'ungoverned skill on the surface: ungoverned-personal' "$TMP_DIR/live-bad.out" &&
  grep -Fq 'stale skill backup(s) Pi may load' "$TMP_DIR/live-bad.out" &&
  grep -Fq 'scripts/claude-skill-load-check --fix' "$TMP_DIR/live-bad.out" &&
  grep -q '^Summary: .* 2 unresolved' "$TMP_DIR/live-bad.out" || {
  printf 'live check must report both skill checks with remediation and aggregate them:\n' >&2
  cat "$TMP_DIR/live-bad.out" >&2
  exit 1
}
ETABLI_SKIP_SKILL_LOAD_CHECKS=1 live_check "$TMP_DIR/live-pi-bin:$TMP_DIR/live-bin:$SYSTEM_BIN" >"$TMP_DIR/live-skip.out" 2>&1 || :
grep -q 'SKIP *skill load and settings drift checks (ETABLI_SKIP_SKILL_LOAD_CHECKS=1)' "$TMP_DIR/live-skip.out" &&
  grep -q '^Summary: .* 0 unresolved' "$TMP_DIR/live-skip.out" || {
  printf 'the skill-check seam must skip both checks and say so:\n' >&2
  cat "$TMP_DIR/live-skip.out" >&2
  exit 1
}
rm -rf "$LIVE_HOME/.claude/skills/ungoverned-personal" "$LIVE_HOME/.agents/skills/stale.bak.1"

# Check mode on a live home flags an rtk on PATH with no effective rtk hook
# in the Claude settings, and stays silent otherwise (ADR-0049 shapes).
mkdir -p "$TMP_DIR/rtk-bin"
printf '#!/bin/sh\nexit 0\n' >"$TMP_DIR/rtk-bin/rtk"
chmod +x "$TMP_DIR/rtk-bin/rtk"
RTK_PRESENT="$TMP_DIR/rtk-bin:$TMP_DIR/live-bin:$SYSTEM_BIN"
RTK_ABSENT="$TMP_DIR/live-bin"
cp "$HOME_DIR/.claude/settings.json" "$TMP_DIR/settings-pristine.json"
rtk_check() {
  local rtk_path="$1"
  shift
  env -u CLAUDE_CONFIG_DIR HOME="$HOME_DIR" ETABLI_SKIP_LIVE_CHECKS=1 PATH="$rtk_path" \
    "$NODE_BIN" "$DEPLOY_SCRIPT" --check --home "$HOME_DIR" "$@"
}
assert_rtk_silent() {
  if [ "$2" -ne 0 ] || grep -q 'rtk init -g --hook-only' "$3"; then
    printf 'rtk check must stay silent: %s\n' "$1" >&2
    cat "$3" >&2
    exit 1
  fi
}
RTK_HOME_PHYSICAL="$(cd "$HOME_DIR" && pwd -P)"
assert_rtk_flagged() {
  if [ "$2" -eq 0 ] || ! grep -Fq "rtk hook in $RTK_HOME_PHYSICAL/.claude/settings.json; run rtk init -g --hook-only" "$3" || ! grep -q '^Summary: ' "$3"; then
    printf 'rtk check must flag with the remediation: %s\n' "$1" >&2
    cat "$3" >&2
    exit 1
  fi
}
rtk_case() {
  local rc=0
  rtk_check "$3" >"$TMP_DIR/rtk-case.out" 2>&1 || rc=$?
  if [ "$2" = silent ]; then
    assert_rtk_silent "$1" "$rc" "$TMP_DIR/rtk-case.out"
  else
    assert_rtk_flagged "$1" "$rc" "$TMP_DIR/rtk-case.out"
  fi
}
write_hook_case() {
  "$NODE_BIN" - "$TMP_DIR/settings-pristine.json" "$HOME_DIR/.claude/settings.json" "$1" "$2" "$3" <<'NODE'
const fs = require("node:fs");
const [src, dst, command, matcher, type] = process.argv.slice(2);
const settings = JSON.parse(fs.readFileSync(src, "utf8"));
const group = { hooks: [{ type, command }] };
if (matcher !== "__absent__") group.matcher = JSON.parse(matcher);
settings.hooks = { PreToolUse: [group] };
fs.writeFileSync(dst, JSON.stringify(settings, null, 2) + "\n");
NODE
}
set_hooks_json() {
  jq --argjson hooks "$1" '.hooks = $hooks' "$TMP_DIR/settings-pristine.json" >"$HOME_DIR/.claude/settings.json"
}
jq 'del(.hooks)' "$TMP_DIR/settings-pristine.json" >"$HOME_DIR/.claude/settings.json"
rtk_case 'rtk absent without a hook' silent "$RTK_ABSENT"
rtk_case 'rtk present without a hook' flagged "$RTK_PRESENT"
for rtk_command in 'rtk hook claude' 'rtk hook claude --ultra-compact' '/opt/homebrew/bin/rtk hook claude' 'rtk hook claude && node audit.mjs' 'rtk hook claude; :' 'rtk hook claude&&node audit.mjs' $'rtk\thook\tclaude' '~/.local/bin/rtk hook claude' '$HOME/.local/bin/rtk hook claude' '${HOME}/.local/bin/rtk hook claude'; do
  write_hook_case "$rtk_command" '"Bash"' command
  rtk_case "kept hook shape: $rtk_command" silent "$RTK_PRESENT"
done
for rtk_command in '"/opt/RTK Tools/bin/rtk" hook claude' "'/opt/x/rtk' hook claude" '"rtk" hook claude' \
  '"/opt/RTK Tools/bin"/rtk hook claude' '"rtk" "hook" claude' '/opt/RTK\ Tools/bin/rtk hook claude' \
  'rtk hook claude>/dev/null' 'rtk hook claude 2>/dev/null' '"/opt/\$(tools)/rtk" hook claude' $'rtk hook "clau\\\nde"' $'rtk hook claude\nnode audit.mjs'; do
  write_hook_case "$rtk_command" '"Bash"' command
  rtk_case "shell-word forms: $rtk_command" silent "$RTK_PRESENT"
done
for rtk_matcher in '__absent__' '""' '"*"' '"Bash|Read"'; do
  write_hook_case 'rtk hook claude' "$rtk_matcher" command
  rtk_case "Bash matcher: $rtk_matcher" silent "$RTK_PRESENT"
done
set_hooks_json '{"PreToolUse":[{"matcher":"Write|Edit","hooks":[{"type":"command","command":"rtk hook claude"}]},"junk",{"matcher":"Bash","hooks":[{"type":"command","command":"echo rtk hook claude"}]},{"matcher":"Bash","hooks":[{"type":"command","command":"rtk hook claude"}]}]}'
rtk_case 'valid hook after invalid entries' silent "$RTK_PRESENT"
for rtk_command in 'echo rtk hook claude' '# rtk hook claude' '#/opt/homebrew/bin/rtk hook claude' 'false&&/usr/bin/rtk hook claude' $'rtk hook\nclaude' '>/dev/null/rtk hook claude' 'FOO=/usr/bin/rtk hook claude'; do
  write_hook_case "$rtk_command" '"Bash"' command
  rtk_case "ineffective command: $rtk_command" flagged "$RTK_PRESENT"
done
for rtk_command in '"/opt/x/rtk hook claude"' '"/opt/x/rtk hook claude' 'rtk\ hook claude' \
  '$(command -v rtk) hook claude' '"$(command -v rtk)" hook claude' '"/opt/\\$(tools)/rtk" hook claude' 'rtk hook claude)' 'rtk hook claude<(printf x)' 'rtk hook claude>(cat)' \
  $'rtk hook claude\r' $'rtk hook\rclaude'; do
  write_hook_case "$rtk_command" '"Bash"' command
  rtk_case "ineffective or unprovable command: $rtk_command" flagged "$RTK_PRESENT"
done
for rtk_matcher in '"Write|Edit"' '"["' '3' 'null' '"Bash)|(?:Write"' '"B"' '"ash"'; do
  write_hook_case 'rtk hook claude' "$rtk_matcher" command
  rtk_case "non-Bash matcher: $rtk_matcher" flagged "$RTK_PRESENT"
done
write_hook_case 'rtk hook claude' '"Bash"' prompt
rtk_case 'non-command hook type' flagged "$RTK_PRESENT"
jq '.disableAllHooks = false' "$TMP_DIR/settings-pristine.json" >"$HOME_DIR/.claude/settings.json"
rtk_case 'hooks enabled with a valid hook' silent "$RTK_PRESENT"
jq '.disableAllHooks = true' "$TMP_DIR/settings-pristine.json" >"$HOME_DIR/.claude/settings.json"
rtk_rc=0
rtk_check "$RTK_PRESENT" >"$TMP_DIR/rtk-disabled.out" 2>&1 || rtk_rc=$?
[ "$rtk_rc" -ne 0 ] && grep -Fq 'cannot run while disableAllHooks is true' "$TMP_DIR/rtk-disabled.out" &&
  grep -Fq 'rtk init -g --hook-only' "$TMP_DIR/rtk-disabled.out" || {
  printf 'rtk check must flag a hook disabled by disableAllHooks:\n' >&2
  cat "$TMP_DIR/rtk-disabled.out" >&2
  exit 1
}
jq 'del(.hooks)' "$TMP_DIR/settings-pristine.json" >"$HOME_DIR/.claude/settings.json"
rtk_rc=0
env -u CLAUDE_CONFIG_DIR HOME="$TMP_DIR" ETABLI_SKIP_LIVE_CHECKS=1 PATH="$RTK_PRESENT" \
  "$NODE_BIN" "$DEPLOY_SCRIPT" --check --home "$HOME_DIR" >"$TMP_DIR/rtk-other-home.out" 2>&1 || rtk_rc=$?
assert_rtk_silent 'rtk present against another home' "$rtk_rc" "$TMP_DIR/rtk-other-home.out"
settings_before="$(hash256 "$HOME_DIR/.claude/settings.json" | awk '{print $1}')"
rtk_rc=0
rtk_check "$RTK_PRESENT" --fix >"$TMP_DIR/rtk-fix.out" 2>&1 || rtk_rc=$?
assert_rtk_flagged 'check --fix without a hook' "$rtk_rc" "$TMP_DIR/rtk-fix.out"
[ "$settings_before" = "$(hash256 "$HOME_DIR/.claude/settings.json" | awk '{print $1}')" ] || {
  printf 'check --fix changed the Claude settings\n' >&2
  exit 1
}
set_hooks_json '{"PreToolUse":"x"}'
rtk_case 'PreToolUse not an array' flagged "$RTK_PRESENT"
set_hooks_json '{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":3}]}]}'
rtk_case 'non-string hook command' flagged "$RTK_PRESENT"
printf '{bad rtk-marker-7f3a' >"$HOME_DIR/.claude/settings.json"
rtk_case 'invalid settings JSON' flagged "$RTK_PRESENT"
grep -q 'rtk-marker-7f3a' "$TMP_DIR/rtk-case.out" && {
  printf 'rtk check printed settings content\n' >&2
  exit 1
}
printf '[]' >"$HOME_DIR/.claude/settings.json"
rtk_case 'non-object settings' flagged "$RTK_PRESENT"
rm "$HOME_DIR/.claude/settings.json"
rtk_case 'missing settings file' flagged "$RTK_PRESENT"
cp "$TMP_DIR/settings-pristine.json" "$HOME_DIR/.claude/settings.json"

# The CLAUDE_CONFIG_DIR override root inside the live home gets the same
# check, one issue per root missing the hook.
RTK_OVR_HOME="$TMP_DIR/rtk-override-home"
RTK_OVR_DIR="$RTK_OVR_HOME/relocated-claude"
mkdir -p "$RTK_OVR_DIR"
HOME="$RTK_OVR_HOME" CLAUDE_CONFIG_DIR="$RTK_OVR_DIR" ETABLI_SKIP_LIVE_CHECKS=1 \
  "$NODE_BIN" "$DEPLOY_SCRIPT" --apply --home "$RTK_OVR_HOME" >/dev/null
rtk_override_check() {
  env HOME="$RTK_OVR_HOME" CLAUDE_CONFIG_DIR="$RTK_OVR_DIR" ETABLI_SKIP_LIVE_CHECKS=1 PATH="$RTK_PRESENT" \
    "$NODE_BIN" "$DEPLOY_SCRIPT" --check --home "$RTK_OVR_HOME"
}
remediation_count() {
  grep -c 'rtk init -g --hook-only' "$1" || true
}
unresolved_count() {
  sed -n 's/^Summary: .* \([0-9][0-9]*\) unresolved$/\1/p' "$1"
}
seed_rtk_hook "$RTK_OVR_HOME/.claude/settings.json"
seed_rtk_hook "$RTK_OVR_DIR/settings.json"
rtk_override_check >"$TMP_DIR/rtk-ovr-ok.out" 2>&1 || :
[ "$(remediation_count "$TMP_DIR/rtk-ovr-ok.out")" -eq 0 ] || {
  printf 'rtk check flagged two hooked roots:\n' >&2
  cat "$TMP_DIR/rtk-ovr-ok.out" >&2
  exit 1
}
rtk_base_unresolved="$(unresolved_count "$TMP_DIR/rtk-ovr-ok.out")"
jq 'del(.hooks)' "$RTK_OVR_DIR/settings.json" >"$TMP_DIR/settings-ovr.json" && mv "$TMP_DIR/settings-ovr.json" "$RTK_OVR_DIR/settings.json"
rtk_override_check >"$TMP_DIR/rtk-ovr-one.out" 2>&1 || :
RTK_OVR_PHYSICAL="$(cd "$RTK_OVR_DIR" && pwd -P)"
[ "$(remediation_count "$TMP_DIR/rtk-ovr-one.out")" -eq 1 ] &&
  grep -Fq "rtk hook in $RTK_OVR_PHYSICAL/settings.json; run rtk init -g --hook-only with CLAUDE_CONFIG_DIR set to that directory" "$TMP_DIR/rtk-ovr-one.out" &&
  [ "$(unresolved_count "$TMP_DIR/rtk-ovr-one.out")" -eq $((rtk_base_unresolved + 1)) ] || {
  printf 'rtk check must flag only the override root missing the hook:\n' >&2
  cat "$TMP_DIR/rtk-ovr-one.out" >&2
  exit 1
}
jq 'del(.hooks)' "$RTK_OVR_HOME/.claude/settings.json" >"$TMP_DIR/settings-ovr.json" && mv "$TMP_DIR/settings-ovr.json" "$RTK_OVR_HOME/.claude/settings.json"
rtk_override_check >"$TMP_DIR/rtk-ovr-two.out" 2>&1 || :
RTK_OVR_DEFAULT="$(cd "$RTK_OVR_HOME/.claude" && pwd -P)"
[ "$(remediation_count "$TMP_DIR/rtk-ovr-two.out")" -eq 2 ] &&
  grep -Fq "rtk hook in $RTK_OVR_DEFAULT/settings.json; run env -u CLAUDE_CONFIG_DIR rtk init -g --hook-only" "$TMP_DIR/rtk-ovr-two.out" &&
  [ "$(unresolved_count "$TMP_DIR/rtk-ovr-two.out")" -eq $((rtk_base_unresolved + 2)) ] || {
  printf 'rtk check must count one unresolved issue per root missing the hook:\n' >&2
  cat "$TMP_DIR/rtk-ovr-two.out" >&2
  exit 1
}

# Outside --check the rtk hook is never reported.
RTK_MODE_HOME="$TMP_DIR/rtk-mode-home"
mkdir -p "$RTK_MODE_HOME"
for rtk_mode in --dry-run --apply; do
  env -u CLAUDE_CONFIG_DIR HOME="$RTK_MODE_HOME" ETABLI_SKIP_LIVE_CHECKS=1 PATH="$RTK_PRESENT" \
    "$NODE_BIN" "$DEPLOY_SCRIPT" "$rtk_mode" --home "$RTK_MODE_HOME" >"$TMP_DIR/rtk-mode.out" 2>&1 || {
    cat "$TMP_DIR/rtk-mode.out" >&2
    exit 1
  }
  grep -q 'rtk init -g --hook-only' "$TMP_DIR/rtk-mode.out" && {
    printf '%s ran the rtk hook check:\n' "$rtk_mode" >&2
    cat "$TMP_DIR/rtk-mode.out" >&2
    exit 1
  }
done

# An rtk in a live PATH directory leaves the seeded live home at its counts.
printf '#!/bin/sh\nexit 0\n' >"$TMP_DIR/live-bin/rtk"
chmod +x "$TMP_DIR/live-bin/rtk"
live_check "$TMP_DIR/live-bin:$SYSTEM_BIN" >"$TMP_DIR/live-rtk.out" 2>&1 || :
grep -q '^Summary: .* 0 unresolved' "$TMP_DIR/live-rtk.out" && ! grep -q 'rtk init -g --hook-only' "$TMP_DIR/live-rtk.out" || {
  printf 'live check counts moved with an rtk on its PATH:\n' >&2
  cat "$TMP_DIR/live-rtk.out" >&2
  exit 1
}
rm "$TMP_DIR/live-bin/rtk"

printf 'deploy agent workflow smoke test: ok\n'
