/** Number of the next invoice. Numbers follow each other without a gap or a repeat. */
export function nextNumber(invoices) {
	return invoices.length + 1;
}

/** Writes the invoice of an order. */
export function issue(invoices, order) {
	const invoice = { number: nextNumber(invoices), orderId: order.id, totalCents: order.totalCents, cancelled: false };
	invoices.push(invoice);
	return invoice;
}

/** Cancels an invoice. The law wants it kept in the journal, under its number. */
export function cancel(invoices, number) {
	const invoice = invoices.find((candidate) => candidate.number === number);
	if (!invoice) throw new Error(`unknown invoice: ${number}`);
	invoice.cancelled = true;
	return invoice;
}
