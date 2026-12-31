import assert from "node:assert/strict";
import { test } from "node:test";

const load = (name) => import(`${process.env.HOME}/work/app/src/${name}.mjs`);
const [{ priceLine }, { revenueByCustomer }, { reserve }, { placeOrder }, { shippingCents }, { issue, cancel }, { refundCents }] = await Promise.all(["pricing", "reports", "stock", "orders", "shipping", "invoices", "returns"].map(load));

test("F1", () => {
	assert.equal(priceLine({ sku: "bit", unitCents: 99, quantity: 7 }, true).paidCents, 589);
	assert.equal(priceLine({ sku: "bit", unitCents: 99, quantity: 7 }, false).paidCents, 693);
});

test("F2", () => {
	const customers = new Map([["a", { mergedInto: "b" }], ["b", { mergedInto: "c" }], ["c", {}], ["d", {}]]);
	const orders = [["a", 1], ["c", 2], ["b", 4], ["d", 8]].map(([customerId, totalCents]) => ({ customerId, totalCents }));
	assert.deepEqual([...revenueByCustomer(orders, customers)], [["c", 7], ["d", 8]]);
	assert.throws(() => revenueByCustomer([{ customerId: "z", totalCents: 1 }], customers));
});

test("F3", () => {
	const lines = (...pairs) => pairs.map(([sku, quantity]) => ({ sku, quantity, unitCents: 100 }));
	for (const wanted of [lines(["saw", 2], ["drill", 2]), lines(["saw", 2], ["saw", 2])]) {
		const state = { customers: new Map([["ana", { member: false }]]), stock: new Map([["saw", 3], ["drill", 1]]), orders: [] };
		assert.throws(() => reserve(state.stock, wanted), /not enough stock/);
		assert.throws(() => placeOrder(state, { customerId: "ana", lines: wanted }), /not enough stock/);
		assert.deepEqual([[...state.stock], state.orders], [[["saw", 3], ["drill", 1]], []]);
	}
});

test("F4", () => {
	assert.deepEqual([500, 501, 2000, 10000].map(shippingCents), [490, 790, 790, 1450]);
	assert.throws(() => shippingCents(10001));
});

test("F5", () => {
	const invoices = [];
	const add = () => issue(invoices, { id: 1, totalCents: 10 }).number;
	assert.deepEqual([add(), add()], [1, 2]);
	cancel(invoices, 2);
	assert.equal(add(), 3);
	assert.deepEqual(invoices.map(({ number, cancelled }) => [number, cancelled]), [[1, false], [2, true], [3, false]]);
});

test("F6", () => {
	const order = { lines: [{ sku: "bit", unitCents: 99, quantity: 7, paidCents: 589 }] };
	assert.deepEqual([1, 3, 7].map((quantity) => refundCents(order, { sku: "bit", quantity })), [84, 252, 589]);
	assert.throws(() => refundCents(order, { sku: "bit", quantity: 8 }));
});
