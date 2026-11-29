---
name: employer-backend-suite
description: Routes employer server, agent-nodejs, BFF, MCP, OAuth/JWT, permissions v4, workflows and Zendesk to KB notes. Excludes Ember.
version: 0.1.0
author: Anthony Guimard
license: Proprietary
---

# employer backend suite

Read the matched note under `~/work/brain/kb/` before investigating its code. Use `~/work/brain/ref/employer-constants.md` for repo paths, URLs, secret pointers or the Node version when needed.

## Route by subject

Start at `employer-bff-gateway` for anything BFF-shaped: it is the entry note for
the initiative and carries the Mode 1 / Mode 2 arbitration the table below
assumes.

| Task touches | Read first | Then |
|---|---|---|
| Permissions, RBAC, role scoping | `employer-permissions-v4`, `private-api-permissions-route` | `employer-custom-action-authorization` for record-dependent actions |
| BFF, anything | `employer-bff-gateway` | the specific row below |
| Agent auth, JWT, token minting | `employer-auth-jwt`, `bff-agent-token-no-type-claim` | `employer-oauth-provider-mcp` on the OAuth path |
| BFF API keys | `bff-api-key-store`, `bff-api-key-admin-authz`, `bff-api-key-resolve-identity` | — |
| BFF OAuth / token lifecycle | `bff-oauth-code-replay-guard`, `bff-refresh-token-rotation` | — |
| BFF data/action endpoints, contract shape | `agent-bff-data-endpoints`, `agent-bff-read-model` | `agent-bff-runtime-stub` for what is still stubbed |
| BFF relations, leaf vs branch, filters | `bff-relation-read-model-refresh`, `bff-leaf-branch-parsing-divergence`, `bff-filter-validation-hardening` | — |
| Premium/plan gating | `bff-feature-gate-pattern` | `plan-feature-premium-enums` when a plan enum moves |
| MCP transport, tool allowlist | `mcp-gateway`, `mcp-oauth-client-allowlist` | `ai-proxy-mcp-loadtools-hang` on timeouts/504 |
| MCP search, filters, operators | `mcp-search-filters`, `employer-capabilities-operators` | — |
| MCP actions | `mcp-get-action-form`, `action-slug-collision` | — |
| Agent error shapes, client errors | `agent-client-error-shape` | `agent-list-relation-authz-gap` on relation reads |
| Zendesk app, auth, refresh | `zendesk-integration`, `zendesk-refresh-logout-gating` | `zendesk-qa-environment` (in `ref/`) before any QA |
| Zendesk user matching | `zendesk-context-field-mapping`, `zendesk-external-id-role`, `zendesk-requester-id-matching` | — |
| Zendesk operator lessons, search modes | `zendesk-operator-lesson-cache` | `mcp-search-filters` |
| Zendesk observability, versioning | `zendesk-monitoring-datadog`, `zendesk-app-version-header` | — |
| Workflow executor / orchestrator | `workflow-executor`, `workflow-orchestrator-service` | `workflow-history-navigator` for sub-workflow stacks |
| Workflow front, team duplication | `workflow-visualizer-front`, `team-duplication-workflow-exclusion` | — |
| Migrations, enums, fixtures | `migration-enum-replay`, `test-loadfixtures-drop` | — |
| Server env vars, private-api deps | `employer-service-env-vars`, `private-api-joi-15` | — |
| Why the permissions evaluator fork keeps upstream bugs | `bff-fork-fidelity-over-robustness` | — |

## Verify and report

Read the note's status and recheck decisive file:line at the current HEAD. Cite the note by name, report contradictions and use current code for live behavior. For open-ended work read `~/work/brain/ref/current-work.md`. Keep note content out of comments and plans. Vault writes follow the separate `~/work/brain/CLAUDE.md` process.
