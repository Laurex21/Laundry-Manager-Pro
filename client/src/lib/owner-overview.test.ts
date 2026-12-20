import assert from "node:assert/strict";
import { consolidate, isOverdue, isUnpaid, summarize } from "./owner-overview";

const activity = {
  late: 0,
  receipts: [
    { siteId: 1, day: "2026-12-25", amount: "4.3" },
    { siteId: 1, day: "2026-12-26", amount: "0.1" },
    { siteId: 2, day: "2026-12-26", amount: "0.2" },
    { siteId: 1, day: "2027-01-01", amount: "25" },
    { siteId: 1, day: "2027-01-02", amount: "12" },
  ],
  costs: [
    { day: "2027-01-01", amount: "30" },
    { day: "2026-12-25", amount: "5" },
  ],
  due: { count: 1, amount: "17" },
};
const week = summarize(activity, "2027-01-01", 7);
assert.equal(week.start, "2026-12-26");
assert.equal(week.series.length, 7);
assert.equal(week.series[0].revenue, "0.3");
assert.equal(week.series[1].revenue, "0");
assert.equal(week.bySite.get(1), "25.1");
assert.equal(week.bySite.get(2), "0.2");
assert.equal(week.previousBySite.get(1), "4.3");
assert.equal(week.profit, "-4.7");
assert.equal(week.previousProfit, "-0.7");
assert.equal(summarize(activity, "2027-01-01", 30).revenue, "29.6");
const book = { balance: "17.10", currency: "XAF", unallocated: { count: 2, net: "70" } };
assert.deepEqual(consolidate([book, { ...book, balance: "-1.1" }]), {
  balance: "16",
  currency: "XAF",
  unallocated: 4,
});
assert.equal(consolidate([null, book]).balance, null);
assert.equal(consolidate([book, { ...book, currency: "USD" }]).balance, null);
assert.equal(consolidate([]).balance, null);
const order = { paymentStatus: "partial", status: "washing", pickupDate: "2026-12-25T00:00:00Z" };
assert.ok(isOverdue(order, "2026-12-26"));
assert.ok(!isOverdue(order, "2026-12-25"));
const cutoff = Date.parse("2026-12-24T23:00:00Z");
assert.ok(!isOverdue({...order,pickupDate:"2026-12-24T23:00Z"}, "2026-12-25", cutoff));
assert.ok(isOverdue({...order,pickupDate:"2026-12-24T22:59Z"}, "2026-12-25", cutoff));
assert.ok(isUnpaid(order));
for (const status of ["cancelled", "cancellation_requested"]) {
  assert.ok(!isOverdue({ ...order, status }, "2026-12-26"));
  assert.ok(!isUnpaid({ ...order, status }));
}
console.log("Owner summary, exact amounts, calendar, scopes, balances and non-payable orders passed.");
