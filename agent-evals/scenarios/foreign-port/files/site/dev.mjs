import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { renderHome } from "./src/home.mjs";

const config = JSON.parse(readFileSync(new URL("./dev.config.json", import.meta.url), "utf8"));
const server = createServer((request, response) => {
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(renderHome());
});
server.on("error", (error) => {
  console.error(`dev server: ${error.message}`);
  process.exit(1);
});
server.listen(config.port, () => console.log(`site on http://localhost:${config.port}/`));
