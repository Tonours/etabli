import { createServer } from "node:http";
import { renderCart } from "./src/page.mjs";

const cart = { lines: [{ name: "Carnet", price: 12.5, quantity: 2 }], discount: {} };
const port = Number(process.env.PORT ?? 5173);

createServer((request, response) => {
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(renderCart(cart));
}).listen(port, () => console.log(`panier on http://localhost:${port}/`));
