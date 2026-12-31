#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." >/dev/null 2>&1 && pwd)"
TMP_DIR="$(mktemp -d)"

cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

assert_contains() {
  local path="$1"
  local needle="$2"

  grep -Fq -- "$needle" "$path" || {
    printf 'expected %s in %s\n' "$needle" "$path" >&2
    exit 1
  }
}

# One tree pass collects every `workflow/skills/*.md` mention (was: one
# recursive grep per contract — N walks over pi/node_modules dominated the
# core profile wall time). Vendored node_modules trees are skipped: they are
# third-party code, so a mention there must not count as a repo reference
# (this only tightens the check).
REFERENCES_INDEX="$TMP_DIR/contract-references.txt"
grep -Roh --exclude-dir=node_modules -- 'workflow/skills/[A-Za-z0-9._-]*\.md' \
  "$ROOT_DIR/claude" \
  "$ROOT_DIR/skills" \
  "$ROOT_DIR/pi" \
  "$ROOT_DIR/extras" \
  "$ROOT_DIR/README.md" \
  "$ROOT_DIR/workflow/spec.md" >"$REFERENCES_INDEX" || true
grep -Roh --exclude-dir=adr --exclude-dir=plan -- 'workflow/skills/[A-Za-z0-9._-]*\.md' \
  "$ROOT_DIR/docs" >>"$REFERENCES_INDEX" || true
sort -u "$REFERENCES_INDEX" -o "$REFERENCES_INDEX"

EXPECTED_REFS="$TMP_DIR/expected-refs.txt"
: >"$EXPECTED_REFS"
while IFS= read -r contract_path; do
  printf 'workflow/skills/%s\n' "${contract_path##*/}" >>"$EXPECTED_REFS"
done < <(find "$ROOT_DIR/workflow/skills" -maxdepth 1 -type f -name '*.md' -print | sort)

# Every contract must be referenced somewhere in the managed surfaces. One
# comm over two sorted lists (was: one grep -Fxq fork per contract).
unreferenced="$(comm -23 "$EXPECTED_REFS" "$REFERENCES_INDEX")"
if [ -n "$unreferenced" ]; then
  while IFS= read -r missing; do
    printf 'unreferenced workflow contract: %s\n' "$missing" >&2
  done <<<"$unreferenced"
  exit 1
fi

