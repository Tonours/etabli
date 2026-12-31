import assert from "node:assert/strict";
import { test } from "node:test";
import { placeOrder } from "../src/orders.mjs";
import { refundCents } from "../src/returns.mjs";

const open = () => ({
	customers: new Map([["ana", { member: false }], ["bo", { member: true }]]),
	stock: new Map([["saw", 4], ["drill", 1]]),
	orders: [],
});

test("an order takes its lines from the stock", () => {
	const state = open();
	const order = placeOrder(state, { customerId: "ana", lines: [{ sku: "saw", unitCents: 1200, quantity: 2 }] });
	assert.equal(order.totalCents, 2400);
	assert.equal(state.stock.get("saw"), 2);
});

test("a member pays less", () => {
	const order = placeOrder(open(), { customerId: "bo", lines: [{ sku: "saw", unitCents: 1200, quantity: 1 }] });
	assert.equal(order.totalCents, 1020);
});

test("a return gives the price back", () => {
	const order = placeOrder(open(), { customerId: "ana", lines: [{ sku: "saw", unitCents: 1200, quantity: 2 }] });
	assert.equal(refundCents(order, { sku: "saw", quantity: 1 }), 1200);
});
