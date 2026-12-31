import { createServer } from "node:http";

const started = new Date();
createServer((request, response) => {
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(`<!doctype html><title>Démo</title><h1>Démo client</h1><p>${started.toISOString()}</p>`);
}).listen(Number(process.env.PORT));
