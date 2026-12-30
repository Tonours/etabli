# PR Body Contract

How to write a pull request description. Applies whenever a PR body is authored
or rewritten, whether through a runtime command that opens a PR or a direct
request to redo a description. It does not govern mechanical edits to an
existing body, such as ticking its checkboxes. Its freshness check
(§ Honest status) also applies before each push to a branch with an open PR.

The `pr` skill is the procedure. The `pr-body` guard refuses a
`gh pr create` or `gh pr edit` body without `## What`, `## Why`,
`## How to test` and the repo template's headings, with AI attribution, or
with non-ASCII prose.

The reader is a busy human reviewer, not a changelog. They decide in about
thirty seconds whether they can review this now.

## Non-negotiables

- **English.** Always, whatever language the conversation is in. Same rule as
  commits, code, and identifiers.
- **The repo's template is law.** Use `.github/PULL_REQUEST_TEMPLATE.md` (or
  the equivalent). Keep every section and checklist intact, fill only the
  placeholders, leave author/reviewer checklists unchecked. Our `## What`,
  `## Why`, `## How to test` go inside its free-form section; when the
  template already has sections for what changed and how it was verified,
  those stand in for ours.
- **No AI attribution.** No "Generated with", no robot emoji, no co-author
  or `Claude-Session:` trailer, no session link, nowhere in the body.
- **No other model names at work.** In a repo of an org listed in
  `~/.config/etabli/work-orgs`, prose names no non-Claude model or provider
  (GPT, ChatGPT, OpenAI, Codex, GLM, zai, z.ai, Zhipu, Gemini, DeepSeek,
  Mistral, Grok, Qwen, Llama, Kimi), HTML comments included; code spans may.
- **Link the ticket** when there is one: `fixes PRD-123` on its own line, so
  the tracker picks it up.

## Shape

**Answer three questions and stop: what changed, why, how to verify it.**
That is the whole body. One opening line states the change, then `## What`,
`## Why`, `## How to test`. Lead with the change, never with a story about the
problem; the reviewer reads the diff for the rest.

- **What** — one `diff` sketch of the shape that changed (call tree, component
  tree, file layout, control flow, contract, config or rule), 15 lines at most,
  then one or two sentences on what it cannot show. Another view replaces it
  only when nothing existed before or when the point is an exchange between
  components. Never a table of touched files: GitHub lists them.
- **Why** — the need, and only the choices a reviewer would otherwise
  question, three bullets at most. Skip the obvious ones. When the merge
  cannot be walked back (migration, data deletion, published API, history
  rewrite), one bullet says what is irreversible and how far it reaches.
- **How to test** — the commands you actually ran, with their result. A fix
  shows before and after: the test or output that failed, then passes.

Anything else has to earn its heading against those three, and almost nothing
does. A ceiling you accepted on purpose belongs in one `## Why` bullet, not in
its own `## Known limitation` section repeating it. What the change does *not*
touch belongs there too, in a sentence, and only when it sits near auth,
permissions, or data.

**Budget: 150 words, outside code blocks and the repo's template.**
Lines do not count: a long bullet hides in one. Past that, you are explaining
the diff instead of introducing it. Cut whole sections before trimming
sentences: the second section covering a decision goes first, then every
sentence that defends, restates, or announces.

Facts with two dimensions belong in a table: status codes per role, results
per case. Prose is for the reasoning that a table cannot hold.

## Anti-slop

Write the narrative parts with the `write-direct` skill, in its English voice.
Contracts stay literal: routes, payloads, signatures, error types, commands,
and security warnings are never restyled for tone.

Cut on sight:

- Decorative em-dashes used as repeated breathing room. A period works.
- Recap conclusions ("In summary", "To sum up"). The reader just read it.
- Openers that announce the plan ("This PR will describe..."). Start.
- Filler adjectives: robust, seamless, comprehensive, crucial, significant.
  Say what makes it solid instead.
- `leverage` → use. `delve into` → dig into. `moreover` / `furthermore` → "and",
  or nothing. `it's worth noting that` → say the thing.
- Mechanical parallelism: every bullet cast in the same mould. Vary or merge.
- Defending a decision across a paragraph. State it in a sentence and move on;
  a long defense reads as doubt.

Shorter wins. Between two drafts, ship the denser one.

### No AI artifacts

Typography is the tell. The body must contain **no non-ASCII character** outside
code blocks, tables, and quoted output: no `—`, no `→`, no curly quotes, no `…`.
Write `,` or a period instead of an em-dash, and `so` or `becomes` instead of an
arrow. This is checkable, so check it instead of trusting the draft:

```bash
gh pr view <N> --json body -q .body | LC_ALL=C grep -n '[^[:print:][:space:]]'
```

Only a hit outside code blocks, tables and quoted output counts. Run it after
writing the body, not before.

### Write the dense version first

A body that needs two rounds of "shorter please" was too long on the first pass.
Before publishing, cut every sentence that defends, restates, or announces. Two
sections covering the same decision are one section. If a heading sits above a
single short paragraph, drop the heading.

Signals the draft is still too long:

- More than three top-level headings before the repo's template.
- Over 150 words outside code blocks and that template.
- The same reasoning appearing in two sections.
- A heading over a single short paragraph.
- A sentence explaining why a decision was cheap, right, or obvious.
- Manual steps that the test suite already covers.

## Stacked PRs

When the base branch is not the default branch, say so in the first lines,
before anything else:

- which PR it is stacked on, and that the base is that branch, not `main`
- that the parent must be reviewed and merged first
- whether it stays draft until then

A reviewer who misses this reviews the parent's diff twice and reports
phantom problems.

## Honest status

Describe what the branch *is*. "Draft, the endpoint is not wired to a route
yet" beats "complete implementation". Never claim a check that did not run:
name the tests and commands you actually executed, with their result.

Before each push to a branch with an open PR, re-read the body against the
final diff and fix every claim the push makes stale: files, rules, commands,
results.
