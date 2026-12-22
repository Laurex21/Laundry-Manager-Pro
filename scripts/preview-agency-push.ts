// Standalone Laurepressing demonstration. Only fictional data and loopback HTTP.
import express from "express";
import webpush from "web-push";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { storefrontFixture } from "./storefront-fixture";
import { registerStorefrontRoutes } from "../server/lib/storefront-routes";
import { StorefrontService } from "../server/lib/storefront-service";
import { AgencyPush } from "../server/lib/agency-push";
import { readAgencyAlerts } from "../server/lib/agency-alerts";
import type { db } from "../server/db";

const f = await storefrontFixture();
const database = f.database as unknown as typeof db;
await f.pg.exec(await readFile(new URL("../migrations/20261201_agency_push.sql", import.meta.url), "utf8"));
const site = { id: 1, name: "Laurepressing", organisationId: 1 };
await f.database.update(f.schema.sites).set({ name: site.name }).where(eq(f.schema.sites.id, site.id));
await f.database.update(f.schema.storefronts).set({ name: site.name, slug: "laurepressing" }).where(eq(f.schema.storefronts.siteId, site.id));
const sid = randomUUID();
await f.database.insert(f.schema.sessions).values({ sid, sess: { userId: f.actor.userId }, expire: new Date(Date.now() + 86_400_000) });
const push = new AgencyPush(database, { ...webpush.generateVAPIDKeys(), subject: "mailto:dev@example.org" });
const service = new StorefrontService(database, undefined, push);
const app = express();
app.use((req, res, next) => {
  if (req.hostname !== "127.0.0.1" || (req.path.startsWith("/api/") && req.get("sec-fetch-site") === "cross-site")) { res.sendStatus(403); return; }
  Object.defineProperty(req, "sessionID", { value: sid });
  next();
});
app.use(express.json());
registerStorefrontRoutes(app, { service, push, auth: (_q,_s,next) => next(), limit: (_q,_s,next) => next(), enabled: () => true, actor: async () => f.actor });
app.get("/api/auth/user", (_q,res) => res.json({ id: f.actor.userId, role:"owner", userType:"owner", firstName:"Équipe", businessName:site.name, currentSite:site, allSites:[site], legalAcceptance:{ required:false } }));
app.get(["/api/orders/agency-alerts","/api/notifications"], async (_q,res) => res.json(await readAgencyAlerts(database,1,1,true,"Africa/Douala")));
app.get("/api/settings", (_q,res) => res.json({ businessName:site.name, currency:"XAF", language:"fr" }));
app.get("/api/{*rest}", (_q,res) => res.sendStatus(404));
app.use(express.static(path.resolve("dist/public")));
app.get("/{*rest}", (_q,res) => res.sendFile(path.resolve("dist/public/index.html")));
const stop = push.start();
app.listen(5189, "127.0.0.1", () => console.log("Laurepressing fictive · http://127.0.0.1:5189/boutique?lng=fr")).once("close", stop);
