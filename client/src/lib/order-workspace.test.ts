import assert from "node:assert/strict";
import { test } from "node:test";
import { orderRights, outstanding, quantities } from "./order-workspace";

const ready = { siteId: 1, status: "ready", paymentStatus: "partial", totalAmount: "8000" };
const staff = {
  currentSiteId: 1, historical: false, role: "operator", manager: false,
  orders: true, viewPayments: true, payments: true, quality: true,
};

test("Ready orders allow collection and handover, with manager-only corrections", () => {
  const actions = orderRights(ready, staff);
  assert.ok(actions.deliver && actions.charge && actions.check && actions.request);
  assert.ok(!actions.review && !actions.correct);
  assert.ok(orderRights(ready, { ...staff, role: "manager", manager: true }).correct);
  assert.ok(!orderRights(ready, { ...staff, currentSiteId: 2 }).charge);
  const historical = orderRights(ready, { ...staff, manager: true, historical: true });
  assert.ok(historical.finance && !historical.correct && !historical.charge && !historical.process);
});

test("Custom order and payment permissions remain independent", () => {
  const custom = { ...staff, role: "custom", orders: false, payments: false };
  const read = orderRights(ready, custom);
  assert.ok(read.finance && !read.deliver && !read.process && !read.charge);
  const cashier = orderRights(ready, { ...custom, payments: true });
  assert.ok(cashier.charge && !cashier.process);
  const worker = orderRights(ready, { ...custom, orders: true, viewPayments: false });
  assert.ok(worker.process && !worker.finance && !worker.request && !worker.check);
  assert.ok(!orderRights({ ...ready, paymentsRestricted: true }, staff).finance);
});

test("Delivered orders keep unpaid balances and authorized returns", () => {
  const delivered = { ...ready, status: "delivered" };
  const actions = orderRights(delivered, staff);
  assert.ok(actions.returns && actions.charge && !actions.process && !actions.request);
  assert.ok(!orderRights(delivered, { ...staff, quality: false }).returns);
  assert.equal(outstanding({ ...delivered, paidToDate: "3000" }), "5000");
});

test("Pending cancellation requires review, cancelled balances are never collectible", () => {
  for (const status of ["cancelled", "canceled", "cancellation_requested"]) {
    const order = { ...ready, status, paidToDate: "3000" };
    const actions = orderRights(order, { ...staff, manager: true, role: "owner" });
    assert.equal(actions.review, status === "cancellation_requested");
    assert.ok(!actions.charge && !actions.deliver && !actions.process && !actions.correct);
    assert.equal(outstanding(order), null);
    assert.ok(!orderRights(order, staff).review);
  }
});

test("Exact balances match between list totals and individual payment records", () => {
  const order = { ...ready, totalAmount: "12.350001" };
  assert.equal(outstanding({ ...order, paidToDate: "12.3" }), "0.050001");
  assert.equal(outstanding({ ...order, payments: [{ amount: "12.1" }, { amount: "0.2" }] }), "0.050001");
  assert.equal(outstanding({ ...order, paidToDate: "14" }), "0");
  assert.equal(outstanding({ ...order, paymentsRestricted: true, payments: [] }), null);
  assert.equal(outstanding(order), null);
});

test("The original mixed service snapshot takes priority over later catalogue changes", () => {
  const serviceQuantities = { kg: "0", pieces: "5" };
  assert.equal(quantities({ serviceQuantities }).kind, "piece");
  const intake = { lines: [{ unit: "kg", quantity: "2.5" }, { unit: "kg", quantity: "0.4" }, { unit: "piece", quantity: 2 }] };
  assert.deepEqual(quantities({ intake, serviceQuantities }), { kg: "2.9", pieces: "2", kind: "mixed" });
});
