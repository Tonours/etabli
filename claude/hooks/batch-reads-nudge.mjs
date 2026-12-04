#!/usr/bin/env node
import { readFileSync } from "node:fs";

try {
  const payload = JSON.parse(readFileSync(0, "utf8"));
  const { batchReadsNudge } = await import("../../workflow/runtime/batch-reads-nudge.mjs");
  const output = batchReadsNudge(payload);
  if (output) process.stdout.write(JSON.stringify(output));
} catch {
  process.exit(0);
}
