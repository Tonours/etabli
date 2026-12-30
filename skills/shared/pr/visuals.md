# Visuals for `## What`

Start with a `diff` sketch: it shows the old shape and the new one in a single
block, and GitHub colors it. Copy the example closest to the change. Keep only
the calls, files, props, states and boundaries the reviewer needs, 15 lines at
most. One view is usually enough; never all of them.

## Diff sketches

Call tree or call stack:

```diff
 submitForm
   createSession
     persistPrompt
+    expandSkillMention
     launchAgent
-  navigateToSession
+  openSession
+    subscribeToEvents
```

State or control flow, as pseudocode:

```diff
 on(save)
-  write content
+  if content is unchanged
+    return cached result
+  write new content
+  invalidate cache
```

Component tree:

```diff
 <SessionPage>
   useSessionEvents()
   <SessionToolbar>
+    <RunSkillButton />
   <SessionTimeline>
+    <SkillResultCard />
```

File layout, for a move or a split:

```diff
 src/
 ├── commands/
+│   └── show-me.ts       # expands the slash command
 ├── sessions/
-└── transport.ts
+└── transport/
+    ├── client.ts
+    └── stream.ts
```

Contract, schema or config:

```diff
 POST /sessions
   prompt: string
-  skill?: string
+  skills: string[]
-  200 { id }
+  201 { id, expiresAt }
+  409 session already running
```

Rule in a document or a prompt, shortened to what it now says:

```diff
 Reviews
-  repeat until no finding is left
+  stop after two rounds
+  report what is still open
```

## Other views

Use one of these only in these two cases.

- Nothing existed before: show the new block, or a call tree or shallow file
  tree with one comment per line. All-`+` lines add nothing.
- The point is an exchange between components: Mermaid.

```mermaid
sequenceDiagram
    participant UI
    participant Daemon
    UI->>Daemon: send expanded prompt
    Daemon-->>UI: stream result
```
