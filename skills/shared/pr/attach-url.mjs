#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { lstatSync } from "node:fs";
import { basename, extname, resolve } from "node:path";

const USAGE = "usage: attach-url.mjs <file> <owner/repo>";
const MIB = 1024 * 1024;
const TYPES = new Map([
  [".png", ["image/png", 10]],
  [".jpg", ["image/jpeg", 10]],
  [".jpeg", ["image/jpeg", 10]],
  [".gif", ["image/gif", 10]],
  [".webp", ["image/webp", 10]],
  [".svg", ["image/svg+xml", 10]],
  [".mp4", ["video/mp4", 100]],
  [".mov", ["video/quicktime", 100]],
  [".webm", ["video/webm", 100]],
]);

class Failure extends Error {
  constructor(message, exitCode) {
    super(message);
    this.exitCode = exitCode;
  }
}

function gh(...args) {
  try {
    return execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
  } catch (error) {
    throw new Failure(error.code === "ENOENT" ? "gh is not installed" : "gh failed", 1);
  }
}

function contentType(file) {
  const refuse = (reason) => new Failure(`${file}: ${reason}`, 2);
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) throw refuse("no such file");
  if (!stat.isFile()) throw refuse("not a regular file");
  if (stat.size === 0) throw refuse("empty file");
  const type = TYPES.get(extname(file).toLowerCase());
  if (!type) throw refuse(`unsupported type, expected ${[...TYPES.keys()].join(" ")}`);
  if (stat.size > type[1] * MIB) throw refuse(`larger than ${type[1]} MiB`);
  return type[0];
}

function upload(file, repo) {
  const type = contentType(file);
  const { id, push } = JSON.parse(gh("api", "--hostname", "github.com", `repos/${repo}`, "--jq", "{id, push: .permissions.push}"));
  if (push !== true) throw new Failure(`write access to ${repo} is required`, 1);
  const query = new URLSearchParams({ name: basename(file), content_type: type, repository_id: id });
  const url = gh("api", "-X", "POST", `https://uploads.github.com/user-attachments/assets?${query}`,
    "-H", "Content-Type: application/octet-stream", "-H", "Accept: application/vnd.github+json",
    "--input", resolve(file), "--jq", ".url");
  if (!url.startsWith("https://github.com/user-attachments/")) throw new Failure("GitHub returned no attachment URL", 1);
  return url;
}

function main(args) {
  if (args.length === 1 && ["-h", "--help"].includes(args[0])) return USAGE;
  const [file, repo] = args;
  if (args.length !== 2 || !file || file.startsWith("-") || !/^\w[\w.-]*\/[\w.-]+$/.test(repo)) throw new Failure(USAGE, 2);
  return upload(file, repo);
}

try {
  console.log(main(process.argv.slice(2)));
} catch (error) {
  console.error(`attach-url: ${error.message}`);
  process.exitCode = error.exitCode ?? 1;
}
