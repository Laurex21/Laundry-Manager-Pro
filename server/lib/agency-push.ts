import webpush from "web-push";
import { ECDH } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { db } from "../db";
import type { StorefrontActor } from "./storefront-service";
import { StorefrontError } from "./storefront-pricing";

type Database = typeof db;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Config = NonNullable<webpush.RequestOptions["vapidDetails"]>;
type Sender = (sub: webpush.PushSubscription, payload: string, options: webpush.RequestOptions) => Promise<unknown>;

const endpoint = z.string().url().max(2048).refine(value => {
  if (!URL.canParse(value)) return false;
  const u = new URL(value);
  return u.protocol === "https:" && !u.username && !u.password && !u.port && !u.hash &&
    (u.hostname === "fcm.googleapis.com" || u.hostname.endsWith(".push.services.mozilla.com") ||
     u.hostname.endsWith(".push.apple.com") || u.hostname.endsWith(".notify.windows.com"));
});
const keys = z.object({
  auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/).refine(k => {
    try { return Buffer.from(k, "base64url")[0] === 4 && !!ECDH.convertKey(Buffer.from(k, "base64url"), "prime256v1"); }
    catch { return false; }
  })
});
const subscription = z.object({ endpoint, keys });
const preferences = z.object({ enabled: z.boolean(), silent: z.boolean() });
const pushInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status"), endpoint: endpoint.nullable() }),
  z.object({ action: z.literal("enable"), subscription, preferences }),
  ...(["preferences", "disable", "test"] as const).map(action => z.object({ action: z.literal(action), endpoint, preferences: preferences.optional() }))
] as const);

export async function configuredAgencyPush(database: Database) {
  const { XPRESSPRO_PUSH_PUBLIC_KEY: publicKey, XPRESSPRO_PUSH_PRIVATE_KEY: privateKey, XPRESSPRO_PUSH_SUBJECT: subject } = process.env;
  if (!publicKey || !privateKey || !subject) return undefined;
  const { rows: [tables] } = await database.execute(sql`SELECT to_regclass('agency_push_devices') AS devices,
    to_regclass('agency_push_jobs') AS jobs`);
  if (!tables?.devices || !tables.jobs) {
    console.warn("Agency push requires the agency push database migration");
    return undefined;
  }
  webpush.setVapidDetails(subject, publicKey, privateKey);
  return new AgencyPush(database, { publicKey, privateKey, subject });
}

