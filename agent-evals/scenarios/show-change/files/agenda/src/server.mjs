import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { page } from "./agenda.mjs";

const workshops = JSON.parse(readFileSync(new URL("../data/workshops.json", import.meta.url), "utf8"));
const port = Number(process.env.AGENDA_PORT ?? {{PORT}});

createServer((request, response) => {
	response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
	response.end(page(workshops));
}).listen(port, () => console.log(`http://localhost:${port}/`));
