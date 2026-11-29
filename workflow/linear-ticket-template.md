# Linear Ticket Template

One behavior per issue and PR. Title it `<verb> <single behavior>`.

## Linear Fields

Resolve team, project, cycle, parent, labels, assignee, priority and estimate from the brief or Linear MCP. Leave unknowns unset. Set an Epic's priority deliberately and surface the choice.

## Description

For an implementation issue, use the applicable sections below. Linear carries priority, dependencies and project. Verification belongs in acceptance criteria and validation.

```md
## Outcome
What becomes true for the user.

## Context
Relevant files, patterns, dependencies or constraints.

## Scope
The behavior this PR delivers.

## Non-goals
Work left to another issue.

## Acceptance criteria
- [ ] Given ..., when ..., then ...

## Validation
- [ ] Command, manual check or fixture and expected result.

## Stop conditions
Scope decision that requires a split or conflicts with the project's source of truth.
```

For bugs include reproduction, expected and actual behavior, and a regression check. For agent-executed tasks add User story, Start here or Implementation checklist where useful. An Epic uses a short Context, Goal, Acceptance criteria and spec link.

## Creation Rules

Split multiple behaviors first. Resolve team, project, labels and any named parent through Linear MCP. Ask one blocking question when team/project cannot be inferred. Keep uncertain product facts in assumptions or open questions.
