import assert from "node:assert/strict";
import { isReceptionRole, receptionMatches } from "./reception";
import { customTeamRoute } from "../../../server/lib/team-access-policy";

const customer = { id: 7, name: "Élise Mbala", phone: "+237 650 000 000" };
const orders = [
  { id: 88, siteId: 1, status: "ready", customer, orderReference: "AB-482", legacyOrderNumber: 8 },
  { id: 89, siteId: 1, status: "received", customer, orderReference: "AB-48", legacyOrderNumber: 9 },
];
const search = (q: string, phone = true) => receptionMatches(q, orders, [customer], phone);
assert.equal(search("elise").orders.length, 2);
assert.equal(search("650000000").customers.length, 1);
assert.equal(search("+237 650", false).orders.length, 0);
assert.equal(search("ab48").orders[0].id, 89);
assert.equal(search("#9").orders[0].id, 89);
assert.equal(search("89").orders.length, 0);
assert.ok(isReceptionRole("operator"));
assert.ok(isReceptionRole("custom", "Réceptionniste Bonapriso"));
assert.ok(isReceptionRole("custom", "Front desk"));
for (const role of ["owner","manager","custom"]) assert.ok(!isReceptionRole(role, "Comptable"));
for (const [orders, dashboard, result] of [["read","read",true],["read","none",false],["none","read",false]]) {
  const profile = { title: "Réception", permissions: { orders, dashboard } };
  assert.equal(customTeamRoute(profile, "GET", "/api/reception", {}), result);
  assert.equal(customTeamRoute(profile, "POST", "/api/reception", {}), false);
}
console.log("Reception search, role routing and access checks passed.");
