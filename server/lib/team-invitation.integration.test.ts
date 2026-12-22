import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import * as schema from "../../shared/schema";
import { newTeamInvitation, invitationWhatsAppRecipient } from "../../shared/team-invitation";

process.env.DATABASE_URL = "postgresql://unused:unused@127.0.0.1:1/team_invitation_test";
process.env.SAAS_BILLING_MODE = "disabled";
process.env.SAAS_DEFERRED_ORGANISATION_IDS = "100";
process.env.SESSION_SECRET = "isolated-team-invitation-test-fixture";
process.env.XPRESSPRO_AUTOMATIC_MAINTENANCE_SUSPENDED = "true";
const pg = new PGlite();
const testDb = drizzle(pg, { schema });
const { db, pool } = await import("../db");
for (const method of ["select", "insert", "update", "delete", "execute", "transaction"] as const) {
  Object.assign(db, { [method]: testDb[method].bind(testDb) });
}
const { storage } = await import("../storage");

try {
  for (const statement of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))) {
    await pg.exec(statement);
  }
  await testDb.insert(schema.users).values({ id: "test-owner", userType: "owner" });
  await testDb.insert(schema.organisations).values({ id: 100, ownerId: "test-owner", name: "Test" });
  await testDb.insert(schema.sites).values({ id: 10, organisationId: 100, name: "Test site" });
  const scope = { organisationId: 100, invitedBy: "test-owner" };
  const site = { siteId: 10, role: "operator" };
  const passwordHash = "unused-in-storage-test";

  // Install the migration against an invitation issued by the previous schema.
  await pg.exec("ALTER TABLE site_invitations DROP COLUMN notification_phone");
  await pg.query(
    `INSERT INTO site_invitations (site_id, organisation_id, invited_by, identifier, role, token, expires_at)
     VALUES (10, 100, 'test-owner', '+237699112233', 'operator', 'legacy-test', now() + interval '1 day')`,
  );
  const migration = readFileSync(new URL("../../migrations/20261126_team_invitation_notification_phone.sql", import.meta.url), "utf8");
  await pg.exec(migration);
  await pg.exec(migration);

  assert.equal(newTeamInvitation.safeParse({ ...site, identifier: "+237699112233" }).success, false);
  assert.equal(newTeamInvitation.safeParse({ ...site, notificationPhone: "699112233" }).success, false);
  assert.equal(newTeamInvitation.safeParse({ ...site, identifier: "agent@example.test", notificationPhone: "abc" }).success, false);
  for (const notificationPhone of [undefined, "", "  "]) {
    assert.equal(newTeamInvitation.parse({ ...site, identifier: "agent@example.test", notificationPhone }).notificationPhone, null);
  }
  // Exercise the registered HTTP handlers against the isolated database, including the audit write.
  await pg.exec(`CREATE TABLE security_audit_events (
    organisation_id integer, site_id integer, actor_user_id text, action text, target_type text, target_id text,
    before_state jsonb, after_state jsonb, request_id text, ip_hash text, user_agent text
  )`);
  const app = express();
  const { registerRoutes } = await import("../routes");
  await registerRoutes(createServer(), app);
  async function request(method: "get" | "post", path: string, body?: object) {
    const handler = app.router.stack.find((layer: any) => layer.route?.path === path && layer.route.methods[method])?.route.stack.at(-1).handle;
    assert.ok(handler, `Missing ${method} ${path}`);
    let status = 200;
    let result: any;
    const req = { method: method.toUpperCase(), session: { userId: scope.invitedBy }, body, ip: "127.0.0.1", protocol: "https", get: () => "pressing.example.invalid" };
    const res = { status(code: number) { status = code; return res; }, json(value: any) { result = value; } };
    await handler(req, res);
    assert.equal(status, method === "post" ? 201 : 200, JSON.stringify(result));
    return result;
  }
  const simple = await request("post", "/api/invitations", { ...site, identifier: " Agent@Example.test " });
  const notified = await request("post", "/api/invitations", { ...site, identifier: "agent2@example.test", notificationPhone: "+237 699 11 22 33" });
  for (const invitation of [simple, notified]) {
    assert.ok(invitation.token);
    assert.equal(invitation.invitationLink, "https://pressing.example.invalid/join/" + invitation.token);
  }
  const pending: Awaited<ReturnType<typeof storage.getPendingInvitations>> = await request("get", "/api/invitations/pending");
  const stored = pending.find(inv => inv.token === notified.token)!;
  assert.equal(stored.identifier, "agent2@example.test");
  assert.equal(invitationWhatsAppRecipient(stored), "237699112233");
  assert.equal(invitationWhatsAppRecipient(pending.find(inv => inv.token === simple.token)!), null);
  assert.equal(invitationWhatsAppRecipient(pending.find(inv => inv.token === "legacy-test")!), "237699112233");
  assert.equal(await storage.createStaffFromInvitation(notified.token, { phone: stored.notificationPhone, passwordHash }), null);
  const first = await storage.createStaffFromInvitation(simple.token, { email: "AGENT@example.test", passwordHash });
  assert.equal(first?.email, "agent@example.test");
  const second = await storage.createStaffFromInvitation(notified.token, { email: stored.identifier, passwordHash });
  assert.equal(second?.email, stored.identifier);
  assert.equal(second?.phone, null);
  assert.equal(await storage.createStaffFromInvitation(notified.token, { email: stored.identifier, passwordHash }), null);
  const legacy = await storage.createStaffFromInvitation("legacy-test", { phone: "699112233", passwordHash });
  assert.equal(legacy?.phone, "237699112233");
  const repeat = await storage.createInvitation({ ...scope, ...newTeamInvitation.parse({ ...site, identifier: "agent@example.test" }) });
  await assert.rejects(storage.createStaffFromInvitation(repeat.token, { email: first!.email, passwordHash }), /STAFF_EMAIL_IN_USE/);
  const accepted = await storage.acceptInvitation(repeat.token, first!.id);
  assert.equal(accepted?.status, "accepted");
  // The platform admin edits the same site assignment that the staff session reads.
  // Only the platform admin identity middleware is substituted in this isolated app.
  const { registerPlatformTeamAccess } = await import("./platform-team-access");
  const { isAuthenticated } = await import("../replit_integrations/auth/replitAuth");
  const { CURRENT_LEGAL_DOCUMENTS } = await import("./legal");
  const { customTeamRoute } = await import("./team-access-policy");
  const adminApp = express();
  registerPlatformTeamAccess(adminApp, (_req, _res, next) => next());
  const base = "/api/platform-admin/organisations/:org/team-access";
  async function platform(method: string, path: string, params: Record<string, string>, body = {}) {
    const productionRoute = app.router.stack.find((layer: any) => layer.route?.path === path && layer.route.methods[method]);
    const { requirePlatformAdmin } = await import("./platform-admin-routes");
    assert.equal(productionRoute.route.stack[0].handle, requirePlatformAdmin);
    const handler = adminApp.router.stack.find((layer: any) => layer.route?.path === path && layer.route.methods[method]).route.stack.at(-1).handle;
    let status = 200, data: any;
    const res = { status(n: number) { status = n; return res; }, sendStatus(n: number) { status = n; }, set() { return res; }, json(value: any) { data = value; } };
    await handler({ params, body, ip: "127.0.0.1", session: { userId: "remote-admin" }, get: () => "test" }, res);
    return { status, data };
  }
  const createPath = base + "/sites/:site/invitations";
  const updatePath = base + "/sites/:site/:kind/:id";
  const profile = { title: "Caisse", permissions: { payments: "write", orders: "read" },
    actions:{ requestCancellation:true,contactCustomer:false,sendInvoice:false } };
  const params = { org: "100", site: "10" };
  const creation = await platform("post", createPath, params, { role: "custom", accessProfile: profile, identifier: "cash@example.test" });
  assert.equal(creation.status, 201);
  const token = new URL(creation.data.invitationLink).pathname.split("/").at(-1)!;
  const list = await platform("get", base, params);
  const row = list.data.pending.find((i: any) => i.identifier === "cash@example.test");
  assert.deepEqual(row.accessProfile, profile);
  assert.equal(row.token, undefined);
  const assignment = { role: "custom", accessProfile: { ...profile, title: "Accueil" } };
  const inviteParams = { ...params, kind: "invitations", id: String(row.id) };
  assert.equal((await platform("patch", updatePath, { ...inviteParams, org: "101" }, assignment)).status, 404);
  assert.equal((await platform("patch", updatePath, inviteParams, assignment)).status, 204);
  const cash = await storage.createStaffFromInvitation(token, { email: "cash@example.test", passwordHash });
  assert.ok(cash);
  assert.equal((await platform("patch", updatePath, inviteParams, assignment)).status, 404);
  const members = (await platform("get", base, params)).data.members;
  const member = members.find((m: any) => m.email === cash.email);
  assert.deepEqual(member.accessProfile, assignment.accessProfile);
  assert.equal(member.role, "custom");
  const { termsVersion, privacyVersion, cookieVersion, documentHash } = CURRENT_LEGAL_DOCUMENTS;
  await testDb.insert(schema.legalAcceptances).values({ userId: cash.id, termsVersion, privacyVersion, cookieVersion, documentHash, source: "test" });
  const session = { userId: cash.id, currentSiteId: null, save() {} };
  async function checkAccess(method: string, path: string) {
    const req: any = { session, method, path, body: {} };
    let status = 0;
    const res: any = { status(n: number) { status = n; return res; }, json() {}, sendStatus(n: number) { status = n; } };
    await isAuthenticated(req, res, () => { status = 200; });
    if (status === 200) assert.deepEqual(req.siteScope, [10]);
    return status;
  }
  assert.equal(await checkAccess("GET", "/api/orders/1/subscriber-receipt"), 200);
  assert.equal(customTeamRoute(profile, "POST", "/api/receipt-snapshots", { kind: "payment" }), true);
  const reader = { title: "Lecture", permissions: { orders: "read" } };
  assert.equal(customTeamRoute(reader, "GET", "/api/orders/1/subscriber-receipt", {}), true);
  assert.equal(customTeamRoute(reader, "POST", "/api/receipt-snapshots", { kind: "deposit" }), true);
  assert.equal(customTeamRoute(reader, "POST", "/api/receipt-snapshots", { kind: "payment" }), false);
  assert.equal(customTeamRoute(reader, "GET", "/api/orders/1/payments", {}), false);
  assert.equal(customTeamRoute({ title: "Clients", permissions: { customers: "read" } }, "GET", "/api/orders/1/subscriber-receipt", {}), false);
  assert.equal(await checkAccess("POST", "/api/payments"), 200);
  assert.equal(await checkAccess("POST", "/api/orders"), 403);
  assert.equal(await checkAccess("GET", "/api/expenditures"), 403);
  assert.equal(await checkAccess("PUT", "/api/settings"), 403);
  // Assign another store without widening the current session's resource scope.
  await testDb.insert(schema.sites).values({ id: 11, organisationId: 100, name: "Second store" });
  await testDb.insert(schema.siteMembers).values({ siteId: 11, userId: cash.id, role: "manager" });
  assert.equal(await checkAccess("GET", "/api/expenditures"), 403);
  const customer = await testDb.insert(schema.customers).values({ name: "Other shop", phone: "00000000", address: "Test", siteId: 11 }).returning();
  const detailRoute = app.router.stack.find((layer: any) => layer.route?.path === "/api/customers/:id" && layer.route.methods.get);
  const foreignReq: any = { session, method: "GET", path: "/api/customers/" + customer[0].id, params: { id: customer[0].id } };
  const foreignRes: any = { statusCode: 200, status(n: number) { this.statusCode = n; return this; }, json() {} };
  const customerAccess = { role: "custom", accessProfile: { title: "Accueil", permissions: { customers: "read" } } };
  const memberParams = { ...params, kind: "members", id: String(member.id) };
  assert.equal((await platform("patch", updatePath, memberParams, customerAccess)).status, 204);
  let allowed = false;
  await isAuthenticated(foreignReq, foreignRes, () => { allowed = true; });
  assert.ok(allowed);
  assert.deepEqual(foreignReq.authorizedSiteIds, [10]);
  await detailRoute.route.stack.at(-1).handle(foreignReq, foreignRes);
  assert.equal(foreignRes.statusCode, 403);
  const [ownerMember] = await testDb.insert(schema.siteMembers).values({ siteId: 10, userId: scope.invitedBy, role: "owner" }).returning();
  assert.equal((await platform("patch", updatePath, { ...memberParams, id: String(ownerMember.id) }, assignment)).status, 404);
  assert.equal((await platform("patch", updatePath, memberParams, { role: "owner" })).status, 400);
  assert.equal((await platform("patch", updatePath, { ...memberParams, site: "11" }, assignment)).status, 404);
  assert.equal((await platform("patch", updatePath, memberParams, { role: "custom", accessProfile: { title: "Lecture", permissions: { payments: "read" } } })).status, 204);
  assert.equal(await checkAccess("POST", "/api/payments"), 403);
  assert.equal(await checkAccess("GET", "/api/payments/ledger"), 200);
  assert.equal(await checkAccess("GET", "/api/orders"), 403);
  assert.equal((await platform("patch", updatePath, memberParams, { role: "operator" })).status, 204);
  assert.equal((await platform("get", base, params)).data.members.find((m: any) => m.id === member.id).accessProfile, null);
  assert.equal((await pg.query("select distinct actor_user_id from security_audit_events where action like 'platform.team_%'")).rows[0].actor_user_id, "remote-admin");
  const orderOnly = { title: "Atelier", permissions: { orders: "write", customers: "read", services: "read" } };
  assert.equal(customTeamRoute(orderOnly, "POST", "/api/orders", {}), true);
  assert.equal(customTeamRoute(orderOnly, "POST", "/api/orders", { advancePayment: "2,50" }), false);
  assert.equal(customTeamRoute(orderOnly, "PATCH", "/api/orders/2/status", { paymentStatus: "unpaid" }), false);
  assert.equal(customTeamRoute(null, "POST", "/api/payments", {}), false);
  // The invoice and the open order share the authenticated reader's agency scope.
  const fixtureQuery = (sql: string, values?: any[]) => pg.query(sql, values);
  Object.assign(pool, { query: fixtureQuery, connect: async () => ({ query: fixtureQuery, release() {} }) });
  await pg.query("UPDATE users SET organisation_id = 100, current_site_id = 11 WHERE id = $1", [scope.invitedBy]);
  await testDb.insert(schema.legalAcceptances).values({ userId: scope.invitedBy, termsVersion, privacyVersion, cookieVersion, documentHash, source: "test" });
  const [buyer] = await testDb.insert(schema.customers).values({ name: "Client démo", phone: "00000000", address: "", siteId: 10 }).returning();
  const [covered, standard] = await testDb.insert(schema.orders).values([
    { siteId: 10, customerId: buyer.id, orderReference: "DEV-ABONNE" },
    { siteId: 10, customerId: buyer.id, orderReference: "DEV-STANDARD" },
  ]).returning();
  const [plan] = await testDb.insert(schema.subscriptionPlans).values({
    organisationId: 100, name: "Formule démo", billingCycle: "monthly", durationDays: 30, recurringPrice: "100",
  }).returning();
  const [subscription] = await testDb.insert(schema.customerSubscriptions).values({
    organisationId: 100, customerId: buyer.id, membershipNumber: "DEV-1", subscriptionPlanId: plan.id, startDate: "2026-12-01", expiryDate: "2026-12-31",
  }).returning();
  await testDb.insert(schema.subscriptionTransactions).values({ customerSubscriptionId: subscription.id, orderId: covered.id, amountCovered: "100" });

  async function readRoute(session: { userId: string; currentSiteId: number | null }, path: string, id = covered.id) {
    const route = app.router.stack.find((layer: any) => layer.route?.path === path && layer.route.methods.get).route;
    const req = { session, path: path.replace(":id", String(id)), method: "GET", params: { id: String(id) }, query: { format: "a4" } };
    let status = 200, body: any;
    const res = { status(n: number) { status = n; return this; }, sendStatus(n: number) { status = n; }, json(v: any) { body = v; }, type() { return this; }, send(v: string) { body = v; } };
    for (const layer of route.stack) {
      let next = false;
      await layer.handle(req, res, () => { next = true; });
      if (!next) break;
    }
    return { status, body };
  }
  const receiptPath = "/api/orders/:id/subscriber-receipt";
  const authPath = "/api/auth/user";
  const orderPath = "/api/orders/:id";
  const ownerSession = { userId: scope.invitedBy, currentSiteId: null as number | null };
  for (const selected of [null, 11, 10]) {
    ownerSession.currentSiteId = selected;
    assert.equal((await readRoute(ownerSession, authPath)).body.currentSiteId, selected);
    assert.equal((await readRoute(ownerSession, orderPath)).status, 200);
    const invoice = await readRoute(ownerSession, receiptPath);
    assert.equal(invoice.status, 200);
    assert.match(invoice.body, /DEV-ABONNE/);
    assert.equal((await readRoute(ownerSession, receiptPath, standard.id)).status, 404);
    assert.equal(ownerSession.currentSiteId, selected);
  }
  assert.equal((await platform("patch", updatePath, memberParams, { role: "custom", accessProfile: reader })).status, 204);
  assert.equal((await readRoute(session, receiptPath)).status, 200);
  const delegatedReads = {
    dashboard: "/api/analytics/dashboard", storefront: "/api/storefront/admin/current",
    customerFollowUps: "/api/customer-follow-ups", memberships: "/api/subscriptions/dashboard",
    inventory: "/api/inventory/products", qualityOperations: "/api/garment-returns",
    dailyReports: "/api/daily-site-reports", pilotage: "/api/pilotage/overview", analytics: "/api/analytics/decision-cockpit",
  };
  for (const [permission, path] of Object.entries(delegatedReads)) {
    assert.equal(await checkAccess("GET", path), 403, `Old profiles never acquire ${permission}`);
    const accessProfile = { ...reader, permissions: { ...reader.permissions, [permission]: "read" } };
    assert.equal((await platform("patch", updatePath, memberParams, { role: "custom", accessProfile })).status, 204);
    assert.equal(await checkAccess("GET", path), 200, `Scoped permission for ${permission}`);
    assert.equal((await platform("patch", updatePath, memberParams, { role: "custom", accessProfile: reader })).status, 204);
  }
  for (const [permission, writePath, method] of [
    ["inventory", "/api/inventory/products/9", "PATCH"],
    ["storefront", "/api/storefront/admin/current", "PUT"],
    ["customerFollowUps", "/api/customer-follow-ups/9/events", "POST"],
    ["dailyReports", "/api/daily-site-reports/draft", "POST"],
    ["services", "/api/services/9", "PATCH"],
  ]) {
    const profileFor = (access: string) => ({ title: "Délégation", permissions: { [permission]: access } });
    assert.equal(customTeamRoute(profileFor("read"), method, writePath, {}), false);
    assert.equal(customTeamRoute(profileFor("write"), method, writePath, {}), true);
    assert.equal(customTeamRoute(profileFor("write"), "PUT", "/api/settings", {}), false);
    assert.equal(customTeamRoute(profileFor("write"), "POST", "/api/invitations", {}), false);
    assert.equal(customTeamRoute(profileFor("write"), "POST", "/api/saas/checkout", {}), false);
  }
  assert.equal(customTeamRoute({ title: "Qualité", permissions: { qualityOperations: "write" } }, "POST", "/api/garment-returns/1/decision", {}), false);
  assert.equal(customTeamRoute({ title: "Qualité", permissions: { qualityOperations: "write", orders: "read" } }, "POST", "/api/garment-returns/1/decision", {}), true);
  const memberships = { title: "Abonnés", permissions: { memberships: "write", customers: "read", orders: "read" } };
  assert.equal(customTeamRoute(memberships, "PATCH", "/api/subscriptions/1/status", {}), true);
  assert.equal(customTeamRoute(memberships, "POST", "/api/subscriptions/1/payments", {}), false);
  assert.equal(customTeamRoute({ ...memberships, permissions: { ...memberships.permissions, payments: "write" } }, "POST", "/api/subscriptions/1/payments", {}), true);
  assert.equal(customTeamRoute(memberships, "POST", "/api/subscription-plans", {}), false);
  const convertPath = "/api/storefront/admin/requests/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/convert";
  assert.equal(customTeamRoute({ title: "Boutique", permissions: { storefront: "write" } }, "POST", convertPath, {}), false);
  assert.equal(customTeamRoute({ title: "Boutique", permissions: { storefront: "write", orders: "write", customers: "write", services: "read" } }, "POST", convertPath, {}), true);
  await storage.removeSiteMember(10, cash.id);
  assert.equal((await readRoute(session, orderPath)).body.code, "AGENCY_ACCESS_REVOKED");
  assert.equal((await readRoute(session, receiptPath)).status, 403);
  const remaining = (await readRoute(session, authPath)).body;
  assert.equal(remaining.agencyAccessRevoked, false);
  assert.equal(remaining.currentSite.id, 11);
  await storage.removeSiteMember(11, cash.id);
  const revoked = (await readRoute(session, authPath)).body;
  assert.equal(revoked.agencyAccessRevoked, true);
  assert.equal(revoked.saasSuspended, false);
  assert.equal(revoked.currentSite, null);
  for (const path of [orderPath, receiptPath]) {
    const denied = await readRoute(session, path);
    assert.equal(denied.status, 403);
    assert.equal(denied.body.message, "Vous n’avez plus accès à cette agence");
  }
  // A removed employee also disappears from activeStaffIds on a billed organisation.
  // The absence of the agency assignment must take precedence over that plan flag.
  delete process.env.SAAS_DEFERRED_ORGANISATION_IDS;
  process.env.SAAS_BUSINESS_LAUNCH_ENABLED = "true";
  const withPlan = (await readRoute(session, authPath)).body;
  assert.ok(withPlan.saas);
  assert.ok(!withPlan.saas.activeStaffIds.includes(cash.id));
  assert.equal(withPlan.agencyAccessRevoked, true);
  assert.equal(withPlan.saasSuspended, false);
  assert.equal((await readRoute(session, receiptPath)).body.code, "AGENCY_ACCESS_REVOKED");
  console.log("First-request subscriber receipt, standard fallback, session agency and revoked staff verified.");
  const migrationSql = readFileSync(new URL("../../migrations/20261130_team_access_profiles.sql", import.meta.url), "utf8");
  await pg.exec(migrationSql);
  await pg.exec(migrationSql);
  console.log("Scoped platform admin, custom invitations, live session changes and payment permissions passed.");
  console.log("Email-only, optional WhatsApp, existing accounts and legacy phone invitations passed.");
} finally {
  await pg.close();
  await pool.end();
}