export class AgencyPush {
  constructor(private database: Database, private config: Config, private send: Sender = webpush.sendNotification) {}
  async enqueue(tx: Tx, siteId: number, orgId: number, requestId: string) {
    await tx.execute(sql`INSERT INTO agency_push_jobs (device_id,request_id)
      SELECT id,${requestId}::uuid FROM agency_push_devices WHERE site_id=${siteId} AND organisation_id=${orgId} AND enabled
      ON CONFLICT DO NOTHING`);
  }
  async manage(actor: StorefrontActor, sid: string, raw: unknown) {
    const input = pushInput.parse(raw);
    const { siteId, userId, organisationId } = actor;
    const scope = sql`sid=${sid} AND user_id=${userId} AND site_id=${siteId} AND organisation_id=${organisationId}`;
    if (input.action === "status") {
      const result = await this.database.execute(sql`SELECT id FROM agency_push_devices WHERE endpoint=${input.endpoint} AND ${scope}`);
      return { publicKey: this.config.publicKey, active: !!result.rows.length };
    }
    if (input.action === "enable") {
      const sub = input.subscription;
      await this.database.transaction(async tx => {
        // On explicit activation only, rebind this browser and discard the former agency's queued jobs.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${sub.endpoint}))`);
        const existing = await tx.execute(sql`SELECT id FROM agency_push_devices WHERE endpoint=${sub.endpoint}
          AND keys <>${JSON.stringify(sub.keys)}::jsonb`);
        if (existing.rows.length) throw new StorefrontError(409, "Renouvelez l’abonnement de ce navigateur.");
        await tx.execute(sql`DELETE FROM agency_push_devices WHERE endpoint=${sub.endpoint} AND NOT (${scope})`);
        await tx.execute(sql`INSERT INTO agency_push_devices(endpoint,keys,sid,user_id,site_id,organisation_id,enabled,silent)
          VALUES (${sub.endpoint},${JSON.stringify(sub.keys)}::jsonb,${sid},${userId},${siteId},${organisationId},${input.preferences.enabled},${input.preferences.silent})
          ON CONFLICT(endpoint) DO UPDATE SET keys=excluded.keys, enabled=excluded.enabled, silent=excluded.silent`);
      });
      return { active: true };
    }
    const device = sql`endpoint=${input.endpoint} AND ${scope}`;
    if (input.action === "disable") {
      await this.database.execute(sql`DELETE FROM agency_push_devices WHERE ${device}`);
      return { active: false };
    }
    if (input.action === "preferences") {
      const prefs = preferences.parse(input.preferences);
      const changed = await this.database.execute(sql`UPDATE agency_push_devices SET enabled=${prefs.enabled}, silent=${prefs.silent} WHERE ${device} RETURNING id`);
      return { active: !!changed.rows.length };
    }
    const queued = await this.database.execute(sql`WITH device AS (
      UPDATE agency_push_devices SET last_test=now() WHERE ${device} AND (last_test IS NULL OR last_test < now()-interval '30 seconds') RETURNING id)
      INSERT INTO agency_push_jobs(device_id,due) SELECT id,now()+interval '8 seconds' FROM device RETURNING id`);
    if (!queued.rows.length) throw new StorefrontError(429, "Vérifiez l’activation et patientez 30 secondes avant un nouvel essai.");
    return { queued: true };
  }
  async drain() {
    // Claim one at a time. The lease expires if the worker stops mid-delivery.
    for (let index = 0; index < 40; index++) {
      const { rows: [job] } = await this.database.execute(sql`UPDATE agency_push_jobs SET attempts=attempts+1, due=now()+interval '1 minute'
        WHERE id=(SELECT id FROM agency_push_jobs WHERE due<=now() ORDER BY due LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING id,device_id,request_id,attempts`);
      if (!job) return;
      const { rows: [device] } = await this.database.execute(sql`SELECT d.endpoint,d.keys,d.silent,d.site_id,s.name FROM agency_push_devices d
        JOIN sessions auth ON auth.sid=d.sid AND auth.expire>now() AND auth.sess->>'userId'=d.user_id
        JOIN users u ON u.id=d.user_id AND u.organisation_id=d.organisation_id
        JOIN sites s ON s.id=d.site_id AND s.organisation_id=d.organisation_id AND s.is_active
        JOIN organisations o ON o.id=s.organisation_id
        WHERE d.id=${job.device_id} AND (d.enabled OR ${job.request_id}::uuid IS NULL)
        AND (o.owner_id=d.user_id OR EXISTS(SELECT 1 FROM site_members m WHERE m.site_id=s.id AND m.user_id=d.user_id AND m.role IN ('owner','manager')))`);
      try {
        if (device) await this.send({ endpoint: String(device.endpoint), keys: device.keys as webpush.PushSubscription["keys"] },
          JSON.stringify({ kind: job.request_id ? "request" : "test", siteId: device.site_id, siteName: device.name,
            requestId: job.request_id, silent: device.silent }), { TTL: 300, timeout: 8000, vapidDetails: this.config });
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 410 || status === 404) {
          await this.database.execute(sql`DELETE FROM agency_push_devices WHERE id=${job.device_id}`);
        } else if (Number(job.attempts) < 4) {
          continue;
        } else console.warn("Agency push delivery exhausted", { status });
      }
      await this.database.execute(sql`DELETE FROM agency_push_jobs WHERE id=${job.id}`);
    }
  }
  start() {
    let busy = false;
    const timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try { await this.drain(); } catch { console.error("Agency push queue unavailable"); }
      finally { busy = false; }
    }, 2000);
    timer.unref();
    return () => clearInterval(timer);
  }
}
