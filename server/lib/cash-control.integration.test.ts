import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { setupTreasury } from "./treasury-fixture.test-helper";
import { cashSnapshot, registerCashControl } from "./cash-control";
import { customTeamRoute } from "./team-access-policy";
import { type CashView } from "@shared/cash-control";

test("cash handover, separation of duties, later payments, corrections and site isolation", async () => {
  const db = new PGlite();
  const app = express();
  app.use(express.json());
  registerCashControl(app, {
    auth: (req, res, next) => {
      const id = req.get("role");
      if (!id) return void res.sendStatus(401);
      Object.assign(req, {
        session: { userId: id },
        organisationId: 10,
        customTeamSite: 1,
        teamProfile: {
          title: "Desk",
          permissions: {
            cashControl: id === "reader" ? "read" : id === "desk" || id === "other" ? "write" : "none",
          },
        },
        saas: { activeSiteIds: id === "old" ? [] : [1, 2, 3] },
      });
      next();
    },
    siteIds: () => [1, 2, 3],
    role: async (req) =>
      ["desk", "reader", "other", "legacy"].includes(req.get("role")!) ? "custom" : req.get("role")!,
    transaction: (f) => db.transaction(f),
    reports: async (req) => !req.get("starter"),
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    await setupTreasury(db);
    const sql = await readFile("migrations/20270101_daily_cash_controls.sql", "utf8");
    await db.exec(sql);
    await db.exec(sql);
    await db.exec(`CREATE TABLE users(id text PRIMARY KEY,first_name text,last_name text);
      INSERT INTO users VALUES('desk','Aïcha','B.Par'),('manager','Marc','N.'),('owner','Steve','M.');
      INSERT INTO site_treasury_books(site_id,opened_at,reporting_timezone,currency,cash_opening,bank_opening,mobile_opening,created_by)
      VALUES(1,'2023-12-31 23:00Z','Africa/Douala','XAF',25000,0,12000,'owner');
      INSERT INTO payments VALUES (10,1,'2024-01-01 23:00',150,'Cash'),(11,1,'2024-01-02 23:00',100,'Cash');`);
    const prior = await cashSnapshot(db, 1, 10, "2024-01-02");
    assert.equal(+prior.cash.expected, 180150);
    assert.equal(+prior.mobile.expected, 87000);
    assert.equal(prior.unallocated, 1);
    assert.equal(prior.cancelled, 1);
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error();
    const base = "http://127.0.0.1:" + addr.port + "/api/reports/cash-control/";
    const call = (role: string, input?: object, s = "1", headers = {}) =>
      fetch(base + s, {
        method: input ? "POST" : "GET",
        headers: { "content-type": "application/json", role, ...headers },
        body: JSON.stringify(input),
      });
    const view = async (role = "owner"): Promise<CashView> => {
      const res = await call(role);
      assert.equal(res.status, 200);
      return res.json();
    };
    const key = (v: CashView) => ({ day: v.day, stamp: v.live.stamp, revision: v.events[0]?.revision ?? 0 });
    for (const who of ["legacy", "operator", "old"]) assert.equal((await call(who)).status, 403);
    assert.equal((await call("owner", undefined, "1", { starter: "1" })).status, 403);
    assert.equal((await call("owner", undefined, "4")).status, 403);
    assert.equal((await call("desk", undefined, "2")).status, 403);
    assert.equal(await (await call("owner", undefined, "3")).json(), null);
    const profile = { title: "Desk", permissions: { cashControl: "write" } };
    for (const action of ["open", "submit", "return", "approve", "resolve"])
      assert.equal(
        customTeamRoute(profile, "POST", "/api/reports/cash-control/1", { action }),
        ["open", "submit"].includes(action),
      );
    assert(!customTeamRoute(profile, "GET", "/api/reports/treasury/1", null));
    const open = { ...key(await view()), action: "open" };
    assert.equal((await call("reader", open)).status, 403);
    assert.equal((await call("desk", open)).status, 200);
    assert.equal((await call("desk", open)).status, 409);
    const submit = {
      action: "submit",
      cash: "145250",
      mobile: "90000",
      note: "",
      confirmed: true,
      reference: "OM-2612",
    };
    assert.equal((await call("desk", { ...key(await view()), ...submit })).status, 409);
    await db.exec(`INSERT INTO site_treasury_allocations(site_id,source,source_id,account,updated_by)
      VALUES (1,'order_payment',4,'bank','owner'),(1,'expense',1,'cash','owner');`);
    const snapshot = await view();
    const count = { ...submit, ...key(snapshot) };
    assert.equal(+snapshot.live.cash.expected, 145250);
    assert.equal((await call("desk", count)).status, 400);
    assert.equal((await call("desk", { ...count, mobile: "87000", reference: "" })).status, 400);
    assert.equal((await call("desk", { ...count, mobile: "87000", bills: Array(12).fill(0) })).status, 400);
    const first = { ...count, cash: "142250", note: "Contrôler le reçu" };
    assert.equal((await call("desk", first)).status, 200);
    const pending = await view();
    assert.equal(pending.events[0].counter, "Aïcha B.Par");
    assert.equal(pending.events[0].counted?.cashGap, "-3000");
    assert.equal(pending.events[0].counted?.mobileGap, "3000");
    assert.equal((await view("other")).events.length, 0);
    assert.deepEqual(await (await call("other", undefined, "1?history=1")).json(), []);
    const approve = { ...key(pending), action: "approve", confirmed: true, note: "Reçu vérifié" };
    assert.equal((await call("desk", approve)).status, 403);
    assert.equal((await call("manager", { ...approve, note: "" })).status, 400);
    await db.exec(
      "INSERT INTO payments VALUES (12,1,(now() AT TIME ZONE 'UTC')-interval '1 second',100,'Cash')",
    );
    assert.equal((await call("manager", approve)).status, 409);
    assert.equal((await call("manager", { ...approve, ...key(await view()) })).status, 409);
    assert.equal(
      (await call("manager", { action: "return", ...key(await view()), note: "Recompter" })).status,
      200,
    );
    assert.equal((await call("manager", { ...first, ...key(await view()) })).status, 200);
    const review = { ...approve, ...key(await view()) };
    assert.equal((await call("manager", review)).status, 403);
    assert.equal((await call("owner", review)).status, 200);
    const anomaly = await view();
    assert.equal(anomaly.events[0].status, "anomaly");
    const proof = { action: "resolve", ...key(anomaly), confirmed: true, note: "DEP-100" };
    assert.equal((await call("manager", proof)).status, 403);
    assert.equal((await call("owner", proof)).status, 200);
    const final = await view();
    assert.equal(final.events[0].status, "resolved");
    assert.equal(final.events.length, 6);
    assert.equal(final.live.stamp, anomaly.live.stamp);
    assert.equal(final.events[4].counted?.cashGap, "-3000");
    assert.equal((await call("owner", proof)).status, 409);
    const summary = await (await call("owner", undefined, "1?history=1")).json();
    assert.equal(summary.length, 1);
    assert.equal(summary[0].status, "resolved");
    assert.equal(summary[0].note, undefined);
    // New activity after closing must preserve the initial record and require a second review.
    await db.exec("INSERT INTO payments VALUES (13,1,now() AT TIME ZONE 'UTC',150,'Cash')");
    const updated = await view();
    const supplement = {
      ...submit,
      ...key(updated),
      cash: updated.live.cash.expected,
      mobile: updated.live.mobile.expected,
    };
    assert.equal((await call("manager", supplement)).status, 400);
    const retries = await Promise.all(
      [1, 2].map(() => call("manager", { ...supplement, note: "Dernier versement" })),
    );
    assert.deepEqual(retries.map((r) => r.status).sort(), [200, 409]);
    assert.equal((await call("owner", { ...approve, ...key(await view()), note: "" })).status, 200);
    const balanced = await view();
    assert.equal(balanced.events[0].status, "approved");
    assert.equal(balanced.events[0].counted?.cashGap, "0");
    assert.equal(balanced.events[2].status, "resolved");
  } finally {
    server.close();
    await db.close();
  }
});
