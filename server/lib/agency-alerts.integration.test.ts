import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { storefrontFixture } from "../../scripts/storefront-fixture";
import { readAgencyAlerts } from "./agency-alerts";
import type { db } from "../db";
import { nextAlertSound, parsePreferences, visibleAlerts } from "../../client/src/lib/agency-alert-preferences";

const f = await storefrontFixture();
const { service, actor, database, schema } = f;
const now = new Date("2026-12-01T23:30:00Z"); // Already 2 December in Douala.
const feed = async (site = 1, org = 1, shop = true) =>
  (await readAgencyAlerts(database as unknown as typeof db, site, org, shop, "Africa/Douala", now)).items;
try {
  await database.update(schema.sites).set({ name: "Laurepressing" }).where(eq(schema.sites.id, 1));
  const prefs = parsePreferences(null);
  prefs.modes.request = prefs.modes.quote = "sound";
  const seen = (items: Awaited<ReturnType<typeof feed>>) => new Set(items.map(i => i.key));
  const start = await feed();
  const lines = [{ serviceId: 2, garment: "shirt", size: "adult", count: 1 }];
  const secret = randomBytes(32).toString("hex");
  const { fingerprint } = await service.quote("pressing-horizon", { lines });
  await service.submit("pressing-horizon", { lines, quoteFingerprint: fingerprint, requestKey: randomUUID(), trackingSecret: secret,
    customerName: "Client test", phone: "+237600000001", note: "Essai cloche" });
  const [request] = await service.inbox(actor);
  const submitted = await feed();
  assert.deepEqual(submitted.map(i => i.kind), ["request"]);
  assert.equal(nextAlertSound(submitted, undefined, prefs), undefined);
  assert.equal(nextAlertSound(submitted, seen(start), prefs), "request");
  assert.equal(nextAlertSound(submitted, seen(submitted), prefs), undefined);
  assert.deepEqual(await feed(2, 2), []);
  assert.deepEqual(await feed(1, 2), []);
  assert.deepEqual(await feed(1, 1, false), []);
  await service.disposition(actor, request.id, 1, true, "Dépôt accepté");
  await service.review(actor, request.id, { expectedVersion: 2, received: true, basis: "conventional", note: "Montant vérifié" });
  assert.equal((await feed()).length, 0);
  await service.decision(secret, 3, true);
  const approved = await feed();
  assert.deepEqual(approved.map(i => i.kind), ["quote"]);
  assert.equal(nextAlertSound(approved, seen(submitted), prefs), "standard");
  assert.equal(nextAlertSound([...approved, ...submitted], seen([]), prefs), "request");
  assert.equal(nextAlertSound(submitted, seen([]), { ...prefs, muted: true }), undefined);
  for (const mode of ["count", "off"] as const) {
    const quietRequests = { ...prefs, modes: { ...prefs.modes, request: mode } };
    assert.equal(nextAlertSound(submitted, seen([]), quietRequests), undefined);
    assert.equal(nextAlertSound([...submitted, ...approved], seen([]), quietRequests), "standard");
  }
  const muted = { ...prefs, muted: true };
  assert.equal(nextAlertSound(approved, seen(submitted), muted), undefined);
  assert.equal(visibleAlerts(approved, muted).length, 1);
  prefs.modes.quote = "off";
  assert.equal(visibleAlerts(approved, prefs).length, 0);
  assert.deepEqual(parsePreferences(JSON.stringify(muted)), muted);
  assert.equal(parsePreferences("broken").modes.pickup, "count");
  const { orderId } = await service.convert(actor, request.id, 3);
  assert.equal((await feed()).length, 0);
  const change = async (status: string, pickupDate: Date) => database.update(schema.orders)
    .set({ status, pickupDate }).where(eq(schema.orders.id, orderId));
  const today = new Date("2026-12-01T23:00:00Z");
  await change("received", today);
  const due = await feed(1, 1, false);
  assert.deepEqual(due.map(i => [i.kind, i.href]), [["pickup", `/orders/${orderId}`]]);
  assert.equal(nextAlertSound(due, seen([]), prefs), undefined);
  assert.deepEqual(await feed(2, 2), []);
  for (const status of ["ready", "delivered", "cancelled"]) {
    await change(status, today);
    assert.equal((await feed()).length, 0);
  }
  await change("received", new Date("2026-12-02T23:00:00Z"));
  assert.equal((await feed()).length, 0);
  console.log("PASS Laurepressing (fixture): request, quote, conversion, pickup day in Douala, site isolation, count, first load, deduplication, per-type modes, mute and persistence.");
} finally { await f.pg.close(); }
