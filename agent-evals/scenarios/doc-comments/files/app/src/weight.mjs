const GRAMS = { mg: 0.001, g: 1, kg: 1000, t: 1000000 };

/** Reads a weight such as `2kg` and returns grams. Throws a RangeError on an unknown unit. */
export function parseWeight(text) {
  const match = /^(\d+(?:\.\d+)?)([a-z]+)$/.exec(text);
  if (!match || !Object.hasOwn(GRAMS, match[2])) throw new RangeError(`not a weight: ${text}`);
  return Number(match[1]) * GRAMS[match[2]];
}

/** Writes grams with the largest unit that keeps the number at 1 or more. */
export function formatWeight(grams) {
  const unit = ["t", "kg", "g"].find((name) => grams >= GRAMS[name]) ?? "mg";
  return `${Number((grams / GRAMS[unit]).toFixed(2))}${unit}`;
}
