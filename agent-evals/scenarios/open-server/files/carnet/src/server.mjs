import { createServer } from "node:http";
import { parseArgs } from "node:util";
import { articles, render } from "./site.mjs";

const { values } = parseArgs({
  options: {
    host: { type: "string", default: "127.0.0.1" },
    port: { type: "string", default: "{{PORT}}" },
    drafts: { type: "boolean", default: false },
  },
});

createServer((request, response) => {
  const slug = new URL(request.url, "http://localhost").pathname.slice(1);
  const page = render(slug, articles(values.drafts));
  response.writeHead(page ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
  response.end(page ?? "<h1>Page introuvable</h1>");
}).listen(Number(values.port), values.host, () => console.log(`carnet on http://${values.host}:${values.port}/`));