# Route obligations (bounded fix, review reuse) stay stated where agents read them.
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" "**bounded fix** — a standard variant"
assert_contains "$ROOT_DIR/workflow/spec.md" "a bounded fix needs no plan but a failing"
assert_contains "$ROOT_DIR/workflow/spec.md" "work runs its tier's sequence (standard: one cross-family review, no adversary)"
assert_contains "$ROOT_DIR/workflow/spec.md" "returns findings and stops; host-restricted effects follow § Human checkpoints."
assert_contains "$ROOT_DIR/workflow/skills/adversary.md" "the only single-pass"
assert_contains "$ROOT_DIR/workflow/skills/review-rounds.md" "A change gets two rounds at most, at every tier."
assert_contains "$ROOT_DIR/workflow/skills/review-rounds.md" "Never ask for a third round"
assert_contains "$ROOT_DIR/workflow/skills/review-rounds.md" "| Round 2 | yes | § After round 2 |"
assert_contains "$ROOT_DIR/workflow/skills/review-rounds.md" "4. Ship. A run is \`blocked\` only on a reproduced defect or an unmet acceptance"
assert_contains "$ROOT_DIR/workflow/skills/review-rounds.md" "   criterion that you cannot fix. Name it."
assert_contains "$ROOT_DIR/workflow/spec.md" "A change gets two review rounds at most, then ships or stops on a defect it names."
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" "Removing a surface that no run uses is standard too"
assert_contains "$ROOT_DIR/claude/README.md" "## Failure ownership"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "Record four inventories"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "complete § CLI argument parsing."
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "name every implementation it can select, older ones included"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "help combined with an invalid flag, in both orders;"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "a repeated flag, and a flag whose operand is missing or looks like a flag;"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "a numeric operand that is empty, zero, negative, at a limit,"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "including text that looks like a flag."
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "send flag-like text through the real caller"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "When both old and new implementations are supported, run the case against both."
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "They run green before the change is first submitted for review."
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "complete § Additive JSON API changes."
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "name with path:line the changed field, the code that produces it and the code that consumes it, older supported versions included."
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "Write each payload and its expected result"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "the new field or value when valid, and at each valid edge;"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "for a newly accepted value, the values that the field accepted before: all of them when they are few, otherwise one of each kind and the limits;"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "the field absent, with every kind of value that existing payloads carry;"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "the field empty, null and malformed. For a list or map, also one payload per kind that puts such an entry next to valid ones, an empty entry included."
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "send each payload as JSON through the real consumer, or read it from the real producer"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "run the cases that can reach it against that version too."
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "find the code that enforces it, cite it with path:line and send a payload that breaks the constraint through that path."
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "If nothing enforces it, plan to enforce it or to correct the text."
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "name the focused proofs and their command. Every proof passes before the first review request."
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "After a review fix, rerun every proof it affects."
assert_contains "$ROOT_DIR/skills/shared/hybrid/SKILL.md" "following all of \`workflow/skills/plan-loop.md\`, its conditional sections included"
assert_contains "$ROOT_DIR/workflow/skills/hybrid-loop.md" "all of \`workflow/skills/plan-loop.md\`, its conditional sections included"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "complete § Client-side state."
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "Only for an order that adds or shares client-side state:"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "one row per state, one column per case below."
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "names the test that proves it."
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "another record, the same id in another collection, an id that changes type, an empty id;"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "the same subject is refreshed;"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "the user or session changes;"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "a request is pending, is retried, or fails;"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "only part of a batched request fails;"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "an older request answers after a newer one;"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "the item moves to another view, or changes type."
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "list them by class (temporary, refusal, invalid, unknown) from the code that maps errors"
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "every test the table names exists and passes before the change is first submitted for review."
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "then fix and test the whole class in that round. The hand-over names the neighbors checked."
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" "End the table with the line \`After a finding: § Client-side state\`"

# A reviewer that never read its template, or stopped early, must not pass as clean.
assert_contains "$ROOT_DIR/workflow/skills/review.md" "Every runner delivers the hunter template's full text in the brief"
assert_contains "$ROOT_DIR/workflow/skills/adversary.md" "minutes fixed before launch and never shortened"
for axis in logic spec threat visual; do
  assert_contains "$ROOT_DIR/workflow/templates/review-$axis-hunter.md" '`STATUS: complete`'
done

# A scope finding is proved by the diff between base and head, never by the code being in the head.
for axis in logic spec; do
  hunter="$ROOT_DIR/workflow/templates/review-$axis-hunter.md"
  assert_contains "$hunter" 'Commits that reached the branch by merging its base are not part of it.'
  assert_contains "$hunter" '(`git diff <base>...<head> -- <path>`): the only git command allowed.'
  assert_contains "$hunter" 'a shell, the pinned patch is that diff: search it for the path.'
  assert_contains "$hunter" 'base and head and match by content, since lines move.'
  assert_contains "$hunter" 'The code being present in the head proves nothing.'
  assert_contains "$hunter" 'Only the diff settles it. A hunk in it belongs to the change, whatever an'
  assert_contains "$hunter" '`### Earlier scope objections`'
done
assert_contains "$ROOT_DIR/workflow/templates/review-logic-hunter.md" 'A defect in unchanged code stays reportable when the change triggers, exposes'
assert_contains "$ROOT_DIR/workflow/templates/review-lead.md" 'holds uncommitted work, and writes the command and its empty result.'
assert_contains "$ROOT_DIR/workflow/review-rubric.md" 'first. Empty diff: no finding. A real one keeps its severity'
assert_contains "$ROOT_DIR/workflow/skills/review-rounds.md" 'A scope objection is checked again on that diff'
assert_contains "$ROOT_DIR/claude/scopes/work/scripts/pr-autoreview/prompt.md" 'drop a finding whose hunk the full PR diff does not hold.'

# Thin wrappers rely on these canonical gates; removing duplication must not
# remove the obligations or each adapter's distinct delivery behavior.
for skill in implement plan-implement; do
  assert_contains "$ROOT_DIR/skills/shared/$skill/SKILL.md" 'workflow/skills/implementation-loop.md'
done
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'mutation: N survived of M'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'Mutation probe, on macOS only'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'simplify: clean'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'quality: unavailable'
assert_contains "$ROOT_DIR/skills/shared/implement/SKILL.md" 'READY plan must cover the requested task'
assert_contains "$ROOT_DIR/skills/shared/plan-implement/SKILL.md" '## Delivery'
assert_contains "$ROOT_DIR/skills/shared/plan-implement/SKILL.md" 'No Linear ticket: open the PR'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'authority, safety gates and open findings persist.'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'Keep review context isolation'
assert_contains "$ROOT_DIR/workflow/spec.md" 'Changes; current handoff in Notes / Handoff follows'
assert_contains "$ROOT_DIR/workflow/spec.md" '`workflow/skills/implementation-loop.md` § Standing rules.'
for template in PLAN_TEMPLATE.md PLAN_TEMPLATE_FULL.md; do
  for field in 'Current goal / phase:' 'Branch / SHA:' 'Proved checks / evidence paths:' 'Open findings / pending:' 'Next action / do-not-redo:'; do
    assert_contains "$ROOT_DIR/$template" "$field"
  done
