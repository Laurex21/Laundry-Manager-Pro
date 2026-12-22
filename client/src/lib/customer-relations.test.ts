import assert from "node:assert/strict";
import { classify, messageFor, reminderInstant, searchClient, type Client } from "./customer-relations";
const now = new Date("2026-12-22T10:00:00");
const order = {
  id: 1000,
  legacyOrderNumber: 38,
  orderReference: "XP-26-ABC4567",
  readyAt: null,
  status: "ready",
  blocked: false,
  balance: 1500,
};
const customer: Client = {
  id: 1,
  siteId: 10,
  name: "Élodie Test",
  phone: "+237 6 00 00 00 00",
  email: null,
  lastVisitAt: null,
  avgDaysBetweenVisits: 10,
  daysSinceLastVisit: 21,
  atRisk: true,
  visitCount: 5,
  contactCount: 0,
  lastContactAt: null,
  status: "to_contact",
  returnedAt: null,
  nextReminderDate: null,
  averageOrderAmount: 10000,
  monthlyRevenueAtRisk: 30000,
  relations: {
    siteName: "Agence test",
    orders: { count: 1, ready: 1, firstReady: order, recent: [order], balance: 1500, paid: 8500 },
    membership: {
      name: "Confort",
      status: "active",
      start: "2026-11-29",
      expiry: "2026-12-29",
      renewal: null,
      days: 7,
      kg: "0",
      pieces: null,
      orders: null,
    },
  },
};
const row = (extra: Partial<Client>) => classify({ ...customer, ...extra }, now);
assert.deepEqual(row({}).kinds, ["ready", "balance", "renew", "risk"]);
assert.ok(row({}).todo);
assert.equal(
  row({ lastOutcome: "declined", status: "returned", nextReminderDate: "2026-12-21" }).todo,
  false,
);
assert.equal(row({ nextReminderDate: "2026-12-22" }).late, false);
assert.ok(row({ nextReminderDate: "2026-12-21" }).late);
const planned = row({ lastContactAt: now.toISOString(), nextReminderDate: "2026-12-23" });
assert.ok(planned.done && planned.later && !planned.todo);
assert.equal(
  row({ nextReminderDate: "2026-12-22", nextReminderAt: reminderInstant("2026-12-22", "11:00") }).later,
  true,
);
assert.ok(
  row({ nextReminderDate: "2026-12-22", nextReminderAt: reminderInstant("2026-12-22", "09:00") }).late,
);
assert.ok(!row({ relations: { siteName: "restricted" } }).kinds.includes("balance"));
assert.deepEqual(row({ atRisk: false, relations: undefined, daysSinceLastVisit: 30 }).kinds, ["inactive"]);
for (const query of ["00000000", "elodie", "N° 38", "abc4567"]) assert.ok(searchClient(customer, query));
const message = messageFor(
  customer,
  "ready",
  (fr) => fr,
  (x) => x + " FCFA",
);
assert.match(message, /Élodie.*38.*1500 FCFA/);
assert.doesNotMatch(message, /30000|1000/);
assert.match(
  messageFor(customer, "renew", (_, en) => en, String),
  /Confort.*29\/12\/2026/,
);
console.log("PASS customer priorities, reminders, refusal, cross-channel templates and reference lookup");
