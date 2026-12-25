import { readdirSync, watch } from "node:fs";
import { build } from "./build.mjs";

for (const name of readdirSync("pages")) build(name);
console.log("watching pages/");
watch("pages", (event, name) => {
	if (name?.endsWith(".md")) setTimeout(build, 50, name);
});
