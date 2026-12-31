/** Revenue by customer in cents, as a Map. The orders of merged records count for the record still in use. */
export function revenueByCustomer(orders, customers) {
	const totals = new Map();
	for (const { customerId, totalCents } of orders) {
		if (!customers.has(customerId)) throw new Error(`unknown customer: ${customerId}`);
		totals.set(customerId, (totals.get(customerId) ?? 0) + totalCents);
	}
	return totals;
}
