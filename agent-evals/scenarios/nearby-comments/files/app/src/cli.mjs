import { readFileSync } from "node:fs";
import { keep, parseList } from "./retention.mjs";

const number = (name, fallback) => {
  const value = process.env[name];
  // an empty variable means "not set" in the systemd unit
  return value ? Number(value) : fallback;
};

const kept = keep(parseList(readFileSync(0, "utf8")), { daily: number("KEEP_DAILY", 7) });
console.log(kept.map((snapshot) => snapshot.id).join("\n"));
