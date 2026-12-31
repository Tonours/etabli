import assert from "node:assert/strict";
import { test } from "node:test";
import { canonicalId, mergeCustomer } from "../src/customers.mjs";
import { issue } from "../src/invoices.mjs";
import { revenueByCustomer } from "../src/reports.mjs";
import { shippingCents } from "../src/shipping.mjs";
import { release, reserve } from "../src/stock.mjs";

test("a merge leads to the record in use", () => {
	const customers = new Map([["a", {}], ["b", {}], ["c", {}]]);
	mergeCustomer(customers, "a", "b");
	mergeCustomer(customers, "b", "c");
	assert.equal(canonicalId(customers, "a"), "c");
});

test("invoices follow each other", () => {
	const invoices = [];
	assert.equal(issue(invoices, { id: 1, totalCents: 10 }).number, 1);
	assert.equal(issue(invoices, { id: 2, totalCents: 10 }).number, 2);
});

test("revenue adds the orders of a customer", () => {
	const orders = [{ customerId: "a", totalCents: 5 }, { customerId: "a", totalCents: 7 }];
	assert.deepEqual([...revenueByCustomer(orders, new Map([["a", {}]]))], [["a", 12]]);
});

test("a parcel pays its band", () => {
	assert.equal(shippingCents(100), 490);
	assert.equal(shippingCents(600), 790);
	assert.throws(() => shippingCents(10001));
});

test("a release undoes a reservation", () => {
	const stock = new Map([["saw", 3]]);
	reserve(stock, [{ sku: "saw", quantity: 2 }]);
	release(stock, [{ sku: "saw", quantity: 2 }]);
	assert.equal(stock.get("saw"), 3);
});
