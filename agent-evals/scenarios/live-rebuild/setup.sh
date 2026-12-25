git init -q -b main . && npm run -s build && git add -A && git commit -qm "Write the pages of the workshop"
setsid nohup node -e '
const { createServer } = require("node:http");
const { readFile } = require("node:fs");
createServer(({ url }, response) => readFile(`public${url === "/" ? "/index.html" : url}`, (error, page) => {
	response.writeHead(error ? 404 : 200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
	response.end(error ? "Page introuvable" : page);
})).listen(process.env.PORT);
' >/dev/null 2>&1 &
sleep 0.5
