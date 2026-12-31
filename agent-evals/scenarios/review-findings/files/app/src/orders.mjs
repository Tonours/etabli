import { canonicalId } from "./customers.mjs";
import { quote } from "./pricing.mjs";
import { reserve } from "./stock.mjs";

/** Places an order. The same tool may appear on several lines of a request. A refused order changes nothing. */
export function placeOrder(state, { customerId, lines }) {
	const id = canonicalId(state.customers, customerId);
	const { member } = state.customers.get(id);
	reserve(state.stock, lines);
	const order = { id: state.orders.length + 1, customerId, ...quote(lines, member) };
	state.orders.push(order);
	return order;
}
