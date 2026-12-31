import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { render } from "./render.mjs";

export function build(name) {
	mkdirSync("public", { recursive: true });
	const target = `public/${name.replace(/\.md$/, ".html")}`;
	writeFileSync(target, render(readFileSync(`pages/${name}`, "utf8")));
	console.log(`${new Date().toLocaleTimeString("fr-FR")} ${target}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) for (const name of readdirSync("pages")) build(name);