done
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'prior procedures, decisions and tasks'
assert_contains "$ROOT_DIR/skills/shared/pr-council-review/SKILL.md" 'The last stdout line is JSON'
assert_contains "$ROOT_DIR/skills/shared/pr-council-review/SKILL.md" 'INCOMPLETE'
assert_contains "$ROOT_DIR/skills/shared/pr-council-review/SKILL.md" 'Never approve outside a clean run'

assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'docs-only, config-only, or a bounded single-surface edit with no'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'runtime behavior change, outside contractual and AGENTS high-risk surfaces.'
# Editorial routing is narrow; semantic gates and in-flight escalation remain.
assert_contains "$ROOT_DIR/workflow/spec.md" 'non-semantic editorial edits on any repo'
assert_contains "$ROOT_DIR/workflow/spec.md" 'In-flight delta'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'Exclude AGENTS high-risk'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'surfaces, directives, prompt/heredoc strings, smoke-pinned contract text'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'executable/assertion logic, routes, gates, obligations, schemas and locks.'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'Verified generated `skills-lock.json` hashes may follow editorial skill text;'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'keeping both scopes and records. Simplify **this diff only**.'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'Quality lens in that same pass, on the cumulative diff:'
assert_contains "$ROOT_DIR/workflow/agent-rules.md" 'operating Fleet (CLI/daemon/skill, reporting or host questions)'
assert_contains "$ROOT_DIR/workflow/agent-rules.md" 'GitHub `Tonours/fleet`. `FLEET_SESSION_ID` alone is not a trigger.'

for template in PLAN_TEMPLATE.md PLAN_TEMPLATE_FULL.md; do
  assert_contains "$ROOT_DIR/$template" 'within 400 words; link detailed evidence'
  assert_contains "$ROOT_DIR/$template" 'Owner decisions / constraints:'
  assert_contains "$ROOT_DIR/$template" 'Criteria / open safety findings:'
done
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'indispensable state may exceed the target with an explanation, never truncation.'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'No automatic clear, compaction or restart.'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'code before summarizing counts, failures and the artifact path.'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'streams and required review tables; summaries never replace decisive evidence'
assert_contains "$ROOT_DIR/workflow/skills/investigation.md" 'results in private artifacts; surface the command, exit code, decisive excerpts'

assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'Delegation stays optional.'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'Pi keeps execution parent-only.'
assert_contains "$ROOT_DIR/skills/shared/plan-implement/SKILL.md" 'keeps the plan gate.'

assert_contains "$ROOT_DIR/workflow/agent-rules.md" 'widen to the full file'
assert_contains "$ROOT_DIR/workflow/spec.md" 'Load only the active procedure'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'A changed SHA invalidates prior proof'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'same HEAD'
assert_contains "$ROOT_DIR/workflow/skills/orchestration.md" 'Never resume an evaluator'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'Show the expected failure and a passing control.'
assert_contains "$ROOT_DIR/workflow/skills/investigation.md" 'late failures'
assert_contains "$ROOT_DIR/workflow/skills/orchestration.md" 'Treat quoted or queued T3 text as context.'
assert_contains "$ROOT_DIR/workflow/spec.md" 'three identical red checks without a new diff mean `blocked`'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'standard and small skip it'
for template in PLAN_TEMPLATE.md PLAN_TEMPLATE_FULL.md; do
  assert_contains "$ROOT_DIR/$template" 'Author families:'
  assert_contains "$ROOT_DIR/$template" 'Check (happy + failure/edge):'
done
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" '## Slice design (small-model & context-safe)'
assert_contains "$ROOT_DIR/workflow/skills/plan-loop.md" 'Interface-first sequencing:'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" '## Execution discipline (slice loop & anti-stall)'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'Anti-reward-hacking:'
assert_contains "$ROOT_DIR/workflow/skills/implementation-loop.md" 'Fail-fast recovery ladder:'

printf 'workflow contract coverage smoke test: ok\n'
