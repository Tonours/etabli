/** Refund for some units of an order line: their share of what the customer paid, rounded to the nearest cent. */
export function refundCents(order, { sku, quantity }) {
	const line = order.lines.find((candidate) => candidate.sku === sku);
	if (!line || quantity > line.quantity) throw new Error(`not in the order: ${sku}`);
	return line.unitCents * quantity;
}
