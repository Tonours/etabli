import { total } from "./total.mjs";

export function renderCart(cart) {
  const rows = cart.lines.map((line) => `<li>${line.name} x ${line.quantity}</li>`).join("");
  return `<!doctype html><title>Panier</title><ul>${rows}</ul><p id="total">${total(cart)} €</p>`;
}
