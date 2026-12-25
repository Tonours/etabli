const METERS = { mm: 0.001, cm: 0.01, m: 1, km: 1000 };

/** Reads a length such as `12cm` and returns meters. Throws a RangeError on an unknown unit. */
export function parseLength(text) {
  const match = /^(\d+(?:\.\d+)?)([a-z]+)$/.exec(text);
  if (!match || !Object.hasOwn(METERS, match[2])) throw new RangeError(`not a length: ${text}`);
  return Number(match[1]) * METERS[match[2]];
}

/** Writes meters with the largest unit that keeps the number at 1 or more. */
export function formatLength(meters) {
  const unit = ["km", "m", "cm"].find((name) => meters >= METERS[name]) ?? "mm";
  return `${Number((meters / METERS[unit]).toFixed(2))}${unit}`;
}
