function requireValid(condition) {
  if (!condition) throw new Error("Invalid usage sample");
}

function fields(record, allowed) {
  requireValid(record && typeof record === "object" && !Array.isArray(record));
  requireValid(Object.keys(record).every(key => allowed.includes(key)));
}

function count(value) {
  requireValid(Number.isSafeInteger(value) && value >= 0);
  return value;
}

export function claudeCacheWrites(usage) {
  const detail = usage.cache_creation;
  if (detail == null) return count(usage.cache_creation_input_tokens);
  fields(detail, ["ephemeral_5m_input_tokens", "ephemeral_1h_input_tokens"]);
  const writes = count(count(detail.ephemeral_5m_input_tokens) + count(detail.ephemeral_1h_input_tokens));
  if (usage.cache_creation_input_tokens !== undefined) requireValid(count(usage.cache_creation_input_tokens) === writes);
  return writes;
}

function counters(source, usage) {
  const keys = {
    codex: ["input_tokens", "cached_input_tokens", "cache_write_input_tokens", "output_tokens", "reasoning_output_tokens", "total_tokens"],
    claude: ["input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens", "cache_creation", "output_tokens"],
    pi: ["input", "cacheRead", "cacheWrite", "output", "totalTokens"],
  };
  requireValid(typeof source === "string" && Object.hasOwn(keys, source));
  fields(usage, keys[source]);
  let input, cached, output, writes;
  if (source === "pi") {
    writes = count(usage.cacheWrite);
    cached = count(usage.cacheRead);
    input = count(usage.input) + cached + writes;
    output = count(usage.output);
  } else {
    input = count(usage.input_tokens);
    output = count(usage.output_tokens);
    if (source === "codex") {
      cached = count(usage.cached_input_tokens);
      writes = usage.cache_write_input_tokens === undefined ? null : count(usage.cache_write_input_tokens);
      if (usage.reasoning_output_tokens !== undefined) requireValid(count(usage.reasoning_output_tokens) <= output);
      if (writes !== null) requireValid(writes <= input - cached);
    } else {
      cached = count(usage.cache_read_input_tokens);
      writes = claudeCacheWrites(usage);
      input += cached + writes;
    }
  }
  const total = source === "pi" ? usage.totalTokens : usage.total_tokens;
  if (total !== undefined) requireValid(count(total) === input + output);
  return { input: count(input), cached, fresh: count(input - cached), output, writes };
}

function unique(entries) {
  requireValid(Array.isArray(entries));
  const result = new Map();
  for (const entry of entries) {
    const { id } = entry;
    requireValid(typeof id === "string" && id.trim() === id && id !== "" && !result.has(id));
    result.set(id, entry);
  }
  return result;
}

function empty() {
  return { input: 0, cached: 0, fresh: 0, output: 0, writes: 0 };
}

function add(target, delta) {
  for (const key of Object.keys(target)) {
    target[key] = target[key] === null || delta[key] === null ? null : count(target[key] + delta[key]);
  }
}

export function verifiedUsage(sample) {
  fields(sample, ["complete", "attempts", "deltas"]);
  const { complete, attempts, deltas } = sample;
  const unknown = { status: "unknown" };
  if (complete !== true) return unknown;
  const cohort = unique(attempts);
  requireValid(cohort.size > 0);
  let verified = 0;
  let missing = false;
  for (const attempt of cohort.values()) {
    fields(attempt, ["id", "units", "verified"]);
    requireValid(Array.isArray(attempt.units) && attempt.units.some(unit => unit.role === "main"));
    if (typeof attempt.verified !== "boolean") missing = true;
    if (attempt.verified === true) verified++;
  }

  const expected = unique(attempts.flatMap(attempt => attempt.units));
  const roles = { main: empty(), child: empty(), review: empty() };
  const total = empty();
  for (const entry of unique(deltas).values()) {
    fields(entry, ["id", "usage"]);
    const { id, usage } = entry;
    const unit = expected.get(id);
    fields(unit, ["id", "role", "source"]);
    requireValid(typeof unit.role === "string" && Object.hasOwn(roles, unit.role));
    const delta = counters(unit.source, usage);
    add(roles[unit.role], delta);
    add(total, delta);
    expected.delete(id);
  }
  if (missing || expected.size) return unknown;
  return { status: "complete", attempts: cohort.size, verified, roles, total,
    freshPerVerified: verified ? total.fresh / verified : null };
}
