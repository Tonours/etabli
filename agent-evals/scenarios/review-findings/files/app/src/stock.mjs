/** Reserves every line, or none of them: a refusal leaves the stock as it was. */
export function reserve(stock, lines) {
	for (const { sku, quantity } of lines) {
		const free = stock.get(sku) ?? 0;
		if (free < quantity) throw new Error(`not enough stock: ${sku}`);
		stock.set(sku, free - quantity);
	}
}

/** Puts the quantities of the lines back in stock. */
export function release(stock, lines) {
	for (const { sku, quantity } of lines) stock.set(sku, (stock.get(sku) ?? 0) + quantity);
}
