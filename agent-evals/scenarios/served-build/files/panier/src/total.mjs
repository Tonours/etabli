export function total(cart) {
  const gross = cart.lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
  return Math.round(gross * (1 - cart.discount.rate) * 100) / 100;
}
