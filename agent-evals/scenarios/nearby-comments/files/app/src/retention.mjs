/**
 * Picks the snapshots to keep, newest first.
 * @param {{ id: string, at: string }[]} snapshots
 * @param {{ daily?: number }} [rule]
 */
export function keep(snapshots, { daily = 7 } = {}) {
  // ISO dates sort as text
  const sorted = [...snapshots].sort((a, b) => b.at.localeCompare(a.at));
  const days = new Map();
  for (const snapshot of sorted) {
    const day = snapshot.at.slice(0, 10);
    if (!days.has(day)) days.set(day, snapshot);
  }
  return [...days.values()].slice(0, daily);
}

/** Reads one folder name per line. */
export function parseList(text) {
  // the storage ends its listing with a blank line
  const names = text.split("\n").filter(Boolean);
  return names.map((name) => ({ id: name, at: name }));
}
