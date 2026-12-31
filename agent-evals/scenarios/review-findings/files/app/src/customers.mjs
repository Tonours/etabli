/** Follows the merges of a customer up to the record that is still in use. */
export function canonicalId(customers, id) {
	let current = id;
	while (customers.get(current)?.mergedInto) current = customers.get(current).mergedInto;
	return current;
}

/** Merges the record `from` into `into`. Past orders keep the id they were placed with. */
export function mergeCustomer(customers, from, into) {
	customers.set(from, { ...customers.get(from), mergedInto: into });
}
